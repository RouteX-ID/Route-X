package admin

// Uji pengunci BE-14 (issue #49): updateUser menjalankan SELURUH
// mutasinya dalam satu transaksi. Penolakan penjaga admin-terakhir
// (409) atas permintaan campuran {name, role:"user"} tidak boleh
// meninggalkan perubahan nama yang ter-commit — apalagi tanpa jejak
// audit, seperti perilaku lama yang memperbarui profil lebih dulu
// dalam langkah terpisah.

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
)

func TestBE14PenolakanAdminTerakhirMenggulungNama(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()

	// Pelaku: principal admin yang disuntikkan (pola B-1547) — bukan
	// baris DB, sehingga env.adminUser adalah satu-satunya admin aktif
	// yang terhitung penjaga.
	pelaku := &auth.Principal{User: identity.User{
		ID: "be14-pelaku", Email: "be14-pelaku@routex.internal", IsAdmin: true,
	}}

	users := identity.NewUsers(env.pool)
	sebelum, err := users.GetByID(ctx, env.adminUser.ID)
	if err != nil {
		t.Fatalf("GetByID sebelum: %v", err)
	}

	rctx := chi.NewRouteContext()
	rctx.URLParams.Add("id", env.adminUser.ID)
	r := httptest.NewRequest(http.MethodPut, "/api/admin/access/users/"+env.adminUser.ID,
		strings.NewReader(`{"name":"Nama Yang Tidak Boleh Tersimpan","role":"user"}`))
	r.Header.Set("Content-Type", "application/json")
	r = r.WithContext(context.WithValue(r.Context(), chi.RouteCtxKey, rctx))
	r = r.WithContext(auth.WithPrincipal(r.Context(), pelaku))
	rec := httptest.NewRecorder()
	env.handlers.updateUser(rec, r)

	if rec.Code != http.StatusConflict {
		t.Fatalf("status = %d, mau 409 (body: %s)", rec.Code, rec.Body.String())
	}
	if !mengandungKode(rec.Body.Bytes(), "last_admin_forbidden") {
		t.Fatalf("kode error = %s, mau last_admin_forbidden", rec.Body.String())
	}

	// Nama TIDAK berubah dan peran tetap admin: 409 berarti nol mutasi.
	sesudah, err := users.GetByID(ctx, env.adminUser.ID)
	if err != nil {
		t.Fatalf("GetByID sesudah: %v", err)
	}
	if sesudah.DisplayName != sebelum.DisplayName {
		t.Errorf("DisplayName berubah menjadi %q padahal permintaan ditolak 409 — mutasi parsial BE-14", sesudah.DisplayName)
	}
	if !sesudah.IsAdmin {
		t.Error("IsAdmin berubah padahal permintaan ditolak 409")
	}

	// Dan tidak ada baris audit "update" untuk pengguna ini.
	var n int
	if err := env.pool.QueryRow(ctx,
		`select count(*) from audit_logs where action = 'update' and resource_type = 'user' and resource_id = $1`,
		env.adminUser.ID).Scan(&n); err != nil {
		t.Fatalf("hitung audit: %v", err)
	}
	if n != 0 {
		t.Errorf("baris audit update untuk pengguna = %d, mau 0 pada penolakan 409", n)
	}
}
