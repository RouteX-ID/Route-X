package apikey

// Spek pengunci B-1521 (Putaran Bersih Logika #42 pekerja W3):
// penolakan 403 RequireScope wajib mengikuti dialek rute seperti
// penolakan 401/429 hasil B-1519 — rute Anthropic menerima envelope
// Anthropic {"type":"error","error":{"type":"permission_error",...}}
// (bentuk terverifikasi dari httpx.WriteAnthropicError +
// httpx.ErrTypePermission di internal/httpx), sedangkan rute OpenAI
// dan rute non-dialek/admin tetap menerima envelope OpenAI yang sama
// persis seperti sebelumnya. Penentu dialeknya sama dengan B-1519:
// httpx.IsAnthropicPath atas path permintaan. Cabang tanpa-principal
// pada fungsi yang sama sudah sadar-dialek lewat
// httpx.UnauthorizedForPath; cabang 403-nya tertinggal.

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/keys"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/observability"
)

// serveRequireScopeDitolak menjalankan RequireScope dengan principal
// yang TIDAK memiliki ScopeAdminWrite pada path yang diberikan.
func serveRequireScopeDitolak(t *testing.T, path string) *httptest.ResponseRecorder {
	t.Helper()
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Error("handler dijalankan padahal cakupan kurang")
	})
	r := httptest.NewRequest(http.MethodPost, path, nil)
	r = r.WithContext(observability.WithLogger(r.Context(), discardLogger()))
	r = r.WithContext(WithPrincipal(r.Context(), &Principal{Key: testKey()}))
	rec := httptest.NewRecorder()
	RequireScope(keys.ScopeAdminWrite)(next).ServeHTTP(rec, r)
	return rec
}

func TestP42W3RequireScope403EnvelopeAnthropic(t *testing.T) {
	for _, path := range []string{
		"/v1/messages", "/messages", "/v1/v1/messages",
		"/v1/messages/count_tokens", "/messages/count_tokens",
	} {
		t.Run(path, func(t *testing.T) {
			rec := serveRequireScopeDitolak(t, path)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("status = %d, mau 403 (body: %s)", rec.Code, rec.Body.String())
			}
			env := uraikanAnthropic(t, rec.Body.Bytes())
			if env.Error.Type != "permission_error" {
				t.Errorf("error.type = %q, mau permission_error", env.Error.Type)
			}
			if !strings.Contains(env.Error.Message, keys.ScopeAdminWrite) {
				t.Errorf("error.message %q tidak menyebut cakupan %q", env.Error.Message, keys.ScopeAdminWrite)
			}
		})
	}
}

func TestP42W3RequireScope403EnvelopeOpenAITetap(t *testing.T) {
	for _, path := range []string{
		"/v1/chat/completions", "/chat/completions",
		"/v1/responses", "/v1/models",
		// Rute non-dialek/admin tidak berubah.
		"/api/admin/access/api-keys", "/api/auth/login",
	} {
		t.Run(path, func(t *testing.T) {
			rec := serveRequireScopeDitolak(t, path)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("status = %d, mau 403 (body: %s)", rec.Code, rec.Body.String())
			}
			var env httpx.ErrorResponse
			if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
				t.Fatalf("body bukan JSON: %v (%s)", err, rec.Body.String())
			}
			if env.Error.Type != httpx.ErrTypePermission {
				t.Errorf("error.type = %q, mau %q", env.Error.Type, httpx.ErrTypePermission)
			}
			if env.Error.Code == nil || *env.Error.Code != httpx.CodeInsufficientPermission {
				t.Errorf("error.code = %v, mau %q", env.Error.Code, httpx.CodeInsufficientPermission)
			}
			if !strings.Contains(env.Error.Message, keys.ScopeAdminWrite) {
				t.Errorf("error.message %q tidak menyebut cakupan %q", env.Error.Message, keys.ScopeAdminWrite)
			}
		})
	}
}
