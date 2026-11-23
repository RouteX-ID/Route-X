package admin

import (
	"net/http"
	"strings"
	"testing"
)

// B-1436 (Putaran Bersih Logika #38, K38-04): mapRepoError kini punya
// cabang pesan untuk constraint routing_rules_* — penolakan rentang
// aturan routing menyebut field dan rentangnya seperti keluarga
// provider/budget/filter, bukan pesan generik tanpa nama field.
// Kontrol positif di dalam tes yang sama wajib tetap lulus.

func TestB1436RoutingRentangPesanMenyebutField(t *testing.T) {
	env := setupTestEnv(t)
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	// Kontrol positif 1: aturan sah (backoff di dalam rentang) → 201.
	res, body := c.do(http.MethodPost, "/api/admin/gateway/routing-rules", map[string]any{
		"name": "pb38-kontrol", "strategy": "priority", "backoff_ms": 500,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("kontrol aturan sah: status %d, mau 201 (body %s)", res.StatusCode, body)
	}

	// Kontrol positif 2: keluarga provider menyebut field-nya —
	// weight 0 pada provider ditolak dengan pesan yang menyebut bobot.
	res, body = c.do(http.MethodPost, "/api/admin/upstreams/providers", map[string]any{
		"name": "pb38prov", "display_name": "PB38 Prov", "kind": "openai_compatible",
		"base_url": "https://api.contoh.invalid/v1", "weight": 0,
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "bobot provider") {
		t.Fatalf("kontrol provider weight 0: status %d, mau 400 menyebut bobot provider (body %s)", res.StatusCode, body)
	}

	// Kandidat: backoff_ms di luar rentang DB (0..60000) harus ditolak
	// 400 dengan pesan yang menyebut field backoff_ms / rentangnya.
	res, body = c.do(http.MethodPost, "/api/admin/gateway/routing-rules", map[string]any{
		"name": "pb38-backoff", "strategy": "priority", "backoff_ms": 60001,
	}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("backoff_ms 60001: status %d, mau 400 (body %s)", res.StatusCode, body)
	}
	if !strings.Contains(string(body), "backoff") {
		t.Errorf("backoff_ms 60001: pesan tidak menyebut field backoff (body %s) — operator tidak tahu field mana yang salah", body)
	}

	// Kandidat kembar: failure_threshold di luar rentang DB (1..1000).
	res, body = c.do(http.MethodPost, "/api/admin/gateway/routing-rules", map[string]any{
		"name": "pb38-threshold", "strategy": "priority", "failure_threshold": 1001,
	}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("failure_threshold 1001: status %d, mau 400 (body %s)", res.StatusCode, body)
	}
	if !strings.Contains(string(body), "failure_threshold") && !strings.Contains(string(body), "ambang") {
		t.Errorf("failure_threshold 1001: pesan tidak menyebut field/ambang (body %s)", body)
	}
}

// --- K38B-02: avatar_url sesi OAuth dibaca klien, tak pernah diterbitkan --
// web/src/types/index.ts OAuthSession.avatar_url dibaca
// CredentialsTab.tsx:866-868 untuk merender <img> avatar akun Google.
// Tipe produksi yang benar-benar diserialkan handler daftar sesi,
// upstream.OAuthSessionMeta, tidak punya field itu sama sekali (dan
// tidak ada sumber avatar di seluruh backend Go), jadi cabang <img>
// mati permanen dan UI selalu jatuh ke huruf awal email.
