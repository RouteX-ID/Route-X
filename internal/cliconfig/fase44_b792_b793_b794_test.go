package cliconfig

import (
	"strings"
	"testing"
)

// FASE 44 — MR-A: pekerjaan latar "&" + kecocokan pola
// "case" pada penilai pemuat (B-792, B-793, B-794;
// kandidat W1 Putaran Bersih #31). Bentuk-bentuk di
// bawah ini adalah probe W1 PB#31 APA ADANYA (T2a–T2g,
// X1–X11 latar/case, J2-K3) dengan vonis bash oracle
// putaran itu sebagai kunci — kecuali dua bentuk yang
// dinyatakan eksplisit sebagai BATAS di komentarnya
// (vonis produk yang dinyatakan di kop, bukan vonis
// bash). Sebelum perbaikan: penghenti latar bocor ke
// daftar peristiwa (produk=false pada X1/T2a),
// pemuat latar dihitung memuat (produk=true pada
// T2d–T2g), dan pola case tak-cocok dihitung hidup
// (produk=true pada X7/J2-K3).

const kunciFase44 = `"$HOME/.routex/key.env"`

func nilaiFase44(t *testing.T, id, konten string, mau bool) {
	t.Helper()
	if got := sudahMemuatKeyEnv(konten); got != mau {
		t.Errorf("%s: sudahMemuatKeyEnv(%q) = %v, mau %v", id, konten, got, mau)
	}
}

// TestFase44PenghentiLatar mengunci B-792: "exit" /
// "return" sebagai pekerjaan latar TIDAK menghentikan
// daftar — peristiwa penghentinya dibatalkan bersama
// seluruh satuan latarnya.
func TestFase44PenghentiLatar(t *testing.T) {
	K := kunciFase44
	kasus := []struct {
		id     string
		konten string
		memuat bool
	}{
		// Probe X1–X3 W1 (persis U1a–U1c PB#29 yang
		// dulu sepakat, berbalik oleh interaksi Fase
		// 41×42): bash=true untuk ketiganya.
		{"X1-exit-latar", "exit 0 &\n. " + K + "\n", true},
		{"X2-return-latar", "return 0 &\n. " + K + "\n", true},
		{"X3-exit-latar-wait", "exit 0 & wait\n. " + K + "\n", true},
		// T2a/T2b: penghenti latar di dalam fungsi dan
		// di dalam grup — bash=true.
		{"T2a-exit-latar-fungsi", "f() { exit 0 & }\nf\n. " + K + "\n", true},
		{"T2b-exit-latar-grup", "{ exit 0 & }\n. " + K + "\n", true},
		// T2c/X6: return latar di dalam fungsi —
		// bash=true; dulu sepakat hanya oleh kebetulan
		// semantik return (S1 W1), kini oleh mekanisme.
		{"T2c-return-latar-fungsi", "f() { return 0 & }\nf\n. " + K + "\n", true},
		// X4/X5: pemuat di badan yang sama SESUDAH
		// penghenti latar tetap berjalan — bash=true.
		{"X4-exit-latar-pemuat-sebadan", "f() { exit 0 & . " + K + "; }\nf\n", true},
		{"X5-exit-latar-pemuat-segrup", "{ exit 0 & . " + K + "; }\n", true},
		// Rantai yang diakhiri "&" adalah SATU satuan
		// latar: penghenti di ekor rantainya pun latar.
		{"rantai-exit-latar", "true && exit 0 &\n. " + K + "\n", true},
		// Kontrol dua arah: penghenti LATAR DEPAN
		// tetap menghentikan daftar (bash=false).
		{"kontrol-exit-depan", "exit 0\n. " + K + "\n", false},
		{"kontrol-tanpa-pemuat", "exit 0 &\necho ok\n", false},
	}
	for _, tc := range kasus {
		nilaiFase44(t, tc.id, tc.konten, tc.memuat)
	}
}

// TestFase44PemuatLatar mengunci B-793: perintah
// titik/source sebagai pekerjaan latar berjalan di
// subshell — TIDAK dihitung memuat, sejajar elemen
// pipeline (B-776).
func TestFase44PemuatLatar(t *testing.T) {
	K := kunciFase44
	kasus := []struct {
		id     string
		konten string
		memuat bool
	}{
		// T2d–T2g W1 apa adanya: bash=false, jalur
		// nyata header=0 di keempatnya.
		{"T2d-pemuat-latar-fungsi", "f() { . " + K + " & }\nf\n", false},
		{"T2e-pemuat-latar-atas", ". " + K + " &\n", false},
		{"T2f-pemuat-latar-grup", "{ . " + K + " & }\n", false},
		{"T2g-pemuat-latar-wait", "f() { . " + K + " & wait; }\nf\n", false},
		// Seluruh satuan rantai yang diakhiri "&"
		// adalah pekerjaan latar (terbukti oracle
		// induk Fase 44 atas bash: env tidak sampai
		// ke shell induk pada kedua bentuk rantai).
		{"rantai-dan-latar", ". " + K + " && echo ok &\n", false},
		{"rantai-atau-latar", ". " + K + " || echo no &\n", false},
		// Panggilan fungsi sebagai pekerjaan latar:
		// badannya berjalan di subshell.
		{"panggilan-latar", "f() { . " + K + "; }\nf &\n", false},
		// Definisi fungsi yang satuannya diakhiri "&"
		// tidak tercatat di shell induk (terbukti
		// oracle induk Fase 44: definisi hilang,
		// panggilan sesudahnya tak terdefinisi).
		{"definisi-latar", "f() { . " + K + "; } &\nf\n", false},
		{"definisi-latar-dalam-fungsi", "f() { g() { . " + K + "; } & g; }\nf\n", false},
		// Kontrol dua arah: bentuk latar-depan yang
		// sama tetap memuat seperti sebelumnya.
		{"kontrol-pemuat-polos", ". " + K + "\n", true},
		{"kontrol-panggilan-depan", "f() { . " + K + "; }\nf\n", true},
		{"kontrol-latar-lalu-pemuat-depan", ". " + K + " &\n. " + K + "\n", true},
		{"kontrol-bukan-pemuat-latar", "echo ok &\n. " + K + "\n", true},
	}
	for _, tc := range kasus {
		nilaiFase44(t, tc.id, tc.konten, tc.memuat)
	}
}

// TestFase44PolaCase mengunci B-794: pola case harfiah
// yang terbukti tak cocok membuat cabangnya mati;
// subjek/pola yang tak dapat diputuskan statis adalah
// batas yang dinyatakan (cabang tetap hidup).
func TestFase44PolaCase(t *testing.T) {
	K := kunciFase44
	kasus := []struct {
		id     string
		konten string
		memuat bool
	}{
		// X7 W1: isolasi mekanisme tanpa sarang apa
		// pun — bash=false, jalur nyata header=0.
		{"X7-pola-takcocok", "case x in y) . " + K + ";; esac\n", false},
		// J2-K3 W1: definisi di cabang tak-cocok tak
		// pernah dieksekusi bash — panggilan di dalam
		// pemiliknya pun tak terdefinisi (bash=false).
		{"J2-K3-definisi-cabang-takcocok", "f() { case x in y) g() { . " + K + "; };; esac; g; }\nf\n", false},
		// Alternasi: semua alternatif tak cocok = mati;
		// satu cocok = hidup.
		{"alternasi-takcocok", "case x in y|z) . " + K + ";; esac\n", false},
		{"alternasi-cocok", "case x in y|x) . " + K + ";; esac\n", true},
		// Subjek dan pola terkuotip tetap harfiah
		// yang dapat diputuskan.
		{"subjek-terkuotip", "case \"x\" in y) . " + K + ";; esac\n", false},
		{"pola-terkuotip", "case x in 'y') . " + K + ";; esac\n", false},
		// Penghenti di cabang mati tidak menghentikan
		// apa pun (bash=true atas pemuat sesudahnya);
		// di cabang hidup ia tetap menghentikan.
		{"penghenti-cabang-mati", "case x in y) exit 0;; esac\n. " + K + "\n", true},
		{"penghenti-cabang-hidup", "case x in x) exit 0;; esac\n. " + K + "\n", false},
		// Kontrol W1 yang sudah sepakat (bash sama):
		{"X8-takcocok-lalu-pemuat-polos", "case x in y) echo hi;; esac\n. " + K + "\n", true},
		{"X9-pola-cocok", "case x in x) . " + K + ";; esac\n", true},
		{"X10-pola-bintang", "case x in *) . " + K + ";; esac\n", true},
		{"X11-cabang-kedua-cocok", "case x in y) echo a;; x) . " + K + ";; esac\n", true},
		{"J2-K1-definisi-cabang-cocok", "case x in x) f() { . " + K + "; };; esac\nf\n", true},
		// BATAS yang dinyatakan di kop (vonis PRODUK,
		// bukan bash): subjek tak dikenal dan pola
		// glob membuat cabang tetap dihitung hidup.
		// Pola "z*" oleh bash terbukti tak cocok
		// (bash=false) — produk tetap menghitungnya
		// (produk=true) karena glob selain "*" polos
		// tak dinilai.
		{"batas-subjek-takdikenal", "case $x in y) . " + K + ";; esac\n", true},
		{"batas-pola-glob", "case x in z*) . " + K + ";; esac\n", true},
		{"pola-glob-cocok", "case x in x*) . " + K + ";; esac\n", true},
	}
	for _, tc := range kasus {
		nilaiFase44(t, tc.id, tc.konten, tc.memuat)
	}
}

// TestFase44JalurNyataLatarDanCase membuktikan
// konsekuensi jalur nyata (syncGlobalEnvScript) dari
// ketiga perbaikan: pemuat latar dan pemuat di cabang
// case mati TIDAK mencegah pemasangan blok kanonis;
// penghenti latar tidak lagi memblokir penilaian
// pemuat sah sesudahnya.
func TestFase44JalurNyataLatarDanCase(t *testing.T) {
	K := kunciFase44

	t.Run("pemuat-latar-kanonis-dipasang", func(t *testing.T) {
		awal := "#!/bin/bash\n. " + K + " &\nexport FOO_PENGGUNA=bar\n"
		konten := sinkronDanBaca(t, awal)
		if n := strings.Count(konten, "# Route-X Personal AI Gateway - CLI Environments"); n != 1 {
			t.Errorf("header kanonis terpasang %d kali, mau tepat 1:\n%q", n, konten)
		}
		if !sudahMemuatKeyEnv(konten) {
			t.Errorf("hasil sinkronisasi tidak dinilai memuat:\n%q", konten)
		}
	})

	t.Run("pola-case-mati-kanonis-dipasang", func(t *testing.T) {
		awal := "#!/bin/bash\ncase x in y) . " + K + ";; esac\nexport FOO_PENGGUNA=bar\n"
		konten := sinkronDanBaca(t, awal)
		if n := strings.Count(konten, "# Route-X Personal AI Gateway - CLI Environments"); n != 1 {
			t.Errorf("header kanonis terpasang %d kali, mau tepat 1:\n%q", n, konten)
		}
		if !sudahMemuatKeyEnv(konten) {
			t.Errorf("hasil sinkronisasi tidak dinilai memuat:\n%q", konten)
		}
	})

	t.Run("penghenti-latar-tidak-dipasang", func(t *testing.T) {
		pemuat := ". " + K
		awal := "#!/bin/bash\nexit 0 &\n" + pemuat + "\nexport FOO_PENGGUNA=bar\n"
		konten := sinkronDanBaca(t, awal)
		if strings.Contains(konten, "# Route-X Personal AI Gateway") {
			t.Errorf("header kanonis dipasang padahal pemuat sah terhalang penghenti latar:\n%q", konten)
		}
		if n := strings.Count(konten, pemuat); n != 1 {
			t.Errorf("baris pemuat pengguna muncul %d kali, mau tepat 1:\n%q", n, konten)
		}
		if !strings.Contains(konten, "export FOO_PENGGUNA=bar") {
			t.Errorf("isi pengguna hilang:\n%q", konten)
		}
	})
}
