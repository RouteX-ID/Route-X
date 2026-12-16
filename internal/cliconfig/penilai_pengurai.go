package cliconfig

import (
	"regexp"
	"strings"
)

// jenisPeristiwaShell adalah satu peristiwa berurutan di
// dalam sebuah daftar perintah yang sudah tersaring
// keterjangkauan statis parser (Fase 42, B-781): pemuat
// harfiah, panggilan bernama, "exit", atau "return".
// Resolusi urutan memutar peristiwa-peristiwa ini.
type jenisPeristiwaShell int

const (
	peristiwaMuat jenisPeristiwaShell = iota
	peristiwaPanggil
	peristiwaExit
	peristiwaReturn
)

type peristiwaShell struct {
	jenis jenisPeristiwaShell
	nama  string // untuk peristiwaPanggil
	pos   int    // indeks token kata pertama perintahnya
}

// definisiFungsiShell adalah satu VERSI definisi fungsi
// (Fase 42, B-781): nama, posisi token definisinya, daftar
// pemilik tempat pernyataan definisi tertulis (0 = daftar
// tingkat atas termasuk klausa-klausanya; selain itu id
// daftar badan fungsi pemilik definisi bersarang), id
// daftar badannya sendiri, dan peristiwa berurutan
// badannya. Definisi ulang menghasilkan versi baru; versi
// yang berlaku bagi sebuah panggilan adalah versi
// terakhir yang sudah dieksekusi pada titik eksekusinya.
type definisiFungsiShell struct {
	nama      string
	pos       int
	pemilik   int
	idBadan   int
	peristiwa []peristiwaShell
}

type penguraiShell struct {
	toks          []tokenShell
	pos           int
	versi         []definisiFungsiShell
	idBerikut     int // id daftar berikutnya untuk badan fungsi (mulai 1)
	kedalamanEval int // kedalaman rekursi "eval" harfiah (B-764)
}

// skripMemuatKeyEnv menilai SELURUH isi skrip: apakah ada
// perintah titik/source yang benar-benar memuat key.env
// kanonis ke shell yang menjalankan skrip (langsung, atau
// lewat fungsi yang dipanggil).
func skripMemuatKeyEnv(konten string) bool {
	return skripMemuatKeyEnvDalam(konten, 0)
}

func skripMemuatKeyEnvDalam(konten string, kedalamanEval int) bool {
	p := &penguraiShell{toks: tokenisasiShell(konten), kedalamanEval: kedalamanEval, idBerikut: 1}
	tandaiElemenPipeline(p.toks)
	// Putaran peristiwa daftar tingkat atas, berurutan:
	// pemuat harfiah memutuskan; penghenti menghentikan
	// sisa daftar; panggilan diselesaikan sadar urutan —
	// memuat memutuskan, berhenti menghentikan putaran.
	for _, ev := range p.urai(false, 0) {
		switch ev.jenis {
		case peristiwaMuat:
			return true
		case peristiwaExit, peristiwaReturn:
			return false
		case peristiwaPanggil:
			muat, berhenti := p.nilaiPanggilan(ev.nama, ev.pos)
			if muat {
				return true
			}
			if berhenti {
				return false
			}
		}
	}
	return false
}

// bingkaiShell adalah satu bingkai eksekusi badan fungsi
// pada resolusi: definisi bersarang milik badan ini
// berlaku untuk panggilan di dalam badan pada posisi
// sesudah ambang (posisi panggilan di dalam badan itu).
type bingkaiShell struct {
	idBadan int
	ambang  int
}

// pilihVersiFungsi memilih versi definisi nama yang
// berlaku pada satu titik eksekusi (Fase 42, B-781):
// kandidat adalah definisi pada daftar tingkat atas
// (pemilik 0) yang posisinya mendahului asal — titik
// panggilan yang mengeksekusi daftar pemilik badan kini —
// ditambah definisi bersarang pada badan-badan bingkai
// aktif yang posisinya mendahului ambang bingkainya.
// Versi berposisi terbesarlah yang berlaku (definisi
// ulang menimpa). Nil berarti nama belum terdefinisi pada
// titik itu.
func (p *penguraiShell) pilihVersiFungsi(nama string, asal int, bingkai []bingkaiShell) *definisiFungsiShell {
	var terpilih *definisiFungsiShell
	for i := range p.versi {
		d := &p.versi[i]
		if d.nama != nama {
			continue
		}
		berlaku := d.pemilik == 0 && d.pos < asal
		if !berlaku {
			for _, b := range bingkai {
				if d.pemilik == b.idBadan && d.pos < b.ambang {
					berlaku = true
					break
				}
			}
		}
		if berlaku && (terpilih == nil || d.pos >= terpilih.pos) {
			terpilih = d
		}
	}
	return terpilih
}

// nilaiPanggilan menyelesaikan satu panggilan tingkat atas
// pada posisi tokennya: apakah eksekusi panggilan itu
// memuat key.env, dan apakah ia menghentikan daftar
// pemanggil (badannya — langsung atau transitif —
// mencapai "exit").
func (p *penguraiShell) nilaiPanggilan(nama string, pos int) (muat, berhenti bool) {
	v := p.pilihVersiFungsi(nama, pos, nil)
	if v == nil {
		return false, false
	}
	return p.putarVersiFungsi(v, pos, nil, map[*definisiFungsiShell]bool{})
}

// putarVersiFungsi memutar peristiwa satu badan versi
// secara berurutan pada titik eksekusi asal (posisi
// panggilan tingkat atas yang menyebabkan rantai ini
// berjalan) dengan bingkai badan-badan pengeksekusi di
// atasnya. "return" menghentikan badan tanpa
// menghentikan pemanggil; "exit" menghentikan keduanya.
// Versi yang sedang aktif di rantai tidak dimasuki ulang
// (rekursi fungsi tidak menambah vonis baru sesudah
// putaran pertamanya).
func (p *penguraiShell) putarVersiFungsi(v *definisiFungsiShell, asal int, bingkai []bingkaiShell, aktif map[*definisiFungsiShell]bool) (muat, berhenti bool) {
	if aktif[v] {
		return false, false
	}
	aktif[v] = true
	defer delete(aktif, v)
	for _, ev := range v.peristiwa {
		switch ev.jenis {
		case peristiwaMuat:
			return true, false
		case peristiwaExit:
			return false, true
		case peristiwaReturn:
			return false, false
		case peristiwaPanggil:
			bingkaiBaru := append(append([]bingkaiShell{}, bingkai...), bingkaiShell{idBadan: v.idBadan, ambang: ev.pos})
			lain := p.pilihVersiFungsi(ev.nama, asal, bingkaiBaru)
			if lain == nil {
				continue
			}
			m, b := p.putarVersiFungsi(lain, asal, bingkaiBaru, aktif)
			if m {
				return true, false
			}
			if b {
				return false, true
			}
		}
	}
	return false, false
}

// tandaiElemenPipeline menandai kata-kata yang menjadi
// elemen pipeline "|" (Fase 41, B-776): segmen kata di
// antara dua pengakhir perintah pada tingkat leksikal
// (";", newline, "&", "&&", "||", "|", "(", ")") adalah
// elemen pipeline bila pengakhir sebelum ATAU sesudahnya
// adalah "|". Newline tepat sesudah "|"/"&&"/"||" adalah
// kelanjutan baris bash, bukan pengakhir segmen.
func tandaiElemenPipeline(toks []tokenShell) {
	type segmen struct{ dari, ke int }
	var seg []segmen
	var pengakhir []string // pengakhir[i] = operator sesudah segmen i
	dari := 0
	kelanjutan := false // operator terakhir | / && / || — newline berikutnya kelanjutan
	for i, t := range toks {
		if t.kata {
			kelanjutan = false
			continue
		}
		op := t.teks
		if op == "\n" && kelanjutan {
			continue
		}
		switch op {
		case ";", "\n", "&", "&&", "||", "|", "(", ")":
			seg = append(seg, segmen{dari, i})
			pengakhir = append(pengakhir, op)
			dari = i + 1
			kelanjutan = op == "|" || op == "&&" || op == "||"
		}
	}
	seg = append(seg, segmen{dari, len(toks)})
	pengakhir = append(pengakhir, "")
	for i, s := range seg {
		sebelum := ""
		if i > 0 {
			sebelum = pengakhir[i-1]
		}
		if pengakhir[i] == "|" || sebelum == "|" {
			for j := s.dari; j < s.ke; j++ {
				if toks[j].kata {
					toks[j].pipeline = true
				}
			}
		}
	}
}

var polaNamaFungsiShell = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
var polaPenetapanShell = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*=`)

func adalahPenetapanShell(k tokenShell) bool {
	return k.kata && !k.kutipanAwal && polaPenetapanShell.MatchString(k.teks)
}

// statusHasilShell adalah nilai keluar satu perintah
// sederhana yang dapat diputuskan statis oleh penilai
// (Fase 40): dikenal sukses, dikenal gagal, atau tak dikenal.
type statusHasilShell int

const (
	statusTakDikenal statusHasilShell = iota
	statusSukses
	statusGagal
)

// jalanShell adalah keterjangkauan satu perintah: pasti
// dieksekusi, pasti tidak dieksekusi, atau tak terputuskan.
type jalanShell int

const (
	jalanPasti jalanShell = iota
	jalanTakPasti
	jalanMati
)

// longgarkanJalan menurunkan kepastian keterjangkauan satu
// tingkat (pasti → tak pasti); mati tetap mati.
func longgarkanJalan(j jalanShell) jalanShell {
	if j == jalanPasti {
		return jalanTakPasti
	}
	return j
}

// gerbangDan / gerbangAtau: keterjangkauan perintah sesudah
// "&&" / "||" dari keterjangkauan dan nilai perintah
// sebelumnya di rantai yang sama.
func gerbangDan(j jalanShell, v statusHasilShell) jalanShell {
	switch v {
	case statusGagal:
		return jalanMati
	case statusSukses:
		return j
	default:
		return longgarkanJalan(j)
	}
}

func gerbangAtau(j jalanShell, v statusHasilShell) jalanShell {
	switch v {
	case statusSukses:
		return jalanMati
	case statusGagal:
		return j
	default:
		return longgarkanJalan(j)
	}
}

// terapkanKondisi: keterjangkauan badan klausa dari nilai
// perintah kondisi terakhirnya; negasi=true untuk "until"
// (badannya berjalan selama kondisi gagal).
func terapkanKondisi(j jalanShell, v statusHasilShell, negasi bool) jalanShell {
	switch v {
	case statusSukses:
		if negasi {
			return jalanMati
		}
		return j
	case statusGagal:
		if negasi {
			return j
		}
		return jalanMati
	default:
		return longgarkanJalan(j)
	}
}

// jalanElseKlausa: keterjangkauan cabang "else" sebuah
// klausa if dari riwayat nilai kondisinya — mati bila ada
// kondisi yang dikenal sukses, penuh bila semua dikenal
// gagal, tak pasti selebihnya.
func jalanElseKlausa(k klausaShell) jalanShell {
	switch {
	case k.adaSukses:
		return jalanMati
	case k.semuaGagal:
		return k.jalanKlausa
	default:
		return longgarkanJalan(k.jalanKlausa)
	}
}

// klausaShell adalah satu klausa bersyarat yang terbuka di
// tumpukan parser: konteks daftar penutup yang dipulihkan
// saat klausa ditutup ("fi" / "done").
type klausaShell struct {
	jenis            string     // "if" / "while" / "until" / "for"
	dasarLuar        jalanShell // dasar keterjangkauan daftar penutup
	jalanKlausa      jalanShell // keterjangkauan klausa itu sendiri di daftar penutup
	adaSukses        bool       // (if) ada kondisi yang dikenal sukses
	semuaGagal       bool       // (if) semua kondisi yang dikenal gagal
	terhentiSaatBuka bool       // (Fase 41) penghenti alur sudah menyala saat klausa dibuka
}

// prosesPerintah menilai satu perintah sederhana yang sudah
// terkumpul: apakah ia memuat key.env kanonis, nilai keluar
// yang dapat diputuskan statis, dan nama perintahnya
// (untuk resolusi panggilan fungsi). Penilaian MUAT di sini
// belum memperhitungkan keterjangkauan — itu urusan pemanggil.
func (p *penguraiShell) prosesPerintah(kata []tokenShell) (muat bool, nilai statusHasilShell, adaNilai bool, nama string) {
	if len(kata) == 0 || kata[0].subshell > 0 || kata[0].pipeline {
		// Perintah di dalam subshell atau elemen pipeline:
		// lingkungannya hilang, tidak dihitung dan tidak
		// bernilai bagi rantai.
		return false, statusTakDikenal, false, ""
	}
	var bersih []tokenShell
	for _, k := range kata {
		if !k.abaikan {
			bersih = append(bersih, k)
		}
	}
	kata = bersih
	// Kata pembuka klausa yang tersisa (bentuk yang tidak
	// tertangani struktural): perintah sesudahnya dinilai
	// sebagai perintah sendiri ("then . …").
	for len(kata) > 0 && !kata[0].takDikenal &&
		(kata[0].teks == "then" || kata[0].teks == "do" || kata[0].teks == "else" || kata[0].teks == "elif") {
		kata = kata[1:]
	}
	// Awalan penetapan variabel bukan nama perintah
	// (oracle C05).
	penetapanTakDikenal := false
	for len(kata) > 0 && adalahPenetapanShell(kata[0]) {
		if kata[0].takDikenal {
			penetapanTakDikenal = true
		}
		kata = kata[1:]
	}
	if len(kata) == 0 {
		// Perintah penetapan murni keluar 0 di bash, kecuali
		// nilainya memuat substitusi yang tak dikenal.
		if penetapanTakDikenal {
			return false, statusTakDikenal, true, ""
		}
		return false, statusSukses, true, ""
	}
	// Pembungkus penerus eksekusi (oracle C11/C12/C13);
	// "!" membalik nilai keluar yang dikenal.
	negasi := false
	for len(kata) > 0 && !kata[0].takDikenal &&
		(kata[0].teks == "builtin" || kata[0].teks == "command" || kata[0].teks == "!") {
		pembungkus := kata[0].teks
		kata = kata[1:]
		if pembungkus == "!" {
			negasi = !negasi
		}
		if pembungkus == "command" && len(kata) > 0 && strings.HasPrefix(kata[0].teks, "-") {
			return false, statusTakDikenal, false, "" // command -v/-p …: bukan eksekusi
		}
	}
	if len(kata) == 0 {
		return false, statusTakDikenal, false, ""
	}
	if kata[0].takDikenal {
		return false, statusTakDikenal, true, ""
	}
	nama = kata[0].teks
	switch {
	case nama == "." || nama == "source":
		switch {
		case len(kata) < 2:
			nilai = statusGagal // "." tanpa argumen: galat bash
		case kata[1].takDikenal:
			nilai = statusTakDikenal
		default:
			// Perintah titik berargumen dikenal dinilai
			// SUKSES bagi rantai (keputusan di kop penilai_pemuat.go):
			// berkas yang dirujuk eksplisit dianggap ada
			// dan berhasil dimuat.
			muat = pathPemuatKeyEnv(kata[1].teks)
			nilai = statusSukses
		}
	case nama == "eval":
		// B-764: "eval" berargumen yang SELURUHNYA dikenal
		// ditokenisasi ulang sebagai skrip; argumen dinamis
		// adalah batas (tak dihitung, nilai tak dikenal).
		nilai = statusTakDikenal
		if p.kedalamanEval < 3 && len(kata) >= 2 {
			dikenal := true
			var bag []string
			for _, k := range kata[1:] {
				if k.takDikenal {
					dikenal = false
					break
				}
				bag = append(bag, k.teks)
			}
			if dikenal {
				muat = skripMemuatKeyEnvDalam(strings.Join(bag, " "), p.kedalamanEval+1)
			}
		}
	case nama == "true" || nama == ":":
		nilai = statusSukses
	case nama == "false":
		nilai = statusGagal
	default:
		nilai = statusTakDikenal
	}
	if negasi {
		switch nilai {
		case statusSukses:
			nilai = statusGagal
		case statusGagal:
			nilai = statusSukses
		}
	}
	return muat, nilai, true, nama
}

// polaCaseMungkinCocok menilai apakah SATU cabang case
// mungkin terpilih untuk subjek harfiah yang dikenal
// (Fase 44, B-794): kata-kata pola satu cabang —
// alternatif dipisah token operator "|" — dibandingkan
// dengan nilai subjek. Alternatif yang DAPAT diputuskan
// hanyalah tepat satu kata tanpa ekspansi tak dikenal
// yang berupa pola harfiah polos (tanpa karakter glob)
// atau "*" polos tak-terkuotip (menjodohi semua nilai).
// Satu alternatif cocok berarti cabang mungkin
// terpilih; satu alternatif yang tak dapat diputuskan
// (glob selain "*" polos, ekspansi, lebih dari satu
// kata) juga membuat cabang mungkin terpilih — pilihan
// konservatif. Hanya bila SEMUA alternatif dapat
// diputuskan dan tak satu pun cocok cabang itu pasti
// tidak terpilih.
func polaCaseMungkinCocok(pola []tokenShell, subjek string) bool {
	ragu := false
	var alternatif []tokenShell
	putuskan := func() bool {
		sah := alternatif
		alternatif = nil
		if len(sah) != 1 {
			ragu = true
			return false
		}
		k := sah[0]
		switch {
		case k.takDikenal:
			ragu = true
			return false
		case k.teks == "*" && !k.kutipanAwal:
			return true
		case strings.ContainsAny(k.teks, "*?[\\"):
			ragu = true
			return false
		default:
			return k.teks == subjek
		}
	}
	for _, tk := range pola {
		if !tk.kata && tk.teks == "|" {
			if putuskan() {
				return true
			}
			continue
		}
		alternatif = append(alternatif, tk)
	}
	if putuskan() {
		return true
	}
	return ragu
}

// pathPemuatKeyEnv menilai nilai argumen perintah titik/source
// sesudah pelepasan kuotip + ekspansi: path dinormalisasi
// leksikal, lalu dibandingkan PERSIS dengan bentuk kanonis —
// di bawah $HOME, atau relatif polos ".routex/key.env"
// (keputusan sadar di kop penilai_pemuat.go).
func pathPemuatKeyEnv(nilai string) bool {
	ternormal, ok := normalisasiPathShell(nilai)
	if !ok {
		return false
	}
	return ternormal == penandaHomeShell+"/.routex/key.env" || ternormal == ".routex/key.env"
}

// normalisasiPathShell melipat ejaan path secara leksikal:
// segmen kosong (dari '//') dan '.' di tengah dibuang, '..'
// memotong segmen sebelumnya. Ujung berupa direktori
// ('…/key.env/' atau '…/key.env/.') BUKAN berkas — bash
// gagal membukanya (ENOTDIR, oracle P08) — dinilai tidak sah.
func normalisasiPathShell(path string) (string, bool) {
	seg := strings.Split(path, "/")
	if n := len(seg); n > 1 && (seg[n-1] == "" || seg[n-1] == ".") {
		return "", false
	}
	mutlak := strings.HasPrefix(path, "/")
	keluaran := make([]string, 0, len(seg))
	for _, s := range seg {
		switch s {
		case "", ".":
			// dilipat / dibuang
		case "..":
			if len(keluaran) > 0 && keluaran[len(keluaran)-1] != ".." && keluaran[len(keluaran)-1] != penandaHomeShell {
				keluaran = keluaran[:len(keluaran)-1]
			} else {
				keluaran = append(keluaran, s)
			}
		default:
			keluaran = append(keluaran, s)
		}
	}
	hasil := strings.Join(keluaran, "/")
	if mutlak {
		hasil = "/" + hasil
	}
	return hasil, true
}
