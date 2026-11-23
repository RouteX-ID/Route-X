package docs_test

// p66_paritas_openapi_test.go — pengunci Putaran Bersih #66:
// paritas dua arah OpenAPI ↔ rute kode.
//
// Sebelum putaran ini tidak ada sensus yang membuktikan dua arah
// sekaligus: setiap rute yang terdaftar di kode punya entri
// OpenAPI yang benar, dan setiap jalur OpenAPI benar-benar ada di
// kode. Sensus #66 menemukan tiga selisih (B-1577):
//
//   - K-1: HEAD /metrics terdaftar di kode (buildRouter, kedua
//     cabang perlindungan) tetapi tidak didokumentasikan —
//     padahal HEAD /healthz dan /readyz didokumentasikan.
//     Hitungan operasi pada deskripsi info ikut salah
//     (160/5, seharusnya 161/6).
//   - K-2: sejak B-1558, gerbang cakupan kunci API menerbitkan
//     403 pada GET /v1/models dan GET /v1/models/{model}
//     (RequireAnyScope models:read|inference), tetapi kedua
//     operasi katalog itu tidak mendeklarasikan 403 — operasi
//     inferensi mendeklarasikannya.
//   - K-3: skema SessionCookie hanya menyebut nama cookie
//     non-produksi `routex_session`; di produksi / PublicURL
//     HTTPS namanya `__Host-routex_session` (prefiks __Host-
//     adalah kontrak browser, lihat internal/auth/cookie.go).
//
// Test ini mengunci paritasnya secara mekanis: himpunan operasi
// kode dibangun dari route tree chi admin yang sebenarnya
// (chi.Walk atas NewHandlers(Config{})) ditambah ekstraksi
// sumber atas tiga fungsi pendaftaran datar permukaan kecil
// (gateway.Routes, auth.Routes, buildRouter), lalu dibandingkan
// persis dengan himpunan operasi OpenAPI.

import (
	"net/http"
	"os"
	"regexp"
	"sort"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"go.yaml.in/yaml/v3"

	"github.com/NexGen-X/Route-X/docs"
	"github.com/NexGen-X/Route-X/internal/admin"
)

type p66Dokumen struct {
	Info struct {
		Description string `yaml:"description"`
	} `yaml:"info"`
	Paths      map[string]map[string]yaml.Node `yaml:"paths"`
	Components struct {
		SecuritySchemes map[string]yaml.Node `yaml:"securitySchemes"`
	} `yaml:"components"`
}

var p66Metode = map[string]bool{
	"get": true, "put": true, "post": true, "delete": true,
	"patch": true, "head": true, "options": true, "trace": true,
}

func p66MuatDokumen(t *testing.T) p66Dokumen {
	t.Helper()
	var doc p66Dokumen
	if err := yaml.Unmarshal(docs.OpenAPIYAML, &doc); err != nil {
		t.Fatalf("P66: mengurai OpenAPI tertanam: %v", err)
	}
	return doc
}

// p66OperasiAPI mengekstrak himpunan (METODE, jalur) dari OpenAPI.
func p66OperasiAPI(doc p66Dokumen) map[string]bool {
	hasil := map[string]bool{}
	for jalur, item := range doc.Paths {
		for metode := range item {
			if p66Metode[metode] {
				hasil[strings.ToUpper(metode)+" "+jalur] = true
			}
		}
	}
	return hasil
}

func p66Normal(jalur string) string {
	if jalur != "/" {
		jalur = strings.TrimSuffix(jalur, "/")
	}
	return jalur
}

// p66BadanFungsi memotong badan fungsi bernama dari sumber Go
// dengan pencocokan kurung kurawal.
func p66BadanFungsi(t *testing.T, sumber, tanda string) string {
	t.Helper()
	awal := strings.Index(sumber, tanda)
	if awal < 0 {
		t.Fatalf("P66: tanda %q tidak ditemukan", tanda)
	}
	buka := strings.Index(sumber[awal:], "{")
	if buka < 0 {
		t.Fatalf("P66: badan %q tidak ditemukan", tanda)
	}
	buka += awal
	kedalaman := 0
	for i := buka; i < len(sumber); i++ {
		switch sumber[i] {
		case '{':
			kedalaman++
		case '}':
			kedalaman--
			if kedalaman == 0 {
				return sumber[buka : i+1]
			}
		}
	}
	t.Fatalf("P66: badan %q tidak tertutup", tanda)
	return ""
}

var p66PolaDaftar = regexp.MustCompile(`\b\w+\.(Get|Post|Put|Delete|Head)\("([^"]+)"`)

// p66EkstrakDatar mengekstrak pendaftaran literal dari badan
// fungsi pendaftaran datar (pola gateway.Routes / auth.Routes).
func p66EkstrakDatar(badan, prefiks string, hasil map[string]bool) {
	for _, m := range p66PolaDaftar.FindAllStringSubmatch(badan, -1) {
		hasil[strings.ToUpper(m[1])+" "+p66Normal(prefiks+m[2])] = true
	}
}

// p66OperasiKode membangun himpunan operasi dari kode.
func p66OperasiKode(t *testing.T) map[string]bool {
	t.Helper()
	hasil := map[string]bool{}

	// Admin: route tree chi yang sebenarnya.
	r, ok := admin.NewHandlers(admin.Config{}).Routes().(chi.Router)
	if !ok {
		t.Fatalf("P66: admin Routes() bukan chi.Router")
	}
	err := chi.Walk(r, func(method string, route string, handler http.Handler, middlewares ...func(http.Handler) http.Handler) error {
		hasil[method+" "+p66Normal("/api/admin"+route)] = true
		return nil
	})
	if err != nil {
		t.Fatalf("P66: chi.Walk admin: %v", err)
	}

	// Permukaan kecil: ekstraksi sumber fungsi pendaftaran datar.
	baca := func(jalur string) string {
		b, err := os.ReadFile(jalur)
		if err != nil {
			t.Fatalf("P66: membaca %s: %v", jalur, err)
		}
		return string(b)
	}
	gw := p66BadanFungsi(t, baca("../internal/gateway/http.go"), "func (h *Handlers) Routes()")
	p66EkstrakDatar(gw, "/v1", hasil)
	au := p66BadanFungsi(t, baca("../internal/auth/handlers.go"), "func (h *Handlers) Routes()")
	p66EkstrakDatar(au, "/api/auth", hasil)

	// Router akar: mount + pendaftaran literal di buildRouter.
	akar := p66BadanFungsi(t, baca("../cmd/ai-gateway/main.go"), "func buildRouter(")
	for _, mount := range []string{`Mount("/api/auth"`, `Mount("/api/admin"`, `Mount("/v1"`} {
		if !strings.Contains(akar, mount) {
			t.Errorf("P66: buildRouter tidak lagi memuat %s — ekstraksi prefiks basi", mount)
		}
	}
	p66EkstrakDatar(akar, "", hasil) // /metrics GET+HEAD, /api/internal/tls-check
	// Probe kesehatan didaftarkan lewat loop atas peta literal
	// {"/healthz": ..., "/readyz": ...} dengan Get+Head per jalur.
	if strings.Contains(akar, `"/healthz": h.Live`) && strings.Contains(akar, `"/readyz": h.Ready`) &&
		strings.Contains(akar, "r.Get(path, handler)") && strings.Contains(akar, "r.Head(path, handler)") {
		for _, p := range []string{"/healthz", "/readyz"} {
			hasil["GET "+p] = true
			hasil["HEAD "+p] = true
		}
	} else {
		t.Errorf("P66: pola pendaftaran healthz/readyz di buildRouter berubah — ekstraksi basi")
	}
	return hasil
}

func TestP66ParitasRuteDuaArah(t *testing.T) {
	doc := p66MuatDokumen(t)
	api := p66OperasiAPI(doc)
	kode := p66OperasiKode(t)

	var hilang, hantu []string
	for op := range kode {
		if !api[op] {
			hilang = append(hilang, op)
		}
	}
	for op := range api {
		if !kode[op] {
			hantu = append(hantu, op)
		}
	}
	sort.Strings(hilang)
	sort.Strings(hantu)
	for _, op := range hilang {
		t.Errorf("P66: operasi kode %s hilang di OpenAPI", op)
	}
	for _, op := range hantu {
		t.Errorf("P66: operasi OpenAPI %s tidak ada di kode (hantu)", op)
	}
}

func TestP66HitunganDeskripsiInfo(t *testing.T) {
	doc := p66MuatDokumen(t)
	api := p66OperasiAPI(doc)
	hitung := func(prefiks ...string) int {
		n := 0
		for op := range api {
			jalur := strings.SplitN(op, " ", 2)[1]
			for _, p := range prefiks {
				if jalur == p || strings.HasPrefix(jalur, p+"/") {
					n++
					break
				}
			}
		}
		return n
	}
	kasus := []struct {
		pola  string
		label string
		nyata int
	}{
		{`/v1 \((\d+) operasi`, "/v1", hitung("/v1")},
		{`/api/auth \((\d+) operasi`, "/api/auth", hitung("/api/auth")},
		{`telemetri \((\d+) operasi`, "kesehatan & telemetri", hitung("/healthz", "/readyz", "/metrics")},
		{`/api/internal \((\d+) operasi`, "/api/internal", hitung("/api/internal")},
		{`/api/admin \((\d+) operasi`, "/api/admin", hitung("/api/admin")},
		{`total (\d+) operasi`, "total", len(api)},
	}
	for _, k := range kasus {
		m := regexp.MustCompile(k.pola).FindStringSubmatch(doc.Info.Description)
		if m == nil {
			t.Errorf("P66: deskripsi info tidak memuat hitungan %s", k.label)
			continue
		}
		var klaim int
		for _, c := range m[1] {
			klaim = klaim*10 + int(c-'0')
		}
		if klaim != k.nyata {
			t.Errorf("P66: deskripsi info mengklaim %s = %d operasi, nyata %d", k.label, klaim, k.nyata)
		}
	}
}

func TestP66KatalogModelMendeklarasikan403(t *testing.T) {
	doc := p66MuatDokumen(t)
	for _, jalur := range []string{"/v1/models", "/v1/models/{model}"} {
		op, ada := doc.Paths[jalur]["get"]
		if !ada {
			t.Fatalf("P66: GET %s tidak ada di OpenAPI", jalur)
		}
		var bentuk struct {
			Responses map[string]yaml.Node `yaml:"responses"`
		}
		if err := op.Decode(&bentuk); err != nil {
			t.Fatalf("P66: mengurai operasi GET %s: %v", jalur, err)
		}
		if _, ada := bentuk.Responses["403"]; !ada {
			t.Errorf("P66 B-1577 K-2: GET %s tidak mendeklarasikan 403 padahal gerbang cakupan B-1558 menerbitkannya", jalur)
		}
	}
}

func TestP66CookieSesiMenyebutNamaProduksi(t *testing.T) {
	doc := p66MuatDokumen(t)
	node, ada := doc.Components.SecuritySchemes["SessionCookie"]
	if !ada {
		t.Fatalf("P66: skema SessionCookie tidak ada")
	}
	var skema struct {
		Description string `yaml:"description"`
	}
	if err := node.Decode(&skema); err != nil {
		t.Fatalf("P66: mengurai SessionCookie: %v", err)
	}
	if !strings.Contains(skema.Description, "__Host-routex_session") {
		t.Errorf("P66 B-1577 K-3: deskripsi SessionCookie tidak menyebut nama produksi __Host-routex_session: %q", skema.Description)
	}
}
