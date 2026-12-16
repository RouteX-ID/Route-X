package gateway

import (
	"context"
	"net/http"
	"slices"
	"strings"

	"github.com/NexGen-X/Route-X/internal/apikey"
	"github.com/NexGen-X/Route-X/internal/contentfilter"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/router"
)

// Embeddings melayani POST /v1/embeddings.
//
// Alurnya sama dengan completion non-streaming, dengan satu perbedaan yang bukan kosmetik:
// permintaan embedding menuntut kemampuan `embeddings`, dan model chat tidak punya itu.
// Tanpa syarat itu, permintaan embedding akan dirutekan ke model chat mana pun yang cocok
// dan gagal di upstream dengan pesan yang tidak menjelaskan apa pun.
func (h *Handlers) Embeddings(w http.ResponseWriter, r *http.Request) {
	h.pasangMemoBatas(r)
	j, w := h.mulaiJejak(w, r)
	var prTahan *persiapan // W-4, lihat ChatCompletions
	defer func() { prTahan.lepasTahan() }()
	defer j.selesai(r.Context())

	// Penolakan pra-upstream mengembalikan kuota Limit() (audit3 V-AB-17).
	jaga := h.jagaKuotaPraUpstream(r)
	defer jaga.tutup()

	body, ok := h.bacaBody(w, r)
	if !ok {
		return
	}

	req, err := DecodeEmbeddingsRequest(body)
	if err != nil {
		httpx.BadRequest(w, r, httpx.CodeInvalidRequest, err.Error())
		return
	}
	j.pasangBadan(body)
	j.pasangDiminta(req.Model)

	// Penyaring konten atas masukan embedding. Sama seperti jalur chat, dijalankan sebelum
	// resolusi model supaya permintaan yang jelas ditolak tidak menyentuh database.
	// Masukan berbentuk token tidak menghasilkan teks apa pun di sini — ia ditandai
	// TakTerperiksa supaya aturan pola pemblokir menolaknya fail-closed di mesin
	// penyaring (B-252), bukan lolos hanya karena Text-nya kosong.
	if rj := h.guard.SaringPermintaan(r.Context(), contentfilter.Subject{
		Text:          strings.Join(req.Input, "\n"),
		Bytes:         int64(len(body)),
		TakTerperiksa: len(req.TokenInput) > 0,
	}); rj != nil {
		rj.Tulis(w, r)
		return
	}

	model, ok := h.selesaikanModel(w, r, req.Model)
	if !ok {
		return
	}
	j.pasangModel(model)

	p, _ := apikey.PrincipalFrom(r.Context())
	if !h.izinModel(w, r, p, model) {
		return
	}

	// Model yang capabilities-nya tidak menyatakan embeddings ditolak di
	// sini, dari data modelnya sendiri (audit3 V-GW-43): tanpa pemeriksaan
	// ini permintaan diteruskan ke provider chat dan kegagalan upstream
	// (404 model tidak tersedia) bocor ke klien sebagai jawaban gateway,
	// padahal sebabnya diketahui pasti sebelum upstream disentuh.
	if !slices.Contains(model.Capabilities, upstream.CapEmbeddings) {
		httpx.WriteError(w, r, http.StatusBadRequest, httpx.ErrTypeInvalidRequest, "embeddings_not_supported",
			"model "+kutip(model.ModelID)+" tidak melayani embeddings")
		return
	}

	clientIP, _ := httpx.ClientIPFrom(r.Context())
	targets := TargetsFor(p, model.ID, clientIP)
	j.pasangKebijakan(p, targets)
	// Embeddings tanpa reservasi (estimasi 0): taksiran token chat tidak
	// berlaku untuk masukan embedding, dan pemeriksaan biasa tetap berjalan.
	lolos, pelepasUtama := h.kebijakan(w, r, p, model, targets, 0)
	if !lolos {
		return
	}
	pr := &persiapan{pelepasTahan: []func(){pelepasUtama}, providerDitahan: map[string]bool{}}
	prTahan = pr

	rreq := router.Request{
		ModelID:      model.ID,
		ModelName:    req.Model,
		APIKeyID:     p.ID(),
		OwnerUserID:  p.OwnerUserID(),
		Capabilities: []string{upstream.CapEmbeddings},
	}
	cands, diagKand, ok := h.kandidat(w, r, rreq, p, 0, &pr.pelepasTahan, pr.providerDitahan)
	if !ok {
		return
	}

	keputusan := h.engine.Route(r.Context(), rreq, cands)
	j.pasangKeputusan(keputusan, false)
	// BE-08 (issue #49): resep combo terstruktur kini dihormati juga di
	// embeddings — sebelumnya rencana langsung memakai kandidat model
	// yang diminta dan anggota resep tidak pernah mengembang (fallback
	// tag [combo:...] di bawah secara eksplisit mengecualikan aturan
	// Combo()). Bentuknya meniru cabang combo siapkanChatParsed:
	// kandidat gabungan + nama kanonik per kandidat untuk kunci
	// pemutus arus (B-181). Gagal menghasilkan gabungan jatuh ke
	// perilaku lama di bawah.
	var planCombo *Plan
	if keputusan.Rule.Combo() {
		tempPr := &persiapan{model: model, decision: keputusan, principal: p, pelepasTahan: pr.pelepasTahan, providerDitahan: pr.providerDitahan}
		if gabungan, namaModel, ok := h.kandidatCombo(r.Context(), tempPr, rreq, 0); ok {
			pl := PlanFromRule(keputusan.Rule, model.ModelID, gabungan)
			pl.ModelNames = namaModel
			planCombo = &pl
		}
		pr.pelepasTahan = tempPr.pelepasTahan
	}
	if len(keputusan.Candidates) == 0 && planCombo == nil {
		// Penolakan yang sama seperti jalur chat (audit3 V-GW-43): sebab
		// dibedakan — 403 bila key dilarang ke semua provider, 503 bila
		// memang tidak ada pemetaan, 400 bila aturan menyaring semuanya —
		// bukan satu 503 untuk segala keadaan.
		h.tolakTanpaKandidat(w, r, rreq, model, cands, diagKand)
		return
	}
	var plan Plan
	if planCombo != nil {
		plan = *planCombo
	} else {
		plan = PlanFromRule(keputusan.Rule, model.ModelID, keputusan.Candidates)
	}

	// Persiapan lolos: eksekusi upstream akan dicoba, kuota sah terbakar.
	jaga.lolos()
	out := Execute(h.guard.DenganMemoBatas(r.Context()), h.exec, plan,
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

	j.pasangPercobaan(out.Attempts, out.Candidate)

	// Cascade combo fallback jalur lama (B-251): permukaan lain sudah
	// lama memberlakukan lapis ini — aturan combo warisan yang cocok
	// untuk model embeddings berhak atas model kedua yang sama ketika
	// eksekusi utama gagal. Sebelumnya handler ini satu-satunya yang
	// langsung menyerah; tidak ada bukti ketiadaan itu keputusan sadar
	// (aturan combo generik per model, dan B-183 mengesahkan kombinasi
	// pipeline murni-embeddings), jadi perlakuannya diselaraskan.
	if out.Err != nil && !keputusan.Rule.Combo() {
		if pipeline := ekstrakComboPipeline(keputusan.Rule); len(pipeline) > 0 {
			for _, tier := range pipeline {
				tOut, tTargets, rj := h.cobaTierFallbackEmbeddings(r.Context(), tier, p, model, keputusan.Rule, req, j)
				switch {
				case rj != nil:
					rj.Tulis(w, r)
					return
				case tOut != nil:
					out = tOut
					if tOut.Err == nil && tTargets != nil {
						targets = tTargets
					}
				}
				if out.Err == nil {
					break
				}
			}
		}
	}

	if out.Err != nil {
		j.pasangKegagalanUpstream(out.Err)
		tulisKegagalan(w, r, out.Err)
		return
	}
	// Lantai pemakaian embeddings (B-174): usage kosong dari upstream
	// ditaksir dari masukan, bukan dicatat nol.
	pemakaian, sumber := lantaiPemakaianEmbeddings(req, out.Value.Usage)
	j.pasangPemakaian(pemakaian, sumber)
	h.guard.CatatToken(r.Context(), p, targets, int64(pemakaian.TotalTokens))
	h.guard.CatatTokenKolomProvider(r.Context(), out.Candidate, int64(pemakaian.TotalTokens))
	if len(out.Value.Raw) == 0 {
		h.logger.ErrorContext(r.Context(), "adapter embedding mengembalikan respons tanpa body mentah",
			"provider", namaProvider(out.Candidate))
		httpx.InternalError(w, r)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	if _, err := w.Write(out.Value.Raw); err != nil {
		h.logger.DebugContext(r.Context(), "penulisan respons embedding gagal", "error", err)
		// B-459: pengiriman gagal tidak tercatat sukses.
		j.tandaiGagalTulis()
	}
}
