package admin

import (
	"context"
	"errors"
	"net/http"
	"net/netip"
	"strings"

	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/httpx"
)

// normalisasiScopeModel mengubah scope_id cakupan model menjadi UUID model kanonik.
//
// Jalur request (target gateway, mesin batas laju, AddSpend, CalculateSpend) SELALU
// memakai UUID model, sedangkan yang wajar diketik/dipilih operator adalah nama atau
// alias model. Tanpa normalisasi di batas tulis ini, baris anggaran/batas laju scope
// model menyimpan nama dan tidak pernah bertemu target UUID — aturan itu lahir mati
// (audit3 V-AB-02, V-AB-03). Resolve menerima nama kanonik, alias, maupun UUID itu
// sendiri, jadi nilai yang sudah benar lolos apa adanya.
func (h *Handlers) normalisasiScopeModel(ctx context.Context, scope, scopeID string) (string, error) {
	if scope != policy.ScopeModel || scopeID == "" || h.modelRepo == nil {
		return scopeID, nil
	}
	m, err := h.modelRepo.Resolve(ctx, scopeID)
	if err != nil {
		return "", err
	}
	return m.ID, nil
}

// errScopeTakSah menandai scope_id yang bentuknya sendiri tidak sah untuk
// cakupannya (UUID acak untuk api_key, teks bukan alamat untuk ip) —
// berbeda dari repo.ErrNotFound yang berarti bentuknya sah tetapi
// entitasnya tidak ada.
var errScopeTakSah = errors.New("scope_id tidak sah untuk cakupannya")

// validasiScopeKebijakan menyelesaikan scope_id untuk SEMUA cakupan
// kebijakan (B-196), simetris dengan cara penegak mencocokkannya di
// jalur request.
//
// Sebelumnya hanya cakupan model yang dinormalisasi; api_key/user/
// provider/ip lolos mentah dari body. Akibatnya aturan yang scope_id-nya
// bukan UUID entitas sungguhan (atau IP tak kanonik) lahir mati — penegak
// mencocokkan persis terhadap UUID/IP kanonik sehingga tidak pernah
// bertemu — dan pelanggarannya baru muncul sebagai 400 generik dari
// constraint database, atau tidak muncul sama sekali. Kini setiap
// cakupan diselesaikan di batas tulis yang sama:
//
//   - global: scope_id dipaksa kosong (constraint presence).
//   - model: resolusi nama/alias → UUID lewat normalisasiScopeModel.
//   - api_key/user/provider: entitasnya wajib ada (ErrNotFound → 400).
//     Bentuk UUID diperiksa lebih dulu agar pengenal salah bentuk
//     di konteks cakupan ini tetap errScopeTakSah (400), bukan
//     ErrNotFound repo yang di permukaan entitas berarti 404.
//   - ip: diuraikan dan disimpan dalam bentuk kanonik netip, persis
//     bentuk yang dibandingkan penegak.
//   - cakupan tak dikenal: diteruskan apa adanya — constraint
//     *_scope_valid menolaknya dan mapRepoError menyebut field-nya.
func (h *Handlers) validasiScopeKebijakan(ctx context.Context, scope, scopeID string) (string, error) {
	// Spasi tepi ditoleransi di SINI, sebelum validasi/lookup — bila
	// dipangkas sesudahnya, pemangkasan itu tak tercapai karena bentukUUID
	// dan lookup repo sudah menolaknya lebih dulu (temuan 2 ronde 1 PR #50).
	scopeID = strings.TrimSpace(scopeID)
	switch scope {
	case policy.ScopeGlobal:
		return "", nil
	case policy.ScopeModel:
		return h.normalisasiScopeModel(ctx, scope, scopeID)
	case policy.ScopeAPIKey:
		if !bentukUUID(scopeID) {
			return "", errScopeTakSah
		}
		if h.keyRepo != nil {
			k, err := h.keyRepo.GetByID(ctx, scopeID)
			if err != nil {
				return "", err
			}
			// Kembalikan ID kanonik hasil baca DB, bukan string pemanggil.
			return k.ID, nil
		}
		// scope_id disimpan di kolom text dan dibandingkan penegak secara
		// peka huruf terhadap id::text (selalu huruf kecil) — kembalikan
		// bentuk kanonik huruf kecil, bukan string mentah pemanggil
		// (BE-02, issue #49).
		return strings.ToLower(scopeID), nil
	case policy.ScopeUser:
		if !bentukUUID(scopeID) {
			return "", errScopeTakSah
		}
		if h.usersRepo != nil {
			u, err := h.usersRepo.GetByID(ctx, scopeID)
			if err != nil {
				return "", err
			}
			return u.ID, nil
		}
		return strings.ToLower(scopeID), nil
	case policy.ScopeProvider:
		if !bentukUUID(scopeID) {
			return "", errScopeTakSah
		}
		if h.providerRepo != nil {
			p, err := h.providerRepo.Get(ctx, scopeID)
			if err != nil {
				return "", err
			}
			return p.ID, nil
		}
		return strings.ToLower(scopeID), nil
	case policy.ScopeIP:
		addr, err := netip.ParseAddr(scopeID)
		if err != nil || addr.Zone() != "" {
			return "", errScopeTakSah
		}
		// Penegak membandingkan dengan alamat klien yang sudah di-Unmap
		// (httpx.ClientIPFrom) — simpan bentuk kanonik yang sama, sesuai
		// kontrak fungsi ini (BE-12, issue #49; sejajar bans B-342).
		return addr.Unmap().String(), nil
	default:
		return scopeID, nil
	}
}

// selesaikanScopeID menjalankan validasiScopeKebijakan dan menulis
// respons 400 yang menyebut field-nya bila gagal; ok=false berarti
// respons sudah ditulis dan pemanggil wajib berhenti.
func (h *Handlers) selesaikanScopeID(w http.ResponseWriter, r *http.Request, scope, scopeID string) (string, bool) {
	hasil, err := h.validasiScopeKebijakan(r.Context(), scope, scopeID)
	if err == nil {
		return hasil, true
	}
	switch {
	case errors.Is(err, repo.ErrNotFound):
		httpx.BadRequest(w, r, "invalid_scope_id",
			"scope_id tidak menunjuk "+subjekScope(scope)+" yang dikenal: "+scopeID)
	case errors.Is(err, errScopeTakSah):
		httpx.BadRequest(w, r, "invalid_scope_id",
			"scope_id tidak sah untuk cakupan "+scope+": "+scopeID)
	default:
		mapRepoError(w, r, err, "kebijakan")
	}
	return "", false
}

// subjekScope adalah nama manusiawi entitas yang ditunjuk scope_id,
// untuk pesan penolakan di atas.
func subjekScope(scope string) string {
	switch scope {
	case policy.ScopeModel:
		return "model"
	case policy.ScopeAPIKey:
		return "kunci API"
	case policy.ScopeUser:
		return "pengguna"
	case policy.ScopeProvider:
		return "provider"
	default:
		return "entitas"
	}
}

// bentukUUID memeriksa bentuk tekstual UUID (8-4-4-4-12 heksadesimal).
// Pemeriksaan bentuk, bukan keberadaan: dipakai sebelum menyerahkan
// string ke repo yang tidak menjaganya sendiri, agar UUID acak
// membalas 400 yang jelas alih-alih 500 dari pgx.
func bentukUUID(s string) bool {
	if len(s) != 36 || s[8] != '-' || s[13] != '-' || s[18] != '-' || s[23] != '-' {
		return false
	}
	for i := 0; i < len(s); i++ {
		if i == 8 || i == 13 || i == 18 || i == 23 {
			continue
		}
		c := s[i]
		if !('0' <= c && c <= '9' || 'a' <= c && c <= 'f' || 'A' <= c && c <= 'F') {
			return false
		}
	}
	return true
}
