package httpx

// Spek pengunci Batch #36 Unit 4 (B-1350, B-1351, B-1352, B-1353):
//
//   - B-1350: MetricsRecorder tidak mencatat apa pun untuk permintaan yang
//     panic — pencatatan berjalan sesudah handler kembali, dan panic tidak
//     pernah kembali. Permintaan yang paling ingin dilihat operator (yang
//     meledak) justru buta total di metrik.
//   - B-1351: 405 dari MethodNotAllowedHandler tidak memasang header Allow
//     yang diwajibkan RFC 9110 §15.5.6 — handler kustom yang dipasang lewat
//     r.MethodNotAllowed tidak menerima daftar metode dari chi.
//   - B-1352: truncateMessage memotong pesan galat per byte; pesan berbahasa
//     non-ASCII terpotong di tengah rune dan menghasilkan UTF-8 rusak di
//     envelope JSON yang dijanjikan selalu sah.
//   - B-1353: /v1 dan /api TELANJANG (tanpa garis miring penutup) tidak
//     dikenali sebagai path API oleh SPAHandler, sehingga terjawab
//     index.html 200 — permukaan API yang menjawab HTML meracuni pesan
//     galat klien dan health check berbasis path.

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/observability"
)

// B-1350: panic di handler tetap tercatat sebagai satu permintaan 500.
func TestMetricsRecorderMencatatPanicSebagai500(t *testing.T) {
	m := observability.NewMetrics()
	rantai := Recover(nil)(MetricsRecorder(m)(http.HandlerFunc(
		func(http.ResponseWriter, *http.Request) { panic("ledakan uji") })))

	rec := httptest.NewRecorder()
	rantai.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/meledak", nil))
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, mau 500 dari Recover", rec.Code)
	}
	mfs, err := m.Registry().Gather()
	if err != nil {
		t.Fatalf("Gather: %v", err)
	}
	ditemukan := false
	for _, mf := range mfs {
		if mf.GetName() != "routex_http_requests_total" {
			continue
		}
		for _, met := range mf.GetMetric() {
			for _, l := range met.GetLabel() {
				if l.GetName() == "status" && l.GetValue() == "500" && met.GetCounter().GetValue() == 1 {
					ditemukan = true
				}
			}
		}
	}
	if !ditemukan {
		t.Fatal("metrik tidak mencatat permintaan panic sebagai status 500 (B-1350)")
	}
}

// B-1351: 405 memasang Allow yang menyebut metode yang sah untuk rute itu.
func TestMethodNotAllowedMemasangAllow(t *testing.T) {
	r := chi.NewRouter()
	r.MethodNotAllowed(MethodNotAllowedHandler)
	r.Get("/hal", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })

	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/hal", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("status = %d, mau 405", rec.Code)
	}
	if allow := rec.Header().Get("Allow"); !strings.Contains(allow, http.MethodGet) {
		t.Errorf("header Allow = %q, mau menyebut GET (B-1351)", allow)
	}
}

// B-1352: pemotongan pesan tidak boleh merusak UTF-8.
func TestTruncateMessageSadarRune(t *testing.T) {
	keluar := truncateMessage(strings.Repeat("€", 200))
	if !utf8.ValidString(keluar) {
		t.Errorf("hasil potong bukan UTF-8 sah: %q... (B-1352)", keluar[:24])
	}
	if !strings.HasSuffix(keluar, "...") {
		t.Errorf("hasil potong tidak diakhiri penanda elipsis: %q", keluar[len(keluar)-8:])
	}
	if n := utf8.RuneCountInString(keluar); n > maxErrorMessageLen+3 {
		t.Errorf("hasil potong %d rune, mau <= %d", n, maxErrorMessageLen+3)
	}
}

// B-1353: path API telanjang terjawab 404 JSON, bukan index.html.
func TestSPAMenolakPathAPITelanjang(t *testing.T) {
	h := SPAHandler(webDist(), SPAOptions{})
	for _, target := range []string{"/v1", "/api"} {
		rec := getStatic(t, h, target)
		if rec.Code != http.StatusNotFound {
			t.Errorf("GET %s = %d, mau 404 (B-1353)", target, rec.Code)
		}
		if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "application/json") {
			t.Errorf("GET %s Content-Type = %q, mau JSON (B-1353)", target, ct)
		}
	}
}
