package httpx

// Pengunci B-1519 sisi httpx: penentu dialek berbasis path, bentuk
// envelope penulis Anthropic bersama, dan helper 401/429 sadar-dialek.

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestB1519IsAnthropicPath(t *testing.T) {
	anthropic := []string{
		"/messages", "/v1/messages", "/v1/v1/messages",
		"/messages/count_tokens", "/v1/messages/count_tokens",
		"/v1/v1/messages/count_tokens",
		"/v1/messages/batches", "/messages/batches/abc",
	}
	for _, p := range anthropic {
		if !IsAnthropicPath(p) {
			t.Errorf("IsAnthropicPath(%q) = false, mau true", p)
		}
	}
	bukan := []string{
		"", "/",
		"/chat/completions", "/v1/chat/completions",
		"/responses", "/v1/responses",
		"/embeddings", "/v1/embeddings",
		"/models", "/v1/models", "/v1/models/claude",
		"/messagesXYZ", "/v1/messagesXYZ",
		"/api/admin/messages", "/api/auth/login",
		"/v1/messages-count", "/v2/messages",
		"/v1/v1/chat/completions", "/v1/v1/models",
	}
	for _, p := range bukan {
		if IsAnthropicPath(p) {
			t.Errorf("IsAnthropicPath(%q) = true, mau false", p)
		}
	}
}

func TestB1519WriteAnthropicErrorBentuk(t *testing.T) {
	rec := httptest.NewRecorder()
	WriteAnthropicError(rec, http.StatusUnauthorized, ErrTypeAuthentication, "kredensial tidak sah")

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, mau 401", rec.Code)
	}
	if got := rec.Header().Get("anthropic-version"); got != "2023-06-01" {
		t.Errorf("anthropic-version = %q, mau 2023-06-01", got)
	}
	var env struct {
		Type  string `json:"type"`
		Error struct {
			Type    string `json:"type"`
			Message string `json:"message"`
			Code    string `json:"code"`
		} `json:"error"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
		t.Fatalf("body bukan JSON: %v (%s)", err, rec.Body.String())
	}
	if env.Type != "error" || env.Error.Type != ErrTypeAuthentication ||
		env.Error.Message != "kredensial tidak sah" || env.Error.Code != "" {
		t.Errorf("envelope = %s", rec.Body.String())
	}
}

func TestB1519WriteAnthropicErrorBerkode(t *testing.T) {
	rec := httptest.NewRecorder()
	WriteAnthropicErrorBerkode(rec, http.StatusBadRequest, ErrTypeInvalidRequest, "kode_uji", "pesan uji")

	var mentah map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &mentah); err != nil {
		t.Fatalf("body bukan JSON: %v", err)
	}
	errObj, _ := mentah["error"].(map[string]any)
	if errObj["code"] != "kode_uji" {
		t.Errorf("error.code = %v, mau kode_uji (body: %s)", errObj["code"], rec.Body.String())
	}
}

func TestB1519UnauthorizedForPath(t *testing.T) {
	t.Run("anthropic", func(t *testing.T) {
		r := httptest.NewRequest("POST", "/v1/messages", nil)
		rec := httptest.NewRecorder()
		UnauthorizedForPath(rec, r, "API key tidak sah atau tidak disertakan")
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("status = %d, mau 401", rec.Code)
		}
		var mentah map[string]json.RawMessage
		if err := json.Unmarshal(rec.Body.Bytes(), &mentah); err != nil {
			t.Fatalf("body bukan JSON: %v", err)
		}
		if string(mentah["type"]) != `"error"` {
			t.Errorf("body bukan envelope Anthropic: %s", rec.Body.String())
		}
	})
	t.Run("openai", func(t *testing.T) {
		r := httptest.NewRequest("POST", "/v1/chat/completions", nil)
		rec := httptest.NewRecorder()
		UnauthorizedForPath(rec, r, "API key tidak sah atau tidak disertakan")
		var env ErrorResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
			t.Fatalf("body bukan JSON: %v", err)
		}
		if env.Error.Code == nil || *env.Error.Code != CodeInvalidAPIKey {
			t.Errorf("error.code = %v, mau %q", env.Error.Code, CodeInvalidAPIKey)
		}
	})
}

func TestB1519TooManyRequestsForPath(t *testing.T) {
	r := httptest.NewRequest("POST", "/v1/messages", nil)
	rec := httptest.NewRecorder()
	TooManyRequestsForPath(rec, r, "batas laju terlampaui, coba lagi beberapa saat lagi", 30*time.Second)

	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, mau 429", rec.Code)
	}
	if got := rec.Header().Get("Retry-After"); got != "30" {
		t.Errorf("Retry-After = %q, mau 30", got)
	}
	var mentah struct {
		Type  string `json:"type"`
		Error struct {
			Type string `json:"type"`
		} `json:"error"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &mentah); err != nil {
		t.Fatalf("body bukan JSON: %v", err)
	}
	if mentah.Type != "error" || mentah.Error.Type != ErrTypeRateLimit {
		t.Errorf("envelope = %s, mau type=error error.type=%q", rec.Body.String(), ErrTypeRateLimit)
	}
}
