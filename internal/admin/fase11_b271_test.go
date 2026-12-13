package admin

import (
	"context"
	"net/http"
	"strings"
	"testing"
)

// FASE 11 B-271 + B-1897: forceResetPassword kini SATU transaksi
// (ChangePassword + RevokeAllOfUser). Kegagalan pencabutan sesi
// membatalkan keduanya: password LAMA tetap berlaku (semantik baru
// lebih kuat dari B-271 yang membiarkan password baru ter-commit),
// jawaban tetap 500, dan audit force_reset_password tetap tertulis
// dengan metadata pencabutan_sesi_gagal: true.
//
// Kegagalan pencabutan dipicu deterministik dengan trigger yang
// menolak UPDATE/DELETE pada tabel sessions di skema uji — pembacaan
// sesi login admin penguji tidak tersentuh.

func TestFase11B271ForceResetGagalCabutTetapTeraudit(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)
	ctx := context.Background()
	target := env.viewerUser.ID

	var hashSebelum string
	if err := env.pool.QueryRow(ctx,
		`select password_hash from users where id = $1`, target).Scan(&hashSebelum); err != nil {
		t.Fatalf("baca hash sebelum: %v", err)
	}

	// Suntik kegagalan RevokeAllOfUser: trigger penolak tulis sessions.
	if _, err := env.pool.Exec(ctx, `
		create or replace function tolak_tulis_sessions_b271() returns trigger as $$
		begin raise exception 'suntikan gagal cabut B-271'; end;
		$$ language plpgsql;
		create trigger tolak_tulis_sessions_b271
		before update or delete on sessions
		for each statement execute function tolak_tulis_sessions_b271()`); err != nil {
		t.Fatalf("pasang trigger suntikan: %v", err)
	}
	t.Cleanup(func() {
		_, _ = env.pool.Exec(ctx, `drop trigger if exists tolak_tulis_sessions_b271 on sessions`)
		_, _ = env.pool.Exec(ctx, `drop function if exists tolak_tulis_sessions_b271()`)
	})

	res, body := client.do(http.MethodPost,
		"/api/admin/access/users/"+target+"/force-reset-password",
		map[string]any{"temp_password": "GANTI_temp_b271!"}, true)
	if res.StatusCode != http.StatusInternalServerError {
		t.Fatalf("status = %d, mau 500: %s", res.StatusCode, body)
	}

	// B-1897: password TIDAK berubah karena tx dibatalkan utuh.
	var hashSesudah string
	if err := env.pool.QueryRow(ctx,
		`select password_hash from users where id = $1`, target).Scan(&hashSesudah); err != nil {
		t.Fatalf("baca hash sesudah: %v", err)
	}
	if hashSesudah != hashSebelum {
		t.Fatal("password berubah padahal pencabutan sesi gagal — tx tidak atomik (B-1897)")
	}

	var meta string
	err := env.pool.QueryRow(ctx,
		`select metadata::text from audit_logs
		  where action = 'force_reset_password' and resource_type = 'user' and resource_id = $1`,
		target).Scan(&meta)
	if err != nil {
		t.Fatalf("audit force_reset_password pada jalur gagal TIDAK ditemukan (B-271): %v", err)
	}
	if !strings.Contains(meta, `"pencabutan_sesi_gagal": true`) {
		t.Fatalf("metadata audit = %s, mau memuat pencabutan_sesi_gagal: true", meta)
	}
	if !strings.Contains(meta, `"sesi_tercabut": 0`) {
		t.Fatalf("metadata audit = %s, mau memuat sesi_tercabut: 0", meta)
	}
}
