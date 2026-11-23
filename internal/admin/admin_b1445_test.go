package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"net/netip"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
)

// B-1445 (Putaran Bersih Logika #38, K38-13): baris DAFTAR /requests
// kini menerbitkan client_ip/error_message/provider_id/model_id —
// TrafficRowDTO + rowColumns List membawanya, sama seperti yang sudah
// lama diterbitkan endpoint detail untuk admin yang sama. Spek ini
// mengunci perilaku baru itu (dan kontrol detailnya).

func TestB1445ListRequestsClientIPDanErrorMessage(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)

	ctx := context.Background()
	tr := traffic.New(env.pool)
	ip := netip.MustParseAddr("203.0.113.7")
	pesan := "upstream meledak pb38"
	id, _, err := tr.Insert(ctx, traffic.Record{
		RequestID:      "pb38-wd-req-1",
		Method:         "POST",
		Endpoint:       "/v1/chat/completions",
		RequestedModel: "model-uji-pb38",
		StatusCode:     500,
		ErrorMessage:   &pesan,
		ClientIP:       &ip,
	})
	if err != nil {
		t.Fatalf("insert request: %v", err)
	}

	// Kontrol positif: endpoint DETAIL menerbitkan kedua bidang untuk
	// baris yang sama persis — datanya ada dan kontrak detail jujur.
	res, body := client.do(http.MethodGet, "/api/admin/requests/"+id, nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("kontrol detail request: status %d (body %s)", res.StatusCode, body)
	}
	var detail map[string]any
	if err := json.Unmarshal(body, &detail); err != nil {
		t.Fatalf("urai detail: %v", err)
	}
	if detail["client_ip"] != "203.0.113.7" {
		t.Fatalf("kontrol detail client_ip = %v, mau 203.0.113.7", detail["client_ip"])
	}
	if detail["error_message"] != pesan {
		t.Fatalf("kontrol detail error_message = %v, mau %q", detail["error_message"], pesan)
	}

	// Perilaku benar yang ditegaskan: baris DAFTAR yang dibaca halaman
	// Requests (tipe RequestLog menyatakan client_ip sebagai string wajib
	// dan inspector membaca error_message dari baris yang sama) memuat
	// kedua bidang itu — klien web tidak pernah memanggil endpoint detail.
	res, body = client.do(http.MethodGet, "/api/admin/requests?from=1970-01-01T00:00:00Z", nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("daftar request: status %d (body %s)", res.StatusCode, body)
	}
	var daftar struct {
		Items []map[string]any `json:"items"`
	}
	if err := json.Unmarshal(body, &daftar); err != nil {
		t.Fatalf("urai daftar: %v", err)
	}
	var baris map[string]any
	for _, it := range daftar.Items {
		if it["id"] == id {
			baris = it
			break
		}
	}
	if baris == nil {
		t.Fatalf("baris %s tidak ditemukan di daftar (body %s)", id, body)
	}
	if baris["client_ip"] != "203.0.113.7" {
		t.Errorf("daftar request: client_ip = %v, mau 203.0.113.7 — sel Klien pada RequestTableRow/RequestCardMobile selalu '-' karena TrafficRowDTO tidak pernah memuatnya", baris["client_ip"])
	}
	if baris["error_message"] != pesan {
		t.Errorf("daftar request: error_message = %v, mau %q — blok Pesan Kesalahan inspector tidak pernah tampil untuk request yang dipilih dari daftar", baris["error_message"], pesan)
	}
}
