package admin

// pr9_kontrak_test.go — pengunci PR-9 paket audit (B-1902):
// decodeJSON body kelewat besar kelasnya 413 (bukan 400 akibat
// pemotongan LimitReader), dan parameter query rusak (limit,
// boolean, created_at) dijawab 400, bukan diabaikan diam-diam.

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPR9DecodeJSONKelewatBesar413(t *testing.T) {
	// JSON sah tetapi melewati 1 MiB: kelasnya ukuran, bukan sintaks.
	body := `{"nama":"` + strings.Repeat("a", maxAdminBodyBytes) + `"}`
	r := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
	var req struct {
		Nama string `json:"nama"`
	}
	err := decodeJSON(r, &req)
	if !errors.Is(err, errBodyTerlaluBesar) {
		t.Fatalf("decodeJSON body >1MiB: err=%v, mau errBodyTerlaluBesar", err)
	}
	w := httptest.NewRecorder()
	tolakDecodeJSON(w, r, err)
	if w.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("tolakDecodeJSON kelewat besar: status %d, mau 413", w.Code)
	}
	if !strings.Contains(w.Body.String(), "payload_too_large") {
		t.Fatalf("body 413 tanpa kode payload_too_large: %s", w.Body.String())
	}
}

func TestPR9DecodeJSONRusakTetap400(t *testing.T) {
	r := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"nama":`))
	var req struct {
		Nama string `json:"nama"`
	}
	err := decodeJSON(r, &req)
	if !errors.Is(err, errBodyJSON) {
		t.Fatalf("decodeJSON rusak: err=%v, mau errBodyJSON", err)
	}
	w := httptest.NewRecorder()
	tolakDecodeJSON(w, r, err, "Prefiks: ")
	if w.Code != http.StatusBadRequest || !strings.Contains(w.Body.String(), "Prefiks: ") {
		t.Fatalf("tolakDecodeJSON rusak: status %d body %s, mau 400 berprefiks", w.Code, w.Body.String())
	}
}

func TestPR9LimitQueryRusak400(t *testing.T) {
	for _, q := range []string{"?limit=abc", "?limit=0", "?limit=-3", "?limit=1.5"} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest(http.MethodGet, "/"+q, nil)
		if _, ok := limitQueryAtau400(w, r); ok || w.Code != http.StatusBadRequest {
			t.Errorf("limit %s: ok=%v status=%d, mau 400", q, ok, w.Code)
		}
	}
	w := httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodGet, "/?limit=25", nil)
	if n, ok := limitQueryAtau400(w, r); !ok || n != 25 {
		t.Errorf("limit=25: n=%d ok=%v, mau 25/true", n, ok)
	}
	r = httptest.NewRequest(http.MethodGet, "/", nil)
	if n, ok := limitQueryAtau400(w, r); !ok || n != 50 {
		t.Errorf("limit absen: n=%d ok=%v, mau bawaan 50/true", n, ok)
	}
}

func TestPR9BoolQueryRusak400(t *testing.T) {
	for _, q := range []string{"?enabled=1", "?enabled=ya", "?enabled=TRUE"} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest(http.MethodGet, "/"+q, nil)
		if _, _, ok := boolQueryAtau400(w, r, "enabled"); ok || w.Code != http.StatusBadRequest {
			t.Errorf("bool %s: ok=%v status=%d, mau 400", q, ok, w.Code)
		}
	}
	for q, mau := range map[string]bool{"?enabled=true": true, "?enabled=false": false} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest(http.MethodGet, "/"+q, nil)
		if nilai, ada, ok := boolQueryAtau400(w, r, "enabled"); !ok || !ada || nilai != mau {
			t.Errorf("bool %s: nilai=%v ada=%v ok=%v, mau %v/true/true", q, nilai, ada, ok, mau)
		}
	}
}

func TestPR9CreatedAtRusak400(t *testing.T) {
	w := httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodGet, "/?created_at=kemarin", nil)
	if _, ok := createdAtQueryAtau400(w, r); ok || w.Code != http.StatusBadRequest {
		t.Errorf("created_at rusak: ok=%v status=%d, mau 400", ok, w.Code)
	}
	w = httptest.NewRecorder()
	r = httptest.NewRequest(http.MethodGet, "/?created_at=2026-12-14T00:00:00Z", nil)
	if ts, ok := createdAtQueryAtau400(w, r); !ok || ts.IsZero() {
		t.Errorf("created_at sah: ts=%v ok=%v, mau terurai", ts, ok)
	}
	r = httptest.NewRequest(http.MethodGet, "/", nil)
	if ts, ok := createdAtQueryAtau400(w, r); !ok || !ts.IsZero() {
		t.Errorf("created_at absen: ts=%v ok=%v, mau zero/true", ts, ok)
	}
}

// PR-9-02: MAX_REQUEST_MIB=1 menyamai maxAdminBodyBytes; body chunked
// melewati batas membuat MaxBytesReader middleware gagal dengan
// *http.MaxBytesError di byte ke-(batas+1). Kelasnya wajib 413,
// bukan 400 invalid_json yang menelan fallback 413 middleware.
func TestPR9DecodeJSONMaxBytesReader413(t *testing.T) {
	body := `{"nama":"` + strings.Repeat("a", maxAdminBodyBytes) + `"}`
	w := httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
	r.Body = http.MaxBytesReader(w, r.Body, maxAdminBodyBytes)
	var req struct {
		Nama string `json:"nama"`
	}
	err := decodeJSON(r, &req)
	if !errors.Is(err, errBodyTerlaluBesar) {
		t.Fatalf("decodeJSON di belakang MaxBytesReader sebatas: err=%v, mau errBodyTerlaluBesar", err)
	}
	// Jalur baca mentah refreshOAuthSession memakai pemetaan yang sama.
	r2 := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
	r2.Body = http.MaxBytesReader(httptest.NewRecorder(), r2.Body, maxAdminBodyBytes)
	_, errBaca := io.ReadAll(io.LimitReader(r2.Body, maxAdminBodyBytes+1))
	if !errors.Is(errBacaBody(errBaca), errBodyTerlaluBesar) {
		t.Fatalf("errBacaBody(MaxBytesError)=%v, mau errBodyTerlaluBesar", errBacaBody(errBaca))
	}
	if !errors.Is(errBacaBody(errors.New("putus")), errBodyJSON) {
		t.Fatalf("errBacaBody(galat lain) mau errBodyJSON")
	}
}
