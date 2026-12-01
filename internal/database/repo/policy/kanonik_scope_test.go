package policy

import (
	"errors"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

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
		got, err := kanonikkanScopeID(k.scope, k.masuk)
		if err != nil {
			t.Errorf("kanonikkanScopeID(%s, %q) error: %v", k.scope, k.masuk, err)
			continue
		}
		if got != k.mau {
			t.Errorf("kanonikkanScopeID(%s, %q) = %q, mau %q", k.scope, k.masuk, got, k.mau)
		}
	}
	// Ronde 2 PR #50: tanda hubung non-standar yang sah bagi parser
	// uuid PostgreSQL ikut dinormalkan ke 8-4-4-4-12.
	if got, err := kanonikkanScopeID(ScopeAPIKey, "8f1f0b6e00-004000-8000-000000000001"); err != nil || got != kecil {
		t.Errorf("kanonikkanScopeID(dasi non-standar) = %q, %v; mau %q", got, err, kecil)
	}
	// Ronde 2 PR #50: kolom scope_id bertipe text TANPA constraint
	// format — nilai yang sama sekali tidak sah wajib ditolak di
	// lapisan repo (ErrInvalidReference), bukan disimpan sebagai
	// aturan lahir mati.
	for _, k := range []struct{ scope, masuk string }{
		{ScopeIP, "fe80::1%eth0"},
		{ScopeIP, "bukan-alamat"},
		{ScopeAPIKey, "bukan-uuid"},
		{ScopeUser, "8f1f0b6e-0000-4000-8000"},
	} {
		if _, err := kanonikkanScopeID(k.scope, k.masuk); !errors.Is(err, repo.ErrInvalidReference) {
			t.Errorf("kanonikkanScopeID(%s, %q) error = %v, mau ErrInvalidReference", k.scope, k.masuk, err)
		}
	}
	// String spasi-saja menjadi "" (NULL) pada semua cakupan, supaya
	// constraint *_scope_id_presence yang menilai — asimetri lama
	// (cakupan ip mengembalikan spasi mentah) ditutup.
	for _, scope := range []string{ScopeIP, ScopeAPIKey} {
		if got, err := kanonikkanScopeID(scope, "   "); err != nil || got != "" {
			t.Errorf("kanonikkanScopeID(%s, spasi-saja) = %q, %v; mau kosong", scope, got, err)
		}
	}
}
