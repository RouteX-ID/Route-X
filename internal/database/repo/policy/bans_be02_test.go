package policy

import "testing"

// TestNormalisasiSubjekBanUUIDKanonikBE02 mengunci BE-02 (issue #49):
// subjek ban api_key/user berupa UUID wajib disimpan huruf kecil —
// kolom subject text dibandingkan penegak dengan id::text PostgreSQL
// yang selalu huruf kecil, jadi kapitalisasi lain membuat ban lahir
// mati dan melewati indeks unik.
func TestNormalisasiSubjekBanUUIDKanonikBE02(t *testing.T) {
	kapital := "8F1F0B6E-0000-4000-8000-000000000001"
	kecil := "8f1f0b6e-0000-4000-8000-000000000001"
	for _, kind := range []string{BanSubjectAPIKey, BanSubjectUser} {
		got, err := normalisasiSubjekBan(kind, kapital)
		if err != nil {
			t.Fatalf("normalisasiSubjekBan(%s, kapital) error: %v", kind, err)
		}
		if got != kecil {
			t.Errorf("normalisasiSubjekBan(%s, kapital) = %q, mau %q", kind, got, kecil)
		}
	}
	if _, err := normalisasiSubjekBan(BanSubjectAPIKey, "bukan-uuid"); err == nil {
		t.Errorf("subjek bukan UUID harus ditolak")
	}
}
