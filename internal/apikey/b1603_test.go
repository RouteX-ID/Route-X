package apikey

// Spek pengunci B-1603: penolakan 403 gerbang cakupan (RequireScope /
// RequireAnyScope, penegak B-1558) wajib menjadi baris log request
// lewat RejectionSink yang sama dengan penolakan 401/429 (audit3
// V-GW-46). Sebelum perbaikan gerbang menolak tanpa mencatat apa pun:
// key warisan berscope mati lolos Authenticate, ditolak 403 di gerbang,
// dan penegakan cakupannya tidak terlihat di Permintaan, Dasbor,
// maupun Observabilitas — sementara penolakan 429 middleware dan 404
// model sama-sama tercatat.

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/keys"
	"github.com/NexGen-X/Route-X/internal/httpx"
)

// layaniGerbangB1603 menjalankan rantai RealIP → Authenticate → gerbang
// cakupan → handler untuk satu request, memakai harness serve() paket
// ini.
func layaniGerbangB1603(a *Authenticator, gerbang func(http.Handler) http.Handler, r *http.Request) *httptest.ResponseRecorder {
	return serve(a, gerbang(okHandler(nil)), r)
}

// periksaInfoB1603 menegaskan bentuk RejectionInfo penolakan cakupan:
// status 403, kategori "permission" (keluarga penolakan kewenangan pada
// peta tipeKesalahan gateway), kode envelope yang sama dengan yang
// diterima klien, dan key pemiliknya tercantum karena principal sudah
// terverifikasi — sejajar penolakan 429.
func periksaInfoB1603(t *testing.T, sink *sinkPalsu, key *keys.Key, cakupan, path string) {
	t.Helper()
	infos := sink.semua()
	if len(infos) != 1 {
		t.Fatalf("sink menerima %d penolakan, mau 1 (penolakan 403 gerbang cakupan wajib tercatat)", len(infos))
	}
	info := infos[0]
	if info.StatusCode != http.StatusForbidden {
		t.Errorf("StatusCode = %d, mau 403", info.StatusCode)
	}
	if info.ErrorType != "permission" || info.ErrorCode != httpx.CodeInsufficientPermission {
		t.Errorf("kategori/kode = %q/%q, mau permission/%q", info.ErrorType, info.ErrorCode, httpx.CodeInsufficientPermission)
	}
	if info.APIKeyID != key.ID || info.APIKeyName != key.Name {
		t.Errorf("key = %q/%q, mau %q/%q", info.APIKeyID, info.APIKeyName, key.ID, key.Name)
	}
	if !strings.Contains(info.ErrorMessage, cakupan) {
		t.Errorf("ErrorMessage %q tidak menyebut cakupan %q", info.ErrorMessage, cakupan)
	}
	if info.Request == nil || info.Request.URL.Path != path {
		t.Errorf("Request tidak terbawa dengan benar: %+v", info.Request)
	}
}

func TestB1603PenolakanScopeInferensiDicatat(t *testing.T) {
	key := testKey()
	// Cakupan mati warisan (usage:read dicabut dari permukaan pembuatan
	// oleh B-1593, baris lamanya tetap ada): key lolos Authenticate
	// tetapi tidak membawa cakupan yang dituntut rute inferensi.
	key.Scopes = []string{keys.ScopeUsageRead}
	sink := &sinkPalsu{}
	a := NewAuthenticator(newFakeRepo(key), nil, discardLogger(), WithRejectionSink(sink))

	rec := layaniGerbangB1603(a, RequireScope(keys.ScopeInference), bearerRequest())
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, mau 403", rec.Code)
	}
	periksaInfoB1603(t, sink, key, keys.ScopeInference, "/v1/chat/completions")
}

func TestB1603PenolakanScopeKatalogDicatat(t *testing.T) {
	key := testKey()
	key.Scopes = nil // key tanpa cakupan sama sekali
	sink := &sinkPalsu{}
	a := NewAuthenticator(newFakeRepo(key), nil, discardLogger(), WithRejectionSink(sink))

	r := httptest.NewRequest(http.MethodGet, "/v1/models", nil)
	r.Header.Set("Authorization", "Bearer "+testRawKey)
	rec := layaniGerbangB1603(a, RequireAnyScope(keys.ScopeModelsRead, keys.ScopeInference), r)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, mau 403", rec.Code)
	}
	periksaInfoB1603(t, sink, key, keys.ScopeModelsRead, "/v1/models")
}

func TestB1603PenolakanScopeDialekAnthropicDicatat(t *testing.T) {
	key := testKey()
	key.Scopes = []string{keys.ScopeUsageRead}
	sink := &sinkPalsu{}
	a := NewAuthenticator(newFakeRepo(key), nil, discardLogger(), WithRejectionSink(sink))

	// Jalur Anthropic menjawab dengan envelope permission_error; titik
	// pencatatannya satu, sesudah cabang dialek, jadi ikut tercatat.
	r := httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
	r.Header.Set("Authorization", "Bearer "+testRawKey)
	rec := layaniGerbangB1603(a, RequireScope(keys.ScopeInference), r)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, mau 403", rec.Code)
	}
	periksaInfoB1603(t, sink, key, keys.ScopeInference, "/v1/messages")
}

func TestB1603ScopeCukupTidakDicatat(t *testing.T) {
	key := testKey() // membawa inference + models:read
	sink := &sinkPalsu{}
	a := NewAuthenticator(newFakeRepo(key), nil, discardLogger(), WithRejectionSink(sink))

	rec := layaniGerbangB1603(a, RequireScope(keys.ScopeInference), bearerRequest())
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200", rec.Code)
	}
	if infos := sink.semua(); len(infos) != 0 {
		t.Fatalf("sink menerima %d penolakan, mau 0 untuk request yang lolos gerbang", len(infos))
	}
}

func TestB1603TanpaSinkPenolakanScopeTetapBerjalan(t *testing.T) {
	// Kompatibilitas: tanpa sink terpasang pada Authenticator, penolakan
	// cakupan berperilaku persis seperti sebelumnya (403, tanpa panik).
	key := testKey()
	key.Scopes = []string{keys.ScopeUsageRead}
	a := NewAuthenticator(newFakeRepo(key), nil, discardLogger())

	rec := layaniGerbangB1603(a, RequireScope(keys.ScopeInference), bearerRequest())
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, mau 403", rec.Code)
	}
}
