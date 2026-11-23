package admin

// Spek pengunci B-1534: handler konfigurasi domain
// (POST /api/admin/system/domain) wajib menjawab 400 berkode
// "invalid_json" untuk body JSON rusak — konvensi seluruh keluarga
// admin yang sama yang dikunci Putaran #42 untuk configure CLI
// (p42_w3_cli_test.go). Situs domain.go adalah pemakai terakhir
// kode "invalid_payload" yang menyimpang dari konvensi itu.

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/httpx"
)

func TestB1534DomainConfigJSONRusakInvalidJSON(t *testing.T) {
	// Handlers kosong cukup: jalur JSON rusak berhenti di decodeJSON
	// sebelum store mana pun disentuh.
	h := &Handlers{}

	r := httptest.NewRequest(http.MethodPost, "/api/admin/system/domain",
		strings.NewReader(`{"domain": "terpotong`))
	r.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.updateDomainConfig(rec, r)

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
