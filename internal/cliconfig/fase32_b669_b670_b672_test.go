package cliconfig

import (
	"encoding/json"
	"strings"
	"testing"
)

// Fase 32 — MR-A: fidelitas pemindai .env terhadap oracle pada
// karakter tepi (B-669, B-670) dan keluarga CR-murni JSONC
// (B-672). Bukti asal: Putaran Bersih #19 PB19-01/02/04/05
// (probe W1/W4, fuzz diferensial + e2e vs oracle python-dotenv
// 1.2.4). Test di berkas ini menamai jalur butirnya:
// adalahPemisahHorizontalEnv + perbaruiBarisEnv +
// verifikasiEnvHermes untuk B-669/B-670, tetapkanKunciJSONC +
// uraiJSONCToleran untuk B-672.

// titikPemisahHorizontalOracle adalah daftar titik kode anggota
// kelas [^\S\r\n] regex Unicode (kelas pemisah horizontal
// python-dotenv), DIHASILKAN MEKANIS dari enumerasi regex
// Python atas seluruh rentang Unicode — bukan daftar tulisan
// tangan. Inilah kunci mekanis B-669: kesetaraan kelas pemindai
// terhadap oracle dibuktikan untuk SETIAP titik kode, bukan
// sampel.
var titikPemisahHorizontalOracle = map[rune]bool{
	0x0009: true, 0x000B: true, 0x000C: true, 0x001C: true,
	0x001D: true, 0x001E: true, 0x001F: true, 0x0020: true,
	0x0085: true, 0x00A0: true, 0x1680: true, 0x2000: true,
	0x2001: true, 0x2002: true, 0x2003: true, 0x2004: true,
	0x2005: true, 0x2006: true, 0x2007: true, 0x2008: true,
	0x2009: true, 0x200A: true, 0x2028: true, 0x2029: true,
	0x202F: true, 0x205F: true, 0x3000: true,
}

// TestB669KesetaraanKelasPemisahOracle mengunci B-669 secara
// mekanis: untuk SETIAP titik kode Unicode, keanggotaan kelas
// adalahPemisahHorizontalEnv wajib sama dengan daftar oracle di
// atas. Komentar lama mengklaim kelas "persis, terverifikasi
// atas 19 titik kode calon" — enumerasi itu tidak memuat
// U+001C–U+001F yang oleh \s Python dihitung spasi, sehingga
// pemindai melewatkan keempatnya di semua situs kelas-spasi
// (residu B-662, PB19-01).
func TestB669KesetaraanKelasPemisahOracle(t *testing.T) {
	for r := rune(0); r <= 0x10FFFF; r++ {
		mau := titikPemisahHorizontalOracle[r]
		if dapat := adalahPemisahHorizontalEnv(r); dapat != mau {
			t.Fatalf("adalahPemisahHorizontalEnv(U+%04X) = %v, mau %v (kelas oracle)", r, dapat, mau)
		}
	}
	// ZWSP U+200B BUKAN spasi di kedua pihak — kontrol negatif.
	if adalahPemisahHorizontalEnv(0x200B) {
		t.Errorf("U+200B (ZWSP) bukan pemisah di oracle maupun Go")
	}
}

// TestB669ManifestasiFS mengunci enam manifestasi PB19-01 pada
// jalur tulis nyata perbaruiBarisEnv: berkas yang memuat
// separator U+001C–U+001F di posisi mana pun wajib diperlakukan
// persis seperti berkas tanpa separator itu — bentang yang
// oracle kenali terbuka, bentang semu tidak terbuka, dan kunci
// terkelola di dalam bentang tidak diganti di tempat.
func TestB669ManifestasiFS(t *testing.T) {
	seps := []string{"\u001c", "\u001d", "\u001e", "\u001f"}
	for _, sep := range seps {
		// fs1: nama ber-FS TIDAK membuka bentang semu (oracle
		// membuang baris itu sebagai binding galat): baris kunci
		// di "dalam bentang" adalah penetapan sungguhan (duplikat)
		// dan dibuang, kemunculan pertama yang berlaku.
		t.Run("fs1-nama-berpemisah", func(t *testing.T) {
			isi := "OPENAI_API_KEY=vawal32\nFOO" + sep + "BAR=\"bar\nOPENAI_API_KEY=vdiikat32\nbaz\"\n"
			hasil := perbaruiBarisEnv(isi, kunciTerkelolaB604, "vbaru32")
			if n := strings.Count(hasil, "OPENAI_API_KEY=vbaru32"); n != 1 {
				t.Errorf("sep %q: kunci baru muncul %d kali, mau 1:\n%q", sep, n, hasil)
			}
			if strings.Contains(hasil, "vdiikat32") {
				t.Errorf("sep %q: nilai di dalam bentang semu bertahan (sukses-bohong):\n%q", sep, hasil)
			}
			if err := verifikasiEnvHermes(hasil, kunciTerkelolaB604, "vbaru32"); err != nil {
				t.Errorf("sep %q: verifikasi menolak hasil fs1: %v", sep, err)
			}
		})
		// fs3: export + FS + kunci terkutip berisi '=' membuka
		// bentang B-643 yang sama seperti export + spasi.
		t.Run("fs3-export-kunci-terkutip", func(t *testing.T) {
			isi := "export" + sep + "'FO=O'='bar\nOPENAI_API_KEY=vlama32\nbaz'\n"
			hasil := perbaruiBarisEnv(isi, kunciTerkelolaB604, "vbaru32")
			if mau := isi + "OPENAI_API_KEY=vbaru32\n"; hasil != mau {
				t.Errorf("sep %q: fs3:\n%q\nmau:\n%q", sep, hasil, mau)
			}
		})
		// fs5: FS di awal baris sebelum kunci terkutip — oracle
		// mengonsumsi \s* awal binding lalu membaca kunci itu.
		t.Run("fs5-awal-baris", func(t *testing.T) {
			isi := sep + "'FO=O'='bar\nOPENAI_API_KEY=vlama32\nbaz'\n"
			hasil := perbaruiBarisEnv(isi, kunciTerkelolaB604, "vbaru32")
			if mau := isi + "OPENAI_API_KEY=vbaru32\n"; hasil != mau {
				t.Errorf("sep %q: fs5:\n%q\nmau:\n%q", sep, hasil, mau)
			}
		})
		// fs4: FS sebelum kemunculan kunci terkelola kedua —
		// baris itu penetapan sungguhan bagi oracle (duplikat),
		// wajib dikenali dan dibuang, bukan tertinggal membaca
		// nilai lama secara last-wins.
		t.Run("fs4-duplikat-berpemisah", func(t *testing.T) {
			isi := "OPENAI_API_KEY=vawal32\n" + sep + "OPENAI_API_KEY=vlama32\n"
			hasil := perbaruiBarisEnv(isi, kunciTerkelolaB604, "vbaru32")
			if n := strings.Count(hasil, "OPENAI_API_KEY=vbaru32"); n != 1 {
				t.Errorf("sep %q: kunci baru muncul %d kali, mau 1:\n%q", sep, n, hasil)
			}
			if strings.Contains(hasil, "vlama32") {
				t.Errorf("sep %q: duplikat ber-FS tertinggal (last-wins membaca lama):\n%q", sep, hasil)
			}
			if err := verifikasiEnvHermes(hasil, kunciTerkelolaB604, "vbaru32"); err != nil {
				t.Errorf("sep %q: verifikasi menolak hasil fs4: %v", sep, err)
			}
		})
		// fs6: FS sesudah '=' sebelum nilai terkutip — oracle
		// mengonsumsi \s* lalu nilai membuka bentang.
		t.Run("fs6-sesudah-sama-dengan", func(t *testing.T) {
			isi := "FOO=" + sep + "\"bar\nOPENAI_API_KEY=vlama32\nbaz\"\n"
			hasil := perbaruiBarisEnv(isi, kunciTerkelolaB604, "vbaru32")
			if mau := isi + "OPENAI_API_KEY=vbaru32\n"; hasil != mau {
				t.Errorf("sep %q: fs6:\n%q\nmau:\n%q", sep, hasil, mau)
			}
		})
		// fs2: export + FS + kunci terkutip multiline membuka
		// bentang kunci B-661 yang sama seperti export + spasi.
		t.Run("fs2-export-kunci-multiline", func(t *testing.T) {
			isi := "export" + sep + "'FOO\nOPENAI_API_KEY=vlama32\nBAR'='bar'\n"
			hasil := perbaruiBarisEnv(isi, kunciTerkelolaB604, "vbaru32")
			if mau := isi + "OPENAI_API_KEY=vbaru32\n"; hasil != mau {
				t.Errorf("sep %q: fs2:\n%q\nmau:\n%q", sep, hasil, mau)
			}
		})
	}
}

// TestB670NilaiTakTertutupSesudahKunciMultiline mengunci
// PB19-02 (residu B-661): sesudah penutup kunci terkutip
// multiline, nilai terkutip yang TIDAK pernah tertutup sampai
// EOF tidak membatalkan bentang nama kunci — oracle membuang
// pernyataan itu sampai baris penutup kunci, jadi kunci
// terkelola di DALAM nama tetap isi nama (absent bagi oracle)
// dan kunci baru ditempel di luar, bukan diganti di tempat.
func TestB670NilaiTakTertutupSesudahKunciMultiline(t *testing.T) {
	for _, tc := range []struct {
		nama string
		isi  string
	}{
		{"nilai-sq-taktertutup", "'FOO\nOPENAI_API_KEY=vlama32\nBAR'='bar\nZZZ=1\n"},
		{"nilai-dq-taktertutup", "'FOO\nOPENAI_API_KEY=vlama32\nBAR'=\"bar\nZZZ=1\n"},
		{"nilai-sq-taktertutup-tanpa-isi", "'FOO\nOPENAI_API_KEY=vlama32\nBAR'='bar"},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			hasil := perbaruiBarisEnv(tc.isi, kunciTerkelolaB604, "vbaru32")
			mau := tc.isi
			if !strings.HasSuffix(mau, "\n") {
				mau += "\n"
			}
			mau += "OPENAI_API_KEY=vbaru32\n"
			if hasil != mau {
				t.Errorf("B-670 (%s):\n%q\nmau:\n%q", tc.nama, hasil, mau)
			}
			if err := verifikasiEnvHermes(hasil, kunciTerkelolaB604, "vbaru32"); err != nil {
				t.Errorf("verifikasiEnvHermes menolak hasil B-670 (%s): %v", tc.nama, err)
			}
		})
	}

	// Kontrol pembeda: nilai yang TERTUTUP pada baris berikutnya
	// tetap memperpanjang bentang melewati nilai itu (perilaku
	// B-661 yang sudah terkunci tidak berubah).
	t.Run("kontrol-nilai-tertutup", func(t *testing.T) {
		isi := "'FOO\nOPENAI_API_KEY=vlama32\nBAR'='bar\nOPENAI_API_KEY=vdalambentang32\nbaz'\n"
		hasil := perbaruiBarisEnv(isi, kunciTerkelolaB604, "vbaru32")
		mau := isi + "OPENAI_API_KEY=vbaru32\n"
		if hasil != mau {
			t.Errorf("kontrol nilai tertutup:\n%q\nmau:\n%q", hasil, mau)
		}
	})
}

// TestB672JSONCCRMurni mengunci B-672: keluarga CR-murni di
// jalur JSONC (satu akar dengan B-666) — penulis sisip
// menghitung CR sebagai calon pemisah dominan, dan kedua
// pengurai (uraiJSONCToleran + lewatiRuangKomentarJSONC lewat
// penyunting) mengakhiri komentar // pada CR juga, bukan hanya
// LF. Pra-perbaikan: berkas opencode CR-murni berkomentar //
// tidak bisa di-Configure sama sekali (komentar menelan sisa
// berkas → urai gagal → ditolak jujur), dan sisipan penulis
// keluar campuran LF pada berkas CR-murni.
func TestB672JSONCCRMurni(t *testing.T) {
	// Penulis: sisipan pada objek tak-kosong CR-murni memakai
	// pemisah CR dan indentasi baris yang benar — tak ada LF
	// telanjang dalam hasil.
	t.Run("penulis-objek-tak-kosong", func(t *testing.T) {
		asal := "{\r  \"a\": 1\r}"
		hasil, err := tetapkanKunciJSONC(asal, 0, "b", "2")
		if err != nil {
			t.Fatalf("tetapkanKunciJSONC CR-murni: %v", err)
		}
		if strings.Contains(hasil, "\n") {
			t.Errorf("hasil sisip JSONC CR-murni memuat LF:\n%q", hasil)
		}
		if !strings.Contains(hasil, "\r  \"b\": 2") {
			t.Errorf("sisipan CR-murni tanpa pemisah+indentasi CR:\n%q", hasil)
		}
	})

	// Penulis: objek kosong CR-murni.
	t.Run("penulis-objek-kosong", func(t *testing.T) {
		hasil, err := tetapkanKunciJSONC("{\r}", 0, "b", "2")
		if err != nil {
			t.Fatalf("tetapkanKunciJSONC objek kosong CR: %v", err)
		}
		if strings.Contains(hasil, "\n") {
			t.Errorf("hasil sisip objek kosong CR-murni memuat LF:\n%q", hasil)
		}
	})

	// Pengurai toleran: komentar // berakhir di CR — kunci
	// sesudah komentar tetap terbaca.
	t.Run("pengurai-komentar-cr", func(t *testing.T) {
		asal := "{\r// komentar pengguna\r\"a\": 1\r}"
		peta, err := uraiPetaJSON(uraiJSONCToleran([]byte(asal)))
		if err != nil {
			t.Fatalf("uraiJSONCToleran CR-murni berkomentar: %v", err)
		}
		if n, ok := peta["a"].(json.Number); !ok || n.String() != "1" {
			t.Errorf("kunci sesudah komentar // CR hilang: %v", peta)
		}
	})

	// Penyunting (lewatiRuangKomentarJSONC lewat
	// uraianObjekJSONC): berkas yang sama bisa disunting.
	t.Run("penyunting-komentar-cr", func(t *testing.T) {
		asal := "{\r// komentar pengguna\r\"a\": 1\r}"
		hasil, err := tetapkanKunciJSONC(asal, 0, "b", "2")
		if err != nil {
			t.Fatalf("tetapkanKunciJSONC atas JSONC CR berkomentar //: %v", err)
		}
		if !strings.Contains(hasil, "\"b\": 2") || !strings.Contains(hasil, "// komentar pengguna") {
			t.Errorf("sunting CR berkomentar merusak isi/komentar:\n%q", hasil)
		}
	})

	// Kontrol: perilaku CRLF dan LF tidak berubah (B-666 tetap
	// terkunci oleh testnya sendiri; di sini seri CR vs LF pada
	// dokumen tanpa pemisah tetap "\n").
	t.Run("kontrol-tanpa-pemisah", func(t *testing.T) {
		if pem := pemisahDominanJSONC("{}"); pem != "\n" {
			t.Errorf("pemisah dokumen tanpa pemisah = %q, mau LF", pem)
		}
		if pem := pemisahDominanJSONC("{\r\n\"a\": 1\r\n}"); pem != "\r\n" {
			t.Errorf("pemisah CRLF = %q, mau CRLF", pem)
		}
	})
}
