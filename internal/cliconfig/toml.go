package cliconfig

import (
	"strconv"
	"strings"
)

// tomlKutip mengutip nilai sebagai string dasar TOML.
func tomlKutip(v string) string {
	return strconv.Quote(v)
}

// pemindaiMultilineTOML melacak keadaan string multiline TOML
// ("""…""" dasar dan ”'…”' literal) lintas baris (B-439).
// Penyunting TOML di berkas ini bekerja per baris; tanpa kesadaran
// ini, baris ISI string multiline yang mirip kunci/header
// diperlakukan sebagai kode sungguhan: isi teks pengguna ditulis
// ulang, kunci asli dibuang sebagai "duplikat", dan batas preamble
// /seksi terpotong di tengah string — sementara Configure tetap
// melaporkan sukses. Pemindai ini hanya menjawab satu pertanyaan
// per baris: apakah baris itu DIMULAI di dalam string multiline.
type pemindaiMultilineTOML struct {
	// multi adalah karakter pembatas string multiline yang sedang
	// terbuka ('"' atau '\''), 0 bila di luar string multiline.
	multi byte
	// kurung adalah kedalaman kurung siku [...] yang sedang
	// terbuka di luar string/komentar (B-479): nilai array boleh
	// membentang banyak baris dan isinya boleh diawali karakter
	// kurung — tanpa pelacakan ini, baris isi array dibaca sebagai
	// header seksi dan awal array kunci terkelola diganti baris
	// tunggal sementara sisa arraynya yatim.
	kurung int
	// kurawal adalah kedalaman kurung kurawal {...} tabel inline
	// yang sedang terbuka di luar string/komentar (B-505): tabel
	// inline juga boleh membentang banyak baris (sah bagi parser
	// TOML produk sendiri), dan baris isinya berbentuk
	// `kunci = nilai` — tanpa pelacakan ini baris isi dibaca
	// sebagai kunci tingkat-atas/seksi sungguhan: penyunting
	// mengganti "model" DI DALAM tabel dan membuang model
	// tingkat-atas asli sebagai duplikat.
	kurawal int
}

// diDalamStruktur melaporkan apakah posisi kini berada di dalam
// nilai yang membentang lintas baris: string multiline, array
// yang belum tertutup, ATAU tabel inline yang belum tertutup.
// Baris yang dimulai dalam keadaan ini adalah kelanjutan nilai,
// bukan kode.
func (p *pemindaiMultilineTOML) diDalamStruktur() bool {
	return p.multi != 0 || p.kurung > 0 || p.kurawal > 0
}

// pindaiBaris memindai satu baris dan memajukan keadaan multiline
// ke akhir baris itu. String satu baris dan komentar ditangani
// supaya pembatas di dalamnya tidak membuka string multiline
// palsu.
func (p *pemindaiMultilineTOML) pindaiBaris(l string) {
	i := 0
	for i < len(l) {
		if p.multi != 0 {
			// Di dalam string multiline hanya pembatas tutup yang
			// bermakna. Pada string dasar, \" adalah escape dan
			// bukan bagian dari pembatas.
			if p.multi == '"' && l[i] == '\\' {
				i += 2
				continue
			}
			if l[i] == p.multi && i+2 < len(l) && l[i+1] == p.multi && l[i+2] == p.multi {
				p.multi = 0
				i += 3
				continue
			}
			i++
			continue
		}
		switch c := l[i]; c {
		case '#':
			return // komentar: sisa baris bukan kode
		case '[':
			p.kurung++
			i++
		case ']':
			if p.kurung > 0 {
				p.kurung--
			}
			i++
		case '{':
			p.kurawal++
			i++
		case '}':
			if p.kurawal > 0 {
				p.kurawal--
			}
			i++
		case '"', '\'':
			if i+2 < len(l) && l[i+1] == c && l[i+2] == c {
				p.multi = c
				i += 3
				continue
			}
			// String satu baris: lompat ke penutupnya pada baris
			// ini juga supaya isinya tidak ditafsirkan sebagai kode.
			i++
			for i < len(l) {
				if c == '"' && l[i] == '\\' {
					i += 2
					continue
				}
				if l[i] == c {
					i++
					break
				}
				i++
			}
		default:
			i++
		}
	}
}

// petaBarisStrukturTOML mengembalikan, untuk tiap baris, apakah
// baris itu dimulai di dalam NILAI lintas-baris (string multiline,
// array belum tertutup, atau tabel inline belum tertutup) —
// B-479+B-505. Penentu batas preamble dan
// seksi memakai peta ini: hanya baris yang dimulai di luar
// struktur apa pun yang boleh dinilai sebagai header seksi.
func petaBarisStrukturTOML(baris []string) []bool {
	p := &pemindaiMultilineTOML{}
	diDalam := make([]bool, len(baris))
	for i, l := range baris {
		diDalam[i] = p.diDalamStruktur()
		p.pindaiBaris(l)
	}
	return diDalam
}

// pecahBarisTOML memecah dokumen TOML menjadi baris logis
// (B-681). strings.Split atas "\n" saja — cara lama kedua penulis
// — buta terhadap CR telanjang: pada berkas CR-murni seluruh
// dokumen adalah SATU "baris", sehingga kunci pertama yang
// terkelola membuat terapkanPasanganTOML membuang semua kunci
// lain pada segmen yang sama sebagai "sisa nilai", dan Configure
// melaporkan sukses atas kehilangan data pengguna. Fungsi ini
// juga memecah pada CR telanjang yang berada DI LUAR struktur
// nilai (string satu baris/multiline, array, tabel inline) — CR
// di dalam nilai adalah isi dan tidak pernah menjadi batas.
// Komentar berakhir juga di CR telanjang, sama seperti di LF:
// teks sesudahnya adalah baris logis tersendiri yang dinilai
// sendiri. Setiap potongan yang diakhiri CR membawa '\r' di
// ekornya — konvensi yang sama dengan baris CRLF hasil
// Split("\n") — sehingga seluruh penulis hilir (pemindai
// multiline, ekorBarisBaruTOML, Join "\n") bekerja tanpa
// perubahan: kunci yang dulu tertelan kini baris tersendiri yang
// dipertahankan apa adanya.
func pecahBarisTOML(existing string) []string {
	fisik := strings.Split(existing, "\n")
	pindai := &pemindaiMultilineTOML{}
	logis := make([]string, 0, len(fisik))
	for _, l := range fisik {
		for _, pot := range pecahSatuBarisCRTOML(l, *pindai) {
			logis = append(logis, pot)
			pindai.pindaiBaris(pot)
		}
	}
	return logis
}

// pecahSatuBarisCRTOML memecah satu baris fisik pada CR telanjang
// yang berada di luar struktur nilai; awal adalah keadaan
// struktur (multiline/kurung/kurawal) di awal baris itu. CR
// sebagai karakter terakhir baris fisik adalah ekor CRLF, bukan
// pemisah di tengah. Pelacakan string satu baris dan komentar
// bersifat lokal per baris fisik, meniru pemindaiMultilineTOML.
func pecahSatuBarisCRTOML(l string, awal pemindaiMultilineTOML) []string {
	multi, kurung, kurawal := awal.multi, awal.kurung, awal.kurawal
	var kutipSatu byte
	komentar := false
	var potong []int
	i := 0
	for i < len(l) {
		c := l[i]
		if multi != 0 {
			if multi == '"' && c == '\\' {
				i += 2
				continue
			}
			if c == multi && i+2 < len(l) && l[i+1] == multi && l[i+2] == multi {
				multi = 0
				i += 3
				continue
			}
			i++
			continue
		}
		if komentar {
			if c == '\r' && i < len(l)-1 {
				potong = append(potong, i)
				komentar = false
			}
			i++
			continue
		}
		if kutipSatu != 0 {
			if kutipSatu == '"' && c == '\\' {
				i += 2
				continue
			}
			if c == kutipSatu {
				kutipSatu = 0
			}
			i++
			continue
		}
		switch c {
		case '#':
			komentar = true
			i++
		case '[':
			kurung++
			i++
		case ']':
			if kurung > 0 {
				kurung--
			}
			i++
		case '{':
			kurawal++
			i++
		case '}':
			if kurawal > 0 {
				kurawal--
			}
			i++
		case '"', '\'':
			if i+2 < len(l) && l[i+1] == c && l[i+2] == c {
				multi = c
				i += 3
				continue
			}
			kutipSatu = c
			i++
		case '\r':
			if kurung == 0 && kurawal == 0 && i < len(l)-1 {
				potong = append(potong, i)
			}
			i++
		default:
			i++
		}
	}
	if len(potong) == 0 {
		return []string{l}
	}
	hasil := make([]string, 0, len(potong)+1)
	mulai := 0
	for _, p := range potong {
		hasil = append(hasil, l[mulai:p]+"\r")
		mulai = p + 1
	}
	return append(hasil, l[mulai:])
}

// ekorBarisBaruTOML adalah sisa akhiran yang ditulis baris BARU
// penulis TOML (B-649): berkas dipecah pada "\n" sehingga baris
// CRLF membawa '\r' di ekornya — baris yang DIGANTI mewarisi
// '\r' dari baris asalnya sendiri, dan baris yang DITEMPEL
// mewarisi pemisah dominan potongan baris yang diterima
// (CRLF bila baris ber-'\r' lebih banyak; seri/kosong → LF).
// Tanpa ini penulis TOML menghasilkan campuran CRLF/LF: baris
// pengganti dan tempel kehilangan '\r'-nya (kelas B-635 di
// permukaan TOML).
func ekorBarisBaruTOML(baris []string) string {
	var crlf, lf int
	for i, l := range baris {
		if i == len(baris)-1 && l == "" {
			continue // elemen kosong penutup dari pemisah akhir
		}
		if strings.HasSuffix(l, "\r") {
			crlf++
		} else {
			lf++
		}
	}
	if crlf > lf {
		return "\r"
	}
	return ""
}

// terapkanPasanganTOML mengganti baris pasangan kelolaan di dalam
// daftar baris (preamble atau isi seksi), mempertahankan baris lain,
// dan menambahkan pasangan yang belum ada di akhir daftar.
func terapkanPasanganTOML(baris []string, pairs [][2]string) []string {
	ekorTempel := ekorBarisBaruTOML(baris)
	nilai := make(map[string]string, len(pairs))
	for _, p := range pairs {
		nilai[p[0]] = p[1]
	}
	tertulis := map[string]bool{}
	hasil := make([]string, 0, len(baris)+len(pairs))
	pindai := &pemindaiMultilineTOML{}
	for i := 0; i < len(baris); i++ {
		l := baris[i]
		// B-439+B-479: baris isi string multiline ATAU array
		// lintas-baris adalah TEKS/nilai pengguna, bukan kode —
		// dipertahankan apa adanya dan tidak pernah dinilai
		// sebagai kunci/header, berapa pun miripnya.
		if pindai.diDalamStruktur() {
			hasil = append(hasil, l)
			pindai.pindaiBaris(l)
			continue
		}
		kunci := ""
		if eq := strings.Index(l, "="); eq > 0 {
			// B-343: sisi-kiri dinormalkan sebelum dibandingkan —
			// kunci terkutip (`"model" = …`, `'model' = …`) adalah
			// bentuk sah TOML yang menamai kunci yang sama, tetapi
			// perbandingan mentah tidak pernah mencocokkannya:
			// baris lama tertinggal DAN pasangan kelolaan
			// ditambahkan di akhir (kunci ganda, TOML tak sah).
			// Normalisasinya memakai logika segmen yang sama
			// seperti nama seksi (B-309); penggantinya di bawah
			// ditulis dengan kunci polos kanonis ini.
			if nama := normalisasiNamaSeksiTOML(strings.TrimSpace(l[:eq])); nama != "" {
				if _, ok := nilai[nama]; ok {
					kunci = nama
				}
			}
		}
		if kunci == "" {
			hasil = append(hasil, l)
			pindai.pindaiBaris(l)
			continue
		}
		// Kunci terkelola ditemukan. Penetapannya bisa membentang
		// beberapa baris bila nilainya string multiline atau array
		// (B-479): seluruh rentang itu diganti SATU baris kanonik
		// (atau dibuang sebagai duplikat) — mengganti baris
		// pertamanya saja akan meninggalkan sisa nilai yatim yang
		// merusak dokumen.
		sesudah := *pindai
		akhir := i
		sesudah.pindaiBaris(l)
		for sesudah.diDalamStruktur() && akhir+1 < len(baris) {
			akhir++
			sesudah.pindaiBaris(baris[akhir])
		}
		if !tertulis[kunci] {
			tertulis[kunci] = true
			// B-649: baris pengganti mewarisi '\r' baris asalnya.
			ekor := ""
			if strings.HasSuffix(l, "\r") {
				ekor = "\r"
			}
			hasil = append(hasil, kunci+" = "+tomlKutip(nilai[kunci])+ekor)
		}
		*pindai = sesudah
		i = akhir
	}
	tambahan := make([]string, 0, len(pairs))
	for _, p := range pairs {
		if !tertulis[p[0]] {
			tambahan = append(tambahan, p[0]+" = "+tomlKutip(p[1])+ekorTempel)
		}
	}
	if len(tambahan) > 0 && len(hasil) > 0 && hasil[len(hasil)-1] == "" &&
		len(baris) > 0 && baris[len(baris)-1] == "" {
		// Elemen "" terakhir adalah artefak pemisah akhir berkas
		// (hasil strings.Split atas teks berakhiran pemisah),
		// bukan baris isi: tempelan disisipkan SEBELUMnya. Dulu
		// tempelan jatuh sesudahnya dan melahirkan baris kosong
		// semu — yang pada berkas CRLF pemisahnya menjadi LF
		// telanjang dari strings.Join (B-649).
		baru := make([]string, 0, len(hasil)+len(tambahan))
		baru = append(baru, hasil[:len(hasil)-1]...)
		baru = append(baru, tambahan...)
		baru = append(baru, "")
		return baru
	}
	return append(hasil, tambahan...)
}

// perbaruiPreambleTOML memperbarui kunci tingkat-atas (sebelum seksi
// pertama) dokumen TOML — tempat kunci root seperti model_provider
// dan model milik Codex sah berada (kunci root SESUDAH seksi bukan
// lagi tingkat-atas dalam TOML).
func perbaruiPreambleTOML(existing string, pairs [][2]string) string {
	// B-310: BOM di awal dokumen dibuang lebih dulu. TrimSpace tidak
	// membuang BOM, jadi tanpa langkah ini kunci pertama ber-BOM
	// tidak pernah cocok dengan nama polosnya (duplikat) dan header
	// seksi pertama tidak terdeteksi sebagai awal seksi (kunci root
	// baru jatuh ke dalam seksi).
	existing = strings.TrimPrefix(existing, "\ufeff")
	baris := pecahBarisTOML(existing)
	// B-439+B-479: baris pembuka-[ di dalam string multiline atau
	// array adalah isi nilai, bukan awal seksi — batas preamble
	// hanya dihitung dari baris yang berada di luar struktur.
	diDalam := petaBarisStrukturTOML(baris)
	idx := len(baris)
	for i, l := range baris {
		if diDalam[i] {
			continue
		}
		if strings.HasPrefix(strings.TrimSpace(l), "[") {
			idx = i
			break
		}
	}
	hasil := append(terapkanPasanganTOML(baris[:idx], pairs), baris[idx:]...)
	keluaran := strings.Join(hasil, "\n")
	if !strings.HasSuffix(keluaran, "\n") {
		keluaran += "\n"
	}
	return keluaran
}

// namaSeksiTOML mengekstrak nama seksi dari sebuah baris header TOML
// secara TOLERAN (B-277): spasi di dalam kurung (`[ model.routex ]`),
// komentar ekor sesudah kurung tutup (`[model.routex] # catatan`), dan
// BOM di awal berkas diterima — semuanya bentuk sah yang ditulis
// editor. Pengenalan exact-match lama membuat penulis menambahkan
// seksi KEDUA bernama sama (TOML tak sah) alih-alih memperbarui yang
// ada. Mengembalikan "" bila baris bukan header seksi bernama.
// Header tabel-berganda `[[...]]` sengaja tidak dikenali sebagai
// seksi biasa.
func namaSeksiTOML(baris string) string {
	l := strings.TrimSpace(strings.TrimPrefix(baris, "\ufeff"))
	if !strings.HasPrefix(l, "[") || strings.HasPrefix(l, "[[") {
		return ""
	}
	// Kurung tutup dicari dengan menghormati segmen terkutip: `]`
	// di dalam string TOML bukan penutup header.
	tutup := -1
	var kutip byte
	escape := false
	for i := 1; i < len(l); i++ {
		c := l[i]
		if kutip == '"' && escape {
			escape = false
			continue
		}
		if kutip == '"' && c == '\\' {
			escape = true
			continue
		}
		if kutip != 0 {
			if c == kutip {
				kutip = 0
			}
			continue
		}
		if c == '"' || c == '\'' {
			kutip = c
			continue
		}
		if c == ']' {
			tutup = i
			break
		}
	}
	if tutup < 0 {
		return ""
	}
	sisa := strings.TrimSpace(l[tutup+1:])
	if sisa != "" && !strings.HasPrefix(sisa, "#") {
		return ""
	}
	return normalisasiNamaSeksiTOML(l[1:tutup])
}

// normalisasiNamaSeksiTOML mengubah nama seksi TOML menjadi bentuk
// titik polos yang dibandingkan penulis (B-309): setiap segmen kunci
// bertitik boleh ditulis polos, sebagai string dasar ("…"), atau
// sebagai string literal ('…') — ketiganya menamai tabel yang sama.
// Titik di dalam segmen terkutip BUKAN pemisah segmen.
func normalisasiNamaSeksiTOML(nama string) string {
	var segmen []string
	var b strings.Builder
	var kutip byte
	escape := false
	flush := func() {
		seg := strings.TrimSpace(b.String())
		if len(seg) >= 2 {
			if seg[0] == '"' && seg[len(seg)-1] == '"' {
				if uq, err := strconv.Unquote(seg); err == nil {
					seg = uq
				} else {
					seg = seg[1 : len(seg)-1]
				}
			} else if seg[0] == '\'' && seg[len(seg)-1] == '\'' {
				seg = seg[1 : len(seg)-1]
			}
		}
		segmen = append(segmen, seg)
		b.Reset()
	}
	for i := 0; i < len(nama); i++ {
		c := nama[i]
		if kutip == '"' && escape {
			b.WriteByte(c)
			escape = false
			continue
		}
		if kutip == '"' && c == '\\' {
			b.WriteByte(c)
			escape = true
			continue
		}
		if kutip != 0 {
			b.WriteByte(c)
			if c == kutip {
				kutip = 0
			}
			continue
		}
		if c == '"' || c == '\'' {
			kutip = c
			b.WriteByte(c)
			continue
		}
		if c == '.' {
			flush()
			continue
		}
		b.WriteByte(c)
	}
	flush()
	return strings.Join(segmen, ".")
}

// rentangSeksiTOML mencari rentang isi seksi [nama] (indeks baris isi
// awal dan akhir eksklusif) di dokumen yang sudah dipecah per baris.
// ok=false bila seksi tidak ada.
func rentangSeksiTOML(baris []string, nama string) (awal, akhir int, ok bool) {
	// B-439+B-479: header di dalam string multiline atau array
	// adalah isi nilai — ia tidak membuka seksi dan tidak menutup
	// seksi yang sedang berjalan.
	diDalam := petaBarisStrukturTOML(baris)
	for i, l := range baris {
		if diDalam[i] || namaSeksiTOML(l) != nama {
			continue
		}
		akhir = len(baris)
		for j := i + 1; j < len(baris); j++ {
			if diDalam[j] {
				continue
			}
			if strings.HasPrefix(strings.TrimSpace(strings.TrimPrefix(baris[j], "\ufeff")), "[") {
				akhir = j
				break
			}
		}
		return i + 1, akhir, true
	}
	return 0, 0, false
}

// perbaruiDottedSeksiTOML menangani tabel terkelola yang ditulis
// pengguna dalam bentuk DOTTED-KEY di preamble (B-703):
// `model_providers.routex.base_url = "…"` menamai tabel yang sama
// dengan header `[model_providers.routex]`, tetapi penulis
// berbasis header tidak melihatnya — header baru yang ditempel
// kemudian ditolak parser ("already exists as defined by a
// dotted key") dan Configure mustahil atas config yang sah.
// Bila preamble memuat penetapan bertitik untuk tabel ini,
// pasangan terkelola ditulis/diperbarui dalam bentuk dotted yang
// sama (lewat terapkanPasanganTOML atas pasangan bernama jalur
// penuh) dan TIDAK ada header yang ditambahkan; penetapan
// bertitik tak-terkelola untuk tabel yang sama tidak disentuh.
// Mengembalikan nil bila preamble tidak memuat penetapan
// bertitik untuk tabel ini (pemanggil menempuh jalur header).
func perbaruiDottedSeksiTOML(baris []string, seksi string, pairs [][2]string) []string {
	// Batas preamble: baris header pertama di luar struktur
	// nilai lintas-baris (pola perbaruiPreambleTOML) — penetapan
	// bertitik sesudah header adalah milik konteks header itu,
	// bukan jalur akar.
	diDalam := petaBarisStrukturTOML(baris)
	idx := len(baris)
	for i, l := range baris {
		if diDalam[i] {
			continue
		}
		if strings.HasPrefix(strings.TrimSpace(l), "[") {
			idx = i
			break
		}
	}
	awalan := seksi + "."
	ada := false
	for i := 0; i < idx; i++ {
		if diDalam[i] {
			continue
		}
		eq := strings.Index(baris[i], "=")
		if eq <= 0 {
			continue
		}
		if nama := normalisasiNamaSeksiTOML(strings.TrimSpace(baris[i][:eq])); strings.HasPrefix(nama, awalan) {
			ada = true
			break
		}
	}
	if !ada {
		return nil
	}
	penuh := make([][2]string, len(pairs))
	for i, p := range pairs {
		penuh[i] = [2]string{awalan + p[0], p[1]}
	}
	return append(terapkanPasanganTOML(baris[:idx], penuh), baris[idx:]...)
}

// perbaruiDottedRelatifSeksiTOML menangani tabel terkelola yang
// ditulis pengguna dalam bentuk DOTTED-KEY RELATIF di bawah
// header tabel induknya (B-733): sesudah header
// `[model_providers]`, penetapan `routex.base_url = "…"` menamai
// tabel `model_providers.routex` sama persis seperti bentuk
// preamble B-703, tetapi konteksnya adalah rentang header induk
// itu — penulis berbasis header tidak melihatnya, dan header
// `[model_providers.routex]` yang ditempel kemudian ditolak
// parser ("table routex already exists as defined by a dotted
// key") sehingga Configure mustahil atas config yang sah.
// Bila salah satu header INDUK seksi (awalan terpanjang lebih
// dulu) memuat penetapan bertitik dengan sisa jalur seksi ini,
// pasangan terkelola ditulis/diperbarui dalam bentuk dotted
// relatif yang sama di dalam rentang header itu dan TIDAK ada
// header yang ditambahkan; penetapan bertitik tak-terkelola
// untuk tabel yang sama tidak disentuh. Mengembalikan nil bila
// tak ada header induk yang memuat bentuk itu (pemanggil
// menempuh jalur header).
func perbaruiDottedRelatifSeksiTOML(baris []string, seksi string, pairs [][2]string) []string {
	segmen := strings.Split(seksi, ".")
	// B-439+B-479: penetapan di dalam string multiline atau
	// array lintas-baris adalah isi nilai, bukan kode.
	diDalam := petaBarisStrukturTOML(baris)
	for potong := len(segmen) - 1; potong >= 1; potong-- {
		induk := strings.Join(segmen[:potong], ".")
		relatif := strings.Join(segmen[potong:], ".") + "."
		awal, akhir, ok := rentangSeksiTOML(baris, induk)
		if !ok {
			continue
		}
		ada := false
		for i := awal; i < akhir; i++ {
			if diDalam[i] {
				continue
			}
			eq := strings.Index(baris[i], "=")
			if eq <= 0 {
				continue
			}
			if nama := normalisasiNamaSeksiTOML(strings.TrimSpace(baris[i][:eq])); strings.HasPrefix(nama, relatif) {
				ada = true
				break
			}
		}
		if !ada {
			continue
		}
		penuh := make([][2]string, len(pairs))
		for i, p := range pairs {
			penuh[i] = [2]string{relatif + p[0], p[1]}
		}
		isi := terapkanPasanganTOML(baris[awal:akhir], penuh)
		hasil := make([]string, 0, len(baris)+len(pairs))
		hasil = append(hasil, baris[:awal]...)
		hasil = append(hasil, isi...)
		hasil = append(hasil, baris[akhir:]...)
		return hasil
	}
	return nil
}

// perbaruiKunciSeksiTOML memperbarui kunci di dalam seksi TOML yang
// sudah ada tanpa membuang kunci lain di seksi itu; seksi dibuat di
// akhir dokumen bila belum ada.
func perbaruiKunciSeksiTOML(existing, seksi string, pairs [][2]string) string {
	// B-480: BOM dibuang di sini juga, bukan hanya di jalur
	// preamble (B-310) — Grok memanggil fungsi ini langsung atas
	// berkas mentah, jadi BOM dulu BERTAHAN di keluaran dan
	// verifikasi hasil akhir (go-toml) menolaknya: Configure Grok
	// gagal untuk berkas ber-BOM yang oleh jalur Codex (yang
	// melewati preamble) diterima.
	existing = strings.TrimPrefix(existing, "\ufeff")
	baris := pecahBarisTOML(existing)
	awal, akhir, ok := rentangSeksiTOML(baris, seksi)
	if !ok {
		// B-703: tabel mungkin ditulis dotted-key di preamble —
		// tangani dalam bentuk itu; menempel header di atasnya
		// menghasilkan TOML yang ditolak parsernya sendiri.
		if hasil := perbaruiDottedSeksiTOML(baris, seksi, pairs); hasil != nil {
			keluaran := strings.Join(hasil, "\n")
			if !strings.HasSuffix(keluaran, "\n") {
				keluaran += "\n"
			}
			return keluaran
		}
		// B-733: tabel mungkin ditulis dotted-key RELATIF di
		// bawah header induknya — tangani dalam bentuk itu juga;
		// menempel header di atasnya sama-sama menghasilkan TOML
		// yang ditolak parser.
		if hasil := perbaruiDottedRelatifSeksiTOML(baris, seksi, pairs); hasil != nil {
			keluaran := strings.Join(hasil, "\n")
			if !strings.HasSuffix(keluaran, "\n") {
				keluaran += "\n"
			}
			return keluaran
		}
		// B-649: blok seksi baru yang ditempel memakai pemisah
		// dominan berkas asal (CRLF bila CRLF lebih banyak dari
		// LF telanjang), bukan "\n" selalu.
		pem := "\n"
		if n := strings.Count(existing, "\r\n"); n > strings.Count(existing, "\n")-n {
			pem = "\r\n"
		}
		keluaran := existing
		if keluaran != "" && !strings.HasSuffix(keluaran, "\n") {
			keluaran += pem
		}
		var b strings.Builder
		b.WriteString(keluaran)
		if keluaran != "" {
			b.WriteString(pem)
		}
		b.WriteString("[" + seksi + "]" + pem)
		for _, p := range pairs {
			b.WriteString(p[0] + " = " + tomlKutip(p[1]) + pem)
		}
		return b.String()
	}
	isi := terapkanPasanganTOML(baris[awal:akhir], pairs)
	hasil := make([]string, 0, len(baris)+len(pairs))
	hasil = append(hasil, baris[:awal]...)
	hasil = append(hasil, isi...)
	hasil = append(hasil, baris[akhir:]...)
	keluaran := strings.Join(hasil, "\n")
	if !strings.HasSuffix(keluaran, "\n") {
		keluaran += "\n"
	}
	return keluaran
}
