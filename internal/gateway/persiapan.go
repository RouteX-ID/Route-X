package gateway

import (
	"context"
	"net/http"

	"github.com/NexGen-X/Route-X/internal/apikey"
	"github.com/NexGen-X/Route-X/internal/contentfilter"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/router"
)

// persiapan adalah hasil seluruh langkah sebelum upstream dihubungi.
type persiapan struct {
	req      *providers.ChatRequest
	model    *upstream.Model
	decision router.Decision
	plan     Plan

	// principal dan targets dibawa dari tahap persiapan supaya pencatatan token dan
	// pemeriksaan kebijakan sesudahnya tidak perlu menyusunnya ulang — dan supaya keduanya
	// pasti memakai daftar cakupan yang SAMA dengan yang dipakai saat menggerbangi
	// permintaan ini. Daftar yang disusun dua kali adalah daftar yang bisa berbeda.
	principal *apikey.Principal
	targets   []policy.Target

	// pelepasTahan mengumpulkan pelepas seluruh reservasi anggaran
	// permintaan ini (reservasi utama, per provider kandidat, tier
	// fallback) — B-1888. Titik masuk memanggil lepasTahan() sesudah
	// eksekusi selesai; jalan keluar gagal di persiapan memanggilnya
	// di tempat supaya tidak ada phantom lockout.
	pelepasTahan []func()

	// providerDitahan: ProviderID yang tahanannya sudah terpasang untuk
	// permintaan ini (W-3 review Neon PR #106) — kandidatCombo tidak
	// menahan ulang provider yang sama.
	providerDitahan map[string]bool
}

// lepasTahan memanggil semua pelepas reservasi dan mengosongkan
// daftarnya; aman dipanggil ulang dan pada persiapan nil.
func (pr *persiapan) lepasTahan() {
	if pr == nil {
		return
	}
	for _, lepas := range pr.pelepasTahan {
		if lepas != nil {
			lepas()
		}
	}
	pr.pelepasTahan = nil
	pr.providerDitahan = nil
}

// siapkanChat menjalankan seluruh langkah yang harus selesai sebelum satu byte respons
// terkirim: mengurai body, menyelesaikan model, memeriksa kewenangan key, mengambil
// kandidat, dan memilih rute.
//
// Urutannya penting untuk permintaan streaming. Semua yang bisa menghasilkan status HTTP
// harus terjadi di sini, karena setelah PrepareSSE status tidak bisa diubah lagi — dan
// klien yang menerima 200 lalu peristiwa error di dalam stream jauh lebih sulit menangani
// kegagalan daripada klien yang menerima 400.
//
// ok false berarti jawaban sudah ditulis; pemanggil cukup return.
func (h *Handlers) siapkanChat(w http.ResponseWriter, r *http.Request, j *jejak) (*persiapan, bool) {
	body, ok := h.bacaBody(w, r)
	if !ok {
		return nil, false
	}

	req, err := DecodeChatRequest(body)
	if err != nil {
		// Penolakan decode tetap mencatat stream yang diminta (B-1268).
		j.pasangStream(streamDimintaDariBody(body))
		httpx.BadRequest(w, r, httpx.CodeInvalidRequest, err.Error())
		return nil, false
	}
	return h.siapkanChatParsed(w, r, req, body, j)
}

func (h *Handlers) siapkanChatParsed(w http.ResponseWriter, r *http.Request, req *providers.ChatRequest, body []byte, j *jejak) (*persiapan, bool) {
	// Body mentah untuk payload tersimpan (B-1250): titik ini adalah muara
	// semua permukaan chat (OpenAI, Anthropic, Responses) sesudah bacaBody.
	j.pasangBadan(body)
	j.pasangDiminta(req.Model)
	// Stream yang diminta dipasang SEBELUM penolakan pertama yang mungkin
	// terjadi di persiapan ini (B-1268); pasangKeputusan di ujung tetap
	// memasang nilai yang sama untuk jalur yang lolos.
	j.pasangStream(req.Stream)

	// Penyaring konten fase pertama: ukuran dan pola, keduanya bisa dijawab dari body saja.
	// Dijalankan sebelum resolusi model supaya permintaan yang jelas ditolak tidak menyentuh
	// database sama sekali.
	if rj := h.guard.SaringPermintaan(r.Context(), contentfilter.Subject{
		Text:  teksPermintaan(req),
		Bytes: int64(len(body)),
	}); rj != nil {
		rj.Tulis(w, r)
		return nil, false
	}

	model, ok := h.selesaikanModel(w, r, req.Model)
	if !ok {
		return nil, false
	}
	j.pasangModel(model)

	p, _ := apikey.PrincipalFrom(r.Context())
	if !h.izinModel(w, r, p, model) {
		return nil, false
	}

	clientIP, _ := httpx.ClientIPFrom(r.Context())
	targets := TargetsFor(p, model.ID, clientIP)
	j.pasangKebijakan(p, targets)
	estimasi := h.estimasiBiaya(r.Context(), model, req)
	lolos, pelepasUtama := h.kebijakan(w, r, p, model, targets, estimasi)
	if !lolos {
		return nil, false
	}
	// Dari titik ini setiap jalan keluar gagal WAJIB melepas seluruh
	// tahanan yang sudah terpasang (B-1888); yang sukses menyerahkannya
	// ke persiapan yang dikembalikan.
	pr := &persiapan{pelepasTahan: []func(){pelepasUtama}, providerDitahan: map[string]bool{}}

	rreq := router.Request{
		ModelID:      model.ID,
		ModelName:    req.Model,
		APIKeyID:     p.ID(),
		OwnerUserID:  p.OwnerUserID(),
		Capabilities: RequiredCapabilities(req),
		Streaming:    req.Stream,
		Tokens:       EstimateTokens(req),
	}

	cands, diagKand, ok := h.kandidat(w, r, rreq, p, estimasi, &pr.pelepasTahan, pr.providerDitahan)
	if !ok {
		pr.lepasTahan()
		return nil, false
	}

	keputusan := h.engine.Route(r.Context(), rreq, cands)
	j.pasangKeputusan(keputusan, req.Stream)

	// Combo pipeline (jalur baru): kandidat adalah GABUNGAN provider dari seluruh model
	// resep, terurut per pipeline.strategy, dieksekusi dalam satu loop dengan anggaran
	// total (Plan.Budget). Tidak ada cascade per model — seluruh model sudah berada di
	// satu daftar, dan urutannya ditentukan oleh resep, bukan oleh tier.
	//
	// targets dan model yang dipakai pencatatan tetap milik model yang DIMINTA klien:
	// pengguna memanggil satu model virtual, dan anggaran, penyaring jawaban, serta
	// penggunaan token tercatat untuk model itu — sama seperti klien OpenAI yang meminta
	// "gpt-4o" tetap ditagih sebagai "gpt-4o" meski dilayani snapshot tertentu.
	if keputusan.Rule.Combo() {
		tempPr := &persiapan{req: req, model: model, decision: keputusan, principal: p, pelepasTahan: pr.pelepasTahan, providerDitahan: pr.providerDitahan}
		if gabungan, namaModel, ok := h.kandidatCombo(r.Context(), tempPr, rreq, estimasi); ok {
			pl := PlanFromRule(keputusan.Rule, model.ModelID, gabungan)
			// Kunci pemutus arus per kandidat memakai nama kanonik
			// model yang benar-benar dicoba (B-181), bukan nama
			// model yang diminta klien untuk semua anggota.
			pl.ModelNames = namaModel
			return &persiapan{
				req: req, model: model, decision: keputusan,
				principal: p, targets: targets,
				plan: pl, pelepasTahan: tempPr.pelepasTahan,
			}, true
		}
		// Resep combo tidak menghasilkan kandidat: jatuh ke daftar kandidat model yang
		// diminta. Masih ada di keputusan.Candidates, dan kalau daftar itu juga kosong,
		// tolakTanpaKandidat di bawah yang menjelaskan sebabnya.
		pr.pelepasTahan = tempPr.pelepasTahan
	}

	// Opsi C (Smart Context Bypass):
	// Jika kandidat Tier 1 kosong ATAU ukuran prompt melebihi seluruh kandidat Tier 1,
	// dan aturan memiliki pipeline combo fallback: periksa apakah ada tier lanjutan yang sanggup melayani!
	// Jalur ini memakai tag [combo:...] di description (kompatibilitas rule produksi lama
	// yang pipeline jsonb-nya masih NULL).
	kandidatTier1Kekecilan := len(keputusan.Candidates) > 0 &&
		rreq.Tokens.InputTokens > 0 &&
		semuaKandidatKekecilan(keputusan.Candidates, rreq.Tokens.InputTokens)

	bypassDilepas := false
	if len(keputusan.Candidates) == 0 || kandidatTier1Kekecilan {
		if pipeline := ekstrakComboPipeline(keputusan.Rule); len(pipeline) > 0 {
			// W-2: lepas tahanan Tier 1 sebelum tier bypass mereservasi
			// (anti self-block/tahanan ganda); bila semua bypass gagal dan
			// eksekusi jatuh kembali ke Tier 1, tahanan diambil ulang di bawah.
			pr.lepasTahan()
			bypassDilepas = true
			tempPr := &persiapan{req: req, model: model, principal: p}
			for _, tier := range pipeline {
				tModel, tCands, tTargets, rj, ctxTier, pelepasTier := h.siapkanTierFallback(r.Context(), tier.Model, tier.ProviderIDs, tempPr, req.Stream)
				if rj == nil && tModel != nil && len(tCands) > 0 {
					if rreq.Tokens.InputTokens > 0 && semuaKandidatKekecilan(tCands, rreq.Tokens.InputTokens) {
						// Tier disiapkan (batas modelnya sudah dinaikkan
						// di siapkanTierFallback) tetapi dibuang di sini
						// (B-294): kembalikan kenaikannya, kalau tidak
						// slot model tier ini bocor walau tak pernah dicoba.
						// Refund WAJIB memakai ctxTier bertanda dari
						// siapkanTierFallback (B-391): context luar
						// tidak membawa pemegang tanda tier ini, jadi
						// refund dengannya no-op senyap.
						h.guard.KembalikanKuotaModel(ctxTier, tModel.ID)
						pelepasTier() // sejajar refund B-294 (B-1888)
						continue      // Tier ini juga kekecilan, coba tier berikutnya
					}
					h.logger.InfoContext(r.Context(), "melewati Tier 1 combo karena context window tidak mencukupi, langsung ke fallback tier",
						"tier", tier.Tier, "tier1_model", model.ModelID, "fallback_model", tModel.ModelID, "tokens", rreq.Tokens.InputTokens)
					// BE-22(a): kenaikan kuota model Tier 1 dari
					// kebijakan() dikembalikan di sini — model Tier 1
					// tidak jadi melayani, dan tanpa refund slotnya
					// bocor pada setiap bypass (pola refund B-294 yang
					// sama untuk tier yang dibuang). Context yang
					// dipakai adalah r.Context() SAAT INI, yang masih
					// membawa tanda Tier 1 dari kebijakan (B-363),
					// sebelum ditimpa ctxTier di bawah.
					h.guard.KembalikanKuotaModel(r.Context(), model.ID)
					// B-422: tanam ctxTier ke request, sejajar kebijakan()
					// yang melakukan *r = *r.WithContext(ctxModel) untuk
					// model utama. Tanpa ini tanda kuota model tier tak
					// terjangkau dari r.Context() hilir (refund menyeluruh
					// buta terhadap kenaikan tier ini).
					*r = *r.WithContext(ctxTier)
					reqCopy := *req
					reqCopy.Model = tModel.ModelID
					j.pasangModel(tModel)
					j.pasangKebijakan(p, tTargets)
					return &persiapan{
						req: &reqCopy, model: tModel, decision: keputusan,
						principal: p, targets: tTargets,
						plan:         PlanFromRule(keputusan.Rule, tModel.ModelID, tCands),
						pelepasTahan: []func(){pelepasTier},
					}, true
				}
			}
		}
	}

	if bypassDilepas && len(keputusan.Candidates) > 0 {
		// Semua bypass gagal: ambil ulang tahanan Tier 1 sebelum eksekusi.
		rjAnggaran, pelepas := h.guard.PeriksaAnggaranDenganReservasi(r.Context(), targets, estimasi)
		if rjAnggaran != nil {
			rjAnggaran.Tulis(w, r)
			return nil, false
		}
		pr.pelepasTahan = []func(){pelepas}
		pr.providerDitahan = map[string]bool{}
		// Slice BARU, bukan Candidates[:0]: j.kandidat menunjuk backing
		// array yang sama (pasangKeputusan di atas), saringan in-place
		// mengorupsinya jadi kandidat ganda fiktif di jejak routing (R-1).
		saring := make([]*upstream.RouteCandidate, 0, len(keputusan.Candidates))
		gugur := map[string]bool{}
		for _, c := range keputusan.Candidates {
			if gugur[c.ProviderID] {
				continue
			}
			if !pr.providerDitahan[c.ProviderID] {
				habis, lepas := h.guard.ProviderAnggaranHabis(r.Context(), c.ProviderID, estimasi)
				if habis {
					gugur[c.ProviderID] = true
					continue
				}
				pr.providerDitahan[c.ProviderID] = true
				pr.pelepasTahan = append(pr.pelepasTahan, lepas)
			}
			saring = append(saring, c)
		}
		keputusan.Candidates = saring
		j.pasangKeputusan(keputusan, req.Stream)
	}

	if len(keputusan.Candidates) == 0 {
		pr.lepasTahan()
		h.tolakTanpaKandidat(w, r, rreq, model, cands, diagKand)
		return nil, false
	}

	return &persiapan{
		req: req, model: model, decision: keputusan,
		principal: p, targets: targets, pelepasTahan: pr.pelepasTahan,
		// Nama model kanonik, bukan nama upstream, menjadi bagian kunci pemutus arus:
		// satu model kanonik dipetakan ke nama berbeda di setiap provider, dan kunci yang
		// memakai nama upstream tidak bisa dibaca dashboard sebagai satu kesatuan.
		plan: PlanFromRule(keputusan.Rule, model.ModelID, keputusan.Candidates),
	}, true
}

// estimasiBiaya menaksir biaya permintaan ini dari harga pemetaan TERMAHAL
// modelnya, untuk reservasi anggaran (audit3 V-AB-16).
//
// Termahal, bukan yang akan menang: provider pemenang belum diketahui pada
// titik ini, dan reservasi yang terlalu kecil membuka kembali celah
// pelampauan, sementara reservasi yang terlalu besar hanya menolak lebih
// awal di dekat pagu. Nol berarti estimasi tidak bisa disusun — penaksir
// tidak terpasang, pemetaan tidak bisa didaftar, atau belum satu pun
// pemetaan dihargai — dan pemanggil jatuh ke pemeriksaan tanpa reservasi.
func (h *Handlers) estimasiBiaya(ctx context.Context, model *upstream.Model, req *providers.ChatRequest) upstream.USD {
	if h.penaksir == nil || model == nil {
		return 0
	}
	lister, ok := h.models.(interface {
		ListProviderModels(context.Context, upstream.ProviderModelFilter) ([]*upstream.ProviderModel, error)
	})
	if !ok {
		return 0
	}
	pemetaan, err := lister.ListProviderModels(ctx, upstream.ProviderModelFilter{ModelID: model.ID})
	if err != nil {
		h.logger.DebugContext(ctx, "estimasi biaya tidak bisa disusun, anggaran tanpa reservasi",
			"model", model.ModelID, "error", err)
		return 0
	}
	est := EstimateTokens(req)
	var maks upstream.USD
	for _, pm := range pemetaan {
		if biaya, ok := h.biayaPenaksir(ctx, pm.ID, est); ok && biaya > maks {
			maks = biaya
		}
	}
	return maks
}

// penaksirSegar adalah kemampuan tambahan penaksir harga: menghitung biaya
// dari cuplikan harga TERKINI, menyegarkan cuplikan dulu bila kedaluwarsa.
// Dipenuhi *usage.Pricer (CostCurrent).
//
// Antarmuka terpisah karena kontrak router.CostSource yang lama (Cost)
// memang tanpa context dan tanpa database — router memanggilnya per
// kandidat. Tetapi estimasi reservasi anggaran yang membaca cuplikan beku
// sejak boot tidak pernah melihat harga yang dibuat/diubah sesudah server
// menyala, sehingga estimasinya nol dan reservasi tidak pernah terpasang
// (B-106). Penaksir yang tidak punya kemampuan ini tetap sah: estimasi
// jatuh ke Cost apa adanya.
type penaksirSegar interface {
	CostCurrent(ctx context.Context, providerModelID string, est router.TokenEstimate) (upstream.USD, bool)
}

// biayaPenaksir menghitung estimasi biaya satu pemetaan lewat penaksir,
// memakai jalur cuplikan terkini bila penaksir menyediakannya.
func (h *Handlers) biayaPenaksir(ctx context.Context, providerModelID string, est router.TokenEstimate) (upstream.USD, bool) {
	if segar, ok := h.penaksir.(penaksirSegar); ok {
		return segar.CostCurrent(ctx, providerModelID, est)
	}
	return h.penaksir.Cost(providerModelID, est)
}

// kebijakan menjalankan pemeriksaan yang menuntut model sudah diketahui: pembatasan model,
// batas laju cakupan model, anggaran biaya, dan gerbang anggaran token.
//
// Urutannya dari yang paling murah: pembatasan model dijawab dari memori, batas laju dan
// gerbang token satu perjalanan ke Redis, anggaran satu pembacaan dari salinan ber-TTL.
//
// estimasi adalah taksiran biaya permintaan ini untuk reservasi anggaran;
// nol berarti tanpa reservasi (pemeriksaan biasa).
//
// ok false berarti jawaban sudah ditulis.
// Nilai kembalian kedua adalah pelepas reservasi anggaran utama
// (B-1888, non-nil selalu); ok false berarti jawaban sudah ditulis
// dan pelepas sudah dipanggil di dalam bila reservasi sempat
// terpasang.
func (h *Handlers) kebijakan(
	w http.ResponseWriter, r *http.Request,
	p *apikey.Principal, model *upstream.Model, targets []policy.Target, estimasi upstream.USD,
) (bool, func()) {
	if rj := h.guard.SaringPermintaan(r.Context(), contentfilter.Subject{ModelID: model.ID}); rj != nil {
		rj.Tulis(w, r)
		return false, func() {}
	}
	// B-187: batas cakupan model dicari dengan ID internal (UUID), bukan
	// nama klien — admin menormalkan scope_id model menjadi UUID saat
	// simpan (normalisasiScopeModel), dan mesin batas mencocokkan persis.
	// Memakai ModelID (nama) membuat pencarian selalu meleset dan batas
	// REQUEST per model tidak pernah menahan apa pun di jalur utama.
	ctxModel, rj := h.guard.PeriksaBatasModel(r.Context(), model.ID, model.ModelID)
	if rj != nil {
		rj.Tulis(w, r)
		return false, func() {}
	}
	// B-254: batas model LOLOS berarti penghitung cakupan model sudah
	// naik. Bila tahap sesudah ini menolak (anggaran, gerbang token) —
	// atau persiapan sesudah kebijakan gagal — penjaga kuota membatalkan
	// kenaikan itu; tandanya SUDAH ditanam PeriksaBatasModel pada
	// context kembaliannya (B-363: satu bacaan jam untuk penilaian
	// dan jangkar) dan dipasang pada *r yang sama dengan yang
	// dipegang penjaga kuota, karena RefundRequest-nya resolver tidak
	// mengenal cakupan model.
	*r = *r.WithContext(ctxModel)
	rjAnggaran, pelepas := h.guard.PeriksaAnggaranDenganReservasi(r.Context(), targets, estimasi)
	if rjAnggaran != nil {
		rjAnggaran.Tulis(w, r)
		return false, func() {}
	}
	if rj := h.guard.GerbangToken(r.Context(), p, targets); rj != nil {
		pelepas()
		rj.Tulis(w, r)
		return false, func() {}
	}
	return true, pelepas
}

// teksURLGambar menyumbang rujukan satu bagian gambar ke teks yang diperiksa
// penyaring konten. URL jauh ikut utuh: ia teks yang dipilih peminta dan
// dibaca upstream. Data URI hanya ikut kepala deklarasinya — skema dan jenis
// media sampai koma pertama — karena sisanya adalah muatan biner base64 yang
// dinyatakan TIDAK ikut oleh teksPermintaan/teksJawaban: menyertakannya
// menjalankan setiap pola atas megabyte base64 pada tiap permintaan
// multimodal, dan urutan huruf acak di dalam data gambar yang sah bisa
// kebetulan membentuk pola lalu memblokir permintaan yang bersih (P58 K-1:
