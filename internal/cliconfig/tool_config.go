package cliconfig

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"time"
	"unicode/utf8"
)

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
