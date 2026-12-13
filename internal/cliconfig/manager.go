package cliconfig

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
	"github.com/NexGen-X/Route-X/internal/safego"
	"github.com/NexGen-X/Route-X/internal/security"
	toml "github.com/pelletier/go-toml/v2"
	yaml "go.yaml.in/yaml/v3"
)

// SettingsStore adalah antarmuka minimum untuk membaca dan menyimpan preferensi setelan CLI.
type SettingsStore interface {
	Get(ctx context.Context, key string) (identity.Setting, error)
	Put(ctx context.Context, s identity.SettingWrite) (identity.Setting, error)
	All(ctx context.Context) ([]identity.Setting, error)
}

// penghapusSetelan adalah kemampuan OPSIONAL store untuk menghapus
// setelan (repo identity.Settings memenuhinya). Pembersihan preferensi
// tool yang dicabut dari registri memakainya bila tersedia; store
// tanpa kemampuan ini cukup mengabaikan id tak dikenal saat memuat.
type penghapusSetelan interface {
	Delete(ctx context.Context, key string) error
}

// Manager mengelola pemindaian perkakas CLI dan penerapan konfigurasi multi-mode.
type Manager struct {
	settings SettingsStore
	cipher   *security.Cipher
	logger   *slog.Logger
	mu       sync.RWMutex

	// cacheVersi menahan hasil detectVersion per path biner (audit3
	// V-LN-37): Scan mengeksekusi `--version` SETIAP biner pada SETIAP
	// panggilan, jadi membuka halaman CLI berarti belasan proses anak. Versi
	// biner tidak berubah di tengah jalan; TTL beberapa menit cukup.
	cacheVersiMu sync.Mutex
	cacheVersi   map[string]entriVersi
}

// entriVersi adalah satu hasil deteksi versi yang ditahan.
type entriVersi struct {
	versi string
	pada  time.Time
}

// ttlCacheVersi adalah umur hasil deteksi versi biner yang ditahan.
const ttlCacheVersi = 5 * time.Minute

// namaVarKunciGenerik adalah nama variabel generik yang diisi key.env dari
// kunci tool yang paling baru dikonfigurasi, supaya tool yang membaca nama
// generik tetap mendapat kunci Route-X yang sah. OPENCODE_API_KEY tidak
// lagi termasuk (B-1585): bukti Putaran #72 menunjukkan nama itu dibaca
// OpenCode hanya untuk provider bawaan vendor sendiri, jadi mengisinya
// dengan kunci gateway menawarkan kunci itu ke opencode.ai; nama itu kini
// diperlakukan sebagai warisan (namaVarKunciWarisan) agar baris lamanya
// tetap dibersihkan/diredaksi.
var namaVarKunciGenerik = []string{
	"ROUTEX_API_KEY",
	"ANTHROPIC_API_KEY",
	"OPENAI_API_KEY",
}

// NewManager membuat instance baru Manager.
func NewManager(settings SettingsStore, cipher *security.Cipher, logger *slog.Logger) *Manager {
	return &Manager{
		settings: settings,
		cipher:   cipher,
		logger:   logger,
	}
}

// StoredConfig merepresentasikan format JSON yang disimpan di tabel settings.
//
// APIKeyEncrypted memuat ciphertext AES-256-GCM (bukan plaintext) dengan AAD
// terikat ID tool (security.CLIToolAAD). Field api_key versi lama tetap
// dipertahankan untuk migrasi bertahap: nilai legacy hanya dipakai saat
// ciphertext absen, dan ditulis ulang dalam bentuk terenkripsi pada kesempatan
// pertama — ia tidak pernah kembali ke respons API.
type StoredConfig struct {
	Mode            string    `json:"mode"`
	Target          string    `json:"target"`
	APIKey          string    `json:"api_key,omitempty"` // legacy plaintext; hanya dibaca saat migrasi
	APIKeyEncrypted string    `json:"api_key_enc,omitempty"`
	GatewayURL      string    `json:"gateway_url,omitempty"`
	UpdatedAt       time.Time `json:"updated_at"`
}

// Scan memeriksa keberadaan perkakas CLI di sistem dan memuat konfigurasi aktifnya.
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

func (m *Manager) Scan(ctx context.Context, defaultGatewayURL string) ([]ToolStatus, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	// Preferensi tersimpan milik tool yang sudah dicabut dari
	// registri dibersihkan/diabaikan di jalur pemuatan ini, tanpa
	// menyentuh preferensi tool yang bertahan.
	m.bersihkanPreferensiToolTercabut(ctx)

	tools := SupportedTools()
	results := make([]ToolStatus, 0, len(tools))
	homeDir, _ := os.UserHomeDir()

	if defaultGatewayURL == "" {
		defaultGatewayURL = "http://localhost:8080/v1"
	}

	// Deteksi path + versi dihitung lebih dulu, dan eksekusi perintah
	// versi berjalan PARALEL terbatas (B-148): batas per-tool kini
	// 5 detik (timeoutDeteksiVersi) untuk menampung startup tool
	// Python nyata, jadi jalur sekuensial akan membuat waktu Scan
	// terburuk melonjak beberapa kali lipat.
	// Dengan maksimal 8 proses versi serentak, waktu deteksi
	// terburuk Scan tertahan di beberapa gelombang × 5 detik — di bawah
	// waktu terburuk lama — sementara cache versi 5 menit membuat
	// biaya ini hanya terbayar pada pindaian pertama. Setiap
	// goroutine menulis indeks versinya sendiri; cache versi
	// sendiri bergembok (cacheVersiMu).
	execPaths := make([]string, len(tools))
	for i, tool := range tools {
		execPaths[i] = m.findBinary(tool.BinaryNames, homeDir)
	}
	versiTools := make([]string, len(tools))
	{
		var wg sync.WaitGroup
		sem := make(chan struct{}, 8)
		for i, tool := range tools {
			if execPaths[i] == "" || tool.VersionArg == "" {
				continue
			}
			wg.Add(1)
			go func(i int, tool ToolDef, path string) {
				defer safego.Pulihkan(m.logger, "cliconfig-detect-version")
				defer wg.Done()
				sem <- struct{}{}
				defer func() { <-sem }()
				versiTools[i] = m.detectVersionUntukTool(ctx, tool, path)
			}(i, tool, execPaths[i])
		}
		wg.Wait()
	}

	for i, tool := range tools {
		status := ToolStatus{
			ID:             tool.ID,
			Name:           tool.Name,
			Description:    tool.Description,
			Category:       tool.Category,
			SupportedModes: []string{ModeModelOnly, ModeRouting, ModeCombo},
			ActiveMode:     tool.DefaultMode,
			ActiveTarget:   tool.DefaultTarget,
			EnvVars:        make(map[string]string),
			EnvVarAPIKey:   tool.EnvVarAPIKey,
			// Kejujuran katalog (B-130/B-131/B-134/B-135/B-136): tool
			// yang tidak dapat diarahkan ke gateway ditandai apa
			// adanya sejak pindaian, bukan sesudah Configure "sukses".
			GatewaySupported:  tool.UnsupportedReason == "",
			UnsupportedReason: tool.UnsupportedReason,
		}

		// 1. Deteksi executable path (path + versi sudah dihitung
		// paralel di atas, sebelum putaran ini).
		execPath := execPaths[i]
		if execPath != "" {
			status.Installed = true
			status.Path = execPath
			status.Version = versiTools[i]
		}

		// 2. Deteksi lokasi config file jika ada di sistem
		status.ConfigPath = cariConfigPath(tool, homeDir)

		// 3. Baca preferensi non-rahasia yang tersimpan di database.
		settingKey := fmt.Sprintf("cli:config:%s", tool.ID)
		if m.settings != nil {
			if setting, err := m.settings.Get(ctx, settingKey); err == nil && len(setting.Value) > 0 {
				var stored StoredConfig
				if err := json.Unmarshal(setting.Value, &stored); err == nil {
					if stored.Mode != "" {
						status.ActiveMode = stored.Mode
					}
					if stored.Target != "" {
						status.ActiveTarget = stored.Target
					}
					status.UpdatedAt = stored.UpdatedAt
					m.migrateLegacyAPIKey(ctx, tool.ID, setting, stored)
				}
			}
		}

		// 4. Susun Environment Variables dan Export Snippet tanpa API key.
		envVars := m.buildEnvVars(tool, status.ActiveMode, status.ActiveTarget, defaultGatewayURL)
		status.EnvVars = envVars
		status.ExportSnippet = m.buildSnippet(status.EnvVars)

		results = append(results, status)
	}

	return results, nil
}

// Configure menerapkan konfigurasi baru untuk suatu tool dan menyimpannya secara persisten.
func (m *Manager) Configure(ctx context.Context, p ConfigureParams, defaultGatewayURL string) (*ToolStatus, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	toolDef, found := m.findToolDef(p.ToolID)
	if !found {
		return nil, &ValidationError{Message: fmt.Sprintf("perkakas CLI dengan id '%s' tidak didukung", p.ToolID)}
	}

	// Kejujuran katalog: tool yang secara arsitektur tidak dapat
	// diarahkan ke gateway DITOLAK di sini — sebelum penulisan berkas,
	// key.env, atau database apa pun — dengan alasannya. Versi lama
	// melaporkan "berhasil diterapkan" untuk integrasi yang terbukti
	// tidak ada (B-130, B-131, B-134, B-135, B-136).
	if toolDef.UnsupportedReason != "" {
		return nil, &ValidationError{Message: fmt.Sprintf("%s tidak dapat dikonfigurasi ke gateway: %s", toolDef.Name, toolDef.UnsupportedReason)}
	}

	// Validasi mode
	if p.Mode != ModeModelOnly && p.Mode != ModeRouting && p.Mode != ModeCombo {
		return nil, &ValidationError{Message: fmt.Sprintf("mode '%s' tidak valid; pilih model_only, routing, atau combo", p.Mode)}
	}

	if p.Target == "" {
		p.Target = toolDef.DefaultTarget
	}
	if strings.ContainsAny(p.Target, "\x00\r\n") {
		return nil, &ValidationError{Message: "target model memuat karakter terlarang"}
	}
	// B-443: APIKey divalidasi di pintu masuk dengan aturan yang
	// sama seperti Target. Versi lama tidak memvalidasinya sama
	// sekali, jadi kunci ber-newline baru ketahuan di tengah jalan
	// (shellQuote di susunKontenKeyEnv) — sesudah direktori .routex
	// diciptakan — dengan pesan galat yang buram.
	if strings.ContainsAny(p.APIKey, "\x00\r\n") {
		return nil, &ValidationError{Message: "API key memuat karakter terlarang"}
	}

	gwURL := p.GatewayURL
	if gwURL == "" {
		gwURL = defaultGatewayURL
		if gwURL == "" {
			gwURL = "http://localhost:8080/v1"
		}
	}
	parsedURL, err := url.Parse(gwURL)
	if err != nil || (parsedURL.Scheme != "http" && parsedURL.Scheme != "https") || parsedURL.Host == "" || parsedURL.User != nil || parsedURL.RawQuery != "" || parsedURL.Fragment != "" || strings.ContainsAny(gwURL, "\x00\r\n") {
		return nil, &ValidationError{Message: "gateway URL tidak sah atau memuat komponen terlarang"}
	}

	settingKey := fmt.Sprintf("cli:config:%s", p.ToolID)

	// Konfigurasi tersimpan sebelumnya dibaca utuh satu kali, untuk
	// tiga keperluan: (a) mempertahankan kunci bila Configure tidak
	// membawa kunci baru (di bawah), (b) bahan kompensasi B-278
	// bila persistensi gagal sesudah efek eksternal diterapkan, dan
	// (c) gerbang nilai-sama B-633 di bawah.
	var tersimpanLama *StoredConfig
	if m.settings != nil {
		if lama, errGet := m.settings.Get(ctx, settingKey); errGet == nil && len(lama.Value) > 0 {
			var sl StoredConfig
			if json.Unmarshal(lama.Value, &sl) == nil {
				tersimpanLama = &sl
			}
		}
	}

	// B-633 — gerbang nilai-sama (permukaan ke-24): ulangan identik
	// Configure sebelumnya menulis ulang 3/3 berkas (key.env berubah
	// juga karena nonce enkripsi segar), menimpa StoredConfig dengan
	// updated_at + api_key_enc baru, dan handler mengaudit tiap
	// ulangan — tanpa satu pun perubahan semantik. Akarnya:
	// stored.UpdatedAt = time.Now().UTC() di tiap panggilan (pola
	// residu B-501 yang sama). Kini konfigurasi yang diminta
	// dibandingkan dengan yang tersimpan — mode/target/gateway_url
	// dan kunci — SEBELUM apa pun ditulis. Kunci dibandingkan
	// secara TERDEKRIPSI/setara, bukan byte ciphertext: enkripsi
	// memakai nonce segar sehingga ciphertext yang sama tidak
	// pernah sama byte-nya, dan perbandingan byte akan membuat
	// gerbang ini tidak pernah lolos.
	//
	// Bila sama persis, StoredConfig LAMA dipakai apa adanya untuk
	// jalur tulis di bawah (updated_at + ciphertext lama): penulis
	// berkas menghitung isi yang byte-identik dengan sebelumnya,
	// dan tulisAtomik melewati tulis ulang itu (B-633) — jadi berkas
	// (isi+mtime) utuh, dan Put ke settings dilewati di akhir.
	// Perbaikan drift dipertahankan: berkas yang diedit manual di
	// luar tetap ditulis ulang ke nilai terkelola oleh penulis yang
	// sama, hanya tanpa menyentuh StoredConfig. Pengecualian yang
	// dinyatakan: store eksternal cline tidak bisa dibandingkan
	// byte-nya — Configure cline identik tetap menjalankan
	// `cline auth` dengan argumen yang sama (operasi idempoten
	// menurut CLI itu sendiri); tidak ada jalan berkas untuk
	// memeriksanya tanpa menjalankannya.
	kunciDiminta := p.APIKey
	if kunciDiminta == "" && tersimpanLama != nil {
		kunciDiminta = m.kunciTersimpan(*tersimpanLama, p.ToolID)
	}
	tidakBerubah := tersimpanLama != nil &&
		tersimpanLama.Mode == p.Mode &&
		tersimpanLama.Target == p.Target &&
		tersimpanLama.GatewayURL == gwURL &&
		kunciDiminta == m.kunciTersimpan(*tersimpanLama, p.ToolID)

	var stored StoredConfig
	if tidakBerubah {
		stored = *tersimpanLama
	} else {
		stored = StoredConfig{
			Mode:       p.Mode,
			Target:     p.Target,
			GatewayURL: gwURL,
			UpdatedAt:  time.Now().UTC(),
		}
		if p.APIKey != "" && m.cipher != nil {
			encrypted, encErr := m.cipher.Encrypt([]byte(p.APIKey), security.CLIToolAAD(p.ToolID))
			if encErr != nil {
				return nil, fmt.Errorf("mengenkripsi API key CLI: %w", encErr)
			}
			stored.APIKeyEncrypted = encrypted
		}
	}

	// Pertahankan kunci tersimpan tool ini bila Configure tidak membawa
	// kunci baru: Put menimpa SELURUH StoredConfig, jadi tanpa langkah ini
	// konfigurasi ulang tanpa kunci diam-diam menghapus kunci tersimpan
	// tool itu sendiri (bagian dari audit3 V-LN-26). Tidak ada alur
	// "hapus kunci" yang disengaja — field kosong berarti "tidak diubah".
	// Pada jalur tidakBerubah langkah ini no-op: stored SUDAH salinan
	// tersimpanLama, termasuk ciphertext-nya.
	if p.APIKey == "" && tersimpanLama != nil {
		stored.APIKeyEncrypted = tersimpanLama.APIKeyEncrypted
		// B-641: konfigurasi LEGACY (plaintext tanpa ciphertext)
		// tidak boleh kehilangan kuncinya di sini. Menyalin
		// ciphertext lama yang kosong apa adanya membuang kunci
		// plaintext lama dari StoredConfig baru SENYAP (err=nil,
		// terbukti dinamis Putaran #17) — Put menimpa seluruh
		// StoredConfig, jadi kehilangan di DB permanen, dan
		// kunciEfektif untuk berkas tool ikut kosong. Migrasikan
		// di tempat seperti Scan (migrateLegacyAPIKey): plaintext
		// dienkripsi menjadi ciphertext dan tidak disalin. Bila
		// cipher tidak aktif, plaintext PERTAHANKAN apa adanya —
		// konfigurasi ulang tidak pernah boleh menghilangkan
		// kunci. Kegagalan enkripsi adalah galat jujur, bukan
		// pembuangan senyap.
		if stored.APIKeyEncrypted == "" && tersimpanLama.APIKey != "" {
			if m.cipher != nil {
				encrypted, encErr := m.cipher.Encrypt([]byte(tersimpanLama.APIKey), security.CLIToolAAD(p.ToolID))
				if encErr != nil {
					return nil, fmt.Errorf("mengenkripsi API key CLI legacy: %w", encErr)
				}
				stored.APIKeyEncrypted = encrypted
				stored.APIKey = ""
			} else {
				stored.APIKey = tersimpanLama.APIKey
			}
		}
	}

	rawJSON, err := json.Marshal(stored)
	if err != nil {
		return nil, fmt.Errorf("mengkodekan konfigurasi CLI: %w", err)
	}

	homeDir, _ := os.UserHomeDir()
	fullEnvVars := m.buildEnvVars(toolDef, p.Mode, p.Target, gwURL)

	// Urutan penulisan (audit3 V-LN-35): BERKAS dulu, database TERAKHIR,
	// dan seluruh berkas yang disentuh di-snapshot sebelum ditulis.
	// Versi lama menyimpan ke DB lebih dulu — kegagalan langkah berkas
	// sesudahnya meninggalkan DB yang mengklaim konfigurasi yang tidak
	// pernah diterapkan di disk.
	//
	// B-218: jepretan kini mencakup SEMUA berkas yang disentuh Configure
	// (key.env, cli-env.sh, target hook shell, berkas tool), bukan hanya
	// key.env. Versi sebelumnya: kegagalan syncGlobalEnvScript/
	// applyToolSpecificConfig hanya memulihkan key.env — cli-env.sh,
	// hook .bashrc/.zshrc, dan berkas tool tertinggal dalam keadaan
	// baru — dan kegagalan Put di akhir tidak memulihkan apa pun,
	// sehingga disk (baru) dan DB (lama) berakhir tidak konsisten.
	jepretan := jepretSemuaBerkasConfigure(homeDir, p.ToolID)
	pulihkanSemua := func() {
		for _, j := range jepretan {
			j.pulihkan()
		}
	}
	var keyEnvPath string
	if homeDir != "" {
		routexDir := filepath.Join(homeDir, ".routex")
		if err := os.MkdirAll(routexDir, 0755); err != nil {
			return nil, fmt.Errorf("menyiapkan direktori %s: %w", routexDir, err)
		}
		keyEnvPath = filepath.Join(routexDir, "key.env")
		// key.env DIBANGUN ULANG dari seluruh konfigurasi tersimpan, bukan
		// ditimpa empat nama generik milik tool terakhir saja (audit3
		// V-LN-24/26/27): setiap tool berkonfigurasi mendapat baris
		// variabelnya sendiri, dan tool lain tidak lagi hilang dari berkas
		// hanya karena tool lain dikonfigurasi sesudahnya.
		if err := m.tulisUlangKeyEnv(ctx, keyEnvPath, p.ToolID, p.APIKey, stored); err != nil {
			// B-443: cabang ini dulu satu-satunya cabang kegagalan
			// pasca-jepretan yang kembali TANPA pulihkanSemua, jadi
			// direktori .routex ciptaan MkdirAll di atas bocor
			// sebagai residu kosong sesudah Configure yang "gagal
			// dan dipulihkan". Kini simetris dengan cabang lain.
			pulihkanSemua()
			return nil, err
		}
	}

	if err := m.syncGlobalEnvScript(homeDir, toolDef, fullEnvVars); err != nil {
		pulihkanSemua()
		return nil, fmt.Errorf("menyinkronkan skrip env global CLI: %w", err)
	}

	// Tulis file konfigurasi lokal spesifik jika ada direktorinya.
	// B-215: penulis berkas menerima kunci EFEKTIF — kunci baru dari
	// permintaan ini bila ada, jika tidak kunci tersimpan yang baru
	// saja dipertahankan di StoredConfig di atas (didekripsi di
	// memori, tidak pernah ditulis apa pun selain ke berkas tool
	// itu sendiri). Versi lama meneruskan p.APIKey mentah, sehingga
	// konfigurasi ulang tanpa kunci menghapus api_key dari berkas
	// tool (paling fatal di Crush, yang tak punya jalur env) padahal
	// DB tetap mengklaim kunci tersimpan.
	kunciEfektif := p.APIKey
	if kunciEfektif == "" {
		kunciEfektif = m.kunciTersimpan(stored, p.ToolID)
	}
	if err := m.applyToolSpecificConfig(ctx, homeDir, toolDef, p.Mode, p.Target, gwURL, kunciEfektif); err != nil {
		pulihkanSemua()
		return nil, fmt.Errorf("menulis konfigurasi lokal %s: %w", toolDef.Name, err)
	}

	// Simpan ke tabel settings database TERAKHIR (lihat urutan di atas).
	// B-633: pada jalur tidakBerubah Put DILEWATI — nilai yang akan
	// ditulis adalah byte StoredConfig lama itu sendiri; Put hanya
	// akan menyegarkan updated_at baris settings + ciphertext tanpa
	// perubahan semantik apa pun.
	if m.settings != nil && !tidakBerubah {
		_, err = m.settings.Put(ctx, identity.SettingWrite{
			Key:         settingKey,
			Value:       rawJSON,
			Description: fmt.Sprintf("Konfigurasi integrasi CLI untuk %s", toolDef.Name),
		})
		if err != nil {
			// Kegagalan persistensi = Configure GAGAL (audit F5): versi lama
			// hanya mencatat log lalu melaporkan sukses, sehingga operator
			// mengira konfigurasi tersimpan padahal hilang saat restart.
			// B-218: disk ikut dipulihkan ke jepretan, supaya keadaan
			// lama di DB dan keadaan lama di disk tetap sepasang.
			pulihkanSemua()
			// B-278: khusus Cline, efek Configure yang sesungguhnya
			// adalah store internal cline yang ditulis `cline auth`
			// oleh applyToolSpecificConfig — di luar jangkauan
			// jepretan berkas mana pun. Kompensasi best-effort:
			// jalankan ulang auth dengan konfigurasi tersimpan
			// sebelumnya supaya store cline kembali sepasang dengan
			// DB yang tetap lama. Ini BUKAN rollback sejati (proses
			// eksternalnya bisa gagal juga — kegagalannya dilaporkan
			// menyatu di error), dan bila belum pernah ada
			// konfigurasi tersimpan tidak ada keadaan lama untuk
			// dipulihkan: Configure pertama yang gagal Put tetap
			// meninggalkan store cline terkonfigurasi tanpa baris
			// DB — jendela sisa yang dinyatakan apa adanya di sini,
			// menyembuh sendiri pada Configure ulang yang berhasil.
			if p.ToolID == "cline" && tersimpanLama != nil {
				if errKomp := m.applyToolSpecificConfig(ctx, homeDir, toolDef, tersimpanLama.Mode, tersimpanLama.Target, tersimpanLama.GatewayURL, m.kunciTersimpan(*tersimpanLama, p.ToolID)); errKomp != nil {
					return nil, fmt.Errorf("menyimpan konfigurasi CLI %s ke database: %w (kompensasi store cline dengan konfigurasi lama juga gagal: %v)", p.ToolID, err, errKomp)
				}
			}
			return nil, fmt.Errorf("menyimpan konfigurasi CLI %s ke database: %w", p.ToolID, err)
		}
	}

	execPath := m.findBinary(toolDef.BinaryNames, homeDir)
	status := &ToolStatus{
		ID:          toolDef.ID,
		Name:        toolDef.Name,
		Description: toolDef.Description,
		Category:    toolDef.Category,
		Installed:   execPath != "",
		Path:        execPath,
		Version:     m.detectVersionUntukTool(ctx, toolDef, execPath),
		// B-160: berkas konfigurasi baru saja ditulis oleh
		// applyToolSpecificConfig di atas, jadi laporkan lokasinya
		// dengan helper yang sama seperti Scan — respons Configure
		// tidak lagi ber-config_file kosong untuk tool berbasis
		// berkas.
		ConfigPath:     cariConfigPath(toolDef, homeDir),
		SupportedModes: []string{ModeModelOnly, ModeRouting, ModeCombo},
		ActiveMode:     p.Mode,
		ActiveTarget:   p.Target,
		EnvVars:        fullEnvVars,
		EnvVarAPIKey:   toolDef.EnvVarAPIKey,
		ExportSnippet:  m.buildSnippet(fullEnvVars),
		UpdatedAt:      stored.UpdatedAt,
		// Configure hanya mencapai titik ini untuk tool yang didukung
		// gateway (penolakan untuk yang tidak didukung ada di atas).
		GatewaySupported: true,
		// B-633: ulangan identik melapor diam; handler melewati audit.
		TidakBerubah: tidakBerubah,
	}

	return status, nil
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

// bersihkanPreferensiToolTercabut menangani data preferensi
// tersimpan `cli:config:<id>` untuk id yang TIDAK lagi ada di
// registri (perombakan Tahap 1 mencabut 12 id): entri seperti itu
// diabaikan saat memuat dan — bila store mendukung penghapusan —
// dihapus dari store, TANPA menyentuh entri id yang bertahan.
// Kegagalan membaca/menghapus tidak pernah menggagalkan pemuatan:
// entri tak dikenal tetap diabaikan oleh semua jalur baca lain
// (Scan hanya memuat id registri; susunKontenKeyEnv melewati id tak
// dikenal), jadi pembersihan di sini adalah pemeliharaan, bukan
// syarat kebenaran.
func (m *Manager) bersihkanPreferensiToolTercabut(ctx context.Context) {
	if m.settings == nil {
		return
	}
	semua, err := m.settings.All(ctx)
	if err != nil {
		return
	}
	penghapus, bisaHapus := m.settings.(penghapusSetelan)
	for _, s := range semua {
		toolID, ok := strings.CutPrefix(s.Key, "cli:config:")
		if !ok {
			continue
		}
		if _, dikenal := cariToolDef(toolID); dikenal {
			continue
		}
		if bisaHapus {
			if err := penghapus.Delete(ctx, s.Key); err != nil && m.logger != nil {
				m.logger.WarnContext(ctx, "gagal membersihkan preferensi CLI tool tercabut",
					"tool", toolID, "error", err)
			}
		}
	}
}

// kunciTersimpan adalah API key plaintext satu tool beserta waktu
// konfigurasi terakhirnya, hasil dekripsi StoredConfig di database.
type kunciTersimpan struct {
	kunci      string
	diperbarui time.Time
}

// semuaKunciTersimpan membaca API key plaintext SELURUH tool yang
// terkonfigurasi dari tabel settings. Tool tanpa kunci (atau yang gagal
// didekripsi) tidak masuk hasil — kegagalan dekripsi dicatat, tidak
// menggagalkan pembangunan ulang key.env untuk tool lain.
func (m *Manager) semuaKunciTersimpan(ctx context.Context) map[string]kunciTersimpan {
	hasil := make(map[string]kunciTersimpan)
	if m.settings == nil {
		return hasil
	}
	semua, err := m.settings.All(ctx)
	if err != nil {
		if m.logger != nil {
			m.logger.WarnContext(ctx, "gagal membaca seluruh konfigurasi CLI untuk key.env", "error", err)
		}
		return hasil
	}
	for _, s := range semua {
		toolID, ok := strings.CutPrefix(s.Key, "cli:config:")
		if !ok || len(s.Value) == 0 {
			continue
		}
		var stored StoredConfig
		if json.Unmarshal(s.Value, &stored) != nil {
			continue
		}
		kunci := stored.APIKey // legacy plaintext, bila ciphertext absen
		if stored.APIKeyEncrypted != "" {
			kunci = ""
			if m.cipher != nil {
				if dec, errDec := m.cipher.Decrypt(stored.APIKeyEncrypted, security.CLIToolAAD(toolID)); errDec == nil {
					kunci = string(dec)
				} else if m.logger != nil {
					m.logger.WarnContext(ctx, "gagal mendekripsi API key CLI untuk key.env",
						"tool", toolID, "error", errDec)
				}
			}
		}
		if kunci != "" {
			hasil[toolID] = kunciTersimpan{kunci: kunci, diperbarui: stored.UpdatedAt}
		}
	}
	return hasil
}

// kunciTersimpan mengembalikan API key plaintext dari sebuah
// StoredConfig — ciphertext didekripsi bila ada, jika tidak field
// plaintext warisan dipakai. Kosong berarti tool itu memang tidak
// punya kunci tersimpan (atau dekripsi gagal); pemanggil
// memperlakukannya sebagai "tidak ada kunci", bukan error.
func (m *Manager) kunciTersimpan(stored StoredConfig, toolID string) string {
	if stored.APIKeyEncrypted != "" {
		if m.cipher == nil {
			return ""
		}
		if dec, err := m.cipher.Decrypt(stored.APIKeyEncrypted, security.CLIToolAAD(toolID)); err == nil {
			return string(dec)
		}
		return ""
	}
	return stored.APIKey
}

// tulisUlangKeyEnv membangun ulang ~/.routex/key.env dari seluruh
// konfigurasi tersimpan, dengan konfigurasi tool yang sedang diterapkan
// sebagai lapisan teratas (ia belum ada di database — Put terjadi terakhir).
func (m *Manager) tulisUlangKeyEnv(ctx context.Context, keyEnvPath, toolID, apiKey string, stored StoredConfig) error {
	perTool := m.semuaKunciTersimpan(ctx)

	kunciKini := apiKey
	if kunciKini == "" {
		// B-641: pakai kunciTersimpan — helper yang sama dengan
		// semuaKunciTersimpan: ciphertext didekripsi bila ada,
		// jika tidak plaintext LEGACY dipakai. Versi lama hanya
		// menghitung dari ciphertext, jadi untuk konfigurasi
		// legacy kunciKini selalu "" dan entri tool ini DIHAPUS
		// dari peta per-tool di bawah — key.env kehilangan kunci
		// bahkan pada Configure identik.
		kunciKini = m.kunciTersimpan(stored, toolID)
	}
	if kunciKini != "" {
		perTool[toolID] = kunciTersimpan{kunci: kunciKini, diperbarui: stored.UpdatedAt}
	} else {
		delete(perTool, toolID)
	}

	konten, err := susunKontenKeyEnv(perTool)
	if err != nil {
		return err
	}
	if err := tulisAtomik(keyEnvPath, []byte(konten), 0600); err != nil {
		return fmt.Errorf("menulis %s: %w", keyEnvPath, err)
	}
	return nil
}

// susunKontenKeyEnv merakit isi key.env: satu baris `export <VAR>=<kunci>`
// per variabel API key tool yang terkonfigurasi, ditambah empat nama
// generik yang diisi kunci tool yang PALING BARU dikonfigurasi.
//
// Versi lama berkas ini hanya memuat empat nama generik dari tool terakhir
// yang membawa kunci: variabel khas tiap tool (COPILOT_PROVIDER_API_KEY,
// OPENAI_API_KEY khas goose, dst.) tidak pernah terisi sama sekali
// (audit3 V-LN-24), dan mengonfigurasi tool B menghapus jejak tool A.
func susunKontenKeyEnv(perTool map[string]kunciTersimpan) (string, error) {
	type entriVar struct {
		nilai string
		pada  time.Time
		oleh  string
	}
	vars := make(map[string]entriVar)
	set := func(nama, nilai string, pada time.Time, oleh string) {
		if nama == "" || nilai == "" {
			return
		}
		// B-320: pemenang ditentukan oleh (waktu, ID tool) secara
		// leksikografis, bukan urutan iterasi map. Pada timestamp
		// seri persis, ID tool terbesar menang di semua titik —
		// variabel bersama dan nama generik tidak bisa memilih
		// pemenang berbeda hanya karena urutan map berubah.
		if lama, ok := vars[nama]; !ok || pada.After(lama.pada) ||
			(pada.Equal(lama.pada) && oleh > lama.oleh) {
			vars[nama] = entriVar{nilai: nilai, pada: pada, oleh: oleh}
		}
	}

	var terbaru *kunciTersimpan
	terbaruID := ""
	for toolID, kt := range perTool {
		kt := kt
		// Tool yang tidak didukung gateway tidak menyumbang variabel
		// kunci apa pun — termasuk kandidat nama generik: konfigurasi
		// warisannya (dari versi sebelum penolakan Configure) tidak
		// boleh terus menyebarkan kunci gateway atas nama tool yang
		// tidak pernah benar-benar memakainya.
		def, dikenal := cariToolDef(toolID)
		if !dikenal || def.UnsupportedReason != "" {
			continue
		}
		if terbaru == nil || kt.diperbarui.After(terbaru.diperbarui) ||
			(kt.diperbarui.Equal(terbaru.diperbarui) && toolID > terbaruID) {
			salin := kt
			terbaru = &salin
			terbaruID = toolID
		}
		if def, ok := cariToolDef(toolID); ok {
			set(def.EnvVarAPIKey, kt.kunci, kt.diperbarui, toolID)
		}
	}
	if terbaru != nil {
		for _, nama := range namaVarKunciGenerik {
			set(nama, terbaru.kunci, terbaru.diperbarui, terbaruID)
		}
	}

	namaVars := make([]string, 0, len(vars))
	for nama := range vars {
		namaVars = append(namaVars, nama)
	}
	sort.Strings(namaVars)

	var b strings.Builder
	b.WriteString("# Route-X — API key per tool CLI (dibangun ulang otomatis; jangan edit manual)\n")
	// Keputusan desain B-117 (terdokumentasi di backlog): nama generik
	// di bawah (ROUTEX_API_KEY/ANTHROPIC_API_KEY/OPENAI_API_KEY)
	// SENGAJA dipertahankan karena tool yang membacanya terbukti
	// bergantung padanya. OPENCODE_API_KEY dicabut dari daftar ini
	// oleh B-1585: bukti Putaran #72 membuktikan nama itu dibaca
	// OpenCode hanya untuk provider bawaan vendor sendiri — bukan
	// untuk provider kustom Route-X — sehingga mempertahankannya
	// berarti menawarkan kunci gateway ke opencode.ai.
	// Konsekuensinya dinyatakan
	// apa adanya di sini: tool LAIN yang tidak dikonfigurasi Route-X
	// tetapi berjalan di shell yang memuat berkas ini dapat membaca
	// nama generik itu. Tool yang dikonfigurasi Route-X kini terikat
	// config/nama khasnya masing-masing.
	b.WriteString("# Catatan B-117: nama generik (OPENAI_API_KEY/ANTHROPIC_API_KEY/dsb.) dibaca tool apa pun\n# di shell yang memuat berkas ini; tool terkonfigurasi Route-X memakai config khasnya sendiri.\n")
	for _, nama := range namaVars {
		q, err := shellQuote(vars[nama].nilai)
		if err != nil {
			return "", fmt.Errorf("mengutip API key untuk berkas env: %w", err)
		}
		fmt.Fprintf(&b, "export %s=%s\n", nama, q)
	}
	return b.String(), nil
}

// cariToolDef adalah pembungkus paket atas daftar tool yang didukung.
func cariToolDef(id string) (ToolDef, bool) {
	for _, t := range SupportedTools() {
		if t.ID == id {
			return t, true
		}
	}
	return ToolDef{}, false
}

// migrateLegacyAPIKey mengganti field api_key plaintext dari versi lama dengan
// ciphertext pada pembacaan pertama. Nilainya tidak pernah diteruskan ke respons.
func (m *Manager) migrateLegacyAPIKey(ctx context.Context, toolID string, setting identity.Setting, stored StoredConfig) {
	if stored.APIKey == "" || stored.APIKeyEncrypted != "" || m.cipher == nil || m.settings == nil {
		return
	}
	encrypted, err := m.cipher.Encrypt([]byte(stored.APIKey), security.CLIToolAAD(toolID))
	if err != nil {
		m.logger.WarnContext(ctx, "gagal mengenkripsi API key CLI legacy", "tool", toolID, "error", err)
		return
	}
	stored.APIKey = ""
	stored.APIKeyEncrypted = encrypted
	raw, err := json.Marshal(stored)
	if err != nil {
		return
	}
	if _, err := m.settings.Put(ctx, identity.SettingWrite{
		Key:         setting.Key,
		Value:       raw,
		Description: setting.Description,
		UpdatedBy:   setting.UpdatedBy,
	}); err != nil {
		m.logger.WarnContext(ctx, "gagal memigrasikan API key CLI legacy", "tool", toolID, "error", err)
	}
}

// findToolDef mencari definisi tool berdasarkan ID.
func (m *Manager) findToolDef(id string) (ToolDef, bool) {
	for _, t := range SupportedTools() {
		if t.ID == id {
			return t, true
		}
	}
	return ToolDef{}, false
}

// findBinary mencari executable di PATH dan direktori umum Linux/macOS.
func (m *Manager) findBinary(binaryNames []string, homeDir string) string {
	for _, name := range binaryNames {
		// 1. Cek langsung lewat PATH
		if p, err := exec.LookPath(name); err == nil {
			return p
		}

		// 2. Cek lokasi-lokasi standar non-standard PATH
		candidates := []string{
			filepath.Join(homeDir, ".local", "bin", name),
			filepath.Join(homeDir, ".cargo", "bin", name),
			filepath.Join(homeDir, "go", "bin", name),
			filepath.Join("/usr", "local", "bin", name),
			filepath.Join("/usr", "bin", name),
			filepath.Join("/snap", "bin", name),
		}

		for _, cand := range candidates {
			if fi, err := os.Stat(cand); err == nil && !fi.IsDir() && fi.Mode()&0111 != 0 {
				return cand
			}
		}

		// 3. Cek direktori Node nvm jika ada. Yang dipilih adalah versi
		// Node TERTINGGI secara semver, bukan hasil glob terakhir secara
		// leksikografis — urutan leksikografis menempatkan "v9.x" di atas
		// "v22.x" (audit3 V-LN-36). Hasil glob disaring dengan uji
		// kelayakan yang sama seperti kandidat standar di atas (B-1285):
		// berkas harus ada, bukan direktori, dan berbit eksekusi —
		// tanpa saringan ini berkas sisa/direktori bernama sama terbaca
		// sebagai biner terpasang.
		nvmPattern := filepath.Join(homeDir, ".nvm", "versions", "node", "*", "bin", name)
		if matches, err := filepath.Glob(nvmPattern); err == nil && len(matches) > 0 {
			var terbaik string
			for _, cocok := range matches {
				if fi, err := os.Stat(cocok); err != nil || fi.IsDir() || fi.Mode()&0111 == 0 {
					continue
				}
				if terbaik == "" || bandingVersiNode(cocok, terbaik) > 0 {
					terbaik = cocok
				}
			}
			if terbaik != "" {
				return terbaik
			}
		}
	}
	return ""
}

// versiNodeDariPath mengekstrak komponen versi Node ("v22.11.0") dari path
// biner nvm. Kosong bila tidak ditemukan.
func versiNodeDariPath(path string) string {
	for _, bagian := range strings.Split(filepath.ToSlash(path), "/") {
		if len(bagian) > 1 && bagian[0] == 'v' && bagian[1] >= '0' && bagian[1] <= '9' {
			return bagian
		}
	}
	return ""
}

// bandingVersiNode membandingkan dua path biner nvm berdasarkan versi Node
// di path-nya secara numerik per komponen (mayor, minor, patch). Mengembalikan
// >0 bila a lebih baru. Versi yang tak terurai diperlakukan paling tua dan
// seri di antara keduanya diputus secara leksikografis agar deterministik.
func bandingVersiNode(a, b string) int {
	urai := func(v string) [3]int {
		var out [3]int
		for i, s := range strings.Split(strings.TrimPrefix(v, "v"), ".") {
			if i >= 3 {
				break
			}
			n, _ := strconv.Atoi(s)
			out[i] = n
		}
		return out
	}
	va, vb := urai(versiNodeDariPath(a)), urai(versiNodeDariPath(b))
	for i := 0; i < 3; i++ {
		if va[i] != vb[i] {
			return va[i] - vb[i]
		}
	}
	return strings.Compare(a, b)
}

// detectVersionUntukTool menjalankan deteksi versi untuk satu tool.
//
// Tool tanpa VersionArg tidak dieksekusi sama sekali: versinya
// kosong secara jujur.
func (m *Manager) detectVersionUntukTool(ctx context.Context, tool ToolDef, path string) string {
	if path == "" || tool.VersionArg == "" {
		return ""
	}
	return m.detectVersion(ctx, path, tool.VersionArg)
}

// detectVersion menjalankan perintah versi untuk biner yang terdeteksi.
// Hasilnya (termasuk kegagalan) ditahan ttlCacheVersi per path+argumen
// supaya Scan tidak mengeksekusi ulang seluruh biner registri pada
// setiap panggilan (audit3 V-LN-37).
func (m *Manager) detectVersion(ctx context.Context, path string, versionArg string) string {
	if path == "" || versionArg == "" {
		return ""
	}

	kunciCache := path + "\x00" + versionArg
	m.cacheVersiMu.Lock()
	if m.cacheVersi != nil {
		if e, ok := m.cacheVersi[kunciCache]; ok && time.Since(e.pada) < ttlCacheVersi {
			m.cacheVersiMu.Unlock()
			return e.versi
		}
	}
	m.cacheVersiMu.Unlock()
	versi := m.detectVersionLangsung(ctx, path, versionArg, nil)
	m.cacheVersiMu.Lock()
	if m.cacheVersi == nil {
		m.cacheVersi = make(map[string]entriVersi)
	}
	m.cacheVersi[kunciCache] = entriVersi{versi: versi, pada: time.Now()}
	m.cacheVersiMu.Unlock()
	return versi
}

// timeoutDeteksiVersi adalah batas waktu SATU perintah versi tool
// (B-148). Batas lama 1500 ms terbukti lebih kecil dari waktu start
// nyata tool Python yang sah (terukur konsisten 1,66–1,68 detik pada
// Uji Live Putaran 2 untuk satu tool Python registri lama), sehingga
// versi tool seperti itu selalu tampil kosong. 5 detik menampung
// startup itu dengan ruang ±3×, dan tetap merupakan batas keras per
// tool yang berlaku SAMA untuk semua tool: biner yang menggantung
// tetap terpotong pada batas ini. Biaya total tertahan oleh cache
// versi 5 menit dan deteksi paralel terbatas di Scan (lihat komentar
// di Scan); jalur Configure hanya mendeteksi satu tool, jadi paling
// lama tertahan batas ini sekali.
const timeoutDeteksiVersi = 5 * time.Second

// detectVersionLangsung adalah eksekusi versi yang sebenarnya, tanpa cache.
func (m *Manager) detectVersionLangsung(ctx context.Context, path string, versionArg string, env []string) string {

	tctx, cancel := context.WithTimeout(ctx, timeoutDeteksiVersi)
	defer cancel()

	cmd := exec.CommandContext(tctx, path, versionArg)
	if env != nil {
		cmd.Env = env
	}
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out

	if err := cmd.Run(); err != nil {
		return ""
	}

	return ekstrakVersi(out.String())
}

// ekstrakVersi memilih baris versi dari keluaran perintah versi tool.
//
// B-121: versi lama mengambil baris pertama apa adanya, sehingga tool
// yang mencetak baris pembuka non-versi (pada uji live, satu tool
// menampilkan harfiah "None") melaporkan omong kosong itu sebagai
// versinya. Keluaran nyata tool registri berbentuk semver polos
// ("1.5.47") atau berprefiks nama seperti "codex-cli 0.153.4" —
// semuanya baris yang memuat angka. Aturannya: baris pertama yang
// memuat angka menang; baris placeholder yang diketahui bukan versi
// ("none", "null", "unknown", "undefined") tidak pernah dilaporkan
// sebagai versi.
func ekstrakVersi(keluaran string) string {
	for _, baris := range strings.Split(keluaran, "\n") {
		ver := strings.TrimSpace(baris)
		if ver == "" {
			continue
		}
		switch strings.ToLower(ver) {
		case "none", "null", "unknown", "undefined", "n/a":
			continue
		}
		if !strings.ContainsAny(ver, "0123456789") {
			continue
		}
		if len(ver) > 60 {
			ver = ver[:60] + "..."
		}
		return ver
	}
	return ""
}

// modelAider mengembalikan nama model dalam bentuk yang dituntut Aider:
// prefiks provider LiteLLM `openai/` (B-098). Tanpa prefiks itu Aider
// 0.86 gagal sebelum request apa pun ("LLM Provider NOT provided") untuk
// semua model OpenAI-compatible; run diagnostik Langkah 6 membuktikan
// `openai/<model>` bekerja. Target yang sudah berprefiks dibiarkan.
func modelAider(target string) string {
	if target == "" || strings.HasPrefix(target, "openai/") {
		return target
	}
	return "openai/" + target
}

// buildEnvVars menyusun map environment variables untuk tool tertentu.
func (m *Manager) buildEnvVars(tool ToolDef, mode, target, gwURL string) map[string]string {
	vars := make(map[string]string)

	// Kejujuran katalog: tool yang tidak dapat diarahkan ke gateway
	// tidak mendapat ekspor env apa pun — ekspor warisannya terbukti
	// tidak dibaca tool dan hanya mengesankan dukungan yang tidak ada.
	if tool.UnsupportedReason != "" {
		return vars
	}

	actualURL := gwURL
	model := target
	switch tool.ID {
	case "claude":
		// Claude Code memakai permukaan Anthropic gateway: base URL
		// tanpa sufiks /v1.
		actualURL = strings.TrimSuffix(gwURL, "/v1")
	case "goose":
		// B-099: OPENAI_HOST yang dibaca Goose adalah host tanpa sufiks
		// /v1 (Goose menambahkan v1/chat/completions sendiri), dan
		// provider-nya harus dinyatakan eksplisit.
		actualURL = strings.TrimSuffix(gwURL, "/v1")
		vars["GOOSE_PROVIDER"] = "openai"
	case "aider":
		model = modelAider(target)
	case "copilot":
		// B-128: mode BYOK resmi Copilot CLI menuntut jenis provider
		// dinyatakan eksplisit; tanpa ini base URL tidak dipakai.
		vars["COPILOT_PROVIDER_TYPE"] = "openai"
	}

	if tool.EnvVarBaseURL != "" {
		vars[tool.EnvVarBaseURL] = actualURL
	}

	if tool.EnvVarModel != "" {
		vars[tool.EnvVarModel] = model
	}

	return vars
}

// yamlKutip mengutip nilai sebagai skalar YAML bila memuat karakter yang
// tidak aman sebagai skalar polos. Bentuk kutip ganda JSON adalah skalar
// kutip ganda YAML yang sah.
func yamlKutip(v string) string {
	if v == "" {
		return `""`
	}
	if strings.ContainsAny(v, " \t#\"'\\") || strings.Contains(v, ": ") || strings.HasSuffix(v, ":") || yamlPerluKutip(v) {
		q, err := json.Marshal(v)
		if err == nil {
			return string(q)
		}
	}
	return v
}

// yamlPerluKutip melaporkan apakah skalar polos v akan dibaca ulang
// pengurai YAML sebagai BUKAN string atau sebagai struktur (B-282):
// nilai seperti `123`/`true`/`null`/`on` berubah tipe (int/bool/
// null), `*jangkar` menjadi alias (galat urai bila jangkarnya tak
// terdefinisi), dan `[daftar]`/`{peta}` menjadi koleksi flow.
// Versi lama menulis semuanya polos sehingga nilai konfigurasi
// berubah makna diam-diam antar tulis-baca di goose/aider/hermes.
func yamlPerluKutip(v string) bool {
	// Indikator struktur/flow di awal skalar (alias, jangkar, tag,
	// blok skalar, koleksi flow, dsb.) — selalu kutip. Perbandingan
	// per-byte aman: seluruh indikator adalah ASCII, sedangkan byte
	// pembuka UTF-8 multibyte selalu >= 0x80.
	if strings.IndexByte("*&!|>%@`[]{},", v[0]) >= 0 {
		return true
	}
	// Indikator yang bermakna bila berdiri sendiri atau diikuti
	// spasi: item urutan, kunci pemetaan, kunci eksplisit.
	if v == "-" || v == "?" || v == ":" ||
		strings.HasPrefix(v, "- ") || strings.HasPrefix(v, "? ") || strings.HasPrefix(v, ": ") {
		return true
	}
	// Kata skalar non-string pada skema inti YAML (bool/null/
	// nilai istimewa), dalam varian huruf lazimnya.
	switch strings.ToLower(v) {
	case "true", "false", "yes", "no", "on", "off", "null", "~",
		".inf", "-.inf", "+.inf", ".nan":
		return true
	}
	return yamlAngkaAtauTanggal(v)
}

// yamlAngkaAtauTanggal melaporkan apakah v akan diurai YAML sebagai
// angka (utuh/desimal/eksponen/heksadesimal/oktal) atau timestamp —
// keduanya bukan string.
func yamlAngkaAtauTanggal(v string) bool {
	s := strings.TrimPrefix(strings.TrimPrefix(v, "+"), "-")
	if s == "" {
		return false
	}
	// Heksadesimal & oktal gaya inti YAML (0x…, 0o…).
	lower := strings.ToLower(s)
	if strings.HasPrefix(lower, "0x") || strings.HasPrefix(lower, "0o") {
		return true
	}
	// Timestamp ISO di awal nilai (mis. 2026-11-06 atau
	// 2026-11-06T07:00:00Z): digit-digit tanggal + pemisah '-'.
	if len(v) >= 10 && v[4] == '-' && v[7] == '-' &&
		isDigitByte(v[0]) && isDigitByte(v[1]) && isDigitByte(v[2]) && isDigitByte(v[3]) &&
		isDigitByte(v[5]) && isDigitByte(v[6]) && isDigitByte(v[8]) && isDigitByte(v[9]) {
		return true
	}
	// Angka murni/desimal/eksponen. ParseFloat menolak nama model
	// lazim ("gpt-4o", "3.5-turbo") sehingga nilai itu tetap polos.
	_, err := strconv.ParseFloat(v, 64)
	return err == nil
}

// isDigitByte melaporkan apakah b adalah digit ASCII.
func isDigitByte(b byte) bool { return b >= '0' && b <= '9' }

// perbaruiYAMLTopLevel memperbarui kunci skalar tingkat-atas (tanpa
// indentasi) di dokumen YAML yang sudah ada, mempertahankan baris lain
// apa adanya — config.yaml Goose bisa memuat blok lain milik pengguna
// (mis. extensions) yang tidak boleh dihancurkan Configure. Kunci yang
// dikelola muncul dua kali atau lebih disisakan satu (yang pertama,
// diperbarui); kunci yang belum ada ditambahkan di akhir.
// normalkanKunciYAML membuang pasangan kutip luar yang seimbang
// dari nama kunci YAML: parser YAML membaca "provider", 'provider',
// dan provider sebagai kunci yang SAMA, jadi perbandingan nama
// harus menormalkannya lebih dulu (B-372/B-373 — pasangan perbaikan
// TOML B-343). Kutip tunggal yang lolos di dalamnya ditulis ” oleh
// YAML dan dilipat kembali ke satu '. Nama tanpa kutip luar
// dikembalikan apa adanya.
func normalkanKunciYAML(nama string) string {
	if len(nama) >= 2 {
		if nama[0] == '"' && nama[len(nama)-1] == '"' {
			return nama[1 : len(nama)-1]
		}
		if nama[0] == '\'' && nama[len(nama)-1] == '\'' {
			return strings.ReplaceAll(nama[1:len(nama)-1], "''", "'")
		}
	}
	return nama
}

// barisPenandaAkhirDokumen melaporkan apakah baris ini penanda
// akhir dokumen YAML "..." pada tingkat atas: kolom 0 dan isinya
// persis "..." (diikuti akhir baris atau komentar). Penanda ini sah
// pada config satu dokumen — PyYAML menerimanya — dan penyunting
// Hermes sudah menanganinya dengan benar; penyunting bersama
// Goose/Aider disamakan di perbaruiYAMLTopLevel (B-523).
//
// B-535: sisa baris dipangkas juga dari "\r" — baris hasil pecahan
// "\n" atas berkas CRLF (bawaan penyunting Windows) menyisakan CR
// di ekornya, dan "...\r" dulu tidak dikenali sebagai penanda,
// sehingga config CRLF yang sah gagal di-Configure. Sapuan
// pencocokan baris lain di penyunting yang sama: ekstraksi kunci
// perbaruiYAMLTopLevel memakai TrimSpace (sudah membuang \r) atas
// potongan SEBELUM titik dua pertama, jadi akhir baris tidak
// pernah mencapai perbandingan kunci — fungsi ini satu-satunya
// permukaan yang peka CR.
func barisPenandaAkhirDokumen(line string) bool {
	_, ok := pecahPenandaAkhirDokumen(line)
	return ok
}

// pecahPenandaAkhirDokumen mengenali baris penanda akhir dokumen
// dan mengembalikan teks komentarnya ("" bila tak berkomentar):
// kolom 0, diawali "...", dan sisa sesudahnya — dipangkas spasi/
// tab/CR di kedua sisi — kosong atau diawali '#'. B-544: bentuk
// "...\t# selesai" (pemisah TAB antara penanda dan komentar)
// termasuk dikenali di sini — pemuat Hermes (PyYAML) menolak
// baris itu mentah-mentah (ScannerError, terbukti dengan pustaka
// sungguhan), jadi penyunting menormalkannya saat menulis (lihat
// normalkanBarisPenanda) alih-alih mewariskan berkas yang tidak
// terbaca itu apa adanya. Sisa bukan-komentar ("... abc") BUKAN
// penanda: sesudah "..." hanya komentar yang sah di baris itu.
func pecahPenandaAkhirDokumen(line string) (komentar string, ok bool) {
	if line == "" || line[0] == ' ' || line[0] == '\t' {
		return "", false
	}
	if !strings.HasPrefix(line, "...") {
		return "", false
	}
	sisa := strings.TrimRight(line[3:], " \t\r")
	if sisa == "" {
		return "", true
	}
	sisa = strings.TrimLeft(sisa, " \t")
	if strings.HasPrefix(sisa, "#") {
		return sisa, true
	}
	return "", false
}

// normalkanBarisPenanda menulis ulang baris penanda akhir dokumen
// ke bentuk kanonik "..." atau "... # komentar" (B-544): pemisah
// tab/rangkap di antara penanda dan komentarnya dilipat menjadi
// satu spasi, dan CR akhir berkas CRLF dipertahankan (bila
// pemanggil meneruskan baris mentahnya; pemanggil B-588
// meneruskan isi baris tanpa pemisah dan CR-nya hidup pada
// pemisah yang disimpan per baris). B-559:
// normalisasi ini diterapkan pada SETIAP kemunculan penanda saat
// menulis, bukan hanya yang pertama — penanda kedua+ berbentuk
// tab/tanpa-spasi yang dulu diteruskan mentah ditolak PyYAML.
// Keputusan NORMALISASI (bukan penolakan): penanda itu sendiri dikenali
// maksudnya oleh penyunting dan bentuk kanoniknya diterima semua
// pemuat — sejajar preseden pembuangan BOM B-344; menolak akan
// menghukum berkas yang satu-satunya dosa adalah tab warisan
// penyunting lain. Toleransi pemuat Goose (serde_yaml) TIDAK
// diklaim di sini — normalisasi diterapkan seragam oleh
// penyunting bersama sebelum pemuat mana pun membaca hasilnya.
func normalkanBarisPenanda(line string) string {
	komentar, ok := pecahPenandaAkhirDokumen(line)
	if !ok {
		return line
	}
	hasil := "..."
	if komentar != "" {
		hasil += " " + komentar
	}
	if strings.HasSuffix(line, "\r") {
		hasil += "\r"
	}
	return hasil
}

// pelacakSkalarYAML melacak apakah posisi pemindaian sedang
// berada DI DALAM skalar terkutip multiline YAML (B-550 — analog
// pemindai TOML B-439, untuk penyunting baris bersama Goose/Aider
// dan penyusun blok Hermes). Skalar terkutip adalah satu-satunya
// nilai YAML yang isinya boleh memuat baris kolom-0 yang
// menyerupai kunci atau penanda dokumen: penyunting baris yang
// tidak melacaknya membaca baris isi itu sebagai struktur — kunci
// terkelola "ditemukan" DI DALAM nilai string orang, atau blok
// model Hermes "ditemukan" di tengah kutipan.
//
// Skalar blok (|/>) dilacak HANYA sebagai keadaan (B-560): isinya
// terikat indentasi dan kedua penyunting sudah menghormati
// indentasi, jadi baris isinya tidak pernah mencapai kolom 0
// sebagai kunci semu — alasan B-550 itu benar untuk
// isi-sebagai-struktur. Tetapi isi-sebagai-keadaan-pelacak tidak
// ditutupnya: kutip pada posisi pembuka di isi blok yang tak
// menutup pada baris yang sama dulu MEMBUKA skalar semu yang
// menelan struktur asli sesudah blok berakhir (B-560). Kini
// pelacak mengenali pembuka skalar blok dan menahan pemindaian
// kutip selama di dalam blok; baris isinya sendiri tetap bukan
// struktur (ia menjorok).
type pelacakSkalarYAML struct {
	kutip byte // 0 di luar skalar; '"' atau '\'' di dalam
	blok  int  // -1 di luar skalar blok; bila >= 0, indentasi induk skalar blok (|/>) yang sedang berjalan
}

// lintasi memindai SATU baris dan memperbarui keadaan; nilai
// kembali true berarti baris ini DIMULAI di dalam skalar
// (seluruhnya isi nilai: bukan kunci, bukan penanda, bukan batas
// blok). Di luar skalar, kutip hanya MEMBUKA pada posisi nilai —
// awal baris, atau sesudah pemisah struktural (":" pemetaan, "-"
// daftar, "[{," aliran); di posisi lain ia huruf biasa skalar
// polos (apos dalam kata seperti "don't" tidak membuka). '#'
// yang didahului spasi/tab di luar skalar memulai komentar:
// sisa baris inert.
//
// B-560: di dalam skalar blok (|/>) baris isinya tidak dipindai
// kutip sama sekali — kutip di sana huruf isi, bukan pembuka
// skalar semu. Baris yang MENGAKHIRI blok (tak-kosong dan tidak
// menjorok lebih dalam dari induknya) adalah baris struktural:
// ia dipindai normal dengan keadaan di luar skalar, jadi nilai
// kembali false untuknya walau keadaan blok masih aktif saat
// baris itu dimulai.
func (p *pelacakSkalarYAML) lintasi(line string) bool {
	mulaiDalam := p.kutip != 0
	if p.kutip == 0 && p.blok >= 0 {
		if strings.TrimSpace(line) == "" || lebarIndentasiYAML(line) > p.blok {
			return true
		}
		p.blok = -1
	}
	for i := 0; i < len(line); i++ {
		c := line[i]
		switch p.kutip {
		case '"':
			if c == '\\' {
				i++ // lewati karakter yang di-escape
			} else if c == '"' {
				p.kutip = 0
			}
			continue
		case '\'':
			if c == '\'' {
				if i+1 < len(line) && line[i+1] == '\'' {
					i++ // '' = apos yang di-escape
				} else {
					p.kutip = 0
				}
			}
			continue
		}
		if c == '#' && (i == 0 || line[i-1] == ' ' || line[i-1] == '\t') {
			return mulaiDalam
		}
		if c == '"' || c == '\'' {
			if kutipMembukaYAML(line, i) {
				p.kutip = c
			}
		}
	}
	// Baris ini dapat MEMBUKA skalar blok bila berbentuk
	// "kunci: |" atau "- |" (B-560); pembuka hanya dikenali di
	// luar skalar terkutip.
	if p.kutip == 0 {
		if induk, ok := awalSkalarBlokYAML(line); ok {
			p.blok = induk
		}
	}
	return mulaiDalam
}

// hurufTokenJangkarYAML melaporkan apakah c boleh menjadi huruf
// nama jangkar/tag YAML (himpunan yang sama dengan
// pisahJangkarHermes: huruf, digit, '-' dan '_').
func hurufTokenJangkarYAML(c byte) bool {
	return c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-' || c == '_'
}

// kutipMembukaYAML melaporkan apakah tanda kutip pada posisi i
// di baris line MEMBUKA skalar terkutip (B-611): kutip hanya
// membuka pada posisi nilai — awal baris, atau sesudah pemisah
// struktural (":" pemetaan, "-" daftar, "[{," aliran) — atau
// sesudah jangkar/tag (&nama/!tag/!!str) yang sendiri duduk
// pada posisi nilai ("model: &j \"x\"", "model: !!str 'x'").
// Tanpa cabang jangkar/tag ini, pelacak buta terhadap skalar
// terkutip berjangkar: baris lanjutannya dibaca sebagai
// struktur. Di posisi lain kutip adalah huruf biasa skalar
// polos (apos dalam kata seperti "don't" tidak membuka, dan
// kutip sesudah kata polos — 'la "x"' — tidak membuka).
// Dipakai bersama oleh pelacakSkalarYAML.lintasi dan
// pindaiTabBarisYAML supaya keduanya sepakat.
func kutipMembukaYAML(line string, i int) bool {
	j := i - 1
	for j >= 0 && (line[j] == ' ' || line[j] == '\t') {
		j--
	}
	if j < 0 {
		return true
	}
	if line[j] == ':' || line[j] == '-' || line[j] == '[' || line[j] == '{' || line[j] == ',' {
		return true
	}
	if !hurufTokenJangkarYAML(line[j]) {
		return false
	}
	k := j
	for k >= 0 && hurufTokenJangkarYAML(line[k]) {
		k--
	}
	if k < 0 || (line[k] != '&' && line[k] != '!') {
		return false
	}
	for line[k] == '!' && k-1 >= 0 && line[k-1] == '!' {
		k-- // tag "!!str": token diawali dua '!'
	}
	m := k - 1
	for m >= 0 && (line[m] == ' ' || line[m] == '\t') {
		m--
	}
	if m < 0 {
		return true
	}
	return line[m] == ':' || line[m] == '-' || line[m] == '[' || line[m] == '{' || line[m] == ','
}

// lewatiJangkarTagYAML membuang awalan jangkar (&nama) dan tag
// (!.../!!str) — masing-masing diikuti spasi/tab — dari sisa
// nilai YAML, supaya pengenal bentuk nilai (blok, aliran,
// kutip) melihat nilai sebenarnya ("&j |" adalah skalar blok,
// "&j \"x\"" adalah skalar terkutip). Mengembalikan "" bila
// sisa hanya berisi jangkar/tag tanpa nilai.
func lewatiJangkarTagYAML(sisa string) string {
	for {
		sisa = strings.TrimLeft(sisa, " \t")
		if strings.HasPrefix(sisa, "&") || strings.HasPrefix(sisa, "!") {
			j := strings.IndexAny(sisa, " \t")
			if j < 0 {
				return ""
			}
			sisa = sisa[j:]
			continue
		}
		return sisa
	}
}

// awalSkalarBlokYAML melaporkan apakah baris ini MEMBUKA skalar
// blok YAML (|/>) dan indentasi induknya (B-560): pemetaan
// "kunci: |" (kunci boleh terkutip, nilai boleh membawa jangkar/
// tag — "kunci: &j |" — indikator chomping +/-, indikator
// indentasi 1-9, dan komentar) atau item urutan "- |". Nilai
// yang hanya diawali '|' tetapi berlanjut huruf lain ("|teks")
// adalah skalar polos, bukan pembuka blok. Baris kosong/komentar
// dan baris tanpa pemisah nilai bukan pembuka.
func awalSkalarBlokYAML(line string) (induk int, ok bool) {
	trim := strings.TrimSpace(line)
	if trim == "" || strings.HasPrefix(trim, "#") {
		return -1, false
	}
	induk = lebarIndentasiYAML(line)
	sisa := line[induk:]
	// Item urutan "- |" / "- > ...": induknya indentasi garis '-'.
	// B-611: nilai boleh membawa jangkar/tag ("- &j |").
	if strings.HasPrefix(sisa, "-") && (len(sisa) == 1 || sisa[1] == ' ' || sisa[1] == '\t') {
		return induk, akhirSkalarBlokYAML(lewatiJangkarTagYAML(sisa[1:]))
	}
	// Kunci terkutip di awal ("kunci: x": |): lewati sampai
	// penutupnya — ':' di dalamnya bukan pemisah nilai — lalu
	// pemisah ':' harus langsung mengikuti (boleh berjarak
	// spasi). Tanpa cabang ini, ':' di dalam kunci terkutip
	// yang diikuti spasi salah dibaca sebagai pemisah.
	if sisa[0] == '"' || sisa[0] == '\'' {
		q := sisa[0]
		j := 1
		for j < len(sisa) {
			if q == '"' && sisa[j] == '\\' {
				j += 2
				continue
			}
			if sisa[j] == q {
				if q == '\'' && j+1 < len(sisa) && sisa[j+1] == '\'' {
					j += 2
					continue
				}
				break
			}
			j++
		}
		if j >= len(sisa) {
			return -1, false // kunci terkutip tak tertutup
		}
		sisa = strings.TrimLeft(sisa[j+1:], " \t")
		if !strings.HasPrefix(sisa, ":") {
			return -1, false
		}
		return induk, akhirSkalarBlokYAML(lewatiJangkarTagYAML(sisa[1:]))
	}
	// Cari ':' pemisah nilai: yang diikuti spasi/tab/akhir baris.
	idx := -1
	for k := 0; k < len(sisa); k++ {
		if sisa[k] != ':' {
			continue
		}
		if k+1 >= len(sisa) || sisa[k+1] == ' ' || sisa[k+1] == '\t' {
			idx = k
			break
		}
	}
	if idx <= 0 {
		return -1, false
	}
	// B-611: nilai boleh membawa jangkar/tag ("kunci: &j |").
	return induk, akhirSkalarBlokYAML(lewatiJangkarTagYAML(sisa[idx+1:]))
}

// akhirSkalarBlokYAML melaporkan apakah nilai (sesudah "kunci:"
// atau "-") adalah indikator skalar blok: '|' atau '>' diikuti
// paling banyak satu indikator chomping (+/-) dan satu indikator
// indentasi (angka 1-9), dalam urutan mana pun, lalu akhir baris
// atau komentar.
func akhirSkalarBlokYAML(nilai string) bool {
	if nilai == "" || (nilai[0] != '|' && nilai[0] != '>') {
		return false
	}
	sisa := nilai[1:]
	for k := 0; k < 2; k++ {
		if sisa == "" {
			break
		}
		if sisa[0] == '+' || sisa[0] == '-' {
			sisa = sisa[1:]
		} else if sisa[0] >= '1' && sisa[0] <= '9' {
			sisa = sisa[1:]
		} else {
			break
		}
	}
	sisa = strings.TrimLeft(sisa, " \t")
	return sisa == "" || strings.HasPrefix(sisa, "#")
}

// pelacakSkalarBaruYAML membuat pelacak dalam keadaan awal:
// di luar skalar terkutip maupun skalar blok. Konstruktor ini
// WAJIB dipakai, bukan literal struct kosong — nilai nol blok
// (0) akan salah dibaca sebagai "di dalam skalar blok berinduk
// 0", sedangkan keadaan awal adalah -1 (di luar blok).
func pelacakSkalarBaruYAML() *pelacakSkalarYAML {
	return &pelacakSkalarYAML{blok: -1}
}

// petaDalamSkalarYAML memindai seluruh baris sekali dan
// mengembalikan, per indeks, apakah baris itu DIMULAI di dalam
// skalar terkutip multiline ATAU skalar blok (lihat
// pelacakSkalarYAML).
func petaDalamSkalarYAML(baris []string) []bool {
	p := pelacakSkalarBaruYAML()
	dalam := make([]bool, len(baris))
	for i, l := range baris {
		dalam[i] = p.lintasi(l)
	}
	return dalam
}

// pisahNilaiBarisYAML memisah baris pemetaan tingkat-atas
// ("kunci: nilai") menjadi bagian nilainya; kunci boleh
// terkutip ("kunci": ...) — ':' di dalam kunci terkutip bukan
// pemisah. Mengembalikan ok=false bila baris ini bukan
// pemetaan tingkat-atas (menjorok, tanpa pemisah ':', atau
// kunci terkutipnya tak tertutup). Dipakai panjangSegmenNilaiYAML
// untuk menemukan nilai yang dibuka satu baris kunci.
func pisahNilaiBarisYAML(line string) (nilai string, ok bool) {
	if line == "" || line[0] == ' ' || line[0] == '\t' {
		return "", false
	}
	sisa := line
	if sisa[0] == '"' || sisa[0] == '\'' {
		q := sisa[0]
		j := 1
		for j < len(sisa) {
			if q == '"' && sisa[j] == '\\' {
				j += 2
				continue
			}
			if sisa[j] == q {
				if q == '\'' && j+1 < len(sisa) && sisa[j+1] == '\'' {
					j += 2
					continue
				}
				break
			}
			j++
		}
		if j >= len(sisa) {
			return "", false
		}
		sisa = strings.TrimLeft(sisa[j+1:], " \t")
		if !strings.HasPrefix(sisa, ":") {
			return "", false
		}
		return sisa[1:], true
	}
	for k := 0; k < len(sisa); k++ {
		if sisa[k] != ':' {
			continue
		}
		if k+1 >= len(sisa) || sisa[k+1] == ' ' || sisa[k+1] == '\t' {
			return sisa[k+1:], true
		}
	}
	return "", false
}

// kolomPemetaanPolosYAML melaporkan apakah baris memuat titik
// dua pemetaan (':' yang diikuti spasi/tab/akhir baris):
// di dalam skalar polos, ':' seperti itu adalah indikator
// pemetaan, bukan isi — baris itu BUKAN lanjutan nilai polos
// yang sah (terbukti oracle PyYAML: "mapping values are not
// allowed here"). ':' yang tidak diikuti pemisah ("ma:b")
// adalah isi polos biasa.
func kolomPemetaanPolosYAML(line string) bool {
	for i := 0; i < len(line); i++ {
		if line[i] != ':' {
			continue
		}
		if i+1 >= len(line) || line[i+1] == ' ' || line[i+1] == '\t' {
			return true
		}
	}
	return false
}

// panjangSegmenNilaiYAML mengembalikan jumlah baris yang dipakai
// NILAI yang dibuka baris baris[awal] — baris pembuka dihitung
// 1, ditambah baris-baris lanjutannya. Ini obat opsi (a) B-611:
// penulis tingkat-atas (dan header skalar Hermes) memperlakukan
// baris lanjutan skalar multiline sebagai SATU segmen dengan
// baris pembukanya, sejajar logika segmen saringIsiBlokHermes —
// sehingga baris pembuka terkelola yang ditulis ulang membuang/
// mengganti seluruh nilai multiline itu, bukan menyisakan baris
// yatim. Penentuan segmennya mandiri atas teks baris (tidak
// bergantung pada peta `dalam` pemanggil): kutip berjangkar pun
// terlacak, karena pelacak bersama baru mengenalinya sesudah
// perbaikan B-611 ini (kutipMembukaYAML).
//
// Bentuk yang dikenali (semua terbukti oracle PyYAML):
//   - terkutip ("..."/'...'): lanjutan adalah baris-baris yang
//     dimulai di dalam kutip, sampai baris penutupnya — di kolom
//     berapa pun, termasuk baris kosong/mirip-komentar.
//   - polos: lanjutan adalah baris-baris menjorok SPASI yang
//     bukan komentar dan bukan pemetaan; baris kosong di
//     antaranya ikut terlipat, baris kosong di ekor tidak
//     dihitung (pemisah antarbagian, bukan isi).
//   - blok (|/>): lanjutan adalah baris kosong atau baris yang
//     menjorok lebih dalam dari induknya (sudah mencakup baris
//     kosong dan baris komentar-isi).
//   - aliran ([...]/{...}): lanjutan sampai kurungnya seimbang,
//     dengan string terkutip dan komentar dihormati.
//   - jangkar (&nama) dan tag (!.../!!str) di depan nilai
//     dilewati sebelum klasifikasi bentuknya.
//
// Batas yang DISENGAJA (fail-closed, bukan perbaikan senyap):
// nilai yang tidak pernah menutup — kutip tak-tertutup, aliran
// tak-tertutup — mengembalikan 1, supaya penulis membiarkan
// baris yatimnya dan verifikasi menolak berkas tak-sah itu
// secara jujur, bukan "memperbaikinya" dengan membuang isi
// pengguna sampai EOF. Begitu pula lanjutan polos yang BUKAN
// lanjutan sah menurut PyYAML: kolom-0, menjorok tab, baris
// komentar-di-sela, komentar-akhir pada baris pembuka (komentar
// mengakhiri nilai polos), dan baris yang memuat titik dua
// pemetaan — semuanya mengakhiri segmen di situ.
func panjangSegmenNilaiYAML(baris []string, awal int) int {
	if awal < 0 || awal >= len(baris) {
		return 1
	}
	nilai, ok := pisahNilaiBarisYAML(baris[awal])
	if !ok {
		return 1
	}
	sisa := lewatiJangkarTagYAML(nilai)
	if sisa == "" || sisa[0] == '#' {
		return 1 // tanpa nilai, atau hanya komentar: pemetaan/nul
	}
	// Skalar blok: lanjutannya adalah baris kosong atau baris
	// yang menjorok lebih dalam dari induknya (aturan yang sama
	// dengan pelacakSkalarYAML, dihitung langsung supaya jangkar
	// di depan indikator blok tidak mengaburkannya).
	if (sisa[0] == '|' || sisa[0] == '>') && akhirSkalarBlokYAML(sisa) {
		induk := lebarIndentasiYAML(baris[awal])
		n := 1
		for j := awal + 1; j < len(baris); j++ {
			l := baris[j]
			if strings.TrimSpace(l) == "" || lebarIndentasiYAML(l) > induk {
				n++
				continue
			}
			break
		}
		return n
	}
	// Skalar terkutip: lanjutan sampai kutip penutupnya — dipindai
	// langsung dari tanda kutip pembuka (bukan lewat pelacak,
	// yang menilai posisi pembuka dari baris utuh).
	if sisa[0] == '"' || sisa[0] == '\'' {
		q := sisa[0]
		tutup := func(teks string, dari int) bool {
			for i := dari; i < len(teks); i++ {
				c := teks[i]
				if q == '"' {
					if c == '\\' {
						i++
					} else if c == '"' {
						return true
					}
					continue
				}
				if c == '\'' {
					if i+1 < len(teks) && teks[i+1] == '\'' {
						i++
					} else {
						return true
					}
				}
			}
			return false
		}
		if tutup(sisa, 1) {
			return 1 // menutup pada baris pembuka
		}
		for j := awal + 1; j < len(baris); j++ {
			if tutup(baris[j], 0) {
				return j - awal + 1
			}
		}
		return 1 // tak pernah menutup: jangan telan sampai EOF
	}
	// Koleksi aliran: lanjutan sampai kurungnya seimbang.
	if sisa[0] == '[' || sisa[0] == '{' {
		kedalaman := 0
		var kutip byte
		pindai := func(teks string) bool {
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
				if c == '#' && (i == 0 || teks[i-1] == ' ' || teks[i-1] == '\t') {
					return kedalaman == 0 // sisa baris komentar
				}
				switch c {
				case '"', '\'':
					kutip = c
				case '[', '{':
					kedalaman++
				case ']', '}':
					kedalaman--
					if kedalaman <= 0 {
						return true
					}
				}
			}
			return kedalaman == 0
		}
		if pindai(sisa) {
			return 1
		}
		for j := awal + 1; j < len(baris); j++ {
			if pindai(baris[j]) {
				return j - awal + 1
			}
		}
		return 1 // tak pernah tertutup: jangan telan sampai EOF
	}
	// Skalar polos: komentar mengakhiri nilai pada baris pembuka.
	for i := 0; i < len(sisa); i++ {
		if sisa[i] == '#' && (i == 0 || sisa[i-1] == ' ' || sisa[i-1] == '\t') {
			return 1
		}
	}
	if sisa[0] == '*' {
		return 1 // alias satu token
	}
	n := 1
	for j := awal + 1; j < len(baris); j++ {
		l := baris[j]
		if strings.TrimSpace(l) == "" {
			continue // baris kosong: lipatan di dalam nilai
		}
		if strings.HasPrefix(strings.TrimSpace(l), "#") {
			break // baris komentar mengakhiri skalar polos
		}
		if l[0] != ' ' || kolomPemetaanPolosYAML(l) {
			break // kolom-0, menjorok tab, atau titik dua pemetaan
		}
		n = j - awal + 1 // baris kosong di ekor tidak dihitung
	}
	return n
}

// pindaiJangkarKunciYAML memindai dokumen masukan sampai penanda
// akhir dokumen dan mengembalikan jangkar PERTAMA yang terpasang
// pada tiap kunci terkelola (B-551): jangkar bisa duduk di
// kemunculan mana pun — termasuk duplikat yang akan dibuang —
// dan menjatuhkannya saat baris terkelola diganti membuat alias
// *nama di tempat lain menggantung ("unknown anchor") dan
// Configure gagal di verifikasi atas config yang sah.
func pindaiJangkarKunciYAML(existing string, dikelola map[string]bool) map[string]string {
	hasil := map[string]string{}
	// B-588: pecah pada pemisah garis YAML — jangkar pada kunci
	// terkelola yang terselundup pemisah tersembunyi wajib
	// terlihat, sama seperti kuncinya.
	baris := pecahBarisYAML(existing)
	dalam := petaDalamSkalarYAML(baris)
	for i, line := range baris {
		if dalam[i] {
			continue
		}
		if barisPenandaAkhirDokumen(line) {
			break
		}
		if line == "" || line[0] == ' ' || line[0] == '\t' || line[0] == '#' {
			continue
		}
		idx := strings.Index(line, ":")
		if idx <= 0 {
			continue
		}
		kunci := normalkanKunciYAML(strings.TrimSpace(line[:idx]))
		if kunci == "" || !dikelola[kunci] || hasil[kunci] != "" {
			continue
		}
		// B-699: jangkar boleh berdiri SESUDAH tag (`!!str &gm`) —
		// pemanen wajib sadar-tag seperti namaJangkarAwalanNilaiYAML
		// (B-688) pada sub-kunci Hermes; pisahJangkarHermes hanya
		// mengenali jangkar di posisi pertama, jadi urutan
		// tag→jangkar tidak terpahat (alias menggantung, atau —
		// tanpa alias — jangkar hilang SENYAP; kelas B-551).
		if j := namaJangkarAwalanNilaiYAML(strings.TrimSpace(line[idx+1:])); j != "" {
			hasil[kunci] = j
		}
	}
	return hasil
}

// B-634 (BATAS SAH — tanpa perubahan perilaku): penggantian
// nilai terkelola secara inheren MEMBUANG nilai lama apa pun
// kesahihannya. Bila satu-satunya ketidak-sahan berkas terletak
// di dalam nilai kunci terkelola yang fungsi ini ganti utuh
// (mis. tag verbatim, "..." di dalam aliran/kutip terkelola,
// VT/FF di dalam kutip terkelola), Configure sukses dan
// mengeluarkan berkas yang sah — tanpa pernah menyebut bahwa
// masukannya ditolak pemuat tujuan. Itu konsekuensi persis
// dari "ganti segmen terkelola utuh", bukan kebutaan umum:
// ketidak-sahan yang sama di kunci TAK-terkelola tetap ditolak
// jujur oleh verifikasi (lihat test kontrol B-634). Menolak
// di muka akan mengembalikan penolakan palsu kelas B-611 untuk
// berkas yang satu-satunya cacatnya adalah nilai lama yang
// memang hendak diganti.
//
// B-635: baris BARU yang ditulis fungsi ini (kunci yang belum
// tertulis — ditempel di akhir atau disisipkan sebelum penanda
// "...") memakai pemisah DOMINAN berkas asal, bukan "\n"
// baku. Baris yang diganti di tempat tetap mewarisi pemisah
// asalnya sendiri (B-588/B-544). Keputusan atas pemisah
// tersembunyi pada baris yang diganti: bila pemisah asal baris
// itu sendiri pemisah tersembunyi (mis. LS), baris pengganti
// berakhiran pemisah itu sementara sisanya CRLF — pelestarian
// pemisah asal per B-588, BUKAN campuran yang diperbaiki
// B-635; menormalkannya ke dominan akan membalik prinsip
// B-588.
func perbaruiYAMLTopLevel(existing string, pairs [][2]string) string {
	// B-344: BOM di awal dokumen dibuang lebih dulu, sama seperti
	// jalur TOML (B-310). TrimSpace tidak membuang BOM, jadi kunci
	// pertama ber-BOM tidak pernah cocok dengan nama polosnya —
	// baris lamanya tertinggal dan pasangan baru ditambahkan di
	// akhir: kunci ganda di config Goose/Aider pengguna.
	existing = strings.TrimPrefix(existing, "\ufeff")
	dikelola := make(map[string]bool, len(pairs))
	nilai := make(map[string]string, len(pairs))
	for _, p := range pairs {
		dikelola[p[0]] = true
		nilai[p[0]] = p[1]
	}
	tertulis := make(map[string]bool, len(pairs))
	// B-551: jangkar yang terpasang pada baris kunci terkelola
	// (kemunculan mana pun) dipertahankan pada baris pengganti.
	jangkar := pindaiJangkarKunciYAML(existing, dikelola)
	tulisBaris := func(kunci string) string {
		if j := jangkar[kunci]; j != "" {
			return kunci + ": &" + j + " " + yamlKutip(nilai[kunci])
		}
		return kunci + ": " + yamlKutip(nilai[kunci])
	}
	// B-588: pecah pada pemisah garis YAML, bukan hanya "\n" —
	// baris tersembunyi (CR/NEL/LS/PS) menjadi baris sendiri yang
	// dipertahankan: kunci pengguna yang terselundup di baris
	// yang ditulis-ulang/dibuang tidak lagi hilang senyap, dan
	// kunci terkelola terselundup ditulis ulang di tempat (bukan
	// diduplikasi di akhir). Pemisah tiap baris disimpan agar
	// akhir baris asal dipertahankan (CRLF tetap CRLF, B-544).
	baris := pecahBarisBerpemisaahYAML(existing)
	// B-635: pemisah garis baris-baris BARU (tempel/sisip) di
	// bawah — pemisah dominan berkas asal.
	pem := pemisahDominanYAML(baris)
	var out []barisYAML
	// B-523: posisi baris penanda akhir dokumen "..." di out, atau
	// -1 bila tidak ada. Sesudah penanda, tidak ada lagi isi dokumen:
	// baris-baris diteruskan utuh tanpa dibaca sebagai kunci, dan
	// kunci terkelola yang belum tertulis disisipkan SEBELUM
	// penanda — versi lama menempelkannya di akhir teks, yaitu DI
	// LUAR dokumen, sehingga verifikasi urai gagal ("hasil sunting
	// YAML tidak terurai") atas config satu dokumen yang sah.
	indeksPenanda := -1
	// B-550: baris yang dimulai DI DALAM skalar terkutip multiline
	// adalah isi nilai, bukan struktur — tidak dibaca sebagai
	// kunci maupun penanda. B-560: baris isi skalar blok juga
	// bukan struktur (lihat pelacakSkalarYAML).
	// B-611: isi baris tanpa pemisah dipakai penentuan segmen
	// nilai (panjangSegmenNilaiYAML) — baris lanjutan nilai
	// terkelola yang ditulis ulang/dibuang.
	teks := teksBarisYAML(baris)
	pelacak := pelacakSkalarBaruYAML()
	lewati := 0 // sisa baris segmen nilai terkelola yang dibuang
	for idx, b := range baris {
		line := b.teks
		if lewati > 0 {
			// B-611: baris lanjutan nilai terkelola yang ditulis
			// ulang/dibuang — buang, tetapi pelacak tetap
			// dimajukan supaya keadaan skalar sesudah segmen
			// tetap benar (kutip/blok yang menutup di baris
			// ini tidak boleh menelan struktur sesudahnya).
			// Cabang ini mendahului cabang penanda: baris
			// mirip-penanda DI DALAM nilai terkutip adalah isi
			// string, bukan penanda akhir dokumen.
			pelacak.lintasi(line)
			lewati--
			continue
		}
		if indeksPenanda >= 0 {
			// B-559: penanda kedua+ DINORMALISASI juga — cabang
			// ini dulu meneruskan baris sesudah penanda pertama
			// apa adanya, sehingga bentuk tab/tanpa-spasi
			// tertulis mentah dan ditolak PyYAML. Pelacak tetap
			// dimajukan di sini supaya baris mirip-penanda yang
			// berada DI DALAM skalar (isi string pengguna) tidak
			// ikut ditulis ulang.
			if !pelacak.lintasi(line) && barisPenandaAkhirDokumen(line) {
				out = append(out, barisYAML{teks: normalkanBarisPenanda(line), pem: b.pem})
			} else {
				out = append(out, b)
			}
			continue
		}
		if pelacak.lintasi(line) {
			out = append(out, b)
			continue
		}
		if barisPenandaAkhirDokumen(line) {
			indeksPenanda = len(out)
			// B-544/B-559: penanda ditulis dalam bentuk kanoniknya
			// (tiap kemunculan, bukan hanya pertama).
			out = append(out, barisYAML{teks: normalkanBarisPenanda(line), pem: b.pem})
			continue
		}
		kunci := ""
		if line != "" && line[0] != ' ' && line[0] != '\t' && line[0] != '#' {
			if i := strings.Index(line, ":"); i > 0 {
				// B-373: kunci yang dikutip ("GOOSE_PROVIDER": ...)
				// dinormalkan sebelum dibandingkan — parser YAML
				// membacanya sebagai kunci yang sama, tetapi
				// perbandingan mentah melewatkannya sehingga baris
				// lama tertinggal dan pasangan baru ditambahkan:
				// kunci ganda yang bacaan efektifnya bergantung
				// parser. Baris yang cocok ditulis ulang tanpa
				// kutip (bentuk kanonik keluaran fungsi ini).
				kunci = normalkanKunciYAML(strings.TrimSpace(line[:i]))
			}
		}
		if kunci != "" && dikelola[kunci] {
			// B-611: nilai multiline yang dibuka baris ini
			// (terkutip/polos/blok/aliran) adalah SATU segmen
			// dengan baris pembukanya — baris lanjutannya
			// dibuang bersama baris pembuka yang ditulis ulang
			// (atau duplikatnya), supaya tidak tertinggal
			// sebagai baris yatim yang ditolak verifikasi.
			segmen := panjangSegmenNilaiYAML(teks, idx)
			if tertulis[kunci] {
				lewati = segmen - 1
				continue // duplikat kunci terkelola: buang segmen
			}
			tertulis[kunci] = true
			// Baris pengganti mewarisi pemisah baris lamanya.
			out = append(out, barisYAML{teks: tulisBaris(kunci), pem: b.pem})
			lewati = segmen - 1
			continue
		}
		out = append(out, b)
	}
	var belum []barisYAML
	for _, p := range pairs {
		if !tertulis[p[0]] {
			belum = append(belum, barisBaruYAMLDenganPemisah(tulisBaris(p[0]), pem))
		}
	}
	if indeksPenanda >= 0 && len(belum) > 0 {
		// B-523: sisipkan kunci yang belum tertulis SEBELUM penanda
		// akhir dokumen; penanda tetap baris penutup dokumen.
		sisip := make([]barisYAML, 0, len(out)+len(belum))
		sisip = append(sisip, out[:indeksPenanda]...)
		sisip = append(sisip, belum...)
		sisip = append(sisip, out[indeksPenanda:]...)
		hasil := sambungBarisBerpemisaahYAML(sisip)
		if hasil != "" && !berakhirDenganPemisahGarisYAML(hasil) {
			hasil += pem
		}
		return hasil
	}
	hasil := sambungBarisBerpemisaahYAML(out)
	for _, b := range belum {
		if hasil != "" && !berakhirDenganPemisahGarisYAML(hasil) {
			hasil += pem
		}
		hasil += b.teks + b.pem
	}
	if hasil != "" && !berakhirDenganPemisahGarisYAML(hasil) {
		hasil += pem
	}
	return hasil
}

// shellQuote mengutip nilai environment untuk shell POSIX tanpa membuka ruang
// ekspansi command, variabel, atau pemutusan perintah.
func shellQuote(value string) (string, error) {
	if strings.ContainsAny(value, "\x00\r\n") {
		return "", fmt.Errorf("nilai environment memuat karakter terlarang")
	}
	return "'" + strings.ReplaceAll(value, "'", `'"'"'`) + "'", nil
}

// kunciMapTerurut mengembalikan kunci map dalam urutan abjad yang
// deterministik (B-281): iterasi map Go bersifat acak, sehingga
// berkas yang disusun dari map yang sama bisa berbeda byte antar
// dua lari identik — diff berisik dan uji idempotensi byte gagal
// sesekali. Pola yang sama sudah dipakai susunKontenKeyEnv.
func kunciMapTerurut(vars map[string]string) []string {
	kunci := make([]string, 0, len(vars))
	for k := range vars {
		kunci = append(kunci, k)
	}
	sort.Strings(kunci)
	return kunci
}

// buildSnippet menyusun teks export shell untuk terminal.
func (m *Manager) buildSnippet(vars map[string]string) string {
	var sb strings.Builder
	for _, k := range kunciMapTerurut(vars) {
		v := vars[k]
		quoted, err := shellQuote(v)
		if err != nil {
			continue
		}
		sb.WriteString(fmt.Sprintf("export %s=%s\n", k, quoted))
	}
	return strings.TrimRight(sb.String(), "\n")
}

// diawaliShebangBash melaporkan apakah baris PERTAMA berkas
// adalah shebang bash (B-736): "#!/bin/bash" persis, atau
// diikuti spasi/tab lalu argumen ("#!/bin/bash -e"); CR penutup
// baris pada berkas CRLF ditoleransi. Jalur lain yang kebetulan
// berawalan sama ("#!/bin/bashrc") BUKAN shebang bash dan tidak
// dihitung — berkas semacam itu menempuh cabang tempel-header
// B-704 seperti berkas tanpa shebang lain.
func diawaliShebangBash(konten string) bool {
	baris := konten
	if idx := strings.Index(baris, "\n"); idx >= 0 {
		baris = baris[:idx]
	}
	baris = strings.TrimSuffix(baris, "\r")
	return baris == "#!/bin/bash" ||
		strings.HasPrefix(baris, "#!/bin/bash ") ||
		strings.HasPrefix(baris, "#!/bin/bash\t")
}

// sudahMemuatKeyEnv melaporkan apakah isi skrip SUDAH memuat
// baris pemuat key.env SUNGGUHAN: sebuah perintah source/titik
// yang benar-benar memuat berkas .routex/key.env saat skrip
// dijalankan. Penyebutan string "key.env" di tempat lain —
// komentar, nilai ekspor, catatan migrasi — BUKAN pemuat:
// gerbang substring lama tertipu penyebutan semacam itu
// sehingga baris pemuat tak pernah terpasang tetapi Configure
// melaporkan sukses (sukses-tanpa-fungsi, B-743). Sejak Fase
// 39 (B-747…B-751) penilaiannya adalah PENILAIAN ARGUMEN atas
// tokenisasi shell utuh — lihat penilai_pemuat.go untuk model
// dan keputusan sadarnya.
func sudahMemuatKeyEnv(konten string) bool {
	return skripMemuatKeyEnv(konten)
}

// barisMemuatKeyEnv menilai SATU baris sebagai fragmen skrip
// dengan penilai yang sama (dipakai penilaian per baris di
// test). Baris pemeriksa keberadaan semata ("if [ -f ... ]")
// tanpa perintah muat tidak dihitung — pemuat yang hilang
// separuh tetap diperbaiki.
func barisMemuatKeyEnv(baris string) bool {
	return skripMemuatKeyEnv(baris)
}

// syncGlobalEnvScript memperbarui berkas skrip lingkungan terpadu ~/.routex/cli-env.sh.
func (m *Manager) syncGlobalEnvScript(homeDir string, tool ToolDef, vars map[string]string) error {
	if homeDir == "" {
		return nil
	}

	routexDir := filepath.Join(homeDir, ".routex")
	if err := os.MkdirAll(routexDir, 0755); err != nil {
		return err
	}

	envFile := filepath.Join(routexDir, "cli-env.sh")

	// Baca konten lama jika ada. B-494: lewat bacaReguler — cli-env.sh
	// adalah berkas milik Route-X sendiri yang dibaca pada SETIAP
	// Configure; FIFO di jalurnya menggantungkan Configure sambil
	// memegang mutex manajer. Berkas khusus ditolak bernama di sini
	// (tulisAtomik di bawah juga akan menolaknya, tetapi gagal di
	// baca lebih jujur daripada membangun konten pengganti dulu).
	var existing string
	if data, err := bacaReguler(envFile); err == nil {
		existing = string(data)
	} else if errors.Is(err, errBerkasKhusus) {
		// B-1592: penolakan berkas khusus adalah keadaan berkas milik
		// pengguna yang bisa ia perbaiki dari pesannya — kelas validasi
		// (B-1547), bukan 500 generik. Sentinel dipertahankan di titik
		// produksi (bacaReguler) karena pemanggil membedakan perilaku
		// darinya; konversi jenis terjadi di sini, di batas penerusan.
		return &ValidationError{Message: err.Error()}
	}

	header := "#!/bin/bash\n# Route-X Personal AI Gateway - CLI Environments\n# Muat skrip ini dengan: source ~/.routex/cli-env.sh\n\nif [ -f \"$HOME/.routex/key.env\" ]; then\n    . \"$HOME/.routex/key.env\"\nfi\n\n"
	if existing == "" {
		existing = header
	} else if !diawaliShebangBash(existing) {
		// B-704: berkas ADA tetapi tidak berawalan shebang bash
		// (dibuat tangan tanpa shebang, terpotong, atau ditulis
		// tool lain): isinya adalah isi PENGGUNA — header
		// ditempel DI ATASNYA, bukan menggantikannya. Versi
		// lama memakai cabang ini untuk mengganti SELURUH isi
		// secara senyap (Configure sukses, ekspor pengguna
		// hilang tanpa catatan).
		existing = header + existing
	} else if !sudahMemuatKeyEnv(existing) {
		// B-736: berkas berawalan shebang bash tetapi pemuat
		// key.env belum terpasang — ganti SELURUH baris shebang
		// pertamanya dengan header kanonis. Versi lama mengganti
		// teks persis "#!/bin/bash\n", yang meleset pada dua
		// varian sah — shebang berargumen ("#!/bin/bash -e") dan
		// shebang ber-CRLF ("#!/bin/bash\r\n") — sehingga
		// penggantiannya no-op SENYAP: isi lama lestari, tetapi
		// pemuat key.env tak pernah terpasang sementara
		// Configure melaporkan sukses (sukses-tanpa-fungsi).
		// B-743: keputusan "belum terpasang" diuji terhadap
		// baris pemuat SUNGGUHAN (sudahMemuatKeyEnv), bukan
		// keberadaan substring "key.env" di mana pun — gerbang
		// substring tertipu penyebutan di komentar/nilai ekspor
		// dan mengulangi no-op senyap yang sama pada cabang ini.
		if idx := strings.Index(existing, "\n"); idx >= 0 {
			existing = header + existing[idx+1:]
		} else {
			// Berkas hanya berisi baris shebang itu sendiri.
			existing = header
		}
	}

	markerStart := fmt.Sprintf("# --- BEGIN ROUTE-X %s ---", strings.ToUpper(tool.ID))
	markerEnd := fmt.Sprintf("# --- END ROUTE-X %s ---", strings.ToUpper(tool.ID))

	adaSeksi := strings.Contains(existing, markerStart) && strings.Contains(existing, markerEnd)

	newContent := ""
	if len(vars) == 0 {
		// B-1587: tool yang menyumbang NOL baris env (opencode/
		// crush/cline sesudah B-1585) tidak meninggalkan pasangan
		// penanda seksi kosong di cli-env.sh — penanda tanpa isi
		// menyiratkan seksi yang sebenarnya tidak ada. Seksi lama
		// dari tulisan gaya lama dibersihkan sekalian (penanda
		// DAN isinya) supaya tidak tertinggal sebagai baris basi;
		// seksi tool lain di berkas yang sama tidak disentuh.
		newContent = existing
		if adaSeksi {
			before := existing[:strings.Index(existing, markerStart)]
			after := existing[strings.Index(existing, markerEnd)+len(markerEnd):]
			if strings.HasSuffix(before, "\n") && strings.HasPrefix(after, "\n") {
				after = after[1:]
			}
			newContent = before + after
		}
	} else {
		var block strings.Builder
		block.WriteString(markerStart + "\n")
		for _, k := range kunciMapTerurut(vars) {
			v := vars[k]
			quoted, err := shellQuote(v)
			if err != nil {
				return err
			}
			block.WriteString(fmt.Sprintf("export %s=%s\n", k, quoted))
		}
		block.WriteString(markerEnd)

		if adaSeksi {
			before := existing[:strings.Index(existing, markerStart)]
			after := existing[strings.Index(existing, markerEnd)+len(markerEnd):]
			newContent = before + block.String() + after
		} else {
			newContent = existing + "\n" + block.String() + "\n"
		}
	}

	// Hapus assignment API key legacy dari file host, lalu batasi izin file.
	newContent = m.removeAPIKeysFromScript(newContent)
	if err := tulisAtomik(envFile, []byte(newContent), 0600); err != nil {
		return err
	}

	return m.ensureShellAutoLoad(homeDir)
}

// hookShellTerpasang menilai hook shell rc Route-X terpasang
// hanya bila STRUKTUR blok terkelolanya utuh (B-1423): baris
// penanda awal, baris pemuat cli-env.sh, lalu baris penanda
// akhir, berurutan. Versi lama memakai strings.Contains atas
// nama penanda saja di ensureShellAutoLoad, sehingga penyebutan
// di komentar (mis. catatan pengguna yang sudah mencabut
// hook-nya) dianggap terpasang: hook tak pernah dipasang tetapi
// Configure melaporkan sukses (kelas B-743). Berkas rc adalah
// skrip shell, bukan YAML, jadi pemecahan barisnya memakai
// pemisah baris biasa (SplitSeq).
func hookShellTerpasang(data string) bool {
	tahap := 0 // 0: cari penanda awal, 1: cari baris pemuat, 2: cari penanda akhir
	for baris := range strings.SplitSeq(data, "\n") {
		baris = strings.TrimSpace(baris)
		switch tahap {
		case 0:
			if baris == penandaHookAwal {
				tahap = 1
			}
		case 1:
			if baris == barisPemuatHook {
				tahap = 2
			}
		case 2:
			if baris == penandaHookAkhir {
				return true
			}
		}
	}
	return false
}

// Penanda dan isi kanonik blok hook rc Route-X (B-1590): satu-satunya
// sumber kebenaran bentuk blok yang ditulis pasangHook, dipakai
// penilai struktural di atas dan penilai rentang blok di bawah.
const (
	penandaHookAwal  = "# >>> Route-X AI Gateway CLI Auto-Loader >>>"
	penandaHookAkhir = "# <<< Route-X AI Gateway CLI Auto-Loader <<<"
	barisPemuatHook  = ". \"$HOME/.routex/cli-env.sh\""
)

// interiorHookKanonik adalah tiga baris di antara penanda awal dan
// penanda akhir pada blok hook yang kanonik.
var interiorHookKanonik = []string{
	"if [ -f \"$HOME/.routex/cli-env.sh\" ]; then",
	"    " + barisPemuatHook,
	"fi",
}

// blokHookKanonik adalah teks satu blok hook utuh (penanda awal sampai
// penanda akhir, masing-masing baris diakhiri '\n').
var blokHookKanonik = penandaHookAwal + "\n" +
	interiorHookKanonik[0] + "\n" +
	interiorHookKanonik[1] + "\n" +
	interiorHookKanonik[2] + "\n" +
	penandaHookAkhir + "\n"

// rentangBlokHook adalah rentang byte satu blok berpenanda Route-X di
// berkas rc: dari awal baris penanda awal sampai sesudah baris penanda
// akhir (termasuk pemisah barisnya).
type rentangBlokHook struct {
	mulai, akhir int
	interior     []string // baris-baris mentah di antara kedua penanda
}

// cariRentangBlokHook menemukan semua blok berpenanda Route-X: setiap
// baris penanda awal dipasangkan dengan baris penanda akhir TERDEKAT
// sesudahnya; blok tidak tumpang tindih. Baris penanda akhir tanpa
// pasangan bukan blok (isi pengguna, tidak disentuh).
func cariRentangBlokHook(data string) []rentangBlokHook {
	type barisBerkas struct {
		mulai, akhir int // akhir = awal baris berikutnya (sesudah '\n')
		teks         string
	}
	var baris []barisBerkas
	for pos := 0; pos < len(data); {
		ujung := strings.IndexByte(data[pos:], '\n')
		var teks string
		var berikut int
		if ujung < 0 {
			teks = data[pos:]
			berikut = len(data)
		} else {
			teks = data[pos : pos+ujung]
			berikut = pos + ujung + 1
		}
		baris = append(baris, barisBerkas{mulai: pos, akhir: berikut, teks: teks})
		pos = berikut
	}
	var hasil []rentangBlokHook
	for i := 0; i < len(baris); i++ {
		if strings.TrimSpace(baris[i].teks) != penandaHookAwal {
			continue
		}
		for j := i + 1; j < len(baris); j++ {
			if strings.TrimSpace(baris[j].teks) == penandaHookAkhir {
				r := rentangBlokHook{mulai: baris[i].mulai, akhir: baris[j].akhir}
				for k := i + 1; k < j; k++ {
					r.interior = append(r.interior, baris[k].teks)
				}
				hasil = append(hasil, r)
				i = j // lanjut sesudah blok ini
				break
			}
		}
	}
	return hasil
}

// kanonik menilai interior blok persis tiga baris kanonik (B-1590
// K-1): baris tambahan apa pun di dalam blok — termasuk ekspor
// variabel basi — membuat blok menyimpang.
func (r rentangBlokHook) kanonik() bool {
	if len(r.interior) != len(interiorHookKanonik) {
		return false
	}
	for i, b := range r.interior {
		if strings.TrimSpace(b) != strings.TrimSpace(interiorHookKanonik[i]) {
			return false
		}
	}
	return true
}

// memuatPemuat menilai blok memuat baris pemuat cli-env.sh yang
// persis — blok semacam itu lulus penilai struktural
// hookShellTerpasang walau interiornya menyimpang.
func (r rentangBlokHook) memuatPemuat() bool {
	for _, b := range r.interior {
		if strings.TrimSpace(b) == barisPemuatHook {
			return true
		}
	}
	return false
}

// buangRentangBlokHook menghapus semua rentang blok berpenanda dari
// data (B-1590 K-2); isi di luar blok dipertahankan byte-persis.
func buangRentangBlokHook(data string, rentang []rentangBlokHook) string {
	if len(rentang) == 0 {
		return data
	}
	var sb strings.Builder
	pos := 0
	for _, r := range rentang {
		sb.WriteString(data[pos:r.mulai])
		pos = r.akhir
	}
	sb.WriteString(data[pos:])
	return sb.String()
}

// ensureShellAutoLoad memastikan skrip login shell otomatis memuat ~/.routex/cli-env.sh.
// Kegagalan memasang hook di berkas MILIK PENGGUNA (.bashrc/.zshrc)
// dikembalikan ke pemanggil (audit F5): versi lama menelan semua error
// sehingga status "terkonfigurasi" bisa berarti hook tidak pernah
// terpasang dan env tidak pernah termuat di shell baru. SATU pengecualian:
// hook sistem /etc/profile.d bersifat best-effort — direktori itu milik
// root, dan menggagalkan seluruh Configure untuk gateway yang berjalan
// sebagai pengguna biasa akan mematahkan fitur padahal hook per-pengguna
// sudah cukup. Kegagalannya dicatat sebagai peringatan, bukan ditelan
// diam-diam.
func (m *Manager) ensureShellAutoLoad(homeDir string) error {
	if homeDir == "" {
		return nil
	}
	hook := "\n" + blokHookKanonik

	// B-1423: penilaian "hook sudah terpasang" memakai penilai
	// struktural hookShellTerpasang, bukan substring penanda.

	// Berkas rc ditulis ulang dengan MODE ASLINYA dan mengikuti symlink
	// (audit3 V-LN-33): versi lama memaksa 0644 (menurunkan 0600 milik
	// pengguna) dan tulisAtomik menimpa symlink itu sendiri dengan berkas
	// reguler, memutus tautan ke target yang dikelola dotfiles pengguna.
	pasangHook := func(rcPath string, prepend bool) error {
		// B-494: lewat bacaReguler — FIFO di .bashrc/.zshrc
		// menggantungkan ReadFile tanpa batas. Berkas khusus yang
		// ADA ditolak bernama (melewatinya senyap akan mengklaim
		// hook terpasang padahal tidak); galat baca biasa tetap
		// berarti "tidak ada: tidak dibuatkan" seperti sebelumnya.
		data, err := bacaReguler(rcPath)
		if err != nil {
			if errors.Is(err, errBerkasKhusus) {
				// B-1592: kelas validasi (B-1547) — konversi di batas
				// penerusan, sentinel utuh di bacaReguler.
				return &ValidationError{Message: err.Error()}
			}
			return nil // berkas tidak ada: tidak dibuatkan.
		}
		kontenAsli := string(data)

		// B-1590 (Putaran #76, K-1 + K-2, satu akar): nilai blok
		// berpenanda yang sudah ada sebelum memutuskan menulis —
		// versi lama hanya menambah blok dan tidak pernah memperbaiki
		// atau membersihkan blok yang sudah ada.
		rentang := cariRentangBlokHook(kontenAsli)
		var konten string
		switch {
		case len(rentang) == 1 && rentang[0].kanonik():
			// Blok tunggal sudah kanonik: jangan menulis apa pun —
			// idempotensi byte-identik tetap terjaga.
			return nil
		case len(rentang) == 1 && rentang[0].memuatPemuat():
			// K-1: penilai struktural lulus tetapi interior blok
			// menyimpang dari tiga baris kanonik (mis. ekspor basi
			// di dalam blok yang mengalahkan konfigurasi terkini
			// di shell baru) — ganti HANYA rentang blok itu dengan
			// hook kanonik; isi di luar blok byte-persis.
			r := rentang[0]
			konten = kontenAsli[:r.mulai] + blokHookKanonik + kontenAsli[r.akhir:]
		default:
			// K-2 + jalur penambahan lama: buang dulu SETIAP blok
			// berpenanda Route-X yang ada (blok basi berpenanda sama
			// tidak boleh terakumulasi), lalu tulis blok kanonik
			// pada posisi aturan berkas ini.
			bersih := buangRentangBlokHook(kontenAsli, rentang)
			konten = bersih + hook
			if prepend {
				konten = hook + "\n" + bersih
			}
		}
		target := rcPath
		if terurai, errEval := filepath.EvalSymlinks(rcPath); errEval == nil {
			target = terurai
		}
		perm := os.FileMode(0644)
		if fi, errStat := os.Stat(target); errStat == nil {
			perm = fi.Mode().Perm()
		}
		if err := tulisAtomik(target, []byte(konten), perm); err != nil {
			return fmt.Errorf("memasang hook di %s: %w", rcPath, err)
		}
		return nil
	}

	if err := pasangHook(filepath.Join(homeDir, ".bashrc"), true); err != nil {
		return err
	}
	if err := pasangHook(filepath.Join(homeDir, ".zshrc"), false); err != nil {
		return err
	}

	profilePath := "/etc/profile.d/routex.sh"
	if fi, err := os.Stat("/etc/profile.d"); err == nil && fi.IsDir() {
		// B-494: bacaan pemeriksa ini juga lewat bacaReguler — berkas
		// khusus di jalur sistem tidak dibaca dan tidak ditimpa;
		// cukup dicatat sebagai peringatan best-effort (semantik
		// blok ini memang best-effort).
		if data, err := bacaReguler(profilePath); errors.Is(err, errBerkasKhusus) {
			if m.logger != nil {
				m.logger.Warn("hook /etc/profile.d dilewati: berkas tujuan bukan berkas reguler",
					"path", profilePath, "error", err)
			}
		} else if err != nil || !hookShellTerpasang(string(data)) {
			if err := tulisAtomik(profilePath, []byte(hook), 0644); err != nil {
				// Best-effort (lihat komentar fungsi): catat, jangan gagalkan.
				if m.logger != nil {
					m.logger.Warn("hook /etc/profile.d tidak terpasang (best-effort); hook per-pengguna tetap berlaku",
						"path", profilePath, "error", err)
				}
			}
		}
	}
	return nil
}

// applyToolSpecificConfig menulis berkas konfigurasi lokal jika aplikabel.
// ctx dipakai kasus cline yang menjalankan perintah resmi CLI itu sendiri.
func (m *Manager) applyToolSpecificConfig(ctx context.Context, homeDir string, tool ToolDef, mode, target, gwURL, apiKey string) error {
	if homeDir == "" {
		return nil
	}

	switch tool.ID {
	case "claude":
		// Tulis ~/.claude/settings.json dalam skema sah Claude Code 2.x
		// (B-097): variabel hidup di objek `env`, BUKAN kunci root
		// snake_case `anthropic_base_url`/`model` yang tidak dikenal
		// tool (dokumentasi resmi Claude Code, halaman Environment
		// variables: "Add variables under the `env` key in a
		// settings.json file"). Setelan lain milik pengguna yang sudah
		// ada di berkas dipertahankan (pola yang sama dengan
		// opencode.json), dan sisa kunci root salah dari versi lama
		// dibuang. Key ikut ditulis di `env` sebagai ANTHROPIC_API_KEY
		// — nama yang sama dengan yang diekspor key.env untuk tool ini.
		// apiKey di sini adalah kunci EFEKTIF (B-215): kunci baru bila
		// Configure membawanya, jika tidak kunci tersimpan produk —
		// field kosong pada permintaan berarti "tidak diubah", jadi
		// nilai di berkas tidak pernah dihapus selama produk masih
		// menyimpan kunci untuk tool ini. Berkas 0600 karena bisa
		// memuat key itu.
		claudeDir := filepath.Join(homeDir, ".claude")
		_ = os.MkdirAll(claudeDir, 0755)
		settingsPath := filepath.Join(claudeDir, "settings.json")
		claudeURL := strings.TrimSuffix(gwURL, "/v1")
		// Berkas yang ada tetapi tidak terurai membatalkan Configure
		// (B-217), bukan ditimpa: isinya setelan pengguna yang tidak
		// kami kelola.
		cfg, err := muatKonfigJSON(settingsPath, false)
		if err != nil {
			return err
		}
		delete(cfg, "anthropic_base_url")
		env, ok := cfg["env"].(map[string]any)
		if !ok || env == nil {
			env = make(map[string]any)
			cfg["env"] = env
		}
		env["ANTHROPIC_BASE_URL"] = claudeURL
		env["ANTHROPIC_MODEL"] = target
		if apiKey != "" {
			env["ANTHROPIC_API_KEY"] = apiKey
		} else {
			delete(env, "ANTHROPIC_API_KEY")
		}
		cfg["model"] = target
		data, err := json.MarshalIndent(cfg, "", "  ")
		if err != nil {
			return fmt.Errorf("mengkodekan settings.json Claude: %w", err)
		}
		if err := verifikasiHasilJSON(data, cfg); err != nil {
			return err
		}
		if err := tulisAtomik(settingsPath, data, 0600); err != nil {
			return fmt.Errorf("menulis %s: %w", settingsPath, err)
		}

	case "aider":
		// Tulis ~/.aider.conf.yml dengan MERGE per-baris (B-216):
		// hanya dua kunci skalar tingkat-atas yang dikelola Route-X
		// (openai-api-base + model), baris lain milik pengguna —
		// kunci provider lain (openai-api-key, anthropic-api-key),
		// opsi model/git/editor, komentar — dipertahankan apa
		// adanya. Versi lama menulis ulang berkas dari nol sehingga
		// seluruh setelan Aider lain hilang permanen. Izin mengikuti
		// berkas lama bila ada (berkas ini lazim memuat kunci).
		// Nama model WAJIB berprefiks provider LiteLLM `openai/`
		// (B-098) — sama seperti AIDER_MODEL di env.
		aiderConfigPath := filepath.Join(homeDir, ".aider.conf.yml")
		existingAider, err := bacaTeksKonfig(aiderConfigPath)
		if err != nil {
			return err
		}
		// B-589: TAB di posisi pemisah yang ditolak PyYAML —
		// tolak jujur sebelum penulis berjalan.
		if err := tolakTabPemisahYAML(aiderConfigPath, existingAider, "Aider (PyYAML safe_load) menolak TAB sebagai pemisah di posisi itu"); err != nil {
			return err
		}
		// B-497: config multi-dokumen ditolak jujur seperti Hermes
		// (B-485) — pemuat Aider adalah PyYAML safe_load, yang
		// terbukti menolak aliran multi-dokumen; penggabung
		// per-baris di bawah akan merestrukturisasi dokumen pertama
		// dan melaporkan sukses atas berkas yang tak termuat.
		if err := tolakYAMLDokumenGanda(aiderConfigPath, existingAider, "Aider (PyYAML safe_load) hanya menerima satu dokumen"); err != nil {
			return err
		}
		pasanganAider := [][2]string{
			{"openai-api-base", gwURL},
			{"model", modelAider(target)},
		}
		content := perbaruiYAMLTopLevel(existingAider, pasanganAider)
		if err := verifikasiHasilYAMLTingkatAtas(content, pasanganAider); err != nil {
			return err
		}
		if err := tulisAtomik(aiderConfigPath, []byte(content), permBerkasAtau(aiderConfigPath, 0644)); err != nil {
			return fmt.Errorf("menulis %s: %w", aiderConfigPath, err)
		}

	case "goose":
		// Tulis ~/.config/goose/config.yaml (B-099) dengan kunci yang
		// benar-benar dibaca Goose 1.x (dokumentasi resmi goose,
		// Configure LLM Provider): GOOSE_PROVIDER, GOOSE_MODEL, dan
		// OPENAI_HOST tanpa sufiks /v1. API key SENGAJA tidak ditulis
		// di berkas ini — dokumentasi goose menyatakan key di
		// config.yaml diabaikan; key sampai ke Goose lewat ekspor
		// OPENAI_API_KEY di key.env/cli-env.sh. Kunci tingkat-atas lain
		// milik pengguna (mis. extensions) dipertahankan.
		gooseDir := filepath.Join(homeDir, ".config", "goose")
		_ = os.MkdirAll(gooseDir, 0755)
		goosePath := filepath.Join(gooseDir, "config.yaml")
		existing, err := bacaTeksKonfig(goosePath)
		if err != nil {
			return err
		}
		// B-589: TAB di posisi pemisah yang ditolak pemuat YAML
		// yang ketat — tolak jujur sebelum penulis berjalan.
		// Perilaku serde_yaml Goose atas posisi ini belum
		// terbukti (lihat B-589); penolakan didasarkan pada
		// posisi yang ditolak PyYAML dan tidak mengarang klaim
		// tentang serde_yaml.
		if err := tolakTabPemisahYAML(goosePath, existing, "TAB di posisi pemisah bukan pemisah yang sah bagi pemuat YAML yang ketat (perilaku serde_yaml Goose atas posisi ini belum terbukti — lihat B-589)"); err != nil {
			return err
		}
		// B-497: config multi-dokumen ditolak jujur seperti Hermes
		// (B-485) — penggabung tingkat-atas di bawah bekerja pada
		// teks gabungan dan verifikasi hanya membaca dokumen
		// pertama, jadi sukses atas aliran multi-dokumen adalah
		// sukses-bohong kelas yang sama walau semantik pemuat
		// Goose atas dokumen kedua tidak dibuktikan dengan biner
		// sungguhan (lihat badan PR).
		if err := tolakYAMLDokumenGanda(goosePath, existing, "penyunting Route-X hanya menerapkan konfigurasi ke satu dokumen"); err != nil {
			return err
		}
		pasanganGoose := [][2]string{
			{"GOOSE_PROVIDER", "openai"},
			{"GOOSE_MODEL", target},
			{"OPENAI_HOST", strings.TrimSuffix(gwURL, "/v1")},
		}
		content := perbaruiYAMLTopLevel(existing, pasanganGoose)
		if err := verifikasiHasilYAMLTingkatAtas(content, pasanganGoose); err != nil {
			return err
		}
		// Izin mengikuti berkas eksisting (B-220): penulisan ulang tidak
		// boleh melonggarkan berkas 0600 milik pengguna menjadi 0644;
		// 0644 hanya bawaan untuk berkas baru.
		if err := tulisAtomik(goosePath, []byte(content), permBerkasAtau(goosePath, 0644)); err != nil {
			return fmt.Errorf("menulis %s: %w", goosePath, err)
		}

	case "opencode":
		// Tulis atau perbarui ~/.config/opencode/opencode.json
		opencodeDir := filepath.Join(homeDir, ".config", "opencode")
		_ = os.MkdirAll(opencodeDir, 0755)
		configPath := filepath.Join(opencodeDir, "opencode.json")
		// Format resmi OpenCode adalah JSONC: penguraian toleran wajib
		// di sini (B-217), karena berkas JSONC yang sah menurut tool-nya
		// selalu gagal di encoding/json dan dulu selalu berakhir ditimpa.
		cfg, err := muatKonfigJSON(configPath, true)
		if err != nil {
			return err
		}
		// B-280: bila berkas yang ada memuat komentar JSONC, sunting
		// TEKS aslinya secara bedah agar komentar pengguna bertahan —
		// penulisan ulang dari peta (MarshalIndent) membuang seluruh
		// komentar walau datanya selamat. Hasil sunting hanya dipakai
		// bila lolos verifikasi semantik terhadap mutasi peta yang
		// sama persis; selain itu penulis jatuh ke jalur marshal di
		// bawah (data tetap benar, komentar hilang seperti dulu).
		tertulis := false
		// B-494: bacaan mentah sunting-bedah ini lewat bacaReguler juga
		// (muatKonfigJSON di atas sudah menolak berkas khusus bernama;
		// penjaga di sini menutup celah balapan di antara keduanya —
		// galat apa pun tetap hanya melewatkan jalur bedah, seperti
		// sebelumnya).
		if mentah, errBaca := bacaReguler(configPath); errBaca == nil {
			// B-404: BOM dibuang dari teks mentah SEBELUM jalur
			// sunting JSONC — muatKonfigJSON sudah membuangnya
			// untuk peta (B-380), tetapi bacaan mentah di sini
			// tidak, jadi berkas ber-BOM + komentar selalu gagal
			// disunting (pemindai bedah menolak BOM di awal) dan
			// jatuh senyap ke penulisan ulang marshal yang
			// membuang seluruh komentar pengguna — kehilangan
			// yang justru dicegah B-280.
			mentahTeks := strings.TrimPrefix(string(mentah), "\ufeff")
			if jsoncMengandungKomentar(mentahTeks) {
				if hasil, errSunting := suntingOpenCodeJSONC(mentahTeks, target, gwURL, apiKey); errSunting == nil &&
					hasilSuntingOpenCodeSah(hasil, cfg, target, gwURL, apiKey) {
					if err := tulisAtomik(configPath, []byte(hasil), 0600); err != nil {
						return fmt.Errorf("menulis %s: %w", configPath, err)
					}
					tertulis = true
				}
			}
		}
		if tertulis {
			return nil
		}
		mutasiCfgOpenCode(cfg, target, gwURL, apiKey)
		data, err := json.MarshalIndent(cfg, "", "  ")
		if err != nil {
			return fmt.Errorf("mengkodekan opencode.json: %w", err)
		}
		if err := verifikasiHasilJSON(data, cfg); err != nil {
			return err
		}
		// 0600, bukan 0644: berkas ini bisa memuat apiKey plaintext
		// (opts.apiKey di atas) — versi lama membuatnya terbaca seluruh
		// pengguna lokal (audit3 V-LN-25).
		if err := tulisAtomik(configPath, data, 0600); err != nil {
			return fmt.Errorf("menulis %s: %w", configPath, err)
		}

	case "codex":
		// Tulis ~/.codex/config.toml sesuai referensi konfigurasi
		// resmi Codex: kunci root model_provider/model di preamble,
		// lalu seksi [model_providers.routex]. base_url memakai
		// gwURL apa adanya (berakhiran /v1) karena Codex memanggil
		// POST {base_url}/responses. env_key menunjuk OPENAI_API_KEY
		// — nama yang sama dengan yang ditulis produk ke key.env
		// untuk tool ini. Kunci root dan seksi lain milik pengguna
		// dipertahankan.
		codexDir := filepath.Join(homeDir, ".codex")
		_ = os.MkdirAll(codexDir, 0755)
		codexPath := filepath.Join(codexDir, "config.toml")
		existingCodex, err := bacaTeksKonfig(codexPath)
		if err != nil {
			return err
		}
		pasanganPreambleCodex := [][2]string{
			{"model_provider", "routex"},
			{"model", target},
		}
		pasanganSeksiCodex := [][2]string{
			{"name", "Route-X"},
			{"base_url", gwURL},
			{"env_key", "OPENAI_API_KEY"},
			{"wire_api", "responses"},
		}
		kontenCodex := perbaruiPreambleTOML(existingCodex, pasanganPreambleCodex)
		// B-222: gabung PER-KUNCI, bukan ganti seluruh seksi — kunci
		// lain yang pengguna taruh di [model_providers.routex]
		// (mis. request_max_retries) adalah konfigurasi sah Codex
		// dan tidak boleh terhapus setiap Configure.
		kontenCodex = perbaruiKunciSeksiTOML(kontenCodex, "model_providers.routex", pasanganSeksiCodex)
		if err := verifikasiHasilTOML(kontenCodex, pasanganPreambleCodex, map[string][][2]string{
			"model_providers.routex": pasanganSeksiCodex,
		}); err != nil {
			return err
		}
		if err := verifikasiPelestarianTOML(existingCodex, kontenCodex, map[string]map[string]bool{
			"":                       himpunanKunciTOML(pasanganPreambleCodex),
			"model_providers.routex": himpunanKunciTOML(pasanganSeksiCodex),
		}); err != nil {
			return err
		}
		if err := tulisAtomik(codexPath, []byte(kontenCodex), permBerkasAtau(codexPath, 0644)); err != nil {
			return fmt.Errorf("menulis %s: %w", codexPath, err)
		}

	case "grok-build":
		// Tulis ~/.grok/config.toml sesuai user guide resmi Grok
		// Build (model kustom): [models] default menunjuk entri
		// [model.routex] yang memuat model, name, base_url, env_key.
		// Kunci [models] lain milik pengguna dipertahankan.
		grokDir := filepath.Join(homeDir, ".grok")
		_ = os.MkdirAll(grokDir, 0755)
		grokPath := filepath.Join(grokDir, "config.toml")
		existingGrok, err := bacaTeksKonfig(grokPath)
		if err != nil {
			return err
		}
		pasanganModelsGrok := [][2]string{{"default", "routex"}}
		pasanganRoutexGrok := [][2]string{
			{"model", target},
			{"name", "Route-X"},
			{"base_url", gwURL},
			{"env_key", "XAI_API_KEY"},
		}
		kontenGrok := perbaruiKunciSeksiTOML(existingGrok, "models", pasanganModelsGrok)
		// B-222: gabung PER-KUNCI seperti codex di atas — kunci lain
		// pengguna di [model.routex] dipertahankan.
		kontenGrok = perbaruiKunciSeksiTOML(kontenGrok, "model.routex", pasanganRoutexGrok)
		if err := verifikasiHasilTOML(kontenGrok, nil, map[string][][2]string{
			"models":       pasanganModelsGrok,
			"model.routex": pasanganRoutexGrok,
		}); err != nil {
			return err
		}
		if err := verifikasiPelestarianTOML(existingGrok, kontenGrok, map[string]map[string]bool{
			"models":       himpunanKunciTOML(pasanganModelsGrok),
			"model.routex": himpunanKunciTOML(pasanganRoutexGrok),
		}); err != nil {
			return err
		}
		if err := tulisAtomik(grokPath, []byte(kontenGrok), permBerkasAtau(grokPath, 0644)); err != nil {
			return fmt.Errorf("menulis %s: %w", grokPath, err)
		}

	case "qwen":
		// Tulis ~/.qwen/settings.json sesuai dokumentasi resmi Qwen
		// Code: modelProviders.openai memuat entri provider (entri
		// ber-id sama diganti, entri lain dipertahankan),
		// security.auth.selectedType "openai", dan model.name.
		// envKey menunjuk OPENAI_API_KEY yang memang diekspor produk
		// di key.env untuk tool ini.
		qwenDir := filepath.Join(homeDir, ".qwen")
		_ = os.MkdirAll(qwenDir, 0755)
		qwenPath := filepath.Join(qwenDir, "settings.json")
		qcfg, err := muatKonfigJSON(qwenPath, false)
		if err != nil {
			return err
		}
		providersQ, ok := qcfg["modelProviders"].(map[string]any)
		if !ok || providersQ == nil {
			providersQ = make(map[string]any)
			qcfg["modelProviders"] = providersQ
		}
		var openaiList []any
		if lama, ok := providersQ["openai"].([]any); ok {
			for _, e := range lama {
				if mEntri, ok := e.(map[string]any); ok {
					if idEntri, _ := mEntri["id"].(string); idEntri == target {
						continue
					}
				}
				openaiList = append(openaiList, e)
			}
		}
		openaiList = append(openaiList, map[string]any{
			"id": target, "name": target, "baseUrl": gwURL, "envKey": "OPENAI_API_KEY",
		})
		providersQ["openai"] = openaiList
		securityQ, ok := qcfg["security"].(map[string]any)
		if !ok || securityQ == nil {
			securityQ = make(map[string]any)
			qcfg["security"] = securityQ
		}
		authQ, ok := securityQ["auth"].(map[string]any)
		if !ok || authQ == nil {
			authQ = make(map[string]any)
			securityQ["auth"] = authQ
		}
		authQ["selectedType"] = "openai"
		modelQ, ok := qcfg["model"].(map[string]any)
		if !ok || modelQ == nil {
			modelQ = make(map[string]any)
			qcfg["model"] = modelQ
		}
		modelQ["name"] = target
		dataQ, err := json.MarshalIndent(qcfg, "", "  ")
		if err != nil {
			return fmt.Errorf("mengkodekan settings.json Qwen: %w", err)
		}
		if err := verifikasiHasilJSON(dataQ, qcfg); err != nil {
			return err
		}
		if err := tulisAtomik(qwenPath, dataQ, permBerkasAtau(qwenPath, 0644)); err != nil {
			return fmt.Errorf("menulis %s: %w", qwenPath, err)
		}

	case "crush":
		// Tulis ~/.config/crush/crush.json sesuai dokumentasi
		// konfigurasi Crush: providers.routex bertipe openai-compat
		// dengan base_url + api_key, models milik provider memuat
		// model target, dan models.large/small tingkat atas menunjuk
		// provider itu. Kunci hidup di berkas ini (tidak ada jalur env
		// per-tool), jadi izin 0600. apiKey di sini adalah kunci
		// EFEKTIF (B-215): konfigurasi ulang tanpa kunci baru
		// meneruskan kunci tersimpan produk, BUKAN menghapus api_key
		// — field kosong berarti "tidak diubah".
		crushDir := filepath.Join(homeDir, ".config", "crush")
		_ = os.MkdirAll(crushDir, 0755)
		crushPath := filepath.Join(crushDir, "crush.json")
		ccfg, err := muatKonfigJSON(crushPath, false)
		if err != nil {
			return err
		}
		if _, ok := ccfg["$schema"]; !ok {
			ccfg["$schema"] = "https://charm.land/crush.json"
		}
		providersC, ok := ccfg["providers"].(map[string]any)
		if !ok || providersC == nil {
			providersC = make(map[string]any)
			ccfg["providers"] = providersC
		}
		routexC, ok := providersC["routex"].(map[string]any)
		if !ok || routexC == nil {
			routexC = make(map[string]any)
			providersC["routex"] = routexC
		}
		routexC["name"] = "Route-X"
		routexC["type"] = "openai-compat"
		routexC["base_url"] = gwURL
		if apiKey != "" {
			routexC["api_key"] = apiKey
		} else {
			delete(routexC, "api_key")
		}
		var modelsC []any
		if lama, ok := routexC["models"].([]any); ok {
			for _, e := range lama {
				if mEntri, ok := e.(map[string]any); ok {
					if idEntri, _ := mEntri["id"].(string); idEntri == target {
						continue
					}
				}
				modelsC = append(modelsC, e)
			}
		}
		modelsC = append(modelsC, map[string]any{"id": target, "name": target})
		routexC["models"] = modelsC
		modelsTop, ok := ccfg["models"].(map[string]any)
		if !ok || modelsTop == nil {
			modelsTop = make(map[string]any)
			ccfg["models"] = modelsTop
		}
		modelsTop["large"] = map[string]any{"provider": "routex", "model": target}
		modelsTop["small"] = map[string]any{"provider": "routex", "model": target}
		dataC, err := json.MarshalIndent(ccfg, "", "  ")
		if err != nil {
			return fmt.Errorf("mengkodekan crush.json: %w", err)
		}
		if err := verifikasiHasilJSON(dataC, ccfg); err != nil {
			return err
		}
		if err := tulisAtomik(crushPath, dataC, 0600); err != nil {
			return fmt.Errorf("menulis %s: %w", crushPath, err)
		}

	case "hermes":
		// Tulis blok model: di ~/.hermes/config.yaml sesuai
		// dokumentasi resmi Hermes (Configuring Models): provider
		// "custom", default = model target, base_url = gwURL,
		// api_mode chat_completions. Seksi lain di config.yaml
		// dipertahankan; hanya blok model yang diganti. Baris
		// api_key di blok model memuat REFERENSI
		// `${OPENAI_API_KEY}` (B-1273), BUKAN nilai kunci: Hermes
		// menyelesaikan referensi itu dari ~/.hermes/.env saat
		// memuat konfigurasi. Bentuk lama (B-164) menanam nilai
		// harfiah di config.yaml atas keyakinan bahwa jalur chat
		// Hermes tidak membaca .env; selidik Hermes 16 Nov 2026
		// (koreksi B-1269) membuktikan secara live bahwa bentuk
		// referensi mengautentikasi — kegagalan lama adalah
		// harness uji yang rusak, bukan bentuk konfigurasinya —
		// jadi nilai kunci kini hidup HANYA di .env dan
		// config.yaml bebas rahasia. Kedua berkas tetap selalu
		// ditulis 0600. Nilai kunci digabung ke ~/.hermes/.env
		// (0600) bila Configure membawa kunci; tanpa kunci baru
		// berkas .env tidak disentuh.
		hermesDir := filepath.Join(homeDir, ".hermes")
		_ = os.MkdirAll(hermesDir, 0755)
		hermesPath := filepath.Join(hermesDir, "config.yaml")
		envPath := filepath.Join(hermesDir, ".env")
		var existingEnv string
		if apiKey != "" {
			isiEnv, errEnv := bacaEnvHermesTerjaga(envPath)
			if errEnv != nil {
				return errEnv
			}
			existingEnv = isiEnv
		}
		existingHermes, err := bacaTeksKonfig(hermesPath)
		if err != nil {
			return err
		}
		// B-589: TAB di posisi pemisah yang ditolak PyYAML —
		// tolak jujur sebelum penyusunan apa pun.
		if err := tolakTabPemisahYAML(hermesPath, existingHermes, "Hermes (PyYAML safe_load) menolak TAB sebagai pemisah di posisi itu"); err != nil {
			return err
		}
		// B-485: config multi-dokumen ditolak jujur. Penyusun blok
		// bekerja pada teks gabungan dan verifikasi hanya membaca
		// dokumen pertama, tetapi PyYAML safe_load — pemuat Hermes
		// — MENOLAK aliran multi-dokumen ("expected a single
		// document in the stream", terbukti dengan pustaka
		// sungguhan): sukses di sini adalah sukses-bohong.
		// (B-497: penjaga yang sama kini dipakai semua penulis YAML
		// lewat tolakYAMLDokumenGanda.)
		if err := tolakYAMLDokumenGanda(hermesPath, existingHermes, "Hermes (PyYAML safe_load) hanya menerima satu dokumen"); err != nil {
			return err
		}
		// B-543: isi non-kosong SESUDAH penanda "..." tanpa "---"
		// adalah dokumen tambahan yang tidak terhitung penjaga di
		// atas bila penghitungnya galat — tolak jujur di sini,
		// sebelum penyusunan apa pun.
		if err := tolakIsiSesudahPenandaHermes(hermesPath, existingHermes); err != nil {
			return err
		}
		// B-1283/B-1284: resolusi kredensial warisan pada jalur
		// TANPA kunci efektif (Configure tidak membawa kunci baru
		// dan produk tidak menyimpan kunci untuk Hermes). Penulis
		// blok hanya mengelola api_key bila kunci efektif ada
		// (semantik B-222 di level penulis tidak berubah), jadi
		// tanpa langkah ini dua keadaan warisan lolos apa adanya:
		// api_key HARFIAH pra-B-1273 bertahan sebagai kredensial
		// hantu di config.yaml (B-1283), dan api_key berbentuk
		// REFERENSI yang nilainya tidak ada di .env dilaporkan
		// sukses padahal menggantung (B-1284). Resolusi menentukan
		// kunci efektif jalan ini dari berkas warisan itu sendiri
		// — adopsi harfiah / penyelesaian referensi dari .env —
		// atau gagal jujur sebelum berkas apa pun ditulis. Bila
		// kunci teratasi, .env kini ikut ditulis jalur berkunci,
		// jadi ia wajib melewati gerbang pengkodean yang sama.
		if apiKey == "" {
			teratasi, errRes := selesaikanKunciWarisanHermes(existingHermes, envPath)
			if errRes != nil {
				return errRes
			}
			if teratasi != "" {
				apiKey = teratasi
				isiEnv, errEnv := bacaEnvHermesTerjaga(envPath)
				if errEnv != nil {
					return errEnv
				}
				existingEnv = isiEnv
			}
		}
		kontenHermes := susunBlokModelHermes(existingHermes, target, gwURL, apiKey)
		if err := verifikasiHasilHermes(kontenHermes, target, gwURL, apiKey); err != nil {
			return err
		}
		// B-578/B-579/B-580: gerbang pasca-sunting .env — dihitung
		// dan diperiksa SEBELUM berkas apa pun ditulis (dulu
		// config.yaml sudah tertulis saat verifikasi .env gagal).
		// Detektor pra-tulis (B-477/B-548/B-569/B-522) buta atas
		// tiga bentuk evasi: append/prepend ASCII yang mematahkan
		// jangkar det32, dan berkas pendek di bawah lantai
		// detektor — ketiganya lolos ke penyunting teks dan
		// Configure melaporkan sukses atas berkas yang
		// python-dotenv gagal baca (UnicodeDecodeError) bila
		// isinya non-ASCII. Gerbangnya adalah utf8.Valid atas
		// konten HASIL SUNTING: persis syarat baca dotenv (ia
		// membuka .env sebagai UTF-8) — bukan UTF-8 sah ⟺ dotenv
		// gagal total. Subset yang hasil suntingnya UTF-8 sah
		// (ASCII-murni, atau karakter yang semua byte
		// UTF-32/16-nya < 0x80 seperti Ā dan 中) TIDAK ditolak:
		// dotenv membacanya dan kunci baru terbaca (oracle PB14,
		// diverifikasi ulang Fase 27 dengan pustaka sungguhan).
		var kontenEnv string
		if apiKey != "" {
			// existingEnv sudah dibaca (dan lolos deteksi B-477)
			// di awal case ini.
			kontenEnv = perbaruiBarisEnv(existingEnv, "OPENAI_API_KEY", apiKey)
			if err := verifikasiEnvHermes(kontenEnv, "OPENAI_API_KEY", apiKey); err != nil {
				return err
			}
			if !utf8.ValidString(kontenEnv) {
				return &ValidationError{Message: "hasil sunting .env bukan UTF-8 sah (jejak pengkodean UTF-16/32); Hermes hanya membaca .env UTF-8 — simpan ulang berkas itu sebagai UTF-8, lalu coba lagi (Configure dibatalkan, tidak ada berkas yang diubah)"}
			}
		}
		if err := tulisAtomik(hermesPath, []byte(kontenHermes), 0600); err != nil {
			return fmt.Errorf("menulis %s: %w", hermesPath, err)
		}
		if apiKey != "" {
			if err := tulisAtomik(envPath, []byte(kontenEnv), 0600); err != nil {
				return fmt.Errorf("menulis %s: %w", envPath, err)
			}
		}

	case "cline":
		// Cline CLI menyimpan kredensial di store-nya sendiri dan
		// skema berkasnya spesifik-versi, jadi Configure menjalankan
		// perintah resmi CLI itu sendiri (dokumentasi CLI Cline):
		// `cline auth -p openai -k <key> -b <url> -m <model>`.
		// Bila biner tidak terpasang, Configure gagal jujur — tidak
		// ada jalur berkas yang sah untuk ditulis.
		binCline := m.findBinary(tool.BinaryNames, homeDir)
		if binCline == "" {
			return &ValidationError{Message: "biner cline tidak ditemukan: Configure Cline menjalankan perintah resmi `cline auth` dari CLI itu sendiri, jadi Cline CLI harus terpasang lebih dulu"}
		}
		argsCline := []string{"auth", "-p", "openai", "-b", gwURL, "-m", target}
		if apiKey != "" {
			argsCline = append(argsCline, "-k", apiKey)
		}
		ctxCline, batalCline := context.WithTimeout(ctx, 30*time.Second)
		defer batalCline()
		cmdCline := exec.CommandContext(ctxCline, binCline, argsCline...)
		var keluaranCline bytes.Buffer
		cmdCline.Stdout = &keluaranCline
		cmdCline.Stderr = &keluaranCline
		if err := cmdCline.Run(); err != nil {
			ringkas := strings.TrimSpace(keluaranCline.String())
			if apiKey != "" {
				ringkas = strings.ReplaceAll(ringkas, apiKey, "***")
			}
			if len(ringkas) > 300 {
				ringkas = ringkas[:300]
			}
			return fmt.Errorf("menjalankan cline auth: %w: %s", err, ringkas)
		}
	}

	return nil
}

// mutasiCfgOpenCode menerapkan mutasi konfigurasi Route-X pada
// peta opencode.json hasil urai: $schema, provider.routex (options
// baseURL + apiKey efektif, models.<target>), dan model aktif.
// Inilah SATU-SATUNYA definisi semantik penulis opencode — jalur
// marshal memakainya langsung, dan jalur sunting teks B-280
// diverifikasi terhadap hasil mutasi ini.
func mutasiCfgOpenCode(cfg map[string]any, target, gwURL, apiKey string) {
	cfg["$schema"] = "https://opencode.ai/config.json"
	providers, ok := cfg["provider"].(map[string]any)
	if !ok || providers == nil {
		providers = make(map[string]any)
		cfg["provider"] = providers
	}
	routexProv, ok := providers["routex"].(map[string]any)
	if !ok || routexProv == nil {
		routexProv = map[string]any{
			"npm": "@ai-sdk/openai-compatible",
			"options": map[string]any{
				"baseURL": gwURL,
			},
			"models": map[string]any{},
		}
		providers["routex"] = routexProv
	}
	opts, ok := routexProv["options"].(map[string]any)
	if !ok || opts == nil {
		// B-221: berkas warisan/buatan tangan bisa memuat provider
		// routex TANPA sub-objek options; dulu cabang ini senyap
		// melewatkan baseURL/apiKey sementara models dan model
		// tetap diperbarui — provider menunjuk URL lama tetapi
		// Configure melaporkan sukses. Buat sub-objeknya.
		opts = make(map[string]any)
		routexProv["options"] = opts
	}
	opts["baseURL"] = gwURL
	// apiKey di sini adalah kunci EFEKTIF (B-215): kunci baru
	// bila Configure membawanya, jika tidak kunci tersimpan
	// produk diteruskan pemanggil. Field kosong berarti
	// "tidak diubah", jadi konfigurasi ulang tanpa kunci
	// TIDAK menghapus apiKey selama produk masih menyimpan
	// kunci untuk tool ini.
	if apiKey != "" {
		opts["apiKey"] = apiKey
	} else {
		delete(opts, "apiKey")
	}
	models, ok := routexProv["models"].(map[string]any)
	if !ok || models == nil {
		models = make(map[string]any)
		routexProv["models"] = models
	}
	models[target] = map[string]any{"name": target}
	cfg["model"] = "routex/" + target
}

// suntingOpenCodeJSONC menerapkan mutasi yang sama seperti
// mutasiCfgOpenCode langsung pada TEKS JSONC, memakai penyunting
// bedah jsonc_edit.go: hanya rentang nilai kunci terkelola yang
// berubah, komentar dan format lain bertahan. Semantiknya meniru
// jalur peta titik demi titik — termasuk rangka provider routex
// lengkap (npm + options + models) bila provider itu belum ada
// atau bukan objek.
func suntingOpenCodeJSONC(s, target, gwURL, apiKey string) (string, error) {
	kutip := func(v string) string {
		b, _ := json.Marshal(v)
		return string(b)
	}
	akar, err := akarObjekJSONC(s)
	if err != nil {
		return "", err
	}
	if s, err = tetapkanKunciJSONC(s, akar, "$schema", kutip("https://opencode.ai/config.json")); err != nil {
		return "", err
	}
	var prov int
	if s, prov, err = pastikanObjekAnakJSONC(s, akar, "provider"); err != nil {
		return "", err
	}
	_, ada, bukanObjek, err := cariObjekAnakJSONC(s, prov, "routex")
	if err != nil {
		return "", err
	}
	if !ada || bukanObjek {
		rangkaOpts := map[string]any{"baseURL": gwURL}
		if apiKey != "" {
			rangkaOpts["apiKey"] = apiKey
		}
		rangka, err := json.Marshal(map[string]any{
			"npm":     "@ai-sdk/openai-compatible",
			"options": rangkaOpts,
			"models":  map[string]any{},
		})
		if err != nil {
			return "", err
		}
		if s, err = tetapkanKunciJSONC(s, prov, "routex", string(rangka)); err != nil {
			return "", err
		}
	} else {
		var opt int
		rx, _, _, err := cariObjekAnakJSONC(s, prov, "routex")
		if err != nil {
			return "", err
		}
		if s, opt, err = pastikanObjekAnakJSONC(s, rx, "options"); err != nil {
			return "", err
		}
		if s, err = tetapkanKunciJSONC(s, opt, "baseURL", kutip(gwURL)); err != nil {
			return "", err
		}
		if apiKey != "" {
			if s, err = tetapkanKunciJSONC(s, opt, "apiKey", kutip(apiKey)); err != nil {
				return "", err
			}
		} else {
			if s, err = hapusKunciJSONC(s, opt, "apiKey"); err != nil {
				return "", err
			}
		}
	}
	// models.<target> pada provider routex (dibuat bila belum ada).
	rx, _, _, err := cariObjekAnakJSONC(s, prov, "routex")
	if err != nil {
		return "", err
	}
	var mdl int
	if s, mdl, err = pastikanObjekAnakJSONC(s, rx, "models"); err != nil {
		return "", err
	}
	if s, err = tetapkanKunciJSONC(s, mdl, target, `{"name": `+kutip(target)+`}`); err != nil {
		return "", err
	}
	if s, err = tetapkanKunciJSONC(s, akar, "model", kutip("routex/"+target)); err != nil {
		return "", err
	}
	return s, nil
}

// hasilSuntingOpenCodeSah memverifikasi hasil sunting teks B-280:
// diurai ulang secara toleran, hasilnya wajib sama persis
// (DeepEqual) dengan mutasiCfgOpenCode atas konfigurasi awal.
// Gerbang ini yang membuat jalur sunting aman: bentuk JSONC apa
// pun yang disalahartikan pemindai bedah gugur ke jalur marshal,
// tidak pernah menjadi config yang salah.
func hasilSuntingOpenCodeSah(hasil string, cfgAwal map[string]any, target, gwURL, apiKey string) bool {
	// B-478: kedua sisi diurai dengan UseNumber — perbandingan
	// float64 lama menyamakan 9007199254740993 dengan …992,
	// sehingga suntingan yang menggeser angka besar pengguna
	// tetap dinyatakan "sah" dan dipakai.
	terurai, err := uraiPetaJSON(uraiJSONCToleran([]byte(hasil)))
	if err != nil {
		return false
	}
	rawHarapan, err := json.Marshal(cfgAwal)
	if err != nil {
		return false
	}
	harapan, err := uraiPetaJSON(rawHarapan)
	if err != nil {
		return false
	}
	mutasiCfgOpenCode(harapan, target, gwURL, apiKey)
	return reflect.DeepEqual(terurai, harapan)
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

// tomlKutip mengutip nilai sebagai string dasar TOML.
func tomlKutip(v string) string {
	return strconv.Quote(v)
}

// pemindaiMultilineTOML melacak keadaan string multiline TOML
// ("""…""" dasar dan ”'…”' literal) lintas baris (B-439).
// Penyunting TOML di berkas ini bekerja per baris; tanpa kesadaran
// ini, baris ISI string multiline yang mirip kunci/header
// diperlakukan sebagai kode sungguhan: isi teks pengguna ditulis
// ulang, kunci asli dibuang sebagai "duplikat", dan batas preamble
// /seksi terpotong di tengah string — sementara Configure tetap
// melaporkan sukses. Pemindai ini hanya menjawab satu pertanyaan
// per baris: apakah baris itu DIMULAI di dalam string multiline.
type pemindaiMultilineTOML struct {
	// multi adalah karakter pembatas string multiline yang sedang
	// terbuka ('"' atau '\''), 0 bila di luar string multiline.
	multi byte
	// kurung adalah kedalaman kurung siku [...] yang sedang
	// terbuka di luar string/komentar (B-479): nilai array boleh
	// membentang banyak baris dan isinya boleh diawali karakter
	// kurung — tanpa pelacakan ini, baris isi array dibaca sebagai
	// header seksi dan awal array kunci terkelola diganti baris
	// tunggal sementara sisa arraynya yatim.
	kurung int
	// kurawal adalah kedalaman kurung kurawal {...} tabel inline
	// yang sedang terbuka di luar string/komentar (B-505): tabel
	// inline juga boleh membentang banyak baris (sah bagi parser
	// TOML produk sendiri), dan baris isinya berbentuk
	// `kunci = nilai` — tanpa pelacakan ini baris isi dibaca
	// sebagai kunci tingkat-atas/seksi sungguhan: penyunting
	// mengganti "model" DI DALAM tabel dan membuang model
	// tingkat-atas asli sebagai duplikat.
	kurawal int
}

// diDalamStruktur melaporkan apakah posisi kini berada di dalam
// nilai yang membentang lintas baris: string multiline, array
// yang belum tertutup, ATAU tabel inline yang belum tertutup.
// Baris yang dimulai dalam keadaan ini adalah kelanjutan nilai,
// bukan kode.
func (p *pemindaiMultilineTOML) diDalamStruktur() bool {
	return p.multi != 0 || p.kurung > 0 || p.kurawal > 0
}

// pindaiBaris memindai satu baris dan memajukan keadaan multiline
// ke akhir baris itu. String satu baris dan komentar ditangani
// supaya pembatas di dalamnya tidak membuka string multiline
// palsu.
func (p *pemindaiMultilineTOML) pindaiBaris(l string) {
	i := 0
	for i < len(l) {
		if p.multi != 0 {
			// Di dalam string multiline hanya pembatas tutup yang
			// bermakna. Pada string dasar, \" adalah escape dan
			// bukan bagian dari pembatas.
			if p.multi == '"' && l[i] == '\\' {
				i += 2
				continue
			}
			if l[i] == p.multi && i+2 < len(l) && l[i+1] == p.multi && l[i+2] == p.multi {
				p.multi = 0
				i += 3
				continue
			}
			i++
			continue
		}
		switch c := l[i]; c {
		case '#':
			return // komentar: sisa baris bukan kode
		case '[':
			p.kurung++
			i++
		case ']':
			if p.kurung > 0 {
				p.kurung--
			}
			i++
		case '{':
			p.kurawal++
			i++
		case '}':
			if p.kurawal > 0 {
				p.kurawal--
			}
			i++
		case '"', '\'':
			if i+2 < len(l) && l[i+1] == c && l[i+2] == c {
				p.multi = c
				i += 3
				continue
			}
			// String satu baris: lompat ke penutupnya pada baris
			// ini juga supaya isinya tidak ditafsirkan sebagai kode.
			i++
			for i < len(l) {
				if c == '"' && l[i] == '\\' {
					i += 2
					continue
				}
				if l[i] == c {
					i++
					break
				}
				i++
			}
		default:
			i++
		}
	}
}

// petaBarisStrukturTOML mengembalikan, untuk tiap baris, apakah
// baris itu dimulai di dalam NILAI lintas-baris (string multiline,
// array belum tertutup, atau tabel inline belum tertutup) —
// B-479+B-505. Penentu batas preamble dan
// seksi memakai peta ini: hanya baris yang dimulai di luar
// struktur apa pun yang boleh dinilai sebagai header seksi.
func petaBarisStrukturTOML(baris []string) []bool {
	p := &pemindaiMultilineTOML{}
	diDalam := make([]bool, len(baris))
	for i, l := range baris {
		diDalam[i] = p.diDalamStruktur()
		p.pindaiBaris(l)
	}
	return diDalam
}

// pecahBarisTOML memecah dokumen TOML menjadi baris logis
// (B-681). strings.Split atas "\n" saja — cara lama kedua penulis
// — buta terhadap CR telanjang: pada berkas CR-murni seluruh
// dokumen adalah SATU "baris", sehingga kunci pertama yang
// terkelola membuat terapkanPasanganTOML membuang semua kunci
// lain pada segmen yang sama sebagai "sisa nilai", dan Configure
// melaporkan sukses atas kehilangan data pengguna. Fungsi ini
// juga memecah pada CR telanjang yang berada DI LUAR struktur
// nilai (string satu baris/multiline, array, tabel inline) — CR
// di dalam nilai adalah isi dan tidak pernah menjadi batas.
// Komentar berakhir juga di CR telanjang, sama seperti di LF:
// teks sesudahnya adalah baris logis tersendiri yang dinilai
// sendiri. Setiap potongan yang diakhiri CR membawa '\r' di
// ekornya — konvensi yang sama dengan baris CRLF hasil
// Split("\n") — sehingga seluruh penulis hilir (pemindai
// multiline, ekorBarisBaruTOML, Join "\n") bekerja tanpa
// perubahan: kunci yang dulu tertelan kini baris tersendiri yang
// dipertahankan apa adanya.
func pecahBarisTOML(existing string) []string {
	fisik := strings.Split(existing, "\n")
	pindai := &pemindaiMultilineTOML{}
	logis := make([]string, 0, len(fisik))
	for _, l := range fisik {
		for _, pot := range pecahSatuBarisCRTOML(l, *pindai) {
			logis = append(logis, pot)
			pindai.pindaiBaris(pot)
		}
	}
	return logis
}

// pecahSatuBarisCRTOML memecah satu baris fisik pada CR telanjang
// yang berada di luar struktur nilai; awal adalah keadaan
// struktur (multiline/kurung/kurawal) di awal baris itu. CR
// sebagai karakter terakhir baris fisik adalah ekor CRLF, bukan
// pemisah di tengah. Pelacakan string satu baris dan komentar
// bersifat lokal per baris fisik, meniru pemindaiMultilineTOML.
func pecahSatuBarisCRTOML(l string, awal pemindaiMultilineTOML) []string {
	multi, kurung, kurawal := awal.multi, awal.kurung, awal.kurawal
	var kutipSatu byte
	komentar := false
	var potong []int
	i := 0
	for i < len(l) {
		c := l[i]
		if multi != 0 {
			if multi == '"' && c == '\\' {
				i += 2
				continue
			}
			if c == multi && i+2 < len(l) && l[i+1] == multi && l[i+2] == multi {
				multi = 0
				i += 3
				continue
			}
			i++
			continue
		}
		if komentar {
			if c == '\r' && i < len(l)-1 {
				potong = append(potong, i)
				komentar = false
			}
			i++
			continue
		}
		if kutipSatu != 0 {
			if kutipSatu == '"' && c == '\\' {
				i += 2
				continue
			}
			if c == kutipSatu {
				kutipSatu = 0
			}
			i++
			continue
		}
		switch c {
		case '#':
			komentar = true
			i++
		case '[':
			kurung++
			i++
		case ']':
			if kurung > 0 {
				kurung--
			}
			i++
		case '{':
			kurawal++
			i++
		case '}':
			if kurawal > 0 {
				kurawal--
			}
			i++
		case '"', '\'':
			if i+2 < len(l) && l[i+1] == c && l[i+2] == c {
				multi = c
				i += 3
				continue
			}
			kutipSatu = c
			i++
		case '\r':
			if kurung == 0 && kurawal == 0 && i < len(l)-1 {
				potong = append(potong, i)
			}
			i++
		default:
			i++
		}
	}
	if len(potong) == 0 {
		return []string{l}
	}
	hasil := make([]string, 0, len(potong)+1)
	mulai := 0
	for _, p := range potong {
		hasil = append(hasil, l[mulai:p]+"\r")
		mulai = p + 1
	}
	return append(hasil, l[mulai:])
}

// ekorBarisBaruTOML adalah sisa akhiran yang ditulis baris BARU
// penulis TOML (B-649): berkas dipecah pada "\n" sehingga baris
// CRLF membawa '\r' di ekornya — baris yang DIGANTI mewarisi
// '\r' dari baris asalnya sendiri, dan baris yang DITEMPEL
// mewarisi pemisah dominan potongan baris yang diterima
// (CRLF bila baris ber-'\r' lebih banyak; seri/kosong → LF).
// Tanpa ini penulis TOML menghasilkan campuran CRLF/LF: baris
// pengganti dan tempel kehilangan '\r'-nya (kelas B-635 di
// permukaan TOML).
func ekorBarisBaruTOML(baris []string) string {
	var crlf, lf int
	for i, l := range baris {
		if i == len(baris)-1 && l == "" {
			continue // elemen kosong penutup dari pemisah akhir
		}
		if strings.HasSuffix(l, "\r") {
			crlf++
		} else {
			lf++
		}
	}
	if crlf > lf {
		return "\r"
	}
	return ""
}

// terapkanPasanganTOML mengganti baris pasangan kelolaan di dalam
// daftar baris (preamble atau isi seksi), mempertahankan baris lain,
// dan menambahkan pasangan yang belum ada di akhir daftar.
func terapkanPasanganTOML(baris []string, pairs [][2]string) []string {
	ekorTempel := ekorBarisBaruTOML(baris)
	nilai := make(map[string]string, len(pairs))
	for _, p := range pairs {
		nilai[p[0]] = p[1]
	}
	tertulis := map[string]bool{}
	hasil := make([]string, 0, len(baris)+len(pairs))
	pindai := &pemindaiMultilineTOML{}
	for i := 0; i < len(baris); i++ {
		l := baris[i]
		// B-439+B-479: baris isi string multiline ATAU array
		// lintas-baris adalah TEKS/nilai pengguna, bukan kode —
		// dipertahankan apa adanya dan tidak pernah dinilai
		// sebagai kunci/header, berapa pun miripnya.
		if pindai.diDalamStruktur() {
			hasil = append(hasil, l)
			pindai.pindaiBaris(l)
			continue
		}
		kunci := ""
		if eq := strings.Index(l, "="); eq > 0 {
			// B-343: sisi-kiri dinormalkan sebelum dibandingkan —
			// kunci terkutip (`"model" = …`, `'model' = …`) adalah
			// bentuk sah TOML yang menamai kunci yang sama, tetapi
			// perbandingan mentah tidak pernah mencocokkannya:
			// baris lama tertinggal DAN pasangan kelolaan
			// ditambahkan di akhir (kunci ganda, TOML tak sah).
			// Normalisasinya memakai logika segmen yang sama
			// seperti nama seksi (B-309); penggantinya di bawah
			// ditulis dengan kunci polos kanonis ini.
			if nama := normalisasiNamaSeksiTOML(strings.TrimSpace(l[:eq])); nama != "" {
				if _, ok := nilai[nama]; ok {
					kunci = nama
				}
			}
		}
		if kunci == "" {
			hasil = append(hasil, l)
			pindai.pindaiBaris(l)
			continue
		}
		// Kunci terkelola ditemukan. Penetapannya bisa membentang
		// beberapa baris bila nilainya string multiline atau array
		// (B-479): seluruh rentang itu diganti SATU baris kanonik
		// (atau dibuang sebagai duplikat) — mengganti baris
		// pertamanya saja akan meninggalkan sisa nilai yatim yang
		// merusak dokumen.
		sesudah := *pindai
		akhir := i
		sesudah.pindaiBaris(l)
		for sesudah.diDalamStruktur() && akhir+1 < len(baris) {
			akhir++
			sesudah.pindaiBaris(baris[akhir])
		}
		if !tertulis[kunci] {
			tertulis[kunci] = true
			// B-649: baris pengganti mewarisi '\r' baris asalnya.
			ekor := ""
			if strings.HasSuffix(l, "\r") {
				ekor = "\r"
			}
			hasil = append(hasil, kunci+" = "+tomlKutip(nilai[kunci])+ekor)
		}
		*pindai = sesudah
		i = akhir
	}
	tambahan := make([]string, 0, len(pairs))
	for _, p := range pairs {
		if !tertulis[p[0]] {
			tambahan = append(tambahan, p[0]+" = "+tomlKutip(p[1])+ekorTempel)
		}
	}
	if len(tambahan) > 0 && len(hasil) > 0 && hasil[len(hasil)-1] == "" &&
		len(baris) > 0 && baris[len(baris)-1] == "" {
		// Elemen "" terakhir adalah artefak pemisah akhir berkas
		// (hasil strings.Split atas teks berakhiran pemisah),
		// bukan baris isi: tempelan disisipkan SEBELUMnya. Dulu
		// tempelan jatuh sesudahnya dan melahirkan baris kosong
		// semu — yang pada berkas CRLF pemisahnya menjadi LF
		// telanjang dari strings.Join (B-649).
		baru := make([]string, 0, len(hasil)+len(tambahan))
		baru = append(baru, hasil[:len(hasil)-1]...)
		baru = append(baru, tambahan...)
		baru = append(baru, "")
		return baru
	}
	return append(hasil, tambahan...)
}

// perbaruiPreambleTOML memperbarui kunci tingkat-atas (sebelum seksi
// pertama) dokumen TOML — tempat kunci root seperti model_provider
// dan model milik Codex sah berada (kunci root SESUDAH seksi bukan
// lagi tingkat-atas dalam TOML).
func perbaruiPreambleTOML(existing string, pairs [][2]string) string {
	// B-310: BOM di awal dokumen dibuang lebih dulu. TrimSpace tidak
	// membuang BOM, jadi tanpa langkah ini kunci pertama ber-BOM
	// tidak pernah cocok dengan nama polosnya (duplikat) dan header
	// seksi pertama tidak terdeteksi sebagai awal seksi (kunci root
	// baru jatuh ke dalam seksi).
	existing = strings.TrimPrefix(existing, "\ufeff")
	baris := pecahBarisTOML(existing)
	// B-439+B-479: baris pembuka-[ di dalam string multiline atau
	// array adalah isi nilai, bukan awal seksi — batas preamble
	// hanya dihitung dari baris yang berada di luar struktur.
	diDalam := petaBarisStrukturTOML(baris)
	idx := len(baris)
	for i, l := range baris {
		if diDalam[i] {
			continue
		}
		if strings.HasPrefix(strings.TrimSpace(l), "[") {
			idx = i
			break
		}
	}
	hasil := append(terapkanPasanganTOML(baris[:idx], pairs), baris[idx:]...)
	keluaran := strings.Join(hasil, "\n")
	if !strings.HasSuffix(keluaran, "\n") {
		keluaran += "\n"
	}
	return keluaran
}

// namaSeksiTOML mengekstrak nama seksi dari sebuah baris header TOML
// secara TOLERAN (B-277): spasi di dalam kurung (`[ model.routex ]`),
// komentar ekor sesudah kurung tutup (`[model.routex] # catatan`), dan
// BOM di awal berkas diterima — semuanya bentuk sah yang ditulis
// editor. Pengenalan exact-match lama membuat penulis menambahkan
// seksi KEDUA bernama sama (TOML tak sah) alih-alih memperbarui yang
// ada. Mengembalikan "" bila baris bukan header seksi bernama.
// Header tabel-berganda `[[...]]` sengaja tidak dikenali sebagai
// seksi biasa.
func namaSeksiTOML(baris string) string {
	l := strings.TrimSpace(strings.TrimPrefix(baris, "\ufeff"))
	if !strings.HasPrefix(l, "[") || strings.HasPrefix(l, "[[") {
		return ""
	}
	// Kurung tutup dicari dengan menghormati segmen terkutip: `]`
	// di dalam string TOML bukan penutup header.
	tutup := -1
	var kutip byte
	escape := false
	for i := 1; i < len(l); i++ {
		c := l[i]
		if kutip == '"' && escape {
			escape = false
			continue
		}
		if kutip == '"' && c == '\\' {
			escape = true
			continue
		}
		if kutip != 0 {
			if c == kutip {
				kutip = 0
			}
			continue
		}
		if c == '"' || c == '\'' {
			kutip = c
			continue
		}
		if c == ']' {
			tutup = i
			break
		}
	}
	if tutup < 0 {
		return ""
	}
	sisa := strings.TrimSpace(l[tutup+1:])
	if sisa != "" && !strings.HasPrefix(sisa, "#") {
		return ""
	}
	return normalisasiNamaSeksiTOML(l[1:tutup])
}

// normalisasiNamaSeksiTOML mengubah nama seksi TOML menjadi bentuk
// titik polos yang dibandingkan penulis (B-309): setiap segmen kunci
// bertitik boleh ditulis polos, sebagai string dasar ("…"), atau
// sebagai string literal ('…') — ketiganya menamai tabel yang sama.
// Titik di dalam segmen terkutip BUKAN pemisah segmen.
func normalisasiNamaSeksiTOML(nama string) string {
	var segmen []string
	var b strings.Builder
	var kutip byte
	escape := false
	flush := func() {
		seg := strings.TrimSpace(b.String())
		if len(seg) >= 2 {
			if seg[0] == '"' && seg[len(seg)-1] == '"' {
				if uq, err := strconv.Unquote(seg); err == nil {
					seg = uq
				} else {
					seg = seg[1 : len(seg)-1]
				}
			} else if seg[0] == '\'' && seg[len(seg)-1] == '\'' {
				seg = seg[1 : len(seg)-1]
			}
		}
		segmen = append(segmen, seg)
		b.Reset()
	}
	for i := 0; i < len(nama); i++ {
		c := nama[i]
		if kutip == '"' && escape {
			b.WriteByte(c)
			escape = false
			continue
		}
		if kutip == '"' && c == '\\' {
			b.WriteByte(c)
			escape = true
			continue
		}
		if kutip != 0 {
			b.WriteByte(c)
			if c == kutip {
				kutip = 0
			}
			continue
		}
		if c == '"' || c == '\'' {
			kutip = c
			b.WriteByte(c)
			continue
		}
		if c == '.' {
			flush()
			continue
		}
		b.WriteByte(c)
	}
	flush()
	return strings.Join(segmen, ".")
}

// rentangSeksiTOML mencari rentang isi seksi [nama] (indeks baris isi
// awal dan akhir eksklusif) di dokumen yang sudah dipecah per baris.
// ok=false bila seksi tidak ada.
func rentangSeksiTOML(baris []string, nama string) (awal, akhir int, ok bool) {
	// B-439+B-479: header di dalam string multiline atau array
	// adalah isi nilai — ia tidak membuka seksi dan tidak menutup
	// seksi yang sedang berjalan.
	diDalam := petaBarisStrukturTOML(baris)
	for i, l := range baris {
		if diDalam[i] || namaSeksiTOML(l) != nama {
			continue
		}
		akhir = len(baris)
		for j := i + 1; j < len(baris); j++ {
			if diDalam[j] {
				continue
			}
			if strings.HasPrefix(strings.TrimSpace(strings.TrimPrefix(baris[j], "\ufeff")), "[") {
				akhir = j
				break
			}
		}
		return i + 1, akhir, true
	}
	return 0, 0, false
}

// perbaruiDottedSeksiTOML menangani tabel terkelola yang ditulis
// pengguna dalam bentuk DOTTED-KEY di preamble (B-703):
// `model_providers.routex.base_url = "…"` menamai tabel yang sama
// dengan header `[model_providers.routex]`, tetapi penulis
// berbasis header tidak melihatnya — header baru yang ditempel
// kemudian ditolak parser ("already exists as defined by a
// dotted key") dan Configure mustahil atas config yang sah.
// Bila preamble memuat penetapan bertitik untuk tabel ini,
// pasangan terkelola ditulis/diperbarui dalam bentuk dotted yang
// sama (lewat terapkanPasanganTOML atas pasangan bernama jalur
// penuh) dan TIDAK ada header yang ditambahkan; penetapan
// bertitik tak-terkelola untuk tabel yang sama tidak disentuh.
// Mengembalikan nil bila preamble tidak memuat penetapan
// bertitik untuk tabel ini (pemanggil menempuh jalur header).
func perbaruiDottedSeksiTOML(baris []string, seksi string, pairs [][2]string) []string {
	// Batas preamble: baris header pertama di luar struktur
	// nilai lintas-baris (pola perbaruiPreambleTOML) — penetapan
	// bertitik sesudah header adalah milik konteks header itu,
	// bukan jalur akar.
	diDalam := petaBarisStrukturTOML(baris)
	idx := len(baris)
	for i, l := range baris {
		if diDalam[i] {
			continue
		}
		if strings.HasPrefix(strings.TrimSpace(l), "[") {
			idx = i
			break
		}
	}
	awalan := seksi + "."
	ada := false
	for i := 0; i < idx; i++ {
		if diDalam[i] {
			continue
		}
		eq := strings.Index(baris[i], "=")
		if eq <= 0 {
			continue
		}
		if nama := normalisasiNamaSeksiTOML(strings.TrimSpace(baris[i][:eq])); strings.HasPrefix(nama, awalan) {
			ada = true
			break
		}
	}
	if !ada {
		return nil
	}
	penuh := make([][2]string, len(pairs))
	for i, p := range pairs {
		penuh[i] = [2]string{awalan + p[0], p[1]}
	}
	return append(terapkanPasanganTOML(baris[:idx], penuh), baris[idx:]...)
}

// perbaruiDottedRelatifSeksiTOML menangani tabel terkelola yang
// ditulis pengguna dalam bentuk DOTTED-KEY RELATIF di bawah
// header tabel induknya (B-733): sesudah header
// `[model_providers]`, penetapan `routex.base_url = "…"` menamai
// tabel `model_providers.routex` sama persis seperti bentuk
// preamble B-703, tetapi konteksnya adalah rentang header induk
// itu — penulis berbasis header tidak melihatnya, dan header
// `[model_providers.routex]` yang ditempel kemudian ditolak
// parser ("table routex already exists as defined by a dotted
// key") sehingga Configure mustahil atas config yang sah.
// Bila salah satu header INDUK seksi (awalan terpanjang lebih
// dulu) memuat penetapan bertitik dengan sisa jalur seksi ini,
// pasangan terkelola ditulis/diperbarui dalam bentuk dotted
// relatif yang sama di dalam rentang header itu dan TIDAK ada
// header yang ditambahkan; penetapan bertitik tak-terkelola
// untuk tabel yang sama tidak disentuh. Mengembalikan nil bila
// tak ada header induk yang memuat bentuk itu (pemanggil
// menempuh jalur header).
func perbaruiDottedRelatifSeksiTOML(baris []string, seksi string, pairs [][2]string) []string {
	segmen := strings.Split(seksi, ".")
	// B-439+B-479: penetapan di dalam string multiline atau
	// array lintas-baris adalah isi nilai, bukan kode.
	diDalam := petaBarisStrukturTOML(baris)
	for potong := len(segmen) - 1; potong >= 1; potong-- {
		induk := strings.Join(segmen[:potong], ".")
		relatif := strings.Join(segmen[potong:], ".") + "."
		awal, akhir, ok := rentangSeksiTOML(baris, induk)
		if !ok {
			continue
		}
		ada := false
		for i := awal; i < akhir; i++ {
			if diDalam[i] {
				continue
			}
			eq := strings.Index(baris[i], "=")
			if eq <= 0 {
				continue
			}
			if nama := normalisasiNamaSeksiTOML(strings.TrimSpace(baris[i][:eq])); strings.HasPrefix(nama, relatif) {
				ada = true
				break
			}
		}
		if !ada {
			continue
		}
		penuh := make([][2]string, len(pairs))
		for i, p := range pairs {
			penuh[i] = [2]string{relatif + p[0], p[1]}
		}
		isi := terapkanPasanganTOML(baris[awal:akhir], penuh)
		hasil := make([]string, 0, len(baris)+len(pairs))
		hasil = append(hasil, baris[:awal]...)
		hasil = append(hasil, isi...)
		hasil = append(hasil, baris[akhir:]...)
		return hasil
	}
	return nil
}

// perbaruiKunciSeksiTOML memperbarui kunci di dalam seksi TOML yang
// sudah ada tanpa membuang kunci lain di seksi itu; seksi dibuat di
// akhir dokumen bila belum ada.
func perbaruiKunciSeksiTOML(existing, seksi string, pairs [][2]string) string {
	// B-480: BOM dibuang di sini juga, bukan hanya di jalur
	// preamble (B-310) — Grok memanggil fungsi ini langsung atas
	// berkas mentah, jadi BOM dulu BERTAHAN di keluaran dan
	// verifikasi hasil akhir (go-toml) menolaknya: Configure Grok
	// gagal untuk berkas ber-BOM yang oleh jalur Codex (yang
	// melewati preamble) diterima.
	existing = strings.TrimPrefix(existing, "\ufeff")
	baris := pecahBarisTOML(existing)
	awal, akhir, ok := rentangSeksiTOML(baris, seksi)
	if !ok {
		// B-703: tabel mungkin ditulis dotted-key di preamble —
		// tangani dalam bentuk itu; menempel header di atasnya
		// menghasilkan TOML yang ditolak parsernya sendiri.
		if hasil := perbaruiDottedSeksiTOML(baris, seksi, pairs); hasil != nil {
			keluaran := strings.Join(hasil, "\n")
			if !strings.HasSuffix(keluaran, "\n") {
				keluaran += "\n"
			}
			return keluaran
		}
		// B-733: tabel mungkin ditulis dotted-key RELATIF di
		// bawah header induknya — tangani dalam bentuk itu juga;
		// menempel header di atasnya sama-sama menghasilkan TOML
		// yang ditolak parser.
		if hasil := perbaruiDottedRelatifSeksiTOML(baris, seksi, pairs); hasil != nil {
			keluaran := strings.Join(hasil, "\n")
			if !strings.HasSuffix(keluaran, "\n") {
				keluaran += "\n"
			}
			return keluaran
		}
		// B-649: blok seksi baru yang ditempel memakai pemisah
		// dominan berkas asal (CRLF bila CRLF lebih banyak dari
		// LF telanjang), bukan "\n" selalu.
		pem := "\n"
		if n := strings.Count(existing, "\r\n"); n > strings.Count(existing, "\n")-n {
			pem = "\r\n"
		}
		keluaran := existing
		if keluaran != "" && !strings.HasSuffix(keluaran, "\n") {
			keluaran += pem
		}
		var b strings.Builder
		b.WriteString(keluaran)
		if keluaran != "" {
			b.WriteString(pem)
		}
		b.WriteString("[" + seksi + "]" + pem)
		for _, p := range pairs {
			b.WriteString(p[0] + " = " + tomlKutip(p[1]) + pem)
		}
		return b.String()
	}
	isi := terapkanPasanganTOML(baris[awal:akhir], pairs)
	hasil := make([]string, 0, len(baris)+len(pairs))
	hasil = append(hasil, baris[:awal]...)
	hasil = append(hasil, isi...)
	hasil = append(hasil, baris[akhir:]...)
	keluaran := strings.Join(hasil, "\n")
	if !strings.HasSuffix(keluaran, "\n") {
		keluaran += "\n"
	}
	return keluaran
}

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

// barisBerindentasiYAML melaporkan apakah baris diawali spasi/tab.
func barisBerindentasiYAML(l string) bool {
	return strings.HasPrefix(l, " ") || strings.HasPrefix(l, "\t")
}

// lebarIndentasiYAML menghitung lebar indentasi awal baris dalam
// jumlah karakter spasi/tab.
func lebarIndentasiYAML(l string) int {
	n := 0
	for n < len(l) && (l[n] == ' ' || l[n] == '\t') {
		n++
	}
	return n
}

// kunciSubBarisYAML mengekstrak nama kunci dari baris sub-entri blok
// YAML ("<indentasi>nama: nilai" → "nama"), untuk indentasi berapa
// pun lebarnya. Penentuan apakah baris itu sub-kunci LANGSUNG blok
// (bukan kelanjutan nilai yang menjorok lebih dalam) adalah tugas
// pemanggil (saringIsiBlokHermes, yang membandingkan lebar
// indentasi dengan tingkat bloknya) — B-440: definisi lama di sini
// ("tepat 2 spasi atau 1 tab") membuat sub-kunci sah berindentasi 4
// tidak pernah dikenali sebagai sub-kunci. Baris kosong, komentar,
// item daftar, dan baris tanpa pola kunci mengembalikan "".
//
// Nama yang dikembalikan DINORMALKAN dari kutip luarnya (B-372):
// saringan terkelola di susunBlokModelHermes membandingkan nama ini
// dengan "provider"/"default" — subkunci terkutip lolos saringan
// dan tertinggal SESUDAH blok baru, dan pembaca YAML
// last-key-wins (PyYAML Hermes) membaca nilai LAMA sementara
// Configure melaporkan sukses (kelas sukses-bohong B-277).
func kunciSubBarisYAML(baris string) string {
	if !barisBerindentasiYAML(baris) {
		return ""
	}
	trim := strings.TrimSpace(baris)
	if trim == "" || strings.HasPrefix(trim, "#") || strings.HasPrefix(trim, "-") {
		return ""
	}
	idx := strings.Index(trim, ":")
	if idx <= 0 {
		return ""
	}
	return normalkanKunciYAML(strings.TrimSpace(trim[:idx]))
}

// adalahSpasiOracleEnv melaporkan apakah r adalah spasi
// menurut kelas \s regex Unicode yang dipakai oracle
// python-dotenv: unicode.IsSpace Go DITAMBAH U+001C–U+001F
// (FILE/GROUP/RECORD/UNIT SEPARATOR) — \s Python menghitung
// keempatnya spasi, unicode.IsSpace Go tidak (B-669, residu
// B-662: komentar lama di adalahPemisahHorizontalEnv mengklaim
// kelasnya "persis, terverifikasi atas 19 titik kode calon" —
// enumerasi tulisan tangan itu tidak memuat keempat titik ini,
// jadi klaimnya tidak lengkap dan selisihnya bocor di semua
// situs kelas-spasi pemindai).
func adalahSpasiOracleEnv(r rune) bool {
	return unicode.IsSpace(r) || (r >= 0x1C && r <= 0x1F)
}

// adalahPemisahHorizontalEnv melaporkan apakah r adalah spasi
// horizontal menurut kelas pemisah oracle python-dotenv
// ([^\S\r\n]+ di parser-nya): 27 titik kode — seluruh spasi
// kelas \s oracle (adalahSpasiOracleEnv) kecuali pemisah baris
// CR/LF. Kesetaraannya dengan oracle TIDAK lagi diklaim dari
// daftar titik kode tulisan tangan: ia dikunci mekanis untuk
// SETIAP titik kode Unicode oleh
// TestB669KesetaraanKelasPemisahOracle, yang daftarnya
// diturunkan dari enumerasi regex Python (B-669). ZWSP U+200B
// BUKAN anggota di kedua pihak.
func adalahPemisahHorizontalEnv(r rune) bool {
	return r != '\r' && r != '\n' && adalahSpasiOracleEnv(r)
}

// pangkasRuangEnv adalah strings.TrimSpace dengan kelas oracle:
// memangkas spasi kelas \s oracle (adalahSpasiOracleEnv) dari
// kedua ujung teks baris env. strings.TrimSpace Go tidak
// membuang U+001C–U+001F di tepi, sehingga baris yang diawali/
// diakhiri separator itu tidak dikenali pemindai walau oracle
// membacanya sebagai penetapan biasa (B-669: separator di awal
// baris, sesudah `export`, sesudah `=`, dan di sekitar nama).
func pangkasRuangEnv(s string) string {
	return strings.TrimFunc(s, adalahSpasiOracleEnv)
}

// potongAwalanExport membuang awalan kata kunci `export` dari teks
// baris env yang sudah dipangkas, bila kata itu diikuti satu atau
// lebih pemisah horizontal (adalahPemisahHorizontalEnv — B-662:
// oracle memisahkan `export` dari kunci dengan [^\S\r\n]+, bukan
// hanya spasi/tab; bentuk export\f / export\v / export<NBSP>
// dulu tidak terpotong sehingga bentang nilai tak dikenali dan
// kunci terkelola di dalam nilai diganti di tempat). Nama yang
// diawali "export" tanpa pemisah (mis. variabel `exportX`) bukan
// awalan dan dibiarkan.
func potongAwalanExport(s string) string {
	if !strings.HasPrefix(s, "export") {
		return s
	}
	sisa := s[len("export"):]
	if sisa == "" {
		return s
	}
	r, _ := utf8.DecodeRuneInString(sisa)
	if !adalahPemisahHorizontalEnv(r) {
		return s
	}
	return pangkasRuangEnv(sisa)
}

// namaVariabelEnv membaca nama variabel dari satu baris .env,
// toleran terhadap bentuk sah yang ditulis tangan (B-403):
// indentasi di awal baris, awalan "export " (spasi/tab), dan spasi
// di sekitar "=". B-442: nama TERKUTIP (`"OPENAI_API_KEY"=…` atau
// `'OPENAI_API_KEY'=…` — bentuk yang dibaca parser dotenv seperti
// python-dotenv) dinormalkan dengan membuang pasangan kutip
// luarnya, sejajar perlakuan kunci YAML (B-372) dan TOML (B-343) di
// berkas ini; versi lama tidak mengenalinya sehingga baris lama
// tertinggal dan variabel terduplikasi. Mengembalikan "" untuk
// baris yang bukan penetapan variabel (komentar, baris kosong,
// tanpa "=").
func namaVariabelEnv(l string) string {
	s := potongAwalanExport(pangkasRuangEnv(l))
	idx := strings.Index(s, "=")
	if idx < 0 {
		return ""
	}
	nama := pangkasRuangEnv(s[:idx])
	if len(nama) >= 2 {
		if (nama[0] == '"' && nama[len(nama)-1] == '"') ||
			(nama[0] == '\'' && nama[len(nama)-1] == '\'') {
			nama = pangkasRuangEnv(nama[1 : len(nama)-1])
		}
	}
	return nama
}

// pecahBarisEnv membelah satu baris .env/skrip menjadi nama dan
// nilai variabelnya memakai pengenalan yang sama seperti
// namaVariabelEnv (awalan export spasi/tab, nama terkutip, spasi di
// sekitar "="). Dipakai fungsi redaksi/pembersihan skrip supaya
// bentuk tulis yang dikenali di SATU tempat dikenali di semua
// tempat (B-444). ok=false untuk baris bukan penetapan variabel.
func pecahBarisEnv(l string) (nama, nilai string, ok bool) {
	s := potongAwalanExport(pangkasRuangEnv(l))
	idx := strings.Index(s, "=")
	if idx < 0 {
		return "", "", false
	}
	nama = namaVariabelEnv(l)
	if nama == "" {
		return "", "", false
	}
	return nama, pangkasRuangEnv(s[idx+1:]), true
}

// rentangKutipEnv adalah satu bentang nilai terkutip multiline yang
// TERTUTUP dalam konten .env: baris pembuka (buka — garis variabelnya
// sendiri) sampai baris penutup (tutup, inklusif — baris yang memuat
// kutip penutup). Baris-baris di antara keduanya adalah ISI nilai,
// bukan penetapan variabel.
type rentangKutipEnv struct {
	buka, tutup int
}

// dalamRentangKutipEnv melaporkan apakah baris ke-i berada di DALAM
// bentang terkutip (bukan garis pembukanya): isi nilai, bukan
// penetapan variabel.
func dalamRentangKutipEnv(bentang []rentangKutipEnv, i int) bool {
	for _, r := range bentang {
		if i > r.buka && i <= r.tutup {
			return true
		}
	}
	return false
}

// cariKutipPenutupEnv melaporkan apakah s memuat kutip penutup.
// Backslash meloloskan karakter berikut untuk KEDUA jenis kutip
// (`\"` maupun `\'` tidak menutup) — B-628: komentar lama yang
// menyatakan kutip tunggal tidak mengenal lolos TERBUKTI SALAH
// untuk kedua parser tujuan (oracle python-dotenv 1.2.4:
// `FOO='a\'b'` → `a'b`; joho/godotenv: `\'` juga tidak menutup,
// nilai berlanjut melewati baris itu).
func cariKutipPenutupEnv(s string, kutip byte) bool {
	for k := 0; k < len(s); k++ {
		if s[k] == '\\' {
			k++
			continue
		}
		if s[k] == kutip {
			return true
		}
	}
	return false
}

// barisEnv adalah satu baris konten .env beserta pemisah garis
// asalnya (B-636, sejajar barisYAML B-588): pemisah disimpan
// supaya gabungan ulang adalah identitas byte atas teks asal.
type barisEnv struct {
	teks string
	pem  string
}

// pecahBarisBerpemisaahEnv memecah konten .env pada pemisah garis
// dotenv (B-636): LF, CRLF (satu pemisah), dan CR saja — ketiganya
// pemisah baris menurut python-dotenv (oracle 1.2.4:
// `FOO=1\rBAR=2\n` → `FOO=1, BAR=2`) maupun joho/godotenv
// (keduanya mengurai `FOO=1\rBAR=2` menjadi dua variabel). NEL
// (U+0085) dan LINE/PARAGRAPH SEPARATOR (U+2028/U+2029) BUKAN
// pemisah dotenv (oracle: `FOO=1\x85BAR=2` terbaca satu variabel
// bernilai `1\x85BAR=2`) sehingga TIDAK ikut dipecah — berbeda
// dari pemecah YAML B-571/B-588 yang mengenalnya. Hasilnya
// meniru strings.Split pada "\n": pemisah akhir menghasilkan
// elemen kosong penutup, dan teks tanpa pemisah menghasilkan
// satu elemen utuh.
func pecahBarisBerpemisaahEnv(teks string) []barisEnv {
	var baris []barisEnv
	awal := 0
	for i := 0; i < len(teks); {
		var pem string
		switch teks[i] {
		case '\r':
			pem = "\r"
			i++
			if i < len(teks) && teks[i] == '\n' {
				pem = "\r\n"
				i++
			}
		case '\n':
			pem = "\n"
			i++
		default:
			i++
			continue
		}
		baris = append(baris, barisEnv{teks: teks[awal : i-len(pem)], pem: pem})
		awal = i
	}
	baris = append(baris, barisEnv{teks: teks[awal:], pem: ""})
	return baris
}

// teksBarisEnv mengambil isi tiap baris (tanpa pemisah) untuk
// pemindai berbasis []string (pindaiRentangKutipEnv,
// verifikasiEnvHermes).
func teksBarisEnv(baris []barisEnv) []string {
	teks := make([]string, len(baris))
	for i, b := range baris {
		teks[i] = b.teks
	}
	return teks
}

// pemisahDominanEnv memilih pemisah garis untuk baris BARU yang
// ditempel penulis .env (B-649, sejajar pemisahDominanYAML
// B-635): pemisah yang paling sering muncul di berkas asal;
// berkas kosong atau satu baris tanpa pemisah → "\n" baku.
// Seri TIDAK selalu menghasilkan "\n" (B-696): calon diperiksa
// berurutan ("\n", "\r\n", "\r") dengan perbandingan ketat,
// jadi seri dimenangkan calon seri yang paling awal urutannya
// — seri CRLF lawan CR menghasilkan "\r\n" (dikunci
// TestB696SeriPemisahDominan). Baris yang diganti di tempat
// tidak memakai fungsi ini — ia mewarisi pemisah asalnya
// sendiri (B-636). Sebelumnya tempelan selalu "\n", jadi
// berkas CR murni / CRLF tercampur LF tepat pada baris yang
// baru ditulis.
func pemisahDominanEnv(baris []barisEnv) string {
	hitung := map[string]int{}
	for _, b := range baris {
		if b.pem != "" {
			hitung[b.pem]++
		}
	}
	pem := "\n"
	terbanyak := 0
	for _, calon := range []string{"\n", "\r\n", "\r"} {
		if hitung[calon] > terbanyak {
			terbanyak = hitung[calon]
			pem = calon
		}
	}
	return pem
}

// sambungBarisEnv menyatukan baris beserta pemisah asalnya, tanpa
// mengubah apa pun.
func sambungBarisEnv(baris []barisEnv) string {
	var b strings.Builder
	for _, l := range baris {
		b.WriteString(l.teks)
		b.WriteString(l.pem)
	}
	return b.String()
}

// pecahPembukaBentangEnv membaca nilai awal dari satu baris
// untuk keperluan PEMINDAIAN BENTANG (pindaiRentangKutipEnv),
// mengikuti tata bahasa penetapan python-dotenv (oracle 1.2.4,
// parser.py) — BUKAN pengenalan longgar namaVariabelEnv/
// pecahBarisEnv. Perbedaannya menentukan baris mana yang boleh
// membuka bentang nilai multiline:
//
//   - B-642: baris yang BUKAN penetapan bagi dotenv tidak boleh
//     membuka bentang. Komentar (diawali '#') diabaikan dotenv
//     seluruhnya; kunci tak-terkutipnya adalah [^=\#\s]+ — nama
//     memuat spasi/tab atau '#' (FOO BAR=…, FOO#X=…) tidak
//     membuka nilai apa pun. Pemindai lama menerima ketiganya
//     sebagai "penetapan" dan membuka BENTANG SEMU: duplikat
//     kunci terkelola di dalamnya dipertahankan sebagai isi
//     nilai, lalu dotenv last-wins membaca kunci LAMA sesudah
//     Configure melaporkan sukses.
//   - B-643: kunci TERKUTIP TUNGGAL boleh memuat '=' di
//     dalamnya ('FO=O'='bar… — pola '([^']+)' di parser
//     oracle), jadi '=' pertama di dalam kutip kunci BUKAN
//     pemisah nama/nilai. Pemindai lama memecah di '=' pertama
//     itu, tak melihat bentang, dan baris kunci terkelola di
//     dalam nilai diganti di tempat (kunci hilang ditelan
//     nilai, kelas B-604). Kunci terkutip GANDA tidak punya
//     pola ini di dotenv — ia jatuh ke jalur tak-terkutip dan
//     terpotong di '=' pertama, sepakat dengan perilaku lama.
//
// ok=false berarti baris ini bukan pembuka penetapan menurut
// dotenv (komentar, tanpa '=', kunci tak-terkutip tak sah,
// kunci terkutip tanpa '=' sesudahnya).
func pecahPembukaBentangEnv(l string) (nilai string, ok bool) {
	s := potongAwalanExport(pangkasRuangEnv(l))
	if s == "" || s[0] == '#' {
		return "", false
	}
	if s[0] == '\'' {
		tutup := strings.IndexByte(s[1:], '\'')
		if tutup <= 0 {
			return "", false // tanpa penutup, atau kunci kosong
		}
		sisa := pangkasRuangEnv(s[1+tutup+1:])
		if !strings.HasPrefix(sisa, "=") {
			return "", false
		}
		return sisa[1:], true
	}
	idx := strings.Index(s, "=")
	if idx < 0 {
		return "", false
	}
	nama := pangkasRuangEnv(s[:idx])
	// B-662: pola kunci tak-terkutip oracle adalah [^=\#\s]+ —
	// \s adalah SELURUH White_Space Unicode (termasuk NBSP dan
	// ruang Unicode lain), bukan hanya spasi/tab ASCII; nama
	// ber-NBSP dulu lolos sebagai kunci sah dan membuka bentang
	// semu, padahal oracle membuang baris itu sebagai binding
	// galat. B-669: kelasnya adalah \s oracle PENUH
	// (adalahSpasiOracleEnv) — unicode.IsSpace Go saja masih
	// melewatkan nama ber-U+001C–U+001F sebagai kunci sah.
	if nama == "" || strings.Contains(nama, "#") ||
		strings.IndexFunc(nama, adalahSpasiOracleEnv) >= 0 {
		return "", false
	}
	return s[idx+1:], true
}

// pindaiRentangKutipEnv memindai konten .env dan mengembalikan
// semua bentang nilai terkutip multiline yang TERTUTUP (B-604):
// nilai yang dibuka `"`/`'` sesudah `=` dan baru ditutup pada
// baris berikutnya. Pemindai ini SATU-SATUNYA definisi
// "sadar kutip multiline" di berkas ini — dipakai perbaruiBarisEnv
// maupun verifikasiEnvHermes supaya keduanya sepakat tentang
// baris mana yang isi nilai dan mana yang variabel. Pembuka
// bentang dikenali lewat pecahPembukaBentangEnv (tata bahasa
// dotenv), bukan pecahBarisEnv (B-642/B-643).
//
// Semantiknya mengikuti python-dotenv (pemuat tujuan Hermes,
// dibuktikan oracle atas 9 sel PB15 + 3 kontrol):
//   - bentang yang TIDAK PERNAH tertutup sampai EOF DIBUANG:
//     pernyataan pembukanya tak terurai, baris-baris sesudahnya
//     dibaca normal (kontrol C1: FOO="bar lalu kunci — kuncinya
//     tetap terbaca);
//   - `"""` menutup sebaris (kutip kedua menutup yang pertama),
//     jadi bukan bentang (sel 9b: kuncinya tetap terbaca);
//   - nilai yang membuka DAN menutup pada baris yang sama
//     (`FOO=""`, `FOO="bar"`) bukan bentang;
//   - kutip yang bukan di awal nilai (`FOO=bar"baz`) bukan pembuka.
//   - B-628: backslash meloloskan karakter berikut untuk KEDUA
//     jenis kutip (`\'` tidak menutup nilai terkutip tunggal —
//     terbukti oracle python-dotenv dan godotenv); tanpa ini
//     bentang `FOO='a\'b` … `c'` terpotong di baris pembuka dan
//     baris kunci di dalamnya diganti di tempat.
//   - B-636: pemisah barisnya adalah LF, CRLF, dan CR telanjang
//     (pecahBarisBerpemisaahEnv) — satu "baris-\n" dapat memuat
//     dua baris dotenv.
//   - B-661: pernyataan yang dibuka KUNCI terkutip tunggal
//     multiline juga bentang (bentangKunciTerkutipEnv): nama
//     kunci boleh melintasi baris di dotenv, jadi baris mirip
//     penetapan di dalam nama itu adalah isi nama, bukan
//     variabel.
func pindaiRentangKutipEnv(konten string) []rentangKutipEnv {
	// B-636: pemecahan memakai pecahBarisBerpemisaahEnv (CR
	// telanjang juga pemisah dotenv), bukan strings.Split "\n".
	baris := teksBarisEnv(pecahBarisBerpemisaahEnv(konten))
	var bentang []rentangKutipEnv
	for i := 0; i < len(baris); i++ {
		// B-661: bentang pernyataan berkunci terkutip multiline
		// diperiksa lebih dulu — pembukanya bukan penetapan
		// menurut pecahPembukaBentangEnv (kutip kuncinya tidak
		// tertutup pada baris yang sama).
		if r, ok := bentangKunciTerkutipEnv(baris, i); ok {
			bentang = append(bentang, r)
			i = r.tutup // lanjut sesudah bentang
			continue
		}
		nilai, ok := pecahPembukaBentangEnv(baris[i])
		if !ok {
			continue
		}
		nilai = pangkasRuangEnv(nilai)
		if nilai == "" {
			continue
		}
		var kutip byte
		switch nilai[0] {
		case '"':
			kutip = '"'
		case '\'':
			kutip = '\''
		default:
			continue
		}
		if cariKutipPenutupEnv(nilai[1:], kutip) {
			continue // menutup pada baris yang sama
		}
		for j := i + 1; j < len(baris); j++ {
			if cariKutipPenutupEnv(baris[j], kutip) {
				bentang = append(bentang, rentangKutipEnv{buka: i, tutup: j})
				i = j // lanjut sesudah bentang
				break
			}
		}
		// Tanpa penutup sampai EOF: bentang tak-tertutup dibuang
		// (lihat komentar fungsi) — i maju normal.
	}
	return bentang
}

// bentangKunciTerkutipEnv mengenali bentang PERNYATAAN yang
// dibuka kunci terkutip tunggal MULTILINE mulai baris ke-i
// (B-661): python-dotenv membaca nama kunci terkutip dengan pola
// '([^']+)' — [^'] memuat newline, jadi nama kunci boleh
// melintasi baris; baris-baris di dalam nama itu (termasuk yang
// mirip penetapan kunci terkelola) adalah ISI nama, bukan
// variabel. Pemindai per-baris dulu buta terhadapnya: baris
// pembuka `'FOO` tak punya penutup sebaris sehingga tak membuka
// bentang, dan baris kunci terkelola di dalam nama diganti di
// tempat — Configure sukses padahal oracle membaca kunci sebagai
// absent (kunci hilang ditelan nama, kelas B-604).
//
// Semantik yang diikuti (terverifikasi oracle 1.2.4):
//   - kutip penutup kunci adalah kutip tunggal PERTAMA yang
//     ditemukan sesudah pembuka (pola oracle tidak mengenal
//     lolos backslash untuk kunci — berbeda dari nilai, B-628);
//   - pernyataan terbentang sampai baris penutup kunci itu,
//     dengan atau tanpa '=' sesudahnya (tanpa '=' pun oracle
//     membuang seluruh pernyataan itu sebagai binding galat);
//   - bila sesudah penutup kunci ada '=' dan nilai terkutip yang
//     membuka bentang nilai, bentang diperpanjang menutup nilai
//     itu; nilai yang tak pernah tertutup TIDAK membatalkan
//     bentang nama kunci (B-670, koreksi PB19 atas bacaan lama):
//     oracle membuang pernyataan itu sampai baris penutup
//     kunci, jadi kunci di dalam nama tetap tertelan (absent)
//     dan hanya baris-baris nilai sesudah penutup kunci yang
//     dibaca normal sebagai baris tersendiri;
//   - kunci yang tak pernah tertutup sampai EOF juga bukan
//     bentang (baris sesudahnya dibaca normal oleh oracle).
func bentangKunciTerkutipEnv(baris []string, i int) (rentangKutipEnv, bool) {
	s := potongAwalanExport(pangkasRuangEnv(baris[i]))
	if s == "" || s[0] != '\'' {
		return rentangKutipEnv{}, false
	}
	if strings.IndexByte(s[1:], '\'') >= 0 {
		// Tertutup pada baris yang sama — wilayah
		// pecahPembukaBentangEnv (B-643).
		return rentangKutipEnv{}, false
	}
	for j := i + 1; j < len(baris); j++ {
		idx := strings.IndexByte(baris[j], '\'')
		if idx < 0 {
			continue
		}
		tutup := j
		sisa := pangkasRuangEnv(baris[j][idx+1:])
		if strings.HasPrefix(sisa, "=") {
			nilai := pangkasRuangEnv(sisa[1:])
			if nilai != "" && (nilai[0] == '"' || nilai[0] == '\'') &&
				!cariKutipPenutupEnv(nilai[1:], nilai[0]) {
				for k := j + 1; k < len(baris); k++ {
					if cariKutipPenutupEnv(baris[k], nilai[0]) {
						tutup = k
						break
					}
				}
				// Penutup nilai tak ditemukan: bentang tetap
				// berakhir di baris penutup kunci (B-670).
			}
		}
		return rentangKutipEnv{buka: i, tutup: tutup}, true
	}
	return rentangKutipEnv{}, false
}

// perbaruiBarisEnv menetapkan satu variabel di konten berkas .env
// (baris NAMA=nilai), mengganti baris lama atau menambahkan di akhir;
// variabel lain dipertahankan.
func perbaruiBarisEnv(existing, nama, nilai string) string {
	// B-374: BOM di awal berkas (penyunting Windows) dibuang lebih
	// dulu, sejajar jalur TOML (B-310) dan YAML (B-344): BOM
	// menempel pada nama variabel pertama sehingga awalan NAMA=
	// tidak pernah cocok — baris lama tertinggal dan salinan baru
	// ditambahkan, meninggalkan variabel ganda yang bacaan
	// efektifnya bergantung parser dotenv.
	existing = strings.TrimPrefix(existing, "\ufeff")
	// B-636: pemecahan memakai pecahBarisBerpemisaahEnv (CR
	// telanjang juga pemisah dotenv; pemisah tiap baris disimpan)
	// supaya satu "baris-\n" tidak lagi dapat memuat dua baris
	// dotenv: `OPENAI_API_KEY=lama\rFOO=1` dulu diganti sebaris
	// dan FOO=1 hilang senyap, sementara `FOO=1\rOPENAI_API_KEY=lama`
	// dulu tak pernah cocok sehingga kunci ditempel ganda.
	baris := pecahBarisBerpemisaahEnv(existing)
	// B-604: sadar kutip multiline — baris di dalam nilai terkutip
	// multiline tertutup adalah ISI nilai, bukan penetapan variabel:
	// tidak diganti, tidak dibuang sebagai "duplikat". Tanpa ini,
	// baris OPENAI_API_KEY=... yang kebetulan berada di dalam nilai
	// FOO="..." diganti di tempat dan Configure sukses padahal
	// python-dotenv menelannya sebagai isi nilai (kunci hilang).
	bentang := pindaiRentangKutipEnv(existing)
	tertulis := false
	// B-379: saringan akhir dulu membuang SETIAP baris kosong dari
	// berkas yang sudah memuat variabelnya — termasuk baris kosong
	// pemisah antargrup yang sengaja ditulis pengguna. Yang wajib
	// dibuang hanya baris yang dikosongkan fungsi ini sendiri
	// sebagai duplikat; catat indeksnya.
	dibuang := make(map[int]bool)
	for i, lb := range baris {
		l := lb.teks
		if dalamRentangKutipEnv(bentang, i) {
			continue
		}
		// B-403: pencocokan lewat namaVariabelEnv, bukan awalan
		// mentah NAMA= — bentuk sah yang ditulis tangan (indentasi,
		// awalan "export ", spasi di sekitar "=") dulu tidak pernah
		// cocok, jadi baris lama tertinggal dan salinan kanonik
		// ditambahkan: variabel ganda yang bacaan efektifnya
		// bergantung parser dotenv. Baris yang cocok diganti
		// bentuk kanoniknya.
		if namaVariabelEnv(l) == nama {
			if tertulis {
				baris[i].teks = ""
				dibuang[i] = true
				continue
			}
			baris[i].teks = nama + "=" + nilai
			tertulis = true
			// B-604: bila baris terkelola lama membuka nilai
			// terkutip multiline, baris-baris lanjutannya adalah
			// isi nilai lama — buang sampai baris penutupnya,
			// supaya tidak tertinggal sebagai baris yatim
			// (`baz"`) yang merusak urai .env.
			for _, r := range bentang {
				if r.buka == i {
					for j := i + 1; j <= r.tutup; j++ {
						dibuang[j] = true
					}
					break
				}
			}
		}
	}
	hasil := make([]barisEnv, 0, len(baris)+1)
	for i, lb := range baris {
		if dibuang[i] {
			continue
		}
		hasil = append(hasil, lb)
	}
	// B-636: gabungan ulang memakai pemisah asal tiap baris —
	// keluaran identik byte dengan masukan kecuali baris yang
	// diganti/dibuang/ditambahkan; CR/CRLF dipertahankan.
	keluaran := sambungBarisEnv(hasil)
	// Pemisah garis penutup: "\n" maupun "\r" sudah memisahkan
	// baris terakhir dari tempelan; hanya berkas tanpa pemisah
	// akhir yang butuh pemisah tambahan. B-649: baris tempel dan
	// pemisah tambahan itu memakai pemisah DOMINAN berkas asal
	// (pemisahDominanEnv), bukan "\n" selalu.
	if !tertulis {
		pem := pemisahDominanEnv(baris)
		if keluaran != "" && !strings.HasSuffix(keluaran, "\n") && !strings.HasSuffix(keluaran, "\r") {
			keluaran += pem
		}
		keluaran += nama + "=" + nilai + pem
		return keluaran
	}
	if !strings.HasSuffix(keluaran, "\n") && !strings.HasSuffix(keluaran, "\r") {
		keluaran += pemisahDominanEnv(baris)
	}
	return keluaran
}

// --- Verifikasi hasil akhir Configure (B-439…B-442) ---
//
// Kelas bug B-439/B-440/B-441 berbagi satu watak: penyunting teks
// per-baris melaporkan sukses atas bentuk sah yang tidak ia
// kenali. Perbaikan per-bentuk saja tidak menutup kelasnya, jadi
// setiap berkas TOML/YAML/.env yang disunting Configure kini
// diverifikasi HASIL AKHIRNYA di titik bersama ini sebelum ditulis:
// konten final wajib terurai dengan parser sungguhan (pelletier
// go-toml untuk TOML, go.yaml.in/yaml/v3 untuk YAML — keduanya
// dependensi yang sudah dipakai repo) DAN kunci terkelola yang
// diniatkan wajib terbaca efektif dengan nilai yang diniatkan.
// Kegagalan verifikasi mengembalikan galat dari
// applyToolSpecificConfig, dan Configure memulihkan seluruh
// jepretan berkasnya (pulihkanSemua) — tidak ada lagi sukses atas
// hasil yang tidak terbukti.

func verifikasiHasilTOML(konten string, preamble [][2]string, seksi map[string][][2]string) error {
	var doc map[string]any
	if err := toml.Unmarshal([]byte(konten), &doc); err != nil {
		return fmt.Errorf("hasil sunting TOML tidak terurai: %w", err)
	}
	for _, p := range preamble {
		if v, ok := doc[p[0]].(string); !ok || v != p[1] {
			return fmt.Errorf("hasil sunting TOML: kunci tingkat-atas %q tidak efektif (terbaca %v)", p[0], doc[p[0]])
		}
	}
	for namaSeksi, pairs := range seksi {
		tbl := doc
		for _, seg := range strings.Split(namaSeksi, ".") {
			anak, ok := tbl[seg].(map[string]any)
			if !ok {
				return fmt.Errorf("hasil sunting TOML: seksi %q tidak efektif", namaSeksi)
			}
			tbl = anak
		}
		for _, p := range pairs {
			if v, ok := tbl[p[0]].(string); !ok || v != p[1] {
				return fmt.Errorf("hasil sunting TOML: kunci %q di seksi %q tidak efektif (terbaca %v)", p[0], namaSeksi, tbl[p[0]])
			}
		}
	}
	return nil
}

// entriKunciTOML adalah satu penetapan kunci yang terbaca dari
// baris logis dokumen: seksi berjalan ("" = preamble), nama kunci
// ternormalisasi, dan teks nilai apa adanya sesudah '='.
type entriKunciTOML struct {
	seksi string
	kunci string
	nilai string
}

// daftarKunciTOML mengekstrak penetapan kunci per baris logis dari
// dokumen mentah — termasuk dokumen yang TIDAK terurai parser
// (mis. ber-CR telanjang), karena justru dokumen semacam itu yang
// harus diperiksa pelestariannya (B-681). Baris di dalam struktur
// nilai lintas-baris dan baris tanpa '=' yang sah dilewati.
func daftarKunciTOML(konten string) []entriKunciTOML {
	baris := pecahBarisTOML(strings.TrimPrefix(konten, "\ufeff"))
	diDalam := petaBarisStrukturTOML(baris)
	seksi := ""
	var hasil []entriKunciTOML
	for i, l := range baris {
		if diDalam[i] {
			continue
		}
		if nama := namaSeksiTOML(l); nama != "" {
			seksi = nama
			continue
		}
		eq := strings.Index(l, "=")
		if eq <= 0 {
			continue
		}
		nama := normalisasiNamaSeksiTOML(strings.TrimSpace(l[:eq]))
		if nama == "" {
			continue
		}
		// B-703: penetapan bertitik (a.b.k = v) menamai kunci k
		// di tabel a.b — catat dalam identitas semantik itu
		// (seksi = jalur tabel gabungan konteks berjalan + awalan
		// bertitik, kunci = segmen terakhir), supaya
		// verifikasiPelestarianTOML membandingkannya setara
		// dengan penetapan di dalam header seksinya: kunci
		// terkelola yang ditulis pengguna bentuk dotted tidak
		// lagi terbaca sebagai kunci asing yang "berubah nilai".
		// Pemisahan pada titik TERAKHIR nama ternormalisasi;
		// perlakuan simetris di kedua dokumen yang dibandingkan.
		penuh := nama
		if seksi != "" {
			penuh = seksi + "." + nama
		}
		seksiEntri, kunciEntri := "", penuh
		if titik := strings.LastIndex(penuh, "."); titik >= 0 {
			seksiEntri, kunciEntri = penuh[:titik], penuh[titik+1:]
		}
		hasil = append(hasil, entriKunciTOML{
			seksi: seksiEntri,
			kunci: kunciEntri,
			nilai: strings.TrimSpace(l[eq+1:]),
		})
	}
	return hasil
}

// verifikasiPelestarianTOML adalah pasangan verifikasiHasilTOML
// dari arah sebaliknya (B-681): verifikasiHasilTOML hanya
// membuktikan pasangan TERKELOLA efektif, sehingga kehilangan
// kunci TAK-terkelola milik pengguna lolos senyap. Fungsi ini
// menuntut setiap penetapan kunci tak-terkelola pada dokumen asal
// tetap hadir pada hasil — di seksi yang sama, dengan teks nilai
// yang sama, dalam urutan yang sama (subsekuens per seksi).
// terkelola memetakan nama seksi ("" = preamble) ke himpunan nama
// kunci yang memang diubah penulis dan dikecualikan dari tuntutan
// ini (keefektifannya dibuktikan verifikasiHasilTOML). Perhatikan
// dokumen asal dibandingkan dalam bentuk baris logis, bukan hasil
// urai: dokumen ber-CR telanjang tidak terurai sama sekali,
// tetapi kunci-kuncinya tetap hak pengguna yang harus lestari.
func verifikasiPelestarianTOML(asal, hasil string, terkelola map[string]map[string]bool) error {
	perSeksi := make(map[string][]entriKunciTOML)
	for _, e := range daftarKunciTOML(hasil) {
		perSeksi[e.seksi] = append(perSeksi[e.seksi], e)
	}
	penunjuk := make(map[string]int)
	for _, e := range daftarKunciTOML(asal) {
		if terkelola[e.seksi][e.kunci] {
			continue
		}
		daftar := perSeksi[e.seksi]
		j := penunjuk[e.seksi]
		for j < len(daftar) && (daftar[j].kunci != e.kunci || daftar[j].nilai != e.nilai) {
			j++
		}
		if j >= len(daftar) {
			if e.seksi == "" {
				return fmt.Errorf("hasil sunting TOML: kunci tak-terkelola %q di preamble hilang atau berubah nilai — penulisan dibatalkan agar konfigurasi pengguna tidak hilang", e.kunci)
			}
			return fmt.Errorf("hasil sunting TOML: kunci tak-terkelola %q di seksi %q hilang atau berubah nilai — penulisan dibatalkan agar konfigurasi pengguna tidak hilang", e.kunci, e.seksi)
		}
		penunjuk[e.seksi] = j + 1
	}
	return nil
}

// himpunanKunciTOML mengubah daftar pasangan menjadi himpunan
// nama kunci, untuk peta terkelola verifikasiPelestarianTOML.
func himpunanKunciTOML(pairs [][2]string) map[string]bool {
	h := make(map[string]bool, len(pairs))
	for _, p := range pairs {
		h[p[0]] = true
	}
	return h
}

// uraiYAMLUtuh mengurai seluruh dokumen dalam konten YAML; galat
// urai apa pun — termasuk kunci ganda yang ditolak parser —
// dikembalikan apa adanya.
func uraiYAMLUtuh(konten string) (map[string]any, error) {
	dec := yaml.NewDecoder(strings.NewReader(konten))
	var pertama map[string]any
	for {
		var doc map[string]any
		err := dec.Decode(&doc)
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, err
		}
		if pertama == nil {
			pertama = doc
		}
	}
	return pertama, nil
}

func verifikasiHasilYAMLTingkatAtas(konten string, pairs [][2]string) error {
	doc, err := uraiYAMLUtuh(konten)
	if err != nil {
		// B-560: galat duplikasi atas kunci TERKELOLA yang
		// disertai kutip tak tertutup di isi skalar blok TIDAK
		// boleh menamai duplikasi sebagai sebab — akarnya
		// adalah skalar semu yang menelan struktur asli.
		// Duplikasi kunci TAK-terkelola yang tulen tetap
		// dilaporkan apa adanya (di sana duplikasi memang
		// sebabnya).
		if sebab := diagnosisKutipSkalarBlok(konten, pairs, err); sebab != "" {
			return fmt.Errorf("hasil sunting YAML: %s", sebab)
		}
		return fmt.Errorf("hasil sunting YAML tidak terurai: %w", err)
	}
	for _, p := range pairs {
		if v, ok := doc[p[0]].(string); !ok || v != p[1] {
			return fmt.Errorf("hasil sunting YAML: kunci tingkat-atas %q tidak efektif (terbaca %v)", p[0], doc[p[0]])
		}
	}
	return nil
}

// diagnosisKutipSkalarBlok memeriksa apakah galat urai hasil
// sunting adalah duplikasi kunci TERKELOLA yang disebabkan kutip
// tak tertutup di isi skalar blok (B-560) — bukan duplikasi di
// berkas masukan: penyunting membuang duplikat terkelola yang
// terlihat, jadi kunci terkelola yang tertulis dua kali berarti
// penyunting salah membaca struktur berkas. Mengembalikan pesan
// sebab-akar, atau "" bila diagnosis tidak berlaku (galat bukan
// duplikasi, kunci yang ganda bukan terkelola, atau tidak ada
// kutip blok yang terbukti menelan baris kunci itu — pesan
// duplikasi apa adanya dari pemanggil tetap jujur di sana).
func diagnosisKutipSkalarBlok(konten string, pairs [][2]string, errUrai error) string {
	kunci := kunciGandaDariGalatYAML(errUrai)
	if kunci == "" {
		return ""
	}
	terkelola := false
	for _, p := range pairs {
		if p[0] == kunci {
			terkelola = true
			break
		}
	}
	if !terkelola {
		return ""
	}
	// B-588/R1-W4: bila kunci yang ganda tersembunyi di balik
	// pemisah garis di dalam satu baris-"\n", penyebabnya adalah
	// pemisah itu — bukan kutip di isi skalar blok (diagnosis
	// B-560 yang keliru untuk kelas ini: kutip itu hanya isi
	// skalar blok, sedangkan kunci terselundup adalah baris
	// sungguhan yang tidak dilihat penulis). Periksa dulu
	// sebelum diagnosis kutip.
	if sebab := sebabPemisahTersembunyiYAML(konten, kunci); sebab != "" {
		return sebab
	}
	if pembuka, ok := cariKutipBlokMenelanKunciYAML(konten, kunci); ok {
		return fmt.Sprintf("kunci terkelola %q tertulis dua kali karena kutip tak tertutup di isi skalar blok (%q) membuat penyunting salah membaca struktur — bukan duplikasi di berkas masukan; tutup kutip itu, lalu coba lagi", kunci, pembuka)
	}
	return fmt.Sprintf("kunci terkelola %q tertulis dua kali karena penyunting salah membaca struktur berkas — bukan duplikasi di berkas masukan (penyunting membuang duplikat terkelola yang terlihat); periksa struktur di sekitar kunci itu — kemungkinan penyebabnya termasuk pemisah garis tersembunyi (CR, NEL U+0085, LS U+2028, atau PS U+2029) yang menyembunyikan kunci itu di dalam satu baris — lalu coba lagi", kunci)
}

// sebabPemisahTersembunyiYAML memeriksa apakah kunci yang
// ganda tersembunyi di balik pemisah garis YAML (CR, NEL, LS,
// PS) di dalam satu baris-"\n" (B-588/R1-W4): baris sejati yang
// diawali pemisah tersembunyi — bukan "\n"/CRLF — adalah baris
// yang tidak dilihat penulis lama saat menulis ulang. Baris di
// dalam skalar (dalam) bukan kunci sungguhan dan tidak
// dihitung. Mengembalikan pesan sebab-akar, atau "" bila tidak
// terbukti.
func sebabPemisahTersembunyiYAML(konten, kunci string) string {
	baris := pecahBarisBerpemisaahYAML(konten)
	dalam := petaDalamSkalarYAML(teksBarisYAML(baris))
	for i := 1; i < len(baris); i++ {
		pem := baris[i-1].pem
		if pem == "\n" || pem == "\r\n" || pem == "" {
			continue // baris ini terlihat (awal baris-"\n")
		}
		if dalam[i] {
			continue
		}
		if kunciKolomNolYAML(baris[i].teks) == kunci {
			return fmt.Sprintf("kunci terkelola %q tertulis dua kali karena pemisah garis tersembunyi (%s) menyembunyikan kemunculan kunci itu di dalam satu baris, sehingga penyunting tidak melihatnya saat menulis ulang — bukan duplikasi di berkas masukan; ganti pemisah itu dengan baris baru biasa (LF), lalu coba lagi", kunci, namaPemisahGarisYAML(pem))
		}
	}
	return ""
}

// kunciGandaDariGalatYAML mengambil nama kunci dari galat
// duplikasi yaml.v3 ("mapping key \"X\" already defined").
// "" bila galatnya bukan duplikasi.
func kunciGandaDariGalatYAML(err error) string {
	if err == nil {
		return ""
	}
	pesan := err.Error()
	awalan := `mapping key "`
	i := strings.Index(pesan, awalan)
	if i < 0 {
		return ""
	}
	sisa := pesan[i+len(awalan):]
	j := strings.Index(sisa, `"`)
	if j < 0 {
		return ""
	}
	return sisa[:j]
}

// kunciKolomNolYAML mengekstrak nama kunci dari baris kolom-0
// "nama: ..." ("" bila bukan baris kunci kolom-0).
func kunciKolomNolYAML(line string) string {
	if line == "" || line[0] == ' ' || line[0] == '\t' || line[0] == '#' {
		return ""
	}
	idx := strings.Index(line, ":")
	if idx <= 0 {
		return ""
	}
	return normalkanKunciYAML(strings.TrimSpace(line[:idx]))
}

// cariKutipBlokMenelanKunciYAML membuktikan mekanisme B-560 atas
// teks hasil sunting: ia mensimulasikan pelacak NAIF pra-B-560
// (kutip di isi skalar blok pun membuka skalar) dan melaporkan
// baris pembuka skalar semu itu — HANYA bila skalar semu
// tersebut masih terbuka saat baris kunci terkelola yang ganda
// tercapai, yaitu bila ia terbukti menelan baris itu. Batas
// ketepatan: simulasi memakai pengenal pembuka blok yang sama
// dengan pelacak (awalSkalarBlokYAML); bentuk pembuka yang tidak
// dikenali pelacak tidak terdiagnosis di sini dan jatuh ke pesan
// umum diagnosisKutipSkalarBlok.
func cariKutipBlokMenelanKunciYAML(konten, kunci string) (pembuka string, ok bool) {
	induk := -1 // indentasi induk skalar blok (keadaan BENAR)
	var kutipBenar byte
	var naif byte // keadaan kutip NAIF: isi blok pun membuka
	pembukaAktif := ""
	// B-588: diagnosis berjalan atas baris YAML sejati, bukan
	// baris-"\n" — keluaran penulis kini dapat memuat pemisah
	// tersembunyi sebagai pemisah baris yang sah.
	for _, line := range pecahBarisYAML(konten) {
		// 1. Status isi-blok menurut keadaan BENAR (kutip di
		// isi blok tidak membuka; baris kosong/lebih menjorok
		// adalah isi, baris lain mengakhiri blok).
		isiBlok := false
		if kutipBenar == 0 && induk >= 0 {
			if strings.TrimSpace(line) == "" || lebarIndentasiYAML(line) > induk {
				isiBlok = true
			} else {
				induk = -1
			}
		}
		// 2. Skalar semu NAIF: pindai baris ini tanpa
		// pengecualian isi blok.
		naifSebelum := naif
		naif = pindaiKutipBarisYAML(line, naif)
		if isiBlok {
			if naifSebelum == 0 && naif != 0 {
				pembukaAktif = strings.TrimSpace(line)
			} else if naif == 0 {
				pembukaAktif = ""
			}
		} else if naif == 0 {
			pembukaAktif = ""
		}
		// 3. Baris kunci terkelola yang ditelan skalar semu?
		if !isiBlok && naifSebelum != 0 && pembukaAktif != "" && kunciKolomNolYAML(line) == kunci {
			return pembukaAktif, true
		}
		// 4. Perbarui keadaan BENAR (bukan untuk baris isi blok).
		if !isiBlok {
			kutipBenar = pindaiKutipBarisYAML(line, kutipBenar)
			if kutipBenar == 0 {
				if i, buka := awalSkalarBlokYAML(line); buka {
					induk = i
				}
			}
		}
	}
	return "", false
}

// pindaiKutipBarisYAML memindai satu baris untuk keadaan skalar
// terkutip dan mengembalikan keadaan di akhir baris — aturan
// yang sama dengan pelacakSkalarYAML.lintasi, tanpa keadaan
// skalar blok (dipakai diagnosis B-560: simulasi naif dan
// pelacakan keadaan benar di dalam pemindai diagnosis).
func pindaiKutipBarisYAML(line string, kutip byte) byte {
	for i := 0; i < len(line); i++ {
		c := line[i]
		switch kutip {
		case '"':
			if c == '\\' {
				i++
			} else if c == '"' {
				kutip = 0
			}
			continue
		case '\'':
			if c == '\'' {
				if i+1 < len(line) && line[i+1] == '\'' {
					i++
				} else {
					kutip = 0
				}
			}
			continue
		}
		if c == '#' && (i == 0 || line[i-1] == ' ' || line[i-1] == '\t') {
			return kutip
		}
		if c == '"' || c == '\'' {
			j := i - 1
			for j >= 0 && (line[j] == ' ' || line[j] == '\t') {
				j--
			}
			if j < 0 || line[j] == ':' || line[j] == '-' || line[j] == '[' || line[j] == '{' || line[j] == ',' {
				kutip = c
			}
		}
	}
	return kutip
}

// verifikasiHasilHermes memeriksa blok `model:` hasil susunan
// Hermes: dokumen wajib terurai dan sub-kunci terkelola wajib
// terbaca efektif dari blok itu. Penguraiannya memakai toleransi
// parser tujuan Hermes (uraiYAMLHermes, B-483) — BUKAN pengurai
// ketat bersama, karena PyYAML menerima kunci ganda di luar blok
// terkelola sementara yaml.v3 menolaknya: menolak di sini berarti
// Configure gagal atas berkas yang dibaca Hermes dengan benar.
// B-571: toleransi itu hanya berlaku DI DALAM dokumen pertama —
// ekor sesudahnya diperiksa ketat oleh uraiYAMLHermes (dokumen
// tambahan atau galat urai di ekor adalah galat), jadi
// verifikasi dokumen-pertama tidak lagi menjadi batas yang
// membiarkan isi tersembunyi sesudah "..." lolos.
// bacaEnvHermesTerjaga membaca .env Hermes dan menolak
// pengkodean non-UTF-8 yang tidak bisa dibaca python-dotenv —
// gerbang yang sama untuk jalur berkunci Configure maupun
// resolusi warisan B-1283/B-1284, supaya kedua jalur tidak bisa
// berpisah gerbang.
//
// B-477: .env berkode UTF-16/32 ditolak SEBELUM berkas apa
// pun ditulis. Jalur lama menjalankannya lewat penyunting
// teks UTF-8 dan menghasilkan berkas yang bukan UTF-8 sah
// maupun UTF-16 sah sementara Configure melaporkan sukses
// dan menyimpan baris DB — padahal python-dotenv Hermes
// gagal membaca berkas UTF-16 sama sekali
// (UnicodeDecodeError, terbukti dengan pustaka sungguhan).
func bacaEnvHermesTerjaga(envPath string) (string, error) {
	isiEnv, errEnv := bacaTeksKonfig(envPath)
	if errEnv != nil {
		return "", errEnv
	}
	if enc := deteksiBOMNonUTF8([]byte(isiEnv)); enc != "" {
		return "", &ValidationError{Message: fmt.Sprintf("berkas %s berkode %s; Hermes hanya membaca .env UTF-8 — simpan ulang berkas itu sebagai UTF-8, lalu coba lagi (Configure dibatalkan, tidak ada berkas yang diubah)", envPath, enc)}
	}
	// B-548: UTF-32 TANPA BOM juga lolos dari pemeriksa
	// BOM, dan penjaga NUL-ganda rapat di detektor UTF-16
	// justru MELEPASKANNYA sebagai "bukan UTF-16" — tanpa
	// pemeriksa ini berkas UTF-32 menempuh jalur sukses
	// yang sama dengan UTF-16 tanpa BOM dulu. Pola NUL
	// per-4-byte-nya dideteksi terpisah (lihat
	// deteksiUTF32TanpaBOM).
	//
	// B-569: pemeriksa UTF-32 berjalan SEBELUM pemeriksa
	// UTF-16 — urutan lama (det16 dulu) salah melabeli
	// .env UTF-32 astral-dominan sebagai "UTF-16":
	// jalur klasik det16 menyala atas berkas itu iff
	// A + z1 > 2·z0 (A = grup astral, z0/z1 = astral
	// berbita-rendah/-kedua 0), sehingga emoji yang
	// paling umum (😁😂😃😍) justru yang salah label.
	// Pola 4-byte det32 lebih spesifik daripada suara
	// NUL det16, jadi det32 yang ditanya dulu; sapuan
	// mekanis Fase 26 membuktikan det32 (jangkar
	// DILONGGARKAN, B-570) tidak membayangi label
	// kasus B-556 atas berkas UTF-16 sungguhan.
	//
	// B-581 (koreksi atas klaim sapuan Fase 26 di atas):
	// det32 TERNYATA membayangi label UTF-16 atas berkas
	// UTF-16 yang didominasi baris kosong/kontrol (275
	// dari 40.000 acak PB14) — residu pendamping det32
	// adalah byte-rendah tiap karakter genap, dan bila
	// ≥3/4-nya adalah \n/\t/\r/U+xx00, det32
	// menghitungnya "terjelaskan sebagai astral".
	// Label dikoreksi oleh koreksiLabelBayanganUTF16
	// (lihat fungsinya); vonis penolakannya sendiri
	// tidak berubah — hanya nama pengkodeannya.
	if enc := deteksiUTF32TanpaBOM([]byte(isiEnv)); enc != "" {
		if k := koreksiLabelBayanganUTF16([]byte(isiEnv), enc); k != "" {
			enc = k
		}
		return "", &ValidationError{Message: fmt.Sprintf("berkas %s terdeteksi berkode %s tanpa BOM; Hermes hanya membaca .env UTF-8 — simpan ulang berkas itu sebagai UTF-8, lalu coba lagi (Configure dibatalkan, tidak ada berkas yang diubah)", envPath, enc)}
	}
	// B-522: UTF-16 TANPA BOM lolos dari pemeriksa BOM di
	// atas — isinya terbaca sebagai teks yang nama
	// terkelolanya tidak terbaca, baris lama dipertahankan
	// dan baris bersih ditempel, dan Configure melaporkan
	// sukses atas berkas yang tetap tidak bisa dibaca
	// Hermes. Pola NUL-nya dideteksi terpisah dengan
	// syarat bukti+dominasi+kerapatan (lihat
	// deteksiUTF16TanpaBOM; diperketat B-531) supaya
	// NUL terisolasi yang ditoleransi B-507 tidak ikut
	// tertolak.
	if enc := deteksiUTF16TanpaBOM([]byte(isiEnv)); enc != "" {
		return "", &ValidationError{Message: fmt.Sprintf("berkas %s terdeteksi berkode %s tanpa BOM; Hermes hanya membaca .env UTF-8 — simpan ulang berkas itu sebagai UTF-8, lalu coba lagi (Configure dibatalkan, tidak ada berkas yang diubah)", envPath, enc)}
	}
	return isiEnv, nil
}

// nilaiVarEnv membaca nilai variabel bernama dari teks .env
// dengan pemindai yang sama seperti verifikasiEnvHermes (sadar
// rentang kutip multiline, nama kanonik B-403, kutip luar
// dikupas). ok=false bila variabel tidak terbaca sebagai
// variabel di berkas itu.
//
// B-1422: untuk variabel GANDA yang dibaca adalah kemunculan
// TERAKHIR (last-wins) — persis bacaan python-dotenv, pemuat
// .env Hermes yang sudah dibuktikan di B-483 (dan dinyatakan
// fungsi verifikasiEnvHermes sendiri). Versi lama berhenti di
// kemunculan pertama, sehingga adopsi warisan mengambil kunci
// basi dari .env berganda dan membetonnya sebagai kunci efektif.
func nilaiVarEnv(konten, nama string) (nilai string, ok bool) {
	bentang := pindaiRentangKutipEnv(konten)
	for i, l := range teksBarisEnv(pecahBarisBerpemisaahEnv(konten)) {
		if dalamRentangKutipEnv(bentang, i) {
			continue
		}
		if namaVariabelEnv(l) != nama {
			continue
		}
		_, terbaca, _ := pecahBarisEnv(l)
		nilai, ok = kupasKutipNilaiEnv(strings.TrimSpace(terbaca)), true
	}
	return nilai, ok
}

// selesaikanKunciWarisanHermes menentukan kunci efektif Hermes
// bila Configure berjalan TANPA kunci efektif (B-1283/B-1284):
//
//   - Blok model warisan memuat api_key HARFIAH (bentuk
//     pra-B-1273): nilai itu DIADOPSI sebagai kunci efektif —
//     ia adalah kredensial yang sedang dipakai Hermes, jadi
//     perilaku autentikasinya dipertahankan persis, hanya
//     rumahnya yang pindah: jalur berkunci biasa menulis
//     referensi ke config.yaml dan nilainya ke .env (B-1283).
//   - Blok memuat sub-kunci api_key TANPA nilai harfiah yang
//     bisa diadopsi (bentuk referensi ${OPENAI_API_KEY}, nilai
//     kosong, atau nilai non-string): referensi hanya sah bila
//     .env benar-benar memuat OPENAI_API_KEY bernilai — nilai
//     itu yang menjadi kunci efektif. Selain itu Configure
//     GAGAL JUJUR: melaporkan sukses akan melabeli sehat sebuah
//     referensi menggantung yang pasti gagal autentikasi
//     (B-1284).
//   - Blok tanpa sub-kunci api_key sama sekali: tidak ada
//     pengaturan kredensial warisan yang dipertaruhkan —
//     ("", nil), jalur tanpa kunci biasa berlanjut.
//
// Config yang tidak terurai sebagai YAML mengembalikan
// ("", nil): penolakan jujurnya adalah milik penjaga dan
// verifikasi hasil di jalur utama, resolusi ini tidak menebak.
//
// B-1420/B-1421: penilaian di atas berlaku untuk api_key di
// blok model MANA PUN pada config dua-blok, bukan hanya blok
// terakhir — lihat kumpulkanAPIKeyModelHermes.
//
// kumpulkanAPIKeyModelHermes mengumpulkan nilai sub-kunci
// api_key dari SEMUA blok `model:` tingkat-atas, sesuai urutan
// kemunculannya di dokumen. Ia ada karena uraiYAMLHermes —
// dengan toleransi PyYAML-nya — menimpa blok ganda last-wins,
// sedangkan penyusun susunBlokModelHermes MENGGABUNGKAN semua
// blok (B-441) dan mempertahankan baris api_key dari blok mana
// pun bila kunci efektif kosong: api_key yang hanya hidup di
// blok yang bukan terakhir tidak terlihat oleh pembaca
// last-wins, tetapi ikut hidup di hasil gabungan (B-1420/
// B-1421). Penguraian per blok memakai Decode yang sama
// ketatnya seperti uraiYAMLHermes untuk isi blok model.
func kumpulkanAPIKeyModelHermes(konten string) []any {
	dec := yaml.NewDecoder(strings.NewReader(konten))
	var akar yaml.Node
	if err := dec.Decode(&akar); err != nil {
		return nil
	}
	if akar.Kind == 0 || len(akar.Content) == 0 {
		return nil
	}
	dok := akar.Content[0]
	if dok.Kind != yaml.MappingNode {
		return nil
	}
	var out []any
	for i := 0; i+1 < len(dok.Content); i += 2 {
		kunciNode := dok.Content[i]
		nilaiNode := dok.Content[i+1]
		if normalkanKunciYAML(kunciNode.Value) != "model" || nilaiNode.Kind != yaml.MappingNode {
			continue
		}
		var blok map[string]any
		if err := nilaiNode.Decode(&blok); err != nil {
			continue
		}
		if mentah, ada := blok["api_key"]; ada {
			out = append(out, mentah)
		}
	}
	return out
}

func selesaikanKunciWarisanHermes(existingHermes, envPath string) (string, error) {
	doc, err := uraiYAMLHermes(existingHermes)
	if err != nil {
		return "", nil
	}
	if _, ok := doc["model"].(map[string]any); !ok {
		return "", nil
	}
	// B-1420/B-1421: resolusi wajib menilai api_key dari SEMUA
	// blok model, bukan hanya blok terakhir yang terbaca
	// uraiYAMLHermes — blok-blok lain ikut digabungkan penyusun
	// ke hasil akhir, jadi referensi menggantung (B-1420) atau
	// kunci harfiah hantu (B-1421) di blok mana pun harus
	// tertutup di sini, persis seperti kasus satu blok
	// B-1283/B-1284. Kunci harfiah di blok mana pun diadopsi
	// (kemunculan terakhir menang, sejalan last-wins dokumen);
	// jalur berkunci Configure sesudahnya menulis ulang SEMUA
	// baris api_key menjadi referensi, jadi adopsi satu nilai
	// menutup seluruh blok sekaligus.
	semua := kumpulkanAPIKeyModelHermes(existingHermes)
	if len(semua) == 0 {
		return "", nil
	}
	harfiah := ""
	for _, mentah := range semua {
		if nilai, isStr := mentah.(string); isStr && nilai != "" && nilai != referensiKunciHermes {
			harfiah = nilai
		}
	}
	if harfiah != "" {
		return harfiah, nil
	}
	isiEnv, errEnv := bacaTeksKonfig(envPath)
	if errEnv != nil {
		return "", errEnv
	}
	if nilaiEnv, adaEnv := nilaiVarEnv(isiEnv, "OPENAI_API_KEY"); adaEnv && nilaiEnv != "" {
		return nilaiEnv, nil
	}
	return "", fmt.Errorf("konfigurasi Hermes memuat api_key berbentuk referensi %s, tetapi tidak ada kunci yang bisa diselesaikan: Configure tidak membawa kunci baru, produk tidak menyimpan kunci untuk Hermes, dan berkas %s tidak memuat OPENAI_API_KEY — Hermes akan gagal autentikasi dengan referensi yang menggantung (Configure dibatalkan, tidak ada berkas yang diubah). Berikan kunci API pada Configure, atau isi OPENAI_API_KEY di berkas .env itu", referensiKunciHermes, envPath)
}

func verifikasiHasilHermes(konten, target, gwURL, apiKey string) error {
	doc, err := uraiYAMLHermes(konten)
	if err != nil {
		return fmt.Errorf("hasil sunting YAML Hermes tidak terurai: %w", err)
	}
	blok, ok := doc["model"].(map[string]any)
	if !ok {
		return fmt.Errorf("hasil sunting YAML Hermes: blok model tidak efektif")
	}
	mau := [][2]string{
		{"provider", "custom"},
		{"default", target},
		{"base_url", gwURL},
		{"api_mode", "chat_completions"},
	}
	if apiKey != "" {
		// B-1273: yang wajib terbaca efektif di config.yaml
		// adalah REFERENSI env-nya — nilai kunci sendiri hanya
		// hidup di .env.
		mau = append(mau, [2]string{"api_key", referensiKunciHermes})
	}
	for _, p := range mau {
		if v, ok := blok[p[0]].(string); !ok || v != p[1] {
			return fmt.Errorf("hasil sunting YAML Hermes: sub-kunci %q tidak efektif (terbaca %v)", p[0], blok[p[0]])
		}
	}
	return nil
}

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

// barisYAML adalah satu baris logis YAML beserta pemisah garis
// yang mengikutinya dalam teks asal (B-588): pemisah disimpan
// agar penulis dapat menulis ulang baris tanpa mengubah akhir
// baris asal — berkas CRLF tetap CRLF, dan pemisah tersembunyi
// (CR, NEL, LS, PS) tetap menjadi pemisah garis yang sah di
// keluaran, bukan ditempel ke isi baris tetangga. Baris baru
// yang ditulis penulis memakai pemisah DOMINAN berkas asal
// (B-635), bukan "\n" baku.
type barisYAML struct {
	teks string // isi baris tanpa pemisah
	pem  string // "\n", "\r\n", "\r", "\u0085", "\u2028", "\u2029", atau "" (baris terakhir tanpa pemisah)
}

// pemisahDominanYAML memilih pemisah garis yang dipakai
// baris-baris BARU yang ditulis penulis (B-635): pemisah yang
// paling sering muncul di berkas asal. Bila berkas kosong
// atau hanya satu baris tanpa pemisah, "\n" baku yang
// dipakai. Seri TIDAK selalu menghasilkan "\n" (B-696):
// calon diperiksa berurutan ("\n", "\r\n", "\r", NEL, LS,
// PS) dengan perbandingan ketat, jadi seri dimenangkan
// calon seri yang paling awal urutannya — seri CRLF lawan
// CR menghasilkan "\r\n" (dikunci TestB696SeriPemisahDominan).
// Pemisah tersembunyi (CR/NEL/LS/PS)
// ikut dihitung — berkas yang seluruhnya ber-LS menempelkan
// baris baru ber-LS. Baris yang DIGANTI di tempat tidak memakai
// fungsi ini: ia mewarisi pemisah asalnya sendiri (B-588),
// jadi pemisah tersembunyi pada SATU baris yang diganti tidak
// menular ke baris baru dan tidak mengubah dominan berkas yang
// pemisah lainnya CRLF.
func pemisahDominanYAML(baris []barisYAML) string {
	hitung := map[string]int{}
	for _, b := range baris {
		if b.pem != "" {
			hitung[b.pem]++
		}
	}
	pem := "\n"
	terbanyak := 0
	for _, calon := range []string{"\n", "\r\n", "\r", "\u0085", "\u2028", "\u2029"} {
		if hitung[calon] > terbanyak {
			terbanyak = hitung[calon]
			pem = calon
		}
	}
	return pem
}

// berakhirDenganPemisahGarisYAML melaporkan apakah teks
// berakhir pada pemisah garis YAML apa pun (B-635): LF, CRLF,
// CR saja, NEL, LS, atau PS. Dipakai penulis saat memastikan
// baris lama sudah tertutup pemisah sebelum baris baru
// ditempel — memeriksa hanya "\n" akan menempelkan pemisah
// kedua sesudah CR/NEL/LS/PS telanjang.
func berakhirDenganPemisahGarisYAML(teks string) bool {
	return strings.HasSuffix(teks, "\n") || strings.HasSuffix(teks, "\r") ||
		strings.HasSuffix(teks, "\u0085") || strings.HasSuffix(teks, "\u2028") || strings.HasSuffix(teks, "\u2029")
}

// barisBaruYAMLDenganPemisah membuat baris YAML baru (ditulis
// penulis) dengan pemisah yang diminta (B-635) — pemanggil
// meneruskan pemisah dominan berkas asal.
func barisBaruYAMLDenganPemisah(teks, pem string) barisYAML {
	return barisYAML{teks: teks, pem: pem}
}

// pecahBarisBerpemisaahYAML memecah teks pada pemisah garis YAML
// (B-571/B-588): LF, CRLF (satu pemisah), CR saja, dan pemisah
// Unicode NEL (U+0085), LINE SEPARATOR (U+2028), PARAGRAPH
// SEPARATOR (U+2029) — semuanya pemisah garis menurut
// spesifikasi YAML dan diperlakukan demikian oleh PyYAML maupun
// yaml.v3. Berbeda dengan strings.Split pada "\n", pemecah ini
// melihat baris YAML sejati: satu "baris-\n" dapat memuat dua
// baris YAML. Pemisah tiap baris disimpan, sehingga gabungan
// ulang dengan sambungBarisBerpemisaahYAML adalah identitas
// byte atas teks asal. Hasilnya meniru strings.Split pada
// "\n": pemisah akhir menghasilkan elemen kosong penutup, dan
// teks tanpa pemisah menghasilkan satu elemen utuh.
func pecahBarisBerpemisaahYAML(teks string) []barisYAML {
	var baris []barisYAML
	awal := 0
	for i := 0; i < len(teks); {
		r, lebar := utf8.DecodeRuneInString(teks[i:])
		var pem string
		switch r {
		case '\r':
			pem = "\r"
			i += lebar
			if i < len(teks) && teks[i] == '\n' {
				pem = "\r\n"
				i++
			}
		case '\n':
			pem = "\n"
			i += lebar
		case '\u0085':
			pem = "\u0085"
			i += lebar
		case '\u2028':
			pem = "\u2028"
			i += lebar
		case '\u2029':
			pem = "\u2029"
			i += lebar
		default:
			i += lebar
			continue
		}
		baris = append(baris, barisYAML{teks: teks[awal : i-len(pem)], pem: pem})
		awal = i
	}
	baris = append(baris, barisYAML{teks: teks[awal:], pem: ""})
	return baris
}

// teksBarisYAML mengambil isi tiap baris (tanpa pemisah) untuk
// pemindai berbasis []string (petaDalamSkalarYAML,
// saringIsiBlokHermes).
func teksBarisYAML(baris []barisYAML) []string {
	teks := make([]string, len(baris))
	for i, b := range baris {
		teks[i] = b.teks
	}
	return teks
}

// sambungBarisBerpemisaahYAML menyatukan baris beserta pemisah
// asalnya, tanpa mengubah apa pun.
func sambungBarisBerpemisaahYAML(baris []barisYAML) string {
	var b strings.Builder
	for _, l := range baris {
		b.WriteString(l.teks)
		b.WriteString(l.pem)
	}
	return b.String()
}

// gabungBarisBerpemisaahYAML menyatukan baris dan memastikan
// newline penutup (B-635: newline penutup itu memakai pemisah
// dominan irisan barisnya, bukan "\n" baku — atas berkas CRLF
// tanpa newline penutup, "\n" baku akan mencampur satu LF ke
// dalam keluaran yang selebihnya CRLF).
func gabungBarisBerpemisaahYAML(baris []barisYAML) string {
	keluaran := sambungBarisBerpemisaahYAML(baris)
	if !berakhirDenganPemisahGarisYAML(keluaran) {
		keluaran += pemisahDominanYAML(baris)
	}
	return keluaran
}

// namaPemisahGarisYAML menamai pemisah garis YAML untuk pesan
// galat (B-588/B-591): CR, NEL (U+0085), LINE SEPARATOR
// (U+2028), PARAGRAPH SEPARATOR (U+2029).
func namaPemisahGarisYAML(pem string) string {
	switch pem {
	case "\r":
		return "CR"
	case "\u0085":
		return "NEL (U+0085)"
	case "\u2028":
		return "LINE SEPARATOR (U+2028)"
	case "\u2029":
		return "PARAGRAPH SEPARATOR (U+2029)"
	default:
		return fmt.Sprintf("%q", pem)
	}
}

// pecahBarisYAML memecah teks pada pemisah garis YAML (B-571):
// LF, CRLF (satu pemisah), CR saja, dan pemisah Unicode NEL
// (U+0085), LINE SEPARATOR (U+2028), PARAGRAPH SEPARATOR
// (U+2029) — semuanya pemisah garis menurut spesifikasi YAML
// dan diperlakukan demikian oleh PyYAML maupun yaml.v3.
// strings.Split pada "\n" saja buta terhadap pemisah-pemisah
// ini: satu "baris-\n" dapat memuat dua baris YAML, sehingga
// pemindai berbasis baris membaca isi sesudah penanda sebagai
// komentar padahal pemuat melihat dokumen tambahan (kelas
// sukses-bohong B-571). Hasilnya meniru strings.Split pada
// "\n": pemisah akhir menghasilkan elemen kosong penutup, dan
// teks tanpa pemisah menghasilkan satu elemen utuh.
// Implementasinya mendelegasikan ke
// pecahBarisBerpemisaahYAML (B-588) dan membuang pemisahnya.
func pecahBarisYAML(teks string) []string {
	return teksBarisYAML(pecahBarisBerpemisaahYAML(teks))
}

// tolakIsiSesudahPenandaHermes menolak config Hermes yang memuat
// isi non-kosong non-komentar SESUDAH penanda akhir dokumen "..."
// (B-543): isi itu berada di luar dokumen yang disusun penyunting
// dan hanya diverifikasi dari dokumen pertamanya, tetapi PyYAML
// safe_load — pemuat Hermes — menolak aliran yang memuat dokumen
// tambahan, jadi Configure yang berhasil di sini adalah
// sukses-bohong. Penjaga jumlahDokumenYAML tidak menutup kelas
// ini: ia diam bila penghitungnya sendiri GALAT atas aliran itu.
// Penolakan di sini bersifat tekstual dan tidak bergantung pada
// parser mana pun: baris sesudah penanda pertama hanya boleh
// kosong, komentar, atau penanda lagi. Baris "---" sesudah
// penanda adalah awal dokumen tambahan dan ikut tertolak (bentuk
// itu biasanya lebih dulu tertangkap tolakYAMLDokumenGanda).
//
// B-559: pengecualian "penanda lagi" di sini SENGAJA tidak
// dibatasi pada penanda kanonik — penanda berbentuk tab atau
// tanpa-spasi sesudah penanda pertama tetap dikecualikan, karena
// penulis (susunBlokModelHermes, perbaruiYAMLTopLevel)
// menormalkan SETIAP kemunculan penanda ke bentuk kanonik saat
// menulis (B-544/B-559). Membatasi pengecualian pada bentuk
// kanonik akan membalik keputusan B-544 (normalisasi, bukan
// penolakan) untuk penanda kedua+; yang dijaga penjaga ini
// adalah ISI, bukan bentuk penandanya.
// B-571: pemecahan memakai pecahBarisYAML, bukan strings.Split
// pada "\n" — CR, NEL, LS, dan PS adalah pemisah garis YAML
// yang menyembunyikan satu baris utuh di dalam satu "baris-\n":
// komentar penanda (pertama maupun kedua) atau komentar biasa
// yang memuat pemisah itu diikuti isi membuat pemuat melihat
// dokumen tambahan sesudah "...", sementara pemindaian "\n"
// membaca semuanya sebagai satu baris komentar/penanda dan
// meloloskan. Normalisasi (memecah pemisah tersembunyi menjadi
// "\n" lalu menulis) TIDAK menyelamatkan masukan ini: isinya
// tetap dokumen kedua sesudah "..." yang ditolak PyYAML —
// penolakan jujur di sini adalah satu-satunya hasil benar.
// B-588: penulis (susunBlokModelHermes, perbaruiYAMLTopLevel)
// kini JUGA memecah pada pemisah garis YAML
// (pecahBarisBerpemisaahYAML) — klaim lama bahwa penulis
// "SENGAJA tetap memakai pemecahan "\n"" GUGUR: alasan lama
// (pemisah "\r" di akhir baris adalah CR berkas CRLF yang
// dipertahankan, B-544) kini dipenuhi pemisah yang disimpan
// per baris, jadi CRLF tetap CRLF tanpa membutakan penulis
// terhadap baris tersembunyi. Penjaga ini tetap lapis pertama
// untuk isi sesudah penanda, dan Goose/Aider tetap gagal jujur
// atas kelas ini lewat verifikasi ketat semua-dokumennya.
func tolakIsiSesudahPenandaHermes(path, konten string) error {
	baris := pecahBarisYAML(konten)
	dalam := petaDalamSkalarYAML(baris)
	indeksPenanda := -1
	for i, l := range baris {
		if !dalam[i] && barisPenandaAkhirDokumen(l) {
			indeksPenanda = i
			break
		}
	}
	if indeksPenanda < 0 {
		return nil
	}
	for _, l := range baris[indeksPenanda+1:] {
		trim := strings.TrimSpace(l)
		if trim == "" || strings.HasPrefix(trim, "#") || barisPenandaAkhirDokumen(l) {
			continue
		}
		return &ValidationError{Message: fmt.Sprintf("berkas %s memuat isi sesudah penanda akhir dokumen '...' (%q); isi itu di luar dokumen yang dibaca Hermes (PyYAML safe_load) — gabungkan menjadi satu dokumen, lalu coba lagi (Configure dibatalkan, tidak ada berkas yang diubah)", path, trim)}
	}
	return nil
}

// tolakTabPemisahYAML menolak masukan YAML yang memuat TAB di
// posisi pemisah yang ditolak PyYAML (B-589): yaml.v3 menerima
// TAB sebagai pemisah di posisi-posisi itu, tetapi pemuat
// tujuan (PyYAML safe_load untuk Aider/Hermes) menolak
// seluruh berkas — Configure yang sukses di sini adalah
// sukses-bohong. Penolakan bersifat tekstual dan memakai baris
// YAML sejati (pecahBarisYAML), dengan pelacak skalar yang sama
// dengan penulis: TAB di dalam skalar terkutip, di dalam
// komentar, dan di tengah isi skalar blok adalah isi yang sah
// dan TIDAK ditolak (terbukti oracle PyYAML); TAB pada baris
// penanda akhir dokumen "..." juga dikecualikan — penulis
// menormalkannya ke bentuk kanonik (B-544/B-559). Pesan menamai
// TAB dan nomor barisnya; alasanPemuat menyebut pemuat
// tujuannya persis — untuk Goose ia menandai bahwa perilaku
// serde_yaml atas posisi ini belum terbukti (lihat B-589),
// bukan mengarang klaim tentangnya.
func tolakTabPemisahYAML(path, konten, alasanPemuat string) error {
	baris := pecahBarisYAML(konten)
	p := pelacakSkalarBaruYAML()
	for i, line := range baris {
		// Keadaan di awal baris, sebelum lintasi memajukannya:
		// dalamKutip/dalamBlok di sini sama dengan nilai kembali
		// lintasi (baris ini isi nilai, bukan struktur).
		dalamKutip := p.kutip != 0
		dalamBlok := false
		if p.kutip == 0 && p.blok >= 0 {
			if strings.TrimSpace(line) == "" || lebarIndentasiYAML(line) > p.blok {
				dalamBlok = true
			}
		}
		if !dalamKutip && !dalamBlok && barisPenandaAkhirDokumen(line) {
			// Baris penanda: TAB di antara "..." dan komentarnya
			// dinormalisasi penulis (B-544/B-559), bukan ditolak.
			p.lintasi(line)
			continue
		}
		if _, ok := pindaiTabBarisYAML(line, p.kutip, dalamBlok); ok {
			teks := strings.TrimSpace(line)
			if r := []rune(teks); len(r) > 100 {
				teks = string(r[:100]) + "…"
			}
			return &ValidationError{Message: fmt.Sprintf("berkas %s baris %d memuat TAB di posisi pemisah (%q); %s — ganti TAB dengan spasi, lalu coba lagi (Configure dibatalkan, tidak ada berkas yang diubah)", path, i+1, teks, alasanPemuat)}
		}
		p.lintasi(line)
	}
	return nil
}

// pindaiTabBarisYAML memindai satu baris YAML dan melaporkan
// TAB pertama yang berada di posisi pemisah (B-589): di luar
// skalar terkutip dan di luar komentar. Mengembalikan posisi
// byte TAB itu, atau ok=false bila tidak ada. kutipAwal adalah
// keadaan skalar terkutip saat baris dimulai (0 di luar);
// dalamBlok berarti baris ini isi skalar blok — TAB hanya
// terlarang pada indentasi awalnya (termasuk baris yang hanya
// berisi TAB); sesudah indentasi, TAB adalah isi yang sah
// (terbukti oracle PyYAML). Aturan pembuka kutip dan awal
// komentar sama dengan pelacakSkalarYAML.lintasi — apostrof di
// tengah kata ("don't") bukan pembuka, '#' hanya memulai
// komentar bila di awal baris atau sesudah spasi/tab.
func pindaiTabBarisYAML(line string, kutipAwal byte, dalamBlok bool) (posisi int, ok bool) {
	if dalamBlok {
		for i := 0; i < len(line); i++ {
			if line[i] == ' ' {
				continue
			}
			if line[i] == '\t' {
				return i, true
			}
			return -1, false
		}
		return -1, false
	}
	kutip := kutipAwal
	for i := 0; i < len(line); i++ {
		c := line[i]
		switch kutip {
		case '"':
			if c == '\\' {
				i++ // lewati karakter yang di-escape
			} else if c == '"' {
				kutip = 0
			}
			continue
		case '\'':
			if c == '\'' {
				if i+1 < len(line) && line[i+1] == '\'' {
					i++ // '' = apos yang di-escape
				} else {
					kutip = 0
				}
			}
			continue
		}
		if c == '#' && (i == 0 || line[i-1] == ' ' || line[i-1] == '\t') {
			return -1, false // sisa baris adalah komentar
		}
		if c == '\t' {
			return i, true
		}
		if c == '"' || c == '\'' {
			if kutipMembukaYAML(line, i) {
				kutip = c
			}
		}
	}
	return -1, false
}

// tolakYAMLDokumenGanda menolak aliran YAML multi-dokumen atas
// nama pemuat tool tujuan (B-497, menggeneralisasi penjaga Hermes
// B-485): penyunting Route-X bekerja pada teks gabungan dan
// verifikasi hanya membaca dokumen pertama, sementara pemuat
// tujuan menolak aliran multi-dokumen atau membaca satu dokumen —
// sukses di sini adalah sukses-bohong kelas B-485 yang sama.
// alasanPemuat menyebut pemuatnya persis (terbukti di badan PR).
func tolakYAMLDokumenGanda(path, konten, alasanPemuat string) error {
	if nDok, errDok := jumlahDokumenYAML(konten); errDok == nil && nDok > 1 {
		return &ValidationError{Message: fmt.Sprintf("berkas %s memuat %d dokumen YAML; %s — gabungkan menjadi satu dokumen, lalu coba lagi (Configure dibatalkan, tidak ada berkas yang diubah)", path, nDok, alasanPemuat)}
	}
	return nil
}

// jumlahDokumenYAML menghitung dokumen dalam satu aliran YAML
// (B-485). Galat urai dikembalikan apa adanya.
func jumlahDokumenYAML(konten string) (int, error) {
	dec := yaml.NewDecoder(strings.NewReader(konten))
	n := 0
	for {
		var doc any
		err := dec.Decode(&doc)
		if errors.Is(err, io.EOF) {
			return n, nil
		}
		if err != nil {
			return 0, err
		}
		n++
	}
}

// nodeYAMLKeAnyToleran mengubah simpul YAML menjadi nilai Go
// dengan semantik parser tujuan Hermes (PyYAML): kunci ganda di
// pemetaan BUKAN galat — kemunculan TERAKHIR yang menang, di
// kedalaman berapa pun (B-483; terbukti dengan PyYAML sungguhan:
// safe_load atas kunci ganda diterima dan membaca nilai terakhir).
func nodeYAMLKeAnyToleran(n *yaml.Node) any {
	switch n.Kind {
	case yaml.MappingNode:
		out := make(map[string]any, len(n.Content)/2)
		for i := 0; i+1 < len(n.Content); i += 2 {
			out[n.Content[i].Value] = nodeYAMLKeAnyToleran(n.Content[i+1])
		}
		return out
	case yaml.SequenceNode:
		out := make([]any, 0, len(n.Content))
		for _, anak := range n.Content {
			out = append(out, nodeYAMLKeAnyToleran(anak))
		}
		return out
	case yaml.AliasNode:
		if n.Alias != nil {
			return nodeYAMLKeAnyToleran(n.Alias)
		}
		return nil
	case yaml.ScalarNode:
		var v any
		if err := n.Decode(&v); err != nil {
			return n.Value
		}
		return v
	}
	return nil
}

// uraiYAMLHermes memeriksa dokumen YAML untuk verifikasi Hermes
// dengan toleransi parser tujuannya (B-483): kunci tingkat-atas
// ganda DI LUAR blok `model:` ditoleransi last-wins (PyYAML
// menerimanya), sedangkan ISI blok `model:` sendiri tetap diurai
// KETAT — duplikat di dalam blok terkelola tetap galat, karena di
// sanalah nilai yang diverifikasi hidup.
func uraiYAMLHermes(konten string) (map[string]any, error) {
	dec := yaml.NewDecoder(strings.NewReader(konten))
	var akar yaml.Node
	if err := dec.Decode(&akar); err != nil {
		return nil, err
	}
	// B-571: ekor sesudah dokumen pertama diperiksa ketat —
	// dokumen tambahan ATAU galat urai di ekor adalah galat.
	// PyYAML safe_load (pemuat Hermes) menolak aliran apa pun
	// yang memuat isi sesudah "..." yang bukan komentar, baris
	// kosong, atau penanda lagi, sementara verifikasi lama hanya
	// mengurai dokumen pertama — isi sesudah "..." yang
	// menyembunyikan pemisah garis (CR/LS/NEL/PS) lolos sebagai
	// sukses-bohong. Toleransi B-483 TIDAK berubah: ia hanya
	// berlaku DI DALAM dokumen pertama (kunci ganda di luar blok
	// model); ekor apa pun memang ditolak pemuat tujuan.
	// Penanda "..." berulang, komentar, dan baris kosong di
	// ekor TIDAK menghasilkan dokumen — Decode mengembalikan
	// EOF atasnya (terbukti atas ketiganya + CRLF), jadi tidak
	// ada penolakan palsu atas ekor yang sah.
	for {
		var sisa yaml.Node
		err := dec.Decode(&sisa)
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("isi sesudah dokumen pertama tidak terurai: %w", err)
		}
		return nil, errors.New("dokumen YAML tambahan sesudah dokumen pertama")
	}
	if akar.Kind == 0 || len(akar.Content) == 0 {
		return nil, nil
	}
	dok := akar.Content[0]
	if dok.Kind != yaml.MappingNode {
		return nil, nil
	}
	out := make(map[string]any, len(dok.Content)/2)
	for i := 0; i+1 < len(dok.Content); i += 2 {
		kunciNode := dok.Content[i]
		nilaiNode := dok.Content[i+1]
		if normalkanKunciYAML(kunciNode.Value) == "model" && nilaiNode.Kind == yaml.MappingNode {
			var blok map[string]any
			if err := nilaiNode.Decode(&blok); err != nil {
				return nil, err
			}
			out["model"] = blok
			continue
		}
		out[kunciNode.Value] = nodeYAMLKeAnyToleran(nilaiNode)
	}
	return out, nil
}

// verifikasiEnvHermes memeriksa hasil sunting .env Hermes
// (B-477+B-483): variabel TERKELOLA tidak boleh ganda dan tidak
// boleh memuat byte NUL — NUL pada baris terkelola adalah jejak
// pengkodean UTF-16/32 yang terbawa ke HASIL GARAPAN (kelas
// sukses-bohong B-477: berkas dilaporkan tertulis padahal pemuat
// gagal membacanya). Duplikat variabel LAIN ditoleransi:
// python-dotenv menerimanya dengan bacaan last-wins (terbukti
// dengan pustaka sungguhan), dan baris-baris itu milik pengguna
// yang dipertahankan apa adanya oleh perbaruiBarisEnv.
//
// B-507: penolakan NUL dulu berlaku atas SELURUH berkas, termasuk
// NUL warisan di baris tak-terkelola yang tidak disentuh sunting
// ini — lebih ketat dari parser tujuan: python-dotenv terbukti
// membaca berkas dengan NUL di variabel lain dengan nilainya
// utuh. Kini penolakan dipersempit ke baris terkelola (satu-satunya
// bagian yang ditulis fungsi ini); NUL di baris lain adalah isi
// pengguna yang memang terbaca oleh tool-nya.
//
// B-604: pemeriksaan sadar kutip multiline dan berbasis nilai
// EFEKTIF, bukan baris mentah. Baris mirip NAMA=... di dalam nilai
// terkutip multiline tertutup adalah isi nilai (pindaiRentangKutipEnv
// — definisi yang sama dengan perbaruiBarisEnv): tidak dihitung
// sebagai kemunculan variabel, tidak diperiksa NUL-nya. Variabel
// terkelola wajib terbaca TEPAT SATU kali di luar kutip DAN nilainya
// sama dengan nilaiDiharapkan; bila tidak, hasil sunting ditolak —
// dulu Configure sukses atas kunci yang python-dotenv telan sebagai
// isi nilai FOO.
//
// B-655 (STRUKTURAL, menggantikan B-644): fungsi ini dulu juga
// meng-cross-check hasil sunting dengan joho/godotenv sebagai
// penolak kedua. Cross-check itu DITIADAKAN. Model baris DAN
// model kunci godotenv berulang kali terbukti tidak sepadan
// dengan pemuat tujuan (python-dotenv): buta-CR (PB17-03, 446
// kasus tolak-palsu — ditambal B-644 dengan melewati cross-check
// untuk CR telanjang), menerima nama ber-spasi sebagai kunci
// multiline yang menelan kunci terkelola (PB18-01), dan menerima
// baris kunci-kosong `="bar…` sebagai entri berkunci kosong yang
// menelan kunci terkelola (PB18-09) — dua pemicu terakhir menolak
// hasil yang pemindaian ini (dan oracle) nilai BENAR. Tambalan
// per-pemicu hanya memindahkan tolak-palsu ke pemicu berikutnya,
// jadi kebijakannya diganti, bukan ditambal lagi: PENENTU TUNGGAL
// verifikasi adalah pemindaian sadar-oracle di fungsi ini —
// definisi baris/bentang/pemisah/kunci yang sama persis dengan
// penulisnya (pecahBarisBerpemisaahEnv, pindaiRentangKutipEnv,
// B-661, B-662) — dan parser lain tidak lagi boleh memveto hasil
// yang pemindaian itu nilai benar. Ketidaksepakatan godotenv
// dicatat di sini sebagai fakta modelnya, bukan sebagai gerbang.
// tolakNilaiEnvTakSetia menolak nilai yang TIDAK BISA dituliskan
// setia secara MENTAH ke .env Hermes (B-689, PB22-02): penulis
// jalur ini menulis nilai apa adanya (perbaruiBarisEnv) dan
// pemindai verifikasi membaca lebih longgar dari oracle
// python-dotenv, jadi tiga kelas nilai lolos sebagai sukses
// padahal Hermes membacanya berbeda — harness diferensial atas
// 100 kasus membuktikan 24 sukses-bohong, 0 tolak-palsu:
//
//   - komentar inline: rangkaian spasi kelas-\s oracle diikuti
//     '#' — dotenv memotong nilai di situ (parse_unquoted_value
//     membuang /\s+#.*/ sesudah pemangkasan), pemindai membaca
//     utuh;
//   - kutip pembuka: nilai diawali '"' atau '\” — yang tertutup
//     dibaca dotenv tanpa kutipnya, yang TAK tertutup membuat
//     binding gagal terurai sehingga variabelnya ABSENT total,
//     sementara kupasKutipNilaiEnv membaca teks mentahnya;
//   - interpolasi "${...}": pemuat berbawaan interpolate=True
//     (bawaan dotenv_values/load_dotenv) mengganti rujukan
//     variabel sebelum nilai sampai ke Hermes.
//
// Nilai semacam itu ditolak JUJUR di sini (Configure gagal,
// tidak ada berkas diubah) — sejajar penolakan jujur Fase 34
// atas nilai ber-CR telanjang dan gerbang nilai B-443. Pesan
// tidak memuat nilai itu sendiri. Gridnya dikunci
// TestB689GridNilaiEnvVsOracle.
// memuatInterpolasiEnv melaporkan apakah nilai memuat pola
// interpolasi ${...} yang BENAR-BENAR TERBENTUK (B-698): "${"
// yang ditutup "}" sesudahnya tanpa "{" lain di antaranya,
// sejajar bentuk yang dikenali regex interpolasi python-dotenv.
// Bentuk tak tertutup ("${", "abc${", "${W1FOO") dibaca oracle
// persis apa adanya, jadi menuntut penolakan atasnya adalah
// tolak-palsu — versi lama menolaknya juga lewat Contains "${".
// Bentuk bersarang (${${...}}) tertangkap dari "${" dalamnya.
//
// B-731+B-732: pemindai kini mereplikasi regex oracle PERSIS
// (`\$\{([^\}:]*)(?::-([^\}]*))?\}` dari dotenv/variables.py),
// bukan lagi aproksimasi "berhenti di { pertama":
//   - nama variabel adalah larian [^\}:]* — "{" SAH di dalam
//     nama ("${FOO{bar}}", "${A{B}") dan di dalam default
//     ("${FOO:-a{b}"); versi lama berhenti (break) pada "{"
//     pertama sebelum "}" penutup sehingga bentuk-bentuk itu
//     LOLOS padahal oracle mengubahnya (sukses-bohong B-731);
//   - sesudah nama, satu-satunya operator yang dikenali oracle
//     adalah ":-" (default). Operator POSIX lain (":=", ":+",
//     ":n:m", ":?", ":") TIDAK didukung python-dotenv — teksnya
//     dibaca persis — jadi "${FOO:=x}" dan sekeluarganya BUKAN
//     interpolasi dan wajib LULUS (tolak-palsu B-732);
//   - "${" yang gagal membentuk pola di satu posisi tidak
//     menelan sisa nilai: pemindaian lanjut ke posisi berikutnya
//     persis seperti mesin regex ("${FOO:=${BAR}}" tetap
//     mengubah "${BAR}"-nya).
func memuatInterpolasiEnv(nilai string) bool {
	for i := 0; i+1 < len(nilai); i++ {
		if nilai[i] != '$' || nilai[i+1] != '{' {
			continue
		}
		// Nama: [^\}:]* — berhenti di ':' atau '}' pertama.
		j := i + 2
		for j < len(nilai) && nilai[j] != ':' && nilai[j] != '}' {
			j++
		}
		if j >= len(nilai) {
			continue // tak tertutup: bukan interpolasi di posisi ini
		}
		if nilai[j] == '}' {
			return true // ${nama}
		}
		// nilai[j] == ':' — hanya ":-" yang membuka default.
		if j+1 < len(nilai) && nilai[j+1] == '-' {
			// Default: [^\}]* — berhenti di '}' pertama.
			k := j + 2
			for k < len(nilai) && nilai[k] != '}' {
				k++
			}
			if k < len(nilai) {
				return true // ${nama:-default}
			}
		}
		// Bukan bentuk oracle di posisi ini; lanjutkan pemindaian
		// dari posisi berikutnya (semantik pencarian regex).
	}
	return false
}

func tolakNilaiEnvTakSetia(namaTerkelola, nilai string) error {
	if nilai == "" {
		return nil
	}
	if nilai[0] == '"' || nilai[0] == '\'' {
		return fmt.Errorf("nilai untuk variabel terkelola %q diawali tanda kutip: python-dotenv membaca nilai berkutip berbeda dari teks mentahnya, dan kutip yang tidak tertutup membuat variabel itu tidak terbaca sama sekali oleh Hermes — pasok nilai tanpa tanda kutip pembuka (Configure dibatalkan, tidak ada berkas yang diubah)", namaTerkelola)
	}
	if memuatInterpolasiEnv(nilai) {
		return fmt.Errorf("nilai untuk variabel terkelola %q memuat interpolasi ${...}: pemuat .env Hermes dapat mengganti rujukan itu sebelum nilainya dipakai, jadi nilai yang tersimpan tidak sama dengan yang dipasok — pasok nilai tanpa pola ${...} (Configure dibatalkan, tidak ada berkas yang diubah)", namaTerkelola)
	}
	runes := []rune(nilai)
	for i := 0; i < len(runes); i++ {
		if !adalahSpasiOracleEnv(runes[i]) {
			continue
		}
		j := i
		for j < len(runes) && adalahSpasiOracleEnv(runes[j]) {
			j++
		}
		if j < len(runes) && runes[j] == '#' {
			return fmt.Errorf("nilai untuk variabel terkelola %q memuat spasi diikuti '#': python-dotenv memotong nilai di situ sebagai komentar inline, jadi Hermes akan membaca nilai yang lebih pendek dari yang dipasok (Configure dibatalkan, tidak ada berkas yang diubah)", namaTerkelola)
		}
		i = j - 1
	}
	return nil
}

func verifikasiEnvHermes(konten, namaTerkelola, nilaiDiharapkan string) error {
	// B-689: gerbang fidelitas nilai — nilai yang tidak bisa
	// dituliskan setia secara mentah ditolak sebelum pemindaian
	// apa pun (lihat tolakNilaiEnvTakSetia).
	if err := tolakNilaiEnvTakSetia(namaTerkelola, nilaiDiharapkan); err != nil {
		return err
	}
	// B-636: pemindaian memakai pecahBarisBerpemisaahEnv — definisi
	// baris dotenv yang sama dengan perbaruiBarisEnv (CR telanjang
	// juga pemisah) — supaya verifikasi tidak buta-CR seperti
	// penyuntingnya dulu: `FOO=1\rOPENAI_API_KEY=lama` pernah
	// lolos sebagai satu kemunculan padahal dotenv membaca dua
	// variabel.
	bentang := pindaiRentangKutipEnv(konten)
	terlihat := false
	var nilaiTerbaca string
	for i, l := range teksBarisEnv(pecahBarisBerpemisaahEnv(konten)) {
		if dalamRentangKutipEnv(bentang, i) {
			continue
		}
		if namaVariabelEnv(l) != namaTerkelola {
			continue
		}
		if strings.ContainsRune(l, '\x00') {
			return fmt.Errorf("hasil sunting .env memuat byte NUL pada variabel terkelola %q (jejak pengkodean UTF-16/32); Hermes tidak bisa membaca berkas seperti itu", namaTerkelola)
		}
		if terlihat {
			return fmt.Errorf("hasil sunting .env memuat variabel terkelola ganda %q", namaTerkelola)
		}
		terlihat = true
		_, nilaiTerbaca, _ = pecahBarisEnv(l)
		nilaiTerbaca = kupasKutipNilaiEnv(strings.TrimSpace(nilaiTerbaca))
	}
	if !terlihat {
		return fmt.Errorf("hasil sunting .env: variabel terkelola %q tidak terbaca sebagai variabel (kemungkinan tertelan nilai terkutip multiline); Hermes tidak akan membacanya", namaTerkelola)
	}
	if nilaiTerbaca != nilaiDiharapkan {
		return fmt.Errorf("hasil sunting .env: variabel terkelola %q terbaca %q, bukan nilai yang diniatkan", namaTerkelola, nilaiTerbaca)
	}
	// B-655: tidak ada cross-check parser kedua di sini —
	// pemindaian sadar-oracle di atas adalah penentu tunggal
	// (lihat komentar kepala fungsi).
	return nil
}

// kupasKutipNilaiEnv membuang SATU pasangan kutip luar yang
// mengapit nilai (`"..."`/`'...'`) — bentuk yang dibaca parser
// dotenv sebagai nilai tanpa kutip. Tanpa pasangan, nilai
// dikembalikan apa adanya.
func kupasKutipNilaiEnv(nilai string) string {
	if len(nilai) >= 2 {
		if (nilai[0] == '"' && nilai[len(nilai)-1] == '"') ||
			(nilai[0] == '\'' && nilai[len(nilai)-1] == '\'') {
			return nilai[1 : len(nilai)-1]
		}
	}
	return nilai
}

// GetExportScript membaca seluruh skrip lingkungan gabungan.
func (m *Manager) GetExportScript(homeDir string) (string, error) {
	if homeDir == "" {
		homeDir, _ = os.UserHomeDir()
	}
	envFile := filepath.Join(homeDir, ".routex", "cli-env.sh")
	// B-494: lewat bacaReguler — handler API memanggil ini per
	// permintaan; FIFO di cli-env.sh menggantungkannya tanpa batas.
	// Berkas khusus menjadi galat bernama, bukan gantungan.
	data, err := bacaReguler(envFile)
	if err != nil {
		if os.IsNotExist(err) {
			// B-1797: setiap baris pesan kosong WAJIB komentar shell
			// (`# ...`) supaya skrip hasil salin aman dieksekusi, dan
			// pesannya bebas konteks — tanpa rujukan tombol/halaman
			// tertentu yang bocor ke halaman Client.
			return "# Belum ada konfigurasi CLI yang diterapkan.\n# Terapkan konfigurasi CLI terlebih dahulu, lalu muat ulang skrip ini.", nil
		}
		return "", err
	}
	// Redaksi tetap dipertahankan untuk membersihkan file legacy yang mungkin
	// dibuat versi lama sebelum isinya dikirim melalui API.
	return m.redactAPIKeysInScript(string(data)), nil
}

// himpunanVarKunci adalah seluruh nama variabel yang membawa API key:
// variabel khas tiap tool DITAMBAH nama generik key.env. Versi lama hanya
// memakai variabel tool, sehingga ROUTEX_API_KEY sendiri — nama yang
// paling utama — tidak pernah dibersihkan/diredaksi (audit3 V-LN-34).
// namaVarKunciWarisan adalah nama variabel kunci yang pernah diekspor
// versi lama tetapi sudah tidak diproduksi lagi (B-099: GOOSE_API_KEY
// tidak dibaca Goose; B-1585: OPENCODE_API_KEY dicabut dari daftar
// generik karena hanya dibaca provider bawaan OpenCode sendiri).
// Semuanya tetap masuk himpunan
// redaksi/pembersihan supaya skrip warisan yang masih memuatnya
// dibersihkan, bukan bocor. Nama khas tool yang dicabut pada
// perombakan registri Tahap 1 (opencommit, cody, cursor-agent,
// plandex, ollama, continue, sgpt, dan kawanannya) ikut didaftar di
// sini dengan alasan yang sama.
var namaVarKunciWarisan = []string{"GOOSE_API_KEY", "OPENCODE_API_KEY", "CONTINUE_API_KEY", "OCO_OPENAI_API_KEY", "OCO_API_KEY", "GITHUB_COPILOT_API_KEY", "CODECOMPANION_API_KEY", "SRC_ACCESS_TOKEN", "CURSOR_API_KEY", "PLANDEX_OPENAI_API_KEY", "OLLAMA_API_KEY"}

func himpunanVarKunci() map[string]bool {
	keyVars := map[string]bool{}
	for _, t := range SupportedTools() {
		if t.EnvVarAPIKey != "" {
			keyVars[t.EnvVarAPIKey] = true
		}
	}
	for _, nama := range namaVarKunciGenerik {
		keyVars[nama] = true
	}
	for _, nama := range namaVarKunciWarisan {
		keyVars[nama] = true
	}
	return keyVars
}

func (m *Manager) removeAPIKeysFromScript(content string) string {
	keyVars := himpunanVarKunci()
	lines := strings.Split(content, "\n")
	kept := lines[:0]
	for _, line := range lines {
		// B-444: pengenalan baris lewat pecahBarisEnv (parser yang
		// sama dengan perbaruiBarisEnv) — potongan awalan lama
		// `TrimPrefix(trimmed, "export ")` hanya menerima SATU spasi
		// persis, jadi bentuk `export`+TAB lolos dari pembersihan.
		if nama, _, ok := pecahBarisEnv(line); ok && keyVars[nama] {
			continue
		}
		kept = append(kept, line)
	}
	return strings.Join(kept, "\n")
}

// redactAPIKeysInScript mengganti nilai variabel API key yang dikenali dalam
// skrip export dengan tampilan tersamar. Baris TANPA prefiks `export ` ikut
// ditangani (audit3 V-LN-34): berkas warisan yang ditulis tangan bisa memuat
// penugasan polos `NAMA=nilai` yang sama berbahayanya.
func (m *Manager) redactAPIKeysInScript(content string) string {
	keyVars := himpunanVarKunci()
	lines := strings.Split(content, "\n")
	for i, line := range lines {
		// B-444: pengenalan baris lewat pecahBarisEnv (parser yang
		// sama dengan perbaruiBarisEnv) — potongan awalan lama
		// `TrimPrefix(trimmed, "export ")` hanya menerima SATU spasi
		// persis, jadi baris `export`+TAB tampil TAK tersamar lewat
		// GetExportScript.
		varName, val, ok := pecahBarisEnv(line)
		if !ok || !keyVars[varName] {
			continue
		}
		val = strings.Trim(val, "\"'")
		if val == "" {
			continue
		}
		// Indentasi asli baris dipertahankan di depan bentuk
		// kanonik tersamar.
		prefixPart := line[:len(line)-len(strings.TrimLeft(line, " \t"))]
		lines[i] = fmt.Sprintf("%sexport %s=\"%s\"", prefixPart, varName, security.MaskAPIKey(val))
	}
	return strings.Join(lines, "\n")
}
