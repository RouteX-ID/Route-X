package cliconfig

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

// FASE 39 — MR-A: penulisan ulang penilaian baris pemuat
// key.env sebagai PENILAIAN ARGUMEN (B-747…B-751). Pengunci
// utamanya BUKAN bentuk yang dibayangkan fase ini, melainkan
// tabel oracle bash sungguhan Putaran Bersih #26 (W1): 54
// bentuk baris yang benar-benar di-source bash, dan vonisnya
// dicatat dari perilaku bash itu sendiri.

// kasusOraclePemuat adalah satu baris tabel oracle W1
// (testdata/oracle_keyenv_fase39.json — salinan apa adanya
// dari putaran-bersih26/evidence-W1/cases.json ditambah vonis
// oracle dari perbandingan.tsv di sana).
type kasusOraclePemuat struct {
	ID      string `json:"id"`
	Content string `json:"content"`
	// Memuat: vonis oracle — bash sungguhan memuat key.env
	// KITA ke shell pemanggil. D06-asli-plus-bak bernilai
	// true walau penanda akhir oracle-nya .bak: baris
	// pertamanya memuat key.env kita dan baris .bak
	// sesudahnya tidak membatalkannya (W1 menilai jawaban
	// produk true "sepakat" untuk kasus ini).
	Memuat bool `json:"memuat"`
}

// TestFase39OraclePemuatKeyEnv — kelima-lima-puluh-empat
// bentuk tabel oracle harus sepakat dengan oracle: penilai
// produk (sudahMemuatKeyEnv atas isi berkas) mengembalikan
// persis vonis bash untuk setiap bentuk.
func TestFase39OraclePemuatKeyEnv(t *testing.T) {
	mentah, err := os.ReadFile("testdata/oracle_keyenv_fase39.json")
	if err != nil {
		t.Fatalf("membaca tabel oracle: %v", err)
	}
	var kasus []kasusOraclePemuat
	if err := json.Unmarshal(mentah, &kasus); err != nil {
		t.Fatalf("mengurai tabel oracle: %v", err)
	}
	if len(kasus) != 54 {
		t.Fatalf("tabel oracle memuat %d kasus, mau 54 (tabel W1 apa adanya)", len(kasus))
	}
	for _, tc := range kasus {
		if got := sudahMemuatKeyEnv(tc.Content); got != tc.Memuat {
			t.Errorf("%s: sudahMemuatKeyEnv(%q) = %v, vonis oracle %v", tc.ID, tc.Content, got, tc.Memuat)
		}
	}
}

// TestFase39JalurNyataPemuatRusakDiperbaiki — kasus jalur-
// nyata PB26-01/02: bentuk pemuat yang TIDAK berfungsi di
// bash (CRLF, .bak, kuotip-tunggal) tidak boleh menghalangi
// pemasangan pemuat kanonis — sesudah sinkronisasi, berkas
// memuat pemuat kanonis tepat satu dan isi pengguna lestari.
func TestFase39JalurNyataPemuatRusakDiperbaiki(t *testing.T) {
	kasus := []struct {
		nama string
		awal string
	}{
		// CRLF di seluruh berkas, termasuk baris pemuatnya:
		// di bash argumennya bernama "key.env\r" — bukan
		// pemuat (oracle D02 + jalur nyata PB26-01).
		{"crlf", "#!/bin/bash\r\nexport FOO_PENGGUNA=bar\r\n. \"$HOME/.routex/key.env\"\r\n"},
		// Pemuat diganti nama menjadi cadangan .bak
		// (oracle P03 + jalur nyata PB26-01).
		{"bak", "#!/bin/bash\n. \"$HOME/.routex/key.env.bak\"\nexport FOO_PENGGUNA=bar\n"},
		// Kuotip tunggal mematikan ekspansi $HOME
		// (oracle S06 + jalur nyata PB26-02).
		{"kuotip-tunggal", "#!/bin/bash\n. '$HOME/.routex/key.env'\nexport FOO_PENGGUNA=bar\n"},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			konten := sinkronDanBaca(t, tc.awal)
			if n := hitungPemuatAktif(konten); n != 1 {
				t.Errorf("pemuat kanonis aktif terpasang %d kali, mau tepat 1:\n%q", n, konten)
			}
			if !sudahMemuatKeyEnv(konten) {
				t.Errorf("hasil sinkronisasi tidak dinilai memuat oleh penilai baru:\n%q", konten)
			}
			if !strings.Contains(konten, "export FOO_PENGGUNA=bar") {
				t.Errorf("isi pengguna hilang:\n%q", konten)
			}
		})
	}
}

// TestFase39JalurNyataPemuatSahTidakDigandakan — bentuk
// pemuat sah yang baru dikenali penilai argumen (pembungkus
// dan posisi perintah lain, B-751) TIDAK digandakan dan
// header kanonis TIDAK dipasang ulang di atasnya.
func TestFase39JalurNyataPemuatSahTidakDigandakan(t *testing.T) {
	kasus := []struct {
		nama   string
		awal   string
		pemuat string
	}{
		{"command", "#!/bin/bash\ncommand . \"$HOME/.routex/key.env\"\nexport FOO_PENGGUNA=bar\n", "command . \"$HOME/.routex/key.env\""},
		{"builtin", "#!/bin/bash\nbuiltin . \"$HOME/.routex/key.env\"\nexport FOO_PENGGUNA=bar\n", "builtin . \"$HOME/.routex/key.env\""},
		{"awalan-penetapan", "#!/bin/bash\nFOO=1 . \"$HOME/.routex/key.env\"\nexport FOO_PENGGUNA=bar\n", "FOO=1 . \"$HOME/.routex/key.env\""},
		{"case", "#!/bin/bash\ncase a in a) . \"$HOME/.routex/key.env\";; esac\nexport FOO_PENGGUNA=bar\n", ". \"$HOME/.routex/key.env\""},
		{"fungsi-dipanggil", "#!/bin/bash\nmuat() { . \"$HOME/.routex/key.env\"; }\nmuat\nexport FOO_PENGGUNA=bar\n", ". \"$HOME/.routex/key.env\""},
		{"ejaan-normalisasi", "#!/bin/bash\n. \"$HOME/.routex//key.env\"\nexport FOO_PENGGUNA=bar\n", ". \"$HOME/.routex//key.env\""},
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
}
