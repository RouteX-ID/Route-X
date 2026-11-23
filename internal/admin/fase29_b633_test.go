package admin

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"testing"

	"github.com/NexGen-X/Route-X/internal/cliconfig"
	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
)

// FASE 29 B-633 (lapis HTTP) — POST /api/admin/cli/configure identik
// 2× → audit "configure" tetap 1.
//
// Pra-fix: handler mengaudit tanpa syarat sesudah Configure sukses,
// dan Configure sendiri menulis ulang berkas + StoredConfig tiap
// ulangan, jadi audit 0→1→2. Kini Configure melapor TidakBerubah dan
// handler melewati audit untuk ulangan identik.

func TestFase29B633ConfigureIdentikSatuAudit(t *testing.T) {
	env := setupTestEnv(t)
	home := t.TempDir()
	t.Setenv("HOME", home)

	env.handlers.cliManager = cliconfig.NewManager(
		identity.NewSettings(env.pool), env.cipher, slog.New(slog.DiscardHandler))

	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	if n := hitungAudit(t, env, "configure", "cli_tool"); n != 0 {
		t.Fatalf("audit configure awal = %d, mau 0", n)
	}

	bodyReq := map[string]any{
		"tool_id": "goose",
		"mode":    "model_only",
		"target":  "model-b633-http",
		"api_key": "GANTI_kunci-b633-http",
	}
	res, body := client.do(http.MethodPost, "/api/admin/cli/configure", bodyReq, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("POST configure pertama status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	var jawab1 struct {
		Tool struct {
			UpdatedAt *string `json:"updated_at"`
		} `json:"tool"`
	}
	_ = json.Unmarshal(body, &jawab1)

	res, body = client.do(http.MethodPost, "/api/admin/cli/configure", bodyReq, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("POST configure kedua status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	var jawab2 struct {
		Tool struct {
			UpdatedAt *string `json:"updated_at"`
		} `json:"tool"`
	}
	_ = json.Unmarshal(body, &jawab2)

	if n := hitungAudit(t, env, "configure", "cli_tool"); n != 1 {
		t.Errorf("audit configure sesudah 2× POST identik = %d, mau 1", n)
	}
	if jawab1.Tool.UpdatedAt == nil || jawab2.Tool.UpdatedAt == nil ||
		*jawab1.Tool.UpdatedAt != *jawab2.Tool.UpdatedAt {
		t.Errorf("updated_at respons berubah: %v → %v, mau tetap", jawab1.Tool.UpdatedAt, jawab2.Tool.UpdatedAt)
	}
}
