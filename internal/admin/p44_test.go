package admin

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/NexGen-X/Route-X/internal/cliconfig"
	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
	"github.com/NexGen-X/Route-X/internal/httpx"
)

// Pengunci Putaran Bersih #44 — permukaan admin:
//   - configureCLI memilah galat Configure: ValidationError → 400
//     configure_failed berpesan asli; galat lain → 500 generik tanpa
//     teks mentah (C-K3);
//   - tool_id kosong berkode spesifik missing_tool_id, bukan
//     missing_field generik (C-K6);
//   - resetCircuitBreaker provider_id kosong berkode
//     missing_provider_id, bukan invalid_request generik (C-K6);
//   - CaddyTLSCheck mencatat galat DB ke log walau jawabannya tetap
//     403 fail-closed (C-K10).

// querierGagal adalah repo.Querier yang selalu gagal — mensimulasikan
// DB mati untuk jalur-jalur yang membaca settings.
type querierGagal struct{ err error }

func (q querierGagal) Exec(context.Context, string, ...any) (pgconn.CommandTag, error) {
	return pgconn.CommandTag{}, q.err
}
func (q querierGagal) Query(context.Context, string, ...any) (pgx.Rows, error) {
	return nil, q.err
}
func (q querierGagal) QueryRow(context.Context, string, ...any) pgx.Row {
	return barisGagal{err: q.err}
}

type barisGagal struct{ err error }

func (b barisGagal) Scan(...any) error { return b.err }

func manajerCLIGagalPut() *cliconfig.Manager {
	setelan := identity.NewSettings(querierGagal{err: errors.New("db mati uji p44")})
	return cliconfig.NewManager(setelan, nil, slog.New(slog.DiscardHandler))
}

func TestP44ConfigureCLIKlasifikasiGalat(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	h := &Handlers{
		cliManager: manajerCLIGagalPut(),
		logger:     slog.New(slog.DiscardHandler),
	}
	panggil := func(body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodPost, "/api/admin/cli/configure", strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		h.configureCLI(rec, r)
		return rec
	}

	// Masukan salah → 400 configure_failed, pesan validasi dipertahankan.
	rec := panggil(`{"tool_id":"claude","mode":"ngawur"}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("mode tak valid: status = %d, mau 400 (body: %s)", rec.Code, rec.Body.String())
	}
	var env httpx.ErrorResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
		t.Fatalf("body bukan envelope: %v", err)
	}
	if env.Error.Code == nil || *env.Error.Code != "configure_failed" {
		t.Errorf("error.code = %v, mau configure_failed", env.Error.Code)
	}
	if !strings.Contains(env.Error.Message, "tidak valid") {
		t.Errorf("pesan validasi hilang dari jawaban 400: %q", env.Error.Message)
	}

	// Kegagalan sisi server (Put settings mati) → 500 generik; teks
	// mentah galat internal tidak boleh terpantul.
	rec2 := panggil(`{"tool_id":"claude","mode":"model_only","target":"model-p44","api_key":"GANTI_kunci-p44"}`)
	if rec2.Code != http.StatusInternalServerError {
		t.Fatalf("Put gagal: status = %d, mau 500 (body: %s)", rec2.Code, rec2.Body.String())
	}
	var env2 httpx.ErrorResponse
	if err := json.Unmarshal(rec2.Body.Bytes(), &env2); err != nil {
		t.Fatalf("body bukan envelope: %v", err)
	}
	if env2.Error.Code == nil || *env2.Error.Code != "internal_error" {
		t.Errorf("error.code = %v, mau internal_error", env2.Error.Code)
	}
	if strings.Contains(rec2.Body.String(), "db mati uji p44") {
		t.Errorf("teks galat internal bocor ke klien: %s", rec2.Body.String())
	}
}

func TestP44ConfigureCLIToolIDKosongKodeSpesifik(t *testing.T) {
	h := &Handlers{
		cliManager: manajerCLIGagalPut(),
		logger:     slog.New(slog.DiscardHandler),
	}
	r := httptest.NewRequest(http.MethodPost, "/api/admin/cli/configure", strings.NewReader(`{}`))
	r.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.configureCLI(rec, r)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, mau 400", rec.Code)
	}
	var env httpx.ErrorResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
		t.Fatalf("body bukan envelope: %v", err)
	}
	if env.Error.Code == nil || *env.Error.Code != "missing_tool_id" {
		t.Errorf("error.code = %v, mau missing_tool_id (spesifik per field, bukan missing_field generik)", env.Error.Code)
	}
}

func TestP44ResetCircuitBreakerProviderIDKosong(t *testing.T) {
	h := &Handlers{logger: slog.New(slog.DiscardHandler)}
	r := httptest.NewRequest(http.MethodPost, "/api/admin/gateway/circuit-breaker/reset", strings.NewReader(`{}`))
	r.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.resetCircuitBreaker(rec, r)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, mau 400", rec.Code)
	}
	var env httpx.ErrorResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
		t.Fatalf("body bukan envelope: %v", err)
	}
	if env.Error.Code == nil || *env.Error.Code != "missing_provider_id" {
		t.Errorf("error.code = %v, mau missing_provider_id", env.Error.Code)
	}
}

func TestP44CaddyTLSCheckGalatDBTerlog(t *testing.T) {
	var buf bytes.Buffer
	h := &Handlers{
		settingsRepo: identity.NewSettings(querierGagal{err: errors.New("db mati uji p44")}),
		logger:       slog.New(slog.NewTextHandler(&buf, nil)),
	}
	req := httptest.NewRequest(http.MethodGet, "/api/internal/tls-check?domain=contoh-p44.com", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	rec := httptest.NewRecorder()
	h.CaddyTLSCheck(rec, req)

	// Perilaku fail-closed TIDAK berubah: tetap 403 generik.
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, mau 403 fail-closed", rec.Code)
	}
	// Tetapi sebab infrastrukturnya kini tercatat — sebelumnya galat
	// DB tertelan senyap dan 403-nya tampak seperti penolakan domain.
	if !strings.Contains(buf.String(), "db mati uji p44") {
		t.Errorf("galat DB tidak tercatat di log; log: %q", buf.String())
	}
}
