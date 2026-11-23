package traffic

// Spek pengunci B-1428 (Batch TEMUAN #37).
// Ditulis sebagai tes bukti atas temuan pembacaan kode TEMUAN-37-01:
// List meneruskan Filter.ProviderID/ModelID/APIKeyID mentah ke kolom
// uuid, sementara jalur stats di paket yang sama memvalidasinya
// (B-1408).

import (
	"errors"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

// B-1428: filter ID pada List harus divalidasi bentuk UUID-nya di repo
// dan menghasilkan ErrInvalidParameter, bukan error sintaks PostgreSQL
// (22P02) yang terbaca sebagai "tidak ditemukan".
func TestB1428ListIDBukanUUIDHarusErrInvalidParameter(t *testing.T) {
	ctx, _, r := testEnv(t)

	// Kontrol positif: UUID sah (walau tak ada barisnya) diterima.
	uid := "11111111-1111-4111-8111-111111111111"
	if _, err := r.List(ctx, Filter{ProviderID: uid}, repo.Page{}); err != nil {
		t.Fatalf("kontrol List UUID sah: %v", err)
	}
	if _, err := r.List(ctx, Filter{ProviderID: "bukan-uuid"}, repo.Page{}); !errors.Is(err, repo.ErrInvalidParameter) {
		t.Errorf("List ProviderID bukan-uuid: err = %v, mau membungkus repo.ErrInvalidParameter", err)
	}
	if _, err := r.List(ctx, Filter{ModelID: "bukan-uuid"}, repo.Page{}); !errors.Is(err, repo.ErrInvalidParameter) {
		t.Errorf("List ModelID bukan-uuid: err = %v, mau membungkus repo.ErrInvalidParameter", err)
	}
	if _, err := r.List(ctx, Filter{APIKeyID: "bukan-uuid"}, repo.Page{}); !errors.Is(err, repo.ErrInvalidParameter) {
		t.Errorf("List APIKeyID bukan-uuid: err = %v, mau membungkus repo.ErrInvalidParameter", err)
	}
}
