package upstream

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"testing"
)

// Gerbang arsitektur B-537 — pola gerbang mekanis yang sama dengan
// TestCheckOrphans (internal/admin): inventaris permukaan berbahaya
// dipindai MEKANIS dari sumber, dan setiap situs harus TERDAFTAR di
// sini beserta alasannya. Situs baru yang belum terdaftar — atau
// pendaftaran yang sudah tidak punya situs — MENGGAGALKAN tes.
//
// Permukaan yang dijaga adalah permukaan B-517: mutasi pelapor
// pergeseran pemenang (UpdateSecret, MarkAuthFailure) yang berjalan
// di dalam transaksi TANPA registry penilaian tertunda akan menilai
// pergeseran dari keadaan yang belum tentu commit dan bisa selesai
// tanpa satu pun laporan — persis celah yang ditutup B-517 untuk
// jalur OAuthRepo.SimpanHasil*. Tanpa gerbang ini, konstruksi
// transaksional baru di masa depan bisa membuka kembali celah itu
// tanpa satu pun tes merah: tes perilaku yang ada hanya menguji
// jalur yang sudah dikenal.
//
// CAKUPAN PERSIS gerbang ini (dipersempit B-557 — klaim versi
// pertama menyiratkan penjagaan atas graf panggilan, padahal yang
// dihitung adalah SITUS TEKS):
//
// Yang dipindai adalah TEKS seluruh berkas .go non-tes di SELURUH
// pohon repo (internal/, cmd/, docs/, dan direktori mana pun di
// masa depan; web/ dikecualikan karena tidak memuat Go), untuk:
//
//  1. Panggilan mutasi pelapor `.UpdateSecret(` / `.MarkAuthFailure(`
//     — bentuk panggilan metode langsung pada ekspresi penerima
//     apa pun; sejak B-598 pola dilonggarkan ke
//     `\.(UpdateSecret|MarkAuthFailure)\s*\(` (spasi/komentar di
//     antara nama dan tanda buka ikut tertangkap) dan memindai
//     teks bersih (B-577), jadi penyebutan di komentar/string
//     bukan situs; sejak B-620 pola menjadi
//     `\.\s*(UpdateSecret|MarkAuthFailure)\s*\(` (spasi/komentar/
//     baris-baru sesudah TITIK ikut tertangkap).
//  2. Literal TAK BERKUALIFIKASI atas `CredentialRepo` / `OAuthRepo`
//     (konstruksi repo kredensial di luar konstruktor pun
//     tertangkap — selama ditulis tanpa kualifikasi paket; lihat
//     pengecualian literal berkualifikasi di bawah). Sejak B-621
//     (Fase 28) hitungan PINDAH ke AST (CompositeLit atas kedua
//     nama itu): nilai telanjang (`CredentialRepo{…}`), `&T{…}`,
//     dan `&(T{…})` ikut terhitung; `new(CredentialRepo|OAuthRepo)`
//     terhitung terpisah, dan literal ELIDED (`[]T{{…}}`,
//     `map[string]T{"k": {…}}`) terhitung lewat sapuan elided
//     (B-622). Spasi/komentar tidak relevan bagi AST; hitungan
//     memindai teks sumber (bukan bersih) karena AST tidak peduli
//     komentar/string.
//  3. Setiap penyebutan panggilan `penilaianPergeseranTertundaBaru(`
//     — bentuk penugasan apa pun (`:=`, `=`, argumen bersarang),
//     DITAMBAH deklarasi fungsinya sendiri yang terdaftar terpisah
//     per berkas; pembuatan registri TANPA panggilan konstruktor —
//     ENAM bentuk: nilai fungsi
//     (`f := penilaianPergeseranTertundaBaru`), literal struct
//     (`&penilaianPergeseranTertunda{`, hanya badan konstruktor
//     sendiri yang terdaftar — dihitung lewat AST sejak B-598),
//     `new(...)` (terlarang, termasuk bentuk ber-spasi sejak
//     B-574), konversi eksplisit dari tipe terdefinisi
//     (`penilaianPergeseranTertunda(R{...})`,
//     `CredentialRepo(R{...})`, `OAuthRepo(R{...})` — terlarang
//     sejak B-595), `var` yang DIISI field
//     (`r.perProvider = ...`, `r.qKomit = ...` — terlarang sejak
//     B-596, dihitung lewat AST sejak B-623 termasuk multi-assign/
//     deref/kurung; `var` TAK TERISI tetap bukan situs, lihat
//     bawah), dan literal ELIDED (terlarang sejak B-622 —
//     dirinci di bawah);
//     pengurasan `.jalankanPenilaianSesudahKomit(
//     <ekspresi apa pun>, <ekspresi apa pun>)` (argumen pertama
//     bebas sejak B-566 — tidak lagi terikat literal `ctx` —
//     argumen kedua ekspresi apa pun termasuk akses field
//     `r.tertunda`), pengurasan lewat NILAI-METODE atas drain
//     (`f := r.jalankanPenilaianSesudahKomit`, `f := t.jalankan` —
//     TERLARANG sejak B-576), dan panggilan internal
//     `.jalankan(` atas receiver NAMA APA PUN di pemilik registry
//     (bebas nama sejak B-597 — dulu terikat `tertunda`; spasi/
//     komentar sebelum `(` ikut tertangkap sejak B-598;
//     spasi/komentar/baris-baru sesudah titik sejak B-620).
//     Literal ELIDED atas registry (`[]penilaianPergeseranTertunda
//     {{…}}`, `map[string]penilaianPergeseranTertunda{"k": {…}}`,
//     nilai field struct pembungkus — bernama sejak B-622,
//     anonim sejak B-639, Fase 29) terhitung sejak B-622 —
//     begitu pula varian elided atas kedua repo (dihitung di (2)).
//     Seluruh hitungan (3) memindai teks yang SUDAH dikupas dari
//     komentar dan literal string (B-577): penyebutan nama di
//     prosa komentar/string bukan situs dan tidak terhitung; nama
//     juga dijangkar `\b` di kedua sisi, jadi identifier yang
//     lebih panjang yang mengandung nama persis
//     (`xpenilaianPergeseranTertundaBaru`) tidak terhitung.
//     `\b` di sini adalah batas kata ASCII (Go regexp/RE2):
//     huruf non-ASCII yang menempel di depan nama tetap memberi
//     batas sehingga terhitung (fail-closed), huruf ASCII tidak.
//  4. TERLARANG (hitungan wajib NOL): deklarasi alias tipe atas
//     kedua repo (`type X = CredentialRepo` / `type X =
//     upstream.OAuthRepo`, dsb.) DAN atas tipe registry
//     (`type X = penilaianPergeseranTertunda`, sejak B-575) —
//     alias memberi nama kedua pada tipe yang sama dan akan
//     meloloskan konstruksi dari pola literal di (2)/(3b);
//     sejak B-595, deklarasi tipe TERDEFINISI atas ketiga nama
//     (`type X T`, `type X *T`, `type X (T)` — tanpa `=`) juga
//     TERLARANG: konversi eksplisit `T(X{...})` antara tipe
//     terdefinisi dan tipe asalnya adalah Go yang sah dan
//     membangun registry/repo kerja yang lolos pola literal.
//     Dideteksi lewat AST (B-561): bentuk tunggal maupun
//     berkelompok `type (...)`, berkualifikasi, berkomentar,
//     dan berpenunjuk `*` semuanya tertangkap.
//
// Yang TIDAK dicakup gerbang ini, dan tidak boleh dibaca sebagai
// diklaimnya: komposisi graf panggilan atas situs terdaftar
// (situs terdaftar yang dibungkus pembantu baru tetap terhitung
// satu situs — apakah bungkusannya setia adalah urusan tes
// perilaku), nilai metode atas pola (1) (`f := repo.UpdateSecret`
// — tanpa kurung panggil ia tak berbentuk pola (1); pengecualian
// ini TIDAK berlaku untuk drain — nilai-metode atas drain DICAKUP
// sejak B-576, lihat (3)), refleksi murni (`reflect.TypeOf` +
// `reflect.New` — B-640, BATAS SAH: lolos semua hitungan tetapi
// fungsional-mati tanpa `unsafe`, lihat bawah), dan konstruksi
// repo di berkas _test.go (di luar biner produksi, memang
// dikecualikan dari pindaian). Juga tidak dicakup:
// literal repo BERKUALIFIKASI (`&upstream.CredentialRepo{}` dari
// paket lain) — semua field kedua repo tak-terekspor, jadi
// literal itu tidak bisa dipasangi querier/cipher/registry dari
// luar paket dan repo nilai-nolnya tidak dapat dipakai untuk
// mutasi pelapor; registry NILAI-NOL via deklarasi `var`
// (`var r penilaianPergeseranTertunda`) — map `perProvider`-nya
// nil sehingga `catat` panik pada mutasi pertama dan `qKomit`-nya
// nil, jadi ia gagal keras SELAMA TAK TERISI, bukan jalan pintas
// diam-diam (koreksi B-596 atas B-565: var yang DIISI field
// adalah registry kerja dan TERHITUNG sejak B-596); panggilan
// `.catat(` langsung — satu-satunya pemanggil produksinya adalah
// `selesaikanPergeseran`, dan rantai yang memakainya tetap
// tertangkap di mata konstruksi + drain (B-595/B-596/B-597,
// dibuktikan probe rantai Fase 27); dan argumen pengurasan yang
// bersarang lebih dari satu tingkat tanda kurung (pola (3)
// membuka satu tingkat — bentuk itu tidak ada di pohon dan tidak
// wajar untuk argumen ctx/registry). Satu lagi batas yang
// dinyatakan: konversi lewat `unsafe.Pointer`
// (`*(*penilaianPergeseranTertunda)(unsafe.Pointer(&x))` —
// B-624, BATAS SAH: tak ada pola yang mengenalnya, dan nama
// tipe diikuti `)`, bukan `(`); sebagai penguat, paket
// `upstream` DILARANG mengimpor `unsafe`
// (TestLaranganImporUnsafePaketUpstream) — konversi itu butuh
// impor tersebut di paket tempat kedua repo dan registry hidup.
// Batas yang sama untuk refleksi murni (B-640, BATAS SAH):
// `reflect.TypeOf((*penilaianPergeseranTertunda)(nil))` +
// `reflect.New` lolos semua hitungan, tetapi refleksi murni
// tidak bisa mempersenjatai registry — Set atas field
// tak-terekspor panik dan `perProvider` tetap nil — jadi
// fungsional-mati selama tidak ada `unsafe` di pohon (yang
// sudah dinyatakan sebagai batas + dilarang impor di upstream).
// Sejak Fase 28 (B-620) SELURUH hitungan memindai teks BERSIH
// — tidak ada lagi pola yang memindai teks mentah (drain pindah
// ke teks bersih di fase yang sama).
//
// Invarian isi yang diperiksa terpisah dari hitungan:
//   - Setiap literal `creds := &CredentialRepo{...}` di oauth.go
//     MEMUAT field tertunda (registry diwarisi/dipasang — bukan
//     literal telanjang yang menilai dari dalam transaksi).
//   - Literal yang dikembalikan WithQuerier kedua repo MEMUAT
//     field tertunda (salinan transaksional mewarisi registry).
//   - cmd/ai-gateway/main.go memasang callback ke KEDUA repo
//     produksi (klaim "terpasang di semua konstruksi produksi"
//     diverifikasi mekanis, bukan dari ingatan).
func TestGerbangRegistriPergeseranB537(t *testing.T) {
	akar := akarRepo(t)
	sumber := muatSumber(t, akar)
	for _, pelanggaran := range periksaGerbang(sumber) {
		t.Error(pelanggaran)
	}

	// Invarian isi: literal blok dari awal pola sampai '}' pertama.
	blokLiteral := func(isi, pola string) []string {
		var hasil []string
		for {
			i := strings.Index(isi, pola)
			if i < 0 {
				return hasil
			}
			sisa := isi[i:]
			j := strings.Index(sisa, "}")
			if j < 0 {
				return hasil
			}
			hasil = append(hasil, sisa[:j])
			isi = sisa[j:]
		}
	}
	oauth := sumber["internal/database/repo/upstream/oauth.go"]
	creds := blokLiteral(oauth, "creds := &CredentialRepo{")
	if len(creds) != 2 {
		t.Fatalf("literal creds di oauth.go terhitung %d, harap 2", len(creds))
	}
	for i, b := range creds {
		if !strings.Contains(b, "tertunda:") {
			t.Errorf("literal creds #%d di oauth.go tidak memuat field tertunda — mutasi pelapornya akan menilai dari dalam transaksi (celah B-517): %q", i+1, b)
		}
	}
	for _, cek := range []struct{ berkas, pola string }{
		{"internal/database/repo/upstream/credentials.go", "func (r *CredentialRepo) WithQuerier"},
		{"internal/database/repo/upstream/oauth.go", "func (r *OAuthRepo) WithQuerier"},
	} {
		isi := sumber[cek.berkas]
		i := strings.Index(isi, cek.pola)
		if i < 0 {
			t.Fatalf("%s tidak ditemukan di %s", cek.pola, cek.berkas)
		}
		segmen := isi[i:]
		if j := strings.Index(segmen, "\n}\n"); j >= 0 {
			segmen = segmen[:j]
		}
		if !strings.Contains(segmen, "tertunda:") {
			t.Errorf("%s di %s tidak mewariskan field tertunda ke salinannya — salinan transaksional kehilangan registry B-517", cek.pola, cek.berkas)
		}
	}

	// Pemasangan callback produksi di cmd.
	main := sumber["cmd/ai-gateway/main.go"]
	for _, pola := range []string{
		"creds.SetSesudahPemenangBergeser(",
		"oauthRepo.SetSesudahPemenangBergeser(",
	} {
		if !strings.Contains(main, pola) {
			t.Errorf("cmd/ai-gateway/main.go tidak lagi memuat %q — callback produksi tidak terpasang", pola)
		}
	}
}

// akarRepo mengembalikan akar repo (empat tingkat di atas direktori
// paket ini) sesudah memastikan penanda yang diharapkan ada —
// gerbang tidak boleh lolos diam-diam bila dijalankan dari tempat
// yang salah.
func akarRepo(t *testing.T) string {
	t.Helper()
	akar := filepath.Join("..", "..", "..", "..")
	if _, err := os.Stat(filepath.Join(akar, "go.mod")); err != nil {
		t.Fatalf("akar repo tidak ditemukan dari direktori paket (%v) — gerbang tidak boleh lolos diam-diam", err)
	}
	if _, err := os.Stat(filepath.Join(akar, "internal", "database", "repo", "upstream", "oauth.go")); err != nil {
		t.Fatalf("oauth.go tidak ditemukan di akar %q (%v)", akar, err)
	}
	return akar
}

// muatSumber memindai seluruh pohon repo dari akar dan mengembalikan
// isi berkas .go non-tes (path relatif slash → isi).
//
// B-557: pindaian kini atas SELURUH pohon repo (bukan hanya
// internal/ + cmd/) — berkas .go non-tes di direktori baru mana
// pun ikut terhitung. B-567 (Fase 25): pengecualian direktori
// hanya berlaku pada JALUR AKAR — `web/`, `.git/`, dan
// `node_modules/` di akar repo saja (web/ akar tidak memuat Go,
// isinya aset frontend; .git/node_modules akar bukan sumber repo).
// Direktori bernama sama pada kedalaman lebih dalam TETAP dipindai:
// literal di `internal/gateway/web/` dan alias di `node_modules`
// bersarang terhitung.
func muatSumber(t *testing.T, akar string) map[string]string {
	t.Helper()
	sumber := map[string]string{} // path relatif (slash) → isi
	err := filepath.Walk(akar, func(p string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		if info.IsDir() {
			rel, err := filepath.Rel(akar, p)
			if err != nil {
				return err
			}
			switch filepath.ToSlash(rel) {
			case ".git", "web", "node_modules":
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(p, ".go") || strings.HasSuffix(p, "_test.go") {
			return nil
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(akar, p)
		if err != nil {
			return err
		}
		sumber[filepath.ToSlash(rel)] = string(b)
		return nil
	})
	if err != nil {
		t.Fatalf("pindai pohon repo: %v", err)
	}
	if len(sumber) == 0 {
		t.Fatal("pindai kosong — gerbang tidak boleh lolos diam-diam")
	}
	return sumber
}

// hitungPola menghitung kemunculan pola per berkas, dikunci pada
// grup tangkap pertama pola.
func hitungPola(sumber map[string]string, re *regexp.Regexp) map[string]int {
	hasil := map[string]int{}
	for rel, isi := range sumber {
		for _, m := range re.FindAllStringSubmatch(isi, -1) {
			hasil[rel+"|"+m[1]] += 1
		}
	}
	return hasil
}

// hitungKemunculan menghitung kemunculan pola per berkas dengan
// label tetap (untuk pola tanpa grup tangkap yang bermakna).
func hitungKemunculan(sumber map[string]string, re *regexp.Regexp, label string) map[string]int {
	hasil := map[string]int{}
	for rel, isi := range sumber {
		if n := len(re.FindAllString(isi, -1)); n > 0 {
			hasil[rel+"|"+label] += n
		}
	}
	return hasil
}

// hitungNilaiFungsiKonstruktor menghitung penyebutan nama
// konstruktor yang TIDAK langsung diikuti `(` — yakni nama yang
// dipakai sebagai nilai (disimpan ke variabel, diteruskan sebagai
// argumen), bukan dipanggil dan bukan dideklarasikan. Bentuk
// `f (x)` (spasi sebelum kurung) bukan bentuk gofmt sehingga tidak
// ada di pohon. Peta yang diterima adalah teks BERSIH (komentar
// dan string sudah dikupas, B-577) dan nama dijangkar `\b` di
// kedua sisi — identifier lebih panjang yang mengandung nama
// persis bukan konstruktor dan tidak terhitung.
func hitungNilaiFungsiKonstruktor(bersih map[string]string) map[string]int {
	hasil := map[string]int{}
	re := regexp.MustCompile(`\bpenilaianPergeseranTertundaBaru\b`)
	for rel, isi := range bersih {
		for _, lok := range re.FindAllStringIndex(isi, -1) {
			if lok[1] >= len(isi) || isi[lok[1]] != '(' {
				hasil[rel+"|nilai-fungsi"]++
			}
		}
	}
	return hasil
}

// teksBersih mengembalikan isi berkas dengan komentar dan literal
// string dikupas (diganti spasi, baris baru dipertahankan) —
// penyebutan nama di komentar/prosa dan di dalam string tidak lagi
// terhitung (B-577). Kupasan memakai AST (go/parser): rentang
// komentar dan literal string diambil dari pohon urai, jadi
// penanda komentar di dalam string (dan sebaliknya) tidak salah
// kupas. Berkas yang gagal diurai dikembalikan apa adanya
// (fail-closed: sapuan alias sudah menggagalkan tes untuk berkas
// rusak, dan pola teks tetap memindai teks mentahnya).
func teksBersih(isi string) string {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "sumber.go", isi, parser.ParseComments)
	if err != nil {
		return isi
	}
	kupas := make([]bool, len(isi))
	tandai := func(pos, end token.Pos) {
		awal := fset.Position(pos).Offset
		akhir := fset.Position(end).Offset
		if awal < 0 || akhir > len(isi) || awal > akhir {
			return
		}
		for i := awal; i < akhir; i++ {
			if isi[i] != '\n' {
				kupas[i] = true
			}
		}
	}
	for _, cg := range f.Comments {
		for _, c := range cg.List {
			tandai(c.Slash, c.End())
		}
	}
	ast.Inspect(f, func(n ast.Node) bool {
		if lit, ok := n.(*ast.BasicLit); ok && lit.Kind == token.STRING {
			tandai(lit.Pos(), lit.End())
		}
		return true
	})
	b := []byte(isi)
	for i := range b {
		if kupas[i] {
			b[i] = ' '
		}
	}
	return string(b)
}

// sumberBersih mengembalikan salinan peta sumber dengan tiap
// berkas sudah dikupas komentar/string-nya (B-577). Panjang tiap
// isi dipertahankan sehingga posisi hitungan tidak bergeser.
func sumberBersih(sumber map[string]string) map[string]string {
	bersih := make(map[string]string, len(sumber))
	for rel, isi := range sumber {
		bersih[rel] = teksBersih(isi)
	}
	return bersih
}

// hitungNilaiMetodeDrain menghitung penyebutan
// `.jalankanPenilaianSesudahKomit` dan `.jalankan` yang TIDAK
// langsung diikuti `(` — yakni metode drain yang dipakai sebagai
// nilai (disimpan ke variabel, diteruskan sebagai callback),
// bukan dipanggil (B-576, paralel dengan penangkap nilai-fungsi
// B-565). Peta yang diterima adalah teks BERSIH (B-577) dan nama
// dijangkar `\b` — metode lain yang namanya berawalan sama
// (`jalankanRestore`, `jalankanSesuatu`) tidak terhitung, dan
// panggilan biasa (diikuti `(`) juga tidak. TERLARANG (wajib
// nol): tidak ada pemakaian nilai-metode atas drain yang
// terdaftar.
func hitungNilaiMetodeDrain(bersih map[string]string) map[string]int {
	hasil := map[string]int{}
	for _, re := range []*regexp.Regexp{
		regexp.MustCompile(`\.\s*jalankanPenilaianSesudahKomit\b`),
		regexp.MustCompile(`\.\s*jalankan\b`),
	} {
		for rel, isi := range bersih {
			for _, lok := range re.FindAllStringIndex(isi, -1) {
				if lok[1] >= len(isi) || isi[lok[1]] != '(' {
					hasil[rel+"|nilai-metode-drain"]++
				}
			}
		}
	}
	return hasil
}

// selisihBandingan mengembalikan daftar ketidaksesuaian antara
// hitungan terukur dan pendaftaran, tanpa menggagalkan tes —
// pemanggil yang memutuskan: test penjaga menggagalkan tiap
// selisih, probe pengunci memeriksa isinya.
func selisihBandingan(nama string, got, mau map[string]int) []string {
	kunci := map[string]bool{}
	for k := range got {
		kunci[k] = true
	}
	for k := range mau {
		kunci[k] = true
	}
	daftar := make([]string, 0, len(kunci))
	for k := range kunci {
		daftar = append(daftar, k)
	}
	sort.Strings(daftar)
	var selisih []string
	for _, k := range daftar {
		if got[k] != mau[k] {
			selisih = append(selisih, fmt.Sprintf("%s: %s terhitung %d, terdaftar %d — situs permukaan B-517 berubah; nilai apakah ia autocommit bercallback atau mewarisi/menguras registry penilaian tertunda, lalu perbarui pendaftaran di tes ini beserta alasannya",
				nama, k, got[k], mau[k]))
		}
	}
	return selisih
}

// periksaGerbang menjalankan SEMUA hitungan gerbang B-537/B-557 atas
// peta sumber yang diberikan dan mengembalikan daftar pelanggaran
// (kosong = lolos). Dipakai test penjaga atas pohon nyata DAN probe
// pengunci atas salinan pohon yang disuntik bypass — satu jalur
// kode, tanpa proksi: probe yang lolos membuktikan gigi gerbang
// itu sendiri yang menggigit, bukan salinan polanya.
func periksaGerbang(sumber map[string]string) []string {
	var pelanggaran []string

	// B-577 (Fase 26): hitungan (1), (2), (3), (3b), dan panggilan
	// internal memindai teks BERSIH (komentar/string dikupas) —
	// penyebutan di komentar/string bukan situs. Sejak Fase 28
	// (B-620) pola pengurasan (drain) pun memindai teks bersih —
	// tidak ada lagi hitungan yang memindai teks mentah.
	bersih := sumberBersih(sumber)

	// B-622 (Fase 28): hitungan literal elided dipakai di (2) dan
	// (3b) — dihitung sekali di sini.
	elided := hitungLiteralElided(sumber)

	// (1) Panggilan mutasi pelapor. Terdaftar:
	//   - oauth.go UpdateSecret ×2: SimpanHasilExchange dan
	//     SimpanHasilRefresh, keduanya atas `creds` yang literalnya
	//     memuat tertunda (diperiksa di invarian isi) — di cabang
	//     pool registry dibuat & dikuras pemiliknya, di cabang
	//     querier registry diwarisi dari repo transaksional.
	//   - factory.go MarkAuthFailure ×1: repo pabrik autocommit,
	//     callback terpasang dari cmd/ai-gateway/main.go.
	// B-598 (Fase 27): pola dilonggarkan ke
	// `\.(UpdateSecret|MarkAuthFailure)\s*\(` — spasi/komentar di
	// antara nama dan tanda buka ikut tertangkap; (1) kini
	// memindai teks bersih, bukan mentah.
	// B-620 (Fase 28): pola dilonggarkan menjadi
	// `\.\s*(UpdateSecret|MarkAuthFailure)\s*\(` — spasi/komentar/
	// baris-baru sesudah TITIK ikut tertangkap (teks bersih sudah
	// mengubah komentar menjadi spasi, jadi `\s*` menutup
	// ketiganya).
	pelanggaran = append(pelanggaran, selisihBandingan("panggilan pelapor",
		hitungPola(bersih, regexp.MustCompile(`\.\s*(UpdateSecret|MarkAuthFailure)\s*\(`)),
		map[string]int{
			"internal/database/repo/upstream/oauth.go|UpdateSecret": 2,
			"internal/gateway/factory.go|MarkAuthFailure":           1,
		})...)

	// (2) Literal konstruksi repo. Terdaftar:
	//   - credentials.go CredentialRepo ×2: NewCredentialRepo
	//     (autocommit; tertunda nil memang rancangannya) dan
	//     WithQuerier (memuat tertunda — invarian isi).
	//   - oauth.go OAuthRepo ×2: NewOAuthRepo dan WithQuerier
	//     (alasan sama).
	//   - oauth.go CredentialRepo ×3: pembaca baca-saja di
	//     jalankanPenilaianSesudahKomit (oauth.go:123 pada basis
	//     Fase 23 — TIDAK PERNAH bermutasi, callback diteruskan
	//     sebagai argumen ke tertunda.jalankan), dan `creds` di
	//     kedua SimpanHasil* (memuat tertunda — invarian isi).
	// B-598 (Fase 27): pola dilonggarkan ke
	// `&\s*(CredentialRepo|OAuthRepo)\s*\{` — spasi/komentar di
	// antara `&`, nama, dan `{` ikut tertangkap; (2) kini
	// memindai teks bersih, bukan mentah.
	// B-621 (Fase 28): hitungan PINDAH ke AST
	// (hitungLiteralRepo: CompositeLit atas CredentialRepo/
	// OAuthRepo tak berkualifikasi) — nilai telanjang
	// (`CredentialRepo{…}`) dan bentuk berkurung
	// (`&(CredentialRepo{…})`) yang lolos regex lama kini
	// terhitung; spasi/komentar tidak relevan bagi AST.
	// Literal BERKUALIFIKASI tetap tidak dihitung (lihat
	// komentar kepala).
	pelanggaran = append(pelanggaran, selisihBandingan("literal repo",
		hitungLiteralRepo(sumber),
		map[string]int{
			"internal/database/repo/upstream/credentials.go|CredentialRepo": 2,
			"internal/database/repo/upstream/oauth.go|OAuthRepo":            2,
			"internal/database/repo/upstream/oauth.go|CredentialRepo":       3,
		})...)
	// B-621 (Fase 28): `new(CredentialRepo|OAuthRepo)` — TERLARANG
	// (wajib nol); konstruksi repo lewat `new` lalu diisi field di
	// dalam paket adalah situs yang sama dengan literal.
	baruRepo := map[string]int{}
	for k, v := range hitungKemunculan(bersih, regexp.MustCompile(`new\s*\(\s*CredentialRepo\s*\)`), "new-CredentialRepo") {
		baruRepo[k] += v
	}
	for k, v := range hitungKemunculan(bersih, regexp.MustCompile(`new\s*\(\s*OAuthRepo\s*\)`), "new-OAuthRepo") {
		baruRepo[k] += v
	}
	pelanggaran = append(pelanggaran, selisihBandingan("new repo",
		baruRepo,
		map[string]int{})...)
	// B-622 (Fase 28): literal repo ELIDED (`[]CredentialRepo{{…}}`,
	// `map[string]CredentialRepo{"k": {…}}`) — TERLARANG (wajib
	// nol); elemen tanpa nama tipe lolos dari hitungan literal
	// bernama di atas.
	elidedRepo := map[string]int{}
	for rel, perTipe := range elided {
		if n := perTipe["CredentialRepo"]; n > 0 {
			elidedRepo[rel+"|CredentialRepo-elided"] += n
		}
		if n := perTipe["OAuthRepo"]; n > 0 {
			elidedRepo[rel+"|OAuthRepo-elided"] += n
		}
	}
	pelanggaran = append(pelanggaran, selisihBandingan("literal repo elided",
		elidedRepo,
		map[string]int{})...)

	// (3) Registry: dibuat ×2 (cabang pool kedua SimpanHasil*) dan
	// dikuras ×2 oleh pemilik yang sama; panggilan internal
	// tertunda.jalankan tepat ×1 di jalankanPenilaianSesudahKomit.
	// B-557: pola pembuatan dilonggarkan dari `:= ...(` menjadi
	// penyebutan panggilan dalam bentuk penugasan APA PUN — pola
	// lama buta terhadap pembuatan yang ditulis ulang sebagai `=`
	// atau argumen bersarang. Konsekuensinya deklarasi fungsi itu
	// sendiri (credentials.go) ikut terhitung dan terdaftar
	// terpisah sebagai deklarasi, bukan situs pembuatan.
	// B-577 (Fase 26): hitungan ini memindai teks BERSIH
	// (komentar/string dikupas) dan nama dijangkar `\b` —
	// panggilan di komentar dan identifier lebih panjang bukan
	// situs.
	pelanggaran = append(pelanggaran, selisihBandingan("pembuatan registri",
		hitungPola(bersih, regexp.MustCompile(`\b(penilaianPergeseranTertundaBaru)\(`)),
		map[string]int{
			"internal/database/repo/upstream/credentials.go|penilaianPergeseranTertundaBaru": 1,
			"internal/database/repo/upstream/oauth.go|penilaianPergeseranTertundaBaru":       2,
		})...)
	// (3b) B-565 (Fase 25): pembuatan registri TANPA memanggil
	// konstruktor — ENAM bentuk yang lolos dari hitungan panggilan
	// di atas:
	//   - nilai fungsi: `f := penilaianPergeseranTertundaBaru`
	//     lalu `f(nil)` memanggil konstruktor lewat variabel —
	//     TERLARANG (wajib nol); yang dihitung adalah penyebutan
	//     nama yang TIDAK langsung diikuti `(` (deklarasi dan
	//     panggilan biasa diikuti `(` dan tidak terhitung di sini).
	//   - literal struct: `&penilaianPergeseranTertunda{...}`
	//     (dengan/tanpa `&`) membangun registry tanpa konstruktor
	//     — di dalam paket ini literal itu BISA mengisi qKomit dan
	//     perProvider, jadi satu-satunya yang diizinkan adalah
	//     badan konstruktor sendiri (credentials.go ×1).
	//     B-598 (Fase 27): hitungan literal PINDAH ke AST
	//     (CompositeLit atas tipe itu, hitungLiteralStructRegistry)
	//     — regex naif `&?\s*\bpenilaianPergeseranTertunda\s*\{`
	//     SALAH karena ikut menghitung baris deklarasi
	//     konstruktornya sendiri
	//     (`func ... *penilaianPergeseranTertunda {`) sebagai
	//     literal; AST hanya menghitung literal komposit
	//     sungguhan, dan spasi/komentar di antara nama dan `{`
	//     tidak relevan bagi AST.
	//   - `new(penilaianPergeseranTertunda)` — TERLARANG (wajib
	//     nol); tidak ada pemakaian sahnya karena konstruktorlah
	//     yang mengisi map perProvider. B-574 (Fase 26): pola
	//     dilonggarkan ke `new\s*\(\s*...` — bentuk Go sah
	//     ber-spasi `new( penilaianPergeseranTertunda )` (bukan
	//     gofmt) ikut tertangkap.
	//   - konversi eksplisit dari tipe terdefinisi (B-595, Fase
	//     27): `penilaianPergeseranTertunda(R{...})`,
	//     `CredentialRepo(R{...})`, `OAuthRepo(R{...})` —
	//     TERLARANG (wajib nol); dihitung terpisah di bawah
	//     ("konversi tipe terdefinisi") karena satu-satunya
	//     pemakaian sah ketiga nama diikuti `(` tidak ada —
	//     deklarasi/field/parameter tidak diikuti `(` dan nama
	//     konstruktor (`...Baru`) tidak cocok karena jangkar `\b`.
	//   - `var` yang DIISI field (B-596, Fase 27): penugasan
	//     `.perProvider =` / `.qKomit =` — TERLARANG (wajib nol);
	//     dihitung terpisah di bawah ("penugasan field registry").
	//     Penugasan INDEKS (`t.perProvider[k] = ...`, dipakai
	//     `catat`) dan perbandingan (`== nil`) BUKAN penugasan
	//     field dan tidak terhitung.
	//   - literal ELIDED (B-622, Fase 28):
	//     `[]penilaianPergeseranTertunda{{…}}`,
	//     `map[string]penilaianPergeseranTertunda{"k": {…}}`, dan
	//     nilai field struct pembungkus — TERLARANG (wajib nol);
	//     dihitung terpisah di bawah ("literal-elided") lewat
	//     hitungLiteralElided.
	// B-577 (Fase 26): hitungan-hitungan di atas memindai teks
	// BERSIH (komentar/string dikupas) dan nama dijangkar `\b` —
	// penyebutan di komentar/string dan identifier lebih panjang
	// bukan situs dan tidak terhitung.
	// Sisa bentuk yang TIDAK dihitung: deklarasi `var` nilai-nol
	// TAK TERISI (lihat komentar kepala — gagal keras SELAMA tak
	// terisi, bukan jalan pintas; koreksi B-596 atas B-565).
	tanpaPanggilan := map[string]int{}
	for k, v := range hitungNilaiFungsiKonstruktor(bersih) {
		tanpaPanggilan[k] += v
	}
	for k, v := range hitungLiteralStructRegistry(sumber) {
		tanpaPanggilan[k] += v
	}
	// B-622 (Fase 28): literal registry ELIDED
	// (`[]penilaianPergeseranTertunda{{…}}`,
	// `map[string]penilaianPergeseranTertunda{"k": {…}}`, nilai
	// field struct pembungkus) — TERLARANG (wajib nol); elemen
	// tanpa nama tipe lolos dari hitungan literal bernama di atas.
	for rel, perTipe := range elided {
		if n := perTipe["penilaianPergeseranTertunda"]; n > 0 {
			tanpaPanggilan[rel+"|literal-elided"] += n
		}
	}
	for k, v := range hitungKemunculan(bersih, regexp.MustCompile(`new\s*\(\s*\bpenilaianPergeseranTertunda\b\s*\)`), "new") {
		tanpaPanggilan[k] += v
	}
	pelanggaran = append(pelanggaran, selisihBandingan("pembuatan registri tanpa panggilan",
		tanpaPanggilan,
		map[string]int{
			"internal/database/repo/upstream/credentials.go|literal-struct": 1,
		})...)
	// B-595 (Fase 27): konversi eksplisit `T(...)` atas ketiga
	// nama — pasangan dari larangan tipe terdefinisi di (4):
	// deklarasi tipenya TERLARANG, dan konversi yang memakainya
	// TERHITUNG di sini. TERLARANG (wajib nol).
	konversi := map[string]int{}
	for k, v := range hitungKemunculan(bersih, regexp.MustCompile(`\bpenilaianPergeseranTertunda\s*\(`), "konversi-registry") {
		konversi[k] += v
	}
	for k, v := range hitungPola(bersih, regexp.MustCompile(`\b(CredentialRepo|OAuthRepo)\s*\(`)) {
		konversi[k] += v
	}
	pelanggaran = append(pelanggaran, selisihBandingan("konversi tipe terdefinisi",
		konversi,
		map[string]int{})...)
	// B-596 (Fase 27): penugasan field atas registry — `var`
	// nilai-nol yang diisi field menjadi registry kerja penuh.
	// TERLARANG (wajib nol). B-623 (Fase 28): hitungan PINDAH ke
	// AST (hitungPenugasanFieldRegistry: AssignStmt atas
	// SelectorExpr field itu, sesudah membuka kurung/deref/`&` —
	// termasuk multi-assign) — pola teks
	// `\.(perProvider|qKomit)\s*=(?:[^=]|$)` buta terhadap
	// multi-assign (`r.perProvider, r.qKomit, _ = …`, field
	// diikuti `,`), deref (`*(&r.perProvider) = …`), dan kurung
	// (`(r.qKomit) = nil`). Penugasan INDEKS
	// (`t.perProvider[k] = …`, dipakai `catat`) dan perbandingan
	// (`== nil`) BUKAN penugasan field dan tidak terhitung.
	pelanggaran = append(pelanggaran, selisihBandingan("penugasan field registry",
		hitungPenugasanFieldRegistry(sumber),
		map[string]int{})...)
	// B-566 (Fase 25): pola pengurasan dilonggarkan dari
	// `(ctx, <nama>)` menjadi `(<ekspresi apa pun>, <ekspresi apa
	// pun>)` — argumen pertama bebas (bukan literal `ctx`) dan
	// argumen kedua ekspresi apa pun termasuk akses field
	// (`r.tertunda`) atau panggilan (`ambilRegistry()`); tiap
	// argumen membuka paling satu tingkat tanda kurung bersarang
	// (lihat batas di komentar kepala). (Deklarasi metodenya
	// sendiri tidak berbentuk pola ini: ia tidak diawali `.`.)
	// B-620 (Fase 28): pola menjadi `\.\s*(jalankan…)\(` dan
	// memindai teks BERSIH (bukan lagi mentah) — spasi/komentar/
	// baris-baru sesudah titik ikut tertangkap, dan penyebutan di
	// komentar/string bukan lagi situs (paritas B-577).
	pelanggaran = append(pelanggaran, selisihBandingan("pengurasan registri",
		hitungPola(bersih, regexp.MustCompile(`\.\s*(jalankanPenilaianSesudahKomit)\(\s*(?:[^,()]|\([^()]*\))+,\s*(?:[^,()]|\([^()]*\))+\s*\)`)),
		map[string]int{
			"internal/database/repo/upstream/oauth.go|jalankanPenilaianSesudahKomit": 2,
		})...)
	// B-597 (Fase 27): pola panggilan internal dilonggarkan dari
	// `tertunda\.(jalankan)\(` menjadi `\.(jalankan)\s*\(` —
	// bebas nama receiver (paralel B-566) dan spasi/komentar
	// sebelum `(` ikut tertangkap (B-598); hitungan kini
	// memindai teks bersih. B-620 (Fase 28): pola menjadi
	// `\.\s*(jalankan)\s*\(` — spasi/komentar/baris-baru sesudah
	// titik ikut tertangkap. Terdaftar:
	//   - oauth.go ×1: `tertunda.jalankan(...)` di
	//     jalankanPenilaianSesudahKomit (pemilik registry).
	//   - backup_sql.go ×1: `p.jalankan()` atas `*pemindaiDump`
	//     (pemindai dump SQL admin — metode tak terkait registry,
	//     nol argumen; ikut terhitung karena namanya sama).
	//     KOREKSI atas klaim B-597 "nol situs lain di pohon
	//     nyata": klaim itu salah — situs ini ada dan kini
	//     TERDAFTAR dengan alasannya, bukan nol.
	// Panggilan `.jalankanPenilaianSesudahKomit(` BUKAN
	// `.jalankan(` (nama berlanjut) dan tidak terhitung di sini.
	pelanggaran = append(pelanggaran, selisihBandingan("panggilan jalankan internal",
		hitungPola(bersih, regexp.MustCompile(`\.\s*(jalankan)\s*\(`)),
		map[string]int{
			"internal/database/repo/upstream/oauth.go|jalankan": 1,
			"internal/admin/backup_sql.go|jalankan":             1,
		})...)
	// B-576 (Fase 26): pengurasan lewat NILAI-METODE — `f :=
	// r.jalankanPenilaianSesudahKomit; f(ctx, reg)` dan `f :=
	// t.jalankan; f(ctx, nil, nil)` meneruskan drain sebagai
	// callback tanpa pernah berbentuk pola pengurasan di atas.
	// Dihitung paralel dengan penangkap nilai-fungsi B-565:
	// penyebutan `.jalankanPenilaianSesudahKomit` / `.jalankan`
	// yang TIDAK diikuti `(` — TERLARANG (wajib nol). Panggilan
	// biasa (diikuti `(`) tidak terhitung di sini; metode lain
	// bernama `jalankan*` (mis. `jalankanRestore`) tidak
	// terhitung karena jangkar `\b`. B-620 (Fase 28): pola
	// menjadi `\.\s*jalankan…` — spasi/komentar/baris-baru
	// sesudah titik ikut tertangkap; panggilan ber-spasi yang
	// spasi/komentarnya sebelum `(` tetap terhitung ganda di sini
	// (fail-closed, seperti interaksi B-598 yang dikunci probe
	// TestProbePenjagaB598DrainInternalBerSpasi).
	pelanggaran = append(pelanggaran, selisihBandingan("nilai-metode drain",
		hitungNilaiMetodeDrain(bersih),
		map[string]int{})...)

	// (4) B-557: alias tipe atas kedua repo TERLARANG (wajib nol
	// di seluruh pohon) — alias adalah nama kedua untuk tipe yang
	// sama, jadi konstruksi lewat nama alias akan lolos dari pola
	// literal (2) sambil tetap repo yang sama persis. Pendaftaran
	// ini TIDAK PERNAH diperbarui menjadi mengizinkan: temuan
	// berarti jalan pintas sedang dibuka dan harus ditutup, bukan
	// didaftarkan.
	// B-575 (Fase 26): larangan diperluas ke alias atas tipe
	// registry (`type X = penilaianPergeseranTertunda`) — alias
	// itu meloloskan literal `&penilaianPergeseranTertunda{}`
	// dari pola (3b) dengan cara yang sama.
	// B-595 (Fase 27): larangan diperluas ke tipe TERDEFINISI
	// atas ketiga nama (`type X T`, tanpa `=`) — klaim benign
	// probe B-575 ("tipe terdefinisi wajib tidak terhitung")
	// GUGUR: konversi `T(X{...})` membangun registry/repo kerja
	// (dibuktikan dinamis Putaran #14). Deklarasi terdefinisi
	// TERLARANG seperti alias, dan konversinya dihitung di (3b).
	//
	// B-561 (Fase 25): deteksi lewat AST, bukan pola teks — pola
	// `type\s+\w+\s*=` buta terhadap deklarasi berkelompok
	// `type ( A = CredentialRepo )`, alias berkomentar
	// `type A = /*x*/ CredentialRepo`, dan alias penunjuk
	// `type A = *CredentialRepo`. AST menangkap semuanya (RHS
	// dibuka dari `*`/tanda kurung; kualifikasi paket diabaikan),
	// dan komentar yang sekadar menyebut alias tidak lagi memicu
	// positif palsu. Berkas yang gagal diurai dilaporkan sebagai
	// galat — pohon yang rusak tidak boleh lolos diam-diam.
	pelanggaran = append(pelanggaran, sapuAliasDanDefinisiTerlarang(sumber)...)

	return pelanggaran
}

// sapuAliasDanDefinisiTerlarang memeriksa seluruh sumber lewat
// AST dan mengembalikan pelanggaran alias atas repo/registry
// (B-561, B-575) DAN tipe terdefinisi atas ketiganya (B-595).
// Berkas yang gagal diurai dilaporkan sebagai pelanggaran — pohon
// yang rusak tidak boleh lolos diam-diam.
func sapuAliasDanDefinisiTerlarang(sumber map[string]string) []string {
	var pelanggaran []string
	urutRel := make([]string, 0, len(sumber))
	for rel := range sumber {
		urutRel = append(urutRel, rel)
	}
	sort.Strings(urutRel)
	fset := token.NewFileSet()
	for _, rel := range urutRel {
		isi := sumber[rel]
		f, err := parser.ParseFile(fset, rel, isi, parser.ParseComments)
		if err != nil {
			pelanggaran = append(pelanggaran, fmt.Sprintf("gagal mengurai %s untuk sapuan alias B-561: %v", rel, err))
			continue
		}
		ast.Inspect(f, func(n ast.Node) bool {
			ts, ok := n.(*ast.TypeSpec)
			if !ok {
				return true
			}
			if !ts.Assign.IsValid() {
				// B-595: tipe terdefinisi atas repo/registry
				// (`type X T`, tanpa `=`) TERLARANG seperti
				// alias — konversi `T(X{...})` membangun
				// registry/repo kerja dari nama kedua itu.
				// Deklarasi struct/map/dsb. (RHS bukan penamaan
				// tipe sederhana) bukan tipe terdefinisi atas
				// ketiganya dan tidak terhitung.
				if !aliasAtasRepo(ts.Type) && !aliasAtasRegistry(ts.Type) {
					return true
				}
				awal := fset.Position(ts.Type.Pos()).Offset
				akhir := fset.Position(ts.Type.End()).Offset
				rhs := ""
				if 0 <= awal && awal <= akhir && akhir <= len(isi) {
					rhs = isi[awal:akhir]
				}
				pelanggaran = append(pelanggaran, fmt.Sprintf("tipe terdefinisi atas repo/registry terlarang di %s (%s): type %s %s — konstruksi registry/repo wajib lewat penilaianPergeseranTertundaBaru(...) / literal &CredentialRepo{}/&OAuthRepo{} supaya terhitung gerbang B-537/B-557; konversi dari tipe terdefinisi membangun registry/repo kerja yang lolos dari inventaris itu",
					rel, fset.Position(ts.Pos()), ts.Name.Name, rhs))
				return true
			}
			// B-575: alias atas registry dilarang sama seperti
			// alias atas repo — pesannya menyebut bentuk yang
			// wajib dipakai untuk tiap jenis.
			wajib := ""
			switch {
			case aliasAtasRepo(ts.Type):
				wajib = "konstruksi repo wajib berbentuk literal &CredentialRepo{}/&OAuthRepo{} supaya terhitung gerbang B-537/B-557"
			case aliasAtasRegistry(ts.Type):
				wajib = "konstruksi registry wajib lewat penilaianPergeseranTertundaBaru(...) supaya terhitung gerbang B-537/B-557"
			default:
				return true
			}
			awal := fset.Position(ts.Type.Pos()).Offset
			akhir := fset.Position(ts.Type.End()).Offset
			rhs := ""
			if 0 <= awal && awal <= akhir && akhir <= len(isi) {
				rhs = isi[awal:akhir]
			}
			pelanggaran = append(pelanggaran, fmt.Sprintf("alias repo/registry terlarang di %s (%s): type %s = %s — %s; alias memberi nama kedua pada tipe yang sama dan meloloskan konstruksi dari inventaris itu",
				rel, fset.Position(ts.Pos()), ts.Name.Name, rhs, wajib))
			return true
		})
	}
	return pelanggaran
}

// hitungLiteralStructRegistry menghitung literal struct atas tipe
// registry lewat AST (B-598, Fase 27): setiap CompositeLit yang
// tipenya — sesudah membuka `*`/tanda kurung — bernama
// penilaianPergeseranTertunda. AST adalah obat yang benar untuk
// pola (3b) ber-spasi/berkomentar: spasi dan komentar di antara
// nama dan `{` tidak relevan bagi pengurai, dan — yang
// menentukan — baris deklarasi konstruktornya sendiri
// (`func ... *penilaianPergeseranTertunda {`) BUKAN CompositeLit
// sehingga tidak terhitung, padahal regex naif
// `&?\s*\bpenilaianPergeseranTertunda\s*\{` menghitungnya
// (terbukti: pola itu cocok pada credentials.go:222). Berkas
// yang gagal diurai dilewati di sini — sapuan alias sudah
// melaporkan berkas itu sebagai pelanggaran, jadi penjaga tetap
// merah.
func hitungLiteralStructRegistry(sumber map[string]string) map[string]int {
	hasil := map[string]int{}
	fset := token.NewFileSet()
	for rel, isi := range sumber {
		f, err := parser.ParseFile(fset, rel, isi, 0)
		if err != nil {
			continue
		}
		ast.Inspect(f, func(n ast.Node) bool {
			lit, ok := n.(*ast.CompositeLit)
			if !ok {
				return true
			}
			if namaTipeTakBerkualifikasi(lit.Type) == "penilaianPergeseranTertunda" {
				hasil[rel+"|literal-struct"]++
			}
			return true
		})
	}
	return hasil
}

// namaTipeTakBerkualifikasi mengembalikan nama tipe sesudah membuka
// penunjuk `*` dan tanda kurung — HANYA bila ekspresi itu penamaan
// tak berkualifikasi (ast.Ident). Berbeda dengan namaTipeDasar yang
// mengabaikan kualifikasi paket: bentuk BERKUALIFIKASI
// (`upstream.CredentialRepo`) mengembalikan "" di sini, karena
// literal berkualifikasi memang di luar cakupan gerbang (lihat
// komentar kepala (2)): field kedua repo tak-terekspor sehingga
// literal itu tidak bisa dipasangi querier/cipher/registry dari
// luar paket. Dipakai hitungan literal repo/registry (B-621).
func namaTipeTakBerkualifikasi(e ast.Expr) string {
	switch t := e.(type) {
	case *ast.StarExpr:
		return namaTipeTakBerkualifikasi(t.X)
	case *ast.ParenExpr:
		return namaTipeTakBerkualifikasi(t.X)
	case *ast.Ident:
		return t.Name
	default:
		return ""
	}
}

// hitungLiteralRepo menghitung literal struct atas kedua repo lewat
// AST (B-621, Fase 28): setiap CompositeLit yang tipenya — sesudah
// membuka `*`/tanda kurung — bernama CredentialRepo atau OAuthRepo
// TAK BERKUALIFIKASI. Ini menggantikan regex (2)
// `&\s*(CredentialRepo|OAuthRepo)\s*\{` yang buta terhadap nilai
// telanjang (`CredentialRepo{…}` — Go sah dan idiomatik, bekerja
// lewat receiver penunjuk atas nilai yang bisa dialamati) dan
// bentuk berkurung (`&(CredentialRepo{…})`). Spasi/komentar tidak
// relevan bagi AST; literal berkualifikasi tetap tidak dihitung
// (lihat komentar kepala (2)). Berkas yang gagal diurai dilewati
// di sini — sapuan alias sudah melaporkannya sebagai pelanggaran,
// jadi penjaga tetap merah.
func hitungLiteralRepo(sumber map[string]string) map[string]int {
	hasil := map[string]int{}
	fset := token.NewFileSet()
	for rel, isi := range sumber {
		f, err := parser.ParseFile(fset, rel, isi, 0)
		if err != nil {
			continue
		}
		ast.Inspect(f, func(n ast.Node) bool {
			lit, ok := n.(*ast.CompositeLit)
			if !ok {
				return true
			}
			switch nama := namaTipeTakBerkualifikasi(lit.Type); nama {
			case "CredentialRepo", "OAuthRepo":
				hasil[rel+"|"+nama]++
			}
			return true
		})
	}
	return hasil
}

// hitungPenugasanFieldRegistry menghitung penugasan field atas
// registry lewat AST (B-623, Fase 28): setiap AssignStmt dengan
// token `=` yang salah satu target kirinya — sesudah membuka
// kurung, deref `*`, dan `&` — adalah SelectorExpr atas field
// perProvider atau qKomit. Ini menggantikan pola teks B-596 yang
// hanya mengenal penugasan tunggal langsung dan buta terhadap
// multi-assign (field diikuti `,`), deref (`*(&r.perProvider)`),
// dan kurung (`(r.qKomit)`). Penugasan INDEKS
// (`t.perProvider[k] = …`) TIDAK terhitung: target kirinya adalah
// IndexExpr, dan sasaranPenugasan tidak turun ke dalamnya.
// Perbandingan (`==`) bukan AssignStmt dan tidak terhitung; `+=`
// dan kawan-kawan bukan `=` dan tidak terhitung (tak bermakna
// bagi kedua field ini). Berkas yang gagal diurai dilewati di
// sini — sapuan alias sudah melaporkannya sebagai pelanggaran.
func hitungPenugasanFieldRegistry(sumber map[string]string) map[string]int {
	hasil := map[string]int{}
	fset := token.NewFileSet()
	for rel, isi := range sumber {
		f, err := parser.ParseFile(fset, rel, isi, 0)
		if err != nil {
			continue
		}
		ast.Inspect(f, func(n ast.Node) bool {
			as, ok := n.(*ast.AssignStmt)
			if !ok || as.Tok != token.ASSIGN {
				return true
			}
			for _, lhs := range as.Lhs {
				sel, ok := sasaranPenugasan(lhs)
				if !ok {
					continue
				}
				switch sel.Sel.Name {
				case "perProvider", "qKomit":
					hasil[rel+"|"+sel.Sel.Name]++
				}
			}
			return true
		})
	}
	return hasil
}

// sasaranPenugasan membuka kurung, deref `*`, dan alamat `&` dari
// target penugasan dan mengembalikan SelectorExpr-nya bila ada.
// IndexExpr TIDAK dibuka: `t.perProvider[k] = …` adalah penugasan
// indeks ke dalam map, bukan penugasan field, dan wajib tidak
// terhitung (B-596). Bentuk lain (identifier telanjang, panggilan,
// dsb.) bukan sasaran penugasan field.
func sasaranPenugasan(e ast.Expr) (*ast.SelectorExpr, bool) {
	switch t := e.(type) {
	case *ast.ParenExpr:
		return sasaranPenugasan(t.X)
	case *ast.StarExpr:
		return sasaranPenugasan(t.X)
	case *ast.UnaryExpr:
		if t.Op == token.AND {
			return sasaranPenugasan(t.X)
		}
		return nil, false
	case *ast.SelectorExpr:
		return t, true
	default:
		return nil, false
	}
}

// tabelFieldStruktur mengumpulkan deklarasi struct dari seluruh
// sumber: nama paket -> nama tipe -> nama field -> ekspresi tipe
// field itu. Dipakai hitungLiteralElided untuk menyelesaikan tipe
// nilai field sebuah literal struct pembungkus (B-622): tanpa
// tabel ini, literal elided sebagai nilai field (`tertunda: {…}`
// di dalam `CredentialRepo{…}`) tidak bisa dikenali karena tipenya
// hanya diketahui dari deklarasi structnya. Hanya field bernama
// yang dicatat; field benam (embedded) tidak punya nama dan tidak
// dicatat.
func tabelFieldStruktur(sumber map[string]string) map[string]map[string]map[string]ast.Expr {
	tabel := map[string]map[string]map[string]ast.Expr{}
	fset := token.NewFileSet()
	for rel, isi := range sumber {
		f, err := parser.ParseFile(fset, rel, isi, 0)
		if err != nil {
			continue
		}
		paket := f.Name.Name
		ast.Inspect(f, func(n ast.Node) bool {
			ts, ok := n.(*ast.TypeSpec)
			if !ok {
				return true
			}
			st, ok := ts.Type.(*ast.StructType)
			if !ok {
				return true
			}
			if tabel[paket] == nil {
				tabel[paket] = map[string]map[string]ast.Expr{}
			}
			if tabel[paket][ts.Name.Name] == nil {
				tabel[paket][ts.Name.Name] = map[string]ast.Expr{}
			}
			for _, field := range st.Fields.List {
				for _, nama := range field.Names {
					tabel[paket][ts.Name.Name][nama.Name] = field.Type
				}
			}
			return true
		})
	}
	return tabel
}

// tabelTipeKomposit mengumpulkan deklarasi tipe dari seluruh
// sumber: nama paket -> nama tipe -> ekspresi tipe deklarasinya,
// untuk SEMUA TypeSpec (bukan hanya struct seperti
// tabelFieldStruktur). Dipakai hitungLiteralElided untuk
// menyelesaikan tipe komposit TERDEFINISI (B-653, Fase 30):
// `type Daftar []penilaianPergeseranTertunda` lalu `Daftar{{…}}`
// adalah *ast.Ident di permukaan literalnya, dan tanpa tabel ini
// walker tidak tahu bahwa elemennya bertipe registry.
func tabelTipeKomposit(sumber map[string]string) map[string]map[string]ast.Expr {
	tabel := map[string]map[string]ast.Expr{}
	fset := token.NewFileSet()
	for rel, isi := range sumber {
		f, err := parser.ParseFile(fset, rel, isi, 0)
		if err != nil {
			continue
		}
		paket := f.Name.Name
		ast.Inspect(f, func(n ast.Node) bool {
			ts, ok := n.(*ast.TypeSpec)
			if !ok {
				return true
			}
			if tabel[paket] == nil {
				tabel[paket] = map[string]ast.Expr{}
			}
			tabel[paket][ts.Name.Name] = ts.Type
			return true
		})
	}
	return tabel
}

// tabelParamTipe mengumpulkan parameter tipe deklarasi generik:
// nama paket -> nama tipe -> daftar nama parameter berurutan.
// Dipakai hitungLiteralElided untuk menyelesaikan instansiasi
// generik (B-660): tanpa daftar ini, deklarasi
// `Daftar[T any] []T` tidak bisa dipasangkan dengan argumen
// instansiasinya `Daftar[Reg]`.
func tabelParamTipe(sumber map[string]string) map[string]map[string][]string {
	tabel := map[string]map[string][]string{}
	fset := token.NewFileSet()
	for rel, isi := range sumber {
		f, err := parser.ParseFile(fset, rel, isi, 0)
		if err != nil {
			continue
		}
		paket := f.Name.Name
		ast.Inspect(f, func(n ast.Node) bool {
			ts, ok := n.(*ast.TypeSpec)
			if !ok || ts.TypeParams == nil {
				return true
			}
			if tabel[paket] == nil {
				tabel[paket] = map[string][]string{}
			}
			var params []string
			for _, field := range ts.TypeParams.List {
				for _, nama := range field.Names {
					params = append(params, nama.Name)
				}
			}
			tabel[paket][ts.Name.Name] = params
			return true
		})
	}
	return tabel
}

// gantiParamTipe menulis ulang ekspresi tipe sebuah deklarasi
// generik dengan parameter tipe diganti argumen instansiasinya
// (B-660). Hanya bentuk komposit yang menentukan konteks literal
// yang ditulis ulang — irisan, peta, larik, struct, penunjuk,
// elipsis, instansiasi bersarang; bentuk lain dikembalikan apa
// adanya karena parameter di dalamnya tidak menentukan tipe
// elemen/nilai sebuah literal komposit.
func gantiParamTipe(e ast.Expr, peta map[string]ast.Expr) ast.Expr {
	switch t := e.(type) {
	case *ast.Ident:
		if pengganti, ok := peta[t.Name]; ok {
			return pengganti
		}
		return e
	case *ast.StarExpr:
		return &ast.StarExpr{X: gantiParamTipe(t.X, peta)}
	case *ast.ParenExpr:
		return gantiParamTipe(t.X, peta)
	case *ast.ArrayType:
		return &ast.ArrayType{Len: t.Len, Elt: gantiParamTipe(t.Elt, peta)}
	case *ast.MapType:
		return &ast.MapType{Key: gantiParamTipe(t.Key, peta), Value: gantiParamTipe(t.Value, peta)}
	case *ast.Ellipsis:
		return &ast.Ellipsis{Elt: gantiParamTipe(t.Elt, peta)}
	case *ast.StructType:
		bidang := &ast.FieldList{}
		if t.Fields != nil {
			for _, f := range t.Fields.List {
				bidang.List = append(bidang.List, &ast.Field{
					Names: f.Names, Type: gantiParamTipe(f.Type, peta), Tag: f.Tag,
				})
			}
		}
		return &ast.StructType{Fields: bidang}
	case *ast.IndexExpr:
		return &ast.IndexExpr{X: gantiParamTipe(t.X, peta), Index: gantiParamTipe(t.Index, peta)}
	case *ast.IndexListExpr:
		indices := make([]ast.Expr, len(t.Indices))
		for i, idx := range t.Indices {
			indices[i] = gantiParamTipe(idx, peta)
		}
		return &ast.IndexListExpr{X: gantiParamTipe(t.X, peta), Indices: indices}
	default:
		return e
	}
}

// konteksAnakKomposit mengembalikan ekspresi tipe yang diharapkan
// bagi elemen/nilai di dalam sebuah literal komposit bertipe
// efektif e: elemen irisan, nilai peta, atau nil untuk struct
// (nilai field struct ditangani per kunci di KeyValueExpr) dan
// bentuk lain.
func konteksAnakKomposit(e ast.Expr) ast.Expr {
	switch t := e.(type) {
	case *ast.ArrayType:
		return t.Elt
	case *ast.MapType:
		return t.Value
	case *ast.StarExpr:
		return konteksAnakKomposit(t.X)
	case *ast.ParenExpr:
		return konteksAnakKomposit(t.X)
	default:
		return nil
	}
}

// petaFieldStrukturAnonim mengembalikan peta nama field -> ekspresi
// tipe field bila e — sesudah membuka penunjuk `*` dan tanda
// kurung — adalah node StructType ANONIM (B-639, Fase 29), atau
// nil bila bukan. Berbeda dengan tabelFieldStruktur yang dikunci
// pada nama tipe deklarasi: literal struct anonim tidak punya nama
// tipe, jadi satu-satunya sumber tipe fieldnya adalah node
// StructType itu sendiri. Hanya field bernama yang dicatat; field
// benam (embedded) tidak punya nama dan tidak dicatat.
func petaFieldStrukturAnonim(e ast.Expr) map[string]ast.Expr {
	switch t := e.(type) {
	case *ast.StarExpr:
		return petaFieldStrukturAnonim(t.X)
	case *ast.ParenExpr:
		return petaFieldStrukturAnonim(t.X)
	case *ast.StructType:
		if t.Fields == nil {
			return map[string]ast.Expr{}
		}
		peta := map[string]ast.Expr{}
		for _, field := range t.Fields.List {
			for _, nama := range field.Names {
				peta[nama.Name] = field.Type
			}
		}
		return peta
	default:
		return nil
	}
}

// hitungLiteralElided menghitung CompositeLit bertipe-elided yang
// nilainya bertipe registry/repo (B-622, Fase 28): elemen irisan
// (`[]T{{…}}`), nilai peta (`map[string]T{"k": {…}}`), dan nilai
// field struct pembungkus (`CredentialRepo{tertunda: {…}}`,
// `Pembungkus{reg: {…}}` — tipe field diselesaikan dari deklarasi
// struct paket yang sama lewat tabelFieldStruktur).
//
// B-639 (Fase 29): tipe field diturunkan JUGA dari node StructType
// anonim — literal `struct{ reg penilaianPergeseranTertunda }{
// reg: {…} }` maupun field struct anonim di dalam struct bernama
// (`Luar{dalam: {reg: {…}}}` dengan `dalam struct{ reg … }`)
// kini dikenali, lewat petaFieldStrukturAnonim yang dibaca dari
// tipe efektif tiap literal komposit yang terbuka (bukan hanya
// dari nama tipenya).
//
// B-653 (Fase 30): tipe komposit TERDEFINISI diselesaikan lewat
// tabelTipeKomposit sebelum konteks anak / peta field dihitung —
// `type Daftar []penilaianPergeseranTertunda` lalu `Daftar{{…}}`
// (juga peta/larik terdefinisi, rantai terdefinisi bersarang, dan
// tipe terdefinisi sebagai nilai field) sebelumnya lolos karena
// permukaan literalnya hanya *ast.Ident yang konteks anaknya nil.
// Penyelesaian bersifat parse-level dan berhenti pada nama yang
// sudah dikunjungi (rantai penunjuk rekursif yang sah di Go), jadi
// deklarasi rekursif tidak membuat walker berputar.
//
// B-660 (Fase 31): instansiasi GENERIK diselesaikan ke definisi
// dasarnya — IndexExpr/IndexListExpr dipasangkan dengan deklarasi
// generiknya lewat tabelParamTipe, parameter diganti argumen
// (gantiParamTipe), hasilnya diselesaikan seperti biasa:
// `Daftar[penilaianPergeseranTertunda]{{…}}`,
// `Peta[string, penilaianPergeseranTertunda]{"k": {…}}`,
// terdefinisi/alias ATAS instansiasi, struct generik
// `Pemb[Reg]{reg: {…}}`, dan instansiasi sebagai elemen/nilai
// wadah kini tertangkap. Dasar generik di luar pohon atau jumlah
// argumen tak cocok dibiarkan apa adanya (batas yang sama).
//
// Cara kerja: satu sapuan ast.Inspect dengan tumpukan. Setiap
// CompositeLit mendorong konteks bagi isinya (elemen irisan/nilai
// peta, atau nil untuk struct) dan nama tipe efektifnya; setiap
// KeyValueExpr mendorong tipe field bila literal pelingkupnya
// struct yang dikenal, atau mewarisi konteks pelingkupnya (nilai
// peta). Literal elided (Type == nil) dihitung bila tipe yang
// diharapkan dari pelingkupnya — sesudah membuka `*`/tanda
// kurung — bernama penilaianPergeseranTertunda, CredentialRepo,
// atau OAuthRepo. ast.Inspect memanggil f(nil) sesudah anak-anak
// tiap simpul, jadi tumpukan tetap seimbang.
//
// Batas yang dinyatakan: struct pembungkus yang dideklarasikan di
// LUAR pohon yang dipindai (mis. struct dari dependensi) tidak ada
// di tabel, jadi nilai field elided di dalamnya tidak dikenali —
// tetapi struct seperti itu tidak bisa memuat field bertipe
// registry/repo tak-terekspor dari paket lain, jadi batas ini
// tidak membuka jalan pintas dari luar paket upstream.
//
// Hasil: peta berkas -> nama tipe -> jumlah. Berkas yang gagal
// diurai dilewati di sini — sapuan alias sudah melaporkannya
// sebagai pelanggaran, jadi penjaga tetap merah.
func hitungLiteralElided(sumber map[string]string) map[string]map[string]int {
	hasil := map[string]map[string]int{}
	tabel := tabelFieldStruktur(sumber)
	tabelTipe := tabelTipeKomposit(sumber)
	tabelParam := tabelParamTipe(sumber)
	fset := token.NewFileSet()
	for rel, isi := range sumber {
		f, err := parser.ParseFile(fset, rel, isi, 0)
		if err != nil {
			continue
		}
		paket := f.Name.Name
		// selesaikan membuka ekspresi tipe ke deklarasinya
		// (B-653): tanda kurung dibuka, penunjuk dipertahankan
		// bentuknya dengan isinya yang diselesaikan, dan Ident
		// yang namanya tipe komposit terdefinisi di paket yang
		// sama diganti ekspresi deklarasinya (rekursif untuk
		// rantai terdefinisi). Nama yang sudah dikunjungi dalam
		// satu rantai dibiarkan apa adanya — deklarasi rekursif
		// yang sah (mis. lewat penunjuk) tidak boleh membuat
		// penyelesaian berputar.
		var selesaikan func(e ast.Expr, dikunjungi map[string]bool) ast.Expr
		// selesaikanInstansiasi menyelesaikan IndexExpr /
		// IndexListExpr ke definisi dasarnya (B-660): deklarasi
		// generik diambil dari tabelTipe, parameternya diganti
		// argumen instansiasi lewat gantiParamTipe, lalu hasilnya
		// diselesaikan seperti biasa. Dasar yang tak dikenal,
		// bukan generik, atau jumlah argumennya tak cocok
		// dikembalikan apa adanya — batas pohon yang sama dengan
		// B-653 (tipe dari luar pohon tak bisa memuat field
		// registry/repo tak-terekspor paket ini).
		var selesaikanInstansiasi func(asli, x ast.Expr, args []ast.Expr, dikunjungi map[string]bool) ast.Expr
		selesaikanInstansiasi = func(asli, x ast.Expr, args []ast.Expr, dikunjungi map[string]bool) ast.Expr {
			for {
				paren, ok := x.(*ast.ParenExpr)
				if !ok {
					break
				}
				x = paren.X
			}
			ident, ok := x.(*ast.Ident)
			if !ok {
				return asli
			}
			deklarasi, dikenal := tabelTipe[paket][ident.Name]
			params := tabelParam[paket][ident.Name]
			if !dikenal || dikunjungi[ident.Name] || len(params) == 0 || len(params) != len(args) {
				return asli
			}
			dikunjungi[ident.Name] = true
			peta := make(map[string]ast.Expr, len(params))
			for i, namaParam := range params {
				peta[namaParam] = args[i]
			}
			return selesaikan(gantiParamTipe(deklarasi, peta), dikunjungi)
		}
		selesaikan = func(e ast.Expr, dikunjungi map[string]bool) ast.Expr {
			switch t := e.(type) {
			case *ast.ParenExpr:
				return selesaikan(t.X, dikunjungi)
			case *ast.StarExpr:
				return &ast.StarExpr{X: selesaikan(t.X, dikunjungi)}
			case *ast.Ident:
				deklarasi, ok := tabelTipe[paket][t.Name]
				if !ok || dikunjungi[t.Name] {
					return e
				}
				dikunjungi[t.Name] = true
				return selesaikan(deklarasi, dikunjungi)
			case *ast.IndexExpr:
				return selesaikanInstansiasi(e, t.X, []ast.Expr{t.Index}, dikunjungi)
			case *ast.IndexListExpr:
				return selesaikanInstansiasi(e, t.X, t.Indices, dikunjungi)
			default:
				return e
			}
		}
		selesaikanTipe := func(e ast.Expr) ast.Expr {
			return selesaikan(e, map[string]bool{})
		}
		// simpul: tumpukan simpul AST yang sedang terbuka;
		// konteks: ekspresi tipe yang diharapkan bagi nilai di
		// dalam tiap CompositeLit/KeyValueExpr yang terbuka
		// (nil = tak diketahui); tipeLiteral: nama tipe efektif
		// tiap CompositeLit yang terbuka ("" bila tak diketahui);
		// bidang: peta nama field -> ekspresi tipe field bagi
		// tiap CompositeLit struct yang terbuka — dari node
		// StructType anonim (B-639) atau dari tabel nama tipe
		// (B-622); nil bila literalnya bukan struct yang
		// dikenal.
		var simpul []ast.Node
		var konteks []ast.Expr
		var tipeLiteral []string
		var bidang []map[string]ast.Expr
		atas := func() ast.Expr {
			if len(konteks) == 0 {
				return nil
			}
			return konteks[len(konteks)-1]
		}
		ast.Inspect(f, func(n ast.Node) bool {
			if n == nil {
				// Keluar dari simpul terakhir: pop tumpukan
				// yang didorong saat memasukinya.
				terakhir := simpul[len(simpul)-1]
				simpul = simpul[:len(simpul)-1]
				switch terakhir.(type) {
				case *ast.CompositeLit:
					konteks = konteks[:len(konteks)-1]
					tipeLiteral = tipeLiteral[:len(tipeLiteral)-1]
					bidang = bidang[:len(bidang)-1]
				case *ast.KeyValueExpr:
					konteks = konteks[:len(konteks)-1]
				}
				return true
			}
			simpul = append(simpul, n)
			switch lit := n.(type) {
			case *ast.CompositeLit:
				// Nama tipe efektif literal ini: tipe
				// tertulisnya, atau — bila elided — tipe yang
				// diharapkan dari pelingkupnya.
				nama := namaTipeDasar(lit.Type)
				if lit.Type == nil {
					nama = namaTipeDasar(atas())
					if nama == "penilaianPergeseranTertunda" || nama == "CredentialRepo" || nama == "OAuthRepo" {
						if hasil[rel] == nil {
							hasil[rel] = map[string]int{}
						}
						hasil[rel][nama]++
					}
				}
				tipeLiteral = append(tipeLiteral, nama)
				// Konteks bagi isi literal: elemen irisan /
				// nilai peta; struct memakai nil (nilai field
				// ditangani KeyValueExpr di bawah).
				var efektif ast.Expr
				if lit.Type != nil {
					efektif = lit.Type
				} else {
					efektif = atas()
				}
				konteks = append(konteks, konteksAnakKomposit(selesaikanTipe(efektif)))
				// B-639: peta field bagi literal struct ini —
				// dari node StructType anonim bila tipe
				// efektifnya anonim (nama ""), atau dari tabel
				// nama tipe bila tipenya bernama. Tanpa peta
				// ini, KeyValueExpr di dalam literal anonim
				// tidak pernah menyelesaikan tipe field.
				// B-653: tipe efektif diselesaikan lebih dulu,
				// jadi struct terdefinisi (nama -> StructType)
				// juga terbaca petanya dari node deklarasi.
				petaBidang := petaFieldStrukturAnonim(selesaikanTipe(efektif))
				if petaBidang == nil && nama != "" {
					petaBidang = tabel[paket][nama]
				}
				bidang = append(bidang, petaBidang)
			case *ast.KeyValueExpr:
				// Nilai kunci: bila literal pelingkup adalah
				// struct yang dikenal dan kuncinya nama field,
				// nilainya bertipe field itu; bila bukan,
				// warisi konteks pelingkup (mis. nilai peta).
				tipeNilai := atas()
				ditemukan := false
				if len(bidang) > 0 && bidang[len(bidang)-1] != nil {
					if kunci, ok := lit.Key.(*ast.Ident); ok {
						if tipeField, ok := bidang[len(bidang)-1][kunci.Name]; ok {
							tipeNilai = tipeField
							ditemukan = true
						}
					}
				}
				if !ditemukan && len(tipeLiteral) > 0 {
					if kunci, ok := lit.Key.(*ast.Ident); ok {
						if perTipe, ok := tabel[paket][tipeLiteral[len(tipeLiteral)-1]]; ok {
							if tipeField, ok := perTipe[kunci.Name]; ok {
								tipeNilai = tipeField
							}
						}
					}
				}
				konteks = append(konteks, tipeNilai)
			}
			return true
		})
	}
	return hasil
}

// namaTipeDasar mengembalikan nama tipe sesudah membuka penunjuk
// `*` dan tanda kurung — CredentialRepo, OAuthRepo,
// penilaianPergeseranTertunda, atau nama lain — atau "" bila
// ekspresi bukan penamaan tipe sederhana (irisan, map, struct,
// ...). Kualifikasi paket diabaikan (B-561).
func namaTipeDasar(e ast.Expr) string {
	switch t := e.(type) {
	case *ast.StarExpr:
		return namaTipeDasar(t.X)
	case *ast.ParenExpr:
		return namaTipeDasar(t.X)
	case *ast.Ident:
		return t.Name
	case *ast.SelectorExpr:
		return t.Sel.Name
	case *ast.IndexExpr:
		// B-660: nama sebuah instansiasi adalah nama dasarnya —
		// nama dasar adalah tipe terdefinisi pembungkus, tidak
		// pernah salah satu dari tiga nama yang dihitung penjaga.
		return namaTipeDasar(t.X)
	case *ast.IndexListExpr:
		return namaTipeDasar(t.X)
	default:
		return ""
	}
}

// aliasAtasRepo melaporkan apakah ekspresi tipe — sesudah membuka
// penunjuk `*` dan tanda kurung — bernama CredentialRepo atau
// OAuthRepo, berkualifikasi paket atau tidak (B-561). Bentuk lain
// (irisan, map, struct, ...) bukan alias atas repo itu dan tidak
// terhitung.
func aliasAtasRepo(e ast.Expr) bool {
	nama := namaTipeDasar(e)
	return nama == "CredentialRepo" || nama == "OAuthRepo"
}

// aliasAtasRegistry melaporkan apakah ekspresi tipe adalah
// penilaianPergeseranTertunda (B-575, paralel B-561). Alias atas
// tipe registry memberi nama kedua pada tipe yang sama dan
// meloloskan literal `&penilaianPergeseranTertunda{}` /
// `new(...)` dari pola (3b) — kelas yang sama dengan B-561
// untuk kedua repo.
func aliasAtasRegistry(e ast.Expr) bool {
	return namaTipeDasar(e) == "penilaianPergeseranTertunda"
}

// ---------------------------------------------------------------------------
// Probe pengunci Fase 26 (B-574–B-577)
//
// Tiap probe memuat pohon sumber NYATA (helper yang sama dengan test
// penjaga), menyuntikkan SATU bentuk bypass ke isi satu berkas nyata
// — dalam memori, pohon di disk tidak disentuh — lalu menjalankan
// pemeriksa gerbang yang SAMA (periksaGerbang). Suntikan harus
// berupa Go yang terurai: sapuan alias menggagalkan tes untuk
// berkas yang rusak, jadi suntikan yang tidak terurai akan
// menggagalkan probe dengan alasan yang salah.
//
// Arah tuntutan tiap probe dicatat di komentarnya: probe "bentuk
// ditangkap" menuntut pelanggaran menyebut bentuk itu (GAGAL di
// base karena gigi belum ada, LULUS sesudah perbaikan); probe
// "bentuk benign" menuntut NOL pelanggaran (GAGAL di base karena
// penjaga salah menghitungnya, LULUS sesudah perbaikan); probe
// anti-pelemahan menuntut bypass nyata TETAP tertangkap (LULUS di
// base DAN sesudah perbaikan — ia menjaga perbaikan B-577 agar
// tidak melemahkan penjaga).
// ---------------------------------------------------------------------------

// salinanDenganSuntikan memuat pohon sumber nyata lalu menambahkan
// cuplikan ke akhir isi satu berkas nyata (dalam memori).
func salinanDenganSuntikan(t *testing.T, berkas, suntikan string) map[string]string {
	t.Helper()
	sumber := muatSumber(t, akarRepo(t))
	isi, ok := sumber[berkas]
	if !ok {
		t.Fatalf("berkas suntikan %s tidak ada di pohon sumber", berkas)
	}
	sumber[berkas] = isi + "\n" + suntikan + "\n"
	return sumber
}

// gabungPelanggaran menggabungkan daftar pelanggaran menjadi satu
// teks untuk pemeriksaan strings.Contains.
func gabungPelanggaran(pelanggaran []string) string {
	return strings.Join(pelanggaran, "\n")
}

// TestProbePenjagaB574NewBerSpasi — B-574: `new(
// penilaianPergeseranTertunda )` dan `new
// (penilaianPergeseranTertunda)` (spasi sah Go, bukan gofmt) wajib
// tertangkap gigi `new` (3b) — keduanya. `new(
// penilaianPergeseranTertundaX )` (nama tipe lebih panjang) BUKAN
// situs dan wajib tidak terhitung. GAGAL di base: pola
// `new\(penilaianPergeseranTertunda\)` menuntut `(` menempel.
func TestProbePenjagaB574NewBerSpasi(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"var _ = new( penilaianPergeseranTertunda )\n\nvar _ = new (penilaianPergeseranTertunda)\n\nvar _ = new( penilaianPergeseranTertundaX )")
	pelanggaran := periksaGerbang(sumber)
	if !strings.Contains(gabungPelanggaran(pelanggaran), "credentials.go|new terhitung 2, terdaftar 0") {
		t.Errorf("probe B-574: `new(...)` ber-spasi tidak tertangkap penjaga (harap 2, nama lebih panjang wajib lolos) — pelanggaran: %v", pelanggaran)
	}
}

// TestProbePenjagaB575AliasRegistry — B-575: `type R =
// penilaianPergeseranTertunda` lalu `&R{}` wajib tertangkap
// larangan alias (4) — begitu pula bentuk berkelompok dan
// berpenunjuk (paralel B-561). Alias atas tipe lain BUKAN alias
// atas registry dan wajib tidak terhitung. KOREKSI B-595 (Fase
// 27): kalimat lama probe ini — "tipe terdefinisi tanpa `=`
// wajib tidak terhitung" — GUGUR; tipe terdefinisi kini
// TERLARANG dan diuji di probe B-595, bukan di sini. GAGAL di
// base: sapuan alias hanya memeriksa
// CredentialRepo/OAuthRepo.
func TestProbePenjagaB575AliasRegistry(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"type R1 = penilaianPergeseranTertunda\n\nvar _ = &R1{}\n\ntype (\n\tR2 = penilaianPergeseranTertunda\n)\n\ntype R3 = *penilaianPergeseranTertunda\n\ntype S = map[string]int")
	pelanggaran := periksaGerbang(sumber)
	gabung := gabungPelanggaran(pelanggaran)
	if n := strings.Count(gabung, "alias repo/registry terlarang"); n != 3 {
		t.Errorf("probe B-575: alias atas penilaianPergeseranTertunda terhitung %d, harap 3 (tunggal+berkelompok+penunjuk; alias atas tipe lain wajib lolos) — pelanggaran: %v", n, pelanggaran)
	}
	if !strings.Contains(gabung, "type R1 = penilaianPergeseranTertunda") {
		t.Errorf("probe B-575: pesan alias tidak menyebut bentuk yang disuntik — pelanggaran: %v", pelanggaran)
	}
}

// TestProbePenjagaB576NilaiMetodeDrain — B-576: pengurasan lewat
// nilai-metode (`f := r.jalankanPenilaianSesudahKomit` dan
// `f := t.jalankan`) wajib tertangkap — keduanya, bukan salah
// satu. Panggilan biasa (`q.jalankan(...)`) dan nilai-metode atas
// nama yang lebih panjang (`h.jalankanRestore`) BUKAN nilai-metode
// drain dan wajib tidak terhitung. GAGAL di base: pola drain
// menuntut `(` sesudah nama metode.
func TestProbePenjagaB576NilaiMetodeDrain(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/oauth.go",
		"var _ = r.jalankanPenilaianSesudahKomit\n\nvar _ = t.jalankan\n\nvar _ = q.jalankan(ctx, nil, nil)\n\nvar _ = h.jalankanRestore")
	pelanggaran := periksaGerbang(sumber)
	if !strings.Contains(gabungPelanggaran(pelanggaran), "oauth.go|nilai-metode-drain terhitung 2, terdaftar 0") {
		t.Errorf("probe B-576: nilai-metode atas drain tidak tertangkap penjaga (harap 2; panggilan/nama lebih panjang wajib lolos) — pelanggaran: %v", pelanggaran)
	}
}

// TestProbePenjagaB577KomentarDanStringTidakTerhitung — B-577:
// penyebutan nama konstruktor di komentar, di literal string, dan
// sebagai bagian identifier yang lebih panjang BUKAN situs
// pembuatan dan wajib TIDAK terhitung. GAGAL di base: penangkap
// nilai-fungsi memindai teks mentah tanpa jangkar `\b` awal.
func TestProbePenjagaB577KomentarDanStringTidakTerhitung(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"// lihat penilaianPergeseranTertundaBaru\n\nvar _ = \"penilaianPergeseranTertundaBaru\"\n\nvar _ = xpenilaianPergeseranTertundaBaru\n\nvar _ = xpenilaianPergeseranTertundaBaru()")
	if pelanggaran := periksaGerbang(sumber); len(pelanggaran) != 0 {
		t.Errorf("probe B-577: penyebutan benign (komentar/string/nama lebih panjang) ikut terhitung — pelanggaran: %v", pelanggaran)
	}
}

// TestProbePenjagaB577BypassNyataTetapTertangkap — B-577
// (anti-pelemahan): perbaikan B-577 TIDAK BOLEH melemahkan
// penjaga. Ketiga bentuk bypass nyata — nilai-fungsi, literal
// struct, dan `new(...)` — wajib TETAP menggagalkan penjaga
// sesudah perbaikan. LULUS di base DAN sesudah perbaikan.
func TestProbePenjagaB577BypassNyataTetapTertangkap(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"var _ = penilaianPergeseranTertundaBaru\n\nvar _ = &penilaianPergeseranTertunda{}\n\nvar _ = new(penilaianPergeseranTertunda)")
	gabung := gabungPelanggaran(periksaGerbang(sumber))
	for _, harap := range []string{
		"credentials.go|nilai-fungsi terhitung 1, terdaftar 0",
		"credentials.go|literal-struct terhitung 2, terdaftar 1",
		"credentials.go|new terhitung 1, terdaftar 0",
	} {
		if !strings.Contains(gabung, harap) {
			t.Errorf("probe anti-pelemahan B-577: bentuk bypass nyata %q tidak lagi tertangkap — pelanggaran: %v", harap, gabung)
		}
	}
}

// ---------------------------------------------------------------------------
// Probe pengunci Fase 27 (B-595–B-598)
//
// Aturan yang sama dengan probe Fase 26: satu bentuk bypass per
// probe (rantai komposisi sebagai satu unit), suntikan berupa Go
// yang terurai, pemeriksa gerbang yang sama. Setiap probe di sini
// GAGAL di base Fase 27 (gigi belum ada) dan LULUS sesudah
// perbaikan — dibuktikan dengan lari merah-sebelum / hijau-sesudah
// (lihat badan PR).
// ---------------------------------------------------------------------------

// TestProbePenjagaB595TipeTerdefinisiDanKonversi — B-595: tipe
// terdefinisi atas registry/repo (`type R T`, tanpa `=`) lalu
// konversi eksplisit (`T(R{...})`) membangun registry/repo kerja
// yang lolos semua pola. Deklarasi tipe terdefinisi TERLARANG
// (wajib nol, seperti alias B-561/B-575) DAN konversi `T(...)`
// atas ketiga nama terhitung terpisah. Tipe terdefinisi
// berpenunjuk (`type R *OAuthRepo`) dan bertanda kurung
// (`type R (penilaianPergeseranTertunda)`) ikut terlarang —
// sapuan AST membuka `*`/tanda kurung seperti pada alias.
// Kontrol benign: `var` telanjang (tak terisi) atas registry
// bukan situs dan wajib tidak terhitung. GAGAL di base: sapuan
// alias hanya memeriksa `type X = T`, dan tidak ada hitungan
// konversi.
func TestProbePenjagaB595TipeTerdefinisiDanKonversi(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"type b595RDef penilaianPergeseranTertunda\n\nvar _ = penilaianPergeseranTertunda(b595RDef{perProvider: map[string]*penilaianPergeseran{}, qKomit: nil})\n\ntype b595RDefRepo CredentialRepo\n\nvar _ = CredentialRepo(b595RDefRepo{q: nil, cipher: nil, sesudahPemenangBergeser: nil, tertunda: nil})\n\ntype b595RDefParen (penilaianPergeseranTertunda)\n\nvar b595Benign *penilaianPergeseranTertunda")
	pelanggaran := periksaGerbang(sumber)
	gabung := gabungPelanggaran(pelanggaran)
	if n := strings.Count(gabung, "tipe terdefinisi atas repo/registry terlarang"); n != 3 {
		t.Errorf("probe B-595: tipe terdefinisi atas repo/registry terhitung %d, harap 3 (tunggal+repo+bertanda-kurung; var telanjang wajib lolos) — pelanggaran: %v", n, pelanggaran)
	}
	for _, harap := range []string{
		"konversi-registry terhitung 1, terdaftar 0",
		"credentials.go|CredentialRepo terhitung 1, terdaftar 0",
	} {
		if !strings.Contains(gabung, harap) {
			t.Errorf("probe B-595: konversi %q tidak tertangkap penjaga — pelanggaran: %v", harap, pelanggaran)
		}
	}
}

// TestProbePenjagaB596VarTerisiPenugasanField — B-596: `var`
// nilai-nol yang DIISI field (`r.perProvider = ...`,
// `r.qKomit = ...`) adalah registry kerja penuh — premis B-565
// ("var gagal keras") hanya benar selama var TAK TERISI.
// Penugasan field atas kedua nama field itu TERLARANG (wajib
// nol). Kontrol benign: penugasan INDEKS (`t.perProvider[k] =
// ...`, yang dipakai `catat` di pohon nyata) dan perbandingan
// (`== nil`) BUKAN penugasan field dan wajib tidak terhitung;
// `var` telanjang tanpa init juga bukan situs. GAGAL di base:
// deklarasi `var` dan penugasan field tidak dihitung pola apa pun.
func TestProbePenjagaB596VarTerisiPenugasanField(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"var b596VarReg penilaianPergeseranTertunda\n\nvar b596VarKosong penilaianPergeseranTertunda\n\nfunc init() {\n\tb596VarReg.perProvider = map[string]*penilaianPergeseran{}\n\tb596VarReg.qKomit = nil\n\tb596VarReg.perProvider[\"x\"] = &penilaianPergeseran{sebelum: \"a\", dalamTx: \"b\"}\n\tif b596VarReg.perProvider == nil {\n\t}\n}")
	pelanggaran := periksaGerbang(sumber)
	gabung := gabungPelanggaran(pelanggaran)
	for _, harap := range []string{
		"credentials.go|perProvider terhitung 1, terdaftar 0",
		"credentials.go|qKomit terhitung 1, terdaftar 0",
	} {
		if !strings.Contains(gabung, harap) {
			t.Errorf("probe B-596: penugasan field %q tidak tertangkap penjaga (penugasan indeks/perbandingan/var kosong wajib lolos) — pelanggaran: %v", harap, pelanggaran)
		}
	}
}

// TestProbePenjagaB597DrainReceiverBebasNama — B-597: panggilan
// `.jalankan(` langsung atas receiver BUKAN `tertunda` lolos
// pola internal yang terikat nama (`tertunda\.(jalankan)\(`).
// Pola dilonggarkan menjadi `\.(jalankan)\s*\(` bebas nama
// (paralel B-566). Panggilan `.jalankanPenilaianSesudahKomit(`
// BUKAN `.jalankan(` (nama berlanjut) dan wajib tidak
// menambah hitungan ini — dibuktikan dengan tidak adanya
// pelanggaran `oauth.go|jalankan` (kedua situs drain + satu
// situs internal terdaftar di sana tetap seimbang). KOREKSI
// atas klaim B-597: "nol situs lain di pohon nyata" SALAH —
// `p.jalankan()` (pemindaiDump, internal/admin/backup_sql.go)
// adalah situs `.jalankan(` yang tidak terkait registry dan
// kini TERDAFTAR, bukan nol. GAGAL di base: pola menuntut
// receiver bernama `tertunda`.
func TestProbePenjagaB597DrainReceiverBebasNama(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"var b597Reg penilaianPergeseranTertunda\n\nfunc init() {\n\tb597Reg.jalankan(nil, nil, nil)\n}")
	pelanggaran := periksaGerbang(sumber)
	gabung := gabungPelanggaran(pelanggaran)
	if !strings.Contains(gabung, "credentials.go|jalankan terhitung 1, terdaftar 0") {
		t.Errorf("probe B-597: drain atas receiver bukan `tertunda` tidak tertangkap penjaga — pelanggaran: %v", pelanggaran)
	}
	if strings.Contains(gabung, "oauth.go|jalankan") {
		t.Errorf("probe B-597: situs drain/pemilik di oauth.go ikut berubah hitungannya (jalankanPenilaianSesudahKomit bukan .jalankan) — pelanggaran: %v", pelanggaran)
	}
}

// TestProbePenjagaB598PanggilanPelaporBerSpasi — B-598 (1):
// panggilan mutasi pelapor ber-spasi/berkomentar
// (`r.UpdateSecret (...)`, `r.UpdateSecret /*k*/ (...)`,
// `r.MarkAuthFailure (...)`) lolos pola (1) yang menuntut `(` menempel.
// Obat B-574 diterapkan: pola menjadi
// `\.(UpdateSecret|MarkAuthFailure)\s*\(` DAN memindai teks
// bersih (komentar/string dikupas, paralel B-577) sehingga
// komentar di antara nama dan tanda buka ikut tertutup.
// Kontrol: penyebutan di komentar (`// r.UpdateSecret (x)`)
// BUKAN situs dan wajib tidak terhitung. GAGAL di base: pola
// (1) menuntut `(` menempel dan memindai teks mentah.
func TestProbePenjagaB598PanggilanPelaporBerSpasi(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"var b598Secret security.Secret\n\nfunc init() {\n\tvar b598r *CredentialRepo\n\t_ = b598r.UpdateSecret (nil, \"\", b598Secret, nil)\n\t_ = b598r.UpdateSecret /*k*/ (nil, \"\", b598Secret, nil)\n\t_, _ = b598r.MarkAuthFailure (nil, \"\")\n}\n\n// r.UpdateSecret (x) di komentar bukan situs")
	pelanggaran := periksaGerbang(sumber)
	gabung := gabungPelanggaran(pelanggaran)
	for _, harap := range []string{
		"credentials.go|UpdateSecret terhitung 2, terdaftar 0",
		"credentials.go|MarkAuthFailure terhitung 1, terdaftar 0",
	} {
		if !strings.Contains(gabung, harap) {
			t.Errorf("probe B-598 (1): panggilan pelapor ber-spasi/berkomentar %q tidak tertangkap penjaga (komentar wajib lolos) — pelanggaran: %v", harap, pelanggaran)
		}
	}
}

// TestProbePenjagaB598LiteralRepoBerSpasi — B-598 (2): literal
// repo ber-spasi/berkomentar (`&CredentialRepo {}`,
// `&CredentialRepo /*k*/ {}`, `& CredentialRepo{}`) lolos pola
// (2) yang menuntut `{` menempel pada nama. Obat B-574
// diterapkan: pola menjadi
// `&\s*(CredentialRepo|OAuthRepo)\s*\{` DAN memindai teks bersih
// sehingga komentar di antara nama dan tanda buka ikut tertutup.
// Literal BERKUALIFIKASI (`&upstream.CredentialRepo{}`) tetap
// tidak dicakup (lihat komentar kepala) dan bukan bagian probe
// ini. Kontrol: penyebutan di komentar BUKAN situs. GAGAL di
// base: pola (2) menuntut `{` menempel dan memindai teks mentah.
func TestProbePenjagaB598LiteralRepoBerSpasi(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"var (\n\t_ = &CredentialRepo {}\n\t_ = &CredentialRepo /*k*/ {}\n\t_ = & CredentialRepo{}\n)\n\n// &CredentialRepo {} di komentar bukan situs")
	pelanggaran := periksaGerbang(sumber)
	gabung := gabungPelanggaran(pelanggaran)
	if !strings.Contains(gabung, "credentials.go|CredentialRepo terhitung 5, terdaftar 2") {
		t.Errorf("probe B-598 (2): literal repo ber-spasi/berkomentar tidak tertangkap penjaga (harap 5 = 2 terdaftar + 3 suntikan; komentar wajib lolos) — pelanggaran: %v", pelanggaran)
	}
}

// TestProbePenjagaB598LiteralStructBerSpasi — B-598 (3b):
// literal struct registry ber-spasi/berkomentar
// (`penilaianPergeseranTertunda {…}`,
// `&penilaianPergeseranTertunda {}`, dan
// `penilaianPergeseranTertunda /*k*/ {…}`) lolos pola (3b)
// yang menuntut `{` menempel. Obat B-574 diterapkan dengan
// cara yang BENAR untuk pola ini: hitungan literal pindah ke
// AST (CompositeLit atas tipe itu) — regex naif
// `&?\s*\bpenilaianPergeseranTertunda\s*\{` SALAH karena ikut
// menghitung baris deklarasi konstruktornya sendiri
// (`func ... *penilaianPergeseranTertunda {`, credentials.go:222)
// sebagai literal; AST hanya menghitung literal komposit
// sungguhan, dan spasi/komentar tidak relevan bagi AST.
// Kontrol: penyebutan di komentar BUKAN situs, dan deklarasi
// konstruktor BUKAN literal. GAGAL di base: pola (3b) menuntut
// `{` menempel.
func TestProbePenjagaB598LiteralStructBerSpasi(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"var (\n\t_ = penilaianPergeseranTertunda {qKomit: nil, perProvider: nil}\n\t_ = &penilaianPergeseranTertunda {}\n\t_ = penilaianPergeseranTertunda /*k*/ {}\n)\n\n// penilaianPergeseranTertunda {} di komentar bukan situs")
	pelanggaran := periksaGerbang(sumber)
	gabung := gabungPelanggaran(pelanggaran)
	if !strings.Contains(gabung, "credentials.go|literal-struct terhitung 4, terdaftar 1") {
		t.Errorf("probe B-598 (3b): literal struct ber-spasi/berkomentar tidak tertangkap penjaga (harap 4 = 1 terdaftar + 3 suntikan; komentar/deklarasi konstruktor wajib lolos) — pelanggaran: %v", pelanggaran)
	}
}

// TestProbePenjagaB598DrainInternalBerSpasi — interaksi
// B-597/B-598: drain internal ber-spasi/berkomentar
// (`r.jalankan (...)`, `r.jalankan /*k*/ (...)`) tertangkap
// pola internal yang dilonggarkan (`\.(jalankan)\s*\(` atas
// teks bersih) — DAN terhitung pula sebagai nilai-metode drain
// (penangkap B-576 memeriksa karakter tepat sesudah nama;
// spasi/komentar bukan `(`). Hitungan ganda ini adalah perilaku
// fail-closed yang SUDAH didokumentasikan sebagai kontrol di
// entri B-598 ("panggilan drain ber-spasi terhitung
// nilai-metode — penjaga merah, bukan lolos"), bukan cacat:
// satu situs, dua tuduhan, keduanya merah. Probe ini mengunci
// interaksi itu agar tidak hilang diam-diam. GAGAL di base:
// pola internal menuntut receiver `tertunda` dan `(` menempel.
func TestProbePenjagaB598DrainInternalBerSpasi(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"var b598RegDrain penilaianPergeseranTertunda\n\nfunc init() {\n\tb598RegDrain.jalankan (nil, nil, nil)\n\tb598RegDrain.jalankan /*k*/ (nil, nil, nil)\n}")
	pelanggaran := periksaGerbang(sumber)
	gabung := gabungPelanggaran(pelanggaran)
	for _, harap := range []string{
		"credentials.go|jalankan terhitung 2, terdaftar 0",
		"credentials.go|nilai-metode-drain terhitung 2, terdaftar 0",
	} {
		if !strings.Contains(gabung, harap) {
			t.Errorf("probe B-598 (drain ber-spasi): %q tidak tertangkap penjaga — pelanggaran: %v", harap, pelanggaran)
		}
	}
}

// TestProbePenjagaB595B596B597RantaiSenyap — komposisi rantai
// senyap (B-595 + B-596 + `.catat(` tak terhitung + B-597)
// sebagai SATU unit: tipe terdefinisi + konversi, var yang
// diisi field, catat langsung, dan drain atas receiver bukan
// `tertunda`. Unit ini terbukti NOL pelanggaran di base
// (Putaran #14, PB14-20) dan HARUS tertangkap sesudah
// perbaikan. KEJUJURAN CAKUPAN: `.catat(` sendiri TETAP tidak
// dihitung pola apa pun — satu-satunya pemanggil produksinya
// adalah `selesaikanPergeseran` (credentials.go:183), dan
// `catat` atas var TAK TERISI panik (map nil) sehingga bukan
// jalan pintas diam-diam. Rantai tertangkap karena SETIAP
// registry kerja harus dibangun lewat salah satu bentuk
// konstruksi yang terhitung (B-595/B-596 di sini) DAN dikuras
// lewat drain yang terhitung (B-597 di sini): tidak ada mata
// rantai yang lolos tanpa meninggalkan jejak terhitung.
func TestProbePenjagaB595B596B597RantaiSenyap(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"type b595Rantai penilaianPergeseranTertunda\n\nvar b596Rantai penilaianPergeseranTertunda\n\nfunc init() {\n\tb596Rantai.perProvider = map[string]*penilaianPergeseran{}\n\tb596Rantai.qKomit = nil\n\tb596Rantai.catat(\"prov\", \"sebelum\", \"dalamTx\")\n\tb596Rantai.jalankan(nil, nil, nil)\n\tvar _ = penilaianPergeseranTertunda(b595Rantai{perProvider: map[string]*penilaianPergeseran{}, qKomit: nil})\n}")
	pelanggaran := periksaGerbang(sumber)
	gabung := gabungPelanggaran(pelanggaran)
	for _, harap := range []string{
		"tipe terdefinisi atas repo/registry terlarang",
		"konversi-registry terhitung 1, terdaftar 0",
		"credentials.go|perProvider terhitung 1, terdaftar 0",
		"credentials.go|qKomit terhitung 1, terdaftar 0",
		"credentials.go|jalankan terhitung 1, terdaftar 0",
	} {
		if !strings.Contains(gabung, harap) {
			t.Errorf("probe rantai senyap: mata rantai %q tidak tertangkap penjaga (`.catat(` sendiri memang tetap tak terhitung — lihat komentar probe) — pelanggaran: %v", harap, pelanggaran)
		}
	}
}

// ---------------------------------------------------------------------------
// Probe pengunci Fase 28 (B-619–B-624)
//
// Aturan yang sama dengan probe Fase 26/27: satu bentuk bypass per
// probe (rantai komposisi sebagai satu unit), suntikan berupa Go
// yang terurai, pemeriksa gerbang yang sama. Setiap probe di sini
// GAGAL di base Fase 28 (gigi belum ada) dan LULUS sesudah
// perbaikan — dibuktikan dengan lari merah-sebelum / hijau-sesudah
// (lihat badan PR). Pengecualian: TestLaranganImporUnsafePaketUpstream
// (B-624) adalah penjaga baru yang LULUS di base — ia mengunci
// ketiadaan impor unsafe di paket upstream, bukan bypass yang
// diperbaiki.
// ---------------------------------------------------------------------------

// TestProbePenjagaB620SpasiSesudahTitik — B-620: spasi/komentar/
// baris-baru sesudah titik (`.` tidak menempel pada nama) lolos
// SEMUA pola `\.nama` — keenam bentuk sekaligus, nol pelanggaran
// di base: `r. UpdateSecret(…)`, `r. jalankan(…)`,
// `r. jalankanPenilaianSesudahKomit(…)`, `r. perProvider = …`,
// `r./*k*/ qKomit = nil`, dan `r.\nUpdateSecret(…)` (baris baru
// sesudah titik — Go sah karena titik bukan pemicu penyisipan
// titik-koma). Obat: longgarkan semua pola `\.nama` menjadi
// `\.\s*nama` atas teks bersih (komentar sudah menjadi spasi),
// dan hitung penugasan field lewat AST (B-623) yang tidak peduli
// spasi. Kontrol: penyebutan di komentar BUKAN situs dan wajib
// tidak terhitung — termasuk untuk pola drain, yang sejak Fase 28
// ikut memindai teks bersih (bukan lagi mentah). GAGAL di base:
// semua pola menuntut `.` menempel pada nama.
func TestProbePenjagaB620SpasiSesudahTitik(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"var b620Reg penilaianPergeseranTertunda\n\nvar b620Repo *CredentialRepo\n\nvar b620Secret security.Secret\n\nfunc init() {\n\t_ = b620Repo. UpdateSecret(nil, \"\", b620Secret, nil)\n\tb620Reg. jalankan(nil, nil, nil)\n\tb620Repo. jalankanPenilaianSesudahKomit(nil, nil)\n\tb620Reg. perProvider = map[string]*penilaianPergeseran{}\n\tb620Reg./*k*/ qKomit = nil\n\t_ = b620Repo.\n\t\tUpdateSecret(nil, \"\", b620Secret, nil)\n}\n\n// b620Repo. UpdateSecret (x) di komentar bukan situs\n\n// b620Repo. jalankanPenilaianSesudahKomit(nil, nil) di komentar bukan situs")
	pelanggaran := periksaGerbang(sumber)
	gabung := gabungPelanggaran(pelanggaran)
	for _, harap := range []string{
		"credentials.go|UpdateSecret terhitung 2, terdaftar 0",
		"credentials.go|jalankan terhitung 1, terdaftar 0",
		"credentials.go|jalankanPenilaianSesudahKomit terhitung 1, terdaftar 0",
		"credentials.go|perProvider terhitung 1, terdaftar 0",
		"credentials.go|qKomit terhitung 1, terdaftar 0",
	} {
		if !strings.Contains(gabung, harap) {
			t.Errorf("probe B-620: bentuk ber-spasi sesudah titik %q tidak tertangkap penjaga (komentar wajib lolos) — pelanggaran: %v", harap, pelanggaran)
		}
	}
}

// TestProbePenjagaB621LiteralRepoTanpaAmpersand — B-621: literal
// repo tanpa `&` lolos pola (2) — tiga bentuk sekaligus, nol
// pelanggaran di base: nilai telanjang `CredentialRepo{…}`,
// berkurung `&(CredentialRepo{…})`, dan `new(CredentialRepo)` +
// penugasan field `q`/`cipher`/`tertunda` di dalam paket. Obat:
// hitung literal repo lewat AST (CompositeLit atas
// CredentialRepo/OAuthRepo, termasuk nilai telanjang dan
// berkurung) + hitung `new(CredentialRepo|OAuthRepo)`.
// Bonus: satu literal telanjang OAuthRepo ikut disuntik untuk
// mengunci jalur yang sama atas repo kedua. GAGAL di base: pola
// (2) menuntut `&\s*(CredentialRepo|OAuthRepo)\s*\{`.
func TestProbePenjagaB621LiteralRepoTanpaAmpersand(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"var (\n\t_ = CredentialRepo{q: nil, cipher: nil, tertunda: nil}\n\t_ = &(CredentialRepo{q: nil, cipher: nil, tertunda: nil})\n\t_ = OAuthRepo{q: nil, cipher: nil, tertunda: nil}\n)\n\nvar b621Baru = new(CredentialRepo)\n\nfunc init() {\n\tb621Baru.q = nil\n\tb621Baru.cipher = nil\n\tb621Baru.tertunda = nil\n}")
	pelanggaran := periksaGerbang(sumber)
	gabung := gabungPelanggaran(pelanggaran)
	for _, harap := range []string{
		"credentials.go|CredentialRepo terhitung 4, terdaftar 2",
		"credentials.go|OAuthRepo terhitung 1, terdaftar 0",
		"credentials.go|new-CredentialRepo terhitung 1, terdaftar 0",
	} {
		if !strings.Contains(gabung, harap) {
			t.Errorf("probe B-621: literal repo tanpa `&` / `new(repo)` %q tidak tertangkap penjaga — pelanggaran: %v", harap, pelanggaran)
		}
	}
}

// TestProbePenjagaB622LiteralElided — B-622: literal struct
// registry ELIDED (elemen irisan/peta tanpa nama tipe) lolos
// hitungan (3b) — dua bentuk sekaligus, nol pelanggaran di base:
// `[]penilaianPergeseranTertunda{{perProvider: …, qKomit: nil}}`
// dan `map[string]penilaianPergeseranTertunda{"k": {…}}`. Obat:
// penghitung AST mengenali juga CompositeLit bertipe-elided yang
// induknya bertipe registry/repo (irisan/peta/struct pembungkus —
// tipe field diselesaikan dari deklarasi struct paket yang sama).
// Bonus: varian repo `[]CredentialRepo{{…}}` ikut disuntik
// (terhitung di B-621 sebagai varian). GAGAL di base: penghitung
// AST (3b) hanya menghitung CompositeLit yang tipenya bernama.
func TestProbePenjagaB622LiteralElided(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"var (\n\t_ = []penilaianPergeseranTertunda{{perProvider: map[string]*penilaianPergeseran{}, qKomit: nil}}\n\t_ = map[string]penilaianPergeseranTertunda{\"k\": {perProvider: map[string]*penilaianPergeseran{}, qKomit: nil}}\n\t_ = []CredentialRepo{{q: nil, cipher: nil, tertunda: nil}}\n)")
	pelanggaran := periksaGerbang(sumber)
	gabung := gabungPelanggaran(pelanggaran)
	for _, harap := range []string{
		"credentials.go|literal-elided terhitung 2, terdaftar 0",
		"credentials.go|CredentialRepo-elided terhitung 1, terdaftar 0",
	} {
		if !strings.Contains(gabung, harap) {
			t.Errorf("probe B-622: literal elided %q tidak tertangkap penjaga — pelanggaran: %v", harap, pelanggaran)
		}
	}
}

// TestProbePenjagaB623PenugasanFieldBentukLain — B-623: penugasan
// field registry bentuk lain lolos B-596 — tiga bentuk sekaligus,
// nol pelanggaran di base: multi-assign dengan dummy terakhir
// (`r.perProvider, r.qKomit, _ = m, nil, 0`), deref
// (`*(&r.perProvider) = …`), dan kurung (`(r.qKomit) = nil`).
// Obat: hitung penugasan lewat AST (AssignStmt atas SelectorExpr
// field itu, sesudah membuka kurung/deref/`&` — termasuk
// multi-assign). Kontrol yang dijaga probe B-596 tetap berlaku:
// penugasan INDEKS (`t.perProvider[k] = …`) dan perbandingan
// (`== nil`) BUKAN penugasan field. GAGAL di base: pola B-596
// hanya mengenal penugasan tunggal langsung (`\.field\s*=`).
func TestProbePenjagaB623PenugasanFieldBentukLain(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"var b623Reg penilaianPergeseranTertunda\n\nfunc init() {\n\tb623Reg.perProvider, b623Reg.qKomit, _ = map[string]*penilaianPergeseran{}, nil, 0\n\t*(&b623Reg.perProvider) = map[string]*penilaianPergeseran{}\n\t(b623Reg.qKomit) = nil\n}")
	pelanggaran := periksaGerbang(sumber)
	gabung := gabungPelanggaran(pelanggaran)
	for _, harap := range []string{
		"credentials.go|perProvider terhitung 2, terdaftar 0",
		"credentials.go|qKomit terhitung 2, terdaftar 0",
	} {
		if !strings.Contains(gabung, harap) {
			t.Errorf("probe B-623: penugasan field bentuk lain %q tidak tertangkap penjaga — pelanggaran: %v", harap, pelanggaran)
		}
	}
}

// TestProbePenjagaB619RantaiSenyapKomposisi — B-619 menutup
// sendiri bila komponennya (B-620…B-623) tertutup: rantai komposisi
// yang sama dengan yang terbukti NOL pelanggaran di base (Putaran
// #15, PB15-19) — registry dari literal elided, repo telanjang,
// mutasi ber-spasi-titik, drain ber-spasi-titik — sebagai SATU
// unit. KEJUJURAN CAKUPAN: `.catat(` sendiri TETAP tidak dihitung
// pola apa pun (satu-satunya pemanggil produksinya adalah
// `selesaikanPergeseran`, credentials.go:181–183); rantai
// tertangkap karena SETIAP mata rantai lainnya meninggalkan jejak
// terhitung (konstruksi elided B-622 + repo telanjang B-621 +
// mutasi/drain ber-spasi B-620). GAGAL di base: keempat mata
// rantai memakai satu celah komponen masing-masing.
func TestProbePenjagaB619RantaiSenyapKomposisi(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"var b619Reg = []penilaianPergeseranTertunda{{perProvider: map[string]*penilaianPergeseran{}, qKomit: nil}}[0]\n\nvar b619Repo = CredentialRepo{q: nil, cipher: nil, tertunda: &b619Reg}\n\nvar b619Secret security.Secret\n\nfunc init() {\n\t_ = b619Repo. UpdateSecret(nil, \"\", b619Secret, nil)\n\tb619Reg. jalankan(nil, nil, nil)\n}")
	pelanggaran := periksaGerbang(sumber)
	gabung := gabungPelanggaran(pelanggaran)
	for _, harap := range []string{
		"credentials.go|literal-elided terhitung 1, terdaftar 0",
		"credentials.go|CredentialRepo terhitung 3, terdaftar 2",
		"credentials.go|UpdateSecret terhitung 1, terdaftar 0",
		"credentials.go|jalankan terhitung 1, terdaftar 0",
	} {
		if !strings.Contains(gabung, harap) {
			t.Errorf("probe rantai B-619: mata rantai %q tidak tertangkap penjaga (`.catat(` sendiri memang tetap tak terhitung — lihat komentar probe) — pelanggaran: %v", harap, pelanggaran)
		}
	}
}

// TestLaranganImporUnsafePaketUpstream — B-624 (rider REDAKSI
// SAJA, perilaku BATAS SAH): `unsafe.Pointer` dinyatakan sebagai
// batas di komentar kepala penjaga (seperti refleksi) dan TIDAK
// ada perubahan perilaku penjaga untuk butir ini. Sebagai
// penguat murah yang tidak mengubah perilaku produksi, paket
// `upstream` DILARANG mengimpor `unsafe` — konversi
// `*(*penilaianPergeseranTertunda)(unsafe.Pointer(&x))` butuh
// impor itu, jadi larangan ini menutup jalan pintas B-624 di
// paket tempat kedua repo dan registry hidup. LULUS di base
// (tidak ada impor unsafe di paket ini) dan wajib tetap lulus:
// test ini mengunci ketiadaan, bukan memperbaiki bypass.
func TestLaranganImporUnsafePaketUpstream(t *testing.T) {
	akar := akarRepo(t)
	dir := filepath.Join(akar, "internal", "database", "repo", "upstream")
	entri, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("membaca direktori paket upstream: %v", err)
	}
	fset := token.NewFileSet()
	for _, e := range entri {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".go") || strings.HasSuffix(e.Name(), "_test.go") {
			continue
		}
		rel := filepath.Join("internal", "database", "repo", "upstream", e.Name())
		// ParseFile dengan src nil membaca dari nama berkas — pakai
		// jalur absolut (CWD test adalah direktori paket, bukan
		// akar repo) dan tetap laporkan jalur relatif.
		f, err := parser.ParseFile(fset, filepath.Join(akar, rel), nil, parser.ImportsOnly)
		if err != nil {
			t.Fatalf("mengurai impor %s: %v", rel, err)
		}
		for _, imp := range f.Imports {
			jalur, err := strconv.Unquote(imp.Path.Value)
			if err != nil {
				t.Fatalf("jalur impor tak terbaca di %s: %v", rel, err)
			}
			if jalur == "unsafe" {
				t.Errorf("paket upstream mengimpor \"unsafe\" di %s (%s) — impor ini membuka konversi unsafe.Pointer yang membangun registry/repo tanpa jejak (B-624); hapus impornya atau daftarkan pengecualian beralasan di test ini", rel, fset.Position(imp.Pos()))
			}
		}
	}
}

// TestHitungLiteralElidedPembungkus — B-622 (unit walker, bukan
// probe penjaga): hitungLiteralElided harus mengenali literal
// elided sebagai nilai field struct pembungkus —
// `CredentialRepo{tertunda: {…}}` (field `tertunda` bertipe
// *penilaianPergeseranTertunda menurut deklarasi struct paket
// yang sama) maupun struct pembungkus arbitrer (`Pembungkus{reg:
// {…}}`) — dan TIDAK boleh salah menghitung nilai map perProvider
// (`penilaianPergeseran`, bukan registry) sebagai registry.
// Dijalankan atas sumber sintetis kecil, bukan pohon nyata, supaya
// jalur penyelesaian tipe field teruji langsung.
func TestHitungLiteralElidedPembungkus(t *testing.T) {
	sumber := map[string]string{
		"a.go": "package upstream\n\ntype CredentialRepo struct {\n\tq int\n\ttertunda *penilaianPergeseranTertunda\n}\n\nvar _ = CredentialRepo{tertunda: {perProvider: nil, qKomit: nil}}\n",
		"b.go": "package upstream\n\ntype Pembungkus struct {\n\treg penilaianPergeseranTertunda\n}\n\nvar _ = Pembungkus{reg: {perProvider: nil, qKomit: nil}}\n",
		"c.go": "package upstream\n\ntype penilaianPergeseranTertunda struct {\n\tperProvider map[string]*penilaianPergeseran\n\tqKomit int\n}\n\nvar _ = penilaianPergeseranTertunda{perProvider: map[string]*penilaianPergeseran{\"k\": {sebelum: \"a\", dalamTx: \"b\"}}}\n",
	}
	elided := hitungLiteralElided(sumber)
	if n := elided["a.go"]["penilaianPergeseranTertunda"]; n != 1 {
		t.Errorf("a.go (nilai field tertunda repo): elided registry = %d, mau 1: %v", n, elided)
	}
	if n := elided["b.go"]["penilaianPergeseranTertunda"]; n != 1 {
		t.Errorf("b.go (struct pembungkus arbitrer): elided registry = %d, mau 1: %v", n, elided)
	}
	if n := elided["c.go"]["penilaianPergeseranTertunda"]; n != 0 {
		t.Errorf("c.go (nilai map perProvider): elided registry = %d, mau 0 (penilaianPergeseran bukan registry): %v", n, elided)
	}
	// Kontrol silang: tidak ada AssignStmt di ketiganya, jadi
	// hitungan penugasan field wajib kosong.
	if got := hitungPenugasanFieldRegistry(sumber); len(got) != 0 {
		t.Errorf("penugasan field atas sumber sintetis = %v, mau kosong", got)
	}
}

// ---------------------------------------------------------------------------
// Probe pengunci Fase 29 (B-639, B-640)
// ---------------------------------------------------------------------------

// TestProbePenjagaB639StrukturAnonimLangsung — B-639 bentuk (1):
// literal struct ANONIM `struct{ reg penilaianPergeseranTertunda }{
// reg: {perProvider: …, qKomit: nil} }` wajib tertangkap gigi
// literal-elided (3b). GAGAL di base: hitungLiteralElided
// menyelesaikan tipe nilai field hanya lewat tabelFieldStruktur
// yang dikunci pada NAMA tipe; nama tipe literal anonim adalah
// "", sehingga KeyValueExpr di dalamnya tidak pernah menyelesaikan
// tipe field.
func TestProbePenjagaB639StrukturAnonimLangsung(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"var _ = struct{ reg penilaianPergeseranTertunda }{ reg: {perProvider: map[string]*penilaianPergeseran{}, qKomit: nil} }")
	pelanggaran := periksaGerbang(sumber)
	if !strings.Contains(gabungPelanggaran(pelanggaran), "credentials.go|literal-elided terhitung 1, terdaftar 0") {
		t.Errorf("probe B-639(1): literal elided di dalam struct anonim langsung tidak tertangkap penjaga — pelanggaran: %v", pelanggaran)
	}
}

// TestProbePenjagaB639StrukturAnonimBersarang — B-639 bentuk (2):
// field struct ANONIM di dalam struct bernama — `type Luar struct
// { dalam struct{ reg penilaianPergeseranTertunda } }` +
// `Luar{dalam: {reg: {…}}}` — wajib tertangkap gigi
// literal-elided (3b). Suntikan terpisah dari bentuk (1): tiap
// bentuk diuji sendiri atas periksaGerbang. GAGAL di base: tipe
// field `dalam` adalah node StructType anonim (bukan nama tipe),
// sehingga literal elided di dalamnya tidak pernah menyelesaikan
// tipe field `reg`.
func TestProbePenjagaB639StrukturAnonimBersarang(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"type LuarB639 struct { dalam struct{ reg penilaianPergeseranTertunda } }\n\nvar _ = LuarB639{dalam: {reg: {perProvider: map[string]*penilaianPergeseran{}, qKomit: nil}}}")
	pelanggaran := periksaGerbang(sumber)
	if !strings.Contains(gabungPelanggaran(pelanggaran), "credentials.go|literal-elided terhitung 1, terdaftar 0") {
		t.Errorf("probe B-639(2): literal elided di dalam field struct anonim bersarang tidak tertangkap penjaga — pelanggaran: %v", pelanggaran)
	}
}

// TestProbePenjagaB639KontrolPembeda — B-639 kontrol pembeda:
// bentuk-bentuk yang SUDAH tertangkap sebelum perbaikan wajib
// TETAP tertangkap sesudahnya (anti-regresi perbaikan B-639).
// Tiap bentuk disuntik terpisah atas periksaGerbang: field
// irisan bernama, field peta bernama, struct bernama bersarang,
// irisan bersarang dua lapis, dan pembungkus bernama
// CredentialRepo{tertunda: {…}}.
func TestProbePenjagaB639KontrolPembeda(t *testing.T) {
	for _, tc := range []struct{ nama, suntikan string }{
		{
			"irisan-bernama",
			"var _ = []penilaianPergeseranTertunda{{perProvider: map[string]*penilaianPergeseran{}, qKomit: nil}}",
		},
		{
			"peta-bernama",
			"var _ = map[string]penilaianPergeseranTertunda{\"k\": {perProvider: map[string]*penilaianPergeseran{}, qKomit: nil}}",
		},
		{
			"struct-bernama-bersarang",
			"type DalamB639 struct { reg penilaianPergeseranTertunda }\n\ntype LuarB639Kontrol struct { dalam DalamB639 }\n\nvar _ = LuarB639Kontrol{dalam: {reg: {perProvider: map[string]*penilaianPergeseran{}, qKomit: nil}}}",
		},
		{
			"irisan-bersarang-dua-lapis",
			"var _ = [][]penilaianPergeseranTertunda{{{perProvider: map[string]*penilaianPergeseran{}, qKomit: nil}}}",
		},
		{
			"pembungkus-bernama-repo",
			"var _ = CredentialRepo{tertunda: {perProvider: map[string]*penilaianPergeseran{}, qKomit: nil}}",
		},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			sumber := salinanDenganSuntikan(t,
				"internal/database/repo/upstream/credentials.go",
				tc.suntikan)
			pelanggaran := periksaGerbang(sumber)
			if !strings.Contains(gabungPelanggaran(pelanggaran), "credentials.go|literal-elided terhitung 1, terdaftar 0") {
				t.Errorf("kontrol B-639 %q: bentuk yang sudah tertangkap sebelum perbaikan kini lolos — pelanggaran: %v", tc.nama, pelanggaran)
			}
		})
	}
}

// TestHitungLiteralElidedSapuanB639 — B-639 sapuan MEKANIS
// (unit walker): enumerasi SEMUA bentuk pembungkus struct yang
// dikenali hitungLiteralElided — bernama/anonim/irisan/peta/
// bersarang — atas sumber sintetis kecil. Baris bertanda "baru
// B-639" GAGAL di base (walker buta terhadap StructType anonim);
// baris lain LULUS di base dan mengunci tidak ada regresi.
// Tabel yang sama (sebelum vs sesudah) masuk badan PR.
func TestHitungLiteralElidedSapuanB639(t *testing.T) {
	const reg = "penilaianPergeseranTertunda"
	const repo = "CredentialRepo"
	const isiReg = "{perProvider: nil, qKomit: nil}"
	bungkus := func(bentuk string) string {
		return "package upstream\n\n" + bentuk + "\n"
	}
	for _, tc := range []struct {
		nama, bentuk    string
		mauReg, mauRepo int
	}{
		{"irisan-bernama", bungkus("var _ = []penilaianPergeseranTertunda{" + isiReg + "}"), 1, 0},
		{"peta-bernama", bungkus("var _ = map[string]penilaianPergeseranTertunda{\"k\": " + isiReg + "}"), 1, 0},
		{"field-bernama", bungkus("type Pembungkus struct {\n\treg penilaianPergeseranTertunda\n}\n\nvar _ = Pembungkus{reg: " + isiReg + "}"), 1, 0},
		{"field-bernama-penunjuk", bungkus("type CredentialRepo struct {\n\ttertunda *penilaianPergeseranTertunda\n}\n\nvar _ = CredentialRepo{tertunda: " + isiReg + "}"), 1, 0},
		{"field-repo-bernama", bungkus("type Pembungkus struct {\n\trepo CredentialRepo\n}\n\nvar _ = Pembungkus{repo: {q: nil, tertunda: nil}}"), 0, 1},
		{"bernama-bersarang", bungkus("type Dalam struct {\n\treg penilaianPergeseranTertunda\n}\n\ntype Luar struct {\n\tdalam Dalam\n}\n\nvar _ = Luar{dalam: {reg: " + isiReg + "}}"), 1, 0},
		{"irisan-bersarang-dua-lapis", bungkus("var _ = [][]penilaianPergeseranTertunda{{" + isiReg + "}}"), 1, 0},
		{"peta-irisan", bungkus("var _ = map[string][]penilaianPergeseranTertunda{\"k\": {" + isiReg + "}}"), 1, 0},
		{"field-irisan", bungkus("type Pembungkus struct {\n\tregs []penilaianPergeseranTertunda\n}\n\nvar _ = Pembungkus{regs: {" + isiReg + "}}"), 1, 0},
		{"field-peta", bungkus("type Pembungkus struct {\n\tm map[string]penilaianPergeseranTertunda\n}\n\nvar _ = Pembungkus{m: {\"k\": " + isiReg + "}}"), 1, 0},
		// Baru B-639: pembungkus struct ANONIM.
		{"anonim-langsung", bungkus("var _ = struct{ reg penilaianPergeseranTertunda }{ reg: " + isiReg + " }"), 1, 0},
		{"anonim-bersarang-bernama", bungkus("type Luar struct {\n\tdalam struct{ reg penilaianPergeseranTertunda }\n}\n\nvar _ = Luar{dalam: {reg: " + isiReg + "}}"), 1, 0},
		{"anonim-dalam-anonim", bungkus("var _ = struct{ dalam struct{ reg penilaianPergeseranTertunda } }{ dalam: {reg: " + isiReg + "} }"), 1, 0},
		{"anonim-dua-lapis", bungkus("type Luar struct {\n\ttengah struct{ dalam struct{ reg penilaianPergeseranTertunda } }\n}\n\nvar _ = Luar{tengah: {dalam: {reg: " + isiReg + "}}}"), 1, 0},
		{"irisan-struktur-anonim", bungkus("var _ = []struct{ reg penilaianPergeseranTertunda }{{reg: " + isiReg + "}}"), 1, 0},
		{"peta-struktur-anonim", bungkus("var _ = map[string]struct{ reg penilaianPergeseranTertunda }{\"k\": {reg: " + isiReg + "}}"), 1, 0},
		{"anonim-penunjuk", bungkus("var _ = &struct{ reg penilaianPergeseranTertunda }{ reg: " + isiReg + " }"), 1, 0},
		{"field-anonim-penunjuk", bungkus("type Luar struct {\n\tdalam *struct{ reg penilaianPergeseranTertunda }\n}\n\nvar _ = Luar{dalam: {reg: " + isiReg + "}}"), 1, 0},
		{"anonim-field-penunjuk-registry", bungkus("var _ = struct{ reg *penilaianPergeseranTertunda }{ reg: " + isiReg + " }"), 1, 0},
		{"anonim-repo", bungkus("var _ = struct{ repo CredentialRepo }{ repo: {q: nil, tertunda: nil} }"), 0, 1},
		// Negatif: bukan registry/repo — wajib nol.
		{"negatif-peta-perProvider", bungkus("type penilaianPergeseranTertunda struct {\n\tperProvider map[string]*penilaianPergeseran\n\tqKomit int\n}\n\nvar _ = penilaianPergeseranTertunda{perProvider: map[string]*penilaianPergeseran{\"k\": {sebelum: \"a\", dalamTx: \"b\"}}}"), 0, 0},
		{"negatif-anonim-bukan-registry", bungkus("var _ = struct{ x penilaianPergeseran }{ x: {sebelum: \"a\"} }"), 0, 0},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			elided := hitungLiteralElided(map[string]string{tc.nama + ".go": tc.bentuk})
			if n := elided[tc.nama+".go"][reg]; n != tc.mauReg {
				t.Errorf("sapuan B-639 %q: elided registry = %d, mau %d: %v", tc.nama, n, tc.mauReg, elided)
			}
			if n := elided[tc.nama+".go"][repo]; n != tc.mauRepo {
				t.Errorf("sapuan B-639 %q: elided repo = %d, mau %d: %v", tc.nama, n, tc.mauRepo, elided)
			}
		})
	}
}

// ---------------------------------------------------------------------------
// Probe pengunci Fase 30 (B-653)
// ---------------------------------------------------------------------------

// TestProbePenjagaB653TipeTerdefinisiIrisan — B-653 bentuk irisan:
// literal elided di dalam tipe irisan TERDEFINISI
// (`type DaftarB653 []penilaianPergeseranTertunda` lalu
// `DaftarB653{{…}}`) wajib tertangkap gigi literal-elided (3b).
// GAGAL di base: hitungLiteralElided menyelesaikan konteks elemen
// hanya dari node tipe HARFIAH; tipe komposit bernama adalah
// *ast.Ident yang konteks anaknya nil, sehingga elemen elided di
// dalamnya tak pernah menyelesaikan tipe. Bentuknya kompilabel +
// idiomatik dan terbukti fungsional mengeksekusi rantai senyap
// B-619 ke DB hidup (PB17-12).
func TestProbePenjagaB653TipeTerdefinisiIrisan(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"type DaftarB653 []penilaianPergeseranTertunda\n\nvar _ = DaftarB653{{perProvider: map[string]*penilaianPergeseran{}, qKomit: nil}}")
	pelanggaran := periksaGerbang(sumber)
	if !strings.Contains(gabungPelanggaran(pelanggaran), "credentials.go|literal-elided terhitung 1, terdaftar 0") {
		t.Errorf("probe B-653 (irisan terdefinisi): literal elided di dalam tipe irisan terdefinisi tidak tertangkap penjaga — pelanggaran: %v", pelanggaran)
	}
}

// TestProbePenjagaB653TipeTerdefinisiPeta — B-653 bentuk peta:
// `type PetaB653 map[string]penilaianPergeseranTertunda` lalu
// `PetaB653{"k": {…}}` — nilai peta elided wajib tertangkap.
func TestProbePenjagaB653TipeTerdefinisiPeta(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"type PetaB653 map[string]penilaianPergeseranTertunda\n\nvar _ = PetaB653{\"k\": {perProvider: map[string]*penilaianPergeseran{}, qKomit: nil}}")
	pelanggaran := periksaGerbang(sumber)
	if !strings.Contains(gabungPelanggaran(pelanggaran), "credentials.go|literal-elided terhitung 1, terdaftar 0") {
		t.Errorf("probe B-653 (peta terdefinisi): literal elided di dalam tipe peta terdefinisi tidak tertangkap penjaga — pelanggaran: %v", pelanggaran)
	}
}

// TestHitungLiteralElidedSapuanB653 — B-653 sapuan MEKANIS (unit
// walker): enumerasi bentuk tipe komposit TERDEFINISI atas sumber
// sintetis kecil. Semua baris "terdefinisi" GAGAL di base (walker
// buta terhadap *ast.Ident komposit bernama); baris negatif LULUS
// di base dan mengunci tidak ada hitungan berlebih sesudah
// perbaikan.
func TestHitungLiteralElidedSapuanB653(t *testing.T) {
	const reg = "penilaianPergeseranTertunda"
	const repo = "CredentialRepo"
	const isiReg = "{perProvider: nil, qKomit: nil}"
	const isiRepo = "{q: nil, tertunda: nil}"
	bungkus := func(bentuk string) string {
		return "package upstream\n\n" + bentuk + "\n"
	}
	for _, tc := range []struct {
		nama, bentuk    string
		mauReg, mauRepo int
	}{
		{"irisan-terdefinisi", bungkus("type Daftar []penilaianPergeseranTertunda\n\nvar _ = Daftar{" + isiReg + "}"), 1, 0},
		{"peta-terdefinisi", bungkus("type Peta map[string]penilaianPergeseranTertunda\n\nvar _ = Peta{\"k\": " + isiReg + "}"), 1, 0},
		{"larik-terdefinisi", bungkus("type Larik [2]penilaianPergeseranTertunda\n\nvar _ = Larik{" + isiReg + "}"), 1, 0},
		{"irisan-repo-terdefinisi", bungkus("type DaftarRepo []CredentialRepo\n\nvar _ = DaftarRepo{" + isiRepo + "}"), 0, 1},
		{"terdefinisi-bersarang", bungkus("type Dalam []penilaianPergeseranTertunda\n\ntype Luar []Dalam\n\nvar _ = Luar{{" + isiReg + "}}"), 1, 0},
		{"nilai-field-terdefinisi", bungkus("type Daftar []penilaianPergeseranTertunda\n\ntype Pemb struct {\n\tregs Daftar\n}\n\nvar _ = Pemb{regs: {" + isiReg + "}}"), 1, 0},
		{"field-langsung-terdefinisi", bungkus("type Daftar []penilaianPergeseranTertunda\n\ntype Pemb struct {\n\tregs Daftar\n}\n\nvar _ = Pemb{regs: Daftar{" + isiReg + "}}"), 1, 0},
		{"peta-irisan-terdefinisi", bungkus("type Daftar []penilaianPergeseranTertunda\n\ntype PetaDaftar map[string]Daftar\n\nvar _ = PetaDaftar{\"k\": {" + isiReg + "}}"), 1, 0},
		// Negatif: tipe terdefinisi atas tipe BUKAN registry/repo —
		// wajib nol.
		{"negatif-terdefinisi-lain", bungkus("type DaftarLain []penilaianPergeseran\n\nvar _ = DaftarLain{{sebelum: \"a\"}}"), 0, 0},
		{"negatif-terdefinisi-tak-dikenal", bungkus("type Daftar []SesuatuYangLain\n\nvar _ = Daftar{{x: 1}}"), 0, 0},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			elided := hitungLiteralElided(map[string]string{tc.nama + ".go": tc.bentuk})
			if n := elided[tc.nama+".go"][reg]; n != tc.mauReg {
				t.Errorf("sapuan B-653 %q: elided registry = %d, mau %d: %v", tc.nama, n, tc.mauReg, elided)
			}
			if n := elided[tc.nama+".go"][repo]; n != tc.mauRepo {
				t.Errorf("sapuan B-653 %q: elided repo = %d, mau %d: %v", tc.nama, n, tc.mauRepo, elided)
			}
		})
	}
}

// TestHitungLiteralElidedSapuanB660 — B-660 sapuan MEKANIS (unit
// walker): enumerasi bentuk GENERIK atas sumber sintetis kecil,
// meniru matriks W6 Putaran #18 persis. Semua baris generik
// GAGAL di base (selesaikan buta terhadap IndexExpr/
// IndexListExpr — konteks anak nil, nama dasar ""); baris
// negatif LULUS di base dan mengunci tidak ada hitungan berlebih
// sesudah perbaikan.
func TestHitungLiteralElidedSapuanB660(t *testing.T) {
	const reg = "penilaianPergeseranTertunda"
	const repo = "CredentialRepo"
	const isiReg = "{perProvider: nil, qKomit: nil}"
	const isiRepo = "{q: nil, tertunda: nil}"
	bungkus := func(bentuk string) string {
		return "package upstream\n\n" + bentuk + "\n"
	}
	for _, tc := range []struct {
		nama, bentuk    string
		mauReg, mauRepo int
	}{
		{"irisan-generik", bungkus("type Daftar[T any] []T\n\nvar _ = Daftar[penilaianPergeseranTertunda]{" + isiReg + "}"), 1, 0},
		{"peta-generik", bungkus("type Peta[K comparable, V any] map[K]V\n\nvar _ = Peta[string, penilaianPergeseranTertunda]{\"k\": " + isiReg + "}"), 1, 0},
		{"larik-generik", bungkus("type Larik[T any] [2]T\n\nvar _ = Larik[penilaianPergeseranTertunda]{" + isiReg + "}"), 1, 0},
		{"irisan-repo-generik", bungkus("type DaftarRepo[T any] []T\n\nvar _ = DaftarRepo[CredentialRepo]{" + isiRepo + "}"), 0, 1},
		{"terdefinisi-atas-instansiasi", bungkus("type Gen[T any] []T\n\ntype Konkret Gen[penilaianPergeseranTertunda]\n\nvar _ = Konkret{" + isiReg + "}"), 1, 0},
		{"alias-atas-instansiasi", bungkus("type Gen[T any] []T\n\ntype A = Gen[penilaianPergeseranTertunda]\n\nvar _ = A{" + isiReg + "}"), 1, 0},
		{"generik-bersarang", bungkus("type Gen[T any] []T\n\ntype GenGen[T any] Gen[T]\n\nvar _ = GenGen[penilaianPergeseranTertunda]{" + isiReg + "}"), 1, 0},
		{"struct-generik-field-elided", bungkus("type Pemb[T any] struct {\n\treg T\n}\n\nvar _ = Pemb[penilaianPergeseranTertunda]{reg: " + isiReg + "}"), 1, 0},
		{"instansiasi-elemen-irisan", bungkus("type Daftar[T any] []T\n\nvar _ = []Daftar[penilaianPergeseranTertunda]{{" + isiReg + "}}"), 1, 0},
		{"instansiasi-nilai-peta", bungkus("type Daftar[T any] []T\n\nvar _ = map[string]Daftar[penilaianPergeseranTertunda]{\"k\": {" + isiReg + "}}"), 1, 0},
		{"field-instansiasi-elided", bungkus("type Daftar[T any] []T\n\ntype Pemb struct {\n\tregs Daftar[penilaianPergeseranTertunda]\n}\n\nvar _ = Pemb{regs: {" + isiReg + "}}"), 1, 0},
		{"field-instansiasi-eksplisit", bungkus("type Daftar[T any] []T\n\ntype Pemb struct {\n\tregs Daftar[penilaianPergeseranTertunda]\n}\n\nvar _ = Pemb{regs: Daftar[penilaianPergeseranTertunda]{" + isiReg + "}}"), 1, 0},
		// Negatif: instansiasi atas tipe BUKAN registry/repo dan
		// dasar generik tak dikenal — wajib nol.
		{"negatif-generik-lain", bungkus("type Daftar[T any] []T\n\nvar _ = Daftar[penilaianPergeseran]{{sebelum: \"a\"}}"), 0, 0},
		{"negatif-generik-string", bungkus("type Daftar[T any] []T\n\nvar _ = Daftar[string]{\"a\"}"), 0, 0},
		{"negatif-dasar-tak-dikenal", bungkus("var _ = Asing[penilaianPergeseranTertunda]{" + isiReg + "}"), 0, 0},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			elided := hitungLiteralElided(map[string]string{tc.nama + ".go": tc.bentuk})
			if n := elided[tc.nama+".go"][reg]; n != tc.mauReg {
				t.Errorf("sapuan B-660 %q: elided registry = %d, mau %d: %v", tc.nama, n, tc.mauReg, elided)
			}
			if n := elided[tc.nama+".go"][repo]; n != tc.mauRepo {
				t.Errorf("sapuan B-660 %q: elided repo = %d, mau %d: %v", tc.nama, n, tc.mauRepo, elided)
			}
		})
	}
}

// TestProbePenjagaB660RegistryGenerik — B-660 tingkat gerbang:
// registry dibangun lewat tipe irisan generik di credentials.go
// (bentuk suntikan W6 persis) wajib tertangkap periksaGerbang.
func TestProbePenjagaB660RegistryGenerik(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"type daftarGenB660[T any] []T\n\nvar _ = daftarGenB660[penilaianPergeseranTertunda]{{perProvider: map[string]*penilaianPergeseran{}, qKomit: nil}}")
	pelanggaran := periksaGerbang(sumber)
	if !strings.Contains(gabungPelanggaran(pelanggaran), "credentials.go|literal-elided terhitung 1, terdaftar 0") {
		t.Errorf("probe B-660 (registry generik): literal elided di dalam instansiasi generik tidak tertangkap penjaga — pelanggaran: %v", pelanggaran)
	}
}

// TestProbePenjagaB660RepoGenerik — B-660 tingkat gerbang, mata
// repo: CredentialRepo dibangun lewat tipe irisan generik.
func TestProbePenjagaB660RepoGenerik(t *testing.T) {
	sumber := salinanDenganSuntikan(t,
		"internal/database/repo/upstream/credentials.go",
		"type daftarRepoGenB660[T any] []T\n\nvar _ = daftarRepoGenB660[CredentialRepo]{{q: nil, cipher: nil, tertunda: nil}}")
	pelanggaran := periksaGerbang(sumber)
	if !strings.Contains(gabungPelanggaran(pelanggaran), "CredentialRepo-elided terhitung 1, terdaftar 0") {
		t.Errorf("probe B-660 (repo generik): literal elided di dalam instansiasi generik tidak tertangkap penjaga — pelanggaran: %v", pelanggaran)
	}
}
