package admin

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// TestB1510TenggatAdminMenulisEnvelope adalah pengunci B-1510
// (bagian tenggat): tenggat admin yang lewat dulu menjawab 504
// polos kosong dari middleware.Timeout chi — tanpa envelope
// galat, tanpa request_id, tanpa kode yang bisa dibaca klien.
// Kini tenggat yang sama menulis envelope standar httpx
// (tipe api_error, code request_timeout) dengan semantik status
// yang persis sama: 504 hanya bila handler belum menulis apa
// pun; jawaban handler yang sudah tertulis tidak pernah ditimpa.
func TestB1510TenggatAdminMenulisEnvelope(t *testing.T) {
	t.Run("handler patuh tenggat tanpa menulis menerima envelope 504", func(t *testing.T) {
		lambat := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			<-r.Context().Done() // patuh tenggat, lalu menyerah tanpa menulis
		})
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/admin/system/jobs", nil)
		batasWaktuAdmin(30*time.Millisecond)(lambat).ServeHTTP(rec, req)

		if rec.Code != http.StatusGatewayTimeout {
			t.Fatalf("status = %d, mau 504", rec.Code)
		}
		if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "application/json") {
			t.Errorf("Content-Type = %q, mau application/json (envelope)", ct)
		}
		var env struct {
			Error struct {
				Code string `json:"code"`
				Type string `json:"type"`
			} `json:"error"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
			t.Fatalf("body bukan envelope JSON: %v (body %q)", err, rec.Body.String())
		}
		if env.Error.Code != "request_timeout" {
			t.Errorf("error.code = %q, mau request_timeout", env.Error.Code)
		}
		if env.Error.Type != "api_error" {
			t.Errorf("error.type = %q, mau api_error", env.Error.Type)
		}
	})

	t.Run("handler cepat tidak disentuh tenggat", func(t *testing.T) {
		cepat := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("ok"))
		})
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/admin/system/jobs", nil)
		batasWaktuAdmin(30*time.Millisecond)(cepat).ServeHTTP(rec, req)
		if rec.Code != http.StatusOK || rec.Body.String() != "ok" {
			t.Errorf("jawaban handler cepat berubah: %d %q", rec.Code, rec.Body.String())
		}
	})

	t.Run("handler yang sudah menulis lalu melewati tenggat mempertahankan jawabannya", func(t *testing.T) {
		menulisLaluLambat := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("sebagian"))
			time.Sleep(90 * time.Millisecond) // abaikan tenggat sesudah menulis
		})
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/admin/system/jobs", nil)
		batasWaktuAdmin(30*time.Millisecond)(menulisLaluLambat).ServeHTTP(rec, req)
		if rec.Code != http.StatusOK || rec.Body.String() != "sebagian" {
			t.Errorf("jawaban tertulis ditimpa tenggat: %d %q, mau 200 %q", rec.Code, rec.Body.String(), "sebagian")
		}
	})

	t.Run("ekspor backup tetap dikecualikan dari tenggat", func(t *testing.T) {
		lambat := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			time.Sleep(90 * time.Millisecond)
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("ekspor"))
		})
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/admin/system/backup/export", nil)
		batasWaktuAdmin(30*time.Millisecond)(lambat).ServeHTTP(rec, req)
		if rec.Code != http.StatusOK || rec.Body.String() != "ekspor" {
			t.Errorf("jalur ekspor kena tenggat: %d %q", rec.Code, rec.Body.String())
		}
	})
}
