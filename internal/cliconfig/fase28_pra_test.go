package cliconfig

// fase28_pra_test.go — pengunci Fase 28 PR-A (cliconfig, detektor
// pengkodean .env Hermes):
//
//	B-601 BATAS SAH (kajian terukur, tanpa perubahan perilaku):
//	      tepat 3 NUL liar sudah memicu jalur proporsional.
//	      Lantai kerapatan ~1/16 yang diusulkan induk TIDAK dapat
//	      memisahkan pemicu K1 dari UTF-16 sungguhan yang encer:
//	      pemicu K1 berkerapatan 4,76% (63 byte) dan 0,42%
//	      (714 byte) dengan {latin:3 anti:0 cacat:0}, sementara
//	      UTF-16LE sungguhan "A="+50×中 berkerapatan 2,83% dan
//	      "CATATAN="+100×中 4,13% — LEBIH RENDAH dari K1 — dengan
//	      penilaian IDENTIK {latin:3/9 anti:0 cacat:0}. Lantai
//	      mana pun yang memblokir K1 (butuh >4,76%) juga memblokir
//	      UTF-16 CJK-encer itu (butuh ≤2,83%): kontradiksi.
//	      "A="+20×中 (6,52%) hanya 0,27 poin di atas lantai 1/16
//	      — tanpa margin sama sekali. Paritas pun tak menolong:
//	      emoji "A="+50×😀 berkerapatan paritas-penyala 1,46%.
//	      Perbaikan lantai akan menukar salah-tolak fail-closed
//	      (Configure menolak, berkas utuh) dengan sukses-bohong
//	      (UTF-16 sungguhan lolos, Configure sukses atas berkas
//	      yang Hermes tak bisa baca) — arah yang salah. Karena
//	      itu B-601 dilipat menjadi BATAS SAH terdokumentasi
//	      (komentar detektor + test ini mengunci perilaku kini:
//	      K1 tetap ditolak, CJK-encer tetap ditolak).
//	B-602 redaksi (tanpa perubahan perilaku): pola NUL
//	      stride-genap 2/4/6/8 × semua fase didokumentasikan
//	      sebagai perluasan B-583(b); sapuan mekanis di bawah
//	      mengunci perilaku kini (40/40 ditolak dengan '=' di
//	      luar grid; 0/30 stride ganjil; batas tajam stride-8
//	      fase-1: '=' di atas posisi NUL menghapus NUL ke-12
//	      → 11 NUL lolos, 12 NUL ditolak; len 120: 14 vs 15).
//	B-604 perbaiki: perbaruiBarisEnv + verifikasiEnvHermes sadar
//	      kutip multiline (pindaiRentangKutipEnv) dan verifikasi
//	      pasca-sunting memakai pengurai dotenv (godotenv) +
//	      nilai efektif. 9/9 sel PB15 + 3 kontrol oracle
//	      (python-dotenv 1.2.4) kini lolos; kunci terkelola
//	      terbaca sebagai variabel, bukan isi nilai.
//	B-610 hanya komentar (budgets.go/ratelimits.go), tanpa test.

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/joho/godotenv"
)

const kunciTerkelolaB604 = "OPENAI_API_KEY"

// selB604 adalah 9 sel PB15 + 3 kontrol oracle B-604. isi memakai
// nilai lama GANTI_kunci-lama; godotenvBersih=false berarti
// joho/godotenv MENOLAK berkas itu (lebih ketat daripada
// python-dotenv: kutip tak-tertutup C1, `"""` 9b) padahal
// python-dotenv membaca kunci terkelolanya — verifikasi produksi
// wajib tetap lolos atas kedua sel itu.
var selB604 = []struct {
	nama           string
	isi            string
	godotenvBersih bool
}{
	{"dq", "FOO=\"bar\nOPENAI_API_KEY=GANTI_kunci-lama\nbaz\"\nLAIN=x\n", true},
	{"sq", "FOO='bar\nOPENAI_API_KEY=GANTI_kunci-lama\nbaz'\nLAIN=x\n", true},
	{"dq+ekor", "FOO=\"bar\nOPENAI_API_KEY=GANTI_kunci-lama\nbaz\"\nLAIN=x\nLAIN2=y\n", true},
	{"dq-2baris", "FOO=\"bar\nOPENAI_API_KEY=GANTI_kunci-lama\"\nLAIN=x\n", true},
	{"spasi-depan", "FOO=\"bar\n  OPENAI_API_KEY=GANTI_kunci-lama\nbaz\"\nLAIN=x\n", true},
	{"CRLF", "FOO=\"bar\r\nOPENAI_API_KEY=GANTI_kunci-lama\r\nbaz\"\r\nLAIN=x\r\n", true},
	{"duplikat-luar", "FOO=\"bar\nOPENAI_API_KEY=GANTI_kunci-lama\nbaz\"\nOPENAI_API_KEY=GANTI_kunci-lama\n", true},
	{"export-dalam", "FOO=\"bar\nexport OPENAI_API_KEY=GANTI_kunci-lama\nbaz\"\nLAIN=x\n", true},
	{"kutip-kosong-awal", "FOO=\"\"\nBAR=\"x\nOPENAI_API_KEY=GANTI_kunci-lama\ny\"\nLAIN=z\n", true},
	{"tripel-kutip", "FOO=\"\"\"bar\nOPENAI_API_KEY=GANTI_kunci-lama\nbaz\"\nLAIN=x\n", false},
	{"kontrol tak-tertutup", "FOO=\"bar\nOPENAI_API_KEY=GANTI_kunci-lama\n", false},
	{"kontrol tertutup-lalu-kunci", "FOO=\"bar\nbaz\"\nOPENAI_API_KEY=GANTI_kunci-lama\n", true},
	{"kontrol backslash", "FOO=bar\\\nOPENAI_API_KEY=GANTI_kunci-lama\n", true},
}

// TestB604KunciDalamNilaiMultilineDiperbaiki mengunci B-604
// ujung-ke-ujung: Configure nyata atas .env yang kunci
// terkelolanya berada di dalam nilai terkutip multiline tertutup
// — dulu sukses-bohong (kunci tertelan sebagai isi nilai FOO),
// kini sukses BENAR: kunci terbaca sebagai variabel dengan nilai
// baru, nilai lama FOO utuh sebagai isi.
func TestB604KunciDalamNilaiMultilineDiperbaiki(t *testing.T) {
	for _, tc := range selB604 {
		t.Run(tc.nama, func(t *testing.T) {
			home := t.TempDir()
			envPath := filepath.Join(home, ".hermes", ".env")
			tulisBerkasPRD(t, envPath, []byte(tc.isi))

			if err := terapkanPRD(t, home, "hermes", "GANTI_kunci-baru"); err != nil {
				t.Fatalf("Configure menolak .env B-604 (%s): %v", tc.nama, err)
			}
			tertulis, err := os.ReadFile(envPath)
			if err != nil {
				t.Fatalf("membaca .env hasil: %v", err)
			}
			if tc.godotenvBersih {
				terurai, err := godotenv.Parse(strings.NewReader(string(tertulis)))
				if err != nil {
					t.Fatalf("pengurai dotenv menolak hasil sunting (%s): %v\n%s", tc.nama, err, tertulis)
				}
				if terurai[kunciTerkelolaB604] != "GANTI_kunci-baru" {
					t.Errorf("dotenv membaca kunci terkelola %q, mau GANTI_kunci-baru (%s)", terurai[kunciTerkelolaB604], tc.nama)
				}
			} else {
				// godotenv menolak bentuk ini (lebih ketat dari
				// python-dotenv); verifikasi produksi — yang
				// sudah berjalan di dalam Configure — adalah
				// buktinya, ditambah baris kanonik di luar kutip.
				if err := verifikasiEnvHermes(string(tertulis), kunciTerkelolaB604, "GANTI_kunci-baru"); err != nil {
					t.Errorf("verifikasiEnvHermes menolak hasil sunting (%s): %v", tc.nama, err)
				}
				if !strings.Contains(string(tertulis), "OPENAI_API_KEY=GANTI_kunci-baru\n") {
					t.Errorf("baris kanonik kunci tidak tertulis di luar kutip (%s):\n%s", tc.nama, tertulis)
				}
			}
			// Baris kunci LAMA tetap ada sebagai isi nilai (bukan
			// dihapus/diganti di tempat) — kecuali kontrol yang
			// kunci lamanya memang variabel asli: tertutup-lalu-
			// kunci, backslash, tripel-kutip (""" menutup
			// sebaris), dan tak-tertutup (bentang dibuang).
			switch tc.nama {
			case "kontrol tertutup-lalu-kunci", "kontrol backslash", "tripel-kutip", "kontrol tak-tertutup":
			default:
				if !strings.Contains(string(tertulis), "GANTI_kunci-lama") {
					t.Errorf("nilai lama di dalam kutip hilang (%s):\n%s", tc.nama, tertulis)
				}
			}
		})
	}
}

// TestB604PerbaruiBarisEnvSadarKutip mengunci B-604 pada jalur
// yang dinamai butirnya (perbaruiBarisEnv + verifikasiEnvHermes
// langsung, bukan proksi): tiap sel PB15 menghasilkan suntingan
// yang lolos verifikasi produksi dan — bila godotenv mengurai
// bersih — dibaca dotenv dengan kunci baru.
func TestB604PerbaruiBarisEnvSadarKutip(t *testing.T) {
	for _, tc := range selB604 {
		t.Run(tc.nama, func(t *testing.T) {
			hasil := perbaruiBarisEnv(tc.isi, kunciTerkelolaB604, "baru")
			if err := verifikasiEnvHermes(hasil, kunciTerkelolaB604, "baru"); err != nil {
				t.Fatalf("verifikasiEnvHermes menolak hasil perbaruiBarisEnv (%s): %v\n%s", tc.nama, err, hasil)
			}
			if tc.godotenvBersih {
				terurai, err := godotenv.Parse(strings.NewReader(hasil))
				if err != nil {
					t.Fatalf("godotenv menolak hasil sunting (%s): %v", tc.nama, err)
				}
				if terurai[kunciTerkelolaB604] != "baru" {
					t.Errorf("godotenv membaca kunci %q, mau \"baru\" (%s)", terurai[kunciTerkelolaB604], tc.nama)
				}
			}
		})
	}
	t.Run("kunci-terkelola-multiline-sendiri", func(t *testing.T) {
		hasil := perbaruiBarisEnv("OPENAI_API_KEY=\"bar\nbaz\"\nLAIN=x\n", kunciTerkelolaB604, "baru")
		if hasil != "OPENAI_API_KEY=baru\nLAIN=x\n" {
			t.Errorf("baris lanjutan nilai lama tertinggal sebagai yatim:\n%q", hasil)
		}
		if err := verifikasiEnvHermes(hasil, kunciTerkelolaB604, "baru"); err != nil {
			t.Errorf("verifikasiEnvHermes menolak hasil bersih: %v", err)
		}
	})
	// B-1912: penetapan satu baris mendahului duplikat multiline —
	// ekor nilai duplikat wajib ikut dibuang, bukan hanya baris
	// pembukanya.
	t.Run("duplikat-multiline-sesudah-sebaris", func(t *testing.T) {
		hasil := perbaruiBarisEnv("OPENAI_API_KEY=lama\nOPENAI_API_KEY=\"bar\nbaz\"\nLAIN=x\n", kunciTerkelolaB604, "baru")
		if hasil != "OPENAI_API_KEY=baru\nLAIN=x\n" {
			t.Errorf("ekor duplikat multiline tertinggal:\n%q", hasil)
		}
		if err := verifikasiEnvHermes(hasil, kunciTerkelolaB604, "baru"); err != nil {
			t.Errorf("verifikasiEnvHermes menolak hasil bersih: %v", err)
		}
	})
}

// TestB604VerifikasiEnvHermesMenolakKunciTertelan mengunci sisi
// verifikasi B-604: keluaran penyunting lama (kunci diganti DI
// DALAM kutip) wajib DITOLAK verifikasi, bukan diloloskan.
func TestB604VerifikasiEnvHermesMenolakKunciTertelan(t *testing.T) {
	for _, tc := range []struct {
		nama   string
		konten string
	}{
		{"kunci-tertelan-dq", "FOO=\"bar\nOPENAI_API_KEY=baru\nbaz\"\nLAIN=x\n"},
		{"kunci-tertelan-sq", "FOO='bar\nOPENAI_API_KEY=baru\nbaz'\nLAIN=x\n"},
		{"kunci-ganda-luar", "OPENAI_API_KEY=baru\nOPENAI_API_KEY=baru\n"},
		{"nilai-salah", "OPENAI_API_KEY=salah\n"},
		{"kunci-hilang", "FOO=bar\nLAIN=x\n"},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			if err := verifikasiEnvHermes(tc.konten, kunciTerkelolaB604, "baru"); err == nil {
				t.Errorf("verifikasiEnvHermes meloloskan %s", tc.nama)
			}
		})
	}
}

// sisipNULB601 menyisipkan byte NUL pada posisi-posisi yang
// diminta (dari belakang agar indeks tetap).
func sisipNULB601(data []byte, posisi ...int) []byte {
	d := append([]byte(nil), data...)
	for i := len(posisi) - 1; i >= 0; i-- {
		p := posisi[i]
		d = append(d[:p], append([]byte{0}, d[p:]...)...)
	}
	return d
}

// basisB601Panjang adalah berkas .env realistis 711 byte: 12 baris
// nilai aksen/CJK (rekonstruksi berkas 840 byte PB15).
func basisB601Panjang() string {
	var sb strings.Builder
	for i := 1; i <= 12; i++ {
		fmt.Fprintf(&sb, "CATATAN%d=café naïve façade déjà vu 中文中文中文\n", i)
	}
	return sb.String()
}

// TestB601BatasSahTigaNULLiarTetapDitolak mengunci keputusan
// BATAS SAH B-601: tepat 3 NUL liar TETAP ditolak jalur
// proporsional (fail-closed; berkas utuh, Configure gagal jujur).
// Sel (a): 63 byte, NUL di 0,1,4 — kerapatan 4,76%, BE{latin:3
// anti:0 cacat:0}. Sel (b): 714 byte, NUL di tengah berkas
// (20,21,126) — kerapatan 0,42%, BE{latin:3 anti:0 cacat:0}.
// Kajian lantai 1/16 (lihat komentar berkas ini) membuktikan
// lantai itu tak dapat memisahkan kedua sel ini dari UTF-16
// sungguhan yang encer — jadi perilaku ini DIPERTAHANKAN.
func TestB601BatasSahTigaNULLiarTetapDitolak(t *testing.T) {
	basisPendek := "LAIN=cafe\xcc\x81 na\xc3\xafve fa\xc3\xa7ade d\xc3\xa9j\xc3\xa0 vu\nKUNCI=GANTI_nilai-b601\n"
	periksaEnvUTF16DitolakB531(t, sisipNULB601([]byte(basisPendek), 0, 1, 4), "UTF-16BE")
	periksaEnvUTF16DitolakB531(t, sisipNULB601([]byte(basisB601Panjang()), 20, 21, 126), "UTF-16BE")
}

// TestB601CJKEncerTetapDitolak mengunci ALASAN lantai B-601
// mustahil: UTF-16LE sungguhan yang didominasi CJK — kelas yang
// dilindungi B-541 — berkerapatan NUL LEBIH RENDAH dari pemicu
// K1, dengan penilaian orientasi yang sama persis, sehingga
// lantai kerapatan mana pun yang memblokir K1 memblokir berkas
// ini juga (dan menjadikannya sukses-bohong). "A="+20×中: 6,52%
// (hanya 0,27 poin di atas lantai 1/16); "A="+50×中: 2,83%;
// "CATATAN="+100×中: 4,13% — ketiganya {latin:3/9 anti:0 cacat:0}.
func TestB601CJKEncerTetapDitolak(t *testing.T) {
	for _, tc := range []struct {
		nama string
		isi  string
	}{
		{"A= + 20 CJK", "A=" + strings.Repeat("中", 20) + "\n"},
		{"A= + 50 CJK", "A=" + strings.Repeat("中", 50) + "\n"},
		{"CATATAN= + 100 CJK", "CATATAN=" + strings.Repeat("中", 100) + "\n"},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			periksaEnvUTF16DitolakB531(t, utf16SungguhanTanpaBOM(tc.isi, false), "UTF-16LE")
		})
	}
}

// selStrideB602 membangun teks UTF-8 sah sepanjang `panjang` byte
// dengan NUL berstride s mulai fase f, di atas huruf ASCII + satu
// '=' di luar grid NUL (posisi 10, atau 11 bila bertabrakan).
// tanpaSamaDengan menghilangkan '=' itu.
func selStrideB602(s, f, panjang int, tanpaSamaDengan bool) []byte {
	b := make([]byte, panjang)
	for i := range b {
		b[i] = 'a' + byte(i%26)
	}
	posEq := 10
	if (posEq-f)%s == 0 {
		posEq = 11
	}
	if !tanpaSamaDengan {
		b[posEq] = '='
	}
	for p := f; p < panjang; p += s {
		if p == posEq {
			continue
		}
		b[p] = 0
	}
	return b
}

// TestB602SapuanStrideGenap adalah tabel sapuan mekanis B-602
// (perluasan B-583(b), redaksi — perilaku dikunci apa adanya):
// NUL stride-genap 2/4/6/8 × semua fase, panjang 96 dan 120 byte,
// semuanya ditolak det16 klasik (40/40); stride ganjil 3/5/7
// semuanya lolos (0/30 — NUL selang-seling paritas). Batas tajam:
// stride-8 fase-1 dengan '=' menimpa posisi NUL (9) menghapus
// NUL ke-12 — 11 NUL (len 96) / 14 NUL (len 120) di bawah minimum
// klasik n/4 — sehingga lolos; kontrol '=' di luar grid (10)
// tetap ditolak.
func TestB602SapuanStrideGenap(t *testing.T) {
	ditolak, lolos := 0, 0
	for _, panjang := range []int{96, 120} {
		for _, s := range []int{2, 4, 6, 8} {
			for f := 0; f < s; f++ {
				if deteksiUTF16TanpaBOM(selStrideB602(s, f, panjang, false)) == "" {
					t.Errorf("stride genap s=%d f=%d len=%d lolos, mau ditolak", s, f, panjang)
				} else {
					ditolak++
				}
			}
		}
		for _, s := range []int{3, 5, 7} {
			for f := 0; f < s; f++ {
				if deteksiUTF16TanpaBOM(selStrideB602(s, f, panjang, false)) != "" {
					t.Errorf("stride ganjil s=%d f=%d len=%d ditolak, mau lolos", s, f, panjang)
				} else {
					lolos++
				}
			}
		}
	}
	if ditolak != 40 {
		t.Errorf("sapuan stride genap: %d/40 ditolak", ditolak)
	}
	if lolos != 30 {
		t.Errorf("sapuan stride ganjil: %d/30 lolos", lolos)
	}
	for _, panjang := range []int{96, 120} {
		// Batas: SATU '=' menimpa posisi NUL 9 (stride-8 fase-1);
		// NUL tinggal 11 (len 96) / 14 (len 120) — di bawah
		// minimum klasik n/4 (12/15) — sehingga lolos.
		batas := make([]byte, panjang)
		for i := range batas {
			batas[i] = 'a' + byte(i%26)
		}
		for p := 1; p < panjang; p += 8 {
			batas[p] = 0
		}
		batas[9] = '='
		if deteksiUTF16TanpaBOM(batas) != "" {
			t.Errorf("batas stride-8 fase-1 len=%d ditolak, mau lolos (NUL tinggal %d)", panjang, strings.Count(string(batas), "\x00"))
		}
		kontrol := selStrideB602(8, 1, panjang, false)
		kontrol[10] = '='
		if deteksiUTF16TanpaBOM(kontrol) == "" {
			t.Errorf("kontrol stride-8 fase-1 len=%d lolos, mau ditolak", panjang)
		}
	}
	// Ikat ke jalur Configure nyata: satu sel genap ditolak
	// jujur, satu sel ganjil diterima dan kuncinya tertulis.
	periksaEnvUTF16DitolakB531(t, selStrideB602(4, 2, 96, false), "UTF-16BE")
	home := t.TempDir()
	envPath := filepath.Join(home, ".hermes", ".env")
	tulisBerkasPRD(t, envPath, selStrideB602(3, 0, 96, false))
	if err := terapkanPRD(t, home, "hermes", "GANTI_kunci-b602"); err != nil {
		t.Fatalf("Configure menolak sel stride ganjil: %v", err)
	}
	tertulis, err := os.ReadFile(envPath)
	if err != nil {
		t.Fatalf("membaca .env hasil: %v", err)
	}
	if !strings.Contains(string(tertulis), "OPENAI_API_KEY=GANTI_kunci-b602") {
		t.Errorf("kunci tidak tertulis atas sel stride ganjil:\n%q", tertulis)
	}
}
