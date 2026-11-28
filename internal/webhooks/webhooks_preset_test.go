package webhooks

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/security"
)

const tokenBotUji = "123456789:AAE_abcdefghijklmnopqrstuvwxyz0123456789"

// TestIntegrationPresetCreate membuktikan jalur buat per kind: telegram
// menyusun URL dari token + secret terbit otomatis; discord tanpa secret
// diterima; penolakan per field menyebut masalahnya.
func TestIntegrationPresetCreate(t *testing.T) {
	pool, cipher := testPool(t)
	ctx := context.Background()
	r := NewRepo(pool)

	t.Run("telegram lengkap tanpa secret", func(t *testing.T) {
		wh, err := r.Create(ctx, CreateWebhookParams{
			Name:       "preset-telegram-uji",
			Kind:       KindTelegram,
			BotToken:   tokenBotUji,
			Config:     json.RawMessage(`{"chat_id":"-1001234567890"}`),
			Events:     []string{"provider.unhealthy"},
			Cipher:     cipher,
			Enabled:    true,
			MaxRetries: 3,
			TimeoutMS:  5000,
			SSRFPolicy: policyLoopbackUji(),
		})
		if err != nil {
			t.Fatalf("Create telegram: %v", err)
		}
		t.Cleanup(func() { _ = r.Delete(ctx, wh.ID) })
		if wh.Kind != KindTelegram {
			t.Errorf("kind tersimpan %q, mau telegram", wh.Kind)
		}
		if wh.URL != SusunURLTelegram(tokenBotUji) {
			t.Errorf("URL harus disusun dari token, dapat %q", wh.URL)
		}
		var cfg ConfigTelegram
		if err := json.Unmarshal(wh.Config, &cfg); err != nil || cfg.ChatID != "-1001234567890" {
			t.Errorf("config tersimpan salah: %s (%v)", wh.Config, err)
		}
		// Secret preset dibangkitkan server: ciphertext terdekripsi ke
		// nilai non-kosong dan masked hint terbentuk.
		plain, err := cipher.Decrypt(wh.SecretCiphertext, security.WebhookAAD(wh.ID))
		if err != nil || len(plain) < 32 {
			t.Errorf("secret otomatis tidak sah: len=%d err=%v", len(plain), err)
		}
		if wh.MaskedHint == "" {
			t.Errorf("masked hint harus terbentuk dari secret otomatis")
		}
	})

	t.Run("discord tanpa secret diterima", func(t *testing.T) {
		wh, err := r.Create(ctx, CreateWebhookParams{
			Name:       "preset-discord-uji",
			Kind:       KindDiscord,
			URL:        "https://discord.com/api/webhooks/123456789012345678/token-rahasia",
			Config:     json.RawMessage(`{"username":"Route-X"}`),
			Events:     []string{"budget.exceeded"},
			Cipher:     cipher,
			Enabled:    true,
			MaxRetries: 3,
			TimeoutMS:  5000,
			SSRFPolicy: policyLoopbackUji(),
		})
		if err != nil {
			t.Fatalf("Create discord: %v", err)
		}
		t.Cleanup(func() { _ = r.Delete(ctx, wh.ID) })
		if wh.Kind != KindDiscord || !strings.Contains(string(wh.Config), "Route-X") {
			t.Errorf("discord tersimpan salah: kind=%q config=%s", wh.Kind, wh.Config)
		}
	})

	t.Run("penolakan per kind", func(t *testing.T) {
		kasus := []struct {
			nama string
			ubah func(p *CreateWebhookParams)
			muat string
		}{
			{"kind asing", func(p *CreateWebhookParams) { p.Kind = "myspace" }, "tidak dikenal"},
			{"telegram token rusak", func(p *CreateWebhookParams) {
				p.Kind = KindTelegram
				p.BotToken = "abc"
				p.Config = json.RawMessage(`{"chat_id":"1"}`)
			}, "token bot"},
			{"telegram tanpa chat_id", func(p *CreateWebhookParams) {
				p.Kind = KindTelegram
				p.BotToken = tokenBotUji
				p.Config = json.RawMessage(`{}`)
			}, "chat_id"},
			{"discord host asing", func(p *CreateWebhookParams) {
				p.Kind = KindDiscord
				p.URL = "https://example.com/api/webhooks/1/2"
			}, "discord.com"},
			{"slack bentuk salah", func(p *CreateWebhookParams) {
				p.Kind = KindSlack
				p.URL = "https://hooks.slack.com/bukan-services"
			}, "hooks.slack.com/services"},
			{"generic tetap wajib secret", func(p *CreateWebhookParams) { p.RawSecret = "" }, "secret"},
			{"token bot di generic", func(p *CreateWebhookParams) { p.BotToken = tokenBotUji }, "hanya berlaku"},
		}
		for _, k := range kasus {
			t.Run(k.nama, func(t *testing.T) {
				p := CreateWebhookParams{
					Name:       "preset-tolak-" + k.nama,
					URL:        "https://example.com/hooks",
					Events:     []string{"provider.unhealthy"},
					RawSecret:  "whsec_rahasia_uji_preset",
					Cipher:     cipher,
					Enabled:    true,
					MaxRetries: 3,
					TimeoutMS:  5000,
					SSRFPolicy: policyLoopbackUji(),
				}
				k.ubah(&p)
				if _, err := r.Create(ctx, p); err == nil {
					t.Fatalf("Create menerima kasus %q", k.nama)
				} else if !strings.Contains(err.Error(), k.muat) {
					t.Errorf("pesan error tidak menyebut %q: %v", k.muat, err)
				}
			})
		}
	})
}

// TestIntegrationPresetUpdate membuktikan ubah config + rotasi token bot
// pada webhook telegram, dan penolakan config pada kind yang salah.
func TestIntegrationPresetUpdate(t *testing.T) {
	pool, cipher := testPool(t)
	ctx := context.Background()
	r := NewRepo(pool)

	wh, err := r.Create(ctx, CreateWebhookParams{
		Name:       "preset-telegram-ubah",
		Kind:       KindTelegram,
		BotToken:   tokenBotUji,
		Config:     json.RawMessage(`{"chat_id":"111"}`),
		Events:     []string{"provider.unhealthy"},
		Cipher:     cipher,
		Enabled:    true,
		MaxRetries: 3,
		TimeoutMS:  5000,
		SSRFPolicy: policyLoopbackUji(),
	})
	if err != nil {
		t.Fatalf("Create telegram: %v", err)
	}
	t.Cleanup(func() { _ = r.Delete(ctx, wh.ID) })

	cfgBaru := json.RawMessage(`{"chat_id":"@kanalpublik"}`)
	diubah, err := r.Update(ctx, wh.ID, UpdateWebhookParams{Config: &cfgBaru, SSRFPolicy: policyLoopbackUji()})
	if err != nil {
		t.Fatalf("Update config: %v", err)
	}
	var cfg ConfigTelegram
	if err := json.Unmarshal(diubah.Config, &cfg); err != nil || cfg.ChatID != "@kanalpublik" {
		t.Errorf("config sesudah ubah salah: %s", diubah.Config)
	}

	tokenBaru := "987654321:AAE_abcdefghijklmnopqrstuvwxyz0123456789"
	diubah, err = r.Update(ctx, wh.ID, UpdateWebhookParams{BotToken: tokenBaru, SSRFPolicy: policyLoopbackUji()})
	if err != nil {
		t.Fatalf("Update token: %v", err)
	}
	if diubah.URL != SusunURLTelegram(tokenBaru) {
		t.Errorf("URL sesudah rotasi token salah: %q", diubah.URL)
	}

	// Token bot pada webhook generic ditolak.
	g, err := r.Create(ctx, CreateWebhookParams{
		Name: "preset-generic-ubah", URL: "https://example.com/hooks",
		Events: []string{"provider.unhealthy"}, RawSecret: "whsec_rahasia_uji_preset",
		Cipher: cipher, Enabled: true, MaxRetries: 3, TimeoutMS: 5000, SSRFPolicy: policyLoopbackUji(),
	})
	if err != nil {
		t.Fatalf("Create generic: %v", err)
	}
	t.Cleanup(func() { _ = r.Delete(ctx, g.ID) })
	if _, err := r.Update(ctx, g.ID, UpdateWebhookParams{BotToken: tokenBaru, SSRFPolicy: policyLoopbackUji()}); err == nil {
		t.Errorf("token bot pada generic harus ditolak")
	}
	// URL mentah pada webhook telegram ditolak (harus lewat token).
	urlMentah := "https://example.com/apa"
	if _, err := r.Update(ctx, wh.ID, UpdateWebhookParams{URL: &urlMentah, SSRFPolicy: policyLoopbackUji()}); err == nil {
		t.Errorf("URL mentah pada telegram harus ditolak")
	}
}

// TestDispatcherPingPresetRender membuktikan Ping merender body khas
// platform (bukan dump JSON) dan URL discord membawa wait=true.
func TestDispatcherPingPresetRender(t *testing.T) {
	pool, cipher := testPool(t)
	r := NewRepo(pool)

	var reqURL string
	var reqBody []byte
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		reqURL = req.URL.String()
		reqBody, _ = io.ReadAll(req.Body)
		w.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(srv.Close)

	buat := func(id, kind, url string, config json.RawMessage) *Webhook {
		ct, err := cipher.Encrypt([]byte("whsec_rahasia_uji_ping"), security.WebhookAAD(id))
		if err != nil {
			t.Fatalf("Encrypt: %v", err)
		}
		return &Webhook{
			ID: id, Name: "uji-ping", Kind: kind, URL: url, Config: config,
			SecretCiphertext: ct, Enabled: true, TimeoutMS: 5000,
		}
	}

	disp := NewDispatcher(r, cipher, srv.Client(), policyLoopbackUji(), nil)

	t.Run("discord", func(t *testing.T) {
		wh := buat("11111111-1111-4111-8111-111111111111", KindDiscord,
			srv.URL+"/api/webhooks/123/token", json.RawMessage(`{}`))
		code, _, err := disp.Ping(context.Background(), wh)
		if err != nil || code != 200 {
			t.Fatalf("Ping discord: code=%d err=%v", code, err)
		}
		if !strings.Contains(reqURL, "wait=true") {
			t.Errorf("URL terkirim harus membawa wait=true: %q", reqURL)
		}
		var pesan map[string]any
		if err := json.Unmarshal(reqBody, &pesan); err != nil {
			t.Fatalf("body ping discord bukan JSON: %v", err)
		}
		if _, ada := pesan["embeds"]; !ada {
			t.Errorf("body ping discord harus berisi embeds, dapat %s", reqBody)
		}
		if strings.Contains(string(reqBody), "```json") {
			t.Errorf("body ping tidak boleh dump JSON mentah")
		}
	})

	t.Run("telegram", func(t *testing.T) {
		wh := buat("22222222-2222-4222-8222-222222222222", KindTelegram,
			srv.URL+"/bot123456:token/sendMessage", json.RawMessage(`{"chat_id":"-100999"}`))
		code, _, err := disp.Ping(context.Background(), wh)
		if err != nil || code != 200 {
			t.Fatalf("Ping telegram: code=%d err=%v", code, err)
		}
		var pesan map[string]any
		if err := json.Unmarshal(reqBody, &pesan); err != nil {
			t.Fatalf("body ping telegram bukan JSON: %v", err)
		}
		if pesan["chat_id"] != float64(-100999) || pesan["parse_mode"] != "HTML" {
			t.Errorf("body ping telegram salah: %s", reqBody)
		}
		if !strings.Contains(pesan["text"].(string), "Uji Koneksi Webhook") {
			t.Errorf("teks ping telegram harus judul uji koneksi: %s", reqBody)
		}
	})

	t.Run("slack", func(t *testing.T) {
		wh := buat("33333333-3333-4333-8333-333333333333", KindSlack,
			srv.URL+"/services/T012AB34CD/B056EF78GH/tokenuji", json.RawMessage(`{}`))
		code, _, err := disp.Ping(context.Background(), wh)
		if err != nil || code != 200 {
			t.Fatalf("Ping slack: code=%d err=%v", code, err)
		}
		var pesan map[string]any
		if err := json.Unmarshal(reqBody, &pesan); err != nil {
			t.Fatalf("body ping slack bukan JSON: %v", err)
		}
		if _, ada := pesan["blocks"]; !ada {
			t.Errorf("body ping slack harus berisi blocks Block Kit, dapat %s", reqBody)
		}
		if teks, _ := pesan["text"].(string); !strings.Contains(teks, "Uji Koneksi Webhook") {
			t.Errorf("text fallback ping slack harus memuat judul uji: %s", reqBody)
		}
	})
}

// TestDispatcherDispatchPresetAbandoned membuktikan cabang terminal
// dispatcher: config telegram tersimpan tanpa chat_id (keadaan korup /
// baris lama yang tidak terklasifikasi sempurna) membuat RenderTujuan
// gagal dan delivery ditandai abandoned — bukan retry buta selamanya
// (temuan Neon PR #27 ronde 2 butir 8).
func TestDispatcherDispatchPresetAbandoned(t *testing.T) {
	pool, cipher := testPool(t)
	r := NewRepo(pool)
	ctx := context.Background()

	wh, err := r.Create(ctx, CreateWebhookParams{
		Name:       "preset-telegram-korup",
		Kind:       KindTelegram,
		BotToken:   "123456789:AAE_abcdefghijklmnopqrstuvwxyz0123456789",
		Config:     json.RawMessage(`{"chat_id":"-100999"}`),
		Events:     []string{"provider.unhealthy"},
		Cipher:     cipher,
		Enabled:    true,
		TimeoutMS:  5000,
		SSRFPolicy: policyLoopbackUji(),
	})
	if err != nil {
		t.Fatalf("Create webhook telegram: %v", err)
	}
	t.Cleanup(func() { _ = r.Delete(ctx, wh.ID) })

	// Rusak config langsung di basis data (meniru baris lama/korup).
	if _, err := pool.Exec(ctx, `update webhooks set config = '{}'::jsonb where id = $1::uuid`, wh.ID); err != nil {
		t.Fatalf("rusak config: %v", err)
	}
	var deliveryID int64
	err = pool.QueryRow(ctx, `
		insert into webhook_deliveries (webhook_id, event, payload, status, next_attempt_at)
		values ($1::uuid, 'provider.unhealthy', '{"event":"provider.unhealthy"}'::jsonb, 'pending', now())
		returning id`, wh.ID).Scan(&deliveryID)
	if err != nil {
		t.Fatalf("sisip delivery: %v", err)
	}
	claimed, err := r.ClaimDue(ctx, "worker-uji-preset", 10)
	if err != nil {
		t.Fatalf("ClaimDue: %v", err)
	}
	var target *Delivery
	for _, d := range claimed {
		if d.ID == deliveryID {
			target = d
		}
	}
	if target == nil {
		t.Fatalf("delivery %d tidak ter-claim", deliveryID)
	}
	disp := NewDispatcher(r, cipher, nil, policyLoopbackUji(), nil)
	if err := disp.Dispatch(ctx, target); err != nil {
		t.Fatalf("Dispatch: %v", err)
	}
	d, err := r.GetDelivery(ctx, deliveryID)
	if err != nil {
		t.Fatalf("GetDelivery: %v", err)
	}
	if d.Status != StatusAbandoned {
		t.Errorf("status delivery = %q, mau %q (render gagal = terminal)", d.Status, StatusAbandoned)
	}
}
