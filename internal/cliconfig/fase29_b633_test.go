package cliconfig

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// FASE 29 B-633 — Configure identik diam: tanpa tulis berkas, tanpa
// tulis DB, tanpa audit.
//
// Pra-fix: Configure identik 2× atas goose menulis ulang 3/3 berkas
// (config.yaml, cli-env.sh, key.env — key.env berubah juga karena nonce
// enkripsi segar) dan StoredConfig berubah (updated_at baru +
// api_key_enc baru). Akarnya: stored.UpdatedAt = time.Now().UTC() di
// tiap panggilan (pola residu B-501). Kini gerbang nilai-sama di
// Configure membandingkan mode/target/gateway_url/kunci (kunci
// dibandingkan terdekripsi/setara, bukan byte ciphertext) dengan yang
// tersimpan; ulangan identik → status TidakBerubah, berkas (isi+mtime)
// dan StoredConfig utuh. Perbaikan drift dipertahankan: berkas yang
// diedit manual tetap diperbaiki ke nilai terkelola pada Configure
// identik berikutnya, tanpa menyentuh StoredConfig.

func TestFase29B633ConfigureIdentikDiam(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	ctx := context.Background()
	store := newMockSettingsStore()
	mgr := manajerUjiCipher(t, store)

	params := ConfigureParams{
		ToolID: "goose", Mode: ModeModelOnly, Target: "model-b633",
		GatewayURL: urlUjiPRD, APIKey: "GANTI_kunci-b633-uji",
	}

	st1, err := mgr.Configure(ctx, params, urlUjiPRD)
	if err != nil {
		t.Fatalf("Configure pertama: %v", err)
	}
	if st1.TidakBerubah {
		t.Error("Configure pertama melapor TidakBerubah, mau false")
	}

	berkas := []string{
		filepath.Join(home, ".config", "goose", "config.yaml"),
		filepath.Join(home, ".routex", "cli-env.sh"),
		filepath.Join(home, ".routex", "key.env"),
	}
	type jepret struct {
		isi   string
		mtime time.Time
	}
	jepretBerkas := func() map[string]jepret {
		t.Helper()
		out := make(map[string]jepret, len(berkas))
		for _, p := range berkas {
			data, err := os.ReadFile(p)
			if err != nil {
				t.Fatalf("membaca %s: %v", p, err)
			}
			fi, err := os.Stat(p)
			if err != nil {
				t.Fatalf("stat %s: %v", p, err)
			}
			out[p] = jepret{isi: string(data), mtime: fi.ModTime()}
		}
		return out
	}
	// Jeda kecil supaya perubahan mtime (bila ada) terdeteksi —
	// tanpa ini tulis ulang dalam detik yang sama tak terlihat.
	time.Sleep(1100 * time.Millisecond)
	sebelum := jepretBerkas()

	setting1, err := store.Get(ctx, "cli:config:goose")
	if err != nil {
		t.Fatalf("membaca StoredConfig: %v", err)
	}
	var tersimpan1 StoredConfig
	if err := json.Unmarshal(setting1.Value, &tersimpan1); err != nil {
		t.Fatalf("mengurai StoredConfig: %v", err)
	}

	// Ulangan identik → diam.
	st2, err := mgr.Configure(ctx, params, urlUjiPRD)
	if err != nil {
		t.Fatalf("Configure kedua: %v", err)
	}
	if !st2.TidakBerubah {
		t.Error("Configure identik kedua tidak melapor TidakBerubah")
	}
	if !st2.UpdatedAt.Equal(tersimpan1.UpdatedAt) {
		t.Errorf("UpdatedAt respons kedua = %v, mau %v (tersimpan)", st2.UpdatedAt, tersimpan1.UpdatedAt)
	}
	sesudah := jepretBerkas()
	for _, p := range berkas {
		if sesudah[p].isi != sebelum[p].isi {
			t.Errorf("berkas %s berubah isinya pada Configure identik", p)
		}
		if !sesudah[p].mtime.Equal(sebelum[p].mtime) {
			t.Errorf("berkas %s mtime %v → %v pada Configure identik", p, sebelum[p].mtime, sesudah[p].mtime)
		}
	}
	setting2, err := store.Get(ctx, "cli:config:goose")
	if err != nil {
		t.Fatalf("membaca StoredConfig kedua: %v", err)
	}
	if string(setting2.Value) != string(setting1.Value) {
		t.Errorf("StoredConfig berubah pada Configure identik:\nsebelum: %s\nsesudah: %s", setting1.Value, setting2.Value)
	}

	// Kontrol: perubahan nyata tetap diterapkan (gerbang tidak macet).
	paramsBerubah := params
	paramsBerubah.Target = "model-b633-lain"
	st3, err := mgr.Configure(ctx, paramsBerubah, urlUjiPRD)
	if err != nil {
		t.Fatalf("Configure berubah: %v", err)
	}
	if st3.TidakBerubah {
		t.Error("Configure dengan target berbeda melapor TidakBerubah")
	}
	isiGoose, err := os.ReadFile(berkas[0])
	if err != nil {
		t.Fatalf("membaca config goose: %v", err)
	}
	if !strings.Contains(string(isiGoose), "model-b633-lain") {
		t.Errorf("config goose tidak memuat target baru:\n%s", isiGoose)
	}

	// Perbaikan drift: edit manual kunci terkelola, lalu Configure
	// identik dengan keadaan tersimpan TERBARU → berkas diperbaiki,
	// StoredConfig tetap utuh.
	paramsKini := paramsBerubah
	time.Sleep(1100 * time.Millisecond)
	settingKini, _ := store.Get(ctx, "cli:config:goose")
	_ = os.WriteFile(berkas[0], []byte("GOOSE_PROVIDER: openai\nGOOSE_MODEL: edit-manual\n"), 0o644)
	st4, err := mgr.Configure(ctx, paramsKini, urlUjiPRD)
	if err != nil {
		t.Fatalf("Configure sesudah drift: %v", err)
	}
	if !st4.TidakBerubah {
		t.Error("Configure identik sesudah drift tidak melapor TidakBerubah")
	}
	isiPerbaikan, _ := os.ReadFile(berkas[0])
	if !strings.Contains(string(isiPerbaikan), "model-b633-lain") {
		t.Errorf("drift tidak diperbaiki pada Configure identik:\n%s", isiPerbaikan)
	}
	settingSesudahDrift, _ := store.Get(ctx, "cli:config:goose")
	if string(settingSesudahDrift.Value) != string(settingKini.Value) {
		t.Errorf("StoredConfig berubah saat perbaikan drift:\nsebelum: %s\nsesudah: %s", settingKini.Value, settingSesudahDrift.Value)
	}
}
