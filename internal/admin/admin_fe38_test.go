package admin

import (
	"encoding/json"
	"net/http"
	"testing"
)

// FE-38 / P2 Codex PR #59: listBudgets wajib menghormati parameter
// limit seperti listRoutingRules — sebelumnya limit diabaikan dan
// selalu DefaultPageLimit (50), sehingga listAll frontend
// (limit=200) mencapai penjaga 25 halaman fetchAllPages sesudah
// 1.250 anggaran dan anggaran sisanya hilang senyap.
func TestAdminListBudgetsMenghormatiLimitFE38(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)

	client.login("superadmin@routex.internal", testPassword)

	buatAnggaran := func(nama, periode string) {
		res, body := client.do(http.MethodPost, "/api/admin/gateway/budgets", map[string]any{
			"name":      nama,
			"scope":     "global",
			"period":    periode,
			"limit_usd": "10",
		}, true)
		if res.StatusCode != http.StatusCreated {
			t.Fatalf("buat anggaran %s: status = %d, body: %s", nama, res.StatusCode, string(body))
		}
	}
	// Periode dibedakan — (scope global, period) unik di backend.
	buatAnggaran("uji-limit-1", "monthly")
	buatAnggaran("uji-limit-2", "daily")
	buatAnggaran("uji-limit-3", "total")

	bacaDaftar := func(path string) (jumlah int, kursor string) {
		res, body := client.do(http.MethodGet, path, nil, false)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("GET %s: status = %d, body: %s", path, res.StatusCode, string(body))
		}
		var resp struct {
			Items      []any  `json:"items"`
			NextCursor string `json:"next_cursor"`
		}
		if err := json.Unmarshal(body, &resp); err != nil {
			t.Fatalf("unmarshal %s: %v", path, err)
		}
		return len(resp.Items), resp.NextCursor
	}

	// limit=1: tepat 1 butir + kursor lanjutan.
	if n, kursor := bacaDaftar("/api/admin/gateway/budgets?limit=1"); n != 1 || kursor == "" {
		t.Errorf("limit=1: jumlah = %d, next_cursor = %q, mau 1 butir + kursor", n, kursor)
	}
	// limit=200: seluruh 3 butir dalam satu halaman, tanpa kursor.
	if n, kursor := bacaDaftar("/api/admin/gateway/budgets?limit=200"); n != 3 || kursor != "" {
		t.Errorf("limit=200: jumlah = %d, next_cursor = %q, mau 3 butir tanpa kursor", n, kursor)
	}
	// Tanpa limit: bawaan 50 tetap menampung ketiganya.
	if n, _ := bacaDaftar("/api/admin/gateway/budgets"); n != 3 {
		t.Errorf("tanpa limit: jumlah = %d, mau 3", n)
	}
}
