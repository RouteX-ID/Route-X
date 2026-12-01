package policy

import "testing"

// TestKanonikkanScopeID mengunci temuan 3 ronde 1 PR #50: lapisan repo
// (CreateBudget/CreateRateLimit) wajib menormalkan scope_id ke bentuk
// yang dibandingkan penegak, sejajar normalisasiSubjekBan — pemanggil
// internal tidak boleh lagi menyisipkan UUID kapital atau IP 4-in-6.
func TestKanonikkanScopeID(t *testing.T) {
	kapital := "8F1F0B6E-0000-4000-8000-000000000001"
	kecil := "8f1f0b6e-0000-4000-8000-000000000001"
	tanpaDasi := "8f1f0b6e000040008000000000000001"
	kasus := []struct {
		scope, masuk, mau string
	}{
		{ScopeAPIKey, kapital, kecil},
		{ScopeUser, kapital, kecil},
		{ScopeProvider, tanpaDasi, kecil},
		{ScopeAPIKey, "  " + kecil + " ", kecil},
		{ScopeIP, "::ffff:203.0.113.5", "203.0.113.5"},
		{ScopeIP, "2001:db8::1", "2001:db8::1"},
		{ScopeModel, kapital, kapital},
		{ScopeGlobal, "", ""},
	}
	for _, k := range kasus {
		if got := kanonikkanScopeID(k.scope, k.masuk); got != k.mau {
			t.Errorf("kanonikkanScopeID(%s, %q) = %q, mau %q", k.scope, k.masuk, got, k.mau)
		}
	}
	// Alamat ber-zone dikembalikan apa adanya (constraint DB yang
	// menolaknya, seperti sebelumnya) — bukan dinormalkan diam-diam.
	if got := kanonikkanScopeID(ScopeIP, "fe80::1%eth0"); got != "fe80::1%eth0" {
		t.Errorf("kanonikkanScopeID(ip, ber-zone) = %q, mau apa adanya", got)
	}
}
