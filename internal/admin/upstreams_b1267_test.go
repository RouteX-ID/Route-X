package admin

// Uji pengunci B-1267 di permukaan admin: sakelar system_as_user bisa
// disetel sejak pembuatan, terbaca di DTO sebagai false secara bawaan,
// dibalik lewat PUT sebagian, dan penyebutan nilai yang sama ditolak
// no_changes (B-469) seperti field provider lain — bukan tulisan DB
// senyap.

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func TestB1267SystemAsUserAdmin(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	// Buat provider Google tanpa menyebut sakelar: DTO wajib melaporkan
	// system_as_user=false (bawaan migrasi 0031), bukan absen.
	res, body := c.do(http.MethodPost, "/api/admin/upstreams/providers", map[string]any{
		"name": "antigravity-b1267", "display_name": "Antigravity B-1267",
		"kind": "google", "base_url": "https://daily-cloudcode-pa.googleapis.com",
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat provider: status %d, mau 201 (body: %s)", res.StatusCode, body)
	}
	var dibuat ProviderDTO
	if err := json.Unmarshal(body, &dibuat); err != nil {
		t.Fatalf("urai DTO buat: %v", err)
	}
	if dibuat.SystemAsUser {
		t.Errorf("provider baru SystemAsUser=true, mau false bawaan")
	}
	if !strings.Contains(string(body), `"system_as_user":false`) {
		t.Errorf("DTO buat tidak memuat system_as_user:false: %s", body)
	}

	// Balik menyala lewat PUT sebagian.
	res, body = c.do(http.MethodPut, "/api/admin/upstreams/providers/"+dibuat.ID, map[string]any{
		"system_as_user": true,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT nyala: status %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	var diubah ProviderDTO
	if err := json.Unmarshal(body, &diubah); err != nil {
		t.Fatalf("urai DTO ubah: %v", err)
	}
	if !diubah.SystemAsUser {
		t.Errorf("sesudah PUT, DTO SystemAsUser=false, mau true")
	}

	// Baris DB ikut berubah (bukan hanya DTO).
	var tersimpan bool
	if err := env.pool.QueryRow(ctx,
		`select system_as_user from providers where id = $1`, dibuat.ID).Scan(&tersimpan); err != nil {
		t.Fatalf("baca baris provider: %v", err)
	}
	if !tersimpan {
		t.Error("kolom system_as_user di DB tetap false sesudah PUT nyala")
	}

	// Menyebut nilai yang sama persis: no_changes (B-469).
	res, body = c.do(http.MethodPut, "/api/admin/upstreams/providers/"+dibuat.ID, map[string]any{
		"system_as_user": true,
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "no_changes") {
		t.Errorf("PUT nilai sama: status %d, mau 400 no_changes (body: %s)", res.StatusCode, body)
	}

	// Balik mati lagi.
	res, _ = c.do(http.MethodPut, "/api/admin/upstreams/providers/"+dibuat.ID, map[string]any{
		"system_as_user": false,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT mati: status %d, mau 200", res.StatusCode)
	}
	if err := env.pool.QueryRow(ctx,
		`select system_as_user from providers where id = $1`, dibuat.ID).Scan(&tersimpan); err != nil {
		t.Fatalf("baca ulang baris provider: %v", err)
	}
	if tersimpan {
		t.Error("kolom system_as_user di DB tetap true sesudah PUT mati")
	}

	// Pembuatan dengan sakelar langsung menyala juga diterima.
	res, body = c.do(http.MethodPost, "/api/admin/upstreams/providers", map[string]any{
		"name": "antigravity-b1267-nyala", "display_name": "Antigravity B-1267 Nyala",
		"kind": "google", "base_url": "https://daily-cloudcode-pa.googleapis.com",
		"system_as_user": true,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat provider nyala: status %d, mau 201 (body: %s)", res.StatusCode, body)
	}
	var dibuatNyala ProviderDTO
	if err := json.Unmarshal(body, &dibuatNyala); err != nil {
		t.Fatalf("urai DTO buat nyala: %v", err)
	}
	if !dibuatNyala.SystemAsUser {
		t.Errorf("buat dengan system_as_user=true menghasilkan DTO false")
	}
}
