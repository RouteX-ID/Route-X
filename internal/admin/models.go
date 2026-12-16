package admin

import (
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
)

// -----------------------------------------------------------------------------
// Models, Aliases, & Mapping Handlers
// -----------------------------------------------------------------------------

func (h *Handlers) listModels(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	limit, ok := limitQueryAtau400(w, r)
	if !ok {
		return
	}

	filter := upstream.ModelFilter{
		Search: r.URL.Query().Get("search"),
		Family: r.URL.Query().Get("family"),
	}
	if en, ada, ok := boolQueryAtau400(w, r, "enabled"); !ok {
		return
	} else if ada {
		filter.Enabled = &en
	}

	page := repo.Page{
		Limit:  limit,
		Cursor: r.URL.Query().Get("cursor"),
	}

	items, next, err := h.modelRepo.List(ctx, filter, page)
	if err != nil {
		mapRepoError(w, r, err, "model")
		return
	}

	modelIDs := make([]string, len(items))
	for i, m := range items {
		modelIDs[i] = m.ID
	}

	provMap := make(map[string][]ModelProviderSummaryDTO)
	if h.pool != nil && len(modelIDs) > 0 {
		rows, qErr := h.pool.Query(ctx, `
			SELECT pm.model_id::text, p.id::text, p.name, p.display_name, pm.upstream_model_name
			FROM provider_models pm
			JOIN providers p ON pm.provider_id = p.id
			WHERE pm.model_id = ANY($1) AND pm.enabled = true
			ORDER BY p.name ASC
		`, modelIDs)
		if qErr != nil {
			mapRepoError(w, r, qErr, "provider model")
			return
		}
		defer rows.Close()
		for rows.Next() {
			var mid, pid, pname, pdisp, upstreamName string
			if err := rows.Scan(&mid, &pid, &pname, &pdisp, &upstreamName); err != nil {
				mapRepoError(w, r, err, "provider model")
				return
			}
			provMap[mid] = append(provMap[mid], ModelProviderSummaryDTO{
				ProviderID:        pid,
				ProviderName:      pname,
				DisplayName:       pdisp,
				UpstreamModelName: upstreamName,
			})
		}
		if err := rows.Err(); err != nil {
			mapRepoError(w, r, err, "provider model")
			return
		}
	}

	models := make([]ModelDTO, 0, len(items))
	for _, m := range items {
		dto := toModelDTO(m)
		if provs, ok := provMap[m.ID]; ok {
			dto.Providers = provs
		}
		models = append(models, dto)
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[ModelDTO]{
		Items:      models,
		NextCursor: next,
	})
}

func (h *Handlers) getModel(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	m, err := h.modelRepo.Get(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "model")
		return
	}

	// Error sub-query diteruskan (audit F5): versi lama menelannya sehingga
	// kegagalan DB tampil sebagai "model ini tidak punya alias/mapping" —
	// data yang salah secara faktual, bukan daftar kosong yang sah.
	aliases, err := h.modelRepo.ListAliases(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "alias model")
		return
	}
	mappings, err := h.modelRepo.ListProviderModels(ctx, upstream.ProviderModelFilter{ModelID: id})
	if err != nil {
		mapRepoError(w, r, err, "pemetaan model")
		return
	}

	aliasesDTO := make([]ModelAliasDTO, 0, len(aliases))
	for _, a := range aliases {
		aliasesDTO = append(aliasesDTO, toModelAliasDTO(a))
	}

	mappingsDTO := make([]ModelMappingDTO, 0, len(mappings))
	for _, pm := range mappings {
		mappingsDTO = append(mappingsDTO, toModelMappingDTO(pm))
	}

	modelDTO := toModelDTO(m)
	if h.pool != nil {
		rows, qErr := h.pool.Query(ctx, `
			SELECT pm.model_id::text, p.id::text, p.name, p.display_name, pm.upstream_model_name
			FROM provider_models pm
			JOIN providers p ON pm.provider_id = p.id
			WHERE pm.model_id = $1 AND pm.enabled = true
			ORDER BY p.name ASC
		`, m.ID)
		if qErr != nil {
			mapRepoError(w, r, qErr, "provider model")
			return
		}
		defer rows.Close()
		for rows.Next() {
			var mid, pid, pname, pdisp, upstreamName string
			if err := rows.Scan(&mid, &pid, &pname, &pdisp, &upstreamName); err != nil {
				mapRepoError(w, r, err, "provider model")
				return
			}
			modelDTO.Providers = append(modelDTO.Providers, ModelProviderSummaryDTO{
				ProviderID:        pid,
				ProviderName:      pname,
				DisplayName:       pdisp,
				UpstreamModelName: upstreamName,
			})
		}
		if err := rows.Err(); err != nil {
			mapRepoError(w, r, err, "provider model")
			return
		}
	}

	_ = h.respond(w, r, http.StatusOK, ModelDetailResponse{
		Model:    modelDTO,
		Aliases:  aliasesDTO,
		Mappings: mappingsDTO,
	})
}

type createModelReq struct {
	ModelID     string `json:"model_id"`
	DisplayName string `json:"display_name"`
	// B-632: field Opt memakai fieldNullable pencatat kehadiran —
	// null eksplisit berarti Clear, kunci absen berarti biarkan.
	Family          fieldNullable[string] `json:"family"`
	Capabilities    []string              `json:"capabilities"`
	ContextWindow   fieldNullable[int]    `json:"context_window"`
	MaxOutputTokens fieldNullable[int]    `json:"max_output_tokens"`
	Enabled         *bool                 `json:"enabled"`
	RoutingPriority *int                  `json:"routing_priority"`
	RoutingStrategy fieldNullable[string] `json:"routing_strategy"`
}

func (h *Handlers) createModel(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var req createModelReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	// B-1385: penjaga B-664 yang sama dengan updateModel — jalur buat
	// sebelumnya meneruskan strategi mentah ke repo sehingga
	// penolakannya berupa constraint_violation generik yang tidak
	// menyebut field/nilai sahnya.
	if req.RoutingStrategy.Disebut && req.RoutingStrategy.Nilai != nil && !strategiRoutingSah[*req.RoutingStrategy.Nilai] {
		httpx.BadRequest(w, r, "invalid_routing_strategy",
			"routing_strategy tidak valid: harus salah satu dari priority, round_robin, weighted, lowest_latency, lowest_cost, capability")
		return
	}

	m, err := h.modelRepo.Create(ctx, upstream.CreateModelParams{
		ModelID:         req.ModelID,
		DisplayName:     req.DisplayName,
		Family:          req.Family.Nilai,
		Capabilities:    req.Capabilities,
		ContextWindow:   req.ContextWindow.Nilai,
		MaxOutputTokens: req.MaxOutputTokens.Nilai,
		Enabled:         req.Enabled,
		RoutingPriority: req.RoutingPriority,
		RoutingStrategy: req.RoutingStrategy.Nilai,
	})
	if err != nil {
		mapRepoError(w, r, err, "model")
		return
	}

	h.writeAudit(ctx, r, "create", "model", m.ID, map[string]any{"model_id": m.ModelID})
	_ = h.respond(w, r, http.StatusCreated, toModelDTO(m))
}

// strategiRoutingSah adalah nilai routing_strategy yang diizinkan
// CHECK models_routing_strategy_check (migrasi 0004). Handler
// memvalidasinya sendiri (B-664) supaya penolakan menyebut field
// dan daftar nilai sahnya, bukan constraint_violation generik.
var strategiRoutingSah = map[string]bool{
	"priority": true, "round_robin": true, "weighted": true,
	"lowest_latency": true, "lowest_cost": true, "capability": true,
}

func (h *Handlers) updateModel(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	var req createModelReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	var params upstream.UpdateModelParams
	if req.ModelID != "" {
		params.ModelID = &req.ModelID
	}
	if req.DisplayName != "" {
		params.DisplayName = &req.DisplayName
	}
	// B-632: null eksplisit atas field Opt berarti Clear; kunci
	// absen berarti biarkan (lihat updateProvider).
	// B-664: "" pada teks nullable (family) juga Clear ke NULL —
	// sebelumnya tersimpan sebagai string kosong, representasi
	// kedua untuk keadaan "tak berkeluarga" yang sama.
	if req.Family.Disebut {
		if req.Family.Nilai == nil || *req.Family.Nilai == "" {
			params.Family = upstream.Clear[string]()
		} else {
			params.Family = upstream.Set(*req.Family.Nilai)
		}
	}
	params.Capabilities = req.Capabilities
	if req.ContextWindow.Disebut {
		if req.ContextWindow.Nilai == nil {
			params.ContextWindow = upstream.Clear[int]()
		} else {
			params.ContextWindow = upstream.Set(*req.ContextWindow.Nilai)
		}
	}
	if req.MaxOutputTokens.Disebut {
		if req.MaxOutputTokens.Nilai == nil {
			params.MaxOutputTokens = upstream.Clear[int]()
		} else {
			params.MaxOutputTokens = upstream.Set(*req.MaxOutputTokens.Nilai)
		}
	}
	if req.RoutingPriority != nil {
		params.RoutingPriority = req.RoutingPriority
	}
	if req.RoutingStrategy.Disebut {
		if req.RoutingStrategy.Nilai == nil {
			params.RoutingStrategy = upstream.Clear[string]()
		} else if !strategiRoutingSah[*req.RoutingStrategy.Nilai] {
			// B-664: routing_strategy adalah field terbatas-nilai
			// (CHECK migrasi 0004). "" atau nilai asing ditolak di
			// sini dengan 400 yang menyebut field dan nilai sahnya —
			// bukan dibiarkan meledak sebagai constraint_violation
			// generik dari lapisan DB yang tak menyebut field-nya.
			httpx.BadRequest(w, r, "invalid_routing_strategy",
				"routing_strategy tidak valid: harus salah satu dari priority, round_robin, weighted, lowest_latency, lowest_cost, capability")
			return
		} else {
			params.RoutingStrategy = upstream.Set(*req.RoutingStrategy.Nilai)
		}
	}
	params.Enabled = req.Enabled

	// B-469: nilai-sama bukan perubahan (lihat updateProvider).
	disebutModel := params.ModelID != nil || params.DisplayName != nil || params.Family.Set ||
		params.Capabilities != nil || params.ContextWindow.Set || params.MaxOutputTokens.Set ||
		params.RoutingPriority != nil || params.RoutingStrategy.Set || params.Enabled != nil
	if disebutModel {
		ada, err := h.modelRepo.Get(ctx, id)
		if err != nil {
			mapRepoError(w, r, err, "model")
			return
		}
		if samaBilaDisebut(params.ModelID, &ada.ModelID) &&
			samaBilaDisebut(params.DisplayName, &ada.DisplayName) &&
			optSama(params.Family.Set, params.Family.Value, ada.Family) &&
			(params.Capabilities == nil || himpunanStringSama(ada.Capabilities, params.Capabilities)) &&
			optSama(params.ContextWindow.Set, params.ContextWindow.Value, ada.ContextWindow) &&
			optSama(params.MaxOutputTokens.Set, params.MaxOutputTokens.Value, ada.MaxOutputTokens) &&
			samaBilaDisebut(params.RoutingPriority, &ada.RoutingPriority) &&
			optSama(params.RoutingStrategy.Set, params.RoutingStrategy.Value, ada.RoutingStrategy) &&
			samaBilaDisebut(params.Enabled, &ada.Enabled) {
			mapRepoError(w, r, upstream.ErrNoChanges, "model")
			return
		}
	}

	m, err := h.modelRepo.Update(ctx, id, params)
	if err != nil {
		mapRepoError(w, r, err, "model")
		return
	}

	h.writeAudit(ctx, r, "update", "model", m.ID, map[string]any{"model_id": m.ModelID})
	_ = h.respond(w, r, http.StatusOK, toModelDTO(m))
}

func (h *Handlers) deleteModel(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	err := repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		if err := upstream.NewModelRepo(q).Delete(ctx, id); err != nil {
			return err
		}
		return hapusPolimorfikTx(ctx, q, policy.ScopeModel, id)
	})
	if err != nil {
		mapRepoError(w, r, err, "model")
		return
	}
	h.invalidateKebijakanPolimorfik(ctx)
	if h.priceCache != nil {
		h.priceCache.Invalidate()
	}
	h.invalidateContentFilters()
	h.kosongkanCacheRespons(ctx)

	h.writeAudit(ctx, r, "delete", "model", id, nil)
	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "deleted"})
}

func (h *Handlers) addModelAlias(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	modelID := chi.URLParam(r, "id")

	var req struct {
		Alias string `json:"alias"`
	}
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	alias, err := h.modelRepo.AddAlias(ctx, modelID, req.Alias, nil)
	if err != nil {
		mapRepoError(w, r, err, "alias model")
		return
	}

	h.writeAudit(ctx, r, "add_alias", "model", modelID, map[string]any{"alias": req.Alias})
	_ = h.respond(w, r, http.StatusCreated, toModelAliasDTO(alias))
}

func (h *Handlers) removeModelAlias(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	modelID := chi.URLParam(r, "id")
	alias := chi.URLParam(r, "alias")

	if err := h.modelRepo.RemoveAlias(ctx, modelID, alias); err != nil {
		mapRepoError(w, r, err, "alias model")
		return
	}

	h.writeAudit(ctx, r, "remove_alias", "model", modelID, map[string]any{"alias": alias})
	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "deleted"})
}

type attachProviderReq struct {
	ProviderID    string `json:"provider_id"`
	UpstreamModel string `json:"upstream_model"`
	Priority      *int   `json:"priority"`
	Weight        *int   `json:"weight"`
	Enabled       *bool  `json:"enabled"`
}

func (h *Handlers) attachProviderModel(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	modelID := chi.URLParam(r, "id")

	// Dukung resolusi via nama kanonik (mis. "gpt-5") atau UUID
	if m, err := h.modelRepo.Resolve(ctx, modelID); err == nil && m != nil {
		modelID = m.ID
	}

	var req attachProviderReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	pm, err := h.modelRepo.AttachProvider(ctx, upstream.AttachProviderParams{
		ModelID:           modelID,
		ProviderID:        req.ProviderID,
		UpstreamModelName: req.UpstreamModel,
		Priority:          req.Priority,
		Weight:            req.Weight,
		Enabled:           req.Enabled,
	})
	if err != nil {
		mapRepoError(w, r, err, "pemetaan provider model")
		return
	}

	h.writeAudit(ctx, r, "attach_provider", "model", modelID, map[string]any{"provider_id": req.ProviderID, "upstream_model": req.UpstreamModel})
	_ = h.respond(w, r, http.StatusCreated, toModelMappingDTO(pm))
}

func (h *Handlers) detachProviderModel(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	mappingID := chi.URLParam(r, "mapping_id")

	// B-276: pada rute bersarang /providers/{id}/models/{mapping_id},
	// segmen provider WAJIB diverifikasi sebagai pemilik pemetaan.
	// Sebelumnya segmen itu diabaikan total: pemetaan milik provider B
	// bisa dihapus lewat URL provider A dan handler menjawab sukses —
	// integritas referensial URL rusak walau haknya sama (mapping_id
	// UUID global). Rute datar /models/mappings/{mapping_id} tidak
	// menyebut provider, jadi pemeriksaan ini hanya berlaku bila
	// segmen {id} ada. Ketidakcocokan dijawab 404 yang sama seperti
	// pemetaan tidak ada (tidak membocorkan keberadaan pemetaan lain).
	if providerID := chi.URLParam(r, "id"); providerID != "" {
		pm, err := h.modelRepo.GetProviderModel(ctx, mappingID)
		if err != nil {
			mapRepoError(w, r, err, "pemetaan provider model")
			return
		}
		if !strings.EqualFold(pm.ProviderID, providerID) {
			httpx.NotFound(w, r, "pemetaan tidak ditemukan pada provider ini")
			return
		}
	}

	if err := h.modelRepo.DetachProvider(ctx, mappingID); err != nil {
		mapRepoError(w, r, err, "pemetaan provider model")
		return
	}

	h.writeAudit(ctx, r, "detach_provider", "provider_model", mappingID, nil)
	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "deleted"})
}
