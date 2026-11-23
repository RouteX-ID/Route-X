package httpx

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"unicode/utf8"
)

// Pengunci Putaran Bersih #44: penulis galat di lapisan bersama httpx
// (405, 500 Recover/infra, 413 MaxBytes) wajib mengikuti dialek rute —
// Anthropic untuk path messages, OpenAI untuk sisanya — seperti yang
// sudah dilakukan penolakan 401/429 sejak B-1519 dan 403 sejak B-1521.
// Sebelum putaran ini ketiganya selalu menjawab envelope OpenAI,
// termasuk di rute /v1/messages.

type envelopeAnthropicUji struct {
	Type  string `json:"type"`
	Error struct {
		Type    string `json:"type"`
		Message string `json:"message"`
		Code    string `json:"code"`
	} `json:"error"`
}

func uraiAnthropicUji(t *testing.T, rec *httptest.ResponseRecorder) envelopeAnthropicUji {
	t.Helper()
	var env envelopeAnthropicUji
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
		t.Fatalf("body bukan envelope Anthropic: %v (body: %s)", err, rec.Body.String())
	}
	if env.Type != "error" {
		t.Fatalf("envelope.type = %q, mau \"error\" (body: %s)", env.Type, rec.Body.String())
	}
	return env
}

func TestP44MethodNotAllowedMengikutiDialek(t *testing.T) {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodDelete, "/v1/messages", nil)
	MethodNotAllowedHandler(rec, req)
	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("status = %d, mau 405", rec.Code)
	}
	env := uraiAnthropicUji(t, rec)
	if env.Error.Type != "invalid_request_error" {
		t.Errorf("error.type = %q, mau invalid_request_error", env.Error.Type)
	}

	// Permukaan OpenAI tidak berubah.
	rec2 := httptest.NewRecorder()
	req2 := httptest.NewRequest(http.MethodDelete, "/v1/chat/completions", nil)
	MethodNotAllowedHandler(rec2, req2)
	var envOpenAI ErrorResponse
	if err := json.Unmarshal(rec2.Body.Bytes(), &envOpenAI); err != nil {
		t.Fatalf("body bukan envelope OpenAI: %v", err)
	}
	if envOpenAI.Error.Code == nil || *envOpenAI.Error.Code != CodeMethodNotAllowed {
		t.Errorf("error.code = %v, mau method_not_allowed", envOpenAI.Error.Code)
	}
}

func TestP44InternalErrorForPathMengikutiDialek(t *testing.T) {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
	InternalErrorForPath(rec, req)
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, mau 500", rec.Code)
	}
	env := uraiAnthropicUji(t, rec)
	if env.Error.Type != ErrTypeAPI {
		t.Errorf("error.type = %q, mau api_error", env.Error.Type)
	}
	if env.Error.Message != msgInternalError {
		t.Errorf("error.message = %q, mau pesan generik 500", env.Error.Message)
	}

	rec2 := httptest.NewRecorder()
	req2 := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	InternalErrorForPath(rec2, req2)
	var envOpenAI ErrorResponse
	if err := json.Unmarshal(rec2.Body.Bytes(), &envOpenAI); err != nil {
		t.Fatalf("body bukan envelope OpenAI: %v", err)
	}
	if envOpenAI.Error.Code == nil || *envOpenAI.Error.Code != CodeInternalError {
		t.Errorf("error.code = %v, mau internal_error", envOpenAI.Error.Code)
	}
}

func TestP44PayloadTooLargeForPathMengikutiDialek(t *testing.T) {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/messages/count_tokens", nil)
	PayloadTooLargeForPath(rec, req, 1024)
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status = %d, mau 413", rec.Code)
	}
	env := uraiAnthropicUji(t, rec)
	if env.Error.Type != "request_too_large" {
		t.Errorf("error.type = %q, mau request_too_large", env.Error.Type)
	}

	rec2 := httptest.NewRecorder()
	req2 := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	PayloadTooLargeForPath(rec2, req2, 1024)
	var envOpenAI ErrorResponse
	if err := json.Unmarshal(rec2.Body.Bytes(), &envOpenAI); err != nil {
		t.Fatalf("body bukan envelope OpenAI: %v", err)
	}
	if envOpenAI.Error.Code == nil || *envOpenAI.Error.Code != CodePayloadTooLarge {
		t.Errorf("error.code = %v, mau payload_too_large", envOpenAI.Error.Code)
	}
}

func TestP44MaxBytesMenjawabDialekAnthropic(t *testing.T) {
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	h := MaxBytes(8)(next)

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/messages", strings.NewReader("{}"))
	req.ContentLength = 100
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status = %d, mau 413", rec.Code)
	}
	env := uraiAnthropicUji(t, rec)
	if env.Error.Type != "request_too_large" {
		t.Errorf("error.type = %q, mau request_too_large", env.Error.Type)
	}

	rec2 := httptest.NewRecorder()
	req2 := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", strings.NewReader("{}"))
	req2.ContentLength = 100
	h.ServeHTTP(rec2, req2)
	var envOpenAI ErrorResponse
	if err := json.Unmarshal(rec2.Body.Bytes(), &envOpenAI); err != nil {
		t.Fatalf("body bukan envelope OpenAI: %v", err)
	}
	if envOpenAI.Error.Code == nil || *envOpenAI.Error.Code != CodePayloadTooLarge {
		t.Errorf("error.code = %v, mau payload_too_large", envOpenAI.Error.Code)
	}
}

func TestP44RecoverMenjawabDialekAnthropic(t *testing.T) {
	panik := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		panic("ledakan uji p44")
	})
	h := Recover(nil)(panik)

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/v1/messages", nil)
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, mau 500", rec.Code)
	}
	env := uraiAnthropicUji(t, rec)
	if env.Error.Type != ErrTypeAPI {
		t.Errorf("error.type = %q, mau api_error", env.Error.Type)
	}
	if strings.Contains(env.Error.Message, "ledakan uji") {
		t.Errorf("pesan panic bocor ke klien: %q", env.Error.Message)
	}
}

func TestP44MaxBytesMengecualikanRestoreBackup(t *testing.T) {
	// F17: jalur restore backup menegakkan batas 50 MiB-nya sendiri
	// di handler; gerbang global tidak boleh menembak lebih dulu,
	// karena kontrak 50 MB yang diiklankan dashboard menjadi janji
	// palsu pada instalasi bawaan (batas global 10 MiB).
	lewat := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	h := MaxBytes(8)(lewat)

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/admin/system/backup/restore", strings.NewReader("{}"))
	req.ContentLength = 100
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Errorf("restore: status = %d, mau 200 (diteruskan ke handler pemilik batas)", rec.Code)
	}

	// Jalur lain tetap digerbang seperti biasa.
	rec2 := httptest.NewRecorder()
	req2 := httptest.NewRequest(http.MethodPost, "/api/admin/system/backup/export", strings.NewReader("{}"))
	req2.ContentLength = 100
	h.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("jalur lain: status = %d, mau 413", rec2.Code)
	}
}

func TestP44PesanAnthropicTerpotongSepertiOpenAI(t *testing.T) {
	panjang := strings.Repeat("é", 900) // multibyte: pemotongan wajib di batas rune
	rec := httptest.NewRecorder()
	WriteAnthropicError(rec, http.StatusBadRequest, ErrTypeInvalidRequest, panjang)
	env := uraiAnthropicUji(t, rec)
	if !utf8.ValidString(env.Error.Message) {
		t.Fatalf("pesan terpotong bukan UTF-8 sah")
	}
	if !strings.HasSuffix(env.Error.Message, "...") {
		t.Errorf("pesan panjang tidak ditandai potongan: ekor %q", env.Error.Message[len(env.Error.Message)-10:])
	}
	if len(env.Error.Message) > maxErrorMessageLen+3 {
		t.Errorf("panjang pesan terpotong = %d byte, mau <= %d", len(env.Error.Message), maxErrorMessageLen+3)
	}
}
