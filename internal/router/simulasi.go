package router

import (
	"context"
	"math"
	"slices"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

// Simulasi keputusan routing (D13): menjelaskan keputusan AWAL yang
// akan diambil mesin untuk satu masukan hipotetis, tanpa menjalankan
// inferensi dan tanpa menggeser keadaan routing live.
//
// Yang dibuktikan berkas ini dari kode mesinnya sendiri:
//   - Aturan yang cocok dan urutan kandidat awal sepenuhnya diturunkan
//     dari FirstMatch + saringan kemampuan + strategi yang sama dengan
//     jalur permintaan (Order), jadi penjelasannya bukan mesin kedua.
//   - Yang TIDAK bisa dijelaskan di sini adalah jalur yang benar-benar
//     terjadi: penyaringan kebijakan/kunci/anggaran sebelum kandidat
//     diambil, pemutus arus/egress/kuota di executor, dan failover yang
//     bergantung pada respons nyata upstream. Pemanggil (admin/UI)
//     wajib melabeli hasilnya hipotesis keputusan awal, bukan janji
//     jalur aktual.

// AlasanGugur adalah sebab satu kandidat disaring mesin sebelum
// strategi mengurutkan. Nilainya kode stabil untuk klien; teks
// penjelasannya milik lapisan tampilan (kamus dua bahasa), bukan
// mesin — mesin hanya menyatakan sebab yang terbukti dari saringannya.
type AlasanGugur string

const (
	// AlasanTidakDiizinkanAturan: aturan menyebut daftar provider dan
	// kandidat ini tidak ada di dalamnya.
	AlasanTidakDiizinkanAturan AlasanGugur = "tidak_diizinkan_aturan"
	// AlasanStreamingTidakDidukung: permintaan streaming, pemetaan
	// menyatakan tidak mendukung streaming.
	AlasanStreamingTidakDidukung AlasanGugur = "streaming_tidak_didukung"
	// AlasanToolsTidakDidukung: permintaan menuntut tools, pemetaan
	// menyatakan tidak mendukung tools.
	AlasanToolsTidakDidukung AlasanGugur = "tools_tidak_didukung"
	// AlasanVisionTidakDidukung: permintaan menuntut vision dan
	// pemetaan MENYATAKAN tidak mendukung (false eksplisit). Keadaan
	// tidak diketahui (nil) tidak pernah gugur karena alasan ini.
	AlasanVisionTidakDidukung AlasanGugur = "vision_tidak_didukung"
	// AlasanReasoningTidakDidukung: sama seperti vision, untuk
	// reasoning.
	AlasanReasoningTidakDidukung AlasanGugur = "reasoning_tidak_didukung"
	// AlasanKonteksTidakMuat: jendela konteks yang dideklarasikan
	// lebih kecil daripada perkiraan token masuk+keluar.
	AlasanKonteksTidakMuat AlasanGugur = "konteks_tidak_muat"
)

// KandidatSimulasi adalah satu kandidat beserta nasibnya dalam
// simulasi: lolos dengan urutan awalnya, atau gugur dengan alasannya.
type KandidatSimulasi struct {
	Candidate *upstream.RouteCandidate
	Lolos     bool
	// Alasan terisi hanya bila Lolos false.
	Alasan AlasanGugur
	// Urutan adalah posisi awal 1-based di antara yang lolos;
	// 0 untuk yang gugur. Ini urutan percobaan PERTAMA yang
	// direncanakan mesin, bukan urutan yang pasti terjadi —
	// executor masih bisa melewati kandidat (pemutus arus, egress,
	// kuota) dan failover bergantung respons upstream.
	Urutan int
	// BobotEfektif adalah bobot yang benar-benar dipakai strategi:
	// timpaan aturan bila ada, selain itu bobot provider, dijepit
	// minimal 1 sama seperti urutBobot.
	BobotEfektif int
	// Latensi adalah nilai yang dipakai StrategyLowestLatency
	// (p95 terukur, atau cadangan last_latency_ms health check).
	// LatensiTerukur false berarti tidak ada pengukuran — kandidat
	// seperti itu diurutkan paling belakang oleh strategi latensi,
	// bukan dianggap tercepat.
	Latensi        time.Duration
	LatensiTerukur bool
	// Biaya adalah perkiraan biaya masukan simulasi menurut tabel
	// harga yang sama dengan StrategyLowestCost. BiayaTerukur false
	// berarti harga belum diisi. Token nol berarti biaya pembanding
	// per 1 juta token masuk + 1 juta keluar (semantik CostSource),
	// bukan biaya nol.
	Biaya        upstream.USD
	BiayaTerukur bool
}

// izinAturan menyusun himpunan provider yang diizinkan aturan.
// Nil berarti aturan tidak membatasi provider.
func izinAturan(rule *Rule) map[string]bool {
	if rule == nil || len(rule.Providers) == 0 {
		return nil
	}
	izin := make(map[string]bool, len(rule.Providers))
	for _, rp := range rule.Providers {
		izin[rp.ProviderID] = true
	}
	return izin
}

// alasanGugurKandidat adalah satu-satunya saringan kemampuan mesin,
// dalam bentuk beralasan. saringKandidat (jalur nyata) dan Simulate
// sama-sama memanggilnya, jadi alasan yang ditampilkan simulasi tidak
// bisa menyimpang dari saringan yang benar-benar berjalan. Urutan
// pemeriksaan sama dengan urutan switch lama: alasan pertama yang
// cocok adalah yang dilaporkan.
func alasanGugurKandidat(req Request, izin map[string]bool, c *upstream.RouteCandidate) AlasanGugur {
	switch {
	case izin != nil && !izin[c.ProviderID]:
		return AlasanTidakDiizinkanAturan
	case req.Streaming && !c.SupportsStreaming:
		return AlasanStreamingTidakDidukung
	case slices.Contains(req.Capabilities, upstream.CapTools) && !c.SupportsTools:
		return AlasanToolsTidakDidukung
	case slices.Contains(req.Capabilities, upstream.CapVision) && c.SupportsVision != nil && !*c.SupportsVision:
		return AlasanVisionTidakDidukung
	case slices.Contains(req.Capabilities, upstream.CapReasoning) && c.SupportsReasoning != nil && !*c.SupportsReasoning:
		return AlasanReasoningTidakDidukung
	case !muatKonteks(c, req.Tokens):
		return AlasanKonteksTidakMuat
	default:
		return ""
	}
}

// bobotEfektif menghitung bobot yang dipakai strategi weighted untuk
// satu kandidat: timpaan aturan menang atas bobot provider, dan nilai
// tidak positif dijepit ke 1 (alasan yang sama seperti di urutBobot:
// bobot nol membuat kandidat hilang diam-diam dari urutan failover).
func bobotEfektif(rule *Rule, c *upstream.RouteCandidate) int {
	w := c.Weight
	if rule != nil {
		for _, rp := range rule.Providers {
			if rp.ProviderID == c.ProviderID && rp.Weight != nil {
				w = *rp.Weight
				break
			}
		}
	}
	if w <= 0 {
		w = 1
	}
	return w
}

// Simulate menyusun penjelasan keputusan awal untuk req atas cands:
// kandidat yang lolos terurut persis seperti Order akan mengurutkannya
// (untuk strategi deterministik), diikuti kandidat yang gugur beserta
// alasannya, dalam urutan masukan.
//
// Perbedaan yang disengaja dari Order, semuanya demi tidak menggeser
// routing live oleh alat penjelasan:
//   - Round robin diintip, tidak diputar: urutannya adalah urutan
//     yang akan diterima permintaan nyata BERIKUTNYA bila tidak ada
//     permintaan lain menyela. Penghitungnya tidak dinaikkan.
//   - Weighted adalah satu sampel undian: urutannya salah satu
//     permutasi yang mungkin, dengan peluang posisi pertama sebanding
//     BobotEfektif. Salt jitter live tidak dinaikkan.
//
// cands tidak diubah.
func (s *Selector) Simulate(req Request, rule *Rule, cands []*upstream.RouteCandidate) []KandidatSimulasi {
	strategy := StrategyPriority
	if rule != nil && rule.Strategy.Valid() {
		strategy = rule.Strategy
	}
	izin := izinAturan(rule)

	lolos := make([]*upstream.RouteCandidate, 0, len(cands))
	var gugur []KandidatSimulasi
	for _, c := range cands {
		if alasan := alasanGugurKandidat(req, izin, c); alasan != "" {
			gugur = append(gugur, KandidatSimulasi{
				Candidate: c, Alasan: alasan, BobotEfektif: bobotEfektif(rule, c),
			})
		} else {
			lolos = append(lolos, c)
		}
	}

	switch strategy {
	case StrategyRoundRobin:
		urutPrioritas(lolos)
		s.intipPutar(rotasiKey(req, rule), lolos)
	case StrategyWeighted:
		var salt uint64
		if s.acak != nil {
			salt = math.Float64bits(s.acak())
		}
		s.urutBobotDenganSalt(rule, lolos, salt)
	case StrategyLowestLatency:
		s.urutLatensi(lolos)
	case StrategyLowestCost:
		s.urutBiaya(req, lolos)
	case StrategyCapability:
		urutKemampuan(lolos)
	default:
		urutPrioritas(lolos)
	}

	hasil := make([]KandidatSimulasi, 0, len(cands))
	for i, c := range lolos {
		ks := KandidatSimulasi{
			Candidate: c, Lolos: true, Urutan: i + 1, BobotEfektif: bobotEfektif(rule, c),
		}
		if d, ok := s.latensi(c); ok {
			ks.Latensi, ks.LatensiTerukur = d, true
		}
		if s.cost != nil {
			if v, ok := s.cost.Cost(c.ProviderModelID, req.Tokens); ok {
				ks.Biaya, ks.BiayaTerukur = v, true
			}
		}
		hasil = append(hasil, ks)
	}
	return append(hasil, gugur...)
}

// intipPutar memutar cands seperti permintaan round robin berikutnya
// akan memutarnya, TANPA menaikkan penghitung rotasi. putar menaikkan
// dulu lalu memutar sebesar nilai sesudah kenaikan; intipan memakai
// nilai sekarang + 1 dengan modulus yang sama.
func (s *Selector) intipPutar(key string, cands []*upstream.RouteCandidate) {
	if len(cands) < 2 {
		return
	}
	var sekarang uint64
	if v, ada := s.rr.Load(key); ada {
		sekarang = v.(*penghitungRR).n.Load()
	}
	putarSlice(cands, int((sekarang+1)%uint64(len(cands))))
}

// HasilSimulasi adalah keluaran Engine.Simulate: aturan yang cocok
// (nil berarti strategi bawaan), strategi efektifnya, dan penjelasan
// per kandidat.
type HasilSimulasi struct {
	Rule     *Rule
	Strategy Strategy
	Kandidat []KandidatSimulasi
}

// Simulate adalah pasangan penjelasan dari Route: aturan dipilih
// dengan FirstMatch atas cache aturan yang sama, kandidat dijelaskan
// Selector.Simulate. cands adalah keluaran RouteCandidates yang sama
// seperti yang diterima Route dari pemanggilnya.
//
// Bedanya dari Route: kegagalan memuat aturan DIKEMBALIKAN sebagai
// error, bukan ditelan menjadi strategi bawaan. Route menelannya demi
// lalu lintas inference yang tidak boleh mati karena tabel konfigurasi;
// alat penjelasan yang menelannya akan menampilkan "tidak ada aturan
// yang cocok" yang belum terbukti — persis kebohongan yang simulasi
// ini ada untuk mencegahnya.
func (e *Engine) Simulate(ctx context.Context, req Request, cands []*upstream.RouteCandidate) (HasilSimulasi, error) {
	rules, err := e.aturan(ctx)
	if err != nil {
		return HasilSimulasi{}, err
	}
	rule := FirstMatch(rules, req)
	strategy := StrategyPriority
	if rule != nil && rule.Strategy.Valid() {
		strategy = rule.Strategy
	}
	return HasilSimulasi{
		Rule:     rule,
		Strategy: strategy,
		Kandidat: e.sel.Simulate(req, rule, cands),
	}, nil
}
