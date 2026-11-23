package apikey

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

// Pengunci Putaran Bersih #44: kegagalan infrastruktur Authenticate
// (DB mati) di rute Anthropic wajib menjawab envelope Anthropic —
// sebelum putaran ini ia menjawab envelope OpenAI (httpx.InternalError
// telanjang), satu-satunya penolakan middleware ini yang tidak sadar
// dialek sesudah B-1519/B-1521.
func TestP44AuthenticateInfraGagalEnvelopeAnthropic(t *testing.T) {
	fake := newFakeRepo(testKey())
	fake.err = &repo.Error{Op: "memverifikasi API key", Code: "57014"}
	logs := &safeBuffer{}
	a := NewAuthenticator(fake, nil, slog.New(slog.NewJSONHandler(logs, nil)))

	r := httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
	r.Header.Set("Authorization", "Bearer "+testRawKey)
	rec := serve(a, okHandler(nil), r)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, mau 500 (body: %s)", rec.Code, rec.Body.String())
	}
	var env struct {
		Type  string `json:"type"`
		Error struct {
			Type    string  `json:"type"`
			Message string  `json:"message"`
			Code    *string `json:"code"`
		} `json:"error"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
		t.Fatalf("body bukan JSON: %v", err)
	}
	if env.Type != "error" || env.Error.Type != "api_error" {
		t.Errorf("envelope = %+v, mau envelope Anthropic api_error (body: %s)", env, rec.Body.String())
	}
	if env.Error.Code != nil {
		t.Errorf("error.code = %q, mau absen pada envelope Anthropic", *env.Error.Code)
	}
}
