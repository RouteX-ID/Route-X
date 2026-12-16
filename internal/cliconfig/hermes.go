package cliconfig

import "strings"

// pecahHeaderModelHermes mengenali baris header blok `model:`
// tingkat-atas secara TOLERAN (B-277): spasi sebelum titik dua
// (`model :`) dan BOM di awal berkas diterima. Mengembalikan sisa
// teks sesudah titik dua apa adanya ("" untuk peta murni, "# ..."
// untuk header berkomentar, atau nilai skalar) dan ok=false bila
// baris bukan header `model:` tingkat-atas — baris menjorok tidak
// pernah dianggap header.
func pecahHeaderModelHermes(l string) (sisa string, ok bool) {
	teks := strings.TrimPrefix(l, "\ufeff")
	if strings.HasPrefix(teks, " ") || strings.HasPrefix(teks, "\t") {
		return "", false
	}
	idx := strings.Index(teks, ":")
	// B-402: nama kunci dinormalkan dengan normalkanKunciYAML
	// seperti semua pencocok kunci YAML lain di berkas ini —
	// header berkutip ("model": / 'model':) adalah kunci yang
	// sama bagi parser YAML, tetapi perbandingan mentah dulu
	// melewatkannya, jadi blok model: BARU ditambahkan di bawah
	// blok berkutip yang sudah ada dan dokumen berakhir dengan
	// dua blok model yang bertentangan.
	if idx < 0 || normalkanKunciYAML(strings.TrimSpace(teks[:idx])) != "model" {
		return "", false
	}
	return strings.TrimSpace(teks[idx+1:]), true
}

// referensiKunciHermes adalah nilai sub-kunci api_key yang ditulis
// Configure ke config.yaml Hermes sejak B-1273: REFERENSI variabel
// lingkungan yang diselesaikan Hermes sendiri dari ~/.hermes/.env
// saat memuat konfigurasi (resep terverifikasi 9router). Nilai kunci
// TIDAK lagi ditulis ke config.yaml — rumah satu-satunya adalah
// baris OPENAI_API_KEY di .env (0600). Penulis
// (susunBlokModelHermes) dan pemeriksa (verifikasiHasilHermes)
// berbagi konstanta ini agar keduanya tidak bisa berpisah bentuk.
const referensiKunciHermes = "${OPENAI_API_KEY}"

// susunBlokModelHermes memperbarui blok `model:` tingkat-atas di
// config.yaml Hermes ke setelan provider kustom Route-X dengan
// PENGGABUNGAN PER-KUNCI (B-222): sub-kunci terkelola
// (provider/default/base_url/api_mode, dan api_key bila kunci
// efektif ada) ditulis ulang dari nilai Route-X, sedangkan sub-kunci
// LAIN milik pengguna di bawah `model:` dipertahankan apa adanya —
// versi lama membuang seluruh baris menjorok di blok itu setiap
// Configure. Seksi lain di luar blok tidak disentuh. Bentuk skalar
// warisan (`model: "..."`) diganti menjadi blok peta; blok
// ditambahkan di akhir bila belum ada. apiKey non-kosong ditulis
// sebagai baris api_key berisi REFERENSI `${OPENAI_API_KEY}`
// (B-1273; nilai harfiahnya hanya di .env — bentuk B-164 yang
// menanam nilai di blok digantikan sesudah selidik Hermes
// membuktikan bentuk referensi mengautentikasi secara live).
// apiKey yang diterima penulis adalah kunci EFEKTIF (B-215) —
// kunci baru atau kunci
// tersimpan — jadi blok hanya ditulis tanpa kunci bila produk
// memang tidak menyimpan kunci apa pun untuk tool ini; apiKey
// kosong berarti "tidak diubah", sehingga baris api_key lama di
// blok PERTAHANKAN, tidak dihapus.
//
// B-1283/B-1284 (level ALUR, bukan penulis): pertahanan di atas
// hanya berlaku untuk pemanggilan penulis ini secara langsung.
// Alur Configure kini menjalankan selesaikanKunciWarisanHermes
// SEBELUM memanggil penulis bila kunci efektif kosong, sehingga
// api_key warisan tidak pernah mencapai penulis dalam keadaan
// tak terkelola: harfiah pra-B-1273 diadopsi menjadi kunci
// efektif (penulis lalu dipanggil berkunci), referensi yang
// terselesaikan dari .env dipanggil berkunci pula, dan
// referensi menggantung menggagalkan Configure secara jujur.
// Penulis menerima apiKey kosong hanya bila blok warisan tidak
// memuat sub-kunci api_key sama sekali.
//
// B-634 (BATAS SAH — tanpa perubahan perilaku): seperti
// perbaruiYAMLTopLevel, penggantian blok terkelola secara
// inheren MEMBUANG nilai lama apa pun kesahihannya —
// ketidak-sahan yang hanya terletak di dalam blok `model:`
// (atau sub-kunci terkelolanya) yang diganti utuh akan
// "diperbaiki senyap" oleh Configure; ketidak-sahan yang sama
// di luar blok tetap ditolak jujur (lihat test kontrol B-634).
//
// B-635: baris BARU yang ditulis fungsi ini (blok baru,
// sub-kunci tak-terkelola yang dipertahankan, baris kosong
// pemisah, newline penutup) memakai pemisah DOMINAN berkas
// asal, bukan "\n" baku. Baris di luar blok yang dipertahankan
// apa adanya tetap memakai pemisah asalnya sendiri.
func susunBlokModelHermes(existing, target, gwURL, apiKey string) string {
	blok := []string{
		"model:",
		"  provider: custom",
		"  default: " + yamlKutip(target),
		"  base_url: " + yamlKutip(gwURL),
		"  api_mode: chat_completions",
	}
	if apiKey != "" {
		blok = append(blok, "  api_key: "+referensiKunciHermes)
	}
	// Sub-kunci yang ditulis ulang blok di atas; kemunculan lamanya
	// disaring. api_key hanya terkelola bila kunci efektif ada —
	// bila kosong, baris lama dipertahankan (lihat kop fungsi).
	terkelola := map[string]bool{
		"provider": true, "default": true, "base_url": true,
		"api_mode": true, "api_key": apiKey != "",
	}
	// B-588: pecah pada pemisah garis YAML, bukan hanya "\n" —
	// blok `model:` yang terselundup pemisah tersembunyi (di isi
	// skalar blok, di baris komentar, sesudah kutip tertutup)
	// menjadi header yang terlihat dan digabung, bukan
	// diduplikasi (B-590); kunci terkelola terselundup ditulis
	// ulang di tempat, bukan diduplikasi (B-591). Pemisah tiap
	// baris disimpan agar akhir baris asal dipertahankan.
	baris := pecahBarisBerpemisaahYAML(existing)
	// B-635: pemisah garis baris-baris BARU (blok baru,
	// dipertahankan, pemisah kosong, newline penutup) di bawah
	// — pemisah dominan berkas asal.
	pem := pemisahDominanYAML(baris)
	// B-536: baris penanda akhir dokumen "..." (bila ada) MENUTUP
	// dokumen bagi pemuat Hermes — blok `model:` hanya hidup di
	// DALAM dokumen. Versi lama memperlakukan teks sebagai satu
	// hamparan: blok baru untuk config berpenanda TANPA blok model
	// ditempel di akhir teks, yaitu SESUDAH penanda di luar
	// dokumen, dan verifikasi hasil menolaknya ("blok model tidak
	// efektif") atas config yang sah. Kini pemindaian rentang
	// berhenti di penanda, dan blok baru disisipkan SEBELUM
	// penanda (lihat cabang tanpa-rentang di bawah); baris-baris
	// sesudah penanda tidak pernah menjadi isi dokumen.
	// B-550: peta baris yang dimulai DI DALAM skalar terkutip
	// multiline — baris isi nilai tidak boleh dibaca sebagai
	// penanda, header blok, atau batas blok. B-560: peta yang
	// sama kini mencakup isi skalar blok.
	dalam := petaDalamSkalarYAML(teksBarisYAML(baris))
	indeksPenanda := -1
	for i, b := range baris {
		l := b.teks
		if !dalam[i] && barisPenandaAkhirDokumen(l) {
			// B-544/B-559: SETIAP penanda ditulis dalam bentuk
			// kanoniknya, bukan hanya yang pertama — versi lama
			// menormalkan lalu `break`, sehingga penanda kedua+
			// berbentuk tab/tanpa-spasi diteruskan mentah dan
			// lolos penjaga B-543 yang mengecualikannya,
			// sementara verifikasi hanya mengurai dokumen
			// pertama. Penanda di dalam skalar (dalam[i]) adalah
			// isi string dan tidak disentuh.
			baris[i].teks = normalkanBarisPenanda(l)
			if indeksPenanda < 0 {
				indeksPenanda = i
			}
		}
	}
	// Cari SEMUA blok `model:` tingkat-atas beserta rentangnya.
	// B-441: versi lama berhenti di kemunculan PERTAMA dan langsung
	// kembali — blok kedua tertinggal apa adanya dan, sebagai
	// duplikat kunci tingkat-atas yang menang last-wins di parser
	// YAML Hermes, membatalkan seluruh pembaruan blok pertama
	// sementara Configure melaporkan sukses. Kini semua blok
	// digabung menjadi satu.
	//
	// B-481+B-482: header boleh membawa JANGKAR (`model: &m`) dan
	// nilai boleh berbentuk FLOW MAP satu/rentang baris
	// (`model: {default: lama, catatan: x}`) — keduanya bentuk sah
	// YAML yang dulu dibaca sebagai "skalar": blok diganti dan
	// seluruh isi flow map (termasuk kunci tak-terkelola) hilang
	// senyap, dan jangkar yang dirujuk alias `*m` di tempat lain
	// ikut musnah. Kini jangkar dipertahankan pada header blok
	// gabungan dan entri tak-terkelola flow map diurai tingkat-atas
	// lalu dipertahankan sebagai baris blok biasa.
	type rentangBlok struct {
		awal, akhir int
		jangkar     string            // nama jangkar header ("" bila tidak ada)
		aliran      []string          // baris tak-terkelola dari flow map, sudah bentuk blok
		skalar      bool              // B-611: header skalar (bukan peta) — isinya nilai, bukan sub-kunci
		jangkarFlow map[string]string // B-688: jangkar entri terkelola flow map yang dipanen
		// B-697: penanda eksplisit "rentang ini flow map" — aliran
		// bernilai nil secara sah bila SEMUA entri flow terkelola,
		// jadi keputusan cabang tidak boleh bertumpu pada
		// aliran != nil (flow serba-terkelola dulu jatuh ke cabang
		// pindai-blok dan jangkarFlow-nya tidak pernah dibaca).
		alur bool
	}
	var rentang []rentangBlok
	for i, b := range baris {
		l := b.teks
		if indeksPenanda >= 0 && i >= indeksPenanda {
			break // B-536: sesudah penanda = di luar dokumen
		}
		if dalam[i] {
			continue // B-550: isi skalar multiline, bukan header
		}
		sisa, adalah := pecahHeaderModelHermes(l)
		if !adalah {
			continue
		}
		// B-700: properti node header boleh memuat jangkar DAN
		// tag dalam urutan mana pun (`model: !!map &m`,
		// `model: &m !!map`) — pisahPropertiNodeHermes melepaskan
		// keduanya sebelum klasifikasi, supaya header bertag
		// tidak kehilangan jangkarnya dan tidak disalahklasifikasi
		// sebagai header skalar.
		jangkar, inti := pisahPropertiNodeHermes(sisa)
		if strings.HasPrefix(inti, "{") {
			// Flow map: kumpulkan teks sampai kurungnya seimbang
			// (boleh membentang beberapa baris).
			teks := inti
			j := i
			for !flowMapHermesSeimbang(teks) && j+1 < len(baris) {
				j++
				teks += "\n" + baris[j].teks
			}
			barisAliran, jangkarFlow, okFlow := pecahFlowMapHermes(teks, terkelola)
			if !okFlow {
				// Bentuk yang tidak bisa diurai tingkat-atas
				// dengan aman: kembalikan dokumen APA ADANYA —
				// verifikasi hasil akhir akan menolaknya secara
				// jujur (nilai terkelola lama tidak sama dengan
				// nilai Route-X), bukan menebak dan berisiko
				// menghilangkan isi pengguna. B-559: yang
				// dikembalikan adalah baris-baris sesudah
				// normalisasi penanda (gabung pecah-baris itu
				// pulang-pergi persis) — bukan `existing`
				// mentah — supaya penanda kedua+ berbentuk
				// tab/tanpa-spasi tidak ikut lolos mentah di
				// jalur ini.
				return sambungBarisBerpemisaahYAML(baris)
			}
			rentang = append(rentang, rentangBlok{awal: i, akhir: j + 1, jangkar: jangkar, aliran: barisAliran, jangkarFlow: jangkarFlow, alur: true})
			continue
		}
		// B-277: sisa berupa komentar (`model: # catatan`) adalah
		// header PETA, bukan skalar — sub-baris menjorok sesudahnya
		// adalah isi blok lama yang harus digabung per-kunci di
		// bawah.
		if inti != "" && !strings.HasPrefix(inti, "#") {
			// B-611: bentuk skalar — rentangnya SATU segmen nilai
			// (panjangSegmenNilaiYAML), bukan satu baris: nilai
			// multiline (terkutip/polos/blok/aliran) yang dibuka
			// header ini dibuang bersama headernya saat diganti
			// blok, supaya baris lanjutannya tidak tertinggal
			// sebagai baris yatim sesudah blok baru.
			rentang = append(rentang, rentangBlok{awal: i, akhir: i + panjangSegmenNilaiYAML(teksBarisYAML(baris), i), jangkar: jangkar, skalar: true})
			continue
		}
		// Bentuk peta: isi blok adalah baris sesudahnya yang kosong,
		// berindentasi, ATAU komentar — pada kedalaman berapa pun.
		// B-440: komentar kolom-0 di tengah blok dulu MENGHENTIKAN
		// pemindaian, sehingga sub-kunci terkelola sesudahnya
		// tertinggal dan menang last-wins; dalam YAML baris komentar
		// tidak mengakhiri pemetaan. Blok berakhir di baris isi
		// kolom-0 pertama yang bukan komentar.
		j := i + 1
		for j < len(baris) {
			if dalam[j] {
				// B-550: baris isi skalar multiline yang dibuka
				// baris blok ini adalah ISI blok pada kolom berapa
				// pun — ia tidak mengakhiri blok.
				j++
				continue
			}
			sub := baris[j].teks
			trim := strings.TrimSpace(sub)
			if trim == "" || strings.HasPrefix(trim, "#") ||
				strings.HasPrefix(sub, " ") || strings.HasPrefix(sub, "\t") {
				j++
				continue
			}
			break
		}
		rentang = append(rentang, rentangBlok{awal: i, akhir: j, jangkar: jangkar})
	}
	if len(rentang) == 0 {
		if indeksPenanda >= 0 {
			// B-536: belum ada blok model DI DALAM dokumen —
			// sisipkan blok baru tepat sebelum baris penanda,
			// dengan pemisah satu baris kosong seperti jalur
			// tempel-akhir di bawah; penanda dan baris-baris
			// sesudahnya diteruskan utuh. B-635: baris kosong
			// pemisah dan baris blok memakai pemisah dominan
			// berkas asal (dulu "\n" baku — jalur ini
			// mencampur LF ke berkas CRLF).
			kepala := append([]barisYAML(nil), baris[:indeksPenanda]...)
			// Buang baris kosong di ekor kepala (setara
			// TrimRight "\n" jalur lama), lalu satu baris
			// kosong pemisah sebelum blok.
			for len(kepala) > 0 && strings.TrimSpace(kepala[len(kepala)-1].teks) == "" {
				kepala = kepala[:len(kepala)-1]
			}
			hasil := kepala
			if len(hasil) > 0 {
				hasil = append(hasil, barisBaruYAMLDenganPemisah("", pem))
			}
			for _, b := range blok {
				hasil = append(hasil, barisBaruYAMLDenganPemisah(b, pem))
			}
			hasil = append(hasil, baris[indeksPenanda:]...)
			return gabungBarisBerpemisaahYAML(hasil)
		}
		// B-635: tempel-akhir memakai pemisah dominan (dulu
		// "\n" baku — jalur ini mencampur LF ke berkas CRLF).
		hasil := append([]barisYAML(nil), baris...)
		// Buang elemen penutup kosong hasil pecahan (teks ""
		// tanpa pemisah): pemisah baris terakhir sudah
		// menutupnya, atau tidak ada baris sama sekali.
		if len(hasil) > 0 && hasil[len(hasil)-1].teks == "" && hasil[len(hasil)-1].pem == "" {
			hasil = hasil[:len(hasil)-1]
		}
		if len(hasil) > 0 {
			// Tutup baris terakhir yang belum berpemisah
			// dengan pemisah dominan, lalu satu baris kosong
			// pemisah sebelum blok.
			if hasil[len(hasil)-1].pem == "" {
				hasil[len(hasil)-1].pem = pem
			}
			hasil = append(hasil, barisBaruYAMLDenganPemisah("", pem))
		}
		for _, b := range blok {
			hasil = append(hasil, barisBaruYAMLDenganPemisah(b, pem))
		}
		return gabungBarisBerpemisaahYAML(hasil)
	}
	// B-222 + B-440: saring isi SEMUA blok lama — sub-kunci
	// terkelola dibuang (ditulis ulang dari blok baru), sub-kunci
	// lain dipertahankan dan digabung. Baris kosong di EKOR hasil
	// gabungan adalah pemisah ke seksi berikutnya, bukan isi blok:
	// ia diregenerasi satu kali saat penyusunan di bawah agar
	// penggabungan idempoten.
	var dipertahankan []string
	for _, r := range rentang {
		if r.alur {
			// Blok flow map: isinya sudah diurai menjadi baris
			// blok tak-terkelola saat rentang dicari (B-482).
			// B-697: cabang dipilih dari penanda alur, bukan
			// aliran != nil — aliran kosong non-masalah di sini.
			dipertahankan = append(dipertahankan, r.aliran...)
			continue
		}
		if r.skalar {
			// B-611: header skalar diganti blok — nilainya
			// (termasuk baris-baris lanjutannya) tidak punya
			// sub-kunci yang dipertahankan; menyaring rentang
			// itu sebagai isi blok akan menghidupkan kembali
			// baris lanjutan sebagai baris lepas.
			continue
		}
		dipertahankan = append(dipertahankan, saringIsiBlokHermes(teksBarisYAML(baris[r.awal+1:r.akhir]), terkelola)...)
	}
	// B-734: pelipatan duplikat yang dijanjikan kop
	// saringIsiBlokHermes ("termasuk dari blok kedua yang
	// digabung B-441 — terlipat ke kemunculan TERAKHIR") kini
	// benar-benar berlaku LINTAS rentang: penyaringan per-rentang
	// di atas melipat duplikat di dalam satu blok/satu flow map
	// saja, jadi duplikat sub-kunci tak-terkelola yang tersebar
	// lintas dua blok `model:` (blok/blok, blok/flow, flow/blok)
	// dulu LESTARI sebagai kunci ganda pada blok gabungan dan
	// verifikasi menolaknya — Configure gagal atas config dua
	// blok yang sah, bertentangan dengan klaim kop itu. Kini
	// hasil gabungan disaring sekali lagi dengan himpunan
	// terkelola KOSONG (semua sub-kunci terkelola sudah dibuang
	// per-rentang): segmen per sub-kunci dinilai ulang atas
	// seluruh gabungan dan kemunculan terakhir dalam urutan
	// dokumen yang menang — semantik last-wins yang sama, dan
	// batas B-702 berlaku apa adanya (segmen kalah yang
	// berjangkar gugur utuh bersama jangkarnya; aliasnya
	// menggantung dan verifikasi menolak jujur).
	if len(rentang) > 1 {
		dipertahankan = saringIsiBlokHermes(dipertahankan, map[string]bool{})
	}
	// B-481: jangkar blok PERTAMA dipertahankan pada header blok
	// gabungan, supaya alias `*nama` di bagian lain dokumen tetap
	// menunjuk blok model yang diperbarui.
	//
	// B-506: yang dipertahankan adalah jangkar DISTINCT PERTAMA dari
	// blok MANA PUN — B-481 hanya melihat blok pertama, jadi jangkar
	// yang hanya ada di blok kedua hilang saat penggabungan, alias
	// `*nama`-nya menggantung, dan verifikasi menolak Configure
	// ("unknown anchor"). Batas yang disadari: satu node YAML hanya
	// bisa membawa SATU jangkar, jadi bila blok-blok membawa nama
	// jangkar yang BERBEDA-beda, hanya yang pertama yang bisa hidup
	// di header gabungan — jangkar lain menunjuk peta pra-gabung
	// yang berbeda-beda dan tidak punya rumah setia di satu node;
	// menulis ulang situs alias di teks pengguna (yang bisa berada
	// di dalam string/komentar) ditolak sebagai bedah yang tidak
	// aman. Kasus itu tetap gagal jujur di verifikasi, berkas utuh.
	jangkarGabungan := ""
	for _, r := range rentang {
		if r.jangkar != "" {
			jangkarGabungan = r.jangkar
			break
		}
	}
	if jangkarGabungan != "" {
		blok[0] = "model: &" + jangkarGabungan
	}
	// B-688: jangkar pada SUB-KUNCI terkelola dipanen dari semua
	// rentang (bentuk blok lewat pindaiJangkarSubKunciHermes,
	// bentuk flow map sudah dipanen pecahFlowMapHermes)
	// dan dipasang pada baris blok gabungan yang berkorespondensi
	// — preseden B-551 di tingkat sub-kunci. Tanpa ini segmen
	// terkelola yang dibuang saringan membawa jangkarnya, dan
	// alias yang merujuknya (di dalam/luar blok) menggantung:
	// keluaran tak terurai, verifikasi menolak, dan Configure
	// mustahil atas config yang sah — hanya karena baris
	// sub-kunci terkelola kebetulan berjangkar. Jangkar pertama
	// tiap sub-kunci yang menang, sejajar B-551/B-506.
	jangkarSub := map[string]string{}
	for _, r := range rentang {
		var panen map[string]string
		if r.skalar {
			continue
		} else if r.alur {
			// B-697: flow serba-terkelola pun memanen dari
			// jangkarFlow (dulu terlewat karena aliran == nil).
			panen = r.jangkarFlow
		} else {
			panen = pindaiJangkarSubKunciHermes(teksBarisYAML(baris[r.awal+1:r.akhir]), terkelola)
		}
		for k, j := range panen {
			if jangkarSub[k] == "" {
				jangkarSub[k] = j
			}
		}
	}
	for i := 1; i < len(blok); i++ {
		trim := strings.TrimSpace(blok[i])
		idx := strings.Index(trim, ":")
		if idx <= 0 {
			continue
		}
		if j := jangkarSub[trim[:idx]]; j != "" {
			blok[i] = "  " + trim[:idx] + ": &" + j + " " + strings.TrimSpace(trim[idx+1:])
		}
	}
	for len(dipertahankan) > 0 && dipertahankan[len(dipertahankan)-1] == "" {
		dipertahankan = dipertahankan[:len(dipertahankan)-1]
	}
	// Susun ulang: blok gabungan menempati posisi blok PERTAMA;
	// blok-blok lain dibuang rentangnya; baris di luar blok
	// dipertahankan apa adanya.
	dalamRentang := make([]bool, len(baris))
	for _, r := range rentang {
		for k := r.awal; k < r.akhir; k++ {
			dalamRentang[k] = true
		}
	}
	hasil := make([]barisYAML, 0, len(baris)+len(blok))
	hasil = append(hasil, baris[:rentang[0].awal]...)
	for _, b := range blok {
		hasil = append(hasil, barisBaruYAMLDenganPemisah(b, pem))
	}
	// Baris dipertahankan (sub-kunci tak-terkelola, entri flow
	// map) ditulis ulang dengan pemisah DOMINAN berkas asal
	// (B-635; dulu "\n" baku): pemisah asalnya yang tersembunyi
	// sudah menjalankan tugasnya sebagai pemisah baris sejati,
	// dan YAML menormalkan semua pemisah garis menjadi "\n"
	// saat diurai — nilainya tidak berubah.
	for _, b := range dipertahankan {
		hasil = append(hasil, barisBaruYAMLDenganPemisah(b, pem))
	}
	sisaBaris := make([]barisYAML, 0, len(baris))
	for k := rentang[0].akhir; k < len(baris); k++ {
		if !dalamRentang[k] {
			sisaBaris = append(sisaBaris, baris[k])
		}
	}
	// Satu baris kosong pemisah sebelum isi berikutnya (bila blok
	// gabungan tidak di ekor dokumen dan pemisah belum ada).
	// B-552: penanda akhir dokumen BUKAN "isi berikutnya" — ia
	// penutup dokumen, dan cabang sisip-tanpa-blok menempelkan
	// blok tepat di atasnya tanpa pemisah; menyisipkan pemisah di
	// sini membuat Configure atas berkas berpenanda tidak
	// byte-idempoten (lari kedua menambah satu baris kosong,
	// lari ketiga baru stabil).
	adaIsiSesudah := false
	for _, l := range sisaBaris {
		if strings.TrimSpace(l.teks) != "" {
			adaIsiSesudah = true
			break
		}
	}
	if adaIsiSesudah && len(sisaBaris) > 0 && sisaBaris[0].teks != "" &&
		!barisPenandaAkhirDokumen(sisaBaris[0].teks) {
		hasil = append(hasil, barisBaruYAMLDenganPemisah("", pem))
	}
	hasil = append(hasil, sisaBaris...)
	return gabungBarisBerpemisaahYAML(hasil)
}

// namaJangkarAwalanNilaiYAML mengekstrak nama jangkar dari
// awalan properti node sebuah nilai YAML (B-688): jangkar dan
// tag boleh muncul dalam urutan mana pun ("&j nilai", "&j !tag
// nilai", "!tag &j nilai") — fungsi ini melewati tag untuk
// menemukan jangkarnya. Mengembalikan "" bila awalan tidak
// memuat jangkar yang sah.
func namaJangkarAwalanNilaiYAML(sisa string) string {
	sisa = strings.TrimLeft(sisa, " \t")
	for langkah := 0; langkah < 2 && sisa != ""; langkah++ {
		switch sisa[0] {
		case '&':
			j, _ := pisahJangkarHermes(sisa)
			return j
		case '!':
			j := strings.IndexAny(sisa, " \t")
			if j < 0 {
				return ""
			}
			sisa = strings.TrimLeft(sisa[j:], " \t")
		default:
			return ""
		}
	}
	return ""
}

// pindaiJangkarSubKunciHermes memanen jangkar yang terpasang
// pada baris sub-kunci TERKELOLA di isi satu blok `model:`
// Hermes (B-688): penyaringan saringIsiBlokHermes membuang
// segmen terkelola utuh — jangkarnya ikut — sehingga alias di
// tempat lain menggantung. Jangkar PERTAMA tiap sub-kunci yang
// menang (kemunculan mana pun), sejajar pindaiJangkarKunciYAML
// B-551 di tingkat atas. Penentuan baris sub-kunci meniru
// saringIsiBlokHermes persis (tingkat = indentasi baris isi
// pertama; baris di dalam skalar multiline bukan sub-kunci).
func pindaiJangkarSubKunciHermes(subbaris []string, terkelola map[string]bool) map[string]string {
	hasil := map[string]string{}
	dalam := petaDalamSkalarYAML(subbaris)
	tingkat := -1
	for _, sub := range subbaris {
		trim := strings.TrimSpace(sub)
		if trim == "" || strings.HasPrefix(trim, "#") || !barisBerindentasiYAML(sub) {
			continue
		}
		tingkat = lebarIndentasiYAML(sub)
		break
	}
	if tingkat < 0 {
		return hasil
	}
	for i, sub := range subbaris {
		if dalam[i] {
			continue
		}
		trim := strings.TrimSpace(sub)
		if trim == "" || strings.HasPrefix(trim, "#") || !barisBerindentasiYAML(sub) ||
			lebarIndentasiYAML(sub) > tingkat {
			continue
		}
		kunci := kunciSubBarisYAML(sub)
		if kunci == "" || !terkelola[kunci] || hasil[kunci] != "" {
			continue
		}
		idx := strings.Index(trim, ":")
		if idx < 0 {
			continue
		}
		if j := namaJangkarAwalanNilaiYAML(trim[idx+1:]); j != "" {
			hasil[kunci] = j
		}
	}
	return hasil
}

// pisahPropertiNodeHermes memisahkan properti node YAML
// (jangkar dan/atau tag, dalam urutan mana pun) dari awalan
// sisa sebuah header/nilai, mengembalikan nama jangkar (""
// bila tidak ada) dan inti sisanya (B-700). Tag standar maupun
// tak dikenal sama-sama dilepas di sini: kesahihan inti
// diputuskan pemanggil dan verifikasi hasil — tag tak dikenal
// pada header `model:` tetap gagal jujur di verifikasi,
// konsisten dengan penolakan safe_load Hermes atas tag itu.
func pisahPropertiNodeHermes(sisa string) (jangkar, inti string) {
	inti = sisa
	for langkah := 0; langkah < 2 && inti != ""; langkah++ {
		switch inti[0] {
		case '&':
			j, rest := pisahJangkarHermes(inti)
			if j == "" {
				return jangkar, inti
			}
			if jangkar == "" {
				jangkar = j
			}
			inti = rest
		case '!':
			// Token tag (`!!nama`, `!nama`, `!<...>`): lewati
			// sampai spasi/tab berikutnya.
			sp := strings.IndexAny(inti, " \t")
			if sp < 0 {
				return jangkar, ""
			}
			inti = strings.TrimSpace(inti[sp:])
		default:
			return jangkar, inti
		}
	}
	return jangkar, inti
}

// pisahJangkarHermes memisahkan awalan jangkar YAML (`&nama`)
// dari sisa header blok model Hermes (B-481). Nama jangkar sah
// terdiri dari huruf/angka/`-`/`_`; bentuk lain (mis. `&` saja,
// atau teks yang diawali `&` tetapi bukan jangkar) mengembalikan
// sisa apa adanya dengan jangkar kosong.
func pisahJangkarHermes(sisa string) (jangkar, inti string) {
	if !strings.HasPrefix(sisa, "&") {
		return "", sisa
	}
	token, rest := sisa, ""
	if spasi := strings.IndexAny(sisa, " \t"); spasi >= 0 {
		token, rest = sisa[:spasi], strings.TrimSpace(sisa[spasi:])
	}
	nama := token[1:]
	if nama == "" {
		return "", sisa
	}
	for i := 0; i < len(nama); i++ {
		c := nama[i]
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-' || c == '_') {
			return "", sisa
		}
	}
	return nama, rest
}

// pindaiFlowHermes menjalankan fungsi fn atas setiap byte teks
// flow YAML yang berada di LUAR string terkutip, sambil melacak
// kedalaman kurung {}/[]; fn menerima byte dan kedalaman SEBELUM
// byte itu. String tanda-kutip-ganda menghormati escape backslash;
// tanda-kutip-tunggal menghormati penggandaan ” ala YAML.
func pindaiFlowHermes(teks string, fn func(c byte, kedalaman int)) {
	kedalaman := 0
	var kutip byte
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
		switch c {
		case '"', '\'':
			kutip = c
		case '{', '[':
			fn(c, kedalaman)
			kedalaman++
		case '}', ']':
			kedalaman--
			fn(c, kedalaman)
		default:
			fn(c, kedalaman)
		}
	}
}

// flowMapHermesSeimbang melaporkan apakah teks flow yang diawali
// "{" sudah tertutup seimbang (kurung terluarnya kembali ke 0).
func flowMapHermesSeimbang(teks string) bool {
	seimbang := false
	pindaiFlowHermes(teks, func(c byte, kedalaman int) {
		if c == '}' && kedalaman == 0 {
			seimbang = true
		}
	})
	return seimbang
}

// pecahFlowMapHermes mengurai flow map YAML (`{k: v, ...}`) pada
// TINGKAT ATASNYA saja (B-482): entri dipisah pada koma kedalaman
// 0 di luar string, kunci dipisah dari nilai pada titik dua
// kedalaman 0 pertama. Entri tak-terkelola dikembalikan sebagai
// baris blok kanonis ("  kunci: nilai") dengan teks nilai apa
// adanya — termasuk nilai bersarang dan string berkoma — supaya
// tidak ada isi pengguna yang hilang. ok=false bila bentuknya
// tidak bisa diurai dengan aman (pemanggil membiarkan dokumen apa
// adanya dan verifikasi menolak secara jujur).
//
// B-688: fungsi ini sekaligus mengembalikan jangkar yang
// terpasang pada entri TERKELOLA: entri terkelola dibuang dari
// hasil urai (ditulis ulang dari blok kanonis), jadi jangkarnya
// wajib dipanen di sini agar bisa dipasang pada baris blok
// pengganti — tanpa itu aliasnya menggantung persis seperti
// bentuk blok (lihat pindaiJangkarSubKunciHermes).
//
// B-735: ketiga pemindai di sini (kurung tutup pasangan,
// pemisah entri, pemisah kunci/nilai) sadar tag verbatim
// `!<...>`: isi tag dilompati sampai '>' penutupnya, karena tag
// baku YAML ("tag:yaml.org,2002:str") memuat koma dan titik dua
// yang dulu membelah entri dari dalam dan merusaknya.
func pecahFlowMapHermes(teks string, terkelola map[string]bool) (baris []string, jangkar map[string]string, ok bool) {
	jangkar = map[string]string{}
	teks = strings.TrimSpace(teks)
	if !strings.HasPrefix(teks, "{") {
		return nil, nil, false
	}
	// Cari kurung tutup pasangan pada kedalaman 0; sesudahnya
	// hanya boleh ada komentar.
	tutup := -1
	{
		kedalaman := 0
		var kutip byte
		for i := 0; i < len(teks) && tutup < 0; i++ {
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
			if c == '!' && i+1 < len(teks) && teks[i+1] == '<' {
				// B-735: tag verbatim !<...> — isinya (termasuk
				// koma pada tag baku "tag:yaml.org,2002:str")
				// bukan struktur flow; lompati sampai '>'.
				for i < len(teks) && teks[i] != '>' {
					i++
				}
				continue
			}
			switch c {
			case '"', '\'':
				kutip = c
			case '{', '[':
				kedalaman++
			case '}', ']':
				kedalaman--
				if kedalaman == 0 {
					tutup = i
				}
			}
		}
	}
	if tutup < 0 {
		return nil, nil, false
	}
	if sisa := strings.TrimSpace(teks[tutup+1:]); sisa != "" && !strings.HasPrefix(sisa, "#") {
		return nil, nil, false
	}
	dalam := teks[1:tutup]
	// Pisah entri pada koma kedalaman 0.
	var entri []string
	{
		kedalaman := 0
		mulai := 0
		var kutip byte
		for i := 0; i < len(dalam); i++ {
			c := dalam[i]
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
					if i+1 < len(dalam) && dalam[i+1] == '\'' {
						i++
					} else {
						kutip = 0
					}
				}
				continue
			}
			if c == '!' && i+1 < len(dalam) && dalam[i+1] == '<' {
				// B-735: koma DI DALAM tag verbatim !<...> —
				// mis. "tag:yaml.org,2002:str" — bukan pemisah
				// entri; versi lama terbelah tepat di koma itu,
				// entri rusak, dan sub-kunci terbaca <nil>.
				for i < len(dalam) && dalam[i] != '>' {
					i++
				}
				continue
			}
			switch c {
			case '"', '\'':
				kutip = c
			case '{', '[':
				kedalaman++
			case '}', ']':
				kedalaman--
			case ',':
				if kedalaman == 0 {
					entri = append(entri, dalam[mulai:i])
					mulai = i + 1
				}
			}
		}
		entri = append(entri, dalam[mulai:])
	}
	// B-701: entri tak-terkelola dikumpulkan dulu, bukan langsung
	// dipancarkan — duplikatnya terlipat ke kemunculan TERAKHIR
	// di langkah sesudah loop, sejajar pelipatan jalur blok
	// (saringIsiBlokHermes). Versi lama mempertahankan kedua
	// entri flow sehingga verifikasi menolak duplikat dan
	// Configure gagal atas config yang bentuk bloknya sukses.
	type entriFlow struct {
		kunci string
		baris string
	}
	var mentah []entriFlow
	for _, e := range entri {
		e = strings.TrimSpace(e)
		if e == "" {
			continue // koma menggantung di akhir: sah, tanpa entri
		}
		idx := indeksTitikDuaFlow(e)
		if idx < 0 {
			return nil, nil, false
		}
		kunciMentah := strings.TrimSpace(e[:idx])
		nilai := strings.TrimSpace(e[idx+1:])
		if kunciMentah == "" {
			return nil, nil, false
		}
		if k := normalkanKunciYAML(kunciMentah); terkelola[k] {
			// B-688: panen jangkar entri terkelola sebelum
			// entrinya dibuang — jangkar pertama yang menang.
			if jangkar[k] == "" {
				if j := namaJangkarAwalanNilaiYAML(nilai); j != "" {
					jangkar[k] = j
				}
			}
			continue // ditulis ulang dari blok kanonis
		}
		k := normalkanKunciYAML(kunciMentah)
		if nilai == "" {
			mentah = append(mentah, entriFlow{k, "  " + kunciMentah + ":"})
		} else {
			mentah = append(mentah, entriFlow{k, "  " + kunciMentah + ": " + nilai})
		}
	}
	// Kemunculan terakhir tiap kunci tak-terkelola yang menang.
	// Jangkar pada entri yang kalah ikut terlipat bersama
	// entrinya — batas sah B-702 yang sama dengan jalur blok
	// (tidak ada rumah setia bagi jangkar itu; alias yang
	// merujuknya menggantung dan verifikasi menolak jujur).
	terakhir := map[string]int{}
	for i, m := range mentah {
		terakhir[m.kunci] = i
	}
	for i, m := range mentah {
		if terakhir[m.kunci] == i {
			baris = append(baris, m.baris)
		}
	}
	return baris, jangkar, true
}

// indeksTitikDuaFlow mencari titik dua pemisah kunci/nilai pada
// kedalaman 0 di luar string dalam satu entri flow map; -1 bila
// tidak ada. Titik dua WAJIB diikuti spasi/akhir (aturan YAML
// untuk kunci polos) supaya nilai seperti URL "http://…" yang
// menjadi kunci aneh tidak terbelah di tengah.
func indeksTitikDuaFlow(e string) int {
	kedalaman := 0
	var kutip byte
	for i := 0; i < len(e); i++ {
		c := e[i]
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
				if i+1 < len(e) && e[i+1] == '\'' {
					i++
				} else {
					kutip = 0
				}
			}
			continue
		}
		if c == '!' && i+1 < len(e) && e[i+1] == '<' {
			// B-735: titik dua di dalam tag verbatim !<...>
			// (mis. "tag:yaml.org,2002:str") bukan pemisah
			// kunci/nilai; lompati sampai '>'.
			for i < len(e) && e[i] != '>' {
				i++
			}
			continue
		}
		switch c {
		case '"', '\'':
			kutip = c
		case '{', '[':
			kedalaman++
		case '}', ']':
			kedalaman--
		case ':':
			if kedalaman == 0 && (i+1 == len(e) || e[i+1] == ' ' || e[i+1] == '\t') {
				return i
			}
		}
	}
	return -1
}

// saringIsiBlokHermes menyaring isi satu blok `model:` Hermes
// (baris-baris sesudah header) untuk penggabungan B-222: sub-kunci
// terkelola dibuang bersama baris-baris bersarang di bawahnya,
// sub-kunci lain dipertahankan. Isi dipecah menjadi segmen per
// sub-kunci supaya duplikat sub-kunci tak-terkelola — termasuk dari
// blok kedua yang digabung B-441 — terlipat ke kemunculan TERAKHIR,
// sesuai bacaan last-wins parser YAML atas berkas asalnya.
// Pelipatan lintas-blok itu dijalankan susunBlokModelHermes
// sebagai lintasan kedua atas hasil gabungan semua rentang
// (B-734); fungsi ini sendiri hanya melipat di dalam daftar
// baris yang diterimanya.
//
// B-440: tingkat sub-kunci adalah indentasi sub-kunci PERTAMA blok
// itu, berapa pun lebarnya (2, 4, tab) — definisi lama "persis 2
// spasi atau 1 tab" membuat sub-kunci berindentasi 4 tidak dikenali
// sebagai terkelola, tertinggal sesudah blok baru berindentasi 2,
// dan keluaran menjadi YAML yang tidak terurai sama sekali.
//
// B-702 (BATAS SAH — tanpa perubahan perilaku): pelipatan
// last-wins di bawah membuang segmen tak-terkelola yang kalah
// UTUH, termasuk jangkar yang terpasang padanya; alias yang
// merujuk jangkar itu menggantung dan verifikasi menolak
// hasilnya (Configure gagal jujur, berkas utuh). Tidak ada
// rumah setia bagi jangkar segmen yang kalah: menempelkannya
// ke segmen pemenang akan mengubah nilai bacaan alias secara
// senyap — korupsi semantik, lebih buruk daripada gagal jujur
// — dan menulis ulang situs alias di teks pengguna ditolak
// preseden B-506. Batas yang sama berlaku bagi pelipatan
// duplikat flow map di pecahFlowMapHermes (B-701).
func saringIsiBlokHermes(subbaris []string, terkelola map[string]bool) []string {
	type segmen struct {
		kunci string // "" untuk baris lepas sebelum sub-kunci pertama
		baris []string
	}
	// B-550: baris yang dimulai DI DALAM skalar terkutip multiline
	// adalah kelanjutan nilai sub-kunci yang membukanya — bukan
	// batas segmen, dan isinya tidak boleh digeser indentasinya.
	dalam := petaDalamSkalarYAML(subbaris)
	// Tingkat indentasi sub-kunci = indentasi baris isi (bukan
	// kosong/komentar) berindentasi pertama di blok ini.
	tingkat := -1
	for _, sub := range subbaris {
		trim := strings.TrimSpace(sub)
		if trim == "" || strings.HasPrefix(trim, "#") || !barisBerindentasiYAML(sub) {
			continue
		}
		tingkat = lebarIndentasiYAML(sub)
		break
	}
	var seg []segmen
	kini := -1 // indeks segmen aktif; -1 = belum ada
	for idxSub, sub := range subbaris {
		trim := strings.TrimSpace(sub)
		kunci := ""
		if !dalam[idxSub] && trim != "" && !strings.HasPrefix(trim, "#") && barisBerindentasiYAML(sub) &&
			tingkat >= 0 && lebarIndentasiYAML(sub) <= tingkat {
			kunci = kunciSubBarisYAML(sub)
		}
		// Baris komentar dan baris kosong masuk segmen LEPAS
		// tersendiri yang tidak pernah dibuang: menempelkannya ke
		// segmen sub-kunci sebelumnya akan membuang komentar
		// pengguna hanya karena sub-kunci di atasnya terkelola.
		longgar := trim == "" || strings.HasPrefix(trim, "#")
		if kunci != "" {
			seg = append(seg, segmen{kunci: kunci})
			kini = len(seg) - 1
		} else if kini < 0 || (longgar && seg[kini].kunci != "") {
			seg = append(seg, segmen{})
			kini = len(seg) - 1
		}
		barisKeluar := sub
		// Komentar kolom-0 di tengah blok dipertahankan isinya,
		// tetapi dalam keluaran ia WAJIB menjorok: ditulis di
		// kolom-0 ia akan mengakhiri pemetaan `model:` keluaran
		// dan baris-baris sesudahnya menjadi yatim tak terurai.
		if strings.HasPrefix(trim, "#") && !barisBerindentasiYAML(sub) {
			barisKeluar = "  " + trim
		}
		// B-440: sub-kunci yang dipertahankan ditulis ulang pada
		// indentasi kanonik blok baru (2 spasi), digeser sebesar
		// selisih tingkat blok lamanya — baris isi berindentasi 4
		// yang dipertahankan apa adanya di bawah blok baru
		// berindentasi 2 adalah YAML yang tidak terurai (parser
		// menolak campuran tingkat itu). Baris bersarang digeser
		// dengan delta yang sama sehingga struktur relatifnya
		// utuh; baris komentar tidak disentuh (inert di kedalaman
		// berapa pun).
		if !dalam[idxSub] && tingkat > 0 && tingkat != 2 && trim != "" && !strings.HasPrefix(trim, "#") &&
			lebarIndentasiYAML(sub) >= tingkat {
			barisKeluar = "  " + sub[tingkat:]
		}
		seg[kini].baris = append(seg[kini].baris, barisKeluar)
	}
	// Kemunculan terakhir tiap sub-kunci tak-terkelola yang menang;
	// segmen terkelola selalu dibuang.
	terakhir := map[string]int{}
	for i, s := range seg {
		if s.kunci != "" {
			terakhir[s.kunci] = i
		}
	}
	var hasil []string
	for i, s := range seg {
		if s.kunci != "" && (terkelola[s.kunci] || terakhir[s.kunci] != i) {
			continue
		}
		hasil = append(hasil, s.baris...)
	}
	return hasil
}
