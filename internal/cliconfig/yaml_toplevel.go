package cliconfig

import (
	"encoding/json"
	"strconv"
	"strings"
)

// yamlKutip mengutip nilai sebagai skalar YAML bila memuat karakter yang
// tidak aman sebagai skalar polos. Bentuk kutip ganda JSON adalah skalar
// kutip ganda YAML yang sah.
func yamlKutip(v string) string {
	if v == "" {
		return `""`
	}
	if strings.ContainsAny(v, " \t#\"'\\") || strings.Contains(v, ": ") || strings.HasSuffix(v, ":") || yamlPerluKutip(v) {
		q, err := json.Marshal(v)
		if err == nil {
			return string(q)
		}
	}
	return v
}

// yamlPerluKutip melaporkan apakah skalar polos v akan dibaca ulang
// pengurai YAML sebagai BUKAN string atau sebagai struktur (B-282):
// nilai seperti `123`/`true`/`null`/`on` berubah tipe (int/bool/
// null), `*jangkar` menjadi alias (galat urai bila jangkarnya tak
// terdefinisi), dan `[daftar]`/`{peta}` menjadi koleksi flow.
// Versi lama menulis semuanya polos sehingga nilai konfigurasi
// berubah makna diam-diam antar tulis-baca di goose/aider/hermes.
func yamlPerluKutip(v string) bool {
	// Indikator struktur/flow di awal skalar (alias, jangkar, tag,
	// blok skalar, koleksi flow, dsb.) — selalu kutip. Perbandingan
	// per-byte aman: seluruh indikator adalah ASCII, sedangkan byte
	// pembuka UTF-8 multibyte selalu >= 0x80.
	if strings.IndexByte("*&!|>%@`[]{},", v[0]) >= 0 {
		return true
	}
	// Indikator yang bermakna bila berdiri sendiri atau diikuti
	// spasi: item urutan, kunci pemetaan, kunci eksplisit.
	if v == "-" || v == "?" || v == ":" ||
		strings.HasPrefix(v, "- ") || strings.HasPrefix(v, "? ") || strings.HasPrefix(v, ": ") {
		return true
	}
	// Kata skalar non-string pada skema inti YAML (bool/null/
	// nilai istimewa), dalam varian huruf lazimnya.
	switch strings.ToLower(v) {
	case "true", "false", "yes", "no", "on", "off", "null", "~",
		".inf", "-.inf", "+.inf", ".nan":
		return true
	}
	return yamlAngkaAtauTanggal(v)
}

// yamlAngkaAtauTanggal melaporkan apakah v akan diurai YAML sebagai
// angka (utuh/desimal/eksponen/heksadesimal/oktal) atau timestamp —
// keduanya bukan string.
func yamlAngkaAtauTanggal(v string) bool {
	s := strings.TrimPrefix(strings.TrimPrefix(v, "+"), "-")
	if s == "" {
		return false
	}
	// Heksadesimal & oktal gaya inti YAML (0x…, 0o…).
	lower := strings.ToLower(s)
	if strings.HasPrefix(lower, "0x") || strings.HasPrefix(lower, "0o") {
		return true
	}
	// Timestamp ISO di awal nilai (mis. 2026-11-06 atau
	// 2026-11-06T07:00:00Z): digit-digit tanggal + pemisah '-'.
	if len(v) >= 10 && v[4] == '-' && v[7] == '-' &&
		isDigitByte(v[0]) && isDigitByte(v[1]) && isDigitByte(v[2]) && isDigitByte(v[3]) &&
		isDigitByte(v[5]) && isDigitByte(v[6]) && isDigitByte(v[8]) && isDigitByte(v[9]) {
		return true
	}
	// Angka murni/desimal/eksponen. ParseFloat menolak nama model
	// lazim ("gpt-4o", "3.5-turbo") sehingga nilai itu tetap polos.
	_, err := strconv.ParseFloat(v, 64)
	return err == nil
}

// isDigitByte melaporkan apakah b adalah digit ASCII.
func isDigitByte(b byte) bool { return b >= '0' && b <= '9' }

// perbaruiYAMLTopLevel memperbarui kunci skalar tingkat-atas (tanpa
// indentasi) di dokumen YAML yang sudah ada, mempertahankan baris lain
// apa adanya — config.yaml Goose bisa memuat blok lain milik pengguna
// (mis. extensions) yang tidak boleh dihancurkan Configure. Kunci yang
// dikelola muncul dua kali atau lebih disisakan satu (yang pertama,
// diperbarui); kunci yang belum ada ditambahkan di akhir.
// normalkanKunciYAML membuang pasangan kutip luar yang seimbang
// dari nama kunci YAML: parser YAML membaca "provider", 'provider',
// dan provider sebagai kunci yang SAMA, jadi perbandingan nama
// harus menormalkannya lebih dulu (B-372/B-373 — pasangan perbaikan
// TOML B-343). Kutip tunggal yang lolos di dalamnya ditulis ” oleh
// YAML dan dilipat kembali ke satu '. Nama tanpa kutip luar
// dikembalikan apa adanya.
func normalkanKunciYAML(nama string) string {
	if len(nama) >= 2 {
		if nama[0] == '"' && nama[len(nama)-1] == '"' {
			return nama[1 : len(nama)-1]
		}
		if nama[0] == '\'' && nama[len(nama)-1] == '\'' {
			return strings.ReplaceAll(nama[1:len(nama)-1], "''", "'")
		}
	}
	return nama
}

// barisPenandaAkhirDokumen melaporkan apakah baris ini penanda
// akhir dokumen YAML "..." pada tingkat atas: kolom 0 dan isinya
// persis "..." (diikuti akhir baris atau komentar). Penanda ini sah
// pada config satu dokumen — PyYAML menerimanya — dan penyunting
// Hermes sudah menanganinya dengan benar; penyunting bersama
// Goose/Aider disamakan di perbaruiYAMLTopLevel (B-523).
//
// B-535: sisa baris dipangkas juga dari "\r" — baris hasil pecahan
// "\n" atas berkas CRLF (bawaan penyunting Windows) menyisakan CR
// di ekornya, dan "...\r" dulu tidak dikenali sebagai penanda,
// sehingga config CRLF yang sah gagal di-Configure. Sapuan
// pencocokan baris lain di penyunting yang sama: ekstraksi kunci
// perbaruiYAMLTopLevel memakai TrimSpace (sudah membuang \r) atas
// potongan SEBELUM titik dua pertama, jadi akhir baris tidak
// pernah mencapai perbandingan kunci — fungsi ini satu-satunya
// permukaan yang peka CR.
func barisPenandaAkhirDokumen(line string) bool {
	_, ok := pecahPenandaAkhirDokumen(line)
	return ok
}

// pecahPenandaAkhirDokumen mengenali baris penanda akhir dokumen
// dan mengembalikan teks komentarnya ("" bila tak berkomentar):
// kolom 0, diawali "...", dan sisa sesudahnya — dipangkas spasi/
// tab/CR di kedua sisi — kosong atau diawali '#'. B-544: bentuk
// "...\t# selesai" (pemisah TAB antara penanda dan komentar)
// termasuk dikenali di sini — pemuat Hermes (PyYAML) menolak
// baris itu mentah-mentah (ScannerError, terbukti dengan pustaka
// sungguhan), jadi penyunting menormalkannya saat menulis (lihat
// normalkanBarisPenanda) alih-alih mewariskan berkas yang tidak
// terbaca itu apa adanya. Sisa bukan-komentar ("... abc") BUKAN
// penanda: sesudah "..." hanya komentar yang sah di baris itu.
func pecahPenandaAkhirDokumen(line string) (komentar string, ok bool) {
	if line == "" || line[0] == ' ' || line[0] == '\t' {
		return "", false
	}
	if !strings.HasPrefix(line, "...") {
		return "", false
	}
	sisa := strings.TrimRight(line[3:], " \t\r")
	if sisa == "" {
		return "", true
	}
	sisa = strings.TrimLeft(sisa, " \t")
	if strings.HasPrefix(sisa, "#") {
		return sisa, true
	}
	return "", false
}

// normalkanBarisPenanda menulis ulang baris penanda akhir dokumen
// ke bentuk kanonik "..." atau "... # komentar" (B-544): pemisah
// tab/rangkap di antara penanda dan komentarnya dilipat menjadi
// satu spasi, dan CR akhir berkas CRLF dipertahankan (bila
// pemanggil meneruskan baris mentahnya; pemanggil B-588
// meneruskan isi baris tanpa pemisah dan CR-nya hidup pada
// pemisah yang disimpan per baris). B-559:
// normalisasi ini diterapkan pada SETIAP kemunculan penanda saat
// menulis, bukan hanya yang pertama — penanda kedua+ berbentuk
// tab/tanpa-spasi yang dulu diteruskan mentah ditolak PyYAML.
// Keputusan NORMALISASI (bukan penolakan): penanda itu sendiri dikenali
// maksudnya oleh penyunting dan bentuk kanoniknya diterima semua
// pemuat — sejajar preseden pembuangan BOM B-344; menolak akan
// menghukum berkas yang satu-satunya dosa adalah tab warisan
// penyunting lain. Toleransi pemuat Goose (serde_yaml) TIDAK
// diklaim di sini — normalisasi diterapkan seragam oleh
// penyunting bersama sebelum pemuat mana pun membaca hasilnya.
func normalkanBarisPenanda(line string) string {
	komentar, ok := pecahPenandaAkhirDokumen(line)
	if !ok {
		return line
	}
	hasil := "..."
	if komentar != "" {
		hasil += " " + komentar
	}
	if strings.HasSuffix(line, "\r") {
		hasil += "\r"
	}
	return hasil
}

// pelacakSkalarYAML melacak apakah posisi pemindaian sedang
// berada DI DALAM skalar terkutip multiline YAML (B-550 — analog
// pemindai TOML B-439, untuk penyunting baris bersama Goose/Aider
// dan penyusun blok Hermes). Skalar terkutip adalah satu-satunya
// nilai YAML yang isinya boleh memuat baris kolom-0 yang
// menyerupai kunci atau penanda dokumen: penyunting baris yang
// tidak melacaknya membaca baris isi itu sebagai struktur — kunci
// terkelola "ditemukan" DI DALAM nilai string orang, atau blok
// model Hermes "ditemukan" di tengah kutipan.
//
// Skalar blok (|/>) dilacak HANYA sebagai keadaan (B-560): isinya
// terikat indentasi dan kedua penyunting sudah menghormati
// indentasi, jadi baris isinya tidak pernah mencapai kolom 0
// sebagai kunci semu — alasan B-550 itu benar untuk
// isi-sebagai-struktur. Tetapi isi-sebagai-keadaan-pelacak tidak
// ditutupnya: kutip pada posisi pembuka di isi blok yang tak
// menutup pada baris yang sama dulu MEMBUKA skalar semu yang
// menelan struktur asli sesudah blok berakhir (B-560). Kini
// pelacak mengenali pembuka skalar blok dan menahan pemindaian
// kutip selama di dalam blok; baris isinya sendiri tetap bukan
// struktur (ia menjorok).
type pelacakSkalarYAML struct {
	kutip byte // 0 di luar skalar; '"' atau '\'' di dalam
	blok  int  // -1 di luar skalar blok; bila >= 0, indentasi induk skalar blok (|/>) yang sedang berjalan
}

// lintasi memindai SATU baris dan memperbarui keadaan; nilai
// kembali true berarti baris ini DIMULAI di dalam skalar
// (seluruhnya isi nilai: bukan kunci, bukan penanda, bukan batas
// blok). Di luar skalar, kutip hanya MEMBUKA pada posisi nilai —
// awal baris, atau sesudah pemisah struktural (":" pemetaan, "-"
// daftar, "[{," aliran); di posisi lain ia huruf biasa skalar
// polos (apos dalam kata seperti "don't" tidak membuka). '#'
// yang didahului spasi/tab di luar skalar memulai komentar:
// sisa baris inert.
//
// B-560: di dalam skalar blok (|/>) baris isinya tidak dipindai
// kutip sama sekali — kutip di sana huruf isi, bukan pembuka
// skalar semu. Baris yang MENGAKHIRI blok (tak-kosong dan tidak
// menjorok lebih dalam dari induknya) adalah baris struktural:
// ia dipindai normal dengan keadaan di luar skalar, jadi nilai
// kembali false untuknya walau keadaan blok masih aktif saat
// baris itu dimulai.
func (p *pelacakSkalarYAML) lintasi(line string) bool {
	mulaiDalam := p.kutip != 0
	if p.kutip == 0 && p.blok >= 0 {
		if strings.TrimSpace(line) == "" || lebarIndentasiYAML(line) > p.blok {
			return true
		}
		p.blok = -1
	}
	for i := 0; i < len(line); i++ {
		c := line[i]
		switch p.kutip {
		case '"':
			if c == '\\' {
				i++ // lewati karakter yang di-escape
			} else if c == '"' {
				p.kutip = 0
			}
			continue
		case '\'':
			if c == '\'' {
				if i+1 < len(line) && line[i+1] == '\'' {
					i++ // '' = apos yang di-escape
				} else {
					p.kutip = 0
				}
			}
			continue
		}
		if c == '#' && (i == 0 || line[i-1] == ' ' || line[i-1] == '\t') {
			return mulaiDalam
		}
		if c == '"' || c == '\'' {
			if kutipMembukaYAML(line, i) {
				p.kutip = c
			}
		}
	}
	// Baris ini dapat MEMBUKA skalar blok bila berbentuk
	// "kunci: |" atau "- |" (B-560); pembuka hanya dikenali di
	// luar skalar terkutip.
	if p.kutip == 0 {
		if induk, ok := awalSkalarBlokYAML(line); ok {
			p.blok = induk
		}
	}
	return mulaiDalam
}

// hurufTokenJangkarYAML melaporkan apakah c boleh menjadi huruf
// nama jangkar/tag YAML (himpunan yang sama dengan
// pisahJangkarHermes: huruf, digit, '-' dan '_').
func hurufTokenJangkarYAML(c byte) bool {
	return c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-' || c == '_'
}

// kutipMembukaYAML melaporkan apakah tanda kutip pada posisi i
// di baris line MEMBUKA skalar terkutip (B-611): kutip hanya
// membuka pada posisi nilai — awal baris, atau sesudah pemisah
// struktural (":" pemetaan, "-" daftar, "[{," aliran) — atau
// sesudah jangkar/tag (&nama/!tag/!!str) yang sendiri duduk
// pada posisi nilai ("model: &j \"x\"", "model: !!str 'x'").
// Tanpa cabang jangkar/tag ini, pelacak buta terhadap skalar
// terkutip berjangkar: baris lanjutannya dibaca sebagai
// struktur. Di posisi lain kutip adalah huruf biasa skalar
// polos (apos dalam kata seperti "don't" tidak membuka, dan
// kutip sesudah kata polos — 'la "x"' — tidak membuka).
// Dipakai bersama oleh pelacakSkalarYAML.lintasi dan
// pindaiTabBarisYAML supaya keduanya sepakat.
func kutipMembukaYAML(line string, i int) bool {
	j := i - 1
	for j >= 0 && (line[j] == ' ' || line[j] == '\t') {
		j--
	}
	if j < 0 {
		return true
	}
	if line[j] == ':' || line[j] == '-' || line[j] == '[' || line[j] == '{' || line[j] == ',' {
		return true
	}
	if !hurufTokenJangkarYAML(line[j]) {
		return false
	}
	k := j
	for k >= 0 && hurufTokenJangkarYAML(line[k]) {
		k--
	}
	if k < 0 || (line[k] != '&' && line[k] != '!') {
		return false
	}
	for line[k] == '!' && k-1 >= 0 && line[k-1] == '!' {
		k-- // tag "!!str": token diawali dua '!'
	}
	m := k - 1
	for m >= 0 && (line[m] == ' ' || line[m] == '\t') {
		m--
	}
	if m < 0 {
		return true
	}
	return line[m] == ':' || line[m] == '-' || line[m] == '[' || line[m] == '{' || line[m] == ','
}

// lewatiJangkarTagYAML membuang awalan jangkar (&nama) dan tag
// (!.../!!str) — masing-masing diikuti spasi/tab — dari sisa
// nilai YAML, supaya pengenal bentuk nilai (blok, aliran,
// kutip) melihat nilai sebenarnya ("&j |" adalah skalar blok,
// "&j \"x\"" adalah skalar terkutip). Mengembalikan "" bila
// sisa hanya berisi jangkar/tag tanpa nilai.
func lewatiJangkarTagYAML(sisa string) string {
	for {
		sisa = strings.TrimLeft(sisa, " \t")
		if strings.HasPrefix(sisa, "&") || strings.HasPrefix(sisa, "!") {
			j := strings.IndexAny(sisa, " \t")
			if j < 0 {
				return ""
			}
			sisa = sisa[j:]
			continue
		}
		return sisa
	}
}

// awalSkalarBlokYAML melaporkan apakah baris ini MEMBUKA skalar
// blok YAML (|/>) dan indentasi induknya (B-560): pemetaan
// "kunci: |" (kunci boleh terkutip, nilai boleh membawa jangkar/
// tag — "kunci: &j |" — indikator chomping +/-, indikator
// indentasi 1-9, dan komentar) atau item urutan "- |". Nilai
// yang hanya diawali '|' tetapi berlanjut huruf lain ("|teks")
// adalah skalar polos, bukan pembuka blok. Baris kosong/komentar
// dan baris tanpa pemisah nilai bukan pembuka.
func awalSkalarBlokYAML(line string) (induk int, ok bool) {
	trim := strings.TrimSpace(line)
	if trim == "" || strings.HasPrefix(trim, "#") {
		return -1, false
	}
	induk = lebarIndentasiYAML(line)
	sisa := line[induk:]
	// Item urutan "- |" / "- > ...": induknya indentasi garis '-'.
	// B-611: nilai boleh membawa jangkar/tag ("- &j |").
	if strings.HasPrefix(sisa, "-") && (len(sisa) == 1 || sisa[1] == ' ' || sisa[1] == '\t') {
		return induk, akhirSkalarBlokYAML(lewatiJangkarTagYAML(sisa[1:]))
	}
	// Kunci terkutip di awal ("kunci: x": |): lewati sampai
	// penutupnya — ':' di dalamnya bukan pemisah nilai — lalu
	// pemisah ':' harus langsung mengikuti (boleh berjarak
	// spasi). Tanpa cabang ini, ':' di dalam kunci terkutip
	// yang diikuti spasi salah dibaca sebagai pemisah.
	if sisa[0] == '"' || sisa[0] == '\'' {
		q := sisa[0]
		j := 1
		for j < len(sisa) {
			if q == '"' && sisa[j] == '\\' {
				j += 2
				continue
			}
			if sisa[j] == q {
				if q == '\'' && j+1 < len(sisa) && sisa[j+1] == '\'' {
					j += 2
					continue
				}
				break
			}
			j++
		}
		if j >= len(sisa) {
			return -1, false // kunci terkutip tak tertutup
		}
		sisa = strings.TrimLeft(sisa[j+1:], " \t")
		if !strings.HasPrefix(sisa, ":") {
			return -1, false
		}
		return induk, akhirSkalarBlokYAML(lewatiJangkarTagYAML(sisa[1:]))
	}
	// Cari ':' pemisah nilai: yang diikuti spasi/tab/akhir baris.
	idx := -1
	for k := 0; k < len(sisa); k++ {
		if sisa[k] != ':' {
			continue
		}
		if k+1 >= len(sisa) || sisa[k+1] == ' ' || sisa[k+1] == '\t' {
			idx = k
			break
		}
	}
	if idx <= 0 {
		return -1, false
	}
	// B-611: nilai boleh membawa jangkar/tag ("kunci: &j |").
	return induk, akhirSkalarBlokYAML(lewatiJangkarTagYAML(sisa[idx+1:]))
}

// akhirSkalarBlokYAML melaporkan apakah nilai (sesudah "kunci:"
// atau "-") adalah indikator skalar blok: '|' atau '>' diikuti
// paling banyak satu indikator chomping (+/-) dan satu indikator
// indentasi (angka 1-9), dalam urutan mana pun, lalu akhir baris
// atau komentar.
func akhirSkalarBlokYAML(nilai string) bool {
	if nilai == "" || (nilai[0] != '|' && nilai[0] != '>') {
		return false
	}
	sisa := nilai[1:]
	for k := 0; k < 2; k++ {
		if sisa == "" {
			break
		}
		if sisa[0] == '+' || sisa[0] == '-' {
			sisa = sisa[1:]
		} else if sisa[0] >= '1' && sisa[0] <= '9' {
			sisa = sisa[1:]
		} else {
			break
		}
	}
	sisa = strings.TrimLeft(sisa, " \t")
	return sisa == "" || strings.HasPrefix(sisa, "#")
}

// pelacakSkalarBaruYAML membuat pelacak dalam keadaan awal:
// di luar skalar terkutip maupun skalar blok. Konstruktor ini
// WAJIB dipakai, bukan literal struct kosong — nilai nol blok
// (0) akan salah dibaca sebagai "di dalam skalar blok berinduk
// 0", sedangkan keadaan awal adalah -1 (di luar blok).
func pelacakSkalarBaruYAML() *pelacakSkalarYAML {
	return &pelacakSkalarYAML{blok: -1}
}

// petaDalamSkalarYAML memindai seluruh baris sekali dan
// mengembalikan, per indeks, apakah baris itu DIMULAI di dalam
// skalar terkutip multiline ATAU skalar blok (lihat
// pelacakSkalarYAML).
func petaDalamSkalarYAML(baris []string) []bool {
	p := pelacakSkalarBaruYAML()
	dalam := make([]bool, len(baris))
	for i, l := range baris {
		dalam[i] = p.lintasi(l)
	}
	return dalam
}

// pisahNilaiBarisYAML memisah baris pemetaan tingkat-atas
// ("kunci: nilai") menjadi bagian nilainya; kunci boleh
// terkutip ("kunci": ...) — ':' di dalam kunci terkutip bukan
// pemisah. Mengembalikan ok=false bila baris ini bukan
// pemetaan tingkat-atas (menjorok, tanpa pemisah ':', atau
// kunci terkutipnya tak tertutup). Dipakai panjangSegmenNilaiYAML
// untuk menemukan nilai yang dibuka satu baris kunci.
func pisahNilaiBarisYAML(line string) (nilai string, ok bool) {
	if line == "" || line[0] == ' ' || line[0] == '\t' {
		return "", false
	}
	sisa := line
	if sisa[0] == '"' || sisa[0] == '\'' {
		q := sisa[0]
		j := 1
		for j < len(sisa) {
			if q == '"' && sisa[j] == '\\' {
				j += 2
				continue
			}
			if sisa[j] == q {
				if q == '\'' && j+1 < len(sisa) && sisa[j+1] == '\'' {
					j += 2
					continue
				}
				break
			}
			j++
		}
		if j >= len(sisa) {
			return "", false
		}
		sisa = strings.TrimLeft(sisa[j+1:], " \t")
		if !strings.HasPrefix(sisa, ":") {
			return "", false
		}
		return sisa[1:], true
	}
	for k := 0; k < len(sisa); k++ {
		if sisa[k] != ':' {
			continue
		}
		if k+1 >= len(sisa) || sisa[k+1] == ' ' || sisa[k+1] == '\t' {
			return sisa[k+1:], true
		}
	}
	return "", false
}

// kolomPemetaanPolosYAML melaporkan apakah baris memuat titik
// dua pemetaan (':' yang diikuti spasi/tab/akhir baris):
// di dalam skalar polos, ':' seperti itu adalah indikator
// pemetaan, bukan isi — baris itu BUKAN lanjutan nilai polos
// yang sah (terbukti oracle PyYAML: "mapping values are not
// allowed here"). ':' yang tidak diikuti pemisah ("ma:b")
// adalah isi polos biasa.
func kolomPemetaanPolosYAML(line string) bool {
	for i := 0; i < len(line); i++ {
		if line[i] != ':' {
			continue
		}
		if i+1 >= len(line) || line[i+1] == ' ' || line[i+1] == '\t' {
			return true
		}
	}
	return false
}

// panjangSegmenNilaiYAML mengembalikan jumlah baris yang dipakai
// NILAI yang dibuka baris baris[awal] — baris pembuka dihitung
// 1, ditambah baris-baris lanjutannya. Ini obat opsi (a) B-611:
// penulis tingkat-atas (dan header skalar Hermes) memperlakukan
// baris lanjutan skalar multiline sebagai SATU segmen dengan
// baris pembukanya, sejajar logika segmen saringIsiBlokHermes —
// sehingga baris pembuka terkelola yang ditulis ulang membuang/
// mengganti seluruh nilai multiline itu, bukan menyisakan baris
// yatim. Penentuan segmennya mandiri atas teks baris (tidak
// bergantung pada peta `dalam` pemanggil): kutip berjangkar pun
// terlacak, karena pelacak bersama baru mengenalinya sesudah
// perbaikan B-611 ini (kutipMembukaYAML).
//
// Bentuk yang dikenali (semua terbukti oracle PyYAML):
//   - terkutip ("..."/'...'): lanjutan adalah baris-baris yang
//     dimulai di dalam kutip, sampai baris penutupnya — di kolom
//     berapa pun, termasuk baris kosong/mirip-komentar.
//   - polos: lanjutan adalah baris-baris menjorok SPASI yang
//     bukan komentar dan bukan pemetaan; baris kosong di
//     antaranya ikut terlipat, baris kosong di ekor tidak
//     dihitung (pemisah antarbagian, bukan isi).
//   - blok (|/>): lanjutan adalah baris kosong atau baris yang
//     menjorok lebih dalam dari induknya (sudah mencakup baris
//     kosong dan baris komentar-isi).
//   - aliran ([...]/{...}): lanjutan sampai kurungnya seimbang,
//     dengan string terkutip dan komentar dihormati.
//   - jangkar (&nama) dan tag (!.../!!str) di depan nilai
//     dilewati sebelum klasifikasi bentuknya.
//
// Batas yang DISENGAJA (fail-closed, bukan perbaikan senyap):
// nilai yang tidak pernah menutup — kutip tak-tertutup, aliran
// tak-tertutup — mengembalikan 1, supaya penulis membiarkan
// baris yatimnya dan verifikasi menolak berkas tak-sah itu
// secara jujur, bukan "memperbaikinya" dengan membuang isi
// pengguna sampai EOF. Begitu pula lanjutan polos yang BUKAN
// lanjutan sah menurut PyYAML: kolom-0, menjorok tab, baris
// komentar-di-sela, komentar-akhir pada baris pembuka (komentar
// mengakhiri nilai polos), dan baris yang memuat titik dua
// pemetaan — semuanya mengakhiri segmen di situ.
func panjangSegmenNilaiYAML(baris []string, awal int) int {
	if awal < 0 || awal >= len(baris) {
		return 1
	}
	nilai, ok := pisahNilaiBarisYAML(baris[awal])
	if !ok {
		return 1
	}
	sisa := lewatiJangkarTagYAML(nilai)
	if sisa == "" || sisa[0] == '#' {
		return 1 // tanpa nilai, atau hanya komentar: pemetaan/nul
	}
	// Skalar blok: lanjutannya adalah baris kosong atau baris
	// yang menjorok lebih dalam dari induknya (aturan yang sama
	// dengan pelacakSkalarYAML, dihitung langsung supaya jangkar
	// di depan indikator blok tidak mengaburkannya).
	if (sisa[0] == '|' || sisa[0] == '>') && akhirSkalarBlokYAML(sisa) {
		induk := lebarIndentasiYAML(baris[awal])
		n := 1
		for j := awal + 1; j < len(baris); j++ {
			l := baris[j]
			if strings.TrimSpace(l) == "" || lebarIndentasiYAML(l) > induk {
				n++
				continue
			}
			break
		}
		return n
	}
	// Skalar terkutip: lanjutan sampai kutip penutupnya — dipindai
	// langsung dari tanda kutip pembuka (bukan lewat pelacak,
	// yang menilai posisi pembuka dari baris utuh).
	if sisa[0] == '"' || sisa[0] == '\'' {
		q := sisa[0]
		tutup := func(teks string, dari int) bool {
			for i := dari; i < len(teks); i++ {
				c := teks[i]
				if q == '"' {
					if c == '\\' {
						i++
					} else if c == '"' {
						return true
					}
					continue
				}
				if c == '\'' {
					if i+1 < len(teks) && teks[i+1] == '\'' {
						i++
					} else {
						return true
					}
				}
			}
			return false
		}
		if tutup(sisa, 1) {
			return 1 // menutup pada baris pembuka
		}
		for j := awal + 1; j < len(baris); j++ {
			if tutup(baris[j], 0) {
				return j - awal + 1
			}
		}
		return 1 // tak pernah menutup: jangan telan sampai EOF
	}
	// Koleksi aliran: lanjutan sampai kurungnya seimbang.
	if sisa[0] == '[' || sisa[0] == '{' {
		kedalaman := 0
		var kutip byte
		pindai := func(teks string) bool {
			for i := 0; i < len(teks); i++ {
				c := teks[i]
				if kutip == '"' {
					if c == '\\' {
						i++
					} else if c == '"' {
						kutip = 0
					}
					continue
				}
				if kutip == '\'' {
					if c == '\'' {
						if i+1 < len(teks) && teks[i+1] == '\'' {
							i++
						} else {
							kutip = 0
						}
					}
					continue
				}
				if c == '#' && (i == 0 || teks[i-1] == ' ' || teks[i-1] == '\t') {
					return kedalaman == 0 // sisa baris komentar
				}
				switch c {
				case '"', '\'':
					kutip = c
				case '[', '{':
					kedalaman++
				case ']', '}':
					kedalaman--
					if kedalaman <= 0 {
						return true
					}
				}
			}
			return kedalaman == 0
		}
		if pindai(sisa) {
			return 1
		}
		for j := awal + 1; j < len(baris); j++ {
			if pindai(baris[j]) {
				return j - awal + 1
			}
		}
		return 1 // tak pernah tertutup: jangan telan sampai EOF
	}
	// Skalar polos: komentar mengakhiri nilai pada baris pembuka.
	for i := 0; i < len(sisa); i++ {
		if sisa[i] == '#' && (i == 0 || sisa[i-1] == ' ' || sisa[i-1] == '\t') {
			return 1
		}
	}
	if sisa[0] == '*' {
		return 1 // alias satu token
	}
	n := 1
	for j := awal + 1; j < len(baris); j++ {
		l := baris[j]
		if strings.TrimSpace(l) == "" {
			continue // baris kosong: lipatan di dalam nilai
		}
		if strings.HasPrefix(strings.TrimSpace(l), "#") {
			break // baris komentar mengakhiri skalar polos
		}
		if l[0] != ' ' || kolomPemetaanPolosYAML(l) {
			break // kolom-0, menjorok tab, atau titik dua pemetaan
		}
		n = j - awal + 1 // baris kosong di ekor tidak dihitung
	}
	return n
}

// pindaiJangkarKunciYAML memindai dokumen masukan sampai penanda
// akhir dokumen dan mengembalikan jangkar PERTAMA yang terpasang
// pada tiap kunci terkelola (B-551): jangkar bisa duduk di
// kemunculan mana pun — termasuk duplikat yang akan dibuang —
// dan menjatuhkannya saat baris terkelola diganti membuat alias
// *nama di tempat lain menggantung ("unknown anchor") dan
// Configure gagal di verifikasi atas config yang sah.
func pindaiJangkarKunciYAML(existing string, dikelola map[string]bool) map[string]string {
	hasil := map[string]string{}
	// B-588: pecah pada pemisah garis YAML — jangkar pada kunci
	// terkelola yang terselundup pemisah tersembunyi wajib
	// terlihat, sama seperti kuncinya.
	baris := pecahBarisYAML(existing)
	dalam := petaDalamSkalarYAML(baris)
	for i, line := range baris {
		if dalam[i] {
			continue
		}
		if barisPenandaAkhirDokumen(line) {
			break
		}
		if line == "" || line[0] == ' ' || line[0] == '\t' || line[0] == '#' {
			continue
		}
		idx := strings.Index(line, ":")
		if idx <= 0 {
			continue
		}
		kunci := normalkanKunciYAML(strings.TrimSpace(line[:idx]))
		if kunci == "" || !dikelola[kunci] || hasil[kunci] != "" {
			continue
		}
		// B-699: jangkar boleh berdiri SESUDAH tag (`!!str &gm`) —
		// pemanen wajib sadar-tag seperti namaJangkarAwalanNilaiYAML
		// (B-688) pada sub-kunci Hermes; pisahJangkarHermes hanya
		// mengenali jangkar di posisi pertama, jadi urutan
		// tag→jangkar tidak terpahat (alias menggantung, atau —
		// tanpa alias — jangkar hilang SENYAP; kelas B-551).
		if j := namaJangkarAwalanNilaiYAML(strings.TrimSpace(line[idx+1:])); j != "" {
			hasil[kunci] = j
		}
	}
	return hasil
}

// B-634 (BATAS SAH — tanpa perubahan perilaku): penggantian
// nilai terkelola secara inheren MEMBUANG nilai lama apa pun
// kesahihannya. Bila satu-satunya ketidak-sahan berkas terletak
// di dalam nilai kunci terkelola yang fungsi ini ganti utuh
// (mis. tag verbatim, "..." di dalam aliran/kutip terkelola,
// VT/FF di dalam kutip terkelola), Configure sukses dan
// mengeluarkan berkas yang sah — tanpa pernah menyebut bahwa
// masukannya ditolak pemuat tujuan. Itu konsekuensi persis
// dari "ganti segmen terkelola utuh", bukan kebutaan umum:
// ketidak-sahan yang sama di kunci TAK-terkelola tetap ditolak
// jujur oleh verifikasi (lihat test kontrol B-634). Menolak
// di muka akan mengembalikan penolakan palsu kelas B-611 untuk
// berkas yang satu-satunya cacatnya adalah nilai lama yang
// memang hendak diganti.
//
// B-635: baris BARU yang ditulis fungsi ini (kunci yang belum
// tertulis — ditempel di akhir atau disisipkan sebelum penanda
// "...") memakai pemisah DOMINAN berkas asal, bukan "\n"
// baku. Baris yang diganti di tempat tetap mewarisi pemisah
// asalnya sendiri (B-588/B-544). Keputusan atas pemisah
// tersembunyi pada baris yang diganti: bila pemisah asal baris
// itu sendiri pemisah tersembunyi (mis. LS), baris pengganti
// berakhiran pemisah itu sementara sisanya CRLF — pelestarian
// pemisah asal per B-588, BUKAN campuran yang diperbaiki
// B-635; menormalkannya ke dominan akan membalik prinsip
// B-588.
func perbaruiYAMLTopLevel(existing string, pairs [][2]string) string {
	// B-344: BOM di awal dokumen dibuang lebih dulu, sama seperti
	// jalur TOML (B-310). TrimSpace tidak membuang BOM, jadi kunci
	// pertama ber-BOM tidak pernah cocok dengan nama polosnya —
	// baris lamanya tertinggal dan pasangan baru ditambahkan di
	// akhir: kunci ganda di config Goose/Aider pengguna.
	existing = strings.TrimPrefix(existing, "\ufeff")
	dikelola := make(map[string]bool, len(pairs))
	nilai := make(map[string]string, len(pairs))
	for _, p := range pairs {
		dikelola[p[0]] = true
		nilai[p[0]] = p[1]
	}
	tertulis := make(map[string]bool, len(pairs))
	// B-551: jangkar yang terpasang pada baris kunci terkelola
	// (kemunculan mana pun) dipertahankan pada baris pengganti.
	jangkar := pindaiJangkarKunciYAML(existing, dikelola)
	tulisBaris := func(kunci string) string {
		if j := jangkar[kunci]; j != "" {
			return kunci + ": &" + j + " " + yamlKutip(nilai[kunci])
		}
		return kunci + ": " + yamlKutip(nilai[kunci])
	}
	// B-588: pecah pada pemisah garis YAML, bukan hanya "\n" —
	// baris tersembunyi (CR/NEL/LS/PS) menjadi baris sendiri yang
	// dipertahankan: kunci pengguna yang terselundup di baris
	// yang ditulis-ulang/dibuang tidak lagi hilang senyap, dan
	// kunci terkelola terselundup ditulis ulang di tempat (bukan
	// diduplikasi di akhir). Pemisah tiap baris disimpan agar
	// akhir baris asal dipertahankan (CRLF tetap CRLF, B-544).
	baris := pecahBarisBerpemisaahYAML(existing)
	// B-635: pemisah garis baris-baris BARU (tempel/sisip) di
	// bawah — pemisah dominan berkas asal.
	pem := pemisahDominanYAML(baris)
	var out []barisYAML
	// B-523: posisi baris penanda akhir dokumen "..." di out, atau
	// -1 bila tidak ada. Sesudah penanda, tidak ada lagi isi dokumen:
	// baris-baris diteruskan utuh tanpa dibaca sebagai kunci, dan
	// kunci terkelola yang belum tertulis disisipkan SEBELUM
	// penanda — versi lama menempelkannya di akhir teks, yaitu DI
	// LUAR dokumen, sehingga verifikasi urai gagal ("hasil sunting
	// YAML tidak terurai") atas config satu dokumen yang sah.
	indeksPenanda := -1
	// B-550: baris yang dimulai DI DALAM skalar terkutip multiline
	// adalah isi nilai, bukan struktur — tidak dibaca sebagai
	// kunci maupun penanda. B-560: baris isi skalar blok juga
	// bukan struktur (lihat pelacakSkalarYAML).
	// B-611: isi baris tanpa pemisah dipakai penentuan segmen
	// nilai (panjangSegmenNilaiYAML) — baris lanjutan nilai
	// terkelola yang ditulis ulang/dibuang.
	teks := teksBarisYAML(baris)
	pelacak := pelacakSkalarBaruYAML()
	lewati := 0 // sisa baris segmen nilai terkelola yang dibuang
	for idx, b := range baris {
		line := b.teks
		if lewati > 0 {
			// B-611: baris lanjutan nilai terkelola yang ditulis
			// ulang/dibuang — buang, tetapi pelacak tetap
			// dimajukan supaya keadaan skalar sesudah segmen
			// tetap benar (kutip/blok yang menutup di baris
			// ini tidak boleh menelan struktur sesudahnya).
			// Cabang ini mendahului cabang penanda: baris
			// mirip-penanda DI DALAM nilai terkutip adalah isi
			// string, bukan penanda akhir dokumen.
			pelacak.lintasi(line)
			lewati--
			continue
		}
		if indeksPenanda >= 0 {
			// B-559: penanda kedua+ DINORMALISASI juga — cabang
			// ini dulu meneruskan baris sesudah penanda pertama
			// apa adanya, sehingga bentuk tab/tanpa-spasi
			// tertulis mentah dan ditolak PyYAML. Pelacak tetap
			// dimajukan di sini supaya baris mirip-penanda yang
			// berada DI DALAM skalar (isi string pengguna) tidak
			// ikut ditulis ulang.
			if !pelacak.lintasi(line) && barisPenandaAkhirDokumen(line) {
				out = append(out, barisYAML{teks: normalkanBarisPenanda(line), pem: b.pem})
			} else {
				out = append(out, b)
			}
			continue
		}
		if pelacak.lintasi(line) {
			out = append(out, b)
			continue
		}
		if barisPenandaAkhirDokumen(line) {
			indeksPenanda = len(out)
			// B-544/B-559: penanda ditulis dalam bentuk kanoniknya
			// (tiap kemunculan, bukan hanya pertama).
			out = append(out, barisYAML{teks: normalkanBarisPenanda(line), pem: b.pem})
			continue
		}
		kunci := ""
		if line != "" && line[0] != ' ' && line[0] != '\t' && line[0] != '#' {
			if i := strings.Index(line, ":"); i > 0 {
				// B-373: kunci yang dikutip ("GOOSE_PROVIDER": ...)
				// dinormalkan sebelum dibandingkan — parser YAML
				// membacanya sebagai kunci yang sama, tetapi
				// perbandingan mentah melewatkannya sehingga baris
				// lama tertinggal dan pasangan baru ditambahkan:
				// kunci ganda yang bacaan efektifnya bergantung
				// parser. Baris yang cocok ditulis ulang tanpa
				// kutip (bentuk kanonik keluaran fungsi ini).
				kunci = normalkanKunciYAML(strings.TrimSpace(line[:i]))
			}
		}
		if kunci != "" && dikelola[kunci] {
			// B-611: nilai multiline yang dibuka baris ini
			// (terkutip/polos/blok/aliran) adalah SATU segmen
			// dengan baris pembukanya — baris lanjutannya
			// dibuang bersama baris pembuka yang ditulis ulang
			// (atau duplikatnya), supaya tidak tertinggal
			// sebagai baris yatim yang ditolak verifikasi.
			segmen := panjangSegmenNilaiYAML(teks, idx)
			if tertulis[kunci] {
				lewati = segmen - 1
				continue // duplikat kunci terkelola: buang segmen
			}
			tertulis[kunci] = true
			// Baris pengganti mewarisi pemisah baris lamanya.
			out = append(out, barisYAML{teks: tulisBaris(kunci), pem: b.pem})
			lewati = segmen - 1
			continue
		}
		out = append(out, b)
	}
	var belum []barisYAML
	for _, p := range pairs {
		if !tertulis[p[0]] {
			belum = append(belum, barisBaruYAMLDenganPemisah(tulisBaris(p[0]), pem))
		}
	}
	if indeksPenanda >= 0 && len(belum) > 0 {
		// B-523: sisipkan kunci yang belum tertulis SEBELUM penanda
		// akhir dokumen; penanda tetap baris penutup dokumen.
		sisip := make([]barisYAML, 0, len(out)+len(belum))
		sisip = append(sisip, out[:indeksPenanda]...)
		sisip = append(sisip, belum...)
		sisip = append(sisip, out[indeksPenanda:]...)
		hasil := sambungBarisBerpemisaahYAML(sisip)
		if hasil != "" && !berakhirDenganPemisahGarisYAML(hasil) {
			hasil += pem
		}
		return hasil
	}
	hasil := sambungBarisBerpemisaahYAML(out)
	for _, b := range belum {
		if hasil != "" && !berakhirDenganPemisahGarisYAML(hasil) {
			hasil += pem
		}
		hasil += b.teks + b.pem
	}
	if hasil != "" && !berakhirDenganPemisahGarisYAML(hasil) {
		hasil += pem
	}
	return hasil
}
