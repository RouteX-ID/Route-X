package admin

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/gateway"
	"github.com/NexGen-X/Route-X/internal/security"
)

// TestB1248UjiModelMemakaiLantaiToken256 adalah pengunci B-1248 sisi
// handler uji model: permintaan uji TIDAK lagi dikirim dengan
// max_tokens=1. Pada model varian thinking (mis. claude-sonnet-5-5-medium
// via Antigravity), token thinking dihitung DI DALAM max_tokens, jadi
// anggaran 1 token habis untuk thinking dan kandidat kembali hanya
// berisi part thought/thoughtSignature tanpa teks — penjaga kekosongan
// B-298 lalu menolaknya sebagai 502 walau model sebenarnya sehat.
// Lantai uji kini 256: cukup bagi model thinking menyelesaikan
// thinking singkat dan menghasilkan teks, tetap sepele sebagai biaya
// diagnostik.
func TestB1248UjiModelMemakaiLantaiToken256(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	prefiks, err := security.ParsePrivateAddrs([]string{"127.0.0.1", "::1"})
	if err != nil {
		t.Fatalf("ParsePrivateAddrs: %v", err)
	}
	provRepo := upstream.NewProviderRepo(env.pool)
	credRepo, err := upstream.NewCredentialRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("buat repo kredensial: %v", err)
	}
	env.handlers.factory = gateway.NewFactory(credRepo, nil,
		security.SSRFPolicy{AllowHTTP: true, AllowedPrivateAddrs: prefiks},
		slog.New(slog.DiscardHandler))

	// Upstream penangkap: merekam body permintaan uji apa adanya.
	var mu sync.Mutex
	var terkirim []byte
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		mu.Lock()
		terkirim = b
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprint(w, `{"id":"chatcmpl-uji","object":"chat.completion","created":1,"model":"model-uji","choices":[{"index":0,"message":{"role":"assistant","content":"pong"},"finish_reason":"stop"}],"usage":{"prompt_tokens":7,"completion_tokens":1,"total_tokens":8}}`)
	}))
	defer srv.Close()

	prov, err := provRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "b1248-lantai-token", DisplayName: "b1248-lantai-token", Kind: "openai", BaseURL: srv.URL,
	})
	if err != nil {
		t.Fatalf("buat provider: %v", err)
	}
	if _, err := credRepo.Create(ctx, upstream.CreateCredentialParams{
		ProviderID: prov.ID, Label: "kunci-uji", Secret: security.Secret("GANTI_kunci_uji_b1248"),
	}); err != nil {
		t.Fatalf("buat kredensial: %v", err)
	}

	res, raw := c.do(http.MethodPost, "/api/admin/upstreams/providers/"+prov.ID+"/test-model",
		map[string]any{"model": "model-uji"}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("uji model: status %d (body %s)", res.StatusCode, raw)
	}

	mu.Lock()
	body := terkirim
	mu.Unlock()
	if len(body) == 0 {
		t.Fatalf("upstream tidak menerima permintaan uji apa pun")
	}
	var wire struct {
		MaxTokens *int `json:"max_tokens"`
	}
	if err := json.Unmarshal(body, &wire); err != nil {
		t.Fatalf("urai body permintaan uji: %v (body %s)", err, body)
	}
	if wire.MaxTokens == nil {
		t.Fatalf("permintaan uji tidak membawa max_tokens sama sekali (body %s)", body)
	}
	if *wire.MaxTokens == 1 {
		t.Fatalf("permintaan uji masih memakai max_tokens=1 — cacat B-1248 (anggaran habis untuk thinking)")
	}
	if *wire.MaxTokens != 256 {
		t.Fatalf("max_tokens permintaan uji = %d, mau lantai 256 (B-1248)", *wire.MaxTokens)
	}
}
