package admin

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/oauth"
	"github.com/NexGen-X/Route-X/internal/security"
)

// fixtureKuotaAdmin adalah bentuk respons retrieveUserQuotaSummary
// yang terbukti dari akun pemilik: tiga grup ("Gemini Models",
// "Claude and GPT models", "Gemini 4 Argon") dan lima bucket yang
// dikenal, termasuk gemini-argon-wtu-weekly.
const fixtureKuotaAdmin = `{
	"groups": [
		{
			"displayName": "Gemini Models",
			"buckets": [
				{"bucketId": "gemini-5h", "displayName": "Gemini 5h", "window": "5h", "remainingFraction": 0.8, "resetTime": "2026-11-10T15:00:00Z", "disabled": false},
				{"bucketId": "gemini-weekly", "displayName": "Gemini Weekly", "window": "weekly", "remainingFraction": 0.5, "resetTime": "2026-11-16T00:00:00Z", "disabled": false}
			]
		},
		{
			"displayName": "Claude and GPT models",
			"buckets": [
				{"bucketId": "3p-5h", "displayName": "Third Party 5h", "window": "5h", "remainingFraction": 0.9, "resetTime": "2026-11-10T15:30:00Z", "disabled": false},
				{"bucketId": "3p-weekly", "displayName": "Third Party Weekly", "window": "weekly", "remainingFraction": 0.7, "resetTime": "2026-11-16T00:00:00Z", "disabled": false}
			]
		},
		{
			"displayName": "Gemini 4 Argon",
			"buckets": [
				{"bucketId": "gemini-argon-wtu-weekly", "displayName": "Argon WTU Weekly", "window": "weekly", "remainingFraction": 0.6, "resetTime": "2026-11-16T00:00:00Z", "disabled": false}
			]
		}
	]
}`

const (
	tokenAwalKuotaUji = "token-akses-awal-kuota"
	tokenBaruKuotaUji = "token-akses-baru-kuota"
	projectKuotaUji   = "proj-kuota-uji"
)

// mockKuotaAdmin adalah server tiruan upstream untuk uji kuota:
// melayani retrieveUserQuotaSummary (perilaku ditentukan balasKuota),
// endpoint token OAuth (untuk jalur refresh 401), dan loadCodeAssist
// (jangan sampai terpakai bila project tersimpan — tetap dilayani
// agar kegagalannya tidak menyamar sebagai kegagalan kuota).
type mockKuotaAdmin struct {
	mu         sync.Mutex
	hitKuota   int
	hitToken   int
	authKuota  []string
	bodyKuota  [][]byte
	balasKuota func(panggilan int, auth string) (int, string)
}

func (m *mockKuotaAdmin) handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mentah, _ := io.ReadAll(r.Body)
		m.mu.Lock()
		switch {
		case strings.HasSuffix(r.URL.Path, ":retrieveUserQuotaSummary"):
			m.hitKuota++
			panggilan := m.hitKuota
			auth := r.Header.Get("Authorization")
			m.authKuota = append(m.authKuota, auth)
			m.bodyKuota = append(m.bodyKuota, mentah)
			balas := m.balasKuota
			m.mu.Unlock()
			status, body := balas(panggilan, auth)
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(status)
			_, _ = w.Write([]byte(body))
		case r.URL.Path == "/token":
			m.hitToken++
			m.mu.Unlock()
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(fmt.Sprintf(`{"access_token":%q,"expires_in":3600,"token_type":"Bearer"}`, tokenBaruKuotaUji)))
		case strings.HasSuffix(r.URL.Path, ":loadCodeAssist"):
			m.mu.Unlock()
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"cloudaicompanionProject":"proj-dari-load"}`))
		default:
			m.mu.Unlock()
			http.NotFound(w, r)
		}
	})
}

func (m *mockKuotaAdmin) hit() (kuota, token int) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.hitKuota, m.hitToken
}

func (m *mockKuotaAdmin) authTerakhir() string {
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.authKuota) == 0 {
		return ""
	}
	return m.authKuota[len(m.authKuota)-1]
}

func (m *mockKuotaAdmin) bodyTerakhir() []byte {
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.bodyKuota) == 0 {
		return nil
	}
	return m.bodyKuota[len(m.bodyKuota)-1]
}

// lingkunganKuota menyiapkan env uji lengkap untuk endpoint kuota:
// provider + kredensial (secret = access token awal) + sesi OAuth
// ber-project tersimpan, klien OAuth handler menunjuk server tiruan.
func lingkunganKuota(t *testing.T, balas func(panggilan int, auth string) (int, string)) (*testEnv, *adminClient, *mockKuotaAdmin, *upstream.OAuthRepo, *upstream.Provider, *upstream.OAuthSessionMeta) {
	t.Helper()
	env := setupTestEnv(t)
	ctx := context.Background()
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	mock := &mockKuotaAdmin{balasKuota: balas}
	srv := httptest.NewServer(mock.handler())
	t.Cleanup(srv.Close)

	oauthRepo, err := upstream.NewOAuthRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewOAuthRepo: %v", err)
	}
	env.handlers.oauthRepo = oauthRepo
	env.handlers.oauthClient = oauth.NewGoogleOAuthClient(srv.Client()).
		WithKuotaSummaryEndpoint(srv.URL + "/v1internal:retrieveUserQuotaSummary").
		WithTokenEndpoint(srv.URL + "/token").
		WithCodeAssistEndpoint(srv.URL + "/v1internal:loadCodeAssist")

	provRepo := upstream.NewProviderRepo(env.pool)
	prov, err := provRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "antigravity-kuota", DisplayName: "Antigravity Kuota", Kind: "google",
		BaseURL: "https://daily-cloudcode-pa.googleapis.com",
	})
	if err != nil {
		t.Fatalf("buat provider: %v", err)
	}
	cred, err := env.handlers.credentialRepo.Create(ctx, upstream.CreateCredentialParams{
		ProviderID: prov.ID, Label: "oauth:kuota@contoh.test", Secret: security.Secret(tokenAwalKuotaUji),
	})
	if err != nil {
		t.Fatalf("buat kredensial: %v", err)
	}
	sesi, err := oauthRepo.UpsertSession(ctx, upstream.UpsertOAuthSessionParams{
		ProviderID:   prov.ID,
		CredentialID: cred.ID,
		AccountEmail: "kuota@contoh.test",
		Scopes:       []string{"https://www.googleapis.com/auth/cloud-platform"},
		RefreshToken: security.Secret("rt-kuota-uji"),
	})
	if err != nil {
		t.Fatalf("UpsertSession: %v", err)
	}
	if err := oauthRepo.UpdateCodeAssistProject(ctx, sesi.ID, projectKuotaUji); err != nil {
		t.Fatalf("UpdateCodeAssistProject: %v", err)
	}
	return env, c, mock, oauthRepo, prov, sesi
}

func jalurKuota(prov *upstream.Provider, sesi *upstream.OAuthSessionMeta) string {
	return "/api/admin/upstreams/providers/" + prov.ID + "/oauth/sessions/" + sesi.ID + "/quota"
}

func ambilKuotaDTO(t *testing.T, c *adminClient, jalur string) (KuotaSesiResponseDTO, []byte) {
	t.Helper()
	res, body := c.do(http.MethodGet, jalur, nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("GET %s: status %d, body %s", jalur, res.StatusCode, body)
	}
	var dto KuotaSesiResponseDTO
	if err := json.Unmarshal(body, &dto); err != nil {
		t.Fatalf("urai respons kuota: %v (body %s)", err, body)
	}
	return dto, body
}

// TestKuotaSesiOK membuktikan kasus (a): project tersimpan terkirim
// sebagai body, DTO groups persis fixture (termasuk grup Argon dan
// bucket gemini-argon-wtu-weekly), status ok.
func TestKuotaSesiOK(t *testing.T) {
	_, c, mock, _, prov, sesi := lingkunganKuota(t, func(int, string) (int, string) {
		return http.StatusOK, fixtureKuotaAdmin
	})

	dto, _ := ambilKuotaDTO(t, c, jalurKuota(prov, sesi))
	if dto.Status != StatusKuotaOK {
		t.Fatalf("status = %q, ingin ok (dto %+v)", dto.Status, dto)
	}
	if dto.SessionID != sesi.ID || dto.AccountEmail != "kuota@contoh.test" {
		t.Errorf("identitas dto = %q/%q, ingin sesi %q", dto.SessionID, dto.AccountEmail, sesi.ID)
	}
	if dto.DariCache {
		t.Error("panggilan pertama tidak boleh dari_cache")
	}
	if len(dto.Groups) != 3 {
		t.Fatalf("jumlah grup = %d, ingin 3", len(dto.Groups))
	}
	if dto.Groups[0].DisplayName != "Gemini Models" || len(dto.Groups[0].Buckets) != 2 {
		t.Errorf("grup pertama = %+v, ingin Gemini Models berisi 2 bucket", dto.Groups[0])
	}
	argon := dto.Groups[2]
	if argon.DisplayName != "Gemini 4 Argon" || len(argon.Buckets) != 1 {
		t.Fatalf("grup argon = %+v, ingin Gemini 4 Argon berisi 1 bucket", argon)
	}
	b := argon.Buckets[0]
	if b.BucketID != "gemini-argon-wtu-weekly" || b.RemainingFraction == nil || *b.RemainingFraction != 0.6 {
		t.Errorf("bucket argon = %+v, ingin gemini-argon-wtu-weekly fraksi 0.6", b)
	}

	var kiriman map[string]any
	if err := json.Unmarshal(mock.bodyTerakhir(), &kiriman); err != nil {
		t.Fatalf("body kuota bukan JSON: %v", err)
	}
	if kiriman["project"] != projectKuotaUji {
		t.Errorf("body project = %v, ingin project tersimpan %q", kiriman["project"], projectKuotaUji)
	}
	if got := mock.authTerakhir(); got != "Bearer "+tokenAwalKuotaUji {
		t.Errorf("Authorization kuota = %q, ingin Bearer token awal sesi", got)
	}
}

// TestKuotaSesiCache membuktikan kasus (b): panggilan kedua tanpa
// refresh melayani cache (hit server tidak bertambah, dari_cache
// true, diambil_pada tetap waktu ambil asli); refresh=true memaksa
// pengambilan baru.
func TestKuotaSesiCache(t *testing.T) {
	_, c, mock, _, prov, sesi := lingkunganKuota(t, func(int, string) (int, string) {
		return http.StatusOK, fixtureKuotaAdmin
	})
	jalur := jalurKuota(prov, sesi)

	pertama, _ := ambilKuotaDTO(t, c, jalur)
	kedua, _ := ambilKuotaDTO(t, c, jalur)
	if hit, _ := mock.hit(); hit != 1 {
		t.Fatalf("hit kuota sesudah 2 panggilan = %d, ingin 1 (cache)", hit)
	}
	if !kedua.DariCache {
		t.Error("panggilan kedua harus dari_cache=true")
	}
	if !kedua.DiambilPada.Equal(pertama.DiambilPada) {
		t.Errorf("diambil_pada cache = %v, ingin waktu ambil asli %v", kedua.DiambilPada, pertama.DiambilPada)
	}

	ketiga, _ := ambilKuotaDTO(t, c, jalur+"?refresh=true")
	if hit, _ := mock.hit(); hit != 2 {
		t.Fatalf("hit kuota sesudah refresh=true = %d, ingin 2", hit)
	}
	if ketiga.DariCache {
		t.Error("panggilan refresh=true tidak boleh dari_cache")
	}
}

// TestKuotaSesiAksesDitolak membuktikan kasus (c): 403 upstream
// menjadi status akses_ditolak berpesan jujur, tetap HTTP 200.
func TestKuotaSesiAksesDitolak(t *testing.T) {
	_, c, _, _, prov, sesi := lingkunganKuota(t, func(int, string) (int, string) {
		return http.StatusForbidden, `{"error":{"code":403,"message":"forbidden","status":"PERMISSION_DENIED"}}`
	})

	dto, _ := ambilKuotaDTO(t, c, jalurKuota(prov, sesi))
	if dto.Status != StatusKuotaAksesDitolak {
		t.Fatalf("status = %q, ingin akses_ditolak", dto.Status)
	}
	if dto.Pesan != pesanKuotaAksesDitolak {
		t.Errorf("pesan = %q, ingin pesan akses_ditolak baku", dto.Pesan)
	}
	if dto.Groups == nil || len(dto.Groups) != 0 {
		t.Errorf("groups = %v, ingin [] kosong", dto.Groups)
	}
}

// TestKuotaSesi401Nonaktif membuktikan kasus (d): 401 pada sesi
// NONAKTIF langsung token_kedaluwarsa TANPA panggilan ke endpoint
// token (tidak ada percobaan refresh untuk sesi mati).
func TestKuotaSesi401Nonaktif(t *testing.T) {
	_, c, mock, oauthRepo, prov, sesi := lingkunganKuota(t, func(int, string) (int, string) {
		return http.StatusUnauthorized, `{"error":{"code":401,"message":"unauthenticated","status":"UNAUTHENTICATED"}}`
	})
	if err := oauthRepo.SetEnabled(context.Background(), sesi.ID, false); err != nil {
		t.Fatalf("SetEnabled(false): %v", err)
	}

	dto, _ := ambilKuotaDTO(t, c, jalurKuota(prov, sesi))
	if dto.Status != StatusKuotaTokenKedaluwarsa {
		t.Fatalf("status = %q, ingin token_kedaluwarsa", dto.Status)
	}
	hitKuota, hitToken := mock.hit()
	if hitToken != 0 {
		t.Errorf("endpoint token terpanggil %d kali untuk sesi nonaktif, ingin 0", hitToken)
	}
	if hitKuota != 1 {
		t.Errorf("hit kuota = %d, ingin tepat 1 (tanpa panggilan ulang)", hitKuota)
	}
}

// TestKuotaSesi401RefreshBerhasil membuktikan kasus (e): 401 pada
// sesi AKTIF memicu SATU refresh lewat endpoint token mock, lalu
// panggilan kuota kedua memakai access token BARU dan berhasil.
func TestKuotaSesi401RefreshBerhasil(t *testing.T) {
	_, c, mock, _, prov, sesi := lingkunganKuota(t, func(_ int, auth string) (int, string) {
		if auth == "Bearer "+tokenBaruKuotaUji {
			return http.StatusOK, fixtureKuotaAdmin
		}
		return http.StatusUnauthorized, `{"error":{"code":401,"message":"unauthenticated","status":"UNAUTHENTICATED"}}`
	})

	dto, _ := ambilKuotaDTO(t, c, jalurKuota(prov, sesi))
	if dto.Status != StatusKuotaOK {
		t.Fatalf("status = %q, ingin ok sesudah refresh (dto %+v)", dto.Status, dto)
	}
	hitKuota, hitToken := mock.hit()
	if hitToken != 1 {
		t.Errorf("endpoint token terpanggil %d kali, ingin tepat 1", hitToken)
	}
	if hitKuota != 2 {
		t.Errorf("hit kuota = %d, ingin 2 (awal 401 + ulang token baru)", hitKuota)
	}
	if got := mock.authTerakhir(); got != "Bearer "+tokenBaruKuotaUji {
		t.Errorf("Authorization panggilan ulang = %q, ingin Bearer token baru hasil refresh", got)
	}
}

// TestKuotaSesiProviderLain membuktikan kasus (f): sesi milik
// provider lain yang diakses lewat URL provider ini dijawab 404 —
// keberadaannya tidak terkonfirmasi.
func TestKuotaSesiProviderLain(t *testing.T) {
	env, c, _, _, prov, sesi := lingkunganKuota(t, func(int, string) (int, string) {
		return http.StatusOK, fixtureKuotaAdmin
	})
	provRepo := upstream.NewProviderRepo(env.pool)
	provLain, err := provRepo.Create(context.Background(), upstream.CreateProviderParams{
		Name: "provider-lain-kuota", DisplayName: "Provider Lain", Kind: "google",
		BaseURL: "https://daily-cloudcode-pa.googleapis.com",
	})
	if err != nil {
		t.Fatalf("buat provider lain: %v", err)
	}
	_ = prov

	res, body := c.do(http.MethodGet, jalurKuota(provLain, sesi), nil, false)
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("status = %d, ingin 404 (body %s)", res.StatusCode, body)
	}
}

// TestKuotaCacheDedupDanSegar mengunci mekanisme cache kuota tanpa
// DB: klaim kedua atas pengambilan yang sedang berjalan BUKAN
// pemilik (dedup in-flight), penunggu terbangun dengan hasil yang
// sama sesudah selesaikan, hasil ok bertahan sebagai entri segar,
// dan hasil gagal membuang entri agar panggilan berikut mencoba lagi.
func TestKuotaCacheDedupDanSegar(t *testing.T) {
	s := newKuotaCacheState()
	e1, pemilik1 := s.klaim("sesi-1")
	if !pemilik1 {
		t.Fatal("klaim pertama harus menjadi pemilik")
	}
	e2, pemilik2 := s.klaim("sesi-1")
	if pemilik2 || e2 != e1 {
		t.Fatal("klaim kedua harus menunggu entri in-flight yang sama")
	}
	if _, ada := s.ambilSegar("sesi-1", time.Now()); ada {
		t.Fatal("entri in-flight tidak boleh terbaca sebagai entri segar")
	}

	dto := KuotaSesiResponseDTO{
		SessionID:   "sesi-1",
		Status:      StatusKuotaOK,
		DiambilPada: time.Now(),
		Groups:      make([]KuotaGrupDTO, 0),
	}
	selesaikan := make(chan struct{})
	go func() {
		defer close(selesaikan)
		<-e2.selesai
		if e2.dto.Status != StatusKuotaOK {
			t.Errorf("dto penunggu = %q, ingin ok", e2.dto.Status)
		}
	}()
	s.selesaikan("sesi-1", e1, dto, false, true)
	<-selesaikan

	segara, ada := s.ambilSegar("sesi-1", time.Now())
	if !ada || segara.Status != StatusKuotaOK {
		t.Fatalf("entri segar = %+v ada=%v, ingin dto ok tersimpan", segara, ada)
	}
	if _, ada := s.ambilSegar("sesi-1", time.Now().Add(kuotaCacheTTL+time.Second)); ada {
		t.Error("entri melewati TTL tidak boleh terbaca segar")
	}

	// Hasil gagal tidak dipertahankan.
	e3, pemilik3 := s.klaim("sesi-2")
	if !pemilik3 {
		t.Fatal("klaim sesi-2 harus menjadi pemilik")
	}
	s.selesaikan("sesi-2", e3, KuotaSesiResponseDTO{SessionID: "sesi-2", Status: StatusKuotaGagal, DiambilPada: time.Now()}, false, false)
	if _, ada := s.ambilSegar("sesi-2", time.Now()); ada {
		t.Error("hasil gagal tidak boleh tersaji dari cache")
	}
	if _, pemilikBaru := s.klaim("sesi-2"); !pemilikBaru {
		t.Error("sesudah hasil gagal, klaim berikut harus menjadi pemilik baru")
	}
}

// TestKuotaSesiTidakAdaData membuktikan kasus (g): upstream 200
// dengan body {} berarti tidak_ada_data — groups tetap [] (bukan
// null), bukan status ok berkesan kuota kosong.
func TestKuotaSesiTidakAdaData(t *testing.T) {
	_, c, _, _, prov, sesi := lingkunganKuota(t, func(int, string) (int, string) {
		return http.StatusOK, `{}`
	})

	dto, body := ambilKuotaDTO(t, c, jalurKuota(prov, sesi))
	if dto.Status != StatusKuotaTidakAdaData {
		t.Fatalf("status = %q, ingin tidak_ada_data", dto.Status)
	}
	if dto.Pesan != pesanKuotaTidakAdaData {
		t.Errorf("pesan = %q, ingin pesan tidak_ada_data baku", dto.Pesan)
	}
	if dto.Groups == nil || len(dto.Groups) != 0 {
		t.Errorf("groups = %v, ingin [] kosong non-nil", dto.Groups)
	}
	if !strings.Contains(string(body), `"groups":[]`) {
		t.Errorf("body tidak memuat groups [] eksplisit: %s", body)
	}
}
