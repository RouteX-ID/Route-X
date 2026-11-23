package auth

// B-1433: keep_signed_in yang dikirim halaman login ("Ingat saya selama
// 30 hari") dulu tidak dinyatakan di LoginRequest sehingga terbuang senyap
// dan sesi selalu berumur TTL biasa (12 jam). Tes ini mengunci perilaku
// benarnya: sesi + cookie 30 hari untuk keep_signed_in=true, 12 jam tanpa
// flag, dan penggeseran Touch tidak memotong sesi ingat-saya ke plafon
// 7 hari milik sesi biasa.
// B-1434: display_name dulu ABSEN dari JSON /login & /me untuk pengguna
// tanpa nama tampilan (omitempty di identity.User) padahal kontraknya
// menyatakan selalu hadir; tes ini mengunci kehadiran kuncinya.

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
	"github.com/NexGen-X/Route-X/internal/database/seed"
	"github.com/NexGen-X/Route-X/internal/security"
)

func TestB1433KeepSignedInMemperpanjangSesi(t *testing.T) {
	e := newEnv(t)
	e.makeUser(t, "keep@example.test", seed.RoleSuperAdmin)
	c := e.newClient(t)

	// Kontrol positif: tanpa keep_signed_in sesi = TTL bawaan (12 jam).
	resBiasa := c.do(http.MethodPost, "/login", map[string]any{
		"email": "keep@example.test", "password": testPassword, "keep_signed_in": false,
	})
	if resBiasa.StatusCode != http.StatusOK {
		t.Fatalf("login biasa = %d: %s", resBiasa.StatusCode, bodyOf(t, resBiasa))
	}
	biasa := decode[PrincipalResponse](t, resBiasa)
	umurBiasa := biasa.Session.ExpiresAt.Sub(biasa.Session.CreatedAt)
	if umurBiasa < 11*time.Hour || umurBiasa > 13*time.Hour {
		t.Fatalf("kontrol: umur sesi biasa = %v, mau sekitar 12 jam", umurBiasa)
	}

	// Perilaku yang dituntut label UI "Ingat saya selama 30 hari":
	resKeep := c.do(http.MethodPost, "/login", map[string]any{
		"email": "keep@example.test", "password": testPassword, "keep_signed_in": true,
	})
	if resKeep.StatusCode != http.StatusOK {
		t.Fatalf("login keep = %d: %s", resKeep.StatusCode, bodyOf(t, resKeep))
	}
	var cookieKeep, csrfKeep *http.Cookie
	for _, ck := range resKeep.Cookies() {
		switch ck.Name {
		case SessionCookieName:
			cookieKeep = ck
		case CSRFCookieName:
			csrfKeep = ck
		}
	}
	keep := decode[PrincipalResponse](t, resKeep)
	umurKeep := keep.Session.ExpiresAt.Sub(keep.Session.CreatedAt)
	if umurKeep < 29*24*time.Hour {
		t.Errorf("keep_signed_in=true: umur sesi = %v, mau >= 29 hari (label UI: 30 hari)", umurKeep)
	}
	if cookieKeep == nil || cookieKeep.MaxAge < 29*24*3600 {
		maxAge := -1
		if cookieKeep != nil {
			maxAge = cookieKeep.MaxAge
		}
		t.Errorf("keep_signed_in=true: MaxAge cookie sesi = %d detik, mau >= %d", maxAge, 29*24*3600)
	}
	// Cookie CSRF tidak boleh gugur 29 hari lebih awal daripada sesinya
	// (kelas B-1418): mutasi pertama sesudah 12 jam akan ditolak
	// csrf_invalid oleh cookienya sendiri.
	if csrfKeep == nil || csrfKeep.MaxAge < 29*24*3600 {
		maxAge := -1
		if csrfKeep != nil {
			maxAge = csrfKeep.MaxAge
		}
		t.Errorf("keep_signed_in=true: MaxAge cookie CSRF = %d detik, mau >= %d", maxAge, 29*24*3600)
	}
}

// TestB1433TouchTidakMemotongSesiIngatSaya mengunci plafon per kelas di
// lapisan repo: Touch atas sesi ingat-saya tidak boleh memotong
// kedaluwarsanya ke created_at + MaxSessionLifetime (7 hari) milik sesi
// biasa — sebelum perbaikan, rumus Touch memakai plafon itu untuk semua
// baris, sehingga sesi 30 hari akan terpotong pada sentuhan pertama.
func TestB1433TouchTidakMemotongSesiIngatSaya(t *testing.T) {
	e := newEnv(t)
	u := e.makeUser(t, "sentuh@example.test", seed.RoleSuperAdmin)

	res, err := e.svc.Login(e.ctx, u.Email, security.Secret(testPassword), "203.0.113.9", "uji/1.0", true)
	if err != nil {
		t.Fatalf("Login keep: %v", err)
	}
	// Paksa jejak basi supaya Authenticate menjalankan touchIfStale.
	e.exec(t, "update sessions set last_seen_at = now() - interval '10 minutes' where id = $1", res.Principal.SessionID)

	if _, err := e.svc.Authenticate(e.ctx, res.Token); err != nil {
		t.Fatalf("Authenticate: %v", err)
	}
	sess, err := e.sessions.Lookup(e.ctx, res.Token)
	if err != nil {
		t.Fatalf("Lookup: %v", err)
	}
	if umur := sess.ExpiresAt.Sub(sess.CreatedAt); umur < 29*24*time.Hour {
		t.Errorf("sesudah Touch: umur sesi ingat-saya = %v, mau >= 29 hari (terpotong ke plafon sesi biasa?)", umur)
	}
}

func TestB1434DisplayNameSelaluHadirDiPrincipal(t *testing.T) {
	e := newEnv(t)
	// Pengguna sah tanpa nama tampilan: kolom display_name nullable dan
	// admin boleh mengosongkannya (B-663: name null/"" = kosongkan).
	if _, err := e.users.Create(e.ctx, identity.NewUser{
		Email: "tanpanama@example.test", Password: security.Secret(testPassword),
		DisplayName: "", Status: identity.UserStatusActive, IsAdmin: true,
	}); err != nil {
		t.Fatalf("buat pengguna tanpa nama: %v", err)
	}
	e.makeUser(t, "bernama@example.test", seed.RoleSuperAdmin)
	c := e.newClient(t)

	for _, tc := range []struct {
		email   string
		kontrol bool
	}{
		{"bernama@example.test", true},
		{"tanpanama@example.test", false},
	} {
		res := c.login(tc.email, testPassword)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("login %s = %d", tc.email, res.StatusCode)
		}
		raw := bodyOf(t, res)
		var doc map[string]any
		if err := json.Unmarshal([]byte(raw), &doc); err != nil {
			t.Fatalf("urai respons %s: %v", tc.email, err)
		}
		user, _ := doc["user"].(map[string]any)
		v, hadir := user["display_name"]
		if tc.kontrol {
			if !hadir || v == "" {
				t.Fatalf("kontrol positif gagal: pengguna bernama display_name=%v hadir=%v", v, hadir)
			}
			continue
		}
		if !hadir {
			t.Errorf("login %s: field display_name ABSEN dari user (tipe TS mewajibkan string; Sidebar .charAt(0) akan melempar)", tc.email)
		}
	}
}
