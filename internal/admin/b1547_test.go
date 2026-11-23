package admin

// b1547_test.go — pengunci Batch B-1547 bagian (a): kelas
// "permintaan sah, keadaan melarang" pada API admin kini
// menjawab 409 Conflict (kode mesin + pesan dipertahankan),
// bukan 400. Sebelum B-1547 situs-situs ini menjawab 400,
// jadi asersi 409 di sini MERAH di pohon lama dan HIJAU di
// pohon final. Situs yang sudah terkunci tes lama (self_demote
// B-194, reserved_setting B-195/B-457, webhook_disabled B-109)
// diperbarui di berkas tes masing-masing.

import (
	"bytes"
	"context"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/oauth"
	"github.com/NexGen-X/Route-X/internal/security"
)

// periksaKonflik409 menegaskan status 409 + kode mesin +
// potongan pesan pada envelope galat.
func periksaKonflik409(t *testing.T, res *http.Response, raw []byte, kode, potonganPesan string) {
	t.Helper()
	if res.StatusCode != http.StatusConflict {
		t.Fatalf("status = %d, mau 409 (body: %s)", res.StatusCode, raw)
	}
	if !mengandungKode(raw, kode) {
		t.Errorf("kode error = %s, mau %s", raw, kode)
	}
	if potonganPesan != "" && !strings.Contains(string(raw), potonganPesan) {
		t.Errorf("pesan tidak memuat %q: %s", potonganPesan, raw)
	}
}

// Menonaktifkan / menghapus akun sendiri adalah konflik
// keadaan: permintaan sah bentuknya, keadaan (diri sendiri)
// yang melarang.
func TestB1547SelfDisableDanDelete409(t *testing.T) {
	env := setupTestEnv(t)
	admin := env.newClient(t)
	admin.login(env.adminUser.Email, testPassword)

	res, raw := admin.do(http.MethodPut, "/api/admin/access/users/"+env.adminUser.ID,
		map[string]any{"status": string(identity.UserStatusDisabled)}, true)
	periksaKonflik409(t, res, raw, "self_disable_forbidden", "akun sendiri tidak bisa dinonaktifkan")

	res, raw = admin.do(http.MethodDelete, "/api/admin/access/users/"+env.adminUser.ID, nil, true)
	periksaKonflik409(t, res, raw, "self_delete_forbidden", "akun sendiri tidak bisa dihapus")
}

// errAdminAktifTerakhir hanya terjangkau bila pelaku bukan
// admin aktif yang terhitung (lewat HTTP sungguhan pelaku
// selalu admin aktif, jadi target tak pernah menjadi yang
// terakhir; jalur nyatanya adalah balapan dua transaksi —
// kunci advisory di dalam handler yang meng-serialkannya).
// Di sini ketiga jalur (turun peran / nonaktifkan / hapus)
// dipanggil langsung pada handler dengan principal admin
// yang disuntikkan (pola audit3 untuk restore), menargetkan
// satu-satunya admin aktif di basis data uji.
func TestB1547LastAdmin409(t *testing.T) {
	env := setupTestEnv(t)
	pelaku := &auth.Principal{User: identity.User{
		ID: "b1547-pelaku-bukan-target", Email: "b1547-pelaku@routex.internal", IsAdmin: true,
	}}

	panggil := func(method string, body string, handler http.HandlerFunc) *httptest.ResponseRecorder {
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("id", env.adminUser.ID)
		var r *http.Request
		if body != "" {
			r = httptest.NewRequest(method, "/api/admin/access/users/"+env.adminUser.ID, strings.NewReader(body))
			r.Header.Set("Content-Type", "application/json")
		} else {
			r = httptest.NewRequest(method, "/api/admin/access/users/"+env.adminUser.ID, nil)
		}
		r = r.WithContext(context.WithValue(r.Context(), chi.RouteCtxKey, rctx))
		r = r.WithContext(auth.WithPrincipal(r.Context(), pelaku))
		rec := httptest.NewRecorder()
		handler(rec, r)
		return rec
	}

	for _, tc := range []struct {
		nama    string
		method  string
		body    string
		handler http.HandlerFunc
	}{
		{"turun peran", http.MethodPut, `{"role":"user"}`, env.handlers.updateUser},
		{"nonaktifkan", http.MethodPut, `{"status":"` + string(identity.UserStatusDisabled) + `"}`, env.handlers.updateUser},
		{"hapus", http.MethodDelete, "", env.handlers.deleteUser},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			rec := panggil(tc.method, tc.body, tc.handler)
			if rec.Code != http.StatusConflict {
				t.Fatalf("status = %d, mau 409 (body: %s)", rec.Code, rec.Body.String())
			}
			if !mengandungKode(rec.Body.Bytes(), "last_admin_forbidden") {
				t.Errorf("kode error = %s, mau last_admin_forbidden", rec.Body.String())
			}
		})
	}
}

// Refresh sesi OAuth yang nonaktif adalah konflik keadaan:
// sesi ada dan bentuk permintaan sah, keadaannya (nonaktif)
// yang melarang refresh.
func TestB1547SessionDisabled409(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	provRepo := upstream.NewProviderRepo(env.pool)
	credRepo, err := upstream.NewCredentialRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewCredentialRepo: %v", err)
	}
	oauthRepo, err := upstream.NewOAuthRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewOAuthRepo: %v", err)
	}
	env.handlers.oauthRepo = oauthRepo
	env.handlers.oauthClient = oauth.NewGoogleOAuthClient(nil)

	prov, err := provRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "b1547-oauth", DisplayName: "b1547-oauth", Kind: "google",
		BaseURL: "https://generativelanguage.googleapis.com",
	})
	if err != nil {
		t.Fatalf("buat provider: %v", err)
	}
	kedaluwarsa := time.Now().Add(time.Hour)
	rahasiaUji := security.Secret(strings.Join([]string{"kredensial", "uji", "b1547"}, "-"))
	cred, err := credRepo.Create(ctx, upstream.CreateCredentialParams{
		ProviderID: prov.ID, Label: "oauth:b1547",
		Secret:    rahasiaUji,
		ExpiresAt: &kedaluwarsa,
	})
	if err != nil {
		t.Fatalf("buat kredensial: %v", err)
	}
	sesi, err := oauthRepo.UpsertSession(ctx, upstream.UpsertOAuthSessionParams{
		ProviderID: prov.ID, CredentialID: cred.ID,
		AccountEmail: "b1547@contoh.test", ClientID: "client-b1547",
		RefreshToken: security.Secret("refresh-b1547"),
	})
	if err != nil {
		t.Fatalf("buat sesi: %v", err)
	}

	// Nonaktifkan sesi lewat jalur resminya.
	res, body := c.do(http.MethodPost,
		"/api/admin/upstreams/providers/"+prov.ID+"/oauth/sessions/"+sesi.ID+"/toggle",
		map[string]any{"enabled": false}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("toggle sesi nonaktif: status %d, body %s", res.StatusCode, body)
	}

	res, body = c.do(http.MethodPost,
		"/api/admin/upstreams/providers/"+prov.ID+"/oauth/refresh",
		map[string]any{"session_id": sesi.ID}, true)
	periksaKonflik409(t, res, body, "session_disabled", "tidak bisa di-refresh")
}

// Probe egress atas pool yang URL tersimpannya kosong adalah
// konflik keadaan tersimpan (bukan isi permintaan — probe
// tidak membawa URL sama sekali).
func TestB1547EmptyProxyURL409(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	c := env.newClient(t)
	c.login(env.adminUser.Email, testPassword)

	egressRepo, err := upstream.NewEgressRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewEgressRepo: %v", err)
	}
	pool, err := egressRepo.Create(ctx, upstream.CreateEgressParams{
		Name: "b1547-pool-kosong", Kind: upstream.EgressHTTP,
		ProxyURL: security.Secret("http://127.0.0.1:3128"),
	})
	if err != nil {
		t.Fatalf("buat pool: %v", err)
	}
	// Kosongkan URL tersimpan langsung di basis data (keadaan
	// rusak yang hanya bisa lahir dari data lama/manual).
	ctKosong, err := env.cipher.EncryptSecret(security.Secret(""), security.CredentialAAD(pool.ID))
	if err != nil {
		t.Fatalf("enkripsi kosong: %v", err)
	}
	if _, err := env.pool.Exec(ctx,
		`update egress_pool set proxy_url_encrypted = $1 where id = $2`, ctKosong, pool.ID); err != nil {
		t.Fatalf("kosongkan URL pool: %v", err)
	}

	res, body := c.do(http.MethodPost, "/api/admin/upstreams/egress-pools/"+pool.ID+"/test", nil, true)
	periksaKonflik409(t, res, body, "empty_proxy_url", "URL proxy kosong")
}

// Restore pada instalasi ber-search_path kustom adalah
// konflik keadaan konfigurasi instalasi. Pool testEnv memang
// ber-search_path (skema sekali pakai), jadi handler yang
// dipanggil langsung (pola audit3) mencapai pemeriksaan itu
// sesudah dump lolos pemindai.
func TestB1547RestoreSearchPath409(t *testing.T) {
	env := setupTestEnv(t)

	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, err := mw.CreateFormFile("file", "uji.sql")
	if err != nil {
		t.Fatalf("CreateFormFile: %v", err)
	}
	if _, err := fw.Write([]byte("CREATE TABLE b1547_t (x int);\n")); err != nil {
		t.Fatalf("tulis dump: %v", err)
	}
	if err := mw.Close(); err != nil {
		t.Fatalf("tutup multipart: %v", err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/admin/system/backup/restore", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rec := httptest.NewRecorder()
	env.handlers.restoreDatabaseSQL(rec, req)

	if rec.Code != http.StatusConflict {
		t.Fatalf("status = %d, mau 409 (body: %s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "restore_not_supported") {
		t.Errorf("kode error = %s, mau restore_not_supported", rec.Body.String())
	}
}
