package admin

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// B-1446 (Putaran Bersih Logika #38, K38-14): handler batas laju
// menolak nilai negatif dengan 400 invalid_limit (pola batas kunci
// API); lapisan repo menolak nilai hadir <= 0 sebagai lapis kedua.
// Kontrol positif di dalam tes yang sama wajib tetap lulus.
//
// B-1456 (Putaran #39, K39-06): asersi memeriksa KODE error pada body,
// bukan status saja. Tanpa itu, mematikan cek negatif handler tidak
// tertangkap spek ini — repo tetap menolak dan mapRepoError tetap
// menjawab 400, tetapi berkode invalid_parameter, bukan invalid_limit
// yang dijanjikan lapis handler.

func TestB1446RateLimitNegatifHarus400(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	// Kontrol positif: nilai sah -> 201.
	res, body := client.do(http.MethodPost, "/api/admin/gateway/rate-limits/", map[string]any{
		"scope": "ip", "scope_id": "10.38.0.3", "requests_per_minute": 60,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("kontrol positif rate-limit sah: status = %d, mau 201 (body: %s)", res.StatusCode, body)
	}
	var dibuat struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(body, &dibuat); err != nil || dibuat.ID == "" {
		t.Fatalf("kontrol positif: id batas laju tidak terbaca dari body: %s", body)
	}

	// Kandidat 1: satu-satunya batas bernilai negatif.
	res, body = client.do(http.MethodPost, "/api/admin/gateway/rate-limits/", map[string]any{
		"scope": "ip", "scope_id": "10.38.0.1", "requests_per_minute": -5,
	}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("rate-limit requests_per_minute=-5: status = %d, mau 400 (body: %s)", res.StatusCode, body)
	}
	if !strings.Contains(string(body), `"invalid_limit"`) {
		t.Errorf("rate-limit requests_per_minute=-5: body tidak berkode invalid_limit (body: %s)", body)
	}

	// Kandidat 2: nilai negatif tercampur nilai sah (lolos
	// rate_limits_at_least_one karena coalesce non-null).
	res, body = client.do(http.MethodPost, "/api/admin/gateway/rate-limits/", map[string]any{
		"scope": "ip", "scope_id": "10.38.0.2", "requests_per_minute": -5, "tokens_per_minute": 100,
	}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("rate-limit campuran negatif+sah: status = %d, mau 400 (body: %s)", res.StatusCode, body)
	}
	if !strings.Contains(string(body), `"invalid_limit"`) {
		t.Errorf("rate-limit campuran negatif+sah: body tidak berkode invalid_limit (body: %s)", body)
	}

	// Kandidat 3: update batas yang sah menjadi negatif — titik cek
	// handler kedua, yang tidak dijangkau kandidat buat di atas.
	res, body = client.do(http.MethodPut, "/api/admin/gateway/rate-limits/"+dibuat.ID, map[string]any{
		"requests_per_minute": -5,
	}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("update rate-limit ke requests_per_minute=-5: status = %d, mau 400 (body: %s)", res.StatusCode, body)
	}
	if !strings.Contains(string(body), `"invalid_limit"`) {
		t.Errorf("update rate-limit ke requests_per_minute=-5: body tidak berkode invalid_limit (body: %s)", body)
	}
}

// K38C-03 (kontrol positif + kandidat): parameter limit pada
// GET /access/users. Perilaku BENAR: dihormati seperti listAPIKeys
// dan listAuditLogs (keduanya membaca query "limit"). Perilaku
// AKTUAL yang diuji: listUsers menanam Limit: repo.DefaultPageLimit
// tanpa membaca query limit sama sekali, jadi limit=1 tetap
// mengembalikan seluruh halaman bawaan.
