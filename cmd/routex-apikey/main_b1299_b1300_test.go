package main

// Uji pengunci Batch 2 Putaran #33 — Unit C (perkakas CLI):
//
//   - B-1299: `routex-apikey list` membuang kursor paginasi repo —
//     daftar terpotong diam-diam pada 100 kunci pertama tanpa
//     penanda apa pun. list kini mengikuti kursor sampai habis.
//   - B-1300: argumen posisional tak dikenal sesudah flag diabaikan
//     diam-diam — `create ... argumen-hantu` tetap membuat kunci.
//     Kedua subcommand kini menolaknya keras, selaras routex-rotate
//     (V-LN-28/31).

import (
	"fmt"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/keys"
)

func TestB1299ListMengikutiKursorSampaiHabis(t *testing.T) {
	ctx, pool, tool := testEnv(t)
	owner := newUser(t, ctx, pool)

	// 101 kunci: satu melewati batas halaman pertama (listLimit=100).
	for i := 0; i < 101; i++ {
		if _, err := tool.repo.Create(ctx, keys.CreateParams{
			Name:        fmt.Sprintf("kunci-%03d", i),
			OwnerUserID: owner,
			Scopes:      []string{keys.ScopeInference},
		}); err != nil {
			t.Fatalf("membuat kunci %d: %v", i, err)
		}
	}

	out := &strings.Builder{}
	errBuf := &strings.Builder{}
	tool.out = out
	tool.errOut = errBuf
	if code := tool.list(ctx, nil); code != 0 {
		t.Fatalf("list keluar %d, mau 0 (stderr: %s)", code, errBuf.String())
	}
	baris := strings.Count(strings.TrimRight(out.String(), "\n"), "\n") + 1
	if baris != 102 { // 1 header + 101 kunci
		t.Errorf("list menampilkan %d baris, mau 102 (header + 101 kunci) — daftar masih terpotong", baris)
	}
}

func TestB1300ArgumenPosisionalTakDikenalDitolak(t *testing.T) {
	ctx, pool, tool := testEnv(t)
	owner := newUser(t, ctx, pool)

	// create dengan argumen hantu: ditolak, dan TIDAK ada kunci terbuat.
	out := &strings.Builder{}
	errBuf := &strings.Builder{}
	tool.out = out
	tool.errOut = errBuf
	code := tool.create(ctx, []string{"--name", "hantu", "--owner", owner, "argumen-hantu"})
	if code == 0 {
		t.Fatalf("create dengan argumen posisional tak dikenal keluar 0, mau penolakan")
	}
	if !strings.Contains(errBuf.String(), "argumen-hantu") {
		t.Errorf("pesan galat tidak menyebut argumennya: %q", errBuf.String())
	}
	rows, _, err := tool.repo.List(ctx, keys.ListFilter{}, repo.Page{Limit: 5})
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(rows) != 0 {
		t.Errorf("terbentuk %d kunci dari create yang ditolak, mau 0", len(rows))
	}

	// list dengan argumen hantu juga ditolak.
	if code := tool.list(ctx, []string{"sisa-argumen"}); code == 0 {
		t.Errorf("list dengan argumen posisional tak dikenal keluar 0, mau penolakan")
	}

	// Kontrol: create bersih tanpa argumen hantu tetap berhasil.
	out.Reset()
	errBuf.Reset()
	if code := tool.create(ctx, []string{"--name", "bersih", "--owner", owner}); code != 0 {
		t.Errorf("create bersih keluar %d, mau 0 (stderr: %s)", code, errBuf.String())
	}
}
