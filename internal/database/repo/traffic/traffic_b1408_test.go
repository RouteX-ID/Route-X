package traffic

// Spek pengunci B-1408 (Batch Perbaikan #37, Unit 6).
// Diadaptasi dari tes bukti sensus Putaran #37 pekerja W-E
// (pb37we_test.go) menjadi regresi permanen.

import (
	"errors"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

// B-1408: filter ID pada Query stats harus divalidasi bentuk UUID-nya
// di repo dan menghasilkan ErrInvalidParameter, bukan error sintaks
// PostgreSQL (22P02) yang terbaca sebagai kegagalan lain.
func TestB1408StatsIDBukanUUIDHarusErrInvalidParameter(t *testing.T) {
	ctx, _, r := testEnv(t)

	// Kontrol positif: UUID sah (walau tak ada barisnya) diterima.
	uid := "11111111-1111-4111-8111-111111111111"
	if _, err := r.Summary(ctx, Query{ProviderID: uid}); err != nil {
		t.Fatalf("kontrol Summary UUID sah: %v", err)
	}
	if _, err := r.Summary(ctx, Query{ProviderID: "bukan-uuid"}); !errors.Is(err, repo.ErrInvalidParameter) {
		t.Errorf("Summary ProviderID bukan-uuid: err = %v, mau membungkus repo.ErrInvalidParameter", err)
	}
	if _, err := r.Summary(ctx, Query{APIKeyID: "bukan-uuid"}); !errors.Is(err, repo.ErrInvalidParameter) {
		t.Errorf("Summary APIKeyID bukan-uuid: err = %v, mau membungkus repo.ErrInvalidParameter", err)
	}
	if _, err := r.Summary(ctx, Query{ModelID: "bukan-uuid"}); !errors.Is(err, repo.ErrInvalidParameter) {
		t.Errorf("Summary ModelID bukan-uuid: err = %v, mau membungkus repo.ErrInvalidParameter", err)
	}
	// Jalur Series/Breakdown memakai perencana yang sama.
	if _, err := r.Series(ctx, Query{ProviderID: "bukan-uuid"}); !errors.Is(err, repo.ErrInvalidParameter) {
		t.Errorf("Series ProviderID bukan-uuid: err = %v, mau membungkus repo.ErrInvalidParameter", err)
	}
}
