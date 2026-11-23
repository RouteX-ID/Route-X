package admin

// Spek pengunci Putaran Bersih Logika #42 pekerja W3 butir 1:
// handler configure CLI (POST /api/admin/cli/configure) wajib menjawab
// 400 berkode "invalid_json" untuk body JSON rusak — konvensi seluruh
// keluarga admin (lihat httpx.BadRequest(w, r, "invalid_json", ...)
// di access.go/admin.go/automation.go/gateway.go/oauth.go/dll. dan
// kontrak errBodyJSON yang dikunci admin_b1374_test.go). Kode
// "invalid_payload" yang dipakai cli.go menyimpang dari konvensi itu
// dan tidak didokumentasikan OpenAPI (400 configure hanya merujuk
// respons 400BadRequest generik) maupun dipakai konsumen mana pun.

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/cliconfig"
	"github.com/NexGen-X/Route-X/internal/httpx"
)

func TestP42W3ConfigureCLIJSONRusakInvalidJSON(t *testing.T) {
	// cliManager cukup non-nil: jalur JSON rusak berhenti di
	// decodeJSON sebelum Configure pernah dipanggil, jadi manajer
	// tanpa store/cipher tidak pernah disentuh.
	h := &Handlers{
		cliManager: cliconfig.NewManager(nil, nil, slog.New(slog.DiscardHandler)),
		logger:     slog.New(slog.DiscardHandler),
	}

	r := httptest.NewRequest(http.MethodPost, "/api/admin/cli/configure",
		strings.NewReader(`{"tool_id": "terpotong`))
	r.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.configureCLI(rec, r)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, mau 400 (body: %s)", rec.Code, rec.Body.String())
	}
	var env httpx.ErrorResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
		t.Fatalf("body bukan envelope error JSON: %v (%s)", err, rec.Body.String())
	}
	if env.Error.Code == nil || *env.Error.Code != "invalid_json" {
		t.Errorf("error.code = %v, mau %q (body: %s)", env.Error.Code, "invalid_json", rec.Body.String())
	}
	if env.Error.Type != httpx.ErrTypeInvalidRequest {
		t.Errorf("error.type = %q, mau %q", env.Error.Type, httpx.ErrTypeInvalidRequest)
	}
}
