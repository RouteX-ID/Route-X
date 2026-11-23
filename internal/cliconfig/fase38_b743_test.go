package cliconfig

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// FASE 38 — MR-A: penutup gerbang env (B-743). Gerbang
// keberadaan pemuat pada cabang ganti-baris shebang
// syncGlobalEnvScript dulu `strings.Contains(existing,
// "key.env")` — tertipu penyebutan string itu di komentar atau
// nilai ekspor sehingga baris pemuat SUNGGUHAN tak pernah
// terpasang tetapi Configure melaporkan sukses
// (sukses-tanpa-fungsi, residu B-736 dari Putaran Bersih #25,
// probe W1 S12/S13/S14). Gerbang kini menguji baris pemuat
// sungguhan lewat sudahMemuatKeyEnv.

// sinkronDanBaca menjalankan syncGlobalEnvScript atas cli-env.sh
// berisi awal dan mengembalikan isi akhirnya.
func sinkronDanBaca(t *testing.T, awal string) string {
	t.Helper()
	home := t.TempDir()
	dir := filepath.Join(home, ".routex")
	if err := os.MkdirAll(dir, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "cli-env.sh"), []byte(awal), 0644); err != nil {
		t.Fatal(err)
	}
	mgr, def := manajerDanDef(t, "opencode")
	if err := mgr.syncGlobalEnvScript(home, def, map[string]string{"OPENCODE_API_KEY": "GANTI_kunci"}); err != nil {
		t.Fatalf("syncGlobalEnvScript: %v", err)
	}
	data, err := os.ReadFile(filepath.Join(dir, "cli-env.sh"))
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

const barisPemuatKanonis = ". \"$HOME/.routex/key.env\""

// hitungPemuatAktif menghitung baris pemuat SUNGGUHAN (penilaian
// barisMemuatKeyEnv per baris) — penyebutan di komentar tidak
// dihitung, walau teksnya sama.
func hitungPemuatAktif(konten string) int {
	n := 0
	for _, baris := range strings.Split(konten, "\n") {
		if barisMemuatKeyEnv(baris) {
			n++
		}
	}
	return n
}

// TestB743PenyebutanKeyEnvBukanPemuat — S12/S13 dan variannya:
// penyebutan "key.env" yang BUKAN baris pemuat tidak boleh
// menghalangi pemasangan pemuat.
func TestB743PenyebutanKeyEnvBukanPemuat(t *testing.T) {
	kasus := []struct {
		nama string
		awal string
	}{
		// S12: shebang berargumen + komentar menyebut key.env.
		{"S12-komentar-shebang-berargumen", "#!/bin/bash -e\n# catatan soal key.env di sini\nexport FOO_PENGGUNA=bar\n"},
		// S13: shebang polos + komentar menyebut key.env.
		{"S13-komentar-shebang-polos", "#!/bin/bash\n# catatan soal key.env di sini\nexport FOO_PENGGUNA=bar\n"},
		// Penyebutan di nilai ekspor tak terkait.
		{"nilai-ekspor", "#!/bin/bash\nexport SUMBER=key.env\nexport FOO_PENGGUNA=bar\n"},
		// Baris pemuat yang DIKOMENTARI tidak memuat apa pun.
		{"pemuat-dikomentari", "#!/bin/bash\n# . \"$HOME/.routex/key.env\"\nexport FOO_PENGGUNA=bar\n"},
		// Baris pemeriksa keberadaan tanpa perintah muat:
		// pemuat hilang separuh, wajib diperbaiki.
		{"pemeriksa-tanpa-muat", "#!/bin/bash\nif [ -f \"$HOME/.routex/key.env\" ]; then\n    echo ada\nfi\nexport FOO_PENGGUNA=bar\n"},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			konten := sinkronDanBaca(t, tc.awal)
			if !strings.HasPrefix(konten, "#!/bin/bash\n") {
				t.Errorf("baris shebang tidak diganti header kanonis:\n%q", konten)
			}
			if n := hitungPemuatAktif(konten); n != 1 {
				t.Errorf("pemuat key.env aktif terpasang %d kali, mau tepat 1 (sukses-tanpa-fungsi B-743):\n%q", n, konten)
			}
			if !strings.Contains(konten, "export FOO_PENGGUNA=bar") {
				t.Errorf("isi pengguna hilang:\n%q", konten)
			}
			if !strings.Contains(konten, "BEGIN ROUTE-X OPENCODE") {
				t.Errorf("blok marker tool tidak ditambahkan:\n%q", konten)
			}
		})
	}
}

// TestB743PemuatSungguhanTidakDigandakan — S14 dan variannya:
// baris pemuat yang benar-benar memuat key.env (bentuk kanonis
// yang dipasang fungsi ini sendiri, bentuk `source` kustom, dan
// bentuk satu-baris &&) TIDAK digandakan dan header TIDAK
// dipasang ulang di atasnya.
func TestB743PemuatSungguhanTidakDigandakan(t *testing.T) {
	headerKanonis := "#!/bin/bash\n# Route-X Personal AI Gateway - CLI Environments\n# Muat skrip ini dengan: source ~/.routex/cli-env.sh\n\nif [ -f \"$HOME/.routex/key.env\" ]; then\n    . \"$HOME/.routex/key.env\"\nfi\n\n"
	kasus := []struct {
		nama      string
		awal      string
		pemuat    string // baris pemuat yang wajib tetap tepat satu
		larangBar string // teks yang tidak boleh muncul (header dipasang ulang)
	}{
		// S14: header kanonis utuh dari sinkronisasi sebelumnya.
		{"S14-header-kanonis", headerKanonis + "export FOO_PENGGUNA=bar\n", barisPemuatKanonis, ""},
		// Pemuat kustom berbentuk source: berfungsi, jangan diganggu.
		{"source-kustom", "#!/bin/bash\nsource \"$HOME/.routex/key.env\"\nexport FOO_PENGGUNA=bar\n", "source \"$HOME/.routex/key.env\"", "# Route-X Personal AI Gateway"},
		// Pemuat satu baris dengan &&.
		{"satu-baris-dan", "#!/bin/bash\n[ -f \"$HOME/.routex/key.env\" ] && . \"$HOME/.routex/key.env\"\nexport FOO_PENGGUNA=bar\n", barisPemuatKanonis, "# Route-X Personal AI Gateway"},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			konten := sinkronDanBaca(t, tc.awal)
			if n := strings.Count(konten, tc.pemuat); n != 1 {
				t.Errorf("baris pemuat %q muncul %d kali, mau tepat 1:\n%q", tc.pemuat, n, konten)
			}
			if tc.larangBar != "" && strings.Contains(konten, tc.larangBar) {
				t.Errorf("header kanonis dipasang ulang di atas pemuat yang sudah berfungsi:\n%q", konten)
			}
			if !strings.Contains(konten, "export FOO_PENGGUNA=bar") {
				t.Errorf("isi pengguna hilang:\n%q", konten)
			}
			if !strings.Contains(konten, "BEGIN ROUTE-X OPENCODE") {
				t.Errorf("blok marker tool tidak ditambahkan:\n%q", konten)
			}
		})
	}
}

// TestB743PenilaiBarisPemuat — penilaian unit barisMemuatKeyEnv
// atas bentuk-bentuk tepi yang tidak dijangkau kasus berkas.
func TestB743PenilaiBarisPemuat(t *testing.T) {
	kasus := []struct {
		baris string
		mau   bool
	}{
		{". \"$HOME/.routex/key.env\"", true},
		{"    . \"$HOME/.routex/key.env\"", true},
		{"source \"$HOME/.routex/key.env\"", true},
		{". $HOME/.routex/key.env", true},
		{"then . \"$HOME/.routex/key.env\"", true},
		{"[ -f \"$HOME/.routex/key.env\" ] && . \"$HOME/.routex/key.env\"", true},
		{"# . \"$HOME/.routex/key.env\"", false},
		{"# catatan soal key.env di sini", false},
		{"export SUMBER=key.env", false},
		{"export SUMBER=\"$HOME/.routex/key.env\"", false},
		{"if [ -f \"$HOME/.routex/key.env\" ]; then", false},
		{"echo \". \\\"$HOME/.routex/key.env\\\"\"", false},
		{". \"$HOME/.routex/cli-env.sh\"", false},
		{". \"$HOME/cadangan/key.env\"", false},
		{"", false},
	}
	for _, tc := range kasus {
		if got := barisMemuatKeyEnv(tc.baris); got != tc.mau {
			t.Errorf("barisMemuatKeyEnv(%q) = %v, mau %v", tc.baris, got, tc.mau)
		}
	}
}
