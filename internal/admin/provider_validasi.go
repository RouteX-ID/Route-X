package admin

import (
	"encoding/json"
	"net/http"
	"net/url"

	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/security"
)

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
