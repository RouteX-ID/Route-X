package gateway

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/NexGen-X/Route-X/internal/httpx"
)

// --- B-1507: tipe galat 415 permukaan Anthropic adalah kelas klien --------
//
// Di permukaan Anthropic (/v1/messages), galat 415 disebabkan klien
// sepenuhnya: Content-Type bukan application/json atau Content-Encoding
// selain gzip/identity, keduanya ditolak pra-semantik oleh pembaca body
// bersama /v1 (bacaBody, http.go) sebelum isi body ditafsirkan. Sebelum
// B-1507 mapper tipeErrorAnthropic tidak punya cabang 415 sehingga yang
// terbit adalah tipe bawaan kelas server "api_error". Keputusan B-1507:
// 415 di permukaan Anthropic terbit "invalid_request_error", mengikuti
// konvensi Anthropic untuk galat yang disebabkan klien — dan persis tipe
// yang sudah diterbitkan permukaan OpenAI untuk penolakan bacaBody yang
// sama (httpx.ErrTypeInvalidRequest).

// TestB1507Mapper415InvalidRequestError mengunci cabang mapper-nya
// langsung: status 415 (dengan kode mesin penolakannya) memetakan ke
// invalid_request_error, bukan lagi api_error bawaan.
func TestB1507Mapper415InvalidRequestError(t *testing.T) {
	if got := tipeErrorAnthropic(http.StatusUnsupportedMediaType, "unsupported_media_type"); got != httpx.ErrTypeInvalidRequest {
		t.Errorf("tipeErrorAnthropic(415, unsupported_media_type) = %q, mau %q", got, httpx.ErrTypeInvalidRequest)
	}
	if got := tipeErrorAnthropic(http.StatusUnsupportedMediaType, ""); got != httpx.ErrTypeInvalidRequest {
		t.Errorf("tipeErrorAnthropic(415, \"\") = %q, mau %q", got, httpx.ErrTypeInvalidRequest)
	}
}

// TestB1507PermukaanAnthropic415InvalidRequestError mengunci rantai
// emisi ujung-ke-ujung: kedua sebab 415 dari bacaBody, sesudah ditangkap
// penangkapRespons dan ditulis ulang teruskanSebagaiErrorAnthropic,
// terbit sebagai envelope Anthropic bertipe invalid_request_error.
func TestB1507PermukaanAnthropic415InvalidRequestError(t *testing.T) {
	kasus := []struct {
		nama   string
		header map[string]string
	}{
		{"Content-Type bukan JSON", map[string]string{"Content-Type": "text/plain"}},
		{"Content-Encoding tak didukung", map[string]string{"Content-Type": "application/json", "Content-Encoding": "br"}},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			s := susun(t, providerSukses(), nil)
			w := panggilDenganHeader(t, s, "/v1/messages", bodyAnthropicMinimal, tc.header, nil)
			if w.Code != http.StatusUnsupportedMediaType {
				t.Fatalf("status = %d, mau 415 (body: %s)", w.Code, w.Body.String())
			}
			var env httpx.AnthropicErrorEnvelope
			if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
				t.Fatalf("body bukan envelope Anthropic: %v (body: %s)", err, w.Body.String())
			}
			if env.Type != "error" || env.Error.Type != httpx.ErrTypeInvalidRequest {
				t.Errorf("envelope = %s, mau type=error error.type=%q", w.Body.String(), httpx.ErrTypeInvalidRequest)
			}
		})
	}
}

// TestB1507PermukaanOpenAI415TetapInvalidRequestError adalah kontrol
// permukaan OpenAI: penolakan bacaBody yang sama di /chat/completions
// sudah — dan tetap — bertipe invalid_request_error dalam envelope
// OpenAI, dengan kode unsupported_media_type. Perubahan B-1507 tidak
// menyentuh permukaan ini.
func TestB1507PermukaanOpenAI415TetapInvalidRequestError(t *testing.T) {
	s := susun(t, providerSukses(), nil)
	w := panggilDenganHeader(t, s, "/chat/completions", bodyChatMinimal,
		map[string]string{"Content-Type": "text/plain"}, nil)
	if w.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("status = %d, mau 415 (body: %s)", w.Code, w.Body.String())
	}
	d := galat(t, w)
	if d.Type != httpx.ErrTypeInvalidRequest {
		t.Errorf("tipe OpenAI 415 = %q, mau %q", d.Type, httpx.ErrTypeInvalidRequest)
	}
	if got := kodeGalat(d); got != "unsupported_media_type" {
		t.Errorf("code = %q, mau unsupported_media_type", got)
	}
}

// TestB1507MapperStatusLainTidakBerubah mengunci bahwa perubahan ini
// bedah, bukan sapuan: pemetaan status Anthropic lain di
// tipeErrorAnthropic persis seperti sebelum B-1507.
func TestB1507MapperStatusLainTidakBerubah(t *testing.T) {
	kasus := []struct {
		status int
		kode   string
		mau    string
	}{
		{http.StatusBadRequest, "", "invalid_request_error"},
		{http.StatusRequestEntityTooLarge, "", "request_too_large"},
		{http.StatusUnauthorized, "", "authentication_error"},
		{http.StatusPaymentRequired, "", "billing_error"},
		{http.StatusForbidden, "", "permission_error"},
		{http.StatusNotFound, "", "not_found_error"},
		{http.StatusTooManyRequests, "", "rate_limit_error"},
		{http.StatusServiceUnavailable, "upstream_overloaded", "overloaded_error"},
		{http.StatusServiceUnavailable, "", "api_error"},
		{http.StatusBadGateway, "", "api_error"},
		{http.StatusInternalServerError, "", "api_error"},
		{http.StatusGatewayTimeout, "", "api_error"},
	}
	for _, tc := range kasus {
		if got := tipeErrorAnthropic(tc.status, tc.kode); got != tc.mau {
			t.Errorf("tipeErrorAnthropic(%d, %q) = %q, mau %q", tc.status, tc.kode, got, tc.mau)
		}
	}
}
