package google

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// B-1546: adapter Google menyelaraskan ke kontrak providers/errors.go —
// pesan bebas upstream TIDAK lagi disimpan di providers.Error.Message
// (ia berakhir di log operator, requests.error_message, dan respons
// klien). Yang menetap hanya klasifikasi + pesan generik per kind +
// kode mesin tersanitasi; teks upstream tetap dibaca lokal untuk sinyal
// klasifikasi (API key tidak sah, RetryInfo, dsb.).

const penandaMentahB1546 = "PENANDA-MENTAH-B1546"

func assertTanpaTeksMentahB1546(t *testing.T, e *providers.Error) {
	t.Helper()
	if e == nil {
		t.Fatal("mau *providers.Error")
	}
	for _, permukaan := range []string{e.Message, e.Error()} {
		if strings.Contains(permukaan, penandaMentahB1546) || strings.Contains(permukaan, "ISI-PROMPT-RAHASIA") {
			t.Errorf("teks upstream mentah bocor ke permukaan yang menetap: %q", permukaan)
		}
	}
}

func TestB1546PesanUpstreamTidakDisimpanJalurStatus(t *testing.T) {
	body := `{"error":{"code":429,"message":"` + penandaMentahB1546 +
		`: quota exceeded untuk prompt 'ISI-PROMPT-RAHASIA pengguna'","status":"RESOURCE_EXHAUSTED","details":[{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"7s"}]}}`
	p, _ := newServer(t, jsonHandler(http.StatusTooManyRequests, body))
	_, err := p.ChatCompletion(context.Background(), simpleRequest())
	e := providers.AsError(err)
	assertTanpaTeksMentahB1546(t, e)
	if e.Kind != providers.ErrKindRateLimit {
		t.Errorf("Kind = %q, mau rate_limit", e.Kind)
	}
	if e.RetryAfter != 7*time.Second {
		t.Errorf("RetryAfter = %v, mau 7s dari RetryInfo body (B-266 tetap bekerja)", e.RetryAfter)
	}
	if e.Message != "permintaan dibatasi laju oleh provider (status 429) (kode upstream: RESOURCE_EXHAUSTED)" {
		t.Errorf("Message = %q, mau pesan generik per kind kontrak + suffix enum", e.Message)
	}
	// B-1549: ReadErrorBody kini menyerahkan kode numerik Google pada
	// enum status, jadi jalur HTTP menyimpan kode yang sama dengan
	// jalur body di bawah (RESOURCE_EXHAUSTED) — paritas yang dulu
	// dicatat sebagai selisih kini tercapai.
	if e.UpstreamCode != "RESOURCE_EXHAUSTED" {
		t.Errorf("UpstreamCode = %q, mau RESOURCE_EXHAUSTED (B-1549)", e.UpstreamCode)
	}
}

func TestB1546PesanUpstreamTidakDisimpanJalurBody(t *testing.T) {
	body := `{"error":{"code":429,"message":"` + penandaMentahB1546 +
		`: kuota habis untuk 'ISI-PROMPT-RAHASIA'","status":"RESOURCE_EXHAUSTED","details":[{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"7s"}]}}`
	p, _ := newServer(t, jsonHandler(http.StatusOK, body))
	_, err := p.ChatCompletion(context.Background(), simpleRequest())
	e := providers.AsError(err)
	assertTanpaTeksMentahB1546(t, e)
	if e.Kind != providers.ErrKindRateLimit {
		t.Errorf("Kind = %q, mau rate_limit", e.Kind)
	}
	if e.UpstreamCode != "RESOURCE_EXHAUSTED" {
		t.Errorf("UpstreamCode = %q, mau RESOURCE_EXHAUSTED", e.UpstreamCode)
	}
	if e.Message != "upstream melaporkan galat pada respons berstatus 429 (kode upstream: RESOURCE_EXHAUSTED)" {
		t.Errorf("Message = %q, mau bentuk kontrak jalur body", e.Message)
	}
	if e.RetryAfter != 7*time.Second {
		t.Errorf("RetryAfter = %v, mau 7s dari RetryInfo (B-266 tetap bekerja)", e.RetryAfter)
	}
}

func TestB1546PesanUpstreamTidakDisimpanJalurAliran(t *testing.T) {
	p, _ := newServer(t, sseHandler(
		`data: {"error":{"code":403,"message":"`+penandaMentahB1546+`: key ditolak untuk 'ISI-PROMPT-RAHASIA'","status":"PERMISSION_DENIED"}}`+"\n\n",
	))
	st, err := p.ChatCompletionStream(context.Background(), simpleRequest())
	if err != nil {
		t.Fatalf("ChatCompletionStream: %v", err)
	}
	defer st.Close()
	_, err = st.Recv()
	e := providers.AsError(err)
	assertTanpaTeksMentahB1546(t, e)
	if e.Kind != providers.ErrKindPermission {
		t.Errorf("Kind = %q, mau permission", e.Kind)
	}
	if e.Message != "upstream melaporkan galat pada respons berstatus 403 (kode upstream: PERMISSION_DENIED)" {
		t.Errorf("Message = %q, mau bentuk kontrak jalur body", e.Message)
	}
}

// blockReason adalah token enum pihak ketiga yang disisipkan ke pesan
// buatan gateway; nilainya yang kotor tidak boleh memecah baris log.
func TestB1546BlockReasonKotorDisanitasi(t *testing.T) {
	p, _ := newServer(t, jsonHandler(http.StatusOK, textResponse))
	u := &generateResponse{PromptFeedback: &promptFeedback{BlockReason: "SAFETY\nBARIS-KEDUA-PALSU"}}
	err := p.checkBlocked(u)
	if err == nil {
		t.Fatal("checkBlocked harus mengembalikan error untuk prompt terblokir")
	}
	if strings.ContainsAny(err.Error(), "\r\n") {
		t.Errorf("karakter kontrol dari blockReason lolos ke pesan: %q", err.Error())
	}
	e := providers.AsError(err)
	if e == nil || e.Kind != providers.ErrKindContentFilter {
		t.Errorf("error = %v, mau content_filter", err)
	}
}
