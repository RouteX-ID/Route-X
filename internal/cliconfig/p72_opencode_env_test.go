package cliconfig

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// PENUNTAS PUTARAN #72 — B-1585 (disetujui Arpay 20 Nov 2026): cabut
// trio env OpenCode dari keluaran Configure + cabut OPENCODE_API_KEY
// dari nama generik key.env.
//
// Bukti P72 (LAPORAN-P72.md §4–§5): OPENCODE_API_BASE dan
// OPENCODE_MODEL tidak dibaca OpenCode generasi mana pun (nol
// kemunculan token eksak di seluruh distribusi V1 1.19.6 + V2
// 2.3.2); OPENCODE_API_KEY dibaca OpenCode HANYA sebagai kredensial
// provider bawaan vendor sendiri (opencode/opencode-go di
// opencode.ai), tidak pernah untuk provider kustom — uji perilaku
// server penangkap membuktikan permintaan ke provider kustom
// berangkat TANPA Authorization pada varian env-saja, sedangkan
// berkas opencode.json berisi apiKey literal (persis tulisan
// Configure) terkirim sebagai Bearer. Jadi trio env tidak
// mengonfigurasi apa pun untuk Route-X, dan mengisi
// OPENCODE_API_KEY dengan kunci gateway justru menawarkan kunci itu
// ke provider vendor bila shell yang sama menjalankan OpenCode
// bawaan (pola B-117).
//
// Yang dikunci di sini:
//   - buildEnvVars(opencode) bebas ketiga nama; def claude tetap
//     memancarkan nama khasnya (keluaran tool lain tidak berubah).
//   - Configure opencode: respons EnvVars/ExportSnippet bebas
//     ketiga nama, EnvVarAPIKey kosong, cli-env.sh dan key.env
//     bebas OPENCODE_API_KEY/OPENCODE_API_BASE/OPENCODE_MODEL,
//     sedangkan opencode.json tetap memuat baseURL + apiKey
//     literal (jalur berkas tidak berubah byte-semantik).
//   - key.env generik tidak lagi menulis OPENCODE_API_KEY walau
//     tool terakhir yang dikonfigurasi adalah opencode.
//   - OPENCODE_API_KEY pindah ke namaVarKunciWarisan:
//     himpunanVarKunci tetap mengenalinya sehingga baris warisan
//     di skrip lama tetap dibersihkan/diredaksi.

var trioOpenCodeP72 = []string{"OPENCODE_API_BASE", "OPENCODE_API_KEY", "OPENCODE_MODEL"}

func defToolP72(t *testing.T, id string) ToolDef {
	t.Helper()
	def, ok := cariToolDef(id)
	if !ok {
		t.Fatalf("tool %s tidak dikenal", id)
	}
	return def
}

func TestP72BuildEnvVarsOpenCodeBebasTrio(t *testing.T) {
	store := newMockSettingsStore()
	mgr := manajerUjiCipher(t, store)

	vars := mgr.buildEnvVars(defToolP72(t, "opencode"), ModeModelOnly, "gpt-5", urlUjiPRD)
	for _, nama := range trioOpenCodeP72 {
		if _, ada := vars[nama]; ada {
			t.Errorf("buildEnvVars(opencode) masih memuat %s — trio env tidak dibaca OpenCode untuk provider kustom (B-1585)", nama)
		}
	}

	// Keluaran tool lain tidak berubah: claude tetap memancarkan
	// nama khasnya.
	varsClaude := mgr.buildEnvVars(defToolP72(t, "claude"), ModeModelOnly, "claude-sonnet-5", urlUjiPRD)
	if varsClaude["ANTHROPIC_BASE_URL"] == "" {
		t.Error("buildEnvVars(claude) kehilangan ANTHROPIC_BASE_URL — keluaran tool lain ikut berubah")
	}
	if varsClaude["ANTHROPIC_MODEL"] == "" {
		t.Error("buildEnvVars(claude) kehilangan ANTHROPIC_MODEL — keluaran tool lain ikut berubah")
	}
	if got := defToolP72(t, "claude").EnvVarAPIKey; got != "ANTHROPIC_API_KEY" {
		t.Errorf("def claude EnvVarAPIKey = %q, mau ANTHROPIC_API_KEY (tidak berubah)", got)
	}
}

func TestP72ConfigureOpenCodeBebasTrioEnv(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	ctx := context.Background()
	store := newMockSettingsStore()
	mgr := manajerUjiCipher(t, store)

	const kunci = "GANTI_kunci-p72"
	status, err := mgr.Configure(ctx, ConfigureParams{
		ToolID: "opencode", Mode: ModeModelOnly, Target: "gpt-5",
		APIKey: kunci, GatewayURL: urlUjiPRD,
	}, urlUjiPRD)
	if err != nil {
		t.Fatalf("Configure opencode: %v", err)
	}

	for _, nama := range trioOpenCodeP72 {
		if _, ada := status.EnvVars[nama]; ada {
			t.Errorf("respons Configure opencode EnvVars masih memuat %s (B-1585)", nama)
		}
		if strings.Contains(status.ExportSnippet, nama) {
			t.Errorf("respons Configure opencode ExportSnippet masih memuat %s (B-1585)", nama)
		}
	}
	if status.EnvVarAPIKey != "" {
		t.Errorf("respons Configure opencode EnvVarAPIKey = %q, mau kosong (B-1585)", status.EnvVarAPIKey)
	}

	cliEnv, err := os.ReadFile(filepath.Join(home, ".routex", "cli-env.sh"))
	if err != nil {
		t.Fatalf("membaca cli-env.sh: %v", err)
	}
	for _, nama := range trioOpenCodeP72 {
		if strings.Contains(string(cliEnv), nama) {
			t.Errorf("cli-env.sh masih memuat %s sesudah Configure opencode (B-1585):\n%s", nama, cliEnv)
		}
	}

	keyEnv, err := os.ReadFile(filepath.Join(home, ".routex", "key.env"))
	if err != nil {
		t.Fatalf("membaca key.env: %v", err)
	}
	if strings.Contains(string(keyEnv), "OPENCODE_API_KEY") {
		t.Errorf("key.env masih memuat OPENCODE_API_KEY sesudah Configure opencode (B-1585):\n%s", keyEnv)
	}

	// Jalur berkas tidak berubah: opencode.json tetap memuat
	// baseURL gateway + apiKey literal.
	cfg, err := os.ReadFile(filepath.Join(home, ".config", "opencode", "opencode.json"))
	if err != nil {
		t.Fatalf("membaca opencode.json: %v", err)
	}
	if !strings.Contains(string(cfg), urlUjiPRD) {
		t.Errorf("opencode.json tidak memuat baseURL gateway %s:\n%s", urlUjiPRD, cfg)
	}
	if !strings.Contains(string(cfg), kunci) {
		t.Errorf("opencode.json tidak memuat apiKey literal — jalur berkas ikut berubah:\n%s", cfg)
	}
}

func TestP72NamaGenerikDanWarisanOpenCode(t *testing.T) {
	for _, nama := range namaVarKunciGenerik {
		if nama == "OPENCODE_API_KEY" {
			t.Error("namaVarKunciGenerik masih memuat OPENCODE_API_KEY — nama generik menawarkan kunci gateway ke provider bawaan OpenCode (B-1585)")
		}
	}
	adaWarisan := false
	for _, nama := range namaVarKunciWarisan {
		if nama == "OPENCODE_API_KEY" {
			adaWarisan = true
		}
	}
	if !adaWarisan {
		t.Error("namaVarKunciWarisan belum memuat OPENCODE_API_KEY — baris warisan di skrip lama tidak akan dibersihkan/diredaksi (B-1585)")
	}
	if !himpunanVarKunci()["OPENCODE_API_KEY"] {
		t.Error("himpunanVarKunci tidak lagi mengenali OPENCODE_API_KEY — pembersihan skrip warisan bocor (B-1585)")
	}

	// Perilaku: baris warisan OPENCODE_API_KEY di skrip lama tetap
	// dibersihkan dari skrip.
	store := newMockSettingsStore()
	mgr := manajerUjiCipher(t, store)
	skrip := "#!/bin/sh\nexport OPENCODE_API_KEY=GANTI_kunci-warisan\nexport LAINNYA=tetap\n"
	bersih := mgr.removeAPIKeysFromScript(skrip)
	if strings.Contains(bersih, "OPENCODE_API_KEY") {
		t.Errorf("removeAPIKeysFromScript tidak membersihkan baris warisan OPENCODE_API_KEY:\n%s", bersih)
	}
	if !strings.Contains(bersih, "LAINNYA=tetap") {
		t.Errorf("removeAPIKeysFromScript membuang baris tak berkaitan:\n%s", bersih)
	}
}
