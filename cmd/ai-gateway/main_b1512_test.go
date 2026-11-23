package main

import (
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/config"
)

// TestB1512MetricsHanyaGetDanHead adalah pengunci B-1512:
// /metrics dulu didaftarkan dengan Handle (semua metode), jadi
// POST/PUT /metrics ikut dilayani 200 berisi metrik padahal yang
// terdokumentasi hanya GET. Kini hanya GET dan HEAD yang
// dilayani; metode lain menjawab 405 envelope standar dari
// MethodNotAllowedHandler router akar, lengkap dengan Allow.
func TestB1512MetricsHanyaGetDanHead(t *testing.T) {
	r := newTestRouter(t, testConfig(config.EnvDevelopment))

	if rec := do(t, r, http.MethodGet, "/metrics"); rec.Code != http.StatusOK {
		t.Errorf("GET /metrics = %d, mau 200", rec.Code)
	}
	if rec := do(t, r, http.MethodHead, "/metrics"); rec.Code != http.StatusOK {
		t.Errorf("HEAD /metrics = %d, mau 200", rec.Code)
	}
	for _, metode := range []string{http.MethodPost, http.MethodPut, http.MethodDelete, http.MethodPatch} {
		rec := do(t, r, metode, "/metrics")
		if rec.Code != http.StatusMethodNotAllowed {
			t.Errorf("%s /metrics = %d, mau 405", metode, rec.Code)
			continue
		}
		if allow := rec.Header().Get("Allow"); !strings.Contains(allow, "GET") {
			t.Errorf("%s /metrics: header Allow = %q, mau menyebut GET", metode, allow)
		}
		if !strings.Contains(rec.Body.String(), "method_not_allowed") {
			t.Errorf("%s /metrics: body bukan envelope method_not_allowed: %q", metode, rec.Body.String())
		}
	}
}
