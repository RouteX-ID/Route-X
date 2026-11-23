package identity

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// FASE 29 B-626 — debris schema milik proses lain tidak menggagalkan paket.
//
// Pra-fix: checkNoLeftoverSchemas menggagalkan TestMain bila ADA schema
// test_ident_* yang tertinggal di database bersama, termasuk debris dari
// suite lain yang dihentikan (SIGTERM/timeout) — FAIL palsu walau
// seluruh test PASS. Kini hanya schema yang dibuat proses ini
// (tercatat lewat catatSkemaDibuat) yang dilaporkan sebagai kebocoran;
// schema asing diabaikan (hanya peringatan stderr).
func TestFase29B626DebrisProsesLainTidakMenggagalkan(t *testing.T) {
	if testing.Short() {
		t.Skip("butuh PostgreSQL")
	}
	dsn := envDSN()
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL maupun DATABASE_URL tidak diset")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("membuka koneksi admin: %v", err)
	}
	// t.Cleanup (bukan defer): pembersihan t.Cleanup jalan
	// LIFO sesudah drop di bawah didaftarkan, jadi pool masih
	// hidup saat drop dieksekusi — defer akan menutup pool LEBIH
	// DULU dan drop gagal senyap, meninggalkan schema terdaftar.
	t.Cleanup(admin.Close)

	asing := testSchemaPrefix + "asing" + randomHex(t, 4)
	sendiri := testSchemaPrefix + "sendiri" + randomHex(t, 4)

	buat := func(nama string) {
		t.Helper()
		ident := pgx.Identifier{nama}.Sanitize()
		if _, err := admin.Exec(ctx, "create schema "+ident); err != nil {
			t.Fatalf("membuat schema %s: %v", nama, err)
		}
	}
	buat(asing)
	t.Cleanup(func() {
		dropCtx, dropCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer dropCancel()
		_, _ = admin.Exec(dropCtx, "drop schema "+pgx.Identifier{asing}.Sanitize()+" cascade")
		_, _ = admin.Exec(dropCtx, "drop schema "+pgx.Identifier{sendiri}.Sanitize()+" cascade")
	})

	// (a) Hanya debris asing → penjaga diam (nil).
	if err := checkNoLeftoverSchemas(); err != nil {
		t.Fatalf("debris proses lain menggagalkan penjaga: %v", err)
	}

	// (b) Kebocoran milik sendiri TETAP dilaporkan — dan hanya itu.
	buat(sendiri)
	// Hanya schema "sendiri" yang dicatat sebagai milik proses ini.
	catatSkemaDibuat(sendiri)
	err = checkNoLeftoverSchemas()
	if err == nil {
		t.Fatal("schema milik sendiri yang tertinggal TIDAK dilaporkan penjaga")
	}
	if !strings.Contains(err.Error(), sendiri) {
		t.Errorf("galat penjaga tidak menamai schema sendiri %s: %v", sendiri, err)
	}
	if strings.Contains(err.Error(), asing) {
		t.Errorf("galat penjaga ikut menamai schema asing %s: %v", asing, err)
	}
}
