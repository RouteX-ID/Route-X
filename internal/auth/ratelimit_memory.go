package auth

import (
	"sync"
	"time"
)

// Penghitung cadangan in-memory untuk LoginLimiter (B-1831).
//
// Meniru semantik loginCounterScript tanpa Redis: kunci yang sama
// (cache.RateLimitKey berisi nomor bucket jendela), kenaikan pertama
// dalam satu bucket memasang masa berlaku selebar jendela, dan sisa umur
// itulah yang dilaporkan sebagai dasar Retry-After. Karena nomor bucket
// ikut di dalam kunci, penghitung bucket lama tidak pernah terbaca lagi
// sesudah jendelanya berganti — persis seperti di Redis.
//
// Penghitung ini hanya disentuh saat Redis gagal dihubungi dan fallback
// menyala. Ia per proses dan hilang saat restart; lihat penjelasan di
// dokumentasi LoginLimiter mengapa itu diterima.

// ambangSapuanLoginMemori adalah ukuran map yang memicu sapuan entri
// kedaluwarsa, pola yang sama dengan fallback pembatas laju /v1.
const ambangSapuanLoginMemori = 4096

// jedaSapuanLoginMemori dan maksEntriLoginMemori adalah pasangan yang
// sama seperti di fallback /v1: jeda minimum antar-sapuan penuh supaya
// map besar berisi entri yang belum kedaluwarsa tidak dipindai O(n)
// pada setiap percobaan login sambil memegang mutex, dan batas keras
// ukuran map dengan pengusiran entri ber-akhir-paling-awal supaya kunci
// baru tetap bisa masuk. Skenario pemicunya di sini nyata: endpoint
// login publik tanpa autentikasi dengan jendela 15 menit saat password
// spraying dari banyak IP/email.
const (
	jedaSapuanLoginMemori = 5 * time.Second
	maksEntriLoginMemori  = 65536
)

type penghitungLoginMemori struct {
	mu             sync.Mutex
	entri          map[string]*entriLoginMemori
	sapuanTerakhir time.Time
}

// entriLoginMemori adalah penghitung satu kunci beserta akhir masa
// berlakunya (kenaikan pertama + lebar jendela), meniru TTL kunci Redis.
type entriLoginMemori struct {
	hits    int64
	resetAt time.Time
}

func newPenghitungLoginMemori() *penghitungLoginMemori {
	return &penghitungLoginMemori{entri: make(map[string]*entriLoginMemori)}
}

// naikkan menaikkan penghitung satu kunci dan mengembalikan jumlah
// hitungan sesudah kenaikan beserta sisa masa berlakunya. Entri yang
// masa berlakunya sudah lewat digantikan dari nol, seperti kunci Redis
// yang hilang sendiri.
func (m *penghitungLoginMemori) naikkan(kunci string, now time.Time, window time.Duration) (int64, time.Duration) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.sapuTerkunci(now)
	if e, ok := m.entri[kunci]; ok && e.resetAt.After(now) {
		e.hits++
		return e.hits, e.resetAt.Sub(now)
	}
	if len(m.entri) >= maksEntriLoginMemori {
		m.usirTerlamaTerkunci()
	}
	resetAt := now.Add(window)
	m.entri[kunci] = &entriLoginMemori{hits: 1, resetAt: resetAt}
	return 1, window
}

// hapus membuang penghitung satu kunci; kunci yang tidak ada bukan
// kesalahan, sama seperti DEL di Redis.
func (m *penghitungLoginMemori) hapus(kunci string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.entri, kunci)
}

// sapuTerkunci membuang entri yang masa berlakunya sudah lewat, hanya
// bila map sudah besar dan sudah lewat jeda minimum sejak sapuan
// terakhir — tanpa goroutine pembersih latar.
func (m *penghitungLoginMemori) sapuTerkunci(now time.Time) {
	if len(m.entri) <= ambangSapuanLoginMemori {
		return
	}
	if !m.sapuanTerakhir.IsZero() && now.Sub(m.sapuanTerakhir) < jedaSapuanLoginMemori {
		return
	}
	m.sapuanTerakhir = now
	for kunci, e := range m.entri {
		if !e.resetAt.After(now) {
			delete(m.entri, kunci)
		}
	}
}

// usirTerlamaTerkunci membuang satu entri dengan akhir masa berlaku
// paling awal, supaya kunci baru tetap bisa masuk saat map menyentuh
// batas keras.
func (m *penghitungLoginMemori) usirTerlamaTerkunci() {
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
