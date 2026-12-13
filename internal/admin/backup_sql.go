package admin

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"os"
	"regexp"
	"strings"
)

// Berkas ini memuat pemindai keamanan dump SQL untuk jalur restore
// (audit3 B-045 / V-AU-18). Latar belakangnya: dump yang diunggah operator
// disalurkan ke psql, dan psql mengeksekusi baris yang diawali backslash
// sebagai META-COMMAND klien — termasuk `\ ! <perintah>` yang menjalankan
// perintah OS sebagai user proses gateway. Berkas cadangan adalah artefak
// yang bisa berasal dari mesin lain, jadi isinya TIDAK boleh dipercaya
// mentah-mentah hanya karena yang mengunggah adalah admin terautentikasi.
//
// pindaiDumpSQL menolak dump yang memuat:
//   - meta-command psql apa pun (karakter '\' pada keadaan SQL normal),
//     kecuali dua baris utuh yang diterbitkan pg_dump modern sendiri:
//     `\restrict <kunci>` dan `\unrestrict <kunci>` (keduanya perintah
//     pembatas bawaan psql, tidak mengeksekusi apa pun);
//   - pernyataan COPY ... FROM/TO PROGRAM (eksekusi program OS oleh user
//     server PostgreSQL);
//   - dump terpotong (string/komentar/dollar-quote/COPY tak berujung).
//   - SET standard_conforming_strings mati (B-1905: mendesinkron lexer).
//
// Pemindai memahami keadaan leksikal SQL yang diterbitkan pg_dump: string
// '...', identifier "...", komentar -- dan /* */, string dollar-quote
// ($tag$...$tag$), serta blok data COPY ... FROM stdin yang diakhiri baris
// `\.` — di dalam blok data, backslash adalah data biasa dan dilewatkan.

var (
	// errDumpMetaCommand: dump memuat meta-command psql atau COPY PROGRAM.
	errDumpMetaCommand = errors.New("dump mengandung perintah yang dilarang")
	// errDumpTerpotong: dump berakhir di tengah konstruksi leksikal.
	errDumpTerpotong = errors.New("dump terpotong atau tidak lengkap")
)

var (
	// polaBarisRestrict mencocokkan dua baris meta yang diterbitkan pg_dump
	// versi berpatches keamanan (2025+): `\restrict <kunci>` di awal dump dan
	// `\unrestrict <kunci>` di akhir. Kunci adalah token acak tanpa spasi.
	polaBarisRestrict = regexp.MustCompile(`^\\(?:restrict|unrestrict)\s+\S+$`)
	// polaCopyStdin mencocokkan kepala pernyataan COPY yang datanya mengalir
	// lewat stdin — bentuk satu-satunya yang diterbitkan pg_dump teks.
	polaCopyStdin = regexp.MustCompile(`(?is)^\s*COPY\s+.+\s+FROM\s+stdin\s*$`)
	// polaCopyProgram mencocokkan pernyataan COPY yang mengeksekusi program.
	polaCopyProgram = regexp.MustCompile(`(?is)\bCOPY\b.+\bPROGRAM\b`)
)

// batasStmtPindai membatasi buffer pernyataan yang ditahan untuk deteksi
// COPY berbasis pola atas kerangka utuh. Pernyataan yang lebih panjang
// dari ini TIDAK lagi dianggap "pasti bukan kepala COPY" — untuk tabel
// lebar, kepala COPY yang sah mudah melewati batas ini hanya dari daftar
// kolomnya (B-1312/B-1313). Pernyataan yang melewati buffer dinilai dari
// aliran token kerangkanya (lihat akhirPernyataan): kata pertama COPY
// plus urutan FROM/TO PROGRAM ditolak, dan FROM stdin di ekor pernyataan
// tetap memasang pendingCopy.
const batasStmtPindai = 8192

type keadaanPindai int

const (
	pindaiNormal keadaanPindai = iota
	pindaiStringTunggal
	pindaiIdentifier
	pindaiKomentarBaris
	pindaiKomentarBlok
	pindaiDollar
	pindaiStringEscape // E'...' — backslash meng-escape byte berikut (B-1887)
)

// pindaiDumpSQL memindai seluruh aliran dump dan mengembalikan error pada
// temuan pertama yang dilarang. Lihat komentar berkas untuk kontraknya.
func pindaiDumpSQL(r io.Reader) error {
	p := &pemindaiDump{br: bufio.NewReaderSize(r, 64*1024)}
	return p.jalankan()
}

type pemindaiDump struct {
	br        *bufio.Reader
	keadaan   keadaanPindai
	dollar    string // penanda dollar-quote yang sedang terbuka (mis. "$func$")
	stmt      []byte // akumulasi pernyataan berjalan pada keadaan normal
	stmtPenuh bool

	// Pelacak token kerangka pernyataan berjalan — bahan penilaian untuk
	// pernyataan yang melewati batasStmtPindai. Hanya byte keadaan normal
	// yang juga masuk buffer pernyataan yang diumpankan ke sini, jadi isi
	// string/identifier/komentar tidak pernah terbaca sebagai kata.
	kata          []byte // kata berjalan (dipotong pada kataMaksPindai)
	kataTerpotong bool   // kata berjalan lebih panjang dari potongan
	tokenPertama  string // kata pertama pernyataan ("" bila belum ada)
	tokenSebelum  string // kata sebelum tokenTerakhir
	tokenTerakhir string // kata terakhir yang selesai
	programKetemu bool   // urutan FROM/TO diikuti PROGRAM terlihat

	awalBaris   bool // hanya spasi/tab sejak newline terakhir
	bytePrev    byte // byte normal terakhir (deteksi awalan E'...')
	bytePrev2   byte // byte normal sebelum bytePrev
	pendingCopy bool // kepala COPY ... FROM stdin selesai; data mulai baris berikut

	// literal berjalan (string/identifier/dollar-quote, dipotong 64
	// byte): isi string tidak masuk buffer pernyataan, tetapi nilai
	// SET standard_conforming_strings = 'off' harus terbaca (B-1905).
	literal []byte
	// tokenAwal menahan token berjenis pertama pernyataan (kata
	// kerangka vs literal vs simbol) — bahan deteksi SET/RESET
	// standard_conforming_strings di awal pernyataan. Pemanggilan
	// set_config di mana pun dilacak terpisah oleh rangkaSetConfig
	// sebagai jendela berjalan, jadi padding token tidak melewatinya
	// (W-2 review Neon PR #110).
	unicodeBerikut    bool // U& tepat sebelum '"' — identifier berikutnya U&"..."
	identifierUnicode bool // identifier yang sedang terbuka adalah U&"..."
	literalPenuh      bool // literal berjalan melewati potongan 64 byte
	// tundaUnicode menahan isi U&"..." yang baru tertutup sampai token
	// berikutnya tiba: klausa UESCAPE '<c>' opsional PostgreSQL harus
	// terbaca dulu sebelum escape-nya didekode (W-2c/FP-1).
	tundaUnicode      string
	tundaUnicodePenuh bool
	tundaAda          bool
	tundaUESCAPE      bool // token UESCAPE terbaca, menunggu literal escape
	// kedalamanKomentar melacak sarang komentar blok PostgreSQL
	// (/* /* ... */ */, §4.1.5): penutup pertama hanya menutup
	// sarang terdalam, bukan komentarnya (review Neon #114).
	kedalamanKomentar int
	// sambungEscape menandai literal E'...' yang baru tertutup dan
	// sejak itu hanya whitespace/komentar baris yang lewat: segmen
	// string berikutnya sesudah minimal satu newline adalah
	// sambungan string PostgreSQL (§4.1.2.1) dan mewarisi semantik
	// escape E, walau tanpa awalan E sendiri. Komentar blok memutus
	// sambungan (terbukti di PostgreSQL 16: segmen sesudah /* */
	// kembali string biasa). Tanpa pelacak ini E'a'\n'\''; COPY
	// ... PROGRAM lolos karena segmen kedua terbaca string biasa
	// (backlog Kritis review Neon #115).
	sambungEscape  bool
	sambungNewline bool
	// identBerjalan menandai byte terakhir adalah bagian identifier
	// tak-terkuotasi yang sedang berjalan (ident_start lalu
	// ident_cont PostgreSQL [A-Za-z\200-\377_0-9$]): '$' di dalamnya
	// adalah byte identifier (total$é$, a$$), BUKAN pembuka
	// dollar-quote — membuka pindaiDollar di sana menolak identifier
	// sah (Blacksmith P2 PR #110) dan menelan pernyataan sesudahnya
	// (backlog Kritis Neon #118). Angka tidak memulai identifier,
	// jadi 1$$ tetap angka 1 diikuti dollar-quote $$.
	identBerjalan bool
	tokenAwal     []tokenPindai
	rangkaSetCfg  []rangkaSetConfig
	scsDitolak    bool
}

// jenisTokenPindai membedakan kata kerangka SQL dari literal string dan
// identifier terkuotasi: 'set_config' sebagai data INSERT bukan
// pemanggilan fungsi (false positive W-2).
type jenisTokenPindai int

const (
	tokenKata jenisTokenPindai = iota
	tokenLiteral
	tokenIdentifier
	tokenSimbol
	// tokenLiteralEscape: E'...' — isi mentah sesudah backslash belum
	// terdekode (\x73/\163/\u0073 = 's' di PostgreSQL), jadi tidak
	// boleh memakai jalan pintas "GUC lain" nilaiSetConfig (W-2b).
	tokenLiteralEscape
	// tokenIdentifierUnicode: U&"..." yang gagal didekode (terpotong
	// >64 byte atau escape tidak valid) — fallback fail-closed
	// (W-2b/W-2c). Yang berhasil didekode menjadi tokenIdentifier.
	tokenIdentifierUnicode
)

type tokenPindai struct {
	nilai string // ternormalisasi huruf besar, terpotong spasi tepi
	jenis jenisTokenPindai
	// mentah adalah isi literal apa adanya sebelum normalisasi
	// (hanya untuk tokenLiteral): karakter UESCAPE bersifat
	// case-sensitive di PostgreSQL, jadi 'z' tidak boleh terbaca
	// 'Z' saat mendekode U&"z0073et_config" (W-2d/FP-2).
	mentah string
}

// rangkaSetConfig adalah satu pemanggilan set_config(...) yang sedang
// dilacak argumennya (bertumpuk untuk pemanggilan bersarang).
type rangkaSetConfig struct {
	tahap      int // 0 menunggu '(', 1 argumen pertama, 2 argumen kedua, 3 sisa
	kedalaman  int
	arg1Nilai  string
	arg1Jenis  jenisTokenPindai
	arg1Jumlah int
	arg2Nilai  string
	arg2Jenis  jenisTokenPindai
	arg2Jumlah int
}

func (p *pemindaiDump) jalankan() error {
	p.awalBaris = true
	for {
		if p.pendingCopy {
			if err := p.konsumsiDataCopy(); err != nil {
				return err
			}
			p.pendingCopy = false
			continue
		}
		b, err := p.br.ReadByte()
		if err == io.EOF {
			break
		}
		if err != nil {
			return fmt.Errorf("membaca dump: %w", err)
		}
		if err := p.langkah(b); err != nil {
			return err
		}
	}
	switch p.keadaan {
	case pindaiNormal, pindaiKomentarBaris:
		// B-1368: pernyataan terakhir tanpa ';' wajib dinilai dengan
		// penilaian yang sama seperti pernyataan ber-';' — psql
		// mengeksekusi pernyataan tak berujung di EOF, jadi COPY ...
		// PROGRAM tanpa titik-koma tidak boleh lolos hanya karena
		// akhirPernyataan tidak pernah terpicu.
		if err := p.akhirPernyataan(); err != nil {
			return err
		}
		if p.pendingCopy {
			// Sama seperti jalur ber-';': kepala COPY ... FROM stdin
			// di EOF berarti blok datanya tidak pernah tiba.
			return fmt.Errorf("%w: blok data COPY tidak diakhiri \\.", errDumpTerpotong)
		}
		return nil
	default:
		return fmt.Errorf("%w: aliran berakhir di tengah konstruksi SQL", errDumpTerpotong)
	}
}

// langkah memproses satu byte pada keadaan leksikal saat ini (di luar blok
// data COPY, yang ditangani konsumsiDataCopy).
func (p *pemindaiDump) langkah(b byte) error {
	switch p.keadaan {
	case pindaiStringEscape:
		if b != '\\' && b != '\'' {
			p.catatLiteral(b)
		}
		// String E'...' PostgreSQL: backslash meng-escape byte berikut
		// (\' dan \\ bukan penutup string); '' tetap escape. Tanpa
		// keadaan ini pemindai desinkron dari psql (B-1887). Byte yang
		// di-escape ikut dicatat sebagai isi literal: E'\off' bernilai
		// 'off' di PostgreSQL dan harus terbaca begitu (W-2).
		if b == '\\' {
			if nb, err := p.br.ReadByte(); err == nil {
				p.catatLiteral(nb)
			}
			return nil
		}
		if b == '\'' {
			if nb, ok := p.intip(); ok && nb == '\'' {
				_, _ = p.br.ReadByte()
				p.catatLiteral('\'')
				return nil
			}
			p.keadaan = pindaiNormal
			p.selesaiLiteral(tokenLiteralEscape)
			p.bytePrev, p.bytePrev2 = b, 0
			p.sambungEscape, p.sambungNewline = true, false
		}
		return nil
	case pindaiStringTunggal:
		if b != '\'' {
			p.catatLiteral(b)
		}
		if b == '\'' {
			if nb, ok := p.intip(); ok && nb == '\'' {
				_, _ = p.br.ReadByte() // '' adalah kutip ter-escape, tetap di string
				p.catatLiteral('\'')
				return nil
			}
			p.keadaan = pindaiNormal
			p.selesaiLiteral(tokenLiteral)
			p.bytePrev, p.bytePrev2 = b, 0
			p.sambungEscape, p.sambungNewline = false, false
		}
		return nil
	case pindaiIdentifier:
		if b != '"' {
			p.catatLiteral(b)
		}
		if b == '"' {
			if nb, ok := p.intip(); ok && nb == '"' {
				_, _ = p.br.ReadByte()
				p.catatLiteral('"')
				return nil
			}
			p.keadaan = pindaiNormal
			jenis := tokenIdentifier
			if p.identifierUnicode {
				jenis = tokenIdentifierUnicode
				p.identifierUnicode = false
			}
			p.selesaiLiteral(jenis)
			p.bytePrev, p.bytePrev2 = b, 0
			p.sambungEscape, p.sambungNewline = false, false
		}
		return nil
	case pindaiKomentarBaris:
		if b == '\n' || b == '\r' {
			p.keadaan = pindaiNormal
			// CR tunggal juga mengakhiri komentar baris
			// (non_newline [^\n\r] psqlscan.l; backlog Kritis
			// Neon #118) — tetapi TIDAK membuka awal baris
			// logis psql, jadi \\! sesudahnya tetap meta-command
			// di tengah baris dan ditolak.
			p.awalBaris = b == '\n'
			// Newline penutup komentar adalah pemisah token (B-1369):
			// catat sebagai pemisah, bukan ditelan diam-diam.
			// bytePrev wajib ikut diperbarui: tanpa itu THEN--x\nE'...'
			// membaca bytePrev2 huruf terakhir THEN dan E'...' keliru
			// masuk string biasa (pra-eksis B-1887, review Neon #112).
			p.bytePrev2, p.bytePrev = p.bytePrev, b
			if p.sambungEscape {
				p.sambungNewline = true
			}
			p.catatByte(b)
		}
		return nil
	case pindaiKomentarBlok:
		// Komentar blok PostgreSQL bersarang (§4.1.5): /* di dalam
		// komentar membuka sarang baru dan */ hanya menutup sarang
		// terdalam. Tanpa pelacak kedalaman, /* /* */ ' */ ; COPY
		// ... PROGRAM lolos karena pemindai keluar komentar di */
		// pertama padahal psql masih di dalam komentar sampai */
		// kedua (review Neon #114).
		if b == '/' {
			if nb, ok := p.intip(); ok && nb == '*' {
				_, _ = p.br.ReadByte()
				p.kedalamanKomentar++
			}
			return nil
		}
		if b == '*' {
			if nb, ok := p.intip(); ok && nb == '/' {
				_, _ = p.br.ReadByte()
				p.kedalamanKomentar--
				if p.kedalamanKomentar <= 0 {
					p.kedalamanKomentar = 0
					p.keadaan = pindaiNormal
					// Penutup komentar adalah pemisah token (B-1369);
					// bytePrev ikut diperbarui (THEN/*c*/E'...' — #112).
					p.bytePrev2, p.bytePrev = p.bytePrev, ' '
					p.catatByte(' ')
				}
			}
		}
		return nil
	case pindaiDollar:
		// Isi dollar-quote dicatat sebagai literal: argumen
		// set_config($$standard_conforming_strings$$, $$off$$, ...)
		// harus terbaca nilainya (W-2). Badan fungsi $$...$$ yang
		// panjang hanya tertahan 64 byte pertama, cukup untuk nilai
		// yang dinilai.
		if b == '$' && p.cocokPenanda(p.dollar) {
			p.keadaan = pindaiNormal
			p.dollar = ""
			p.selesaiLiteral(tokenLiteral)
			// Penutup $tag$ mengakhiri literal string, bukan byte
			// lanjutan identifier: '$' di bytePrev membuat
			// isByteIdentifier(bytePrev2) benar saat E'...'
			// menyusul tepat sesudahnya ($$x$$E'\''), sehingga
			// string escape keliru terbaca string biasa dan
			// meta-command sesudahnya tertelan (W-2e, Neon #115).
			p.bytePrev, p.bytePrev2 = ' ', 0
			p.sambungEscape, p.sambungNewline = false, false
			return nil
		}
		p.catatLiteral(b)
		return nil
	}

	// Keadaan normal.
	if b == '\n' {
		// Newline mengakhiri identifier: tanpa reset ini, $$ di
		// awal baris berikutnya tertelan sebagai lanjutan
		// identifier baris sebelumnya dan tidak membuka
		// dollar-quote (W-2f Neon #119 / Blacksmith P2).
		p.identBerjalan = false
		p.awalBaris = true
		// bytePrev wajib diperbarui (THEN\nE'...' — #112).
		p.bytePrev2, p.bytePrev = p.bytePrev, b
		if p.sambungEscape {
			p.sambungNewline = true
		}
		p.catatByte(b)
		return nil
	}
	if b == '\r' && p.sambungEscape {
		// CR tunggal juga newline bagi sambungan string
		// (whitespace_with_newline PostgreSQL; terbukti PG 16).
		p.sambungNewline = true
	}
	if adalahByteAwalIdentifier(b) || (p.identBerjalan && adalahByteLanjutanIdentifier(b)) {
		p.identBerjalan = true
		p.awalBaris = false
		p.sambungEscape, p.sambungNewline = false, false
		p.bytePrev2 = p.bytePrev
		p.bytePrev = b
		p.tambahStmt(b)
		if len(p.kata) < kataMaksPindai {
			p.kata = append(p.kata, b)
		} else {
			p.kataTerpotong = true
		}
		return nil
	}
	p.identBerjalan = false
	if b != ' ' && b != '\t' && b != '\r' {
		if b == '\\' {
			p.sambungEscape, p.sambungNewline = false, false
			return p.tanganiBackslash()
		}
		if p.awalBaris {
			p.awalBaris = false
		}
	}
	switch b {
	case '\'':
		if p.sambungEscape && p.sambungNewline {
			// Segmen sambungan E'a'\n'...' mewarisi semantik
			// escape segmen pertamanya (Neon #115).
			p.keadaan = pindaiStringEscape
			p.sambungEscape, p.sambungNewline = false, false
		} else if (p.bytePrev == 'E' || p.bytePrev == 'e') && !isByteIdentifier(p.bytePrev2) {
			p.keadaan = pindaiStringEscape
			// Awalan E bukan token tersendiri: jangan dorong "E" ke
			// aliran token sebelum literalnya, atau indeks nilai
			// SET ... = E'off' bergeser dan lolos (W-2).
			if n := len(p.kata); n > 0 && (p.kata[n-1] == 'E' || p.kata[n-1] == 'e') {
				p.kata = p.kata[:n-1]
			}
		} else {
			p.keadaan = pindaiStringTunggal
			p.sambungEscape, p.sambungNewline = false, false
		}
	case '"':
		p.sambungEscape, p.sambungNewline = false, false
		p.keadaan = pindaiIdentifier
		p.identifierUnicode = p.unicodeBerikut
		p.unicodeBerikut = false
	case '-':
		if nb, ok := p.intip(); ok && nb == '-' {
			_, _ = p.br.ReadByte()
			p.keadaan = pindaiKomentarBaris
			// Penanda & isi komentar TIDAK masuk buffer pernyataan: blok
			// komentar pg_dump selalu mendahului kepala COPY, dan satu
			// karakter '-' yang bocor akan menggagalkan pola COPY.
			// Tetapi komentar adalah pemisah token yang sah di
			// PostgreSQL (B-1369): catat SATU byte pemisah sebagai
			// gantinya, supaya kata sebelum dan sesudah komentar tidak
			// menyatu (FROM/**/PROGRAM, FROM--x\nPROGRAM).
			p.bytePrev2, p.bytePrev = ' ', ' '
			p.catatByte(' ')
			return nil
		}
	case '/':
		if nb, ok := p.intip(); ok && nb == '*' {
			_, _ = p.br.ReadByte()
			// Komentar blok MEMUTUS sambungan string (terbukti
			// PostgreSQL 16), berbeda dari komentar baris.
			p.sambungEscape, p.sambungNewline = false, false
			p.keadaan = pindaiKomentarBlok
			p.kedalamanKomentar = 1
			// Pemisah token, sama seperti komentar baris (B-1369).
			p.bytePrev2, p.bytePrev = ' ', ' '
			p.catatByte(' ')
			return nil
		}
	case '$':
		p.sambungEscape, p.sambungNewline = false, false
		tag, ok, err := p.bacaPenandaDollar()
		if err != nil {
			return err
		}
		if ok {
			p.keadaan = pindaiDollar
			p.dollar = tag
			p.catatByte(b)
			return nil
		}
	case '&':
		// U&"..." identifier ter-escape Unicode (W-2b): U tunggal
		// tepat sebelum &" bukan token tersendiri — buang dari kata
		// berjalan agar tidak menggeser indeks tokenAwal, tandai
		// identifier berikutnya. Kata lebih panjang (fooU&) adalah
		// identifier + operator, bukan awalan U&.
		if len(p.kata) == 1 && (p.kata[0] == 'U' || p.kata[0] == 'u') {
			if nb, ok := p.intip(); ok && nb == '"' {
				p.kata = p.kata[:0]
				p.unicodeBerikut = true
			}
		}
	case ';':
		p.sambungEscape, p.sambungNewline = false, false
		if err := p.akhirPernyataan(); err != nil {
			return err
		}
		p.bytePrev2, p.bytePrev = p.bytePrev, b
		p.unicodeBerikut = false
		return nil
	}
	if b != ' ' && b != '\t' && b != '\r' && b != '\f' && b != '\v' {
		p.sambungEscape, p.sambungNewline = false, false
	}
	p.bytePrev2 = p.bytePrev
	p.bytePrev = b
	p.catatByte(b)
	return nil
}

func isByteIdentifier(b byte) bool {
	return adalahByteLanjutanIdentifier(b)
}

// adalahByteAwalIdentifier: ident_start PostgreSQL
// [A-Za-z\200-\377_] (scan.l/psqlscan.l). Byte non-ASCII >= 0x80
// memulai identifier, jadi éE adalah satu identifier dan ' sesudahnya
// membuka string biasa, bukan E'...' (backlog Kritis Neon #118).
func adalahByteAwalIdentifier(b byte) bool {
	return b == '_' || b >= 0x80 ||
		(b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z')
}

// adalahByteLanjutanIdentifier: ident_cont PostgreSQL
// [A-Za-z\200-\377_0-9$].
func adalahByteLanjutanIdentifier(b byte) bool {
	return adalahByteAwalIdentifier(b) || b == '$' ||
		(b >= '0' && b <= '9')
}

// tanganiBackslash dipanggil saat '\' muncul pada keadaan SQL normal. Satu-
// satunya bentuk yang sah dalam dump pg_dump adalah baris utuh
// \restrict/\unrestrict, dan hanya di awal baris logis.
func (p *pemindaiDump) tanganiBackslash() error {
	if !p.awalBaris {
		return fmt.Errorf("%w: meta-command psql di tengah baris", errDumpMetaCommand)
	}
	// Baca sisa baris untuk memeriksa daftar-izinkan.
	sisa, _ := p.br.ReadString('\n')
	baris := "\\" + strings.TrimRight(sisa, "\r\n")
	if polaBarisRestrict.MatchString(strings.TrimSpace(baris)) {
		p.awalBaris = true
		p.bytePrev2, p.bytePrev = 0, '\n'
		return nil
	}
	return fmt.Errorf("%w: meta-command psql %q", errDumpMetaCommand, potongBaris(baris))
}

// akhirPernyataan mengevaluasi pernyataan yang baru ditutup ';' — atau
// pernyataan terakhir yang ditutup EOF (B-1368, dipanggil jalankan).
// Pernyataan yang muat di buffer dinilai dengan pola atas kerangka utuh
// (perilaku historis). Pernyataan yang melewati buffer (stmtPenuh)
// dinilai dari aliran tokennya: hanya pernyataan yang diawali kata COPY
// yang menjadi urusan pemindai — FROM/TO PROGRAM di mana pun sesudahnya
// ditolak (B-1312), dan FROM stdin sebagai dua kata terakhir memasang
// pendingCopy (B-1313). Pernyataan panjang bukan COPY lolos, sama
// seperti sebelumnya.
func (p *pemindaiDump) akhirPernyataan() error {
	defer func() {
		p.stmt = p.stmt[:0]
		p.stmtPenuh = false
		p.kata = p.kata[:0]
		p.kataTerpotong = false
		p.tokenPertama = ""
		p.tokenSebelum = ""
		p.tokenTerakhir = ""
		p.programKetemu = false
		p.literal = p.literal[:0]
		p.literalPenuh = false
		p.tundaUnicode = ""
		p.tundaUnicodePenuh = false
		p.tundaAda = false
		p.tundaUESCAPE = false
		p.kedalamanKomentar = 0
		p.sambungEscape = false
		p.sambungNewline = false
		p.identBerjalan = false
		p.tokenAwal = p.tokenAwal[:0]
		p.rangkaSetCfg = p.rangkaSetCfg[:0]
		p.scsDitolak = false
	}()
	p.selesaiKata()
	p.selesaikanTundaUnicode()
	// B-1905: SET/set_config standard_conforming_strings mati membuat
	// psql memperlakukan \' sebagai escape di string biasa,
	// mendesinkron pemindai ini yang mengasumsikan perilaku on.
	// pg_dump sah selalu menulis = on; bentuk mati ditolak eksplisit
	// alih-alih melacak keadaan sesi di lexer. Dinilai dari urutan
	// token awal supaya padding pernyataan panjang tidak melewatinya,
	// dan kemunculan di dalam string/komentar tidak memicu (isi
	// string hanya masuk sebagai token literal, bukan kerangka SET).
	if p.scsDitolak || scsMatiDariToken(p.tokenAwal) {
		return fmt.Errorf("%w: SET standard_conforming_strings mati", errDumpMetaCommand)
	}
	if p.stmtPenuh {
		if p.tokenPertama == "COPY" {
			if p.programKetemu {
				return fmt.Errorf("%w: pernyataan COPY ... PROGRAM", errDumpMetaCommand)
			}
			if p.tokenSebelum == "FROM" && p.tokenTerakhir == "STDIN" {
				p.pendingCopy = true
			}
		}
		return nil
	}
	s := string(p.stmt)
	// B-1370: samakan dengan jalur panjang di atas — pola COPY PROGRAM
	// hanya berlaku untuk pernyataan yang kata pertamanya COPY. Tanpa
	// penjaga ini, pernyataan sah yang kebetulan memuat kata "copy"
	// lalu "program" (mis. nama kolom pada CREATE TABLE; keduanya kata
	// tak-terpesan yang diterbitkan pg_dump apa adanya) ditolak keliru.
	if p.tokenPertama == "COPY" && polaCopyProgram.MatchString(s) {
		return fmt.Errorf("%w: pernyataan COPY ... PROGRAM", errDumpMetaCommand)
	}
	if polaCopyStdin.MatchString(s) {
		p.pendingCopy = true
	}
	return nil
}

// konsumsiDataCopy menelan baris-baris data COPY sampai baris penutup `\.`.
// Di dalam blok data, seluruh isi adalah data (backslash termasuk data).
func (p *pemindaiDump) konsumsiDataCopy() error {
	for {
		baris, err := p.br.ReadString('\n')
		if strings.TrimRight(baris, "\r\n") == `\.` {
			p.awalBaris = true
			return nil
		}
		if err == io.EOF {
			return fmt.Errorf("%w: blok data COPY tidak diakhiri \\.", errDumpTerpotong)
		}
		if err != nil {
			return fmt.Errorf("membaca dump: %w", err)
		}
	}
}

// catatLiteral menahan isi literal berjalan (dipotong 64 byte; nilai yang
// dinilai jauh lebih pendek).
func (p *pemindaiDump) catatLiteral(b byte) {
	if len(p.literal) < 64 {
		p.literal = append(p.literal, b)
	} else {
		p.literalPenuh = true
	}
}

// selesaiLiteral menutup literal yang baru berakhir dan mengumpankannya
// sebagai token berjenis ke aliran token pernyataan. U&"..." ditunda:
// klausa UESCAPE opsional sesudahnya menentukan karakter escape yang
// dipakai mendekodenya (W-2c).
func (p *pemindaiDump) selesaiLiteral(jenis jenisTokenPindai) {
	mentah := string(p.literal)
	penuh := p.literalPenuh
	p.literal = p.literal[:0]
	p.literalPenuh = false
	if jenis == tokenIdentifierUnicode {
		// U&"..." kedua tanpa ( ) , = di antaranya tidak boleh
		// menimpa yang tertunda diam-diam (FP-3): pancarkan dulu
		// yang lama supaya tokennya tidak hilang dari aliran.
		p.selesaikanTundaUnicode()
		p.tundaUnicode = mentah
		p.tundaUnicodePenuh = penuh
		p.tundaAda = true
		p.tundaUESCAPE = false
		return
	}
	nilai := strings.ToUpper(strings.TrimSpace(mentah))
	p.umpanToken(tokenPindai{nilai: nilai, jenis: jenis, mentah: mentah})
}

// selesaikanTundaUnicode memancarkan U&"..." tertunda di akhir
// pernyataan. UESCAPE tanpa literal escape sesudahnya adalah sintaks
// tidak valid di PostgreSQL — ditolak fail-closed.
func (p *pemindaiDump) selesaikanTundaUnicode() {
	if !p.tundaAda {
		return
	}
	if p.tundaUESCAPE {
		p.scsDitolak = true
		p.pancarkanTundaUnicode(0, false)
		return
	}
	p.pancarkanTundaUnicode('\\', true)
}

// pancarkanTundaUnicode mendekode U&"..." tertunda dengan karakter
// escape esc menjadi tokenIdentifier biasa, sehingga nama tabel/
// fungsi biasa tidak membuka rangka set_config (FP-1) dan
// U&"#0073et_config" UESCAPE '#' terbaca SET_CONFIG (W-2c). Isi
// terpotong >64 byte atau escape tidak valid: fallback fail-closed
// tokenIdentifierUnicode lama.
func (p *pemindaiDump) pancarkanTundaUnicode(esc rune, dekode bool) {
	mentah, penuh := p.tundaUnicode, p.tundaUnicodePenuh
	p.tundaUnicode = ""
	p.tundaUnicodePenuh = false
	p.tundaAda = false
	p.tundaUESCAPE = false
	if dekode && !penuh {
		if hasil, ok := dekodeIdentifierUnicode(mentah, esc); ok {
			p.umpanTokenLangsung(tokenPindai{nilai: strings.ToUpper(hasil), jenis: tokenIdentifier})
			return
		}
	}
	p.umpanTokenLangsung(tokenPindai{
		nilai: strings.ToUpper(strings.TrimSpace(mentah)),
		jenis: tokenIdentifierUnicode,
	})
}

// dekodeIdentifierUnicode mendekode urutan escape PostgreSQL pada
// U&"...": <esc>XXXX (4 hex), <esc>+XXXXXX (6 hex), dan <esc><esc>
// (karakter escape literal). Escape lain, codepoint 0/surrogate/
// di atas U+10FFFF, atau hex tak lengkap tidak valid.
func dekodeIdentifierUnicode(s string, esc rune) (string, bool) {
	var b strings.Builder
	runes := []rune(s)
	for i := 0; i < len(runes); i++ {
		if runes[i] != esc {
			b.WriteRune(runes[i])
			continue
		}
		if i+1 >= len(runes) {
			return "", false
		}
		if runes[i+1] == esc {
			b.WriteRune(esc)
			i++
			continue
		}
		jumlah := 4
		awal := i + 1
		if runes[awal] == '+' {
			jumlah = 6
			awal++
		}
		if awal+jumlah > len(runes) {
			return "", false
		}
		var cp rune
		for _, h := range runes[awal : awal+jumlah] {
			var d rune
			switch {
			case h >= '0' && h <= '9':
				d = h - '0'
			case h >= 'a' && h <= 'f':
				d = h - 'a' + 10
			case h >= 'A' && h <= 'F':
				d = h - 'A' + 10
			default:
				return "", false
			}
			cp = cp*16 + d
		}
		if cp == 0 || cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF) {
			return "", false
		}
		b.WriteRune(cp)
		i = awal + jumlah - 1
	}
	return b.String(), true
}

// karakterUESCAPE memvalidasi literal sesudah kata UESCAPE: tepat satu
// karakter selain digit hex, '+', kutip, atau whitespace (PostgreSQL
// §4.1.1). Yang diperiksa isi MENTAH literal, bukan nilai ternormalisasi:
// escape huruf kecil 'g'..'z' sah dan case-sensitive, jadi 'z' yang
// ter-ToUpper menjadi 'Z' tidak akan pernah cocok dengan urutan
// z0073 di dalam U&"..." (W-2d/FP-2). E'...' ditolak fail-closed:
// isinya belum terdekode (E'\z' / E'\x7a' bisa menyembunyikan
// karakter escape sebenarnya). Literal terpotong >64 byte otomatis
// gagal karena panjang mentahnya 64, bukan 1.
func karakterUESCAPE(t tokenPindai) (rune, bool) {
	if t.jenis != tokenLiteral {
		return 0, false
	}
	runes := []rune(t.mentah)
	if len(runes) != 1 {
		return 0, false
	}
	c := runes[0]
	if c == '+' || c == '\'' || c == '"' ||
		c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\f' || c == '\v' ||
		(c >= '0' && c <= '9') ||
		(c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F') {
		return 0, false
	}
	return c, true
}

// umpanToken mencatat satu token berjenis: token awal pernyataan untuk
// penilaian SET/RESET, dan pelacak pemanggilan set_config berjalan di
// seluruh pernyataan (tanpa batas jumlah token, W-2).
func (p *pemindaiDump) umpanToken(t tokenPindai) {
	// Token pertama sesudah U&"..." tertunda bisa jadi klausa
	// UESCAPE '<c>' — konsumsi di sini, jangan umpankan ke rangka
	// set_config (itulah celah W-2c: rangka dibuang sebelum '(').
	if p.tundaAda {
		if !p.tundaUESCAPE && t.jenis == tokenKata && t.nilai == "UESCAPE" {
			p.tundaUESCAPE = true
			return
		}
		if p.tundaUESCAPE {
			if esc, ok := karakterUESCAPE(t); ok {
				p.pancarkanTundaUnicode(esc, true)
				return
			}
			// UESCAPE tanpa literal escape sah: sintaks tidak
			// valid di PostgreSQL, tolak fail-closed lalu proses
			// token ini seperti biasa.
			p.scsDitolak = true
			p.pancarkanTundaUnicode(0, false)
		} else {
			p.pancarkanTundaUnicode('\\', true)
		}
	}
	p.umpanTokenLangsung(t)
}

func (p *pemindaiDump) umpanTokenLangsung(t tokenPindai) {
	if len(p.tokenAwal) < 8 {
		p.tokenAwal = append(p.tokenAwal, t)
	}
	// Umpankan dulu ke rangka yang sudah terbuka (token ini bagian dari
	// argumennya), baru buka rangka baru bila token ini kata set_config
	// kerangka — literal 'set_config' sebagai data tidak memicu.
	for i := range p.rangkaSetCfg {
		p.langkahSetConfig(&p.rangkaSetCfg[i], t)
	}
	// Buang rangka yang sudah selesai (tahap -1).
	hidup := p.rangkaSetCfg[:0]
	for _, r := range p.rangkaSetCfg {
		if r.tahap >= 0 {
			hidup = append(hidup, r)
		}
	}
	p.rangkaSetCfg = hidup
	if ((t.jenis == tokenKata || t.jenis == tokenIdentifier) && t.nilai == "SET_CONFIG") ||
		t.jenis == tokenIdentifierUnicode {
		// U&"..." yang gagal didekode ikut membuka rangka
		// fail-closed (W-2b); yang terdekode menjadi
		// tokenIdentifier biasa dan hanya membuka rangka bila
		// namanya benar SET_CONFIG (W-2c/FP-1).
		p.rangkaSetCfg = append(p.rangkaSetCfg, rangkaSetConfig{})
	}
}

// langkahSetConfig memajukan satu rangka pemanggilan set_config.
// Penilaian konservatif (W-2): panggilan hanya lolos bila argumen
// pertama literal tunggal yang BUKAN standard_conforming_strings, atau
// argumen kedua literal tunggal bernilai hidup eksplisit. Ekspresi,
// concat, dan identifier sebagai argumen pertama yang menyentuh SCS
// tidak bisa dibuktikan aman dari lexer, jadi ditolak.
func (p *pemindaiDump) langkahSetConfig(r *rangkaSetConfig, t tokenPindai) {
	switch r.tahap {
	case 0: // menunggu '('
		if t.jenis == tokenSimbol && t.nilai == "(" {
			r.tahap, r.kedalaman = 1, 1
		} else {
			r.tahap = -1 // set_config sebagai nama kolom, bukan panggilan
		}
	case 1, 2: // argumen pertama / kedua
		if t.jenis == tokenSimbol {
			switch t.nilai {
			case "(":
				r.kedalaman++
				p.catatArgSetConfig(r, t)
				return
			case ")":
				r.kedalaman--
				if r.kedalaman == 0 {
					if r.tahap == 2 {
						p.nilaiSetConfig(r)
					}
					r.tahap = -1
					return
				}
				p.catatArgSetConfig(r, t)
				return
			case ",":
				if r.kedalaman == 1 {
					if r.tahap == 1 {
						r.tahap = 2
					} else {
						p.nilaiSetConfig(r)
						r.tahap = 3
					}
					return
				}
			}
		}
		p.catatArgSetConfig(r, t)
	case 3: // sisa argumen, hanya lacak kedalaman
		if t.jenis == tokenSimbol {
			if t.nilai == "(" {
				r.kedalaman++
			} else if t.nilai == ")" {
				r.kedalaman--
				if r.kedalaman == 0 {
					r.tahap = -1
				}
			}
		}
	}
}

func (p *pemindaiDump) catatArgSetConfig(r *rangkaSetConfig, t tokenPindai) {
	if r.tahap == 1 {
		if r.arg1Jumlah == 0 {
			r.arg1Nilai, r.arg1Jenis = t.nilai, t.jenis
		}
		r.arg1Jumlah++
	} else if r.tahap == 2 {
		if r.arg2Jumlah == 0 {
			r.arg2Nilai, r.arg2Jenis = t.nilai, t.jenis
		}
		r.arg2Jumlah++
	}
}

func (p *pemindaiDump) nilaiSetConfig(r *rangkaSetConfig) {
	if r.arg1Jumlah == 1 && r.arg1Jenis == tokenLiteral &&
		r.arg1Nilai != "STANDARD_CONFORMING_STRINGS" {
		return // menyentuh GUC lain, bukan urusan pemindai
	}
	if r.arg2Jumlah == 1 && (r.arg2Jenis == tokenLiteral || r.arg2Jenis == tokenLiteralEscape) &&
		nilaiSCSHidup(r.arg2Nilai) {
		return
	}
	p.scsDitolak = true
}

// nilaiSCSHidup adalah allowlist nilai hidup eksplisit. pg_dump sah
// menulis on; prefiks boolean PostgreSQL untuk mati (f/fa/fal/fals/n/
// of) dan bentuk lain (DEFAULT, ekspresi) tidak ada di daftar ini,
// jadi tertolak tanpa perlu mengenali tiap ejaan mati (W-2).
func nilaiSCSHidup(v string) bool {
	return v == "ON" || v == "TRUE" || v == "YES" || v == "1"
}

// scsMatiDariToken menilai token awal pernyataan bentuk
// SET [LOCAL|SESSION] standard_conforming_strings [TO|=] <nilai> dan
// RESET standard_conforming_strings: hanya nilai hidup eksplisit yang
// lolos (allowlist, W-2). Nama GUC boleh kata kerangka atau identifier
// terkuotasi; nilai boleh kata atau literal.
func scsMatiDariToken(token []tokenPindai) bool {
	if len(token) == 0 || token[0].jenis != tokenKata {
		return false
	}
	namaSCS := func(t tokenPindai) bool {
		// U&"..." fail-closed (W-2b): nilainya belum terdekode
		// (\0073 = 's'), jadi di posisi nama GUC diperlakukan sama
		// seperti namaSCS — hanya nilai hidup eksplisit yang lolos.
		if t.jenis == tokenIdentifierUnicode {
			return true
		}
		return (t.jenis == tokenKata || t.jenis == tokenIdentifier) &&
			t.nilai == "STANDARD_CONFORMING_STRINGS"
	}
	if token[0].nilai == "RESET" {
		return len(token) > 1 && namaSCS(token[1])
	}
	if token[0].nilai != "SET" {
		return false
	}
	i := 1
	if i < len(token) && token[i].jenis == tokenKata &&
		(token[i].nilai == "LOCAL" || token[i].nilai == "SESSION") {
		i++
	}
	if i >= len(token) || !namaSCS(token[i]) {
		return false
	}
	i++
	if i < len(token) && ((token[i].jenis == tokenKata && token[i].nilai == "TO") ||
		(token[i].jenis == tokenSimbol && token[i].nilai == "=")) {
		i++
	}
	if i >= len(token) {
		return true
	}
	v := token[i]
	return !((v.jenis == tokenKata || v.jenis == tokenLiteral || v.jenis == tokenLiteralEscape) &&
		nilaiSCSHidup(v.nilai))
}

// catatByte mencatat satu byte keadaan normal: masuk buffer pernyataan
// (selama belum penuh) dan mengumpan pelacak token kerangka.
func (p *pemindaiDump) catatByte(b byte) {
	p.tambahStmt(b)
	if adalahByteKata(b) {
		if len(p.kata) < kataMaksPindai {
			p.kata = append(p.kata, b)
		} else {
			p.kataTerpotong = true
		}
		return
	}
	p.selesaiKata()
	if b == '(' || b == ')' || b == ',' || b == '=' {
		p.umpanToken(tokenPindai{nilai: string(b), jenis: tokenSimbol})
		return
	}
	// Simbol lain (. + - * / dll.) mengakhiri peluang klausa UESCAPE
	// sesudah U&"..." tertunda: UESCAPE adalah unreserved keyword,
	// jadi U&"tabel".uescape dan U&"kolom" + uescape adalah SQL sah
	// yang tidak boleh terbaca sebagai klausa (FP-3). Hanya pada
	// keadaan normal — pembuka string UESCAPE '#', komentar, dan
	// dollar-quote mengubah keadaan sebelum catatByte dan tidak
	// boleh memutus tunda — dan bukan '&' awalan U&"..." berikutnya
	// (yang lama dipancarkan selesaiLiteral identifier baru).
	if p.keadaan == pindaiNormal &&
		b != ' ' && b != '\t' && b != '\r' && b != '\n' && b != '\f' && b != '\v' &&
		!(b == '&' && p.unicodeBerikut) {
		p.selesaikanTundaUnicode()
	}
}

// kataMaksPindai membatasi kata yang ditahan pelacak token; kata kunci
// yang dinilai (COPY/FROM/TO/PROGRAM/STDIN) jauh lebih pendek, jadi kata
// yang melewati potongan ini pasti bukan salah satunya.
const kataMaksPindai = 32

func adalahByteKata(b byte) bool {
	return b == '_' ||
		('a' <= b && b <= 'z') ||
		('A' <= b && b <= 'Z') ||
		('0' <= b && b <= '9')
}

// selesaiKata menutup kata berjalan dan memperbarui jendela token
// pernyataan: kata pertama, dua kata terakhir, dan deteksi urutan
// FROM/TO → PROGRAM. Kata terpotong tidak mungkin kata kunci dan
// dicatat sebagai token kosong.
func (p *pemindaiDump) selesaiKata() {
	if len(p.kata) == 0 && !p.kataTerpotong {
		return
	}
	w := ""
	if !p.kataTerpotong {
		w = strings.ToUpper(string(p.kata))
	}
	if p.tokenPertama == "" {
		p.tokenPertama = w
	}
	p.umpanToken(tokenPindai{nilai: w, jenis: tokenKata})
	if w == "PROGRAM" && (p.tokenTerakhir == "FROM" || p.tokenTerakhir == "TO") {
		p.programKetemu = true
	}
	p.tokenSebelum = p.tokenTerakhir
	p.tokenTerakhir = w
	p.kata = p.kata[:0]
	p.kataTerpotong = false
}

func (p *pemindaiDump) tambahStmt(b byte) {
	if len(p.stmt) >= batasStmtPindai {
		p.stmtPenuh = true
		return
	}
	p.stmt = append(p.stmt, b)
}

func (p *pemindaiDump) intip() (byte, bool) {
	bs, err := p.br.Peek(1)
	if err != nil || len(bs) == 0 {
		return 0, false
	}
	return bs[0], true
}

// cocokPenanda melaporkan apakah aliran tepat sesudah byte '$' yang baru
// dibaca memuat sisa penanda dollar-quote (tag tanpa '$' pembuka), dan bila
// ya mengonsumsinya. p.dollar berbentuk "$tag$".
func (p *pemindaiDump) cocokPenanda(tag string) bool {
	sisa := tag[1:] // "tag$" — '$' pembuka sudah terbaca
	bs, err := p.br.Peek(len(sisa))
	if err != nil || string(bs) != sisa {
		return false
	}
	_, _ = p.br.Discard(len(sisa))
	return true
}

// batasTagDollar membatasi panjang tag dollar-quote yang dikenali.
// PostgreSQL sendiri tidak membatasi (psqlscan.l dolq_start/dolq_cont),
// tetapi tag pg_dump selalu pendek ($$/$function$/$_$); tag yang
// melewati batas ini ditolak fail-closed alih-alih tidak dikenali —
// tag tak dikenali membuat ' di dalam dollar-quote keliru membuka
// string biasa dan menelan pernyataan sesudahnya (Neon #115).
const batasTagDollar = 8192

// bacaPenandaDollar mencoba membaca penanda dollar-quote sesudah '$' yang
// baru dibaca: $$ atau $tag$ dengan tag beraturan psqlscan.l
// (dolq_start [A-Za-z\200-\377_], dolq_cont ditambah digit — byte
// non-ASCII >= 0x80 sah, mis. $é$). Mengembalikan penanda lengkap
// ("$tag$") dan mengonsumsi sisanya dari aliran bila cocok. Parameter
// posisi ($1) BUKAN dollar-quote dan tidak dicocokkan. Tag sah yang
// melewati batasTagDollar mengembalikan error fail-closed.
func (p *pemindaiDump) bacaPenandaDollar() (string, bool, error) {
	bs, err := p.br.Peek(batasTagDollar + 1)
	if err != nil && len(bs) == 0 {
		return "", false, nil
	}
	if bs[0] == '$' {
		_, _ = p.br.Discard(1)
		return "$$", true, nil
	}
	for i := 0; i < len(bs); i++ {
		c := bs[i]
		if c == '$' {
			if i == 0 {
				return "", false, nil
			}
			tag := "$" + string(bs[:i]) + "$"
			_, _ = p.br.Discard(i + 1)
			return tag, true, nil
		}
		if !(c == '_' || c >= 0x80 ||
			('a' <= c && c <= 'z') || ('A' <= c && c <= 'Z') ||
			(i > 0 && '0' <= c && c <= '9')) {
			return "", false, nil
		}
	}
	if len(bs) > batasTagDollar {
		// Seluruh jendela intip adalah byte tag sah tanpa '$'
		// penutup: tag melewati batas. Jangan tebak — tolak.
		return "", false, fmt.Errorf("%w: tag dollar-quote melewati %d byte", errDumpMetaCommand, batasTagDollar)
	}
	return "", false, nil
}

// potongBaris membatasi panjang baris yang dikutip ke pesan error/log.
func potongBaris(s string) string {
	const maks = 40
	if len(s) > maks {
		return s[:maks] + "…"
	}
	return s
}

// barisPenandaSelesaiDump adalah baris komentar penutup yang diterbitkan
// pg_dump di akhir setiap dump teks yang utuh (pada pg_dump berpatches
// keamanan, baris \unrestrict mengikutinya). Ia adalah satu-satunya
// penanda kelengkapan yang dibawa format dump itu sendiri.
const barisPenandaSelesaiDump = "-- PostgreSQL database dump complete"

// jendelaEkorDump membatasi pemeriksaan penanda selesai ke ekor berkas:
// penanda hanya sah bila muncul dekat akhir (sesudahnya pg_dump hanya
// menaruh baris komentar penutup dan \unrestrict). Penanda yang muncul
// jauh di tengah berkas tidak membuktikan berkas itu utuh.
const jendelaEkorDump = 32 << 10

// periksaPenandaSelesaiDump memastikan berkas dump di path memuat
// penanda penyelesaian pg_dump di ekornya (Putaran #48).
//
// Latar belakangnya: pemindai isi (pindaiDumpSQL) hanya menolak dump
// yang berakhir di tengah konstruksi leksikal. Dump yang TERPOTONG RAPI
// di batas pernyataan — unduhan atau penyalinan yang terputus tepat
// sesudah satu blok COPY selesai — lolos pemindai dan psql, lalu
// tertukar masuk sebagai restore "berhasil" padahal data tabel-tabel
// sesudah titik potong hilang senyap (terbukti live: tabel users
// kosong sesudah restore atas dump yang berakhir rapi sesudah COPY
// schema_migrations). Penanda selesai adalah garis pertahanan untuk
// kelas kerusakan itu: dump tanpa penanda di ekornya ditolak sebagai
// terpotong (errDumpTerpotong), sama seperti dump tak berujung.
//
// Konsekuensi yang disengaja: dump yang dibuat dengan opsi
// pg_dump --no-comments tidak memuat penanda dan ikut tertolak —
// ekspor resmi Route-X (panel maupun skrip server) tidak memakai opsi
// itu dan selalu memuat penanda.
func periksaPenandaSelesaiDump(path string) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return err
	}
	var mulai int64
	if info.Size() > jendelaEkorDump {
		mulai = info.Size() - jendelaEkorDump
	}
	if _, err := f.Seek(mulai, io.SeekStart); err != nil {
		return err
	}
	isi, err := io.ReadAll(f)
	if err != nil {
		return err
	}
	for _, baris := range strings.Split(string(isi), "\n") {
		if strings.TrimRight(baris, " \t\r") == barisPenandaSelesaiDump {
			return nil
		}
	}
	return fmt.Errorf("%w: penanda selesai dump tidak ditemukan di akhir berkas", errDumpTerpotong)
}

// polaSetTransactionTimeout mengenali baris tunggal "SET transaction_timeout
// = ...;" persis seperti yang diterbitkan pg_dump di pembuka dump.
var polaSetTransactionTimeout = regexp.MustCompile(`(?i)^\s*set\s+transaction_timeout\s*=`)

// siapkanBerkasRestore menyalin dump hasil spool ke berkas efektif yang
// diserahkan ke psql, sambil membuang baris pembuka yang tidak dikenal
// server tujuan.
//
// Masalahnya (terbukti di CI): pg_dump 17+ menerbitkan baris
// "SET transaction_timeout = 0;" di pembuka dump, tetapi GUC
// transaction_timeout baru ada di server PostgreSQL 17 — di server yang
// lebih lama baris itu adalah ERROR, dan dengan ON_ERROR_STOP restore gugur
// sebelum pernyataan pertama. Client pg_dump/psql di mesin gateway boleh
// lebih baru daripada servernya (runner CI, image Docker, host campuran),
// jadi jalur restore tidak boleh mengasumsikan keduanya seversi.
//
// Membuang baris itu aman di semua versi: satu-satunya nilai yang pernah
// diterbitkan pg_dump adalah 0 (tanpa batas), yang juga merupakan nilai
// bawaan server. Penyaringan HANYA berlaku di wilayah pembuka dump (baris
// kosong, komentar --, SET ..., set_config, \restrict) — begitu pernyataan
// isi pertama muncul, seluruh sisa berkas disalin apa adanya, sehingga
// baris serupa di dalam badan fungsi tidak pernah tersentuh.
func siapkanBerkasRestore(pathSpool string) (string, error) {
	src, err := os.Open(pathSpool)
	if err != nil {
		return "", err
	}
	defer src.Close()

	dst, err := os.CreateTemp("", "routex-restore-efektif-*.sql")
	if err != nil {
		return "", err
	}
	pathDst := dst.Name()
	selesai := false
	defer func() {
		_ = dst.Close()
		if !selesai {
			_ = os.Remove(pathDst)
		}
	}()

	br := bufio.NewReaderSize(src, 64*1024)
	bw := bufio.NewWriterSize(dst, 64*1024)
	pembuka := true
	for {
		baris, errBaca := br.ReadString('\n')
		if baris != "" {
			buang := false
			if pembuka {
				trim := strings.TrimSpace(baris)
				switch {
				case trim == "" || strings.HasPrefix(trim, "--"):
					// Masih pembuka.
				case polaSetTransactionTimeout.MatchString(baris):
					buang = true
				case polaPembukaDump.MatchString(baris):
					// SET/set_config/\restrict lain: masih pembuka.
				default:
					pembuka = false
				}
			}
			if !buang {
				if _, err := bw.WriteString(baris); err != nil {
					return "", err
				}
			}
		}
		if errBaca == io.EOF {
			break
		}
		if errBaca != nil {
			return "", errBaca
		}
	}
	if err := bw.Flush(); err != nil {
		return "", err
	}
	if err := dst.Close(); err != nil {
		return "", err
	}
	selesai = true
	return pathDst, nil
}

// polaPembukaDump mengenali baris-baris pembuka lain yang diterbitkan
// pg_dump sebelum pernyataan isi pertama: SET <guc> ..., pemanggilan
// set_config, serta \restrict dari pg_dump berpatches keamanan.
var polaPembukaDump = regexp.MustCompile(`(?i)^\s*(set\s+|select\s+pg_catalog\.set_config\(|\\restrict\s)`)
