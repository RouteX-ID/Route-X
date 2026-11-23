package admin

// Spek pengunci Batch Perbaikan #37 Unit 3 (B-1382 s/d B-1389),
// diadaptasi dari tes bukti sensus Putaran Bersih Logika #37 Pekerja B
// (pb37wb_test.go, K37-16 s/d K37-23). Setiap tes menegaskan perilaku
// yang BENAR; kontrol positif di dalam tes yang sama wajib lulus.

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/gateway"
	"github.com/NexGen-X/Route-X/internal/provision"
	"github.com/NexGen-X/Route-X/internal/security"
)

// --- K37B: parseJendela overflow int64 -------------------------------------
// Jendela raksasa yang melampaui rentang time.Duration harus DITOLAK,
// bukan dibungkus (wrap) menjadi jendela kecil yang salah label.
func TestB1382ParseJendelaOverflow(t *testing.T) {
	// Kontrol positif: jendela wajar terurai tepat.
	d, err := parseJendela("7d")
	if err != nil || d != 7*24*time.Hour {
		t.Fatalf("kontrol 7d: d=%v err=%v, mau 168h tanpa error", d, err)
	}
	// 106751992 hari ≈ 292 ribu tahun — jauh di luar maks Duration
	// (±292 tahun). Nilai terbungkusnya terukur ±20 jam: diterima
	// sebagai jendela ~20 jam adalah jawaban yang salah total.
	if d, err := parseJendela("106751992d"); err == nil {
		t.Errorf("parseJendela(106751992d) = %v tanpa error, mau error penolakan overflow", d)
	}
	if d, err := parseJendela("200000000h"); err == nil {
		t.Errorf("parseJendela(200000000h) = %v tanpa error, mau error penolakan overflow", d)
	}
	// Jalur handler: rentang dari window overflow harus error, bukan
	// rentang sempit yang sah.
	req := httptest.NewRequest("GET", "/api/admin/observability/summary?window=106751992d", nil)
	if _, _, err := parseTimeRange(req); err == nil {
		t.Errorf("parseTimeRange(window=106751992d) tanpa error, mau error")
	}
}

// --- K37B: AvgLatencyMS membuang penanda tidak-ada-data --------------------
// Pola B-1314/B-1315 di DTO yang sama: availability & error_rate sudah
// nullable, tetapi avg_latency_ms tetap float64 polos — jendela kosong
// (nol request) terbit 0 ms, tak terbedakan dari rata-rata terukur 0.
func TestB1383DTOAvgLatencyNullable(t *testing.T) {
	kosong := toTrafficStatsDTO(&traffic.Stats{})
	b, _ := json.Marshal(kosong)
	var m map[string]any
	_ = json.Unmarshal(b, &m)
	// Kontrol positif: penanda saudara memang null pada jendela kosong.
	if v, ada := m["availability"]; !ada || v != nil {
		t.Fatalf("kontrol availability jendela kosong = %v (ada=%v), mau null", v, ada)
	}
	if v, ada := m["error_rate"]; !ada || v != nil {
		t.Fatalf("kontrol error_rate jendela kosong = %v (ada=%v), mau null", v, ada)
	}
	v, ada := m["avg_latency_ms"]
	if ada && v != nil {
		t.Errorf("avg_latency_ms jendela kosong = %v, mau null/absen seperti availability & error_rate (0 ms di sini berarti 'tidak ada data', bukan rata-rata terukur)", v)
	}
	// Kontrol positif: jendela berisi menerbitkan angka rata-rata nyata.
	isi := toTrafficStatsDTO(&traffic.Stats{Totals: traffic.Totals{
		Requests: 2, Success: 2,
		Latency: traffic.Distribution{Count: 2, SumMS: 100},
	}})
	// Kontrol dibaca lewat JSON supaya tes ini terkompilasi pada kedua
	// bentuk tipe (float64 polos maupun *float64) — yang dinilai adalah
	// kontrak terbitnya, bukan bentuk Go-nya.
	bi, _ := json.Marshal(isi)
	var mi map[string]any
	_ = json.Unmarshal(bi, &mi)
	if mi["avg_latency_ms"] != 50.0 {
		t.Errorf("kontrol avg jendela isi = %v, mau 50", mi["avg_latency_ms"])
	}
}

// --- K37B: getBreakdown tidak memvalidasi source/granularity ---------------
// getSummary/getSeries menolak source/granularity tak dikenal dengan
// 400 lewat queryAgregat (audit3 V-EM-31); getBreakdown menyusun
// traffic.Query sendiri tanpa validasi itu — nilai cacat ditelan dan
// dijawab 200 dengan agregat bawaan.
func TestB1384BreakdownValidasiSourceGranularity(t *testing.T) {
	env := setupTestEnv(t)
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	// Kontrol positif: summary menolak source tak dikenal.
	res, body := c.do(http.MethodGet, "/api/admin/observability/summary?source=ngawur-pb37", nil, false)
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("kontrol summary?source=ngawur: status %d, mau 400 (body %s)", res.StatusCode, body)
	}
	res, body = c.do(http.MethodGet, "/api/admin/observability/breakdown?source=ngawur-pb37", nil, false)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("breakdown?source=ngawur-pb37: status %d, mau 400 seperti summary/series (body %s)", res.StatusCode, body)
	}
	res, body = c.do(http.MethodGet, "/api/admin/observability/breakdown?granularity=ngawur-pb37", nil, false)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("breakdown?granularity=ngawur-pb37: status %d, mau 400 seperti summary/series (body %s)", res.StatusCode, body)
	}
}

// --- K37B: createModel tidak memvalidasi routing_strategy ------------------
// updateModel menolak strategi asing dengan 400 invalid_routing_strategy
// yang menyebut nilai sahnya (B-664); createModel meneruskannya mentah
// ke repo sehingga penolakannya berupa constraint_violation generik
// yang tidak menyebut field-nya — penjaga hanya ada di Update.
func TestB1385CreateModelStrategiDivalidasi(t *testing.T) {
	env := setupTestEnv(t)
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	// Kontrol positif 1: buat dengan strategi sah → 201.
	res, body := c.do(http.MethodPost, "/api/admin/upstreams/models", map[string]any{
		"model_id": "model-pb37-strat", "display_name": "Model PB37 Strat",
		"routing_strategy": "lowest_cost",
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("kontrol buat model strategi sah: status %d, mau 201 (body %s)", res.StatusCode, body)
	}
	var dibuat struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(body, &dibuat)

	// Kontrol positif 2: jalur UPDATE menolak strategi asing dengan
	// kode invalid_routing_strategy (B-664).
	res, body = c.do(http.MethodPut, "/api/admin/upstreams/models/"+dibuat.ID, map[string]any{
		"routing_strategy": "ngawur-pb37",
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "invalid_routing_strategy") {
		t.Fatalf("kontrol update strategi ngawur: status %d, mau 400 invalid_routing_strategy (body %s)", res.StatusCode, body)
	}

	// Kandidat: jalur CREATE harus menolak dengan kode yang sama.
	res, body = c.do(http.MethodPost, "/api/admin/upstreams/models", map[string]any{
		"model_id": "model-pb37-strat2", "display_name": "Model PB37 Strat2",
		"routing_strategy": "ngawur-pb37",
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "invalid_routing_strategy") {
		t.Errorf("buat model strategi ngawur: status %d (body %s), mau 400 invalid_routing_strategy seperti jalur update", res.StatusCode, body)
	}
}

// --- K37B: sync Google membuang displayName upstream -----------------------
// googleModelItem memuat DisplayName dan cabang Antigravity menangkap
// displayName ke katalog (B-157), tetapi kedua cabang Google di
// syncProviderModels hanya mengambil ID + kapabilitas — model Google
// selalu lahir dengan display_name = ID mentah walau upstream
// mengirim nama tampilannya.
func TestB1386SyncGoogleDisplayName(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	prefiks, err := security.ParsePrivateAddrs([]string{"127.0.0.1", "::1"})
	if err != nil {
		t.Fatalf("ParsePrivateAddrs: %v", err)
	}
	env.handlers.factory = gateway.NewFactory(nil, nil,
		security.SSRFPolicy{AllowHTTP: true, AllowedPrivateAddrs: prefiks},
		slog.New(slog.DiscardHandler))

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"models":[{"name":"models/gemini-pb37","displayName":"Gemini PB37 Cantik","supportedGenerationMethods":["generateContent"]}]}`))
	}))
	defer srv.Close()

	provRepo := upstream.NewProviderRepo(env.pool)
	prov, err := provRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "google-pb37", DisplayName: "google-pb37", Kind: "google", BaseURL: srv.URL,
	})
	if err != nil {
		t.Fatalf("buat provider: %v", err)
	}
	res, body := c.do(http.MethodPost, "/api/admin/upstreams/providers/"+prov.ID+"/sync-models", map[string]any{}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("sync google: status %d (body %s)", res.StatusCode, body)
	}
	modelRepo := upstream.NewModelRepo(env.pool)
	m, err := modelRepo.GetByModelID(ctx, "gemini-pb37")
	if err != nil {
		t.Fatalf("GetByModelID: %v", err)
	}
	// Kontrol positif: kapabilitas dari bukti Google memang tertangkap
	// (cabang penguraian Google benar-benar berjalan).
	if len(m.Capabilities) != 1 || m.Capabilities[0] != upstream.CapText {
		t.Fatalf("kontrol kapabilitas = %v, mau [text]", m.Capabilities)
	}
	if m.DisplayName != "Gemini PB37 Cantik" {
		t.Errorf("display_name hasil sync Google = %q, mau %q dari displayName upstream", m.DisplayName, "Gemini PB37 Cantik")
	}
}

// --- K37B: createCredential menerima api_key spasi-saja & kedaluwarsa -------
// (i) api_key "   " lolos pemeriksaan == "" handler dan IsZero repo —
// kredensial lahir berisi spasi yang pasti ditolak upstream (pola
// B-1336 sisi webhook). (ii) expires_at di masa lalu diterima 201
// walau createBan menolak expires lampau dengan expires_in_past
// (B-192) — kredensial lahir sudah tidak akan pernah terpilih Active.
func TestB1387B1388CreateCredentialPenjaga(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	provRepo := upstream.NewProviderRepo(env.pool)
	prov, err := provRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-pb37-cred", DisplayName: "prov-pb37-cred",
		Kind: "openai_compatible", BaseURL: "https://api.contoh.invalid/v1",
	})
	if err != nil {
		t.Fatalf("buat provider: %v", err)
	}
	urlCred := "/api/admin/upstreams/providers/" + prov.ID + "/credentials"

	// Kontrol positif: kredensial sah → 201.
	res, body := c.do(http.MethodPost, urlCred, map[string]any{
		"label": "sah-pb37", "api_key": "GANTI_kunci_uji_pb37",
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("kontrol kredensial sah: status %d, mau 201 (body %s)", res.StatusCode, body)
	}
	// Kontrol positif: ban ber-expires lampau ditolak expires_in_past.
	res, body = c.do(http.MethodPost, "/api/admin/gateway/bans", map[string]any{
		"subject_kind": "ip", "subject": "203.0.113.9", "reason": "uji pb37",
		"expires_at": time.Now().Add(-time.Hour).UTC().Format(time.RFC3339),
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "expires_in_past") {
		t.Fatalf("kontrol ban expires lampau: status %d, mau 400 expires_in_past (body %s)", res.StatusCode, body)
	}

	// Kandidat 1: api_key spasi-saja harus ditolak 400.
	res, body = c.do(http.MethodPost, urlCred, map[string]any{
		"label": "spasi-pb37", "api_key": "   ",
	}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("buat kredensial api_key spasi-saja: status %d, mau 400 (body %s)", res.StatusCode, body)
	}
	// Kandidat 2: expires_at lampau harus ditolak 400 expires_in_past.
	res, body = c.do(http.MethodPost, urlCred, map[string]any{
		"label": "lampau-pb37", "api_key": "GANTI_kunci_uji_pb37_lampau",
		"expires_at": time.Now().Add(-time.Hour).UTC().Format(time.RFC3339),
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "expires_in_past") {
		t.Errorf("buat kredensial expires lampau: status %d, mau 400 expires_in_past seperti createBan (body %s)", res.StatusCode, body)
	}
}

// --- K37B: provisioning Cloudflare ganda membuat pool duplikat -------------
// Jalur Deno menolak provisioning ulang proyek yang sama dengan 409
// SEBELUM efek samping (B-203); jalur Cloudflare tidak punya penjaga
// apa pun — bahkan ketika klien Cloudflare membuktikan gateway-nya
// SUDAH ADA (AlreadyExist=true, terverifikasi GET), handler tetap
// membuat egress pool kedua untuk gateway yang sama.
func TestB1389ProvisionCloudflareGanda(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	sudahAda := false
	stub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/ai-gateway/gateways"):
			if !sudahAda {
				sudahAda = true
				_, _ = w.Write([]byte(`{"success":true,"errors":[],"messages":[],"result":{"id":"routex-ai-gateway"}}`))
				return
			}
			_, _ = w.Write([]byte(`{"success":false,"errors":[{"code":10009,"message":"Gateway already exists"}],"messages":[],"result":null}`))
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/ai-gateway/gateways/routex-ai-gateway"):
			_, _ = w.Write([]byte(`{"success":true,"errors":[],"messages":[],"result":{"id":"routex-ai-gateway"}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer stub.Close()
	asli := buatKlienCloudflare
	buatKlienCloudflare = func(string, time.Duration) *provision.CloudflareClient {
		return provision.NewCloudflareClient(stub.URL, 5*time.Second)
	}
	t.Cleanup(func() { buatKlienCloudflare = asli })

	urlProv := "/api/admin/upstreams/egress-pools/provision/cloudflare"
	// Kontrol positif: provisioning pertama → 201.
	res, body := c.do(http.MethodPost, urlProv, map[string]any{
		"account_id": "acc-pb37", "api_token": "GANTI_token_pb37", "name": "pool-cf-pb37-a",
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("kontrol provisioning pertama: status %d, mau 201 (body %s)", res.StatusCode, body)
	}
	// Kandidat: provisioning kedua atas gateway yang sama (nama pool
	// berbeda) harus ditolak 409 seperti jalur Deno, bukan 201 + pool
	// duplikat.
	res, body = c.do(http.MethodPost, urlProv, map[string]any{
		"account_id": "acc-pb37", "api_token": "GANTI_token_pb37", "name": "pool-cf-pb37-b",
	}, true)
	if res.StatusCode != http.StatusConflict {
		t.Errorf("provisioning cloudflare kedua atas gateway sama: status %d, mau 409 (body %s)", res.StatusCode, body)
	}
	egressRepo, err := upstream.NewEgressRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewEgressRepo: %v", err)
	}
	pools, err := egressRepo.List(ctx, false)
	if err != nil {
		t.Fatalf("List egress: %v", err)
	}
	jumlah := 0
	for _, p := range pools {
		if strings.HasPrefix(p.Name, "pool-cf-pb37-") {
			jumlah++
		}
	}
	if jumlah != 1 {
		t.Errorf("jumlah pool hasil provisioning ganda = %d, mau 1", jumlah)
	}
}
