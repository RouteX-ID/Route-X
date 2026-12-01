package admin

// issue49_be11_test.go — pengunci BE-11 (issue #49): menonaktifkan
// kunci TIDAK boleh menghapus counter rate limit Redis miliknya.
// Kunci yang diaktifkan lagi memakai pengenal yang sama, jadi counter
// jendela berjalan adalah riwayat pemakaiannya; menghapusnya saat
// toggle memberi jendela kuota bersih di tengah periode berjalan.

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"testing"

	"github.com/alicebob/miniredis/v2"

	"github.com/NexGen-X/Route-X/internal/cache"
	"github.com/NexGen-X/Route-X/internal/config"
	"github.com/NexGen-X/Route-X/internal/security"
)

func TestBE11ToggleNonaktifTidakMenghapusCounter(t *testing.T) {
	env := setupTestEnv(t)
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	res, b := c.do(http.MethodPost, "/api/admin/access/api-keys", map[string]any{"name": "Kunci BE-11"}, true)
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
	keyID := dibuat.Key.ID

	// Redis miniredis sebagai redis handler + satu counter milik kunci.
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

	counter := cache.Key(cache.NamespaceRateLimit, "apikey", keyID) + ":harian"
	mr.Set(counter, "750")

	// Nonaktifkan kunci.
	res, b = c.do(http.MethodPost, "/api/admin/access/api-keys/"+keyID+"/toggle", map[string]any{"enabled": false}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("toggle nonaktif: status = %d (body: %s)", res.StatusCode, b)
	}
	if !mr.Exists(counter) {
		t.Errorf("counter %q ikut terhapus saat toggle nonaktif — kuota jendela berjalan hilang (BE-11)", counter)
	}
	if got, err := mr.Get(counter); err != nil || got != "750" {
		t.Errorf("nilai counter = %q (err %v), mau tetap 750", got, err)
	}

	// Siklus penuh (temuan Neon ronde 1 PR #52): aktifkan kembali —
	// counter jendela berjalan wajib tetap utuh 750, bukan lahir
	// ulang dari nol, karena pengenal kuncinya sama.
	res, b = c.do(http.MethodPost, "/api/admin/access/api-keys/"+keyID+"/toggle", map[string]any{"enabled": true}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("toggle aktif kembali: status = %d (body: %s)", res.StatusCode, b)
	}
	if got, err := mr.Get(counter); err != nil || got != "750" {
		t.Errorf("nilai counter sesudah aktif kembali = %q (err %v), mau tetap 750", got, err)
	}
}
