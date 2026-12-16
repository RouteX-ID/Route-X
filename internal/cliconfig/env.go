package cliconfig

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// adalahSpasiOracleEnv melaporkan apakah r adalah spasi
// menurut kelas \s regex Unicode yang dipakai oracle
// python-dotenv: unicode.IsSpace Go DITAMBAH U+001C–U+001F
// (FILE/GROUP/RECORD/UNIT SEPARATOR) — \s Python menghitung
// keempatnya spasi, unicode.IsSpace Go tidak (B-669, residu
// B-662: komentar lama di adalahPemisahHorizontalEnv mengklaim
// kelasnya "persis, terverifikasi atas 19 titik kode calon" —
// enumerasi tulisan tangan itu tidak memuat keempat titik ini,
// jadi klaimnya tidak lengkap dan selisihnya bocor di semua
// situs kelas-spasi pemindai).
func adalahSpasiOracleEnv(r rune) bool {
	return unicode.IsSpace(r) || (r >= 0x1C && r <= 0x1F)
}

// adalahPemisahHorizontalEnv melaporkan apakah r adalah spasi
// horizontal menurut kelas pemisah oracle python-dotenv
// ([^\S\r\n]+ di parser-nya): 27 titik kode — seluruh spasi
// kelas \s oracle (adalahSpasiOracleEnv) kecuali pemisah baris
// CR/LF. Kesetaraannya dengan oracle TIDAK lagi diklaim dari
// daftar titik kode tulisan tangan: ia dikunci mekanis untuk
// SETIAP titik kode Unicode oleh
// TestB669KesetaraanKelasPemisahOracle, yang daftarnya
// diturunkan dari enumerasi regex Python (B-669). ZWSP U+200B
// BUKAN anggota di kedua pihak.
func adalahPemisahHorizontalEnv(r rune) bool {
	return r != '\r' && r != '\n' && adalahSpasiOracleEnv(r)
}

// pangkasRuangEnv adalah strings.TrimSpace dengan kelas oracle:
// memangkas spasi kelas \s oracle (adalahSpasiOracleEnv) dari
// kedua ujung teks baris env. strings.TrimSpace Go tidak
// membuang U+001C–U+001F di tepi, sehingga baris yang diawali/
// diakhiri separator itu tidak dikenali pemindai walau oracle
// membacanya sebagai penetapan biasa (B-669: separator di awal
// baris, sesudah `export`, sesudah `=`, dan di sekitar nama).
func pangkasRuangEnv(s string) string {
	return strings.TrimFunc(s, adalahSpasiOracleEnv)
}

// potongAwalanExport membuang awalan kata kunci `export` dari teks
// baris env yang sudah dipangkas, bila kata itu diikuti satu atau
// lebih pemisah horizontal (adalahPemisahHorizontalEnv — B-662:
// oracle memisahkan `export` dari kunci dengan [^\S\r\n]+, bukan
// hanya spasi/tab; bentuk export\f / export\v / export<NBSP>
// dulu tidak terpotong sehingga bentang nilai tak dikenali dan
// kunci terkelola di dalam nilai diganti di tempat). Nama yang
// diawali "export" tanpa pemisah (mis. variabel `exportX`) bukan
// awalan dan dibiarkan.
func potongAwalanExport(s string) string {
	if !strings.HasPrefix(s, "export") {
		return s
	}
	sisa := s[len("export"):]
	if sisa == "" {
		return s
	}
	r, _ := utf8.DecodeRuneInString(sisa)
	if !adalahPemisahHorizontalEnv(r) {
		return s
	}
	return pangkasRuangEnv(sisa)
}

// namaVariabelEnv membaca nama variabel dari satu baris .env,
// toleran terhadap bentuk sah yang ditulis tangan (B-403):
// indentasi di awal baris, awalan "export " (spasi/tab), dan spasi
// di sekitar "=". B-442: nama TERKUTIP (`"OPENAI_API_KEY"=…` atau
// `'OPENAI_API_KEY'=…` — bentuk yang dibaca parser dotenv seperti
// python-dotenv) dinormalkan dengan membuang pasangan kutip
// luarnya, sejajar perlakuan kunci YAML (B-372) dan TOML (B-343) di
// paket ini; versi lama tidak mengenalinya sehingga baris lama
// tertinggal dan variabel terduplikasi. Mengembalikan "" untuk
// baris yang bukan penetapan variabel (komentar, baris kosong,
// tanpa "=").
func namaVariabelEnv(l string) string {
	s := potongAwalanExport(pangkasRuangEnv(l))
	idx := strings.Index(s, "=")
	if idx < 0 {
		return ""
	}
	nama := pangkasRuangEnv(s[:idx])
	if len(nama) >= 2 {
		if (nama[0] == '"' && nama[len(nama)-1] == '"') ||
			(nama[0] == '\'' && nama[len(nama)-1] == '\'') {
			nama = pangkasRuangEnv(nama[1 : len(nama)-1])
		}
	}
	return nama
}

// pecahBarisEnv membelah satu baris .env/skrip menjadi nama dan
// nilai variabelnya memakai pengenalan yang sama seperti
// namaVariabelEnv (awalan export spasi/tab, nama terkutip, spasi di
// sekitar "="). Dipakai fungsi redaksi/pembersihan skrip supaya
// bentuk tulis yang dikenali di SATU tempat dikenali di semua
// tempat (B-444). ok=false untuk baris bukan penetapan variabel.
func pecahBarisEnv(l string) (nama, nilai string, ok bool) {
	s := potongAwalanExport(pangkasRuangEnv(l))
	idx := strings.Index(s, "=")
	if idx < 0 {
		return "", "", false
	}
	nama = namaVariabelEnv(l)
	if nama == "" {
		return "", "", false
	}
	return nama, pangkasRuangEnv(s[idx+1:]), true
}

// rentangKutipEnv adalah satu bentang nilai terkutip multiline yang
// TERTUTUP dalam konten .env: baris pembuka (buka — garis variabelnya
// sendiri) sampai baris penutup (tutup, inklusif — baris yang memuat
// kutip penutup). Baris-baris di antara keduanya adalah ISI nilai,
// bukan penetapan variabel.
type rentangKutipEnv struct {
	buka, tutup int
}

// dalamRentangKutipEnv melaporkan apakah baris ke-i berada di DALAM
// bentang terkutip (bukan garis pembukanya): isi nilai, bukan
// penetapan variabel.
func dalamRentangKutipEnv(bentang []rentangKutipEnv, i int) bool {
	for _, r := range bentang {
		if i > r.buka && i <= r.tutup {
			return true
		}
	}
	return false
}

// cariKutipPenutupEnv melaporkan apakah s memuat kutip penutup.
// Backslash meloloskan karakter berikut untuk KEDUA jenis kutip
// (`\"` maupun `\'` tidak menutup) — B-628: komentar lama yang
// menyatakan kutip tunggal tidak mengenal lolos TERBUKTI SALAH
// untuk kedua parser tujuan (oracle python-dotenv 1.2.4:
// `FOO='a\'b'` → `a'b`; joho/godotenv: `\'` juga tidak menutup,
// nilai berlanjut melewati baris itu).
func cariKutipPenutupEnv(s string, kutip byte) bool {
	for k := 0; k < len(s); k++ {
		if s[k] == '\\' {
			k++
			continue
		}
		if s[k] == kutip {
			return true
		}
	}
	return false
}

// barisEnv adalah satu baris konten .env beserta pemisah garis
// asalnya (B-636, sejajar barisYAML B-588): pemisah disimpan
// supaya gabungan ulang adalah identitas byte atas teks asal.
type barisEnv struct {
	teks string
	pem  string
}

// pecahBarisBerpemisaahEnv memecah konten .env pada pemisah garis
// dotenv (B-636): LF, CRLF (satu pemisah), dan CR saja — ketiganya
// pemisah baris menurut python-dotenv (oracle 1.2.4:
// `FOO=1\rBAR=2\n` → `FOO=1, BAR=2`) maupun joho/godotenv
// (keduanya mengurai `FOO=1\rBAR=2` menjadi dua variabel). NEL
// (U+0085) dan LINE/PARAGRAPH SEPARATOR (U+2028/U+2029) BUKAN
// pemisah dotenv (oracle: `FOO=1\x85BAR=2` terbaca satu variabel
// bernilai `1\x85BAR=2`) sehingga TIDAK ikut dipecah — berbeda
// dari pemecah YAML B-571/B-588 yang mengenalnya. Hasilnya
// meniru strings.Split pada "\n": pemisah akhir menghasilkan
// elemen kosong penutup, dan teks tanpa pemisah menghasilkan
// satu elemen utuh.
func pecahBarisBerpemisaahEnv(teks string) []barisEnv {
	var baris []barisEnv
	awal := 0
	for i := 0; i < len(teks); {
		var pem string
		switch teks[i] {
		case '\r':
			pem = "\r"
			i++
			if i < len(teks) && teks[i] == '\n' {
				pem = "\r\n"
				i++
			}
		case '\n':
			pem = "\n"
			i++
		default:
			i++
			continue
		}
		baris = append(baris, barisEnv{teks: teks[awal : i-len(pem)], pem: pem})
		awal = i
	}
	baris = append(baris, barisEnv{teks: teks[awal:], pem: ""})
	return baris
}

// teksBarisEnv mengambil isi tiap baris (tanpa pemisah) untuk
// pemindai berbasis []string (pindaiRentangKutipEnv,
// verifikasiEnvHermes).
func teksBarisEnv(baris []barisEnv) []string {
	teks := make([]string, len(baris))
	for i, b := range baris {
		teks[i] = b.teks
	}
	return teks
}

// pemisahDominanEnv memilih pemisah garis untuk baris BARU yang
// ditempel penulis .env (B-649, sejajar pemisahDominanYAML
// B-635): pemisah yang paling sering muncul di berkas asal;
// berkas kosong atau satu baris tanpa pemisah → "\n" baku.
// Seri TIDAK selalu menghasilkan "\n" (B-696): calon diperiksa
// berurutan ("\n", "\r\n", "\r") dengan perbandingan ketat,
// jadi seri dimenangkan calon seri yang paling awal urutannya
// — seri CRLF lawan CR menghasilkan "\r\n" (dikunci
// TestB696SeriPemisahDominan). Baris yang diganti di tempat
// tidak memakai fungsi ini — ia mewarisi pemisah asalnya
// sendiri (B-636). Sebelumnya tempelan selalu "\n", jadi
// berkas CR murni / CRLF tercampur LF tepat pada baris yang
// baru ditulis.
func pemisahDominanEnv(baris []barisEnv) string {
	hitung := map[string]int{}
	for _, b := range baris {
		if b.pem != "" {
			hitung[b.pem]++
		}
	}
	pem := "\n"
	terbanyak := 0
	for _, calon := range []string{"\n", "\r\n", "\r"} {
		if hitung[calon] > terbanyak {
			terbanyak = hitung[calon]
			pem = calon
		}
	}
	return pem
}

// sambungBarisEnv menyatukan baris beserta pemisah asalnya, tanpa
// mengubah apa pun.
func sambungBarisEnv(baris []barisEnv) string {
	var b strings.Builder
	for _, l := range baris {
		b.WriteString(l.teks)
		b.WriteString(l.pem)
	}
	return b.String()
}

// pecahPembukaBentangEnv membaca nilai awal dari satu baris
// untuk keperluan PEMINDAIAN BENTANG (pindaiRentangKutipEnv),
// mengikuti tata bahasa penetapan python-dotenv (oracle 1.2.4,
// parser.py) — BUKAN pengenalan longgar namaVariabelEnv/
// pecahBarisEnv. Perbedaannya menentukan baris mana yang boleh
// membuka bentang nilai multiline:
//
//   - B-642: baris yang BUKAN penetapan bagi dotenv tidak boleh
//     membuka bentang. Komentar (diawali '#') diabaikan dotenv
//     seluruhnya; kunci tak-terkutipnya adalah [^=\#\s]+ — nama
//     memuat spasi/tab atau '#' (FOO BAR=…, FOO#X=…) tidak
//     membuka nilai apa pun. Pemindai lama menerima ketiganya
//     sebagai "penetapan" dan membuka BENTANG SEMU: duplikat
//     kunci terkelola di dalamnya dipertahankan sebagai isi
//     nilai, lalu dotenv last-wins membaca kunci LAMA sesudah
//     Configure melaporkan sukses.
//   - B-643: kunci TERKUTIP TUNGGAL boleh memuat '=' di
//     dalamnya ('FO=O'='bar… — pola '([^']+)' di parser
//     oracle), jadi '=' pertama di dalam kutip kunci BUKAN
//     pemisah nama/nilai. Pemindai lama memecah di '=' pertama
//     itu, tak melihat bentang, dan baris kunci terkelola di
//     dalam nilai diganti di tempat (kunci hilang ditelan
//     nilai, kelas B-604). Kunci terkutip GANDA tidak punya
//     pola ini di dotenv — ia jatuh ke jalur tak-terkutip dan
//     terpotong di '=' pertama, sepakat dengan perilaku lama.
//
// ok=false berarti baris ini bukan pembuka penetapan menurut
// dotenv (komentar, tanpa '=', kunci tak-terkutip tak sah,
// kunci terkutip tanpa '=' sesudahnya).
func pecahPembukaBentangEnv(l string) (nilai string, ok bool) {
	s := potongAwalanExport(pangkasRuangEnv(l))
	if s == "" || s[0] == '#' {
		return "", false
	}
	if s[0] == '\'' {
		tutup := strings.IndexByte(s[1:], '\'')
		if tutup <= 0 {
			return "", false // tanpa penutup, atau kunci kosong
		}
		sisa := pangkasRuangEnv(s[1+tutup+1:])
		if !strings.HasPrefix(sisa, "=") {
			return "", false
		}
		return sisa[1:], true
	}
	idx := strings.Index(s, "=")
	if idx < 0 {
		return "", false
	}
	nama := pangkasRuangEnv(s[:idx])
	// B-662: pola kunci tak-terkutip oracle adalah [^=\#\s]+ —
	// \s adalah SELURUH White_Space Unicode (termasuk NBSP dan
	// ruang Unicode lain), bukan hanya spasi/tab ASCII; nama
	// ber-NBSP dulu lolos sebagai kunci sah dan membuka bentang
	// semu, padahal oracle membuang baris itu sebagai binding
	// galat. B-669: kelasnya adalah \s oracle PENUH
	// (adalahSpasiOracleEnv) — unicode.IsSpace Go saja masih
	// melewatkan nama ber-U+001C–U+001F sebagai kunci sah.
	if nama == "" || strings.Contains(nama, "#") ||
		strings.IndexFunc(nama, adalahSpasiOracleEnv) >= 0 {
		return "", false
	}
	return s[idx+1:], true
}

// pindaiRentangKutipEnv memindai konten .env dan mengembalikan
// semua bentang nilai terkutip multiline yang TERTUTUP (B-604):
// nilai yang dibuka `"`/`'` sesudah `=` dan baru ditutup pada
// baris berikutnya. Pemindai ini SATU-SATUNYA definisi
// "sadar kutip multiline" di paket ini — dipakai perbaruiBarisEnv
// maupun verifikasiEnvHermes supaya keduanya sepakat tentang
// baris mana yang isi nilai dan mana yang variabel. Pembuka
// bentang dikenali lewat pecahPembukaBentangEnv (tata bahasa
// dotenv), bukan pecahBarisEnv (B-642/B-643).
//
// Semantiknya mengikuti python-dotenv (pemuat tujuan Hermes,
// dibuktikan oracle atas 9 sel PB15 + 3 kontrol):
//   - bentang yang TIDAK PERNAH tertutup sampai EOF DIBUANG:
//     pernyataan pembukanya tak terurai, baris-baris sesudahnya
//     dibaca normal (kontrol C1: FOO="bar lalu kunci — kuncinya
//     tetap terbaca);
//   - `"""` menutup sebaris (kutip kedua menutup yang pertama),
//     jadi bukan bentang (sel 9b: kuncinya tetap terbaca);
//   - nilai yang membuka DAN menutup pada baris yang sama
//     (`FOO=""`, `FOO="bar"`) bukan bentang;
//   - kutip yang bukan di awal nilai (`FOO=bar"baz`) bukan pembuka.
//   - B-628: backslash meloloskan karakter berikut untuk KEDUA
//     jenis kutip (`\'` tidak menutup nilai terkutip tunggal —
//     terbukti oracle python-dotenv dan godotenv); tanpa ini
//     bentang `FOO='a\'b` … `c'` terpotong di baris pembuka dan
//     baris kunci di dalamnya diganti di tempat.
//   - B-636: pemisah barisnya adalah LF, CRLF, dan CR telanjang
//     (pecahBarisBerpemisaahEnv) — satu "baris-\n" dapat memuat
//     dua baris dotenv.
//   - B-661: pernyataan yang dibuka KUNCI terkutip tunggal
//     multiline juga bentang (bentangKunciTerkutipEnv): nama
//     kunci boleh melintasi baris di dotenv, jadi baris mirip
//     penetapan di dalam nama itu adalah isi nama, bukan
//     variabel.
func pindaiRentangKutipEnv(konten string) []rentangKutipEnv {
	// B-636: pemecahan memakai pecahBarisBerpemisaahEnv (CR
	// telanjang juga pemisah dotenv), bukan strings.Split "\n".
	baris := teksBarisEnv(pecahBarisBerpemisaahEnv(konten))
	var bentang []rentangKutipEnv
	for i := 0; i < len(baris); i++ {
		// B-661: bentang pernyataan berkunci terkutip multiline
		// diperiksa lebih dulu — pembukanya bukan penetapan
		// menurut pecahPembukaBentangEnv (kutip kuncinya tidak
		// tertutup pada baris yang sama).
		if r, ok := bentangKunciTerkutipEnv(baris, i); ok {
			bentang = append(bentang, r)
			i = r.tutup // lanjut sesudah bentang
			continue
		}
		nilai, ok := pecahPembukaBentangEnv(baris[i])
		if !ok {
			continue
		}
		nilai = pangkasRuangEnv(nilai)
		if nilai == "" {
			continue
		}
		var kutip byte
		switch nilai[0] {
		case '"':
			kutip = '"'
		case '\'':
			kutip = '\''
		default:
			continue
		}
		if cariKutipPenutupEnv(nilai[1:], kutip) {
			continue // menutup pada baris yang sama
		}
		for j := i + 1; j < len(baris); j++ {
			if cariKutipPenutupEnv(baris[j], kutip) {
				bentang = append(bentang, rentangKutipEnv{buka: i, tutup: j})
				i = j // lanjut sesudah bentang
				break
			}
		}
		// Tanpa penutup sampai EOF: bentang tak-tertutup dibuang
		// (lihat komentar fungsi) — i maju normal.
	}
	return bentang
}

// bentangKunciTerkutipEnv mengenali bentang PERNYATAAN yang
// dibuka kunci terkutip tunggal MULTILINE mulai baris ke-i
// (B-661): python-dotenv membaca nama kunci terkutip dengan pola
// '([^']+)' — [^'] memuat newline, jadi nama kunci boleh
// melintasi baris; baris-baris di dalam nama itu (termasuk yang
// mirip penetapan kunci terkelola) adalah ISI nama, bukan
// variabel. Pemindai per-baris dulu buta terhadapnya: baris
// pembuka `'FOO` tak punya penutup sebaris sehingga tak membuka
// bentang, dan baris kunci terkelola di dalam nama diganti di
// tempat — Configure sukses padahal oracle membaca kunci sebagai
// absent (kunci hilang ditelan nama, kelas B-604).
//
// Semantik yang diikuti (terverifikasi oracle 1.2.4):
//   - kutip penutup kunci adalah kutip tunggal PERTAMA yang
//     ditemukan sesudah pembuka (pola oracle tidak mengenal
//     lolos backslash untuk kunci — berbeda dari nilai, B-628);
//   - pernyataan terbentang sampai baris penutup kunci itu,
//     dengan atau tanpa '=' sesudahnya (tanpa '=' pun oracle
//     membuang seluruh pernyataan itu sebagai binding galat);
//   - bila sesudah penutup kunci ada '=' dan nilai terkutip yang
//     membuka bentang nilai, bentang diperpanjang menutup nilai
//     itu; nilai yang tak pernah tertutup TIDAK membatalkan
//     bentang nama kunci (B-670, koreksi PB19 atas bacaan lama):
//     oracle membuang pernyataan itu sampai baris penutup
//     kunci, jadi kunci di dalam nama tetap tertelan (absent)
//     dan hanya baris-baris nilai sesudah penutup kunci yang
//     dibaca normal sebagai baris tersendiri;
//   - kunci yang tak pernah tertutup sampai EOF juga bukan
//     bentang (baris sesudahnya dibaca normal oleh oracle).
func bentangKunciTerkutipEnv(baris []string, i int) (rentangKutipEnv, bool) {
	s := potongAwalanExport(pangkasRuangEnv(baris[i]))
	if s == "" || s[0] != '\'' {
		return rentangKutipEnv{}, false
	}
	if strings.IndexByte(s[1:], '\'') >= 0 {
		// Tertutup pada baris yang sama — wilayah
		// pecahPembukaBentangEnv (B-643).
		return rentangKutipEnv{}, false
	}
	for j := i + 1; j < len(baris); j++ {
		idx := strings.IndexByte(baris[j], '\'')
		if idx < 0 {
			continue
		}
		tutup := j
		sisa := pangkasRuangEnv(baris[j][idx+1:])
		if strings.HasPrefix(sisa, "=") {
			nilai := pangkasRuangEnv(sisa[1:])
			if nilai != "" && (nilai[0] == '"' || nilai[0] == '\'') &&
				!cariKutipPenutupEnv(nilai[1:], nilai[0]) {
				for k := j + 1; k < len(baris); k++ {
					if cariKutipPenutupEnv(baris[k], nilai[0]) {
						tutup = k
						break
					}
				}
				// Penutup nilai tak ditemukan: bentang tetap
				// berakhir di baris penutup kunci (B-670).
			}
		}
		return rentangKutipEnv{buka: i, tutup: tutup}, true
	}
	return rentangKutipEnv{}, false
}

// perbaruiBarisEnv menetapkan satu variabel di konten berkas .env
// (baris NAMA=nilai), mengganti baris lama atau menambahkan di akhir;
// variabel lain dipertahankan.
func perbaruiBarisEnv(existing, nama, nilai string) string {
	// B-374: BOM di awal berkas (penyunting Windows) dibuang lebih
	// dulu, sejajar jalur TOML (B-310) dan YAML (B-344): BOM
	// menempel pada nama variabel pertama sehingga awalan NAMA=
	// tidak pernah cocok — baris lama tertinggal dan salinan baru
	// ditambahkan, meninggalkan variabel ganda yang bacaan
	// efektifnya bergantung parser dotenv.
	existing = strings.TrimPrefix(existing, "\ufeff")
	// B-636: pemecahan memakai pecahBarisBerpemisaahEnv (CR
	// telanjang juga pemisah dotenv; pemisah tiap baris disimpan)
	// supaya satu "baris-\n" tidak lagi dapat memuat dua baris
	// dotenv: `OPENAI_API_KEY=lama\rFOO=1` dulu diganti sebaris
	// dan FOO=1 hilang senyap, sementara `FOO=1\rOPENAI_API_KEY=lama`
	// dulu tak pernah cocok sehingga kunci ditempel ganda.
	baris := pecahBarisBerpemisaahEnv(existing)
	// B-604: sadar kutip multiline — baris di dalam nilai terkutip
	// multiline tertutup adalah ISI nilai, bukan penetapan variabel:
	// tidak diganti, tidak dibuang sebagai "duplikat". Tanpa ini,
	// baris OPENAI_API_KEY=... yang kebetulan berada di dalam nilai
	// FOO="..." diganti di tempat dan Configure sukses padahal
	// python-dotenv menelannya sebagai isi nilai (kunci hilang).
	bentang := pindaiRentangKutipEnv(existing)
	tertulis := false
	// B-379: saringan akhir dulu membuang SETIAP baris kosong dari
	// berkas yang sudah memuat variabelnya — termasuk baris kosong
	// pemisah antargrup yang sengaja ditulis pengguna. Yang wajib
	// dibuang hanya baris yang dikosongkan fungsi ini sendiri
	// sebagai duplikat; catat indeksnya.
	dibuang := make(map[int]bool)
	for i, lb := range baris {
		l := lb.teks
		if dalamRentangKutipEnv(bentang, i) {
			continue
		}
		// B-403: pencocokan lewat namaVariabelEnv, bukan awalan
		// mentah NAMA= — bentuk sah yang ditulis tangan (indentasi,
		// awalan "export ", spasi di sekitar "=") dulu tidak pernah
		// cocok, jadi baris lama tertinggal dan salinan kanonik
		// ditambahkan: variabel ganda yang bacaan efektifnya
		// bergantung parser dotenv. Baris yang cocok diganti
		// bentuk kanoniknya.
		if namaVariabelEnv(l) == nama {
			// B-604: bila baris terkelola lama membuka nilai
			// terkutip multiline, baris-baris lanjutannya adalah
			// isi nilai lama — buang sampai baris penutupnya,
			// supaya tidak tertinggal sebagai baris yatim
			// (`baz"`) yang merusak urai .env. B-1912: jalan
			// pada TIAP kecocokan, termasuk duplikat sesudah
			// penetapan pertama tertulis — dulu hanya di cabang
			// pertama sehingga ekor duplikat multiline
			// tertinggal.
			for _, r := range bentang {
				if r.buka == i {
					for j := i + 1; j <= r.tutup; j++ {
						dibuang[j] = true
					}
					break
				}
			}
			if tertulis {
				baris[i].teks = ""
				dibuang[i] = true
				continue
			}
			baris[i].teks = nama + "=" + nilai
			tertulis = true
		}
	}
	hasil := make([]barisEnv, 0, len(baris)+1)
	for i, lb := range baris {
		if dibuang[i] {
			continue
		}
		hasil = append(hasil, lb)
	}
	// B-636: gabungan ulang memakai pemisah asal tiap baris —
	// keluaran identik byte dengan masukan kecuali baris yang
	// diganti/dibuang/ditambahkan; CR/CRLF dipertahankan.
	keluaran := sambungBarisEnv(hasil)
	// Pemisah garis penutup: "\n" maupun "\r" sudah memisahkan
	// baris terakhir dari tempelan; hanya berkas tanpa pemisah
	// akhir yang butuh pemisah tambahan. B-649: baris tempel dan
	// pemisah tambahan itu memakai pemisah DOMINAN berkas asal
	// (pemisahDominanEnv), bukan "\n" selalu.
	if !tertulis {
		pem := pemisahDominanEnv(baris)
		if keluaran != "" && !strings.HasSuffix(keluaran, "\n") && !strings.HasSuffix(keluaran, "\r") {
			keluaran += pem
		}
		keluaran += nama + "=" + nilai + pem
		return keluaran
	}
	if !strings.HasSuffix(keluaran, "\n") && !strings.HasSuffix(keluaran, "\r") {
		keluaran += pemisahDominanEnv(baris)
	}
	return keluaran
}
