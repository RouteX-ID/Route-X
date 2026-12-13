package oauth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/security"
)

// fixtureKuotaNyata adalah bentuk respons retrieveUserQuotaSummary
// yang terbukti dari akun pemilik: tiga grup dan lima bucket yang
// dikenal (gemini-5h, gemini-weekly, 3p-5h, 3p-weekly,
// gemini-argon-wtu-weekly). Nilai fraksi/reset adalah contoh bentuk,
// bukan klaim angka akun siapa pun.
const fixtureKuotaNyata = `{
	"groups": [
		{
			"displayName": "Gemini Models",
			"buckets": [
				{"bucketId": "gemini-5h", "displayName": "Gemini 5h", "window": "5h", "remainingFraction": 0.8, "resetTime": "2026-11-10T15:00:00Z", "disabled": false},
				{"bucketId": "gemini-weekly", "displayName": "Gemini Weekly", "window": "weekly", "remainingFraction": 0.5, "resetTime": "2026-11-16T00:00:00Z", "disabled": false}
			]
		},
		{
			"displayName": "Claude and GPT models",
			"buckets": [
				{"bucketId": "3p-5h", "displayName": "Third Party 5h", "window": "5h", "remainingFraction": 0.9, "resetTime": "2026-11-10T15:30:00Z", "disabled": false},
				{"bucketId": "3p-weekly", "displayName": "Third Party Weekly", "window": "weekly", "remainingFraction": 0.7, "resetTime": "2026-11-16T00:00:00Z", "disabled": true}
			]
		},
		{
			"displayName": "Gemini 4 Argon",
			"buckets": [
				{"bucketId": "gemini-argon-wtu-weekly", "displayName": "Argon WTU Weekly", "window": "weekly", "remainingFraction": 0.6, "resetTime": "2026-11-16T00:00:00Z", "disabled": false}
			]
		}
	]
}`

func cariBucket(t *testing.T, s *KuotaSummary, grupNama, bucketID string) KuotaBucket {
	t.Helper()
	for _, g := range s.Grup {
		if g.Nama != grupNama {
			continue
		}
		for _, b := range g.Bucket {
			if b.BucketID == bucketID {
				return b
			}
		}
	}
	t.Fatalf("bucket %s pada grup %s tidak ditemukan dalam %+v", bucketID, grupNama, s)
	return KuotaBucket{}
}

// TestParseKuotaSummaryBentukNyata mengunci uraian bentuk terbukti:
// tiga grup dan lima bucket dikenal lolos apa adanya, termasuk bucket
// disabled yang TIDAK dibuang dan fraksinya tidak dipaksa 0 (berbeda
// dari normalisasi 9router yang menjadi referensi kontrak panggilan).
func TestParseKuotaSummaryBentukNyata(t *testing.T) {
	s, err := ParseKuotaSummary([]byte(fixtureKuotaNyata))
	if err != nil {
		t.Fatalf("ParseKuotaSummary: %v", err)
	}
	if len(s.Grup) != 3 {
		t.Fatalf("jumlah grup = %d, ingin 3", len(s.Grup))
	}
	namaGrup := []string{"Gemini Models", "Claude and GPT models", "Gemini 4 Argon"}
	for i, ingin := range namaGrup {
		if s.Grup[i].Nama != ingin {
			t.Errorf("grup[%d] = %q, ingin %q", i, s.Grup[i].Nama, ingin)
		}
	}

	b := cariBucket(t, s, "Gemini Models", "gemini-5h")
	if b.RemainingFraction == nil || *b.RemainingFraction != 0.8 {
		t.Errorf("fraksi gemini-5h = %v, ingin 0.8", b.RemainingFraction)
	}
	if b.Window != "5h" || b.ResetTime != "2026-11-10T15:00:00Z" || b.Disabled {
		t.Errorf("bucket gemini-5h = %+v, ingin window/reset apa adanya dan tidak disabled", b)
	}
	b = cariBucket(t, s, "Claude and GPT models", "3p-weekly")
	if !b.Disabled {
		t.Errorf("bucket 3p-weekly harus lolos sebagai disabled apa adanya: %+v", b)
	}
	if b.RemainingFraction == nil || *b.RemainingFraction != 0.7 {
		t.Errorf("fraksi bucket disabled = %v, ingin tetap 0.7 (tidak dipaksa 0)", b.RemainingFraction)
	}
	b = cariBucket(t, s, "Gemini 4 Argon", "gemini-argon-wtu-weekly")
	if b.RemainingFraction == nil || *b.RemainingFraction != 0.6 {
		t.Errorf("fraksi bucket argon = %v, ingin 0.6", b.RemainingFraction)
	}
}

// TestParseKuotaSummaryKejujuran mengunci aturan jujur parser: groups
// boleh bersarang di quotaSummary, fraksi absen menjadi nil (bukan
// karangan 0/1), fraksi 0 asli tetap 0 non-nil, grup asing lolos,
// resetTime aneh diteruskan apa adanya, JSON rusak error, dan body
// sah tanpa groups adalah hasil kosong tanpa error.
func TestParseKuotaSummaryKejujuran(t *testing.T) {
	t.Run("groups di quotaSummary", func(t *testing.T) {
		s, err := ParseKuotaSummary([]byte(`{"quotaSummary":{"groups":[{"displayName":"Grup Sarang","buckets":[{"bucketId":"b1","displayName":"B1","window":"weekly","remainingFraction":0.25,"resetTime":"2026-11-16T00:00:00Z"}]}]}}`))
		if err != nil {
			t.Fatalf("ParseKuotaSummary: %v", err)
		}
		b := cariBucket(t, s, "Grup Sarang", "b1")
		if b.RemainingFraction == nil || *b.RemainingFraction != 0.25 {
			t.Errorf("fraksi = %v, ingin 0.25", b.RemainingFraction)
		}
	})

	t.Run("fraksi absen menjadi nil", func(t *testing.T) {
		s, err := ParseKuotaSummary([]byte(`{"groups":[{"displayName":"G","buckets":[{"bucketId":"tanpa-fraksi","displayName":"TF","window":"5h","resetTime":"2026-11-10T15:00:00Z"}]}]}`))
		if err != nil {
			t.Fatalf("ParseKuotaSummary: %v", err)
		}
		b := cariBucket(t, s, "G", "tanpa-fraksi")
		if b.RemainingFraction != nil {
			t.Errorf("fraksi absen = %v, ingin nil (tidak diketahui)", *b.RemainingFraction)
		}
	})

	t.Run("fraksi bukan angka menjadi nil", func(t *testing.T) {
		s, err := ParseKuotaSummary([]byte(`{"groups":[{"displayName":"G","buckets":[{"bucketId":"fraksi-teks","remainingFraction":"banyak"}]}]}`))
		if err != nil {
			t.Fatalf("ParseKuotaSummary: %v", err)
		}
		b := cariBucket(t, s, "G", "fraksi-teks")
		if b.RemainingFraction != nil {
			t.Errorf("fraksi teks = %v, ingin nil", *b.RemainingFraction)
		}
	})

	t.Run("fraksi nol tetap nol non-nil", func(t *testing.T) {
		s, err := ParseKuotaSummary([]byte(`{"groups":[{"displayName":"G","buckets":[{"bucketId":"habis","remainingFraction":0}]}]}`))
		if err != nil {
			t.Fatalf("ParseKuotaSummary: %v", err)
		}
		b := cariBucket(t, s, "G", "habis")
		if b.RemainingFraction == nil {
			t.Fatal("fraksi 0 upstream harus non-nil")
		}
		if *b.RemainingFraction != 0 {
			t.Errorf("fraksi = %v, ingin 0", *b.RemainingFraction)
		}
	})

	t.Run("grup asing dan resetTime aneh lolos apa adanya", func(t *testing.T) {
		s, err := ParseKuotaSummary([]byte(`{"groups":[{"displayName":"Grup Masa Depan XYZ","buckets":[{"bucketId":"bucket-baru-2099","displayName":"Baru","window":"monthly","remainingFraction":1,"resetTime":"kapan-kapan saja"}]}]}`))
		if err != nil {
			t.Fatalf("ParseKuotaSummary: %v", err)
		}
		b := cariBucket(t, s, "Grup Masa Depan XYZ", "bucket-baru-2099")
		if b.ResetTime != "kapan-kapan saja" {
			t.Errorf("resetTime = %q, ingin diteruskan apa adanya", b.ResetTime)
		}
		if b.RemainingFraction == nil || *b.RemainingFraction != 1 {
			t.Errorf("fraksi = %v, ingin 1", b.RemainingFraction)
		}
	})

	t.Run("json rusak error", func(t *testing.T) {
		if _, err := ParseKuotaSummary([]byte(`{"groups":`)); err == nil {
			t.Error("JSON rusak harus menghasilkan error")
		}
	})

	t.Run("tanpa groups kosong tanpa error", func(t *testing.T) {
		s, err := ParseKuotaSummary([]byte(`{}`))
		if err != nil {
			t.Fatalf("ParseKuotaSummary({}): %v", err)
		}
		if s == nil || len(s.Grup) != 0 {
			t.Errorf("hasil = %+v, ingin ringkasan kosong", s)
		}
		if s.Grup == nil {
			t.Error("Grup harus slice kosong non-nil")
		}
	})
}

// TestAmbilKuotaSummary membuktikan panggilan keluarnya: header
// kontrak terverifikasi (Authorization, User-Agent hub, X-Client-*),
// body project tercatat, dan hasil uraian fixture nyata.
func TestAmbilKuotaSummary(t *testing.T) {
	var reqBody []byte
	var hdr http.Header
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reqBody, _ = io.ReadAll(r.Body)
		hdr = r.Header.Clone()
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(fixtureKuotaNyata))
	}))
	defer srv.Close()

	klien := NewGoogleOAuthClient(srv.Client()).WithKuotaSummaryEndpoint(srv.URL)
	s, err := klien.AmbilKuotaSummary(context.Background(), "token-akses-uji", "proj-kuota-1", security.Secret(""))
	if err != nil {
		t.Fatalf("AmbilKuotaSummary: %v", err)
	}
	if len(s.Grup) != 3 {
		t.Fatalf("jumlah grup = %d, ingin 3", len(s.Grup))
	}
	if got := hdr.Get("Authorization"); got != "Bearer token-akses-uji" {
		t.Errorf("Authorization = %q, ingin Bearer token sesi", got)
	}
	if got := hdr.Get("User-Agent"); got != "antigravity/hub/2.24.0 darwin/arm64" {
		t.Errorf("User-Agent = %q, ingin UA hub Antigravity terverifikasi", got)
	}
	if got := hdr.Get("X-Client-Name"); got != "antigravity" {
		t.Errorf("X-Client-Name = %q, ingin antigravity", got)
	}
	if got := hdr.Get("X-Client-Version"); got != "2.24.0" {
		t.Errorf("X-Client-Version = %q, ingin 2.24.0", got)
	}
	if got := hdr.Get("Content-Type"); got != "application/json" {
		t.Errorf("Content-Type = %q, ingin application/json", got)
	}
	var body map[string]any
	if err := json.Unmarshal(reqBody, &body); err != nil {
		t.Fatalf("body request bukan JSON: %v", err)
	}
	if body["project"] != "proj-kuota-1" {
		t.Errorf("body project = %v, ingin proj-kuota-1 (body %s)", body["project"], reqBody)
	}
}

// TestAmbilKuotaSummaryProjectKosong membuktikan project kosong
// berarti field project ABSEN dari body, bukan string kosong.
func TestAmbilKuotaSummaryProjectKosong(t *testing.T) {
	var reqBody []byte
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reqBody, _ = io.ReadAll(r.Body)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{}`))
	}))
	defer srv.Close()

	klien := NewGoogleOAuthClient(srv.Client()).WithKuotaSummaryEndpoint(srv.URL)
	s, err := klien.AmbilKuotaSummary(context.Background(), "token-akses-uji", "", security.Secret(""))
	if err != nil {
		t.Fatalf("AmbilKuotaSummary: %v", err)
	}
	if len(s.Grup) != 0 {
		t.Errorf("grup = %v, ingin kosong untuk respons {}", s.Grup)
	}
	var body map[string]any
	if err := json.Unmarshal(reqBody, &body); err != nil {
		t.Fatalf("body request bukan JSON: %v", err)
	}
	if _, ada := body["project"]; ada {
		t.Errorf("body memuat project %v, ingin field absen (body %s)", body["project"], reqBody)
	}
}

// TestAmbilKuotaSummaryPenolakan membuktikan penolakan upstream menjadi
// *KuotaHTTPError berstatus tepat (401 dan 403), pesan error yang
// memantulkan access token tersaring, dan token kosong ditolak
// sebelum panggilan apa pun.
func TestAmbilKuotaSummaryPenolakan(t *testing.T) {
	token := "token-akses-uji-rahasia"
	buatServer := func(status int) *httptest.Server {
		return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(status)
			// Pesan upstream SENGAJA memantulkan token yang dikirim:
			// parser error wajib menyaringnya (B-268).
			_, _ = w.Write([]byte(fmt.Sprintf(`{"error":{"code":%d,"message":"token %s ditolak","status":"UNAUTHENTICATED"}}`, status, token)))
		}))
	}

	for _, status := range []int{http.StatusUnauthorized, http.StatusForbidden} {
		srv := buatServer(status)
		klien := NewGoogleOAuthClient(srv.Client()).WithKuotaSummaryEndpoint(srv.URL)
		_, err := klien.AmbilKuotaSummary(context.Background(), token, "proj", security.Secret(""))
		srv.Close()
		if err == nil {
			t.Fatalf("status %d harus menjadi error", status)
		}
		var httpErr *KuotaHTTPError
		if !errors.As(err, &httpErr) {
			t.Fatalf("status %d: error bertipe %T, ingin *KuotaHTTPError (%v)", status, err, err)
		}
		if httpErr.Status != status {
			t.Errorf("KuotaHTTPError.Status = %d, ingin %d", httpErr.Status, status)
		}
		if strings.Contains(httpErr.Pesan, token) || strings.Contains(err.Error(), token) {
			t.Errorf("pesan error membocorkan access token: %q", httpErr.Pesan)
		}
		if !strings.Contains(httpErr.Pesan, "[REDACTED]") {
			t.Errorf("pesan error = %q, ingin memuat penanda saringan", httpErr.Pesan)
		}
	}

	klien := NewGoogleOAuthClient(nil).WithKuotaSummaryEndpoint("http://127.0.0.1:1/tidak-ada")
	if _, err := klien.AmbilKuotaSummary(context.Background(), "  ", "proj", security.Secret("")); err == nil {
		t.Error("access token kosong harus ditolak sebelum panggilan")
	}
}
