package auth

// pr9_kontrak_test.go — pengunci PR-9 paket audit (B-1902):
// decodeJSON auth menolak field tak dikenal (seperti admin) dan
// body kelewat besar dijawab 413, bukan 400 akibat pemotongan.

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func pr9Permintaan(body string) (*httptest.ResponseRecorder, *http.Request) {
	r := httptest.NewRequest(http.MethodPost, "/login", strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	return httptest.NewRecorder(), r
}

func TestPR9AuthFieldTakDikenal400(t *testing.T) {
	w, r := pr9Permintaan(`{"email":"a@b.c","password":"x","asing":true}`)
	var in LoginRequest
	if decodeJSON(w, r, &in) {
		t.Fatalf("field tak dikenal lolos decodeJSON auth")
	}
	if w.Code != http.StatusBadRequest {
		t.Fatalf("status %d, mau 400", w.Code)
	}
}

func TestPR9AuthKelewatBesar413(t *testing.T) {
	body := `{"email":"a@b.c","password":"` + strings.Repeat("a", maxAuthBodyBytes) + `"}`
	w, r := pr9Permintaan(body)
	var in LoginRequest
	if decodeJSON(w, r, &in) {
		t.Fatalf("body kelewat besar lolos decodeJSON auth")
	}
	if w.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status %d, mau 413; body %s", w.Code, w.Body.String())
	}
	if !strings.Contains(w.Body.String(), "payload_too_large") {
		t.Fatalf("body 413 tanpa kode payload_too_large: %s", w.Body.String())
	}
}

func TestPR9AuthSahLolos(t *testing.T) {
	w, r := pr9Permintaan(`{"email":"a@b.c","password":"x","keep_signed_in":true}`)
	var in LoginRequest
	if !decodeJSON(w, r, &in) {
		t.Fatalf("body sah ditolak: status %d body %s", w.Code, w.Body.String())
	}
	if in.Email != "a@b.c" || !in.KeepSignedIn {
		t.Fatalf("hasil urai salah: %+v", in)
	}
}

// PR-9-02: di belakang MaxBytesReader middleware berambang <= batas
// auth, body chunked kelewat besar gagal sebagai *http.MaxBytesError
// dan wajib dijawab 413, bukan 400 JSON rusak.
func TestPR9AuthMaxBytesReader413(t *testing.T) {
	body := `{"email":"a@b.c","password":"` + strings.Repeat("a", maxAuthBodyBytes) + `"}`
	w, r := pr9Permintaan(body)
	r.Body = http.MaxBytesReader(w, r.Body, maxAuthBodyBytes)
	var in LoginRequest
	if decodeJSON(w, r, &in) {
		t.Fatalf("body kelewat besar di belakang MaxBytesReader lolos decodeJSON auth")
	}
	if w.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status %d, mau 413; body %s", w.Code, w.Body.String())
	}
	if !strings.Contains(w.Body.String(), "payload_too_large") {
		t.Fatalf("body 413 tanpa kode payload_too_large: %s", w.Body.String())
	}
}

// LS-03 sapuan audit: decodeJSON auth menutup body-nya sendiri,
// simetris admin.decodeJSON (tidak hanya mengandalkan server).
type bodyPelacakTutup struct {
	*strings.Reader
	ditutup bool
}

func (b *bodyPelacakTutup) Close() error { b.ditutup = true; return nil }

func TestSapuanAuditAuthDecodeJSONMenutupBody(t *testing.T) {
	for _, body := range []string{
		`{"email":"a@b.c","password":"x"}`,
		`{"email":"a@b.c","password":"x","asing":true}`,
	} {
		w, r := pr9Permintaan(body)
		pelacak := &bodyPelacakTutup{Reader: strings.NewReader(body)}
		r.Body = pelacak
		var in LoginRequest
		_ = decodeJSON(w, r, &in)
		if !pelacak.ditutup {
			t.Errorf("body %q tidak ditutup decodeJSON auth", body)
		}
	}
}
