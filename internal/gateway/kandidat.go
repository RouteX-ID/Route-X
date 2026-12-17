package gateway

import (
	"context"
	"net/http"
	"slices"

	"github.com/NexGen-X/Route-X/internal/apikey"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/router"
)

// diagnosaKandidat merangkum MENGAPA daftar kandidat bisa kosong, supaya
// penolakan tanpa kandidat menyebut sebab yang sebenarnya (B-111/B-120).
// Setiap sebab punya tindak lanjut yang berbeda bagi operator, dan pesan
// generik "tidak ada provider yang dikonfigurasi" mengklaim kekosongan
// konfigurasi juga pada keadaan yang sebenarnya sementara.
type diagnosaKandidat struct {
	// dilarangKey: model PUNYA pemetaan provider, tetapi semuanya gugur
	// KHUSUS karena pembatasan provider pada API key (bukan penyaring
	// kebijakan/anggaran). Keadaan itu milik klien — 403 — dan
	// menyamakannya dengan "tidak ada provider yang dikonfigurasi" (503)
	// mengirim operator maupun pemegang key mencari konfigurasi yang
	// sebenarnya tidak rusak (audit3 V-GW-42).
	dilarangKey bool
	// semuaTakSehat: query kandidat biasa kosong, tetapi query yang sama
	// dengan IncludeUnhealthy menghasilkan kandidat — artinya pemetaan
	// provider ADA dan aktif, hanya saja seluruh providernya sedang
	// disisihkan cuplikan kesehatan terakhir (snapshot 'unhealthy' yang
	// segar). Inilah keadaan cooldown sesudah kegagalan beruntun termasuk
	// kegagalan autentikasi (B-120): sementara dan pulih sendiri, bukan
	// konfigurasi kosong.
	semuaTakSehat bool
	// semuaNonaktif: query kandidat biasa kosong DAN query dengan
	// IncludeUnhealthy juga kosong, tetapi query dengan IncludeDisabled
	// menghasilkan kandidat — artinya pemetaan provider ADA, hanya saja
	// setiap provider/pemetaannya dinonaktifkan operator (B-143).
	// Providernya terkonfigurasi penuh; yang dibutuhkan operator adalah
	// mengaktifkannya kembali, bukan memeriksa konfigurasi yang
	// diklaim "tidak ada" oleh kode lama no_provider_for_model.
	semuaNonaktif bool
}

// kandidat mengambil kandidat rute lalu menyaringnya menurut pembatasan provider pada key.
//
// Penyaringan provider berbiaya satu query per provider YANG BERBEDA, dan hasilnya
// diingat selama permintaan ini. Pada key tanpa pembatasan — keadaan paling umum — query
// itu dijawab satu `not exists` dan tidak menyentuh baris mana pun. Bentuk yang lebih baik
// adalah satu query untuk seluruh himpunan, dan itu tempat yang tepat untuk dioptimalkan
// ketika API admin Fase 11 membuat pembatasan ini benar-benar banyak dipakai. Yang tidak
// dilakukan adalah melewatkan pemeriksaannya: key yang dibatasi ke satu provider tidak
// boleh dirutekan ke provider lain hanya karena pemeriksaannya mahal.
// estimasi adalah estimasi biaya permintaan ini (yang sama dengan
// reservasi utama, tidak dihitung ulang): tiap provider unik yang
// lolos saring anggaran menahan estimasi itu pada cakupan providernya
// dan pelepasnya ditampung ke *tampungPelepas (B-1888 L-01). Catatan
// sadar: tahanan terpasang pada semua provider layak selama
// permintaan berjalan — konservatif, searah rancangan reservasi —
// dan dilepas di akhir permintaan.
func (h *Handlers) kandidat(w http.ResponseWriter, r *http.Request, rreq router.Request, p *apikey.Principal, estimasi upstream.USD, tampungPelepas *[]func(), providerDitahan map[string]bool) (terpilih []*upstream.RouteCandidate, diag diagnosaKandidat, ok bool) {
	cands, err := h.candidates.RouteCandidates(r.Context(), upstream.RouteQuery{
		ModelID:     rreq.ModelID,
		OwnerUserID: rreq.OwnerUserID,
	})
	if err != nil {
		h.logger.ErrorContext(r.Context(), "pengambilan kandidat rute gagal",
			"model", rreq.ModelName, "error", err)
		httpx.InternalError(w, r)
		return nil, diag, false
	}

	// Diagnosa kesehatan hanya berjalan pada jalur kosong — jalur panas
	// yang menghasilkan kandidat tidak membayar query kedua. Kegagalan
	// querynya tidak menggagalkan permintaan: diagnosanya hanya hilang,
	// dan penolakan jatuh ke sebab generik seperti sebelumnya.
	if len(cands) == 0 {
		diagCands, derr := h.candidates.RouteCandidates(r.Context(), upstream.RouteQuery{
			ModelID:          rreq.ModelID,
			OwnerUserID:      rreq.OwnerUserID,
			IncludeUnhealthy: true,
		})
		if derr != nil {
			h.logger.DebugContext(r.Context(), "diagnosa kandidat tak sehat gagal",
				"model", rreq.ModelName, "error", derr)
		} else if len(diagCands) > 0 {
			diag.semuaTakSehat = true
		}

		// Diagnosa nonaktif (B-143) hanya berjalan bila diagnosa
		// kesehatan tidak menemukan apa pun: bila pemetaan AKTIF ada
		// tetapi tak sehat, provider_unhealthy adalah sebab yang benar
		// (dan sudah teruji live) — keadaan nonaktif tidak boleh
		// menutupinya. Query IncludeDisabled di sini murni diagnosa;
		// kandidatnya tidak pernah dipakai melayani request.
		if !diag.semuaTakSehat {
			diagNonaktif, derr2 := h.candidates.RouteCandidates(r.Context(), upstream.RouteQuery{
				ModelID:          rreq.ModelID,
				OwnerUserID:      rreq.OwnerUserID,
				IncludeUnhealthy: true,
				IncludeDisabled:  true,
			})
			if derr2 != nil {
				h.logger.DebugContext(r.Context(), "diagnosa kandidat nonaktif gagal",
					"model", rreq.ModelName, "error", derr2)
			} else if len(diagNonaktif) > 0 {
				diag.semuaNonaktif = true
			}
		}
	}

	periksaKey := h.restrict != nil && p.ID() != ""

	diingat := make(map[string]bool, len(cands))
	// sebabGugur mengingat MENGAPA satu provider gugur: "key" bila ia lolos
	// penyaring kebijakan/anggaran tetapi ditolak pembatasan key, "lain"
	// untuk sisanya. Tanpa beda ini dilarangKey tidak bisa ditentukan.
	sebabGugur := make(map[string]string, len(cands))
	var gugurKey, gugurLain int
	out := make([]*upstream.RouteCandidate, 0, len(cands))
	for _, c := range cands {
		boleh, ada := diingat[c.ProviderID]
		if !ada {
			// Pembatasan provider dari penyaring konten MENYARING kandidat, tidak menolak
			// permintaan: selama masih ada kandidat lain, permintaan tetap dilayani lewat
			// kandidat itu. Kalau semuanya tersaring, tolakNyaTanpaKandidat yang menjelaskan
			// sebabnya — jauh lebih bisa ditindaklanjuti daripada 502 dari provider yang
			// sengaja tidak pernah dihubungi.
			// Anggaran cakupan provider yang habis menyaring dengan cara yang sama
			// (audit3 V-AB-04): ia tidak bisa diperiksa sebelum provider dipilih.
			var pelepasProvider func()
			boleh = !h.guard.ProviderDilarang(r.Context(), c.ProviderID)
			if boleh {
				habis, lepas := h.guard.ProviderAnggaranHabis(r.Context(), c.ProviderID, estimasi)
				boleh, pelepasProvider = !habis, lepas
			}
			if !boleh {
				sebabGugur[c.ProviderID] = "lain"
			}
			if boleh && periksaKey {
				var err error
				boleh, err = h.restrict.AllowsProvider(r.Context(), p.ID(), c.ProviderID)
				if err != nil {
					if pelepasProvider != nil {
						pelepasProvider()
					}
					h.logger.ErrorContext(r.Context(), "pemeriksaan pembatasan provider gagal",
						"api_key", p.Masked(), "error", err)
					httpx.InternalError(w, r)
					return nil, diag, false
				}
				if !boleh {
					sebabGugur[c.ProviderID] = "key"
				}
			}
			if boleh {
				if pelepasProvider != nil && tampungPelepas != nil {
					*tampungPelepas = append(*tampungPelepas, pelepasProvider)
					if estimasi > 0 && providerDitahan != nil {
						providerDitahan[c.ProviderID] = true
					}
				}
			} else if pelepasProvider != nil {
				// Provider tersisih sesudah tahanannya terpasang
				// (pembatasan key): lepas di tempat.
				pelepasProvider()
			}
			diingat[c.ProviderID] = boleh
		}
		if boleh {
			out = append(out, c)
		} else if sebabGugur[c.ProviderID] == "key" {
			gugurKey++
		} else {
			gugurLain++
		}
	}
	diag.dilarangKey = len(cands) > 0 && len(out) == 0 && gugurKey > 0 && gugurLain == 0
	return out, diag, true
}

// kandidatCombo mengumpulkan kandidat dari seluruh model dalam resep combo pipeline,
// lalu mengurutkannya menurut strategi resep.
//
// Berbeda dengan kandidat() karena resep combo sengaja mencampur provider dari beberapa
// model menjadi SATU daftar failover. Urutan antar model ditentukan oleh resep
// (pipeline.strategy), bukan oleh rule.strategy — kandidat dari model kedua boleh lebih
// dulu daripada kandidat dari model pertama bila resepnya meminta lowest_latency — dan
// anggaran total (Plan.Budget) yang membaginya, bukan cascade per model.
//
// ok false berarti resep tidak menghasilkan satu pun kandidat yang bisa dipakai. Itu
// bukan kegagalan yang menolak permintaan: pemanggil menjatuhkannya ke daftar kandidat
// model yang diminta, yang mungkin masih bisa melayani.
//
// namaModel memetakan models.id (UUID) tiap anggota resep ke nama
// kanoniknya, untuk kunci pemutus arus per kandidat (B-181).
// estimasi sama seperti kandidat(): provider unik yang lolos menahan
// estimasi pada cakupan providernya, pelepasnya masuk
// pr.pelepasTahan (B-1888).
func (h *Handlers) kandidatCombo(ctx context.Context, pr *persiapan, rreq router.Request, estimasi upstream.USD) ([]*upstream.RouteCandidate, map[string]string, bool) {
	p := pr.principal
	var ownerUserID string
	if p != nil {
		ownerUserID = p.OwnerUserID()
	}

	pernah := make(map[string]bool)
	providerDitahan := pr.providerDitahan
	if providerDitahan == nil {
		providerDitahan = make(map[string]bool)
		pr.providerDitahan = providerDitahan
	}
	namaModelPerID := make(map[string]string)
	var gabungan []*upstream.RouteCandidate
	// dilewati mengumpulkan anggota resep yang tidak dapat dipakai pada
	// permintaan ini (B-179), untuk sinyal degradasi di akhir fungsi.
	var dilewati []string
	for _, namaModel := range pr.decision.Rule.Pipeline.Models {
		// Tiap model di resep adalah model kanonik yang harus diresolve dan diperiksa
		// kewenangannya sendiri. Melewati pemeriksaan ini akan mengizinkan API key yang
		// dibatasi ke satu model memakai model lain dalam resep — pelanggaran kewenangan
		// yang dibungkam oleh daftar kandidat gabungan.
		m, err := h.models.Resolve(ctx, namaModel)
		if err != nil || m == nil {
			h.logger.WarnContext(ctx, "model combo tidak bisa diselesaikan, model dilewati",
				"model", namaModel, "error", err)
			dilewati = append(dilewati, namaModel)
			continue
		}
		if !m.Enabled {
			h.logger.WarnContext(ctx, "model combo dimatikan, model dilewati",
				"model", namaModel)
			dilewati = append(dilewati, namaModel)
			continue
		}
		// BE-08 lanjutan (temuan Codex pada PR #51): anggota resep
		// untuk permukaan embeddings wajib memiliki CapEmbeddings.
		// Jalur fallback tier lama melewatkan model tanpa kemampuan
		// itu secara eksplisit (cobaTierFallbackEmbeddings), tetapi
		// pengembangan combo terstruktur tidak — model non-embeddings
		// yang terurut lebih dulu membakar jatah percobaan resep dan
		// bisa menggagalkan permintaan sebelum anggota sah dicoba.
		if perluEmbeddings(rreq) && !slices.Contains(m.Capabilities, upstream.CapEmbeddings) {
			h.logger.WarnContext(ctx, "model combo tanpa kemampuan embeddings, model dilewati",
				"model", namaModel)
			dilewati = append(dilewati, namaModel)
			continue
		}
		if h.restrict != nil && p.ID() != "" {
			boleh, err := h.restrict.AllowsModel(ctx, p.ID(), m.ID)
			if err != nil {
				// GAGAL-TERTUTUP, alasan sama dengan izinModel: ini kontrol kewenangan,
				// dan melewatkannya saat database tidak bisa dibaca berarti key yang
				// dibatasi mendapat model yang justru dilarang untuknya.
				h.logger.ErrorContext(ctx, "pemeriksaan pembatasan model combo gagal",
					"api_key", p.Masked(), "model", namaModel, "error", err)
				dilewati = append(dilewati, namaModel)
				continue
			}
			if !boleh {
				continue
			}
		}

		// BE-07 (issue #49): gerbang kebijakan per anggota. Sebelumnya
		// anggota combo hanya lolos Enabled + AllowsModel, jadi model
		// yang akan DITOLAK bila diminta langsung (tersaring konten,
		// anggaran ScopeModel-nya habis, gerbang tokennya tertutup)
		// tetap melayani lewat resep. Pemeriksaannya memakai helper
		// penyaringan kandidat tanpa efek samping penolakan
		// (ModelDilarang, AnggaranModelHabis, GerbangTokenModelHabis —
		// temuan Neon ronde 3 PR #51), masing-masing hanya terhadap
		// cakupan model anggota itu sendiri.
		// Yang TIDAK diterapkan di sini adalah PeriksaBatasModel yang
		// menaikkan penghitung: satu rencana combo dieksekusi sebagai
		// satu kesatuan dan tidak ada jalur pengembalian per anggota
		// yang tidak dicoba; atribusi pencatatan tetap ke model yang
		// diminta klien, sesuai rancangan combo. Anggota yang gagal
		// gerbang dilewati, bukan menggagalkan seluruh permintaan —
		// semantik lewatan yang sama seperti anggota nonaktif.
		// Temuan Neon ronde 3 PR #51: gerbang di sini wajib tanpa efek
		// samping penolakan permintaan. Anggota yang gagal hanya
		// dilewati sementara permintaan tetap berlanjut lewat anggota
		// lain, jadi SaringPermintaan (metrik ContentBlocked + webhook
		// content.blocked), PeriksaAnggaran (log penolakan) dan
		// GerbangToken (webhook ratelimit.exceeded) tidak boleh dipakai
		// — ketiganya diganti helper penyaringan kandidat di atas.
		// Model jangkar (m.ID == pr.model.ID) dilewati dari gerbang
		// ulang sepenuhnya: kebijakan() sudah membersihkannya dengan
		// subjek/target yang sama sebelum kandidatCombo dipanggil.
		if pr.model == nil || m.ID != pr.model.ID {
			if h.guard.ModelDilarang(ctx, m.ID) {
				h.logger.WarnContext(ctx, "model combo tersaring konten, model dilewati",
					"model", namaModel)
				dilewati = append(dilewati, namaModel)
				continue
			}
			if h.guard.AnggaranModelHabis(ctx, m.ID) {
				h.logger.WarnContext(ctx, "model combo anggarannya tidak lolos, model dilewati",
					"model", namaModel)
				continue
			}
			if h.guard.GerbangTokenModelHabis(ctx, p, m.ID) {
				h.logger.WarnContext(ctx, "model combo gerbang tokennya tertutup, model dilewati",
					"model", namaModel)
				continue
			}
		}

		cands, err := h.candidates.RouteCandidates(ctx, upstream.RouteQuery{
			ModelID:     m.ID,
			OwnerUserID: ownerUserID,
		})
		if err != nil {
			h.logger.WarnContext(ctx, "kandidat model combo tidak bisa diambil, model dilewati",
				"model", namaModel, "error", err)
			dilewati = append(dilewati, namaModel)
			continue
		}

		for _, c := range cands {
			// Dua model dalam satu resep bisa dilayani pemetaan provider+model yang sama.
			// Tanpa dedup, pemetaan itu muncul dua kali dan provider bersangkutan
			// menanggung beban ganda dari satu permintaan klien.
			if pernah[c.ProviderModelID] {
				continue
			}
			if h.guard.ProviderDilarang(ctx, c.ProviderID) {
				continue
			}
			// Provider yang sama melayani beberapa anggota resep hanya
			// ditahan sekali (B-1888): pemeriksaan berikutnya untuk
			// provider itu memakai estimasi 0 (CheckTarget, yang ikut
			// menghitung tahanan yang baru terpasang).
			// Sudah ditahan untuk permintaan ini = sudah lolos saring;
			// memeriksa ulang akan membaca tahanannya sendiri sebagai
			// sisa habis.
			var pelepasProvider func()
			if !providerDitahan[c.ProviderID] {
				habis, lepas := h.guard.ProviderAnggaranHabis(ctx, c.ProviderID, estimasi)
				if habis {
					continue
				}
				pelepasProvider = lepas
			}
			if h.restrict != nil && p.ID() != "" {
				boleh, err := h.restrict.AllowsProvider(ctx, p.ID(), c.ProviderID)
				if err != nil {
					if pelepasProvider != nil {
						pelepasProvider()
					}
					h.logger.ErrorContext(ctx, "pemeriksaan pembatasan provider combo gagal",
						"api_key", p.Masked(), "provider", c.ProviderID, "error", err)
					continue
				}
				if !boleh {
					if pelepasProvider != nil {
						pelepasProvider()
					}
					continue
				}
			}
			if !providerDitahan[c.ProviderID] {
				providerDitahan[c.ProviderID] = true
				pr.pelepasTahan = append(pr.pelepasTahan, pelepasProvider)
			}
			pernah[c.ProviderModelID] = true
			// Nama kanonik anggota ini untuk kunci pemutus arus per
			// kandidat (B-181); kandidatnya membawa UUID di ModelID.
			namaModelPerID[m.ID] = m.ModelID
			gabungan = append(gabungan, c)
		}
	}

	// B-179: anggota yang dilewati menyusutkan resep dari yang operator
	// simpan. Dulu setiap lewatan hanya tercatat Warn dan gabungan kosong
	// jatuh senyap ke kandidat model jangkar; kini degradasinya dinyatakan
	// sebagai Error yang menyebut anggotanya — keadaan yang harus
	// diperbaiki operator (anggota dikenalkan lagi, dinyalakan, atau
	// dikeluarkan dari resep), bukan bunyi latar. Lewatan karena
	// pembatasan API key per permintaan SENGAJA tidak dihitung: itu
	// kewenangan pemanggil, bukan degradasi resep.
	if len(dilewati) > 0 {
		h.logger.ErrorContext(ctx, "resep combo terdegradasi: anggota pipeline tidak dapat dipakai dan dilewati",
			"aturan", pr.decision.Rule.ID,
			"anggota_dilewati", dilewati,
			"anggota_total", len(pr.decision.Rule.Pipeline.Models))
	}
	if len(gabungan) == 0 {
		h.logger.ErrorContext(ctx, "resep combo tidak menghasilkan kandidat; permintaan jatuh ke kandidat model yang diminta",
			"aturan", pr.decision.Rule.ID)
	}

	// Pengurutan dan penyaringan kemampuan (streaming, tools, jendela konteks) dilakukan
	// di satu tempat oleh Selector, sama seperti jalur satu model. Kandidat yang tidak
	// sanggup melayani permintaan ini harus dibuang di sini, bukan diletakkan di belakang
	// barisan failover: menunda kegagalan hanya membakar kuota.
	gabungan = h.engine.OrderCandidates(rreq, pr.decision.Rule.ID, pr.decision.Rule.Pipeline.Strategy, gabungan)
	return gabungan, namaModelPerID, len(gabungan) > 0
}

// Pesan tunggal "tidak ada provider" adalah jawaban yang tidak bisa ditindaklanjuti
// siapa pun: operator tidak tahu apakah harus menambah provider, menyalakan streaming pada
// pemetaan model, atau melonggarkan pembatasan API key. Sebab-sebab yang mungkin dibedakan
// di sini karena tindak lanjutnya berbeda, dan hanya kode ini yang tahu bedanya.
func (h *Handlers) tolakTanpaKandidat(
	w http.ResponseWriter, r *http.Request,
	rreq router.Request, model *upstream.Model, sebelumDisaring []*upstream.RouteCandidate,
	diag diagnosaKandidat,
) {
	nama := kutip(model.ModelID)

	// Model punya pemetaan provider, tetapi API key ini dilarang memakai
	// semuanya. Itu penolakan kewenangan milik klien (403), bukan kekosongan
	// konfigurasi: menjawabnya 503 "tidak ada provider yang dikonfigurasi"
	// mengklaim hal yang salah tentang instalasi ini (audit3 V-GW-42).
	if diag.dilarangKey {
		httpx.WriteError(w, r, http.StatusForbidden, httpx.ErrTypePermission, "provider_not_allowed",
			"API key ini tidak diizinkan memakai provider mana pun untuk model "+nama)
		return
	}

	// Pemetaan provider ADA dan aktif, tetapi seluruh providernya sedang
	// disisihkan cuplikan kesehatan (B-120). Keadaannya sementara —
	// cooldown sesudah kegagalan beruntun, termasuk kegagalan autentikasi
	// yang membuat probe kesehatan ikut gagal — dan pulih sendiri pada
	// pemeriksaan kesehatan berikutnya. Menjawabnya no_provider_for_model
	// mengklaim konfigurasi kosong dan mengarahkan diagnosis operator ke
	// tempat yang salah.
	if diag.semuaTakSehat && len(sebelumDisaring) == 0 {
		h.logger.WarnContext(r.Context(), "semua provider model sedang ditandai tidak sehat",
			"model", model.ModelID)
		httpx.WriteError(w, r, http.StatusServiceUnavailable, httpx.ErrTypeAPI, "provider_unhealthy",
			"semua provider untuk model "+nama+" sedang ditandai tidak sehat dan disisihkan sementara; "+
				"coba lagi sesudah pemeriksaan kesehatan berikutnya")
		return
	}

	// Pemetaan provider ADA dan terkonfigurasi, tetapi semua provider /
	// pemetaannya dinonaktifkan operator (B-143). Menjawabnya
	// no_provider_for_model mengklaim konfigurasi kosong dan menyuruh
	// operator memeriksa pemetaan yang sebenarnya ada dan benar;
	// sebab sebenarnya adalah penonaktifan, dan obatnya mengaktifkan
	// kembali salah satu provider pemetaan itu.
	if diag.semuaNonaktif && len(sebelumDisaring) == 0 {
		h.logger.WarnContext(r.Context(), "semua provider model dinonaktifkan",
			"model", model.ModelID)
		httpx.WriteError(w, r, http.StatusServiceUnavailable, httpx.ErrTypeAPI, "provider_disabled",
			"semua provider untuk model "+nama+" dinonaktifkan; "+
				"pemetaan provider ada tetapi tidak ada yang aktif — aktifkan kembali salah satu providernya")
		return
	}

	// Tidak ada pemetaan provider sama sekali.
	if len(sebelumDisaring) == 0 {
		h.logger.WarnContext(r.Context(), "tidak ada pemetaan provider untuk model yang aktif",
			"model", model.ModelID, "api_key_dibatasi", h.restrict != nil)
		httpx.WriteError(w, r, http.StatusServiceUnavailable, httpx.ErrTypeAPI, "no_provider_for_model",
			"tidak ada provider yang dikonfigurasi untuk model "+nama)
		return
	}

	// Ada kandidat, tetapi semuanya tersaring syarat kemampuan. Sebabnya bisa disebutkan
	// dengan tepat, dan itu satu-satunya bentuk pesan yang membuat operator bisa
	// memperbaikinya tanpa menebak.
	switch {
	case perluEmbeddings(rreq):
		// Keputusan kosong untuk permintaan embeddings padahal kandidat ada:
		// aturan routing membatasi provider untuk permintaan berkemampuan
		// ini. (Model yang sama sekali bukan model embeddings sudah ditolak
		// lebih dulu di handler Embeddings dari capabilities modelnya.)
		// Keadaan permintaan/konfigurasi yang pantas 400, bukan diratakan
		// menjadi 503 seperti model yatim (audit3 V-GW-43).
		httpx.WriteError(w, r, http.StatusBadRequest, httpx.ErrTypeInvalidRequest, "embeddings_not_supported",
			"tidak ada provider yang bisa melayani embeddings untuk model "+nama)
	case rreq.Streaming && tidakAdaYangMendukung(sebelumDisaring, func(c *upstream.RouteCandidate) bool { return c.SupportsStreaming }):
		httpx.WriteError(w, r, http.StatusBadRequest, httpx.ErrTypeInvalidRequest, "streaming_not_supported",
			"tidak ada provider untuk model "+nama+" yang mendukung streaming; kirim ulang dengan \"stream\": false")
	case butuhTools(rreq) && tidakAdaYangMendukung(sebelumDisaring, func(c *upstream.RouteCandidate) bool { return c.SupportsTools }):
		httpx.WriteError(w, r, http.StatusBadRequest, httpx.ErrTypeInvalidRequest, "tools_not_supported",
			"tidak ada provider untuk model "+nama+" yang mendukung pemanggilan tool")
	case butuhKemampuan(rreq, upstream.CapVision) && tidakAdaYangMendukung(sebelumDisaring, func(c *upstream.RouteCandidate) bool {
		return c.SupportsVision == nil || *c.SupportsVision
	}):
		httpx.WriteError(w, r, http.StatusBadRequest, httpx.ErrTypeInvalidRequest, "vision_not_supported",
			"tidak ada pemetaan provider untuk model "+nama+" yang mendukung gambar")
	case butuhKemampuan(rreq, upstream.CapReasoning) && tidakAdaYangMendukung(sebelumDisaring, func(c *upstream.RouteCandidate) bool {
		return c.SupportsReasoning == nil || *c.SupportsReasoning
	}):
		httpx.WriteError(w, r, http.StatusBadRequest, httpx.ErrTypeInvalidRequest, "reasoning_not_supported",
			"tidak ada pemetaan provider untuk model "+nama+" yang mendukung penalaran")
	case semuaKandidatKekecilanUntukPermintaan(sebelumDisaring, rreq.Tokens):
		// Jendela konteks hanya boleh diklaim bila BUKTINYA ada: setiap
		// kandidat menyatakan jendela yang lebih kecil daripada kebutuhan
		// permintaan ini (semantik muatKonteks di router: masukan +
		// keluaran). Versi lama menjadikan cabang ini bawaan bagi SEMUA
		// sisa keadaan, sehingga kandidat yang tersisih kesehatan/aturan
		// ikut terjawab context_length_exceeded dan operator mengejar
		// diagnosis prompt-terlalu-panjang yang salah (B-111).
		httpx.WriteError(w, r, http.StatusBadRequest, httpx.ErrTypeInvalidRequest, "context_length_exceeded",
			"permintaan melebihi jendela konteks setiap provider yang melayani model "+nama)
	default:
		// Sisa keadaan: kandidat ada tetapi tersisih aturan rute
		// (rule.Providers membatasi ke provider lain) atau penyaring
		// sementara lain di mesin rute. Itu keadaan ketersediaan 503,
		// bukan kesalahan bentuk permintaan klien.
		h.logger.WarnContext(r.Context(), "semua kandidat model tersisih aturan rute",
			"model", model.ModelID, "kandidat", len(sebelumDisaring))
		httpx.WriteError(w, r, http.StatusServiceUnavailable, httpx.ErrTypeAPI, "no_available_provider",
			"tidak ada kandidat yang tersedia untuk model "+nama+" saat ini; "+
				"semua kandidat tersisih oleh aturan rute atau keadaan sementara — periksa aturan routing model ini")
	}
}

// semuaKandidatKekecilanUntukPermintaan melaporkan apakah SETIAP kandidat
// menyatakan jendela konteks yang lebih kecil daripada kebutuhan
// permintaan ini (masukan + keluaran, semantik yang sama dengan
// muatKonteks di paket router). Kandidat tanpa jendela terdeklarasi
// dihitung sanggup — sama seperti penyaringnya — jadi satu kandidat
// seperti itu cukup menggugurkan klaim konteks.
func semuaKandidatKekecilanUntukPermintaan(cands []*upstream.RouteCandidate, tokens router.TokenEstimate) bool {
	if len(cands) == 0 || tokens.InputTokens+tokens.OutputTokens <= 0 {
		return false
	}
	for _, c := range cands {
		if c.MaxContextWindow == nil || *c.MaxContextWindow >= tokens.InputTokens+tokens.OutputTokens {
			return false
		}
	}
	return true
}

// perluEmbeddings melaporkan apakah permintaan ini menuntut kemampuan embeddings.
func perluEmbeddings(rreq router.Request) bool {
	for _, c := range rreq.Capabilities {
		if c == upstream.CapEmbeddings {
			return true
		}
	}
	return false
}

// tidakAdaYangMendukung melaporkan bahwa tidak satu pun kandidat memenuhi syarat.
func tidakAdaYangMendukung(cands []*upstream.RouteCandidate, syarat func(*upstream.RouteCandidate) bool) bool {
	for _, c := range cands {
		if syarat(c) {
			return false
		}
	}
	return true
}

// butuhKemampuan melaporkan apakah permintaan menuntut kemampuan cap.
func butuhKemampuan(rreq router.Request, cap string) bool {
	for _, c := range rreq.Capabilities {
		if c == cap {
			return true
		}
	}
	return false
}

// butuhTools melaporkan apakah permintaan ini menuntut dukungan tool.
func butuhTools(rreq router.Request) bool {
	for _, c := range rreq.Capabilities {
		if c == upstream.CapTools {
			return true
		}
	}
	return false
}

// kutip membungkus nilai dari pengguna dengan tanda kutip untuk pesan error.
//
// Nilai yang dikutip di sini HANYA nama model, yang memang berasal dari klien tetapi bukan
// data sensitif — dan tanpa mengutipnya, pesan "model  tidak dikenal" pada nama kosong
// menjadi tidak bisa dibaca. Isi pesan pengguna tidak pernah masuk ke pesan error.
func kutip(v string) string {
	const maks = 100
	if len(v) > maks {
		v = v[:maks] + "…"
	}
	return "\"" + v + "\""
}

// untukKandidat menyalin permintaan dengan nama model milik kandidat ini.
//
// Wajib menyalin, bukan mengubah di tempat: satu permintaan bisa dicoba di beberapa
// provider, dan setiap provider punya nama upstream sendiri untuk model kanonik yang sama.
// Mengubah req di tempat membuat percobaan kedua mengirim nama milik provider pertama —
// yang biasanya berakhir sebagai "model tidak ditemukan" di provider yang sebenarnya
// melayaninya, yaitu kegagalan yang tampak seperti salah konfigurasi.
func untukKandidat(req *providers.ChatRequest, c *upstream.RouteCandidate) *providers.ChatRequest {
	salinan := *req
	salinan.Model = c.UpstreamModelName
	// thinking.type "adaptive" hanya dikenal upstream Anthropic (B-096).
	// Titik ini TAHU jenis kandidatnya, jadi di sinilah pemetaannya
	// diputuskan — bukan saat decode, yang berjalan sebelum routing memilih
	// kandidat. Untuk kandidat non-Anthropic, "adaptive" (maknanya: model
	// memutuskan sendiri) distrip menjadi tanpa parameter thinking:
	// representasi paling jujurnya di upstream yang tidak punya konsep itu
	// adalah membiarkan bawaan upstream, BUKAN mengarang budget token atau
	// reasoning_effort. Kandidat Anthropic membawanya apa adanya dan
	// adapter Anthropic meneruskannya utuh. Salinan dibuat per kandidat,
	// jadi kandidat Anthropic pada percobaan failover berikutnya tetap
	// menerima nilai aslinya dari req.
	if c.Kind != providers.KindAnthropic && salinan.Thinking != nil && salinan.Thinking.Type == "adaptive" {
		salinan.Thinking = nil
	}
	return &salinan
}
