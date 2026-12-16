package admin

import (
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/security"
)

// -----------------------------------------------------------------------------
// Credentials Handlers
// -----------------------------------------------------------------------------

func (h *Handlers) listCredentials(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// Isolasi BYOK: pastikan pemanggil berhak mengakses provider ini
	if _, err := h.authorizeProviderAccess(ctx, id); err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	items, err := h.credentialRepo.List(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "kredensial")
		return
	}

	// Penanda "Utama" diturunkan dari logika seleksi sebenarnya (B-1255),
	// bukan dari posisi daftar yang terbaru-dulu ini.
	utamaID, err := h.credentialRepo.PemenangPrioritas(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "kredensial")
		return
	}

	creds := make([]CredentialMetaDTO, 0, len(items))
	for _, c := range items {
		dto := toCredentialMetaDTO(c)
		if utamaID != "" && c.ID == utamaID {
			dto.IsPrimary = true
		}
		creds = append(creds, dto)
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[CredentialMetaDTO]{
		Items: creds,
	})
}

type createCredentialReq struct {
	Label        string  `json:"label"`
	APIKey       string  `json:"api_key"`
	ExpiresAt    *string `json:"expires_at"`
	EgressPoolID *string `json:"egress_pool_id"`
}

func (h *Handlers) createCredential(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	providerID := chi.URLParam(r, "id")

	// Isolasi BYOK: pastikan pemanggil berhak mengakses provider ini
	prov, errAkses := h.authorizeProviderAccess(ctx, providerID)
	if errAkses != nil {
		mapRepoError(w, r, errAkses, "provider")
		return
	}

	var req createCredentialReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}
	// B-1387: api_key spasi-saja ditolak (pola B-1336) — pemeriksaan
	// == "" saja meloloskan "   " menjadi kredensial aktif berisi
	// spasi yang pasti ditolak setiap upstream.
	if strings.TrimSpace(req.APIKey) == "" {
		httpx.BadRequest(w, r, "missing_api_key", "api_key wajib diisi")
		return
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
	// B-1388: expires_at lampau ditolak seperti createBan (B-192) —
	// kredensial yang lahir kedaluwarsa tidak pernah terpilih Active
	// dan mengubah provider menjadi "punya kredensial, tak satu pun
	// aktif" dari titik masuk yang tercatat berhasil.
	if exp != nil && exp.Before(time.Now()) {
		httpx.BadRequest(w, r, "expires_in_past", "expires_at tidak boleh di masa lalu")
		return
	}

	var poolID *string
	if req.EgressPoolID != nil && *req.EgressPoolID != "" {
		poolID = req.EgressPoolID
	}

	// B-1304: ikatan pool pada kredensial tunduk pada aturan pasangan
	// relay yang sama, melawan base_url provider pemiliknya.
	if !h.validasiPasanganRelay(w, r, poolID, prov.BaseURL) {
		return
	}

	var actorID *string
	if p, ok := auth.PrincipalFrom(ctx); ok && p != nil {
		actorID = &p.User.ID
	}

	var cred *upstream.CredentialMeta
	err := repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txRepo := h.credentialRepo.WithQuerier(q)
		var err error
		cred, err = txRepo.Create(ctx, upstream.CreateCredentialParams{
			ProviderID:   providerID,
			Label:        req.Label,
			Secret:       security.Secret(req.APIKey),
			ExpiresAt:    exp,
			EgressPoolID: poolID,
			CreatedBy:    actorID,
		})
		if err != nil {
			return err
		}
		return h.writeAuditTx(ctx, q, r, "create", "credential", cred.ID, map[string]any{"provider_id": providerID, "label": cred.Label})
	})
	if err != nil {
		mapRepoError(w, r, err, "kredensial")
		return
	}

	h.kosongkanCacheRespons(ctx)
	_ = h.respond(w, r, http.StatusCreated, toCredentialMetaDTO(cred))
}

func (h *Handlers) deleteCredential(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	providerID := chi.URLParam(r, "id")
	credID := chi.URLParam(r, "cred_id")

	// Isolasi BYOK: pastikan pemanggil berhak mengakses provider ini
	if _, err := h.authorizeProviderAccess(ctx, providerID); err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	// 5.1 & 5.8: Hapus kredensial bersyarat provider_id dan lakukan audit log di dalam transaksi yang sama
	err := repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txRepo := h.credentialRepo.WithQuerier(q)
		if err := txRepo.DeleteOfProvider(ctx, providerID, credID); err != nil {
			return err
		}
		return h.writeAuditTx(ctx, q, r, "delete", "credential", credID, map[string]any{"provider_id": providerID})
	})
	if err != nil {
		mapRepoError(w, r, err, "kredensial")
		return
	}

	h.kosongkanCacheRespons(ctx)
	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "deleted"})
}

func (h *Handlers) toggleCredential(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	providerID := chi.URLParam(r, "id")
	credID := chi.URLParam(r, "cred_id")

	// Isolasi BYOK: pastikan pemanggil berhak mengakses provider ini
	if _, err := h.authorizeProviderAccess(ctx, providerID); err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	enabled, err := decodeToggleEnabled(r)
	if err != nil {
		tolakToggle(w, r, err)
		return
	}

	// B-469: toggle ke keadaan yang SUDAH berlaku adalah no-op —
	// tanpa audit "toggle" dan tanpa siraman cache (siraman pada
	// no-op ikut membuang entri yang tidak berhubungan). Kredensial
	// yang tidak ditemukan / bukan milik provider ini dibiarkan
	// jatuh ke jalur transaksi yang menjawab errornya seperti biasa.
	if ada, err := h.credentialRepo.Get(ctx, credID); err == nil && ada != nil &&
		strings.EqualFold(ada.ProviderID, providerID) && ada.Enabled == enabled {
		_ = h.respond(w, r, http.StatusOK, toCredentialMetaDTO(ada))
		return
	}

	// 5.1 & 5.8: Modifikasi status kredensial bersyarat provider_id dan lakukan audit log di dalam transaksi
	var cred *upstream.CredentialMeta
	err = repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txRepo := h.credentialRepo.WithQuerier(q)
		var err error
		cred, err = txRepo.SetEnabledOfProvider(ctx, providerID, credID, enabled)
		if err != nil {
			return err
		}
		return h.writeAuditTx(ctx, q, r, "toggle", "credential", credID, map[string]any{"provider_id": providerID, "enabled": enabled})
	})
	if err != nil {
		mapRepoError(w, r, err, "kredensial")
		return
	}

	h.kosongkanCacheRespons(ctx)
	_ = h.respond(w, r, http.StatusOK, toCredentialMetaDTO(cred))
}

type setCredentialEgressPoolReq struct {
	// fieldTeks pencatat kehadiran (B-398): *string polos melebur
	// absen/null/"" menjadi perintah melepas ikatan yang sama,
	// jadi PUT {} ikut MEMUTUS ikatan pool kredensial dan dijawab
	// 200. Kini absen = tidak ada yang diminta (400 no_changes);
	// null atau "" eksplisit = lepas ikatan; nilai = ikat.
	EgressPoolID fieldTeks `json:"egress_pool_id"`
}

func (h *Handlers) setCredentialEgressPool(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	providerID := chi.URLParam(r, "id")
	credID := chi.URLParam(r, "cred_id")
	if credID == "" {
		credID = chi.URLParam(r, "credId")
	}

	prov, errAkses := h.authorizeProviderAccess(ctx, providerID)
	if errAkses != nil {
		mapRepoError(w, r, errAkses, "provider")
		return
	}

	var req setCredentialEgressPoolReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	// B-398: kunci absen berarti body tidak meminta apa pun —
	// tolak no_changes SEBELUM keadaan apa pun dibaca/diubah,
	// sejajar permukaan update lain (B-306/B-354). null atau ""
	// yang DISEBUT eksplisit tetap berarti lepas ikatan.
	if !req.EgressPoolID.Disebut {
		httpx.BadRequest(w, r, "no_changes", "tidak ada perubahan yang diminta untuk kredensial")
		return
	}
	poolID := req.EgressPoolID.Nilai
	if poolID != nil && *poolID == "" {
		poolID = nil
	}

	// Verifikasi kredensial terdaftar di bawah provider ini
	cred, err := h.credentialRepo.Get(ctx, credID)
	if err != nil {
		mapRepoError(w, r, err, "kredensial")
		return
	}
	if !strings.EqualFold(cred.ProviderID, providerID) {
		// B-1516: ketidakcocokan pemilik dijawab 404 anti-bocor,
		// bukan 403 — 403 membenarkan kredensial ini ADA di provider
		// lain, sementara operasi saudara (sesi OAuth, detach
		// pemetaan) menjawab 404 untuk keadaan yang sama. Lewat
		// mapRepoError jawabannya tak terbedakan dari kredensial
		// yang memang tidak ada (jalur Get di atas).
		mapRepoError(w, r, repo.ErrNotFound, "kredensial")
		return
	}

	// B-469: ikatan pool yang diminta PERSIS sama dengan yang
	// tersimpan (termasuk lepas-ikatan saat memang tak terikat)
	// adalah no-op — jawab keadaan tersimpan tanpa transaksi,
	// tanpa audit "update_egress_pool", dan tanpa siraman cache:
	// versi lama tetap menjalankan ketiganya pada setiap no-op,
	// jadi endpoint ini mengosongkan seluruh response cache untuk
	// permintaan yang tidak mengubah apa pun.
	// B-499: persisnya tak peka huruf — poolID datang dari body
	// (ejaan bebas) sementara cred.EgressPoolID dari kolom uuid
	// (huruf kecil), jadi ejaan kapital dari pool yang sama dulu
	// terbaca berubah dan tetap menyiram seluruh cache.
	if ptrSamaUUID(cred.EgressPoolID, poolID) {
		_ = h.respond(w, r, http.StatusOK, toCredentialMetaDTO(cred))
		return
	}

	// B-1304: ikatan baru ke pool relay generik divalidasi melawan
	// base_url provider pemilik kredensial ini, dengan pesan
	// penolakan yang sama seperti saat pemakaian. Melepas ikatan
	// (poolID nil) tidak pernah ditolak aturan ini.
	if !h.validasiPasanganRelay(w, r, poolID, prov.BaseURL) {
		return
	}

	err = repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txRepo := h.credentialRepo.WithQuerier(q)
		if err := txRepo.SetCredentialEgressPool(ctx, credID, poolID); err != nil {
			return err
		}
		return h.writeAuditTx(ctx, q, r, "update_egress_pool", "credential", credID, map[string]any{
			"provider_id":    providerID,
			"egress_pool_id": poolID,
		})
	})
	if err != nil {
		mapRepoError(w, r, err, "kredensial")
		return
	}

	updated, err := h.credentialRepo.Get(ctx, credID)
	if err != nil {
		mapRepoError(w, r, err, "kredensial")
		return
	}

	// Pool egress mengubah jalur/akun hulu yang melayani kredensial ini —
	// konteks jawaban berubah tanpa mengubah sidik rute (B-258).
	h.kosongkanCacheRespons(ctx)

	_ = h.respond(w, r, http.StatusOK, toCredentialMetaDTO(updated))
}
