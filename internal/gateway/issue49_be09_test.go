package gateway

// issue49_be09_test.go — pengunci BE-09 (issue #49): penolakan di
// permukaan Anthropic (/v1/messages) wajib tercatat dengan error_code
// yang sama seperti permukaan OpenAI. Envelope kawat Anthropic memang
// tidak membawa kode mesin (terkunci B-799), jadi kodenya disimpan di
// jejak oleh penulis penolakan dan dipakai finalizer selesai().

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/NexGen-X/Route-X/internal/httpx"
)

// TestBE09KodePenolakanAnthropicTersimpanDiJejak membuktikan kedua
// penulis penolakan Anthropic menyimpan kode mesin di jejak.
func TestBE09KodePenolakanAnthropicTersimpanDiJejak(t *testing.T) {
	// Jalur 1: tulisPenolakanAnthropic dari satu Rejection.
	j := &jejak{}
	rec := httptest.NewRecorder()
	tulisPenolakanAnthropic(rec, j, &Rejection{
		Status: http.StatusTooManyRequests, Type: httpx.ErrTypeRateLimit,
		Code: CodeRateLimited, Message: "melewati batas laju",
	})
	if j.kodePenolakan != CodeRateLimited {
		t.Errorf("kodePenolakan = %q, mau %q", j.kodePenolakan, CodeRateLimited)
	}
	// Kawat tetap envelope Anthropic tanpa kode (kontrak B-799 utuh).
	var env httpx.AnthropicErrorEnvelope
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
		t.Fatalf("body bukan envelope anthropic: %v", err)
	}
	if env.Error.Code != "" {
		t.Errorf("envelope membawa kode %q, mau kosong (kontrak dialek)", env.Error.Code)
	}

	// Jalur 2: teruskanSebagaiErrorAnthropic dari tubuh OpenAI
	// tertangkap yang berkode.
	tangkap := penangkapBaru()
	tangkap.WriteHeader(http.StatusPaymentRequired)
	_, _ = tangkap.Write([]byte(`{"error":{"type":"billing_error","code":"budget_exceeded","message":"anggaran habis"}}`))
	j2 := &jejak{}
	rec2 := httptest.NewRecorder()
	teruskanSebagaiErrorAnthropic(rec2, j2, tangkap)
	if j2.kodePenolakan != "budget_exceeded" {
		t.Errorf("kodePenolakan teruskan = %q, mau budget_exceeded", j2.kodePenolakan)
	}
}
