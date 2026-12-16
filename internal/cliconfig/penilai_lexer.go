package cliconfig

import "strings"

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
