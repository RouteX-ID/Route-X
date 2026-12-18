package admin

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/database/seed"
)

// D13: endpoint simulasi keputusan routing — masukan terbatas dan
// tervalidasi, tanpa inferensi, tanpa mutasi. Uji ini mengunci
// penolakan masukan dan keadaan dependensi tidak terpasang; jalur
// suksesnya ditopang uji mesin di internal/router (handler hanya
// meresolusi model, mengambil kandidat query yang sama dengan jalur
// permintaan, lalu meneruskan ke Engine.Simulate).

func panggilSimulasi(t *testing.T, h *Handlers, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/gateway/routing-rules/simulate", strings.NewReader(body))
	rec := httptest.NewRecorder()
	h.simulateRouting(rec, req)
	return rec
}

func TestSimulasiRoutingValidasiMasukan(t *testing.T) {
	h := &Handlers{logger: slog.New(slog.DiscardHandler)}
	kasus := []struct {
		nama string
		body string
		mau  int
	}{
		{"model kosong", `{}`, http.StatusBadRequest},
		{"model hanya spasi", `{"model_id":"  "}`, http.StatusBadRequest},
		{"kapabilitas asing", `{"model_id":"m","capabilities":["audio"]}`, http.StatusBadRequest},
		{"embeddings bukan permukaan chat", `{"model_id":"m","capabilities":["embeddings"]}`, http.StatusBadRequest},
		{"token negatif", `{"model_id":"m","input_tokens":-1}`, http.StatusBadRequest},
		{"token kelewat besar", `{"model_id":"m","output_tokens":99999999}`, http.StatusBadRequest},
		{"field asing", `{"model_id":"m","api_key":"GANTI_RAHASIA_UJI"}`, http.StatusBadRequest},
		{"bukan json", `{`, http.StatusBadRequest},
		// Masukan sah tetapi dependensi (engine/repo) tidak terpasang:
		// 503 tidak_tersedia, bukan 400 dan bukan hasil karangan.
		{"sah tanpa dependensi", `{"model_id":"m","capabilities":["vision","tools"],"streaming":true,"input_tokens":100,"output_tokens":50}`, http.StatusServiceUnavailable},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			rec := panggilSimulasi(t, h, k.body)
			if rec.Code != k.mau {
				t.Errorf("status = %d, mau %d; body=%s", rec.Code, k.mau, rec.Body.String())
			}
		})
	}
}

// Rute statis /simulate tidak tertelan {id}, dan auth-nya sama
// dengan endpoint baca routing lain: cukup PermRoutingRead (bukan
// izin tulis), tanpa izin itu 403, tanpa principal 401. Sesi+CSRF
// global admin dipasang Routes() di atas grup ini.
func TestSimulasiRoutingRuteDanIzin(t *testing.T) {
	h := &Handlers{logger: slog.New(slog.DiscardHandler)}
	r := chi.NewRouter()
	r.Route("/gateway", h.gatewayRoutes)

	panggil := func(izin []string) int {
		req := httptest.NewRequest(http.MethodPost, "/gateway/routing-rules/simulate",
			strings.NewReader(`{"model_id":"m"}`))
		if izin != nil {
			req = req.WithContext(auth.WithPrincipal(req.Context(),
				&auth.Principal{Permissions: izin}))
		}
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		return rec.Code
	}

	// Handler tercapai (503 dependensi tidak terpasang di uji ini)
	// hanya dengan izin baca.
	if kode := panggil([]string{seed.PermRoutingRead}); kode != http.StatusServiceUnavailable {
		t.Errorf("izin baca: status %d, mau 503 (handler tercapai)", kode)
	}
	if kode := panggil([]string{}); kode != http.StatusForbidden {
		t.Errorf("tanpa izin routing: status %d, mau 403", kode)
	}
	if kode := panggil(nil); kode != http.StatusUnauthorized {
		t.Errorf("tanpa principal: status %d, mau 401", kode)
	}
}
