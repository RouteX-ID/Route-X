package admin

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/gateway"
	"github.com/NexGen-X/Route-X/internal/security"
)

// bufferLog adalah penulis log test yang aman dipakai bersamaan.
type bufferLog struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (w *bufferLog) Write(p []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.b.Write(p)
}

func (w *bufferLog) String() string {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.b.String()
}

// TestSyncModelsAntigravityTanpaParameterHalaman membuktikan B-1245:
// provider beridentitas ganda (kind google + Antigravity) TIDAK boleh
// menerima parameter paginasi Google pada method v1internal
// fetchAvailableModels. Mock meniru frontend Google: query apa pun
// pada method itu ditolak 400 — di basis, sync mengirim
// ?pageSize=1000 dan gagal 502 (test ini merah); sesudah perbaikan
// RawQuery kosong dan sync berhasil. Provider Google biasa tetap
// menerima pageSize=1000 (perilaku B-206 tidak berubah).
func TestSyncModelsAntigravityTanpaParameterHalaman(t *testing.T) {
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

	// Mock upstream bersama: mencatat RawQuery per jenis method.
	var mu sync.Mutex
	var kueriFetch []string
	var kueriGoogle []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case strings.HasSuffix(r.URL.Path, ":loadCodeAssist"):
			_, _ = w.Write([]byte(`{"cloudaicompanionProject":"proj-b1245"}`))
		case strings.HasSuffix(r.URL.Path, ":fetchAvailableModels"):
			mu.Lock()
			kueriFetch = append(kueriFetch, r.URL.RawQuery)
			mu.Unlock()
			if r.URL.RawQuery != "" {
				// Frontend Google menolak parameter asing pada
				// method POST v1internal ini.
				w.WriteHeader(http.StatusBadRequest)
				_, _ = w.Write([]byte(`{"error":{"message":"parameter query tidak dikenal","status":"INVALID_ARGUMENT"}}`))
				return
			}
			_, _ = w.Write([]byte(`{"models":{"gemini-b1245":{"displayName":"Gemini B1245"}}}`))
		case r.URL.Path == "/v1beta/models":
			mu.Lock()
			kueriGoogle = append(kueriGoogle, r.URL.RawQuery)
			mu.Unlock()
			_, _ = w.Write([]byte(`{"models":[{"name":"models/gemini-b1245-biasa","supportedGenerationMethods":["generateContent"]}]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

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

	buatProvider := func(nama, base string) *upstream.Provider {
		prov, err := provRepo.Create(ctx, upstream.CreateProviderParams{
			Name: nama, DisplayName: nama, Kind: "google", BaseURL: base,
		})
		if err != nil {
			t.Fatalf("buat provider %s: %v", nama, err)
		}
		return prov
	}
	beriKredensialOAuth := func(prov *upstream.Provider, token security.Secret, denganProject bool) {
		cred, err := credRepo.Create(ctx, upstream.CreateCredentialParams{
			ProviderID: prov.ID, Label: "oauth:b1245@contoh.test", Secret: token,
		})
		if err != nil {
			t.Fatalf("buat kredensial %s: %v", prov.Name, err)
		}
		sesi, err := oauthRepo.UpsertSession(ctx, upstream.UpsertOAuthSessionParams{
			ProviderID:   prov.ID,
			CredentialID: cred.ID,
			AccountEmail: "b1245@contoh.test",
			Scopes:       []string{"https://www.googleapis.com/auth/cloud-platform"},
			RefreshToken: security.Secret("rt-b1245-uji"),
		})
		if err != nil {
			t.Fatalf("UpsertSession %s: %v", prov.Name, err)
		}
		if denganProject {
			if err := oauthRepo.UpdateCodeAssistProject(ctx, sesi.ID, "proj-b1245"); err != nil {
				t.Fatalf("UpdateCodeAssistProject %s: %v", prov.Name, err)
			}
		}
	}
	tokenNama := security.Secret("ya29." + strings.Join([]string{"uji", "b1245", "nama", "bukan", "asli"}, "-"))
	tokenHost := security.Secret("ya29." + strings.Join([]string{"uji", "b1245", "host", "bukan", "asli"}, "-"))

	// --- Kasus 1: identitas ganda lewat NAMA (pola provider live:
	// kind google, nama mengandung "antigravity") -------------------
	provNama := buatProvider("antigravity-b1245", srv.URL)
	beriKredensialOAuth(provNama, tokenNama, true)
	res, body := c.do(http.MethodPost, "/api/admin/upstreams/providers/"+provNama.ID+"/sync-models", map[string]any{}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("kasus nama: status %d, ingin 200 (body %s)", res.StatusCode, body)
	}
	var dto SyncModelsResponseDTO
	if err := json.Unmarshal(body, &dto); err != nil {
		t.Fatalf("kasus nama: urai dto: %v", err)
	}
	if dto.Count != 1 {
		t.Errorf("kasus nama: count = %d, ingin 1 (body %s)", dto.Count, body)
	}

	// --- Kasus 2: identitas ganda lewat HOST cloudcode-pa ----------
	// Base lokal memuat segmen host persis yang memicu klasifikasi
	// isAntigravity pada kode (strings.Contains atas base URL);
	// nama provider netral tanpa kata "antigravity".
	provHost := buatProvider("google-cloudcode-b1245", srv.URL+"/cloudcode-pa.googleapis.com")
	beriKredensialOAuth(provHost, tokenHost, false)
	res, body = c.do(http.MethodPost, "/api/admin/upstreams/providers/"+provHost.ID+"/sync-models", map[string]any{}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("kasus host: status %d, ingin 200 (body %s)", res.StatusCode, body)
	}
	if err := json.Unmarshal(body, &dto); err != nil {
		t.Fatalf("kasus host: urai dto: %v", err)
	}
	if dto.Count != 1 {
		t.Errorf("kasus host: count = %d, ingin 1 (body %s)", dto.Count, body)
	}

	mu.Lock()
	if len(kueriFetch) != 2 {
		t.Fatalf("fetchAvailableModels tercatat %d kali, ingin 2 (satu per kasus Antigravity)", len(kueriFetch))
	}
	for i, q := range kueriFetch {
		if q != "" {
			t.Errorf("fetchAvailableModels kasus %d: RawQuery = %q, ingin kosong (B-1245)", i+1, q)
		}
	}
	mu.Unlock()

	// --- Kasus 3: Google biasa — pageSize B-206 tetap terkirim -----
	provGoogle := buatProvider("google-b1245", srv.URL)
	res, body = c.do(http.MethodPost, "/api/admin/upstreams/providers/"+provGoogle.ID+"/sync-models", map[string]any{}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("kasus google biasa: status %d, ingin 200 (body %s)", res.StatusCode, body)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(kueriGoogle) != 1 {
		t.Fatalf("/v1beta/models tercatat %d kali, ingin 1", len(kueriGoogle))
	}
	if !strings.Contains(kueriGoogle[0], "pageSize=1000") {
		t.Errorf("google biasa: RawQuery = %q, ingin memuat pageSize=1000 (B-206 tetap)", kueriGoogle[0])
	}
}

// TestSyncModelsGalatUpstreamTercatatTersaring membuktikan B-1246:
// saat discovery non-2xx, error.message upstream dicatat ke log
// handler SESUDAH disaring dari kredensial yang dikirim, sementara
// pesan ke klien tetap generik seperti sebelumnya (tidak berubah,
// tidak membocorkan pesan upstream maupun token).
func TestSyncModelsGalatUpstreamTercatatTersaring(t *testing.T) {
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

	tokenMentah := "ya29." + strings.Join([]string{"uji", "b1246", "rahasia", "test"}, "-")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_, _ = io.WriteString(w, `{"error":{"message":"token `+tokenMentah+` ditolak: parameter tidak sah","status":"INVALID_ARGUMENT"}}`)
	}))
	defer srv.Close()

	provRepo := upstream.NewProviderRepo(env.pool)
	credRepo, err := upstream.NewCredentialRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewCredentialRepo: %v", err)
	}
	prov, err := provRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "antigravity-b1246", DisplayName: "Antigravity B1246", Kind: "google",
		BaseURL: srv.URL,
	})
	if err != nil {
		t.Fatalf("buat provider: %v", err)
	}
	if _, err := credRepo.Create(ctx, upstream.CreateCredentialParams{
		ProviderID: prov.ID, Label: "oauth:b1246@contoh.test", Secret: security.Secret(tokenMentah),
	}); err != nil {
		t.Fatalf("buat kredensial: %v", err)
	}

	// Tangkap log handler ke buffer.
	logBuf := &bufferLog{}
	env.handlers.logger = slog.New(slog.NewJSONHandler(logBuf, nil))

	res, body := c.do(http.MethodPost, "/api/admin/upstreams/providers/"+prov.ID+"/sync-models", map[string]any{}, true)
	if res.StatusCode != http.StatusBadGateway {
		t.Fatalf("status %d, ingin 502 (body %s)", res.StatusCode, body)
	}
	// Pesan klien TIDAK berubah dan tidak membocorkan apa pun.
	if !strings.Contains(string(body), "Upstream mengembalikan status 400") {
		t.Errorf("pesan klien berubah: body %s", body)
	}
	if strings.Contains(string(body), "ditolak") || strings.Contains(string(body), tokenMentah) {
		t.Errorf("pesan klien membocorkan isi upstream/token: body %s", body)
	}

	catatan := logBuf.String()
	if !strings.Contains(catatan, "ditolak: parameter tidak sah") {
		t.Errorf("error.message upstream tidak tercatat di log (B-1246); log: %s", catatan)
	}
	if !strings.Contains(catatan, "[REDACTED]") {
		t.Errorf("pesan tercatat tidak memuat penanda saring [REDACTED]; log: %s", catatan)
	}
	if strings.Contains(catatan, tokenMentah) {
		t.Errorf("TOKEN MENTAH tercatat di log; log: %s", catatan)
	}
}
