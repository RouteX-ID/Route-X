package cliconfig

// fase29_prd_b628_b636_test.go — pengunci Fase 29 PR-A (cliconfig):
//
//	B-628: `\'` dalam nilai terkutip tunggal adalah lolos
//	(escape), bukan penutup — samakan cariKutipPenutupEnv
//	dengan python-dotenv 1.2.4 dan joho/godotenv (keduanya:
//	`FOO='a\'b'` → nilai berlanjut; dotenv membaca `a'b`).
//	Bersama pengabaian galat godotenv di verifikasiEnvHermes,
//	cacat ini dulu menghasilkan sukses-bohong: kunci terkelola
//	di dalam nilai multiline diganti di tempat, cross-check
//	godotenv dilewati pemicu galat di berkas yang sama.
//	B-636: CR telanjang adalah pemisah baris dotenv (oracle
//	python-dotenv 1.2.4 + godotenv: `FOO=1\rBAR=2` → dua
//	variabel; NEL/LS BUKAN pemisah) — ketiga situs .env kini
//	memecah pada CR juga dengan pemisah per baris disimpan
//	(pecahBarisBerpemisaahEnv, sejajar obat B-588 untuk YAML).

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/joho/godotenv"
)

const kunciBaruB628B636 = "GANTI_kunci-baru"

// TestB628CariKutipPenutupEnvLolosDuaKutip mengunci B-628 pada
// jalur yang dinamai butirnya (cariKutipPenutupEnv langsung):
// backslash meloloskan karakter berikut untuk KEDUA jenis kutip.
func TestB628CariKutipPenutupEnvLolosDuaKutip(t *testing.T) {
	for _, tc := range []struct {
		nama  string
		s     string
		kutip byte
		mau   bool
	}{
		{"sq-lolos", `a\'b`, '\'', false},
		{"sq-tutup", `a'b`, '\'', true},
		{"sq-lolos-ujung", `a\'`, '\'', false},
		{"sq-lolos-saja", `\'`, '\'', false},
		{"sq-backslash-ganda-tutup", `a\\'`, '\'', true},
		{"sq-tutup-awal", `'b`, '\'', true},
		{"sq-kosong", ``, '\'', false},
		{"dq-lolos", `a\"b`, '"', false},
		{"dq-tutup", `a"b`, '"', true},
		{"dq-backslash-ganda-tutup", `a\\"`, '"', true},
		{"dq-kosong", ``, '"', false},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			if got := cariKutipPenutupEnv(tc.s, tc.kutip); got != tc.mau {
				t.Errorf("cariKutipPenutupEnv(%q, %q) = %v, mau %v", tc.s, tc.kutip, got, tc.mau)
			}
		})
	}
}

// TestB628PerbaruiBarisEnvSadarLolos mengunci B-628 pada jalur
// yang dinamai butirnya (perbaruiBarisEnv + verifikasiEnvHermes
// langsung): nilai terkutip tunggal berisi `\'` adalah satu
// bentang — baris kunci di dalamnya dibiarkan utuh, kunci baru
// ditempel sesudah baris penutup.
func TestB628PerbaruiBarisEnvSadarLolos(t *testing.T) {
	isi := "FOO='a\\'b\nOPENAI_API_KEY=lama\nc'\nLAIN=x\n"
	hasil := perbaruiBarisEnv(isi, kunciTerkelolaB604, "baru")
	mau := "FOO='a\\'b\nOPENAI_API_KEY=lama\nc'\nLAIN=x\nOPENAI_API_KEY=baru\n"
	if hasil != mau {
		t.Fatalf("perbaruiBarisEnv mengganti kunci di dalam nilai lolos:\n%q\nmau:\n%q", hasil, mau)
	}
	if err := verifikasiEnvHermes(hasil, kunciTerkelolaB604, "baru"); err != nil {
		t.Fatalf("verifikasiEnvHermes menolak hasil sunting: %v", err)
	}
	terurai, err := godotenv.Parse(strings.NewReader(hasil))
	if err != nil {
		t.Fatalf("godotenv menolak hasil sunting: %v", err)
	}
	if terurai[kunciTerkelolaB604] != "baru" {
		t.Errorf("godotenv membaca kunci %q, mau \"baru\"", terurai[kunciTerkelolaB604])
	}
}

// TestB628VerifikasiMenolakKeluaranPenyuntingLama mengunci sisi
// verifikasi B-628: keluaran penyunting lama (kunci diganti DI
// DALAM nilai `\'`) wajib DITOLAK — dulu ia lolos begitu
// cross-check godotenv dilewati pemicu galat.
func TestB628VerifikasiMenolakKeluaranPenyuntingLama(t *testing.T) {
	keluaranLama := "FOO='a\\'b\nOPENAI_API_KEY=baru\nc'\nLAIN=x\n"
	if err := verifikasiEnvHermes(keluaranLama, kunciTerkelolaB604, "baru"); err == nil {
		t.Error("verifikasiEnvHermes meloloskan kunci yang diganti di dalam nilai lolos")
	}
}

// selB628 adalah 3 reproduksi PB16-1 lewat jalur nyata
// terapkanPRD → applyToolSpecificConfig: nilai terkutip tunggal
// berisi `\'` menelan baris kunci terkelola, PLUS pemicu galat
// godotenv (yang membuat cross-check dilewati) di tiga posisi:
// di akhir berkas, sampah ekor, dan di atas kunci. Kontrol
// tanpa pemicu galat dulu ditolak jujur (cross-check godotenv
// menangkap kunci tertelan) — kini keempatnya sukses BENAR.
var selB628 = []struct {
	nama string
	isi  string
}{
	{"pemicu-di-akhir", "FOO='a\\'b\nOPENAI_API_KEY=lama\nc'\nBAD=\"tak-tertutup\n"},
	{"sampah-ekor", "FOO='a\\'b\nOPENAI_API_KEY=lama\nc'\nLAIN=\"x\" sampah\n"},
	{"pemicu-di-atas", "BAD=\"tak-tertutup\nFOO='a\\'b\nOPENAI_API_KEY=lama\nc'\n"},
	{"kontrol-tanpa-pemicu", "FOO='a\\'b\nOPENAI_API_KEY=lama\nc'\n"},
}

// TestB628TerapkanPRDPemicuGalat mengunci B-628 ujung-ke-ujung:
// Configure sukses DAN keluarannya benar menurut dotenv —
// baris kunci lama tetap sebagai isi nilai FOO, tepat satu
// baris kunci baru di luar kutip.
func TestB628TerapkanPRDPemicuGalat(t *testing.T) {
	for _, tc := range selB628 {
		t.Run(tc.nama, func(t *testing.T) {
			home := t.TempDir()
			envPath := filepath.Join(home, ".hermes", ".env")
			tulisBerkasPRD(t, envPath, []byte(tc.isi))

			if err := terapkanPRD(t, home, "hermes", kunciBaruB628B636); err != nil {
				t.Fatalf("Configure menolak .env B-628 (%s): %v", tc.nama, err)
			}
			tertulis, err := os.ReadFile(envPath)
			if err != nil {
				t.Fatalf("membaca .env hasil: %v", err)
			}
			if !strings.Contains(string(tertulis), "OPENAI_API_KEY=lama\nc'") {
				t.Errorf("baris kunci lama di dalam nilai lolos hilang/berubah (%s):\n%s", tc.nama, tertulis)
			}
			if n := strings.Count(string(tertulis), "OPENAI_API_KEY="+kunciBaruB628B636); n != 1 {
				t.Errorf("baris kunci baru muncul %d kali, mau 1 (%s):\n%s", n, tc.nama, tertulis)
			}
			if tc.nama == "kontrol-tanpa-pemicu" {
				// Tanpa pemicu galat, godotenv mengurai bersih
				// dan wajib membaca kunci baru — bukan hanya
				// verifikasi baris produksi yang lolos.
				terurai, err := godotenv.Parse(strings.NewReader(string(tertulis)))
				if err != nil {
					t.Fatalf("godotenv menolak hasil sunting kontrol: %v\n%s", err, tertulis)
				}
				if terurai[kunciTerkelolaB604] != kunciBaruB628B636 {
					t.Errorf("godotenv membaca kunci %q, mau %q", terurai[kunciTerkelolaB604], kunciBaruB628B636)
				}
			}
		})
	}
}

// selB636 adalah dua arah B-636 lewat jalur nyata terapkanPRD →
// applyToolSpecificConfig, ditambah kontrol CRLF: (a) kunci
// terkelola SEBELUM CR — dulu diganti sebaris dan FOO=1 hilang
// senyap; (b) kunci terkelola SESUDAH CR — dulu tak pernah
// cocok sehingga kunci ditempel ganda.
var selB636 = []struct {
	nama string
	isi  string
	mau  string
}{
	{"kunci-sebelum-CR", "OPENAI_API_KEY=lama\rFOO=1\nBAR=2\n", "OPENAI_API_KEY=" + kunciBaruB628B636 + "\rFOO=1\nBAR=2\n"},
	{"kunci-sesudah-CR", "FOO=1\rOPENAI_API_KEY=lama\nBAR=2\n", "FOO=1\rOPENAI_API_KEY=" + kunciBaruB628B636 + "\nBAR=2\n"},
	{"kontrol-CRLF", "OPENAI_API_KEY=lama\r\nFOO=1\r\nBAR=2\r\n", "OPENAI_API_KEY=" + kunciBaruB628B636 + "\r\nFOO=1\r\nBAR=2\r\n"},
}

// TestB636TerapkanPRDCR mengunci B-636 ujung-ke-ujung: Configure
// sukses DAN keluarannya byte-tepat (hanya nilai kunci yang
// berubah, pemisah CR/CRLF dipertahankan) DAN dibaca godotenv
// sebagai tiga variabel dengan nilai yang diniatkan.
func TestB636TerapkanPRDCR(t *testing.T) {
	for _, tc := range selB636 {
		t.Run(tc.nama, func(t *testing.T) {
			home := t.TempDir()
			envPath := filepath.Join(home, ".hermes", ".env")
			tulisBerkasPRD(t, envPath, []byte(tc.isi))

			if err := terapkanPRD(t, home, "hermes", kunciBaruB628B636); err != nil {
				t.Fatalf("Configure menolak .env B-636 (%s): %v", tc.nama, err)
			}
			tertulis, err := os.ReadFile(envPath)
			if err != nil {
				t.Fatalf("membaca .env hasil: %v", err)
			}
			if string(tertulis) != tc.mau {
				t.Errorf("keluaran B-636 (%s):\n%q\nmau:\n%q", tc.nama, tertulis, tc.mau)
			}
			terurai, err := godotenv.Parse(strings.NewReader(string(tertulis)))
			if err != nil {
				t.Fatalf("godotenv menolak hasil sunting (%s): %v", tc.nama, err)
			}
			if terurai[kunciTerkelolaB604] != kunciBaruB628B636 || terurai["FOO"] != "1" || terurai["BAR"] != "2" {
				t.Errorf("godotenv membaca %v, mau kunci=%q FOO=1 BAR=2 (%s)", terurai, kunciBaruB628B636, tc.nama)
			}
		})
	}
}

// TestB636PerbaruiBarisEnvCR mengunci B-636 pada jalur yang
// dinamai butirnya (perbaruiBarisEnv + verifikasiEnvHermes
// langsung), termasuk berkas CR-saja, tempelan kunci pada
// berkas CR-saja, dan bukti NEL/LS BUKAN pemisah dotenv.
func TestB636PerbaruiBarisEnvCR(t *testing.T) {
	for _, tc := range []struct {
		nama string
		isi  string
		mau  string
	}{
		{"kunci-sebelum-CR", "OPENAI_API_KEY=lama\rFOO=1\nBAR=2\n", "OPENAI_API_KEY=baru\rFOO=1\nBAR=2\n"},
		{"kunci-sesudah-CR", "FOO=1\rOPENAI_API_KEY=lama\nBAR=2\n", "FOO=1\rOPENAI_API_KEY=baru\nBAR=2\n"},
		{"kontrol-CRLF", "OPENAI_API_KEY=lama\r\nFOO=1\r\nBAR=2\r\n", "OPENAI_API_KEY=baru\r\nFOO=1\r\nBAR=2\r\n"},
		{"berkas-CR-saja", "FOO=1\rOPENAI_API_KEY=lama\rBAR=2\r", "FOO=1\rOPENAI_API_KEY=baru\rBAR=2\r"},
		// B-649 (Fase 30): baris tempel kini mewarisi pemisah
		// dominan berkas (CR), bukan "\n" selalu — ekspektasi
		// kasus ini diperbarui dari "baru\n" menjadi "baru\r";
		// substansi B-636 (CR pemisah sah, kunci tidak ganda)
		// tidak berubah.
		{"tempel-pada-CR-saja", "FOO=1\rBAR=2\r", "FOO=1\rBAR=2\rOPENAI_API_KEY=baru\r"},
		{"NEL-bukan-pemisah", "FOO=1\x85BAR=2\n", "FOO=1\x85BAR=2\nOPENAI_API_KEY=baru\n"},
		{"LS-bukan-pemisah", "FOO=1\u2028BAR=2\n", "FOO=1\u2028BAR=2\nOPENAI_API_KEY=baru\n"},
		{"CR-dalam-kutip-multiline", "FOO='bar\rOPENAI_API_KEY=lama\rbaz'\nLAIN=x\n", "FOO='bar\rOPENAI_API_KEY=lama\rbaz'\nLAIN=x\nOPENAI_API_KEY=baru\n"},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			hasil := perbaruiBarisEnv(tc.isi, kunciTerkelolaB604, "baru")
			if hasil != tc.mau {
				t.Fatalf("perbaruiBarisEnv (%s):\n%q\nmau:\n%q", tc.nama, hasil, tc.mau)
			}
			if err := verifikasiEnvHermes(hasil, kunciTerkelolaB604, "baru"); err != nil {
				t.Fatalf("verifikasiEnvHermes menolak hasil (%s): %v", tc.nama, err)
			}
		})
	}
}

// TestB636VerifikasiMenolakKeluaranPenyuntingLama mengunci sisi
// verifikasi B-636: keluaran penyunting lama arah (b) — baris
// lama `FOO=1\rOPENAI_API_KEY=lama` dipertahankan DAN salinan
// baru ditempel — wajib DITOLAK (kunci ganda dengan nilai lama
// yang masih terbaca dotenv sebagai kemunculan pertama).
func TestB636VerifikasiMenolakKeluaranPenyuntingLama(t *testing.T) {
	keluaranLama := "FOO=1\rOPENAI_API_KEY=lama\nBAR=2\nOPENAI_API_KEY=baru\n"
	if err := verifikasiEnvHermes(keluaranLama, kunciTerkelolaB604, "baru"); err == nil {
		t.Error("verifikasiEnvHermes meloloskan kunci terkelola ganda sesudah CR")
	}
}

// TestB636PecahBarisBerpemisaahEnv mengunci pemecah B-636:
// LF, CRLF (satu pemisah), dan CR saja; gabungan ulang adalah
// identitas byte; NEL/LS tidak dipecah.
func TestB636PecahBarisBerpemisaahEnv(t *testing.T) {
	for _, s := range []string{
		"", "a", "a\n", "a\r", "a\r\n", "a\rb\nc\r\nd\n",
		"a\n\n", "\r\n", "a\rb\rc", "FOO=1\x85BAR=2\n",
		"FOO=1\u2028BAR=2\u2029LAIN=3\n",
	} {
		if got := sambungBarisEnv(pecahBarisBerpemisaahEnv(s)); got != s {
			t.Errorf("gabungan ulang bukan identitas untuk %q: %q", s, got)
		}
	}
	teks := teksBarisEnv(pecahBarisBerpemisaahEnv("FOO=1\rBAR=2\r\nBAZ=3\n"))
	mau := []string{"FOO=1", "BAR=2", "BAZ=3", ""}
	if len(teks) != len(mau) {
		t.Fatalf("pecah CR/CRLF/LF: %q, mau %q", teks, mau)
	}
	for i := range mau {
		if teks[i] != mau[i] {
			t.Errorf("baris %d: %q, mau %q", i, teks[i], mau[i])
		}
	}
}
