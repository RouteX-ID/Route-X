package cliconfig

import (
	"strings"
	"testing"
)

// FASE 42 — MR-A: OPERATOR "|&" + RESOLUSI FUNGSI SADAR
// URUTAN (B-780, B-781; penajaman atas model Fase 41 dari
// Putaran Bersih #29). Penguncinya adalah bentuk kontrol
// W1 PB#29 apa adanya (M4a/M4b untuk "|&", XP1 untuk
// urutan definisi) ditambah kontrol dua arah yang
// membuktikan model barunya setia pada runtime bash:
// definisi dinilai pada titik badan pengeksekusi berjalan
// (bukan posisi leksikal panggilan di dalam badan),
// definisi ulang menimpa, definisi di cabang mati tidak
// pernah dieksekusi, dan panggilan sebelum definisi tidak
// menghentikan maupun memuat apa pun.

// TestFase42PipeDanDanUrutanFungsi — bentuk-bentuk B-780
// dan B-781 dinilai penilai produk persis seperti bash
// (oracle W1 PB#29 untuk M4a/M4b/XP1; sisanya vonis bash
// menurut semantik eksekusi yang sama).
func TestFase42PipeDanDanUrutanFungsi(t *testing.T) {
	kunci := `"$HOME/.routex/key.env"`
	kasus := []struct {
		id     string
		konten string
		memuat bool // vonis bash
	}{
		// Keluarga "|&" (B-780): elemen "|&" adalah elemen
		// pipeline — berjalan di subshell, tidak memuat.
		{"M4b-pemuat-sesudah-pipe-dan", "echo hi |& . " + kunci + "\n", false},
		{"M4a-pemuat-sebelum-pipe-dan", ". " + kunci + " |& cat\n", false},
		{"pipe-dan-tengah-rantai", "cat " + kunci + " |& . " + kunci + " |& cat\n", false},
		{"pipe-dan-di-fungsi-dipanggil", "f() { echo x |& . " + kunci + "; }\nf\n", false},
		// Kontrol arah sebaliknya: pemuat polos sesudah
		// pipeline "|&" tetap memuat (padanan PL05).
		{"kontrol-pipe-dan-lalu-pemuat-polos", ". " + kunci + " |& cat\n. " + kunci + "\n", true},

		// Keluarga urutan definisi (B-781).
		{"XP1-panggil-sebelum-definisi", "f\nf() { . " + kunci + "; }\n", false},
		{"panggil-sebelum-dan-sesudah-definisi", "f\nf() { . " + kunci + "; }\nf\n", true},
		{"kontrol-definisi-dulu-baru-panggil", "f() { . " + kunci + "; }\nf\n", true},
		{"transitif-normal", "f() { . " + kunci + "; }\ng() { f; }\ng\n", true},
		// Definisi pembantu ditulis SESUDAH badan pemanggil
		// tetapi SEBELUM panggilan pemanggil: saat pemanggil
		// berjalan, pembantu sudah terdefinisi (runtime bash).
		{"transitif-terbalik", "g() { f; }\nf() { . " + kunci + "; }\ng\n", true},
		{"definisi-ulang-menimpa-memuat", "f() { . " + kunci + "; }\nf() { echo ok; }\nf\n", false},
		{"definisi-ulang-menimpa-takmemuat", "f() { echo ok; }\nf() { . " + kunci + "; }\nf\n", true},
		{"definisi-di-cabang-mati-dan", "false && f() { . " + kunci + "; }\nf\n", false},
		{"definisi-di-klausa-mati", "if false; then f() { . " + kunci + "; }; fi\nf\n", false},
		{"definisi-sesudah-exit", "exit 0\nf() { . " + kunci + "; }\nf\n", false},
		{"definisi-bersarang-dipanggil-di-badan", "f() { g() { . " + kunci + "; }; g; }\nf\n", true},
		{"definisi-bersarang-dipanggil-sebelum-definisi", "f() { g; g() { . " + kunci + "; }; }\nf\n", false},
		{"rekursi-pemuat-sebelum-panggilan-rekursif", "f() { . " + kunci + "; f; }\nf\n", true},

		// Penghenti sadar urutan (sisi B-775 dari model yang
		// sama): panggilan ke fungsi berisi-exit SEBELUM
		// definisinya tidak menghentikan apa pun.
		{"panggilan-berhenti-sebelum-definisi", "g\ng() { exit 0; }\n. " + kunci + "\n", true},
		{"berhenti-lewat-panggilan-normal", "g() { exit 0; }\ng\n. " + kunci + "\n", false},
		{"rantai-berhenti-definisi-terbalik", "tengah() { dalam; }\ndalam() { exit 0; }\ntengah\n. " + kunci + "\n", false},
		{"fungsi-memanggil-fungsi-berhenti", "g() { exit 0; }\nf() { g; . " + kunci + "; }\nf\n", false},
	}
	for _, tc := range kasus {
		if got := sudahMemuatKeyEnv(tc.konten); got != tc.memuat {
			t.Errorf("%s: sudahMemuatKeyEnv(%q) = %v, mau %v (vonis bash)", tc.id, tc.konten, got, tc.memuat)
		}
	}
}

// TestFase42JalurNyataUrutanFungsi — jalur nyata lewat
// syncGlobalEnvScript sungguhan: bentuk yang tidak memuat
// di bash TIDAK boleh menghalangi pemasangan pemuat
// kanonis; bentuk yang memuat tidak boleh digandakan.
func TestFase42JalurNyataUrutanFungsi(t *testing.T) {
	t.Run("tidak-memuat-dipasangi-kanonis", func(t *testing.T) {
		kasus := []struct{ nama, awal string }{
			{"panggil-sebelum-definisi", "#!/bin/bash\nf\nf() { . \"$HOME/.routex/key.env\"; }\nexport FOO_PENGGUNA=bar\n"},
			{"pemuat-pipe-dan", "#!/bin/bash\necho hi |& . \"$HOME/.routex/key.env\"\nexport FOO_PENGGUNA=bar\n"},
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
			{"transitif-definisi-terbalik", "#!/bin/bash\ng() { f; }\nf() { . \"$HOME/.routex/key.env\"; }\ng\nexport FOO_PENGGUNA=bar\n", ". \"$HOME/.routex/key.env\""},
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
