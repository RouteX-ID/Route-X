package keys

// b1593_scopes_test.go — pengunci B-1593 (keputusan Arpay 20 Nov
// 2026): scope usage:read/admin:read/admin:write tidak bisa
// DITERBITKAN lagi. Putaran #78 membuktikan ketiganya hampa perilaku
// (tidak ada rute yang menuntutnya), tetapi CLI + API admin tetap
// menerimanya dan bantuan CLI mengiklankannya. KnownScopes adalah
// daftar yang boleh diterbitkan (dipakai validasi pembuatan CLI +
// API admin); konstantanya dipertahankan sebagai nama warisan dan
// constraint DB migrasi 0005 sengaja tetap superset longgar agar
// baris lama tetap sah dan inert. Di pohon lama ValidScope menerima
// ketiganya (MERAH); sesudah B-1593 menolaknya (HIJAU).

import "testing"

func TestB1593ValidScopeMenolakScopeHampa(t *testing.T) {
	for _, s := range []string{ScopeUsageRead, ScopeAdminRead, ScopeAdminWrite} {
		if ValidScope(s) {
			t.Errorf("ValidScope(%q) = true, mau false — scope hampa tidak boleh diterbitkan lagi (B-1593)", s)
		}
	}
}

func TestB1593ScopeSahTetapDiterima(t *testing.T) {
	for _, s := range []string{ScopeInference, ScopeModelsRead} {
		if !ValidScope(s) {
			t.Errorf("ValidScope(%q) = false, mau true", s)
		}
	}
	if len(KnownScopes) != 2 {
		t.Fatalf("len(KnownScopes) = %d, mau tepat 2 (%v)", len(KnownScopes), KnownScopes)
	}
	himpunan := map[string]bool{}
	for _, s := range KnownScopes {
		himpunan[s] = true
	}
	if !himpunan[ScopeInference] || !himpunan[ScopeModelsRead] {
		t.Errorf("KnownScopes = %v, mau tepat {inference, models:read}", KnownScopes)
	}
}
