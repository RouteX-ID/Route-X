package cliconfig

// deteksiBOMNonUTF8 mengenali tanda urutan byte (BOM) pengkodean
// non-UTF-8 di awal berkas (B-477): UTF-16LE/BE dan UTF-32LE/BE.
// Mengembalikan nama pengkodeannya, atau "" bila tidak ada — BOM
// UTF-8 BUKAN temuan fungsi ini (ia artefak penyunting yang
// ditangani jalur B-310/B-344/B-374 dengan membuangnya).
func deteksiBOMNonUTF8(data []byte) string {
	switch {
	case len(data) >= 4 && data[0] == 0xFF && data[1] == 0xFE && data[2] == 0x00 && data[3] == 0x00:
		return "UTF-32LE"
	case len(data) >= 4 && data[0] == 0x00 && data[1] == 0x00 && data[2] == 0xFE && data[3] == 0xFF:
		return "UTF-32BE"
	case len(data) >= 2 && data[0] == 0xFF && data[1] == 0xFE:
		return "UTF-16LE"
	case len(data) >= 2 && data[0] == 0xFE && data[1] == 0xFF:
		return "UTF-16BE"
	}
	return ""
}

// deteksiUTF16TanpaBOM mengenali berkas UTF-16 yang TIDAK membawa
// BOM (B-522): teks yang hurufnya mayoritas Latin/ASCII terkode
// UTF-16LE menaruh NUL di posisi GANJIL tiap pasangan byte,
// UTF-16BE di posisi GENAP. deteksiBOMNonUTF8 tidak melihat berkas
// seperti ini sama sekali, dan isinya lalu terbaca sebagai "teks
// UTF-8" yang nama terkelolanya tak terbaca.
//
// Dua jalur bukti berjalan berurutan:
//
//  1. Jalur klasik B-531 (perilaku terkunci test): setiap BYTE NUL
//     memilih paritasnya sendiri di SELURUH data — karakter U+xx00
//     menyumbang tepat satu suara lawan (tidak lagi veto seperti
//     klasifikasi per-pasangan versi pertama), karakter U+0000
//     menyumbang satu suara ke dua paritas (menetralkan dirinya),
//     dan karakter polos di atas U+00FF tidak memilih. Vonis per
//     orientasi menuntut bukti minimal 4 byte NUL pada paritasnya,
//     dominasi ≥2:1 atas paritas lawan, dan kerapatan ≥1/4 dari
//     seluruh pasangan.
//
//  2. Jalur proporsional B-541/B-547 (klasifikasi hasil DEKODE per
//     orientasi, lihat nilaiOrientasiUTF16): jalur klasik gugur
//     pada berkas yang BUKTI strukturalnya kuat tetapi suara
//     NUL-nya encer — berkas pendek yang hanya mengumpulkan 3
//     suara, dan nilai yang didominasi karakter astral (emoji,
//     CJK ekstensi) yang dalam hitungan byte mentah terbaca
//     sebagai suara lawan atau mengencerkan kerapatan di bawah
//     1/4. Klasifikasi dekode menetralkan keduanya: pasangan
//     pengganti (surrogate) yang sah dinilai NETRAL sebagai satu
//     karakter astral, bukan dua suara mentah. Orientasi menyala
//     bila dekodenya memuat ≥3 karakter Latin/struktural
//     termasuk '=', dan karakter Latinnya mendominasi >2:1 atas
//     karakter U+xx00 DAN atas karakter cacat (B-563: cacat
//     proporsional, bukan lagi syarat bebas-cacat) — bukti
//     berbentuk teks .env, bukan ambang suara mentah.
//
// KUALIFIKASI AMBANG (koreksi redaksi atas klaim versi B-531 yang
// menyatakan teks Latin "selalu" memenuhi jalur klasik — klaim
// itu GUGUR di Putaran Bersih #11): berkas yang bukti struktural
// Latinnya kurang dari 3 karakter, yang tidak memuat '=', yang
// rasio Latin:anti-nya TIDAK melebihi 2:1 (batasnya ketat: tepat
// 2:1, 5:3, atau lebih rendah semuanya lolos — bukan hanya dua
// rasio contoh itu), yang cacatnya mencapai separuh Latinnya
// (B-563: cacat kini proporsional, bukan veto — satu cacat di
// antara ≥3 Latin tidak memveto, tetapi dominasi cacat tetap
// menggugurkan), atau yang pasangan NUL-gandanya rapat (≥1/4)
// tetap LOLOS dari kedua jalur — itu batas bukti yang disengaja,
// bukan janji deteksi total. BATAS CAMPURAN ORIENTASI (B-564,
// keputusan induk: batas sah): janji detektor mencakup berkas
// yang ADALAH satu pengkodean (termasuk yang salah label),
// BUKAN sambungan byte dua pengkodean — sambungan seimbang
// UTF-16LE + UTF-16BE (dan urutan baliknya) menghasilkan dekode
// simetris di kedua orientasi dan LOLOS dari semua jalur;
// berkas seperti itu bukan pengkodean sah mana pun dan tak
// dihasilkan penyunting mana pun. Label orientasi (B-556)
// diambil dari klasifikasi dekode: label klasik hanya
// dipertahankan bila dekode orientasinya masuk akal sebagai
// teks .env; bila hanya orientasi lawan yang masuk akal, label
// lawan yang dipakai (berkas LE yang didominasi U+0100 dulu
// berlabel BE karena byte mentahnya meniru paritas BE); bila
// keduanya tidak masuk akal, label netral "UTF-16" — vonisnya
// tetap penolakan, hanya nama orientasinya yang tidak dikarang.
// Label netral lahir dari jalur klasik (B-556) ATAU dari cabang
// "kedua orientasi layak" di bawah (B-568): cabang itu HIDUP —
// pasangan surrogate Latin-1 (hi U+00D8–U+00DB, lo U+00DC–
// U+00DF) di satu orientasi membentuk pasangan surrogate sah
// di orientasi lawan, sehingga kedua sisi layak bersamaan
// (konstruksi 6 pasang byte 3D 00 D8 00 DC 00 00 3D 00 D8 00 DC
// → LE dan BE sama-sama {latin:3 anti:1 cacat:0} layak).
// Klaim lama "cabang mati" beserta bukti aritmetikanya
// ("setiap unit Latin selalu anti di lawan") GUGUR — bukti
// itu mengabaikan pasangan surrogate yang dihitung NETRAL
// dan memakan dua unit.
//
// Gerbang arah sebaliknya (toleransi B-507) tetap mutlak: berkas
// UTF-8 sah yang memuat NUL TERISOLASI/TERSEBAR di baris
// tak-terkelola tidak boleh tertolak. NUL tersebar tidak pernah
// mencapai bukti minimal + dominasi + kerapatan jalur klasik, dan
// dekode orientasi mana pun atasnya memuat karakter cacat atau
// kekurangan bukti Latin/'=' untuk jalur proporsional. Pola UTF-8
// yang tertolak BUKAN hanya NUL rapat satu-paritas yang bit-per-bit
// identik dengan UTF-16 asli — klaim "hanya" itu GUGUR (B-583):
// dua pola NUL-rapat sintetis ikut tertolak jalur klasik padahal
// python-dotenv membaca kunci terkelolanya dengan benar, jadi
// penolakan ini salah-tolak yang disengaja (BATAS SAH — perbaikan
// jalur klasik ditunda karena risiko regresi atas perilaku
// terkunci B-531 lebih besar daripada dampak pola sintetis yang
// tak ada di .env nyata):
// (a) NUL tiap 3 byte pada offset 3,6,9,… (stride-3 fase-0,
// 60 byte huruf + baris kunci); CATATAN Fase 27: grid
// stride-3 literal TIDAK terreproduksi — tiga variannya
// (offset 3,6,9,…; 0,3,6,…; `ab\0` berulang) semuanya diam
// dari det16, karena NUL stride-3 selang-seling paritas
// pasangan sehingga dominasi 2:1 jalur klasik tak pernah
// tercapai; konstruksi PB14 yang sesungguhnya memicu det16
// hampir pasti grid `abc\0` (sisipan tiap 3 huruf).
// (b) Pola `abc\0` berulang (NUL tiap 4 byte, fase
// byte-ke-2-pasangan): NUL-nya jatuh pada posisi ganjil tiap
// pasangan sehingga jalur klasik LE menyala, dan labelnya
// jatuh netral "UTF-16" karena tak satu pun dekode orientasi
// masuk akal sebagai teks .env (tak ada '=' mandiri).
// (c) Pola NUL stride-genap (B-602, perluasan B-583(b) yang
// didokumentasikan Fase 28): stride 2/4/6/8 × semua fase,
// panjang 96 dan 120 byte — 40/40 ditolak jalur klasik
// (label sering netral "UTF-16" karena tak satu pun dekode
// masuk akal); stride ganjil 3/5/7: 0/30 ditolak (NUL
// selang-seling paritas). Batasnya tajam: stride-8 fase-1
// lolos HANYA bila '=' menimpa satu posisi NUL — NUL tinggal
// 11 dari minimum klasik 12 (len 96), 14 dari 15 (len 120);
// '=' di luar grid tetap ditolak. Mekanismenya SAMA dengan
// (b): NUL rapat satu paritas.
// Klaim UnicodeDecodeError total pun hanya benar untuk isi
// non-ASCII: berkas yang semua byte-nya < 0x80 dibaca dotenv
// tanpa eksepsi (lihat gerbang pasca-sunting B-578).
// B-601 (BATAS SAH, kajian Fase 28 — BUKAN perbaikan):
// tepat 3 NUL liar sudah memicu jalur proporsional (fuzz
// Round #15: 24/300 berkas ditolak; rekonstruksi 63 byte,
// kerapatan 4,76%, dan 714 byte, 0,42% — keduanya
// {latin:3 anti:0 cacat:0}). Lantai kerapatan ~1/16 yang
// diusulkan TIDAK DAPAT memisahkan pemicu itu dari UTF-16
// sungguhan yang encer: "A="+50×中 berkerapatan 2,83% dan
// "CATATAN="+100×中 4,13% — lebih rendah dari pemicu K1 —
// dengan penilaian orientasi yang IDENTIK; "A="+20×中
// (6,52%) hanya 0,27 poin di atas lantai. Lantai mana pun
// yang memblokir K1 juga memblokir UTF-16 CJK-encer itu dan
// mengubahnya dari penolakan jujur menjadi sukses-bohong.
// Perilaku ini dipertahankan dengan sengaja (fail-closed).
// Pasangan NUL-ganda yang RAPAT (≥1/4
// pasangan) menandai pola UTF-32 tanpa BOM atau biner padat NUL,
// bukan UTF-16 teks — di luar vonis fungsi ini (UTF-32 dinilai
// deteksiUTF32TanpaBOM; bentuk ber-BOM tertangkap
// deteksiBOMNonUTF8).
func deteksiUTF16TanpaBOM(data []byte) string {
	n := len(data) / 2 // pasangan byte utuh yang dinilai
	if n < 4 {
		return ""
	}
	var nulGanjil, nulGenap, ganda int
	for i := 0; i < n; i++ {
		a, b := data[2*i], data[2*i+1]
		if a == 0 {
			nulGenap++
		}
		if b == 0 {
			nulGanjil++
		}
		if a == 0 && b == 0 {
			ganda++
		}
	}
	if ganda*4 >= n {
		return ""
	}
	// Jalur proporsional didahulukan: buktinya berbentuk teks
	// hasil dekode, lebih spesifik daripada suara byte mentah,
	// dan labelnya selalu orientasi yang terbukti dari dekode.
	le := nilaiOrientasiUTF16(data, n, true)
	be := nilaiOrientasiUTF16(data, n, false)
	// Cabang pertama switch di bawah adalah cabang HIDUP
	// (B-568): kedua orientasi BISA layak bersamaan — pasangan
	// surrogate Latin-1 (hi U+00D8–U+00DB, lo U+00DC–U+00DF)
	// di satu orientasi membentuk pasangan surrogate sah di
	// orientasi lawan, karena pasangan surrogate yang sah
	// dihitung NETRAL dan memakan dua unit. Konstruksi 6 pasang
	// byte 3D 00 D8 00 DC 00 00 3D 00 D8 00 DC → LE dan BE
	// sama-sama {latin:3 anti:1 cacat:0} layak (skala 2 juga).
	// Vonisnya netral "UTF-16": berkasnya bukan satu
	// orientasi yang terbukti, dan vonisnya tetap penolakan.
	// Klaim lama "cabang mati" beserta bukti aritmetikanya
	// GUGUR di Putaran Bersih #13 — jangan hapus cabang ini
	// berdasar klaim itu: penghapusan mengubah label berkas
	// sejenis dari netral menjadi LE/BE.
	switch {
	case le.layak() && be.layak():
		return "UTF-16"
	case le.layak():
		return "UTF-16LE"
	case be.layak():
		return "UTF-16BE"
	}
	// NUL di posisi ganjil = byte tinggi UTF-16LE; genap = BE.
	klasik := ""
	if nulGanjil >= 4 && nulGanjil >= 2*nulGenap+1 && nulGanjil*4 >= n {
		klasik = "UTF-16LE"
	} else if nulGenap >= 4 && nulGenap >= 2*nulGanjil+1 && nulGenap*4 >= n {
		klasik = "UTF-16BE"
	}
	if klasik == "" {
		return ""
	}
	// B-556: label klasik dari suara mentah bisa menunjuk
	// orientasi yang salah (dominasi karakter di atas U+00FF
	// membalik paritas suara). Pertahankan hanya bila dekode
	// orientasinya masuk akal; bila hanya lawan yang masuk akal,
	// pakai label lawan; bila tidak ada, label netral.
	masukAkalKlasik := (klasik == "UTF-16LE" && le.masukAkal()) || (klasik == "UTF-16BE" && be.masukAkal())
	if masukAkalKlasik {
		return klasik
	}
	if klasik == "UTF-16LE" && be.masukAkal() {
		return "UTF-16BE"
	}
	if klasik == "UTF-16BE" && le.masukAkal() {
		return "UTF-16LE"
	}
	return "UTF-16"
}

// penilaianOrientasiUTF16 adalah hasil klasifikasi unit-unit
// hasil dekode satu orientasi (LE atau BE) atas data yang sama.
type penilaianOrientasiUTF16 struct {
	latin         int  // ASCII tercetak + \t\r\n + Latin-1 (U+00A0–U+00FF)
	anti          int  // U+xx00: dalam orientasi lawan terbaca sebagai NUL paritas lawan
	cacat         int  // kontrol non-struktural + surrogate tak berpasangan
	adaSamaDengan bool // '=' struktural .env hadir dalam dekode
}

// masukAkal: dekode orientasi ini menyerupai teks .env —
// memuat bukti Latin struktural termasuk '=', dan karakter
// Latinnya mendominasi >2:1 atas karakter cacat (B-563).
// Syarat cacat==0 versi lama adalah veto satu karakter: satu
// U+0085 (NEL) atau satu surrogate yatim di EOF menggugurkan
// vonis atas berkas yang selebihnya teks .env sah. Kini cacat
// dinilai proporsional seperti kelas Anti (Fase 23): satu cacat
// di antara ≥3 karakter Latin tidak lagi memveto; dekode yang
// cacatnya mencapai separuh Latinnya tetap tidak masuk akal.
func (p penilaianOrientasiUTF16) masukAkal() bool {
	return p.latin >= 3 && p.adaSamaDengan && p.latin > 2*p.cacat
}

// layak: masuk akal DAN karakter Latin mendominasi >2:1 atas
// karakter U+xx00 — syarat vonis jalur proporsional (B-541/B-547).
func (p penilaianOrientasiUTF16) layak() bool {
	return p.masukAkal() && p.latin > 2*p.anti
}

// nilaiOrientasiUTF16 mendekode n pasangan byte sebagai unit
// UTF-16 orientasi yang diminta dan mengklasifikasikan tiap unit.
// Pasangan surrogate yang sah (satu karakter astral) dihitung
// NETRAL dan memakan dua unit: dalam hitungan byte mentah jalur
// klasik, unit rendah surrogate (U+DC00–U+DFFF) terbaca sebagai
// suara lawan dan unit tingginya mengencerkan kerapatan —
// keduanya artefak pengkodean, bukan bukti orientasi.
func nilaiOrientasiUTF16(data []byte, n int, le bool) penilaianOrientasiUTF16 {
	unit := func(i int) uint16 {
		if le {
			return uint16(data[2*i]) | uint16(data[2*i+1])<<8
		}
		return uint16(data[2*i])<<8 | uint16(data[2*i+1])
	}
	var p penilaianOrientasiUTF16
	for i := 0; i < n; i++ {
		u := unit(i)
		switch {
		case u >= 0xD800 && u <= 0xDBFF:
			// Surrogate tinggi: sah hanya berpasangan dengan
			// surrogate rendah tepat sesudahnya.
			if i+1 < n {
				if v := unit(i + 1); v >= 0xDC00 && v <= 0xDFFF {
					i++ // karakter astral: netral, dua unit
					continue
				}
			}
			p.cacat++
		case u >= 0xDC00 && u <= 0xDFFF:
			p.cacat++ // surrogate rendah yatim
		case u == '=':
			p.latin++
			p.adaSamaDengan = true
		case u >= 0x20 && u <= 0x7E, u == '\t', u == '\r', u == '\n', u >= 0xA0 && u <= 0xFF:
			p.latin++
		case u >= 0x100 && u&0xFF == 0:
			p.anti++
		case u >= 0x01 && u <= 0x08, u == 0x0B, u == 0x0C, u >= 0x0E && u <= 0x1F, u >= 0x7F && u <= 0x9F:
			p.cacat++
		default:
			// Netral: U+0000 dan karakter BMP lain di atas U+00FF
			// yang bukan U+xx00 (CJK, simbol, dsb.) — sah dalam
			// teks .env asing, tidak memilih orientasi.
		}
	}
	return p
}

// deteksiUTF32TanpaBOM mengenali berkas UTF-32 yang TIDAK membawa
// BOM dari pola NUL per-4-byte-nya (B-548): karakter Latin/ASCII
// terkode UTF-32LE menaruh NUL pada residu byte 1, 2, dan 3 tiap
// grup 4 byte (residu 3 SELALU NUL — titik kode di atas U+FFFFFF
// tidak ada), UTF-32BE simetris pada residu 0, 1, 2 (residu 0
// selalu NUL). Jangkar residu itu menoleransi tepat SATU grup
// menyimpang (B-570: nol[3] >= g-1, bukan == g): satu byte
// jangkar yang rusak (0x00→0x01) tidak boleh mematikan seluruh
// detektor — berkasnya satu byte dari UTF-32 sah dan tetap
// tidak bisa dibaca Hermes; dua grup menyimpang tetap lolos
// (batas tertulis). deteksiUTF16TanpaBOM sengaja melepaskan
// pola ini
// lewat penjaga NUL-ganda rapatnya. Syarat residu pendamping
// (≥3/4 grup "terjelaskan") menuntut byte kedua-tertinggi juga
// mayoritas terjelaskan — teks Latin memenuhinya (titik kode
// < U+10000); pola UTF-16 yang dibaca per-4-byte tidak:
// UTF-16LE ASCII menaruh NUL hanya pada separuh residu yang
// dituntut UTF-32LE, UTF-16BE simetris, dan UTF-8 realistis
// tidak pernah menaruh NUL pada SEMUA grup di satu residu pun.
// Grup TERJELASKAN bila residu pendampingnya NUL (karakter BMP)
// ATAU membentuk skalar astral sah (B-562): karakter astral
// (≥ U+10000) menaruh byte bukan-NUL pada residu pendamping —
// byte itu nilai byte kedua-tertinggi skalarnya sendiri, bukan
// bukti melawan UTF-32. LE: byte2 0x01–0x10 dengan byte3 NUL
// (nilai 0x10000–0x10FFFF); BE simetris byte1 0x01–0x10 dengan
// byte0 NUL. Tanpa penghitungan ini berkas UTF-32 yang
// fraksi astralnya di atas 1/4 lolos (residu pendamping jatuh
// di bawah ambang 3/4). Mengembalikan nama pengkodean, label
// netral "UTF-32" bila kedua orientasi menyala (pola simetris
// karangan), atau "" bila bukan UTF-32 tanpa BOM.
func deteksiUTF32TanpaBOM(data []byte) string {
	g := len(data) / 4 // grup 4 byte utuh yang dinilai
	if g < 4 {
		return ""
	}
	var nol [4]int
	var astralLE, astralBE int // grup yang residu pendampingnya
	// membentuk skalar astral sah (B-562), bukan NUL
	for i := 0; i < g; i++ {
		for r := 0; r < 4; r++ {
			if data[4*i+r] == 0 {
				nol[r]++
			}
		}
		if data[4*i+3] == 0 && data[4*i+2] >= 0x01 && data[4*i+2] <= 0x10 {
			astralLE++
		}
		if data[4*i] == 0 && data[4*i+1] >= 0x01 && data[4*i+1] <= 0x10 {
			astralBE++
		}
	}
	// B-570: jangkar UNANIM (== g) diganti toleransi satu grup
	// (>= g-1) — satu byte jangkar rusak mematikan det32
	// sepenuhnya dan Configure sukses-bohong atas .env UTF-32.
	le := nol[3] >= g-1 && (nol[2]+astralLE)*4 >= 3*g
	be := nol[0] >= g-1 && (nol[1]+astralBE)*4 >= 3*g
	switch {
	case le && be:
		return "UTF-32"
	case le:
		return "UTF-32LE"
	case be:
		return "UTF-32BE"
	}
	return ""
}

// koreksiLabelBayanganUTF16 (B-581) mengoreksi label det32 yang
// membayangi berkas UTF-16 sungguhan: bila det32 menyala atas
// berkas yang det16-nya juga menyala, DAN penjelasan residu
// pendamping det32 didominasi karakter kontrol — bukan NUL/astral
// murni — berkas itu dicurigai bayangan UTF-16 dan label det16
// yang dipakai. Mengembalikan label koreksi, atau "" bila tidak
// ada koreksi (label det32 dipertahankan).
//
// Mekanisme bayangan: dalam UTF-16LE, residu pendamping det32
// (byte 2 tiap grup) adalah byte-rendah tiap karakter ganjil;
// bila karakter-karakter itu didominasi \n/\t/\r, det32
// menghitung byte 0x09–0x0D sebagai "skalar astral sah" (bidang
// 9–13) dan jangkar terpenuhi. Dalam UTF-32 sungguhan, byte
// pendamping 0x09–0x0D berarti skalar bidang 9–13 — bidang yang
// TAK BERPENGHUNI dalam teks nyata (tak ditetapkan Unicode);
// skalar astral nyata yang umum (emoji, CJK ekstensi, U+10000+)
// memakai byte 0x01–0x02 (bidang 1–2) atau 0x10 (bidang 16).
// Karena itu penjelasan "kontrol" didefinisikan SEMPIT — byte
// pendamping 0x09–0x0D dengan jangkar NUL — bukan seluruh
// 0x01–0x10: definisi longgar akan mengklasifikasi emoji
// (byte 0x01) sebagai kontrol dan menghidupkan kembali
// salah-label B-569.
//
// Syarat koreksi (ketiganya harus terpenuhi — fail-closed ke
// label det32 bila satu pun tidak):
//
//  1. det32 menamai SATU orientasi (LE/BE). Label netral
//     "UTF-32" (kedua orientasi menyala) tidak dikoreksi:
//     berkasnya simetris dan tak ada satu bayangan yang
//     terbukti.
//  2. det16 juga menyala atas berkas yang sama — berkas itu
//     terbaca sebagai teks .env UTF-16 (jalur proporsional
//     atau klasik). Tanpa suara kedua ini, berkas biner yang
//     kebetulan berpola kontrol bisa salah dikoreksi.
//  3. Penjelasan kontrol MENDOMINASI penjelasan pendamping:
//     kontrol > 0 dan kontrol >= NUL dan kontrol >= astral
//     (astral = byte 0x01–0x10 di luar 0x09–0x0D).
//     Ketaksamaan memakai >= agar campuran seimbang
//     (\n dan U+xx00) tetap terkoreksi.
//
// Yang SENGAJA tidak dikoreksi (residu terdokumentasi):
//   - Bayangan lewat penjelasan astral-murni (byte 0x01):
//     berkas UTF-16 yang didominasi U+0100 (Ā) menjelaskan
//     residu lawannya sebagai astral bidang-1 — tak terbedakan
//     dari UTF-32 astral sungguhan oleh kriteria ini; label
//     UTF-32 dipertahankan (penolakan tetap jujur).
//   - Bayangan lewat kontrol di luar 0x09–0x0D (mis. U+0001):
//     tak ada di teks .env nyata; perlakuan yang sama.
//   - Berkas yang det16-nya diam (mis. hanya berisi NUL atau
//     tanpa bukti Latin/'='): tak ada suara kedua, label
//     det32 dipertahankan.
//   - Berkas UTF-32 yang didominasi skalar bidang 9–13
//     sungguhan: bidang itu tak berpenghuni, jadi kasusnya
//     sintetis; bila muncul, labelnya jatuh ke UTF-16.
func koreksiLabelBayanganUTF16(data []byte, enc32 string) string {
	var pendamping, jangkar int // indeks residu dalam grup 4 byte
	switch enc32 {
	case "UTF-32LE":
		pendamping, jangkar = 2, 3
	case "UTF-32BE":
		pendamping, jangkar = 1, 0
	default:
		return ""
	}
	enc16 := deteksiUTF16TanpaBOM(data)
	if enc16 == "" {
		return ""
	}
	g := len(data) / 4
	if g < 4 {
		return ""
	}
	var kontrol, nul, astral int
	for i := 0; i < g; i++ {
		if data[4*i+jangkar] != 0 {
			continue // tanpa jangkar NUL, grup ini bukan penjelasan
		}
		switch b := data[4*i+pendamping]; {
		case b == 0:
			nul++
		case b >= 0x09 && b <= 0x0D:
			kontrol++
		case b >= 0x01 && b <= 0x10:
			astral++
		}
	}
	if kontrol > 0 && kontrol >= nul && kontrol >= astral {
		return enc16
	}
	return ""
}
