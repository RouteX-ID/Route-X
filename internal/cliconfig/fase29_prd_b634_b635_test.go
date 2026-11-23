package cliconfig

// fase29_prd_b634_b635_test.go — pengunci Fase 29 PR-D (cliconfig
// B-635 + rider B-634).
//
// B-635: berkas YAML CRLF — kunci yang ditempel/disispkan ditulis
// penulis dengan pemisah "\n" baku, mencampur pemisah garis
// keluaran (tempel aider = 1 CRLF + 2 LF, goose = 1 CRLF + 3 LF,
// hermes = 1 CRLF + 6 LF; sisip-sebelum-penanda aider = 2 CRLF +
// 2 LF). Perbaikan: baris BARU yang ditulis penulis (tempel,
// sisip, blok) mewarisi pemisah DOMINAN berkas asal — CRLF bila
// berkas didominasi CRLF — sementara baris yang diganti di tempat
// tetap mewarisi pemisah asalnya sendiri (B-588/B-544, sudah
// benar). Keputusan tertulis atas pemisah tersembunyi pada baris
// yang diganti: bila pemisah asal baris itu sendiri pemisah
// tersembunyi (LS dalam probe), baris pengganti berakhiran LS
// sementara sisanya CRLF — itu BUKAN campuran yang diperbaiki
// B-635, melainkan pelestarian pemisah asal per B-588; B-635
// sengaja TIDAK menormalkan pemisah baris pengganti ke dominan,
// karena normalisasi itu akan membalik prinsip B-588
// (mempertahankan akhir baris asal). Kasus itu dikunci di
// TestB635GantiPemisahTersembunyiTerdokumentasi.
//
// B-634 (rider, perilaku BATAS SAH — tanpa perubahan perilaku):
// penggantian nilai terkelola secara inheren membuang nilai lama
// apa pun kesahihannya — Configure sukses atas masukan yang
// satu-satunya ketidak-sahihannya terletak di dalam nilai
// terkelola yang diganti (kasus PB16-7), sementara ketidak-sahan
// yang sama di kunci TAK-terkelola tetap ditolak jujur (kontrol
// negatif). Dokumentasi batasnya hidup di komentar
// perbaruiYAMLTopLevel / susunBlokModelHermes; test di sini
// menguncinya sebagai test kontrol. Semantik pemuat dibuktikan
// dengan oracle PyYAML sungguhan sebelum test ditulis: tiap
// bentuk masukan di bawah DITOLAK yaml.safe_load (ParserError /
// ConstructorError / ScannerError / ReaderError), kecuali bentuk
// "..." di dalam aliran SATU-baris ("[a, ...]") yang ternyata
// DITERIMA PyYAML — bentuk yang dipakai di sini adalah "..."
// kolom-0 di dalam aliran MULTI-baris, yang ditolak PyYAML
// (ParserError "while parsing a flow node").
//
// Semua test end-to-end memanggil applyToolSpecificConfig — jalur
// Configure sungguhan — lewat pembantu terapkanPRD.

import (
	"os"
	"strings"
	"testing"
)

// hitungPemisahB635 menghitung kemunculan tiap pemisah garis
// pada keluaran ("" = baris terakhir tanpa pemisah, bukan
// pemisah).
func hitungPemisahB635(konten string) map[string]int {
	hitung := map[string]int{}
	for _, b := range pecahBarisBerpemisaahYAML(konten) {
		if b.pem != "" {
			hitung[b.pem]++
		}
	}
	return hitung
}

// nyatakanSemuaCRLFB635 menegaskan keluaran hanya memakai
// pemisah CRLF (plus baris terakhir tanpa pemisah).
func nyatakanSemuaCRLFB635(t *testing.T, konten string) {
	t.Helper()
	hitung := hitungPemisahB635(konten)
	if hitung["\r\n"] == 0 {
		t.Errorf("keluaran tidak memuat satu pun CRLF:\n%q", konten)
	}
	for pem, n := range hitung {
		if pem != "\r\n" {
			t.Errorf("keluaran memuat %d pemisah %q, mau semuanya CRLF:\n%q", n, pem, konten)
		}
	}
}

// nyatakanSemuaLFB635 menegaskan keluaran hanya memakai pemisah
// LF (plus baris terakhir tanpa pemisah).
func nyatakanSemuaLFB635(t *testing.T, konten string) {
	t.Helper()
	hitung := hitungPemisahB635(konten)
	if hitung["\n"] == 0 {
		t.Errorf("keluaran tidak memuat satu pun LF:\n%q", konten)
	}
	for pem, n := range hitung {
		if pem != "\n" {
			t.Errorf("keluaran memuat %d pemisah %q, mau semuanya LF:\n%q", n, pem, konten)
		}
	}
}

// periksaNilaiEfektifB635 memeriksa nilai terkelola efektif dan
// kunci pengguna sesudah Configure atas keluaran; adaLainnya
// false untuk berkas yang memang tidak memuat kunci pengguna
// (berkas baru).
func periksaNilaiEfektifB635(t *testing.T, tool, konten string, adaLainnya bool) {
	t.Helper()
	doc := uraiYAMLUji(t, konten)
	if adaLainnya && doc["lainnya"] != 1 {
		t.Errorf("kunci pengguna 'lainnya' hilang/berubah: %v\n%s", doc["lainnya"], konten)
	}
	switch tool {
	case "hermes":
		blok, _ := doc["model"].(map[string]any)
		if blok["default"] != "model-baru" {
			t.Errorf("model.default = %v, mau model-baru:\n%s", blok["default"], konten)
		}
		if n := hitungHeaderModelHermes(konten); n != 1 {
			t.Errorf("keluaran memuat %d header model:, mau 1:\n%s", n, konten)
		}
	case "aider":
		if doc["model"] != "openai/model-baru" {
			t.Errorf("model = %v, mau openai/model-baru:\n%s", doc["model"], konten)
		}
	default: // goose
		if doc["GOOSE_MODEL"] != "model-baru" {
			t.Errorf("GOOSE_MODEL = %v, mau model-baru:\n%s", doc["GOOSE_MODEL"], konten)
		}
	}
}

// terapkanDuaKaliB635 menjalankan Configure dua kali dan
// mengembalikan isi berkas sesudah tiap lari (untuk kunci
// byte-stabil double-Configure).
func terapkanDuaKaliB635(t *testing.T, home, tool string) (pertama, kedua string) {
	t.Helper()
	jalur := jalurKonfigB559(home, tool)
	if err := terapkanPRD(t, home, tool, ""); err != nil {
		t.Fatalf("applyToolSpecificConfig %s (lari 1): %v", tool, err)
	}
	pertama = bacaBerkasUji(t, jalur)
	if err := terapkanPRD(t, home, tool, ""); err != nil {
		t.Fatalf("applyToolSpecificConfig %s (lari 2): %v", tool, err)
	}
	kedua = bacaBerkasUji(t, jalur)
	return pertama, kedua
}

// kasusB635 adalah satu skenario sapuan B-635: masukan CRLF ×
// tool × jalur penulis (tempel / sisip / ganti / blok-baru).
var kasusB635 = []struct {
	nama    string
	tool    string
	masukan string // seluruhnya CRLF
}{
	{"tempel/aider", "aider", "lainnya: 1\r\n"},
	{"tempel/goose", "goose", "lainnya: 1\r\n"},
	{"tempel/hermes-blok-baru", "hermes", "lainnya: 1\r\n"},
	{"sisip-sebelum-penanda/aider", "aider", "lainnya: 1\r\n...\r\n"},
	{"sisip-sebelum-penanda/goose", "goose", "lainnya: 1\r\n...\r\n"},
	{"sisip-sebelum-penanda/hermes-blok-baru", "hermes", "lainnya: 1\r\n...\r\n"},
	{"ganti/aider", "aider", "openai-api-base: http://lama\r\nmodel: lama\r\nlainnya: 1\r\n"},
	{"ganti/goose", "goose", "GOOSE_PROVIDER: openai\r\nGOOSE_MODEL: lama\r\nOPENAI_HOST: http://lama\r\nlainnya: 1\r\n"},
	{"ganti/hermes-blok-gabung", "hermes", "model:\r\n  provider: custom\r\n  default: lama\r\n  base_url: http://lama\r\n  api_mode: chat_completions\r\nlainnya: 1\r\n"},
}

// TestB635BerkasCRLFSemuaPemisahCRLF adalah pengunci B-635:
// atas berkas CRLF, sesudah Configure SEMUA pemisah garis
// keluaran harus CRLF — termasuk kasus tempel,
// sisip-sebelum-penanda, dan blok baru Hermes — dan
// double-Configure byte-stabil. Sebelum perbaikan, kasus
// tempel/sisip/blok-baru mencampur LF (aider 1 CRLF + 2 LF,
// goose 1 CRLF + 3 LF, hermes 1 CRLF + 6 LF; sisip aider
// 2 CRLF + 2 LF).
func TestB635BerkasCRLFSemuaPemisahCRLF(t *testing.T) {
	for _, tc := range kasusB635 {
		t.Run(tc.nama, func(t *testing.T) {
			home := t.TempDir()
			jalur := jalurKonfigB559(home, tc.tool)
			tulisBerkasPRD(t, jalur, []byte(tc.masukan))

			pertama, kedua := terapkanDuaKaliB635(t, home, tc.tool)
			nyatakanSemuaCRLFB635(t, pertama)
			periksaNilaiEfektifB635(t, tc.tool, pertama, true)
			if pertama != kedua {
				t.Errorf("double-Configure tidak byte-stabil:\npertama: %q\nkedua:   %q", pertama, kedua)
			}
		})
	}
}

// TestB635DominanCRLFBarisBaruCRLF mengunci pemisah DOMINAN:
// berkas yang didominasi CRLF (2 CRLF + 1 LF) menempelkan
// kunci baru dengan CRLF, sementara baris LF asal yang
// dipertahankan tetap LF (satu-satunya LF di keluaran).
func TestB635DominanCRLFBarisBaruCRLF(t *testing.T) {
	home := t.TempDir()
	jalur := jalurKonfigB559(home, "aider")
	tulisBerkasPRD(t, jalur, []byte("lainnya: 1\r\nfoo: 2\r\ncatatan: x\n"))

	if err := terapkanPRD(t, home, "aider", ""); err != nil {
		t.Fatalf("applyToolSpecificConfig aider: %v", err)
	}
	konten := bacaBerkasUji(t, jalur)
	hitung := hitungPemisahB635(konten)
	if hitung["\n"] != 1 {
		t.Errorf("baris LF asal tidak dipertahankan tepat 1: %v\n%q", hitung, konten)
	}
	if hitung["\r\n"] < 3 {
		t.Errorf("baris baru tidak memakai CRLF dominan: %v\n%q", hitung, konten)
	}
	periksaNilaiEfektifB635(t, "aider", konten, true)
}

// TestB635BerkasLFTetapLF mengunci bahwa perbaikan tidak
// mengubah perilaku berkas LF: baris baru tetap LF dan tidak
// ada CRLF yang diperkenalkan.
func TestB635BerkasLFTetapLF(t *testing.T) {
	for _, tool := range []string{"aider", "goose", "hermes"} {
		t.Run(tool, func(t *testing.T) {
			home := t.TempDir()
			jalur := jalurKonfigB559(home, tool)
			tulisBerkasPRD(t, jalur, []byte("lainnya: 1\n"))

			pertama, kedua := terapkanDuaKaliB635(t, home, tool)
			nyatakanSemuaLFB635(t, pertama)
			periksaNilaiEfektifB635(t, tool, pertama, true)
			if pertama != kedua {
				t.Errorf("double-Configure tidak byte-stabil:\npertama: %q\nkedua:   %q", pertama, kedua)
			}
		})
	}
}

// TestB635BerkasBaruBawaanLF mengunci berkas yang belum ada
// (tanpa pemisah asal apa pun): baris baru memakai "\n" baku.
func TestB635BerkasBaruBawaanLF(t *testing.T) {
	for _, tool := range []string{"aider", "goose", "hermes"} {
		t.Run(tool, func(t *testing.T) {
			home := t.TempDir()
			pertama, kedua := terapkanDuaKaliB635(t, home, tool)
			nyatakanSemuaLFB635(t, pertama)
			periksaNilaiEfektifB635(t, tool, pertama, false)
			if pertama != kedua {
				t.Errorf("double-Configure tidak byte-stabil:\npertama: %q\nkedua:   %q", pertama, kedua)
			}
		})
	}
}

// TestB635GantiPemisahTersembunyiTerdokumentasi mengunci
// keputusan tertulis B-635 atas pemisah tersembunyi pada baris
// yang DIGANTI: berkas didominasi CRLF, tetapi baris kunci
// terkelola yang diganti diakhiri LS — baris pengganti
// berakhiran LS (mewarisi pemisah asalnya per B-588),
// sementara baris tempel (openai-api-base, belum tertulis)
// memakai CRLF dominan dan baris lainnya tetap CRLF.
// Configure sukses, nilai efektif benar, double-Configure
// byte-stabil.
func TestB635GantiPemisahTersembunyiTerdokumentasi(t *testing.T) {
	home := t.TempDir()
	jalur := jalurKonfigB559(home, "aider")
	tulisBerkasPRD(t, jalur, []byte("model: \"lama\"\u2028lainnya: 1\r\nfoo: 2\r\n"))

	pertama, kedua := terapkanDuaKaliB635(t, home, "aider")
	baris := pecahBarisBerpemisaahYAML(pertama)
	pemModel := ""
	for _, b := range baris {
		if strings.HasPrefix(b.teks, "model:") {
			pemModel = b.pem
		}
	}
	if pemModel != "\u2028" {
		t.Errorf("baris pengganti model berakhiran %q, mau LS (pewarisan pemisah asal B-588):\n%q", pemModel, pertama)
	}
	hitung := hitungPemisahB635(pertama)
	if hitung["\u2028"] != 1 || hitung["\r\n"] < 3 {
		t.Errorf("campuran pemisah di luar keputusan: %v\n%q", hitung, pertama)
	}
	if n := hitung["\n"]; n != 0 {
		t.Errorf("keluaran memuat %d LF baku, mau 0:\n%q", n, pertama)
	}
	periksaNilaiEfektifB635(t, "aider", pertama, true)
	if pertama != kedua {
		t.Errorf("double-Configure tidak byte-stabil:\npertama: %q\nkedua:   %q", pertama, kedua)
	}
}

// bentukB634 adalah satu bentuk ketidak-sahan yang — menurut
// oracle PyYAML — ditolak pemuat tujuan, tetapi terletak
// SELURUHNYA di dalam nilai terkelola yang Configure ganti.
var bentukB634 = []struct {
	nama    string
	masukan func(kunci string) string // masukan atas kunci terkelola (aider/goose)
	hermes  string                    // masukan Hermes setara ("" = tidak berlaku)
}{
	{"tag-verbatim-satu-baris",
		func(k string) string { return k + ": !e!foo \"lama\"\nlainnya: 1\n" },
		"model:\n  default: !foo \"lama\"\n  provider: custom\nlainnya: 1\n"},
	{"tag-verbatim-multiline",
		func(k string) string { return k + ": !e!foo \"la\nma\"\nlainnya: 1\n" },
		// Hermes: lanjutan kutip MENJOROK — lanjutan kolom-0
		// sesudah tag verbatim tidak dikenali pelacak skalar
		// (kutipMembukaYAML buta terhadap "!e!foo", lihat
		// temuan sampingan laporan PR) sehingga Configure
		// menolak jujur; bentuk menjorok inilah yang
		// membuktikan batas B-634 untuk sub-kunci Hermes.
		"model:\n  default: !e!foo \"la\n  ma\"\n  provider: custom\nlainnya: 1\n"},
	{"ellipsis-kolom0-dalam-aliran",
		func(k string) string { return k + ": [a,\n...\n b]\nlainnya: 1\n" },
		""},
	{"ellipsis-kolom0-dalam-kutip",
		func(k string) string { return k + ": \"la\n...\nma\"\nlainnya: 1\n" },
		"model:\n  default: \"la\n...\nma\"\n  provider: custom\nlainnya: 1\n"},
	{"VT-dalam-kutip",
		func(k string) string { return k + ": \"la\x0bma\"\nlainnya: 1\n" },
		"model:\n  default: \"la\x0bma\"\n  provider: custom\nlainnya: 1\n"},
	{"FF-sebagai-pemisah",
		func(k string) string { return k + ":\x0c\"la\"\nlainnya: 1\n" },
		""},
	{"duplikat-pertama-invalid",
		func(k string) string { return k + ": !foo \"lama\"\n" + k + ": lama2\nlainnya: 1\n" },
		"model: !foo \"lama\"\nmodel: lama2\nlainnya: 1\n"},
}

// kunciTerkelolaB634 memetakan tool ke kunci terkelola
// tingkat-atasnya (aider/goose) yang dipakai bentuk masukan.
func kunciTerkelolaB634(tool string) string {
	if tool == "aider" {
		return "model"
	}
	return "GOOSE_MODEL"
}

// TestB634NilaiTerkelolaInvalidDiperbaikiSenyap adalah test
// kontrol B-634 (BATAS SAH): Configure SUKSES atas masukan
// yang satu-satunya ketidak-sahihannya terletak di dalam nilai
// terkelola yang diganti — keluaran sah, nilai efektif benar,
// kunci pengguna utuh, dan jejak nilai lama yang tak-sah
// hilang dari keluaran.
func TestB634NilaiTerkelolaInvalidDiperbaikiSenyap(t *testing.T) {
	for _, bentuk := range bentukB634 {
		for _, tool := range []string{"aider", "goose", "hermes"} {
			masukan := ""
			if tool == "hermes" {
				if bentuk.hermes == "" {
					continue
				}
				masukan = bentuk.hermes
			} else {
				masukan = bentuk.masukan(kunciTerkelolaB634(tool))
			}
			t.Run(bentuk.nama+"/"+tool, func(t *testing.T) {
				home := t.TempDir()
				jalur := jalurKonfigB559(home, tool)
				tulisBerkasPRD(t, jalur, []byte(masukan))

				if err := terapkanPRD(t, home, tool, ""); err != nil {
					t.Fatalf("applyToolSpecificConfig %s menolak masukan yang ketidak-sahihannya hanya di nilai terkelola (B-634, batas sah): %v\nmasukan: %q", tool, err, masukan)
				}
				konten := bacaBerkasUji(t, jalur)
				periksaNilaiEfektifB635(t, tool, konten, true)
				for _, jejak := range []string{"!foo", "!e!foo", "\x0b", "\x0c"} {
					if strings.Contains(konten, jejak) {
						t.Errorf("jejak nilai lama tak-sah %q masih di keluaran:\n%q", jejak, konten)
					}
				}
				for _, b := range pecahBarisYAML(konten) {
					if b == "..." {
						t.Errorf("baris penanda '...' dari nilai lama tertinggal di keluaran:\n%q", konten)
					}
				}
			})
		}
	}
}

// TestB634InvalidDiKunciTakterkelolaDitolakJujur adalah
// kontrol negatif B-634: ketidak-sahan yang SAMA di kunci
// tak-terkelola tetap ditolak jujur — Configure gagal dan
// berkas tidak berubah. Catatan nuansa: kontrol tag memakai
// bentuk VERBATIM "!e!foo", bukan tag lokal "!foo" —
// yaml.v3 (pengurai verifikasi) mentoleransi tag lokal tak
// dikenal (didekode sebagai string), sehingga "!foo" di kunci
// tak-terkelola pun lolos verifikasi; hanya tag verbatim
// bertangkai tak-terdefinisi yang ditolaknya ("found undefined
// tag handle"). PyYAML menolak KEDUA bentuk itu, jadi selisih
// ini adalah batas toleransi pengurai verifikasi, bukan
// kebutaan penulis — dicatat di sini, bukan disembunyikan.
func TestB634InvalidDiKunciTakterkelolaDitolakJujur(t *testing.T) {
	kasus := []struct {
		nama    string
		tool    string
		masukan string
	}{
		{"tag/aider", "aider", "lainnya: !e!foo \"x\"\nmodel: lama\n"},
		{"VT/aider", "aider", "lainnya: \"la\x0bma\"\nmodel: lama\n"},
		{"tag/goose", "goose", "lainnya: !e!foo \"x\"\nGOOSE_MODEL: lama\n"},
		{"VT/goose", "goose", "lainnya: \"la\x0bma\"\nGOOSE_MODEL: lama\n"},
		{"tag/hermes", "hermes", "model:\n  default: lama\nlainnya: !e!foo \"x\"\n"},
		{"VT/hermes", "hermes", "model:\n  default: lama\nlainnya: \"la\x0bma\"\n"},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			home := t.TempDir()
			jalur := jalurKonfigB559(home, tc.tool)
			tulisBerkasPRD(t, jalur, []byte(tc.masukan))

			if err := terapkanPRD(t, home, tc.tool, ""); err == nil {
				t.Fatalf("applyToolSpecificConfig %s SUKSES atas ketidak-sahan di kunci tak-terkelola (kontrol negatif B-634):\nmasukan: %q\nkeluaran: %q", tc.tool, tc.masukan, bacaBerkasUji(t, jalur))
			}
			mentah, err := os.ReadFile(jalur)
			if err != nil {
				t.Fatal(err)
			}
			if string(mentah) != tc.masukan {
				t.Errorf("berkas berubah sesudah penolakan jujur:\n%q", string(mentah))
			}
		})
	}
}
