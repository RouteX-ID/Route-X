package admin

import (
	"fmt"
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/httpx"
)

// -----------------------------------------------------------------------------
// Content Filters Handlers
// -----------------------------------------------------------------------------

func (h *Handlers) listContentFilters(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	// B-1791: hormati parameter limit seperti listBudgets.
	limit, ok := limitQueryAtau400(w, r)
	if !ok {
		return
	}
	page := repo.Page{
		Limit:  limit,
		Cursor: r.URL.Query().Get("cursor"),
	}

	items, next, err := h.policyRepo.ListFilters(ctx, page)
	if err != nil {
		mapRepoError(w, r, err, "filter konten")
		return
	}

	dtos := make([]ContentFilterDTO, 0, len(items))
	for _, it := range items {
		dtos = append(dtos, toContentFilterDTO(it))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[ContentFilterDTO]{
		Items:      dtos,
		NextCursor: next,
	})
}

func (h *Handlers) getContentFilter(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	f, err := h.policyRepo.GetFilter(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "filter konten")
		return
	}

	_ = h.respond(w, r, http.StatusOK, toContentFilterDTO(f))
}

type createFilterReq struct {
	Name            string `json:"name"`
	Description     string `json:"description"`
	Kind            string `json:"kind"`
	Priority        int    `json:"priority"`
	AppliesTo       string `json:"applies_to"`
	Action          string `json:"action"`
	Pattern         string `json:"pattern"`
	PatternType     string `json:"pattern_type"`
	CaseSensitive   bool   `json:"case_sensitive"`
	MaxEvalMS       int    `json:"max_eval_ms"`
	ModelID         string `json:"model_id"`
	ProviderID      string `json:"provider_id"`
	MaxRequestBytes *int64 `json:"max_request_bytes"`
	Enabled         *bool  `json:"enabled"`
}

func (h *Handlers) createContentFilter(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var req createFilterReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	var actorID string
	if p, ok := auth.PrincipalFrom(ctx); ok && p != nil {
		actorID = p.User.ID
	}

	f, err := h.policyRepo.CreateFilter(ctx, policy.CreateFilterParams{
		Name:            req.Name,
		Description:     req.Description,
		Kind:            req.Kind,
		Priority:        req.Priority,
		AppliesTo:       req.AppliesTo,
		Action:          req.Action,
		Pattern:         req.Pattern,
		PatternType:     req.PatternType,
		CaseSensitive:   req.CaseSensitive,
		MaxEvalMS:       req.MaxEvalMS,
		ModelID:         req.ModelID,
		ProviderID:      req.ProviderID,
		MaxRequestBytes: req.MaxRequestBytes,
		Enabled:         req.Enabled,
		CreatedBy:       actorID,
	})
	if err != nil {
		mapRepoError(w, r, err, "filter konten")
		return
	}

	h.writeAudit(ctx, r, "create", "content_filter", f.ID, map[string]any{"name": f.Name, "kind": f.Kind})
	h.invalidateContentFilters()
	_ = h.respond(w, r, http.StatusCreated, toContentFilterDTO(f))
}

func (h *Handlers) updateContentFilter(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// model_id/provider_id dibaca sebagai penunjuk lewat struct pembungkus
	// (audit3 V-DT-25): pada DTO biasa, "" tak bisa dibedakan dari "field tidak
	// dikirim", sehingga mengosongkan cakupan filter mustahil lewat API — repo
	// sudah memetakan "" menjadi NULL, handler wajib meneruskannya apa adanya.
	// Field pembungkus yang lebih dangkal menaungi field DTO untuk dua kunci
	// JSON itu; sisa field tetap dari createFilterReq.
	//
	// case_sensitive ikut dibaca sebagai penunjuk dengan alasan yang sama
	// (B-370): pada bool polos, "tidak dikirim" terurai menjadi false dan
	// handler lama memasangnya tanpa syarat, jadi pembaruan nama-saja
	// menimpa kepekaan huruf filter secara senyap.
	//
	// B-657/B-659: empat field nullable dibaca dengan fieldNullable
	// pencatat kehadiran (pola B-632) — null eksplisit berarti Clear,
	// bukan absen. Versi penunjuk polos melebur null menjadi "tidak
	// dikirim": max_request_bytes dan pattern_type tak bisa
	// dikosongkan sama sekali, dan model_id/provider_id menelan
	// null secara senyap di balik 200 bila tercampur perubahan lain.
	var req struct {
		createFilterReq
		ModelID         fieldNullable[string] `json:"model_id"`
		ProviderID      fieldNullable[string] `json:"provider_id"`
		PatternType     fieldNullable[string] `json:"pattern_type"`
		MaxRequestBytes fieldNullable[int64]  `json:"max_request_bytes"`
		CaseSensitive   *bool                 `json:"case_sensitive"`
	}
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	// KEPUTUSAN TERCATAT (B-418): beberapa field di sini tidak
	// bisa dikosongkan/di-nol-kan lewat update — description dan
	// pattern dijaga != "", priority dan max_eval_ms dijaga > 0.
	// Ini batas ekspresif yang SADAR, bukan kelalaian: DTO memakai
	// nilai polos (bukan penunjuk/Set-Clear) karena untuk field
	// ini "absen" dan "kosong" sengaja dilebur menjadi "biarkan",
	// harga dari pola anti-B-369 (update parsial tidak pernah
	// menghapus yang tidak disebut). Mengosongkan description
	// atau pattern bukan kebutuhan operasional yang nyata
	// (pattern kosong = filter tanpa pola, keadaan yang memang
	// tidak boleh ada), dan jalur menghapus filter tersedia.
	var p policy.UpdateFilterParams
	if req.Name != "" {
		p.Name = &req.Name
	}
	if req.Description != "" {
		p.Description = &req.Description
	}
	if req.Kind != "" {
		p.Kind = &req.Kind
	}
	if req.Priority > 0 {
		p.Priority = &req.Priority
	}
	if req.AppliesTo != "" {
		p.AppliesTo = &req.AppliesTo
	}
	if req.Action != "" {
		p.Action = &req.Action
	}
	if req.Pattern != "" {
		p.Pattern = &req.Pattern
	}
	if req.PatternType.Disebut {
		p.PatternType = nullableKeOpt(req.PatternType)
	}
	if req.CaseSensitive != nil {
		p.CaseSensitive = req.CaseSensitive
	}
	if req.MaxEvalMS > 0 {
		p.MaxEvalMS = &req.MaxEvalMS
	}
	// Cakupan filter: repo memetakan penunjuk "" menjadi NULL, jadi
	// null diterjemahkan ke penunjuk "" (Clear); kunci absen tetap
	// tak-Set (biarkan).
	if req.ModelID.Disebut {
		if req.ModelID.Nilai == nil {
			kosong := ""
			p.ModelID = &kosong
		} else {
			p.ModelID = req.ModelID.Nilai
		}
	}
	if req.ProviderID.Disebut {
		if req.ProviderID.Nilai == nil {
			kosong := ""
			p.ProviderID = &kosong
		} else {
			p.ProviderID = req.ProviderID.Nilai
		}
	}
	if req.MaxRequestBytes.Disebut {
		p.MaxRequestBytes = nullableKeOpt(req.MaxRequestBytes)
	}
	p.Enabled = req.Enabled

	// B-657/B-659: Clear atas field yang WAJIB bagi kind efektif
	// (CHECK content_filters_shape_valid: max_request_bytes untuk
	// request_size, pattern_type untuk pola, model_id untuk
	// model_restriction, provider_id untuk provider_restriction)
	// ditolak 400 spesifik di sini. Clear-nya sendiri sah dan
	// berjalan pada kind lain; pada kind ini field itu jangkar
	// bentuk filter — menerapkannya mustahil, mengabaikannya
	// senyap terlarang oleh kontrak B-659 (Clear atau 400 jujur),
	// dan membiarkannya meledak di DB hanya menghasilkan
	// constraint_violation generik yang tak menyebut field-nya.
	maksClear := p.MaxRequestBytes.Set && p.MaxRequestBytes.Value == nil
	tipeClear := p.PatternType.Set && (p.PatternType.Value == nil || *p.PatternType.Value == "")
	modelClear := p.ModelID != nil && *p.ModelID == ""
	providerClear := p.ProviderID != nil && *p.ProviderID == ""
	if maksClear || tipeClear || modelClear || providerClear {
		ada, err := h.policyRepo.GetFilter(ctx, id)
		if err != nil {
			mapRepoError(w, r, err, "filter konten")
			return
		}
		kindEfektif := ada.Kind
		if p.Kind != nil {
			kindEfektif = *p.Kind
		}
		tolakClearWajib := func(field string, wajib bool) bool {
			if !wajib {
				return false
			}
			httpx.BadRequest(w, r, "field_required_for_kind",
				fmt.Sprintf("%s wajib untuk filter kind %s dan tidak bisa dikosongkan; ganti kind filter atau hapus filter bila tujuannya menonaktifkannya", field, kindEfektif))
			return true
		}
		if tolakClearWajib("max_request_bytes", maksClear && kindEfektif == policy.FilterRequestSize) ||
			tolakClearWajib("pattern_type", tipeClear && (kindEfektif == policy.FilterBlockedPattern || kindEfektif == policy.FilterAllowedPattern)) ||
			tolakClearWajib("model_id", modelClear && kindEfektif == policy.FilterModelRestriction) ||
			tolakClearWajib("provider_id", providerClear && kindEfektif == policy.FilterProviderRestriction) {
			return
		}
	}

	// B-469: nilai-sama bukan perubahan. Berbeda dari permukaan
	// PUT lain, body endpoint ini berbentuk FORM PENUH (DTO buat
	// yang sama, peleburan B-418) — dashboard selalu mengirim
	// seluruh form saat menyimpan, jadi no-op di sini dijawab
	// 200 diam bergaya endpoint set (preseden B-434), BUKAN 400:
	// tanpa tulisan, tanpa audit, tanpa invalidasi matcher.
	// Params hasil peleburan hanya membawa field yang disebut,
	// jadi yang dibandingkan hanya field yang terbawa params.
	if p.Name != nil || p.Description != nil || p.Kind != nil || p.Priority != nil ||
		p.AppliesTo != nil || p.Action != nil || p.Pattern != nil || p.PatternType.Set ||
		p.CaseSensitive != nil || p.MaxEvalMS != nil || p.ModelID != nil || p.ProviderID != nil ||
		p.MaxRequestBytes.Set || p.Enabled != nil {
		ada, err := h.policyRepo.GetFilter(ctx, id)
		if err != nil {
			mapRepoError(w, r, err, "filter konten")
			return
		}
		// pattern_type tersimpan terbaca rata (NULL → "") oleh
		// scan; untuk perbandingan Opt, "" berarti tak-bernilai.
		var tipeTersimpan *string
		if ada.PatternType != "" {
			tipeTersimpan = &ada.PatternType
		}
		if samaBilaDisebut(p.Name, &ada.Name) &&
			samaBilaDisebut(p.Description, &ada.Description) &&
			samaBilaDisebut(p.Kind, &ada.Kind) &&
			samaBilaDisebut(p.Priority, &ada.Priority) &&
			samaBilaDisebut(p.AppliesTo, &ada.AppliesTo) &&
			samaBilaDisebut(p.Action, &ada.Action) &&
			samaBilaDisebut(p.Pattern, &ada.Pattern) &&
			optSama(p.PatternType.Set, p.PatternType.Value, tipeTersimpan) &&
			samaBilaDisebut(p.CaseSensitive, &ada.CaseSensitive) &&
			samaBilaDisebut(p.MaxEvalMS, &ada.MaxEvalMS) &&
			samaBilaDisebutUUID(p.ModelID, &ada.ModelID) &&
			samaBilaDisebutUUID(p.ProviderID, &ada.ProviderID) &&
			optSama(p.MaxRequestBytes.Set, p.MaxRequestBytes.Value, ada.MaxRequestBytes) &&
			samaBilaDisebut(p.Enabled, &ada.Enabled) {
			_ = h.respond(w, r, http.StatusOK, toContentFilterDTO(ada))
			return
		}
	}

	f, err := h.policyRepo.UpdateFilter(ctx, id, p)
	if err != nil {
		mapRepoError(w, r, err, "filter konten")
		return
	}

	h.writeAudit(ctx, r, "update", "content_filter", id, map[string]any{"name": f.Name})
	h.invalidateContentFilters()
	_ = h.respond(w, r, http.StatusOK, toContentFilterDTO(f))
}

func (h *Handlers) deleteContentFilter(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	if err := h.policyRepo.DeleteFilter(ctx, id); err != nil {
		mapRepoError(w, r, err, "filter konten")
		return
	}

	h.writeAudit(ctx, r, "delete", "content_filter", id, nil)
	h.invalidateContentFilters()
	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "deleted"})
}

func (h *Handlers) toggleContentFilter(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	enabled, err := decodeToggleEnabled(r)
	if err != nil {
		tolakToggle(w, r, err)
		return
	}

	// B-469: toggle nilai-sama adalah no-op (lihat toggleRoutingRule).
	if ada, err := h.policyRepo.GetFilter(ctx, id); err == nil && ada != nil && ada.Enabled == enabled {
		_ = h.respond(w, r, http.StatusOK, toContentFilterDTO(ada))
		return
	}

	f, err := h.policyRepo.SetFilterEnabled(ctx, id, enabled)
	if err != nil {
		mapRepoError(w, r, err, "filter konten")
		return
	}

	h.writeAudit(ctx, r, "toggle", "content_filter", id, map[string]any{"enabled": enabled})
	h.invalidateContentFilters()
	_ = h.respond(w, r, http.StatusOK, toContentFilterDTO(f))
}
