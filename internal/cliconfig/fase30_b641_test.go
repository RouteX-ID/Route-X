package cliconfig

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
)

// FASE 30 — B-641: jalur normal Configure membuang kunci legacy
// plaintext SENYAP (err=nil). Terbukti dinamis Putaran #17 (probe
// W4): StoredConfig gaya pra-enkripsi (api_key plaintext, tanpa
// api_key_enc) yang di-Configure SEBELUM Scan pertama kehilangan
// kuncinya dari tiga tempat sekaligus — DB, key.env, dan berkas
// tool — karena (a) jalur berubah hanya menyalin APIKeyEncrypted
// lama (kosong untuk legacy) ke StoredConfig baru, dan (b)
// tulisUlangKeyEnv menghitung kunci tool berjalan hanya dari
// ciphertext, lalu MENGHAPUS entri tool itu dari peta per-tool
// key.env (bahkan pada Configure identik).
//
// Perilaku yang dikunci di sini (keputusan induk: kunci legacy
// tidak boleh dibuang senyap — migrasikan/pertahankan):
//   - Configure BERUBAH atas seed legacy: kunci termigrasi menjadi
//     ciphertext (plaintext hilang dari StoredConfig, ciphertext
//     terisi dan terdekripsi ke kunci yang sama), key.env memuat
//     kunci.
//   - Configure IDENTIK atas seed legacy: tetap TidakBerubah, dan
//     key.env tetap memuat kunci legacy; kunci di DB tetap terbaca.
//   - Berkas tool (Claude settings.json) mempertahankan kunci
//     legacy pada Configure berubah.

const kunciLegacyB641 = "GANTI_kunci-legacy-b641"

func semaiLegacyB641(t *testing.T, store *mockSettingsStore, toolID, target string) {
	t.Helper()
	raw, err := json.Marshal(StoredConfig{
		Mode:       ModeModelOnly,
		Target:     target,
		GatewayURL: urlUjiPRD,
		APIKey:     kunciLegacyB641,
		UpdatedAt:  time.Date(2025, 1, 2, 0, 0, 0, 0, time.UTC),
	})
	if err != nil {
		t.Fatalf("mengkodekan seed legacy: %v", err)
	}
	if _, err := store.Put(context.Background(), identity.SettingWrite{
		Key:   "cli:config:" + toolID,
		Value: raw,
	}); err != nil {
		t.Fatalf("menyemai StoredConfig legacy: %v", err)
	}
}

func bacaStoredB641(t *testing.T, store *mockSettingsStore, toolID string) StoredConfig {
	t.Helper()
	s, err := store.Get(context.Background(), "cli:config:"+toolID)
	if err != nil {
		t.Fatalf("membaca StoredConfig %s: %v", toolID, err)
	}
	var stored StoredConfig
	if err := json.Unmarshal(s.Value, &stored); err != nil {
		t.Fatalf("mengurai StoredConfig %s: %v", toolID, err)
	}
	return stored
}

func TestFase30B641ConfigureBerubahLegacyTermigrasi(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	ctx := context.Background()
	store := newMockSettingsStore()
	mgr := manajerUjiCipher(t, store)

	semaiLegacyB641(t, store, "goose", "model-b641")

	// Configure berubah (target lain) TANPA kunci baru, tanpa Scan.
	if _, err := mgr.Configure(ctx, ConfigureParams{
		ToolID: "goose", Mode: ModeModelOnly, Target: "model-b641-lain",
		GatewayURL: urlUjiPRD,
	}, urlUjiPRD); err != nil {
		t.Fatalf("Configure berubah atas legacy: %v", err)
	}

	stored := bacaStoredB641(t, store, "goose")
	if got := mgr.kunciTersimpan(stored, "goose"); got != kunciLegacyB641 {
		t.Errorf("kunci tersimpan sesudah Configure berubah = %q, mau kunci legacy yang sama", got)
	}
	if stored.APIKey != "" {
		t.Errorf("plaintext legacy masih tersimpan di StoredConfig baru — migrasi tidak terjadi")
	}
	if stored.APIKeyEncrypted == "" {
		t.Errorf("api_key_enc kosong sesudah Configure berubah — kunci legacy tidak termigrasi ke ciphertext")
	}

	keyEnv, err := os.ReadFile(filepath.Join(home, ".routex", "key.env"))
	if err != nil {
		t.Fatalf("membaca key.env: %v", err)
	}
	if !strings.Contains(string(keyEnv), kunciLegacyB641) {
		t.Errorf("key.env tidak memuat kunci legacy sesudah Configure berubah:\n%s", keyEnv)
	}
}

func TestFase30B641ConfigureIdentikLegacyKeyEnvBertahan(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	ctx := context.Background()
	store := newMockSettingsStore()
	mgr := manajerUjiCipher(t, store)

	semaiLegacyB641(t, store, "goose", "model-b641")

	// Configure IDENTIK (mode/target/gateway sama, tanpa kunci).
	st, err := mgr.Configure(ctx, ConfigureParams{
		ToolID: "goose", Mode: ModeModelOnly, Target: "model-b641",
		GatewayURL: urlUjiPRD,
	}, urlUjiPRD)
	if err != nil {
		t.Fatalf("Configure identik atas legacy: %v", err)
	}
	if !st.TidakBerubah {
		t.Error("Configure identik atas legacy tidak melapor TidakBerubah")
	}

	// key.env yang dibangun ulang tetap memuat kunci legacy (pra-fix:
	// entri tool dihapus dari peta per-tool karena kunciKini hanya
	// dihitung dari ciphertext).
	keyEnv, err := os.ReadFile(filepath.Join(home, ".routex", "key.env"))
	if err != nil {
		t.Fatalf("membaca key.env: %v", err)
	}
	if !strings.Contains(string(keyEnv), kunciLegacyB641) {
		t.Errorf("key.env kehilangan kunci legacy pada Configure identik:\n%s", keyEnv)
	}

	// Kunci di DB tetap terbaca (plaintext legacy atau ciphertext
	// hasil migrasi — yang dilarang adalah kehilangannya).
	stored := bacaStoredB641(t, store, "goose")
	if got := mgr.kunciTersimpan(stored, "goose"); got != kunciLegacyB641 {
		t.Errorf("kunci tersimpan sesudah Configure identik = %q, mau kunci legacy", got)
	}
}

func TestFase30B641ConfigureBerubahLegacyBerkasClaude(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	ctx := context.Background()
	store := newMockSettingsStore()
	mgr := manajerUjiCipher(t, store)

	semaiLegacyB641(t, store, "claude", "model-b641")

	if _, err := mgr.Configure(ctx, ConfigureParams{
		ToolID: "claude", Mode: ModeModelOnly, Target: "model-b641-lain",
		GatewayURL: urlUjiPRD,
	}, urlUjiPRD); err != nil {
		t.Fatalf("Configure berubah claude atas legacy: %v", err)
	}

	// Berkas tool Claude mempertahankan kunci legacy di
	// env.ANTHROPIC_API_KEY (pra-fix: kunciEfektif "" karena
	// StoredConfig baru kehilangan kunci, jadi berkas kehilangan
	// kuncinya sama sekali — kasus C probe W4).
	settings, err := os.ReadFile(filepath.Join(home, ".claude", "settings.json"))
	if err != nil {
		t.Fatalf("membaca settings.json claude: %v", err)
	}
	if !strings.Contains(string(settings), kunciLegacyB641) {
		t.Errorf("settings.json claude tidak memuat kunci legacy sesudah Configure berubah:\n%s", settings)
	}
}
