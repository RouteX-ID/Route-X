package upstream

// Spek pengunci B-1429 (Batch TEMUAN #37).
// Ditulis sebagai tes bukti atas temuan pembacaan kode TEMUAN-37-02:
// sesudah B-1409 sisi tulis alias dipangkas, tetapi sisi tanya
// (Resolve dan RemoveAlias) tidak — masukan ber-spasi pinggir tidak
// pernah cocok dengan alias yang tersimpan terpangkas.

import (
	"context"
	"errors"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

// B-1429: Resolve dan RemoveAlias harus memangkas sisi tanyanya,
// simetris dengan AddAlias (B-1409) dan FindByAlias (B-1410).
func TestB1429SisiTanyaAliasMemangkasSpasiPinggir(t *testing.T) {
	ctx := context.Background()
	pool := newTestPool(ctx, t)
	models := NewModelRepo(pool)

	m, err := models.Create(ctx, CreateModelParams{ModelID: "b1429-model", DisplayName: "B1429"})
	if err != nil {
		t.Fatalf("Create model: %v", err)
	}
	if _, err := models.AddAlias(ctx, m.ID, "b1429-alias", nil); err != nil {
		t.Fatalf("AddAlias: %v", err)
	}

	// Resolve dengan spasi pinggir harus menemukan model yang sama
	// seperti Resolve bersih.
	bersih, err := models.Resolve(ctx, "b1429-alias")
	if err != nil {
		t.Fatalf("kontrol Resolve bersih: %v", err)
	}
	kotor, err := models.Resolve(ctx, "  b1429-alias  ")
	if err != nil {
		t.Errorf("Resolve ber-spasi pinggir: err = %v, mau model %s", err, bersih.ID)
	} else if kotor.ID != bersih.ID {
		t.Errorf("Resolve ber-spasi pinggir: model %s, mau %s", kotor.ID, bersih.ID)
	}

	// RemoveAlias dengan spasi pinggir harus menghapus alias yang
	// tersimpan terpangkas, bukan menjawab tidak ditemukan.
	if err := models.RemoveAlias(ctx, m.ID, "  b1429-alias  "); err != nil {
		t.Errorf("RemoveAlias ber-spasi pinggir: err = %v, mau nil", err)
	}
	if _, err := models.Resolve(ctx, "b1429-alias"); !errors.Is(err, repo.ErrNotFound) {
		t.Errorf("Resolve sesudah RemoveAlias: err = %v, mau membungkus repo.ErrNotFound", err)
	}
}
