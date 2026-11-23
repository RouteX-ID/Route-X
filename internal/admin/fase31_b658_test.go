package admin

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"

	"github.com/NexGen-X/Route-X/internal/cache"
	"github.com/NexGen-X/Route-X/internal/config"
	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
	"github.com/NexGen-X/Route-X/internal/gateway"
	"github.com/NexGen-X/Route-X/internal/security"
)

// FASE 31 — B-658: handler aksi ulangan terakhir yang belum jujur
// (keluarga B-648, bukti Putaran Bersih #18 W3-K2 + probe wajib
// resetCircuitBreaker).
//
// Pola yang dikunci (preseden B-648 unlockUser): ulangan atas
// keadaan yang sudah final tetap 200 idempoten, tetapi TANPA
// audit baru — audit hanya lahir dari perubahan keadaan
// sungguhan, supaya jejak audit tidak tercemar peristiwa semu
// yang tak bisa dibedakan dari tindakan nyata.

// TestFase31B658RevokeSessionBerulangTanpaAuditSemu mengunci
// revokeSession: repo Sessions.Revoke memakai
// coalesce(revoked_at, now()) dan hanya memeriksa keberadaan
// baris, jadi handler lama mengaudit SETIAP ulangan.
func TestFase31B658RevokeSessionBerulangTanpaAuditSemu(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)
	ctx := context.Background()

	sessionsRepo := identity.NewSessions(env.pool)
	sesi, err := sessionsRepo.Create(ctx, identity.NewSession{
		UserID:    env.viewerUser.ID,
		UserAgent: "uji-b658",
	})
	if err != nil {
		t.Fatalf("buat sesi sasaran: %v", err)
	}

	jumlahAudit := func() int {
		t.Helper()
		var n int
		if err := env.pool.QueryRow(ctx, `SELECT count(*) FROM audit_logs
			WHERE action = 'revoke' AND resource_type = 'session' AND resource_id = $1`, sesi.ID).Scan(&n); err != nil {
			t.Fatalf("membaca audit log: %v", err)
		}
		return n
	}

	// Pencabutan #1 (sesi aktif sungguhan) → 200 + tepat satu audit.
	res, body := client.do(http.MethodDelete, "/api/admin/access/sessions/"+sesi.ID, nil, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("DELETE sesi #1 status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if n := jumlahAudit(); n != 1 {
		t.Fatalf("audit sesudah pencabutan #1 = %d, mau 1", n)
	}
	var revokedAt *time.Time
	if err := env.pool.QueryRow(ctx, `SELECT revoked_at FROM sessions WHERE id = $1`, sesi.ID).Scan(&revokedAt); err != nil || revokedAt == nil {
		t.Fatalf("sesi tidak tercabut di DB: revoked_at=%v err=%v", revokedAt, err)
	}

	// Pencabutan #2/#3 atas sesi yang SUDAH tercabut → tetap 200
	// idempoten, tetapi audit tidak bertambah dan revoked_at
	// pertama tidak bergerak.
	for i := 2; i <= 3; i++ {
		res, body = client.do(http.MethodDelete, "/api/admin/access/sessions/"+sesi.ID, nil, true)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("DELETE sesi #%d status = %d, mau 200 (body: %s)", i, res.StatusCode, body)
		}
		if n := jumlahAudit(); n != 1 {
			t.Errorf("audit sesudah pencabutan #%d = %d, mau tetap 1 (audit semu)", i, n)
		}
	}
	var revokedAt2 *time.Time
	if err := env.pool.QueryRow(ctx, `SELECT revoked_at FROM sessions WHERE id = $1`, sesi.ID).Scan(&revokedAt2); err != nil {
		t.Fatalf("baca ulang revoked_at: %v", err)
	}
	if !revokedAt2.Equal(*revokedAt) {
		t.Errorf("revoked_at bergerak oleh ulangan: %v → %v", *revokedAt, *revokedAt2)
	}

	// Sesi yang benar-benar tidak ada tetap 404 jujur.
	res, _ = client.do(http.MethodDelete, "/api/admin/access/sessions/11111111-1111-4111-8111-111111111111", nil, true)
	if res.StatusCode != http.StatusNotFound {
		t.Errorf("DELETE sesi tak-ada status = %d, mau 404", res.StatusCode)
	}
}

// TestFase31B658ResetCircuitBreakerBerulang adalah PROBE WAJIB
// B-658 atas resetCircuitBreaker dengan Redis yang benar-benar
// melayani protokol Redis: TEST_REDIS_URL menunjuk Redis nyata
// (probe Fase 31: Redis 8.2.2 lokal); tanpa env itu, miniredis
// berdiri pada jalur cache.Connect yang sama seperti test
// gateway. Temuan probe: reset pertama atas breaker terbuka
// adalah perubahan sungguhan (audit 1); reset ulangan — dan
// reset atas pasangan yang tidak pernah terbuka — tidak
// mengubah apa pun di Redis, jadi audit ulangan adalah audit
// semu sekeluarga B-648.
func TestFase31B658ResetCircuitBreakerBerulang(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	logger := slog.New(slog.DiscardHandler)

	redisURL := os.Getenv("TEST_REDIS_URL")
	if redisURL == "" {
		mr := miniredis.RunT(t)
		redisURL = "redis://" + mr.Addr()
	}
	rdb, err := cache.Connect(ctx, &config.Config{
		AppEnv:   config.EnvDevelopment,
		RedisURL: security.Secret(redisURL),
	}, logger)
	if err != nil {
		t.Fatalf("cache.Connect ke %s: %v", redisURL, err)
	}
	t.Cleanup(func() { _ = rdb.Close() })
	if err := rdb.Client().Ping(ctx).Err(); err != nil {
		t.Fatalf("Redis tidak menjawab PING (%s): %v", redisURL, err)
	}

	brk := gateway.NewBreaker(rdb, gateway.BreakerConfig{
		FailureThreshold: 0.5,
		MinSamples:       2,
		Window:           time.Minute,
		OpenDuration:     5 * time.Minute,
		HalfOpenProbes:   1,
	}, logger)
	env.handlers.redis = rdb.Client()
	env.handlers.breaker = brk

	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	provider, model := "prov-b658", "model-b658"
	serverKey := cache.CircuitBreakerKey(provider, model)

	// Buka breaker secara sungguhan lewat jalur Record produksi.
	for i := 0; i < 2; i++ {
		if err := brk.Record(ctx, provider, model, false); err != nil {
			t.Fatalf("Record kegagalan #%d: %v", i+1, err)
		}
	}
	if n, err := rdb.Client().Exists(ctx, serverKey).Result(); err != nil || n == 0 {
		t.Fatalf("kunci breaker tidak ada di Redis sesudah dibuka: n=%d err=%v", n, err)
	}

	jumlahAudit := func() int {
		t.Helper()
		var n int
		if err := env.pool.QueryRow(ctx, `SELECT count(*) FROM audit_logs
			WHERE action = 'reset' AND resource_type = 'circuit_breaker' AND resource_id = $1`, serverKey).Scan(&n); err != nil {
			t.Fatalf("membaca audit log: %v", err)
		}
		return n
	}
	reset := func(p, m string) {
		t.Helper()
		res, body := client.do(http.MethodPost, "/api/admin/gateway/circuit-breakers/reset", map[string]any{
			"provider_id": p,
			"model":       m,
		}, true)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("POST reset %s/%s status = %d, mau 200 (body: %s)", p, m, res.StatusCode, body)
		}
	}

	// Reset #1: keadaan berubah (kunci terhapus) → tepat 1 audit.
	reset(provider, model)
	if n, err := rdb.Client().Exists(ctx, serverKey).Result(); err != nil || n != 0 {
		t.Fatalf("kunci breaker masih ada sesudah reset #1: n=%d err=%v", n, err)
	}
	if n := jumlahAudit(); n != 1 {
		t.Fatalf("audit sesudah reset #1 = %d, mau 1", n)
	}

	// Reset #2/#3: tidak ada yang berubah di Redis → tetap 200,
	// audit tidak bertambah.
	for i := 2; i <= 3; i++ {
		reset(provider, model)
		if n := jumlahAudit(); n != 1 {
			t.Errorf("audit sesudah reset #%d = %d, mau tetap 1 (audit semu)", i, n)
		}
	}

	// Reset atas pasangan yang TIDAK PERNAH terbuka: 200 jujur
	// tanpa audit — tidak ada keadaan yang diubah.
	reset("prov-b658-asing", "model-asing")
	var nAsing int
	if err := env.pool.QueryRow(ctx, `SELECT count(*) FROM audit_logs
		WHERE action = 'reset' AND resource_type = 'circuit_breaker' AND resource_id = $1`,
		cache.CircuitBreakerKey("prov-b658-asing", "model-asing")).Scan(&nAsing); err != nil {
		t.Fatalf("membaca audit asing: %v", err)
	}
	if nAsing != 0 {
		t.Errorf("audit untuk reset tanpa keadaan = %d, mau 0", nAsing)
	}

	fmt.Println("probe resetCircuitBreaker selesai pada", redisURL)
}
