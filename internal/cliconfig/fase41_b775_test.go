package cliconfig

import (
	"strings"
	"testing"
)

// FASE 41 — MR-A: PENGHENTI ALUR + ELEMEN PIPELINE
// (B-775 exit/return tingkat atas, B-776 pemuat elemen
// pipeline). Penguncinya adalah daftar bentuk kontrol W1
// Putaran Bersih #28 apa adanya: 11 bentuk penghenti yang
// terbukti produk=true/bash=false, 7 bentuk pipeline,
// kontrol-kontrol yang sudah sepakat dan wajib tetap
// sepakat (X03/X05/X09/X12/X13, PL05, Y03), dan 3 jalur
// nyata. Vonis yang dikunci di sini adalah vonis BASH
// sungguhan untuk setiap bentuk (oracle W1).

// TestFase41PenghentiDanPipeline — ke-25 bentuk W1 PB#28
// (14 X + 8 PL + 3 Y) dinilai penilai produk persis seperti
// bash: penghenti terjangkau mematikan pemuat sesudahnya,
// elemen pipeline tidak memuat, dan semua kontrol arah
// sebaliknya tetap memuat.
func TestFase41PenghentiDanPipeline(t *testing.T) {
	kunci := `"$HOME/.routex/key.env"`
	kasus := []struct {
		id     string
		konten string
		memuat bool // vonis bash (oracle W1 PB#28)
	}{
		// Keluarga penghenti (W1-K1 / B-775).
		{"X01-exit-lalu-pemuat", "exit 0\n. " + kunci + "\n", false},
		{"X02-return-lalu-pemuat", "return 0\n. " + kunci + "\n", false},
		{"X03-exit-di-if-false", "if false; then exit 0; fi\n. " + kunci + "\n", true},
		{"X04-exit-di-if-true", "if true; then exit 0; fi\n. " + kunci + "\n", false},
		{"X05-pemuat-lalu-exit", ". " + kunci + "\nexit 0\n", true},
		{"X06-exit-titik-koma", "exit 0; . " + kunci + "\n", false},
		{"X07-return-di-if-true", "if true; then return 0; fi\n. " + kunci + "\n", false},
		{"X08-exit-tanpa-argumen", "exit\n. " + kunci + "\n", false},
		{"X09-return-dalam-fungsi-tak-dipanggil", "f() { return 0; }\n. " + kunci + "\n", true},
		{"X10-exit-sebelum-panggil-fungsi", "muat() { . " + kunci + "; }\nexit 0\nmuat\n", false},
		{"X11-true-dan-exit", "true && exit 0\n. " + kunci + "\n", false},
		{"X12-false-dan-exit", "false && exit 0\n. " + kunci + "\n", true},
		{"X13-return-di-if-false", "if false; then return 0; fi\n. " + kunci + "\n", true},
		{"X14-false-atau-exit", "false || exit 0\n. " + kunci + "\n", false},
		// Keluarga pipeline (W1-K2 / B-776).
		{"PL01-pemuat-pipe-cat", ". " + kunci + " | cat\n", false},
		{"PL02-cat-pipe-pemuat", "cat " + kunci + " | . " + kunci + "\n", false},
		{"PL03-pemuat-tengah-pipe", ". " + kunci + " | cat | cat\n", false},
		{"PL04-echo-pipe-pemuat", "echo hi | . " + kunci + "\n", false},
		{"PL05-pipe-lalu-pemuat-polos", ". " + kunci + " | cat\n. " + kunci + "\n", true},
		{"PL06-true-dan-pipe-pemuat", "true && . " + kunci + " | cat\n", false},
		{"PL07-pipe-di-if-true", "if true; then . " + kunci + " | cat; fi\n", false},
		{"PL08-pemuat-pipe-grep", ". " + kunci + " | grep -q OURS\n", false},
		// Tambahan Y (W1).
		{"Y01-exit-di-fungsi-dipanggil", "f() { exit 0; }\nf\n. " + kunci + "\n", false},
		{"Y02-return-penjaga-nonliteral", "[ -f " + kunci + " ] && return 0\n. " + kunci + "\n", false},
		{"Y03-return-di-fungsi-dipanggil", "f() { return 0; }\nf\n. " + kunci + "\n", true},
	}
	for _, tc := range kasus {
		if got := sudahMemuatKeyEnv(tc.konten); got != tc.memuat {
			t.Errorf("%s: sudahMemuatKeyEnv(%q) = %v, mau %v (vonis bash W1)", tc.id, tc.konten, got, tc.memuat)
		}
	}
}

// TestFase41JalurNyataPenghentiPipeline — jalur nyata lewat
// syncGlobalEnvScript sungguhan: bentuk penghenti/pipeline
// yang tidak memuat di bash TIDAK boleh menghalangi
// pemasangan pemuat kanonis; bentuk yang memuat tidak
// boleh digandakan.
func TestFase41JalurNyataPenghentiPipeline(t *testing.T) {
	t.Run("tidak-memuat-dipasangi-kanonis", func(t *testing.T) {
		kasus := []struct{ nama, awal string }{
			{"exit-lalu-pemuat", "#!/bin/bash\nexit 0\n. \"$HOME/.routex/key.env\"\nexport FOO_PENGGUNA=bar\n"},
			{"penjaga-return", "#!/bin/bash\n[ -f \"$HOME/.routex/key.env\" ] && return 0\n. \"$HOME/.routex/key.env\"\nexport FOO_PENGGUNA=bar\n"},
			{"pemuat-pipeline", "#!/bin/bash\n. \"$HOME/.routex/key.env\" | cat\nexport FOO_PENGGUNA=bar\n"},
		}
		for _, tc := range kasus {
			t.Run(tc.nama, func(t *testing.T) {
				konten := sinkronDanBaca(t, tc.awal)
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
		}
	})

	t.Run("memuat-tidak-digandakan", func(t *testing.T) {
		kasus := []struct{ nama, awal, pemuat string }{
			{"pemuat-lalu-exit", "#!/bin/bash\n. \"$HOME/.routex/key.env\"\nexit 0\nexport FOO_PENGGUNA=bar\n", ". \"$HOME/.routex/key.env\""},
			{"return-fungsi-tak-dipanggil", "#!/bin/bash\nf() { return 0; }\n. \"$HOME/.routex/key.env\"\nexport FOO_PENGGUNA=bar\n", ". \"$HOME/.routex/key.env\""},
		}
		for _, tc := range kasus {
			t.Run(tc.nama, func(t *testing.T) {
				konten := sinkronDanBaca(t, tc.awal)
				if n := strings.Count(konten, tc.pemuat); n != 1 {
					t.Errorf("baris pemuat %q muncul %d kali, mau tepat 1:\n%q", tc.pemuat, n, konten)
				}
				if strings.Contains(konten, "# Route-X Personal AI Gateway") {
					t.Errorf("header kanonis dipasang ulang di atas pemuat yang sudah berfungsi:\n%q", konten)
				}
				if !strings.Contains(konten, "export FOO_PENGGUNA=bar") {
					t.Errorf("isi pengguna hilang:\n%q", konten)
				}
			})
		}
	})
}
