package httpx

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"
)

// Penulis envelope error Anthropic bersama (B-1519).
//
// Bentuk kawat permukaan Anthropic berbeda dari envelope OpenAI di
// respond.go: {"type":"error","error":{"type":...,"message":...}}.
// Penulisnya tinggal di sini — bukan di gateway — karena penolakan yang
// harus memakainya datang dari dua arah: gateway (yang tahu dialeknya
// dari handler) dan middleware apikey (Authenticator global dan Limiter,
// yang hanya tahu path permintaan). apikey tidak boleh mengimpor
// gateway (gatewaylah yang mengimpor apikey), jadi httpx — yang sudah
// diimpor keduanya dan sudah memiliki penulis envelope OpenAI — adalah
// satu-satunya rumah bersama yang tidak menciptakan siklus impor.
// gateway.writeAnthropicError menumpang penulis ini supaya bentuk
// envelope Anthropic hanya punya satu salinan di seluruh server.

// AnthropicErrorBody adalah isi field "error" pada envelope Anthropic.
type AnthropicErrorBody struct {
	Type    string `json:"type"`
	Message string `json:"message"`
	// Code adalah kode mesin milik gateway (bukan bagian dari spec
	// Anthropic, yang hanya mengenal type + message). Ia hanya diisi untuk
	// penolakan yang pemanggilnya perlu bedakan secara programatik;
	// klien Anthropic biasa aman mengabaikannya.
	Code string `json:"code,omitempty"`
}

// AnthropicErrorEnvelope adalah envelope error Anthropic lengkap:
//
//	{"type":"error","error":{"type":"...","message":"..."}}
type AnthropicErrorEnvelope struct {
	Type  string             `json:"type"`
	Error AnthropicErrorBody `json:"error"`
}

// WriteAnthropicError menulis error ber-envelope Anthropic dengan status
// yang diberikan. errType memakai kosakata Anthropic (mis.
// "authentication_error", "rate_limit_error"); message harus aman
// dilihat pelanggan, sama seperti kontrak WriteError.
func WriteAnthropicError(w http.ResponseWriter, status int, errType string, message string) {
	tulisEnvelopeAnthropic(w, status, AnthropicErrorBody{Type: errType, Message: message})
}

// WriteAnthropicErrorBerkode adalah WriteAnthropicError yang juga membawa
// kode mesin gateway, untuk penolakan yang dibedakan pemanggil secara
// programatik (mis. dokumen PDF tanpa kandidat Anthropic).
func WriteAnthropicErrorBerkode(w http.ResponseWriter, status int, errType, code, message string) {
	tulisEnvelopeAnthropic(w, status, AnthropicErrorBody{Type: errType, Code: code, Message: message})
}

func tulisEnvelopeAnthropic(w http.ResponseWriter, status int, body AnthropicErrorBody) {
	// Pesan dipotong dengan aturan yang sama seperti envelope OpenAI
	// (truncateMessage di respond.go): pesan decode Anthropic
	// memantulkan nilai klien lewat %q, jadi tanpa pemotongan satu
	// nilai sepanjang body bisa terpantul utuh sebagai pesan error
	// (Putaran #44, B-K9).
	body.Message = truncateMessage(body.Message)
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("anthropic-version", "2023-06-01")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(AnthropicErrorEnvelope{Type: "error", Error: body})
}

// IsAnthropicPath melaporkan apakah path permintaan adalah rute dialek
// Anthropic: permukaan Messages (/messages dan /v1/messages) beserta
// pendamping count_tokens-nya, termasuk sub-path di bawah messages.
// Kedua bentuk — dengan dan tanpa awalan /v1 — dikenal karena router
// mendaftarkan keduanya; alias prefiks ganda /v1/v1/messages (rute
// /v1/messages di dalam subrouter yang dimount pada /v1) ikut dikenal
// karena ia sungguh dilayani. Rute lain TIDAK pernah cocok: awalan
// wajib diakhiri "/" atau sama persis, jadi /messagesXYZ, /v1/models,
// dan seluruh permukaan admin/dashboard tetap dialek OpenAI (bawaan).
//
// Inilah satu-satunya penentu dialek berbasis path; middleware yang
// dipasang global (di depan router dialek campuran) memakainya
// per-permintaan karena pada titik itu handler tujuan belum terpilih.
func IsAnthropicPath(path string) bool {
	switch path {
	case "/messages", "/v1/messages", "/v1/v1/messages",
		"/messages/count_tokens", "/v1/messages/count_tokens",
		"/v1/v1/messages/count_tokens":
		return true
	}
	return strings.HasPrefix(path, "/messages/") ||
		strings.HasPrefix(path, "/v1/messages/") ||
		strings.HasPrefix(path, "/v1/v1/messages/")
}

// UnauthorizedForPath membalas 401 dengan envelope yang mengikuti dialek
// rute permintaan: Anthropic untuk rute Anthropic, OpenAI untuk sisanya.
// Status, pesan, dan tipe semantiknya identik di kedua dialek — yang
// berubah hanya bentuk kawatnya — jadi keseragaman anti-orakel di dalam
// satu dialek tidak terganggu (B-1519).
func UnauthorizedForPath(w http.ResponseWriter, r *http.Request, message string) {
	if r != nil && IsAnthropicPath(r.URL.Path) {
		WriteAnthropicError(w, http.StatusUnauthorized, ErrTypeAuthentication,
			orDefault(message, msgUnauthorized))
		return
	}
	Unauthorized(w, r, message)
}

// InternalErrorForPath adalah pasangan 500 dari UnauthorizedForPath:
// envelope mengikuti dialek rute, pesan generiknya identik di kedua
// dialek. Dipakai titik-titik kegagalan infrastruktur di lapisan
// bersama yang sebelumnya tidak sadar dialek — Recover, Authenticator
// apikey, penyiapan SSE — supaya rute Anthropic tidak lagi menerima
// envelope OpenAI untuk kegagalan yang bukan kesalahan handler-nya
// (Putaran #44, B-K2/B-K4).
func InternalErrorForPath(w http.ResponseWriter, r *http.Request) {
	if r != nil && IsAnthropicPath(r.URL.Path) {
		WriteAnthropicError(w, http.StatusInternalServerError, ErrTypeAPI,
			msgInternalError)
		return
	}
	InternalError(w, r)
}

// PayloadTooLargeForPath adalah pasangan 413 dari pasangan-pasangan di
// atas: di rute Anthropic type-nya request_too_large (kosakata
// Anthropic untuk 413, sama seperti pemetaan bacaBody di gateway),
// pesannya sama persis dengan PayloadTooLarge.
func PayloadTooLargeForPath(w http.ResponseWriter, r *http.Request, limit int64) {
	if r != nil && IsAnthropicPath(r.URL.Path) {
		WriteAnthropicError(w, http.StatusRequestEntityTooLarge, "request_too_large",
			fmt.Sprintf("ukuran body request melebihi batas %d byte", limit))
		return
	}
	PayloadTooLarge(w, r, limit)
}

// TooManyRequestsForPath adalah pasangan 429 dari UnauthorizedForPath:
// envelope mengikuti dialek rute, dan header Retry-After dipasang dengan
// aturan yang sama di kedua dialek.
func TooManyRequestsForPath(w http.ResponseWriter, r *http.Request, message string, retryAfter time.Duration) {
	if r != nil && IsAnthropicPath(r.URL.Path) {
		setRetryAfter(w, retryAfter)
		WriteAnthropicError(w, http.StatusTooManyRequests, ErrTypeRateLimit,
			orDefault(message, msgTooManyRequests))
		return
	}
	TooManyRequests(w, r, message, retryAfter)
}
