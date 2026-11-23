package admin

import (
	"encoding/json"
	"net/http"
	"testing"
)

// TestB684CreateFilterEnabledDihormati adalah pengunci B-684
// (PB21-04, Putaran Bersih #21): `enabled` pada CREATE filter
// adalah field hantu — terdeklarasi di kontrak dan ter-decode ke
// DTO, tetapi handler tidak pernah meneruskannya ke repo, jadi
// `enabled:false` menerima 201 sementara kolom SQL `enabled=true`
// dan filter langsung aktif. Kini nilai itu dihormati jalur
// CREATE (keputusan induk Fase 34: kolomnya ada dan PUT
// menghormatinya, jadi CREATE meneruskannya — bukan mencabut
// field-nya). Absen/null tetap bawaan aktif.
func TestB684CreateFilterEnabledDihormati(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	// enabled:false → 201 dan filter benar-benar nonaktif, di
	// respons maupun di SQL.
	res, body := client.do(http.MethodPost, "/api/admin/gateway/content-filters", map[string]any{
		"name": "filter-b684-mati", "kind": "request_size",
		"max_request_bytes": 12345, "enabled": false,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat filter enabled:false: status = %d, mau 201 (body: %s)", res.StatusCode, string(body))
	}
	var dibuat struct {
		ID      string `json:"id"`
		Enabled bool   `json:"enabled"`
	}
	if err := json.Unmarshal(body, &dibuat); err != nil || dibuat.ID == "" {
		t.Fatalf("urai filter: %v (body: %s)", err, string(body))
	}
	if dibuat.Enabled {
		t.Errorf("respons create menyebut enabled=true padahal diminta false (body: %s)", string(body))
	}
	var sqlEnabled bool
	if err := env.pool.QueryRow(t.Context(),
		`select enabled from content_filters where id = $1`, dibuat.ID).Scan(&sqlEnabled); err != nil {
		t.Fatalf("baca kolom enabled: %v", err)
	}
	if sqlEnabled {
		t.Errorf("kolom SQL enabled=true padahal create meminta enabled:false — field hantu belum tertutup")
	}

	// Kontrol: tanpa field enabled → bawaan aktif (perilaku lama
	// untuk pemanggil yang tidak menyebutkannya tidak berubah).
	res, body = client.do(http.MethodPost, "/api/admin/gateway/content-filters", map[string]any{
		"name": "filter-b684-bawaan", "kind": "request_size",
		"max_request_bytes": 12345,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat filter tanpa enabled: status = %d, mau 201 (body: %s)", res.StatusCode, string(body))
	}
	var bawaan struct {
		ID      string `json:"id"`
		Enabled bool   `json:"enabled"`
	}
	if err := json.Unmarshal(body, &bawaan); err != nil || bawaan.ID == "" {
		t.Fatalf("urai filter bawaan: %v (body: %s)", err, string(body))
	}
	if !bawaan.Enabled {
		t.Errorf("filter tanpa enabled harus aktif secara bawaan (body: %s)", string(body))
	}

	// Kontrol: enabled:true eksplisit → aktif.
	res, body = client.do(http.MethodPost, "/api/admin/gateway/content-filters", map[string]any{
		"name": "filter-b684-aktif", "kind": "request_size",
		"max_request_bytes": 12345, "enabled": true,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat filter enabled:true: status = %d, mau 201 (body: %s)", res.StatusCode, string(body))
	}
	var aktif struct {
		Enabled bool `json:"enabled"`
	}
	if err := json.Unmarshal(body, &aktif); err != nil {
		t.Fatalf("urai filter aktif: %v (body: %s)", err, string(body))
	}
	if !aktif.Enabled {
		t.Errorf("filter enabled:true harus aktif (body: %s)", string(body))
	}
}
