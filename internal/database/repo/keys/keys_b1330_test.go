package keys

// Spek pengunci B-1330 (Putaran Bersih #35, K35-15).
//
// Create mendeduplikasi scopes di titik simpan (B-1301, dengan komentar
// bahwa dedupe di titik simpan "menutup semua jalur pembuatan
// sekaligus"), tetapi Update meneruskan p.Scopes apa adanya. Constraint
// api_keys_scopes_known memakai containment (<@) yang mengabaikan
// duplikat elemen, jadi scopes duplikat tersimpan mentah lewat Update —
// dan menurut catatan B-1301 sendiri duplikat itu berinteraksi dengan
// penghitungan limiter (B-1298) dan tampil ganda di admin/CLI.

import (
	"reflect"
	"testing"
)

func TestB1330UpdateMendeduplikasiScopes(t *testing.T) {
	ctx, pool, r := testEnv(t)
	owner := newUser(t, ctx, pool)

	created := mustCreate(t, ctx, r, CreateParams{
		Name: "kunci update scopes", OwnerUserID: owner,
		Scopes: []string{ScopeInference},
	})

	updated, err := r.Update(ctx, created.Key.ID, UpdateParams{
		Scopes: []string{ScopeInference, ScopeInference, ScopeUsageRead, ScopeUsageRead},
	})
	if err != nil {
		t.Fatalf("Update: %v", err)
	}
	mau := []string{ScopeInference, ScopeUsageRead}
	if !reflect.DeepEqual(updated.Scopes, mau) {
		t.Errorf("Scopes sesudah Update = %v, mau %v (terdeduplikasi seperti Create/B-1301)", updated.Scopes, mau)
	}

	got, err := r.GetByID(ctx, created.Key.ID)
	if err != nil {
		t.Fatalf("GetByID: %v", err)
	}
	if !reflect.DeepEqual(got.Scopes, mau) {
		t.Errorf("Scopes dari DB = %v, mau %v", got.Scopes, mau)
	}
}
