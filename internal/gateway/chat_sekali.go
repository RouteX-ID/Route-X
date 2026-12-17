package gateway

import (
	"context"
	"net/http"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/responsecache"
)

// chatSekali melayani completion non-streaming.
func (h *Handlers) chatSekali(w http.ResponseWriter, r *http.Request, pr *persiapan, j *jejak) {
	var cacheKey string
	// generasiCache adalah cap generasi saat kunci dihitung (B-473):
	// ia diteruskan ke SetBerCap sesudah Execute, supaya jawaban dari
	// eksekusi yang disela Flush tidak tertanam kembali.
	var generasiCache int64
	if h.respCache != nil && h.respCache.IsEnabled() && layakCacheRespons(pr.req) {
		cacheKey = h.respCache.ComputeScopedKey(pr.req, cakupanCache(pr, permukaanOpenAI))
		entry, generasi, hit, err := h.respCache.GetBerCap(r.Context(), cacheKey)
		generasiCache = generasi
		if err == nil && hit && entry != nil && len(entry.Raw) > 0 {
			// HIT tetap memakan kuota token: tanpa ini prompt yang di-cache bisa
			// diulang tanpa batas melewati token limit. Biayanya tetap nol —
			// tidak ada panggilan upstream. Jalur ini MEMANG memasang pemenang
			// demi atribusi provider (audit3 V-GW-09), jadi nolnya ditegakkan
			// pencatat lewat penanda CacheHit eksplisit pada event (B-188),
			// bukan dari absennya pemenang.
			//
			// Pemakaian yang ditagih dan yang dicatat disusun sekali lewat
			// pemakaianCacheHIT (lantai taksiran untuk entri lama bertoken nol).
			pemakaian := pemakaianCacheHIT(pr.req, entry)
			// Penanda sumber TIDAK dipasang untuk HIT (Fase 45,
			// P1-a): request ini tidak menghubungi upstream dan
			// entri cache tidak menyimpan sumber angka asalnya,
			// jadi kolomnya NULL — bukan klaim upstream/lantai.
			j.pasangPemakaian(pemakaian, "")
			// BE-05 (issue #49): penanda HIT dipasang di AWAL cabang —
			// penolakan penyaring jawaban sesudah ini tidak boleh
			// mengubah HIT menjadi tertagih biaya penuh, karena tidak
			// ada panggilan upstream sama sekali pada cabang ini.
			j.tandaiCacheHit()
			// Baris requests untuk HIT tetap menyebut provider & pemetaan
			// model asal jawaban (audit3 V-GW-09); tanpa ini inspektor
			// menampilkan request tanpa provider untuk semua HIT.
			menang := kandidatCacheHIT(pr, entry)
			if menang != nil {
				j.pasangPercobaan(nil, menang)
			}
			h.guard.CatatToken(r.Context(), pr.principal, pr.targets, int64(pemakaian.TotalTokens))
			// B-327: HIT juga mencatat ke kolom TPM provider, persis
			// seperti jalur MISS (chatSekali di bawah). Sebelumnya
			// ketiga jalur HIT hanya memanggil CatatToken, jadi batas
			// rate_limit_tpm provider tidak pernah berkurang oleh
			// HIT — prompt yang ter-cache bisa diulang tanpa batas
			// melewati kolom itu sementara jendela token key tetap
			// berkurang. Kandidat yang dicatat adalah pemenang asal
			// entri, tokennya total pemakaian HIT yang sama.
			h.guard.CatatTokenKolomProvider(r.Context(), menang, int64(pemakaian.TotalTokens))
			// Kebijakan jawaban yang berlaku saat menyimpan bisa berubah sejak
			// itu; yang ditegakkan adalah kebijakan SAAT INI. Teks diambil dari
			// entri; entri lama yang belum punya teks diekstrak dari Raw-nya —
			// tanpa itu entri lama melewati penyaring sepenuhnya
			// (audit3 V-GW-06).
			teks := entry.Teks
			if teks == "" {
				teks = teksDariRawJawaban(entry.Raw)
			}
			if rj := h.guard.SaringJawaban(r.Context(), teks,
				pr.model.ID, entry.ProviderID); rj != nil {
				rj.Tulis(w, r)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("X-RouteX-Cache", "HIT")
			w.WriteHeader(http.StatusOK)
			if _, err := w.Write(entry.Raw); err != nil {
				// B-459: gagal menulis jawaban HIT tetap kegagalan
				// pengiriman, bukan sukses.
				j.tandaiGagalTulis()
			}
			return
		}
	}

	out := Execute(h.guard.DenganMemoBatas(r.Context()), h.exec, pr.plan,
		func(ctx context.Context, c *upstream.RouteCandidate) (*providers.ChatResponse, error) {
			p, err := h.siapkanAdapterKandidat(ctx, c)
			if err != nil {
				return nil, err
			}
			return p.ChatCompletion(ctx, untukKandidat(pr.req, c))
		})

	h.catatRute(r, pr, out.Attempts, out.Candidate)
	j.pasangPercobaan(out.Attempts, out.Candidate)

	// Jika Tier 1 gagal dan aturan adalah combo routing, otomatis cascade fallback ke tier-tier berikutnya
	if out.Err != nil && !pr.decision.Rule.Combo() {
		// Cascade ini memakai tag [combo:...] di description (jalur lama). Aturan combo
		// pipeline jsonb TIDAK memakainya: kandidatnya sudah mencakup seluruh model
		// resep dalam satu loop bercadangan total, sehingga cascade di sini hanya akan
		// mencoba model-model yang sudah gagal di loop itu.
		if pipeline := ekstrakComboPipeline(pr.decision.Rule); len(pipeline) > 0 {
			// W-2: Tier 1 gagal permanen — lepas tahanannya sebelum tier
			// fallback mereservasi, agar tidak self-block 402 / tahanan ganda.
			pr.lepasTahan()
			for _, tier := range pipeline {
				tOut, rj := h.cobaTierFallbackSekali(r.Context(), tier, pr, j)
				switch {
				case rj != nil:
					// Tier fallback DITOLAK kebijakan: tidak ada jawaban lain yang jujur
					// selain penolakan ini — tier sebelumnya sudah gagal.
					rj.Tulis(w, r)
					return
				case tOut != nil:
					// Tier fallback berjalan (sukses atau gagal dengan sebabnya sendiri):
					// jejak percobaan tetap diakumulasikan, dan kegagalan dicatat.
					h.catatRute(r, pr, tOut.Attempts, tOut.Candidate)
					out = tOut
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
	// Lantai pemakaian diterapkan SEBELUM apa pun mencatat token: respons tanpa
	// objek usage dari upstream tetap harus memakan kuota dan tertagih
	// (audit3 V-GW-10). Teks jawaban dihitung sekali di sini dan dipakai ulang
	// penyaring jawaban di bawah.
	teks := teksJawaban(out.Value)
	pemakaian, sumber := terapkanLantaiPemakaian(pr.req, out.Value.Usage, int64(len(teks)))
	j.pasangPemakaian(pemakaian, sumber)

	// Pemakaian token dicatat SEBELUM penyaring jawaban: permintaannya sudah dijalankan dan
	// tokennya sudah ditagihkan upstream, jadi jawaban yang kemudian ditolak penyaring pun
	// tetap harus memakan kuota. Kalau dibalik, klien bisa menghabiskan token tanpa batas
	// dengan mengirim permintaan yang jawabannya selalu tertahan penyaring.
	h.guard.CatatToken(r.Context(), pr.principal, pr.targets, int64(pemakaian.TotalTokens))
	h.guard.CatatTokenKolomProvider(r.Context(), out.Candidate, int64(pemakaian.TotalTokens))

	if rj := h.guard.SaringJawaban(r.Context(), teks,
		pr.model.ID, out.Candidate.ProviderID); rj != nil {
		rj.Tulis(w, r)
		return
	}

	// Body upstream diteruskan APA ADANYA.
	//
	// Menyusunnya ulang dari struct kanonik akan menghapus setiap field yang belum dikenal
	// gateway — dan pada API yang bertambah setiap bulan, itu berarti klien kehilangan
	// fitur baru sampai gateway ini diperbarui. Justru itu guna ChatResponse.Raw.
	//
	// Nama model di dalamnya adalah nama UPSTREAM, bukan nama yang diminta klien. Itu
	// disengaja dan sejalan dengan perilaku OpenAI sendiri, yang membalas nama snapshot
	// yang benar-benar melayani. Jejak rutenya masuk ke log di sini, dan ke tabel requests
	// di Fase 9 — bukan ke header respons, supaya tidak ada keputusan pemaparan infrastruktur
	// yang diambil diam-diam di lapisan ini.
	if len(out.Value.Raw) > 0 {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-RouteX-Cache", "MISS")
		w.WriteHeader(http.StatusOK)

		if cacheKey != "" && h.respCache != nil && h.respCache.IsEnabled() {
			// ProviderID dan teks ikut disimpan supaya jalur HIT bisa
			// menegakkan penyaring jawaban berlingkup provider dengan
			// kebijakan SAAT HIT, bukan saat menyimpan.
			//
			// B-473: penanaman membawa cap generasi dari saat kunci
			// dihitung. Bila konteks jawaban bermutasi (Flush) selama
			// Execute berjalan, SetBerCap menolak menanam jawaban ini —
			// ia lahir dari konteks yang sudah tidak berlaku.
			_, _ = h.respCache.SetBerCap(r.Context(), cacheKey, &responsecache.Entry{
				Model:      out.Candidate.UpstreamModelName,
				ProviderID: out.Candidate.ProviderID,
				Raw:        out.Value.Raw,
				Usage:      pemakaian,
				Teks:       teks,
				CachedAt:   time.Now(),
			}, generasiCache)
		}

		if _, err := w.Write(out.Value.Raw); err != nil {
			h.logger.DebugContext(r.Context(), "penulisan respons gagal, klien kemungkinan sudah menutup koneksi",
				"error", err)
			// B-459: pengiriman gagal tidak tercatat sukses.
			j.tandaiGagalTulis()
		}
		return
	}

	// Adapter yang berhasil tanpa Raw adalah pelanggaran kontrak providers.Provider, bukan
	// keadaan yang bisa dijawab dengan body kosong.
	h.logger.ErrorContext(r.Context(), "adapter mengembalikan respons tanpa body mentah",
		"provider", namaProvider(out.Candidate), "model", pr.model.ModelID)
	httpx.InternalError(w, r)
}

// siapkanAdapterKandidat adalah tahap persiapan satu kandidat sebelum
// upstream dihubungi, dengan urutan tetap untuk semua permukaan
// protokol (AR01/B-1949): batas laju kebijakan provider, kolom batas
// provider, lalu pembuatan adapter. Urutan ini menentukan kuota mana
// yang terbakar saat kandidat ditolak di tengah jalan, jadi ia hidup
// di satu tempat — bukan disalin di Chat, Messages, Responses,
// streaming, tier combo, dan embeddings. Yang tetap terpisah di tiap
// permukaan: pemanggilan ChatCompletion/ChatCompletionStream/
// Embeddings, pembentukan respons, serta context dan model khusus
// tier; fungsi ini hanya menyerahkan adapter yang siap dipakai.
func (h *Handlers) siapkanAdapterKandidat(ctx context.Context, c *upstream.RouteCandidate) (providers.Provider, error) {
	if perr := h.guard.PeriksaBatasProvider(ctx, c.ProviderID, c.ProviderName); perr != nil {
		return nil, perr
	}
	if perr := h.guard.PeriksaKolomProvider(ctx, c); perr != nil {
		return nil, perr
	}
	return h.adapter(ctx, c)
}

// adapter membuat provider untuk satu kandidat, dengan kegagalannya sudah terklasifikasi.
//
// Kegagalan penyiapan diklasifikasikan ErrKindAuth, dan itu pilihan yang sadar: kategori
// itu TIDAK boleh diulang (kredensial atau konfigurasi tidak berubah dalam hitungan
// milidetik) tetapi BOLEH dialihkan (kandidat lain punya kredensial dan konfigurasinya
// sendiri). Kedua sifat itu tepat yang dibutuhkan untuk "kandidat ini tidak bisa dipakai
// sekarang". Sebab aslinya — kredensial tidak ada, gagal didekripsi, base URL ditolak —
// hanya masuk log, karena semuanya bisa memuat nilai yang tidak boleh dilihat klien.
func (h *Handlers) adapter(ctx context.Context, c *upstream.RouteCandidate) (providers.Provider, error) {
	p, err := h.factory.Provider(ctx, c)
	if err != nil {
		h.logger.ErrorContext(ctx, "provider tidak bisa disiapkan",
			"provider", c.ProviderName, "kind", c.Kind, "error", err)
		return nil, providers.Newf(providers.ErrKindAuth, c.ProviderName,
			"provider ini tidak bisa disiapkan gateway")
	}
	return p, nil
}

// catatRute mencatat keputusan routing dan jejak percobaannya.
//
// Ini yang menjawab "kenapa permintaan ini pergi ke sana" saat operator membaca log. Fase 9
// menuliskan jejak yang sama ke requests dan request_events untuk dashboard; log tetap
// diperlukan karena ia ada bahkan ketika penulisan ke database itulah yang gagal.
func (h *Handlers) catatRute(r *http.Request, pr *persiapan, att []Attempt, menang *upstream.RouteCandidate) {
	lg := h.logger
	if len(att) <= 1 && menang != nil {
		// Jalur mulus tidak perlu menghabiskan tempat di log tingkat info.
		lg.DebugContext(r.Context(), "permintaan dirutekan",
			"model", pr.model.ModelID, "provider", namaProvider(menang), "aturan", pr.decision.Rule.String())
		return
	}
	lg.InfoContext(r.Context(), "permintaan dirutekan dengan lebih dari satu percobaan",
		"model", pr.model.ModelID,
		"aturan", pr.decision.Rule.String(),
		"kandidat", len(pr.decision.Candidates),
		"percobaan", ringkasPercobaan(att),
		"provider_menang", namaProvider(menang))
}

// ringkasPercobaan meringkas jejak percobaan menjadi satu nilai yang enak dibaca di log.
func ringkasPercobaan(att []Attempt) []string {
	out := make([]string, 0, len(att))
	for _, a := range att {
		switch {
		case a.SkipReason != "":
			out = append(out, a.ProviderName+": dilewati ("+a.SkipReason+")")
		case a.Err != nil:
			out = append(out, a.ProviderName+": "+string(a.Err.Kind))
		default:
			out = append(out, a.ProviderName+": berhasil")
		}
	}
	return out
}

// namaProvider aman dipakai pada kandidat nil.
func namaProvider(c *upstream.RouteCandidate) string {
	if c == nil {
		return ""
	}
	return c.ProviderName
}
