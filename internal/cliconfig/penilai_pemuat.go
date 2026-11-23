package cliconfig

import (
	"regexp"
	"strings"
)

// FASE 39 — MR-A: PENILAIAN ARGUMEN PEMUAT key.env
// (B-747…B-751, penulisan ulang model dari Putaran Bersih #26).
//
// Gerbang lama (B-743) menilai baris pemuat dengan substring
// ".routex/key.env" + awalan segmen: argumen perintah tidak
// pernah diikat, splitter buta kuotip, ejaan path tidak
// dinormalisasi. Oracle bash sungguhan atas 54 bentuk (W1
// PB#26) membuktikan model itu hanya sepakat 28/54 — 16
// positif-palsu (kelas sukses-tanpa-fungsi: .bak, key.env2,
// subdirektori, kuotip yang mematikan ekspansi, CRLF) dan 10
// negatif-palsu (duplikat idempoten pada bentuk sah). Menambah
// kasus ke daftar tidak menutup kelasnya; yang diganti adalah
// MODEL penilaiannya:
//
//   - Isi skrip DITOKENISASI seperti bash membaca kata:
//     kuotip tunggal/ganda dilepas menurut aturan ekspansi
//     (kuotip tunggal mematikan $, tilde hanya mengembang
//     tak-terkuotip di awal kata dan tidak bila diikuti
//     kuotip), kelanjutan backslash-newline dibuang, komentar
//     dan pemisah perintah hanya berlaku DI LUAR kuotip.
//   - Yang dinilai adalah TOKEN ARGUMEN perintah "." /
//     "source": nilai argumen pertama sesudah pelepasan
//     kuotip + ekspansi bentuk yang didukung produk ($HOME,
//     ${HOME}, ~ tak-terkuotip) dinormalisasi leksikal
//     ('.' di tengah dibuang, '//' dilipat) lalu dibandingkan
//     PERSIS dengan path key.env kanonis. Ekspansi lain
//     (variabel tak dikenal, $(...), backtick) membuat kata
//     "takDikenal" dan tak pernah menyamai path kanonis.
//   - Pembungkus yang meneruskan eksekusi dikenali: awalan
//     penetapan variabel, "builtin", "command", "!", kata
//     pembuka klausa (then/do/else/elif), cabang "case",
//     dan fungsi yang didefinisikan DAN dipanggil; kelanjutan
//     backslash tertangani di tokenisasi.
//   - Yang secara semantik TIDAK memuat ke shell kini dan
//     tetap dinilai bukan-pemuat (selaras oracle): perintah
//     di dalam subshell "( ... )" dan substitusi "$(...)"
//     (lingkungannya hilang), fungsi yang hanya didefinisikan
//     tanpa dipanggil, dan "exec" (pilihan aman).
//   - CRLF dinilai seperti bash: '\r' adalah huruf biasa
//     yang menempel pada kata terakhir, sehingga baris pemuat
//     ber-CRLF menyebut berkas bernama "key.env\r" yang tidak
//     ada — BUKAN pemuat; Configure memasang pemuat kanonis
//     di sampingnya (kasus jalur-nyata PB26-01).
//
// KEPUTUSAN SADAR (W1-T1 PB#26): bentuk relatif polos —
// ". .routex/key.env" dan ejaan ternormalisasinya — DIHITUNG
// pemuat, mengikuti vonis oracle (bash memuatnya dengan
// cwd=$HOME). Keberfungsian bentuk relatif memang bergantung
// cwd pemanggil cli-env.sh; untuk gerbang "pemuat sudah
// terpasang" bentuk ini adalah pemuat yang ditulis pengguna
// secara sadar dan kunci oracle fase ini menetapkannya
// sebagai pemuat.
//
// FASE 40 — MR-A: PENILAI EKSEKUSI-BERSYARAT MINIMAL
// (B-762, B-763, B-764, B-765; penajaman atas model Fase 39
// dari Putaran Bersih #27). Oracle bash atas 35 bentuk
// perluasan membuktikan model Fase 39 — yang menghitung
// perintah titik di SETIAP posisi seolah pasti dieksekusi —
// hanya sepakat 22/35 pada semantik eksekusi: rantai
// short-circuit dan badan klausa yang tak pernah berjalan
// melahirkan lagi positif-palsu kelas sukses-tanpa-fungsi.
// Model kini menjejaki KETERJANGKAUAN setiap perintah:
//
//   - Setiap perintah sederhana dinilai NILAI keluarnya:
//     SUKSES dikenal ("true", ":", penetapan murni, dan
//     perintah titik/source berargumen DIKENAL — berkas yang
//     dirujuk eksplisit dinilai sumber yang berhasil; nilai
//     perintah titik adalah vonis muatnya sendiri), GAGAL
//     dikenal ("false", titik tanpa argumen), atau
//     TAKDIKENAL (perintah lain, argumen tak dikenal).
//     Awalan "!" membalik nilai yang dikenal.
//   - Rantai "&&" / "||": cabang yang mati secara statis
//     dari nilai kiri yang dikenal TIDAK dihitung memuat
//     (B-762). Cabang yang bergantung pada perintah
//     TAKDIKENAL tetap dihitung (pilihan konservatif yang
//     dinyatakan: idiom penjaga "[[ -f … ]] && . key.env"
//     dan "test -f … && . key.env" adalah pemuat tulisan
//     tangan yang sah, dan negatif-palsu pada cabang tak
//     dikenal arahnya jinak — duplikat idempoten — sedangkan
//     kelas yang dibasmi B-762 justru cabang yang DAPAT
//     diputuskan statis). Konsekuensi yang diterima dan
//     dinyatakan: pada idiom fallback ". berkasLain ||
//     . key.env", berkasLain berargumen dikenal dinilai
//     SUKSES-dikenal sehingga fallback-nya tidak dihitung —
//     bila berkasLain ternyata hilang, bash memuat key.env
//     lewat fallback itu dan penilai berbeda vonis dari
//     bash pada SATU bentuk ini (divergensi terdokumentasi
//     E05 pada korpus perluasan; arahnya negatif-palsu
//     jinak yang sama).
//   - Klausa "if/elif/else", "while", "until", "for"
//     (B-763): kondisi yang dapat diputuskan statis (nilai
//     perintah kondisi terakhir dikenal) menentukan badan
//     terjangkau atau mati; daftar "for … in" kosong membuat
//     badannya mati. Kondisi NONLITERAL (uji "[ … ]",
//     "[[ … ]]", perintah biasa) adalah BATAS yang
//     dinyatakan: badannya tetap dihitung, karena arah
//     sebaliknya akan membutakan penilai pada idiom penjaga
//     yang sah.
//   - "eval" (B-764 — PUTUSAN FASE 40: dikenali, bukan
//     sekadar didokumentasikan): argumen string yang
//     seluruhnya dikenal digabung dan ditokenisasi ulang
//     sebagai skrip (kedalaman rekursi dibatasi 3) — bentuk
//     harfiah "eval \". key.env\"" adalah ejaan pemuat yang
//     sah dan selisihnya dari bash terbukti sungguhan.
//     "eval" berargumen dinamis ("$(…)", variabel) tetap
//     BATAS: tak terputuskan statis, tidak dihitung.
//   - Heredoc (penutup arah positif-palsu batas lama):
//     badan heredoc "<<" / "<<-" DILEWATI sungguhan sampai
//     baris delimiternya — baris pemuat di dalam badan
//     heredoc bukan kode dan tidak dihitung; heredoc
//     "<<<" (herestring) tidak mempunyai badan baris.
//   - Awalan pengalihan fd bernomor (B-765): kata serba-
//     digit tak-terkuotip yang LANGSUNG diikuti "<" / ">"
//     adalah nomor fd pengalihan ("2>/dev/null . …"), bukan
//     kata perintah.
//
// FASE 41 — MR-A: PENGHENTI ALUR + ELEMEN PIPELINE
// (B-775, B-776; penajaman atas model Fase 40 dari Putaran
// Bersih #28). Oracle bash atas 25 bentuk baru (14 penghenti
// + 8 pipeline + 3 tambahan) membuktikan dua anggota kelas
// yang belum menjadi anggota model Fase 40:
//
//   - Penghenti alur tingkat atas (B-775): "exit" / "return"
//     yang TIDAK berada di cabang mati menghentikan sisa
//     daftar pada tingkat daftar itu — pemuat sesudahnya
//     tidak dihitung, termasuk penghenti yang terjangkau
//     hanya secara tak-pasti (penjaga nonliteral
//     "[ -f … ] && return 0" adalah idiom berkas rc yang
//     lazim; arah sebaliknya akan menghitung pemuat yang
//     pada keadaan penjaganya terpenuhi tidak pernah
//     berjalan). Penghenti di cabang mati tidak
//     menghentikan apa pun. "return" hanya menghentikan
//     daftar yang sedang dinilai (badan fungsi menilai
//     daftarnya sendiri; pemanggil tidak ikut berhenti),
//     sedangkan "exit" menerus: penghenti di dalam badan
//     klausa menghentikan daftar penutup sesudah klausa
//     ditutup, dan fungsi yang badannya berisi "exit"
//     terjangkau menghentikan pemanggilnya sesudah
//     panggilan — persis semantik bash atas berkas yang
//     di-source.
//   - Elemen pipeline (B-776): perintah titik/source yang
//     menjadi elemen pipeline "|" (di sisi mana pun)
//     berjalan di subshell pipeline — lingkungannya hilang
//     sama seperti "( ... )" dan "$(...)" — sehingga TIDAK
//     dihitung memuat. Penandaan dilakukan leksikal per
//     segmen perintah (kata di antara dua pengakhir
//     perintah): segmen adalah elemen pipeline bila
//     pengakhir sebelum atau sesudahnya adalah "|".
//     Konteksnya adalah source non-interaktif (cli-env.sh)
//     TANPA lastpipe; bash ber-lastpipe aktif (shell
//     interaktif, atau "shopt -s lastpipe" yang ditulis di
//     dalam berkas yang di-source sendiri — terbukti
//     PB#31) menjalankan elemen terakhir pipeline di shell
//     kini. Keadaan itu berada di luar konteks yang
//     diklaim dan tidak dimodelkan (presisi bingkai
//     dicatat PB#29/PB#31; arah selisihnya negatif-palsu
//     jinak).
//
// FASE 42 — MR-A: "|&" + RESOLUSI FUNGSI SADAR URUTAN
// (B-780, B-781; penajaman atas model Fase 41 dari Putaran
// Bersih #29). Oracle bash membuktikan dua sisa anggota
// kelas pada model Fase 41:
//
//   - Operator "|&" (B-780): di bash "|&" adalah satu
//     operator pipeline (stderr elemen kiri ikut dipipa);
//     elemennya berjalan di subshell sama seperti "|".
//     Model lama menokenisasi "|&" sebagai "|" + "&"
//     sehingga segmen sesudahnya kehilangan tanda elemen
//     pipeline dan pemuat di dalamnya dihitung memuat.
//     Kini "|&" ditokenisasi sebagai satu operator "|"
//     pada lintasan leksikal.
//   - Urutan definisi fungsi (B-781): resolusi panggilan
//     model lama memakai peta definisi AKHIR berkas —
//     fungsi yang dipanggil SEBELUM definisinya dieksekusi
//     dihitung memuat, padahal bash menjalankan panggilan
//     itu ke nama yang belum terdefinisi. Model kini
//     mencatat setiap definisi sebagai VERSI (nama, posisi
//     token, daftar pemilik tempat definisi tertulis) dan
//     setiap badan sebagai daftar PERISTIWA berurutan
//     (pemuat harfiah, panggilan, "exit", "return") yang
//     sudah tersaring keterjangkauan statis parser.
//     Panggilan diselesaikan ke versi terakhir yang sudah
//     dieksekusi pada titik EKSEKUSI pemanggil: untuk
//     panggilan di dalam badan fungsi, yang dinilai adalah
//     keadaan definisi saat badan itu berjalan (titik
//     panggilan ke fungsi pemilik dari daftar
//     pengeksekusinya), BUKAN posisi leksikal panggilan di
//     dalam badan — definisi pembantu yang ditulis sesudah
//     badan pemanggil tetapi sebelum panggilan pemanggil
//     tetap berlaku, persis runtime bash. Definisi ulang
//     menimpa (versi terakhir yang berlaku yang dipakai).
//     Definisi yang tidak pernah dieksekusi tidak dicatat:
//     definisi pada perintah yang mati keterjangkauannya
//     (cabang short-circuit/klausa mati, sesudah penghenti)
//     dan definisi sebagai elemen pipeline (subshell).
//     Definisi bersarang berlaku di dalam badan pemiliknya
//     untuk panggilan sesudah titik definisinya di badan
//     itu. Panggilan sebelum definisi tidak memuat dan
//     tidak menghentikan apa pun (termasuk panggilan ke
//     fungsi berisi-"exit"). Batas yang dinyatakan:
//     definisi bersarang yang "bocor" ke daftar luar
//     sesudah fungsi pemiliknya berjalan (semantik global
//     bash) tidak dimodelkan, dalam KEDUA manifestasi
//     terbuktinya (Fase 43, B-791 — W1-S1 PB#30):
//     (1) manifestasi PANGGILAN — panggilan dari luar
//     badan pemilik ke fungsi bersarang dinilai tak
//     terdefinisi, walau bash menjalankannya karena
//     definisinya sudah bocor ke daftar global
//     (produk=false, bash=true);
//     (2) manifestasi TIMPA — definisi bersarang yang
//     bocor dan MENIMPA definisi tingkat-atas bernama
//     sama juga tidak dimodelkan: penilai tetap memakai
//     versi tingkat-atas, sehingga pemuat di dalam
//     badan tingkat-atas itu tetap terhitung memuat
//     walau bash menjalankan versi timpa yang tidak
//     memuat (produk=true, bash=false). Mekanisme yang
//     mendasari keduanya satu: penilai tidak mencatat
//     bocoran definisi bersarang ke daftar luar dalam
//     bentuk apa pun.
//
// FASE 44 — MR-A: PEKERJAAN LATAR "&" + KEKOKOHAN POLA
// "case" (B-792, B-793, B-794; penajaman atas model
// Fase 41/42 dari Putaran Bersih #31). Oracle bash atas
// bentuk-bentuk latar dan pola case membuktikan tiga
// sisa anggota keluarga semantik pelaksanaan yang belum
// menjadi anggota model:
//
//   - Pekerjaan latar "&" (B-792, B-793): perintah yang
//     diakhiri "&" — termasuk SELURUH satuan rantai
//     "&&" / "||" yang diakhirinya — berjalan sebagai
//     pekerjaan latar di subshell bash: pemuatnya tidak
//     sampai ke shell induk, "exit"/"return"-nya tidak
//     menghentikan shell induk, panggilannya tidak
//     membawa pulang akibat apa pun, dan definisi fungsi
//     yang satuannya diakhiri "&" tidak pernah tercatat
//     di shell induk. Model lama hanya memulihkan keadaan
//     parser sesudah "&" (Fase 41) tetapi MENINGGALKAN
//     peristiwa "exit"/"return" satuan itu di daftar
//     peristiwa (B-792: penghenti latar tetap membunuh
//     penilaian baris sesudahnya — regresi atas bentuk
//     yang sepakat di PB#29) dan tetap menghitung
//     pemuat latar sebagai memuat (B-793: sukses-tanpa-
//     fungsi, terbukti jalur nyata header=0 termasuk
//     bentuk "& wait"). Kini: saat pemisah "&" menutup
//     satu satuan daftar, seluruh peristiwa satuan itu
//     dibatalkan dari daftar peristiwa (daftar digulung
//     kembali ke tanda awal satuannya), keadaan
//     penghenti/dasar dipulihkan ke titik awal satuan,
//     dan definisi fungsi tertunda dari satuan itu
//     gugur. Batas yang dinyatakan: latar pada perintah
//     MAJEMUK utuh (klausa "if"/"for"/"case" yang
//     ditutup "&" sesudah "fi"/"done"/"esac") tidak
//     dimodelkan — peristiwa di dalam badannya yang
//     sudah tercatat sebelum pengakhir tidak dibatalkan.
//   - Pola "case" (B-794): kecocokan pola cabang kini
//     dinilai bila SUBJEK case adalah satu kata harfiah
//     yang dikenal dan pola cabang dapat diputuskan:
//     alternatif pola harfiah polos (tanpa ekspansi tak
//     dikenal, tanpa karakter glob) dibandingkan persis
//     dengan subjek, "*" polos tak-terkuotip menjodohi
//     semua nilai, dan alternatif dipisah "|" dinilai
//     satu per satu. Cabang yang SEMUA alternatifnya
//     dapat diputuskan dan tak satu pun cocok dinilai
//     MATI (badannya — termasuk definisi dan penghenti
//     di dalamnya — tidak dihitung), sejajar cabang
//     "if false". Batas yang dinyatakan: subjek tak
//     dikenal (ekspansi, lebih dari satu kata, tercemar
//     operator) atau pola yang tak dapat diputuskan
//     (glob selain "*" polos — termasuk "*" terkuotip
//     — ekspansi, atau lebih dari satu kata) membuat
//     cabang tetap dihitung hidup; pengakhir ";&"
//     (jatuh-tembus) tidak diparse sebagai pola oleh
//     parser (perilaku lama tidak berubah).
//
// Pengunci: bentuk T2/X/J2 W1 PB#31 apa adanya di
// fase44_b792_b793_b794_test.go (TestFase44PenghentiLatar,
// TestFase44PemuatLatar, TestFase44PolaCase + jalur
// nyata) — korpus terkunci 54 + 35 + 25 + 22 tidak
// memuat bentuk "&" tunggal maupun pola case tak-cocok
// dan tidak berubah status; selisih produk-vs-bash
// sesudah perbaikan tetap tepat himpunan bercatatan
// {E05, E09, E10, E14} + d1/d2.
//
// Pengunci: bentuk kontrol W1 PB#29 (M4a/M4b, XP1) +
// kontrol urutan dua arah di fase42_b780_b781_test.go
// (TestFase42PipeDanDanUrutanFungsi + jalur nyata) —
// korpus terkunci 54 + 35 + 25 tidak memuat bentuk "|&"
// maupun panggilan-sebelum-definisi dan tidak berubah
// status. Batas bocor dua manifestasi di atas dikunci
// di fase43_b791_test.go (TestFase43BatasBocorDuaManifestasi
// + jalur nyata): test menggagalkan bila perilaku salah
// satu manifestasi berubah tanpa pernyataan ini berubah.
//
// Pengunci: 25 bentuk W1 Putaran Bersih #28 apa adanya di
// fase41_b775_test.go (TestFase41PenghentiDanPipeline +
// jalur nyata) — korpus terkunci 54 + 35 tidak memuat satu
// pun bentuk exit/return/pipeline dan tidak berubah status.
//
// Pengunci: tabel oracle 54 bentuk W1 apa adanya di
// testdata/oracle_keyenv_fase39.json (TestFase39OraclePemuatKeyEnv)
// + kasus jalur-nyata di fase39_b747_test.go; korpus
// perluasan 35 bentuk W1 Putaran Bersih #27 di
// testdata/oracle_keyenv_perluasan_fase40.json
// (TestFase40OraclePerluasanPemuat) — vonis model atas
// korpus itu wajib sama dengan vonis bash KECUALI divergensi
// yang dinyatakan eksplisit di berkas korpusnya.

// penandaHomeShell menggantikan ekspansi $HOME/${HOME}/~
// pada nilai kata selama penilaian: path dibandingkan secara
// simbolik, tanpa bergantung rumah pengguna yang menjalankan
// test atau Configure.
const penandaHomeShell = "\x00HOME\x00"

// tokenShell adalah satu token hasil tokenisasi: kata (dengan
// nilai sesudah pelepasan kuotip dan ekspansi yang didukung)
// atau operator pemisah perintah.
type tokenShell struct {
	kata        bool   // true: kata; false: operator
	teks        string // nilai kata, atau nama operator
	takDikenal  bool   // kata memuat ekspansi yang tak bisa dinilai statis
	kutipanAwal bool   // kata diawali kuotip (bukan penetapan variabel)
	abaikan     bool   // target pengalihan (kata sesudah < atau >)
	subshell    int    // kedalaman subshell saat kata ini dibaca parser
	pipeline    bool   // kata ini elemen pipeline "|" (Fase 41, B-776)
}

func adalahPemisahKataShell(c byte) bool {
	switch c {
	case ' ', '\t', '\n', ';', '&', '|', '(', ')', '<', '>':
		return true
	}
	return false
}

func adalahHurufShell(c byte) bool {
	return c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z'
}

// leksShell adalah penoken jalan-maju atas isi skrip.
type leksShell struct {
	s string
	i int
}

func (l *leksShell) habis() bool { return l.i >= len(l.s) }

// heredocShell adalah satu heredoc yang menunggu badannya:
// delimiter (sesudah pelepasan kuotip dan awalan "-") serta
// apakah baris delimiter boleh didahului tab ("<<-").
type heredocShell struct {
	delimiter string
	stripTab  bool
}

// lewatiBadanHeredoc mengonsumsi baris-baris mentah mulai
// dari posisi kini (tepat sesudah newline yang menutup baris
// perintah) sampai baris delimiter heredoc — badan heredoc
// bukan kode dan tidak menghasilkan token (Fase 40).
func (l *leksShell) lewatiBadanHeredoc(h heredocShell) {
	for !l.habis() {
		awal := l.i
		for !l.habis() && l.s[l.i] != '\n' {
			l.i++
		}
		baris := l.s[awal:l.i]
		if !l.habis() {
			l.i++ // newline penutup baris ini
		}
		if h.stripTab {
			baris = strings.TrimLeft(baris, "\t")
		}
		if baris == h.delimiter {
			return
		}
	}
}

// hanyaDigitShell melaporkan apakah kata tak kosong dan
// seluruhnya digit (calon nomor fd pada awalan pengalihan).
func hanyaDigitShell(teks string) bool {
	if teks == "" {
		return false
	}
	for i := 0; i < len(teks); i++ {
		if teks[i] < '0' || teks[i] > '9' {
			return false
		}
	}
	return true
}

// tokenisasiShell memecah isi skrip menjadi kata dan operator
// dengan aturan baca bash pada tingkat yang dibutuhkan
// penilaian pemuat: pemisah dan komentar hanya berlaku di
// luar kuotip (B-749).
func tokenisasiShell(konten string) []tokenShell {
	l := &leksShell{s: konten}
	var hasil []tokenShell
	abaikanBerikut := false
	var antreHeredoc []heredocShell
	tungguHeredoc := false    // operator "<<" baru terlihat; kata berikutnya delimiter
	stripTabTertunda := false // "-" dari "<<-" datang sebagai kata tersendiri
	emit := func(t tokenShell) {
		hasil = append(hasil, t)
	}
	for !l.habis() {
		c := l.s[l.i]
		switch {
		case c == ' ' || c == '\t':
			l.i++
		case c == '\n':
			abaikanBerikut = false
			emit(tokenShell{teks: "\n"})
			l.i++
			// Badan heredoc mengikuti baris perintahnya:
			// lewati sungguhan per heredoc yang mengantre.
			for len(antreHeredoc) > 0 {
				h := antreHeredoc[0]
				antreHeredoc = antreHeredoc[1:]
				l.lewatiBadanHeredoc(h)
			}
		case c == '#':
			// Komentar hanya tercapai di batas token; di
			// dalam kata '#' adalah huruf biasa (leksKata).
			for !l.habis() && l.s[l.i] != '\n' {
				l.i++
			}
		case c == ';':
			abaikanBerikut = false
			emit(tokenShell{teks: ";"})
			l.i++
		case c == '&':
			abaikanBerikut = false
			if l.i+1 < len(l.s) && l.s[l.i+1] == '&' {
				emit(tokenShell{teks: "&&"})
				l.i += 2
			} else {
				emit(tokenShell{teks: "&"})
				l.i++
			}
		case c == '|':
			abaikanBerikut = false
			if l.i+1 < len(l.s) && l.s[l.i+1] == '|' {
				emit(tokenShell{teks: "||"})
				l.i += 2
			} else if l.i+1 < len(l.s) && l.s[l.i+1] == '&' {
				// "|&" adalah SATU operator pipeline di
				// bash (stderr elemen kirinya ikut dipipa),
				// bukan "|" diikuti "&" (Fase 42, B-780):
				// ditokenisasi sebagai "|" agar penandaan
				// elemen pipeline dan parser melihat satu
				// operator yang sama seperti "|".
				emit(tokenShell{teks: "|"})
				l.i += 2
			} else {
				emit(tokenShell{teks: "|"})
				l.i++
			}
		case c == '(':
			abaikanBerikut = false
			emit(tokenShell{teks: "("})
			l.i++
		case c == ')':
			abaikanBerikut = false
			emit(tokenShell{teks: ")"})
			l.i++
		case c == '<' || c == '>':
			// Operator pengalihan: telan run operatornya
			// (>>, <<, >&, <&); kata berikutnya adalah
			// target dan diabaikan parser. Run "<<" persis
			// (bukan "<<<" herestring) membuka heredoc:
			// kata targetnya adalah delimiter badannya.
			awal := l.i
			for !l.habis() && (l.s[l.i] == '<' || l.s[l.i] == '>' || l.s[l.i] == '&' || l.s[l.i] == '|') {
				l.i++
			}
			if run := l.s[awal:l.i]; strings.HasPrefix(run, "<<") && !strings.HasPrefix(run, "<<<") {
				tungguHeredoc = true
				stripTabTertunda = false
			}
			abaikanBerikut = true
		default:
			kata := l.leksKata()
			kata.abaikan = abaikanBerikut
			abaikanBerikut = false
			// Awalan pengalihan fd bernomor (B-765): kata
			// serba-digit tak-terkuotip yang LANGSUNG
			// diikuti "<" / ">" adalah nomor fd, bukan kata
			// perintah ("2>/dev/null . …") — tandai abaikan
			// seperti target pengalihan.
			if !kata.kutipanAwal && !kata.takDikenal && hanyaDigitShell(kata.teks) &&
				!l.habis() && (l.s[l.i] == '<' || l.s[l.i] == '>') {
				kata.abaikan = true
			}
			// Kata pertama sesudah "<<" adalah delimiter
			// heredoc ("<<EOF", "<<'EOF'", "<<-EOF",
			// "<<- EOF"): daftarkan badannya untuk dilewati
			// pada newline berikutnya. Delimiter tak dikenal
			// (memuat ekspansi) tidak didaftarkan — badan
			// dinilai sebagai kode biasa (fail-terbuka lama,
			// tak pernah lebih buruk dari model Fase 39).
			if tungguHeredoc {
				delim := kata.teks
				stripTab := stripTabTertunda
				if strings.HasPrefix(delim, "-") {
					stripTab = true
					delim = delim[1:]
				}
				switch {
				case delim == "" && stripTab:
					// "-": "<<- EOF" — delimiter adalah
					// kata berikutnya.
					stripTabTertunda = true
				case kata.takDikenal || delim == "":
					tungguHeredoc = false
				default:
					antreHeredoc = append(antreHeredoc, heredocShell{delimiter: delim, stripTab: stripTab})
					tungguHeredoc = false
				}
			}
			emit(kata)
		}
	}
	return hasil
}

// leksKata membaca satu kata shell mulai dari posisi kini.
func (l *leksShell) leksKata() tokenShell {
	kata := tokenShell{kata: true}
	var sb strings.Builder
	segmen := 0 // segmen yang sudah dikonsumsi dalam kata ini
	for !l.habis() {
		c := l.s[l.i]
		if adalahPemisahKataShell(c) {
			break
		}
		switch {
		case c == '\\':
			// Kelanjutan baris hilang; karakter berikutnya
			// menjadi huruf biasa.
			if l.i+1 < len(l.s) && l.s[l.i+1] == '\n' {
				l.i += 2
				continue
			}
			if l.i+1 < len(l.s) {
				sb.WriteByte(l.s[l.i+1])
				l.i += 2
			} else {
				sb.WriteByte('\\')
				l.i++
			}
			segmen++
		case c == '\'':
			// Kuotip tunggal: isi harfiah, ekspansi mati.
			if segmen == 0 {
				kata.kutipanAwal = true
			}
			segmen++
			l.i++
			for !l.habis() && l.s[l.i] != '\'' {
				sb.WriteByte(l.s[l.i])
				l.i++
			}
			if !l.habis() {
				l.i++ // kuotip penutup
			}
		case c == '"':
			if segmen == 0 {
				kata.kutipanAwal = true
			}
			segmen++
			l.i++
			l.leksKuotipGanda(&sb, &kata)
		case c == '$':
			segmen++
			l.leksEkspansi(&sb, &kata)
		case c == '`':
			segmen++
			kata.takDikenal = true
			l.i++
			for !l.habis() && l.s[l.i] != '`' {
				if l.s[l.i] == '\\' && l.i+1 < len(l.s) {
					l.i++
				}
				l.i++
			}
			if !l.habis() {
				l.i++
			}
		case c == '~' && segmen == 0:
			// Ekspansi tilde: hanya di awal kata tak
			// terkuotip dan hanya bila diikuti '/' atau
			// akhir kata. "~\"…\"" (tilde diikuti kuotip)
			// TIDAK mengembang di bash (oracle S11);
			// ~pengguna adalah rumah pihak lain.
			berikut := byte(0)
			if l.i+1 < len(l.s) {
				berikut = l.s[l.i+1]
			}
			switch {
			case berikut == '/' || berikut == 0 || adalahPemisahKataShell(berikut):
				sb.WriteString(penandaHomeShell)
			case berikut == '"' || berikut == '\'':
				sb.WriteByte('~')
			default:
				sb.WriteByte('~')
				kata.takDikenal = true
			}
			segmen++
			l.i++
		default:
			sb.WriteByte(c)
			segmen++
			l.i++
		}
	}
	kata.teks = sb.String()
	return kata
}

// leksKuotipGanda mengonsumsi isi kuotip ganda (posisi kini
// tepat sesudah kuotip pembuka) sampai kuotip penutupnya:
// '$' tetap berekspansi, backslash hanya khusus di depan
// $ ` " \ dan newline.
func (l *leksShell) leksKuotipGanda(sb *strings.Builder, kata *tokenShell) {
	for !l.habis() {
		c := l.s[l.i]
		switch {
		case c == '"':
			l.i++
			return
		case c == '\\' && l.i+1 < len(l.s) && (l.s[l.i+1] == '$' || l.s[l.i+1] == '`' || l.s[l.i+1] == '"' || l.s[l.i+1] == '\\'):
			sb.WriteByte(l.s[l.i+1])
			l.i += 2
		case c == '\\' && l.i+1 < len(l.s) && l.s[l.i+1] == '\n':
			l.i += 2 // kelanjutan baris di dalam kuotip ganda
		case c == '$':
			l.leksEkspansi(sb, kata)
		case c == '`':
			kata.takDikenal = true
			l.i++
			for !l.habis() && l.s[l.i] != '`' {
				l.i++
			}
			if !l.habis() {
				l.i++
			}
		default:
			sb.WriteByte(c)
			l.i++
		}
	}
}

// leksEkspansi mengonsumsi satu bentuk $-… mulai dari '$'.
// Hanya $HOME dan ${HOME} yang dinilai — bentuk yang didukung
// produk; bentuk lain menandai kata takDikenal. Substitusi
// perintah $(...) ditelan utuh dan tak pernah menjadi
// perintah tingkat atas (semantik subshell, oracle C04).
func (l *leksShell) leksEkspansi(sb *strings.Builder, kata *tokenShell) {
	if l.i+1 >= len(l.s) {
		sb.WriteByte('$')
		l.i++
		return
	}
	berikut := l.s[l.i+1]
	switch {
	case berikut == '(':
		kata.takDikenal = true
		l.i += 2
		kedalaman := 1
		for !l.habis() && kedalaman > 0 {
			c := l.s[l.i]
			switch c {
			case '\'':
				l.i++
				for !l.habis() && l.s[l.i] != '\'' {
					l.i++
				}
				if !l.habis() {
					l.i++
				}
			case '"':
				l.i++
				for !l.habis() && l.s[l.i] != '"' {
					if l.s[l.i] == '\\' && l.i+1 < len(l.s) {
						l.i++
					}
					l.i++
				}
				if !l.habis() {
					l.i++
				}
			case '\\':
				l.i += 2
			case '(':
				kedalaman++
				l.i++
			case ')':
				kedalaman--
				l.i++
			default:
				l.i++
			}
		}
	case berikut == '{':
		j := strings.IndexByte(l.s[l.i+2:], '}')
		if j < 0 {
			kata.takDikenal = true
			l.i = len(l.s)
			return
		}
		if l.s[l.i+2:l.i+2+j] == "HOME" {
			sb.WriteString(penandaHomeShell)
		} else {
			kata.takDikenal = true
		}
		l.i += 2 + j + 1
	case adalahHurufShell(berikut) || berikut == '_':
		j := l.i + 1
		for j < len(l.s) && (adalahHurufShell(l.s[j]) || (l.s[j] >= '0' && l.s[j] <= '9') || l.s[j] == '_') {
			j++
		}
		if l.s[l.i+1:j] == "HOME" {
			sb.WriteString(penandaHomeShell)
		} else {
			kata.takDikenal = true
		}
		l.i = j
	case (berikut >= '0' && berikut <= '9') || strings.IndexByte("@*#?$!-_", berikut) >= 0:
		kata.takDikenal = true
		l.i += 2
	default:
		sb.WriteByte('$')
		l.i++
	}
}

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
			// SUKSES bagi rantai (keputusan di kop berkas):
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

// urai menjalankan daftar perintah sampai token habis, atau
// — bila berhentiDiKurung — sampai kata "}" penutup badan
// fungsi. Mengembalikan PERISTIWA berurutan daftar ini
// (Fase 42, B-781) yang sudah tersaring keterjangkauan
// statis parser: pemuat harfiah, panggilan bernama, dan
// penghenti yang terjangkau di daftar ini. idDaftar adalah
// identitas daftar ini sebagai pemilik definisi (0 =
// daftar tingkat atas termasuk klausa-klausanya).
func (p *penguraiShell) urai(berhentiDiKurung bool, idDaftar int) []peristiwaShell {
	var peristiwa []peristiwaShell
	berhenti := false
	var perintah []tokenShell
	posPerintah := -1 // indeks token kata pertama perintah yang sedang terkumpul
	dalamCase := false
	modePola := false // di wilayah pola case (sesudah 'in' / ';;')
	lewatiSubjekCase := false
	kedalamanSub := 0  // subshell: perintah di dalamnya tak dihitung
	kedalamanGrup := 0 // grup { } di dalam badan fungsi

	// Keadaan eksekusi-bersyarat (Fase 40, B-762/B-763).
	dasar := jalanPasti         // dasar keterjangkauan daftar kini
	jalanPerintah := jalanPasti // keterjangkauan perintah yang sedang terkumpul
	jalanSelesai := jalanPasti  // keterjangkauan satuan terakhir yang selesai
	nilaiSelesai := statusTakDikenal
	adaSelesai := false    // satuan selesai yang nilainya berlaku bagi penghubung berikutnya
	rantaiTerbuka := false // penghubung && / || / | menunggu perintah lanjutan (newline = kelanjutan)
	terhenti := false      // (Fase 41, B-775) penghenti alur terjangkau sudah menyala di daftar ini
	var tumpukan []klausaShell
	var klausaTertunda *klausaShell // klausa yang kondisinya sedang dikumpulkan
	modeKondisi := ""               // "if" / "elif" / "while" / "until"
	kondisiNilai := statusTakDikenal
	tahapFor := "" // "" / "var" / "sesudahVar" / "daftar" / "tungguDo"
	forPakaiIn := false
	forJumlah := 0
	var forTertunda *klausaShell

	// Keadaan satuan daftar semasa (Fase 44, B-792/B-793):
	// tanda peristiwa dan keadaan penghenti/dasar pada
	// titik satuan daftar semasa dimulai (awal daftar,
	// sesudah pemisah daftar, dan saat badan klausa
	// dibuka). Satuan yang diakhiri "&" adalah pekerjaan
	// latar: seluruh akibatnya batal bagi daftar ini.
	tandaPeristiwa := 0
	tandaTerhenti := false
	tandaBerhenti := false
	tandaDasar := jalanPasti
	// Definisi fungsi tertunda: versi definisi hanya
	// dicatat ke p.versi sesudah pengakhir satuannya
	// terbukti BUKAN "&" — definisi yang dilatar-
	// belakangkan tidak pernah tercatat di shell induk.
	var versiTertunda *definisiFungsiShell

	// Keadaan penilaian pola case semasa (Fase 44,
	// B-794): subjek dikumpulkan sebagai kata sampai
	// "in"; pola cabang dikumpulkan sebagai kata dengan
	// token operator "|" sebagai pemisah alternatif.
	var subjekCase []tokenShell
	subjekCaseKotor := false
	subjekCaseDikenal := false
	subjekCaseNilai := ""
	var polaCase []tokenShell
	caseDasar := jalanPasti

	tandaiAwalDaftar := func() {
		tandaPeristiwa = len(peristiwa)
		tandaTerhenti = terhenti
		tandaBerhenti = berhenti
		tandaDasar = dasar
	}
	komitVersiTertunda := func() {
		if versiTertunda != nil {
			p.versi = append(p.versi, *versiTertunda)
			versiTertunda = nil
		}
	}
	// tutupCase menutup keadaan case semasa di "esac":
	// dasar daftar penutup dipulihkan ke titik "case"
	// dibuka — kecuali daftar sudah terhenti (penghenti
	// di cabang hidup menghentikan daftar penutup juga,
	// persis bash).
	tutupCase := func() {
		dalamCase = false
		modePola = false
		lewatiSubjekCase = false
		if !terhenti {
			dasar = caseDasar
			jalanPerintah = caseDasar
		}
		subjekCase = nil
		polaCase = nil
		subjekCaseDikenal = false
	}

	bukaBadanFor := func() {
		var jalanBadan jalanShell
		switch {
		case forPakaiIn && forJumlah == 0:
			jalanBadan = jalanMati // "for i in;" — daftar kosong (B-763)
		case forPakaiIn:
			jalanBadan = forTertunda.jalanKlausa
		default:
			// Tanpa "in": mengiterasi parameter posisi —
			// tak terputuskan statis.
			jalanBadan = longgarkanJalan(forTertunda.jalanKlausa)
		}
		tumpukan = append(tumpukan, *forTertunda)
		forTertunda = nil
		tahapFor = ""
		dasar = jalanBadan
		jalanPerintah = jalanBadan
		tandaiAwalDaftar()
	}

	selesaikan := func() {
		if len(perintah) == 0 {
			return
		}
		kata := perintah
		perintah = nil
		muat, nilai, adaNilai, nama := p.prosesPerintah(kata)
		jalanSelesai = jalanPerintah
		if adaNilai {
			nilaiSelesai = nilai
			adaSelesai = true
		}
		if jalanPerintah != jalanMati {
			if muat {
				peristiwa = append(peristiwa, peristiwaShell{jenis: peristiwaMuat, pos: posPerintah})
			}
			// Penghenti alur (Fase 41, B-775): "exit" /
			// "return" yang terjangkau mematikan sisa
			// daftar ini secara statis dan tercatat
			// sebagai peristiwa. Penghenti LEWAT panggilan
			// fungsi tidak diputuskan di sini — ia
			// diselesaikan sadar urutan saat putaran
			// peristiwa (Fase 42, B-781). Perintah di
			// subshell / elemen pipeline tidak sampai ke
			// sini (prosesPerintah mengosongkan namanya).
			switch {
			case nama == "exit":
				peristiwa = append(peristiwa, peristiwaShell{jenis: peristiwaExit, pos: posPerintah})
				terhenti = true
				berhenti = true
				dasar = jalanMati
				jalanPerintah = jalanMati
			case nama == "return":
				peristiwa = append(peristiwa, peristiwaShell{jenis: peristiwaReturn, pos: posPerintah})
				terhenti = true
				dasar = jalanMati
				jalanPerintah = jalanMati
			case nama != "":
				peristiwa = append(peristiwa, peristiwaShell{jenis: peristiwaPanggil, nama: nama, pos: posPerintah})
			}
		}
		if modeKondisi != "" && adaNilai {
			kondisiNilai = nilai
		}
	}

	for p.pos < len(p.toks) {
		tok := p.toks[p.pos]
		if !tok.kata {
			switch {
			case lewatiSubjekCase:
				// Operator selain newline di wilayah
				// subjek mencemari subjek (Fase 44,
				// B-794): subjek tidak lagi terbukti
				// satu kata harfiah.
				if tok.teks != "\n" {
					subjekCaseKotor = true
				}
				p.pos++
			case modePola:
				// Wilayah pola case: semua token dilewati
				// sampai ')' penutup pola. "|" dicatat
				// sebagai pemisah alternatif pola
				// (Fase 44, B-794).
				if tok.teks == "|" {
					polaCase = append(polaCase, tok)
				}
				if tok.teks == ")" {
					modePola = false
					// Kecocokan cabang dinilai (B-794):
					// cabang yang pasti tak terpilih
					// membuat dasar badannya mati;
					// selain itu dasar penutup case
					// berlaku. Daftar yang sudah
					// terhenti tidak dihidupkan lagi.
					if !terhenti {
						dasarCabang := caseDasar
						if subjekCaseDikenal && !polaCaseMungkinCocok(polaCase, subjekCaseNilai) {
							dasarCabang = jalanMati
						}
						dasar = dasarCabang
						jalanPerintah = dasarCabang
					}
					polaCase = nil
				}
				p.pos++
			case tok.teks == "(":
				// Definisi fungsi? "nama ( ) { … }".
				if len(perintah) == 1 && kedalamanSub == 0 &&
					perintah[0].kata && !perintah[0].takDikenal && !perintah[0].kutipanAwal &&
					polaNamaFungsiShell.MatchString(perintah[0].teks) &&
					p.pos+1 < len(p.toks) && !p.toks[p.pos+1].kata && p.toks[p.pos+1].teks == ")" {
					j := p.pos + 2
					for j < len(p.toks) && !p.toks[j].kata && p.toks[j].teks == "\n" {
						j++
					}
					if j < len(p.toks) && p.toks[j].kata && p.toks[j].teks == "{" {
						nama := perintah[0].teks
						// Definisi hanya dicatat bila
						// perintah definisinya sendiri
						// terjangkau dan bukan elemen
						// pipeline (Fase 42, B-781):
						// definisi di cabang mati atau di
						// subshell pipeline tidak pernah
						// dieksekusi bash. Badannya tetap
						// diurai untuk melewati tokennya.
						terjangkau := jalanPerintah != jalanMati && !perintah[0].pipeline
						posDefinisi := posPerintah
						perintah = nil
						p.pos = j + 1
						idBadan := p.idBerikut
						p.idBerikut++
						evBadan := p.urai(true, idBadan)
						if terjangkau {
							// Pencatatan DITUNDA sampai
							// pengakhir satuan definisi ini
							// terbukti bukan "&" (Fase 44,
							// B-793): definisi yang diakhiri
							// "&" berjalan di subshell latar
							// dan tidak tercatat di induk.
							komitVersiTertunda()
							versiTertunda = &definisiFungsiShell{
								nama: nama, pos: posDefinisi, pemilik: idDaftar,
								idBadan: idBadan, peristiwa: evBadan,
							}
						}
						continue
					}
				}
				// "(" yang bukan definisi membuka satuan
				// subshell baru: definisi tertunda dari
				// satuan sebelumnya terikat di latar depan.
				komitVersiTertunda()
				kedalamanSub++
				p.pos++
			case tok.teks == ")":
				if kedalamanSub > 0 {
					kedalamanSub--
				}
				p.pos++
			case tahapFor == "daftar" || tahapFor == "sesudahVar":
				// Pemisah di kepala "for": ";" / newline
				// mengakhiri daftar nilai; pemisah lain
				// berarti kepala rusak — tinggalkan mesin
				// for dan proses sebagai pemisah biasa.
				if tok.teks == ";" || tok.teks == "\n" {
					tahapFor = "tungguDo"
				} else {
					tahapFor = ""
					forTertunda = nil
					selesaikan()
					jalanPerintah = dasar
				}
				p.pos++
			default:
				// Pemisah perintah: ; \n & && | ||
				if dalamCase && !modePola && len(perintah) == 0 && tok.teks == ";" {
					// ';' kedua dari ';;': kembali ke pola.
					modePola = true
					polaCase = nil
					// Dasar cabang sebelumnya (mungkin
					// mati oleh penilaian pola B-794)
					// dipulihkan ke dasar penutup case —
					// kecuali daftar sudah terhenti.
					if !terhenti {
						dasar = caseDasar
						jalanPerintah = caseDasar
					}
					p.pos++
					continue
				}
				selesaikan()
				if tok.teks == "&" {
					// Satuan yang baru selesai adalah
					// pekerjaan latar "&": ia berjalan
					// di subshell, sehingga SELURUH
					// peristiwa satuannya — pemuat
					// (B-793), panggilan, dan penghenti
					// "exit"/"return" (B-792; Fase 41
					// hanya memulihkan keadaan parser
					// dan meninggalkan peristiwanya) —
					// dibatalkan dari daftar ini,
					// keadaan penghenti/dasar dipulihkan
					// ke tanda awal satuan, dan definisi
					// tertunda satuannya gugur. Tanpa
					// syarat: peristiwa satuan dapat
					// sudah tercatat di pemisah rantai
					// sebelumnya ("||" yang cabang
					// kanannya mati tak menambah apa
					// pun di "&" ini), dan tanda awal
					// satuan adalah batas tepatnya —
					// peristiwa sebelum tanda tak pernah
					// tersentuh.
					peristiwa = peristiwa[:tandaPeristiwa]
					terhenti = tandaTerhenti
					berhenti = tandaBerhenti
					dasar = tandaDasar
					versiTertunda = nil
				} else {
					komitVersiTertunda()
				}
				switch tok.teks {
				case "&&":
					switch {
					case terhenti:
						// Satuan terakhir adalah penghenti
						// alur: rantai sesudahnya mati.
						jalanPerintah = jalanMati
					case adaSelesai:
						jalanPerintah = gerbangDan(jalanSelesai, nilaiSelesai)
					default:
						jalanPerintah = longgarkanJalan(jalanPerintah)
					}
					rantaiTerbuka = true
				case "||":
					switch {
					case terhenti:
						jalanPerintah = jalanMati
					case adaSelesai:
						jalanPerintah = gerbangAtau(jalanSelesai, nilaiSelesai)
					default:
						jalanPerintah = longgarkanJalan(jalanPerintah)
					}
					rantaiTerbuka = true
				case "|":
					if adaSelesai {
						jalanPerintah = jalanSelesai
					}
					rantaiTerbuka = true
				default: // ; \n &
					if tok.teks == "\n" && rantaiTerbuka {
						// Newline tepat sesudah penghubung
						// adalah kelanjutan baris di bash,
						// bukan pemisah daftar.
					} else {
						jalanPerintah = dasar
						rantaiTerbuka = false
					}
				}
				// Pemisah daftar (";", newline yang bukan
				// kelanjutan rantai, "&") menutup satuan
				// daftar semasa: satuan berikutnya mulai
				// dari tanda baru (Fase 44).
				if tok.teks == ";" || tok.teks == "&" ||
					(tok.teks == "\n" && !rantaiTerbuka) {
					tandaiAwalDaftar()
				}
				p.pos++
			}
			continue
		}
		// Token kata.
		if lewatiSubjekCase {
			// Subjek case dikumpulkan (Fase 44, B-794);
			// kata 'in' menutupnya dan wilayah pola
			// dimulai sesudahnya. Subjek hanya terbukti
			// harfiah bila tepat satu kata, tanpa
			// ekspansi tak dikenal, dan tak tercemar
			// operator.
			if tok.teks == "in" && !tok.takDikenal {
				lewatiSubjekCase = false
				if len(subjekCase) == 1 && !subjekCase[0].takDikenal && !subjekCaseKotor {
					subjekCaseDikenal = true
					subjekCaseNilai = subjekCase[0].teks
				}
			} else {
				subjekCase = append(subjekCase, tok)
			}
			p.pos++
			continue
		}
		if modePola {
			// Kata pola case dicatat untuk penilaian
			// kecocokan (Fase 44, B-794) — kecuali esac
			// penutup case: ia hanya pola bila diikuti
			// ')'.
			if tok.teks == "esac" && !tok.takDikenal &&
				!(p.pos+1 < len(p.toks) && !p.toks[p.pos+1].kata && p.toks[p.pos+1].teks == ")") {
				tutupCase()
				p.pos++
				continue
			}
			polaCase = append(polaCase, tok)
			p.pos++
			continue
		}
		// Kepala "for" (Fase 40): variabel, "in", dan daftar
		// nilainya bukan perintah — dikonsumsi mesin tahap
		// sampai "do" membuka badan.
		if tahapFor != "" && kedalamanSub == 0 {
			switch tahapFor {
			case "var":
				tahapFor = "sesudahVar"
				p.pos++
				continue
			case "sesudahVar":
				if tok.teks == "in" && !tok.takDikenal {
					forPakaiIn = true
					tahapFor = "daftar"
					p.pos++
					continue
				}
				// Kepala rusak: tinggalkan mesin for, kata
				// ini diproses sebagai isi biasa.
				tahapFor = ""
				forTertunda = nil
			case "daftar":
				forJumlah++
				p.pos++
				continue
			case "tungguDo":
				if tok.teks == "do" && !tok.takDikenal {
					bukaBadanFor()
					p.pos++
					continue
				}
				// Tanpa "do": buka badan secara defensif,
				// kata ini adalah isi pertamanya.
				bukaBadanFor()
			}
		}
		if len(perintah) == 0 && kedalamanSub == 0 {
			switch {
			case berhentiDiKurung && tok.teks == "}" && kedalamanGrup == 0 && !tok.takDikenal:
				p.pos++
				selesaikan()
				komitVersiTertunda()
				return peristiwa
			case tok.teks == "{" && !tok.takDikenal:
				kedalamanGrup++
				p.pos++
				continue
			case tok.teks == "}" && !tok.takDikenal:
				if kedalamanGrup > 0 {
					kedalamanGrup--
				}
				p.pos++
				continue
			case dalamCase && tok.teks == "esac" && !tok.takDikenal:
				tutupCase()
				p.pos++
				continue
			case tok.teks == "case" && !tok.takDikenal:
				dalamCase = true
				modePola = true
				lewatiSubjekCase = true
				// Keadaan penilaian pola (Fase 44,
				// B-794) dimulai bersih untuk case ini.
				caseDasar = dasar
				subjekCase = nil
				subjekCaseKotor = false
				subjekCaseDikenal = false
				subjekCaseNilai = ""
				polaCase = nil
				p.pos++
				continue
			// Kata pembuka klausa bersyarat (Fase 40,
			// B-763): kondisi dikumpulkan sebagai daftar
			// perintah biasa; "then" / "do" memutuskan
			// keterjangkauan badannya dari nilai kondisi.
			case modeKondisi == "" && tahapFor == "" && !tok.takDikenal &&
				(tok.teks == "if" || tok.teks == "while" || tok.teks == "until"):
				klausaTertunda = &klausaShell{jenis: tok.teks, dasarLuar: dasar, jalanKlausa: jalanPerintah, semuaGagal: true, terhentiSaatBuka: terhenti}
				modeKondisi = tok.teks
				kondisiNilai = statusTakDikenal
				dasar = jalanPerintah
				p.pos++
				continue
			case modeKondisi == "if" && klausaTertunda != nil && !tok.takDikenal && tok.teks == "then":
				selesaikan()
				klausaTertunda.adaSukses = kondisiNilai == statusSukses
				klausaTertunda.semuaGagal = kondisiNilai == statusGagal
				jalanBadan := terapkanKondisi(klausaTertunda.jalanKlausa, kondisiNilai, false)
				if terhenti && !klausaTertunda.terhentiSaatBuka {
					// Penghenti menyala di dalam kondisi
					// klausa ini: badannya tidak berjalan.
					jalanBadan = jalanMati
				}
				tumpukan = append(tumpukan, *klausaTertunda)
				klausaTertunda = nil
				modeKondisi = ""
				dasar = jalanBadan
				jalanPerintah = jalanBadan
				tandaiAwalDaftar()
				p.pos++
				continue
			case (modeKondisi == "while" || modeKondisi == "until") && klausaTertunda != nil && !tok.takDikenal && tok.teks == "do":
				selesaikan()
				jalanBadan := terapkanKondisi(klausaTertunda.jalanKlausa, kondisiNilai, klausaTertunda.jenis == "until")
				if terhenti && !klausaTertunda.terhentiSaatBuka {
					jalanBadan = jalanMati
				}
				tumpukan = append(tumpukan, *klausaTertunda)
				klausaTertunda = nil
				modeKondisi = ""
				dasar = jalanBadan
				jalanPerintah = jalanBadan
				tandaiAwalDaftar()
				p.pos++
				continue
			case modeKondisi == "" && len(tumpukan) > 0 && !tok.takDikenal && tok.teks == "else" &&
				tumpukan[len(tumpukan)-1].jenis == "if":
				selesaikan()
				dasar = jalanElseKlausa(tumpukan[len(tumpukan)-1])
				jalanPerintah = dasar
				tandaiAwalDaftar()
				p.pos++
				continue
			case modeKondisi == "" && len(tumpukan) > 0 && !tok.takDikenal && tok.teks == "elif" &&
				tumpukan[len(tumpukan)-1].jenis == "if":
				selesaikan()
				dasar = jalanElseKlausa(tumpukan[len(tumpukan)-1])
				jalanPerintah = dasar
				tandaiAwalDaftar()
				modeKondisi = "elif"
				kondisiNilai = statusTakDikenal
				p.pos++
				continue
			case modeKondisi == "elif" && len(tumpukan) > 0 && !tok.takDikenal && tok.teks == "then":
				selesaikan()
				k := &tumpukan[len(tumpukan)-1]
				if kondisiNilai == statusSukses {
					k.adaSukses = true
				}
				if kondisiNilai != statusGagal {
					k.semuaGagal = false
				}
				jalanBadan := terapkanKondisi(k.jalanKlausa, kondisiNilai, false)
				modeKondisi = ""
				dasar = jalanBadan
				jalanPerintah = jalanBadan
				tandaiAwalDaftar()
				p.pos++
				continue
			case modeKondisi == "" && tahapFor == "" && !tok.takDikenal && tok.teks == "for":
				forTertunda = &klausaShell{jenis: "for", dasarLuar: dasar, jalanKlausa: jalanPerintah, terhentiSaatBuka: terhenti}
				tahapFor = "var"
				forPakaiIn = false
				forJumlah = 0
				p.pos++
				continue
			case modeKondisi == "" && len(tumpukan) > 0 && !tok.takDikenal &&
				((tok.teks == "fi" && tumpukan[len(tumpukan)-1].jenis == "if") ||
					(tok.teks == "done" && tumpukan[len(tumpukan)-1].jenis != "if")):
				selesaikan()
				k := tumpukan[len(tumpukan)-1]
				tumpukan = tumpukan[:len(tumpukan)-1]
				if terhenti && !k.terhentiSaatBuka {
					// Penghenti alur menyala di dalam badan
					// klausa ini (Fase 41, B-775): daftar
					// penutup ikut berhenti, bukan dipulihkan.
					dasar = jalanMati
					jalanPerintah = jalanMati
					jalanSelesai = jalanMati
				} else {
					dasar = k.dasarLuar
					jalanPerintah = k.jalanKlausa
					jalanSelesai = k.jalanKlausa
				}
				nilaiSelesai = statusTakDikenal
				adaSelesai = true
				rantaiTerbuka = false
				tandaiAwalDaftar()
				p.pos++
				continue
			}
		}
		rantaiTerbuka = false
		tok.subshell = kedalamanSub
		if len(perintah) == 0 {
			posPerintah = p.pos
		}
		perintah = append(perintah, tok)
		p.pos++
	}
	selesaikan()
	komitVersiTertunda()
	return peristiwa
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
// (keputusan sadar di kop berkas ini).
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
