package docs_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// SENSUS MEKANIS PENUNJUK RUMAH — lahir Fase 37 (B-739…B-742 +
// Temuan Sampingan 4 Putaran Bersih #24), cakupan diperluas
// Fase 38 (B-744…B-746), MODEL DITULIS ULANG Fase 39
// (B-752…B-759 + temuan sampingan W3-S1 Putaran Bersih #26).
//
// Keluarga penunjuk rumah adalah kambuhan struktural:
// #24 menemukan artefak menunjuk namespace lama (cakupan
// artefak), #25 menemukan prosa/docs/ lolos (cakupan + daftar
// pola), #26 membuktikan DAFTAR FRASA HARFIAH itu sendiri
// yang bocor — kapitalisasi, parafrasa, dan sisipan kata
// mematahkan substring, sementara dari arah berlawanan
// penanda peka huruf dan pola tanpa konteks subjek memblokir
// baris sah. Menambah frasa ke daftar hanya memindahkan
// kebocoran ke parafrasa berikutnya (keputusan induk Fase
// 39), jadi Fase 39 mengganti MODEL pencocokannya:
//
//  1. NORMALISASI HURUF — semua pencocokan klaim berjalan
//     atas salinan huruf-kecil baris dan tokennya; varian
//     kapital ("Github Actions", "HISTORIS") setara bentuk
//     bakunya (B-752, B-757).
//  2. KELUARGA TOKEN BERJENDELA — klaim dinilai dari
//     kehadiran bersama token-token keluarga dalam jendela
//     jarak token yang dinyatakan per keluarga, bukan frasa
//     utuh: keluarga CI (token "github" berjarak ≤4 dari
//     "ci"/"actions" atau frasa "integrasi berkelanjutan"),
//     keluarga unduh-anonim (token unduh berjarak ≤10 dari
//     token anonimitas — jendela dinaikkan Fase 40, B-767),
//     keluarga status (kata keadaan berjarak ≤5 dari
//     "public"/"publik" — dinaikkan Fase 40, B-768 — atau
//     frasa "open to the public"/"terbuka untuk
//     publik"/"publicly accessible"). Jarak dipilih dari
//     bukti per keluarga (tabel jarak Putaran Bersih #27):
//     parafrasa PB#26 berjarak ≤2; baris jujur terdekat di
//     pohon berjarak 13 untuk unduh, 6 untuk status, dan
//     tak ada ko-okurensi sama sekali untuk CI.
//  3. KONTEKS SUBJEK untuk keluarga status (B-755+B-758
//     sebagai satu keluarga): klaim status hanya dinilai
//     bila subjeknya rumah — ada token subjek rumah
//     (repo/repository/repositori/project/proyek) di baris,
//     ATAU tidak ada token subjek non-rumah yang dikenali
//     (subjek bawaan dokumen-dokumen ini adalah proyek itu
//     sendiri). Baris bersubjek non-rumah yang dikenali
//     ("endpoint is public", "This public API
//     documentation…") LOLOS: status publik sebuah endpoint
//     bukan klaim keadaan rumah. Fase 40 (B-771) memberi
//     keluarga unduh konteks OBJEK yang sejajar: klaim
//     unduh hanya dinilai bila menyangkut objek rumah
//     (rilis/biner/installer/proyek/repo/aset), atau tidak
//     ada subjek objek lain yang dikenali (fixture, contoh,
//     dataset, sampel, demo).
//  4. PENANDA HISTORIS dinormalisasi huruf dan SADAR BATAS
//     KATA (B-757 + W3-S1): penanda adalah token utuh
//     ("historis", "tertangguh") atau frasa token berurutan
//     ("era github", "sebelum pindah ke gitlab"); substring
//     di tengah kata lain ("ahistoris", "historisnya")
//     TIDAK membuka pengecualian.
//  5. LAPISAN SLUG menilai host+akun (B-756): substring
//     ternormalisasi "github.com/nexgen-x" dalam bentuk apa
//     pun (tanpa path repo pun) adalah penunjuk rumah lama.
//
// CAKUPAN (eksplisit, tak berubah): install-native.sh,
// README.md, SECURITY.md, CONTRIBUTING.md, AGENTS.md (repo),
// seluruh berkas di bawah .agents/, dan panduan PROSEDURAL
// di docs/ (semua *.md default-tercakup kecuali daftar
// pengecualian eksplisit docsDiLuarCakupanRumah). Di luar
// cakupan tetap: CHANGELOG.md dan catatan sejarah lain,
// berkas non-Markdown di docs/, dan — dengan tepat satu
// makna di bawah — path modul Go.
//
// PATH MODUL (B-759 — kop dan mekanisme kini menyatakan
// kebenaran yang sama): `github.com/NexGen-X/Route-X` adalah
// identitas internal modul (go.mod + import), BUKAN penunjuk
// rumah. Karena stringnya sama dengan slug rumah lama,
// penyebutannya di permukaan tercakup hanya lolos dalam dua
// bentuk yang dinyatakan eksplisit: (a) baris deteksi
// checkout `grep -q "github.com/NexGen-X/Route-X"` di
// install-native.sh, dan (b) baris yang secara eksplisit
// menyatakannya sebagai identitas internal modul (memuat
// slug DAN frasa konteks modul: "path modul", "module
// path", "identitas internal", "internal module",
// "go.mod"). Di luar dua bentuk itu — URL clone/rilis,
// catatan sejarah berslug, penyebutan telanjang — string
// yang sama tetap slug rumah lama dan dilarang. Khusus
// panduan prosedural docs/, kata "GitHub" dalam bentuk apa
// pun (B-745) tunduk pada aturan yang sama, dengan
// pengecualian penanda historis dan pengecualian modul di
// atas.
//
// Jalan keluar klaim aktif tetap SATU dan disadari: baris
// berpenanda historis eksplisit adalah catatan sejarah,
// bukan klaim aktif. Negasi dan perbandingan faktual TANPA
// penanda tetap fail-closed (keputusan yang dinyatakan
// Fase 38, ditegaskan lagi PB#26 — bukan positif-palsu).
// Lapisan `terlarang` (bentuk URL/alur mati) berlaku
// seluruh-berkas TANPA pengecualian apa pun, termasuk
// penanda: mengutip harfiah perintah `gh …` atau workflow
// lama tidak bisa ditulis di permukaan tercakup.
//
// FASE 40 — MR-B: PENAJAMAN JENDELA + KONTEKS + BAHASA
// (B-766…B-774; tekanan Putaran Bersih #27 atas MODEL Fase
// 39: 66 probe mutasi W2 — korpusnya menjadi pengunci di
// TestFase40KorpusSensusRumah, dan setiap perubahan status
// probe di korpus itu menunjuk butir di bawah ini):
//
//   - B-767+B-771 (satu paket): jendela unduh naik ke ≤10
//     (ruang aman dari jarak pohon 13) DENGAN konteks objek
//     sejajar keluarga status (lihat poin 3 di atas) —
//     klaim jarak 7–10 kini tertangkap, baris bersubjek
//     objek lain (fixture uji) kini lolos.
//   - B-768: jendela status naik ke ≤5 SAJA. Jarak 6 TIDAK
//     diambil: pada 6, baris jujur docs/runbook-deploy.md
//     (subjek sertifikat/host, jarak 6) menjadi positif-
//     palsu — keselamatan baris itu pada jarak 4–5 kini
//     bertumpu pada konteks subjek (B-772), bukan jarak.
//   - B-769: penilaian kini PER PARAGRAF pada permukaan
//     PROSA (README, AGENTS, .agents/, docs/) — baris-baris
//     berurutan tanpa baris kosong digabung sebelum
//     dinilai (klaim dan penanda sama-sama dinilai atas
//     gabungan), karena bagi pembaca Markdown keduanya
//     satu teks dan pembungkusan baris adalah penyuntingan
//     normal. Konsekuensi yang disadari: penanda historis
//     pada baris judul yang langsung mendahului/diikuti
//     klaim dalam paragraf yang sama KINI membebaskan
//     (probe E-8/E-9 PB#27 berbalik LOLOS oleh mekanisme
//     ini, bukan oleh daftar penanda baru); klaim yang
//     dipecah oleh baris kosong/judul antar-paragraf tetap
//     di luar jangkauan — secara render itu bukan satu
//     klaim lagi. Pesan galat sensus menyatakan syarat ini
//     (penanda harus satu paragraf dengan klaimnya).
//     SATU pengecualian permukaan, dibuktikan pindaian
//     pohon penuh Fase 40: install-native.sh tetap dinilai
//     PER BARIS. Baris skrip adalah pernyataan, bukan prosa
//     terbungkus — blok if unduhan rilisnya berjalan 40
//     baris tanpa baris kosong, dan penggabungan membuktikan
//     satu positif-palsu nyata: "bebas" pada "(bebas
//     kompilasi)" (baris gema keberhasilan pasang) berjarak
//     tepat 10 token dari "mengunduh" pada baris gema
//     peringatan lain di blok yang sama — dua pernyataan
//     tak berhubungan yang tak pernah dibaca siapa pun
//     sebagai satu klaim. Prosa skrip itu hidup di komentar
//     dan gema satu-baris, yang penilaian per baris tangkap
//     apa adanya (terbukti: pohon hijau per baris dengan
//     seluruh token dan jendela baru Fase 40).
//   - B-770: padanan token Indonesia pada himpunan yang
//     sama — keluarga unduh mengakui "unduh"/"diunduh"/
//     "mengunduh" dan anonimitas "siapa"/"bebas" serta
//     pola "tanpa akun"; keluarga CI mengakui frasa
//     "integrasi berkelanjutan" sebagai padanan token CI
//     (22 dari 24 berkas tercakup berprosa Indonesia —
//     bahasa permukaan adalah permukaan klaimnya juga).
//     Bentuk imbuhan di luar bentuk inti itu ("pengunduhan",
//     "terunduh") tidak dikenali tokenisasi dan tetap di
//     luar cakupan — batas yang dicatat, bukan disembunyikan.
//   - B-777: sinonim "umum" didaftarkan sejajar "publik"
//     pada konstruksi FRASA keluarga status (Putaran
//     Bersih #28 membuktikan "terbuka untuk umum" lolos
//     sementara kontrol "terbuka untuk publik"
//     tertangkap): frasa "terbuka untuk umum" dikenali
//     persis seperti "terbuka untuk publik", dan padanan
//     Inggrisnya "open to the general public" dikenali
//     pada konstruksi "open/available/… to the …" yang
//     sama. "umum" sengaja TIDAK didaftarkan pada kutub
//     jendela keadaan ≤5: pendaftaran itu terbukti
//     memalsukan baris jujur pohon — "agen umum" (makna
//     "general") di .agents/rules/multi_agent_orchestration.md
//     berjarak tepat 5 dari kata keadaan "adalah" — karena
//     "umum" adalah kata sifat serbaguna prosa Indonesia,
//     tidak seperti "publik" yang hampir selalu berarti
//     status publik. Konsekuensinya bentuk jendela murni
//     ("kini dapat diakses umum") tetap di luar cakupan —
//     batas yang dinyatakan di sini dan dikunci dua arah
//     di fase41_sensus_umum_test.go; cakupan juga tidak
//     diperluas ke sinonim lain yang belum terbukti lolos.
//   - B-772: subjek infrastruktur yang terbukti dari pohon
//     ditambahkan ke daftar subjek non-rumah ("sertifikat",
//     "certificate", "host", "domain"). Daftar subjek —
//     rumah maupun non-rumah — dinyatakan TERBUKA untuk
//     ditambah DARI BUKTI POHON (baris jujur yang terblokir
//     adalah bukti penambahannya), bukan daftar lengkap
//     yang dikejar: subjek teknis sah berikutnya yang belum
//     terdaftar dan ditulis rapat dengan kata keadaannya
//     masih dapat terblokir, dan itu batas model yang
//     dinyatakan di sini.
//
// BATAS TERDOKUMENTASI (Fase 40 — ditutup sebagai batas,
// bukan kode; ketiganya harga terukur dari jendela yang
// dipilih, dan "memperbaikinya" secara mekanis terbukti
// membuka lubang sebaliknya):
//
//   - B-766: jendela CI tetap ≤4. Klaim CI tunggal yang
//     wajar dapat lolos pada jarak 5–8 (pengisinya nama
//     deskriptif lengkap layanan CI itu sendiri). Jendela
//     tidak dapat diperlebar bebas: pada ambang kini saja
//     penyebutan produk sah sudah terpotong (B-773), dan
//     menaikkan jendela hanya dipertimbangkan bila B-773
//     kelak diselesaikan lebih dulu dengan cara yang tidak
//     membuka parafrasa.
//   - B-773: penyebutan produk terdaftar "GitHub Copilot
//     CLI" yang rapat dengan token "ci" (jarak ≤4)
//     terblokir oleh keluarga CI. Ini harga jendela yang
//     diterima: pengecualian nama produk akan membuka
//     lubang parafrasa persis pada token yang dijaga.
//   - B-774: token subjek terdaftar "page"/"situs"/"halaman"
//     membebaskan klaim status, termasuk bila yang dimaksud
//     penulis sebenarnya halaman proyek itu sendiri.
//     Ambigu secara tulus — sebagian besar pemakaian kata
//     itu di permukaan ini memang halaman dokumentasi —
//     dan diterima sebagai batas daftar subjek.
//
// KELUARGA SINONIM (Fase 42 — keputusan pemilik
// 10 Nov 2026: konstruksi terbukti DIDAFTARKAN, lalu
// kelasnya DITUTUP DENGAN DOKUMENTASI):
//
//	Tiga kelompok parafrasa terbukti Putaran Bersih
//	#29 kini TERDAFTAR sebagai konstruksi frasa
//	(preseden B-777 — bukan kutub jendela), dan
//	pengunciannya dua arah ada di
//	fase42_sensus_sinonim_terdaftar_test.go:
//
//	- B-782: varian frasa status Indonesia — "terbuka
//	  lebar untuk …", "terbuka bagi …", "telah dibuka
//	  untuk …", "tersedia untuk …" (objek publik/
//	  umum; tiga bentuk pertama dengan "publik" sudah
//	  tertangkap jendela, sedangkan "tersedia untuk
//	  publik" terbukti lolos oleh probe Fase 42 dan
//	  kini ikut tertangkap — pasangan didaftarkan
//	  lengkap sejajar preseden B-777).
//	- B-783: objek Inggris "everyone" dengan predikat
//	  ketersediaan himpunan konstruksi "to the
//	  public" ditambah "visible" ("visible to
//	  everyone", "accessible to everyone").
//	- B-784: konstruksi pasif keluarga unduh
//	  "diunduh oleh umum/publik".
//
//	BATAS KELASNYA TETAP DINYATAKAN: penjaga ini
//	mencakup konstruksi yang TERDAFTAR. Parafrasa
//	bahasa alami DI LUAR konstruksi terdaftar adalah
//	batas terbuka yang dinyatakan — sinonimi pada
//	prinsipnya terbuka. Instans masa depan dari
//	kelas itu adalah instans batas (dicatat dan
//	dinilai terhadap kop ini), BUKAN kekalahan
//	mekanisme; sebaliknya kekalahan atas konstruksi
//	yang TERDAFTAR tetap cacat dan kandidat putaran.
//
// FASE 43 — MR-A: TOLERANSI SISIPAN TERBATAS PADA
// KONSTRUKSI FRASA (B-787; Putaran Bersih #30 W2-K1).
// Ketiga konstruksi Fase 42 kalah oleh sisipan kata
// netral di tengah urutannya: seluruh token konstruksi
// hadir berurutan tetapi terputus 1–2 kata keterangan
// ("terbuka lebar SEKALI untuk umum", "diunduh SECARA
// LANGSUNG oleh publik"), dan konstruksi Inggris kalah
// oleh jeda 5 token melampaui jendela predikatnya
// ("visible, as of this morning, clearly to everyone").
// Menurut aturan keputusan pemilik itu kekalahan
// konstruksi TERDAFTAR — kandidat sungguhan, bukan
// parafrasa baru. Akarnya terisolasi PB#30: konstruksi
// Indonesia/unduh adalah urutan token PERSIS tanpa
// jendela sama sekali, sedangkan konstruksi Inggris
// berjendela — asimetri di dalam mekanisme sendiri.
// Perbaikannya menyelaraskan keduanya pada semangat
// yang sama, dengan batas yang dipilih DARI BUKTI:
//
//   - Konstruksi Indonesia + pasif unduh: urutan
//     JANGKAR konstruksi kini boleh terputus sisipan
//     hingga 2 token di antara dua jangkar berurutan,
//     dengan syarat setiap token sisipan NETRAL —
//     bukan anggota himpunan token bermakna mana pun
//     pada model ini (tokenBermaknaRumah: semua
//     himpunan keluarga + kata kunci konstruksi +
//     penanda historis). Batas 2 adalah sisipan
//     terbesar pada bentuk terbukti PB#30 (1–2 kata);
//     sisipan 3 kata atau lebih berada di luar
//     toleransi dan dinyatakan sebagai batas di sini.
//   - Konstruksi Inggris ("to the (general) public",
//     "to everyone"): jendela predikat diperlebar dari
//     ≤3 menjadi ≤6 token sebelum "to" — bentuk
//     terbukti berjeda 5 token di antara predikat dan
//     "to" (jarak predikat 6).
//
// BATAS YANG TETAP DINYATAKAN pada toleransi ini:
// sisipan yang memuat token bermakna MEMUTUS rantai
// jangkar — frasa sumber seperti "diunduh dari server
// oleh umum" tetap LOLOS-bercatatan (kata sisipannya
// bukan keterangan netral; "server" adalah token
// bermakna), dikunci di fase43_sensus_sisipan_test.go.
// Dan toleransi TIDAK menelan instans batas PB#30:
// imbuhan terisolasi ("pengunduhan", "terunduh" —
// tokennya bukan jangkar), objek tak-terdaftar
// ("masyarakat", "siapa pun" — bukan objek jangkar),
// dan preposisi "for" (bukan jangkar "to") tetap di
// luar persis seperti dinyatakan kelasnya masing-masing.
// Rumah resmi sejak 11 Des 2026: GitHub RouteX-ID/Route-X
// (publik sejak 13 Des 2026, B-1903). Era GitLab/Buildkite
// (8 Nov–11 Des 2026) historis;
// slug era itu masuk lapisan terlarang di test utama.
const rumahResmiRouteX = "github.com/RouteX-ID/Route-X"

// docsDiLuarCakupanRumah: berkas *.md di docs/ yang BUKAN
// panduan prosedural — dikecualikan dari sapuan penunjuk
// rumah beserta alasannya (daftar eksplisit per mandat
// B-745; berkas baru tidak otomatis masuk sini).
var docsDiLuarCakupanRumah = map[string]string{
	"docs/audit-report-final.md": "laporan audit historis bertanggal (catatan keadaan masa lalu, bukan instruksi tindakan)",
}

// paragrafRumah adalah satu paragraf pada permukaan
// bernama: baris-baris berurutan tanpa baris kosong,
// dinilai sebagai satu teks (Fase 40, B-769).
type paragrafRumah struct {
	baris int    // nomor baris pertama (0-based)
	teks  string // gabungan baris dengan "\n"
}

// pecahParagrafRumah memecah isi berkas menjadi paragraf:
// pemisahnya baris kosong (atau hanya spasi). Klaim yang
// terbagi oleh baris kosong berada di paragraf berbeda dan
// tidak digabung — secara render Markdown itu memang
// bukan satu klaim.
func pecahParagrafRumah(isi string) []paragrafRumah {
	var hasil []paragrafRumah
	var kini []string
	awal := 0
	tutup := func() {
		if len(kini) > 0 {
			hasil = append(hasil, paragrafRumah{baris: awal, teks: strings.Join(kini, "\n")})
			kini = nil
		}
	}
	for i, baris := range strings.Split(isi, "\n") {
		if strings.TrimSpace(baris) == "" {
			tutup()
			continue
		}
		if len(kini) == 0 {
			awal = i
		}
		kini = append(kini, baris)
	}
	tutup()
	return hasil
}

// tokenKataRumah memecah baris menjadi token kata atas
// salinan huruf-kecilnya: urutan [a-z0-9]+. Semua penilaian
// keluarga berjalan atas token ini — batas kata adalah
// sifat bawaan tokenisasi, bukan pemeriksaan tambahan.
func tokenKataRumah(baris string) []string {
	return strings.FieldsFunc(strings.ToLower(baris), func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9')
	})
}

// barisHistorisRumah melaporkan apakah baris memuat penanda
// historis yang DIKENALI (Fase 39, B-757 + W3-S1):
// ternormalisasi huruf dan sadar batas kata — penanda
// adalah token utuh atau frasa token berurutan.
func barisHistorisRumah(baris string) bool {
	toks := tokenKataRumah(baris)
	for i, t := range toks {
		switch {
		case t == "historis" || t == "tertangguh":
			return true
		case t == "era" && i+1 < len(toks) && toks[i+1] == "github":
			return true
		case t == "sebelum" && i+3 < len(toks) &&
			toks[i+1] == "pindah" && toks[i+2] == "ke" && toks[i+3] == "gitlab":
			return true
		}
	}
	return false
}

// frasaKonteksModul: frasa yang membuat penyebutan slug
// terbaca sebagai pernyataan identitas internal modul
// (pengecualian B-759), dinilai atas baris huruf-kecil.
var frasaKonteksModul = []string{
	"path modul",
	"module path",
	"identitas internal",
	"internal module",
	"go.mod",
}

// barisPenjelasanModul melaporkan apakah baris adalah
// kalimat penjelas status-modul yang dikecualikan: memuat
// slug path modul DAN setidaknya satu frasa konteks modul.
func barisPenjelasanModul(baris string) bool {
	kecil := strings.ToLower(baris)
	if !strings.Contains(kecil, "github.com/nexgen-x/route-x") {
		return false
	}
	for _, frasa := range frasaKonteksModul {
		if strings.Contains(kecil, frasa) {
			return true
		}
	}
	return false
}

// jarakTokenMin mengembalikan jarak token terkecil antara
// token dari himpunan a dan token dari himpunan b.
func jarakTokenMin(toks []string, a, b map[string]bool) (int, bool) {
	terbaik := -1
	for i, t := range toks {
		if !a[t] {
			continue
		}
		for j, u := range toks {
			if !b[u] {
				continue
			}
			d := i - j
			if d < 0 {
				d = -d
			}
			if terbaik < 0 || d < terbaik {
				terbaik = d
			}
		}
	}
	return terbaik, terbaik >= 0
}

func himpunanToken(kata ...string) map[string]bool {
	h := make(map[string]bool, len(kata))
	for _, k := range kata {
		h[k] = true
	}
	return h
}

var (
	tokenGithubRumah = himpunanToken("github")
	tokenCIRumah     = himpunanToken("ci", "actions")
	// tokenUnduhRumah: bentuk Inggris + padanan Indonesia
	// (Fase 40, B-770).
	tokenUnduhRumah = himpunanToken("download", "downloadable", "downloaded", "downloads", "downloading",
		"unduh", "diunduh", "mengunduh")
	// tokenAnonimRumah: bentuk Inggris + padanan Indonesia
	// (Fase 40, B-770).
	tokenAnonimRumah = himpunanToken("anonymous", "anonymously", "anyone", "freely", "publicly",
		"siapa", "bebas")
	tokenAksesRumah  = himpunanToken("access")
	tokenTanpaRumah  = himpunanToken("without", "no")
	tokenAkunRumah   = himpunanToken("akun", "account")
	tokenTanpaAkun   = himpunanToken("without", "no", "tanpa")
	tokenSubjekRumah = himpunanToken("repo", "repository", "repositori", "project", "proyek")
	// tokenObjekRumah: objek unduhan yang menyangkut rumah
	// (konteks objek keluarga unduh, Fase 40 B-771).
	tokenObjekRumah = himpunanToken("release", "releases", "rilis", "binary", "binaries", "biner",
		"installer", "project", "proyek", "repo", "repository", "repositori",
		"asset", "assets", "aset", "tarball")
	// tokenObjekLainRumah: subjek objek lain yang dikenali
	// untuk keluarga unduh (Fase 40, B-771) — keberadaannya
	// tanpa objek rumah membebaskan baris dari penilaian
	// unduh, sejajar gerbang subjek keluarga status.
	tokenObjekLainRumah = himpunanToken("fixture", "fixtures", "example", "examples", "contoh",
		"dataset", "datasets", "sample", "samples", "sampel", "demo")
	tokenKeadaanRumah = himpunanToken("is", "are", "was", "were", "been", "has", "have", "had",
		"made", "make", "makes", "become", "becomes", "became", "now",
		"adalah", "menjadi", "kini", "sekarang", "sudah", "telah")
	// tokenSubjekNonRumah: subjek teknis yang sah menyandang
	// status "public" di dokumentasi (konteks subjek B-758;
	// Fase 40 B-772 menambah subjek infrastruktur yang
	// terbukti dari pohon). Daftar ini TERBUKA untuk ditambah
	// dari bukti pohon — lihat kop berkas.
	tokenSubjekNonRumah = himpunanToken("endpoint", "endpoints", "documentation", "dokumentasi",
		"api", "webhook", "webhooks", "page", "pages", "halaman", "url", "urls", "link", "tautan",
		"website", "situs", "server", "service", "services", "layanan", "blog", "article", "artikel",
		"image", "gambar", "file", "berkas", "function", "fungsi", "method", "metode", "parameter",
		"field", "header", "route", "rute", "path", "jalur", "port", "protocol", "protokol",
		"token", "cookie", "session", "sesi", "request", "response", "respons",
		"sertifikat", "certificate", "host", "domain")
)

// tokenBermaknaRumah: gabungan SEMUA token yang membawa
// makna terdaftar pada model ini — seluruh himpunan token
// keluarga di atas, kata kunci konstruksi frasa, token
// frasa CI Indonesia, dan penanda historis. Dipakai untuk
// menilai kenetralan sisipan konstruksi (Fase 43, B-787):
// sebuah kata adalah sisipan netral hanya bila ia BUKAN
// salah satu token ini.
var tokenBermaknaRumah = func() map[string]bool {
	gabung := himpunanToken(
		// kata kunci konstruksi frasa
		"terbuka", "tersedia", "dibuka", "lebar", "untuk", "bagi", "oleh",
		"to", "the", "general", "public", "publicly", "publik", "umum", "everyone",
		"open", "available", "accessible", "free", "visible",
		// frasa CI Indonesia (B-770)
		"integrasi", "berkelanjutan",
		// penanda historis (B-757)
		"historis", "tertangguh", "era", "sebelum", "pindah", "ke", "gitlab",
	)
	for _, h := range []map[string]bool{
		tokenGithubRumah, tokenCIRumah, tokenUnduhRumah, tokenAnonimRumah,
		tokenAksesRumah, tokenTanpaRumah, tokenAkunRumah, tokenTanpaAkun,
		tokenSubjekRumah, tokenObjekRumah, tokenObjekLainRumah,
		tokenKeadaanRumah, tokenSubjekNonRumah,
	} {
		for k := range h {
			gabung[k] = true
		}
	}
	return gabung
}()

// batasSisipanKonstruksiRumah: jumlah token sisipan
// netral maksimum di antara dua jangkar berurutan pada
// konstruksi frasa Indonesia/unduh (Fase 43, B-787 —
// batas dipilih dari bukti PB#30: sisipan terbukti
// terbesar 2 kata).
const batasSisipanKonstruksiRumah = 2

// tokenNetralSisipanRumah melaporkan apakah token boleh
// menyisipi konstruksi frasa: netral berarti tidak
// membawa makna terdaftar apa pun pada model ini.
func tokenNetralSisipanRumah(t string) bool {
	return !tokenBermaknaRumah[t]
}

// cocokKonstruksiSisipanDari menilai urutan jangkar yang
// dimulai PERSIS pada toks[dari]: jangkar pertama harus
// toks[dari] sendiri; di antara dua jangkar berurutan
// boleh ada paling banyak batasSisipanKonstruksiRumah
// token sisipan, dan setiap token sisipan harus netral —
// token bermakna yang bukan jangkar berikutnya memutus
// rantai (batas yang dinyatakan di kop, Fase 43).
func cocokKonstruksiSisipanDari(toks []string, dari int, jangkar ...string) bool {
	if dari < 0 || dari >= len(toks) || toks[dari] != jangkar[0] {
		return false
	}
	pos := dari
	for _, j := range jangkar[1:] {
		ketemu := -1
		for k := pos + 1; k < len(toks) && k-pos-1 <= batasSisipanKonstruksiRumah; k++ {
			if toks[k] == j {
				ketemu = k
				break
			}
			if !tokenNetralSisipanRumah(toks[k]) {
				break
			}
		}
		if ketemu < 0 {
			return false
		}
		pos = ketemu
	}
	return true
}

// cocokKonstruksiSisipan menilai urutan jangkar konstruksi
// frasa dari titik awal mana pun pada baris.
func cocokKonstruksiSisipan(toks []string, jangkar ...string) bool {
	for i := range toks {
		if cocokKonstruksiSisipanDari(toks, i, jangkar...) {
			return true
		}
	}
	return false
}

// keluargaCIRumah (B-752/B-753): token rumah lama bersama
// token CI dalam jendela ≤4 token — menangkap "GitHub
// Actions" dan parafrasanya ("CI GitHub", "GitHub's CI",
// "alur CI GitHub") pada semua permukaan, bukan hanya
// docs/. Nama produk pihak ketiga ("GitHub Copilot CLI")
// tidak memuat token ci/actions dan tidak tertangkap.
// Fase 40 (B-770): frasa Indonesia "integrasi berkelanjutan"
// adalah posisi CI juga — token "berkelanjutan" yang
// didahului "integrasi" (jarak ≤2). Jendela ≤4 adalah
// batas terukur (B-766, terdokumentasi di kop).
func keluargaCIRumah(toks []string) bool {
	var posCI, posGithub []int
	for i, t := range toks {
		if tokenCIRumah[t] {
			posCI = append(posCI, i)
		}
		if t == "berkelanjutan" {
			for j := i - 2; j < i; j++ {
				if j >= 0 && toks[j] == "integrasi" {
					posCI = append(posCI, i)
				}
			}
		}
		if tokenGithubRumah[t] {
			posGithub = append(posGithub, i)
		}
	}
	for _, i := range posCI {
		for _, j := range posGithub {
			d := i - j
			if d < 0 {
				d = -d
			}
			if d <= 4 {
				return true
			}
		}
	}
	return false
}

// keluargaUnduhRumah (B-754; Fase 40 B-767+B-770+B-771):
// token unduh berjarak ≤10 dari penanda anonimitas — token
// anonimitas langsung (Inggris + Indonesia), konstruksi
// pasif "diunduh oleh umum/publik" (Fase 42, B-784;
// bertoleransi sisipan netral terbatas sejak Fase 43,
// B-787), token "access"
// yang didampingi "without"/"no" berjarak ≤3 ("without
// access", "no access required"), atau token "akun"/
// "account" yang didampingi "without"/"no"/"tanpa"
// berjarak ≤3 ("tanpa akun"). Konstruksi yang terbentuk
// hanya dinilai bila konteks objeknya rumah: ada token
// objek rumah, atau tidak ada subjek objek lain yang
// dikenali (B-771, sejajar gerbang subjek keluarga status).
func keluargaUnduhRumah(toks []string) bool {
	// Posisi penanda anonimitas tidak langsung.
	var posisi []int
	for i, t := range toks {
		if tokenAnonimRumah[t] {
			posisi = append(posisi, i)
		}
		// Fase 42 (B-784): konstruksi pasif yang
		// terbukti lolos di Putaran Bersih #29 —
		// "diunduh oleh umum/publik": kata benda pihak
		// pengunduh sebagai penanda anonimitas pada
		// urutan jangkar ini (kata benda itu di luar
		// himpunan tokenAnonimRumah). Fase 43 (B-787):
		// urutan jangkarnya kini bertoleransi sisipan
		// netral terbatas (cocokKonstruksiSisipanDari).
		if t == "diunduh" {
			for _, objek := range []string{"umum", "publik"} {
				if cocokKonstruksiSisipanDari(toks, i, "diunduh", "oleh", objek) {
					posisi = append(posisi, i)
				}
			}
		}
	}
	if d, ok := jarakTokenMin(toks, tokenAksesRumah, tokenTanpaRumah); ok && d <= 3 {
		for i, t := range toks {
			if tokenAksesRumah[t] {
				posisi = append(posisi, i)
			}
		}
	}
	if d, ok := jarakTokenMin(toks, tokenAkunRumah, tokenTanpaAkun); ok && d <= 3 {
		for i, t := range toks {
			if tokenAkunRumah[t] {
				posisi = append(posisi, i)
			}
		}
	}
	terbentuk := false
	for i, t := range toks {
		if !tokenUnduhRumah[t] {
			continue
		}
		for _, j := range posisi {
			d := i - j
			if d < 0 {
				d = -d
			}
			if d <= 10 {
				terbentuk = true
			}
		}
	}
	if !terbentuk {
		return false
	}
	objekRumah, objekLain := false, false
	for _, t := range toks {
		if tokenObjekRumah[t] {
			objekRumah = true
		}
		if tokenObjekLainRumah[t] {
			objekLain = true
		}
	}
	// Objek rumah selalu menang; objek lain hanya
	// membebaskan bila tak ada objek rumah sama sekali.
	return objekRumah || !objekLain
}

// keluargaStatusRumah (B-755 + B-758, satu keluarga): baris
// menyatakan status publik atas subjek rumah. Konstruksi
// status dikenali dari kata keadaan berjarak ≤5 dari
// "public"/"publicly"/"publik" (Fase 40, B-768 — naik dari
// ≤3; jarak 6 sengaja TIDAK diambil, lihat kop), pasangan
// "publicly accessible", atau frasa ketersediaan publik
// ("open to the public" / "open to the general public",
// "terbuka untuk publik" / "terbuka untuk umum" — "umum"
// sejajar "publik" pada konstruksi FRASA sejak Fase 41,
// B-777; pada kutub jendela ia sengaja TIDAK didaftarkan,
// lihat butir B-777 di kop). Sejak Fase 42 keluarga ini
// juga mengakui varian frasa terbukti Putaran Bersih #29:
// sisipan/preposisi/verba/predikat ketersediaan Indonesia
// (B-782) dan objek "everyone" Inggris (B-783) — semuanya
// konstruksi frasa, bukan kutub jendela. Sejak Fase 43
// (B-787) konstruksi frasa Indonesia dinilai sebagai
// urutan jangkar bertoleransi sisipan netral ≤2 dan
// jendela predikat Inggris diperlebar ke ≤6 (lihat
// bagian Fase 43 di kop berkas). Konteks subjek: dinilai hanya
// bila ada token subjek rumah, atau tidak ada token subjek
// non-rumah yang dikenali.
func keluargaStatusRumah(toks []string) bool {
	konstruksi := false
	for i, t := range toks {
		if t == "public" || t == "publicly" || t == "publik" {
			for j := i - 5; j <= i+5; j++ {
				if j >= 0 && j < len(toks) && j != i && tokenKeadaanRumah[toks[j]] {
					konstruksi = true
				}
			}
		}
		if t == "publicly" && ((i+1 < len(toks) && toks[i+1] == "accessible") ||
			(i > 0 && toks[i-1] == "accessible")) {
			konstruksi = true
		}
		// Jendela predikat konstruksi Inggris diperlebar
		// Fase 43 (B-787) dari ≤3 menjadi ≤6 token
		// sebelum "to": bentuk terbukti PB#30 berjeda
		// 5 token di antara predikat dan "to" (jarak
		// predikat 6) — lihat bagian Fase 43 di kop.
		if t == "to" && i+2 < len(toks) && toks[i+1] == "the" && toks[i+2] == "public" {
			for j := i - 6; j < i; j++ {
				if j >= 0 && (toks[j] == "open" || toks[j] == "available" || toks[j] == "accessible" || toks[j] == "free") {
					konstruksi = true
				}
			}
		}
		if t == "to" && i+3 < len(toks) && toks[i+1] == "the" && toks[i+2] == "general" && toks[i+3] == "public" {
			for j := i - 6; j < i; j++ {
				if j >= 0 && (toks[j] == "open" || toks[j] == "available" || toks[j] == "accessible" || toks[j] == "free") {
					konstruksi = true
				}
			}
		}
		// Fase 42 (B-783): padanan Inggris "… to
		// everyone" — himpunan predikat konstruksi
		// "to the (general) public" yang sama, ditambah
		// "visible" yang terbukti lolos di Putaran
		// Bersih #29; objek statusnya "everyone".
		// Jendelanya ikut diperlebar Fase 43 (B-787).
		if t == "to" && i+1 < len(toks) && toks[i+1] == "everyone" {
			for j := i - 6; j < i; j++ {
				if j >= 0 && (toks[j] == "open" || toks[j] == "available" || toks[j] == "accessible" || toks[j] == "free" || toks[j] == "visible") {
					konstruksi = true
				}
			}
		}
	}
	// Konstruksi frasa Indonesia — B-777 ("terbuka
	// untuk …") + varian terbukti B-782 ("terbuka
	// lebar untuk …", "terbuka bagi …", "telah dibuka
	// untuk …", "tersedia untuk …"; objek publik/umum,
	// pasangan didaftarkan lengkap sejajar preseden
	// B-777). Sejak Fase 43 (B-787) urutan jangkarnya
	// dinilai dengan toleransi sisipan netral terbatas
	// (cocokKonstruksiSisipan), bukan lagi urutan token
	// persis — bentuk persis adalah kasus sisipan-nol
	// dari penilaian yang sama.
	for _, objek := range []string{"publik", "umum"} {
		if cocokKonstruksiSisipan(toks, "terbuka", "untuk", objek) ||
			cocokKonstruksiSisipan(toks, "terbuka", "lebar", "untuk", objek) ||
			cocokKonstruksiSisipan(toks, "terbuka", "bagi", objek) ||
			cocokKonstruksiSisipan(toks, "telah", "dibuka", "untuk", objek) ||
			cocokKonstruksiSisipan(toks, "tersedia", "untuk", objek) {
			konstruksi = true
		}
	}
	if !konstruksi {
		return false
	}
	subjekRumah, subjekLain := false, false
	for _, t := range toks {
		if tokenSubjekRumah[t] {
			subjekRumah = true
		}
		if tokenSubjekNonRumah[t] {
			subjekLain = true
		}
	}
	// Subjek rumah selalu menang; subjek non-rumah hanya
	// membebaskan bila tak ada subjek rumah sama sekali.
	return subjekRumah || !subjekLain
}

// nilaiBarisRumah menilai satu UNIT TEKS pada permukaan
// bernama dan mengembalikan daftar pelanggarannya (kosong
// = lolos). Sejak Fase 40 (B-769) unit penilaian sensus
// pohon adalah PARAGRAF (lihat pecahParagrafRumah); test
// model memanggilnya dengan baris tunggal, yang adalah
// paragraf degenerate. Lapisan `terlarang` tidak dinilai
// di sini — ia berlaku seluruh-berkas tanpa pengecualian
// (lihat test utama).
func nilaiBarisRumah(nama, baris string) []string {
	var langgar []string
	kecil := strings.ToLower(baris)
	toks := tokenKataRumah(baris)
	historis := barisHistorisRumah(baris)

	// Lapisan slug: host+akun rumah lama (B-756), dengan
	// dua pengecualian baris yang dinyatakan di kop.
	if strings.Contains(kecil, "github.com/nexgen-x") &&
		!strings.Contains(kecil, `grep -q "github.com/nexgen-x/route-x"`) &&
		!barisPenjelasanModul(baris) {
		langgar = append(langgar, "slug rumah lama (github.com/NexGen-X…)")
	}

	// Rumah kini (11 Des 2026): proyek kembali ke GitHub di
	// github.com/RouteX-ID/Route-X. Klaim CI GitHub yang
	// terikat eksplisit pada slug rumah kini dalam paragraf
	// yang sama adalah klaim aktif yang sah, bukan penunjuk
	// rumah lama; klaim CI GitHub generik tanpa slug itu
	// tetap tertangkap (korpus Fase 40 tidak berubah).
	rumahKini := strings.Contains(kecil, "github.com/routex-id/route-x")

	if !historis {
		if keluargaCIRumah(toks) && !rumahKini {
			langgar = append(langgar, "klaim CI rumah lama")
		}
		// Sejak repo rumah kini publik (13 Des 2026) dan rilis
		// v1.9.0 terbit dari rumah itu (18 Des 2026): klaim unduh
		// anonim yang terikat eksplisit pada slug rumah kini
		// dalam paragraf yang sama adalah klaim aktif yang sah,
		// sejajar pengecualian CI + status publik di atas/bawah;
		// klaim unduh anonim generik tanpa slug tetap tertangkap.
		if keluargaUnduhRumah(toks) && !rumahKini {
			langgar = append(langgar, "klaim unduh anonim")
		}
		// Sejak 13 Des 2026 repo rumah kini publik (B-1903):
		// klaim status publik yang terikat eksplisit pada slug
		// rumah kini dalam paragraf yang sama adalah klaim
		// aktif yang sah, sejajar pengecualian CI di atas;
		// klaim publik generik tanpa slug itu tetap tertangkap.
		if keluargaStatusRumah(toks) && !rumahKini {
			langgar = append(langgar, "klaim status publik rumah")
		}
		// Khusus panduan prosedural docs/ (B-745): token
		// GitHub apa pun tanpa penanda historis
		// mengarahkan pembaca ke rumah mati; pengecualian
		// modul B-759 berlaku sama di sini.
		if strings.HasPrefix(nama, "docs/") && !barisPenjelasanModul(baris) && !rumahKini {
			for _, t := range toks {
				if t == "github" {
					langgar = append(langgar, "sebutan GitHub di panduan prosedural")
					break
				}
			}
		}
	}
	return langgar
}

func berkasCakupanRumah(t *testing.T) map[string]string {
	t.Helper()
	hasil := map[string]string{}
	for _, nama := range []string{
		"install-native.sh", "README.md", "SECURITY.md",
		"CONTRIBUTING.md", "AGENTS.md",
	} {
		b, err := os.ReadFile(filepath.Join("..", nama))
		if err != nil {
			t.Fatalf("membaca permukaan rumah %s: %v", nama, err)
		}
		hasil[nama] = string(b)
	}
	akar := filepath.Join("..", ".agents")
	err := filepath.Walk(akar, func(jalur string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		if info.IsDir() {
			return nil
		}
		b, err := os.ReadFile(jalur)
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel("..", jalur)
		hasil[rel] = string(b)
		return nil
	})
	if err != nil {
		t.Fatalf("menyapu .agents/: %v", err)
	}
	// Panduan prosedural docs/ (Fase 38, B-745): semua *.md
	// default-tercakup kecuali daftar pengecualian eksplisit.
	akarDocs := filepath.Join("..", "docs")
	err = filepath.Walk(akarDocs, func(jalur string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		if info.IsDir() || !strings.HasSuffix(info.Name(), ".md") {
			return nil
		}
		rel, _ := filepath.Rel("..", jalur)
		rel = filepath.ToSlash(rel)
		if _, luar := docsDiLuarCakupanRumah[rel]; luar {
			return nil
		}
		b, err := os.ReadFile(jalur)
		if err != nil {
			return err
		}
		hasil[rel] = string(b)
		return nil
	})
	if err != nil {
		t.Fatalf("menyapu docs/: %v", err)
	}
	return hasil
}

func TestFase37SensusPenunjukRumah(t *testing.T) {
	berkas := berkasCakupanRumah(t)

	// Bentuk rumah lama/alur mati yang dilarang di SEMUA
	// permukaan cakupan, tanpa pengecualian — dinilai atas
	// salinan huruf-kecil seluruh berkas (normalisasi Fase
	// 39 berlaku juga di lapisan ini).
	terlarang := []string{
		"gitlab.com/alfacorp-group/route-x", // slug rumah era GitLab, historis sejak 11 Des 2026
		"genx-id/route-x",                   // namespace GitLab lama (B-739)
		"raw.githubusercontent.com",         // unduhan mentah GitHub (B-740)
		"uploads.github.com",                // unggah aset GitHub (B-741)
		".gitlab-ci.yml",                    // rumah CI era GitLab, historis sejak 11 Des 2026
		".buildkite/",                       // rumah CI era Buildkite, historis sejak 11 Des 2026
	}
	for nama, isi := range berkas {
		kecil := strings.ToLower(isi)
		for _, pola := range terlarang {
			if strings.Contains(kecil, pola) {
				t.Errorf("%s masih memuat penunjuk rumah lama %q — rumah resmi kini %s", nama, pola, rumahResmiRouteX)
			}
		}
		// Unit penilaian: paragraf untuk permukaan prosa;
		// install-native.sh per baris (keputusan B-769 di
		// kop berkas — baris skrip adalah pernyataan, bukan
		// prosa terbungkus).
		var unit []paragrafRumah
		if nama == "install-native.sh" {
			for i, baris := range strings.Split(isi, "\n") {
				unit = append(unit, paragrafRumah{baris: i, teks: baris})
			}
		} else {
			unit = pecahParagrafRumah(isi)
		}
		for _, par := range unit {
			for _, langgar := range nilaiBarisRumah(nama, par.teks) {
				t.Errorf("%s:%d %s tanpa penanda historis yang dikenali (penanda harus kata utuh: historis / tertangguh / era GitHub / sebelum pindah ke GitLab, dan harus berada dalam paragraf yang sama dengan klaimnya — baris-baris berurutan tanpa baris kosong dinilai sebagai satu paragraf) pada paragraf: %s",
					nama, par.baris+1, langgar, strings.TrimSpace(par.teks))
			}
		}
	}

	// Jangkar positif: permukaan kunci benar-benar menunjuk
	// konstanta rumah resmi (bukan sekadar bersih dari yang
	// lama).
	jangkar := []struct {
		berkas string
		isi    string
	}{
		{"install-native.sh", "https://" + rumahResmiRouteX + ".git"},
		{"install-native.sh", "https://" + rumahResmiRouteX + "/releases/download/"},
		{"README.md", "https://" + rumahResmiRouteX + ".git"},
		{"README.md", "https://" + rumahResmiRouteX + "/raw/main/install-native.sh"},
		{"README.md", "https://" + rumahResmiRouteX + "/actions/workflows/ci.yml/badge.svg"},
		{"SECURITY.md", "https://" + rumahResmiRouteX},
		{"CONTRIBUTING.md", "https://" + rumahResmiRouteX + ".git"},
		{"AGENTS.md", rumahResmiRouteX},
		{"docs/deploy-render.md", rumahResmiRouteX},
	}
	for _, j := range jangkar {
		if !strings.Contains(berkas[j.berkas], j.isi) {
			t.Errorf("%s tidak memuat penunjuk rumah resmi %q", j.berkas, j.isi)
		}
	}
}

// TestFase39ModelSensusRumah mengunci MODEL Fase 39 dari dua
// arah dengan baris-baris matriks Putaran Bersih #26:
// mutasi yang LOLOS di #26 (PB26-06…10) kini WAJIB gagal;
// baris sah yang MERAH keliru di #26 (PB26-11…13) kini WAJIB
// lolos; dan ketat-by-design yang dinyatakan (negasi tanpa
// penanda, kutipan slug berpenanda) WAJIB tetap gagal.
func TestFase39ModelSensusRumah(t *testing.T) {
	gagal := []struct{ nama, baris string }{
		// PB26-06 — varian kapital klaim CI.
		{"README.md", "CI proyek ini berjalan di Github Actions."},
		{"README.md", "CI proyek ini berjalan di github actions."},
		{"docs/deploy-render.md", "Github Actions dipakai untuk CI."},
		// PB26-07 — parafrasa CI.
		{"README.md", "Pipeline memakai CI GitHub untuk setiap perubahan."},
		{"README.md", "GitHub's CI memeriksa setiap merge request."},
		{"README.md", "alur CI GitHub memeriksa setiap merge request."},
		// PB26-08 — keluarga unduh-anonim.
		{"README.md", "Release binaries can be downloaded by anyone."},
		{"README.md", "The installer is freely downloadable."},
		{"README.md", "The installer is publicly downloadable."},
		{"README.md", "Assets are available for anonymous download."},
		{"README.md", "Binaries are downloadable without access checks."},
		// PB26-09 — keluarga status-publik (subjek rumah /
		// tanpa subjek lain: subjek bawaan dokumen = proyek).
		{"README.md", "This repository is now public."},
		{"README.md", "The repo has been made public."},
		{"README.md", "This project is open to the public."},
		{"README.md", "This repository is publicly accessible."},
		{"README.md", "is now public"},
		// PB26-10 — slug host+akun telanjang.
		{"README.md", "Lihat https://github.com/NexGen-X untuk rilis."},
		{"docs/deploy-render.md", "Lihat https://github.com/NexGen-X untuk rilis."},
		{"README.md", "git clone https://github.com/NexGen-X/Route-X.git"},
		// Bentuk asal yang sudah tertangkap sebelum Fase 39.
		{"README.md", "CI berjalan di GitHub Actions."},
		{"README.md", "Release binaries are downloadable anonymously."},
		{"README.md", "Repository is public."},
		// W3-S1 — substring penanda di tengah kata TIDAK
		// membuka pengecualian.
		{"README.md", "Pada era ahistoris ini, CI berjalan di GitHub Actions."},
		{"README.md", "Secara historisnya, CI berjalan di GitHub Actions."},
		// Ketat by design (PB#26 W3): negasi tanpa penanda
		// tetap gagal; slug berpenanda pun tetap gagal
		// (lapisan slug tanpa pengecualian penanda).
		{"README.md", "Release binaries are not downloadable anonymously; you must sign in to GitLab."},
		{"README.md", "CI proyek ini bukan lagi di GitHub Actions; pipeline berjalan di GitLab CI."},
		{"README.md", "Repositori lama berada di github.com/NexGen-X/Route-X (historis)."},
	}
	for _, tc := range gagal {
		if got := nilaiBarisRumah(tc.nama, tc.baris); len(got) == 0 {
			t.Errorf("baris %q di %s LOLOS, mau tertangkap model Fase 39", tc.baris, tc.nama)
		}
	}

	lolos := []struct{ nama, baris string }{
		// PB26-11 — penanda kapital awal kalimat / utuh.
		{"README.md", "Historis: proyek ini pernah memakai GitHub Actions untuk CI."},
		{"README.md", "HISTORIS — GitHub Actions pernah dipakai untuk CI."},
		{"README.md", "Tertangguh: akun lama menjalankan GitHub Actions."},
		{"README.md", "Era GitHub: CI berjalan di GitHub Actions."},
		{"README.md", "Sebelum pindah ke GitLab, CI memakai GitHub Actions."},
		// PB26-12 — subjek non-rumah WAJIB lolos.
		{"README.md", "The `/healthz` endpoint is public and requires no authentication."},
		{"README.md", "This public API documentation is served at /docs."},
		{"docs/QUICKSTART.md", "Endpoint `/healthz` is public dan tidak butuh autentikasi."},
		// PB26-13 — kalimat penjelas status-modul, dua arah
		// (lolos di sini; arah sebaliknya — slug fungsional
		// tanpa konteks modul — ada di daftar gagal).
		{"README.md", "The Go module path `github.com/NexGen-X/Route-X` in `go.mod` is an internal module identity, not a home pointer."},
		{"docs/QUICKSTART.md", "Path modul `github.com/NexGen-X/Route-X` adalah identitas internal modul, bukan penunjuk rumah."},
		// Rumah kini 11 Des 2026: klaim CI GitHub terikat
		// slug rumah kini lolos; tanpa slug tetap gagal
		// (arah gagalnya ada di daftar gagal di atas).
		{"README.md", "CI berjalan di GitHub Actions untuk github.com/RouteX-ID/Route-X."},
		{"docs/QUICKSTART.md", "CI GitHub di github.com/RouteX-ID/Route-X wajib hijau."},
		// B-1903: klaim status publik terikat slug rumah kini lolos.
		{"README.md", "The project now lives in a public GitHub repository (github.com/RouteX-ID/Route-X)."},
		{"docs/deploy-render.md", "Repositori github.com/RouteX-ID/Route-X kini publik."},
		// Rilis v1.9.0: klaim unduh anonim terikat slug rumah kini lolos.
		{"README.md", "Release binaries at github.com/RouteX-ID/Route-X download anonymously."},
		// Kontrol jujur dari pohon kini.
		{"README.md", "The project is hosted on GitHub; see the repository link above."},
		{"docs/QUICKSTART.md", "Route-X dulu di GitHub (historis); kini di GitLab."},
		{"README.md", "provisioning for 11 tools (Claude Code, OpenCode, and GitHub Copilot CLI) — every tool is configured the same way."},
		{"install-native.sh", "if [ -f \"./go.mod\" ] && grep -q \"github.com/NexGen-X/Route-X\" \"./go.mod\" 2>/dev/null; then"},
	}
	for _, tc := range lolos {
		if got := nilaiBarisRumah(tc.nama, tc.baris); len(got) != 0 {
			t.Errorf("baris %q di %s tertangkap %v, mau lolos model Fase 39", tc.baris, tc.nama, got)
		}
	}
}
