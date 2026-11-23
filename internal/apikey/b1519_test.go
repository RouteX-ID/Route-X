package apikey

// Spek pengunci B-1519: penolakan 401/429 paket ini mengikuti dialek RUTE.
// Rute Anthropic (/messages, /v1/messages, dan count_tokens-nya) menerima
// envelope Anthropic {"type":"error","error":{"type":...,"message":...}};
// rute OpenAI menerima envelope OpenAI yang sama persis seperti sebelumnya.
// Bentuk envelope berubah mengikuti rute, tetapi status, pesan, dan tipe
// semantik tetap seragam lintas alasan kegagalan (anti-orakel): yang diuji
// di sini adalah body byte-per-byte untuk alasan yang berbeda.

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/keys"
	"github.com/NexGen-X/Route-X/internal/httpx"
)

// envelopeAnthropicUji adalah bentuk kawat Anthropic yang diharapkan.
type envelopeAnthropicUji struct {
	Type  string `json:"type"`
	Error struct {
		Type    string `json:"type"`
		Message string `json:"message"`
	} `json:"error"`
}

func uraikanAnthropic(t *testing.T, body []byte) envelopeAnthropicUji {
	t.Helper()
	// Pemeriksaan bentuk mentah dulu: envelope OpenAI juga memuat
	// error.type/error.message yang sama, jadi mengurai ke struct saja
	// tidak membedakan kedua dialek. Yang membedakan adalah field
	// teratas "type":"error" dan ketiadaan field OpenAI (code/request_id).
	var mentah map[string]json.RawMessage
	if err := json.Unmarshal(body, &mentah); err != nil {
		t.Fatalf("body bukan JSON: %v (%s)", err, body)
	}
	if string(mentah["type"]) != `"error"` {
		t.Fatalf("body bukan envelope Anthropic (type teratas = %s): %s", mentah["type"], body)
	}
	var galatMentah map[string]json.RawMessage
	if err := json.Unmarshal(mentah["error"], &galatMentah); err != nil {
		t.Fatalf("field error bukan objek: %v (%s)", err, body)
	}
	if _, ada := galatMentah["request_id"]; ada {
		t.Fatalf("body membawa request_id khas envelope OpenAI: %s", body)
	}
	var env envelopeAnthropicUji
	if err := json.Unmarshal(body, &env); err != nil {
		t.Fatalf("body bukan JSON: %v (%s)", err, body)
	}
	return env
}

// serveDitolak menjalankan satu request berautentikasi gagal pada path yang
// diberikan dan mengembalikan perekamnya.
func serveDitolak(t *testing.T, reason, path string) *httptest.ResponseRecorder {
	t.Helper()
	fake := newFakeRepo(testKey())
	fake.reason = reason
	a := NewAuthenticator(fake, nil, discardLogger())

	r := httptest.NewRequest("POST", path, nil)
	r.Header.Set("Authorization", "Bearer "+testRawKey)
	next := http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		t.Error("handler dijalankan padahal autentikasi gagal")
	})
	return serve(a, next, r)
}

func TestB1519Authenticator401EnvelopeAnthropic(t *testing.T) {
	for _, path := range []string{
		"/v1/messages", "/messages", "/v1/v1/messages",
		"/v1/messages/count_tokens", "/messages/count_tokens",
	} {
		t.Run(path, func(t *testing.T) {
			rec := serveDitolak(t, keys.ReasonNotFound, path)
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("status = %d, mau 401 (body: %s)", rec.Code, rec.Body.String())
			}
			env := uraikanAnthropic(t, rec.Body.Bytes())
			if env.Type != "error" {
				t.Errorf("type teratas = %q, mau %q", env.Type, "error")
			}
			if env.Error.Type != "authentication_error" {
				t.Errorf("error.type = %q, mau authentication_error", env.Error.Type)
			}
			if env.Error.Message != MessageInvalidKey {
				t.Errorf("error.message = %q, mau %q", env.Error.Message, MessageInvalidKey)
			}
		})
	}
}

func TestB1519Authenticator401EnvelopeOpenAITetap(t *testing.T) {
	for _, path := range []string{
		"/v1/chat/completions", "/chat/completions",
		"/v1/responses", "/v1/embeddings",
		"/v1/models", "/models",
	} {
		t.Run(path, func(t *testing.T) {
			rec := serveDitolak(t, keys.ReasonNotFound, path)
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("status = %d, mau 401 (body: %s)", rec.Code, rec.Body.String())
			}
			var env httpx.ErrorResponse
			if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
				t.Fatalf("body bukan JSON: %v (%s)", err, rec.Body.String())
			}
			if env.Error.Type != httpx.ErrTypeAuthentication {
				t.Errorf("error.type = %q, mau %q", env.Error.Type, httpx.ErrTypeAuthentication)
			}
			if env.Error.Code == nil || *env.Error.Code != httpx.CodeInvalidAPIKey {
				t.Errorf("error.code = %v, mau %q", env.Error.Code, httpx.CodeInvalidAPIKey)
			}
			if env.Error.Message != MessageInvalidKey {
				t.Errorf("error.message = %q, mau %q", env.Error.Message, MessageInvalidKey)
			}
		})
	}
}

// Anti-orakel di dialek Anthropic: alasan kegagalan yang berbeda — kunci tak
// dikenal, kunci nonaktif, kredensial hilang — menghasilkan body IDENTIK.
func TestB1519AntiOrakel401AnthropicIdentik(t *testing.T) {
	jalur := map[string]*httptest.ResponseRecorder{
		"not_found": serveDitolak(t, keys.ReasonNotFound, "/v1/messages"),
		"disabled":  serveDitolak(t, keys.ReasonDisabled, "/v1/messages"),
		"expired":   serveDitolak(t, keys.ReasonExpired, "/v1/messages"),
	}
	// Kredensial hilang: repo tidak pernah dipanggil, alasannya
	// missing_credential dari tahap pengambilan kredensial.
	fake := newFakeRepo(testKey())
	a := NewAuthenticator(fake, nil, discardLogger())
	r := httptest.NewRequest("POST", "/v1/messages", nil)
	jalur["tanpa_kredensial"] = serve(a, okHandler(nil), r)

	var acuan []byte
	var namaAcuan string
	for nama, rec := range jalur {
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("%s: status = %d, mau 401", nama, rec.Code)
		}
		// Bentuknya pun harus envelope Anthropic, bukan sekadar seragam.
		envA := uraikanAnthropic(t, rec.Body.Bytes())
		if envA.Error.Type != "authentication_error" || envA.Error.Message != MessageInvalidKey {
			t.Errorf("%s: error = %+v, mau authentication_error/%q", nama, envA.Error, MessageInvalidKey)
		}
		if acuan == nil {
			acuan, namaAcuan = bytes.Clone(rec.Body.Bytes()), nama
			continue
		}
		if !bytes.Equal(acuan, rec.Body.Bytes()) {
			t.Errorf("body %s berbeda dari %s:\n %q\n %q", nama, namaAcuan, rec.Body.Bytes(), acuan)
		}
	}
}

// --- Limiter -----------------------------------------------------------------

func TestB1519Limiter429EnvelopeAnthropic(t *testing.T) {
	env := newLimiterEnv(t)
	rps := 2
	key := testKey()
	key.RateLimitRPS = &rps

	handler := httpx.RealIP(nil)(env.limiter.Limit()(okHandler(nil)))
	request := func() *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/v1/messages", nil)
		r = r.WithContext(WithPrincipal(r.Context(), &Principal{Key: key}))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, r)
		return rec
	}
	if rec := request(); rec.Code != http.StatusOK {
		t.Fatalf("request pertama: status = %d, mau 200", rec.Code)
	}
	if rec := request(); rec.Code != http.StatusOK {
		t.Fatalf("request kedua: status = %d, mau 200", rec.Code)
	}

	rec := request()
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, mau 429 (body: %s)", rec.Code, rec.Body.String())
	}
	envA := uraikanAnthropic(t, rec.Body.Bytes())
	if envA.Type != "error" {
		t.Errorf("type teratas = %q, mau error", envA.Type)
	}
	if envA.Error.Type != "rate_limit_error" {
		t.Errorf("error.type = %q, mau rate_limit_error", envA.Error.Type)
	}
	if envA.Error.Message != MessageRateLimited {
		t.Errorf("error.message = %q, mau %q", envA.Error.Message, MessageRateLimited)
	}
	// Header yang bermakna wajib dipertahankan di dialek Anthropic.
	if got := rec.Header().Get("Retry-After"); got != "1" {
		t.Errorf("Retry-After = %q, mau 1", got)
	}
	if got := rec.Header().Get(HeaderRateLimitRemaining); got != "0" {
		t.Errorf("%s = %q, mau 0", HeaderRateLimitRemaining, got)
	}
	if got := rec.Header().Get(HeaderRateLimitLimit); got != "2" {
		t.Errorf("%s = %q, mau 2", HeaderRateLimitLimit, got)
	}
}

func TestB1519Limiter429EnvelopeOpenAITetap(t *testing.T) {
	env := newLimiterEnv(t)
	rps := 2
	key := testKey()
	key.RateLimitRPS = &rps

	handler := httpx.RealIP(nil)(env.limiter.Limit()(okHandler(nil)))
	request := func() *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/v1/chat/completions", nil)
		r = r.WithContext(WithPrincipal(r.Context(), &Principal{Key: key}))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, r)
		return rec
	}
	request()
	request()

	rec := request()
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, mau 429 (body: %s)", rec.Code, rec.Body.String())
	}
	var envO httpx.ErrorResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &envO); err != nil {
		t.Fatalf("body bukan JSON: %v", err)
	}
	if envO.Error.Type != httpx.ErrTypeRateLimit {
		t.Errorf("error.type = %q, mau %q", envO.Error.Type, httpx.ErrTypeRateLimit)
	}
	if envO.Error.Code == nil || *envO.Error.Code != httpx.CodeRateLimitExceeded {
		t.Errorf("error.code = %v, mau %q", envO.Error.Code, httpx.CodeRateLimitExceeded)
	}
	if envO.Error.Message != MessageRateLimited {
		t.Errorf("error.message = %q, mau %q", envO.Error.Message, MessageRateLimited)
	}
	if got := rec.Header().Get("Retry-After"); got != "1" {
		t.Errorf("Retry-After = %q, mau 1", got)
	}
}

// Limiter tanpa principal di rute Anthropic juga menjawab envelope Anthropic.
func TestB1519Limiter401TanpaPrincipalAnthropic(t *testing.T) {
	env := newLimiterEnv(t)

	rec := httptest.NewRecorder()
	next := http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		t.Error("handler dijalankan tanpa principal")
	})
	env.limiter.Limit()(next).ServeHTTP(rec, httptest.NewRequest("POST", "/v1/messages", nil))

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, mau 401 (body: %s)", rec.Code, rec.Body.String())
	}
	envA := uraikanAnthropic(t, rec.Body.Bytes())
	if envA.Error.Type != "authentication_error" {
		t.Errorf("error.type = %q, mau authentication_error", envA.Error.Type)
	}
	if envA.Error.Message != MessageInvalidKey {
		t.Errorf("error.message = %q, mau %q", envA.Error.Message, MessageInvalidKey)
	}
}
