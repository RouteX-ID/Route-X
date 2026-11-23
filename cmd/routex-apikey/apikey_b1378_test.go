package main

// Spek pengunci B-1378 (Putaran Bersih Logika #37, K37-12/K37A-11): penjaga pemilik hanya hidup di jalur admin (B-200: pemilik
// harus ada DAN aktif). Jalur CLI tidak memeriksa status pemilik sama
// sekali — repo hanya menegakkan keberadaan lewat FK — jadi kunci bisa
// lahir untuk pemilik nonaktif, termasuk lewat pemilik bawaan
// (defaultOwner mengambil pengguna pertama tanpa saringan status).

import (
	"fmt"
	"testing"
)

func buatPenggunaStatusB1378(t *testing.T, tool *keyTool, status string) string {
	t.Helper()
	ctx, pool := t.Context(), tool.pool
	var id string
	err := pool.QueryRow(ctx, `
		insert into users (email, password_hash, status) values ($1, $2, $3) returning id::text`,
		fmt.Sprintf("b1378-%s@contoh.test", status),
		"$argon2id$v=19$m=8192,t=1,p=1$c2FsdHNhbHRzYWx0c2E$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGE",
		status,
	).Scan(&id)
	if err != nil {
		t.Fatalf("buat pengguna %s: %v", status, err)
	}
	return id
}

func TestB1378OwnerNonaktifDitolak(t *testing.T) {
	// Jalur eksplisit --owner menunjuk pengguna nonaktif.
	t.Run("owner eksplisit nonaktif", func(t *testing.T) {
		ctx, _, tool := testEnv(t)
		nonaktif := buatPenggunaStatusB1378(t, tool, "disabled")
		if code := tool.create(ctx, []string{"--name", "uji-nonaktif", "--owner", nonaktif}); code == 0 {
			t.Errorf("create dengan --owner nonaktif: kode keluar 0, mau non-nol (ditolak seperti jalur admin)")
		}
	})

	// Jalur bawaan: satu-satunya pengguna adalah nonaktif, jadi
	// defaultOwner memilihnya.
	t.Run("owner bawaan nonaktif", func(t *testing.T) {
		ctx, _, tool := testEnv(t)
		_ = buatPenggunaStatusB1378(t, tool, "disabled")
		if code := tool.create(ctx, []string{"--name", "uji-bawaan"}); code == 0 {
			t.Errorf("create tanpa --owner dengan pengguna pertama nonaktif: kode keluar 0, mau non-nol")
		}
	})

	// Kontrol: pemilik aktif diterima (LULUS).
	t.Run("kontrol owner aktif", func(t *testing.T) {
		ctx, _, tool := testEnv(t)
		aktif := buatPenggunaStatusB1378(t, tool, "active")
		if code := tool.create(ctx, []string{"--name", "uji-aktif", "--owner", aktif}); code != 0 {
			t.Errorf("create dengan --owner aktif: kode keluar %d, mau 0", code)
		}
	})
}
