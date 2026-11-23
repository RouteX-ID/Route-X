package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
)

// ---------------------------------------------------------------------------
// B-1252 — attempts delivery webhook terbaca lewat API deliveries
// ---------------------------------------------------------------------------
//
// Temuan kampanye T1-F09: GET deliveries/detail mengembalikan attempts=None
// pada saat retry demonstrably terjadi, karena nama yang terpapar hanya
// "attempt_count" sedangkan konsumen membaca "attempts". Uji ini menanam
// delivery yang SUDAH retry (attempt_count=3, sempat gagal lalu terkirim)
// dan mengasersi kedua nama field hadir dengan nilai yang sama pada
// endpoint detail maupun daftar.

func TestDeliveryAttemptsTerbacaB1252(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	res, body := c.do(http.MethodPost, "/api/admin/automation/webhooks", map[string]any{
		"name": "webhook-b1252", "url": "https://example.com/hooks",
		"events": []string{"provider.unhealthy"}, "secret": "whsec_rahasia_uji_b1252_panjang",
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat webhook: status %d, body %s", res.StatusCode, body)
	}
	var wh WebhookDTO
	if err := json.Unmarshal(body, &wh); err != nil {
		t.Fatalf("urai webhook: %v", err)
	}

	// Delivery yang sudah melewati retry: 3 percobaan, berakhir terkirim.
	var deliveryID int64
	if err := env.pool.QueryRow(ctx, `
		insert into webhook_deliveries (webhook_id, event, payload, status, attempt_count, delivered_at)
		values ($1::uuid, 'provider.unhealthy', '{"kunci":"nilai"}'::jsonb, 'delivered', 3, now())
		returning id`, wh.ID).Scan(&deliveryID); err != nil {
		t.Fatalf("tanam delivery: %v", err)
	}

	asersi := func(label string, mentah []byte) {
		t.Helper()
		var m map[string]any
		if err := json.Unmarshal(mentah, &m); err != nil {
			t.Fatalf("%s: urai JSON: %v", label, err)
		}
		if got, ok := m["attempts"]; !ok || got != float64(3) {
			t.Errorf("%s: attempts = %v (hadir=%v), mau 3", label, got, ok)
		}
		if got, ok := m["attempt_count"]; !ok || got != float64(3) {
			t.Errorf("%s: attempt_count = %v (hadir=%v), mau 3", label, got, ok)
		}
	}

	// Detail per ID delivery.
	res, body = c.do(http.MethodGet, "/api/admin/automation/deliveries/"+itoa64(deliveryID), nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("GET delivery: status %d, body %s", res.StatusCode, body)
	}
	asersi("detail", body)

	// Daftar per webhook.
	res, body = c.do(http.MethodGet, "/api/admin/automation/webhooks/"+wh.ID+"/deliveries", nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("GET daftar delivery: status %d, body %s", res.StatusCode, body)
	}
	var daftar struct {
		Items []json.RawMessage `json:"items"`
	}
	if err := json.Unmarshal(body, &daftar); err != nil {
		t.Fatalf("urai daftar: %v", err)
	}
	if len(daftar.Items) != 1 {
		t.Fatalf("daftar delivery = %d item, mau 1", len(daftar.Items))
	}
	asersi("daftar", daftar.Items[0])
}
