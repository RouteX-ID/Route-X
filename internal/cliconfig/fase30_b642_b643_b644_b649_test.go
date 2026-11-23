package cliconfig

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Fase 30 — MR-A: keluarga .env/dotenv (B-642, B-643, B-644) dan
// pewarisan pemisah dominan (B-649). Bukti asal: Putaran Bersih
// #17 PB17-01/02/03/08 (probe W1/W4, fuzz diferensial vs oracle
// python-dotenv). Test di berkas ini ditulis untuk jalur yang
// dinamai butirnya: pindaiRentangKutipEnv lewat perbaruiBarisEnv +
// verifikasiEnvHermes, terapkanPRD ujung-ke-ujung untuk B-644,
// dan penulis TOML/.env langsung untuk B-649.

// TestB642BentangSemuTidakMenelanDuplikat mengunci B-642:
// baris yang BUKAN penetapan menurut python-dotenv (komentar
// berkutip, nama ber-spasi, nama ber-#) tidak boleh membuka
// bentang nilai di pemindai — duplikat kunci terkelola di
// "dalam bentang semu" dulu dipertahankan sebagai isi nilai
// sehingga dotenv last-wins membaca kunci LAMA sesudah
// Configure melaporkan sukses.
func TestB642BentangSemuTidakMenelanDuplikat(t *testing.T) {
	for _, tc := range []struct {
		nama string
		isi  string
	}{
		{"komentar-berkutip-ganda", "OPENAI_API_KEY=lama1\n# x=\"tak-tertutup\nOPENAI_API_KEY=lama2\nPENUTUP=\"selesai\"\n"},
		{"nama-berhash", "OPENAI_API_KEY=lama1\nFOO#X=\"tak\nOPENAI_API_KEY=lama2\nPENUTUP=\"selesai\"\n"},
		{"nama-berspasi-kutip-tunggal", "OPENAI_API_KEY=lama1\nFOO BAR='tak\nOPENAI_API_KEY=lama2\nPENUTUP='selesai'\n"},
		{"kontrol-bentang-semu-taktertutup", "OPENAI_API_KEY=lama1\n# x=\"tak-tertutup\nOPENAI_API_KEY=lama2\n"},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			hasil := perbaruiBarisEnv(tc.isi, kunciTerkelolaB604, "baru")
			if n := strings.Count(hasil, "OPENAI_API_KEY="); n != 1 {
				t.Errorf("kunci terkelola muncul %d kali, mau tepat 1:\n%q", n, hasil)
			}
			if strings.Contains(hasil, "lama1") || strings.Contains(hasil, "lama2") {
				t.Errorf("nilai lama masih tertinggal di hasil:\n%q", hasil)
			}
			if !strings.Contains(hasil, "OPENAI_API_KEY=baru") {
				t.Errorf("kunci baru tidak tertulis:\n%q", hasil)
			}
			if err := verifikasiEnvHermes(hasil, kunciTerkelolaB604, "baru"); err != nil {
				t.Errorf("verifikasiEnvHermes menolak hasil B-642 (%s): %v", tc.nama, err)
			}
		})
	}
}

// TestB643KunciTerkutipBerisiSamaDengan mengunci B-643:
// kunci terkutip tunggal berisi '=' ('FO=O'='bar…) membuka
// bentang nilai multiline di python-dotenv; pemindai wajib
// melihat bentang yang sama sehingga baris kunci terkelola di
// dalamnya dipertahankan sebagai ISI nilai dan kunci baru
// ditempel di luar bentang — bukan diganti di tempat (yang
// membuat kunci hilang ditelan nilai).
func TestB643KunciTerkutipBerisiSamaDengan(t *testing.T) {
	isi := "'FO=O'='bar\nOPENAI_API_KEY=lama\nbaz'\n"
	mau := "'FO=O'='bar\nOPENAI_API_KEY=lama\nbaz'\nOPENAI_API_KEY=baru\n"
	hasil := perbaruiBarisEnv(isi, kunciTerkelolaB604, "baru")
	if hasil != mau {
		t.Errorf("perbaruiBarisEnv B-643:\n%q\nmau:\n%q", hasil, mau)
	}
	if err := verifikasiEnvHermes(hasil, kunciTerkelolaB604, "baru"); err != nil {
		t.Errorf("verifikasiEnvHermes menolak hasil B-643: %v", err)
	}

	// Kontrol pembeda 1: kunci terkutip GANDA berisi '=' —
	// python-dotenv tidak punya pola itu (memotong di '='
	// pertama, sepakat dengan pemindai): TIDAK ada bentang,
	// kunci terkelola diganti di tempat.
	isiKontrol := "\"FO=O\"=\"bar\nOPENAI_API_KEY=lama\n"
	mauKontrol := "\"FO=O\"=\"bar\nOPENAI_API_KEY=baru\n"
	if hasil := perbaruiBarisEnv(isiKontrol, kunciTerkelolaB604, "baru"); hasil != mauKontrol {
		t.Errorf("kontrol kunci terkutip ganda:\n%q\nmau:\n%q", hasil, mauKontrol)
	}

	// Kontrol pembeda 2: nilai kunci terkutip yang menutup
	// sebaris bukan bentang — kunci terkelola diganti di tempat.
	isiSebaris := "'FO=O'='bar'\nOPENAI_API_KEY=lama\n"
	mauSebaris := "'FO=O'='bar'\nOPENAI_API_KEY=baru\n"
	if hasil := perbaruiBarisEnv(isiSebaris, kunciTerkelolaB604, "baru"); hasil != mauSebaris {
		t.Errorf("kontrol nilai tertutup sebaris:\n%q\nmau:\n%q", hasil, mauSebaris)
	}
}

// TestB644CRTidakDitolakPalsu mengunci B-644 ujung-ke-ujung:
// hasil sunting CR yang benar menurut python-dotenv dulu
// ditolak verifikasiEnvHermes karena cross-check godotenv
// buta-CR membaca peta tanpa kunci terkelola (tanpa galat).
// Pasangan pembeda bentuk identik berpemisah LF ikut diuji.
func TestB644CRTidakDitolakPalsu(t *testing.T) {
	for _, tc := range []struct {
		nama string
		isi  string
	}{
		{"CR-baris-polos", "FOO=1\risi polos\r"},
		{"CR-bentang-dibelah-CR-ekor-JUNK", "FOO=\"bar\rOPENAI_API_KEY=lama\rbaz\" JUNK\r"},
		{"kontrol-LF-baris-polos", "FOO=1\nisi polos\n"},
		{"kontrol-LF-bentang-ekor-JUNK", "FOO=\"bar\nOPENAI_API_KEY=lama\nbaz\" JUNK\n"},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			home := t.TempDir()
			envPath := filepath.Join(home, ".hermes", ".env")
			tulisBerkasPRD(t, envPath, []byte(tc.isi))

			if err := terapkanPRD(t, home, "hermes", kunciBaruB628B636); err != nil {
				t.Fatalf("Configure menolak .env B-644 (%s): %v", tc.nama, err)
			}
			tertulis, err := os.ReadFile(envPath)
			if err != nil {
				t.Fatalf("membaca .env hasil: %v", err)
			}
			if n := strings.Count(string(tertulis), "OPENAI_API_KEY="+kunciBaruB628B636); n != 1 {
				t.Errorf("baris kunci baru muncul %d kali, mau 1 (%s):\n%q", n, tc.nama, tertulis)
			}
			if strings.Contains(tc.nama, "bentang") &&
				!strings.Contains(string(tertulis), "OPENAI_API_KEY=lama") {
				t.Errorf("isi nilai bentang (kunci lama) hilang (%s):\n%q", tc.nama, tertulis)
			}
		})
	}
}

// TestB649TempelEnvPemisahDominan mengunci sisi .env B-649:
// baris yang DITEMPEL perbaruiBarisEnv memakai pemisah dominan
// berkas asal (warisan B-635 untuk penulis YAML), bukan "\n"
// selalu — berkas CR murni / CRLF tidak lagi tercampur LF pada
// baris tempelnya.
func TestB649TempelEnvPemisahDominan(t *testing.T) {
	for _, tc := range []struct {
		nama string
		isi  string
		mau  string
	}{
		{"CR-murni", "FOO=1\rBAR=2\r", "FOO=1\rBAR=2\rOPENAI_API_KEY=baru\r"},
		{"CRLF-murni", "FOO=1\r\nBAR=2\r\n", "FOO=1\r\nBAR=2\r\nOPENAI_API_KEY=baru\r\n"},
		{"kontrol-LF", "FOO=1\nBAR=2\n", "FOO=1\nBAR=2\nOPENAI_API_KEY=baru\n"},
		{"kontrol-kosong", "", "OPENAI_API_KEY=baru\n"},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			if hasil := perbaruiBarisEnv(tc.isi, kunciTerkelolaB604, "baru"); hasil != tc.mau {
				t.Errorf("perbaruiBarisEnv tempel (%s):\n%q\nmau:\n%q", tc.nama, hasil, tc.mau)
			}
		})
	}
}

// TestB649TOMLPemisahDominan mengunci sisi TOML B-649: penulis
// TOML (preamble, kunci seksi pengganti, dan seksi baru) atas
// berkas CRLF menghasilkan keluaran yang seluruh pemisahnya
// CRLF; berkas LF tetap LF.
func TestB649TOMLPemisahDominan(t *testing.T) {
	semuaCRLF := func(t *testing.T, nama, hasil string) {
		t.Helper()
		if strings.Count(hasil, "\n") != strings.Count(hasil, "\r\n") {
			t.Errorf("%s: masih ada LF telanjang di keluaran TOML:\n%q", nama, hasil)
		}
	}

	t.Run("ganti-kunci-seksi-CRLF", func(t *testing.T) {
		existing := "[models]\r\ndefault = \"lama\"\r\n"
		hasil := perbaruiKunciSeksiTOML(existing, "models", [][2]string{{"default", "baru"}})
		semuaCRLF(t, "ganti-kunci-seksi", hasil)
		if !strings.Contains(hasil, "default = \"baru\"\r\n") {
			t.Errorf("baris pengganti tidak berakhiran CRLF:\n%q", hasil)
		}
	})

	t.Run("seksi-baru-CRLF", func(t *testing.T) {
		existing := "nama = \"x\"\r\n"
		hasil := perbaruiKunciSeksiTOML(existing, "models", [][2]string{{"default", "baru"}})
		semuaCRLF(t, "seksi-baru", hasil)
		if !strings.Contains(hasil, "[models]\r\n") {
			t.Errorf("header seksi baru tidak berakhiran CRLF:\n%q", hasil)
		}
	})

	t.Run("preamble-ganti-dan-tempel-CRLF", func(t *testing.T) {
		existing := "model = \"lama\"\r\n"
		hasil := perbaruiPreambleTOML(existing, [][2]string{{"model", "baru"}, {"model_provider", "routex"}})
		semuaCRLF(t, "preamble", hasil)
	})

	t.Run("kontrol-LF-tetap-LF", func(t *testing.T) {
		existing := "[models]\ndefault = \"lama\"\n"
		hasil := perbaruiKunciSeksiTOML(existing, "models", [][2]string{{"default", "baru"}})
		if strings.Contains(hasil, "\r") {
			t.Errorf("berkas LF menghasilkan CR:\n%q", hasil)
		}
		hasilPreamble := perbaruiPreambleTOML("model = \"lama\"\n", [][2]string{{"model", "baru"}, {"model_provider", "routex"}})
		if strings.Contains(hasilPreamble, "\r") {
			t.Errorf("preamble LF menghasilkan CR:\n%q", hasilPreamble)
		}
	})
}
