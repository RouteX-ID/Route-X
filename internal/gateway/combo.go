package gateway

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"strings"

	"github.com/NexGen-X/Route-X/internal/apikey"
	"github.com/NexGen-X/Route-X/internal/contentfilter"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/router"
)

// ComboTier mendefinisikan satu langkah dalam cascade combo routing pipeline.
type ComboTier struct {
	Tier        int      `json:"tier"`
	Model       string   `json:"model"`
	ProviderIDs []string `json:"providers,omitempty"`
}

// ekstrakComboPipeline membaca tahapan cascade dari aturan combo routing.
// Format baru: [combo:pipeline=[{"tier":2,"model":"...","providers":["..."]},...]]
// Format lama (tetap didukung): [combo:tier2=<model_name>]
func ekstrakComboPipeline(rule *router.Rule) []ComboTier {
	if rule == nil || rule.Description == "" {
		return nil
	}
	const prefix = "[combo:pipeline="
	idx := strings.Index(rule.Description, prefix)
	if idx != -1 {
		sub := rule.Description[idx+len(prefix):]
		if strings.HasPrefix(sub, "[") {
			var tiers []ComboTier
			dec := json.NewDecoder(strings.NewReader(sub))
			if err := dec.Decode(&tiers); err == nil && len(tiers) > 0 {
				return tiers
			}
		}
	}

	// Dukungan mundur format lama: [combo:tier2=<model_name>]
	if t2 := ekstrakTier2Model(rule); t2 != "" {
		return []ComboTier{
			{
				Tier:  2,
				Model: t2,
			},
		}
	}
	return nil
}

// ekstrakTier2Model membaca target fallback model dari aturan combo routing format lama.
// Format dalam description: [combo:tier2=<model_name>]
func ekstrakTier2Model(rule *router.Rule) string {
	if rule == nil || rule.Description == "" {
		return ""
	}
	const prefix = "[combo:tier2="
	idx := strings.Index(rule.Description, prefix)
	if idx == -1 {
		return ""
	}
	sub := rule.Description[idx+len(prefix):]
	end := strings.IndexByte(sub, ']')
	if end == -1 {
		return ""
	}
	return strings.TrimSpace(sub[:end])
}

// semuaKandidatKekecilan melaporkan apakah seluruh kandidat memiliki context window
// yang diketahui dan lebih kecil dari inputTokens permintaan.
func semuaKandidatKekecilan(cands []*upstream.RouteCandidate, inputTokens int) bool {
	if len(cands) == 0 || inputTokens <= 0 {
		return false
	}
	for _, c := range cands {
		if c.MaxContextWindow == nil || *c.MaxContextWindow <= 0 || *c.MaxContextWindow >= inputTokens {
			return false
		}
	}
	return true
}

// siapkanTierFallback menyiapkan fallback combo routing untuk tier tertentu: resolusi model,
// kewenangan key, penyaringan provider khusus tier (jika ada), kebijakan, dan kandidat tersaring.
//
// Nilai kembalian kelima adalah context BERTANDA kuota model tier
// (B-391): PeriksaBatasModel menanam tandanya pada context BARU
// yang hanya hidup di dalam fungsi ini, jadi pemanggil yang membuang
// tier tersiapkan (refund) atau mengeksekusinya WAJIB memakai
// context kembalian ini — memakai context luar membuat refund
// no-op senyap (pemegang tanda yang berbeda) dan eksekusi tanpa
// pemegang tanda yang bisa diklaim refund menyeluruh di hilir.
// Jalan keluar sebelum PeriksaBatasModel mengembalikan context
// masukan apa adanya.
// Nilai kembalian keenam adalah pelepas seluruh reservasi tier ini
// (reservasi estimasi tier + tahanan provider kandidatnya, B-1888):
// jalan keluar gagal di dalam fungsi ini sudah melepasnya (pelepas
// kembalian no-op), jalan sukses menyerahkannya ke pemanggil yang
// wajib memanggilnya sesudah eksekusi tier selesai atau tier dibuang.
func (h *Handlers) siapkanTierFallback(ctx context.Context, tierModelName string, allowedProviderIDs []string, pr *persiapan, stream bool) (*upstream.Model, []*upstream.RouteCandidate, []policy.Target, *Rejection, context.Context, func()) {
	tModel, err := h.models.Resolve(ctx, tierModelName)
	if err != nil {
		h.logger.WarnContext(ctx, "resolusi combo fallback model gagal", "target_model", tierModelName, "error", err)
		return nil, nil, nil, nil, ctx, func() {}
	}
	if !tModel.Enabled {
		h.logger.WarnContext(ctx, "combo fallback model dimatikan, fallback dilewati", "target_model", tierModelName)
		return nil, nil, nil, nil, ctx, func() {}
	}
	if pr.model != nil && tModel.ID == pr.model.ID {
		h.logger.WarnContext(ctx, "combo fallback model sama dengan model saat ini, fallback dilewati", "target_model", tierModelName)
		return nil, nil, nil, nil, ctx, func() {}
	}
	p := pr.principal
	if h.restrict != nil && p.ID() != "" {
		boleh, err := h.restrict.AllowsModel(ctx, p.ID(), tModel.ID)
		if err != nil {
			h.logger.ErrorContext(ctx, "pemeriksaan pembatasan model fallback gagal",
				"api_key", p.Masked(), "model", tModel.ModelID, "error", err)
			return nil, nil, nil, nil, ctx, func() {}
		}
		if !boleh {
			return nil, nil, nil, &Rejection{
				Status: http.StatusForbidden, Type: httpx.ErrTypePermission, Code: "model_not_allowed",
				Message: "API key ini tidak diizinkan memakai model " + kutip(tModel.ModelID),
			}, ctx, func() {}
		}
	}
	clientIP, _ := httpx.ClientIPFrom(ctx)
	targets := TargetsFor(p, tModel.ID, clientIP)
	if rj := h.guard.SaringPermintaan(ctx, contentfilter.Subject{ModelID: tModel.ID}); rj != nil {
		return nil, nil, nil, rj, ctx, func() {}
	}
	ctxBertanda, rj := h.guard.PeriksaBatasModel(ctx, tModel.ID, tModel.ModelID)
	if rj != nil {
		return nil, nil, nil, rj, ctx, func() {}
	}
	// B-294: kenaikan batas model tier DITANDAI pada pemegang
	// bersama (kini oleh PeriksaBatasModel sendiri pada context
	// kembaliannya, B-363), dan setiap jalan keluar sesudah titik
	// ini yang tidak berujung Execute mengembalikannya di tempat.
	// Sebelumnya kenaikan ini anonim: penolakan gerbang sesudahnya,
	// kandidat kosong, atau tier yang dilewati pemanggil membakar
	// slot model tier secara permanen, dan refund B-254 tidak
	// menjangkaunya karena tandanya (satu string di context induk)
	// tidak pernah ditanam untuk tier.
	ctx = ctxBertanda
	batalkanTier := func() { h.guard.KembalikanKuotaModel(ctx, tModel.ID) }
	// Reservasi estimasi TIER (B-1888 L-01): reservasi awal dihitung
	// dari harga model utama; tier yang lebih mahal wajib menahan
	// sebesar biayanya sendiri, bukan sekadar lolos Check.
	estimasiTier := h.estimasiBiaya(ctx, tModel, pr.req)
	rjAnggaran, pelepasTier := h.guard.PeriksaAnggaranDenganReservasi(ctx, targets, estimasiTier)
	if rjAnggaran != nil {
		batalkanTier()
		return nil, nil, nil, rjAnggaran, ctx, func() {}
	}
	var pelepasProvider []func()
	lepasSemua := func() {
		pelepasTier()
		for _, lepas := range pelepasProvider {
			lepas()
		}
	}
	if rj := h.guard.GerbangToken(ctx, p, targets); rj != nil {
		lepasSemua()
		batalkanTier()
		return nil, nil, nil, rj, ctx, func() {}
	}
	var ownerUserID string
	if p != nil {
		ownerUserID = p.OwnerUserID()
	}
	cands, err := h.candidates.RouteCandidates(ctx, upstream.RouteQuery{
		ModelID:     tModel.ID,
		OwnerUserID: ownerUserID,
	})
	if err != nil || len(cands) == 0 {
		lepasSemua()
		batalkanTier()
		h.logger.WarnContext(ctx, "tidak ada kandidat untuk combo fallback model", "target_model", tierModelName, "error", err)
		return nil, nil, nil, nil, ctx, func() {}
	}

	// Filter kandidat berdasarkan allowedProviderIDs jika ditentukan untuk tier ini
	if len(allowedProviderIDs) > 0 {
		filtered := make([]*upstream.RouteCandidate, 0, len(cands))
		for _, c := range cands {
			if slices.Contains(allowedProviderIDs, c.ProviderID) {
				filtered = append(filtered, c)
			}
		}
		cands = filtered
		if len(cands) == 0 {
			lepasSemua()
			batalkanTier()
			h.logger.WarnContext(ctx, "tidak ada kandidat lolos filter provider tier", "target_model", tierModelName, "allowed_providers", allowedProviderIDs)
			return nil, nil, nil, nil, ctx, func() {}
		}
	}

	kapsTier := RequiredCapabilities(pr.req)
	saring, ok := h.saringKandidatTier2(ctx, cands, p, stream,
		slices.Contains(kapsTier, upstream.CapTools),
		slices.Contains(kapsTier, upstream.CapVision),
		slices.Contains(kapsTier, upstream.CapReasoning), estimasiTier, &pelepasProvider)
	if !ok || len(saring) == 0 {
		lepasSemua()
		batalkanTier()
		h.logger.WarnContext(ctx, "tidak ada kandidat fallback yang lolos penyaringan provider", "target_model", tierModelName)
		return nil, nil, nil, nil, ctx, func() {}
	}

	// Permintaan berdokumen PDF hanya boleh jatuh ke kandidat Anthropic —
	// penyaringan yang sama seperti rencana utama di permukaan Anthropic
	// (Batch C2). Bagian dokumen hanya lahir dari decode Anthropic, jadi
	// untuk permukaan OpenAI pemeriksaan ini tidak pernah menyaring apa
	// pun. Tier tanpa kandidat Anthropic dilewati, bukan dilanggar.
	if mengandungDokumenPDF(pr.req) {
		saring = kandidatAnthropicSaja(saring)
		if len(saring) == 0 {
			lepasSemua()
			batalkanTier()
			h.logger.WarnContext(ctx, "tidak ada kandidat Anthropic untuk fallback berdokumen PDF, tier dilewati", "target_model", tierModelName)
			return nil, nil, nil, nil, ctx, func() {}
		}
	}
	return tModel, saring, targets, nil, ctx, lepasSemua
}

// saringKandidatTier2 menerapkan penyaringan provider yang sama seperti jalur
// tier1 di kandidat(): larangan provider dari penyaring konten dan pembatasan
// provider pada API key — tanpa akses writer. Gagal-tertutup: error pemeriksaan
// membatalkan tier2 (ok false), bukan meloloskannya.
//
// perluTools menuntut kandidat pendukung tool (BE-22c): kandidat Tier 1
// tersaring kemampuan oleh router (RequiredCapabilities), tetapi kandidat
// tier fallback diambil mentah dari RouteCandidates — tanpa saringan ini
// permintaan ber-tool jatuh ke model yang tidak mendukung tool dan gagal
// 400 dari upstream di tengah fallback.
// estimasi/tampungPelepas sama seperti kandidat(): provider unik
// yang lolos menahan estimasi cakupan providernya (B-1888);
// estimasi 0 (embeddings) adalah penyaringan lama tanpa tahanan.
func (h *Handlers) saringKandidatTier2(ctx context.Context, cands []*upstream.RouteCandidate, p *apikey.Principal, stream, perluTools, perluVision, perluReasoning bool, estimasi upstream.USD, tampungPelepas *[]func()) ([]*upstream.RouteCandidate, bool) {
	periksaKey := h.restrict != nil && p.ID() != ""
	diingat := make(map[string]bool, len(cands))
	out := make([]*upstream.RouteCandidate, 0, len(cands))
	for _, c := range cands {
		if stream && !c.SupportsStreaming {
			continue
		}
		if perluTools && !c.SupportsTools {
			continue
		}
		// RT01: hanya false eksplisit yang disaring; nil belum diketahui.
		if perluVision && c.SupportsVision != nil && !*c.SupportsVision {
			continue
		}
		if perluReasoning && c.SupportsReasoning != nil && !*c.SupportsReasoning {
			continue
		}
		boleh, ada := diingat[c.ProviderID]
		if !ada {
			var pelepasProvider func()
			boleh = !h.guard.ProviderDilarang(ctx, c.ProviderID)
			if boleh {
				habis, lepas := h.guard.ProviderAnggaranHabis(ctx, c.ProviderID, estimasi)
				boleh, pelepasProvider = !habis, lepas
			}
			if boleh && periksaKey {
				var err error
				boleh, err = h.restrict.AllowsProvider(ctx, p.ID(), c.ProviderID)
				if err != nil {
					if pelepasProvider != nil {
						pelepasProvider()
					}
					h.logger.ErrorContext(ctx, "pemeriksaan pembatasan provider tier2 gagal",
						"api_key", p.Masked(), "error", err)
					return nil, false
				}
			}
			if boleh {
				if pelepasProvider != nil && tampungPelepas != nil {
					*tampungPelepas = append(*tampungPelepas, pelepasProvider)
				}
			} else if pelepasProvider != nil {
				pelepasProvider()
			}
			diingat[c.ProviderID] = boleh
		}
		if boleh {
			out = append(out, c)
		}
	}
	return out, true
}

// cobaTierFallbackSekali mencoba eksekusi satu tier fallback non-streaming.
func (h *Handlers) cobaTierFallbackSekali(ctx context.Context, tier ComboTier, pr *persiapan, j *jejak) (*Outcome[*providers.ChatResponse], *Rejection) {
	tModel, cands, targets, rj, ctxTier, pelepasTier := h.siapkanTierFallback(ctx, tier.Model, tier.ProviderIDs, pr, false)
	// W-1: pelepas hanya langsung pada jalan gagal; sukses menyerahkan
	// kepemilikan ke pr agar tahanan hidup sampai akhir handler.
	if rj != nil {
		pelepasTier()
		return nil, rj
	}
	if tModel == nil {
		pelepasTier()
		return nil, nil
	}

	tReq := *pr.req
	tReq.Model = tModel.ModelID

	tPlan := PlanFromRule(pr.decision.Rule, tModel.ModelID, cands)

	// Eksekusi memakai ctxTier bertanda (B-391) supaya refund
	// menyeluruh di hilir mengklaim pemegang tanda yang sama dengan
	// yang ditanam persiapan tier.
	h.logger.InfoContext(ctx, "menjalankan fallback combo routing tier", "tier", tier.Tier, "tier_model", tModel.ModelID)
	out := Execute(h.guard.DenganMemoBatas(ctxTier), h.exec, tPlan,
		func(c context.Context, cand *upstream.RouteCandidate) (*providers.ChatResponse, error) {
			if perr := h.guard.PeriksaBatasProvider(c, cand.ProviderID, cand.ProviderName); perr != nil {
				return nil, perr
			}
			if perr := h.guard.PeriksaKolomProvider(c, cand); perr != nil {
				return nil, perr
			}
			p, err := h.adapter(c, cand)
			if err != nil {
				return nil, err
			}
			return p.ChatCompletion(c, untukKandidat(&tReq, cand))
		})

	j.tambahPercobaan(out.Attempts, out.Candidate)
	if out.Err == nil {
		pr.pelepasTahan = append(pr.pelepasTahan, pelepasTier)
		pr.model = tModel
		pr.targets = targets
		j.pasangModel(tModel)
		j.pasangKebijakan(pr.principal, targets)
		return out, nil
	}
	pelepasTier()
	return out, nil
}

// cobaTierFallbackEmbeddings mencoba eksekusi satu tier fallback combo
// untuk permukaan embeddings (B-251) — pasangan cobaTierFallbackSekali
// yang bertipe ChatResponse. Pemeriksaan gerbangnya mencerminkan
// siapkanTierFallback (resolusi model, pembatasan kunci, penyaring,
// batas, anggaran, gerbang token, kandidat, filter provider per tier,
// penyaringan provider), ditambah satu syarat khas permukaan ini:
// model tier WAJIB melayani embeddings — model chat tidak bisa
// menggantikan model embeddings hanya karena namanya tercantum di tag
// combo. Tanda tangan hasil mengikuti pola yang sama: outcome tier
// (nil bila tier tidak dicoba), target tier bila sukses, atau
// Rejection gerbang.
func (h *Handlers) cobaTierFallbackEmbeddings(ctx context.Context, tier ComboTier, p *apikey.Principal, modelKini *upstream.Model, rule *router.Rule, req *providers.EmbeddingsRequest, j *jejak) (*Outcome[*providers.EmbeddingsResponse], []policy.Target, *Rejection) {
	tModel, err := h.models.Resolve(ctx, tier.Model)
	if err != nil {
		h.logger.WarnContext(ctx, "resolusi combo fallback embeddings gagal", "target_model", tier.Model, "error", err)
		return nil, nil, nil
	}
	if !tModel.Enabled {
		h.logger.WarnContext(ctx, "combo fallback embeddings dimatikan, fallback dilewati", "target_model", tier.Model)
		return nil, nil, nil
	}
	if modelKini != nil && tModel.ID == modelKini.ID {
		h.logger.WarnContext(ctx, "combo fallback embeddings sama dengan model saat ini, fallback dilewati", "target_model", tier.Model)
		return nil, nil, nil
	}
	if !slices.Contains(tModel.Capabilities, upstream.CapEmbeddings) {
		h.logger.WarnContext(ctx, "combo fallback embeddings tidak melayani embeddings, fallback dilewati", "target_model", tier.Model)
		return nil, nil, nil
	}
	if h.restrict != nil && p.ID() != "" {
		boleh, err := h.restrict.AllowsModel(ctx, p.ID(), tModel.ID)
		if err != nil {
			h.logger.ErrorContext(ctx, "pemeriksaan pembatasan model fallback embeddings gagal", "api_key", p.Masked(), "model", tModel.ModelID, "error", err)
			return nil, nil, nil
		}
		if !boleh {
			return nil, nil, &Rejection{
				Status: http.StatusForbidden, Type: httpx.ErrTypePermission, Code: "model_not_allowed",
				Message: "API key ini tidak diizinkan memakai model " + kutip(tModel.ModelID),
			}
		}
	}
	clientIP, _ := httpx.ClientIPFrom(ctx)
	targets := TargetsFor(p, tModel.ID, clientIP)
	if rj := h.guard.SaringPermintaan(ctx, contentfilter.Subject{ModelID: tModel.ID}); rj != nil {
		return nil, nil, rj
	}
	ctxBertanda, rj := h.guard.PeriksaBatasModel(ctx, tModel.ID, tModel.ModelID)
	if rj != nil {
		return nil, nil, rj
	}
	// B-294: sama seperti siapkanTierFallback — kenaikan batas model
	// tier ditandai pada pemegang bersama (oleh PeriksaBatasModel
	// sendiri, B-363) dan dikembalikan di tempat oleh setiap jalan
	// keluar yang tidak berujung Execute.
	ctx = ctxBertanda
	batalkanTier := func() { h.guard.KembalikanKuotaModel(ctx, tModel.ID) }
	if rj := h.guard.PeriksaAnggaran(ctx, targets); rj != nil {
		batalkanTier()
		return nil, nil, rj
	}
	if rj := h.guard.GerbangToken(ctx, p, targets); rj != nil {
		batalkanTier()
		return nil, nil, rj
	}
	var ownerUserID string
	if p != nil {
		ownerUserID = p.OwnerUserID()
	}
	cands, err := h.candidates.RouteCandidates(ctx, upstream.RouteQuery{
		ModelID:     tModel.ID,
		OwnerUserID: ownerUserID,
	})
	if err != nil || len(cands) == 0 {
		batalkanTier()
		h.logger.WarnContext(ctx, "tidak ada kandidat untuk combo fallback embeddings", "target_model", tier.Model, "error", err)
		return nil, nil, nil
	}
	if len(tier.ProviderIDs) > 0 {
		filtered := make([]*upstream.RouteCandidate, 0, len(cands))
		for _, c := range cands {
			if slices.Contains(tier.ProviderIDs, c.ProviderID) {
				filtered = append(filtered, c)
			}
		}
		cands = filtered
		if len(cands) == 0 {
			batalkanTier()
			h.logger.WarnContext(ctx, "tidak ada kandidat embeddings lolos filter provider tier", "target_model", tier.Model, "allowed_providers", tier.ProviderIDs)
			return nil, nil, nil
		}
	}
	// Embeddings tidak pernah menuntut kemampuan tool: perluTools false.
	saring, ok := h.saringKandidatTier2(ctx, cands, p, false, false, false, false, 0, nil)
	if !ok || len(saring) == 0 {
		batalkanTier()
		h.logger.WarnContext(ctx, "tidak ada kandidat fallback embeddings yang lolos penyaringan provider", "target_model", tier.Model)
		return nil, nil, nil
	}

	tPlan := PlanFromRule(rule, tModel.ModelID, saring)
	h.logger.InfoContext(ctx, "menjalankan fallback combo embeddings tier", "tier", tier.Tier, "tier_model", tModel.ModelID)
	out := Execute(h.guard.DenganMemoBatas(ctx), h.exec, tPlan,
		func(ctx context.Context, c *upstream.RouteCandidate) (*providers.EmbeddingsResponse, error) {
			if perr := h.guard.PeriksaBatasProvider(ctx, c.ProviderID, c.ProviderName); perr != nil {
				return nil, perr
			}
			if perr := h.guard.PeriksaKolomProvider(ctx, c); perr != nil {
				return nil, perr
			}
			prov, err := h.adapter(ctx, c)
			if err != nil {
				return nil, err
			}
			salinan := *req
			salinan.Model = c.UpstreamModelName
			return prov.Embeddings(ctx, &salinan)
		})

	j.tambahPercobaan(out.Attempts, out.Candidate)
	if out.Err == nil {
		j.pasangModel(tModel)
		j.pasangKebijakan(p, targets)
		return out, targets, nil
	}
	return out, nil, nil
}

// cobaTierFallbackMengalir mencoba eksekusi satu tier fallback streaming.
func (h *Handlers) cobaTierFallbackMengalir(ctx context.Context, tier ComboTier, pr *persiapan, j *jejak) (*Outcome[providers.Stream], *Rejection) {
	tModel, cands, targets, rj, ctxTier, pelepasTier := h.siapkanTierFallback(ctx, tier.Model, tier.ProviderIDs, pr, true)
	// W-1: streaming — tahanan WAJIB hidup selama stream dibaca pemanggil,
	// bukan lepas saat fungsi ini return.
	if rj != nil {
		pelepasTier()
		return nil, rj
	}
	if tModel == nil {
		pelepasTier()
		return nil, nil
	}

	tReq := *pr.req
	tReq.Model = tModel.ModelID

	tPlan := PlanFromRule(pr.decision.Rule, tModel.ModelID, cands)

	// Eksekusi memakai ctxTier bertanda (B-391), sama seperti
	// pasangan non-streamingnya.
	h.logger.InfoContext(ctx, "menjalankan fallback streaming combo routing tier", "tier", tier.Tier, "tier_model", tModel.ModelID)
	out := ExecuteStream(h.guard.DenganMemoBatas(ctxTier), h.exec, tPlan,
		func(c context.Context, cand *upstream.RouteCandidate) (providers.Stream, error) {
			if perr := h.guard.PeriksaBatasProvider(c, cand.ProviderID, cand.ProviderName); perr != nil {
				return nil, perr
			}
			if perr := h.guard.PeriksaKolomProvider(c, cand); perr != nil {
				return nil, perr
			}
			p, err := h.adapter(c, cand)
			if err != nil {
				return nil, err
			}
			return p.ChatCompletionStream(c, untukKandidat(&tReq, cand))
		})

	j.tambahPercobaan(out.Attempts, out.Candidate)
	if out.Err == nil {
		pr.pelepasTahan = append(pr.pelepasTahan, pelepasTier)
		pr.model = tModel
		pr.targets = targets
		j.pasangModel(tModel)
		j.pasangKebijakan(pr.principal, targets)
		return out, nil
	}
	pelepasTier()
	return out, nil
}
