package keys

// Uji pengunci B-1301: cakupan duplikat pada CreateParams tidak boleh
// tersimpan mentah. Sebelum perbaikan, Create menyimpan
// [inference inference usage:read usage:read] apa adanya; duplikat
// itu lalu berinteraksi dengan penghitungan limiter (B-1298).
// Create kini mendeduplikasi dengan urutan kemunculan pertama
// dipertahankan, untuk SEMUA jalur pembuatan (admin maupun CLI).

import (
	"reflect"
	"testing"
)

func TestB1301CreateMendeduplikasiCakupan(t *testing.T) {
	ctx, pool, r := testEnv(t)
	owner := newUser(t, ctx, pool)

	created := mustCreate(t, ctx, r, CreateParams{
		Name: "kunci duplikat", OwnerUserID: owner,
		Scopes: []string{ScopeInference, ScopeInference, ScopeUsageRead, ScopeUsageRead, ScopeModelsRead, ScopeInference},
	})
	mau := []string{ScopeInference, ScopeUsageRead, ScopeModelsRead}
	if !reflect.DeepEqual(created.Key.Scopes, mau) {
		t.Errorf("Scopes tersimpan = %v, mau %v (terdeduplikasi, urutan pertama dipertahankan)", created.Key.Scopes, mau)
	}

	// Yang tersimpan di baris DB sama — bukan hanya bentuk di memori.
	got, err := r.GetByID(ctx, created.Key.ID)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if !reflect.DeepEqual(got.Scopes, mau) {
		t.Errorf("Scopes dari DB = %v, mau %v", got.Scopes, mau)
	}
}
