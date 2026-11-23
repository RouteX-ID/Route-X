package auth

// Spek pengunci B-1418 (Putaran #37 K37-52) dan B-1419 (K37-53), adaptasi
// tes bukti pb37wf_test.go pekerja F.
//
// B-1418: saat touch menggeser sesi, RequireSession menerbitkan ulang
// cookie sesi (B-198) DAN cookie CSRF — sesi yang terus aktif tidak boleh
// hidup lebih lama dari cookie CSRF-nya.
//
// B-1419: decodeJSON menolak data sisa sesudah nilai JSON pertama,
// meniru decodeJSON admin yang menegakkan satu nilai JSON penuh.

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/seed"
)

func TestB1418CSRFCookieIkutDiterbitkanUlangSaatTouch(t *testing.T) {
	e := newEnv(t)
	e.makeUser(t, "geser-csrf@example.test", seed.RoleAdmin)
	res := e.login(t, "geser-csrf@example.test")

	// Paksa jejak cukup tua supaya touch menembak pada panggilan berikut.
	e.exec(t, `update sessions set last_seen_at = now() - interval '10 minutes' where id = $1`,
		res.Principal.SessionID)

	target := &probe{}
	r := httptest.NewRequest(http.MethodGet, "/dashboard", nil)
	r.AddCookie(&http.Cookie{Name: e.svc.Cookies().SessionName(), Value: res.Token.Reveal()})
	rec := httptest.NewRecorder()
	e.svc.RequireSession()(target.handler()).ServeHTTP(rec, r)
	if rec.Code != http.StatusNoContent || !target.reached {
		t.Fatalf("status = %d, tercapai = %v", rec.Code, target.reached)
	}

	var adaSesi, adaCSRF bool
	var csrfVal string
	var sesiMaxAge, csrfMaxAge int
	for _, ck := range rec.Result().Cookies() {
		if ck.Name == e.svc.Cookies().SessionName() {
			adaSesi = true
			sesiMaxAge = ck.MaxAge
		}
		if ck.Name == e.svc.Cookies().CSRFName() {
			adaCSRF = true
			csrfVal = ck.Value
			csrfMaxAge = ck.MaxAge
		}
	}
	if !adaSesi {
		t.Fatal("kontrol B-198 gagal: cookie sesi tidak diterbitkan ulang sesudah touch")
	}
	if !adaCSRF {
		t.Fatal("cookie CSRF TIDAK diterbitkan ulang saat touch menggeser sesi — sesi hidup lebih lama dari cookie CSRF-nya")
	}
	// Nilai CSRF yang diterbitkan ulang harus token yang sah untuk sesi ini.
	if !e.svc.CSRF().Verify(res.Principal.SessionID, csrfVal) {
		t.Errorf("nilai cookie CSRF hasil segar tidak sah untuk sesi ini")
	}
	// Sisa umurnya konsisten dengan cookie sesi (selisih toleransi 2 detik
	// untuk pembulatan Max-Age per detik).
	if selisih := sesiMaxAge - csrfMaxAge; selisih < -2 || selisih > 2 {
		t.Errorf("Max-Age CSRF = %d, cookie sesi = %d; mau konsisten (selisih <= 2)", csrfMaxAge, sesiMaxAge)
	}
}

func TestB1419DecodeJSONMenolakDataSisa(t *testing.T) {
	body := `{"email":"a@example.test","password":"rahasia"}` + " SAMPAH-DI-LUAR-JSON"
	r := httptest.NewRequest(http.MethodPost, "/login", strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	var in LoginRequest
	if decodeJSON(rec, r, &in) {
		t.Fatal("decodeJSON menerima body dengan sampah sesudah nilai JSON pertama; mau ditolak sebagai JSON tidak sah")
	}
}

// Bentuk sisa kedua: nilai JSON kedua yang sah pun tetap data sisa.
func TestB1419DecodeJSONMenolakNilaiKedua(t *testing.T) {
	body := `{"email":"a@example.test","password":"rahasia"} {"email":"b@example.test"}`
	r := httptest.NewRequest(http.MethodPost, "/login", strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	var in LoginRequest
	if decodeJSON(rec, r, &in) {
		t.Fatal("decodeJSON menerima nilai JSON kedua sesudah nilai pertama; mau ditolak")
	}
}

// Kontrol positif: JSON bersih satu nilai diterima.
func TestB1419DecodeJSONBersihKontrol(t *testing.T) {
	r := httptest.NewRequest(http.MethodPost, "/login",
		strings.NewReader(`{"email":"a@example.test","password":"rahasia"}`))
	r.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	var in LoginRequest
	if !decodeJSON(rec, r, &in) {
		t.Fatalf("kontrol: JSON bersih ditolak, status respons = %d", rec.Code)
	}
	if in.Email != "a@example.test" {
		t.Errorf("kontrol: email terurai = %q", in.Email)
	}
}

// Kontrol positif: spasi/newline penutup sesudah nilai JSON tetap diterima
// (EOF sesudah whitespace adalah akhir aliran yang sah).
func TestB1419DecodeJSONSpasiPenutupKontrol(t *testing.T) {
	r := httptest.NewRequest(http.MethodPost, "/login",
		strings.NewReader("{\"email\":\"a@example.test\",\"password\":\"rahasia\"}\n  "))
	r.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	var in LoginRequest
	if !decodeJSON(rec, r, &in) {
		t.Fatalf("kontrol: JSON bersih + spasi penutup ditolak, status respons = %d", rec.Code)
	}
}
