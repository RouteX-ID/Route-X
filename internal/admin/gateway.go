package admin

import (
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/database/seed"
	"github.com/NexGen-X/Route-X/internal/httpx"
)

func (h *Handlers) gatewayRoutes(r chi.Router) {
	// 1. Routing Rules
	r.Route("/routing-rules", func(rr chi.Router) {
		rr.With(auth.RequirePermission(seed.PermRoutingRead)).Get("/", h.listRoutingRules)
		rr.With(auth.RequirePermission(seed.PermRoutingWrite)).Post("/", h.createRoutingRule)
		rr.With(auth.RequirePermission(seed.PermRoutingRead)).Get("/{id}", h.getRoutingRule)
		rr.With(auth.RequirePermission(seed.PermRoutingWrite)).Put("/{id}", h.updateRoutingRule)
		rr.With(auth.RequirePermission(seed.PermRoutingWrite)).Delete("/{id}", h.deleteRoutingRule)
		rr.With(auth.RequirePermission(seed.PermRoutingWrite)).Post("/{id}/toggle", h.toggleRoutingRule)
		rr.With(auth.RequirePermission(seed.PermRoutingWrite)).Post("/{id}/providers", h.setRuleProviders)
		// Simulasi keputusan awal (D13): baca-saja, tanpa inferensi
		// dan tanpa mutasi, jadi izinnya izin baca routing yang sama
		// dengan daftar/detail aturan. Segmen statis "simulate"
		// menang atas {id} di chi untuk metode yang sama.
		rr.With(auth.RequirePermission(seed.PermRoutingRead)).Post("/simulate", h.simulateRouting)
	})

	// 2. Rate Limits
	r.Route("/rate-limits", func(rl chi.Router) {
		rl.With(auth.RequirePermission(seed.PermSettingsRead)).Get("/", h.listRateLimits)
		rl.With(auth.RequirePermission(seed.PermRateLimitsWrite)).Post("/", h.createRateLimit)
		rl.With(auth.RequirePermission(seed.PermSettingsRead)).Get("/{id}", h.getRateLimit)
		rl.With(auth.RequirePermission(seed.PermRateLimitsWrite)).Put("/{id}", h.updateRateLimit)
		rl.With(auth.RequirePermission(seed.PermRateLimitsWrite)).Delete("/{id}", h.deleteRateLimit)
		rl.With(auth.RequirePermission(seed.PermRateLimitsWrite)).Post("/{id}/toggle", h.toggleRateLimit)
	})

	// 3. Budgets
	r.Route("/budgets", func(br chi.Router) {
		br.With(auth.RequirePermission(seed.PermUsageRead)).Get("/", h.listBudgets)
		br.With(auth.RequirePermission(seed.PermBudgetsWrite)).Post("/", h.createBudget)
		br.With(auth.RequirePermission(seed.PermUsageRead)).Get("/{id}", h.getBudget)
		br.With(auth.RequirePermission(seed.PermBudgetsWrite)).Put("/{id}", h.updateBudget)
		br.With(auth.RequirePermission(seed.PermBudgetsWrite)).Delete("/{id}", h.deleteBudget)
		br.With(auth.RequirePermission(seed.PermBudgetsWrite)).Post("/{id}/toggle", h.toggleBudget)
		br.With(auth.RequirePermission(seed.PermBudgetsWrite)).Post("/{id}/reset", h.resetBudget)
	})

	// 4. Bans
	r.Route("/bans", func(bnr chi.Router) {
		bnr.With(auth.RequirePermission(seed.PermSettingsRead)).Get("/", h.listBans)
		bnr.With(auth.RequirePermission(seed.PermBansWrite)).Post("/", h.createBan)
		bnr.With(auth.RequirePermission(seed.PermBansWrite)).Post("/{id}/lift", h.liftBan)
	})

	// 5. Content Filters
	r.Route("/content-filters", func(cfr chi.Router) {
		cfr.With(auth.RequirePermission(seed.PermSettingsRead)).Get("/", h.listContentFilters)
		cfr.With(auth.RequirePermission(seed.PermFiltersWrite)).Post("/", h.createContentFilter)
		cfr.With(auth.RequirePermission(seed.PermSettingsRead)).Get("/{id}", h.getContentFilter)
		cfr.With(auth.RequirePermission(seed.PermFiltersWrite)).Put("/{id}", h.updateContentFilter)
		cfr.With(auth.RequirePermission(seed.PermFiltersWrite)).Delete("/{id}", h.deleteContentFilter)
		cfr.With(auth.RequirePermission(seed.PermFiltersWrite)).Post("/{id}/toggle", h.toggleContentFilter)
	})

	// 6. Circuit Breakers
	r.Route("/circuit-breakers", func(cbr chi.Router) {
		cbr.With(auth.RequirePermission(seed.PermHealthRead)).Get("/", h.listCircuitBreakers)
		cbr.With(auth.RequirePermission(seed.PermProvidersWrite)).Post("/reset", h.resetCircuitBreaker)
	})
}

// -----------------------------------------------------------------------------
// Routing Rules Handlers
// -----------------------------------------------------------------------------

func (h *Handlers) listRoutingRules(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	limit, ok := limitQueryAtau400(w, r)
	if !ok {
		return
	}

	filter := upstream.RoutingRuleFilter{
		Search: r.URL.Query().Get("search"),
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

	items, next, err := h.routingRepo.List(ctx, filter, page)
	if err != nil {
		mapRepoError(w, r, err, "aturan routing")
		return
	}

	dtos := make([]RoutingRuleDTO, 0, len(items))
	for _, it := range items {
		dtos = append(dtos, toRoutingRuleDTO(it))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[RoutingRuleDTO]{
		Items:      dtos,
		NextCursor: next,
	})
}

func (h *Handlers) getRoutingRule(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	rule, err := h.routingRepo.Get(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "aturan routing")
		return
	}

	_ = h.respond(w, r, http.StatusOK, toRoutingRuleDTO(rule))
}

func (h *Handlers) createRoutingRule(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var req createRoutingRuleReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	// Pipeline diurai dan divalidasi SEBELUM transaksi. Objek yang cacat ditolak di
	// sini, bukan oleh constraint database sesudah aturan dibuat — penolakan terlambat
	// itu membiarkan operator menyimpan aturan tanpa sengaja dan kehilangan seluruh
	// isian formnya.
	_, pipeline, err := permintaanPipeline(req.Pipeline)
	if err != nil {
		httpx.BadRequest(w, r, "invalid_pipeline", err.Error())
		return
	}
	_, alias := aliasPermintaan(req.VirtualAlias)
	if err := tolakAliasYatim(alias, pipeline); err != nil {
		httpx.BadRequest(w, r, "alias_tanpa_pipeline", err.Error())
		return
	}
	// Nilai efektif yang benar-benar akan disimpan adalah hasil
	// cleanUUID — string non-UUID tersimpan sebagai NULL, jadi
	// pemeriksaan B-165 berjalan atas nilai efektif itu.
	matchModel := ""
	if v := cleanUUID(req.MatchModelID); v != nil {
		matchModel = *v
	}
	if err := tolakAliasTanpaModel(alias, matchModel); err != nil {
		httpx.BadRequest(w, r, "alias_tanpa_model", err.Error())
		return
	}
	// B-183: kombinasi kapabilitas yang mustahil cocok ditolak sebelum
	// aturan lahir, bukan ditemukan operator dari aturan yang tak pernah
	// terpicu.
	if g := tolakKapabilitasMustahil(req.MatchCapabilities); g != nil {
		httpx.BadRequest(w, r, g.Kode, g.Error())
		return
	}
	// B-179/B-180: anggota resep divalidasi terhadap katalog sekarang,
	// dengan resolver yang sama seperti runtime.
	if err := h.periksaAnggotaPipeline(ctx, pipeline); err != nil {
		if tulisGalatValidasiAturan(w, r, err) {
			return
		}
		mapRepoError(w, r, err, "aturan routing")
		return
	}
	// B-184: ikatan provider pada aturan ber-pipeline tidak pernah
	// diterapkan mesin; menolaknya menjaga validasi simpan jujur.
	if g := tolakIkatanProviderCombo(pipeline, req.ProviderIDs); g != nil {
		httpx.BadRequest(w, r, g.Kode, g.Error())
		return
	}
	if err := h.pastikanAliasBebas(ctx, alias, ""); err != nil {
		httpx.WriteError(w, r, http.StatusConflict, httpx.ErrTypeInvalidRequest, "alias_conflict", err.Error())
		return
	}

	var desc *string
	if req.Description != "" {
		desc = &req.Description
	}
	var prio *int
	if req.Priority > 0 {
		prio = &req.Priority
	}

	var actorID *string
	if p, ok := auth.PrincipalFrom(ctx); ok && p != nil {
		actorID = &p.User.ID
	}

	var rule *upstream.RoutingRule
	err = repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txRouting := upstream.NewRoutingRepo(q)
		var err error
		rule, err = txRouting.Create(ctx, upstream.CreateRoutingRuleParams{
			Name:              req.Name,
			Description:       desc,
			Priority:          prio,
			MatchModelID:      cleanUUID(req.MatchModelID),
			MatchAPIKeyID:     cleanUUID(req.MatchAPIKeyID),
			MatchCapabilities: req.MatchCapabilities,
			Strategy:          req.Strategy,
			MaxAttempts:       req.MaxAttempts,
			BackoffMS:         req.BackoffMS,
			FailureThreshold:  req.FailureThreshold,
			OpenDurationMS:    req.OpenDurationMS,
			HalfOpenProbes:    req.HalfOpenProbes,
			Enabled:           req.Enabled,
			CreatedBy:         actorID,
			Pipeline:          pipeline,
			VirtualAlias:      &alias,
		})
		if err != nil {
			return err
		}

		if len(req.ProviderIDs) > 0 {
			// V-FF-11: ikatan provider wajib memetakan model target aturan.
			if modelID := cleanUUID(req.MatchModelID); modelID != nil {
				if err := periksaIkatanProvider(ctx, txRouting, *modelID, req.ProviderIDs); err != nil {
					return err
				}
			}
			if err := txRouting.SetProviders(ctx, rule.ID, req.ProviderIDs, req.Weights); err != nil {
				return err
			}
			rule, err = txRouting.Get(ctx, rule.ID)
			if err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		if tulisGalatProviderModel(w, r, err) {
			return
		}
		mapRepoError(w, r, err, "aturan routing")
		return
	}
	if rule == nil {
		httpx.InternalError(w, r)
		return
	}

	h.writeAudit(ctx, r, "create", "routing_rule", rule.ID, map[string]any{
		"name":          rule.Name,
		"strategy":      rule.Strategy,
		"virtual_alias": alias,
	})
	h.invalidateRules(ctx)
	_ = h.respond(w, r, http.StatusCreated, toRoutingRuleDTO(rule))
}

func (h *Handlers) updateRoutingRule(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// B-659: tiga field pencocok/alias dibaca mentah dengan
	// fieldNullable pencatat kehadiran. Clear di resource ini
	// dieja "" (sudah berjalan untuk nilai itu), tetapi null pada
	// penunjuk polos melebur menjadi "tidak dikirim" dan hilang
	// senyap di balik 200 bila tercampur perubahan lain. Null
	// diterjemahkan menjadi penunjuk "" di bawah, sehingga seluruh
	// logika gabung/validasi/params yang ada memperlakukannya
	// persis sebagai Clear — satu kontrak, satu jalur.
	var mentah struct {
		createRoutingRuleReq
		MatchModelID  fieldNullable[string] `json:"match_model_id"`
		MatchAPIKeyID fieldNullable[string] `json:"match_api_key_id"`
		VirtualAlias  fieldNullable[string] `json:"virtual_alias"`
	}
	if err := decodeJSON(r, &mentah); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}
	req := mentah.createRoutingRuleReq
	terjemahkanNull := func(f fieldNullable[string], dst **string) {
		if !f.Disebut {
			return
		}
		if f.Nilai == nil {
			kosong := ""
			*dst = &kosong
			return
		}
		*dst = f.Nilai
	}
	terjemahkanNull(mentah.MatchModelID, &req.MatchModelID)
	terjemahkanNull(mentah.MatchAPIKeyID, &req.MatchAPIKeyID)
	terjemahkanNull(mentah.VirtualAlias, &req.VirtualAlias)

	pipeDiatur, pipeline, err := permintaanPipeline(req.Pipeline)
	if err != nil {
		httpx.BadRequest(w, r, "invalid_pipeline", err.Error())
		return
	}
	aliasDiatur, aliasBaru := aliasPermintaan(req.VirtualAlias)

	// Aturan yang diubah bisa sudah punya alias dan resep combo sebelumnya, jadi
	// permintaan sebagian ini harus digabung dengan keadaan sekarang. Tanpa ini, "biarkan
	// alias" tak bisa dibedakan dari "hapus alias", dan aturan combo yang hanya diubah
	// provider-nya akan kehilangan aliasnya diam-diam.
	existing, err := h.routingRepo.Get(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "aturan routing")
		return
	}
	pipeAkhir := existing.Pipeline
	if pipeDiatur {
		pipeAkhir = pipeline
	}
	aliasAkhir := ""
	if existing.VirtualAlias != nil {
		aliasAkhir = *existing.VirtualAlias
	}
	if aliasDiatur {
		aliasAkhir = aliasBaru
	}
	if err := tolakAliasYatim(aliasAkhir, pipeAkhir); err != nil {
		httpx.BadRequest(w, r, "alias_tanpa_pipeline", err.Error())
		return
	}
	if err := h.pastikanAliasBebas(ctx, aliasAkhir, id); err != nil {
		httpx.WriteError(w, r, http.StatusConflict, httpx.ErrTypeInvalidRequest, "alias_conflict", err.Error())
		return
	}

	// Model target akhir sesudah penggabungan dengan keadaan sekarang —
	// dasar pemeriksaan ikatan provider V-FF-11 di dalam transaksi.
	modelAkhir := ""
	if existing.MatchModelID != nil {
		modelAkhir = *existing.MatchModelID
	}
	if req.MatchModelID != nil {
		modelAkhir = strings.TrimSpace(*req.MatchModelID)
	}
	// B-165 di jalur ubah berjalan atas keadaan AKHIR gabungan:
	// menghapus match_model_id dari aturan ber-alias (atau memberi
	// alias ke aturan bermodel kosong) sama mematikannya dengan
	// membuat combo tanpa model sejak awal.
	if err := tolakAliasTanpaModel(aliasAkhir, modelAkhir); err != nil {
		httpx.BadRequest(w, r, "alias_tanpa_model", err.Error())
		return
	}
	// B-183 di jalur ubah: MatchCapabilities selalu diganti utuh oleh
	// permintaan, jadi nilai permintaan adalah keadaan akhir.
	if g := tolakKapabilitasMustahil(req.MatchCapabilities); g != nil {
		httpx.BadRequest(w, r, g.Kode, g.Error())
		return
	}
	// B-179/B-180 di jalur ubah berjalan atas resep AKHIR gabungan, hanya
	// bila permintaan ini memang mengubah resep: aturan warisan dengan
	// anggota yang sudah tidak dikenal tetap boleh diubah field lainnya
	// (sinyal runtime B-179 menandai degradasinya), tetapi resep baru
	// tidak boleh disimpan dalam keadaan menyusut diam-diam.
	if pipeDiatur {
		if err := h.periksaAnggotaPipeline(ctx, pipeAkhir); err != nil {
			if tulisGalatValidasiAturan(w, r, err) {
				return
			}
			mapRepoError(w, r, err, "aturan routing")
			return
		}
	}
	// B-184 di jalur ubah: yang ditolak adalah permintaan yang MENCIPTAKAN
	// keadaan ikatan-provider + pipeline — mengikat provider ke aturan
	// ber-pipeline, atau memasang pipeline ke aturan yang terikat
	// provider. Keadaan warisan yang sudah ada tidak dikunci dari
	// perubahan field lain.
	if req.ProviderIDs != nil {
		if g := tolakIkatanProviderCombo(pipeAkhir, req.ProviderIDs); g != nil {
			httpx.BadRequest(w, r, g.Kode, g.Error())
			return
		}
	} else if pipeDiatur {
		providerAda := make([]string, 0, len(existing.Providers))
		for _, rp := range existing.Providers {
			providerAda = append(providerAda, rp.ProviderID)
		}
		if g := tolakIkatanProviderCombo(pipeAkhir, providerAda); g != nil {
			httpx.BadRequest(w, r, g.Kode, g.Error())
			return
		}
	}

	var p upstream.UpdateRoutingRuleParams
	if req.Name != "" {
		p.Name = &req.Name
	}
	// KEPUTUSAN TERCATAT (B-418): description tidak bisa
	// dikosongkan dan priority tidak bisa di-nol-kan lewat update
	// ini — keduanya dijaga oleh != "" / > 0 di bawah, melebur
	// "absen" dan "kosong" menjadi "biarkan". Batas ekspresif
	// yang sadar, sejajar updateContentFilter: harga pola
	// anti-B-369, dan tidak ada kebutuhan operasional nyata untuk
	// description kosong atau priority 0 pada aturan yang sudah
	// ada (aturan baru membuatnya lewat create).
	if req.Description != "" {
		p.Description = upstream.Set(req.Description)
	}
	if req.Priority > 0 {
		p.Priority = &req.Priority
	}
	if req.Strategy != "" {
		p.Strategy = &req.Strategy
	}
	if req.MatchModelID != nil {
		if strings.TrimSpace(*req.MatchModelID) == "" {
			p.MatchModelID = upstream.Clear[string]()
		} else {
			trimmed := strings.TrimSpace(*req.MatchModelID)
			p.MatchModelID = upstream.Set(trimmed)
		}
	}
	if req.MatchAPIKeyID != nil {
		if strings.TrimSpace(*req.MatchAPIKeyID) == "" {
			p.MatchAPIKeyID = upstream.Clear[string]()
		} else {
			trimmed := strings.TrimSpace(*req.MatchAPIKeyID)
			p.MatchAPIKeyID = upstream.Set(trimmed)
		}
	}
	p.MatchCapabilities = req.MatchCapabilities
	p.MaxAttempts = req.MaxAttempts
	p.BackoffMS = req.BackoffMS
	p.FailureThreshold = req.FailureThreshold
	p.OpenDurationMS = req.OpenDurationMS
	p.HalfOpenProbes = req.HalfOpenProbes
	p.Enabled = req.Enabled
	if pipeDiatur {
		if len(pipeline) == 0 {
			p.Pipeline = upstream.Clear[[]byte]()
		} else {
			p.Pipeline = upstream.Set(pipeline)
		}
	}
	if aliasDiatur {
		if aliasBaru == "" {
			p.VirtualAlias = upstream.Clear[string]()
		} else {
			p.VirtualAlias = upstream.Set(aliasBaru)
		}
	}

	// B-501: no-op total diputuskan SEBELUM transaksi dari keadaan
	// tersimpan. B-468 membandingkan nilai hanya untuk menekan
	// audit/invalidasi SESUDAH repo Update menulis baris — jadi
	// updated_at tetap bergerak pada PUT nilai-sama. Kini, bila
	// setiap field yang disebut nilai-sama DAN ikatan provider
	// absen/identik DAN permintaan memang menyebut sesuatu (params
	// tak kosong atau provider_ids disebut), Update dan
	// SetProviders tidak dipanggil sama sekali: baris tidak
	// ditulis, updated_at tidak bergerak. Permintaan yang tidak
	// menyebut apa pun TIDAK dilewatkan — ia tetap jatuh ke
	// ErrNoChanges repo dan 400 no_changes seperti kontrak
	// B-401/B-434.
	nilaiSama := perubahanRoutingNilaiSama(existing, p)
	providerIdentikAwal := req.ProviderIDs != nil &&
		ikatanProviderIdentik(existing.Providers, req.ProviderIDs, req.Weights)
	lewatiTulis := nilaiSama && (req.ProviderIDs == nil || providerIdentikAwal) &&
		(paramsRoutingMenyebut(p) || req.ProviderIDs != nil)

	var rule *upstream.RoutingRule
	// B-434: dua penanda no-op dijumlahkan sesudah transaksi —
	// pembaruan field yang ditelan sebagai ErrNoChanges DAN ikatan
	// provider yang identik berarti permintaan ini tidak mengubah
	// apa pun, jadi audit "update" dan invalidasi cache aturan
	// tidak ditulis (respons tetap 200 dengan keadaan tersimpan).
	updateDitelan := false
	providerIdentik := false
	err = repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txRouting := upstream.NewRoutingRepo(q)
		var err error
		if lewatiTulis {
			// B-501: no-op total — baca keadaan tersimpan tanpa
			// satu pun tulisan baris.
			updateDitelan = true
			rule, err = txRouting.Get(ctx, id)
			if err != nil {
				return err
			}
		} else {
			rule, err = txRouting.Update(ctx, id, p)
		}
		if err != nil && !lewatiTulis {
			// B-401: body yang HANYA menyebut provider_ids tidak
			// membawa perubahan field, jadi Update menolaknya
			// dengan ErrNoChanges — dan penolakan itu dulu
			// menggagalkan seluruh transaksi, termasuk
			// SetProviders yang sah di bawah (400 palsu untuk
			// permintaan ikatan yang sah). Telan sentinel itu
			// HANYA bila ikatan provider memang disebut; tanpa
			// provider_ids, no_changes tetap kesalahan pemanggil
			// yang diteruskan ke mapRepoError.
			if !(req.ProviderIDs != nil && errors.Is(err, upstream.ErrNoChanges)) {
				return err
			}
			updateDitelan = true
		}

		if req.ProviderIDs != nil {
			// V-FF-11: ikatan provider wajib memetakan model target akhir.
			if modelAkhir != "" && len(req.ProviderIDs) > 0 {
				if err := periksaIkatanProvider(ctx, txRouting, modelAkhir, req.ProviderIDs); err != nil {
					return err
				}
			}
			// B-434: ikatan yang identik (urutan + bobot — urutan
			// adalah posisi fallback) tidak ditulis ulang.
			providerIdentik = ikatanProviderIdentik(existing.Providers, req.ProviderIDs, req.Weights)
			if !providerIdentik {
				if err := txRouting.SetProviders(ctx, id, req.ProviderIDs, req.Weights); err != nil {
					return err
				}
			}
			rule, err = txRouting.Get(ctx, id)
			if err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		if tulisGalatProviderModel(w, r, err) {
			return
		}
		mapRepoError(w, r, err, "aturan routing")
		return
	}
	if rule == nil {
		httpx.InternalError(w, r)
		return
	}

	// B-468: penekanan audit B-434 hanya menelan no-op bila Update
	// DITELAN (params kosong) DAN ikatan identik — tetapi repo
	// Update memutuskan ErrNoChanges dari KEHADIRAN parameter,
	// bukan nilainya, jadi PUT yang menyebut field dengan nilai
	// yang PERSIS sama dengan yang tersimpan (nama sama, strategi
	// sama) tetap menulis + diaudit sebagai perubahan. Kini
	// perbandingannya atas nilai: audit & invalidasi hanya terjadi
	// bila ada field yang nilainya benar-benar berubah, atau
	// ikatan provider disebut dan berubah. Ikatan yang tidak
	// disebut berarti ikatan tidak berubah (vakum = identik).
	tanpaPerubahan := (req.ProviderIDs == nil || providerIdentik) &&
		(updateDitelan || perubahanRoutingNilaiSama(existing, p))
	if !tanpaPerubahan {
		h.writeAudit(ctx, r, "update", "routing_rule", id, map[string]any{
			"name":          rule.Name,
			"virtual_alias": aliasAkhir,
		})
		h.invalidateRules(ctx)
	}
	_ = h.respond(w, r, http.StatusOK, toRoutingRuleDTO(rule))
}

func (h *Handlers) deleteRoutingRule(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	if err := h.routingRepo.Delete(ctx, id); err != nil {
		mapRepoError(w, r, err, "aturan routing")
		return
	}

	h.writeAudit(ctx, r, "delete", "routing_rule", id, nil)
	h.invalidateRules(ctx)
	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "deleted"})
}

func (h *Handlers) toggleRoutingRule(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	enabled, err := decodeToggleEnabled(r)
	if err != nil {
		tolakToggle(w, r, err)
		return
	}

	// B-469: toggle ke keadaan yang SUDAH berlaku adalah no-op —
	// jawab keadaan tersimpan tanpa audit "toggle" dan tanpa
	// invalidasi. Muatan gagal (aturan tidak ada) dibiarkan jatuh
	// ke SetEnabled yang menjawab errornya seperti biasa.
	if ada, err := h.routingRepo.Get(ctx, id); err == nil && ada != nil && ada.Enabled == enabled {
		_ = h.respond(w, r, http.StatusOK, toRoutingRuleDTO(ada))
		return
	}

	rule, err := h.routingRepo.SetEnabled(ctx, id, enabled)
	if err != nil {
		mapRepoError(w, r, err, "aturan routing")
		return
	}

	h.writeAudit(ctx, r, "toggle", "routing_rule", id, map[string]any{"enabled": enabled})
	h.invalidateRules(ctx)
	_ = h.respond(w, r, http.StatusOK, toRoutingRuleDTO(rule))
}

func (h *Handlers) setRuleProviders(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	var req struct {
		ProviderIDs []string       `json:"provider_ids"`
		Weights     map[string]int `json:"weights"`
	}
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	// V-FF-11: aturan yang punya model target hanya boleh diikat ke
	// provider yang memetakan model itu.
	aturan, err := h.routingRepo.Get(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "aturan routing")
		return
	}
	// B-184: ikatan provider tidak berlaku pada aturan ber-pipeline —
	// mesin mengabaikannya di jalur combo. Tolak di jalur pasang provider
	// juga, supaya drawer "Edit Penyedia & Bobot" tidak menyimpan ikatan
	// mati. (Melepaskan ikatan dengan daftar kosong tetap dibolehkan.)
	if g := tolakIkatanProviderCombo(aturan.Pipeline, req.ProviderIDs); g != nil {
		httpx.BadRequest(w, r, g.Kode, g.Error())
		return
	}
	if aturan.MatchModelID != nil && len(req.ProviderIDs) > 0 {
		if err := periksaIkatanProvider(ctx, h.routingRepo, *aturan.MatchModelID, req.ProviderIDs); err != nil {
			if tulisGalatProviderModel(w, r, err) {
				return
			}
			mapRepoError(w, r, err, "provider aturan routing")
			return
		}
	}

	// B-434: ikatan yang IDENTIK dengan yang tersimpan (urutan +
	// bobot — urutan daftar adalah posisi fallback, jadi
	// perbandingannya terurut, bukan himpunan) adalah no-op:
	// tanpa DELETE+INSERT, tanpa audit "set_providers", tanpa
	// invalidasi cache aturan; respons tetap 200 dengan keadaan
	// tersimpan.
	if ikatanProviderIdentik(aturan.Providers, req.ProviderIDs, req.Weights) {
		_ = h.respond(w, r, http.StatusOK, toRoutingRuleDTO(aturan))
		return
	}

	// SetRuleProviders (pembungkus bertransaksi), BUKAN metode repo di atas
	// pool: SetProviders menolak berjalan di luar transaksi (ErrNeedsTx),
	// sehingga pemanggilan langsung versi lama membuat endpoint ini selalu
	// menjawab 500 untuk ikatan yang sah sekalipun — drawer "Edit Penyedia
	// & Bobot" tidak pernah berhasil menyimpan. Terbukti oleh
	// TestIkatanProviderWajibMemetakanModel (audit3 grup 13).
	if err := upstream.SetRuleProviders(ctx, h.pool, id, req.ProviderIDs, req.Weights); err != nil {
		mapRepoError(w, r, err, "provider aturan routing")
		return
	}

	// Baca-ulang yang gagal = 500 (audit F5): versi lama membuang error
	// lalu menjawab 200 dengan DTO kosong, seolah aturan baru saja kosong.
	rule, err := h.routingRepo.Get(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "aturan routing")
		return
	}
	h.writeAudit(ctx, r, "set_providers", "routing_rule", id, map[string]any{"providers": req.ProviderIDs})
	h.invalidateRules(ctx)
	_ = h.respond(w, r, http.StatusOK, toRoutingRuleDTO(rule))
}
