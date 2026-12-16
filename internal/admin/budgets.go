package admin

import (
	"net/http"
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
