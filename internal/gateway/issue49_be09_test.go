package gateway

// issue49_be09_test.go — pengunci BE-09 (issue #49): penolakan di
// permukaan Anthropic (/v1/messages) wajib tercatat dengan error_code
// yang sama seperti permukaan OpenAI. Envelope kawat Anthropic memang
// tidak membawa kode mesin (terkunci B-799), jadi kodenya disimpan di
// jejak oleh penulis penolakan dan dipakai finalizer selesai().

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/usage"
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

// sinkJejakBE09 menangkap event finalizer untuk assertions.
type sinkJejakBE09 struct{ ev []usage.Event }

func (s *sinkJejakBE09) Record(_ context.Context, ev usage.Event) { s.ev = append(s.ev, ev) }

// TestBE09FinalizerMemakaiKodePenolakan mengunci ujung-ke-ujung
// BE-09 (temuan Neon ronde 1 PR #51 butir 6): finalizer selesai()
// mengisi ErrorCode, ErrorType, dan Notes event dari kodePenolakan
// yang disimpan penulis penolakan Anthropic, padahal envelope yang
// tertulis ke klien tidak membawa kode sama sekali.
func TestBE09FinalizerMemakaiKodePenolakan(t *testing.T) {
	sink := &sinkJejakBE09{}
	j := &jejak{
		sink:     sink,
		logger:   loggerSenyap(),
		w:        &pencatatRespons{ResponseWriter: httptest.NewRecorder()},
		mulai:    time.Now(),
		method:   http.MethodPost,
		endpoint: "/v1/messages",
	}
	tulisPenolakanAnthropic(j.w, j, &Rejection{
		Status: http.StatusTooManyRequests, Type: httpx.ErrTypeRateLimit,
		Code: CodeRateLimited, Message: "melewati batas laju",
	})
	j.selesai(context.Background())
	if len(sink.ev) != 1 {
		t.Fatalf("event finalizer = %d, mau 1", len(sink.ev))
	}
	ev := sink.ev[0]
	if ev.ErrorCode != CodeRateLimited {
		t.Errorf("ErrorCode finalizer = %q, mau %q (dari kodePenolakan jejak)", ev.ErrorCode, CodeRateLimited)
	}
	if ev.ErrorType == "" {
		t.Error("ErrorType finalizer kosong, mau kategori dari kode penolakan")
	}
	if len(ev.Notes) == 0 {
		t.Error("Notes finalizer kosong, mau memuat catatan berkode penolakan")
	}
	if ev.StatusCode != http.StatusTooManyRequests {
		t.Errorf("StatusCode finalizer = %d, mau 429", ev.StatusCode)
	}
}

// TestBE09GagalSiapkanSSEAnthropicMenyimpanKode mengunci temuan Neon
// ronde 3 PR #51 butir 1: gagalSiapkanSSE pada rute /v1/messages wajib
// menyimpan kode internal_error di jejak sebelum menulis envelope —
// tanpa ini finalizer mencatat ErrorCode kosong dan ErrorType "gateway".
func TestBE09GagalSiapkanSSEAnthropicMenyimpanKode(t *testing.T) {
	sink := &sinkJejakBE09{}
	rec := httptest.NewRecorder()
	j := &jejak{
		sink:     sink,
		logger:   loggerSenyap(),
		w:        &pencatatRespons{ResponseWriter: rec},
		mulai:    time.Now(),
		method:   http.MethodPost,
		endpoint: "/v1/messages",
	}
	h := &Handlers{logger: loggerSenyap()}
	req := httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
	h.gagalSiapkanSSE(j.w, req, j, errors.New("prepare SSE gagal"))
	if j.kodePenolakan != httpx.CodeInternalError {
		t.Errorf("kodePenolakan = %q, mau %q", j.kodePenolakan, httpx.CodeInternalError)
	}
	// Kawat tetap envelope Anthropic tanpa kode (kontrak B-799 utuh).
	var env httpx.AnthropicErrorEnvelope
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
		t.Fatalf("body bukan envelope anthropic: %v", err)
	}
	if env.Error.Code != "" {
		t.Errorf("envelope membawa kode %q, mau kosong (kontrak dialek)", env.Error.Code)
	}
	// Finalizer memakai kode yang disimpan: ErrorCode terisi, ErrorType
	// kategori internal — bukan "gateway".
	j.selesai(context.Background())
	if len(sink.ev) != 1 {
		t.Fatalf("event finalizer = %d, mau 1", len(sink.ev))
	}
	ev := sink.ev[0]
	if ev.ErrorCode != httpx.CodeInternalError {
		t.Errorf("ErrorCode finalizer = %q, mau %q", ev.ErrorCode, httpx.CodeInternalError)
	}
	if ev.ErrorType != "internal" {
		t.Errorf("ErrorType finalizer = %q, mau \"internal\"", ev.ErrorType)
	}
}
