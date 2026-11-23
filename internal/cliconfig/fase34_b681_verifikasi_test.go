package cliconfig

import "testing"

// TestB681VerifikasiPelestarianMenangkapKehilangan — lapis
// verifikasi: hasil yang kehilangan kunci tak-terkelola (apa pun
// sebabnya) WAJIB ditolak verifikasi pelestarian, bukan hanya
// diperiksa pasangan terkelolanya.
func TestB681VerifikasiPelestarianMenangkapKehilangan(t *testing.T) {
	asal := "model = \"lama\"\rcatatan = \"penting\"\rpenjaga = 42\r"
	terkelola := map[string]map[string]bool{"": {"model": true, "model_provider": true}}
	utuh := perbaruiPreambleTOML(asal, [][2]string{{"model", "model-baru"}})
	if err := verifikasiPelestarianTOML(asal, utuh, terkelola); err != nil {
		t.Errorf("verifikasi pelestarian menolak hasil utuh: %v\n%q", err, utuh)
	}
	// Hasil rekayasa yang membuang 'catatan': harus tertangkap.
	renggang := "model = \"model-baru\"\r\npenjaga = 42\r\n"
	if err := verifikasiPelestarianTOML(asal, renggang, terkelola); err == nil {
		t.Errorf("verifikasi pelestarian LOLOS atas hasil yang membuang kunci tak-terkelola 'catatan'")
	}
	// Nilai kunci tak-terkelola yang berubah juga tertangkap.
	berubah := "model = \"model-baru\"\r\ncatatan = \"lain\"\r\npenjaga = 42\r\n"
	if err := verifikasiPelestarianTOML(asal, berubah, terkelola); err == nil {
		t.Errorf("verifikasi pelestarian LOLOS atas nilai kunci tak-terkelola yang berubah")
	}
	// Kunci tak-terkelola di seksi lain tidak tertukar dengan
	// preamble: 'catatan' di [lain] bukan pengganti preamble.
	seksiLain := "model = \"model-baru\"\r\npenjaga = 42\r\n[lain]\r\ncatatan = \"penting\"\r\n"
	if err := verifikasiPelestarianTOML(asal, seksiLain, terkelola); err == nil {
		t.Errorf("verifikasi pelestarian LOLOS padahal 'catatan' preamble berpindah ke seksi lain")
	}
}
