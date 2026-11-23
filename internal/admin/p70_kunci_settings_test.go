package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
)

// Putaran UI/UX P70 (B-1583): handler setelan generik mengambil kunci
// dari chi.URLParam tanpa url.PathUnescape. Klien web mengirim kunci
// tersandi-persen (encodeURIComponent — perilaku klien yang benar),
// dan chi menyerahkan bentuk RawPath apa adanya untuk karakter ':'
// yang sah tanpa sandi, sehingga handler menerima kunci yang masih
// tersandi. Terbukti live oleh oracle peramban P70 di goresan:
//
//   - catatan UI "catatan:uji-p70" tersimpan & tampil sebagai
//     "catatan%3Auji-p70" — kunci yang diketik operator tidak pernah
//     ada (toast justru menampilkan kunci yang benar);
//   - PUT /settings/system%3Aresponse_cache -> 200 tersimpan,
//     melewati penjaga reserved_setting B-457/#60 yang menjawab 409
//     untuk bentuk mentah, dan baris bayangannya tampil di UI
//     sebagai baris Kustom yang bisa disunting penuh.
//
// Test ini berjalan lewat router sungguhan (setupTestEnv) dengan
// jalur URL tersandi persis seperti yang dikirim peramban.

func TestP70KunciSetelanTersandiDiuraiServer(t *testing.T) {
	env := setupTestEnv(t)
	admin := env.newClient(t)
	admin.login(env.adminUser.Email, testPassword)
	ctx := context.Background()
	repoSet := env.handlers.settingsRepo

	// 1. PUT tersandi tersimpan dengan kunci ter-decode.
	res, raw := admin.do(http.MethodPut, "/api/admin/system/settings/uji%3Acatatan",
		map[string]any{"value": json.RawMessage(`"halo"`), "description": "catatan p70"}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT uji%%3Acatatan status = %d, mau 200 (body: %s)", res.StatusCode, raw)
	}
	if !strings.Contains(string(raw), `"key":"uji:catatan"`) {
		t.Errorf("respons PUT tidak memuat kunci ter-decode uji:catatan: %s", raw)
	}
	if _, err := repoSet.Get(ctx, "uji:catatan"); err != nil {
		t.Errorf("kunci ter-decode uji:catatan tidak tersimpan: %v", err)
	}
	if _, err := repoSet.Get(ctx, "uji%3Acatatan"); err == nil {
		t.Error("kunci tersandi uji%3Acatatan ikut tersimpan — nama baris menyimpang dari yang diketik operator (B-1583)")
	}

	// 2. GET tunggal tersandi membaca baris ter-decode yang sama.
	res, raw = admin.do(http.MethodGet, "/api/admin/system/settings/uji%3Acatatan", nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("GET uji%%3Acatatan status = %d, mau 200 (body: %s)", res.StatusCode, raw)
	}
	if !strings.Contains(string(raw), `"key":"uji:catatan"`) {
		t.Errorf("respons GET tidak memuat kunci ter-decode uji:catatan: %s", raw)
	}

	// 3. Bentuk tersandi kunci khusus tetap ditolak reserved_setting.
	for _, jalur := range []string{
		"/api/admin/system/settings/system%3Aresponse_cache",
		"/api/admin/system/settings/cli%3Aconfig%3Ap70",
	} {
		res, raw = admin.do(http.MethodPut, jalur,
			map[string]any{"value": json.RawMessage(`{}`)}, true)
		if res.StatusCode != http.StatusConflict {
			t.Errorf("PUT %s status = %d, mau 409 reserved_setting (body: %s)", jalur, res.StatusCode, raw)
		}
		if !mengandungKode(raw, "reserved_setting") {
			t.Errorf("PUT %s kode error = %s, mau reserved_setting", jalur, raw)
		}
	}
	if _, err := repoSet.Get(ctx, "system%3Aresponse_cache"); err == nil {
		t.Error("baris bayangan system%3Aresponse_cache tersimpan — gerbang reserved terlompati bentuk tersandi (B-1583)")
	}

	// 4. Jalur mentah tanpa regresi: kunci ber-':' mentah tersimpan apa adanya.
	res, raw = admin.do(http.MethodPut, "/api/admin/system/settings/uji:mentah",
		map[string]any{"value": json.RawMessage(`"ok"`)}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT uji:mentah status = %d, mau 200 (body: %s)", res.StatusCode, raw)
	}
	if _, err := repoSet.Get(ctx, "uji:mentah"); err != nil {
		t.Errorf("kunci mentah uji:mentah tidak tersimpan: %v", err)
	}

	// 5. DELETE tersandi menghapus baris ter-decode.
	res, raw = admin.do(http.MethodDelete, "/api/admin/system/settings/uji%3Acatatan", nil, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("DELETE uji%%3Acatatan status = %d, mau 200 (body: %s)", res.StatusCode, raw)
	}
	if _, err := repoSet.Get(ctx, "uji:catatan"); err == nil {
		t.Error("baris uji:catatan masih ada sesudah DELETE bentuk tersandi")
	}

	// 6. DELETE tersandi atas kunci khusus juga ditolak.
	if _, err := repoSet.Put(ctx, identity.SettingWrite{
		Key:   "system:public_url",
		Value: json.RawMessage(`"https://contoh.invalid"`),
	}); err != nil {
		t.Fatalf("tanam system:public_url: %v", err)
	}
	res, raw = admin.do(http.MethodDelete, "/api/admin/system/settings/system%3Apublic_url", nil, true)
	if res.StatusCode != http.StatusConflict {
		t.Errorf("DELETE system%%3Apublic_url status = %d, mau 409 reserved_setting (body: %s)", res.StatusCode, raw)
	}
	if _, err := repoSet.Get(ctx, "system:public_url"); err != nil {
		t.Errorf("system:public_url terhapus oleh DELETE tersandi: %v", err)
	}
}
