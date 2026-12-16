package cliconfig

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"reflect"
)

// lompatanSymlink adalah satu tautan dalam rantai symlink: jalur
// tautannya sendiri dan teks target mentah yang tertulis di
// dalamnya (persis seperti dikembalikan Readlink, bisa relatif).
type lompatanSymlink struct {
	jalur  string
	target string
}

// selesaikanRantaiSymlink mengikuti rantai symlink dari jalur
// secara leksikal — tautan demi tautan, target relatif diartikan
// terhadap direktori tautannya — sampai komponen terakhir bukan
// symlink, dan mengembalikan daftar lompatannya beserta jalur
// target akhir. Dipakai untuk rantai yang TIDAK bisa diselesaikan
// EvalSymlinks karena putus di suatu lompatan (B-368): penyelesaian
// satu lompatan B-311 berhenti di tautan perantara, dan rename
// mendarat di atasnya menghancurkannya. Batas 40 lompatan meniru
// batas kernel; rantai yang melampauinya berhenti di titik itu.
//
// Nilai kembalian ketiga, tuntas, membedakan "berhenti karena
// memang selesai" dari "berhenti karena batas" (B-393): tanpa
// pembeda ini rantai SIKLUS (a→b→a) tampak persis seperti rantai
// sah yang panjang — penyelesaian berhenti di sebuah symlink yang
// masih hidup, dan pemanggil yang memercayainya menulis menembus
// atau menimpa tautan pengguna sambil melaporkan sukses. tuntas
// false berarti jalur akhir MASIH symlink: rantai tidak selesai,
// dan pemanggil wajib menolak bertindak atasnya.
func selesaikanRantaiSymlink(jalur string) ([]lompatanSymlink, string, bool) {
	var rantai []lompatanSymlink
	kini := jalur
	for len(rantai) < 40 {
		fi, err := os.Lstat(kini)
		if err != nil || fi.Mode()&os.ModeSymlink == 0 {
			return rantai, kini, true
		}
		mentah, err := os.Readlink(kini)
		if err != nil {
			return rantai, kini, true
		}
		rantai = append(rantai, lompatanSymlink{jalur: kini, target: mentah})
		berikut := mentah
		if !filepath.IsAbs(berikut) {
			berikut = filepath.Join(filepath.Dir(kini), berikut)
		}
		kini = filepath.Clean(berikut)
	}
	// Batas tercapai: tuntas hanya bila titik berhenti bukan lagi
	// symlink (rantai sah tepat 40 lompatan) — titik yang tidak
	// ada (ujung putus) juga tuntas, karena memang itulah target
	// leksikalnya (kasus B-368).
	fi, err := os.Lstat(kini)
	tuntas := err != nil || fi.Mode()&os.ModeSymlink == 0
	return rantai, kini, tuntas
}

// tulisAtomik menulis berkas secara atomik: tulis ke berkas sementara di
// direktori yang sama, sesuaikan izin, lalu rename (audit F5). Penulisan
// langsung (os.WriteFile) bisa meninggalkan berkas setengah jadi bila
// proses terputus di tengah — dan berkas-berkas ini (~/.bashrc,
// settings.json milik tool CLI, key.env berisi API key) dibaca proses
// lain apa adanya.
func tulisAtomik(path string, data []byte, perm os.FileMode) error {
	// B-279: selesaikan symlink pada jalur tujuan lebih dulu, meniru
	// jalur hook rc (pasangHook) yang sudah symlink-aware sejak
	// V-LN-33. Rename apa adanya menimpa symlink dotfiles (GNU Stow/
	// chezmoi) dengan berkas reguler: tautan putus senyap dan berkas
	// target di repo dotfiles tidak pernah terbarui. Dengan menulis
	// ke target hasil EvalSymlinks, tautan dipertahankan dan berkas
	// sementara lahir di direktori target yang sama (rename tetap
	// satu filesystem).
	if resolved, err := filepath.EvalSymlinks(path); err == nil && resolved != path {
		path = resolved
	} else if fi, lerr := os.Lstat(path); lerr == nil && fi.Mode()&os.ModeSymlink != 0 {
		// B-311+B-368: symlink yang tidak terselesaikan EvalSymlinks
		// (putus di suatu lompatan) diselesaikan RANTAINYA secara
		// leksikal sampai target akhir — penyelesaian satu lompatan
		// lama berhenti di tautan perantara bila rantai punya dua
		// lompatan atau lebih, dan rename mendarat di atas tautan
		// perantara itu menghancurkannya menjadi berkas reguler.
		// Direktori induk target akhir dibuat, lalu tulisan mendarat
		// di sana; seluruh rantai tautan dipertahankan.
		rantai, akhir, tuntas := selesaikanRantaiSymlink(path)
		if len(rantai) == 0 {
			return fmt.Errorf("symlink %s tidak bisa diselesaikan", path)
		}
		// B-393: rantai yang tidak tuntas (siklus, atau lebih
		// panjang dari batas) TIDAK boleh ditulis menembusnya:
		// "akhir" masih sebuah symlink, dan rename ke sana
		// menghancurkan tautan pengguna sambil mengembalikan
		// sukses. Gagal eksplisit, tidak menulis apa pun.
		if !tuntas {
			return fmt.Errorf("rantai symlink %s tidak tuntas sesudah %d lompatan (kemungkinan siklus); menolak menulis", path, len(rantai))
		}
		if merr := os.MkdirAll(filepath.Dir(akhir), 0755); merr != nil {
			return merr
		}
		path = akhir
	}
	// B-484: tujuan yang SUDAH ADA dan bukan berkas reguler (FIFO,
	// socket, perangkat) ditolak bernama sebelum rename: rename
	// akan MENIMPA penghuni khususnya secara senyap dan Configure
	// melaporkan sukses atas konfigurasi yang tidak pernah bisa
	// dibaca tool dari FIFO/socket itu.
	if fi, lerr := os.Lstat(path); lerr == nil && !fi.Mode().IsRegular() {
		// B-1592: keadaan berkas milik pengguna yang bisa ia perbaiki
		// dari pesannya — kelas validasi (B-1547), bukan 500 generik.
		return &ValidationError{Message: fmt.Sprintf("%s bukan berkas reguler (mode %s); menolak menimpa berkas khusus", path, fi.Mode().Type())}
	}
	// B-633: tulis yang isinya sudah sama persis dilewati — Configure
	// identik sebelumnya menulis ulang SETIAP berkas (rename berkas
	// sementara) walau isinya byte-identik, jadi mtime 3/3 berkas
	// bergerak tanpa perubahan semantik. Perbandingan byte di titik
	// tulis ini adalah gerbang keadaan-disknya: berkas yang drift
	// (isi berbeda) tetap ditulis (perbaikan drift dipertahankan),
	// yang sudah sama tidak disentuh sama sekali. Bila isi sama
	// tetapi izin berbeda, izin diselaraskan tanpa menulis isi
	// (mtime isi utuh).
	if lama, err := os.ReadFile(path); err == nil && bytes.Equal(lama, data) {
		if fi, serr := os.Stat(path); serr == nil && fi.Mode().Perm() == perm {
			return nil
		} else if serr == nil {
			return os.Chmod(path, perm)
		}
		return nil
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".routex-tulis-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Chmod(perm); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmpName, path)
}

// muatKonfigJSON memuat berkas konfigurasi JSON berbentuk objek milik
// sebuah tool untuk digabungkan dengan setelan Route-X (B-217).
//
// Pembedaan yang dijaga fungsi ini adalah antara "belum ada berkas" dan
// "berkas ada tetapi tidak bisa kami baca":
//   - Berkas tidak ada → peta kosong tanpa error: memulai dari nol
//     memang sah.
//   - Berkas ada tetapi gagal dibaca atau tidak terurai → error. Versi
//     lama menelan kegagalan unmarshal (_ = json.Unmarshal) lalu menimpa
//     seluruh berkas dengan data Route-X saja, sehingga setelan pengguna
//     yang tidak terurai oleh pengurai ketat kami musnah pada Configure
//     pertama. Kegagalannya kini jujur: Configure dibatalkan dan berkas
//     tidak disentuh sama sekali.
//   - toleranJSONC menyalakan penguraian toleran JSONC (komentar + koma
//     menggantung) untuk tool yang format resminya memang JSONC
//     (OpenCode): berkas yang sah menurut tool-nya tidak boleh gagal
//     terurai di sini.
//
// bacaTeksKonfig membaca berkas konfigurasi yang MUNGKIN belum
// ada: belum ada → ("", nil). Berkas yang ADA tetapi bukan berkas
// reguler (FIFO/socket/perangkat) adalah galat bernama (B-484):
// os.ReadFile pada FIFO menggantung tanpa batas menunggu penulis,
// jadi keberadaannya tidak pernah boleh mencapai ReadFile. Galat
// baca lain juga dikembalikan — menelan galat baca lalu menimpa
// berkas dari nol adalah kelas B-217.
func bacaTeksKonfig(path string) (string, error) {
	fi, err := os.Stat(path)
	if errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", fmt.Errorf("memeriksa %s: %w", path, err)
	}
	if !fi.Mode().IsRegular() {
		// B-1592: kelas validasi (B-1547) — lihat tulisAtomik.
		return "", &ValidationError{Message: fmt.Sprintf("%s bukan berkas reguler (mode %s); Configure tidak membaca berkas khusus", path, fi.Mode().Type())}
	}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", fmt.Errorf("membaca %s: %w", path, err)
	}
	return string(data), nil
}

// errBerkasKhusus menandai penolakan membaca berkas yang ada tetapi
// bukan berkas reguler (B-494). Pemanggil membedakannya dari galat
// baca biasa: sebagian situs menelan galat baca biasa (berkas belum
// ada memang dilewati), tetapi berkas khusus yang ADA tidak boleh
// pernah dibaca senyap — membacanya menggantung (FIFO) dan
// melewatinya senyap mengklaim langkah yang tidak terjadi.
var errBerkasKhusus = errors.New("berkas khusus tidak dibaca")

// bacaReguler membaca berkas dengan penjaga yang sama seperti
// bacaTeksKonfig (B-484): Stat lebih dulu; berkas yang ada tetapi
// bukan reguler ditolak dengan errBerkasKhusus TANPA mencapai
// os.ReadFile — ReadFile pada FIFO menggantung tanpa batas menunggu
// penulis. Galat lain (termasuk belum ada) diteruskan apa adanya
// supaya semantik tiap pemanggil tidak berubah.
func bacaReguler(path string) ([]byte, error) {
	if fi, err := os.Stat(path); err == nil && !fi.Mode().IsRegular() {
		return nil, fmt.Errorf("%s bukan berkas reguler (mode %s): %w", path, fi.Mode().Type(), errBerkasKhusus)
	}
	return os.ReadFile(path)
}

func muatKonfigJSON(path string, toleranJSONC bool) (map[string]any, error) {
	// B-484: penjaga berkas khusus lebih dulu — ReadFile pada
	// FIFO menggantung; muatKonfigJSON adalah pintu baca keempat
	// tool JSON.
	if fi, serr := os.Stat(path); serr == nil && !fi.Mode().IsRegular() {
		// B-1592: kelas validasi (B-1547) — lihat tulisAtomik.
		return nil, &ValidationError{Message: fmt.Sprintf("%s bukan berkas reguler (mode %s); Configure tidak membaca berkas khusus", path, fi.Mode().Type())}
	}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return make(map[string]any), nil
	}
	if err != nil {
		return nil, fmt.Errorf("membaca %s: %w", path, err)
	}
	// KEPUTUSAN SADAR (B-380): BOM UTF-8 di awal berkas dibuang,
	// disamakan dengan jalur TOML (B-310), YAML (B-344), dan .env
	// (B-374). BOM adalah artefak penyunting, bukan isi — encoding/
	// json menolaknya ("invalid character 'ï'"), sehingga berkas
	// JSON yang sah dari penyunting Windows menggagalkan Configure
	// keempat tool pemakai fungsi ini sementara berkas TOML/YAML
	// yang sama-sama ber-BOM diterima. Perbedaan per format itu
	// tidak punya alasan produk, jadi diseragamkan. Yang tetap
	// ditolak adalah berkas yang memang tidak terurai sesudah BOM
	// dibuang (perlindungan B-217 di bawah tidak berubah).
	data = bytes.TrimPrefix(data, []byte("\ufeff"))
	if toleranJSONC {
		data = uraiJSONCToleran(data)
	}
	cfg, err := uraiPetaJSON(data)
	if err != nil {
		return nil, &ValidationError{Message: fmt.Sprintf("berkas konfigurasi %s tidak bisa diurai (%v); Configure dibatalkan agar setelan di dalamnya tidak tertimpa — perbaiki atau pindahkan berkas itu, lalu coba lagi", path, err)}
	}
	return cfg, nil
}

// uraiPetaJSON mengurai dokumen JSON berbentuk objek dengan
// UseNumber (B-478): angka dipertahankan sebagai teks mentahnya
// (json.Number), BUKAN float64. Unmarshal baku mengubah
// 9007199254740993 menjadi 9007199254740992 secara senyap, dan
// penulisan ulang hasil gabungan lalu MENETAPKAN kerusakan itu ke
// berkas pengguna (id numerik besar, batas presisi) sementara
// Configure melaporkan sukses. Dengan Number, angka yang tidak
// dikelola Route-X berjalan pulang-pergi apa adanya. Muatan
// sesudah dokumen pertama ditolak, setara Unmarshal.
func uraiPetaJSON(data []byte) (map[string]any, error) {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	cfg := make(map[string]any)
	if err := dec.Decode(&cfg); err != nil {
		return nil, err
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		if err == nil {
			err = fmt.Errorf("muatan tambahan sesudah dokumen JSON")
		}
		return nil, err
	}
	if cfg == nil {
		cfg = make(map[string]any)
	}
	return cfg, nil
}

// verifikasiHasilJSON adalah gerbang hasil akhir jalur JSON
// (B-478), setara verifikasiHasilTOML/verifikasiHasilHermes:
// konten yang akan ditulis diurai ulang dengan UseNumber dan wajib
// SAMA persis secara semantik dengan peta hasil mutasi yang
// diniatkan. Perbedaan apa pun — angka besar yang bergeser, kunci
// yang hilang/berubah di perjalanan marshal — menggagalkan
// Configure secara jujur sebelum berkas ditulis.
func verifikasiHasilJSON(konten []byte, harapan map[string]any) error {
	terbaca, err := uraiPetaJSON(konten)
	if err != nil {
		return fmt.Errorf("hasil sunting JSON tidak terurai: %w", err)
	}
	if !reflect.DeepEqual(terbaca, harapan) {
		return fmt.Errorf("hasil sunting JSON tidak sama dengan konfigurasi yang diniatkan (kemungkinan angka presisi atau kunci berubah di perjalanan)")
	}
	return nil
}

// uraiJSONCToleran mengubah JSONC menjadi JSON ketat yang bisa diterima
// encoding/json: komentar // dan /* */ DI LUAR string dibuang, begitu
// pula koma yang menggantung persis sebelum } atau ]. Isi string —
// termasuk "//" di dalam URL seperti "https://..." — tidak disentuh:
// mesin keadaannya melacak apakah ia sedang di dalam string dan apakah
// karakter sebelumnya backslash.
func uraiJSONCToleran(data []byte) []byte {
	var bersih []byte
	dalamString := false
	lolos := false // karakter sebelumnya backslash, di dalam string
	for i := 0; i < len(data); i++ {
		c := data[i]
		if dalamString {
			bersih = append(bersih, c)
			switch {
			case lolos:
				lolos = false
			case c == '\\':
				lolos = true
			case c == '"':
				dalamString = false
			}
			continue
		}
		switch {
		case c == '"':
			dalamString = true
			bersih = append(bersih, c)
		case c == '/' && i+1 < len(data) && data[i+1] == '/':
			// Komentar baris: lewati sampai newline ATAU carriage
			// return (B-672: pada berkas CR-murni komentar //
			// berakhir di CR juga; tanpa ini komentar menelan
			// sisa berkas dan penguraian gagal total). Pemisahnya
			// sendiri dipertahankan sebagai pemisah token.
			for i < len(data) && data[i] != '\n' && data[i] != '\r' {
				i++
			}
			i-- // kompensasi increment loop: berhenti tepat sebelum pemisah
		case c == '/' && i+1 < len(data) && data[i+1] == '*':
			// Komentar blok: lewati sampai */.
			i += 2
			for i+1 < len(data) && !(data[i] == '*' && data[i+1] == '/') {
				i++
			}
			i++ // berhenti di '/' penutup; increment loop melewatinya
		default:
			bersih = append(bersih, c)
		}
	}
	// Koma menggantung: koma yang hanya diikuti whitespace sebelum } atau ].
	var hasil []byte
	dalamString = false
	lolos = false
	for i := 0; i < len(bersih); i++ {
		c := bersih[i]
		if dalamString {
			hasil = append(hasil, c)
			switch {
			case lolos:
				lolos = false
			case c == '\\':
				lolos = true
			case c == '"':
				dalamString = false
			}
			continue
		}
		if c == '"' {
			dalamString = true
			hasil = append(hasil, c)
			continue
		}
		if c == ',' {
			j := i + 1
			for j < len(bersih) && (bersih[j] == ' ' || bersih[j] == '\t' || bersih[j] == '\n' || bersih[j] == '\r') {
				j++
			}
			if j < len(bersih) && (bersih[j] == '}' || bersih[j] == ']') {
				continue // buang koma ini
			}
		}
		hasil = append(hasil, c)
	}
	return hasil
}

// cariConfigPath mengembalikan path absolut berkas konfigurasi
// pertama milik tool yang ada di disk, atau string kosong bila
// tidak ada. Dipakai bersama oleh Scan dan Configure (B-160):
// Configure dulu tidak pernah mengisi ConfigPath, sehingga respons
// Configure selalu melaporkan config_file kosong walau berkasnya
// baru saja ditulis — sementara Scan untuk keadaan yang sama
// melaporkannya dengan benar.
func cariConfigPath(tool ToolDef, homeDir string) string {
	for _, relConfig := range tool.ConfigPaths {
		fullPath := filepath.Join(homeDir, relConfig)
		if _, err := os.Stat(fullPath); err == nil {
			return fullPath
		}
	}
	return ""
}

// --- Jepretan & pemulihan Configure (B-218) ---

// jepretanBerkas adalah potret satu berkas sebelum Configure menulis
// ulang: isi + izin semula, penanda tidak-ada, atau penanda
// takTersentuh untuk berkas yang ada tetapi tidak terbaca sebagai
// berkas biasa (direktori, galat baca) — keadaan yang tidak diketahui
// tidak ditebak saat pemulihan.
type jepretanBerkas struct {
	jalur        string
	isi          []byte
	ada          bool
	izin         os.FileMode
	takTersentuh bool
	// Keadaan symlink (B-333), terisi bila jalur adalah tautan saat
	// dijepret: teks target mentahnya, jalur target terselesaikan
	// secara leksikal, dan potret targetnya sendiri.
	tautan              bool
	targetTautan        string
	targetTerselesaikan string
	targetAda           bool
	targetIsi           []byte
	targetIzin          os.FileMode
	targetTakTersentuh  bool
	// rantai (B-368): SELURUH lompatan rantai symlink dari jalur ke
	// target akhir, bukan hanya lompatan pertama — pemulihan wajib
	// bisa membangun kembali setiap tautan perantara, bukan hanya
	// yang di titik masuk.
	rantai []lompatanSymlink
	// dirCiptaan (B-394): leluhur direktori berkas (atau target
	// tautannya) yang BELUM ada saat dijepret, terdalam → terluar.
	// B-381 hanya mencatatnya di cabang symlink; cabang polos —
	// jalur umum — tidak mencatat apa pun, jadi direktori yang
	// diciptakan Configure lewat MkdirAll di jalur-jalur tool
	// bertahan sesudah rollback. Pemulihan menghapus tiap entri
	// dengan os.Remove (hanya berhasil bila kosong — isi asing
	// mempertahankannya).
	dirCiptaan []string
}

// dirBelumAda mengembalikan leluhur direktori jalur yang belum
// ada, terdalam → terluar, berhenti di leluhur pertama yang ada.
func dirBelumAda(jalur string) []string {
	var out []string
	d := filepath.Dir(jalur)
	for {
		if _, err := os.Lstat(d); err == nil {
			return out
		}
		out = append(out, d)
		induk := filepath.Dir(d)
		if induk == d {
			return out
		}
		d = induk
	}
}

func jepretBerkasConfigure(jalur string) jepretanBerkas {
	// B-333: jalur dinilai dengan Lstat lebih dulu. os.Stat mengikuti
	// tautan, jadi symlink PUTUS terbaca "tidak ada" — padahal
	// Configure menulis menembus tautan itu (B-311 menciptakan
	// targetnya), dan rollback untuk "tidak ada" akan menghapus
	// TAUTAN pengguna, bukan berkas ciptaan Configure.
	lfi, lerr := os.Lstat(jalur)
	if lerr != nil {
		// B-394: berkas belum ada — catat leluhur direktorinya
		// yang juga belum ada, supaya pemulihan bisa membongkar
		// direktori ciptaan Configure di cabang polos juga.
		return jepretanBerkas{jalur: jalur, dirCiptaan: dirBelumAda(jalur)}
	}
	if lfi.Mode()&os.ModeSymlink != 0 {
		j := jepretanBerkas{jalur: jalur, ada: true, tautan: true}
		// B-368: jepret SELURUH rantai, bukan satu lompatan —
		// penyelesaian satu lompatan lama membuat target
		// "terselesaikan" berhenti di tautan perantara, sehingga
		// potret target dan pemulihannya menilai berkas yang salah.
		rantai, akhir, tuntas := selesaikanRantaiSymlink(jalur)
		if len(rantai) == 0 {
			j.takTersentuh = true
			return j
		}
		// B-393: rantai yang tidak tuntas (siklus) tidak bisa
		// dinilai keadaannya — os.Stat pada targetnya menjawab
		// ELOOP dan terbaca "target tidak ada", yang di pemulihan
		// berarti MENGHAPUS jalur itu (tautan pengguna sendiri).
		// Tandai tak tersentuh: Configure akan gagal eksplisit di
		// tulisAtomik, dan rollback tidak menyentuh berkas ini.
		if !tuntas {
			j.takTersentuh = true
			return j
		}
		j.dirCiptaan = dirBelumAda(akhir)
		j.rantai = rantai
		j.targetTautan = rantai[0].target
		j.targetTerselesaikan = akhir
		tfi, err := os.Stat(j.targetTerselesaikan)
		if err != nil {
			return j // tautan putus: target belum ada
		}
		// B-484: target non-reguler (direktori, FIFO, socket)
		// tidak pernah DIBACA: os.ReadFile pada FIFO menggantung
		// tanpa batas menunggu penulis. Tandai tak tersentuh —
		// tulisAtomik menolaknya bernama di jalur tulis.
		if !tfi.Mode().IsRegular() {
			j.targetTakTersentuh = true
			return j
		}
		isi, err := os.ReadFile(j.targetTerselesaikan)
		if err != nil {
			j.targetTakTersentuh = true
			return j
		}
		j.targetAda = true
		j.targetIsi = isi
		j.targetIzin = tfi.Mode().Perm()
		return j
	}
	j := jepretanBerkas{jalur: jalur, ada: true, izin: lfi.Mode().Perm()}
	// B-484: direktori dan berkas khusus (FIFO/socket/perangkat)
	// tidak dibaca — ReadFile pada FIFO menggantung tanpa batas.
	// Keduanya ditandai tak tersentuh; penolakan bernama terjadi
	// di tulisAtomik saat Configure benar-benar menulis.
	if !lfi.Mode().IsRegular() {
		j.takTersentuh = true
		return j
	}
	isi, err := os.ReadFile(jalur)
	if err != nil {
		j.takTersentuh = true
		return j
	}
	j.isi = isi
	return j
}

// pulihkan mengembalikan berkas ke keadaan jepretan: semula tidak
// ada → ciptaan Configure dihapus; semula ada → ditulis ulang atomik
// dengan isi dan izin semula. Untuk jalur yang semula SYMLINK
// (B-333), yang dipulihkan adalah tautannya sendiri (dibuat ulang
// bila hilang/terganti) plus keadaan targetnya: target yang semula
// ada ditulis ulang isinya; target yang semula tidak ada — berkas
// yang diciptakan Configure menembus tautan — dihapus di jalurnya
// yang terselesaikan, BUKAN di jalur tautan. Galat pemulihan
// diabaikan per berkas (best effort): galat utama Configure sudah
// dikembalikan ke pemanggil, dan satu berkas yang gagal pulih tidak
// boleh menghentikan pemulihan berkas lain.
func (j jepretanBerkas) pulihkan() {
	if j.takTersentuh {
		return
	}
	if j.tautan {
		// B-368: pulihkan SETIAP lompatan rantai yang penghuninya
		// berubah dari jepretan (hilang, atau terganti berkas
		// reguler) — versi satu-lompatan hanya menjaga tautan titik
		// masuk dan membiarkan tautan perantara yang hancur tetap
		// hancur. Penghuni direktori sungguhan tidak pernah
		// disentuh.
		for _, l := range j.rantai {
			mentah, err := os.Readlink(l.jalur)
			if err == nil && mentah == l.target {
				continue
			}
			if fi, lerr := os.Lstat(l.jalur); lerr == nil && fi.IsDir() {
				continue
			}
			_ = os.Remove(l.jalur)
			_ = os.Symlink(l.target, l.jalur)
		}
		if j.targetTakTersentuh {
			return
		}
		if !j.targetAda {
			_ = os.Remove(j.targetTerselesaikan)
			// B-381+B-394: direktori leluhur yang lahir karena
			// Configure (MkdirAll di tulisAtomik untuk target
			// tautan putus) dihapus lagi — seluruh rantai leluhur
			// yang belum ada saat dijepret, bukan hanya induk
			// langsung. os.Remove hanya berhasil bila direktori
			// itu kosong, jadi isi asing apa pun mempertahankannya.
			for _, d := range j.dirCiptaan {
				_ = os.Remove(d)
			}
			return
		}
		_ = tulisAtomik(j.targetTerselesaikan, j.targetIsi, j.targetIzin)
		return
	}
	if !j.ada {
		_ = os.Remove(j.jalur)
		// B-394: bongkar juga direktori leluhur ciptaan Configure
		// di cabang polos (MkdirAll di jalur-jalur tool) — B-381
		// hanya melakukannya di cabang symlink, jadi jalur umum
		// meninggalkan direktori kosong asing sesudah rollback.
		for _, d := range j.dirCiptaan {
			_ = os.Remove(d)
		}
		return
	}
	_ = tulisAtomik(j.jalur, j.isi, j.izin)
}

// jalurBerkasConfigure menyusun SEMUA jalur berkas yang mungkin
// ditulis satu panggilan Configure untuk tool tertentu: key.env,
// cli-env.sh, target hook shell, dan berkas tool dari
// applyToolSpecificConfig.
//
// Target hook dinilai lewat penyelesaian symlink karena pasangHook
// menulis ke berkas hasil EvalSymlinks. /etc/profile.d/routex.sh
// SENGAJA dikecualikan: berkas sistem bersama itu ditulis best-effort,
// isinya deterministik mengikuti key.env, dan menghapus/menimpanya
// saat rollback justru bisa merusak salinan milik shell lain.
//
// WAJIB sinkron dengan penulisnya: jalur tool di sini harus sama
// dengan yang ditulis applyToolSpecificConfig (dan hermes menulis dua
// berkas berurutan — keduanya terdaftar). Menambah case penulisan baru
// di sana tanpa memperbarui peta ini mengembalikan lubang B-218 untuk
// tool itu. copilot (murni env) dan cline (menjalankan CLI resmi yang
// menulis ke tokonya sendiri) tidak menulis berkas dari jalur tool,
// jadi tidak mempunyai entri. Khusus cline, efek store-nya pada
// kegagalan Put ditangani kompensasi B-278 di Configure (auth ulang
// dengan konfigurasi lama), bukan oleh jepretan ini.
func jalurBerkasConfigure(homeDir, toolID string) []string {
	if homeDir == "" {
		return nil
	}
	jalur := []string{
		filepath.Join(homeDir, ".routex", "key.env"),
		filepath.Join(homeDir, ".routex", "cli-env.sh"),
	}
	for _, rc := range []string{".bashrc", ".zshrc"} {
		rcPath := filepath.Join(homeDir, rc)
		if resolved, err := filepath.EvalSymlinks(rcPath); err == nil {
			rcPath = resolved
		}
		jalur = append(jalur, rcPath)
	}
	switch toolID {
	case "claude":
		jalur = append(jalur, filepath.Join(homeDir, ".claude", "settings.json"))
	case "aider":
		jalur = append(jalur, filepath.Join(homeDir, ".aider.conf.yml"))
	case "goose":
		jalur = append(jalur, filepath.Join(homeDir, ".config", "goose", "config.yaml"))
	case "opencode":
		jalur = append(jalur, filepath.Join(homeDir, ".config", "opencode", "opencode.json"))
	case "codex":
		jalur = append(jalur, filepath.Join(homeDir, ".codex", "config.toml"))
	case "grok-build":
		jalur = append(jalur, filepath.Join(homeDir, ".grok", "config.toml"))
	case "qwen":
		jalur = append(jalur, filepath.Join(homeDir, ".qwen", "settings.json"))
	case "crush":
		jalur = append(jalur, filepath.Join(homeDir, ".config", "crush", "crush.json"))
	case "hermes":
		jalur = append(jalur,
			filepath.Join(homeDir, ".hermes", "config.yaml"),
			filepath.Join(homeDir, ".hermes", ".env"))
	}
	return jalur
}

func jepretSemuaBerkasConfigure(homeDir, toolID string) []jepretanBerkas {
	jalur := jalurBerkasConfigure(homeDir, toolID)
	jepretan := make([]jepretanBerkas, 0, len(jalur))
	for _, p := range jalur {
		jepretan = append(jepretan, jepretBerkasConfigure(p))
	}
	return jepretan
}

// permBerkasAtau mengembalikan izin berkas yang sudah ada (supaya
// penulisan ulang tidak melonggarkan/mengetatkan izin pilihan
// pengguna), atau izin bawaan bila berkas belum ada.
func permBerkasAtau(path string, bawaan os.FileMode) os.FileMode {
	if fi, err := os.Stat(path); err == nil {
		return fi.Mode().Perm()
	}
	return bawaan
}
