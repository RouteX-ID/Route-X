package cliconfig

import (
	"errors"
	"fmt"
	"io"
	"strings"
	"unicode/utf8"

	yaml "go.yaml.in/yaml/v3"
)

// barisBerindentasiYAML melaporkan apakah baris diawali spasi/tab.
func barisBerindentasiYAML(l string) bool {
	return strings.HasPrefix(l, " ") || strings.HasPrefix(l, "\t")
}

// lebarIndentasiYAML menghitung lebar indentasi awal baris dalam
// jumlah karakter spasi/tab.
func lebarIndentasiYAML(l string) int {
	n := 0
	for n < len(l) && (l[n] == ' ' || l[n] == '\t') {
		n++
	}
	return n
}

// kunciSubBarisYAML mengekstrak nama kunci dari baris sub-entri blok
// YAML ("<indentasi>nama: nilai" → "nama"), untuk indentasi berapa
// pun lebarnya. Penentuan apakah baris itu sub-kunci LANGSUNG blok
// (bukan kelanjutan nilai yang menjorok lebih dalam) adalah tugas
// pemanggil (saringIsiBlokHermes, yang membandingkan lebar
// indentasi dengan tingkat bloknya) — B-440: definisi lama di sini
// ("tepat 2 spasi atau 1 tab") membuat sub-kunci sah berindentasi 4
// tidak pernah dikenali sebagai sub-kunci. Baris kosong, komentar,
// item daftar, dan baris tanpa pola kunci mengembalikan "".
//
// Nama yang dikembalikan DINORMALKAN dari kutip luarnya (B-372):
// saringan terkelola di susunBlokModelHermes membandingkan nama ini
// dengan "provider"/"default" — subkunci terkutip lolos saringan
// dan tertinggal SESUDAH blok baru, dan pembaca YAML
// last-key-wins (PyYAML Hermes) membaca nilai LAMA sementara
// Configure melaporkan sukses (kelas sukses-bohong B-277).
func kunciSubBarisYAML(baris string) string {
	if !barisBerindentasiYAML(baris) {
		return ""
	}
	trim := strings.TrimSpace(baris)
	if trim == "" || strings.HasPrefix(trim, "#") || strings.HasPrefix(trim, "-") {
		return ""
	}
	idx := strings.Index(trim, ":")
	if idx <= 0 {
		return ""
	}
	return normalkanKunciYAML(strings.TrimSpace(trim[:idx]))
}

// barisYAML adalah satu baris logis YAML beserta pemisah garis
// yang mengikutinya dalam teks asal (B-588): pemisah disimpan
// agar penulis dapat menulis ulang baris tanpa mengubah akhir
// baris asal — berkas CRLF tetap CRLF, dan pemisah tersembunyi
// (CR, NEL, LS, PS) tetap menjadi pemisah garis yang sah di
// keluaran, bukan ditempel ke isi baris tetangga. Baris baru
// yang ditulis penulis memakai pemisah DOMINAN berkas asal
// (B-635), bukan "\n" baku.
type barisYAML struct {
	teks string // isi baris tanpa pemisah
	pem  string // "\n", "\r\n", "\r", "\u0085", "\u2028", "\u2029", atau "" (baris terakhir tanpa pemisah)
}

// pemisahDominanYAML memilih pemisah garis yang dipakai
// baris-baris BARU yang ditulis penulis (B-635): pemisah yang
// paling sering muncul di berkas asal. Bila berkas kosong
// atau hanya satu baris tanpa pemisah, "\n" baku yang
// dipakai. Seri TIDAK selalu menghasilkan "\n" (B-696):
// calon diperiksa berurutan ("\n", "\r\n", "\r", NEL, LS,
// PS) dengan perbandingan ketat, jadi seri dimenangkan
// calon seri yang paling awal urutannya — seri CRLF lawan
// CR menghasilkan "\r\n" (dikunci TestB696SeriPemisahDominan).
// Pemisah tersembunyi (CR/NEL/LS/PS)
// ikut dihitung — berkas yang seluruhnya ber-LS menempelkan
// baris baru ber-LS. Baris yang DIGANTI di tempat tidak memakai
// fungsi ini: ia mewarisi pemisah asalnya sendiri (B-588),
// jadi pemisah tersembunyi pada SATU baris yang diganti tidak
// menular ke baris baru dan tidak mengubah dominan berkas yang
// pemisah lainnya CRLF.
func pemisahDominanYAML(baris []barisYAML) string {
	hitung := map[string]int{}
	for _, b := range baris {
		if b.pem != "" {
			hitung[b.pem]++
		}
	}
	pem := "\n"
	terbanyak := 0
	for _, calon := range []string{"\n", "\r\n", "\r", "\u0085", "\u2028", "\u2029"} {
		if hitung[calon] > terbanyak {
			terbanyak = hitung[calon]
			pem = calon
		}
	}
	return pem
}

// berakhirDenganPemisahGarisYAML melaporkan apakah teks
// berakhir pada pemisah garis YAML apa pun (B-635): LF, CRLF,
// CR saja, NEL, LS, atau PS. Dipakai penulis saat memastikan
// baris lama sudah tertutup pemisah sebelum baris baru
// ditempel — memeriksa hanya "\n" akan menempelkan pemisah
// kedua sesudah CR/NEL/LS/PS telanjang.
func berakhirDenganPemisahGarisYAML(teks string) bool {
	return strings.HasSuffix(teks, "\n") || strings.HasSuffix(teks, "\r") ||
		strings.HasSuffix(teks, "\u0085") || strings.HasSuffix(teks, "\u2028") || strings.HasSuffix(teks, "\u2029")
}

// barisBaruYAMLDenganPemisah membuat baris YAML baru (ditulis
// penulis) dengan pemisah yang diminta (B-635) — pemanggil
// meneruskan pemisah dominan berkas asal.
func barisBaruYAMLDenganPemisah(teks, pem string) barisYAML {
	return barisYAML{teks: teks, pem: pem}
}

// pecahBarisBerpemisaahYAML memecah teks pada pemisah garis YAML
// (B-571/B-588): LF, CRLF (satu pemisah), CR saja, dan pemisah
// Unicode NEL (U+0085), LINE SEPARATOR (U+2028), PARAGRAPH
// SEPARATOR (U+2029) — semuanya pemisah garis menurut
// spesifikasi YAML dan diperlakukan demikian oleh PyYAML maupun
// yaml.v3. Berbeda dengan strings.Split pada "\n", pemecah ini
// melihat baris YAML sejati: satu "baris-\n" dapat memuat dua
// baris YAML. Pemisah tiap baris disimpan, sehingga gabungan
// ulang dengan sambungBarisBerpemisaahYAML adalah identitas
// byte atas teks asal. Hasilnya meniru strings.Split pada
// "\n": pemisah akhir menghasilkan elemen kosong penutup, dan
// teks tanpa pemisah menghasilkan satu elemen utuh.
func pecahBarisBerpemisaahYAML(teks string) []barisYAML {
	var baris []barisYAML
	awal := 0
	for i := 0; i < len(teks); {
		r, lebar := utf8.DecodeRuneInString(teks[i:])
		var pem string
		switch r {
		case '\r':
			pem = "\r"
			i += lebar
			if i < len(teks) && teks[i] == '\n' {
				pem = "\r\n"
				i++
			}
		case '\n':
			pem = "\n"
			i += lebar
		case '\u0085':
			pem = "\u0085"
			i += lebar
		case '\u2028':
			pem = "\u2028"
			i += lebar
		case '\u2029':
			pem = "\u2029"
			i += lebar
		default:
			i += lebar
			continue
		}
		baris = append(baris, barisYAML{teks: teks[awal : i-len(pem)], pem: pem})
		awal = i
	}
	baris = append(baris, barisYAML{teks: teks[awal:], pem: ""})
	return baris
}

// teksBarisYAML mengambil isi tiap baris (tanpa pemisah) untuk
// pemindai berbasis []string (petaDalamSkalarYAML,
// saringIsiBlokHermes).
func teksBarisYAML(baris []barisYAML) []string {
	teks := make([]string, len(baris))
	for i, b := range baris {
		teks[i] = b.teks
	}
	return teks
}

// sambungBarisBerpemisaahYAML menyatukan baris beserta pemisah
// asalnya, tanpa mengubah apa pun.
func sambungBarisBerpemisaahYAML(baris []barisYAML) string {
	var b strings.Builder
	for _, l := range baris {
		b.WriteString(l.teks)
		b.WriteString(l.pem)
	}
	return b.String()
}

// gabungBarisBerpemisaahYAML menyatukan baris dan memastikan
// newline penutup (B-635: newline penutup itu memakai pemisah
// dominan irisan barisnya, bukan "\n" baku — atas berkas CRLF
// tanpa newline penutup, "\n" baku akan mencampur satu LF ke
// dalam keluaran yang selebihnya CRLF).
func gabungBarisBerpemisaahYAML(baris []barisYAML) string {
	keluaran := sambungBarisBerpemisaahYAML(baris)
	if !berakhirDenganPemisahGarisYAML(keluaran) {
		keluaran += pemisahDominanYAML(baris)
	}
	return keluaran
}

// namaPemisahGarisYAML menamai pemisah garis YAML untuk pesan
// galat (B-588/B-591): CR, NEL (U+0085), LINE SEPARATOR
// (U+2028), PARAGRAPH SEPARATOR (U+2029).
func namaPemisahGarisYAML(pem string) string {
	switch pem {
	case "\r":
		return "CR"
	case "\u0085":
		return "NEL (U+0085)"
	case "\u2028":
		return "LINE SEPARATOR (U+2028)"
	case "\u2029":
		return "PARAGRAPH SEPARATOR (U+2029)"
	default:
		return fmt.Sprintf("%q", pem)
	}
}

// pecahBarisYAML memecah teks pada pemisah garis YAML (B-571):
// LF, CRLF (satu pemisah), CR saja, dan pemisah Unicode NEL
// (U+0085), LINE SEPARATOR (U+2028), PARAGRAPH SEPARATOR
// (U+2029) — semuanya pemisah garis menurut spesifikasi YAML
// dan diperlakukan demikian oleh PyYAML maupun yaml.v3.
// strings.Split pada "\n" saja buta terhadap pemisah-pemisah
// ini: satu "baris-\n" dapat memuat dua baris YAML, sehingga
// pemindai berbasis baris membaca isi sesudah penanda sebagai
// komentar padahal pemuat melihat dokumen tambahan (kelas
// sukses-bohong B-571). Hasilnya meniru strings.Split pada
// "\n": pemisah akhir menghasilkan elemen kosong penutup, dan
// teks tanpa pemisah menghasilkan satu elemen utuh.
// Implementasinya mendelegasikan ke
// pecahBarisBerpemisaahYAML (B-588) dan membuang pemisahnya.
func pecahBarisYAML(teks string) []string {
	return teksBarisYAML(pecahBarisBerpemisaahYAML(teks))
}

// tolakIsiSesudahPenandaHermes menolak config Hermes yang memuat
// isi non-kosong non-komentar SESUDAH penanda akhir dokumen "..."
// (B-543): isi itu berada di luar dokumen yang disusun penyunting
// dan hanya diverifikasi dari dokumen pertamanya, tetapi PyYAML
// safe_load — pemuat Hermes — menolak aliran yang memuat dokumen
// tambahan, jadi Configure yang berhasil di sini adalah
// sukses-bohong. Penjaga jumlahDokumenYAML tidak menutup kelas
// ini: ia diam bila penghitungnya sendiri GALAT atas aliran itu.
// Penolakan di sini bersifat tekstual dan tidak bergantung pada
// parser mana pun: baris sesudah penanda pertama hanya boleh
// kosong, komentar, atau penanda lagi. Baris "---" sesudah
// penanda adalah awal dokumen tambahan dan ikut tertolak (bentuk
// itu biasanya lebih dulu tertangkap tolakYAMLDokumenGanda).
//
// B-559: pengecualian "penanda lagi" di sini SENGAJA tidak
// dibatasi pada penanda kanonik — penanda berbentuk tab atau
// tanpa-spasi sesudah penanda pertama tetap dikecualikan, karena
// penulis (susunBlokModelHermes, perbaruiYAMLTopLevel)
// menormalkan SETIAP kemunculan penanda ke bentuk kanonik saat
// menulis (B-544/B-559). Membatasi pengecualian pada bentuk
// kanonik akan membalik keputusan B-544 (normalisasi, bukan
// penolakan) untuk penanda kedua+; yang dijaga penjaga ini
// adalah ISI, bukan bentuk penandanya.
// B-571: pemecahan memakai pecahBarisYAML, bukan strings.Split
// pada "\n" — CR, NEL, LS, dan PS adalah pemisah garis YAML
// yang menyembunyikan satu baris utuh di dalam satu "baris-\n":
// komentar penanda (pertama maupun kedua) atau komentar biasa
// yang memuat pemisah itu diikuti isi membuat pemuat melihat
// dokumen tambahan sesudah "...", sementara pemindaian "\n"
// membaca semuanya sebagai satu baris komentar/penanda dan
// meloloskan. Normalisasi (memecah pemisah tersembunyi menjadi
// "\n" lalu menulis) TIDAK menyelamatkan masukan ini: isinya
// tetap dokumen kedua sesudah "..." yang ditolak PyYAML —
// penolakan jujur di sini adalah satu-satunya hasil benar.
// B-588: penulis (susunBlokModelHermes, perbaruiYAMLTopLevel)
// kini JUGA memecah pada pemisah garis YAML
// (pecahBarisBerpemisaahYAML) — klaim lama bahwa penulis
// "SENGAJA tetap memakai pemecahan "\n"" GUGUR: alasan lama
// (pemisah "\r" di akhir baris adalah CR berkas CRLF yang
// dipertahankan, B-544) kini dipenuhi pemisah yang disimpan
// per baris, jadi CRLF tetap CRLF tanpa membutakan penulis
// terhadap baris tersembunyi. Penjaga ini tetap lapis pertama
// untuk isi sesudah penanda, dan Goose/Aider tetap gagal jujur
// atas kelas ini lewat verifikasi ketat semua-dokumennya.
func tolakIsiSesudahPenandaHermes(path, konten string) error {
	baris := pecahBarisYAML(konten)
	dalam := petaDalamSkalarYAML(baris)
	indeksPenanda := -1
	for i, l := range baris {
		if !dalam[i] && barisPenandaAkhirDokumen(l) {
			indeksPenanda = i
			break
		}
	}
	if indeksPenanda < 0 {
		return nil
	}
	for _, l := range baris[indeksPenanda+1:] {
		trim := strings.TrimSpace(l)
		if trim == "" || strings.HasPrefix(trim, "#") || barisPenandaAkhirDokumen(l) {
			continue
		}
		return &ValidationError{Message: fmt.Sprintf("berkas %s memuat isi sesudah penanda akhir dokumen '...' (%q); isi itu di luar dokumen yang dibaca Hermes (PyYAML safe_load) — gabungkan menjadi satu dokumen, lalu coba lagi (Configure dibatalkan, tidak ada berkas yang diubah)", path, trim)}
	}
	return nil
}

// tolakTabPemisahYAML menolak masukan YAML yang memuat TAB di
// posisi pemisah yang ditolak PyYAML (B-589): yaml.v3 menerima
// TAB sebagai pemisah di posisi-posisi itu, tetapi pemuat
// tujuan (PyYAML safe_load untuk Aider/Hermes) menolak
// seluruh berkas — Configure yang sukses di sini adalah
// sukses-bohong. Penolakan bersifat tekstual dan memakai baris
// YAML sejati (pecahBarisYAML), dengan pelacak skalar yang sama
// dengan penulis: TAB di dalam skalar terkutip, di dalam
// komentar, dan di tengah isi skalar blok adalah isi yang sah
// dan TIDAK ditolak (terbukti oracle PyYAML); TAB pada baris
// penanda akhir dokumen "..." juga dikecualikan — penulis
// menormalkannya ke bentuk kanonik (B-544/B-559). Pesan menamai
// TAB dan nomor barisnya; alasanPemuat menyebut pemuat
// tujuannya persis — untuk Goose ia menandai bahwa perilaku
// serde_yaml atas posisi ini belum terbukti (lihat B-589),
// bukan mengarang klaim tentangnya.
func tolakTabPemisahYAML(path, konten, alasanPemuat string) error {
	baris := pecahBarisYAML(konten)
	p := pelacakSkalarBaruYAML()
	for i, line := range baris {
		// Keadaan di awal baris, sebelum lintasi memajukannya:
		// dalamKutip/dalamBlok di sini sama dengan nilai kembali
		// lintasi (baris ini isi nilai, bukan struktur).
		dalamKutip := p.kutip != 0
		dalamBlok := false
		if p.kutip == 0 && p.blok >= 0 {
			if strings.TrimSpace(line) == "" || lebarIndentasiYAML(line) > p.blok {
				dalamBlok = true
			}
		}
		if !dalamKutip && !dalamBlok && barisPenandaAkhirDokumen(line) {
			// Baris penanda: TAB di antara "..." dan komentarnya
			// dinormalisasi penulis (B-544/B-559), bukan ditolak.
			p.lintasi(line)
			continue
		}
		if _, ok := pindaiTabBarisYAML(line, p.kutip, dalamBlok); ok {
			teks := strings.TrimSpace(line)
			if r := []rune(teks); len(r) > 100 {
				teks = string(r[:100]) + "…"
			}
			return &ValidationError{Message: fmt.Sprintf("berkas %s baris %d memuat TAB di posisi pemisah (%q); %s — ganti TAB dengan spasi, lalu coba lagi (Configure dibatalkan, tidak ada berkas yang diubah)", path, i+1, teks, alasanPemuat)}
		}
		p.lintasi(line)
	}
	return nil
}

// pindaiTabBarisYAML memindai satu baris YAML dan melaporkan
// TAB pertama yang berada di posisi pemisah (B-589): di luar
// skalar terkutip dan di luar komentar. Mengembalikan posisi
// byte TAB itu, atau ok=false bila tidak ada. kutipAwal adalah
// keadaan skalar terkutip saat baris dimulai (0 di luar);
// dalamBlok berarti baris ini isi skalar blok — TAB hanya
// terlarang pada indentasi awalnya (termasuk baris yang hanya
// berisi TAB); sesudah indentasi, TAB adalah isi yang sah
// (terbukti oracle PyYAML). Aturan pembuka kutip dan awal
// komentar sama dengan pelacakSkalarYAML.lintasi — apostrof di
// tengah kata ("don't") bukan pembuka, '#' hanya memulai
// komentar bila di awal baris atau sesudah spasi/tab.
func pindaiTabBarisYAML(line string, kutipAwal byte, dalamBlok bool) (posisi int, ok bool) {
	if dalamBlok {
		for i := 0; i < len(line); i++ {
			if line[i] == ' ' {
				continue
			}
			if line[i] == '\t' {
				return i, true
			}
			return -1, false
		}
		return -1, false
	}
	kutip := kutipAwal
	for i := 0; i < len(line); i++ {
		c := line[i]
		switch kutip {
		case '"':
			if c == '\\' {
				i++ // lewati karakter yang di-escape
			} else if c == '"' {
				kutip = 0
			}
			continue
		case '\'':
			if c == '\'' {
				if i+1 < len(line) && line[i+1] == '\'' {
					i++ // '' = apos yang di-escape
				} else {
					kutip = 0
				}
			}
			continue
		}
		if c == '#' && (i == 0 || line[i-1] == ' ' || line[i-1] == '\t') {
			return -1, false // sisa baris adalah komentar
		}
		if c == '\t' {
			return i, true
		}
		if c == '"' || c == '\'' {
			if kutipMembukaYAML(line, i) {
				kutip = c
			}
		}
	}
	return -1, false
}

// tolakYAMLDokumenGanda menolak aliran YAML multi-dokumen atas
// nama pemuat tool tujuan (B-497, menggeneralisasi penjaga Hermes
// B-485): penyunting Route-X bekerja pada teks gabungan dan
// verifikasi hanya membaca dokumen pertama, sementara pemuat
// tujuan menolak aliran multi-dokumen atau membaca satu dokumen —
// sukses di sini adalah sukses-bohong kelas B-485 yang sama.
// alasanPemuat menyebut pemuatnya persis (terbukti di badan PR).
func tolakYAMLDokumenGanda(path, konten, alasanPemuat string) error {
	if nDok, errDok := jumlahDokumenYAML(konten); errDok == nil && nDok > 1 {
		return &ValidationError{Message: fmt.Sprintf("berkas %s memuat %d dokumen YAML; %s — gabungkan menjadi satu dokumen, lalu coba lagi (Configure dibatalkan, tidak ada berkas yang diubah)", path, nDok, alasanPemuat)}
	}
	return nil
}

// jumlahDokumenYAML menghitung dokumen dalam satu aliran YAML
// (B-485). Galat urai dikembalikan apa adanya.
func jumlahDokumenYAML(konten string) (int, error) {
	dec := yaml.NewDecoder(strings.NewReader(konten))
	n := 0
	for {
		var doc any
		err := dec.Decode(&doc)
		if errors.Is(err, io.EOF) {
			return n, nil
		}
		if err != nil {
			return 0, err
		}
		n++
	}
}

// nodeYAMLKeAnyToleran mengubah simpul YAML menjadi nilai Go
// dengan semantik parser tujuan Hermes (PyYAML): kunci ganda di
// pemetaan BUKAN galat — kemunculan TERAKHIR yang menang, di
// kedalaman berapa pun (B-483; terbukti dengan PyYAML sungguhan:
// safe_load atas kunci ganda diterima dan membaca nilai terakhir).
func nodeYAMLKeAnyToleran(n *yaml.Node) any {
	switch n.Kind {
	case yaml.MappingNode:
		out := make(map[string]any, len(n.Content)/2)
		for i := 0; i+1 < len(n.Content); i += 2 {
			out[n.Content[i].Value] = nodeYAMLKeAnyToleran(n.Content[i+1])
		}
		return out
	case yaml.SequenceNode:
		out := make([]any, 0, len(n.Content))
		for _, anak := range n.Content {
			out = append(out, nodeYAMLKeAnyToleran(anak))
		}
		return out
	case yaml.AliasNode:
		if n.Alias != nil {
			return nodeYAMLKeAnyToleran(n.Alias)
		}
		return nil
	case yaml.ScalarNode:
		var v any
		if err := n.Decode(&v); err != nil {
			return n.Value
		}
		return v
	}
	return nil
}

// uraiYAMLHermes memeriksa dokumen YAML untuk verifikasi Hermes
// dengan toleransi parser tujuannya (B-483): kunci tingkat-atas
// ganda DI LUAR blok `model:` ditoleransi last-wins (PyYAML
// menerimanya), sedangkan ISI blok `model:` sendiri tetap diurai
// KETAT — duplikat di dalam blok terkelola tetap galat, karena di
// sanalah nilai yang diverifikasi hidup.
func uraiYAMLHermes(konten string) (map[string]any, error) {
	dec := yaml.NewDecoder(strings.NewReader(konten))
	var akar yaml.Node
	if err := dec.Decode(&akar); err != nil {
		return nil, err
	}
	// B-571: ekor sesudah dokumen pertama diperiksa ketat —
	// dokumen tambahan ATAU galat urai di ekor adalah galat.
	// PyYAML safe_load (pemuat Hermes) menolak aliran apa pun
	// yang memuat isi sesudah "..." yang bukan komentar, baris
	// kosong, atau penanda lagi, sementara verifikasi lama hanya
	// mengurai dokumen pertama — isi sesudah "..." yang
	// menyembunyikan pemisah garis (CR/LS/NEL/PS) lolos sebagai
	// sukses-bohong. Toleransi B-483 TIDAK berubah: ia hanya
	// berlaku DI DALAM dokumen pertama (kunci ganda di luar blok
	// model); ekor apa pun memang ditolak pemuat tujuan.
	// Penanda "..." berulang, komentar, dan baris kosong di
	// ekor TIDAK menghasilkan dokumen — Decode mengembalikan
	// EOF atasnya (terbukti atas ketiganya + CRLF), jadi tidak
	// ada penolakan palsu atas ekor yang sah.
	for {
		var sisa yaml.Node
		err := dec.Decode(&sisa)
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("isi sesudah dokumen pertama tidak terurai: %w", err)
		}
		return nil, errors.New("dokumen YAML tambahan sesudah dokumen pertama")
	}
	if akar.Kind == 0 || len(akar.Content) == 0 {
		return nil, nil
	}
	dok := akar.Content[0]
	if dok.Kind != yaml.MappingNode {
		return nil, nil
	}
	out := make(map[string]any, len(dok.Content)/2)
	for i := 0; i+1 < len(dok.Content); i += 2 {
		kunciNode := dok.Content[i]
		nilaiNode := dok.Content[i+1]
		if normalkanKunciYAML(kunciNode.Value) == "model" && nilaiNode.Kind == yaml.MappingNode {
			var blok map[string]any
			if err := nilaiNode.Decode(&blok); err != nil {
				return nil, err
			}
			out["model"] = blok
			continue
		}
		out[kunciNode.Value] = nodeYAMLKeAnyToleran(nilaiNode)
	}
	return out, nil
}
