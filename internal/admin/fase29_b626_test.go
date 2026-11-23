package admin

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// FASE 29 B-626 — debris schema milik proses lain tidak menggagalkan paket.
//
// Pra-fix: penjaga TestMain menggagalkan paket bila ADA schema
// test_admin_* yang tertinggal di database bersama, termasuk debris
// dari suite lain yang dihentikan (SIGTERM/timeout) — FAIL palsu walau
// seluruh test PASS (kasus nyata: test_admin_38e82fb2). Kini hanya
// schema yang dibuat proses ini (tercatat lewat catatSkemaDibuat)
// yang dihitung sebagai kebocoran; schema asing dipilah ke
// milikProsesLain dan diabaikan.
func TestFase29B626DebrisProsesLainTidakMenggagalkan(t *testing.T) {
	if testing.Short() {
		t.Skip("butuh PostgreSQL")
	}
	dsn := ""
	for _, key := range []string{"TEST_DATABASE_URL", "DATABASE_URL"} {
		if v := strings.TrimSpace(os.Getenv(key)); v != "" {
			dsn = v
			break
		}
	}
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL atau DATABASE_URL belum diatur")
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

	var buf [4]byte
	if _, err := rand.Read(buf[:]); err != nil {
		t.Fatalf("rand: %v", err)
	}
	sufix := hex.EncodeToString(buf[:])
	asing := schemaPrefix + "asing" + sufix
	sendiri := schemaPrefix + "sendiri" + sufix

	buat := func(nama string) {
		t.Helper()
		ident := pgx.Identifier{nama}.Sanitize()
		if _, err := admin.Exec(ctx, "create schema "+ident); err != nil {
			t.Fatalf("membuat schema %s: %v", nama, err)
		}
	}
	buat(asing)
	buat(sendiri)
	t.Cleanup(func() {
		dropCtx, dropCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer dropCancel()
		_, _ = admin.Exec(dropCtx, "drop schema "+pgx.Identifier{asing}.Sanitize()+" cascade")
		_, _ = admin.Exec(dropCtx, "drop schema "+pgx.Identifier{sendiri}.Sanitize()+" cascade")
	})
	// Hanya schema "sendiri" yang dicatat sebagai milik proses ini;
	// "asing" mensimulasikan debris suite lain yang dihentikan.
	catatSkemaDibuat(sendiri)

	// Kueri mentah tetap MELIHAT keduanya — yang menoleransi
	// debris adalah pemilah, bukan kuerinya.
	semua := leftoverSchemas()
	if !mengandungB626(semua, asing) || !mengandungB626(semua, sendiri) {
		t.Fatalf("leftoverSchemas() = %v, mau memuat %s dan %s", semua, asing, sendiri)
	}
	milikSendiri, milikProsesLain := pilahSkemaTertinggal(semua)
	if mengandungB626(milikSendiri, asing) {
		t.Errorf("pilah: schema asing %s ikut dihitung milik sendiri: %v", asing, milikSendiri)
	}
	if !mengandungB626(milikSendiri, sendiri) {
		t.Errorf("pilah: schema sendiri %s HILANG dari milikSendiri %v — kebocoran proses sendiri harus tetap dilaporkan", sendiri, milikSendiri)
	}
	if !mengandungB626(milikProsesLain, asing) {
		t.Errorf("pilah: schema asing %s tidak masuk milikProsesLain %v", asing, milikProsesLain)
	}
}

func mengandungB626(daftar []string, nama string) bool {
	for _, s := range daftar {
		if s == nama {
			return true
		}
	}
	return false
}
