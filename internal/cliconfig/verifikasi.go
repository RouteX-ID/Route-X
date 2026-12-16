package cliconfig

import (
	"errors"
	"fmt"
	"io"
	"strings"

	toml "github.com/pelletier/go-toml/v2"
	yaml "go.yaml.in/yaml/v3"
)

// --- Verifikasi hasil akhir Configure (B-439…B-442) ---
//
// Kelas bug B-439/B-440/B-441 berbagi satu watak: penyunting teks
// per-baris melaporkan sukses atas bentuk sah yang tidak ia
// kenali. Perbaikan per-bentuk saja tidak menutup kelasnya, jadi
// setiap berkas TOML/YAML/.env yang disunting Configure kini
// diverifikasi HASIL AKHIRNYA di titik bersama ini sebelum ditulis:
// konten final wajib terurai dengan parser sungguhan (pelletier
// go-toml untuk TOML, go.yaml.in/yaml/v3 untuk YAML — keduanya
// dependensi yang sudah dipakai repo) DAN kunci terkelola yang
// diniatkan wajib terbaca efektif dengan nilai yang diniatkan.
// Kegagalan verifikasi mengembalikan galat dari
// applyToolSpecificConfig, dan Configure memulihkan seluruh
// jepretan berkasnya (pulihkanSemua) — tidak ada lagi sukses atas
// hasil yang tidak terbukti.

func verifikasiHasilTOML(konten string, preamble [][2]string, seksi map[string][][2]string) error {
	var doc map[string]any
	if err := toml.Unmarshal([]byte(konten), &doc); err != nil {
		return fmt.Errorf("hasil sunting TOML tidak terurai: %w", err)
	}
	for _, p := range preamble {
		if v, ok := doc[p[0]].(string); !ok || v != p[1] {
			return fmt.Errorf("hasil sunting TOML: kunci tingkat-atas %q tidak efektif (terbaca %v)", p[0], doc[p[0]])
		}
	}
	for namaSeksi, pairs := range seksi {
		tbl := doc
		for _, seg := range strings.Split(namaSeksi, ".") {
			anak, ok := tbl[seg].(map[string]any)
			if !ok {
				return fmt.Errorf("hasil sunting TOML: seksi %q tidak efektif", namaSeksi)
			}
			tbl = anak
		}
		for _, p := range pairs {
			if v, ok := tbl[p[0]].(string); !ok || v != p[1] {
				return fmt.Errorf("hasil sunting TOML: kunci %q di seksi %q tidak efektif (terbaca %v)", p[0], namaSeksi, tbl[p[0]])
			}
		}
	}
	return nil
}

// entriKunciTOML adalah satu penetapan kunci yang terbaca dari
// baris logis dokumen: seksi berjalan ("" = preamble), nama kunci
// ternormalisasi, dan teks nilai apa adanya sesudah '='.
type entriKunciTOML struct {
	seksi string
	kunci string
	nilai string
}

// daftarKunciTOML mengekstrak penetapan kunci per baris logis dari
// dokumen mentah — termasuk dokumen yang TIDAK terurai parser
// (mis. ber-CR telanjang), karena justru dokumen semacam itu yang
// harus diperiksa pelestariannya (B-681). Baris di dalam struktur
// nilai lintas-baris dan baris tanpa '=' yang sah dilewati.
func daftarKunciTOML(konten string) []entriKunciTOML {
	baris := pecahBarisTOML(strings.TrimPrefix(konten, "\ufeff"))
	diDalam := petaBarisStrukturTOML(baris)
	seksi := ""
	var hasil []entriKunciTOML
	for i, l := range baris {
		if diDalam[i] {
			continue
		}
		if nama := namaSeksiTOML(l); nama != "" {
			seksi = nama
			continue
		}
		eq := strings.Index(l, "=")
		if eq <= 0 {
			continue
		}
		nama := normalisasiNamaSeksiTOML(strings.TrimSpace(l[:eq]))
		if nama == "" {
			continue
		}
		// B-703: penetapan bertitik (a.b.k = v) menamai kunci k
		// di tabel a.b — catat dalam identitas semantik itu
		// (seksi = jalur tabel gabungan konteks berjalan + awalan
		// bertitik, kunci = segmen terakhir), supaya
		// verifikasiPelestarianTOML membandingkannya setara
		// dengan penetapan di dalam header seksinya: kunci
		// terkelola yang ditulis pengguna bentuk dotted tidak
		// lagi terbaca sebagai kunci asing yang "berubah nilai".
		// Pemisahan pada titik TERAKHIR nama ternormalisasi;
		// perlakuan simetris di kedua dokumen yang dibandingkan.
		penuh := nama
		if seksi != "" {
			penuh = seksi + "." + nama
		}
		seksiEntri, kunciEntri := "", penuh
		if titik := strings.LastIndex(penuh, "."); titik >= 0 {
			seksiEntri, kunciEntri = penuh[:titik], penuh[titik+1:]
		}
		hasil = append(hasil, entriKunciTOML{
			seksi: seksiEntri,
			kunci: kunciEntri,
			nilai: strings.TrimSpace(l[eq+1:]),
		})
	}
	return hasil
}

// verifikasiPelestarianTOML adalah pasangan verifikasiHasilTOML
// dari arah sebaliknya (B-681): verifikasiHasilTOML hanya
// membuktikan pasangan TERKELOLA efektif, sehingga kehilangan
// kunci TAK-terkelola milik pengguna lolos senyap. Fungsi ini
// menuntut setiap penetapan kunci tak-terkelola pada dokumen asal
// tetap hadir pada hasil — di seksi yang sama, dengan teks nilai
// yang sama, dalam urutan yang sama (subsekuens per seksi).
// terkelola memetakan nama seksi ("" = preamble) ke himpunan nama
// kunci yang memang diubah penulis dan dikecualikan dari tuntutan
// ini (keefektifannya dibuktikan verifikasiHasilTOML). Perhatikan
// dokumen asal dibandingkan dalam bentuk baris logis, bukan hasil
// urai: dokumen ber-CR telanjang tidak terurai sama sekali,
// tetapi kunci-kuncinya tetap hak pengguna yang harus lestari.
func verifikasiPelestarianTOML(asal, hasil string, terkelola map[string]map[string]bool) error {
	perSeksi := make(map[string][]entriKunciTOML)
	for _, e := range daftarKunciTOML(hasil) {
		perSeksi[e.seksi] = append(perSeksi[e.seksi], e)
	}
	penunjuk := make(map[string]int)
	for _, e := range daftarKunciTOML(asal) {
		if terkelola[e.seksi][e.kunci] {
			continue
		}
		daftar := perSeksi[e.seksi]
		j := penunjuk[e.seksi]
		for j < len(daftar) && (daftar[j].kunci != e.kunci || daftar[j].nilai != e.nilai) {
			j++
		}
		if j >= len(daftar) {
			if e.seksi == "" {
				return fmt.Errorf("hasil sunting TOML: kunci tak-terkelola %q di preamble hilang atau berubah nilai — penulisan dibatalkan agar konfigurasi pengguna tidak hilang", e.kunci)
			}
			return fmt.Errorf("hasil sunting TOML: kunci tak-terkelola %q di seksi %q hilang atau berubah nilai — penulisan dibatalkan agar konfigurasi pengguna tidak hilang", e.kunci, e.seksi)
		}
		penunjuk[e.seksi] = j + 1
	}
	return nil
}

// himpunanKunciTOML mengubah daftar pasangan menjadi himpunan
// nama kunci, untuk peta terkelola verifikasiPelestarianTOML.
func himpunanKunciTOML(pairs [][2]string) map[string]bool {
	h := make(map[string]bool, len(pairs))
	for _, p := range pairs {
		h[p[0]] = true
	}
	return h
}

// uraiYAMLUtuh mengurai seluruh dokumen dalam konten YAML; galat
// urai apa pun — termasuk kunci ganda yang ditolak parser —
// dikembalikan apa adanya.
func uraiYAMLUtuh(konten string) (map[string]any, error) {
	dec := yaml.NewDecoder(strings.NewReader(konten))
	var pertama map[string]any
	for {
		var doc map[string]any
		err := dec.Decode(&doc)
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, err
		}
		if pertama == nil {
			pertama = doc
		}
	}
	return pertama, nil
}

func verifikasiHasilYAMLTingkatAtas(konten string, pairs [][2]string) error {
	doc, err := uraiYAMLUtuh(konten)
	if err != nil {
		// B-560: galat duplikasi atas kunci TERKELOLA yang
		// disertai kutip tak tertutup di isi skalar blok TIDAK
		// boleh menamai duplikasi sebagai sebab — akarnya
		// adalah skalar semu yang menelan struktur asli.
		// Duplikasi kunci TAK-terkelola yang tulen tetap
		// dilaporkan apa adanya (di sana duplikasi memang
		// sebabnya).
		if sebab := diagnosisKutipSkalarBlok(konten, pairs, err); sebab != "" {
			return fmt.Errorf("hasil sunting YAML: %s", sebab)
		}
		return fmt.Errorf("hasil sunting YAML tidak terurai: %w", err)
	}
	for _, p := range pairs {
		if v, ok := doc[p[0]].(string); !ok || v != p[1] {
			return fmt.Errorf("hasil sunting YAML: kunci tingkat-atas %q tidak efektif (terbaca %v)", p[0], doc[p[0]])
		}
	}
	return nil
}

// diagnosisKutipSkalarBlok memeriksa apakah galat urai hasil
// sunting adalah duplikasi kunci TERKELOLA yang disebabkan kutip
// tak tertutup di isi skalar blok (B-560) — bukan duplikasi di
// berkas masukan: penyunting membuang duplikat terkelola yang
// terlihat, jadi kunci terkelola yang tertulis dua kali berarti
// penyunting salah membaca struktur berkas. Mengembalikan pesan
// sebab-akar, atau "" bila diagnosis tidak berlaku (galat bukan
// duplikasi, kunci yang ganda bukan terkelola, atau tidak ada
// kutip blok yang terbukti menelan baris kunci itu — pesan
// duplikasi apa adanya dari pemanggil tetap jujur di sana).
func diagnosisKutipSkalarBlok(konten string, pairs [][2]string, errUrai error) string {
	kunci := kunciGandaDariGalatYAML(errUrai)
	if kunci == "" {
		return ""
	}
	terkelola := false
	for _, p := range pairs {
		if p[0] == kunci {
			terkelola = true
			break
		}
	}
	if !terkelola {
		return ""
	}
	// B-588/R1-W4: bila kunci yang ganda tersembunyi di balik
	// pemisah garis di dalam satu baris-"\n", penyebabnya adalah
	// pemisah itu — bukan kutip di isi skalar blok (diagnosis
	// B-560 yang keliru untuk kelas ini: kutip itu hanya isi
	// skalar blok, sedangkan kunci terselundup adalah baris
	// sungguhan yang tidak dilihat penulis). Periksa dulu
	// sebelum diagnosis kutip.
	if sebab := sebabPemisahTersembunyiYAML(konten, kunci); sebab != "" {
		return sebab
	}
	if pembuka, ok := cariKutipBlokMenelanKunciYAML(konten, kunci); ok {
		return fmt.Sprintf("kunci terkelola %q tertulis dua kali karena kutip tak tertutup di isi skalar blok (%q) membuat penyunting salah membaca struktur — bukan duplikasi di berkas masukan; tutup kutip itu, lalu coba lagi", kunci, pembuka)
	}
	return fmt.Sprintf("kunci terkelola %q tertulis dua kali karena penyunting salah membaca struktur berkas — bukan duplikasi di berkas masukan (penyunting membuang duplikat terkelola yang terlihat); periksa struktur di sekitar kunci itu — kemungkinan penyebabnya termasuk pemisah garis tersembunyi (CR, NEL U+0085, LS U+2028, atau PS U+2029) yang menyembunyikan kunci itu di dalam satu baris — lalu coba lagi", kunci)
}

// sebabPemisahTersembunyiYAML memeriksa apakah kunci yang
// ganda tersembunyi di balik pemisah garis YAML (CR, NEL, LS,
// PS) di dalam satu baris-"\n" (B-588/R1-W4): baris sejati yang
// diawali pemisah tersembunyi — bukan "\n"/CRLF — adalah baris
// yang tidak dilihat penulis lama saat menulis ulang. Baris di
// dalam skalar (dalam) bukan kunci sungguhan dan tidak
// dihitung. Mengembalikan pesan sebab-akar, atau "" bila tidak
// terbukti.
func sebabPemisahTersembunyiYAML(konten, kunci string) string {
	baris := pecahBarisBerpemisaahYAML(konten)
	dalam := petaDalamSkalarYAML(teksBarisYAML(baris))
	for i := 1; i < len(baris); i++ {
		pem := baris[i-1].pem
		if pem == "\n" || pem == "\r\n" || pem == "" {
			continue // baris ini terlihat (awal baris-"\n")
		}
		if dalam[i] {
			continue
		}
		if kunciKolomNolYAML(baris[i].teks) == kunci {
			return fmt.Sprintf("kunci terkelola %q tertulis dua kali karena pemisah garis tersembunyi (%s) menyembunyikan kemunculan kunci itu di dalam satu baris, sehingga penyunting tidak melihatnya saat menulis ulang — bukan duplikasi di berkas masukan; ganti pemisah itu dengan baris baru biasa (LF), lalu coba lagi", kunci, namaPemisahGarisYAML(pem))
		}
	}
	return ""
}

// kunciGandaDariGalatYAML mengambil nama kunci dari galat
// duplikasi yaml.v3 ("mapping key \"X\" already defined").
// "" bila galatnya bukan duplikasi.
func kunciGandaDariGalatYAML(err error) string {
	if err == nil {
		return ""
	}
	pesan := err.Error()
	awalan := `mapping key "`
	i := strings.Index(pesan, awalan)
	if i < 0 {
		return ""
	}
	sisa := pesan[i+len(awalan):]
	j := strings.Index(sisa, `"`)
	if j < 0 {
		return ""
	}
	return sisa[:j]
}

// kunciKolomNolYAML mengekstrak nama kunci dari baris kolom-0
// "nama: ..." ("" bila bukan baris kunci kolom-0).
func kunciKolomNolYAML(line string) string {
	if line == "" || line[0] == ' ' || line[0] == '\t' || line[0] == '#' {
		return ""
	}
	idx := strings.Index(line, ":")
	if idx <= 0 {
		return ""
	}
	return normalkanKunciYAML(strings.TrimSpace(line[:idx]))
}

// cariKutipBlokMenelanKunciYAML membuktikan mekanisme B-560 atas
// teks hasil sunting: ia mensimulasikan pelacak NAIF pra-B-560
// (kutip di isi skalar blok pun membuka skalar) dan melaporkan
// baris pembuka skalar semu itu — HANYA bila skalar semu
// tersebut masih terbuka saat baris kunci terkelola yang ganda
// tercapai, yaitu bila ia terbukti menelan baris itu. Batas
// ketepatan: simulasi memakai pengenal pembuka blok yang sama
// dengan pelacak (awalSkalarBlokYAML); bentuk pembuka yang tidak
// dikenali pelacak tidak terdiagnosis di sini dan jatuh ke pesan
// umum diagnosisKutipSkalarBlok.
func cariKutipBlokMenelanKunciYAML(konten, kunci string) (pembuka string, ok bool) {
	induk := -1 // indentasi induk skalar blok (keadaan BENAR)
	var kutipBenar byte
	var naif byte // keadaan kutip NAIF: isi blok pun membuka
	pembukaAktif := ""
	// B-588: diagnosis berjalan atas baris YAML sejati, bukan
	// baris-"\n" — keluaran penulis kini dapat memuat pemisah
	// tersembunyi sebagai pemisah baris yang sah.
	for _, line := range pecahBarisYAML(konten) {
		// 1. Status isi-blok menurut keadaan BENAR (kutip di
		// isi blok tidak membuka; baris kosong/lebih menjorok
		// adalah isi, baris lain mengakhiri blok).
		isiBlok := false
		if kutipBenar == 0 && induk >= 0 {
			if strings.TrimSpace(line) == "" || lebarIndentasiYAML(line) > induk {
				isiBlok = true
			} else {
				induk = -1
			}
		}
		// 2. Skalar semu NAIF: pindai baris ini tanpa
		// pengecualian isi blok.
		naifSebelum := naif
		naif = pindaiKutipBarisYAML(line, naif)
		if isiBlok {
			if naifSebelum == 0 && naif != 0 {
				pembukaAktif = strings.TrimSpace(line)
			} else if naif == 0 {
				pembukaAktif = ""
			}
		} else if naif == 0 {
			pembukaAktif = ""
		}
		// 3. Baris kunci terkelola yang ditelan skalar semu?
		if !isiBlok && naifSebelum != 0 && pembukaAktif != "" && kunciKolomNolYAML(line) == kunci {
			return pembukaAktif, true
		}
		// 4. Perbarui keadaan BENAR (bukan untuk baris isi blok).
		if !isiBlok {
			kutipBenar = pindaiKutipBarisYAML(line, kutipBenar)
			if kutipBenar == 0 {
				if i, buka := awalSkalarBlokYAML(line); buka {
					induk = i
				}
			}
		}
	}
	return "", false
}

// pindaiKutipBarisYAML memindai satu baris untuk keadaan skalar
// terkutip dan mengembalikan keadaan di akhir baris — aturan
// yang sama dengan pelacakSkalarYAML.lintasi, tanpa keadaan
// skalar blok (dipakai diagnosis B-560: simulasi naif dan
// pelacakan keadaan benar di dalam pemindai diagnosis).
func pindaiKutipBarisYAML(line string, kutip byte) byte {
	for i := 0; i < len(line); i++ {
		c := line[i]
		switch kutip {
		case '"':
			if c == '\\' {
				i++
			} else if c == '"' {
				kutip = 0
			}
			continue
		case '\'':
			if c == '\'' {
				if i+1 < len(line) && line[i+1] == '\'' {
					i++
				} else {
					kutip = 0
				}
			}
			continue
		}
		if c == '#' && (i == 0 || line[i-1] == ' ' || line[i-1] == '\t') {
			return kutip
		}
		if c == '"' || c == '\'' {
			j := i - 1
			for j >= 0 && (line[j] == ' ' || line[j] == '\t') {
				j--
			}
			if j < 0 || line[j] == ':' || line[j] == '-' || line[j] == '[' || line[j] == '{' || line[j] == ',' {
				kutip = c
			}
		}
	}
	return kutip
}

// verifikasiHasilHermes memeriksa blok `model:` hasil susunan
// Hermes: dokumen wajib terurai dan sub-kunci terkelola wajib
// terbaca efektif dari blok itu. Penguraiannya memakai toleransi
// parser tujuan Hermes (uraiYAMLHermes, B-483) — BUKAN pengurai
// ketat bersama, karena PyYAML menerima kunci ganda di luar blok
// terkelola sementara yaml.v3 menolaknya: menolak di sini berarti
// Configure gagal atas berkas yang dibaca Hermes dengan benar.
// B-571: toleransi itu hanya berlaku DI DALAM dokumen pertama —
// ekor sesudahnya diperiksa ketat oleh uraiYAMLHermes (dokumen
// tambahan atau galat urai di ekor adalah galat), jadi
// verifikasi dokumen-pertama tidak lagi menjadi batas yang
// membiarkan isi tersembunyi sesudah "..." lolos.
// bacaEnvHermesTerjaga membaca .env Hermes dan menolak
// pengkodean non-UTF-8 yang tidak bisa dibaca python-dotenv —
// gerbang yang sama untuk jalur berkunci Configure maupun
// resolusi warisan B-1283/B-1284, supaya kedua jalur tidak bisa
// berpisah gerbang.
//
// B-477: .env berkode UTF-16/32 ditolak SEBELUM berkas apa
// pun ditulis. Jalur lama menjalankannya lewat penyunting
// teks UTF-8 dan menghasilkan berkas yang bukan UTF-8 sah
// maupun UTF-16 sah sementara Configure melaporkan sukses
// dan menyimpan baris DB — padahal python-dotenv Hermes
// gagal membaca berkas UTF-16 sama sekali
// (UnicodeDecodeError, terbukti dengan pustaka sungguhan).
func bacaEnvHermesTerjaga(envPath string) (string, error) {
	isiEnv, errEnv := bacaTeksKonfig(envPath)
	if errEnv != nil {
		return "", errEnv
	}
	if enc := deteksiBOMNonUTF8([]byte(isiEnv)); enc != "" {
		return "", &ValidationError{Message: fmt.Sprintf("berkas %s berkode %s; Hermes hanya membaca .env UTF-8 — simpan ulang berkas itu sebagai UTF-8, lalu coba lagi (Configure dibatalkan, tidak ada berkas yang diubah)", envPath, enc)}
	}
	// B-548: UTF-32 TANPA BOM juga lolos dari pemeriksa
	// BOM, dan penjaga NUL-ganda rapat di detektor UTF-16
	// justru MELEPASKANNYA sebagai "bukan UTF-16" — tanpa
	// pemeriksa ini berkas UTF-32 menempuh jalur sukses
	// yang sama dengan UTF-16 tanpa BOM dulu. Pola NUL
	// per-4-byte-nya dideteksi terpisah (lihat
	// deteksiUTF32TanpaBOM).
	//
	// B-569: pemeriksa UTF-32 berjalan SEBELUM pemeriksa
	// UTF-16 — urutan lama (det16 dulu) salah melabeli
	// .env UTF-32 astral-dominan sebagai "UTF-16":
	// jalur klasik det16 menyala atas berkas itu iff
	// A + z1 > 2·z0 (A = grup astral, z0/z1 = astral
	// berbita-rendah/-kedua 0), sehingga emoji yang
	// paling umum (😁😂😃😍) justru yang salah label.
	// Pola 4-byte det32 lebih spesifik daripada suara
	// NUL det16, jadi det32 yang ditanya dulu; sapuan
	// mekanis Fase 26 membuktikan det32 (jangkar
	// DILONGGARKAN, B-570) tidak membayangi label
	// kasus B-556 atas berkas UTF-16 sungguhan.
	//
	// B-581 (koreksi atas klaim sapuan Fase 26 di atas):
	// det32 TERNYATA membayangi label UTF-16 atas berkas
	// UTF-16 yang didominasi baris kosong/kontrol (275
	// dari 40.000 acak PB14) — residu pendamping det32
	// adalah byte-rendah tiap karakter genap, dan bila
	// ≥3/4-nya adalah \n/\t/\r/U+xx00, det32
	// menghitungnya "terjelaskan sebagai astral".
	// Label dikoreksi oleh koreksiLabelBayanganUTF16
	// (lihat fungsinya); vonis penolakannya sendiri
	// tidak berubah — hanya nama pengkodeannya.
	if enc := deteksiUTF32TanpaBOM([]byte(isiEnv)); enc != "" {
		if k := koreksiLabelBayanganUTF16([]byte(isiEnv), enc); k != "" {
			enc = k
		}
		return "", &ValidationError{Message: fmt.Sprintf("berkas %s terdeteksi berkode %s tanpa BOM; Hermes hanya membaca .env UTF-8 — simpan ulang berkas itu sebagai UTF-8, lalu coba lagi (Configure dibatalkan, tidak ada berkas yang diubah)", envPath, enc)}
	}
	// B-522: UTF-16 TANPA BOM lolos dari pemeriksa BOM di
	// atas — isinya terbaca sebagai teks yang nama
	// terkelolanya tidak terbaca, baris lama dipertahankan
	// dan baris bersih ditempel, dan Configure melaporkan
	// sukses atas berkas yang tetap tidak bisa dibaca
	// Hermes. Pola NUL-nya dideteksi terpisah dengan
	// syarat bukti+dominasi+kerapatan (lihat
	// deteksiUTF16TanpaBOM; diperketat B-531) supaya
	// NUL terisolasi yang ditoleransi B-507 tidak ikut
	// tertolak.
	if enc := deteksiUTF16TanpaBOM([]byte(isiEnv)); enc != "" {
		return "", &ValidationError{Message: fmt.Sprintf("berkas %s terdeteksi berkode %s tanpa BOM; Hermes hanya membaca .env UTF-8 — simpan ulang berkas itu sebagai UTF-8, lalu coba lagi (Configure dibatalkan, tidak ada berkas yang diubah)", envPath, enc)}
	}
	return isiEnv, nil
}

// nilaiVarEnv membaca nilai variabel bernama dari teks .env
// dengan pemindai yang sama seperti verifikasiEnvHermes (sadar
// rentang kutip multiline, nama kanonik B-403, kutip luar
// dikupas). ok=false bila variabel tidak terbaca sebagai
// variabel di berkas itu.
//
// B-1422: untuk variabel GANDA yang dibaca adalah kemunculan
// TERAKHIR (last-wins) — persis bacaan python-dotenv, pemuat
// .env Hermes yang sudah dibuktikan di B-483 (dan dinyatakan
// fungsi verifikasiEnvHermes sendiri). Versi lama berhenti di
// kemunculan pertama, sehingga adopsi warisan mengambil kunci
// basi dari .env berganda dan membetonnya sebagai kunci efektif.
func nilaiVarEnv(konten, nama string) (nilai string, ok bool) {
	bentang := pindaiRentangKutipEnv(konten)
	for i, l := range teksBarisEnv(pecahBarisBerpemisaahEnv(konten)) {
		if dalamRentangKutipEnv(bentang, i) {
			continue
		}
		if namaVariabelEnv(l) != nama {
			continue
		}
		_, terbaca, _ := pecahBarisEnv(l)
		nilai, ok = kupasKutipNilaiEnv(strings.TrimSpace(terbaca)), true
	}
	return nilai, ok
}

// selesaikanKunciWarisanHermes menentukan kunci efektif Hermes
// bila Configure berjalan TANPA kunci efektif (B-1283/B-1284):
//
//   - Blok model warisan memuat api_key HARFIAH (bentuk
//     pra-B-1273): nilai itu DIADOPSI sebagai kunci efektif —
//     ia adalah kredensial yang sedang dipakai Hermes, jadi
//     perilaku autentikasinya dipertahankan persis, hanya
//     rumahnya yang pindah: jalur berkunci biasa menulis
//     referensi ke config.yaml dan nilainya ke .env (B-1283).
//   - Blok memuat sub-kunci api_key TANPA nilai harfiah yang
//     bisa diadopsi (bentuk referensi ${OPENAI_API_KEY}, nilai
//     kosong, atau nilai non-string): referensi hanya sah bila
//     .env benar-benar memuat OPENAI_API_KEY bernilai — nilai
//     itu yang menjadi kunci efektif. Selain itu Configure
//     GAGAL JUJUR: melaporkan sukses akan melabeli sehat sebuah
//     referensi menggantung yang pasti gagal autentikasi
//     (B-1284).
//   - Blok tanpa sub-kunci api_key sama sekali: tidak ada
//     pengaturan kredensial warisan yang dipertaruhkan —
//     ("", nil), jalur tanpa kunci biasa berlanjut.
//
// Config yang tidak terurai sebagai YAML mengembalikan
// ("", nil): penolakan jujurnya adalah milik penjaga dan
// verifikasi hasil di jalur utama, resolusi ini tidak menebak.
//
// B-1420/B-1421: penilaian di atas berlaku untuk api_key di
// blok model MANA PUN pada config dua-blok, bukan hanya blok
// terakhir — lihat kumpulkanAPIKeyModelHermes.
//
// kumpulkanAPIKeyModelHermes mengumpulkan nilai sub-kunci
// api_key dari SEMUA blok `model:` tingkat-atas, sesuai urutan
// kemunculannya di dokumen. Ia ada karena uraiYAMLHermes —
// dengan toleransi PyYAML-nya — menimpa blok ganda last-wins,
// sedangkan penyusun susunBlokModelHermes MENGGABUNGKAN semua
// blok (B-441) dan mempertahankan baris api_key dari blok mana
// pun bila kunci efektif kosong: api_key yang hanya hidup di
// blok yang bukan terakhir tidak terlihat oleh pembaca
// last-wins, tetapi ikut hidup di hasil gabungan (B-1420/
// B-1421). Penguraian per blok memakai Decode yang sama
// ketatnya seperti uraiYAMLHermes untuk isi blok model.
func kumpulkanAPIKeyModelHermes(konten string) []any {
	dec := yaml.NewDecoder(strings.NewReader(konten))
	var akar yaml.Node
	if err := dec.Decode(&akar); err != nil {
		return nil
	}
	if akar.Kind == 0 || len(akar.Content) == 0 {
		return nil
	}
	dok := akar.Content[0]
	if dok.Kind != yaml.MappingNode {
		return nil
	}
	var out []any
	for i := 0; i+1 < len(dok.Content); i += 2 {
		kunciNode := dok.Content[i]
		nilaiNode := dok.Content[i+1]
		if normalkanKunciYAML(kunciNode.Value) != "model" || nilaiNode.Kind != yaml.MappingNode {
			continue
		}
		var blok map[string]any
		if err := nilaiNode.Decode(&blok); err != nil {
			continue
		}
		if mentah, ada := blok["api_key"]; ada {
			out = append(out, mentah)
		}
	}
	return out
}

func selesaikanKunciWarisanHermes(existingHermes, envPath string) (string, error) {
	doc, err := uraiYAMLHermes(existingHermes)
	if err != nil {
		return "", nil
	}
	if _, ok := doc["model"].(map[string]any); !ok {
		return "", nil
	}
	// B-1420/B-1421: resolusi wajib menilai api_key dari SEMUA
	// blok model, bukan hanya blok terakhir yang terbaca
	// uraiYAMLHermes — blok-blok lain ikut digabungkan penyusun
	// ke hasil akhir, jadi referensi menggantung (B-1420) atau
	// kunci harfiah hantu (B-1421) di blok mana pun harus
	// tertutup di sini, persis seperti kasus satu blok
	// B-1283/B-1284. Kunci harfiah di blok mana pun diadopsi
	// (kemunculan terakhir menang, sejalan last-wins dokumen);
	// jalur berkunci Configure sesudahnya menulis ulang SEMUA
	// baris api_key menjadi referensi, jadi adopsi satu nilai
	// menutup seluruh blok sekaligus.
	semua := kumpulkanAPIKeyModelHermes(existingHermes)
	if len(semua) == 0 {
		return "", nil
	}
	harfiah := ""
	for _, mentah := range semua {
		if nilai, isStr := mentah.(string); isStr && nilai != "" && nilai != referensiKunciHermes {
			harfiah = nilai
		}
	}
	if harfiah != "" {
		return harfiah, nil
	}
	isiEnv, errEnv := bacaTeksKonfig(envPath)
	if errEnv != nil {
		return "", errEnv
	}
	if nilaiEnv, adaEnv := nilaiVarEnv(isiEnv, "OPENAI_API_KEY"); adaEnv && nilaiEnv != "" {
		return nilaiEnv, nil
	}
	return "", fmt.Errorf("konfigurasi Hermes memuat api_key berbentuk referensi %s, tetapi tidak ada kunci yang bisa diselesaikan: Configure tidak membawa kunci baru, produk tidak menyimpan kunci untuk Hermes, dan berkas %s tidak memuat OPENAI_API_KEY — Hermes akan gagal autentikasi dengan referensi yang menggantung (Configure dibatalkan, tidak ada berkas yang diubah). Berikan kunci API pada Configure, atau isi OPENAI_API_KEY di berkas .env itu", referensiKunciHermes, envPath)
}

func verifikasiHasilHermes(konten, target, gwURL, apiKey string) error {
	doc, err := uraiYAMLHermes(konten)
	if err != nil {
		return fmt.Errorf("hasil sunting YAML Hermes tidak terurai: %w", err)
	}
	blok, ok := doc["model"].(map[string]any)
	if !ok {
		return fmt.Errorf("hasil sunting YAML Hermes: blok model tidak efektif")
	}
	mau := [][2]string{
		{"provider", "custom"},
		{"default", target},
		{"base_url", gwURL},
		{"api_mode", "chat_completions"},
	}
	if apiKey != "" {
		// B-1273: yang wajib terbaca efektif di config.yaml
		// adalah REFERENSI env-nya — nilai kunci sendiri hanya
		// hidup di .env.
		mau = append(mau, [2]string{"api_key", referensiKunciHermes})
	}
	for _, p := range mau {
		if v, ok := blok[p[0]].(string); !ok || v != p[1] {
			return fmt.Errorf("hasil sunting YAML Hermes: sub-kunci %q tidak efektif (terbaca %v)", p[0], blok[p[0]])
		}
	}
	return nil
}
