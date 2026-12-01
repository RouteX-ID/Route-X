package admin

// issue49_be10_test.go — pengunci BE-10 (issue #49) di lapisan admin:
// rotasi kunci memindahkan budgets/rate_limits/routing_rules ke kunci
// pengganti (terkunci di repo keys), dan handler wajib menginvalidasi
// ketiga cache kebijakan + membersihkan counter Redis kunci lama —
// termasuk bila ID pada path URL berhuruf besar.

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"
	"testing"

	"github.com/alicebob/miniredis/v2"

	"github.com/NexGen-X/Route-X/internal/cache"
	"github.com/NexGen-X/Route-X/internal/config"
	"github.com/NexGen-X/Route-X/internal/router"
	"github.com/NexGen-X/Route-X/internal/security"
)

func buatKunciUjiBE10(t *testing.T, c *adminClient, nama string) string {
	t.Helper()
	res, b := c.do(http.MethodPost, "/api/admin/access/api-keys", map[string]any{"name": nama}, true)
	if res.StatusCode != http.StatusOK && res.StatusCode != http.StatusCreated {
		t.Fatalf("buat kunci: status = %d (body: %s)", res.StatusCode, b)
	}
	var dibuat struct {
		Key struct {
			ID string `json:"id"`
		} `json:"key"`
	}
	if err := json.Unmarshal(b, &dibuat); err != nil || dibuat.Key.ID == "" {
		t.Fatalf("urai kunci: %v %s", err, b)
	}
	return dibuat.Key.ID
}

func rotasiKunciUjiBE10(t *testing.T, c *adminClient, id string) string {
	t.Helper()
	res, b := c.do(http.MethodPost, "/api/admin/access/api-keys/"+id+"/rotate", nil, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("rotasi kunci: status = %d (body: %s)", res.StatusCode, b)
	}
	var hasil struct {
		Key struct {
			ID string `json:"id"`
		} `json:"key"`
	}
	if err := json.Unmarshal(b, &hasil); err != nil || hasil.Key.ID == "" {
		t.Fatalf("urai hasil rotasi: %v %s", err, b)
	}
	return hasil.Key.ID
}

func redisUjiBE10(t *testing.T, env *testEnv) *miniredis.Miniredis {
	t.Helper()
	mr := miniredis.RunT(t)
	rdb, err := cache.Connect(context.Background(), &config.Config{
		AppEnv:   config.EnvDevelopment,
		RedisURL: security.Secret("redis://" + mr.Addr()),
	}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatalf("cache.Connect: %v", err)
	}
	t.Cleanup(func() { _ = rdb.Close() })
	env.handlers.redis = rdb.Client()
	return mr
}

// TestBE10RotateInvalidasiCacheKebijakan membuktikan temuan Neon
// ronde 2 PR #52: jalur rotasi handler memanggil invalidasi ketiga
// cache kebijakan (anggaran, batas laju, aturan perutean) — bila satu
// panggilan terhapus, uji ini merah.
func TestBE10RotateInvalidasiCacheKebijakan(t *testing.T) {
	env := setupTestEnv(t)
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)
	ctx := context.Background()

	keyID := buatKunciUjiBE10(t, c, "Kunci BE-10 Cache")

	var model string
	if err := env.pool.QueryRow(ctx, "select id from models where model_id = 'gpt-5' limit 1").Scan(&model); err != nil {
		t.Fatalf("cari UUID model gpt-5: %v", err)
	}
	res, b := c.do(http.MethodPost, "/api/admin/gateway/routing-rules", map[string]any{
		"name":             "Aturan BE-10 Cache",
		"strategy":         "priority",
		"match_model_id":   model,
		"match_api_key_id": keyID,
		"pipeline":         pipelineValid,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat aturan: status = %d (body: %s)", res.StatusCode, b)
	}

	// Panaskan cache engine dengan keadaan pra-rotasi: aturan terikat
	// kunci lama. Tanpa pemanasan ini cache masih kosong dan uji buta
	// terhadap invalidasi yang hilang.
	if d := env.engine.Route(ctx, router.Request{ModelID: model, APIKeyID: keyID}, nil); d.Rule == nil {
		t.Fatal("aturan pra-rotasi tidak dikenali engine untuk kunci lama")
	}

	budgets := &cacheKebijakanPalsu{}
	rates := &cacheKebijakanPalsu{}
	env.handlers.budgetCache = budgets
	env.handlers.rateLimits = rates

	newID := rotasiKunciUjiBE10(t, c, keyID)

	if got := budgets.dipanggil.Load(); got < 1 {
		t.Errorf("invalidateBudgets terpanggil %d kali saat rotasi, mau >= 1", got)
	}
	if got := rates.dipanggil.Load(); got < 1 {
		t.Errorf("invalidateRateLimits terpanggil %d kali saat rotasi, mau >= 1", got)
	}
	// Cache aturan perutean terinvalidasi: engine segera mengenali
	// kunci pengganti dan tidak lagi mengenali kunci lama, tanpa
	// menunggu TTL 5 detik.
	if d := env.engine.Route(ctx, router.Request{ModelID: model, APIKeyID: newID}, nil); d.Rule == nil {
		t.Error("aturan hasil rotasi tidak dikenali engine untuk kunci pengganti")
	}
	if d := env.engine.Route(ctx, router.Request{ModelID: model, APIKeyID: keyID}, nil); d.Rule != nil {
		t.Error("engine masih mengenali aturan untuk kunci lama sesudah rotasi")
	}
}

// TestBE10RotateHurufBesarMembersihkanCounter membuktikan temuan Neon
// ronde 2 PR #52: rotasi yang dipanggil dengan UUID path berhuruf
// besar tetap membersihkan counter Redis kunci lama (yang tercatat
// dengan ID kanonik huruf kecil).
func TestBE10RotateHurufBesarMembersihkanCounter(t *testing.T) {
	env := setupTestEnv(t)
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	keyID := buatKunciUjiBE10(t, c, "Kunci BE-10 Kapital")
	mr := redisUjiBE10(t, env)
	counter := cache.Key(cache.NamespaceRateLimit, "apikey", keyID) + ":harian"
	mr.Set(counter, "321")

	rotasiKunciUjiBE10(t, c, strings.ToUpper(keyID))

	if mr.Exists(counter) {
		t.Errorf("counter %q lolos dari pembersihan saat rotasi dipanggil dengan UUID kapital (BE-10)", counter)
	}
}
