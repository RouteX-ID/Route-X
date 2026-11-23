package cliconfig

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

// FASE 40 — MR-A: penilai pemuat menjadi PENILAI EKSEKUSI-
// BERSYARAT MINIMAL (B-762 short-circuit, B-763 klausa,
// B-764 eval, B-765 awalan fd). Penguncinya adalah korpus
// tekanan Putaran Bersih #27 (W1): 35 bentuk perluasan yang
// benar-benar di-source bash (cases-perluasan.json +
// perbandingan-perluasan.tsv di evidence-W1 putaran itu),
// ditambah 54 bentuk Fase 39 yang tetap dikunci test lamanya.

// kasusPerluasanPemuat adalah satu baris korpus perluasan
// W1 (testdata/oracle_keyenv_perluasan_fase40.json).
type kasusPerluasanPemuat struct {
	ID      string `json:"id"`
	Content string `json:"content"`
	// Memuat: vonis MODEL Fase 40 yang dikunci test ini.
	Memuat bool `json:"memuat"`
	// Bash: vonis oracle — bash sungguhan memuat key.env
	// kita ke shell pemanggil pada setup W1.
	Bash bool `json:"bash"`
	// Catatan: wajib terisi tepat pada kasus yang vonis
	// modelnya berbeda dari bash (divergensi yang
	// dinyatakan); kosong = model dan bash sepakat.
	Catatan string `json:"catatan"`
}

// TestFase40OraclePerluasanPemuat — ke-35 bentuk korpus
// perluasan harus dinilai penilai produk persis seperti
// vonis model yang dikunci; himpunan divergensi terhadap
// bash harus TEPAT yang bercatatan (divergensi baru tanpa
// pernyataan akan menggagalkan test ini).
func TestFase40OraclePerluasanPemuat(t *testing.T) {
	mentah, err := os.ReadFile("testdata/oracle_keyenv_perluasan_fase40.json")
	if err != nil {
		t.Fatalf("membaca korpus perluasan: %v", err)
	}
	var kasus []kasusPerluasanPemuat
	if err := json.Unmarshal(mentah, &kasus); err != nil {
		t.Fatalf("mengurai korpus perluasan: %v", err)
	}
	if len(kasus) != 35 {
		t.Fatalf("korpus perluasan memuat %d kasus, mau 35 (tabel W1 apa adanya)", len(kasus))
	}
	for _, tc := range kasus {
		if got := sudahMemuatKeyEnv(tc.Content); got != tc.Memuat {
			t.Errorf("%s: sudahMemuatKeyEnv(%q) = %v, vonis model Fase 40 %v (bash %v)", tc.ID, tc.Content, got, tc.Memuat, tc.Bash)
		}
		if (tc.Memuat != tc.Bash) != (tc.Catatan != "") {
			t.Errorf("%s: divergensi model-vs-bash harus tepat yang bercatatan (memuat=%v bash=%v catatan=%q)", tc.ID, tc.Memuat, tc.Bash, tc.Catatan)
		}
	}
}

// TestFase40RantaiDanKlausa — bentuk rantai/klausa di luar
// korpus W1 yang mengunci semantik model Fase 40 dari dua
// arah (cabang hidup oleh nilai yang dikenal, cabang mati
// oleh nilai yang dikenal, kondisi nonliteral = batas yang
// tetap dihitung).
func TestFase40RantaiDanKlausa(t *testing.T) {
	kunci := `"$HOME/.routex/key.env"`
	kasus := []struct {
		nama   string
		konten string
		memuat bool
	}{
		{"dan-benar", "true && . " + kunci + "\n", true},
		{"atau-salah", "false || . " + kunci + "\n", true},
		{"dan-titik", ". " + kunci + " && echo ok\n", true},
		{"rantai-tiga-mati-di-tengah", "true && false && . " + kunci + "\n", false},
		{"rantai-campur-tak-dikenal", "false || perintah-asing && . " + kunci + "\n", true},
		{"negasi-salah", "! false && . " + kunci + "\n", true},
		{"negasi-benar-atau", "! true || . " + kunci + "\n", true},
		{"negasi-salah-atau", "! false || . " + kunci + "\n", false},
		{"kondisi-di-posisi-kondisi", "if . " + kunci + "; then echo ok; fi\n", true},
		{"if-else-hidup", "if false; then echo; else . " + kunci + "; fi\n", true},
		{"if-else-mati", "if true; then echo; else . " + kunci + "; fi\n", false},
		{"elif-rantai", "if false; then echo; elif true; then . " + kunci + "; else echo; fi\n", true},
		{"elif-else", "if false; then echo; elif false; then echo; else . " + kunci + "; fi\n", true},
		{"until-salah", "until false; do . " + kunci + "; done\n", true},
		{"while-benar", "while true; do . " + kunci + "; break; done\n", true},
		{"for-ada-isi", "for i in a b; do . " + kunci + "; done\n", true},
		{"for-tanpa-in", "for i; do . " + kunci + "; done\n", true},
		{"klausa-bersarang-mati", "if true; then if false; then . " + kunci + "; fi; fi\n", false},
		{"fungsi-dipanggil-di-cabang-mati", "muat() { . " + kunci + "; }\nfalse && muat\n", false},
		{"fungsi-dipanggil-di-cabang-hidup", "muat() { . " + kunci + "; }\ntrue && muat\n", true},
		{"eval-dua-argumen", "eval . " + kunci + "\n", true},
		{"eval-bersarang", "eval \"eval \\\". \\\\\\\"$HOME/.routex/key.env\\\\\\\"\\\"\"\n", true},
		{"heredoc-strip-tab", "cat <<-EOF\n\t. " + kunci + "\n\tEOF\n", false},
		{"heredoc-lalu-perintah-sebaris", "cat <<EOF; . " + kunci + "\nbadan\nEOF\n", true},
	}
	for _, tc := range kasus {
		if got := sudahMemuatKeyEnv(tc.konten); got != tc.memuat {
			t.Errorf("%s: sudahMemuatKeyEnv(%q) = %v, mau %v", tc.nama, tc.konten, got, tc.memuat)
		}
	}
}

// TestFase40JalurNyataPemuatBersyarat — kasus jalur-nyata
// Putaran Bersih #27 (J1/J5 untuk arah mati; J2/J4 untuk
// arah yang kini dikenali) lewat syncGlobalEnvScript
// sungguhan: bentuk yang TIDAK memuat di bash tidak boleh
// menghalangi pemasangan pemuat kanonis; bentuk yang
// memuat tidak boleh digandakan.
func TestFase40JalurNyataPemuatBersyarat(t *testing.T) {
	t.Run("tidak-memuat-dipasangi-kanonis", func(t *testing.T) {
		kasus := []struct{ nama, awal string }{
			// J1 PB#27: idiom fallback — other.sh yang ada
			// membuat cabang key.env tak pernah berjalan.
			{"fallback-atau", "#!/bin/bash\n. \"$HOME/other.sh\" || . \"$HOME/.routex/key.env\"\nexport FOO_PENGGUNA=bar\n"},
			// J5 PB#27: badan if false tak pernah berjalan.
			{"if-salah", "#!/bin/bash\nif false; then . \"$HOME/.routex/key.env\"; fi\nexport FOO_PENGGUNA=bar\n"},
			// Badan heredoc bukan kode.
			{"heredoc", "#!/bin/bash\ncat <<EOF\n. \"$HOME/.routex/key.env\"\nEOF\nexport FOO_PENGGUNA=bar\n"},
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
				// Hitungan per baris hanya bermakna bila
				// baris asal bukan pemuat bahkan sebagai
				// baris lepas; badan heredoc memang baris
				// pemuat lepas — yang menilainya bukan
				// pemuat adalah konteks heredocnya, dan itu
				// hanya terlihat penilai skrip utuh di atas.
				if tc.nama != "heredoc" {
					if n := hitungPemuatAktif(konten); n != 1 {
						t.Errorf("pemuat kanonis aktif terpasang %d kali, mau tepat 1:\n%q", n, konten)
					}
				}
				if !strings.Contains(konten, "export FOO_PENGGUNA=bar") {
					t.Errorf("isi pengguna hilang:\n%q", konten)
				}
			})
		}
	})

	t.Run("memuat-tidak-digandakan", func(t *testing.T) {
		kasus := []struct{ nama, awal, pemuat string }{
			{"penjaga-dan", "#!/bin/bash\n[[ -f \"$HOME/.routex/key.env\" ]] && . \"$HOME/.routex/key.env\"\nexport FOO_PENGGUNA=bar\n", ". \"$HOME/.routex/key.env\""},
			{"titik-atau-benar", "#!/bin/bash\n. \"$HOME/.routex/key.env\" || true\nexport FOO_PENGGUNA=bar\n", ". \"$HOME/.routex/key.env\" || true"},
			// J4 PB#27: eval berargumen string harfiah.
			{"eval-harfiah", "#!/bin/bash\neval \". \\\"$HOME/.routex/key.env\\\"\"\nexport FOO_PENGGUNA=bar\n", "eval \". \\\"$HOME/.routex/key.env\\\"\""},
			// J2 PB#27: awalan pengalihan fd bernomor.
			{"alih-depan-fd", "#!/bin/bash\n2>/dev/null . \"$HOME/.routex/key.env\"\nexport FOO_PENGGUNA=bar\n", "2>/dev/null . \"$HOME/.routex/key.env\""},
			{"if-benar", "#!/bin/bash\nif true; then . \"$HOME/.routex/key.env\"; fi\nexport FOO_PENGGUNA=bar\n", ". \"$HOME/.routex/key.env\""},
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
