package apikey

// Spek pengunci B-1558: RequireAnyScope adalah pasangan RequireScope
// untuk rute yang boleh dilayani lebih dari satu cakupan (katalog
// /v1/models: models:read ATAU inference — kunci bawaan UI hanya
// membawa inference dan tidak boleh kehilangan akses katalognya).
// Semantik penolakannya wajib identik dengan RequireScope (B-1521):
// 403 sadar-dialek yang menyebut cakupan yang kurang, dan 401 bila
// tidak ada principal sama sekali.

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

// layaniAnyScope menjalankan RequireAnyScope(models:read, inference)
// dengan principal berscope tertentu pada path yang diberikan.
// kembali adalah true bila handler lanjutan dijalankan.
func layaniAnyScope(t *testing.T, path string, scopes []string, denganPrincipal bool) (*httptest.ResponseRecorder, bool) {
	t.Helper()
	lanjut := false
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		lanjut = true
		w.WriteHeader(http.StatusOK)
	})
	r := httptest.NewRequest(http.MethodGet, path, nil)
	r = r.WithContext(observability.WithLogger(r.Context(), discardLogger()))
	if denganPrincipal {
		k := testKey()
		k.Scopes = scopes
		r = r.WithContext(WithPrincipal(r.Context(), &Principal{Key: k}))
	}
	rec := httptest.NewRecorder()
	RequireAnyScope(keys.ScopeModelsRead, keys.ScopeInference)(next).ServeHTTP(rec, r)
	return rec, lanjut
}

func TestB1558RequireAnyScopeMenolakScopeAsingEnvelopeOpenAI(t *testing.T) {
	rec, lanjut := layaniAnyScope(t, "/v1/models", []string{keys.ScopeUsageRead}, true)
	if lanjut {
		t.Fatal("handler dijalankan padahal key hanya punya usage:read")
	}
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
	if !strings.Contains(env.Error.Message, keys.ScopeModelsRead) {
		t.Errorf("error.message %q tidak menyebut cakupan %q", env.Error.Message, keys.ScopeModelsRead)
	}
}

func TestB1558RequireAnyScopeMenolakScopeKosong(t *testing.T) {
	rec, lanjut := layaniAnyScope(t, "/v1/models", []string{}, true)
	if lanjut {
		t.Fatal("handler dijalankan padahal key tidak punya cakupan apa pun")
	}
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, mau 403 (body: %s)", rec.Code, rec.Body.String())
	}
}

func TestB1558RequireAnyScopeMeloloskanSalahSatu(t *testing.T) {
	for _, scopes := range [][]string{
		{keys.ScopeModelsRead},
		{keys.ScopeInference},
		{keys.ScopeUsageRead, keys.ScopeModelsRead},
	} {
		rec, lanjut := layaniAnyScope(t, "/v1/models", scopes, true)
		if !lanjut || rec.Code != http.StatusOK {
			t.Errorf("scopes %v: lanjut=%v status=%d, mau lolos 200", scopes, lanjut, rec.Code)
		}
	}
}

func TestB1558RequireAnyScope403EnvelopeAnthropic(t *testing.T) {
	rec, lanjut := layaniAnyScope(t, "/v1/messages", []string{keys.ScopeUsageRead}, true)
	if lanjut {
		t.Fatal("handler dijalankan padahal key hanya punya usage:read")
	}
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, mau 403 (body: %s)", rec.Code, rec.Body.String())
	}
	env := uraikanAnthropic(t, rec.Body.Bytes())
	if env.Error.Type != "permission_error" {
		t.Errorf("error.type = %q, mau permission_error", env.Error.Type)
	}
	if !strings.Contains(env.Error.Message, keys.ScopeModelsRead) {
		t.Errorf("error.message %q tidak menyebut cakupan %q", env.Error.Message, keys.ScopeModelsRead)
	}
}

func TestB1558RequireAnyScopeTanpaPrincipal401(t *testing.T) {
	rec, lanjut := layaniAnyScope(t, "/v1/models", nil, false)
	if lanjut {
		t.Fatal("handler dijalankan tanpa principal")
	}
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, mau 401 (body: %s)", rec.Code, rec.Body.String())
	}
}
