package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/database/seed"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/security"
	"github.com/NexGen-X/Route-X/internal/webhooks"
)

// authorizeProviderAccess memeriksa izin akses terhadap provider.
//
// Aturan Keamanan BYOK: Provider dengan is_byok = true hanya boleh diakses oleh
// pemiliknya (owner_user_id == principal.User.ID) atau Super Admin. Bila bukan pemiliknya,
// fungsi mengembalikan repo.ErrNotFound agar keberadaan ID provider milik penyewa lain tidak bocor.
func (h *Handlers) authorizeProviderAccess(ctx context.Context, providerID string) (*upstream.Provider, error) {
	p, err := h.providerRepo.Get(ctx, providerID)
	if err != nil {
		return nil, err
	}
	if !p.IsBYOK {
		return p, nil
	}

	principal, ok := auth.PrincipalFrom(ctx)
	if !ok || principal == nil {
		return nil, repo.ErrNotFound
	}
	// Pemiliknya sendiri, atau admin penuh (B-102: is_admin adalah
	// satu-satunya pembeda kewenangan). Di luar keduanya provider
	// diperlakukan seolah tidak ada. Perbandingan pemilik ini yang
	// dijanjikan komentar di atas tetapi dulu tidak pernah dijalankan:
	// principal mana pun yang terautentikasi lolos (B-193).
	if principal.User.IsAdmin {
		return p, nil
	}
	if p.OwnerUserID != nil && *p.OwnerUserID == principal.User.ID {
		return p, nil
	}
	return nil, repo.ErrNotFound
}

func (h *Handlers) upstreamsRoutes(r chi.Router) {
	// 1. Providers
	r.Route("/providers", func(pr chi.Router) {
		pr.With(auth.RequirePermission(seed.PermProvidersRead)).Get("/", h.listProviders)
		pr.With(auth.RequirePermission(seed.PermProvidersWrite)).Post("/", h.createProvider)
		pr.With(auth.RequirePermission(seed.PermProvidersRead)).Get("/{id}", h.getProvider)
		pr.With(auth.RequirePermission(seed.PermProvidersWrite)).Put("/{id}", h.updateProvider)
		pr.With(auth.RequirePermission(seed.PermProvidersWrite)).Delete("/{id}", h.deleteProvider)
		pr.With(auth.RequirePermission(seed.PermProvidersWrite)).Post("/{id}/toggle", h.toggleProvider)
		pr.With(auth.RequirePermission(seed.PermHealthRead)).Get("/{id}/health-checks", h.listProviderHealthChecks)
		pr.With(auth.RequirePermission(seed.PermProvidersWrite)).Post("/{id}/probe", h.probeProvider)
		pr.With(auth.RequirePermission(seed.PermProvidersWrite)).Post("/{id}/sync-models", h.syncProviderModels)

		// Manajemen Model langsung di bawah Provider (Mode Personal / Self-Contained)
		pr.With(auth.RequirePermission(seed.PermModelsRead)).Get("/{id}/models", h.listProviderModels)
		pr.With(auth.RequirePermission(seed.PermModelsWrite)).Post("/{id}/models", h.addProviderModel)
		pr.With(auth.RequirePermission(seed.PermModelsWrite)).Delete("/{id}/models/{mapping_id}", h.detachProviderModel)
		pr.With(auth.RequirePermission(seed.PermProvidersWrite)).Post("/{id}/test-model", h.testProviderModel)

		// Kredensial di bawah provider
		pr.With(auth.RequirePermission(seed.PermProvidersRead)).Get("/{id}/credentials", h.listCredentials)
		pr.With(auth.RequirePermission(seed.PermCredentialsWrite)).Post("/{id}/credentials", h.createCredential)
		pr.With(auth.RequirePermission(seed.PermCredentialsWrite)).Delete("/{id}/credentials/{cred_id}", h.deleteCredential)
		pr.With(auth.RequirePermission(seed.PermCredentialsWrite)).Post("/{id}/credentials/{cred_id}/toggle", h.toggleCredential)
		pr.With(auth.RequirePermission(seed.PermCredentialsWrite)).Put("/{id}/credentials/{cred_id}/egress-pool", h.setCredentialEgressPool)

		// Strategi Rotasi Kredensial Universal
		pr.With(auth.RequirePermission(seed.PermProvidersWrite)).Post("/{id}/credential-strategy", h.setProviderCredentialStrategy)

		// OAuth Multi-Account di bawah provider
		pr.With(auth.RequirePermission(seed.PermProvidersRead)).Get("/{id}/oauth/sessions", h.listOAuthSessions)
		pr.With(auth.RequirePermission(seed.PermCredentialsWrite)).Post("/{id}/oauth/exchange", h.exchangeOAuthCode)
		pr.With(auth.RequirePermission(seed.PermCredentialsWrite)).Post("/{id}/oauth/refresh", h.refreshOAuthSession)
		pr.With(auth.RequirePermission(seed.PermCredentialsWrite)).Post("/{id}/oauth/sessions/{session_id}/toggle", h.toggleOAuthSession)
		pr.With(auth.RequirePermission(seed.PermCredentialsWrite)).Delete("/{id}/oauth/sessions/{session_id}", h.deleteOAuthSession)
		pr.With(auth.RequirePermission(seed.PermProvidersRead)).Get("/{id}/oauth/sessions/{session_id}/quota", h.getOAuthSessionQuota)
	})

	// 2. Models
	r.Route("/models", func(mr chi.Router) {
		mr.With(auth.RequirePermission(seed.PermModelsRead)).Get("/", h.listModels)
		mr.With(auth.RequirePermission(seed.PermModelsWrite)).Post("/", h.createModel)
		mr.With(auth.RequirePermission(seed.PermModelsRead)).Get("/{id}", h.getModel)
		mr.With(auth.RequirePermission(seed.PermModelsWrite)).Put("/{id}", h.updateModel)
		mr.With(auth.RequirePermission(seed.PermModelsWrite)).Delete("/{id}", h.deleteModel)

		// Aliases
		mr.With(auth.RequirePermission(seed.PermModelsWrite)).Post("/{id}/aliases", h.addModelAlias)
		mr.With(auth.RequirePermission(seed.PermModelsWrite)).Delete("/{id}/aliases/{alias}", h.removeModelAlias)

		// Mappings (Attach Provider)
		mr.With(auth.RequirePermission(seed.PermModelsWrite)).Post("/{id}/mappings", h.attachProviderModel)
		mr.With(auth.RequirePermission(seed.PermModelsWrite)).Delete("/mappings/{mapping_id}", h.detachProviderModel)

		// Katalog acuan global (B-090) — segmen statis, terdaftar sebelum
		// "/{id}" supaya tidak tertangkap sebagai ID model.
		mr.With(auth.RequirePermission(seed.PermModelsRead)).Get("/pricing/reference-catalog", h.listReferencePriceCatalog)

		// Pricing
		mr.With(auth.RequirePermission(seed.PermModelsWrite)).Post("/mappings/{mapping_id}/pricing", h.setPricing)
		mr.With(auth.RequirePermission(seed.PermModelsRead)).Get("/mappings/{mapping_id}/pricing/history", h.listPricingHistory)
		mr.With(auth.RequirePermission(seed.PermModelsRead)).Get("/mappings/{mapping_id}/pricing/reference", h.getPricingReference)
	})

	// 3. Egress Pools
	r.Route("/egress-pools", func(er chi.Router) {
		er.With(auth.RequirePermission(seed.PermProvidersRead)).Get("/", h.listEgressPools)
		er.With(auth.RequirePermission(seed.PermProvidersWrite)).Post("/", h.createEgressPool)
		er.With(auth.RequirePermission(seed.PermProvidersWrite)).Post("/provision/cloudflare", h.provisionCloudflareAIGateway)
		er.With(auth.RequirePermission(seed.PermProvidersWrite)).Post("/provision/deno", h.provisionDenoRelay)
		er.With(auth.RequirePermission(seed.PermProvidersRead)).Get("/{id}", h.getEgressPool)
		er.With(auth.RequirePermission(seed.PermProvidersWrite)).Put("/{id}", h.updateEgressPool)
		er.With(auth.RequirePermission(seed.PermProvidersWrite)).Delete("/{id}", h.deleteEgressPool)
		er.With(auth.RequirePermission(seed.PermProvidersWrite)).Post("/{id}/test", h.testEgressPool)
	})
}

// -----------------------------------------------------------------------------
// Provider Handlers
// -----------------------------------------------------------------------------

func (h *Handlers) listProviders(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	limit, ok := limitQueryAtau400(w, r)
	if !ok {
		return
	}

	filter := upstream.ProviderFilter{
		Search: r.URL.Query().Get("search"),
		Kind:   r.URL.Query().Get("kind"),
	}
	if en, ada, ok := boolQueryAtau400(w, r, "enabled"); !ok {
		return
	} else if ada {
		filter.Enabled = &en
	}
	if byok, ada, ok := boolQueryAtau400(w, r, "is_byok"); !ok {
		return
	} else if ada {
		filter.IsBYOK = &byok
	}
	if s := r.URL.Query().Get("owner_user_id"); s != "" {
		filter.OwnerUserID = s
	}
	// Isolasi BYOK pada daftar (B-193): principal non-admin hanya melihat
	// provider bersama dan BYOK miliknya sendiri — sejajar
	// authorizeProviderAccess untuk akses per-ID. Filter repo untuk ini
	// (AccessibleByUserID) sudah lama ada tetapi tidak pernah dipasang.
	if principal, ok := auth.PrincipalFrom(ctx); ok && principal != nil && !principal.User.IsAdmin {
		filter.AccessibleByUserID = principal.User.ID
	}

	page := repo.Page{
		Limit:  limit,
		Cursor: r.URL.Query().Get("cursor"),
	}

	items, next, err := h.providerRepo.List(ctx, filter, page)
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	provs := make([]ProviderDTO, 0, len(items))
	for _, p := range items {
		provs = append(provs, toProviderDTO(p))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[ProviderDTO]{
		Items:      provs,
		NextCursor: next,
	})
}

func (h *Handlers) getProvider(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	p, err := h.authorizeProviderAccess(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	_ = h.respond(w, r, http.StatusOK, toProviderDTO(p))
}

type createProviderReq struct {
	Name        string `json:"name"`
	DisplayName string `json:"display_name"`
	Kind        string `json:"kind"`
	BaseURL     string `json:"base_url"`
	Enabled     *bool  `json:"enabled"`
	Priority    *int   `json:"priority"`
	Weight      *int   `json:"weight"`
	TimeoutMS   *int   `json:"timeout_ms"`
	MaxRetries  *int   `json:"max_retries"`
	// B-632: field Opt memakai fieldNullable pencatat kehadiran —
	// null eksplisit berarti Clear, kunci absen berarti biarkan.
	// *int/*string polos melebur keduanya menjadi nil.
	RateLimitRPM  fieldNullable[int]    `json:"rate_limit_rpm"`
	RateLimitTPM  fieldNullable[int]    `json:"rate_limit_tpm"`
	MaxConcurrent fieldNullable[int]    `json:"max_concurrent"`
	EgressPoolID  fieldNullable[string] `json:"egress_pool_id"`
	// SystemAsUser adalah sakelar mitigasi B-1267 (pola *bool yang sama
	// dengan Enabled: nil berarti tidak disebut).
	SystemAsUser *bool           `json:"system_as_user"`
	Metadata     json.RawMessage `json:"metadata"`
}

// normalisasiMetadataProvider (B-647): metadata: null eksplisit
// berarti Clear ke objek kosong kanonik {} — keputusan induk
// Fase 30. Tanpa normalisasi ini null tersimpan sebagai JSON
// null literal dan GET mengembalikannya apa adanya, melanggar
// kontrak DTO/OpenAPI provider sendiri (metadata required,
// tidak nullable). Nilai lain diteruskan apa adanya.
func normalisasiMetadataProvider(m json.RawMessage) json.RawMessage {
	if string(m) == "null" {
		return json.RawMessage("{}")
	}
	return m
}

// validasiBaseURLProvider memeriksa base URL provider terhadap kebijakan
// SSRF yang berlaku dan menulis jawaban 400 bila ditolak. Mengembalikan true
// bila URL boleh disimpan/dipakai.
//
// Pemeriksaan ini dulu TIDAK ada di jalur simpan maupun sinkronisasi model:
// alamat metadata cloud (169.254.169.254) dan URL berkredensial tersimpan
// sebagai 201, dan sync model mengirim kunci provider ke URL tersimpan tanpa
// satu pun validasi (audit3 V-EO-09/V-EO-10). Kebijakannya meniru jalur
// inferensi: BYOK selalu paling ketat, provider operator mengikuti kebijakan
// operator (yang bisa mengizinkan HTTP/alamat privat secara sadar).
// Pesan ValidateBaseURL aman diteruskan: ia tidak pernah memuat kredensial
// (URL berkredensial ditolak dengan pesan statis).
func (h *Handlers) validasiBaseURLProvider(w http.ResponseWriter, r *http.Request, raw string, byok bool) bool {
	policy := security.DefaultSSRFPolicy()
	if !byok && h.factory != nil {
		policy = h.factory.SSRFPolicy()
	}
	if err := security.ValidateBaseURL(raw, policy); err != nil {
		httpx.BadRequest(w, r, "invalid_base_url", "base_url provider ditolak: "+err.Error())
		return false
	}
	return true
}

// validasiPasanganRelay memeriksa pasangan (pool egress, base_url
// provider) yang HENDAK diikat: bila pool adalah relay generik
// (Deno/Worker), base_url wajib lolos PeriksaTujuanRelay — aturan
// yang sama yang ditegakkan RelayRoundTripper saat pemakaian
// (B-1287), kini diperiksa saat pemasangan (B-1304) supaya
// penolakannya muncul ketika operator memasang ikatan, bukan ketika
// permintaan pertama meledak. Pesan galatnya persis pesan penolakan
// saat pemakaian. Mengembalikan false bila respons galat sudah
// ditulis. Pool yang tak terbaca atau base_url yang tak terurai
// dilewati: keberadaan pool ditegakkan lapisan repo dan kesahihan
// base_url oleh validasiBaseURLProvider — fungsi ini hanya menilai
// pasangan relaynya.
func (h *Handlers) validasiPasanganRelay(w http.ResponseWriter, r *http.Request, poolID *string, baseURL string) bool {
	if poolID == nil || *poolID == "" || h.egressRepo == nil {
		return true
	}
	px, err := h.egressRepo.ProxyURLDiagnostik(r.Context(), *poolID)
	if err != nil {
		return true
	}
	if err := periksaPasanganRelayURL(px.Reveal(), baseURL); err != nil {
		httpx.BadRequest(w, r, "relay_target_forbidden", err.Error())
		return false
	}
	return true
}

// periksaPasanganRelayURL adalah inti B-1304 atas URL pool yang sudah
// diketahui: mengembalikan galat PeriksaTujuanRelay bila pool adalah
// relay generik (Deno/Worker) dan base_url tidak lolos; nil untuk
// pasangan sah, pool non-relay, dan base_url yang tidak terurai
// (kesahihan base_url ditegakkan validasi lain, seperti sebelumnya).
func periksaPasanganRelayURL(poolURL, baseURL string) error {
	kelas, _ := security.KlasifikasiRelay(poolURL)
	if kelas != security.RelayDeno && kelas != security.RelayWorker {
		return nil
	}
	u, err := url.Parse(baseURL)
	if err != nil {
		return nil
	}
	return security.PeriksaTujuanRelay(u)
}

// validasiPasanganKredensialProvider memeriksa base_url efektif BARU
// sebuah provider melawan pool egress yang terikat pada
// kredensial-kredensialnya (Putaran #53). Pemeriksaan B-1304 di
// updateProvider hanya menilai pool tingkat provider; tanpa pemeriksaan
// ini, urutan "ikat pool relay ke kredensial (sah di port 443), lalu
// ubah base_url provider ke port non-443" menyimpan pasangan yang pasti
// gagal saat pemakaian — persis keadaan yang dilarang B-1304, dicapai
// lewat dua operasi yang masing-masing sah. Setiap pool berbeda
// divalidasi sekali dengan pesan penolakan yang sama.
func (h *Handlers) validasiPasanganKredensialProvider(w http.ResponseWriter, r *http.Request, providerID, baseURL string) bool {
	if h.credentialRepo == nil {
		return true
	}
	creds, err := h.credentialRepo.List(r.Context(), providerID)
	if err != nil {
		mapRepoError(w, r, err, "kredensial")
		return false
	}
	terlihat := map[string]bool{}
	for _, c := range creds {
		if c.EgressPoolID == nil || *c.EgressPoolID == "" || terlihat[*c.EgressPoolID] {
			continue
		}
		terlihat[*c.EgressPoolID] = true
		if !h.validasiPasanganRelay(w, r, c.EgressPoolID, baseURL) {
			return false
		}
	}
	return true
}

// validasiPasanganPoolBerubah memeriksa URL pool BARU melawan base_url
// setiap provider dan kredensial yang sedang memakai pool itu
// (Putaran #53). Mengganti URL pool — mis. dari proxy maju menjadi
// relay generik — mengubah kelas pasangan yang SUDAH terikat; pasangan
// yang akan rusak wajib ditolak di sini dengan pesan B-1304 yang sama,
// bukan meledak pada permintaan pertama sesudah perubahan.
func (h *Handlers) validasiPasanganPoolBerubah(w http.ResponseWriter, r *http.Request, poolID, urlBaru string) bool {
	ctx := r.Context()
	baseByProvider := map[string]string{}
	provs, err := h.providerRepo.ListByEgressPool(ctx, poolID)
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return false
	}
	for _, p := range provs {
		baseByProvider[p.ID] = p.BaseURL
		if err := periksaPasanganRelayURL(urlBaru, p.BaseURL); err != nil {
			httpx.BadRequest(w, r, "relay_target_forbidden", err.Error())
			return false
		}
	}
	if h.credentialRepo == nil {
		return true
	}
	creds, err := h.credentialRepo.ListByEgressPool(ctx, poolID)
	if err != nil {
		mapRepoError(w, r, err, "kredensial")
		return false
	}
	for _, c := range creds {
		base, ok := baseByProvider[c.ProviderID]
		if !ok {
			prov, err := h.providerRepo.Get(ctx, c.ProviderID)
			if err != nil {
				mapRepoError(w, r, err, "provider")
				return false
			}
			base = prov.BaseURL
			baseByProvider[c.ProviderID] = base
		}
		if err := periksaPasanganRelayURL(urlBaru, base); err != nil {
			httpx.BadRequest(w, r, "relay_target_forbidden", err.Error())
			return false
		}
	}
	return true
}

// validasiBatasProvider menolak batas provider terisi yang tidak positif
// (B-1897): NULL/absen sah berarti tanpa batas, tetapi 0/negatif dibaca
// tidak konsisten oleh konsumen (guard mensyaratkan > 0, gateway membaca
// <= 0 sebagai tanpa batas, router mengecualikan) dan kini juga ditolak
// CHECK migrasi 0033. Menulis 400 invalid_limit menyebut field-nya.
func validasiBatasProvider(w http.ResponseWriter, r *http.Request, req createProviderReq) bool {
	for _, f := range []struct {
		nama  string
		nilai *int
	}{
		{"rate_limit_rpm", req.RateLimitRPM.Nilai},
		{"rate_limit_tpm", req.RateLimitTPM.Nilai},
		{"max_concurrent", req.MaxConcurrent.Nilai},
	} {
		if f.nilai != nil && *f.nilai <= 0 {
			httpx.BadRequest(w, r, "invalid_limit", f.nama+" harus lebih besar dari 0 bila diisi; kosongkan untuk tanpa batas")
			return false
		}
	}
	return true
}

func (h *Handlers) createProvider(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var req createProviderReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}
	if !validasiBatasProvider(w, r, req) {
		return
	}

	// base_url divalidasi SAAT DISIMPAN, bukan baru ketahuan salah saat
	// adapter dibangun atau kunci dikirim (audit3 V-EO-10).
	if !h.validasiBaseURLProvider(w, r, req.BaseURL, false) {
		return
	}

	// Pasangan pool relay + base_url divalidasi saat pemasangan juga
	// (B-1304): pool relay generik tidak bisa melayani tujuan non-https
	// atau berport selain 443.
	if !h.validasiPasanganRelay(w, r, req.EgressPoolID.Nilai, req.BaseURL) {
		return
	}

	// Normalisasi input agar toleran terhadap variasi UI dan ramah pengguna:
	// 1. Kind: "openai-compatible" dinormalisasi menjadi "openai_compatible"
	req.Kind = strings.TrimSpace(req.Kind)
	if req.Kind == "openai-compatible" {
		req.Kind = "openai_compatible"
	}
	// 2. Name: Bersihkan spasi, konversi ke huruf kecil, dan ganti spasi dengan strip
	req.Name = strings.TrimSpace(strings.ToLower(req.Name))
	req.Name = strings.ReplaceAll(req.Name, " ", "-")

	params := upstream.CreateProviderParams{
		Name:          req.Name,
		DisplayName:   req.DisplayName,
		Kind:          req.Kind,
		BaseURL:       req.BaseURL,
		Enabled:       req.Enabled,
		Priority:      req.Priority,
		Weight:        req.Weight,
		TimeoutMS:     req.TimeoutMS,
		MaxRetries:    req.MaxRetries,
		RateLimitRPM:  req.RateLimitRPM.Nilai,
		RateLimitTPM:  req.RateLimitTPM.Nilai,
		MaxConcurrent: req.MaxConcurrent.Nilai,
		EgressPoolID:  req.EgressPoolID.Nilai,
		SystemAsUser:  req.SystemAsUser,
		Metadata:      normalisasiMetadataProvider(req.Metadata),
	}

	var p *upstream.Provider
	err := repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txRepo := h.providerRepo.WithQuerier(q)
		var err error
		p, err = txRepo.Create(ctx, params)
		if err != nil {
			return err
		}
		return h.writeAuditTx(ctx, q, r, "create", "provider", p.ID, map[string]any{"name": p.Name})
	})
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	_ = h.respond(w, r, http.StatusCreated, toProviderDTO(p))
}

func (h *Handlers) updateProvider(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// Isolasi BYOK: pastikan pemanggil adalah pemilik provider atau Super Admin
	pAda, err := h.authorizeProviderAccess(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	var req createProviderReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}
	// B-647: normalisasi SEBELUM pemeriksaan no_changes B-469 di
	// bawah — metadata null yang dinormalkan menjadi {} lalu
	// dibandingkan secara semantik dengan yang tersimpan, jadi
	// PUT null atas metadata yang sudah {} adalah no_changes.
	req.Metadata = normalisasiMetadataProvider(req.Metadata)
	if !validasiBatasProvider(w, r, req) {
		return
	}

	// Sama seperti pembuatan: base_url baru divalidasi sebelum disimpan
	// (audit3 V-EO-10).
	if req.BaseURL != "" && !h.validasiBaseURLProvider(w, r, req.BaseURL, pAda.IsBYOK) {
		return
	}

	var params upstream.UpdateProviderParams
	if req.Name != "" {
		nameNorm := strings.TrimSpace(strings.ToLower(req.Name))
		nameNorm = strings.ReplaceAll(nameNorm, " ", "-")
		params.Name = &nameNorm
	}
	if req.DisplayName != "" {
		params.DisplayName = &req.DisplayName
	}
	if req.Kind != "" {
		kindNorm := strings.TrimSpace(req.Kind)
		if kindNorm == "openai-compatible" {
			kindNorm = "openai_compatible"
		}
		params.Kind = &kindNorm
	}
	if req.BaseURL != "" {
		params.BaseURL = &req.BaseURL
	}
	params.Enabled = req.Enabled
	params.SystemAsUser = req.SystemAsUser
	params.Priority = req.Priority
	params.Weight = req.Weight
	params.TimeoutMS = req.TimeoutMS
	params.MaxRetries = req.MaxRetries
	// B-632: null eksplisit atas field Opt berarti Clear (kosongkan
	// ke NULL); kunci absen berarti biarkan. Pola yang sama dengan
	// egress_pool_id "" → Clear di bawah, hanya saja null kini juga
	// dikenali — *int/*string polos sebelumnya melebur keduanya.
	if req.RateLimitRPM.Disebut {
		if req.RateLimitRPM.Nilai == nil {
			params.RateLimitRPM = upstream.Clear[int]()
		} else {
			params.RateLimitRPM = upstream.Set(*req.RateLimitRPM.Nilai)
		}
	}
	if req.RateLimitTPM.Disebut {
		if req.RateLimitTPM.Nilai == nil {
			params.RateLimitTPM = upstream.Clear[int]()
		} else {
			params.RateLimitTPM = upstream.Set(*req.RateLimitTPM.Nilai)
		}
	}
	if req.MaxConcurrent.Disebut {
		if req.MaxConcurrent.Nilai == nil {
			params.MaxConcurrent = upstream.Clear[int]()
		} else {
			params.MaxConcurrent = upstream.Set(*req.MaxConcurrent.Nilai)
		}
	}
	if req.EgressPoolID.Disebut {
		if req.EgressPoolID.Nilai == nil || *req.EgressPoolID.Nilai == "" {
			params.EgressPoolID = upstream.Clear[string]()
		} else {
			params.EgressPoolID = upstream.Set(*req.EgressPoolID.Nilai)
		}
	}

	// B-1304: bila permintaan ini mengubah salah satu sisi pasangan
	// (pool disebut atau base_url disebut), pasangan EFEKTIF sesudah
	// ubahan divalidasi sebagai pasangan relay — sisi yang tidak
	// disebut diambil dari keadaan tersimpan.
	if req.EgressPoolID.Disebut || req.BaseURL != "" {
		poolEfektif := pAda.EgressPoolID
		if req.EgressPoolID.Disebut {
			poolEfektif = req.EgressPoolID.Nilai
		}
		baseEfektif := pAda.BaseURL
		if req.BaseURL != "" {
			baseEfektif = req.BaseURL
		}
		if !h.validasiPasanganRelay(w, r, poolEfektif, baseEfektif) {
			return
		}
		// Putaran #53: base_url yang BERUBAH juga menggeser pasangan
		// efektif kredensial provider ini yang memakai pool sendiri —
		// pool mereka tidak tercakup pemeriksaan pool provider di atas.
		if req.BaseURL != "" && baseEfektif != pAda.BaseURL {
			if !h.validasiPasanganKredensialProvider(w, r, id, baseEfektif) {
				return
			}
		}
	}
	params.Metadata = req.Metadata

	// B-469: field yang disebut dengan nilai yang PERSIS sama
	// dengan yang tersimpan bukan perubahan — tolak no_changes
	// sejajar params kosong, supaya audit "update", siraman
	// egress/rename, dan tulisan DB tidak terjadi untuk no-op.
	// Perbandingan berjalan atas params hasil normalisasi handler
	// (nama/kind ternormalisasi) melawan pAda dari pemeriksaan
	// akses. Metadata dibandingkan secara semantik JSON.
	disebut := params.Name != nil || params.DisplayName != nil || params.Kind != nil ||
		params.BaseURL != nil || req.Enabled != nil || req.SystemAsUser != nil || req.Priority != nil || req.Weight != nil ||
		req.TimeoutMS != nil || req.MaxRetries != nil || params.RateLimitRPM.Set ||
		params.RateLimitTPM.Set || params.MaxConcurrent.Set || params.EgressPoolID.Set ||
		req.Metadata != nil
	if disebut &&
		samaBilaDisebut(params.Name, &pAda.Name) &&
		samaBilaDisebut(params.DisplayName, &pAda.DisplayName) &&
		samaBilaDisebut(params.Kind, &pAda.Kind) &&
		samaBilaDisebut(params.BaseURL, &pAda.BaseURL) &&
		samaBilaDisebut(req.Enabled, &pAda.Enabled) &&
		samaBilaDisebut(req.SystemAsUser, &pAda.SystemAsUser) &&
		samaBilaDisebut(req.Priority, &pAda.Priority) &&
		samaBilaDisebut(req.Weight, &pAda.Weight) &&
		samaBilaDisebut(req.TimeoutMS, &pAda.TimeoutMS) &&
		samaBilaDisebut(req.MaxRetries, &pAda.MaxRetries) &&
		optSama(params.RateLimitRPM.Set, params.RateLimitRPM.Value, pAda.RateLimitRPM) &&
		optSama(params.RateLimitTPM.Set, params.RateLimitTPM.Value, pAda.RateLimitTPM) &&
		optSama(params.MaxConcurrent.Set, params.MaxConcurrent.Value, pAda.MaxConcurrent) &&
		optSamaUUID(params.EgressPoolID.Set, params.EgressPoolID.Value, pAda.EgressPoolID) &&
		(req.Metadata == nil || jsonSamaSemantik(req.Metadata, pAda.Metadata)) {
		mapRepoError(w, r, upstream.ErrNoChanges, "provider")
		return
	}

	var p *upstream.Provider
	err = repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txRepo := h.providerRepo.WithQuerier(q)
		var err error
		p, err = txRepo.Update(ctx, id, params)
		if err != nil {
			return err
		}
		return h.writeAuditTx(ctx, q, r, "update", "provider", p.ID, map[string]any{"name": p.Name})
	})
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	// B-392: mengganti egress_pool_id provider mengubah jalur
	// egress yang melayani jawaban, tetapi sidik rute di kunci
	// cache tidak memuat pool kandidat — kunci tidak berubah
	// dengan sendirinya, jadi cache WAJIB dikosongkan di sini,
	// sejajar mutasi egress pool dan ikatan pool kredensial yang
	// sudah lebih dulu memanggilnya. Field lain di updateProvider
	// mengubah sidik rute (nama/kind/base_url/prioritas/bobot)
	// atau tidak menyentuh konteks jawaban, jadi flush dibatasi
	// pada body yang menyebut egress_pool_id.
	//
	// B-476: NAMA provider adalah pengecualian kedua atas dalil
	// "nama mengubah sidik sendiri". Sidik rute memang memuat NAMA
	// MODEL hulu, bukan nama provider — sementara resolusi project
	// Code Assist di factory memilih jalur berdasarkan substring
	// "antigravity" pada NAMA PROVIDER (selain base URL). Mengganti
	// nama provider dengan/tanpa substring itu mengubah project
	// yang melayani jawaban untuk sidik yang sama persis, jadi
	// rename yang benar-benar mengubah nama wajib menyiram juga.
	// Rename adalah aksi admin yang langka; biaya siraman penuh
	// sebanding. Nama yang sama sesudah normalisasi (params.Name
	// menunjuk nilai yang sama dengan pAda.Name) tidak menyiram.
	// B-1267: system_as_user adalah pengecualian ketiga. Membalik
	// sakelar ini mengubah BENTUK terjemahan permintaan yang melayani
	// jawaban (systemInstruction vs pesan user terdepan) pada permukaan
	// Antigravity, tetapi sidik rute tidak memuat setelan provider ini —
	// kunci cache tidak berubah dengan sendirinya, jadi balikan yang
	// benar-benar mengubah nilai wajib menyiram juga, sejajar dua
	// pengecualian di atas. Menyebut nilai yang sama tidak menyiram
	// (dan sudah ditolak no_changes B-469 di atas).
	if req.EgressPoolID.Disebut || (params.Name != nil && *params.Name != pAda.Name) ||
		(req.SystemAsUser != nil && *req.SystemAsUser != pAda.SystemAsUser) {
		h.kosongkanCacheRespons(ctx)
	}

	_ = h.respond(w, r, http.StatusOK, toProviderDTO(p))
}

func (h *Handlers) deleteProvider(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// Isolasi BYOK: pastikan pemanggil berhak mengakses provider ini
	if _, err := h.authorizeProviderAccess(ctx, id); err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	err := repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txRepo := h.providerRepo.WithQuerier(q)
		if err := txRepo.Delete(ctx, id); err != nil {
			return err
		}
		if err := hapusPolimorfikTx(ctx, q, policy.ScopeProvider, id); err != nil {
			return err
		}
		return h.writeAuditTx(ctx, q, r, "delete", "provider", id, nil)
	})
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}
	h.invalidateKebijakanPolimorfik(ctx)
	if h.priceCache != nil {
		h.priceCache.Invalidate()
	}
	h.invalidateContentFilters()
	h.kosongkanCacheRespons(ctx)

	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "deleted"})
}

func (h *Handlers) toggleProvider(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// Isolasi BYOK: pastikan pemanggil berhak mengakses provider ini
	pAda, err := h.authorizeProviderAccess(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	enabled, err := decodeToggleEnabled(r)
	if err != nil {
		tolakToggle(w, r, err)
		return
	}

	// B-469: toggle ke keadaan yang SUDAH berlaku adalah no-op —
	// jawab keadaan tersimpan tanpa transaksi & tanpa audit
	// "toggle" (provider yang dimuat pemeriksaan akses adalah
	// keadaan yang sama yang akan ditulis SetEnabled).
	if pAda.Enabled == enabled {
		_ = h.respond(w, r, http.StatusOK, toProviderDTO(pAda))
		return
	}

	var p *upstream.Provider
	err = repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txRepo := h.providerRepo.WithQuerier(q)
		var err error
		p, err = txRepo.SetEnabled(ctx, id, enabled)
		if err != nil {
			return err
		}
		return h.writeAuditTx(ctx, q, r, "toggle", "provider", id, map[string]any{"enabled": enabled})
	})
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	_ = h.respond(w, r, http.StatusOK, toProviderDTO(p))
}

func (h *Handlers) listProviderHealthChecks(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// LS-03: ?limit= dibaca tervalidasi seperti daftar lain
	// (limitQueryAtau400); sebelumnya diabaikan diam-diam.
	limit, ok := limitQueryAtau400(w, r)
	if !ok {
		return
	}

	// Isolasi BYOK: pastikan pemanggil berhak mengakses provider ini
	if _, err := h.authorizeProviderAccess(ctx, id); err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	page := repo.Page{
		Limit:  limit,
		Cursor: r.URL.Query().Get("cursor"),
	}

	items, next, err := h.providerRepo.ListHealthChecks(ctx, id, page)
	if err != nil {
		mapRepoError(w, r, err, "health checks")
		return
	}

	checks := make([]HealthCheckDTO, 0, len(items))
	for _, chk := range items {
		checks = append(checks, toHealthCheckDTO(chk))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[HealthCheckDTO]{
		Items:      checks,
		NextCursor: next,
	})
}

func (h *Handlers) probeProvider(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// Isolasi BYOK: pastikan pemanggil berhak mengakses provider ini
	p, err := h.authorizeProviderAccess(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	if h.factory == nil {
		tidakTersedia(w, r, "factory_unavailable", "pabrik provider tidak tersedia")
		return
	}

	adapter, err := h.factory.ProviderFor(ctx, p)
	if err != nil {
		h.gagalHulu(w, r, "gagal menyiapkan adapter untuk probe provider", "adapter_error",
			"Gagal menyiapkan adapter provider untuk pemeriksaan kesehatan", err)
		return
	}

	timeout := time.Duration(p.TimeoutMS) * time.Millisecond
	if timeout <= 0 {
		timeout = 10 * time.Second
	}
	chkCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	result := adapter.HealthCheck(chkCtx)
	latMS := int(result.Latency.Milliseconds())

	status := "unhealthy"
	if result.Healthy {
		status = "healthy"
	}

	sanitizedErr := webhooks.SanitizeErrorMessage(result.ErrorMessage)
	var sc *int
	if result.StatusCode > 0 {
		val := result.StatusCode
		sc = &val
	}

	_ = h.providerRepo.RecordHealth(ctx, id, upstream.HealthReport{
		Status:       status,
		LatencyMS:    &latMS,
		StatusCode:   sc,
		ErrorKind:    string(result.ErrorKind),
		ErrorMessage: sanitizedErr,
	})

	// 5.8: Tulis catatan audit untuk probe provider karena memicu panggilan jaringan keluar nyata
	h.writeAudit(ctx, r, "probe", "provider", id, map[string]any{
		"status":     status,
		"latency_ms": latMS,
		"healthy":    result.Healthy,
	})

	_ = h.respond(w, r, http.StatusOK, ProbeProviderResponse{
		Status:    status,
		LatencyMS: latMS,
		Error:     sanitizedErr,
	})
}
