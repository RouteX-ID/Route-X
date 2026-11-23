package cliconfig

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Fase 31 — MR-A: keluarga .env/dotenv lanjutan (B-655, B-661,
// B-662) dan penulis sisip JSONC (B-666). Bukti asal: Putaran
// Bersih #18 PB18-01/07/08/09/13 (probe W1/W4, fuzz diferensial +
// e2e vs oracle python-dotenv 1.2.4). Test di berkas ini menamai
// jalur butirnya: perbaruiBarisEnv + verifikasiEnvHermes untuk
// B-655/B-661/B-662, terapkanPRD ujung-ke-ujung untuk B-655/B-661,
// tetapkanKunciJSONC langsung untuk B-666.

// TestB655CrossCheckBukanVetoLagi mengunci B-655: kebijakan
// cross-check STRUKTURAL — penentu tunggal verifikasi .env adalah
// pemindaian baris sadar-oracle (definisi yang sama dengan
// penulisnya); ketidaksepakatan joho/godotenv yang model kuncinya
// berbeda dari pemuat tujuan (python-dotenv) TIDAK BOLEH lagi
// menolak hasil yang pemindaian nilai benar. Dua pemicu terbukti
// PB18: (01) nama ber-spasi berkutip dibaca godotenv sebagai kunci
// multiline yang menelan kunci terkelola; (09) baris kunci-kosong
// `="bar…` diurai godotenv tanpa galat sebagai entri berkunci
// kosong yang menelan kunci terkelola — oracle membuang kedua
// baris itu sebagai binding galat satu baris.
func TestB655CrossCheckBukanVetoLagi(t *testing.T) {
	for _, tc := range []struct {
		nama string
		isi  string
	}{
		{"PB18-01-nama-berspasi-dq", "FOO BAR=\"tak\nOPENAI_API_KEY=vlama31\nbaz\"\n"},
		{"PB18-01-nama-berspasi-sq", "FOO BAR='tak\nOPENAI_API_KEY=vlama31\nbaz'\n"},
		{"PB18-09-kunci-kosong", "=\"bar\nOPENAI_API_KEY=vlama31\nbaz\"\n"},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			hasil := perbaruiBarisEnv(tc.isi, kunciTerkelolaB604, "vbaru31")
			if n := strings.Count(hasil, "OPENAI_API_KEY=vbaru31"); n != 1 {
				t.Fatalf("kunci baru muncul %d kali, mau tepat 1:\n%q", n, hasil)
			}
			if err := verifikasiEnvHermes(hasil, kunciTerkelolaB604, "vbaru31"); err != nil {
				t.Errorf("verifikasiEnvHermes menolak hasil benar (%s): %v", tc.nama, err)
			}
		})
	}

	// Ujung-ke-ujung: Configure atas berkas PB18-01 wajib SUKSES
	// (pra-B-655 ditolak-palsu oleh cross-check).
	t.Run("PB18-01-e2e", func(t *testing.T) {
		home := t.TempDir()
		envPath := filepath.Join(home, ".hermes", ".env")
		tulisBerkasPRD(t, envPath, []byte("FOO BAR=\"tak\nOPENAI_API_KEY=vlama31\nbaz\"\n"))
		if err := terapkanPRD(t, home, "hermes", kunciBaruB628B636); err != nil {
			t.Fatalf("Configure menolak .env PB18-01: %v", err)
		}
		tertulis, err := os.ReadFile(envPath)
		if err != nil {
			t.Fatalf("membaca .env hasil: %v", err)
		}
		if n := strings.Count(string(tertulis), "OPENAI_API_KEY="+kunciBaruB628B636); n != 1 {
			t.Errorf("baris kunci baru muncul %d kali, mau 1:\n%q", n, tertulis)
		}
	})

	// Kontrol: hasil yang sungguh salah tetap ditolak oleh
	// pemindaian (penentu tunggal) — kebijakan baru bukan
	// melonggarkan verifikasi.
	t.Run("kontrol-tetap-ditolak", func(t *testing.T) {
		salah := []struct {
			nama    string
			konten  string
			harapan string
		}{
			{"kunci-tertelan-nilai-sah", "FOO=\"bar\nOPENAI_API_KEY=vlama31\nbaz\"\n", "vbaru31"},
			{"nilai-salah", "OPENAI_API_KEY=vlain31\n", "vbaru31"},
			{"kunci-ganda", "OPENAI_API_KEY=vbaru31\nOPENAI_API_KEY=vbaru31\n", "vbaru31"},
			{"kunci-absen", "FOO=1\n", "vbaru31"},
		}
		for _, tc := range salah {
			if err := verifikasiEnvHermes(tc.konten, kunciTerkelolaB604, tc.harapan); err == nil {
				t.Errorf("verifikasiEnvHermes menerima hasil salah (%s):\n%q", tc.nama, tc.konten)
			}
		}
	})
}

// TestB661KunciTerkutipMultiline mengunci B-661: nama kunci
// terkutip tunggal boleh melintasi baris di python-dotenv (pola
// '([^']+)'), jadi baris mirip kunci terkelola di DALAM nama kunci
// adalah isi nama, bukan variabel — pemindai wajib melihat satu
// bentang pernyataan yang sama sehingga kunci baru ditempel di
// luar bentang, bukan diganti di tempat (yang membuat oracle
// membaca kunci sebagai absent sesudah Configure sukses).
func TestB661KunciTerkutipMultiline(t *testing.T) {
	for _, tc := range []struct {
		nama string
		isi  string
	}{
		{"kunci-multiline-nilai-sebaris", "'FOO\nOPENAI_API_KEY=vlama31\nBAR'='bar'\nZZZ=1\n"},
		{"kunci-multiline-nilai-multiline", "'FOO\nOPENAI_API_KEY=vlama31\nBAR'='bar\nZZZ=1\nbaz'\n"},
		{"kunci-multiline-tanpa-sama-dengan", "'FOO\nOPENAI_API_KEY=vlama31\nBAR' sisa\nZZZ=1\n"},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			hasil := perbaruiBarisEnv(tc.isi, kunciTerkelolaB604, "vbaru31")
			mau := tc.isi + "OPENAI_API_KEY=vbaru31\n"
			if hasil != mau {
				t.Errorf("perbaruiBarisEnv B-661 (%s):\n%q\nmau:\n%q", tc.nama, hasil, mau)
			}
			if err := verifikasiEnvHermes(hasil, kunciTerkelolaB604, "vbaru31"); err != nil {
				t.Errorf("verifikasiEnvHermes menolak hasil B-661 (%s): %v", tc.nama, err)
			}
		})
	}

	// Ujung-ke-ujung atas bentuk terbukti PB18-07 (h1).
	t.Run("e2e", func(t *testing.T) {
		home := t.TempDir()
		envPath := filepath.Join(home, ".hermes", ".env")
		tulisBerkasPRD(t, envPath, []byte("'FOO\nOPENAI_API_KEY=vlama31\nBAR'='bar'\nZZZ=1\n"))
		if err := terapkanPRD(t, home, "hermes", kunciBaruB628B636); err != nil {
			t.Fatalf("Configure menolak .env B-661: %v", err)
		}
		tertulis, err := os.ReadFile(envPath)
		if err != nil {
			t.Fatalf("membaca .env hasil: %v", err)
		}
		if n := strings.Count(string(tertulis), "OPENAI_API_KEY="+kunciBaruB628B636); n != 1 {
			t.Errorf("baris kunci baru muncul %d kali, mau 1:\n%q", n, tertulis)
		}
		if !strings.Contains(string(tertulis), "OPENAI_API_KEY=vlama31") {
			t.Errorf("isi nama kunci multiline (kunci lama) harus utuh:\n%q", tertulis)
		}
	})

	// Kontrol pembeda: kunci terkutip yang TIDAK pernah tertutup
	// sampai EOF dibuang oracle sebagai binding galat — baris
	// sesudahnya dibaca normal (kunci diganti di tempat), sejajar
	// konvensi bentang tak-tertutup B-604.
	t.Run("kontrol-kunci-taktertutup", func(t *testing.T) {
		isi := "'FOO\nOPENAI_API_KEY=vlama31\n"
		hasil := perbaruiBarisEnv(isi, kunciTerkelolaB604, "vbaru31")
		mau := "'FOO\nOPENAI_API_KEY=vbaru31\n"
		if hasil != mau {
			t.Errorf("kontrol kunci tak-tertutup:\n%q\nmau:\n%q", hasil, mau)
		}
	})
}

// TestB662PemisahExportEksotik mengunci B-662: oracle memisahkan
// `export` dari kunci dengan [^\S\r\n]+ (seluruh spasi horizontal
// Unicode — \f, \v, NBSP, dst.), dan kunci tak-terkutipnya adalah
// [^=\#\s]+ (nama ber-NBSP bukan kunci sah). Pemindai wajib memakai
// kelas yang sama: awalan export eksotik tetap membuka bentang,
// nama tak-terkutip ber-NBSP tidak membuka bentang semu.
func TestB662PemisahExportEksotik(t *testing.T) {
	// export + pemisah eksotik + nama polos: bentang nilai WAJIB
	// dikenali — baris kunci terkelola di dalam nilai adalah isi,
	// kunci baru ditempel di luar bentang.
	for _, tc := range []struct {
		nama string
		isi  string
	}{
		{"export-formfeed", "export\fFOO=\"bar\nOPENAI_API_KEY=vlama31\nbaz\"\n"},
		{"export-vtab", "export\vFOO=\"bar\nOPENAI_API_KEY=vlama31\nbaz\"\n"},
		{"export-formfeed-CR", "export\fFOO=\"bar\rOPENAI_API_KEY=vlama31\rbaz\"\r"},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			hasil := perbaruiBarisEnv(tc.isi, kunciTerkelolaB604, "vbaru31")
			if !strings.Contains(hasil, "OPENAI_API_KEY=vlama31") {
				t.Errorf("isi bentang (kunci lama) tidak utuh (%s):\n%q", tc.nama, hasil)
			}
			if n := strings.Count(hasil, "OPENAI_API_KEY=vbaru31"); n != 1 {
				t.Errorf("kunci baru muncul %d kali, mau tepat 1 (%s):\n%q", n, tc.nama, hasil)
			}
			if err := verifikasiEnvHermes(hasil, kunciTerkelolaB604, "vbaru31"); err != nil {
				t.Errorf("verifikasiEnvHermes menolak hasil B-662 (%s): %v", tc.nama, err)
			}
		})
	}

	// export + NBSP + kunci terkutip berisi '=': bentang dari
	// B-643 hanya terbuka bila awalan export benar-benar terpotong.
	t.Run("export-nbsp-kunci-terkutip", func(t *testing.T) {
		isi := "export\u00a0'FO=O'='bar\nOPENAI_API_KEY=vlama31\nbaz'\n"
		hasil := perbaruiBarisEnv(isi, kunciTerkelolaB604, "vbaru31")
		mau := isi + "OPENAI_API_KEY=vbaru31\n"
		if hasil != mau {
			t.Errorf("perbaruiBarisEnv NBSP+kunci-terkutip:\n%q\nmau:\n%q", hasil, mau)
		}
		if err := verifikasiEnvHermes(hasil, kunciTerkelolaB604, "vbaru31"); err != nil {
			t.Errorf("verifikasiEnvHermes menolak hasil NBSP: %v", err)
		}
	})

	// Nama tak-terkutip ber-NBSP BUKAN pembuka bentang bagi
	// oracle (binding galat, baris dibuang): baris kunci
	// terkelola sesudahnya diganti di tempat.
	t.Run("nama-ber-nbsp-bukan-bentang", func(t *testing.T) {
		isi := "FOO\u00a0BAR=\"bar\nOPENAI_API_KEY=vlama31\nbaz\"\n"
		hasil := perbaruiBarisEnv(isi, kunciTerkelolaB604, "vbaru31")
		mau := "FOO\u00a0BAR=\"bar\nOPENAI_API_KEY=vbaru31\nbaz\"\n"
		if hasil != mau {
			t.Errorf("perbaruiBarisEnv nama ber-NBSP:\n%q\nmau:\n%q", hasil, mau)
		}
	})

	// Kontrol: export + spasi polos tetap membuka bentang
	// (perilaku lama tidak berubah).
	t.Run("kontrol-export-spasi", func(t *testing.T) {
		isi := "export FOO=\"bar\nOPENAI_API_KEY=vlama31\nbaz\"\n"
		hasil := perbaruiBarisEnv(isi, kunciTerkelolaB604, "vbaru31")
		mau := isi + "OPENAI_API_KEY=vbaru31\n"
		if hasil != mau {
			t.Errorf("kontrol export spasi:\n%q\nmau:\n%q", hasil, mau)
		}
	})
}

// TestB666JSONCPemisahDominan mengunci B-666: penulis sisip JSONC
// (tetapkanKunciJSONC, jalur opencode) mewarisi pemisah dominan
// berkas — berkas CRLF tidak lagi menerima sisipan "\n" telanjang
// (kelas B-649 di permukaan JSONC); berkas LF tetap LF.
func TestB666JSONCPemisahDominan(t *testing.T) {
	semuaPemisah := func(t *testing.T, nama, hasil, pem string) {
		t.Helper()
		if pem == "\r\n" && strings.Count(hasil, "\n") != strings.Count(hasil, "\r\n") {
			t.Errorf("%s: masih ada LF telanjang di keluaran JSONC:\n%q", nama, hasil)
		}
		if pem == "\n" && strings.Contains(hasil, "\r") {
			t.Errorf("%s: CR bocor ke keluaran JSONC LF:\n%q", nama, hasil)
		}
	}

	t.Run("sisip-entri-CRLF", func(t *testing.T) {
		s := "{\r\n  \"a\": 1\r\n}\r\n"
		akar, err := akarObjekJSONC(s)
		if err != nil {
			t.Fatalf("akarObjekJSONC: %v", err)
		}
		hasil, err := tetapkanKunciJSONC(s, akar, "b", "2")
		if err != nil {
			t.Fatalf("tetapkanKunciJSONC: %v", err)
		}
		semuaPemisah(t, "sisip-entri-CRLF", hasil, "\r\n")
		if !strings.Contains(hasil, "\"b\": 2") {
			t.Errorf("entri baru tidak ada:\n%q", hasil)
		}
	})

	t.Run("sisip-objek-kosong-CRLF", func(t *testing.T) {
		s := "{\r\n  // komentar opencode\r\n}\r\n"
		akar, err := akarObjekJSONC(s)
		if err != nil {
			t.Fatalf("akarObjekJSONC: %v", err)
		}
		hasil, err := tetapkanKunciJSONC(s, akar, "b", "2")
		if err != nil {
			t.Fatalf("tetapkanKunciJSONC: %v", err)
		}
		semuaPemisah(t, "sisip-objek-kosong-CRLF", hasil, "\r\n")
		if !strings.Contains(hasil, "\"b\": 2") {
			t.Errorf("entri baru tidak ada:\n%q", hasil)
		}
	})

	t.Run("kontrol-sisip-LF", func(t *testing.T) {
		s := "{\n  \"a\": 1\n}\n"
		akar, err := akarObjekJSONC(s)
		if err != nil {
			t.Fatalf("akarObjekJSONC: %v", err)
		}
		hasil, err := tetapkanKunciJSONC(s, akar, "b", "2")
		if err != nil {
			t.Fatalf("tetapkanKunciJSONC: %v", err)
		}
		semuaPemisah(t, "kontrol-sisip-LF", hasil, "\n")
	})
}
