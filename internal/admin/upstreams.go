package admin

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/database/seed"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/observability"
	"github.com/NexGen-X/Route-X/internal/providers"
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

// modelLifecycle adalah metadata siklus hidup model SEBAGAIMANA disediakan
// respons discovery upstream (B-089). Hanya field yang benar-benar dikirim
// upstream yang diisi — gateway tidak menebak status untuk vendor yang
// tidak menyediakannya.
type modelLifecycle struct {
	Status           string
	ShutdownDate     string
	ReplacementModel string
}

// ada melaporkan apakah upstream menyediakan metadata lifecycle apa pun.
func (l *modelLifecycle) ada() bool {
	return l != nil && (l.Status != "" || l.ShutdownDate != "" || l.ReplacementModel != "")
}

// usang melaporkan apakah metadata ini menandai model sebagai usang /
// terjadwal mati: status yang dikenal sebagai penanda akhir masa, atau
// adanya tanggal shutdown. Model usang TIDAK dinonaktifkan otomatis —
// deprecated_at dan metadata adalah peringatan untuk operator, dan
// gateway tetap melayaninya (keputusan eksplisit B-089; menonaktifkan
// adalah keputusan operator, bukan tebakan gateway).
func (l *modelLifecycle) usang() bool {
	if l == nil {
		return false
	}
	if l.ShutdownDate != "" {
		return true
	}
	switch strings.ToLower(strings.TrimSpace(l.Status)) {
	case "deprecated", "shutdown", "sunset", "retired", "decommissioned", "end_of_life", "eol":
		return true
	}
	return false
}

// aktif melaporkan apakah metadata ini secara eksplisit menyatakan model
// MASIH hidup: metadata benar-benar disediakan upstream dan tidak
// menandai usang. Dipakai memulihkan deprecated_at yang terlanjur
// terpasang (B-207) — hanya bukti positif dari upstream yang boleh
// membersihkannya. Ketiadaan lifecycle BUKAN bukti apa pun: vendor yang
// tidak mengirim lifecycle tidak menyimpulkan modelnya hidup atau mati.
func (l *modelLifecycle) aktif() bool {
	return l.ada() && !l.usang()
}

// modelDiscovery adalah satu model hasil discovery beserta bukti upstream
// yang menyertainya: lifecycle (bila disediakan) dan kapabilitas yang
// DITURUNKAN DARI BUKTI respons (bukan tebakan nama — B-116 butir 9).
// Capabilities nil berarti upstream tidak menyediakan bukti kapabilitas.
type modelDiscovery struct {
	ID           string
	DisplayName  string
	Lifecycle    *modelLifecycle
	Capabilities []string
}

// metadataSyncModel menggabungkan metadata lifecycle + asal kapabilitas ke
// metadata model yang sudah ada, TANPA menghapus kunci lain milik operator.
// existing yang rusak/tidak terurai diperlakukan sebagai objek kosong —
// data lifecycle dari upstream tidak boleh hilang gara-gara metadata lama.
func metadataSyncModel(existing []byte, lc *modelLifecycle, capsSource string) []byte {
	obj := map[string]any{}
	if len(existing) > 0 {
		_ = json.Unmarshal(existing, &obj)
		if obj == nil {
			obj = map[string]any{}
		}
	}
	if lc != nil && lc.ada() {
		obj["lifecycle_source"] = "upstream_discovery"
		if lc.Status != "" {
			obj["lifecycle_status"] = lc.Status
		}
		if lc.ShutdownDate != "" {
			obj["lifecycle_shutdown_date"] = lc.ShutdownDate
		}
		if lc.ReplacementModel != "" {
			obj["lifecycle_replacement_model"] = lc.ReplacementModel
		}
	}
	if capsSource != "" {
		obj["capabilities_source"] = capsSource
	}
	out, err := json.Marshal(obj)
	if err != nil {
		return existing
	}
	return out
}

type openAIModelDiscoveryItem struct {
	ID string `json:"id"`
	// Field lifecycle gaya Intern-AI / OpenAI-compatible (B-089): tidak
	// semua vendor mengirimnya; yang tidak mengirim membiarkannya kosong
	// dan gateway tidak mengarangnya.
	Status           string `json:"status"`
	ShutdownDate     string `json:"shutdown_date"`
	ReplacementModel string `json:"replacement_model"`
}

type openAIModelDiscoveryResponse struct {
	Data []openAIModelDiscoveryItem `json:"data"`
	// Paginasi kursor gaya Anthropic (B-206): has_more/last_id hanya
	// dikirim dialek yang memang berkursor; vendor OpenAI-compatible
	// polos membiarkannya kosong dan gateway tidak mengarangnya.
	HasMore bool   `json:"has_more"`
	LastID  string `json:"last_id"`
}

type ollamaModelDiscoveryItem struct {
	Name  string `json:"name"`
	Model string `json:"model"`
}

type ollamaModelDiscoveryResponse struct {
	Models []ollamaModelDiscoveryItem `json:"models"`
}

type googleModelItem struct {
	Name string `json:"name"`
	// DisplayName dibaca kedua cabang Google sejak B-1386 (sebelumnya
	// terurai tetapi tak pernah dipakai — model Google selalu lahir
	// display_name = model_id, dan jalur pemulihan nama B-157 tak
	// pernah bisa pulih di jalur ini).
	DisplayName string `json:"displayName"`
	// SupportedGenerationMethods adalah bukti kapabilitas dari API Google
	// sendiri (B-116 butir 9): "generateContent" → text, "embedContent" →
	// embeddings. Kosong berarti upstream tidak menyatakannya.
	SupportedGenerationMethods []string `json:"supportedGenerationMethods"`
}

// kapabilitasGoogle menurunkan kapabilitas kanonik dari metode generasi
// yang dinyatakan API Google untuk model ini. Metode lain (countTokens,
// predict, dst.) tidak punya padanan kapabilitas di skema Route-X dan
// sengaja tidak dipetakan.
func kapabilitasGoogle(methods []string) []string {
	var caps []string
	for _, m := range methods {
		switch m {
		case "generateContent":
			if !slices.Contains(caps, upstream.CapText) {
				caps = append(caps, upstream.CapText)
			}
		case "embedContent", "batchEmbedContents":
			if !slices.Contains(caps, upstream.CapEmbeddings) {
				caps = append(caps, upstream.CapEmbeddings)
			}
		}
	}
	return caps
}

type googleModelDiscoveryResponse struct {
	Models []googleModelItem `json:"models"`
	// NextPageToken adalah kursor paginasi Gemini (B-206); kosong
	// berarti halaman terakhir.
	NextPageToken string `json:"nextPageToken"`
}

// maksPesanGalatDiscovery membatasi panjang error.message upstream
// yang dicatat agar satu penolakan tidak membanjiri log.
const maksPesanGalatDiscovery = 512

// pesanGalatDiscovery mengekstrak field error.message dari body
// galat upstream dan menyaring kredensial yang dikirim sebelum
// hasilnya dicatat (B-1246) — pola yang sama dengan KuotaHTTPError
// di internal/oauth/kuota.go (B-268): hanya field message yang
// diambil, body mentah tidak diteruskan, dan setiap kemunculan
// kredensial diganti penanda saring. Hasil kosong berarti tidak
// ada pesan yang bisa dipertanggungjawabkan untuk dicatat.
func pesanGalatDiscovery(body []byte, kredensial string) string {
	var errBody struct {
		Error struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if json.Unmarshal(body, &errBody) != nil {
		return ""
	}
	pesan := strings.TrimSpace(errBody.Error.Message)
	if pesan == "" {
		return ""
	}
	if kredensial != "" {
		pesan = strings.ReplaceAll(pesan, "Bearer "+kredensial, "Bearer [REDACTED]")
		pesan = strings.ReplaceAll(pesan, kredensial, "[REDACTED]")
	}
	if r := []rune(pesan); len(r) > maksPesanGalatDiscovery {
		pesan = string(r[:maksPesanGalatDiscovery])
	}
	return pesan
}

// syncProviderModels menarik katalog model langsung dari discovery endpoint upstream
// (/v1/models, /api/tags untuk Ollama, atau v1beta/models untuk Google Gemini) dan mendaftarkannya ke database secara idempoten.
func (h *Handlers) syncProviderModels(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// 1. Otorisasi akses provider (termasuk proteksi multi-tenant BYOK)
	p, err := h.authorizeProviderAccess(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	// 2. Validasi base_url tersimpan SEBELUM kredensial apa pun disiapkan:
	// sync mengirim kunci provider ke URL ini, dan versi lama tidak pernah
	// memvalidasinya — kunci melintas via HTTP polos ke URL yang tidak
	// pernah diperiksa bentuknya (audit3 V-EO-09). Kebijakannya sama dengan
	// jalur inferensi: BYOK paling ketat, operator mengikuti factory.
	ssrfPolicy := security.DefaultSSRFPolicy()
	if !p.IsBYOK && h.factory != nil {
		ssrfPolicy = h.factory.SSRFPolicy()
	}
	if err := security.ValidateBaseURL(p.BaseURL, ssrfPolicy); err != nil {
		httpx.BadRequest(w, r, "invalid_base_url", "base_url provider ditolak: "+err.Error())
		return
	}

	// 3. Ambil kredensial aktif jika ada dan dekripsi API key.
	//
	// Kegagalan mengambil kredensial TIDAK lagi ditelan (B-118): versi lama
	// meneruskan discovery TANPA API key pada setiap kegagalan Active —
	// termasuk keadaan "provider punya kredensial tetapi tidak satu pun
	// aktif", pola senyap yang sama dengan akar B-103 di jalur request.
	// Operator lalu melihat sync berjalan (atau hasil katalog publik) tanpa
	// tahu kredensialnya tidak dipakai. Kini keadaannya dibedakan persis
	// seperti pabrik adapter gateway (factory B-103):
	//   - punya kredensial, tak satu pun aktif → sync GAGAL eksplisit 409;
	//   - tidak pernah punya kredensial sama sekali → mode lokal tanpa
	//     key memang sah (Ollama/vLLM/LM Studio tanpa autentikasi);
	//   - kegagalan baca lain (dekripsi, database) → gagal eksplisit 500,
	//     bukan discovery tanpa key yang menyamar sebagai sukses.
	var apiKey string
	activeCred, credErr := h.credentialRepo.Active(ctx, p.ID)
	switch {
	case credErr == nil && activeCred != nil:
		apiKey = activeCred.Secret.Reveal()
	case credErr != nil && errors.Is(credErr, repo.ErrNotFound):
		ada, herr := h.credentialRepo.HasCredentials(ctx, p.ID)
		if herr != nil {
			h.gagalInternal(w, r, "keberadaan kredensial provider tidak bisa diperiksa untuk sinkronisasi model", herr)
			return
		}
		if ada {
			httpx.WriteError(w, r, http.StatusConflict, httpx.ErrTypeInvalidRequest, "provider_credentials_inactive",
				fmt.Sprintf("provider %q punya kredensial tetapi tidak satu pun aktif "+
					"(semua dinonaktifkan atau kedaluwarsa); sinkronisasi model tidak diteruskan tanpa kredensial", p.Name))
			return
		}
		// Tidak pernah punya kredensial: mode lokal tanpa API key.
	case credErr != nil:
		h.gagalInternal(w, r, "kredensial provider tidak bisa diambil untuk sinkronisasi model", credErr)
		return
	}

	// 4. Selesaikan egress provider SEBELUM klien discovery dibuat
	// (B-205): pool provider yang dipatok WAJIB dipakai jalur sync —
	// mengabaikannya mengeluarkan kredensial dari IP server melewati
	// kebijakan egress operator, dan provider yang hanya terjangkau
	// lewat pool sync-nya pasti gagal. Kegagalan memuat pool adalah
	// kegagalan eksplisit, bukan alasan jatuh ke koneksi langsung.
	proxyURL, err := h.egressSync(ctx, p, activeCred)
	if err != nil {
		h.gagalInternal(w, r, "egress provider tidak bisa diselesaikan untuk sinkronisasi model", err)
		return
	}

	// 5. Siapkan HTTP client dengan kebijakan SSRF wajib

	httpClient, err := providers.NewHTTPClient(providers.ClientConfig{
		Timeout:             15 * time.Second,
		SSRFPolicy:          ssrfPolicy,
		ProxyURL:            proxyURL,
		MaxIdleConnsPerHost: 2,
	}, false)
	if err != nil {
		h.gagalInternal(w, r, "gagal membuat klien HTTP discovery model", err)
		return
	}

	// 6. Susun discovery URL berdasarkan dialek provider
	var discoveryURL string
	var isiBody string
	method := http.MethodGet
	lowerKind := strings.ToLower(p.Kind)
	lowerName := strings.ToLower(p.Name)
	trimmedBase := strings.TrimRight(p.BaseURL, "/")
	isAntigravity := strings.Contains(trimmedBase, "cloudcode-pa.googleapis.com") || strings.Contains(lowerName, "antigravity")
	isGoogle := lowerKind == "google" || strings.Contains(trimmedBase, "generativelanguage.googleapis.com")

	if isAntigravity {
		method = http.MethodPost
		discoveryURL = trimmedBase + "/v1internal:fetchAvailableModels"
		if !strings.HasPrefix(discoveryURL, "http") {
			discoveryURL = "https://daily-cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels"
		}
		// Project Code Assist (B-157): daftar model upstream bersifat
		// project-scoped — tanpa project, jawabannya hanya himpunan
		// generik dan model tergating-project tidak pernah terlihat.
		// Project diselesaikan dari sesi OAuth kredensial aktif (tersimpan
		// atau backfill sekali lewat loadCodeAssist); kegagalan resolusi
		// membiarkan body kosong seperti perilaku lama.
		isiBody = "{}"
		if project := h.projectCodeAssistSync(ctx, p, activeCred, apiKey); project != "" {
			if b, merr := json.Marshal(map[string]string{"project": project}); merr == nil {
				isiBody = string(b)
			}
		}
	} else if isGoogle {
		// URL discovery Google diturunkan dari base URL provider
		// (B-206): versi lama mengeraskan host
		// generativelanguage.googleapis.com sehingga provider Google
		// ber-base-URL kustom malah mengirim kuncinya ke host resmi.
		// Bentuk jalurnya sama dengan adapter google ("/v1beta/models"
		// di atas base URL terkonfigurasi).
		discoveryURL = trimmedBase + "/v1beta/models"
	} else if lowerKind == "ollama" || strings.Contains(lowerName, "ollama") {
		discoveryURL = trimmedBase + "/api/tags"
	} else if strings.HasSuffix(trimmedBase, "/v1") {
		discoveryURL = trimmedBase + "/models"
	} else {
		discoveryURL = trimmedBase + "/v1/models"
	}

	// buatReq menyusun permintaan discovery untuk satu URL halaman;
	// header dan autentikasi identik di setiap halaman.
	buatReq := func(urlHalaman string) (*http.Request, error) {
		var body io.Reader
		if isiBody != "" {
			body = strings.NewReader(isiBody)
		}
		rq, err := http.NewRequestWithContext(ctx, method, urlHalaman, body)
		if err != nil {
			return nil, err
		}
		rq.Header.Set("Accept", "application/json")
		if isAntigravity {
			// User-Agent hub adalah penentu katalog fetchAvailableModels
			// (B-157 tahap 4): nilai lain menerima himpunan generik.
			rq.Header.Set("User-Agent", providers.AntigravityHubUserAgent)
			rq.Header.Set("Content-Type", "application/json")
		} else {
			rq.Header.Set("User-Agent", "Route-X-Discovery/1.0")
		}
		if apiKey != "" {
			if isAntigravity || strings.HasPrefix(apiKey, "ya29.") || strings.HasPrefix(apiKey, "Bearer ") {
				rq.Header.Set("Authorization", "Bearer "+strings.TrimPrefix(apiKey, "Bearer "))
			} else if lowerKind == "anthropic" {
				rq.Header.Set("x-api-key", apiKey)
				rq.Header.Set("anthropic-version", "2023-06-01")
			} else if lowerKind == "google" || strings.Contains(trimmedBase, "googleapis.com") {
				rq.Header.Set("x-goog-api-key", apiKey)
			} else {
				rq.Header.Set("Authorization", "Bearer "+apiKey)
			}
		}
		return rq, nil
	}

	// ditemukan HANYA boleh memuat model beserta bukti upstreamnya
	// (lifecycle dan kapabilitas terbukti) dari respons yang benar-benar
	// diterima. Kegagalan discovery adalah kegagalan sync dan dilaporkan
	// apa adanya: menutupinya dengan katalog terkurasi membuat upstream
	// 401/5xx/tak terjangkau tampak seperti discovery berhasil dan
	// memasang model karangan sebagai model aktif provider (B-204).
	var ditemukan []modelDiscovery

	// Paginasi discovery (B-206): tanpa parameter ukuran halaman,
	// katalog Anthropic berhenti di ±20 model bawaan dan Google di
	// ±50 — terpotong senyap di tengah pesan sukses. Ukuran maksimum
	// dialek diminta sejak halaman pertama (persis adapter:
	// limit=1000 / pageSize=1000) dan kursor/token diikuti sampai
	// upstream menyatakan habis. Batas jumlah halaman menjaga sync
	// dari upstream yang tokennya tidak pernah habis; melewatinya
	// adalah kegagalan eksplisit, bukan pemotongan senyap berikutnya.
	// Pengecualian Antigravity (B-1245): provider ini beridentitas
	// ganda (kind google + host cloudcode-pa), tetapi method
	// v1internal fetchAvailableModels TIDAK menerima parameter
	// query apa pun — frontend Google menolak pageSize dengan 400.
	// Katalognya kembali utuh dalam satu respons dan tidak
	// berhalaman, jadi cabang Google di bawah mengecualikannya,
	// persis cabang penguraian respons.
	const maksHalamanDiscovery = 100
	kursor := ""
	for halaman := 1; ; halaman++ {
		urlHalaman := discoveryURL
		q := url.Values{}
		switch {
		case isGoogle && !isAntigravity:
			q.Set("pageSize", "1000")
			if kursor != "" {
				q.Set("pageToken", kursor)
			}
		case lowerKind == "anthropic":
			q.Set("limit", "1000")
			if kursor != "" {
				q.Set("after_id", kursor)
			}
		case kursor != "":
			q.Set("after_id", kursor)
		}
		if len(q) > 0 {
			urlHalaman += "?" + q.Encode()
		}

		req, err := buatReq(urlHalaman)
		if err != nil {
			// err adalah *url.Error yang memuat URL tersimpan apa adanya;
			// yang diterima klien hanya pernyataan bahwa URL-nya tidak sah.
			h.logger.WarnContext(ctx, "URL discovery provider tidak sah", "provider_id", p.ID, "error", err)
			httpx.BadRequest(w, r, "invalid_url", "base_url provider tidak membentuk URL discovery yang sah")
			return
		}
		resp, err := httpClient.Do(req)
		if err != nil {
			h.logger.WarnContext(ctx, "panggilan discovery model gagal", "error", webhooks.SanitizeErrorMessage(err.Error()))
			httpx.WriteError(w, r, http.StatusBadGateway, httpx.ErrTypeAPI, "upstream_unreachable", "Gagal menghubungi endpoint discovery provider")
			return
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			mentah, _ := io.ReadAll(io.LimitReader(resp.Body, 8192))
			resp.Body.Close()
			// Diagnosabilitas (B-1246): error.message upstream
			// dicatat SESUDAH disaring dari kredensial yang
			// dikirim — pola KuotaHTTPError di
			// internal/oauth/kuota.go. Body mentah tidak pernah
			// dicatat, dan pesan ke klien tidak berubah.
			attrs := []any{"status", resp.StatusCode}
			if pesan := pesanGalatDiscovery(mentah, apiKey); pesan != "" {
				attrs = append(attrs, "pesan_upstream", pesan)
			}
			h.logger.WarnContext(ctx, "upstream mengembalikan status non-2xx saat discovery model", attrs...)
			httpx.WriteError(w, r, http.StatusBadGateway, httpx.ErrTypeAPI, "upstream_error", fmt.Sprintf("Upstream mengembalikan status %d", resp.StatusCode))
			return
		}
		bodyBytes, readErr := io.ReadAll(io.LimitReader(resp.Body, 5<<20)) // 5MB limit
		resp.Body.Close()
		if readErr != nil {
			h.logger.ErrorContext(ctx, "gagal membaca respons discovery", "error", readErr)
			httpx.InternalError(w, r)
			return
		}

		// 7. Ekstraksi model IDs
		var oaiResp openAIModelDiscoveryResponse
		var ollamaResp ollamaModelDiscoveryResponse
		var googleResp googleModelDiscoveryResponse

		// Provider yang memang berdialek Google diurai dengan struct
		// Google-nya sendiri SEBELUM rantai tebak-bentuk di bawah:
		// bentuk {"models":[{"name":...}]} juga cocok dengan bentuk
		// Ollama, dan urutan lama menyerap respons Gemini sebagai
		// Ollama — awalan "models/" tidak dilepas dan nextPageToken
		// tidak pernah terbaca (paginasi Google mati sebelum mulai).
		googleTerurai := false
		if isGoogle && !isAntigravity && json.Unmarshal(bodyBytes, &googleResp) == nil && len(googleResp.Models) > 0 {
			googleTerurai = true
			for _, item := range googleResp.Models {
				name := strings.TrimSpace(item.Name)
				name = strings.TrimPrefix(name, "models/")
				if name != "" {
					ditemukan = append(ditemukan, modelDiscovery{
						ID:           name,
						DisplayName:  strings.TrimSpace(item.DisplayName),
						Capabilities: kapabilitasGoogle(item.SupportedGenerationMethods),
					})
				}
			}
		}

		var antigravityResp struct {
			Models          map[string]json.RawMessage `json:"models"`
			AgentModelSorts []struct {
				Groups []struct {
					ModelIDs []string `json:"modelIds"`
				} `json:"groups"`
			} `json:"agentModelSorts"`
			CommandModelIds []string            `json:"commandModelIds"`
			TieredModelIds  map[string][]string `json:"tieredModelIds"`
		}

		if isAntigravity && json.Unmarshal(bodyBytes, &antigravityResp) == nil && (len(antigravityResp.Models) > 0 || len(antigravityResp.AgentModelSorts) > 0) {
			// Bentuk respons Antigravity yang teramati tidak menyediakan
			// metadata lifecycle/kapabilitas per model yang bisa
			// dipertanggungjawabkan — yang diambil ID-nya (B-089),
			// ditambah displayName sebagai bukti nama tampilan sejak
			// B-157. Nilai per model diurai longgar (RawMessage):
			// satu nilai berbentuk tak dikenal tidak boleh menggagalkan
			// pengambilan ID seluruh katalog.
			for id, mentah := range antigravityResp.Models {
				d := modelDiscovery{ID: id}
				var info struct {
					DisplayName string `json:"displayName"`
				}
				if json.Unmarshal(mentah, &info) == nil {
					d.DisplayName = strings.TrimSpace(info.DisplayName)
				}
				ditemukan = append(ditemukan, d)
			}
			for _, sort := range antigravityResp.AgentModelSorts {
				for _, g := range sort.Groups {
					for _, id := range g.ModelIDs {
						ditemukan = append(ditemukan, modelDiscovery{ID: id})
					}
				}
			}
			for _, id := range antigravityResp.CommandModelIds {
				ditemukan = append(ditemukan, modelDiscovery{ID: id})
			}
			for _, list := range antigravityResp.TieredModelIds {
				for _, id := range list {
					ditemukan = append(ditemukan, modelDiscovery{ID: id})
				}
			}
		} else if !googleTerurai && json.Unmarshal(bodyBytes, &oaiResp) == nil && len(oaiResp.Data) > 0 {
			for _, item := range oaiResp.Data {
				if trimmed := strings.TrimSpace(item.ID); trimmed != "" {
					d := modelDiscovery{ID: trimmed}
					// Metadata lifecycle hanya ada bila vendor memang
					// mengirimnya (Intern-AI: status/shutdown_date/
					// replacement_model). Vendor OpenAI-compatible lain
					// yang tidak mengirim field ini membiarkan Lifecycle
					// nil — tidak dikarang (B-089).
					lc := &modelLifecycle{
						Status:           strings.TrimSpace(item.Status),
						ShutdownDate:     strings.TrimSpace(item.ShutdownDate),
						ReplacementModel: strings.TrimSpace(item.ReplacementModel),
					}
					if lc.ada() {
						d.Lifecycle = lc
					}
					ditemukan = append(ditemukan, d)
				}
			}
		} else if !googleTerurai && json.Unmarshal(bodyBytes, &ollamaResp) == nil && len(ollamaResp.Models) > 0 {
			// /api/tags Ollama tidak menyediakan lifecycle maupun
			// kapabilitas yang bisa dipertanggungjawabkan — ID saja.
			for _, item := range ollamaResp.Models {
				name := strings.TrimSpace(item.Name)
				if name == "" {
					name = strings.TrimSpace(item.Model)
				}
				if name != "" {
					ditemukan = append(ditemukan, modelDiscovery{ID: name})
				}
			}
		} else if !googleTerurai && json.Unmarshal(bodyBytes, &googleResp) == nil && len(googleResp.Models) > 0 {
			for _, item := range googleResp.Models {
				name := strings.TrimSpace(item.Name)
				name = strings.TrimPrefix(name, "models/")
				if name != "" {
					ditemukan = append(ditemukan, modelDiscovery{
						ID:           name,
						DisplayName:  strings.TrimSpace(item.DisplayName),
						Capabilities: kapabilitasGoogle(item.SupportedGenerationMethods),
					})
				}
			}
		}

		// Kursor halaman berikutnya dari respons yang baru diurai;
		// hanya dialek berkursor yang mengisinya.
		kursorBerikut := ""
		if oaiResp.HasMore && oaiResp.LastID != "" {
			kursorBerikut = oaiResp.LastID
		}
		if googleResp.NextPageToken != "" {
			kursorBerikut = googleResp.NextPageToken
		}
		if kursorBerikut == "" {
			break
		}
		if halaman >= maksHalamanDiscovery {
			h.logger.WarnContext(ctx, "paginasi discovery upstream tidak berhenti", "provider_id", p.ID, "halaman", halaman)
			httpx.WriteError(w, r, http.StatusBadGateway, httpx.ErrTypeAPI, "upstream_error", "Paginasi discovery upstream tidak berhenti; sinkronisasi dibatalkan agar katalog tidak terpasang sebagian")
			return
		}
		kursor = kursorBerikut
	}

	if len(ditemukan) == 0 {
		httpx.BadRequest(w, r, "no_models_found", "Tidak ada model yang ditemukan dalam respons upstream.")
		return
	}

	// Urutkan + dedup menurut ID; duplikat menggabungkan bukti pertama yang
	// tersedia (lifecycle/kapabilitas tidak saling menimpa dengan kekosongan).
	slices.SortFunc(ditemukan, func(a, b modelDiscovery) int { return strings.Compare(a.ID, b.ID) })
	unik := ditemukan[:0]
	for _, d := range ditemukan {
		if len(unik) > 0 && unik[len(unik)-1].ID == d.ID {
			if unik[len(unik)-1].Lifecycle == nil {
				unik[len(unik)-1].Lifecycle = d.Lifecycle
			}
			if len(unik[len(unik)-1].Capabilities) == 0 {
				unik[len(unik)-1].Capabilities = d.Capabilities
			}
			if unik[len(unik)-1].DisplayName == "" {
				unik[len(unik)-1].DisplayName = d.DisplayName
			}
			continue
		}
		unik = append(unik, d)
	}
	ditemukan = unik

	// 8. Simpan model dan pemetaan ke database secara idempoten.
	// Kegagalan per-model DIKUMPULKAN dan dicatat (audit F5): versi lama
	// menelan semuanya lalu menjawab "Berhasil menyinkronkan 0 model"
	// dengan status 200 walau yang gagal adalah penyimpanan lokal.
	var syncedModels []string
	var gagal []string
	for _, d := range ditemukan {
		mid := d.ID
		// Pastikan model kanonik ada
		m, err := h.modelRepo.GetByModelID(ctx, mid)
		if err != nil && !errors.Is(err, repo.ErrNotFound) {
			h.logger.WarnContext(ctx, "sinkronisasi model: gagal membaca model", "model_id", mid, "error", err)
			gagal = append(gagal, mid)
			continue
		}
		if errors.Is(err, repo.ErrNotFound) {
			// Kapabilitas model BARU diturunkan dari bukti upstream bila
			// ada (B-116 butir 9); tanpa bukti, bawaan {text} dipertahankan
			// TETAPI ditandai di metadata sebagai belum terverifikasi,
			// supaya operator tahu angka itu bukan pernyataan upstream —
			// model embeddings tanpa bukti tidak lagi tertolak diam-diam
			// tanpa penanda apa pun.
			caps := d.Capabilities
			capsSource := "upstream_discovery"
			if len(caps) == 0 {
				caps = []string{upstream.CapText}
				capsSource = "default_unverified"
			}
			// Nama tampilan dari bukti upstream bila ada (B-157); tanpa
			// bukti, nama = ID seperti sebelumnya — tidak dikarang.
			displayName := d.DisplayName
			if displayName == "" {
				displayName = mid
			}
			params := upstream.CreateModelParams{
				ModelID:      mid,
				DisplayName:  displayName,
				Capabilities: caps,
				Metadata:     metadataSyncModel(nil, d.Lifecycle, capsSource),
			}
			if d.Lifecycle.usang() {
				now := time.Now().UTC()
				params.DeprecatedAt = &now
			}
			m, err = h.modelRepo.Create(ctx, params)
			if err != nil {
				// Bila balapan konkurensi, coba baca ulang
				m, _ = h.modelRepo.GetByModelID(ctx, mid)
			}
		} else if err == nil && (d.Lifecycle.ada() || (d.DisplayName != "" && m.DisplayName == m.ModelID)) {
			// Model yang sudah ada: lifecycle upstream DIPERTAHANKAN ke
			// metadata (dan deprecated_at bila menandai usang) tanpa
			// menyentuh kapabilitas/nama yang mungkin sudah diatur
			// operator (B-089). Satu pengecualian nama sejak B-157: nama
			// yang MASIH berupa ID mentah (belum pernah disentuh operator)
			// diisi displayName upstream bila upstream kini
			// menyediakannya — nama yang sudah diatur operator tidak
			// pernah ditimpa. Kegagalan pembaruan ini dicatat sebagai
			// gagal per-model, bukan ditelan.
			params := upstream.UpdateModelParams{
				Metadata: metadataSyncModel(m.Metadata, d.Lifecycle, ""),
			}
			if d.Lifecycle.usang() && m.DeprecatedAt == nil {
				params.DeprecatedAt = upstream.Set(time.Now().UTC())
			}
			if d.Lifecycle.aktif() && m.DeprecatedAt != nil {
				// B-207: upstream kini menyatakan model ini hidup lagi —
				// deprecated_at dari sync sebelumnya dibersihkan.
				// Sebelumnya branch ini hanya bisa memasang, tidak
				// pernah membersihkan, sehingga model yang pulih
				// tercatat usang selamanya (asimetri tulis-vs-pakai).
				params.DeprecatedAt = upstream.Clear[time.Time]()
			}
			if d.DisplayName != "" && m.DisplayName == m.ModelID {
				params.DisplayName = &d.DisplayName
			}
			if updated, uerr := h.modelRepo.Update(ctx, m.ID, params); uerr == nil {
				m = updated
			} else {
				h.logger.WarnContext(ctx, "sinkronisasi model: gagal menyimpan metadata lifecycle", "model_id", mid, "error", uerr)
				gagal = append(gagal, mid)
				continue
			}
		}
		if m == nil {
			h.logger.WarnContext(ctx, "sinkronisasi model: model tidak tersimpan", "model_id", mid)
			gagal = append(gagal, mid)
			continue
		}

		// Pasang pemetaan provider_models
		_, attachErr := h.modelRepo.AttachProvider(ctx, upstream.AttachProviderParams{
			ModelID:           m.ID,
			ProviderID:        p.ID,
			UpstreamModelName: mid,
		})
		if attachErr == nil || errors.Is(attachErr, repo.ErrConflict) {
			syncedModels = append(syncedModels, mid)
		} else {
			h.logger.WarnContext(ctx, "sinkronisasi model: gagal memasang pemetaan provider", "model_id", mid, "error", attachErr)
			gagal = append(gagal, mid)
		}
	}

	if len(syncedModels) == 0 && len(gagal) > 0 {
		h.logger.ErrorContext(ctx, "sinkronisasi model gagal total", "provider_id", id, "gagal", len(gagal))
		httpx.InternalError(w, r)
		return
	}

	// B-207: model yang terpasang ke provider ini tetapi TIDAK lagi
	// ditemukan di upstream kini DILAPORKAN ke operator — sebelumnya
	// sync hanya menambah/memutakhirkan dan kepergian model dari katalog
	// upstream tidak terlihat di mana pun (model yatim terpasang
	// selamanya). Pelaporan saja, TIDAK dilepas/dinonaktifkan:
	// deprecated ≠ auto-disable adalah keputusan B-089, dan katalog
	// upstream yang sedang tidak lengkap tidak boleh memutus rute yang
	// masih bekerja. Himpunan pembanding adalah model yang DITEMUKAN
	// (bukan yang berhasil disimpan — kegagalan simpan lokal sudah
	// dilaporkan lewat daftar gagal, bukan sebagai model basi).
	// Kegagalan membaca pemetaan hanya meniadakan laporan ini; sync
	// yang sudah berhasil tidak digagalkan karenanya.
	staleModels := []string{}
	staleTerbaca := false
	terpasang, lerr := h.modelRepo.ListProviderModels(ctx, upstream.ProviderModelFilter{ProviderID: id})
	if lerr != nil {
		h.logger.WarnContext(ctx, "sinkronisasi model: gagal membaca pemetaan untuk laporan model basi", "provider_id", id, "error", lerr)
	} else {
		staleTerbaca = true
		ditemukanSet := make(map[string]bool, len(ditemukan))
		for _, d := range ditemukan {
			ditemukanSet[d.ID] = true
		}
		for _, pm := range terpasang {
			if !ditemukanSet[pm.UpstreamModelName] {
				staleModels = append(staleModels, pm.UpstreamModelName)
			}
		}
		slices.Sort(staleModels)
	}

	detailSync := map[string]any{
		"provider_name": p.Name,
		"models_count":  len(syncedModels),
		"failed_count":  len(gagal),
	}
	if staleTerbaca {
		detailSync["stale_models"] = staleModels
		detailSync["stale_count"] = len(staleModels)
	}
	h.writeAudit(ctx, r, "sync_models", "provider", id, detailSync)

	pesan := fmt.Sprintf("Berhasil menyinkronkan %d model dari provider %s", len(syncedModels), p.DisplayName)
	if len(gagal) > 0 {
		pesan += fmt.Sprintf("; %d model gagal disimpan (lihat log server)", len(gagal))
	}
	if staleTerbaca && len(staleModels) > 0 {
		pesan += fmt.Sprintf("; %d model terpasang tidak lagi ada di upstream: %s — tidak diubah, menunggu keputusan operator",
			len(staleModels), strings.Join(staleModels, ", "))
	}
	_ = h.respond(w, r, http.StatusOK, SyncModelsResponseDTO{
		Count:       len(syncedModels),
		Models:      syncedModels,
		StaleModels: staleModels,
		FailedCount: len(gagal),
		Message:     pesan,
	})
}

// egressSync menyelesaikan URL egress untuk jalur sinkronisasi model
// (B-205) dengan urutan yang sama seperti pabrik adapter gateway:
// pool milik provider, ditimpa pool khusus kredensial aktif bila ada.
//
// Provider tanpa pool menghasilkan Secret kosong — koneksi langsung
// memang konfigurasinya. Sebaliknya pool yang DINYATAKAN tetapi tidak
// bisa dimuat (tidak ada, nonaktif, atau gagal dekripsi) adalah error:
// meneruskan discovery tanpa proxy akan mengeluarkan kredensial dari
// IP server melewati kebijakan egress operator — pola yang ditolak
// keras jalur refresh OAuth dengan gagal-keras (V-EO-21), dan di sini
// pemanggil mengubahnya menjadi kegagalan sync yang eksplisit.
func (h *Handlers) egressSync(ctx context.Context, p *upstream.Provider, activeCred *upstream.ActiveCredential) (security.Secret, error) {
	poolID := ""
	if p.EgressPoolID != nil {
		poolID = *p.EgressPoolID
	}
	if activeCred != nil && activeCred.EgressPoolID != nil && *activeCred.EgressPoolID != "" {
		poolID = *activeCred.EgressPoolID
	}
	if poolID == "" {
		return "", nil
	}
	if h.egressRepo == nil {
		return "", errors.New("provider memakai egress pool tetapi repo egress tidak tersedia")
	}
	return h.egressRepo.ProxyURL(ctx, poolID)
}

// projectCodeAssistSync menyelesaikan project Code Assist untuk jalur
// sinkronisasi model admin (B-157).
//
// Nilai tersimpan pada sesi OAuth kredensial aktif dikembalikan apa adanya;
// sesi yang project-nya kosong diselesaikan SEKALI lewat loadCodeAssist
// memakai access token yang sama dengan yang dipakai discovery, lalu
// disimpan pada sesi (backfill malas — sesi yang login sebelum fitur ini
// ada sembuh tanpa login ulang). Setiap kegagalan menghasilkan "" dan sync
// berlanjut generik dengan body kosong seperti perilaku lama; kegagalannya
// tercatat, project tidak pernah dikarang.
func (h *Handlers) projectCodeAssistSync(ctx context.Context, p *upstream.Provider, activeCred *upstream.ActiveCredential, apiKey string) string {
	if h.oauthRepo == nil || activeCred == nil {
		return ""
	}
	meta, err := h.oauthRepo.GetSessionByCredentialID(ctx, activeCred.ID)
	if err != nil {
		if !errors.Is(err, repo.ErrNotFound) {
			h.logger.WarnContext(ctx, "gagal memuat sesi oauth untuk resolusi project code assist",
				"provider_id", p.ID, "error", err)
		}
		return ""
	}
	if !meta.Enabled {
		return ""
	}
	if meta.CodeAssistProject != nil && *meta.CodeAssistProject != "" {
		return *meta.CodeAssistProject
	}
	if h.oauthClient == nil || apiKey == "" {
		return ""
	}
	// Egress sesi dihormati persis seperti jalur factory (B-205): sesi
	// yang mematok egress pool memanggil loadCodeAssist LEWAT pool itu.
	// Pool yang tidak bisa dimuat berarti panggilan DILEWATI — memanggil
	// tanpa proxy mengeluarkan access token dari IP server melewati
	// kebijakan egress sesi; sync berlanjut tanpa project seperti
	// kegagalan resolusi lain di fungsi ini.
	var proxyURL security.Secret
	if meta.EgressPoolID != nil && *meta.EgressPoolID != "" {
		if h.egressRepo == nil {
			h.logger.WarnContext(ctx, "sesi memakai egress pool tetapi repo egress tidak tersedia; resolusi project saat sync dilewati",
				"provider_id", p.ID)
			return ""
		}
		px, perr := h.egressRepo.ProxyURL(ctx, *meta.EgressPoolID)
		if perr != nil {
			h.logger.WarnContext(ctx, "gagal memuat egress sesi untuk loadCodeAssist saat sync; resolusi project dilewati",
				"provider_id", p.ID, "error", perr)
			return ""
		}
		proxyURL = px
	}
	project, err := h.oauthClient.LoadCodeAssistProject(ctx, apiKey, proxyURL)
	if err != nil {
		h.logger.WarnContext(ctx, "loadCodeAssist gagal saat sinkronisasi model; sync berlanjut tanpa project",
			"provider_id", p.ID, "error", err)
		return ""
	}
	if project == "" {
		return ""
	}
	if err := h.oauthRepo.UpdateCodeAssistProject(ctx, meta.ID, project); err != nil {
		h.logger.WarnContext(ctx, "gagal menyimpan project code assist hasil resolusi sync",
			"provider_id", p.ID, "error", err)
	} else {
		// B-438: backfill project mengubah konteks layan sesi,
		// tetapi project tidak masuk kunci response cache — siram
		// cache respons seperti jalur exchange (yang menyiram
		// lewat handler-nya) dan jalur factory (callback worker).
		h.kosongkanCacheRespons(ctx)
	}
	return project
}

// listProviderModels mengembalikan daftar pemetaan model yang terhubung ke provider tertentu.
func (h *Handlers) listProviderModels(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// Isolasi BYOK: pastikan pemanggil berhak mengakses provider ini
	if _, err := h.authorizeProviderAccess(ctx, id); err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	mappings, err := h.modelRepo.ListProviderModels(ctx, upstream.ProviderModelFilter{ProviderID: id})
	if err != nil {
		mapRepoError(w, r, err, "pemetaan provider model")
		return
	}

	dtos := make([]ModelMappingDTO, 0, len(mappings))
	for _, pm := range mappings {
		dtos = append(dtos, toModelMappingDTO(pm))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[ModelMappingDTO]{
		Items: dtos,
	})
}

type addProviderModelReq struct {
	Name string `json:"name"`
}

// addProviderModel menambahkan pemetaan model secara manual ke provider yang dipilih.
func (h *Handlers) addProviderModel(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	p, err := h.authorizeProviderAccess(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	var req addProviderModelReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		httpx.BadRequest(w, r, "missing_name", "nama model wajib diisi")
		return
	}

	// Cari atau buat model kanonik terlebih dahulu. Kemampuan bawaan memakai
	// nilai yang dikenali constraint models_capabilities_known (migrasi 0004):
	// "chat"/"streaming" BUKAN kemampuan sah dan membuat Create selalu gagal.
	m, err := h.modelRepo.GetByModelID(ctx, name)
	if errors.Is(err, repo.ErrNotFound) {
		m, err = h.modelRepo.Create(ctx, upstream.CreateModelParams{
			ModelID:      name,
			DisplayName:  name,
			Capabilities: []string{upstream.CapText},
		})
		if err != nil {
			mapRepoError(w, r, err, "model")
			return
		}
	} else if err != nil {
		mapRepoError(w, r, err, "model")
		return
	}

	pm, err := h.modelRepo.AttachProvider(ctx, upstream.AttachProviderParams{
		ModelID:           m.ID,
		ProviderID:        p.ID,
		UpstreamModelName: name,
	})
	if err != nil {
		if errors.Is(err, repo.ErrConflict) {
			// Putaran #44 (C-K1): konflik adalah 409 — openapi
			// mendokumentasikan 409 untuk endpoint ini dan
			// mapRepoError memetakan ErrConflict yang sama ke 409;
			// versi lama menjawab 400, satu-satunya jalur konflik
			// yang menyimpang. Kode spesifiknya dipertahankan.
			httpx.WriteError(w, r, http.StatusConflict, httpx.ErrTypeInvalidRequest, "already_attached", "model ini sudah terhubung ke provider")
			return
		}
		mapRepoError(w, r, err, "pemetaan provider model")
		return
	}

	h.writeAudit(ctx, r, "add_provider_model", "provider_model", pm.ID, map[string]any{
		"provider_id": p.ID,
		"model_name":  name,
	})

	_ = h.respond(w, r, http.StatusCreated, toModelMappingDTO(pm))
}

type testProviderModelReq struct {
	Model string `json:"model"`
}

// testProviderModel menguji konektivitas model tertentu langsung ke provider upstream.
func (h *Handlers) testProviderModel(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	p, err := h.authorizeProviderAccess(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	var req testProviderModelReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}
	modelName := strings.TrimSpace(req.Model)
	if modelName == "" {
		httpx.BadRequest(w, r, "missing_model", "nama model untuk pengujian wajib diisi")
		return
	}

	if h.factory == nil {
		tidakTersedia(w, r, "factory_unavailable", "pabrik provider tidak tersedia")
		return
	}

	adapter, err := h.factory.ProviderFor(ctx, p)
	if err != nil {
		h.gagalHulu(w, r, "gagal menyiapkan adapter untuk uji model provider", "adapter_error",
			"Gagal menyiapkan adapter provider untuk pengujian model", err)
		return
	}

	testCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()

	start := time.Now()
	// B-1248: lantai token uji 256, bukan 1. Model varian thinking
	// menghitung token thinking DI DALAM max_tokens, jadi anggaran 1
	// token habis untuk thinking dan kandidat kembali hanya berisi
	// part thought/thoughtSignature tanpa teks — penjaga kekosongan
	// B-298 lalu menolaknya sebagai 502 walau modelnya sehat. 256
	// memberi ruang thinking singkat selesai dan teks keluar, dan
	// biayanya tetap sepele untuk panggilan diagnostik. Ditetapkan
	// eksplisit (bukan dihilangkan) supaya anggaran uji selalu
	// terbatas dan dapat diprediksi.
	maxT := 256
	chatReq := &providers.ChatRequest{
		Model:     modelName,
		MaxTokens: &maxT,
		Messages: []providers.Message{
			{Role: providers.RoleUser, Content: "ping"},
		},
	}

	resp, chatErr := adapter.ChatCompletion(testCtx, chatReq)
	duration := time.Since(start)
	latMS := int(duration.Milliseconds())

	// Jejak akuntansi diagnostik (B-191): panggilan ini MEMAKAI token
	// upstream sungguhan, jadi ia wajib tampak sebagai baris requests —
	// sebelumnya respons dibuang dan pemakaiannya tidak tercatat di mana
	// pun. Penulisannya best-effort: kegagalannya tidak boleh mengubah
	// hasil uji yang dilaporkan ke admin.
	h.catatJejakUjiModel(ctx, r, p, modelName, resp, chatErr, latMS)

	if chatErr != nil {
		_ = h.respond(w, r, http.StatusOK, TestModelResponseDTO{
			Status:    "error",
			LatencyMS: latMS,
			Error:     chatErr.Error(),
		})
		return
	}

	_ = h.respond(w, r, http.StatusOK, TestModelResponseDTO{
		Status:    "success",
		LatencyMS: latMS,
		Message:   fmt.Sprintf("Model %s berhasil merespons (%d ms)", modelName, latMS),
	})
}

// catatJejakUjiModel menulis SATU baris requests diagnostik untuk satu
// panggilan uji model (B-191).
//
// Ini pengecualian akuntansi yang SADAR dan kini TERLIHAT: uji model
// melewati jalur gateway (tanpa gerbang anggaran, tanpa pencatatan
// pemakaian anggaran), tetapi ia mengonsumsi token upstream sungguhan —
// meninggalkannya tanpa baris berarti ada pemakaian yang tidak tampak di
// halaman Requests maupun total mana pun. Barisnya ditandai lewat kolom
// endpoint yang memuat pola rute admin uji-model itu sendiri, dan
// Unpriced mengikuti semantik B-190: token terpakai di sini tidak pernah
// dihargai, jadi total > 0 berarti belum berharga — bukan gratis.
// Kegagalan menulis hanya dicatat sebagai WARN; hasil uji untuk admin
// tidak pernah diubah oleh kegagalan diagnostik.
func (h *Handlers) catatJejakUjiModel(ctx context.Context, r *http.Request, p *upstream.Provider, modelName string, resp *providers.ChatResponse, chatErr error, latMS int) {
	if h.trafficRepo == nil {
		return
	}
	endpoint := ""
	if rc := chi.RouteContext(r.Context()); rc != nil {
		endpoint = rc.RoutePattern()
	}
	rec := traffic.Record{
		RequestID:      observability.RequestIDFrom(ctx),
		Method:         http.MethodPost,
		Endpoint:       endpoint,
		RequestedModel: modelName,
		ProviderID:     &p.ID,
		ProviderName:   &p.Name,
		UpstreamModel:  &modelName,
		StatusCode:     http.StatusOK,
		LatencyMS:      latMS,
	}
	if principal, ok := auth.PrincipalFrom(ctx); ok && principal != nil {
		uid := principal.User.ID
		rec.UserID = &uid
	}
	if resp != nil {
		rec.InputTokens = max(resp.Usage.InputTokens, 0)
		rec.OutputTokens = max(resp.Usage.OutputTokens, 0)
		rec.CachedInputTokens = max(resp.Usage.CachedInputTokens, 0)
		rec.ReasoningTokens = max(resp.Usage.ReasoningTokens, 0)
		rec.TotalTokens = max(resp.Usage.TotalTokens, 0)
		if rec.TotalTokens == 0 {
			// B-352: jumlah cadangan yang sama kelasnya dengan
			// adapter — jenuh lewat TambahToken, bukan membungkus.
			rec.TotalTokens = providers.TambahToken(rec.InputTokens, rec.OutputTokens)
		}
		rec.Unpriced = rec.TotalTokens > 0
	}
	if chatErr != nil {
		rec.StatusCode = http.StatusBadGateway
		var perr *providers.Error
		if errors.As(chatErr, &perr) {
			if perr.StatusCode > 0 {
				rec.StatusCode = perr.StatusCode
			}
			if perr.Kind != "" {
				et := string(perr.Kind)
				rec.ErrorType = &et
			}
			if perr.UpstreamCode != "" {
				ec := perr.UpstreamCode
				rec.ErrorCode = &ec
			}
		}
		em := chatErr.Error()
		rec.ErrorMessage = &em
	}
	if _, _, err := h.trafficRepo.Insert(ctx, rec); err != nil {
		h.logger.WarnContext(ctx, "jejak diagnostik uji model gagal ditulis",
			"provider", p.Name, "model", modelName, "error", err)
	}
}
