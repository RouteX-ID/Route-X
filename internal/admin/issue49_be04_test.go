package admin

// issue49_be04_test.go — pengunci BE-04 (issue #49) + temuan Neon
// ronde 1 PR #51 butir 6: restore kini menjalankan invalidasi
// pendamping yang sama dengan reset pabrik (breaker, penghitung
// batas laju, kunci kuota) di samping siraman cache respons, dan
// kegagalan masing-masing bernama — bendera metadata audit +
// potongan peringatan respons yang tergabung.

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/alicebob/miniredis/v2"

	"github.com/NexGen-X/Route-X/internal/cache"
	"github.com/NexGen-X/Route-X/internal/config"
	"github.com/NexGen-X/Route-X/internal/gateway"
	"github.com/NexGen-X/Route-X/internal/responsecache"
	"github.com/NexGen-X/Route-X/internal/security"
)

func TestBE04RestoreInvalidasiPendampingBernamaSaatRedisMati(t *testing.T) {
	env := siapkanLingkunganRestore(t)

	// Satu Redis bersama untuk cache respons, breaker, dan klien
	// handler — satu suntikan galat menjatuhkan keempat invalidasi.
	mr := miniredis.RunT(t)
	rdb, err := cache.Connect(context.Background(), &config.Config{
		AppEnv:   config.EnvDevelopment,
		RedisURL: security.Secret("redis://" + mr.Addr()),
	}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatalf("cache.Connect: %v", err)
	}
	t.Cleanup(func() { _ = rdb.Close() })
	env.handler.responseCache = responsecache.NewEngine(rdb, slog.New(slog.DiscardHandler))
	env.handler.redis = rdb.Client()
	env.handler.breaker = gateway.NewBreaker(rdb, gateway.BreakerConfig{}, slog.New(slog.DiscardHandler))

	env.tanamPenanda("AWAL")
	req := httptest.NewRequest(http.MethodPost, "/api/admin/system/backup/export?format=sql", nil)
	recExp := httptest.NewRecorder()
	env.handler.exportDatabaseSQL(recExp, req)
	if recExp.Code != http.StatusOK {
		t.Fatalf("ekspor status = %d. body: %s", recExp.Code, recExp.Body.String())
	}

	mr.SetError("ERR redis tidak tersedia (suntikan uji BE-04)")

	rec := env.panggilRestore("routex_backup.sql", recExp.Body.Bytes())
	if rec.Code != http.StatusOK {
		t.Fatalf("restore status = %d, mau 200 (restore-nya sendiri berhasil). body: %s",
			rec.Code, rec.Body.String())
	}
	body := rec.Body.String()
	for _, frasa := range []string{
		"response cache gagal dikosongkan",
		"pemutus sirkuit gagal direset",
		"batas laju gagal dibersihkan",
		"kuota upstream gagal dibersihkan",
	} {
		if !strings.Contains(body, frasa) {
			t.Errorf("peringatan restore tidak menamai %q. body: %s", frasa, body)
		}
	}

	mr.SetError("")
	metadata := metadataAuditRestoreTerbaru(t, env)
	for _, bendera := range []string{
		`"cache_flush_failed": true`,
		`"breaker_reset_failed": true`,
		`"rate_limit_flush_failed": true`,
		`"quota_key_flush_failed": true`,
	} {
		if !strings.Contains(metadata, bendera) {
			t.Errorf("metadata audit restore tidak mencatat %s. metadata: %s", bendera, metadata)
		}
	}
}
