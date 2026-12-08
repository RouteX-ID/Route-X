package apikey

import (
	"context"
	"log/slog"
	"sync"
	"time"
)

// Fallback memori untuk pembatas laju (B-1831).
//
// Saat Redis tidak bisa dihubungi, bawaan limiter ini adalah gagal-terbuka:
// request diloloskan tanpa penegakan. Untuk instalasi yang menganggap
// hilangnya penegakan selama pemadaman Redis tidak bisa diterima — tetapi
// juga tidak bisa menerima gagal-tertutup yang melumpuhkan seluruh lalu
// lintas — WithFailMemoryFallback menyalakan jalan ketiga: penegakan
// dialihkan ke penghitung in-memory di dalam proses ini, dengan jendela
// dan batas yang sama persis seperti jalur Redis.
//
// Batasannya diketahui dan diterima:
//
//   - Penghitung hanya hidup di proses ini. Route-X memang satu proses
//     satu instans pada pemasangan yang menjadi sasaran fitur ini; pada
//     pemasangan multi-instans, batas efektif selama pemadaman adalah
//     batas per instans dikali jumlah instans.
//   - Penghitung hilang bila proses mati, dan TIDAK digabungkan kembali
//     ke Redis saat Redis pulih — kuota yang terpakai selama pemadaman
//     tidak terlihat oleh Redis sesudahnya. Menggabungkan balik berisiko
//     hitung ganda dan ditolak secara sadar.
//   - Deployment tanpa Redis (redis nil) tidak berubah: fallback hanya
//     menanggapi Redis yang dikonfigurasi tetapi GAGAL, bukan ketiadaan
//     Redis.
//
// Keputusan dari jalur ini ditandai Degraded dan menaikkan metrik
// fail-open yang sama, supaya pemadaman Redis tetap terlihat persis
// seperti sebelumnya — yang berubah hanyalah penegakannya tidak hilang.

// ambangSapuanMemori adalah ukuran map yang memicu sapuan entri
// kedaluwarsa. Di bawah ambang ini pembersihan cukup malas: entri yang
// jendelanya sudah lewat diperlakukan tidak ada saat disentuh.
const ambangSapuanMemori = 4096

// jedaSapuanMemori adalah jarak minimum antar-sapuan penuh. Tanpa jeda
// ini, map yang sudah melewati ambang tetapi berisi entri yang belum
// kedaluwarsa akan dipindai O(n) pada SETIAP panggilan sambil memegang
// mutex — mudah terpicu saat pemadaman panjang dengan jendela
// harian/bulanan, dan mengubah setiap request menjadi O(n) di bawah
// satu kunci global.
//
// maksEntriMemori adalah batas keras ukuran map. Saat batas tersentuh,
// kunci baru tetap bisa masuk dengan mengusir entri ber-akhir-jendela
// paling awal (usirTerlamaTerkunci), supaya penegakan tetap berjalan
// untuk kunci yang sudah terlacak alih-alih map tumbuh tanpa batas atau
// kunci baru diam-diam tidak terlacak.
const (
	jedaSapuanMemori = 5 * time.Second
	maksEntriMemori  = 65536
)

// penghitungMemori adalah penyimpan penghitung batas laju in-memory.
//
// Kuncinya string kunci Redis yang sama (window.key()), supaya satu
// identitas jendela hanya punya satu bentuk di seluruh limiter. Aman
// dipakai bersamaan oleh banyak goroutine; seluruh operasi
// periksa-lalu-naikkan berjalan di bawah satu mutex, meniru atomicitas
// skrip Lua yang ia gantikan.
type penghitungMemori struct {
	mu             sync.Mutex
	entri          map[string]*entriMemori
	sapuanTerakhir time.Time
}

// entriMemori adalah satu penghitung jendela beserta akhir jendelanya.
type entriMemori struct {
	nilai   int64
	resetAt time.Time
}

func newPenghitungMemori() *penghitungMemori {
	return &penghitungMemori{entri: make(map[string]*entriMemori)}
}

// terapkan meniru limiterScript atas penghitung memori: fase yang sama,
// perbandingan yang sama, dan susunan hasil yang sama ({indeks terlampaui,
// hitungan per jendela sesudah keputusan}), supaya hasilnya bisa
// diserahkan ke decisionFrom yang sama dengan jalur Redis.
//
// Perbedaan yang disengaja dari skrip: tidak ada kunci racun di memori
// (isinya selalu bilangan yang ditulis jalur ini sendiri), dan masa
// berlaku tidak dipasang per kunci — akhir jendela ikut disimpan di
// entri dan entri yang lewat jendela dibaca sebagai nol.
func (m *penghitungMemori) terapkan(mode int, cost int64, windows []window, now time.Time) (int, []int64) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.sapuTerkunci(now)

	// Fase 1: baca seluruh penghitung sebelum satu pun diputuskan.
	counts := make([]int64, len(windows))
	for i, w := range windows {
		counts[i] = m.bacaTerkunci(w.key(), now)
	}

	// Fase 2: pada mode tegakkan, cari batas pertama yang akan terlampaui.
	exceeded := 0
	if mode == modeEnforce {
		for i, w := range windows {
			if counts[i]+cost > w.value {
				exceeded = i + 1
				break
			}
		}
	}

	// Fase 3: naikkan hanya kalau semuanya lolos.
	if mode != modePeek && exceeded == 0 {
		for i, w := range windows {
			counts[i] = m.naikkanTerkunci(w, cost, now)
		}
	}

	// Fase 4: pada mode catat dan lihat, laporkan anggaran yang sudah habis.
	if mode != modeEnforce {
		for i, w := range windows {
			if counts[i] >= w.value {
				exceeded = i + 1
				break
			}
		}
	}
	return exceeded, counts
}

// refund meniru refundScript atas penghitung memori: kunci yang tidak ada
// dilewati (jendelanya mungkin sudah berganti), hasilnya dijepit di nol.
func (m *penghitungMemori) refund(windows []window, cost int64, now time.Time) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, w := range windows {
		kunci := w.key()
		e, ok := m.entri[kunci]
		if !ok {
			continue
		}
		if !e.resetAt.After(now) {
			delete(m.entri, kunci)
			continue
		}
		e.nilai -= cost
		if e.nilai < 0 {
			e.nilai = 0
		}
	}
}

// bacaTerkunci membaca satu penghitung; entri yang jendelanya sudah lewat
// dihapus dan dibaca nol.
func (m *penghitungMemori) bacaTerkunci(kunci string, now time.Time) int64 {
	e, ok := m.entri[kunci]
	if !ok {
		return 0
	}
	if !e.resetAt.After(now) {
		delete(m.entri, kunci)
		return 0
	}
	return e.nilai
}

// naikkanTerkunci menaikkan satu penghitung dan mengembalikan nilai
// barunya. Entri baru lahir dengan akhir jendela dari window-nya; entri
// yang jendelanya sudah lewat digantikan, bukan ditambah. Entri baru
// yang masuk saat map sudah menyentuh batas keras mengusir dulu entri
// ber-akhir-jendela paling awal, supaya map tidak tumbuh tanpa batas.
func (m *penghitungMemori) naikkanTerkunci(w window, cost int64, now time.Time) int64 {
	kunci := w.key()
	if e, ok := m.entri[kunci]; ok && e.resetAt.After(now) {
		e.nilai += cost
		return e.nilai
	}
	if len(m.entri) >= maksEntriMemori {
		m.usirTerlamaTerkunci()
	}
	m.entri[kunci] = &entriMemori{nilai: cost, resetAt: w.resetAt}
	return cost
}

// sapuTerkunci membuang entri kedaluwarsa, hanya bila map sudah besar
// dan sudah lewat jeda minimum sejak sapuan terakhir. Tanpa ambang ini
// setiap panggilan membayar O(n); tanpa jeda ini map yang besar tetapi
// berisi entri yang belum kedaluwarsa tetap dipindai penuh pada setiap
// panggilan. Dengan keduanya, pertumbuhan selama pemadaman panjang
// tetap terbatas tanpa goroutine pembersih latar.
func (m *penghitungMemori) sapuTerkunci(now time.Time) {
	if len(m.entri) <= ambangSapuanMemori {
		return
	}
	if !m.sapuanTerakhir.IsZero() && now.Sub(m.sapuanTerakhir) < jedaSapuanMemori {
		return
	}
	m.sapuanTerakhir = now
	for kunci, e := range m.entri {
		if !e.resetAt.After(now) {
			delete(m.entri, kunci)
		}
	}
}

// usirTerlamaTerkunci membuang satu entri dengan akhir jendela paling
// awal. Dipakai saat map menyentuh batas keras, supaya kunci baru tetap
// bisa masuk dan penegakan tidak diam-diam berhenti untuk kunci itu.
func (m *penghitungMemori) usirTerlamaTerkunci() {
	var terlama string
	var palingAwal time.Time
	pertama := true
	for kunci, e := range m.entri {
		if pertama || e.resetAt.Before(palingAwal) {
			terlama, palingAwal, pertama = kunci, e.resetAt, false
		}
	}
	if !pertama {
		delete(m.entri, terlama)
	}
}

// failDecision adalah titik cabang tunggal saat jalur Redis gagal
// (skrip mengembalikan galat, atau bentuk kembaliannya tidak dikenali).
//
// Presedensinya: failClosed menang atas fallback memori — pilihan
// operator yang lebih keras tidak boleh dilembutkan oleh setelan kedua.
// failOpenDecision mempertahankan seluruh perilaku lamanya; jalur memori
// hanya menggantikan hasil AKHIRNYA bila fallback menyala dan failClosed
// mati.
//
// BE-24 berlaku di kedua cabang: op "record" adalah pencatatan token
// PASCA-respons, bukan keputusan gerbang — kegagalan Redis di sana tidak
// boleh menaikkan metrik fail-open atau menulis log peringatan, supaya
// derau pasca-respons tidak menyembunyikan kegagalan jalur periksa yang
// sungguhan. Pencatatannya sendiri tetap dijalankan dari memori, supaya
// TokensExceededScopes membaca catatan token yang benar selama pemadaman.
func (l *Limiter) failDecision(ctx context.Context, mode int, cost int64, windows []window, now time.Time, op string, err error) Decision {
	if l.failClosed || !l.failMemory || l.memori == nil {
		return l.failOpenDecision(ctx, op, err)
	}
	if op != "record" {
		l.failOpen.WithLabelValues(op).Inc()
	}
	exceeded, counts := l.memori.terapkan(mode, cost, windows, now)
	decision := decisionFrom(windows, counts, exceeded, now)
	decision.Degraded = true
	if !decision.Allowed && mode != modeRecord && l.rejected != nil {
		l.rejected.WithLabelValues(decision.Scope, decision.Limit).Inc()
	}
	if op != "record" {
		l.log(ctx).LogAttrs(ctx, slog.LevelWarn,
			"batas laju diperiksa dari fallback memori karena Redis tidak bisa dihubungi",
			slog.String("op", op),
			slog.String("error", err.Error()))
	}
	return decision
}
