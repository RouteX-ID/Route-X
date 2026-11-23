package cliconfig

import (
	"strings"
	"testing"

	yaml "go.yaml.in/yaml/v3"
)

// FASE 35 — B-688 (PB22-01): penulis blok `model:` Hermes membuang
// jangkar pada baris sub-kunci TERKELOLA (susunBlokModelHermes →
// saringIsiBlokHermes membuang segmen terkelola utuh, jangkarnya
// ikut); alias yang merujuknya lestari tetapi yatim → keluaran tak
// terurai ("unknown anchor"), verifikasi menolak, dan Configure
// Hermes mustahil atas config yang sah. Kelas persis B-551
// (tingkat-atas, perbaruiYAMLTopLevel) — di sana jangkar dipanen
// dari baris terkelola lama dan dipasang pada baris pengganti;
// pengunci ini menuntut perlakuan yang sama di tingkat sub-kunci
// blok model, termasuk entri flow map dan pemisah CR/CRLF.

// susunHermesB688 menjalankan penyusun blok model atas masukan dan
// menuntut hasil lolos verifikasi produk (urai YAML sungguhan +
// sub-kunci efektif).
func susunHermesB688(t *testing.T, masukan string) string {
	t.Helper()
	hasil := susunBlokModelHermes(masukan, "model-baru", "http://gw.local/v1", "GANTI_kunciuji")
	if err := verifikasiHasilHermes(hasil, "model-baru", "http://gw.local/v1", "GANTI_kunciuji"); err != nil {
		t.Fatalf("verifikasi hasil menolak keluaran: %v\nkeluaran:\n%s", err, hasil)
	}
	return hasil
}

// TestB688JangkarSubKunciDirujukLuarBlok — bentuk persis PB22-01:
// jangkar pada sub-kunci terkelola `default`, alias di luar blok.
func TestB688JangkarSubKunciDirujukLuarBlok(t *testing.T) {
	masukan := "model:\n" +
		"  provider: custom\n" +
		"  default: &defmodel \"model-lama\"\n" +
		"  base_url: \"http://lama\"\n" +
		"  api_mode: chat_completions\n" +
		"turunan: *defmodel\n"
	hasil := susunHermesB688(t, masukan)
	if !strings.Contains(hasil, "&defmodel") {
		t.Errorf("jangkar &defmodel hilang dari keluaran:\n%s", hasil)
	}
	var doc map[string]any
	if err := yaml.Unmarshal([]byte(hasil), &doc); err != nil {
		t.Fatalf("keluaran tidak terurai: %v", err)
	}
	if doc["turunan"] != "model-baru" {
		t.Errorf("alias *defmodel terbaca %v, mau model-baru (nilai blok gabungan)", doc["turunan"])
	}
}

// TestB688JangkarSubKunciDirujukDalamBlok — alias berada pada
// sub-kunci TAK-terkelola di blok yang sama (segmennya
// dipertahankan); jangkar pada sub-kunci terkelola tetap wajib
// lestari agar alias yang dipertahankan tidak yatim.
func TestB688JangkarSubKunciDirujukDalamBlok(t *testing.T) {
	masukan := "model:\n" +
		"  default: &d \"model-lama\"\n" +
		"  catatan: *d\n"
	hasil := susunHermesB688(t, masukan)
	var doc map[string]any
	if err := yaml.Unmarshal([]byte(hasil), &doc); err != nil {
		t.Fatalf("keluaran tidak terurai: %v", err)
	}
	blok := doc["model"].(map[string]any)
	if blok["catatan"] != "model-baru" {
		t.Errorf("catatan (alias *d) terbaca %v, mau model-baru", blok["catatan"])
	}
}

// TestB688JangkarSesudahTag — properti node boleh berurutan
// tag-lalu-jangkar (`default: !tag &d nilai`); jangkarnya tetap
// jangkar sub-kunci terkelola dan wajib dipanen.
func TestB688JangkarSesudahTag(t *testing.T) {
	masukan := "model:\n" +
		"  base_url: !!str &bu \"http://lama\"\n" +
		"salinan: *bu\n"
	hasil := susunHermesB688(t, masukan)
	if !strings.Contains(hasil, "&bu") {
		t.Errorf("jangkar &bu (sesudah tag) hilang dari keluaran:\n%s", hasil)
	}
	var doc map[string]any
	if err := yaml.Unmarshal([]byte(hasil), &doc); err != nil {
		t.Fatalf("keluaran tidak terurai: %v", err)
	}
	if doc["salinan"] != "http://gw.local/v1" {
		t.Errorf("alias *bu terbaca %v, mau http://gw.local/v1", doc["salinan"])
	}
}

// TestB688JangkarEntriFlowMap — blok model berbentuk flow map:
// jangkar pada entri terkelola di dalam flow map juga dibuang
// penulis (pecahFlowMapHermes melewatkan entri terkelola utuh).
func TestB688JangkarEntriFlowMap(t *testing.T) {
	masukan := "model: {default: &fd model-lama, catatan: disimpan}\n" +
		"turunan: *fd\n"
	hasil := susunHermesB688(t, masukan)
	if !strings.Contains(hasil, "&fd") {
		t.Errorf("jangkar &fd dari flow map hilang dari keluaran:\n%s", hasil)
	}
	var doc map[string]any
	if err := yaml.Unmarshal([]byte(hasil), &doc); err != nil {
		t.Fatalf("keluaran tidak terurai: %v", err)
	}
	if doc["turunan"] != "model-baru" {
		t.Errorf("alias *fd terbaca %v, mau model-baru", doc["turunan"])
	}
	blok := doc["model"].(map[string]any)
	if blok["catatan"] != "disimpan" {
		t.Errorf("entri tak-terkelola flow map hilang: %v", blok)
	}
}

// TestB688JangkarSubKunciCRLFdanCR — jangkar sub-kunci pada berkas
// CRLF dan pada berkas CR-murni (pemisah tersembunyi): keduanya
// jalur pecah baris yang sama dengan bukti PB22-01 (LF maupun CR).
func TestB688JangkarSubKunciCRLFdanCR(t *testing.T) {
	for nama, masukan := range map[string]string{
		"CRLF":    "model:\r\n  default: &dc \"model-lama\"\r\nturunan: *dc\r\n",
		"CR":      "model:\r  default: &dr \"model-lama\"\rturunan: *dr\r",
		"jangkar": "",
	} {
		if masukan == "" {
			continue
		}
		t.Run(nama, func(t *testing.T) {
			hasil := susunHermesB688(t, masukan)
			var doc map[string]any
			if err := yaml.Unmarshal([]byte(hasil), &doc); err != nil {
				t.Fatalf("keluaran tidak terurai: %v\n%s", err, hasil)
			}
			if doc["turunan"] != "model-baru" {
				t.Errorf("alias terbaca %v, mau model-baru:\n%s", doc["turunan"], hasil)
			}
		})
	}
}

// TestB688JangkarTakTerkelolaTidakBerubah — kontrol: jangkar pada
// sub-kunci TAK-terkelola dipertahankan apa adanya (segmennya
// tidak dibuang) — perilaku ini sudah benar di base dan tidak
// boleh berubah.
func TestB688JangkarTakTerkelolaTidakBerubah(t *testing.T) {
	masukan := "model:\n" +
		"  default: \"model-lama\"\n" +
		"  ekstra: &e nilai-ekstra\n" +
		"salinan: *e\n"
	hasil := susunHermesB688(t, masukan)
	var doc map[string]any
	if err := yaml.Unmarshal([]byte(hasil), &doc); err != nil {
		t.Fatalf("keluaran tidak terurai: %v", err)
	}
	if doc["salinan"] != "nilai-ekstra" {
		t.Errorf("alias sub-kunci tak-terkelola terbaca %v, mau nilai-ekstra", doc["salinan"])
	}
}

// FASE 35 — B-689 (PB22-02): fidelitas NILAI apiKey jalur .env
// Hermes. Penulis menulis nilai MENTAH (perbaruiBarisEnv) dan
// verifikasi lama (verifikasiEnvHermes) membaca lebih longgar
// dari oracle python-dotenv 1.2.4: harness diferensial W1 atas
// 100 kasus membuktikan 24 sukses-bohong, 0 tolak-palsu, pada
// tiga kelas — (a) komentar inline `\s+#…` (oracle memotong
// nilai di situ), (b) kutip pembuka tak tertutup (oracle: kunci
// ABSENT), (c) interpolasi `${...}` (pemuat berbawaan
// interpolate=True membaca nilai berubah). Keputusan induk:
// nilai yang tak bisa dituliskan setia secara mentah DITOLAK
// JUJUR — pengunci ini adalah gridnya: tiap nilai dinilai
// persis seperti jalur produksi (perbaruiBarisEnv lalu
// verifikasiEnvHermes atas hasil), dan vonisnya dibandingkan
// dengan bacaan oracle yang terbukti di bukti W1/diferensial.
func TestB689GridNilaiEnvVsOracle(t *testing.T) {
	kasus := []struct {
		nama     string
		nilai    string
		ditolak  bool // vonis yang dituntut: verifikasi wajib menolak
		bacaOrcl string
		kunciAda bool
	}{
		// Kontrol setia — oracle membaca persis niat; wajib LULUS.
		{"kontrol-base62", "biasa123", false, "biasa123", true},
		{"kontrol-charset-kunci", "sk-abc_DEF.123", false, "sk-abc_DEF.123", true},
		{"kontrol-dolar-tanpa-kurung", "a$b", false, "a$b", true},
		{"kontrol-pagar-tanpa-spasi", "abc#def", false, "abc#def", true},
		{"kontrol-spasi-internal", "abc def", false, "abc def", true},
		// Kelas (a): komentar inline — oracle memotong di \s+#.
		{"inline-spasi", "abc #def", true, "abc", true},
		{"inline-tab", "abc\t#def", true, "abc", true},
		{"inline-nbsp", "abc #def", true, "abc", true},
		{"inline-vt", "abc\v#def", true, "abc", true},
		{"inline-ff", "abc\f#def", true, "abc", true},
		{"inline-ideographic", "abc　#def", true, "abc", true},
		{"inline-pagar-di-ujung", "abc #", true, "abc", true},
		// Kelas (b): kutip pembuka tak tertutup — oracle: absent.
		{"kutip-ganda-terbuka", "\"abc", true, "", false},
		{"kutip-tunggal-terbuka", "'abc", true, "", false},
		// Kelas (c): interpolasi ${...} — pemuat berbawaan
		// interpolate=True membaca nilai berubah.
		{"interpolasi-tengah", "a${FOO}b", true, "ab", true},
		{"interpolasi-penuh", "${FOO}", true, "", true},
		// Sudah ditolak jujur di base (fail-closed) — arah
		// penolakannya tidak boleh berbalik menjadi lulus.
		{"kutip-ganda-lengkap", "\"abc\"", true, "abc", true},
		{"kutip-tunggal-lengkap", "'abc'", true, "abc", true},
		{"spasi-tepi-depan", " abc", true, "abc", true},
		{"spasi-tepi-belakang", "abc ", true, "abc", true},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			hasil := perbaruiBarisEnv("", "OPENAI_API_KEY", tc.nilai)
			err := verifikasiEnvHermes(hasil, "OPENAI_API_KEY", tc.nilai)
			if tc.ditolak && err == nil {
				t.Errorf("nilai %q LULUS verifikasi padahal oracle membaca %q (kunciAda=%v) — sukses-bohong B-689", tc.nilai, tc.bacaOrcl, tc.kunciAda)
			}
			if !tc.ditolak && err != nil {
				t.Errorf("nilai setia %q DITOLAK verifikasi: %v — tolak-palsu", tc.nilai, err)
			}
		})
	}
}

// FASE 35 — B-696 (PB22-09): klaim komentar seri pada tiga fungsi
// pemisahDominan* ("seri → \"\\n\"") tak persis: implementasi
// mengiterasi calon berurutan dengan perbandingan ketat, jadi
// seri dimenangkan calon SERI yang PALING AWAL dalam urutan
// prioritas — seri CRLF-vs-CR menghasilkan "\r\n", bukan "\n".
// Perilaku ini sendiri yang dikunci di sini (perbaikannya adalah
// teks komentar yang kini menyatakan perilaku ini).
func TestB696SeriPemisahDominan(t *testing.T) {
	// Seri CRLF (2) vs CR (2), tanpa LF: pemenang "\r\n".
	if pem := pemisahDominanEnv([]barisEnv{
		{teks: "a", pem: "\r\n"}, {teks: "b", pem: "\r"},
		{teks: "c", pem: "\r\n"}, {teks: "d", pem: "\r"},
	}); pem != "\r\n" {
		t.Errorf("pemisahDominanEnv seri CRLF/CR = %q, mau %q", pem, "\r\n")
	}
	// Seri yang menyertakan LF di puncak: LF menang (paling awal).
	if pem := pemisahDominanEnv([]barisEnv{
		{teks: "a", pem: "\n"}, {teks: "b", pem: "\r\n"},
		{teks: "c", pem: "\n"}, {teks: "d", pem: "\r\n"},
	}); pem != "\n" {
		t.Errorf("pemisahDominanEnv seri LF/CRLF = %q, mau %q", pem, "\n")
	}
	if pem := pemisahDominanJSONC("a\r\nb\rc\r\nd\r"); pem != "\r\n" {
		t.Errorf("pemisahDominanJSONC seri CRLF/CR = %q, mau %q", pem, "\r\n")
	}
	if pem := pemisahDominanYAML([]barisYAML{
		{teks: "a", pem: "\r\n"}, {teks: "b", pem: "\r"},
		{teks: "c", pem: "\r\n"}, {teks: "d", pem: "\r"},
	}); pem != "\r\n" {
		t.Errorf("pemisahDominanYAML seri CRLF/CR = %q, mau %q", pem, "\r\n")
	}
}
