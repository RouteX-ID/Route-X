package admin

import (
	"fmt"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/httpx"
)

// -----------------------------------------------------------------------------
// Bans Handlers
// -----------------------------------------------------------------------------

func (h *Handlers) listBans(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	// B-1791: hormati parameter limit seperti listBudgets.
	limit, ok := limitQueryAtau400(w, r)
	if !ok {
		return
	}
	page := repo.Page{
		Limit: limit,
	}

	items, err := h.policyRepo.ActiveBans(ctx, page)
	if err != nil {
		mapRepoError(w, r, err, "pemblokiran")
		return
	}

	dtos := make([]BanDTO, 0, len(items))
	for _, it := range items {
		dtos = append(dtos, toBanDTO(it))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[BanDTO]{
		Items: dtos,
	})
}

type createBanReq struct {
	SubjectKind string  `json:"subject_kind"`
	Subject     string  `json:"subject"`
	Reason      string  `json:"reason"`
	ExpiresAt   *string `json:"expires_at"`
}

func (h *Handlers) createBan(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var req createBanReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	var exp *time.Time
	if req.ExpiresAt != nil && *req.ExpiresAt != "" {
		t, err := time.Parse(time.RFC3339, *req.ExpiresAt)
		if err != nil {
			httpx.BadRequest(w, r, "invalid_expires_at", fmt.Sprintf("format expires_at tidak sah (harus RFC3339): %v", err))
			return
		}
		// Ban yang lahir sudah kedaluwarsa tidak pernah berlaku sedetik
		// pun — tolak seperti updateAPIKey menolak expires_at lampau
		// (B-192). Repo sengaja tetap mengizinkannya untuk kebutuhan
		// pencatatan/penyaringan riwayat; permukaan admin tidak.
		if t.Before(time.Now()) {
			httpx.BadRequest(w, r, "expires_in_past", "expires_at tidak boleh di masa lalu")
			return
		}
		exp = &t
	}

	var actorID string
	if p, ok := auth.PrincipalFrom(ctx); ok && p != nil {
		actorID = p.User.ID
	}

	ban, err := h.policyRepo.CreateBan(ctx, policy.CreateBanParams{
		SubjectKind: req.SubjectKind,
		Subject:     req.Subject,
		Reason:      req.Reason,
		ExpiresAt:   exp,
		CreatedBy:   actorID,
	})
	if err != nil {
		mapRepoError(w, r, err, "pemblokiran")
		return
	}

	h.writeAudit(ctx, r, "create", "ban", ban.ID, map[string]any{"kind": ban.SubjectKind, "subject": ban.Subject})
	// Produser event ban.created (audit3 V-WH-08): fitur pemblokiran memang
	// ada (policy.CreateBan), hanya produser webhook-nya yang belum terpasang.
	h.pancarkanEvent(ctx, "ban.created", map[string]any{
		"ban_id":       ban.ID,
		"subject_kind": ban.SubjectKind,
		"subject":      ban.Subject,
	})
	_ = h.respond(w, r, http.StatusCreated, toBanDTO(ban))
}

func (h *Handlers) liftBan(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	var actorID string
	if p, ok := auth.PrincipalFrom(ctx); ok && p != nil {
		actorID = p.User.ID
	}

	ban, err := h.policyRepo.Lift(ctx, id, actorID)
	if err != nil {
		mapRepoError(w, r, err, "pemblokiran")
		return
	}

	h.writeAudit(ctx, r, "lift", "ban", id, nil)
	_ = h.respond(w, r, http.StatusOK, toBanDTO(ban))
}
