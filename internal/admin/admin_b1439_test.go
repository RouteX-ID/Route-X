package admin

// B-1439: parameter limit pada GET /api/admin/access/users dulu
// diabaikan handler (Limit ditanam repo.DefaultPageLimit) padahal
// listAPIKeys dan listAuditLogs menghormatinya. Tes ini mengunci
// perilaku benarnya: limit dihormati, dengan limit pada api-keys
// sebagai kontrol positif pembanding.

import (
	"encoding/json"
	"net/http"
	"testing"
)

func TestB1439UsersLimitDihormati(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	// Buat dua pengguna tambahan lewat API (password memenuhi kebijakan).
	for _, email := range []string{"b1439-a@routex.internal", "b1439-b@routex.internal"} {
		res, body := client.do(http.MethodPost, "/api/admin/access/users", map[string]any{
			"email": email, "name": "Pengguna B1439", "password": "Kata-Sandi-B1439-2026", "role": "user",
		}, true)
		if res.StatusCode != http.StatusCreated {
			t.Fatalf("kontrol buat pengguna %s: status = %d, mau 201 (body: %s)", email, res.StatusCode, body)
		}
	}

	// Kontrol positif pembanding: limit pada api-keys DIHORMATI.
	for _, nama := range []string{"b1439-kunci-1", "b1439-kunci-2"} {
		res, body := client.do(http.MethodPost, "/api/admin/access/api-keys", map[string]any{
			"name": nama, "scopes": []string{"inference"},
		}, true)
		if res.StatusCode != http.StatusCreated {
			t.Fatalf("kontrol buat kunci %s: status = %d, mau 201 (body: %s)", nama, res.StatusCode, body)
		}
	}
	res, body := client.do(http.MethodGet, "/api/admin/access/api-keys?limit=1", nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("kontrol GET api-keys?limit=1: status = %d (body: %s)", res.StatusCode, body)
	}
	var daftarKunci ListEnvelope[KeyDTO]
	if err := json.Unmarshal(body, &daftarKunci); err != nil {
		t.Fatalf("urai daftar kunci: %v", err)
	}
	if len(daftarKunci.Items) != 1 {
		t.Fatalf("kontrol api-keys?limit=1: %d item, mau 1", len(daftarKunci.Items))
	}

	// Perilaku yang dikunci: limit=1 pada users.
	res, body = client.do(http.MethodGet, "/api/admin/access/users?limit=1", nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("GET users?limit=1: status = %d (body: %s)", res.StatusCode, body)
	}
	var daftar ListEnvelope[UserDTO]
	if err := json.Unmarshal(body, &daftar); err != nil {
		t.Fatalf("urai daftar pengguna: %v", err)
	}
	if len(daftar.Items) != 1 {
		t.Errorf("users?limit=1 mengembalikan %d item, mau 1 (limit diabaikan handler; next_cursor=%q)", len(daftar.Items), daftar.NextCursor)
	}
}
