package cliconfig

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
	"github.com/NexGen-X/Route-X/internal/safego"
	"github.com/NexGen-X/Route-X/internal/security"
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
