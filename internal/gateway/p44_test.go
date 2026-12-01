package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// Pengunci Putaran Bersih #44 — permukaan gateway:
//   - kode httpUntuk untuk galat upstream milik klien mengikuti kode
//     kanonis httpx, bukan menyalin nilai type-nya (A-K2);
//   - pesan 429 untuk batas laju LOKAL gateway tidak mengklaim
//     "seluruh provider" (D-K7);
//   - type Anthropic untuk kegagalan upstream diturunkan dari status
//     akhir + kode — satu pemeta untuk seluruh permukaan — sehingga
//     502 tidak lagi berpasangan authentication_error/billing_error
//     yang menyalahkan klien (D-K1), dan envelope-nya membawa kode
//     mesin seperti permukaan OpenAI (D-K4);
//   - 499 di permukaan Anthropic tanpa body, sama seperti OpenAI
//     (B-K7/D-K6);
//   - rute tak dikenal menjawab envelope dialek, bukan teks polos chi
//     (A-K1/B-K8);
//   - penolakan tier fallback memakai pemetaan type yang sama dengan
//     tahap persiapan (B-K5).

type envelopeAnthropicP44 struct {
	Type  string `json:"type"`
	Error struct {
		Type    string `json:"type"`
		Message string `json:"message"`
		Code    string `json:"code"`
	} `json:"error"`
}

func TestP44HttpUntukKodeDanPesanKanonis(t *testing.T) {
	// A-K2: code untuk ErrKindInvalidRequest adalah kode kanonis
	// "invalid_request" — nilai yang sama dengan semua produsen 400
	// lokal — bukan salinan type-nya.
	_, _, code, _ := httpUntuk(&providers.Error{Kind: providers.ErrKindInvalidRequest, StatusCode: 400})
	if code != "invalid_request" {
		t.Errorf("code InvalidRequest = %q, mau %q", code, "invalid_request")
	}

	// D-K7: batas laju lokal (keputusan gateway sendiri) tidak boleh
	// diklaim sebagai pembatasan oleh seluruh provider.
	_, _, _, pesanLokal := httpUntuk(&providers.Error{
		Kind: providers.ErrKindRateLimit, Local: true, RetryAfter: 1,
	})
	if strings.Contains(pesanLokal, "seluruh provider") {
		t.Errorf("pesan 429 lokal mengklaim seluruh provider: %q", pesanLokal)
	}
	if !strings.Contains(pesanLokal, "gateway") {
		t.Errorf("pesan 429 lokal tidak menyebut gateway sebagai pembatas: %q", pesanLokal)
	}
	// Batas laju upstream sungguhan mempertahankan pesan lamanya.
	_, _, _, pesanUpstream := httpUntuk(&providers.Error{
		Kind: providers.ErrKindRateLimit, StatusCode: 429,
	})
	if !strings.Contains(pesanUpstream, "seluruh provider") {
		t.Errorf("pesan 429 upstream berubah tak terduga: %q", pesanUpstream)
	}
}

func TestP44TipeAnthropicUpstreamSelarasStatus(t *testing.T) {
	kasus := []struct {
		kind providers.ErrorKind
		mau  string
	}{
		{providers.ErrKindAuth, "api_error"},       // 502: bukan soal kredensial klien
		{providers.ErrKindPermission, "api_error"}, // 502
		{providers.ErrKindQuota, "api_error"},      // 502: bukan tagihan klien
		{providers.ErrKindRateLimit, "rate_limit_error"},
		{providers.ErrKindOverloaded, "overloaded_error"},
		{providers.ErrKindModelNotFound, "not_found_error"},
		{providers.ErrKindInvalidRequest, "invalid_request_error"},
		{providers.ErrKindContentFilter, "invalid_request_error"},
		{providers.ErrKindTimeout, "api_error"},
		{providers.ErrKindServer, "api_error"},
		{providers.ErrKindNetwork, "api_error"},
	}
	for _, tc := range kasus {
		if got := tipeErrorAnthropicUntukUpstream(&providers.Error{Kind: tc.kind}); got != tc.mau {
			t.Errorf("kind %s: type = %q, mau %q", tc.kind, got, tc.mau)
		}
	}
}

func TestP44AnthropicUpstreamMembawaKodeMesin(t *testing.T) {
	kasus := []struct {
		nama string
		kind providers.ErrorKind
		code string
	}{
		{"auth", providers.ErrKindAuth, "upstream_auth_failed"},
		{"kuota", providers.ErrKindQuota, "upstream_quota_exhausted"},
		{"timeout", providers.ErrKindTimeout, "upstream_timeout"},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			gagal := &providers.Error{Kind: tc.kind, Provider: "utama", Message: "kegagalan uji " + tc.nama}
			prov := &providerTiruan{
				nama: "utama", kind: providers.KindAnthropic,
				chat: func(_ context.Context, _ *providers.ChatRequest) (*providers.ChatResponse, error) {
					return nil, gagal
				},
			}
			s := susun(t, prov, nil)
			body := `{"model":"claude-sonnet-4-5","max_tokens":64,"messages":[{"role":"user","content":"halo"}]}`
			w := s.panggil(t, http.MethodPost, "/v1/messages", body, nil)
			var env envelopeAnthropicP44
			if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
				t.Fatalf("body bukan envelope Anthropic: %v (%s)", err, w.Body.String())
			}
			if env.Error.Type != "api_error" {
				t.Errorf("error.type = %q, mau api_error untuk status %d", env.Error.Type, w.Code)
			}
			if env.Error.Code != tc.code {
				t.Errorf("error.code = %q, mau %q — kode mesin httpUntuk wajib ikut di permukaan Anthropic", env.Error.Code, tc.code)
			}
		})
	}
}

func TestP44Anthropic499TanpaBody(t *testing.T) {
	gagal := &providers.Error{Kind: providers.ErrKindCanceled, Provider: "utama", Message: "klien pergi"}
	prov := &providerTiruan{
		nama: "utama", kind: providers.KindAnthropic,
		chat: func(_ context.Context, _ *providers.ChatRequest) (*providers.ChatResponse, error) {
			return nil, gagal
		},
	}
	s := susun(t, prov, nil)
	body := `{"model":"claude-sonnet-4-5","max_tokens":64,"messages":[{"role":"user","content":"halo"}]}`
	w := s.panggil(t, http.MethodPost, "/v1/messages", body, nil)
	if w.Code != statusClientClosed {
		t.Fatalf("status = %d, mau 499", w.Code)
	}
	if w.Body.Len() != 0 {
		t.Errorf("499 membawa body %q; klien sudah pergi — samakan dengan permukaan OpenAI (header saja)", w.Body.String())
	}
}

func TestP44RuteTakDikenalBerEnvelopeDialek(t *testing.T) {
	s := susun(t, &providerTiruan{nama: "utama", kind: providers.KindOpenAI}, nil)

	// Rute asing di permukaan OpenAI: envelope OpenAI, bukan teks polos chi.
	w := s.panggil(t, http.MethodGet, "/ngawur", "", nil)
	if w.Code != http.StatusNotFound {
		t.Fatalf("status = %d, mau 404", w.Code)
	}
	var envOpenAI struct {
		Error struct {
			Code *string `json:"code"`
		} `json:"error"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &envOpenAI); err != nil {
		t.Fatalf("404 rute asing bukan envelope OpenAI: %v (body: %s)", err, w.Body.String())
	}
	if envOpenAI.Error.Code == nil || *envOpenAI.Error.Code != "not_found" {
		t.Errorf("error.code = %v, mau not_found", envOpenAI.Error.Code)
	}

	// Sub-path Anthropic yang tidak terdaftar (mis. batches): envelope
	// Anthropic not_found_error, karena IsAnthropicPath mengklaimnya
	// sebagai dialek Anthropic.
	w2 := s.panggil(t, http.MethodGet, "/messages/batches", "", nil)
	if w2.Code != http.StatusNotFound {
		t.Fatalf("status = %d, mau 404", w2.Code)
	}
	var envAn envelopeAnthropicP44
	if err := json.Unmarshal(w2.Body.Bytes(), &envAn); err != nil {
		t.Fatalf("404 sub-path Anthropic bukan envelope Anthropic: %v (body: %s)", err, w2.Body.String())
	}
	if envAn.Type != "error" || envAn.Error.Type != "not_found_error" {
		t.Errorf("type = %q/%q, mau error/not_found_error", envAn.Type, envAn.Error.Type)
	}
}

func TestP44TulisPenolakanAnthropicMemetakanType(t *testing.T) {
	// B-K5: penolakan yang sama harus ber-type sama di fase persiapan
	// (lewat penangkap + tipeErrorAnthropic) dan di tier fallback
	// (lewat tulisPenolakanAnthropic).
	kasus := []struct {
		nama string
		rj   *Rejection
		mau  string
	}{
		{"anggaran 402", &Rejection{Status: http.StatusPaymentRequired, Type: "api_error", Code: "budget_exceeded", Message: "anggaran habis"}, "billing_error"},
		{"ukuran 413", &Rejection{Status: http.StatusRequestEntityTooLarge, Type: "invalid_request_error", Code: "payload_too_large", Message: "terlalu besar"}, "request_too_large"},
		{"laju 429", &Rejection{Status: http.StatusTooManyRequests, Type: "rate_limit_error", Code: "rate_limit_exceeded", Message: "terlalu cepat"}, "rate_limit_error"},
		{"konten 400", &Rejection{Status: http.StatusBadRequest, Type: "invalid_request_error", Code: "content_filter", Message: "ditolak"}, "invalid_request_error"},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			rec := httptest.NewRecorder()
			tulisPenolakanAnthropic(rec, nil, tc.rj)
			var env envelopeAnthropicP44
			if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
				t.Fatalf("body bukan envelope Anthropic: %v", err)
			}
			if env.Error.Type != tc.mau {
				t.Errorf("error.type = %q, mau %q (selaras pemetaan persiapan)", env.Error.Type, tc.mau)
			}
		})
	}
}

func TestP44GagalSiapkanSSEPraHeaderBerDialek(t *testing.T) {
	s := susun(t, &providerTiruan{nama: "utama", kind: providers.KindAnthropic}, nil)
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
	// Galat biasa (bukan ErrHeaderSSETerkirim) = header belum terkirim,
	// envelope masih sah — dan wajib berdialek Anthropic di rute ini.
	s.h.gagalSiapkanSSE(rec, req, nil, errors.New("tenggat tidak bisa dilepas"))
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, mau 500", rec.Code)
	}
	var env envelopeAnthropicP44
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
		t.Fatalf("500 pra-header SSE bukan envelope Anthropic: %v (body: %s)", err, rec.Body.String())
	}
	if env.Type != "error" || env.Error.Type != "api_error" {
		t.Errorf("envelope = %q/%q, mau error/api_error khas Anthropic (body: %s)", env.Type, env.Error.Type, rec.Body.String())
	}
}
