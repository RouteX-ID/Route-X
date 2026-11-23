package admin

// Spek pengunci B-1431 (Batch TEMUAN #37).
// Ditulis sebagai tes bukti atas temuan pembacaan kode TEMUAN-37-04:
// permukaan keempat keluarga B-1371/B-1372/B-1373 — sentinel
// traffic.ErrInvalidCursor tidak dikenal mapRepoError, sehingga
// cursor rusak pada GET /requests jatuh ke default 500.

import (
	"net/http"
	"testing"
)

// B-1431 — cursor rusak GET /requests → 400, bukan 500.
func TestB1431ListRequestsCursorRusak(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)

	// Kontrol: tanpa cursor → 200.
	res, _ := client.do(http.MethodGet, "/api/admin/requests", nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("kontrol daftar request: status %d, mau 200", res.StatusCode)
	}
	// Cursor rusak adalah kesalahan pemanggil → 400.
	res, body := client.do(http.MethodGet, "/api/admin/requests?cursor=rusak-total-bukan-kursor", nil, false)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("cursor request rusak: status %d, mau 400 (body %s)", res.StatusCode, body)
	}
}
