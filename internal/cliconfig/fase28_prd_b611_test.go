package cliconfig

// fase28_prd_b611_test.go — pengunci Fase 28 PR-D (cliconfig
// B-611): REGRESI Fase 27 PR-D — penolakan palsu nilai multiline
// kunci terkelola yang dibelah pemisah garis tersembunyi.
//
// Bukti Putaran Bersih #15 (PB15-11): nilai kunci terkelola
// berupa skalar multiline — terkutip ("la<SEP>ma", 'la<SEP>ma')
// atau polos (la<SEP>  ma) — yang jeda barisnya pemisah garis
// tersembunyi (CR/NEL/LS/PS) ditolak palsu: penulis membelah
// pada pemisah garis, baris pembuka ditulis ulang, baris
// lanjutannya jadi yatim, verifikasi menolak. Kode pra-PR-D
// (arsip git archive 3ea9ab3) SUKSES atas bentuk-bentuk ini —
// satu "baris-\n" diganti utuh — jadi ini regresi, bukan
// keterbatasan lama. Bentuk LF pra-ada (kode lama juga gagal)
// ikut disapu sebagai kontrol: perbaikan segmen berlaku
// seragam atas semua pemisah garis, jadi LF ikut tertutup bila
// sapuannya hijau (lihat TestB611SapuanMultiline).
//
// Semantik pemuat dibuktikan dengan PyYAML sungguhan (oracle)
// sebelum perbaikan ditulis:
//   - lanjutan polos WAJIB menjorok (spasi): "la\n  ma" -> OK,
//     "la\nma" (kolom 0) -> ScannerError; lanjutan polos yang
//     memuat ": " / ":" di akhir baris -> ScannerError
//     ("mapping values are not allowed here"), jadi garis itu
//     BUKAN lanjutan nilai yang sah.
//   - baris kosong DI ANTARA fragmen polos sah ("la\n\n  ma"),
//     tetapi baris komentar-di-sela ("la\n  # c\n  ma") dan
//     komentar-akhir pada baris pembuka ("la # c\n  ma") DITOLAK
//     PyYAML — keduanya BUKAN lanjutan nilai: penulis tidak
//     boleh menelannya (gagal jujur dipertahankan).
//   - lanjutan terkutip boleh di kolom berapa pun, termasuk
//     baris kosong dan baris mirip-komentar, sampai kutip
//     penutupnya; kutip yang TAK PERNAH menutup -> ScannerError
//     (penulis tidak boleh menelan sampai EOF dan "memperbaiki"
//     berkas tak-sah dengan membuang isinya).
//   - skalar blok (|/>) dan koleksi aliran ([...]/{...}) yang
//     membentang beberapa baris adalah nilai multiline yang
//     sama kelasnya: baris pembuka terkelola yang ditulis ulang
//     wajib membuang/mengganti SELURUH rentangnya.
//
// Semua test end-to-end memanggil applyToolSpecificConfig —
// jalur Configure sungguhan — lewat pembantu terapkanPRD,
// kecuali pengunci satuan terakhir yang mengunci pembantu
// segmen (panjangSegmenNilaiYAML) secara langsung.

import (
	"os"
	"strings"
	"testing"
)

// pemisahB611 adalah sapuan pemisah B-611: keempat pemisah
// tersembunyi B-571 ditambah LF sebagai kontrol — LF adalah
// bentuk pra-ada yang juga gagal di kode lama, dan perbaikan
// segmen berlaku seragam atas semua pemisah garis.
var pemisahB611 = []struct {
	nama string
	sep  string
}{
	{"CR", "\r"},
	{"NEL", "\u0085"},
	{"LS", "\u2028"},
	{"PS", "\u2029"},
	{"LF", "\n"},
}

// alatB611 adalah tool yang memakai penulis tingkat-atas
// (perbaruiYAMLTopLevel: aider, goose) dan penulis blok Hermes
// (susunBlokModelHermes: hermes) — ketiganya menulis ulang
// baris pembuka kunci terkelola yang sama kelasnya.
var alatB611 = []struct {
	tool    string
	kunci   string
	efektif string // nilai efektif yang wajib terbaca sesudah Configure
	hermes  bool
}{
	{"aider", "model", "openai/model-baru", false},
	{"goose", "GOOSE_MODEL", "model-baru", false},
	{"hermes", "model", "model-baru", true},
}

// bentukNilaiB611 adalah sapuan mekanis bentuk skalar multiline
// B-611: tiap bentuk dijalankan atas tiap pemisah × tiap tool.
// nilai(sep) adalah teks nilai SESUDAH "kunci: " (boleh memuat
// pemisah garis di dalamnya).
var bentukNilaiB611 = []struct {
	nama  string
	nilai func(sep string) string
}{
	{"kutip-ganda", func(sep string) string { return "\"la" + sep + "ma\"" }},
	{"kutip-tunggal", func(sep string) string { return "'la" + sep + "ma'" }},
	{"polos", func(sep string) string { return "la" + sep + "  ma" }},
	{"berjangkar-kutip-ganda", func(sep string) string { return "&j \"la" + sep + "ma\"" }},
	{"berjangkar-polos", func(sep string) string { return "&j la" + sep + "  ma" }},
	{"kutip-ganda-3-baris", func(sep string) string { return "\"la" + sep + "ma" + sep + "mb\"" }},
	{"polos-3-baris", func(sep string) string { return "la" + sep + "  ma" + sep + "  mb" }},
	{"polos-kosong-tengah", func(sep string) string { return "la" + sep + sep + "  ma" }},
	{"blok-literal", func(sep string) string { return "|" + sep + "  hello" + sep + "  world" }},
	{"blok-lipat", func(sep string) string { return ">" + sep + "  hello" + sep + "  world" }},
	{"aliran-urutan", func(sep string) string { return "[a," + sep + " b]" }},
	{"aliran-peta", func(sep string) string { return "{a: 1," + sep + " b: 2}" }},
}

// periksaHasilB611 memeriksa hasil Configure atas satu kasus
// sapuan: nilai terkelola efektif, kunci pengguna sesudahnya
// utuh, dan tepat satu kemunculan kunci terkelola.
func periksaHasilB611(t *testing.T, alat struct {
	tool    string
	kunci   string
	efektif string
	hermes  bool
}, konten string) {
	t.Helper()
	doc := uraiYAMLUji(t, konten)
	if doc["lainnya"] != 1 {
		t.Errorf("kunci pengguna 'lainnya' hilang/berubah: %v\n%s", doc["lainnya"], konten)
	}
	if alat.hermes {
		blok, _ := doc["model"].(map[string]any)
		if blok["default"] != "model-baru" {
			t.Errorf("model.default = %v, mau model-baru:\n%s", blok["default"], konten)
		}
		if n := hitungHeaderModelHermes(konten); n != 1 {
			t.Errorf("keluaran memuat %d header model:, mau 1:\n%s", n, konten)
		}
		return
	}
	if doc[alat.kunci] != alat.efektif {
		t.Errorf("%s = %v, mau %s:\n%s", alat.kunci, doc[alat.kunci], alat.efektif, konten)
	}
	if n := strings.Count(konten, alat.kunci+":"); n != 1 {
		t.Errorf("kunci terkelola %s tertulis %d kali, mau 1:\n%s", alat.kunci, n, konten)
	}
}

// TestB611SapuanMultiline adalah sapuan mekanis B-611: semua
// bentuk skalar multiline × pemisah garis × tool yang relevan
// (12 bentuk × 5 pemisah × 3 tool = 180 kasus) — tiap kasus
// memanggil applyToolSpecificConfig sungguhan dan wajib sukses
// dengan nilai terkelola efektif dan kunci pengguna utuh.
func TestB611SapuanMultiline(t *testing.T) {
	for _, pem := range pemisahB611 {
		for _, bentuk := range bentukNilaiB611 {
			for _, alat := range alatB611 {
				t.Run(pem.nama+"/"+bentuk.nama+"/"+alat.tool, func(t *testing.T) {
					home := t.TempDir()
					jalur := jalurKonfigB559(home, alat.tool)
					masukan := alat.kunci + ": " + bentuk.nilai(pem.sep) + "\nlainnya: 1\n"
					tulisBerkasPRD(t, jalur, []byte(masukan))

					if err := terapkanPRD(t, home, alat.tool, ""); err != nil {
						t.Fatalf("applyToolSpecificConfig %s menolak nilai multiline sah (%s/%s): %v\nmasukan: %q", alat.tool, pem.nama, bentuk.nama, err, masukan)
					}
					periksaHasilB611(t, alat, bacaBerkasUji(t, jalur))
				})
			}
		}
	}
}

// TestB611DuplikatMultiline mengunci bahwa duplikat kunci
// terkelola yang dibuang ikut membuang SELURUH nilai
// multilinenya: baris lanjutan duplikat yang tertinggal akan
// menjadi yatim dan verifikasi menolak (atau, untuk polos,
// menempel pada nilai baru).
func TestB611DuplikatMultiline(t *testing.T) {
	for _, pem := range pemisahB611 {
		for _, alat := range alatB611 {
			t.Run(pem.nama+"/"+alat.tool, func(t *testing.T) {
				home := t.TempDir()
				jalur := jalurKonfigB559(home, alat.tool)
				masukan := alat.kunci + ": \"la" + pem.sep + "ma\"\n" +
					alat.kunci + ": lama\n" +
					"lainnya: 1\n"
				tulisBerkasPRD(t, jalur, []byte(masukan))

				if err := terapkanPRD(t, home, alat.tool, ""); err != nil {
					t.Fatalf("applyToolSpecificConfig %s menolak duplikat multiline (%s): %v\nmasukan: %q", alat.tool, pem.nama, err, masukan)
				}
				periksaHasilB611(t, alat, bacaBerkasUji(t, jalur))
			})
		}
	}
}

// TestB611DoubleConfigureByteStabil mengunci byte-stabilitas
// ganda Configure atas nilai multiline: lari kedua tidak boleh
// mengubah satu byte pun dari lari pertama.
func TestB611DoubleConfigureByteStabil(t *testing.T) {
	for _, pem := range pemisahB611 {
		for _, bentuk := range []struct {
			nama  string
			nilai func(sep string) string
		}{
			{"kutip-ganda", bentukNilaiB611[0].nilai},
			{"polos", bentukNilaiB611[2].nilai},
			{"blok-literal", bentukNilaiB611[8].nilai},
		} {
			for _, alat := range alatB611 {
				t.Run(pem.nama+"/"+bentuk.nama+"/"+alat.tool, func(t *testing.T) {
					home := t.TempDir()
					jalur := jalurKonfigB559(home, alat.tool)
					masukan := alat.kunci + ": " + bentuk.nilai(pem.sep) + "\nlainnya: 1\n"
					tulisBerkasPRD(t, jalur, []byte(masukan))

					if err := terapkanPRD(t, home, alat.tool, ""); err != nil {
						t.Fatalf("lari pertama %s (%s/%s): %v", alat.tool, pem.nama, bentuk.nama, err)
					}
					pertama := bacaBerkasUji(t, jalur)
					if err := terapkanPRD(t, home, alat.tool, ""); err != nil {
						t.Fatalf("lari kedua %s (%s/%s): %v", alat.tool, pem.nama, bentuk.nama, err)
					}
					kedua := bacaBerkasUji(t, jalur)
					if pertama != kedua {
						t.Errorf("lari kedua mengubah berkas (%s/%s/%s):\n--- lari 1 ---\n%q\n--- lari 2 ---\n%q", alat.tool, pem.nama, bentuk.nama, pertama, kedua)
					}
					periksaHasilB611(t, alat, kedua)
				})
			}
		}
	}
}

// kontrolGagalB611 adalah masukan yang WAJIB tetap gagal jujur
// sesudah perbaikan — penulis tidak boleh "memperbaiki" berkas
// tak-sah dengan menelan baris sampai EOF atau menelan baris
// yang bukan lanjutan nilai: kutip tak-tertutup (menelan
// sampai EOF akan membuang isi pengguna), lanjutan polos kolom-0
// (bukan lanjutan menurut PyYAML), dan lanjutan polos sesudah
// komentar-akhir pada baris pembuka (komentar mengakhiri nilai
// polos menurut PyYAML). Di semua tool berkas TIDAK berubah.
var kontrolGagalB611 = []struct {
	nama    string
	masukan func(tool, kunci, sep string) string
}{
	{"kutip-tak-tertutup", func(tool, kunci, sep string) string {
		return kunci + ": \"la" + sep + "ma\nlainnya: 1\n"
	}},
	{"polos-kolom-0", func(tool, kunci, sep string) string {
		return kunci + ": la" + sep + "ma\nlainnya: 1\n"
	}},
	{"polos-komentar-akhir", func(tool, kunci, sep string) string {
		return kunci + ": la # komen" + sep + "  ma\nlainnya: 1\n"
	}},
	{"polos-komentar-sela", func(tool, kunci, sep string) string {
		return kunci + ": la" + sep + "  # komen" + sep + "  ma\nlainnya: 1\n"
	}},
	{"polos-kunci-semu", func(tool, kunci, sep string) string {
		return kunci + ": la" + sep + "  sub: x\nlainnya: 1\n"
	}},
}

// TestB611KontrolGagalTetapJujur mengunci pembeda B-611:
// masukan tak-sah menurut PyYAML tetap ditolak dan berkas utuh
// — perbaikan segmen tidak boleh mengubah penolakan jujur
// menjadi perbaikan senyap atas isi pengguna.
//
// Pengecualian TERDOKUMENTASI (polos-kunci-semu + hermes):
// Hermes SELALU mengubah header skalar `model:` menjadi blok
// peta, jadi baris menjorok `  sub: x` sesudahnya terserap
// sebagai sub-kunci blok baru — TERTULIS APA ADANYA, bukan
// dibuang — dan Configure sukses. Itu perilaku pra-perbaikan
// (rentang skalar 1 baris tidak berubah oleh B-611, dan
// penyaring atas rentang kosong itu mengembalikan nil baik
// dulu maupun kini), bukan perbaikan senyap: tidak ada isi
// yang hilang, barisnya tetap terlihat di berkas. Uji ini
// mengunci penyerapan itu (nilai `sub: x` utuh di blok),
// sementara aider/goose — yang menulis ulang skalar menjadi
// skalar satu baris — tetap gagal jujur atas masukan yang sama.
func TestB611KontrolGagalTetapJujur(t *testing.T) {
	for _, pem := range pemisahB611 {
		for _, tc := range kontrolGagalB611 {
			for _, alat := range alatB611 {
				t.Run(pem.nama+"/"+tc.nama+"/"+alat.tool, func(t *testing.T) {
					home := t.TempDir()
					jalur := jalurKonfigB559(home, alat.tool)
					masukan := tc.masukan(alat.tool, alat.kunci, pem.sep)
					tulisBerkasPRD(t, jalur, []byte(masukan))

					if tc.nama == "polos-kunci-semu" && alat.hermes {
						if err := terapkanPRD(t, home, alat.tool, ""); err != nil {
							t.Fatalf("applyToolSpecificConfig hermes menolak penyerapan sub-kunci (%s): %v", pem.nama, err)
						}
						konten := bacaBerkasUji(t, jalur)
						doc := uraiYAMLUji(t, konten)
						blok, _ := doc["model"].(map[string]any)
						if blok["sub"] != "x" {
							t.Errorf("baris menjorok tidak terserap utuh ke blok model: %v\n%s", blok["sub"], konten)
						}
						if doc["lainnya"] != 1 {
							t.Errorf("lainnya = %v, mau 1:\n%s", doc["lainnya"], konten)
						}
						return
					}
					if err := terapkanPRD(t, home, alat.tool, ""); err == nil {
						t.Fatalf("applyToolSpecificConfig %s melaporkan sukses atas masukan tak-sah (%s/%s) — perbaikan senyap B-611\nmasukan: %q\nkeluaran: %q", alat.tool, pem.nama, tc.nama, masukan, bacaBerkasUji(t, jalur))
					}
					mentah, readErr := os.ReadFile(jalur)
					if readErr != nil {
						t.Fatalf("membaca berkas sesudah penolakan: %v", readErr)
					}
					if string(mentah) != masukan {
						t.Errorf("berkas berubah sesudah penolakan jujur:\n%q", string(mentah))
					}
				})
			}
		}
	}
}

// nilaiKutipTerlipatB611 adalah nilai skalar terkutip multiline
// "la<SEP>ma" sesudah diurai yaml.v3 (dan PyYAML): CR, NEL, dan
// LF dilipat menjadi satu spasi, sedangkan LS dan PS
// dipertahankan apa adanya di dalam nilai (preseden B-591
// untuk isi skalar blok).
func nilaiKutipTerlipatB611(sep string) string {
	if sep == "\u2028" || sep == "\u2029" {
		return "la" + sep + "ma"
	}
	return "la ma"
}

// TestB611TakTerkelolaMultilineUtuh adalah kontrol pembeda
// arah: nilai multiline pada kunci TAK-terkelola wajib selamat
// utuh — perbaikan hanya menelan segmen milik kunci terkelola
// yang ditulis ulang/dibuang, bukan nilai orang lain.
func TestB611TakTerkelolaMultilineUtuh(t *testing.T) {
	for _, pem := range pemisahB611 {
		for _, alat := range alatB611 {
			t.Run(pem.nama+"/"+alat.tool, func(t *testing.T) {
				home := t.TempDir()
				jalur := jalurKonfigB559(home, alat.tool)
				masukan := "lainnya: \"la" + pem.sep + "ma\"\n" + alat.kunci + ": lama\n"
				tulisBerkasPRD(t, jalur, []byte(masukan))

				if err := terapkanPRD(t, home, alat.tool, ""); err != nil {
					t.Fatalf("applyToolSpecificConfig %s menolak nilai multiline tak-terkelola (%s): %v", alat.tool, pem.nama, err)
				}
				konten := bacaBerkasUji(t, jalur)
				doc := uraiYAMLUji(t, konten)
				if doc["lainnya"] != nilaiKutipTerlipatB611(pem.sep) {
					t.Errorf("nilai multiline tak-terkelola rusak: %q, mau %q\n%s", doc["lainnya"], nilaiKutipTerlipatB611(pem.sep), konten)
				}
				if alat.hermes {
					blok, _ := doc["model"].(map[string]any)
					if blok["default"] != "model-baru" {
						t.Errorf("model.default = %v, mau model-baru:\n%s", blok["default"], konten)
					}
				} else if doc[alat.kunci] != alat.efektif {
					t.Errorf("%s = %v, mau %s:\n%s", alat.kunci, doc[alat.kunci], alat.efektif, konten)
				}
			})
		}
	}
}

// TestB611SapuanMekanisDimensi mengunci sapuan mekanis B-611
// itu sendiri: dimensinya tidak boleh menyusut diam-diam —
// 12 bentuk × 5 pemisah × 3 tool = 180 kasus end-to-end — dan
// kedua penulis (perbaruiYAMLTopLevel, susunBlokModelHermes)
// memakai pembantu segmen yang sama.
func TestB611SapuanMekanisDimensi(t *testing.T) {
	if got := len(bentukNilaiB611) * len(pemisahB611) * len(alatB611); got != 180 {
		t.Errorf("dimensi sapuan B-611 = %d kasus, mau 180 (12 bentuk × 5 pemisah × 3 tool)", got)
	}
	if len(pemisahB611) != 5 {
		t.Errorf("pemisah B-611 = %d, mau 5 (CR/NEL/LS/PS + kontrol LF)", len(pemisahB611))
	}
	// go test berjalan dengan cwd direktori paket.
	mentah, err := os.ReadFile("manager.go")
	if err != nil {
		t.Fatalf("membaca manager.go: %v", err)
	}
	baris := strings.Split(string(mentah), "\n")
	for _, fungsi := range []string{"perbaruiYAMLTopLevel", "susunBlokModelHermes"} {
		if !fungsiMemakaiPemecah(baris, fungsi, "panjangSegmenNilaiYAML") {
			t.Errorf("fungsi penulis %s tidak memakai panjangSegmenNilaiYAML — segmen tidak dibagi kedua penulis", fungsi)
		}
	}
}

// kasusSegmenB611 adalah pengunci satuan panjangSegmenNilaiYAML:
// baris masukan (sudah dipecah pada pemisah garis) dan jumlah
// baris yang dipakai nilai yang dibuka baris awal.
var kasusSegmenB611 = []struct {
	nama  string
	baris []string
	mau   int
}{
	{"kutip-ganda-2-baris", []string{`model: "la`, `ma"`, "lainnya: 1"}, 2},
	{"kutip-ganda-3-baris", []string{`model: "la`, `ma`, `mb"`, "lainnya: 1"}, 3},
	{"kutip-tunggal-escape", []string{`model: 'la`, `ma''x'`, "lainnya: 1"}, 2},
	{"kutip-tutup-baris-sama", []string{`model: "la"`, "lainnya: 1"}, 1},
	{"kutip-tak-tertutup", []string{`model: "la`, `ma`, "lainnya: 1"}, 1},
	{"kutip-berjangkar", []string{`model: &j "la`, `ma"`, "lainnya: 1"}, 2},
	{"kutip-kunci-berkutip", []string{`"model": "la`, `ma"`, "lainnya: 1"}, 2},
	{"polos-2-baris", []string{"model: la", "  ma", "lainnya: 1"}, 2},
	{"polos-3-baris", []string{"model: la", "  ma", "  mb", "lainnya: 1"}, 3},
	{"polos-kosong-tengah", []string{"model: la", "", "  ma", "lainnya: 1"}, 3},
	{"polos-kosong-ekor", []string{"model: la", "  ma", "", "lainnya: 1"}, 2},
	{"polos-komentar-sela", []string{"model: la", "  # komen", "  ma", "lainnya: 1"}, 1},
	{"polos-komentar-akhir", []string{"model: la # komen", "  ma", "lainnya: 1"}, 1},
	{"polos-kolom-0", []string{"model: la", "ma", "lainnya: 1"}, 1},
	{"polos-kunci-semu", []string{"model: la", "  sub: x", "lainnya: 1"}, 1},
	{"polos-titik-dua-tanpa-spasi", []string{"model: la", "  ma:b", "lainnya: 1"}, 2},
	{"polos-tab-menjorok", []string{"model: la", "\tma", "lainnya: 1"}, 1},
	{"polos-tanpa-nilai", []string{"model:", "  sub: x", "lainnya: 1"}, 1},
	{"polos-komentar-saja", []string{"model: # komen", "  ma", "lainnya: 1"}, 1},
	{"blok-literal", []string{"model: |", "  hello", "  world", "lainnya: 1"}, 3},
	{"blok-lipat-chomp", []string{"model: >+", "  hello", "lainnya: 1"}, 2},
	{"blok-kosong", []string{"model: |", "lainnya: 1"}, 1},
	{"blok-komentar-isi", []string{"model: |", "  hello", "  # bukan komen", "  world", "lainnya: 1"}, 4},
	{"aliran-urutan", []string{"model: [a,", " b]", "lainnya: 1"}, 2},
	{"aliran-peta-bersarang", []string{"model: {a: [1,", " 2]}", "lainnya: 1"}, 2},
	{"aliran-tutup-baris-sama", []string{"model: {a: 1}", "lainnya: 1"}, 1},
	{"aliran-tak-tertutup", []string{"model: [a,", " b", "lainnya: 1"}, 1},
	{"aliran-kutip-kurung", []string{`model: ["a]",`, ` "b"]`, "lainnya: 1"}, 2},
	{"alias", []string{"model: *j", "lainnya: 1"}, 1},
	{"berjangkar-polos", []string{"model: &j la", "  ma", "lainnya: 1"}, 2},
	{"berjangkar-blok", []string{"model: &j |", "  hello", "lainnya: 1"}, 2},
	{"berjangkar-aliran", []string{"model: &j [a,", " b]", "lainnya: 1"}, 2},
	{"tag-polos", []string{"model: !!str la", "  ma", "lainnya: 1"}, 2},
	{"bukan-kunci", []string{"lainnya: 1", "model: lama"}, 1},
}

// TestB611PanjangSegmenNilaiYAML mengunci pembantu segmen
// secara langsung atas baris-baris yang sudah dipecah.
func TestB611PanjangSegmenNilaiYAML(t *testing.T) {
	for _, tc := range kasusSegmenB611 {
		t.Run(tc.nama, func(t *testing.T) {
			if got := panjangSegmenNilaiYAML(tc.baris, 0); got != tc.mau {
				t.Errorf("panjangSegmenNilaiYAML(%q) = %d, mau %d", tc.baris, got, tc.mau)
			}
		})
	}
}
