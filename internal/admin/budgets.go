package admin

import (
	"context"
	"errors"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
)

// -----------------------------------------------------------------------------
// Budgets Handlers
// -----------------------------------------------------------------------------

func (h *Handlers) listBudgets(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	// P2 Codex PR #59 (FE-38): hormati parameter limit seperti
	// listRoutingRules — sebelumnya limit diabaikan dan selalu 50,
	// sehingga listAll frontend (limit=200) mencapai penjaga 25
	// halaman fetchAllPages sesudah 1.250 anggaran. Normalize() di
	// ListBudgets membatasi ke MaxPageLimit 500.
	limit, ok := limitQueryAtau400(w, r)
	if !ok {
		return
	}
	page := repo.Page{
		Limit:  limit,
		Cursor: r.URL.Query().Get("cursor"),
	}

	items, next, err := h.policyRepo.ListBudgets(ctx, page)
	if err != nil {
		mapRepoError(w, r, err, "anggaran")
		return
	}

	dtos := make([]BudgetDTO, 0, len(items))
	for _, it := range items {
		dtos = append(dtos, toBudgetDTO(it))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[BudgetDTO]{
		Items:      dtos,
		NextCursor: next,
	})
}

func (h *Handlers) getBudget(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	b, err := h.policyRepo.GetBudget(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "anggaran")
		return
	}

	_ = h.respond(w, r, http.StatusOK, toBudgetDTO(b))
}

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

type createBudgetReq struct {
	Name              string `json:"name"`
	Scope             string `json:"scope"`
	ScopeID           string `json:"scope_id"`
	Period            string `json:"period"`
	LimitUSD          string `json:"limit_usd"`
	MaxSpendUSD       string `json:"max_spend_usd"`
	ActionOnExceed    string `json:"action_on_exceed"`
	Action            string `json:"action"`
	AlertThresholdPct int    `json:"alert_threshold_pct"`
	AlertThreshold    int    `json:"alert_threshold"`
}

func (h *Handlers) createBudget(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var req createBudgetReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	if req.LimitUSD == "" && req.MaxSpendUSD != "" {
		req.LimitUSD = req.MaxSpendUSD
	}
	if req.ActionOnExceed == "" && req.Action != "" {
		req.ActionOnExceed = req.Action
	}
	if req.AlertThresholdPct == 0 && req.AlertThreshold != 0 {
		req.AlertThresholdPct = req.AlertThreshold
	}

	// Semua cakupan diselesaikan di batas tulis — lihat
	// validasiScopeKebijakan (B-196). Cakupan global termasuk di
	// dalamnya: scope_id-nya dipaksa kosong sesuai constraint
	// presence database, seperti yang dulu dilakukan manual di sini.
	scopeID, ok := h.selesaikanScopeID(w, r, req.Scope, req.ScopeID)
	if !ok {
		return
	}
	req.ScopeID = scopeID

	limitUSD, err := upstream.ParseUSD(req.LimitUSD)
	if err != nil {
		httpx.BadRequest(w, r, "invalid_amount", "limit_usd tidak sah: "+err.Error())
		return
	}

	var actorID string
	if p, ok := auth.PrincipalFrom(ctx); ok && p != nil {
		actorID = p.User.ID
	}

	b, err := h.policyRepo.CreateBudget(ctx, policy.CreateBudgetParams{
		Name:              req.Name,
		Scope:             req.Scope,
		ScopeID:           req.ScopeID,
		Period:            req.Period,
		LimitUSD:          limitUSD,
		ActionOnExceed:    req.ActionOnExceed,
		AlertThresholdPct: req.AlertThresholdPct,
		CreatedBy:         actorID,
	})
	if err != nil {
		mapRepoError(w, r, err, "anggaran")
		return
	}

	h.writeAudit(ctx, r, "create", "budget", b.ID, map[string]any{"name": b.Name, "limit_usd": limitUSD.String()})
	h.invalidateBudgets()
	_ = h.respond(w, r, http.StatusCreated, toBudgetDTO(b))
}

func (h *Handlers) updateBudget(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	var req struct {
		Name              *string `json:"name"`
		LimitUSD          *string `json:"limit_usd"`
		MaxSpendUSD       *string `json:"max_spend_usd"`
		ActionOnExceed    *string `json:"action_on_exceed"`
		Action            *string `json:"action"`
		AlertThresholdPct *int    `json:"alert_threshold_pct"`
		AlertThreshold    *int    `json:"alert_threshold"`
		Enabled           *bool   `json:"enabled"`
	}
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	if req.LimitUSD == nil && req.MaxSpendUSD != nil {
		req.LimitUSD = req.MaxSpendUSD
	}
	if req.ActionOnExceed == nil && req.Action != nil {
		req.ActionOnExceed = req.Action
	}
	if req.AlertThresholdPct == nil && req.AlertThreshold != nil {
		req.AlertThresholdPct = req.AlertThreshold
	}

	var lim *upstream.USD
	if req.LimitUSD != nil {
		parsed, err := upstream.ParseUSD(*req.LimitUSD)
		if err != nil {
			httpx.BadRequest(w, r, "invalid_amount", "limit_usd tidak sah: "+err.Error())
			return
		}
		lim = &parsed
	}

	// B-469: nilai-sama bukan perubahan (lihat updateRateLimit).
	if req.Name != nil || lim != nil || req.ActionOnExceed != nil ||
		req.AlertThresholdPct != nil || req.Enabled != nil {
		ada, err := h.policyRepo.GetBudget(ctx, id)
		if err != nil {
			mapRepoError(w, r, err, "anggaran")
			return
		}
		if samaBilaDisebut(req.Name, &ada.Name) &&
			samaBilaDisebut(lim, &ada.LimitUSD) &&
			samaBilaDisebut(req.ActionOnExceed, &ada.ActionOnExceed) &&
			samaBilaDisebut(req.AlertThresholdPct, &ada.AlertThresholdPct) &&
			samaBilaDisebut(req.Enabled, &ada.Enabled) {
			mapRepoError(w, r, policy.ErrNoChanges, "anggaran")
			return
		}
	}

	b, err := h.policyRepo.UpdateBudget(ctx, id, policy.UpdateBudgetParams{
		Name:              req.Name,
		LimitUSD:          lim,
		ActionOnExceed:    req.ActionOnExceed,
		AlertThresholdPct: req.AlertThresholdPct,
		Enabled:           req.Enabled,
	})
	if err != nil {
		mapRepoError(w, r, err, "anggaran")
		return
	}

	h.writeAudit(ctx, r, "update", "budget", id, map[string]any{"name": b.Name})
	h.invalidateBudgets()
	_ = h.respond(w, r, http.StatusOK, toBudgetDTO(b))
}

func (h *Handlers) deleteBudget(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	if err := h.policyRepo.DeleteBudget(ctx, id); err != nil {
		mapRepoError(w, r, err, "anggaran")
		return
	}

	h.writeAudit(ctx, r, "delete", "budget", id, nil)
	h.invalidateBudgets()
	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "deleted"})
}

func (h *Handlers) toggleBudget(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	enabled, err := decodeToggleEnabled(r)
	if err != nil {
		tolakToggle(w, r, err)
		return
	}

	// B-469: toggle nilai-sama adalah no-op (lihat toggleRoutingRule).
	if ada, err := h.policyRepo.GetBudget(ctx, id); err == nil && ada != nil && ada.Enabled == enabled {
		_ = h.respond(w, r, http.StatusOK, toBudgetDTO(ada))
		return
	}

	b, err := h.policyRepo.SetBudgetEnabled(ctx, id, enabled)
	if err != nil {
		mapRepoError(w, r, err, "anggaran")
		return
	}

	h.writeAudit(ctx, r, "toggle", "budget", id, map[string]any{"enabled": enabled})
	h.invalidateBudgets()
	_ = h.respond(w, r, http.StatusOK, toBudgetDTO(b))
}

func (h *Handlers) resetBudget(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// Periode baru WAJIB punya batas akhir (audit3 V-AB-01): reset manual yang
	// menulis period_end NULL membuat anggaran kebal terhadap BudgetResetterJob
	// selamanya — sama seperti bug pembuatannya. Batasnya dihitung dari periode
	// anggaran itu sendiri; hanya periode 'total' yang sah tanpa batas.
	ada, err := h.policyRepo.GetBudget(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "reset anggaran")
		return
	}

	now := time.Now().UTC()
	var end *time.Time
	if e, ok := policy.AkhirPeriodeDi(ada.Period, now, h.budgetTimezone); ok {
		end = &e
	}
	b, err := h.policyRepo.ResetPeriod(ctx, id, now, end)
	if err != nil {
		mapRepoError(w, r, err, "reset anggaran")
		return
	}

	h.writeAudit(ctx, r, "reset", "budget", id, nil)
	h.invalidateBudgets()
	_ = h.respond(w, r, http.StatusOK, toBudgetDTO(b))
}
