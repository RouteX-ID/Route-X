package seed

// Spek pengunci Batch #36 Unit 7 (B-1362): SeedCatalog tidak pernah
// menambahkan alias untuk model yang SUDAH ada — cabang model-yang-ada
// langsung lanjut, sehingga alias yang hilang (gagal tertanam, terhapus,
// atau baru ditambahkan rilis berikutnya untuk model lama) tidak pernah
// ditanam pada instalasi yang sudah berjalan. Katalog instalasi lama dan
// instalasi segar menyimpang permanen walau seed berjalan di setiap
// start.

import (
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

func TestSeedCatalogAliasHilangDipulihkan(t *testing.T) {
	ctx, pool, _ := testEnv(t)
	models := upstream.NewModelRepo(pool)

	res1, err := SeedCatalog(ctx, pool)
	if err != nil {
		t.Fatalf("SeedCatalog pertama: %v", err)
	}
	if res1.AliasesCreated == 0 {
		t.Fatalf("SeedCatalog pertama tidak membuat alias sama sekali: %+v", res1)
	}

	// Hilangkan satu alias katalog (mensimulasikan alias yang gagal
	// tertanam, terhapus operator, atau baru ditambahkan rilis berikut
	// untuk model yang sudah ada di instalasi lama).
	const aliasHilang = "claude-opus-latest"
	if _, err := pool.Exec(ctx, `delete from model_aliases where alias = $1`, aliasHilang); err != nil {
		t.Fatalf("menghapus alias: %v", err)
	}
	if _, err := models.Resolve(ctx, aliasHilang); err == nil {
		t.Fatalf("alias %q masih teresolusi sesudah dihapus — penyiapan tes salah", aliasHilang)
	}

	res2, err := SeedCatalog(ctx, pool)
	if err != nil {
		t.Fatalf("SeedCatalog kedua: %v", err)
	}
	if _, err := models.Resolve(ctx, aliasHilang); err != nil {
		t.Fatalf("alias %q tidak dipulihkan oleh SeedCatalog jalan-ulang (ModelsExisting=%d, AliasesCreated=%d): %v (B-1362)",
			aliasHilang, res2.ModelsExisting, res2.AliasesCreated, err)
	}
}
