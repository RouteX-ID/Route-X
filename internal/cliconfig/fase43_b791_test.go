package cliconfig

import (
	"strings"
	"testing"
)

// FASE 43 — MR-D: pengunci batas "definisi bersarang bocor"
// dalam KEDUA manifestasinya (B-791; temuan samping
// W1-S1 Putaran Bersih #30). Mekanisme TIDAK diubah —
// yang dikunci adalah kesetiaan antara pernyataan kop
// penilai_pemuat.go dan perilaku: kop kini menyatakan
// batasnya mencakup manifestasi panggilan (d1) DAN
// manifestasi timpa (d2) dari mekanisme yang sama
// (penilai tidak mencatat bocoran definisi bersarang ke
// daftar luar dalam bentuk apa pun). Bila perilaku salah
// satu manifestasi berubah — misalnya mekanisme kelak
// memodelkan bocoran — test ini WAJIB gagal agar
// pernyataan kop ditinjau ulang bersamaan.

// TestFase43BatasBocorDuaManifestasi mengunci vonis
// PRODUK atas kedua bentuk W1-S1 apa adanya, dengan
// vonis bash lawannya dinyatakan di komentar: keduanya
// adalah batas terdokumentasi, bukan kesetiaan bash.
func TestFase43BatasBocorDuaManifestasi(t *testing.T) {
	kunci := `"$HOME/.routex/key.env"`
	kasus := []struct {
		id     string
		konten string
		// memuat adalah vonis PRODUK yang dinyatakan
		// sebagai batas di kop — BUKAN vonis bash.
		memuat bool
	}{
		// d1 — manifestasi PANGGILAN: g terdefinisi
		// bersarang di badan f; f berjalan (definisi g
		// bocor ke daftar global bash); panggilan g dari
		// luar kemudian memuat di bash (bash=true).
		// Produk menilai g tak terdefinisi dari luar
		// badan pemiliknya → false. Jalur nyata di bawah
		// membuktikan arahnya jinak: blok kanonis tetap
		// dipasang tepat satu kali.
		{"d1-panggilan-bocor", "f() { g() { . " + kunci + "; }; }\nf\ng\n", false},
		// d2 — manifestasi TIMPA: f tingkat-atas memuat;
		// g berjalan dan definisi f bersarang di badannya
		// (tanpa pemuat) bocor menimpa f tingkat-atas;
		// panggilan f sesudahnya menjalankan versi timpa
		// di bash → tidak memuat (bash=false). Produk
		// tetap memakai versi tingkat-atas → true (arah
		// sukses-tanpa-fungsi terhadap bash).
		{"d2-timpa-bocor", "f() { . " + kunci + "; }\ng() { f() { echo ok; }; }\ng\nf\n", true},
	}
	for _, tc := range kasus {
		if got := sudahMemuatKeyEnv(tc.konten); got != tc.memuat {
			t.Errorf("%s: sudahMemuatKeyEnv(%q) = %v, mau %v (batas terdokumentasi B-791 — perilaku berubah, tinjau pernyataan kop penilai)", tc.id, tc.konten, got, tc.memuat)
		}
	}
}

// TestFase43JalurNyataBatasBocor membuktikan konsekuensi
// jalur nyata (syncGlobalEnvScript) dari kedua batas:
// d1 dinilai tidak memuat → pemuat kanonis dipasang
// tepat satu kali (tidak ada muatan yang hilang); d2
// dinilai memuat → tidak ada pemasangan dan baris pemuat
// pengguna utuh tepat satu kali.
func TestFase43JalurNyataBatasBocor(t *testing.T) {
	kunci := `"$HOME/.routex/key.env"`

	t.Run("d1-kanonis-dipasang-tepat-satu", func(t *testing.T) {
		awal := "#!/bin/bash\nf() { g() { . " + kunci + "; }; }\nf\ng\nexport FOO_PENGGUNA=bar\n"
		konten := sinkronDanBaca(t, awal)
		if n := strings.Count(konten, "# Route-X Personal AI Gateway - CLI Environments"); n != 1 {
			t.Errorf("header kanonis terpasang %d kali, mau tepat 1:\n%q", n, konten)
		}
		if !sudahMemuatKeyEnv(konten) {
			t.Errorf("hasil sinkronisasi tidak dinilai memuat:\n%q", konten)
		}
		if !strings.Contains(konten, "export FOO_PENGGUNA=bar") {
			t.Errorf("isi pengguna hilang:\n%q", konten)
		}
	})

	t.Run("d2-tidak-dipasang-pemuat-utuh", func(t *testing.T) {
		pemuat := ". " + kunci
		awal := "#!/bin/bash\nf() { " + pemuat + "; }\ng() { f() { echo ok; }; }\ng\nf\nexport FOO_PENGGUNA=bar\n"
		konten := sinkronDanBaca(t, awal)
		if strings.Contains(konten, "# Route-X Personal AI Gateway") {
			t.Errorf("header kanonis dipasang padahal penilai menyatakan memuat (batas d2):\n%q", konten)
		}
		if n := strings.Count(konten, pemuat); n != 1 {
			t.Errorf("baris pemuat pengguna muncul %d kali, mau tepat 1:\n%q", n, konten)
		}
		if !strings.Contains(konten, "export FOO_PENGGUNA=bar") {
			t.Errorf("isi pengguna hilang:\n%q", konten)
		}
	})
}
