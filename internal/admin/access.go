package admin

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/cache"
	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
	"github.com/NexGen-X/Route-X/internal/database/repo/keys"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/seed"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/security"
)

func (h *Handlers) accessRoutes(r chi.Router) {
	// 1. Client API Keys
	r.Route("/api-keys", func(kr chi.Router) {
		kr.With(auth.RequirePermission(seed.PermAPIKeysRead)).Get("/", h.listAPIKeys)
		kr.With(auth.RequirePermission(seed.PermAPIKeysWrite)).Post("/", h.createAPIKey)
		kr.With(auth.RequirePermission(seed.PermAPIKeysRead)).Get("/{id}", h.getAPIKey)
		kr.With(auth.RequirePermission(seed.PermAPIKeysWrite)).Put("/{id}", h.updateAPIKey)
		kr.With(auth.RequirePermission(seed.PermAPIKeysWrite)).Delete("/{id}", h.deleteAPIKey)
		kr.With(auth.RequirePermission(seed.PermAPIKeysWrite)).Post("/{id}/rotate", h.rotateAPIKey)
		kr.With(auth.RequirePermission(seed.PermAPIKeysWrite)).Post("/{id}/toggle", h.toggleAPIKey)
		kr.With(auth.RequirePermission(seed.PermAPIKeysRead)).Get("/{id}/allowed", h.getAPIKeyAllowed)
		kr.With(auth.RequirePermission(seed.PermAPIKeysWrite)).Post("/{id}/allowed", h.setAllowedAPIKey)
		kr.With(auth.RequirePermission(seed.PermAPIKeysWrite)).Put("/{id}/allowed", h.setAllowedAPIKey)
	})

	// 2. Admin Users
	r.Route("/users", func(ur chi.Router) {
		ur.With(auth.RequirePermission(seed.PermUsersRead)).Get("/", h.listUsers)
		ur.With(auth.RequirePermission(seed.PermUsersWrite)).Post("/", h.createUser)
		ur.With(auth.RequirePermission(seed.PermUsersRead)).Get("/{id}", h.getUser)
		ur.With(auth.RequirePermission(seed.PermUsersWrite)).Put("/{id}", h.updateUser)
		ur.With(auth.RequirePermission(seed.PermUsersWrite)).Delete("/{id}", h.deleteUser)
		ur.With(auth.RequirePermission(seed.PermUsersWrite)).Post("/{id}/force-reset-password", h.forceResetPassword)
		ur.With(auth.RequirePermission(seed.PermUsersWrite)).Post("/{id}/revoke-sessions", h.revokeUserSessions)
		ur.With(auth.RequirePermission(seed.PermUsersWrite)).Post("/{id}/unlock", h.unlockUser)
	})

	// 3. Sessions
	r.Route("/sessions", func(sr chi.Router) {
		sr.With(auth.RequirePermission(seed.PermUsersRead)).Get("/", h.listSessions)
		sr.With(auth.RequirePermission(seed.PermUsersWrite)).Post("/revoke-all", h.revokeAllSessions)
		sr.With(auth.RequirePermission(seed.PermUsersWrite)).Delete("/{id}", h.revokeSession)
	})
}

// errAdminAktifTerakhir menandai penolakan mutasi yang akan menghilangkan
// admin aktif terakhir. Dipisah sebagai sentinel supaya handler bisa
// membedakannya dari kegagalan database dan menjawab 400 berkode tetap.
var errAdminAktifTerakhir = errors.New("pengguna adalah admin aktif terakhir")

// kunciPenjagaAdmin adalah kunci advisory Postgres (di luar rentang kunci
// aplikasi lain; "RTXADMIN" dalam ASCII) yang menserialkan SEMUA mutasi yang
// menjaga invariansi "selalu ada minimal satu admin aktif".
//
// Invariansi itu sebelumnya ditegakkan pola periksa-lalu-tulis tanpa kunci:
// baca daftar admin aktif, hitung, lalu ubah status/hapus. Dua penonaktifan
// pengguna BERBEDA yang berjalan bersamaan masing-masing melihat hitungan 2
// dan sama-sama lolos — hasilnya nol admin aktif dan lockout total (audit3
// V-AU-10). Dengan pg_advisory_xact_lock di awal transaksi, pemeriksaan dan
// mutasinya menjadi satu rangkaian yang tidak bisa disela mutasi penjaga lain;
// kunci terlepas otomatis saat transaksi selesai.
const kunciPenjagaAdmin int64 = 0x52545841444d494e

// kunciPenjagaAdminTx mengambil kunci advisory penjaga admin di dalam
// transaksi q. Wajib dipanggil sebelum pemeriksaan jumlah admin aktif.
func kunciPenjagaAdminTx(ctx context.Context, q repo.Querier) error {
	_, err := q.Exec(ctx, `select pg_advisory_xact_lock($1)`, kunciPenjagaAdmin)
	return err
}

// -----------------------------------------------------------------------------
// API Keys Handlers
// -----------------------------------------------------------------------------

func (h *Handlers) listAPIKeys(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	limit, ok := limitQueryAtau400(w, r)
	if !ok {
		return
	}

	filter := keys.ListFilter{
		OwnerUserID: r.URL.Query().Get("user_id"),
		Status:      r.URL.Query().Get("status"),
		Search:      r.URL.Query().Get("search"),
	}

	page := repo.Page{
		Limit:  limit,
		Cursor: r.URL.Query().Get("cursor"),
	}

	items, next, err := h.keyRepo.List(ctx, filter, page)
	if err != nil {
		mapRepoError(w, r, err, "api key")
		return
	}

	keyIDs := make([]string, 0, len(items))
	for _, k := range items {
		keyIDs = append(keyIDs, k.ID)
	}
	// B-1899: error cakupan TIDAK ditelan — DTO tanpa cakupan tampak
	// berizin semua, menyesatkan operator.
	modelMap, providerMap, err := h.keyRepo.GetAllowedMap(ctx, keyIDs)
	if err != nil {
		mapRepoError(w, r, err, "cakupan api key")
		return
	}

	keysDTO := make([]KeyDTO, 0, len(items))
	for _, k := range items {
		var mIDs, pIDs []string
		if modelMap != nil {
			mIDs = modelMap[k.ID]
		}
		if providerMap != nil {
			pIDs = providerMap[k.ID]
		}
		keysDTO = append(keysDTO, toKeyDTO(k, mIDs, pIDs))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[KeyDTO]{
		Items:      keysDTO,
		NextCursor: next,
	})
}

func (h *Handlers) getAPIKey(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	k, err := h.keyRepo.GetByID(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "api key")
		return
	}

	detail, err := h.keyDetailResponse(ctx, k)
	if err != nil {
		mapRepoError(w, r, err, "cakupan api key")
		return
	}
	_ = h.respond(w, r, http.StatusOK, detail)
}

// keyDetailResponse membangun respons detail kunci dari keadaan TERSIMPAN
// penuh — baris kunci PLUS daftar putih model/provider yang benar-benar
// melekat padanya di database.
//
// Jalur ini satu-satunya yang boleh dipakai respons baca maupun respons
// MUTASI (B-112): update, toggle, dan rotate sebelumnya membangun DTO
// dengan cakupan nil sehingga allowed_models/allowed_providers tampil []
// padahal cakupan di database utuh — klien yang memercayai respons mutasi
// bisa menyimpulkan cakupan terhapus lalu "memperbaikinya" dengan menimpa
// cakupan yang benar. Kegagalan membaca cakupan DIPROPAGASI (B-1899):
// DTO tanpa cakupan tampak berizin semua.
func (h *Handlers) keyDetailResponse(ctx context.Context, k *keys.Key) (KeyDetailResponse, error) {
	return keyDetailResponseRepo(ctx, h.keyRepo, k)
}

// keyDetailResponseRepo sama dengan keyDetailResponse tetapi membaca
// cakupan lewat repo yang diberikan — jalur mutasi memakainya dengan
// repo transaksi agar mutasi + baca cakupan atomik (W-5 PR #126).
func keyDetailResponseRepo(ctx context.Context, kr *keys.Repo, k *keys.Key) (KeyDetailResponse, error) {
	mIDs, pIDs, err := kr.GetAllowed(ctx, k.ID)
	if err != nil {
		return KeyDetailResponse{}, err
	}
	return KeyDetailResponse{
		Key:    toKeyDTO(k, mIDs, pIDs),
		Masked: k.Masked(),
	}, nil
}

// respondKeyDetail mengirim detail kunci atau error cakupannya (B-1899).
func (h *Handlers) respondKeyDetail(w http.ResponseWriter, r *http.Request, status int, k *keys.Key) {
	detail, err := h.keyDetailResponse(r.Context(), k)
	if err != nil {
		mapRepoError(w, r, err, "cakupan api key")
		return
	}
	_ = h.respond(w, r, status, detail)
}

type createAPIKeyReq struct {
	Name                string   `json:"name"`
	Label               string   `json:"label"`
	OwnerUserID         string   `json:"owner_user_id"`
	Live                bool     `json:"live"`
	Scopes              []string `json:"scopes"`
	RateLimitRPS        *int     `json:"rate_limit_rps"`
	RateLimitRPM        *int     `json:"rate_limit_rpm"`
	RateLimitTPM        *int     `json:"rate_limit_tpm"`
	RPMLimit            *int     `json:"rpm_limit"`
	TPMLimit            *int     `json:"tpm_limit"`
	DailyRequestLimit   *int64   `json:"daily_request_limit"`
	MonthlyRequestLimit *int64   `json:"monthly_request_limit"`
	DailyTokenLimit     *int64   `json:"daily_token_limit"`
	MonthlyTokenLimit   *int64   `json:"monthly_token_limit"`
	IPAllowlist         []string `json:"ip_allowlist"`
	ExpiresAt           *string  `json:"expires_at"`
	ModelIDs            []string `json:"model_ids"`
	ProviderIDs         []string `json:"provider_ids"`
	AllowedModels       []string `json:"allowed_models"`
	AllowedProviders    []string `json:"allowed_providers"`
}

// uraikanAllowlistIP mengurai entri ip_allowlist mentah menjadi
// prefiks kanonis yang disimpan. SATU pengurai untuk jalur buat dan
// ubah (B-355(ii)): kedua blok pengurai dulu salinan persis satu
// sama lain, sehingga perbaikan perilaku harus dilakukan dua kali
// dan bisa menyimpang — B-342 membuktikannya, normalisasi 4-in-6
// tidak boleh hanya hidup di satu jalur.
//
// Perilaku per entri:
//   - entri kosong (sesudah trim) dilewati;
//   - prefiks CIDR: bentuk 4-in-6 (::ffff:a.b.c.d/n) dinormalkan ke
//     IPv4 polos lebih dulu (B-342: penegakan membandingkan alamat
//     klien yang sudah di-Unmap, jadi bentuk 4-in-6 tersimpan tidak
//     akan pernah cocok); prefiks 4-in-6 berbit < 96 mencakup ruang
//     di luar peta IPv4-dalam-IPv6 dan ditolak; awalan berbit host
//     ditolak dengan menyebut entrinya (B-307);
//   - alamat tunggal: di-Unmap lalu menjadi prefiks host-nya.
//
// Semantik nil dipertahankan pemanggil: fungsi ini mengembalikan
// nil bila tak satu pun entri menghasilkan prefiks; jalur ubah
// membungkusnya ke slice kosong non-nil sendiri (buka-dari-mana-
// saja), jalur buat membiarkan nil (biarkan).
func uraikanAllowlistIP(entri []string) ([]netip.Prefix, error) {
	var ips []netip.Prefix
	for _, s := range entri {
		s = strings.TrimSpace(s)
		if s == "" {
			continue
		}
		if p, err := netip.ParsePrefix(s); err == nil {
			if p.Addr().Is4In6() {
				if p.Bits() < 96 {
					return nil, fmt.Errorf("entri ip_allowlist %q mencakup ruang di luar peta IPv4-dalam-IPv6 dan tidak punya bentuk IPv4 yang setara", s)
				}
				p = netip.PrefixFrom(p.Addr().Unmap(), p.Bits()-96)
			}
			// B-307: awalan berbit host (mis. 10.0.0.1/24) ditolak
			// di sini dengan menyebut entrinya — sebelumnya ia
			// lolos validasi handler lalu ditolak kolom cidr[] DB
			// sebagai 400 invalid_reference generik.
			if p != p.Masked() {
				return nil, fmt.Errorf("entri ip_allowlist %q memiliki bit host; gunakan bentuk jaringannya %q", s, p.Masked().String())
			}
			ips = append(ips, p)
		} else if addr, err := netip.ParseAddr(s); err == nil {
			addr = addr.Unmap()
			ips = append(ips, netip.PrefixFrom(addr, addr.BitLen()))
		} else {
			return nil, fmt.Errorf("entri ip_allowlist tidak sah: %q", s)
		}
	}
	return ips, nil
}

func (h *Handlers) createAPIKey(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var req createAPIKeyReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	// Normalisasi alias field
	if req.Name == "" && req.Label != "" {
		req.Name = req.Label
	}
	if req.RateLimitRPM == nil && req.RPMLimit != nil {
		req.RateLimitRPM = req.RPMLimit
	}
	if req.RateLimitTPM == nil && req.TPMLimit != nil {
		req.RateLimitTPM = req.TPMLimit
	}
	if len(req.ModelIDs) == 0 && len(req.AllowedModels) > 0 {
		req.ModelIDs = req.AllowedModels
	}
	if len(req.ProviderIDs) == 0 && len(req.AllowedProviders) > 0 {
		req.ProviderIDs = req.AllowedProviders
	}

	var exp *time.Time
	if req.ExpiresAt != nil && *req.ExpiresAt != "" {
		t, err := time.Parse(time.RFC3339, *req.ExpiresAt)
		if err != nil {
			httpx.BadRequest(w, r, "invalid_expires_at", fmt.Sprintf("format expires_at tidak sah (harus RFC3339): %v", err))
			return
		}
		exp = &t
	}

	var ips []netip.Prefix
	if len(req.IPAllowlist) > 0 {
		diurai, err := uraikanAllowlistIP(req.IPAllowlist)
		if err != nil {
			httpx.BadRequest(w, r, "invalid_ip_allowlist", err.Error())
			return
		}
		ips = diurai
	}

	var actorID *string
	if p, ok := auth.PrincipalFrom(ctx); ok && p != nil {
		actorID = &p.User.ID
	}

	ownerID := req.OwnerUserID
	if ownerID == "" && actorID != nil {
		ownerID = *actorID
	}
	scopes := req.Scopes
	if len(scopes) == 0 {
		scopes = []string{"inference"}
	}

	// Validasi bentuk disamakan dengan updateAPIKey (B-200): jalur buat
	// sebelumnya menerima nama kosong (sesudah normalisasi alias), scope
	// karangan, batas <= 0, expires_at lampau, dan pemilik yang tidak
	// ada/nonaktif — semua baru meledak di constraint DB sebagai 500
	// atau tertolak di jalur ubah. Di sini semuanya 400 yang menyebut
	// field-nya, sebelum transaksi apa pun dibuka.
	if strings.TrimSpace(req.Name) == "" {
		httpx.BadRequest(w, r, "invalid_name", "name wajib diisi")
		return
	}
	for _, sc := range scopes {
		if !keys.ValidScope(sc) {
			httpx.BadRequest(w, r, "invalid_scopes",
				fmt.Sprintf("scope %q tidak dikenal; scope yang sah: %s", sc, strings.Join(keys.KnownScopes, ", ")))
			return
		}
	}
	for _, batas := range []struct {
		nama  string
		ada   bool
		nilai int64
	}{
		{"rate_limit_rps", req.RateLimitRPS != nil, int64(nilaiAtau(req.RateLimitRPS, 0))},
		{"rate_limit_rpm", req.RateLimitRPM != nil, int64(nilaiAtau(req.RateLimitRPM, 0))},
		{"rate_limit_tpm", req.RateLimitTPM != nil, int64(nilaiAtau(req.RateLimitTPM, 0))},
		{"daily_request_limit", req.DailyRequestLimit != nil, nilaiAtau(req.DailyRequestLimit, 0)},
		{"monthly_request_limit", req.MonthlyRequestLimit != nil, nilaiAtau(req.MonthlyRequestLimit, 0)},
		{"daily_token_limit", req.DailyTokenLimit != nil, nilaiAtau(req.DailyTokenLimit, 0)},
		{"monthly_token_limit", req.MonthlyTokenLimit != nil, nilaiAtau(req.MonthlyTokenLimit, 0)},
	} {
		if batas.ada && batas.nilai <= 0 {
			httpx.BadRequest(w, r, "invalid_limit", "batas "+batas.nama+" harus bilangan positif")
			return
		}
	}
	if exp != nil && exp.Before(time.Now()) {
		httpx.BadRequest(w, r, "expires_in_past", "expires_at tidak boleh di masa lalu")
		return
	}
	if req.OwnerUserID != "" {
		pemilik, err := h.usersRepo.GetByID(ctx, ownerID)
		if err != nil {
			if errors.Is(err, repo.ErrNotFound) {
				httpx.BadRequest(w, r, "invalid_owner_user_id", "owner_user_id tidak ditemukan")
				return
			}
			mapRepoError(w, r, err, "pengguna pemilik")
			return
		}
		if pemilik.Status != identity.UserStatusActive {
			httpx.BadRequest(w, r, "invalid_owner_user_id", "owner_user_id menunjuk pengguna nonaktif")
			return
		}
	}
	// Daftar putih model/provider dipecahkan di sini (B-201) supaya slug
	// yang tidak dikenal menjadi 400 yang menyebut nilainya, bukan 500
	// dari ledakan cast uuid[] di dalam transaksi repo.
	if err := h.validasiDaftarPutihAPIKey(ctx, req.ModelIDs, req.ProviderIDs); err != nil {
		tulisErrDaftarPutih(w, r, err)
		return
	}

	// Bungkus pembuatan key beserta seluruh pembatasannya dalam SATU transaksi atomik.
	// Jika pembatasan model/provider gagal, key tidak boleh tercipta bebas ke publik.
	var created *keys.Created
	var cakupanModel, cakupanProvider []string
	err := repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txKeyRepo := h.keyRepo.WithQuerier(q)
		var err error
		created, err = txKeyRepo.Create(ctx, keys.CreateParams{
			Name:                req.Name,
			OwnerUserID:         ownerID,
			Live:                req.Live,
			Scopes:              scopes,
			RateLimitRPS:        req.RateLimitRPS,
			RateLimitRPM:        req.RateLimitRPM,
			RateLimitTPM:        req.RateLimitTPM,
			DailyRequestLimit:   req.DailyRequestLimit,
			MonthlyRequestLimit: req.MonthlyRequestLimit,
			DailyTokenLimit:     req.DailyTokenLimit,
			MonthlyTokenLimit:   req.MonthlyTokenLimit,
			IPAllowlist:         ips,
			ExpiresAt:           exp,
			CreatedBy:           actorID,
			AllowedModelIDs:     req.ModelIDs,
			AllowedProviderIDs:  req.ProviderIDs,
		})
		if err != nil {
			return err
		}
		// B-1899: cakupan tersimpan dibaca DI DALAM transaksi — bila
		// gagal, pembuatan batal utuh dan raw key tidak terbit setengah
		// jalan dengan DTO tampak berizin semua.
		cakupanModel, cakupanProvider, err = txKeyRepo.GetAllowed(ctx, created.Key.ID)
		return err
	})
	if err != nil {
		mapRepoError(w, r, err, "api key")
		return
	}

	h.writeAudit(ctx, r, "create", "api_key", created.Key.ID, map[string]any{"name": created.Key.Name, "prefix": created.Key.Prefix})
	// Produser event api_key.created (audit3 V-WH-08). Payload hanya memuat
	// pengenal publik — nilai key mentah tidak pernah masuk antrean webhook.
	h.pancarkanEvent(ctx, "api_key.created", map[string]any{
		"api_key_id":    created.Key.ID,
		"name":          created.Key.Name,
		"prefix":        created.Key.Prefix,
		"owner_user_id": ownerID,
	})
	// B-1380: respons 201 dibangun dari keadaan TERSIMPAN lewat jalur
	// yang sama dengan GET/update/toggle/rotate (keyDetailResponse,
	// B-112) — bukan dari daftar permintaan mentah. Slug model / nama
	// provider yang dikirim pemanggil sudah diresolusi repo menjadi
	// UUID saat disimpan; menggemakan daftar mentah membuat 201 dan
	// GET atas kunci yang sama memuat isi yang berbeda.
	_ = h.respond(w, r, http.StatusCreated, KeyCreatedResponse{
		Key:    toKeyDTO(created.Key, cakupanModel, cakupanProvider),
		Masked: created.Key.Masked(),
		RawKey: created.Raw.Reveal(),
	})
}

// errDaftarPutih adalah penolakan validasi daftar putih API key yang
// membawa kode respons dan nilai entri yang menyinggung, supaya handler
// menjawab 400 yang menyebut nilainya (pola B-196/B-179).
type errDaftarPutih struct {
	kode  string
	nilai string
}

func (e *errDaftarPutih) Error() string { return e.kode + ": " + e.nilai }

// tulisErrDaftarPutih menerjemahkan error validasi daftar putih menjadi
// respons handler: errDaftarPutih menjadi 400 berkode, sisanya error
// repo biasa.
func tulisErrDaftarPutih(w http.ResponseWriter, r *http.Request, err error) {
	var edp *errDaftarPutih
	if errors.As(err, &edp) {
		bidang := "model_ids"
		if edp.kode == "invalid_provider_ids" {
			bidang = "provider_ids"
		}
		httpx.BadRequest(w, r, edp.kode,
			fmt.Sprintf("%s memuat entri yang tidak dikenal: %s", bidang, edp.nilai))
		return
	}
	mapRepoError(w, r, err, "api key")
}

// validasiDaftarPutihAPIKey memastikan setiap entri daftar putih
// model/provider yang BUKAN UUID dapat dipecahkan menjadi baris katalog
// nyata (slug model lewat GetByModelID, nama provider lewat GetByName —
// persis semantik resolusi repo) sebelum daftar itu mencapai repo
// (B-201). Entri berbentuk UUID diserahkan ke pemeriksaan repo, yang
// menolak referensi yatim sebagai ErrInvalidReference.
func (h *Handlers) validasiDaftarPutihAPIKey(ctx context.Context, modelIDs, providerIDs []string) error {
	for _, mentah := range modelIDs {
		id := strings.TrimSpace(mentah)
		if id == "" || bentukUUID(id) {
			continue
		}
		if _, err := h.modelRepo.GetByModelID(ctx, id); err != nil {
			if errors.Is(err, repo.ErrNotFound) {
				return &errDaftarPutih{kode: "invalid_model_ids", nilai: id}
			}
			return err
		}
	}
	for _, mentah := range providerIDs {
		nama := strings.TrimSpace(mentah)
		if nama == "" || bentukUUID(nama) {
			continue
		}
		if _, err := h.providerRepo.GetByName(ctx, nama); err != nil {
			if errors.Is(err, repo.ErrNotFound) {
				return &errDaftarPutih{kode: "invalid_provider_ids", nilai: nama}
			}
			return err
		}
	}
	return nil
}

// nilaiAtau mengambil isi pointer atau nilai bawaan bila nil.
func nilaiAtau[T any](p *T, bawaan T) T {
	if p == nil {
		return bawaan
	}
	return *p
}

// nullableKeOpt memetakan fieldNullable handler ke Opt repo
// (B-645/B-646): tak disebut → Opt kosong (biarkan); disebut
// null → Clear; disebut nilai → Set.
func nullableKeOpt[T any](f fieldNullable[T]) policy.Opt[T] {
	if !f.Disebut {
		return policy.Opt[T]{}
	}
	if f.Nilai == nil {
		return policy.Clear[T]()
	}
	return policy.Set(*f.Nilai)
}

// nullableKeOptKeys memetakan fieldNullable handler ke keys.Opt
// (B-646): tak disebut → Opt kosong (biarkan); disebut null →
// Clear; disebut nilai → Set.
func nullableKeOptKeys[T any](f fieldNullable[T]) keys.Opt[T] {
	if !f.Disebut {
		return keys.Opt[T]{}
	}
	if f.Nilai == nil {
		return keys.Clear[T]()
	}
	return keys.Set(*f.Nilai)
}

func (h *Handlers) updateAPIKey(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// B-646: field limit + expires_at memakai fieldNullable
	// pencatat kehadiran (pola B-632) — null eksplisit berarti
	// Clear lewat keys.Clear yang sudah lama ada di repo, kunci
	// absen berarti biarkan. Pointer polos sebelumnya melebur
	// null dengan absen: null sendirian → 400 no_changes, null
	// tercampur perubahan lain → 200 dengan null terabaikan
	// senyap, sementara "" untuk expires_at ditolak — dua ejaan
	// niat yang sama, dua nasib berbeda.
	var req struct {
		Name                *string               `json:"name"`
		Label               *string               `json:"label"`
		RateLimitRPS        fieldNullable[int]    `json:"rate_limit_rps"`
		RateLimitRPM        fieldNullable[int]    `json:"rate_limit_rpm"`
		RateLimitTPM        fieldNullable[int]    `json:"rate_limit_tpm"`
		RPMLimit            fieldNullable[int]    `json:"rpm_limit"`
		TPMLimit            fieldNullable[int]    `json:"tpm_limit"`
		DailyRequestLimit   fieldNullable[int64]  `json:"daily_request_limit"`
		MonthlyRequestLimit fieldNullable[int64]  `json:"monthly_request_limit"`
		DailyTokenLimit     fieldNullable[int64]  `json:"daily_token_limit"`
		MonthlyTokenLimit   fieldNullable[int64]  `json:"monthly_token_limit"`
		IPAllowlist         []string              `json:"ip_allowlist"`
		ExpiresAt           fieldNullable[string] `json:"expires_at"`
	}
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	if req.Name == nil && req.Label != nil {
		req.Name = req.Label
	}
	// Alias rpm_limit/tpm_limit hanya berlaku bila field utama
	// tidak disebut sama sekali (B-646: disebut-null adalah
	// perintah Clear yang menang atas alias).
	// B-659: alias juga pencatat kehadiran sekarang — null LEWAT
	// alias adalah perintah Clear yang sama, bukan penunjuk nil
	// yang melebur absen dan hilang senyap.
	if !req.RateLimitRPM.Disebut && req.RPMLimit.Disebut {
		req.RateLimitRPM = req.RPMLimit
	}
	if !req.RateLimitTPM.Disebut && req.TPMLimit.Disebut {
		req.RateLimitTPM = req.TPMLimit
	}

	// B-369: pembedaan "tidak disebut" vs "disebut kosong" hidup di
	// kenon-nilan slice ini, persis kontrak repo (nil = biarkan, kosong
	// non-nil = buka dari mana saja). Versi lama menginisialisasi ips
	// sebagai slice KOSONG non-nil tanpa syarat, jadi SETIAP pembaruan
	// yang tidak menyebut ip_allowlist — ganti nama saja, misalnya —
	// ikut mengosongkan allowlist yang tersimpan: kunci terbuka dari
	// IP mana pun secara senyap. Kini ips hanya non-nil bila body
	// menyebut field-nya; uraikanAllowlistIP mengembalikan nil bila
	// tak satu pun entri menghasilkan prefiks, jadi hasil urai untuk
	// body [] (atau entri yang semuanya kosong) dibungkus kembali ke
	// slice kosong non-nil di sini.
	var ips []netip.Prefix
	if req.IPAllowlist != nil {
		diurai, err := uraikanAllowlistIP(req.IPAllowlist)
		if err != nil {
			httpx.BadRequest(w, r, "invalid_ip_allowlist", err.Error())
			return
		}
		ips = diurai
		if ips == nil {
			ips = []netip.Prefix{}
		}
	}

	// expires_at (B-646): kontrak pembuka NULL kini ADA — null
	// eksplisit dan "" adalah dua ejaan niat yang sama (buka
	// kedaluwarsa) dan keduanya dipetakan ke keys.Clear; nilai
	// RFC3339 dipetakan ke keys.Set. Penolakan
	// expires_clear_unsupported yang lama dicabut: ia membela
	// ketiadaan kontrak, dan kontraknya kini terisi.
	var params keys.UpdateParams
	params.Name = req.Name
	params.IPAllowlist = ips
	if req.ExpiresAt.Disebut {
		if req.ExpiresAt.Nilai == nil || *req.ExpiresAt.Nilai == "" {
			params.ExpiresAt = keys.Clear[time.Time]()
		} else {
			t, err := time.Parse(time.RFC3339, *req.ExpiresAt.Nilai)
			if err != nil {
				httpx.BadRequest(w, r, "invalid_expires_at", fmt.Sprintf("format expires_at tidak sah (harus RFC3339): %v", err))
				return
			}
			if t.Before(time.Now()) {
				httpx.BadRequest(w, r, "expires_in_past", "expires_at tidak boleh di masa lalu")
				return
			}
			params.ExpiresAt = keys.Set(t)
		}
	}

	// Batas <= 0 DITOLAK di sini dengan 400: DB menolaknya lewat constraint
	// (hasilnya 500 yang membingungkan), dan tidak satu pun batas <= 0 yang
	// bermakna. Tanpa-batas dinyatakan dengan NULL lewat Clear (B-646).
	for _, batas := range []struct {
		nama  string
		ada   bool
		nilai int64
	}{
		{"rate_limit_rps", req.RateLimitRPS.Nilai != nil, int64(nilaiAtau(req.RateLimitRPS.Nilai, 0))},
		{"rate_limit_rpm", req.RateLimitRPM.Nilai != nil, int64(nilaiAtau(req.RateLimitRPM.Nilai, 0))},
		{"rate_limit_tpm", req.RateLimitTPM.Nilai != nil, int64(nilaiAtau(req.RateLimitTPM.Nilai, 0))},
		{"daily_request_limit", req.DailyRequestLimit.Nilai != nil, nilaiAtau(req.DailyRequestLimit.Nilai, 0)},
		{"monthly_request_limit", req.MonthlyRequestLimit.Nilai != nil, nilaiAtau(req.MonthlyRequestLimit.Nilai, 0)},
		{"daily_token_limit", req.DailyTokenLimit.Nilai != nil, nilaiAtau(req.DailyTokenLimit.Nilai, 0)},
		{"monthly_token_limit", req.MonthlyTokenLimit.Nilai != nil, nilaiAtau(req.MonthlyTokenLimit.Nilai, 0)},
	} {
		if batas.ada && batas.nilai <= 0 {
			httpx.BadRequest(w, r, "invalid_limit", "batas "+batas.nama+" harus bilangan positif")
			return
		}
	}
	params.RateLimitRPS = nullableKeOptKeys(req.RateLimitRPS)
	params.RateLimitRPM = nullableKeOptKeys(req.RateLimitRPM)
	params.RateLimitTPM = nullableKeOptKeys(req.RateLimitTPM)
	params.DailyRequestLimit = nullableKeOptKeys(req.DailyRequestLimit)
	params.MonthlyRequestLimit = nullableKeOptKeys(req.MonthlyRequestLimit)
	params.DailyTokenLimit = nullableKeOptKeys(req.DailyTokenLimit)
	params.MonthlyTokenLimit = nullableKeOptKeys(req.MonthlyTokenLimit)

	// B-469: field yang disebut dengan nilai yang PERSIS sama
	// dengan yang tersimpan bukan perubahan — tolak no_changes
	// sejajar body kosong (yang sudah ditolak repo sejak B-369),
	// supaya audit "update" tidak naik untuk no-op. Allowlist
	// dibandingkan sebagai himpunan prefiks; expires_at sebagai
	// momen (Equal), bukan representasi.
	disebut := params.Name != nil || params.RateLimitRPS.Set || params.RateLimitRPM.Set ||
		params.RateLimitTPM.Set || params.DailyRequestLimit.Set || params.MonthlyRequestLimit.Set ||
		params.DailyTokenLimit.Set || params.MonthlyTokenLimit.Set || params.ExpiresAt.Set ||
		params.IPAllowlist != nil
	if disebut {
		ada, err := h.keyRepo.GetByID(ctx, id)
		if err != nil {
			mapRepoError(w, r, err, "api key")
			return
		}
		sama := samaBilaDisebut(params.Name, &ada.Name) &&
			optSama(params.RateLimitRPS.Set, params.RateLimitRPS.Value, ada.RateLimitRPS) &&
			optSama(params.RateLimitRPM.Set, params.RateLimitRPM.Value, ada.RateLimitRPM) &&
			optSama(params.RateLimitTPM.Set, params.RateLimitTPM.Value, ada.RateLimitTPM) &&
			optSama(params.DailyRequestLimit.Set, params.DailyRequestLimit.Value, ada.DailyRequestLimit) &&
			optSama(params.MonthlyRequestLimit.Set, params.MonthlyRequestLimit.Value, ada.MonthlyRequestLimit) &&
			optSama(params.DailyTokenLimit.Set, params.DailyTokenLimit.Value, ada.DailyTokenLimit) &&
			optSama(params.MonthlyTokenLimit.Set, params.MonthlyTokenLimit.Value, ada.MonthlyTokenLimit)
		if sama && params.ExpiresAt.Set {
			// B-646: Clear (Value nil) "sama" hanya bila
			// tersimpan memang tanpa kedaluwarsa.
			if params.ExpiresAt.Value == nil {
				sama = ada.ExpiresAt == nil
			} else {
				sama = ada.ExpiresAt != nil && params.ExpiresAt.Value.Equal(*ada.ExpiresAt)
			}
		}
		if sama && params.IPAllowlist != nil {
			sama = himpunanPrefiksSama(params.IPAllowlist, ada.IPAllowlist)
		}
		if sama {
			mapRepoError(w, r, keys.ErrNoChanges, "api key")
			return
		}
	}

	// Mutasi + baca cakupan satu transaksi: kegagalan baca membatalkan
	// mutasi, bukan 500 sesudah commit yang retry-nya kena no_changes.
	var detail KeyDetailResponse
	err := repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txRepo := h.keyRepo.WithQuerier(q)
		k, err := txRepo.Update(ctx, id, params)
		if err != nil {
			return err
		}
		detail, err = keyDetailResponseRepo(ctx, txRepo, k)
		return err
	})
	if err != nil {
		mapRepoError(w, r, err, "api key")
		return
	}

	h.writeAudit(ctx, r, "update", "api_key", id, nil)
	_ = h.respond(w, r, http.StatusOK, detail)
}

// bersihkanCounterRateLimitKey menghapus seluruh counter rate limit Redis
// milik satu API key (pola routex:rl:apikey:<id>:*).
//
// Tanpa ini, menghapus/merotasi kunci meninggalkan counter
// yatim sampai TTL jendelanya habis (audit3 V-LN-16) — paling lama jendela
// bulanan — dan kunci BARU hasil rotasi yang kebetulan mewarisi id yang sama
// di masa depan akan mewarisi pula hitungan kunci lama. Best-effort:
// kegagalan Redis hanya dicatat, tidak menggagalkan operasi kunci yang
// sudah berhasil di database.
func (h *Handlers) bersihkanCounterRateLimitKey(ctx context.Context, id string) {
	// Counter dicatat dengan ID kanonik huruf kecil dari database,
	// sedangkan pemanggil meneruskan ID mentah dari path URL: tanpa
	// normalisasi ini pola SCAN meleset untuk UUID berhuruf besar dan
	// counter kunci lama lolos dari pembersihan (temuan Neon ronde 2
	// PR #52, keluarga BE-02).
	id = strings.ToLower(strings.TrimSpace(id))
	if h.redis == nil || id == "" {
		return
	}
	pola := cache.Key(cache.NamespaceRateLimit, "apikey", id) + ":*"
	var cursor uint64
	for {
		kunci, berikut, err := h.redis.Scan(ctx, cursor, pola, 100).Result()
		if err != nil {
			h.logger.WarnContext(ctx, "gagal memindai counter rate limit kunci",
				"api_key_id", id, "error", err)
			return
		}
		if len(kunci) > 0 {
			if err := h.redis.Del(ctx, kunci...).Err(); err != nil {
				h.logger.WarnContext(ctx, "gagal menghapus counter rate limit kunci",
					"api_key_id", id, "error", err)
				return
			}
		}
		cursor = berikut
		if cursor == 0 {
			return
		}
	}
}

// rotateAPIKey menangani POST /api-keys/{id}/rotate.
//
// Semantik rotasi yang BERLAKU dan disengaja (putusan B-113, dikunci test
// TestRotateAPIKeySemantikBuatBaruB113): rotasi MENERBITKAN kunci baru
// ber-ID baru yang mewarisi seluruh setelan kunci lama, lalu MENCABUT
// kunci lama (status revoked, final). ID kunci lama TIDAK berpindah ke
// kunci baru, dan riwayat request tetap terpisah per ID — itulah gunanya
// rantai rotated_from/Lineage di repo keys, pasangan event
// api_key.revoked + api_key.created, dan field new_key_id pada audit
// aksi ini. "Rotate" di sini berarti mengganti KREDENSIAL (rahasia) yang
// dipakai klien, bukan menulis ulang rahasia pada baris yang sama;
// operator yang ingin mematikan sementara tanpa mengganti kredensial
// memakai toggle, dan yang ingin membuang baris memakai DELETE.
func (h *Handlers) rotateAPIKey(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	var actorID *string
	if p, ok := auth.PrincipalFrom(ctx); ok && p != nil {
		actorID = &p.User.ID
	}

	// Rotasi + baca cakupan pengganti satu transaksi: id bukan UUID
	// dijawab Rotate sebagai ErrNotFound (404, bukan 400 dari cast
	// GetAllowed), dan cakupan yang dilaporkan adalah yang benar-benar
	// tersalin — bukan bacaan pra-transaksi yang bisa basi oleh edit
	// bersamaan (TOCTOU).
	var created *keys.Created
	var cakupanModel, cakupanProvider []string
	err := repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txRepo := h.keyRepo.WithQuerier(q)
		var err error
		created, err = txRepo.Rotate(ctx, id, actorID)
		if err != nil {
			return err
		}
		cakupanModel, cakupanProvider, err = txRepo.GetAllowed(ctx, created.Key.ID)
		return err
	})
	if err != nil {
		mapRepoError(w, r, err, "rotasi api key")
		return
	}

	h.bersihkanCounterRateLimitKey(ctx, id)
	// Temuan Neon ronde 1 PR #52: rotasi kini memindahkan baris
	// budgets/rate_limits/routing_rules (BE-10) — ketiga cache
	// kebijakan wajib diinvalidasi seperti pada mutasi langsung
	// tabel-tabel itu, agar jendela TTL tidak menyajikan kebijakan
	// yang masih menunjuk kunci lama.
	h.invalidateBudgets()
	h.invalidateRateLimits()
	h.invalidateRules(ctx)
	h.writeAudit(ctx, r, "rotate", "api_key", id, map[string]any{"new_key_id": created.Key.ID})
	// Rotasi adalah pencabutan + pembuatan dalam satu tindakan: kedua event
	// diproduksi supaya pelanggan tidak melewatkan salah satunya.
	h.pancarkanEvent(ctx, "api_key.revoked", map[string]any{
		"api_key_id": id,
		"reason":     "rotasi",
	})
	h.pancarkanEvent(ctx, "api_key.created", map[string]any{
		"api_key_id": created.Key.ID,
		"name":       created.Key.Name,
		"prefix":     created.Key.Prefix,
	})
	// DTO dibangun dari cakupan tersimpan pengganti (dibaca di dalam
	// transaksi rotasi di atas), bukan nil — lihat B-112/B-1899.
	_ = h.respond(w, r, http.StatusOK, KeyCreatedResponse{
		Key:    toKeyDTO(created.Key, cakupanModel, cakupanProvider),
		Masked: created.Key.Masked(),
		RawKey: created.Raw.Reveal(),
	})
}

// deleteAPIKey menangani DELETE /api-keys/{id}: penghapusan permanen (B-080).
//
// Sejak siklus hidup kunci disederhanakan, inilah satu-satunya cara membuang
// key selamanya — endpoint pencabutan tersendiri sudah dicabut. Matikan
// sementara lewat toggle, ganti rahasia lewat rotate, buang lewat sini.
// Riwayat request tidak ikut terhapus: baris requests menyimpan snapshot
// nama key dari saat request dicatat (lihat keys.Repo.Delete).
func (h *Handlers) deleteAPIKey(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	err := repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		if err := h.keyRepo.WithQuerier(q).Delete(ctx, id); err != nil {
			return err
		}
		return hapusPolimorfikTx(ctx, q, policy.ScopeAPIKey, id)
	})
	if err != nil {
		mapRepoError(w, r, err, "api key")
		return
	}
	h.invalidateKebijakanPolimorfik(ctx)

	h.bersihkanCounterRateLimitKey(ctx, id)
	h.writeAudit(ctx, r, "delete", "api_key", id, nil)
	// Pelanggan webhook tetap diberi tahu bahwa key ini mati permanen, lewat
	// event yang sama seperti matinya key oleh rotasi; reason membedakannya.
	h.pancarkanEvent(ctx, "api_key.revoked", map[string]any{
		"api_key_id": id,
		"reason":     "dihapus permanen",
	})
	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "deleted"})
}

func (h *Handlers) toggleAPIKey(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// Body selaras dengan semua toggle lain di sistem (B-080): {enabled: bool}.
	// Bentuk lama {status: "active"|"disabled"} hanya dipakai toggle ini dan
	// kini ditolak decodeJSON sebagai field tak dikenal. Field enabled yang
	// ABSEN juga ditolak 400 (B-088, decodeToggleEnabled) — tidak pernah
	// ditafsirkan sebagai false.
	enabled, err := decodeToggleEnabled(r)
	if err != nil {
		tolakToggle(w, r, err)
		return
	}

	status := keys.StatusDisabled
	if enabled {
		status = keys.StatusActive
	}

	// B-469: toggle ke status yang SUDAH berlaku adalah no-op —
	// tanpa audit "toggle" (efek samping penonaktifan hanya
	// bermakna pada transisi nyata). Kunci yang tidak ditemukan
	// dibiarkan jatuh ke SetStatus yang menjawab errornya seperti
	// biasa.
	if ada, err := h.keyRepo.GetByID(ctx, id); err == nil && ada != nil && ada.Status == status {
		h.respondKeyDetail(w, r, http.StatusOK, ada)
		return
	}

	var detail KeyDetailResponse
	err = repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txRepo := h.keyRepo.WithQuerier(q)
		k, err := txRepo.SetStatus(ctx, id, status)
		if err != nil {
			return err
		}
		detail, err = keyDetailResponseRepo(ctx, txRepo, k)
		return err
	})
	if err != nil {
		mapRepoError(w, r, err, "api key")
		return
	}

	// BE-11 (issue #49): penonaktifan TIDAK menghapus counter rate
	// limit. Berbeda dengan hapus permanen dan rotasi (pengenal lama
	// tidak pernah kembali, counter-nya yatim — V-LN-16), kunci yang
	// dinonaktifkan bisa diaktifkan lagi dengan pengenal yang sama;
	// menghapus counter-nya berarti kuota harian/bulanan yang sudah
	// terpakai ikut terhapus dan pengaktifan kembali memberi jendela
	// bersih di tengah periode berjalan.
	h.writeAudit(ctx, r, "toggle", "api_key", id, map[string]any{"enabled": enabled})
	_ = h.respond(w, r, http.StatusOK, detail)
}

func (h *Handlers) getAPIKeyAllowed(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// B-1374: keberadaan kunci diperiksa dulu, seperti jalur tulis
	// (B-471). GetAllowed atas kunci yang tidak ada menjawab dua
	// daftar kosong TANPA error, dan daftar kosong di permukaan ini
	// bermakna "tanpa pembatasan" — kunci hantu terbaca ada dan tak
	// terbatas. Kini kunci yang tidak ditemukan menjawab 404.
	if _, err := h.keyRepo.GetByID(ctx, id); err != nil {
		mapRepoError(w, r, err, "api key")
		return
	}

	mIDs, pIDs, err := h.keyRepo.GetAllowed(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "izin model/provider api key")
		return
	}

	_ = h.respond(w, r, http.StatusOK, KeyAllowedResponse{
		ModelIDs:    mIDs,
		ProviderIDs: pIDs,
	})
}

// setAllowedAPIKey memasang daftar izin model/provider sebuah
// kunci dengan semantik HIMPUNAN PENUH (KEPUTUSAN TERCATAT B-417,
// dipertahankan sesudah diperiksa di Putaran Bersih #5): body
// adalah keadaan akhir yang diminta, bukan tambalan parsial —
// PUT {} dengan sadar mengosongkan daftar, dan daftar kosong
// adalah keadaan sah yang bermakna "tanpa pembatasan". Ini
// endpoint set (seperti setRuleProviders untuk ikatan aturan,
// B-184), BUKAN update field per field seperti updateAPIKey yang
// wajib membedakan tak-disebut (B-369): menerapkan pembedaan itu
// di sini justru menghapus satu-satunya cara menyatakan
// "cabut semua pembatasan" lewat permukaan ini. B-434 menambahkan
// deteksi no-op di atas semantik itu: himpunan yang identik dengan
// yang tersimpan tidak lagi ditulis ulang maupun diaudit sebagai
// perubahan (keputusan induk atas koreksi rumusan B-417).
func (h *Handlers) setAllowedAPIKey(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	var req struct {
		ModelIDs         []string `json:"model_ids"`
		ProviderIDs      []string `json:"provider_ids"`
		AllowedModels    []string `json:"allowed_models"`
		AllowedProviders []string `json:"allowed_providers"`
	}
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	if len(req.ModelIDs) == 0 && len(req.AllowedModels) > 0 {
		req.ModelIDs = req.AllowedModels
	}
	if len(req.ProviderIDs) == 0 && len(req.AllowedProviders) > 0 {
		req.ProviderIDs = req.AllowedProviders
	}

	// B-201: slug/nama yang tidak dikenal ditolak 400 di sini (menyebut
	// nilainya), bukan 500 dari cast uuid[] di repo.
	if err := h.validasiDaftarPutihAPIKey(ctx, req.ModelIDs, req.ProviderIDs); err != nil {
		tulisErrDaftarPutih(w, r, err)
		return
	}

	// B-471: keberadaan kunci diperiksa SEBELUM deteksi identik.
	// Untuk kunci yang tidak ada, GetAllowed menjawab dua daftar
	// kosong TANPA error, jadi himpunan kosong selalu terbaca
	// "identik" dan kunci hantu menerima 200 {"status":"updated"}
	// — sukses bohong untuk entitas yang tidak pernah ada. Kini
	// kunci yang tidak ditemukan menjawab 404 seperti permukaan
	// lain; himpunan tak-kosong pada kunci hantu tetap 400
	// invalid_reference dari jalur tulis (FK repo), sama seperti
	// sebelumnya.
	if _, err := h.keyRepo.GetByID(ctx, id); err != nil {
		mapRepoError(w, r, err, "api key")
		return
	}

	// B-434: penetapan himpunan yang IDENTIK dengan yang tersimpan
	// adalah no-op — tanpa DELETE+INSERT di repo dan tanpa audit
	// perubahan, tetapi respons tetap sukses (ini endpoint set,
	// bukan update parsial: no-op-nya bukan kesalahan pemanggil).
	// Perbandingannya atas himpunan UUID hasil resolusi, karena
	// body boleh menyebut slug model / nama provider sedangkan
	// yang tersimpan selalu UUID.
	if h.allowedIdentikDenganTersimpan(ctx, id, req.ModelIDs, req.ProviderIDs) {
		_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "updated"})
		return
	}

	if err := h.keyRepo.SetAllowed(ctx, id, req.ModelIDs, req.ProviderIDs); err != nil {
		mapRepoError(w, r, err, "izin model/provider api key")
		return
	}

	h.writeAudit(ctx, r, "set_allowed", "api_key", id, map[string]any{"models": req.ModelIDs, "providers": req.ProviderIDs})
	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "updated"})
}

// himpunanPrefiksSama membandingkan dua daftar prefiks IP sebagai
// HIMPUNAN (urutan tidak bermakna bagi allowlist; B-469).
func himpunanPrefiksSama(a, b []netip.Prefix) bool {
	if len(a) != len(b) {
		return false
	}
	himpunan := make(map[string]bool, len(a))
	for _, p := range a {
		himpunan[p.String()] = true
	}
	for _, p := range b {
		if !himpunan[p.String()] {
			return false
		}
	}
	return true
}

// allowedIdentikDenganTersimpan melaporkan apakah himpunan
// model/provider yang diminta — sesudah diresolusi ke UUID dengan
// semantik yang sama seperti repo (slug model lewat GetByModelID,
// nama provider lewat GetByName, UUID diteruskan dengan normalisasi
// huruf kecil) — PERSIS sama dengan himpunan yang tersimpan untuk
// kunci ini (B-434). Kegagalan membaca atau meresolusi apa pun
// menjawab false (bukan no-op): jalur tulis normal yang memutuskan,
// supaya deteksi ini tidak pernah menelan perubahan yang nyata.
func (h *Handlers) allowedIdentikDenganTersimpan(ctx context.Context, keyID string, modelIDs, providerIDs []string) bool {
	if h.keyRepo == nil {
		return false
	}
	tersimpanModel, tersimpanProvider, err := h.keyRepo.GetAllowed(ctx, keyID)
	if err != nil {
		return false
	}
	resolusiModel, ok := h.resolusiHimpunanModel(ctx, modelIDs)
	if !ok {
		return false
	}
	resolusiProvider, ok := h.resolusiHimpunanProvider(ctx, providerIDs)
	if !ok {
		return false
	}
	return himpunanTeksSama(tersimpanModel, resolusiModel) && himpunanTeksSama(tersimpanProvider, resolusiProvider)
}

// resolusiHimpunanModel mengubah daftar slug/UUID model menjadi
// himpunan UUID kanonis; ok=false bila ada entri yang tidak bisa
// diresolusi di lapisan handler ini.
func (h *Handlers) resolusiHimpunanModel(ctx context.Context, mentah []string) (map[string]bool, bool) {
	hasil := make(map[string]bool, len(mentah))
	for _, s := range mentah {
		s = strings.TrimSpace(s)
		if s == "" {
			continue
		}
		if bentukUUID(s) {
			hasil[strings.ToLower(s)] = true
			continue
		}
		if h.modelRepo == nil {
			return nil, false
		}
		m, err := h.modelRepo.GetByModelID(ctx, s)
		if err != nil {
			return nil, false
		}
		hasil[strings.ToLower(m.ID)] = true
	}
	return hasil, true
}

// resolusiHimpunanProvider adalah pasangan resolusiHimpunanModel
// untuk provider (nama lewat GetByName).
func (h *Handlers) resolusiHimpunanProvider(ctx context.Context, mentah []string) (map[string]bool, bool) {
	hasil := make(map[string]bool, len(mentah))
	for _, s := range mentah {
		s = strings.TrimSpace(s)
		if s == "" {
			continue
		}
		if bentukUUID(s) {
			hasil[strings.ToLower(s)] = true
			continue
		}
		if h.providerRepo == nil {
			return nil, false
		}
		p, err := h.providerRepo.GetByName(ctx, s)
		if err != nil {
			return nil, false
		}
		hasil[strings.ToLower(p.ID)] = true
	}
	return hasil, true
}

// himpunanTeksSama melaporkan apakah daftar tersimpan (UUID dari
// GetAllowed) dan himpunan hasil resolusi memuat anggota yang persis
// sama — urutan dan duplikat tidak bermakna di kedua sisi.
func himpunanTeksSama(tersimpan []string, resolusi map[string]bool) bool {
	if len(tersimpan) != len(resolusi) {
		return false
	}
	for _, s := range tersimpan {
		if !resolusi[strings.ToLower(s)] {
			return false
		}
	}
	return true
}

// -----------------------------------------------------------------------------
// Admin Users Handlers
// -----------------------------------------------------------------------------

func (h *Handlers) listUsers(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	// B-1439: parameter limit dulu diabaikan (Limit ditanam
	// DefaultPageLimit) padahal listAPIKeys dan listAuditLogs di paket
	// yang sama menghormatinya — samakan pola penguraiannya persis.
	limit, ok := limitQueryAtau400(w, r)
	if !ok {
		return
	}
	page := repo.Page{
		Limit:  limit,
		Cursor: r.URL.Query().Get("cursor"),
	}

	userPage, err := h.usersRepo.List(ctx, identity.UserFilter{}, page)
	if err != nil {
		mapRepoError(w, r, err, "pengguna")
		return
	}

	usersDTO := make([]UserDTO, 0, len(userPage.Users))
	for _, u := range userPage.Users {
		usersDTO = append(usersDTO, toUserDTO(&u))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[UserDTO]{
		Items:      usersDTO,
		NextCursor: userPage.NextCursor,
	})
}

func (h *Handlers) getUser(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	u, err := h.usersRepo.GetByID(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "pengguna")
		return
	}

	_ = h.respond(w, r, http.StatusOK, UserDetailResponse{
		User:        toUserDTO(&u),
		Roles:       u.Roles(),
		Permissions: u.Permissions(),
	})
}

// Nilai field "role" yang sah pada pembuatan/pembaruan pengguna (B-102).
// Taksonominya dua tingkat, mengikuti model yang hidup di kode: "admin"
// (peran Admin, izin "*") dan "user" (pengguna biasa tanpa izin admin).
const (
	peranAdmin = "admin"
	peranUser  = "user"
)

// uraiPeran menerjemahkan nilai field "role" menjadi status admin. Nilai
// kosong BUKAN peran: pemanggil memutuskan maknanya (pada pembuatan =
// bawaan non-admin; pada pembaruan = peran tidak diubah). Nilai lain di
// luar dua peran yang sah ditolak (sah=false) supaya salah ketik tidak
// diam-diam menjadi keputusan kewenangan.
func uraiPeran(role string) (isAdmin bool, sah bool) {
	switch strings.ToLower(strings.TrimSpace(role)) {
	case peranAdmin:
		return true, true
	case peranUser:
		return false, true
	default:
		return false, false
	}
}

type createUserReq struct {
	Email              string `json:"email"`
	Name               string `json:"name"`
	Password           string `json:"password"`
	MustChangePassword bool   `json:"must_change_password"`
	// Role adalah peran yang diminta: "admin" atau "user". Kosong berarti
	// bawaan AMAN non-admin (B-102) — admin hanya lahir dari permintaan
	// eksplisit, tidak pernah dari ketiadaan field.
	Role string `json:"role"`
}

func (h *Handlers) createUser(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var req createUserReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	isAdmin := false
	if req.Role != "" {
		var sah bool
		isAdmin, sah = uraiPeran(req.Role)
		if !sah {
			httpx.BadRequest(w, r, "invalid_role", fmt.Sprintf("role %q tidak sah; nilai yang diterima: %q atau %q", req.Role, peranAdmin, peranUser))
			return
		}
	}

	u, err := h.usersRepo.Create(ctx, identity.NewUser{
		Email:              req.Email,
		DisplayName:        req.Name,
		Password:           security.Secret(req.Password),
		MustChangePassword: req.MustChangePassword,
		IsAdmin:            isAdmin,
	})
	if err != nil {
		mapRepoError(w, r, err, "pengguna")
		return
	}

	h.writeAudit(ctx, r, "create", "user", u.ID, map[string]any{"email": u.Email, "is_admin": u.IsAdmin})
	_ = h.respond(w, r, http.StatusCreated, toUserDTO(&u))
}

func (h *Handlers) updateUser(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// B-663: name dibaca dengan fieldNullable pencatat kehadiran.
	// display_name adalah kolom nullable, tetapi string polos
	// melebur null dan "" menjadi "tidak dikirim", sehingga nama
	// tampilan tak bisa dikosongkan dengan ejaan apa pun (null
	// tercampur hilang senyap; "" ditelan penjaga no_changes).
	var req struct {
		Name   fieldNullable[string] `json:"name"`
		Status string                `json:"status"`
		Role   *string               `json:"role"`
	}
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	// Validasi seluruh body DI MUKA, sebelum mutasi pertama (B-194).
	// Urutan lama bermutasi langkah demi langkah — nama ter-commit lebih
	// dulu, validasi peran menyusul — sehingga body campuran sah+tak sah
	// (mis. {name, role:"bogus"}) meninggalkan perubahan parsial yang
	// terjadi TANPA catatan audit. Kini semua yang bisa divalidasi dari
	// body dan keadaan awal target divalidasi di sini; penjaga yang
	// bergantung keadaan berubah (admin aktif terakhir) tetap di dalam
	// transaksinya masing-masing di bawah.
	var peranBaru *bool
	if req.Role != nil {
		isAdmin, sah := uraiPeran(*req.Role)
		if !sah {
			httpx.BadRequest(w, r, "invalid_role", fmt.Sprintf("role %q tidak sah; nilai yang diterima: %q atau %q", *req.Role, peranAdmin, peranUser))
			return
		}
		peranBaru = &isAdmin
	}
	if req.Status != "" && !identity.UserStatus(req.Status).Valid() {
		httpx.BadRequest(w, r, "invalid_status", fmt.Sprintf("status %q tidak sah; nilai yang diterima: %q, %q, atau %q", req.Status, identity.UserStatusActive, identity.UserStatusDisabled, identity.UserStatusLocked))
		return
	}

	// Target dibaca sekali di muka: 404 untuk pengguna yang tidak ada
	// kini mendahului semua mutasi (bukan muncul sesudah sebagian
	// ter-commit), dan keadaannya adalah dasar pemeriksaan diri.
	target, err := h.usersRepo.GetByID(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "pengguna")
		return
	}
	diriSendiri := false
	if p, ok := auth.PrincipalFrom(ctx); ok && p != nil && strings.EqualFold(p.User.ID, id) {
		diriSendiri = true
	}
	// Menurunkan peran akun SENDIRI DITOLAK, sejajar penonaktifan
	// akun sendiri: sesi curian tidak boleh dipakai mengunci
	// admin keluar dari kewenangannya sendiri tanpa jejak khusus.
	if diriSendiri && peranBaru != nil && target.IsAdmin && !*peranBaru {
		httpx.WriteError(w, r, http.StatusConflict, httpx.ErrTypeInvalidRequest, "self_demote_forbidden", "peran akun sendiri tidak bisa diturunkan; minta admin lain yang melakukannya")
		return
	}
	// Mengubah status akun SENDIRI menjadi non-aktif DITOLAK: salah klik
	// atau sesi curian langsung mengunci admin keluar tanpa jejak khusus.
	if diriSendiri && req.Status != "" && identity.UserStatus(req.Status) != identity.UserStatusActive {
		httpx.WriteError(w, r, http.StatusConflict, httpx.ErrTypeInvalidRequest, "self_disable_forbidden", "akun sendiri tidak bisa dinonaktifkan; minta admin lain yang melakukannya")
		return
	}

	// B-400: body kosong total bukan pembaruan. Sebelumnya ia
	// lolos semua penjaga (tidak ada field yang divalidasi),
	// menjawab 200, DAN tetap menulis baris audit "update" di
	// akhir handler — jejak perubahan yang tidak pernah terjadi.
	// Repo identity tidak mengenal ErrNoChanges, jadi penolakan
	// no_changes ditegakkan di sini, sesudah validasi + muat
	// target + penjaga diri (404 dan penolakan diri tetap
	// mendahului), sebelum mutasi dan audit apa pun.
	if !req.Name.Disebut && req.Status == "" && req.Role == nil {
		httpx.BadRequest(w, r, "no_changes", "tidak ada perubahan yang diminta untuk pengguna")
		return
	}

	// B-433: nilai-sama total juga bukan pembaruan. Penjaga B-400
	// hanya memeriksa KEHADIRAN field, jadi body berisi yang
	// nilainya persis sama dengan yang tersimpan (mis.
	// {"role":"user"} ke non-admin) lolos sebagai nol mutasi
	// tetapi tetap menjawab 200 + audit "update" — dan tetangganya
	// (nama/status nilai-sama) bahkan tetap menulis DB, memicu
	// trigger updated_at untuk perubahan logis nol. Kini perbedaan
	// dihitung per field terhadap target yang sudah dimuat:
	// tidak ada satu pun field yang berbeda → 400 no_changes
	// tanpa mutasi dan tanpa audit, konsisten pola permukaan
	// update lain; field yang nilainya sama dilewati penulisannya
	// satu per satu bila field lain memang berubah.
	// B-663: null dan "" pada name sama-sama perintah kosongkan —
	// nilai tulis "" diteruskan ke UpdateProfile yang sudah
	// memetakannya menjadi NULL. Perbandingan perubahan tetap
	// atas nilai ter-trim terhadap nama tersimpan, seperti
	// sebelumnya untuk nilai non-kosong.
	namaBerubah := false
	var namaTulis *string
	if req.Name.Disebut {
		mentah := ""
		if req.Name.Nilai != nil {
			mentah = *req.Name.Nilai
		}
		if strings.TrimSpace(mentah) != target.DisplayName {
			namaBerubah = true
			namaTulis = &mentah
		}
	}
	statusBerubah := req.Status != "" && identity.UserStatus(req.Status) != target.Status
	peranBerubah := peranBaru != nil && *peranBaru != target.IsAdmin
	if !namaBerubah && !statusBerubah && !peranBerubah {
		httpx.BadRequest(w, r, "no_changes", "tidak ada perubahan yang diminta untuk pengguna")
		return
	}

	// BE-14: SELURUH mutasi berjalan dalam SATU transaksi berkunci
	// advisory. Urutan lama menjalankan nama, peran, dan status sebagai
	// langkah terpisah (nama langsung ter-commit; peran turun dan status
	// non-aktif masing-masing transaksinya sendiri), sehingga penolakan
	// penjaga admin-terakhir (409) di langkah peran/status meninggalkan
	// perubahan nama yang sudah terlanjur tersimpan — dan karena audit
	// hanya ditulis di akhir, perubahan itu terjadi TANPA jejak audit.
	// Kini penolakan menggulung semuanya: jawaban 409 berarti nol
	// perubahan tersimpan, dan jawaban 200 berarti semuanya tersimpan.
	sebabTerakhir := ""
	labelGagal := "pengguna"
	err = repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		if err := kunciPenjagaAdminTx(ctx, q); err != nil {
			return err
		}
		users := identity.NewUsers(q)

		if namaBerubah {
			if _, err := users.UpdateProfile(ctx, id, identity.ProfileUpdate{
				DisplayName: namaTulis,
			}); err != nil {
				return err
			}
		}

		// Perubahan peran (B-102): "admin" menaikkan, "user" menurunkan.
		// Field absen (nil) berarti peran tidak disentuh — berbeda dari
		// pembuatan, ketiadaan field di sini tidak boleh menafsirkan apa
		// pun. Nilai peran dan penolakan turun-peran-sendiri sudah
		// divalidasi di muka (B-194).
		if peranBerubah {
			labelGagal = "peran pengguna"
			if *peranBaru {
				if _, err := users.SetAdmin(ctx, id, true); err != nil {
					return err
				}
			} else {
				// Menurunkan ADMIN AKTIF TERAKHIR DITOLAK (lockout
				// total). Target dibaca segar di dalam transaksi:
				// pemeriksaan tetap FAIL-CLOSED (audit F5) — kegagalan
				// query membatalkan seluruh mutasi.
				segar, err := users.GetByID(ctx, id)
				if err != nil {
					return err
				}
				if segar.IsAdmin {
					if segar.Status == identity.UserStatusActive {
						jumlah, err := users.CountActiveAdmins(ctx)
						if err != nil {
							return err
						}
						if jumlah <= 1 {
							sebabTerakhir = "peran"
							return errAdminAktifTerakhir
						}
					}
					if _, err := users.SetAdmin(ctx, id, false); err != nil {
						return err
					}
				}
			}
		}

		if statusBerubah {
			labelGagal = "status pengguna"
			if identity.UserStatus(req.Status) != identity.UserStatusActive {
				// (Penolakan non-aktif akun sendiri sudah divalidasi di
				// muka, B-194.) Menonaktifkan admin aktif TERAKHIR
				// DITOLAK: mencegah lockout sistem. Yang dijaga adalah
				// jumlah ADMIN aktif (B-102): menonaktifkan pengguna
				// biasa tidak mengurangi admin sama sekali. Bacaan
				// segar di sini sudah mencerminkan perubahan peran di
				// atas dalam transaksi yang sama — pengguna yang baru
				// diturunkan perannya memang bukan admin lagi, dan
				// penjaga penurunannya sendiri sudah menolak bila ia
				// admin aktif terakhir.
				segar, err := users.GetByID(ctx, id)
				if err != nil {
					return err
				}
				if segar.IsAdmin && segar.Status == identity.UserStatusActive {
					jumlah, err := users.CountActiveAdmins(ctx)
					if err != nil {
						return err
					}
					if jumlah <= 1 {
						sebabTerakhir = "status"
						return errAdminAktifTerakhir
					}
				}
			}
			if _, err := users.SetStatus(ctx, id, identity.UserStatus(req.Status)); err != nil {
				return err
			}
		}
		return nil
	})
	if errors.Is(err, errAdminAktifTerakhir) {
		pesan := "pengguna ini admin aktif terakhir; buat admin lain dulu sebelum menonaktifkannya"
		if sebabTerakhir == "peran" {
			pesan = "pengguna ini admin aktif terakhir; buat admin lain dulu sebelum menurunkan perannya"
		}
		httpx.WriteError(w, r, http.StatusConflict, httpx.ErrTypeInvalidRequest, "last_admin_forbidden", pesan)
		return
	}
	if err != nil {
		mapRepoError(w, r, err, labelGagal)
		return
	}

	// Audit ditulis SEBELUM baca-ulang (B-194): catatan perubahan tidak
	// boleh bergantung pada keberhasilan membaca kembali baris yang baru
	// diubah — kegagalan baca-ulang tetap menjawab 500, tetapi perubahan
	// yang nyata itu wajib sudah teraudit.
	// Jejak audit memakai ID kanonik target (huruf kecil), bukan id
	// mentah path — pencarian audit membandingkan resource_id secara
	// persis, jadi mutasi via UUID kapital tak terlacak bila memakai id
	// mentah (temuan 4 ronde 1 PR #50).
	h.writeAudit(ctx, r, "update", "user", target.ID, nil)

	// Gagal baca-ulang setelah update berarti 500, BUKAN 200 dengan user
	// kosong: menjawab zero-value membuat operator mengira pengguna terhapus
	// datanya.
	u, err := h.usersRepo.GetByID(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "pengguna")
		return
	}
	_ = h.respond(w, r, http.StatusOK, toUserDTO(&u))
}

func (h *Handlers) deleteUser(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// Menghapus akun sendiri DITOLAK: lewat sesi curian ini berarti lockout
	// seketika, dan lewat klik yang salah berarti kehilangan akses admin tanpa
	// ada yang bisa mengembalikannya kecuali akses DB langsung.
	if p, ok := auth.PrincipalFrom(ctx); ok && p != nil && strings.EqualFold(p.User.ID, id) {
		httpx.WriteError(w, r, http.StatusConflict, httpx.ErrTypeInvalidRequest, "self_delete_forbidden", "akun sendiri tidak bisa dihapus; minta admin lain yang menghapusnya")
		return
	}
	// Menghapus admin aktif TERAKHIR DITOLAK untuk mencegah lockout sistem.
	// Pemeriksaan dan penghapusannya satu transaksi berkunci advisory, sama
	// seperti penonaktifan di updateUser — pola periksa-lalu-hapus tanpa kunci
	// dapat dilewati penghapusan/penonaktifan bersamaan (audit3 V-AU-10).
	// FAIL-CLOSED seperti sebelumnya (audit F5): error di dalam transaksi =
	// mutasi batal.
	var targetID string
	// M-4: turunan yang ikut ter-cascade dicatat di dalam tx (selagi
	// barisnya ada) supaya sesudah commit counter rate limit key-nya
	// bisa dibersihkan dan cache provider BYOK diinvalidasi —
	// sejajar deleteAPIKey/deleteProvider.
	var keyTurunan []string
	var punyaBYOK bool
	err := repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		if err := kunciPenjagaAdminTx(ctx, q); err != nil {
			return err
		}
		users := identity.NewUsers(q)
		target, err := users.GetByID(ctx, id)
		if err != nil {
			return err
		}
		targetID = target.ID
		// M-4: kunci baris user FOR UPDATE sebelum membersihkan
		// turunan. Tanpa ini, pembuatan api_key/provider BYOK baru
		// milik user bisa menyelip di antara
		// hapusPolimorfikTurunanUserTx dan users.Delete, lalu
		// ter-cascade tanpa pembersihan polimorfiknya. Kunci ini
		// memblokir penyisipan anak lewat FK FOR KEY SHARE sampai
		// tx selesai. GetByID di atas sudah membuktikan barisnya
		// ada; id kanonik target dipakai di sini.
		var terkunci int
		if err := q.QueryRow(ctx, `select 1 from users where id = $1 for update`, targetID).Scan(&terkunci); err != nil {
			return err
		}
		// Sama seperti penonaktifan: yang dijaga adalah ADMIN aktif
		// terakhir (B-102), bukan pengguna aktif terakhir.
		if target.IsAdmin && target.Status == identity.UserStatusActive {
			jumlah, err := users.CountActiveAdmins(ctx)
			if err != nil {
				return err
			}
			if jumlah <= 1 {
				return errAdminAktifTerakhir
			}
		}
		rows, err := q.Query(ctx, `select id::text from api_keys where owner_user_id = $1`, targetID)
		if err != nil {
			return err
		}
		keyTurunan = keyTurunan[:0]
		for rows.Next() {
			var keyID string
			if err := rows.Scan(&keyID); err != nil {
				rows.Close()
				return err
			}
			keyTurunan = append(keyTurunan, keyID)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		if err := q.QueryRow(ctx,
			`select exists (select 1 from providers where owner_user_id = $1 and is_byok)`,
			targetID).Scan(&punyaBYOK); err != nil {
			return err
		}
		if err := hapusPolimorfikTurunanUserTx(ctx, q, targetID); err != nil {
			return err
		}
		if err := users.Delete(ctx, id); err != nil {
			return err
		}
		return hapusPolimorfikTx(ctx, q, policy.ScopeUser, targetID)
	})
	if errors.Is(err, errAdminAktifTerakhir) {
		httpx.WriteError(w, r, http.StatusConflict, httpx.ErrTypeInvalidRequest, "last_admin_forbidden", "pengguna ini admin aktif terakhir; buat admin lain dulu sebelum menghapusnya")
		return
	}
	if err != nil {
		mapRepoError(w, r, err, "pengguna")
		return
	}

	// Jejak audit memakai ID kanonik dari baris yang benar-benar
	// dihapus (target.ID), sejajar updateUser — bukan olahan parameter
	// mentah (ronde 2 PR #50).
	h.invalidateKebijakanPolimorfik(ctx)
	// M-4: counter rate limit key turunan yang ter-cascade ikut
	// dibersihkan dan pelanggan webhook diberi tahu key itu mati
	// (sejajar deleteAPIKey; reason membedakannya); provider BYOK
	// yang ikut terhapus menginvalidasi harga/filter/cache respons
	// (sejajar deleteProvider). Tanpa BYOK, ketiga cache itu tidak
	// disentuh.
	for _, keyID := range keyTurunan {
		h.bersihkanCounterRateLimitKey(ctx, keyID)
		h.pancarkanEvent(ctx, "api_key.revoked", map[string]any{
			"api_key_id": keyID,
			"reason":     "pemilik dihapus",
		})
	}
	if punyaBYOK {
		if h.priceCache != nil {
			h.priceCache.Invalidate()
		}
		h.invalidateContentFilters()
		h.kosongkanCacheRespons(ctx)
	}
	h.writeAudit(ctx, r, "delete", "user", targetID, nil)
	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "deleted"})
}

func (h *Handlers) forceResetPassword(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	var req struct {
		TempPassword string `json:"temp_password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	// B-1897: ganti password + cabut semua sesi SATU transaksi. Sebelumnya
	// ChangePassword ter-commit lalu RevokeAllOfUser terpisah: gagal
	// langkah kedua meninggalkan password baru dengan sesi lama (yang
	// mungkin bajakan) tetap hidup sampai operator bertindak. Kini gagal
	// salah satu membatalkan keduanya — password lama tetap berlaku dan
	// operator mengulang resetnya utuh.
	var revoked int
	var errRevoke error
	err := repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		if err := h.usersRepo.WithQuerier(q).ChangePassword(ctx, id, security.Secret(req.TempPassword), true); err != nil {
			return err
		}
		revoked, errRevoke = h.sessionsRepo.WithQuerier(q).RevokeAllOfUser(ctx, id)
		return errRevoke
	})
	if errRevoke != nil {
		h.logger.ErrorContext(ctx, "reset password dibatalkan: pencabutan sesi gagal, password tidak berubah",
			"user_id", id, "error", errRevoke)
		h.writeAudit(ctx, r, "force_reset_password", "user", id, map[string]any{
			"sesi_tercabut":         0,
			"pencabutan_sesi_gagal": true,
			// M-3: penanda eksplisit bahwa reset DIBATALKAN atomik
			// (password tidak berubah), membedakannya dari perilaku
			// parsial lama B-271.
			"dibatalkan": true,
		})
		httpx.WriteError(w, r, http.StatusInternalServerError, httpx.ErrTypeAPI,
			"revoke_failed", "pencabutan sesi gagal; reset dibatalkan dan password tidak berubah, coba lagi")
		return
	}
	if err != nil {
		mapRepoError(w, r, err, "reset password")
		return
	}

	h.writeAudit(ctx, r, "force_reset_password", "user", id, map[string]any{"sesi_tercabut": revoked})
	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "password_reset"})
}

// unlockUser menangani POST /api/admin/access/users/{id}/unlock: membuka
// kunci login pengguna secara manual (audit3 B-076). Sebelumnya method repo
// Users.Unlock lengkap dan teruji tetapi tidak terjangkau permukaan mana
// pun — akun terkunci hanya pulih sesudah locked_until kedaluwarsa.
//
// Perilaku untuk pengguna yang memang TIDAK terkunci: idempoten 200 dengan
// keadaan akhirnya (Unlock menolkan penghitung gagal dan mengosongkan
// locked_until; status hanya berubah dari locked). Ini sejajar
// revoke-sessions pada pengguna tanpa sesi yang menjawab 200 count=0.
// Yang ditolak hanya pengguna yang tidak ada (404 dari repo).
//
// Audit (B-648): keadaan SEBELUM unlock dibaca lebih dulu dan audit
// hanya ditulis bila unlock punya efek nyata — pengguna terkunci
// (status locked / locked_until masih berlaku) atau penghitung gagal
// belum nol. Unlock atas pengguna yang sudah terbuka adalah no-op
// murni: tetap 200 idempoten seperti di atas, tetapi TANPA baris
// audit. Sebelumnya setiap ulangan menulis audit "unlock" dengan
// metadata nil (terbukti 1→2→3 per ulangan, PB17-07), sehingga jejak
// audit tercemar peristiwa semu yang tak terbedakan dari unlock
// sungguhan. Audit yang tertulis kini memuat keadaan-sebelum
// (was_locked, failed_login_attempts).
func (h *Handlers) unlockUser(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	sebelum, err := h.usersRepo.GetByID(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "pengguna")
		return
	}

	u, err := h.usersRepo.Unlock(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "pengguna")
		return
	}

	terkunci := sebelum.Status == identity.UserStatusLocked ||
		(sebelum.LockedUntil != nil && sebelum.LockedUntil.After(time.Now()))
	if terkunci || sebelum.FailedLoginAttempts > 0 {
		h.writeAudit(ctx, r, "unlock", "user", id, map[string]any{
			"was_locked":            terkunci,
			"failed_login_attempts": sebelum.FailedLoginAttempts,
		})
	}
	_ = h.respond(w, r, http.StatusOK, toUserDTO(&u))
}

func (h *Handlers) revokeUserSessions(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// B-1376: keberadaan pengguna diperiksa dulu, seperti mutasi
	// pengguna lain (unlockUser dsb.). RevokeAllOfUser atas pengguna
	// yang tidak ada menjawab (0, nil), jadi tanpa pemeriksaan ini
	// pengguna hantu menerima 200 count 0 DAN audit revoke_sessions
	// semu. Pengguna nyata tanpa sesi tetap 200 count 0.
	if _, err := h.usersRepo.GetByID(ctx, id); err != nil {
		mapRepoError(w, r, err, "pengguna")
		return
	}

	count, err := h.sessionsRepo.RevokeAllOfUser(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "sesi")
		return
	}

	h.writeAudit(ctx, r, "revoke_sessions", "user", id, map[string]any{"count": count})
	_ = h.respond(w, r, http.StatusOK, StatusCountResponse{Status: "revoked", Count: int64(count)})
}

// -----------------------------------------------------------------------------
// Sessions Handlers
// -----------------------------------------------------------------------------

func (h *Handlers) listSessions(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	userID := r.URL.Query().Get("user_id")
	// LS-02: user_id eksplisit yang bukan UUID adalah parameter
	// rusak (400 invalid_parameter, kini terdeklarasi OpenAPI),
	// bukan 404 — repo ListActive menjawab ErrNotFound untuk
	// bentuk itu sehingga deklarasi 400 saja akan berdusta.
	// user_id UUID sah tanpa sesi tetap 200 daftar kosong.
	if userID != "" && !bentukUUID(userID) {
		httpx.BadRequest(w, r, "invalid_parameter", "user_id harus UUID")
		return
	}
	if userID == "" {
		if p, ok := auth.PrincipalFrom(ctx); ok && p != nil {
			userID = p.User.ID
		}
	}

	sessions, err := h.sessionsRepo.ListActive(ctx, userID)
	if err != nil {
		mapRepoError(w, r, err, "sesi")
		return
	}

	sessionDTOs := make([]SessionDTO, 0, len(sessions))
	for _, s := range sessions {
		sessionDTOs = append(sessionDTOs, toSessionDTO(s))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[SessionDTO]{
		Items: sessionDTOs,
	})
}

func (h *Handlers) revokeSession(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// B-658 (pola B-648): ulangan atas sesi yang sudah tercabut
	// tetap 200 idempoten, tetapi TANPA audit baru — audit hanya
	// lahir dari pencabutan sungguhan. Revoke lama tak bisa
	// membedakannya (coalesce + RowsAffected keberadaan baris),
	// jadi setiap ulangan menulis audit "revoke" semu yang tak
	// bisa dibedakan dari pencabutan nyata.
	berubah, err := h.sessionsRepo.RevokeBilaAktif(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "sesi")
		return
	}
	if berubah {
		h.writeAudit(ctx, r, "revoke", "session", id, nil)
	}
	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "revoked"})
}

// revokeAllSessions menangani POST /api/admin/access/sessions/revoke-all:
// mencabut SELURUH sesi aktif semua pengguna sekaligus.
//
// Ini saklar respons insiden yang selama ini tidak ada (audit3 V-AU-06):
// daftar sesi hanya bisa dicabut satu per satu atau per pengguna, dan
// runbook lama keliru menyarankan rotasi SESSION_SECRET — padahal keabsahan
// sesi adalah baris database dan secret itu hanya menandatangani token CSRF.
// Sesi operator yang memanggil ikut tercabut (respons ini tetap terkirim;
// request berikutnya wajib masuk ulang) — memang itulah tujuannya.
func (h *Handlers) revokeAllSessions(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	count, err := h.sessionsRepo.RevokeAll(ctx)
	if err != nil {
		mapRepoError(w, r, err, "sesi")
		return
	}

	h.writeAudit(ctx, r, "revoke_all_sessions", "session", "", map[string]any{"count": count})
	_ = h.respond(w, r, http.StatusOK, StatusCountResponse{Status: "revoked", Count: int64(count)})
}
