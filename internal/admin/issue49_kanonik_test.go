package admin

// issue49_kanonik_test.go — pengunci keluarga kanonisasi batas tulis
// dari perburuan bug logika issue #49: BE-02 (scope_id UUID disimpan
// huruf kecil), BE-12 (scope ip di-Unmap + zone ditolak), BE-03
// (penjaga akun-sendiri tidak peka kapitalisasi UUID pada path).

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
)

// TestValidasiScopeKebijakanKanonikIssue49 memeriksa penyelesaian
// scope tanpa basis data (repo nil = pemeriksaan eksistensi dilewati):
// yang dikunci di sini murni bentuk kanonik nilai kembalian.
func TestValidasiScopeKebijakanKanonikIssue49(t *testing.T) {
	h := &Handlers{}
	ctx := context.Background()
	kapital := "8F1F0B6E-0000-4000-8000-000000000001"
	kecil := "8f1f0b6e-0000-4000-8000-000000000001"

	for _, scope := range []string{policy.ScopeAPIKey, policy.ScopeUser, policy.ScopeProvider} {
		got, err := h.validasiScopeKebijakan(ctx, scope, kapital)
		if err != nil {
			t.Fatalf("validasiScopeKebijakan(%s, kapital) error: %v", scope, err)
		}
		if got != kecil {
			t.Errorf("validasiScopeKebijakan(%s, kapital) = %q, mau %q", scope, got, kecil)
		}
	}

	// BE-12: IPv4-dalam-IPv6 dinormalkan ke IPv4 polos (bentuk yang
	// dibandingkan penegak lewat httpx.ClientIPFrom).
	got, err := h.validasiScopeKebijakan(ctx, policy.ScopeIP, "::ffff:203.0.113.5")
	if err != nil {
		t.Fatalf("validasiScopeKebijakan(ip, 4-in-6) error: %v", err)
	}
	if got != "203.0.113.5" {
		t.Errorf("validasiScopeKebijakan(ip, 4-in-6) = %q, mau 203.0.113.5", got)
	}
	// BE-12: alamat ber-zone ditolak.
	if _, err := h.validasiScopeKebijakan(ctx, policy.ScopeIP, "fe80::1%eth0"); err == nil {
		t.Errorf("validasiScopeKebijakan(ip, ber-zone) harus error")
	}

	// Ronde 2 PR #50: spasi tepi pada UUID kapital tetap kanonik,
	// dan UUID tak sah untuk ScopeUser/ScopeProvider ditolak.
	for _, scope := range []string{policy.ScopeUser, policy.ScopeProvider} {
		got, err := h.validasiScopeKebijakan(ctx, scope, "  "+kapital+" ")
		if err != nil {
			t.Fatalf("validasiScopeKebijakan(%s, kapital berspasi) error: %v", scope, err)
		}
		if got != kecil {
			t.Errorf("validasiScopeKebijakan(%s, kapital berspasi) = %q, mau %q", scope, got, kecil)
		}
		if _, err := h.validasiScopeKebijakan(ctx, scope, "bukan-uuid"); err == nil {
			t.Errorf("validasiScopeKebijakan(%s, bukan-uuid) harus error", scope)
		}
	}
}

// TestAuditHapusPenggunaUUIDKapitalKanonik mengunci ronde 2 PR #50:
// jejak audit penghapusan pengguna lewat UUID kapital pada path
// menyimpan resource_id kanonik huruf kecil (target.ID), bukan
// bentuk kapital dari parameter mentah.
func TestAuditHapusPenggunaUUIDKapitalKanonik(t *testing.T) {
	env := setupTestEnv(t)
	admin := env.newClient(t)
	admin.login(env.adminUser.Email, testPassword)
	ctx := context.Background()

	kapital := strings.ToUpper(env.viewerUser.ID)
	res, raw := admin.do(http.MethodDelete, "/api/admin/access/users/"+kapital, nil, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("DELETE pengguna via UUID kapital: status = %d, mau 200: %s", res.StatusCode, raw)
	}

	var nKanonik, nKapital int
	if err := env.pool.QueryRow(ctx,
		`select count(*) from audit_logs where action = 'delete' and resource_type = 'user' and resource_id = $1`,
		env.viewerUser.ID).Scan(&nKanonik); err != nil {
		t.Fatalf("hitung audit kanonik: %v", err)
	}
	if err := env.pool.QueryRow(ctx,
		`select count(*) from audit_logs where action = 'delete' and resource_type = 'user' and resource_id = $1`,
		kapital).Scan(&nKapital); err != nil {
		t.Fatalf("hitung audit kapital: %v", err)
	}
	if nKanonik != 1 || nKapital != 0 {
		t.Errorf("audit delete user: kanonik = %d (mau 1), kapital = %d (mau 0)", nKanonik, nKapital)
	}
}

// TestBE03SelfGuardUUIDKapital membuktikan penjaga akun-sendiri tetap
// menahan penonaktifan/penghapusan diri walau UUID pada path URL
// ditulis huruf besar (PostgreSQL menerima kedua bentuk untuk kolom
// uuid, jadi tanpa EqualFold penjaga terlewati).
func TestBE03SelfGuardUUIDKapital(t *testing.T) {
	env := setupTestEnv(t)
	admin := env.newClient(t)
	admin.login(env.adminUser.Email, testPassword)

	kapital := strings.ToUpper(env.adminUser.ID)
	res, raw := admin.do(http.MethodPut, "/api/admin/access/users/"+kapital,
		map[string]any{"status": string(identity.UserStatusDisabled)}, true)
	periksaKonflik409(t, res, raw, "self_disable_forbidden", "akun sendiri tidak bisa dinonaktifkan")

	res, raw = admin.do(http.MethodDelete, "/api/admin/access/users/"+kapital, nil, true)
	periksaKonflik409(t, res, raw, "self_delete_forbidden", "akun sendiri tidak bisa dihapus")

	// Cabang ketiga yang juga bergantung pada diriSendiri (temuan 4
	// ronde 1 PR #50): menurunkan peran sendiri via UUID kapital.
	res, raw = admin.do(http.MethodPut, "/api/admin/access/users/"+kapital,
		map[string]any{"role": "user"}, true)
	periksaKonflik409(t, res, raw, "self_demote_forbidden", "peran akun sendiri tidak bisa diturunkan")
}
