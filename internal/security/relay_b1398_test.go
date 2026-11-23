package security

import "testing"

// Spek pengunci B-1398 (K37-32): klasifikasi relay atas host bertitik Unicode.
// B-1328 membuktikan U+3002/U+FF0E/U+FF61 dinormalisasi menjadi "."
// oleh pemroses URL/IDNA, jadi ejaan itu adalah host yang sama.
// KlasifikasiRelay hanya mengenal titik ASCII.
func TestB1398KlasifikasiRelayTitikUnicode(t *testing.T) {
	if jenis, _ := KlasifikasiRelay("https://relayku\u3002deno.dev"); jenis != RelayDeno {
		t.Errorf("KlasifikasiRelay(deno bertitik U+3002) = %q, mau %q", jenis, RelayDeno)
	}
	if jenis, _ := KlasifikasiRelay("https://akun\uFF0Eworkers.dev"); jenis != RelayWorker {
		t.Errorf("KlasifikasiRelay(workers bertitik U+FF0E) = %q, mau %q", jenis, RelayWorker)
	}
}

// Spek pengunci B-1399 (K37-33): skema http pada host relay publik. Klasifikasi tidak
// memeriksa skema sama sekali, jadi pool http://…workers.dev dikenali
// sebagai relay Worker dan token relay + kredensial provider akan
// berjalan ke skema itu lewat RelayRoundTripper (jalur OAuth tidak
// memvalidasi skema URL relay).
func TestB1399KlasifikasiRelaySkemaHTTP(t *testing.T) {
	if jenis, _ := KlasifikasiRelay("http://token@akun.workers.dev"); jenis == RelayWorker {
		t.Errorf("KlasifikasiRelay(http workers.dev) = %q: relay publik diterima berskema http", jenis)
	}
}

// Kontrol positif: bentuk ASCII mapan tetap terklasifikasi.
func TestB1398KlasifikasiRelayKontrol(t *testing.T) {
	if jenis, _ := KlasifikasiRelay("https://relayku.deno.dev"); jenis != RelayDeno {
		t.Errorf("KlasifikasiRelay(deno ASCII) = %q, mau %q", jenis, RelayDeno)
	}
	if jenis, _ := KlasifikasiRelay("https://example.com/deno.dev"); jenis != RelayTidakAda {
		t.Errorf("KlasifikasiRelay(path saja) = %q, mau %q", jenis, RelayTidakAda)
	}
}
