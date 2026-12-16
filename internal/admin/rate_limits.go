package admin

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/httpx"
)

// -----------------------------------------------------------------------------
// Rate Limits Handlers
// -----------------------------------------------------------------------------

func (h *Handlers) listRateLimits(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	// B-1791: hormati parameter limit seperti listBudgets —
	// sebelumnya limit diabaikan dan selalu 50.
	limit, ok := limitQueryAtau400(w, r)
	if !ok {
		return
	}
	page := repo.Page{
		Limit:  limit,
		Cursor: r.URL.Query().Get("cursor"),
	}

	items, next, err := h.policyRepo.ListRateLimits(ctx, page)
	if err != nil {
		mapRepoError(w, r, err, "batas laju")
		return
	}

	dtos := make([]RateLimitDTO, 0, len(items))
	for _, it := range items {
		dtos = append(dtos, toRateLimitDTO(it))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[RateLimitDTO]{
		Items:      dtos,
		NextCursor: next,
	})
}

func (h *Handlers) getRateLimit(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	l, err := h.policyRepo.GetRateLimit(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "batas laju")
		return
	}

	_ = h.respond(w, r, http.StatusOK, toRateLimitDTO(l))
}

type createRateLimitReq struct {
	Scope               string `json:"scope"`
	ScopeID             string `json:"scope_id"`
	RequestsPerSecond   *int   `json:"requests_per_second"`
	RequestsPerMinute   *int   `json:"requests_per_minute"`
	TokensPerMinute     *int   `json:"tokens_per_minute"`
	DailyRequestLimit   *int64 `json:"daily_request_limit"`
	MonthlyRequestLimit *int64 `json:"monthly_request_limit"`
	DailyTokenLimit     *int64 `json:"daily_token_limit"`
	MonthlyTokenLimit   *int64 `json:"monthly_token_limit"`
}

func (h *Handlers) createRateLimit(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var req createRateLimitReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	// Semua cakupan diselesaikan di batas tulis — lihat
	// validasiScopeKebijakan (B-196; cakupan model lewat
	// normalisasiScopeModel, audit3 V-AB-03).
	scopeID, ok := h.selesaikanScopeID(w, r, req.Scope, req.ScopeID)
	if !ok {
		return
	}
	req.ScopeID = scopeID

	// B-1446: batas NEGATIF ditolak di sini dengan 400 invalid_limit,
	// mengikuti pola batas kunci API (access.go): penegak membaca
	// nilai <= 0 sebagai "tidak ditegakkan", jadi negatif tidak pernah
	// bermakna. Nilai 0 tidak ditolak di lapisan ini — semantik
	// tercatat penegak memperlakukan 0 seperti NULL — tetapi repo
	// menolaknya sebagai lapis kedua agar baris "aktif" tanpa
	// penegakan tidak lahir dari jalur tulis mana pun; tanpa-batas
	// dinyatakan dengan mengosongkan field (NULL).
	for _, batas := range []struct {
		nama  string
		nilai int64
		ada   bool
	}{
		{"requests_per_second", int64(nilaiAtau(req.RequestsPerSecond, 0)), req.RequestsPerSecond != nil},
		{"requests_per_minute", int64(nilaiAtau(req.RequestsPerMinute, 0)), req.RequestsPerMinute != nil},
		{"tokens_per_minute", int64(nilaiAtau(req.TokensPerMinute, 0)), req.TokensPerMinute != nil},
		{"daily_request_limit", nilaiAtau(req.DailyRequestLimit, 0), req.DailyRequestLimit != nil},
		{"monthly_request_limit", nilaiAtau(req.MonthlyRequestLimit, 0), req.MonthlyRequestLimit != nil},
		{"daily_token_limit", nilaiAtau(req.DailyTokenLimit, 0), req.DailyTokenLimit != nil},
		{"monthly_token_limit", nilaiAtau(req.MonthlyTokenLimit, 0), req.MonthlyTokenLimit != nil},
	} {
		if batas.ada && batas.nilai < 0 {
			httpx.BadRequest(w, r, "invalid_limit", "batas "+batas.nama+" tidak boleh negatif")
			return
		}
	}

	var actorID string
	if p, ok := auth.PrincipalFrom(ctx); ok && p != nil {
		actorID = p.User.ID
	}

	l, err := h.policyRepo.CreateRateLimit(ctx, policy.CreateRateLimitParams{
		Scope:               req.Scope,
		ScopeID:             req.ScopeID,
		RequestsPerSecond:   req.RequestsPerSecond,
		RequestsPerMinute:   req.RequestsPerMinute,
		TokensPerMinute:     req.TokensPerMinute,
		DailyRequestLimit:   req.DailyRequestLimit,
		MonthlyRequestLimit: req.MonthlyRequestLimit,
		DailyTokenLimit:     req.DailyTokenLimit,
		MonthlyTokenLimit:   req.MonthlyTokenLimit,
		CreatedBy:           actorID,
	})
	if err != nil {
		mapRepoError(w, r, err, "batas laju")
		return
	}

	h.writeAudit(ctx, r, "create", "rate_limit", l.ID, map[string]any{"scope": l.Scope, "scope_id": l.ScopeID})
	h.invalidateRateLimits()
	_ = h.respond(w, r, http.StatusCreated, toRateLimitDTO(l))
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

func (h *Handlers) updateRateLimit(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// B-645: field limit memakai fieldNullable pencatat kehadiran
	// (pola B-632) — null eksplisit berarti Clear ke NULL (tanpa
	// batas pada dimensi itu), kunci absen berarti biarkan.
	// Pointer polos sebelumnya melebur null dengan absen,
	// sehingga null tercampur perubahan lain dijawab 200 dengan
	// null terabaikan senyap.
	var req struct {
		RequestsPerSecond   fieldNullable[int]   `json:"requests_per_second"`
		RequestsPerMinute   fieldNullable[int]   `json:"requests_per_minute"`
		TokensPerMinute     fieldNullable[int]   `json:"tokens_per_minute"`
		DailyRequestLimit   fieldNullable[int64] `json:"daily_request_limit"`
		MonthlyRequestLimit fieldNullable[int64] `json:"monthly_request_limit"`
		DailyTokenLimit     fieldNullable[int64] `json:"daily_token_limit"`
		MonthlyTokenLimit   fieldNullable[int64] `json:"monthly_token_limit"`
		Enabled             *bool                `json:"enabled"`
	}
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	// B-1446: nilai NEGATIF yang disebut eksplisit ditolak 400
	// invalid_limit, sejajar createRateLimit dan pola batas kunci
	// API. Null (Clear) dan kunci absen bukan nilai dan tidak
	// diperiksa di sini; nilai 0 ditolak lapisan repo (lihat
	// createRateLimit).
	for _, batas := range []struct {
		nama  string
		nilai int64
		ada   bool
	}{
		{"requests_per_second", int64(nilaiAtau(req.RequestsPerSecond.Nilai, 0)), req.RequestsPerSecond.Disebut && req.RequestsPerSecond.Nilai != nil},
		{"requests_per_minute", int64(nilaiAtau(req.RequestsPerMinute.Nilai, 0)), req.RequestsPerMinute.Disebut && req.RequestsPerMinute.Nilai != nil},
		{"tokens_per_minute", int64(nilaiAtau(req.TokensPerMinute.Nilai, 0)), req.TokensPerMinute.Disebut && req.TokensPerMinute.Nilai != nil},
		{"daily_request_limit", nilaiAtau(req.DailyRequestLimit.Nilai, 0), req.DailyRequestLimit.Disebut && req.DailyRequestLimit.Nilai != nil},
		{"monthly_request_limit", nilaiAtau(req.MonthlyRequestLimit.Nilai, 0), req.MonthlyRequestLimit.Disebut && req.MonthlyRequestLimit.Nilai != nil},
		{"daily_token_limit", nilaiAtau(req.DailyTokenLimit.Nilai, 0), req.DailyTokenLimit.Disebut && req.DailyTokenLimit.Nilai != nil},
		{"monthly_token_limit", nilaiAtau(req.MonthlyTokenLimit.Nilai, 0), req.MonthlyTokenLimit.Disebut && req.MonthlyTokenLimit.Nilai != nil},
	} {
		if batas.ada && batas.nilai < 0 {
			httpx.BadRequest(w, r, "invalid_limit", "batas "+batas.nama+" tidak boleh negatif")
			return
		}
	}

	// B-469: field yang disebut dengan nilai yang PERSIS sama
	// dengan yang tersimpan bukan perubahan — tolak no_changes
	// sejajar params kosong (yang sudah ditolak repo), supaya
	// audit "update" & invalidasi tidak naik untuk no-op.
	disebut := req.RequestsPerSecond.Disebut || req.RequestsPerMinute.Disebut || req.TokensPerMinute.Disebut ||
		req.DailyRequestLimit.Disebut || req.MonthlyRequestLimit.Disebut ||
		req.DailyTokenLimit.Disebut || req.MonthlyTokenLimit.Disebut || req.Enabled != nil
	if disebut {
		ada, err := h.policyRepo.GetRateLimit(ctx, id)
		if err != nil {
			mapRepoError(w, r, err, "batas laju")
			return
		}
		if optSama(req.RequestsPerSecond.Disebut, req.RequestsPerSecond.Nilai, ada.RequestsPerSecond) &&
			optSama(req.RequestsPerMinute.Disebut, req.RequestsPerMinute.Nilai, ada.RequestsPerMinute) &&
			optSama(req.TokensPerMinute.Disebut, req.TokensPerMinute.Nilai, ada.TokensPerMinute) &&
			optSama(req.DailyRequestLimit.Disebut, req.DailyRequestLimit.Nilai, ada.DailyRequestLimit) &&
			optSama(req.MonthlyRequestLimit.Disebut, req.MonthlyRequestLimit.Nilai, ada.MonthlyRequestLimit) &&
			optSama(req.DailyTokenLimit.Disebut, req.DailyTokenLimit.Nilai, ada.DailyTokenLimit) &&
			optSama(req.MonthlyTokenLimit.Disebut, req.MonthlyTokenLimit.Nilai, ada.MonthlyTokenLimit) &&
			samaBilaDisebut(req.Enabled, &ada.Enabled) {
			mapRepoError(w, r, policy.ErrNoChanges, "batas laju")
			return
		}
		// B-645: CHECK rate_limits_at_least_one menuntut ≥1 limit
		// non-null per baris. Clear yang mengosongkan limit
		// TERAKHIR ditolak di sini dengan alasan yang jelas —
		// bukan dibiarkan meledak sebagai galat constraint 500
		// di repo, dan bukan pula diabaikan senyap.
		efektif := func(disebut bool, nilai, tersimpan *int) *int {
			if !disebut {
				return tersimpan
			}
			return nilai
		}
		efektif64 := func(disebut bool, nilai, tersimpan *int64) *int64 {
			if !disebut {
				return tersimpan
			}
			return nilai
		}
		if efektif(req.RequestsPerSecond.Disebut, req.RequestsPerSecond.Nilai, ada.RequestsPerSecond) == nil &&
			efektif(req.RequestsPerMinute.Disebut, req.RequestsPerMinute.Nilai, ada.RequestsPerMinute) == nil &&
			efektif(req.TokensPerMinute.Disebut, req.TokensPerMinute.Nilai, ada.TokensPerMinute) == nil &&
			efektif64(req.DailyRequestLimit.Disebut, req.DailyRequestLimit.Nilai, ada.DailyRequestLimit) == nil &&
			efektif64(req.MonthlyRequestLimit.Disebut, req.MonthlyRequestLimit.Nilai, ada.MonthlyRequestLimit) == nil &&
			efektif64(req.DailyTokenLimit.Disebut, req.DailyTokenLimit.Nilai, ada.DailyTokenLimit) == nil &&
			efektif64(req.MonthlyTokenLimit.Disebut, req.MonthlyTokenLimit.Nilai, ada.MonthlyTokenLimit) == nil {
			httpx.BadRequest(w, r, "rate_limit_minimum", "batas laju wajib memiliki minimal satu batas; kosongkan batas lain atau hapus baris batas laju ini")
			return
		}
	}

	l, err := h.policyRepo.UpdateRateLimit(ctx, id, policy.UpdateRateLimitParams{
		RequestsPerSecond:   nullableKeOpt(req.RequestsPerSecond),
		RequestsPerMinute:   nullableKeOpt(req.RequestsPerMinute),
		TokensPerMinute:     nullableKeOpt(req.TokensPerMinute),
		DailyRequestLimit:   nullableKeOpt(req.DailyRequestLimit),
		MonthlyRequestLimit: nullableKeOpt(req.MonthlyRequestLimit),
		DailyTokenLimit:     nullableKeOpt(req.DailyTokenLimit),
		MonthlyTokenLimit:   nullableKeOpt(req.MonthlyTokenLimit),
		Enabled:             req.Enabled,
	})
	if err != nil {
		mapRepoError(w, r, err, "batas laju")
		return
	}

	h.writeAudit(ctx, r, "update", "rate_limit", id, nil)
	h.invalidateRateLimits()
	_ = h.respond(w, r, http.StatusOK, toRateLimitDTO(l))
}

func (h *Handlers) deleteRateLimit(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	if err := h.policyRepo.DeleteRateLimit(ctx, id); err != nil {
		mapRepoError(w, r, err, "batas laju")
		return
	}

	h.writeAudit(ctx, r, "delete", "rate_limit", id, nil)
	h.invalidateRateLimits()
	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "deleted"})
}

func (h *Handlers) toggleRateLimit(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	enabled, err := decodeToggleEnabled(r)
	if err != nil {
		tolakToggle(w, r, err)
		return
	}

	// B-469: toggle nilai-sama adalah no-op (lihat toggleRoutingRule).
	if ada, err := h.policyRepo.GetRateLimit(ctx, id); err == nil && ada != nil && ada.Enabled == enabled {
		_ = h.respond(w, r, http.StatusOK, toRateLimitDTO(ada))
		return
	}

	l, err := h.policyRepo.SetRateLimitEnabled(ctx, id, enabled)
	if err != nil {
		mapRepoError(w, r, err, "batas laju")
		return
	}

	h.writeAudit(ctx, r, "toggle", "rate_limit", id, map[string]any{"enabled": enabled})
	h.invalidateRateLimits()
	_ = h.respond(w, r, http.StatusOK, toRateLimitDTO(l))
}
