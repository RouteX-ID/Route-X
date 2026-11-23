package admin

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
	"github.com/NexGen-X/Route-X/internal/security"
)

// FASE 30 — B-648: unlockUser berulang atas pengguna tak-terkunci
// menjawab 200 tetapi menulis audit "unlock" per ulangan dengan
// metadata nil — jejak audit tercemar peristiwa semu yang tak bisa
// dibedakan dari unlock sungguhan (PB17-07, terbukti dinamis:
// audit 1→2→3 per ulangan).
//
// Perilaku yang dikunci di sini:
//   - unlock atas pengguna terkunci: efek nyata → tepat satu audit,
//     metadata memuat keadaan-sebelum (was_locked,
//     failed_login_attempts) — bukan nil lagi.
//   - unlock ulang atas pengguna yang sudah terbuka (no-op murni:
//     tidak terkunci, penghitung gagal 0): tetap 200 idempoten
//     (keputusan B-076 dipertahankan) tetapi TANPA audit baru.

func TestFase30B648UnlockBerulangTanpaAuditSemu(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	ctx := context.Background()
	usersRepo := identity.NewUsers(env.pool)

	sasaran, err := usersRepo.Create(ctx, identity.NewUser{
		Email:              "b648@routex.internal",
		DisplayName:        "Sasaran B-648",
		Password:           security.Secret(testPassword),
		MustChangePassword: false,
	})
	if err != nil {
		t.Fatalf("buat pengguna sasaran: %v", err)
	}
	if _, err := env.pool.Exec(ctx, `UPDATE users
		SET status = 'locked', failed_login_attempts = 5, locked_until = $2
		WHERE id = $1`, sasaran.ID, time.Now().Add(15*time.Minute)); err != nil {
		t.Fatalf("mengunci pengguna sasaran: %v", err)
	}

	jumlahAudit := func() int {
		t.Helper()
		var n int
		if err := env.pool.QueryRow(ctx, `SELECT count(*) FROM audit_logs
			WHERE action = 'unlock' AND resource_type = 'user' AND resource_id = $1`, sasaran.ID).Scan(&n); err != nil {
			t.Fatalf("membaca audit log: %v", err)
		}
		return n
	}

	// Unlock #1 (terkunci sungguhan) → 200 + tepat satu audit.
	res, body := client.do(http.MethodPost, "/api/admin/access/users/"+sasaran.ID+"/unlock", nil, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("unlock #1 status = %d, mau 200. body: %s", res.StatusCode, body)
	}
	if n := jumlahAudit(); n != 1 {
		t.Fatalf("audit sesudah unlock #1 = %d, mau 1", n)
	}

	// Metadata audit memuat keadaan-sebelum: was_locked=true dan
	// failed_login_attempts=5 (bukan nil seperti perilaku lama).
	var wasLocked bool
	var attempts int
	if err := env.pool.QueryRow(ctx, `SELECT (metadata->>'was_locked')::bool,
		(metadata->>'failed_login_attempts')::int FROM audit_logs
		WHERE action = 'unlock' AND resource_type = 'user' AND resource_id = $1`, sasaran.ID).Scan(&wasLocked, &attempts); err != nil {
		t.Fatalf("membaca metadata audit: %v", err)
	}
	if !wasLocked || attempts != 5 {
		t.Errorf("metadata audit = was_locked:%v attempts:%d, mau true/5", wasLocked, attempts)
	}

	// Unlock #2 dan #3 atas pengguna yang sudah terbuka → tetap 200
	// (idempoten B-076) tetapi audit TIDAK bertambah.
	for i := 2; i <= 3; i++ {
		res, body = client.do(http.MethodPost, "/api/admin/access/users/"+sasaran.ID+"/unlock", nil, true)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("unlock #%d status = %d, mau 200. body: %s", i, res.StatusCode, body)
		}
	}
	if n := jumlahAudit(); n != 1 {
		t.Errorf("audit sesudah unlock #2/#3 = %d, mau tetap 1 (tanpa audit semu)", n)
	}
}
