package cliconfig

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
