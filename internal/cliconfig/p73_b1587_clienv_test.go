package cliconfig

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// PENUNTAS P73 — B-1587 (disetujui Arpay 20 Nov 2026, digabung
// B-1586): cli-env.sh tidak boleh memuat pasangan penanda seksi
// KOSONG untuk tool yang menyumbang nol baris env.
//
// Temuan UI/UX P73 (O-1): sesudah B-1585 opencode menyumbang nol
// baris env, tetapi syncGlobalEnvScript tetap menulis
// "# --- BEGIN ROUTE-X OPENCODE ---" / "# --- END ROUTE-X OPENCODE ---"
// tanpa isi di antara keduanya — kosmetik, tetapi penanda kosong
// menumpuk untuk setiap tool berpermukaan-env-kosong (opencode,
// crush, cline) dan menyiratkan seksi yang sebenarnya tidak ada.
//
// Yang dikunci di sini:
//   - Configure opencode: cli-env.sh bebas penanda seksi OPENCODE
//     sama sekali (bukan hanya bebas trio env-nya — itu B-1585).
//   - Configure claude: seksi CLAUDE tetap tertulis BERISI ekspor
//     khasnya (jalur normal tidak berubah).
//   - Transisi: cli-env.sh gaya lama yang sudah memuat seksi
//     OPENCODE berisi dibersihkan tuntas oleh Configure ulang —
//     penanda DAN isinya hilang, bukan ditinggalkan sebagai baris
//     basi; seksi tool lain di berkas yang sama tidak ikut hilang.

const penandaOpenCodeP73 = "# --- BEGIN ROUTE-X OPENCODE ---"
const penandaAkhirOpenCodeP73 = "# --- END ROUTE-X OPENCODE ---"

func bacaCliEnvP73(t *testing.T, home string) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(home, ".routex", "cli-env.sh"))
	if err != nil {
		t.Fatalf("membaca cli-env.sh: %v", err)
	}
	return string(data)
}

func TestP73ConfigureOpenCodeTanpaSeksiKosong(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	ctx := context.Background()
	store := newMockSettingsStore()
	mgr := manajerUjiCipher(t, store)

	if _, err := mgr.Configure(ctx, ConfigureParams{
		ToolID: "opencode", Mode: ModeModelOnly, Target: "gpt-5",
		APIKey: "GANTI_kunci-p73",
	}, urlUjiPRD); err != nil {
		t.Fatalf("Configure opencode: %v", err)
	}

	cliEnv := bacaCliEnvP73(t, home)
	if strings.Contains(cliEnv, penandaOpenCodeP73) || strings.Contains(cliEnv, penandaAkhirOpenCodeP73) {
		t.Errorf("cli-env.sh masih memuat penanda seksi OPENCODE sesudah Configure opencode — tool nol-env tidak boleh meninggalkan seksi kosong (B-1587):\n%s", cliEnv)
	}
	// Berkasnya sendiri tetap ada dan sah: header kanonis + pemuat
	// key.env tidak ikut hilang.
	if !strings.Contains(cliEnv, "#!/bin/bash") || !sudahMemuatKeyEnv(cliEnv) {
		t.Errorf("cli-env.sh kehilangan header/pemuat key.env sesudah Configure opencode:\n%s", cliEnv)
	}
}

func TestP73ConfigureClaudeSeksiTetapBerisi(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	ctx := context.Background()
	store := newMockSettingsStore()
	mgr := manajerUjiCipher(t, store)

	if _, err := mgr.Configure(ctx, ConfigureParams{
		ToolID: "claude", Mode: ModeModelOnly, Target: "claude-sonnet-5",
		APIKey: "GANTI_kunci-p73",
	}, urlUjiPRD); err != nil {
		t.Fatalf("Configure claude: %v", err)
	}

	cliEnv := bacaCliEnvP73(t, home)
	if !strings.Contains(cliEnv, "# --- BEGIN ROUTE-X CLAUDE ---") || !strings.Contains(cliEnv, "# --- END ROUTE-X CLAUDE ---") {
		t.Errorf("cli-env.sh kehilangan seksi CLAUDE sesudah Configure claude — jalur normal ikut berubah (B-1587):\n%s", cliEnv)
	}
	if !strings.Contains(cliEnv, "export ANTHROPIC_BASE_URL=") {
		t.Errorf("seksi CLAUDE tidak memuat ekspor ANTHROPIC_BASE_URL:\n%s", cliEnv)
	}
}

func TestP73SeksiOpenCodeLamaDibersihkanSaatConfigureUlang(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	ctx := context.Background()
	store := newMockSettingsStore()
	mgr := manajerUjiCipher(t, store)

	// Tanam cli-env.sh gaya lama: header kanonis + seksi OPENCODE
	// BERISI (tulisan biner sebelum B-1585) + seksi CLAUDE berisi
	// yang harus lestari.
	routexDir := filepath.Join(home, ".routex")
	if err := os.MkdirAll(routexDir, 0o755); err != nil {
		t.Fatalf("membuat .routex: %v", err)
	}
	gayaLama := "#!/bin/bash\n" +
		"# Route-X Personal AI Gateway - CLI Environments\n" +
		"# Muat skrip ini dengan: source ~/.routex/cli-env.sh\n\n" +
		"if [ -f \"$HOME/.routex/key.env\" ]; then\n    . \"$HOME/.routex/key.env\"\nfi\n\n" +
		"\n# --- BEGIN ROUTE-X OPENCODE ---\n" +
		"export OPENCODE_API_BASE='http://127.0.0.1:9/v1'\n" +
		"# --- END ROUTE-X OPENCODE ---\n" +
		"\n# --- BEGIN ROUTE-X CLAUDE ---\n" +
		"export ANTHROPIC_BASE_URL='http://127.0.0.1:9'\n" +
		"# --- END ROUTE-X CLAUDE ---\n"
	if err := os.WriteFile(filepath.Join(routexDir, "cli-env.sh"), []byte(gayaLama), 0o600); err != nil {
		t.Fatalf("menanam cli-env.sh gaya lama: %v", err)
	}

	if _, err := mgr.Configure(ctx, ConfigureParams{
		ToolID: "opencode", Mode: ModeModelOnly, Target: "gpt-5",
		APIKey: "GANTI_kunci-p73",
	}, urlUjiPRD); err != nil {
		t.Fatalf("Configure ulang opencode: %v", err)
	}

	cliEnv := bacaCliEnvP73(t, home)
	if strings.Contains(cliEnv, "ROUTE-X OPENCODE") {
		t.Errorf("seksi OPENCODE gaya lama tidak dibersihkan oleh Configure ulang (B-1587):\n%s", cliEnv)
	}
	if strings.Contains(cliEnv, "OPENCODE_API_BASE") {
		t.Errorf("isi seksi OPENCODE gaya lama masih tertinggal di cli-env.sh (B-1587):\n%s", cliEnv)
	}
	if !strings.Contains(cliEnv, "# --- BEGIN ROUTE-X CLAUDE ---") || !strings.Contains(cliEnv, "export ANTHROPIC_BASE_URL='http://127.0.0.1:9'") {
		t.Errorf("seksi CLAUDE ikut hilang saat seksi OPENCODE dibersihkan (B-1587):\n%s", cliEnv)
	}
}
