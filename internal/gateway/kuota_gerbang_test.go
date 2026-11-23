package gateway

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	oauthpkg "github.com/NexGen-X/Route-X/internal/oauth"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/security"
)

// Test pre-filter kuota Antigravity (Fase 45 P1-b). Sumber kuota,
// daftar sesi, pembuka kredensial, dan egress semuanya palsu dan bisa
// disuntik: yang diuji adalah keputusan gerbang + integrasinya di
// Executor, bukan jaringan maupun database.
//
// Placeholder rahasia test memakai pola GANTI_... sesuai konvensi repo.

const tokenKuotaUji = "GANTI_token_kuota_uji"

// --- Palsu-palsu sumber gerbang -------------------------------------------

type sesiKuotaPalsu struct {
	mu        sync.Mutex
	perProv   map[string][]*upstream.OAuthSessionMeta
	err       error
	panggilan int
}

func (s *sesiKuotaPalsu) ListSessionsByProviderID(_ context.Context, providerID string) ([]*upstream.OAuthSessionMeta, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.panggilan++
	if s.err != nil {
		return nil, s.err
	}
	return s.perProv[providerID], nil
}

func (s *sesiKuotaPalsu) jumlahPanggilan() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.panggilan
}

type revealKuotaPalsu struct {
	perKred map[string]security.Secret
	err     error
}

func (r *revealKuotaPalsu) Reveal(_ context.Context, id string) (security.Secret, error) {
	if r.err != nil {
		return "", r.err
	}
	secret, ada := r.perKred[id]
	if !ada {
		return "", errors.New("kredensial tidak ditemukan")
	}
	return secret, nil
}

type egressKuotaPalsu struct {
	url security.Secret
	err error
}

func (e *egressKuotaPalsu) ProxyURL(_ context.Context, _ string) (security.Secret, error) {
	if e.err != nil {
		return "", e.err
	}
	return e.url, nil
}

type klienKuotaPalsu struct {
	mu            sync.Mutex
	summary       *oauthpkg.KuotaSummary
	err           error
	project       string
	errProject    error
	panggilan     int
	panggilanProj int
	tokenTerakhir string
	projTerakhir  string
}

func (k *klienKuotaPalsu) AmbilKuotaSummary(_ context.Context, accessToken string, project string, _ security.Secret) (*oauthpkg.KuotaSummary, error) {
	k.mu.Lock()
	defer k.mu.Unlock()
	k.panggilan++
	k.tokenTerakhir = accessToken
	k.projTerakhir = project
	if k.err != nil {
		return nil, k.err
	}
	return k.summary, nil
}

func (k *klienKuotaPalsu) LoadCodeAssistProject(_ context.Context, _ string, _ security.Secret) (string, error) {
	k.mu.Lock()
	defer k.mu.Unlock()
	k.panggilanProj++
	if k.errProject != nil {
		return "", k.errProject
	}
	return k.project, nil
}

func (k *klienKuotaPalsu) jumlahPanggilan() int {
	k.mu.Lock()
	defer k.mu.Unlock()
	return k.panggilan
}

func (k *klienKuotaPalsu) atur(summary *oauthpkg.KuotaSummary, err error) {
	k.mu.Lock()
	defer k.mu.Unlock()
	k.summary = summary
	k.err = err
}

// --- Penyusun fixture ------------------------------------------------------

func kandidatAntigravityUji(nama string) *upstream.RouteCandidate {
	return kandidat(nama, func(c *upstream.RouteCandidate) {
		c.Kind = upstream.KindGoogle
		c.BaseURL = "https://daily-cloudcode-pa.googleapis.com"
	})
}

func sesiKuotaUji(id, providerID, kredensialID string) *upstream.OAuthSessionMeta {
	project := "GANTI_project_uji"
	return &upstream.OAuthSessionMeta{
		ID:                id,
		ProviderID:        providerID,
		CredentialID:      kredensialID,
		AccountEmail:      "uji@example.invalid",
		Enabled:           true,
		CodeAssistProject: &project,
	}
}

func fraksiKuotaUji(f float64) *float64 { return &f }

func resetDepanKuotaUji() string { return time.Now().Add(2 * time.Hour).UTC().Format(time.RFC3339) }

func ringkasanKuotaUji(bucket ...oauthpkg.KuotaBucket) *oauthpkg.KuotaSummary {
	return &oauthpkg.KuotaSummary{Grup: []oauthpkg.KuotaGrup{{Nama: "grup-uji", Bucket: bucket}}}
}

func ringkasanHabisKuotaUji() *oauthpkg.KuotaSummary {
	return ringkasanKuotaUji(
		oauthpkg.KuotaBucket{BucketID: "b1", RemainingFraction: fraksiKuotaUji(0), ResetTime: resetDepanKuotaUji()},
		oauthpkg.KuotaBucket{BucketID: "b2", RemainingFraction: fraksiKuotaUji(0), ResetTime: resetDepanKuotaUji()},
	)
}

// gerbangKuotaUji merakit gerbang dengan satu provider Antigravity
// "ag" yang punya satu sesi aktif berkredensial "kred-ag".
func gerbangKuotaUji(klien *klienKuotaPalsu) (*GerbangKuota, *sesiKuotaPalsu) {
	cand := kandidatAntigravityUji("ag")
	sesi := &sesiKuotaPalsu{perProv: map[string][]*upstream.OAuthSessionMeta{
		cand.ProviderID: {sesiKuotaUji("sesi-ag", cand.ProviderID, "kred-ag")},
	}}
	g := NewGerbangKuota(GerbangKuotaDeps{
		Sesi:       sesi,
		Kredensial: &revealKuotaPalsu{perKred: map[string]security.Secret{"kred-ag": security.Secret(tokenKuotaUji)}},
		Klien:      klien,
	})
	return g, sesi
}

func executorKuotaUji(g PenyisihKuota) *Executor {
	return NewExecutor(nil, nil,
		WithJitterFunc(func(n int64) int64 { return n }),
		WithSleepFunc(func(ctx context.Context, _ time.Duration) error { return ctx.Err() }),
		WithGerbangKuota(g),
	)
}

// Test 1 (wajib): akun terbukti habis — semua bucket ≤ 0 dan reset di
// masa depan — dilewati; upstream inferensi tidak dihubungi untuk akun
// itu, dan lewatan tercatat sebagai Attempt ber-SkipReason kuota.
func TestGerbangKuota1_AkunTerbuktiHabisDilewati(t *testing.T) {
	klien := &klienKuotaPalsu{summary: ringkasanHabisKuotaUji()}
	g, _ := gerbangKuotaUji(klien)
	ag := kandidatAntigravityUji("ag")

	if !g.ProviderHabis(context.Background(), ag) {
		t.Fatalf("ProviderHabis = false, mau true untuk ringkasan semua bucket habis ber-reset masa depan")
	}

	e := executorKuotaUji(g)
	var dipanggil []string
	out := Execute(context.Background(), e,
		rencana("gemini-uji", 1, 0, ag, kandidat("sehat")),
		opPencatat(&dipanggil))

	if out.Err != nil {
		t.Fatalf("Err = %v, mau sukses lewat kandidat sehat", out.Err)
	}
	if len(dipanggil) != 1 || dipanggil[0] != "sehat" {
		t.Fatalf("kandidat yang dihubungi inferensi = %v, mau hanya [sehat] — akun habis tidak boleh dihubungi", dipanggil)
	}
	if len(out.Attempts) != 2 {
		t.Fatalf("jumlah percobaan = %d, mau 2 (1 lewatan kuota + 1 berhasil): %+v", len(out.Attempts), out.Attempts)
	}
	lewat := out.Attempts[0]
	if lewat.ProviderName != "ag" || !strings.Contains(lewat.SkipReason, "kuota") {
		t.Fatalf("percobaan pertama = %+v, mau lewatan kandidat ag ber-SkipReason menyebut kuota", lewat)
	}
	if klien.tokenTerakhir != tokenKuotaUji {
		t.Fatalf("token yang dipakai gerbang = %q, mau token hasil Reveal kredensial sesi", klien.tokenTerakhir)
	}
}

// Test 2 (wajib): sumber kuota mati/error → fail-open mutlak: himpunan
// kandidat yang dicoba IDENTIK dengan tanpa gerbang.
func TestGerbangKuota2_SumberMatiFailOpenIdentik(t *testing.T) {
	jalankan := func(e *Executor) ([]string, *Outcome[string]) {
		var dipanggil []string
		out := Execute(context.Background(), e,
			rencana("gemini-uji", 1, 0, kandidatAntigravityUji("ag"), kandidat("sehat")),
			func(_ context.Context, c *upstream.RouteCandidate) (string, error) {
				dipanggil = append(dipanggil, c.ProviderName)
				if c.ProviderName == "ag" {
					return "", providers.Newf(providers.ErrKindServer, c.ProviderName, "upstream ag menolak uji")
				}
				return "ok", nil
			})
		return dipanggil, out
	}

	tanpaGerbang, _ := executorUji(nil)
	urutTanpa, outTanpa := jalankan(tanpaGerbang)

	// Sumber kuota menjawab error jaringan.
	klien := &klienKuotaPalsu{err: errors.New("jaringan kuota putus")}
	g, _ := gerbangKuotaUji(klien)
	urutDengan, outDengan := jalankan(executorKuotaUji(g))

	if strings.Join(urutDengan, ",") != strings.Join(urutTanpa, ",") {
		t.Fatalf("urutan kandidat yang dicoba dengan gerbang mati = %v, mau identik tanpa gerbang %v", urutDengan, urutTanpa)
	}
	if outDengan.Err != nil || outTanpa.Err != nil {
		t.Fatalf("Err dengan gerbang = %v / tanpa = %v, mau keduanya sukses lewat kandidat sehat", outDengan.Err, outTanpa.Err)
	}
	for _, a := range outDengan.Attempts {
		if strings.Contains(a.SkipReason, "kuota") {
			t.Fatalf("ada lewatan kuota %+v padahal sumber kuota mati — fail-open dilanggar", a)
		}
	}

	// Daftar sesi yang gagal dibaca juga fail-open.
	klien2 := &klienKuotaPalsu{summary: ringkasanHabisKuotaUji()}
	g2, sesi2 := gerbangKuotaUji(klien2)
	sesi2.err = errors.New("database sesi tidak terjangkau")
	if g2.ProviderHabis(context.Background(), kandidatAntigravityUji("ag")) {
		t.Fatalf("ProviderHabis = true padahal daftar sesi gagal dibaca, mau false (fail-open)")
	}
	if klien2.jumlahPanggilan() != 0 {
		t.Fatalf("klien kuota dipanggil %d kali padahal sesi tidak terbaca, mau 0", klien2.jumlahPanggilan())
	}
}

// Test 3 (wajib): satu bucket berfraksi nil (tidak diketahui) → akun dipakai.
func TestGerbangKuota3_FraksiNilAkunDipakai(t *testing.T) {
	klien := &klienKuotaPalsu{summary: ringkasanKuotaUji(
		oauthpkg.KuotaBucket{BucketID: "b1", RemainingFraction: fraksiKuotaUji(0), ResetTime: resetDepanKuotaUji()},
		oauthpkg.KuotaBucket{BucketID: "b2", RemainingFraction: nil, ResetTime: resetDepanKuotaUji()},
	)}
	g, _ := gerbangKuotaUji(klien)
	if g.ProviderHabis(context.Background(), kandidatAntigravityUji("ag")) {
		t.Fatalf("ProviderHabis = true padahal satu bucket berfraksi nil (tidak diketahui), mau false")
	}
}

// Test 4 (wajib): satu bucket berfraksi > 0 → akun dipakai.
func TestGerbangKuota4_FraksiPositifAkunDipakai(t *testing.T) {
	klien := &klienKuotaPalsu{summary: ringkasanKuotaUji(
		oauthpkg.KuotaBucket{BucketID: "b1", RemainingFraction: fraksiKuotaUji(0), ResetTime: resetDepanKuotaUji()},
		oauthpkg.KuotaBucket{BucketID: "b2", RemainingFraction: fraksiKuotaUji(0.25), ResetTime: resetDepanKuotaUji()},
	)}
	g, _ := gerbangKuotaUji(klien)
	if g.ProviderHabis(context.Background(), kandidatAntigravityUji("ag")) {
		t.Fatalf("ProviderHabis = true padahal satu bucket masih berfraksi 0.25, mau false")
	}
}

// Test 5 (wajib): ResetTime lampau → akun dipakai. ResetTime yang tidak
// terurai juga menggugurkan bukti habis.
func TestGerbangKuota5_ResetLampauAtauRusakAkunDipakai(t *testing.T) {
	for _, reset := range []string{
		time.Now().Add(-time.Hour).UTC().Format(time.RFC3339), // lampau
		"bukan-waktu", // tidak terurai
		"",            // kosong
	} {
		klien := &klienKuotaPalsu{summary: ringkasanKuotaUji(
			oauthpkg.KuotaBucket{BucketID: "b1", RemainingFraction: fraksiKuotaUji(0), ResetTime: reset},
		)}
		g, _ := gerbangKuotaUji(klien)
		if g.ProviderHabis(context.Background(), kandidatAntigravityUji("ag")) {
			t.Fatalf("ProviderHabis = true untuk ResetTime %q, mau false", reset)
		}
	}
}

// Test 6 (wajib): kandidat non-Antigravity tidak pernah dikonsultasikan
// ke gerbang — sumber sesi maupun klien kuota tidak disentuh sama sekali.
func TestGerbangKuota6_NonAntigravityTidakDikonsultasikan(t *testing.T) {
	klien := &klienKuotaPalsu{summary: ringkasanHabisKuotaUji()}
	g, sesi := gerbangKuotaUji(klien)

	// Provider OpenAI biasa.
	if g.ProviderHabis(context.Background(), kandidat("openai-biasa")) {
		t.Fatalf("ProviderHabis = true untuk kandidat OpenAI, mau false")
	}
	// Provider Google Gemini biasa (bukan Antigravity): kind Google
	// tetapi host bukan cloudcode-pa dan nama tanpa "antigravity".
	gemini := kandidat("gemini-biasa", func(c *upstream.RouteCandidate) {
		c.Kind = upstream.KindGoogle
		c.BaseURL = "https://generativelanguage.googleapis.com"
	})
	if g.ProviderHabis(context.Background(), gemini) {
		t.Fatalf("ProviderHabis = true untuk kandidat Gemini biasa, mau false")
	}
	if n := sesi.jumlahPanggilan(); n != 0 {
		t.Fatalf("daftar sesi dipanggil %d kali untuk kandidat non-Antigravity, mau 0", n)
	}
	if n := klien.jumlahPanggilan(); n != 0 {
		t.Fatalf("klien kuota dipanggil %d kali untuk kandidat non-Antigravity, mau 0", n)
	}
}

// Test 7 (wajib): hasil gagal TIDAK di-cache sebagai data (panggilan
// berikut mencoba lagi), hasil sukses di-cache dalam TTL.
func TestGerbangKuota7_CacheHanyaHasilSukses(t *testing.T) {
	klien := &klienKuotaPalsu{err: errors.New("server kuota 500")}
	g, _ := gerbangKuotaUji(klien)
	ag := kandidatAntigravityUji("ag")

	if g.ProviderHabis(context.Background(), ag) {
		t.Fatalf("ProviderHabis = true saat pengambilan gagal, mau false (fail-open)")
	}
	if n := klien.jumlahPanggilan(); n != 1 {
		t.Fatalf("panggilan kuota = %d, mau 1", n)
	}

	// Kegagalan tidak bertahan: panggilan berikut WAJIB mencoba lagi,
	// dan kali ini upstream menjawab ringkasan habis.
	klien.atur(ringkasanHabisKuotaUji(), nil)
	if !g.ProviderHabis(context.Background(), ag) {
		t.Fatalf("ProviderHabis = false sesudah upstream pulih dengan ringkasan habis, mau true — kegagalan sebelumnya tidak boleh ter-cache")
	}
	if n := klien.jumlahPanggilan(); n != 2 {
		t.Fatalf("panggilan kuota = %d, mau 2 (percobaan ulang sesudah gagal)", n)
	}

	// Hasil sukses bertahan dalam TTL: konsultasi berikutnya dari cache.
	if !g.ProviderHabis(context.Background(), ag) {
		t.Fatalf("ProviderHabis = false pada konsultasi ketiga, mau true dari cache")
	}
	if n := klien.jumlahPanggilan(); n != 2 {
		t.Fatalf("panggilan kuota = %d, mau tetap 2 (konsultasi ketiga dari cache TTL)", n)
	}
}

// Test 8: SEMUA kandidat habis → tidak satu pun upstream dihubungi,
// jejaknya murni lewatan kuota, dan diagnosis akhirnya menyebut kuota
// (jalur tanpa-kandidat executor), bukan pemutus arus.
func TestGerbangKuota8_SemuaHabisDiagnosisKuota(t *testing.T) {
	klien := &klienKuotaPalsu{summary: ringkasanHabisKuotaUji()}
	g, _ := gerbangKuotaUji(klien)
	e := executorKuotaUji(g)

	dihubungi := 0
	out := Execute(context.Background(), e,
		rencana("gemini-uji", 1, 0, kandidatAntigravityUji("ag")),
		func(context.Context, *upstream.RouteCandidate) (string, error) {
			dihubungi++
			return "ok", nil
		})

	if dihubungi != 0 {
		t.Fatalf("upstream inferensi dihubungi %d kali, mau 0", dihubungi)
	}
	if !out.TanpaKandidat() {
		t.Fatalf("TanpaKandidat = false, mau true (semua percobaan lewatan)")
	}
	if out.Err == nil || out.Err.Kind != providers.ErrKindOverloaded || !strings.Contains(out.Err.Message, "kuota") {
		t.Fatalf("Err = %+v, mau overloaded berpesan menyebut kuota", out.Err)
	}
	if len(out.Attempts) != 1 || !strings.Contains(out.Attempts[0].SkipReason, "kuota") {
		t.Fatalf("Attempts = %+v, mau satu lewatan ber-SkipReason kuota", out.Attempts)
	}
}

// Test 9: provider dengan DUA akun — satu terbukti habis, satu belum —
// tetap dipakai: gerbang hanya menyisihkan bila SELURUH akun habis.
func TestGerbangKuota9_SatuAkunSehatProviderDipakai(t *testing.T) {
	ag := kandidatAntigravityUji("ag")
	sesi := &sesiKuotaPalsu{perProv: map[string][]*upstream.OAuthSessionMeta{
		ag.ProviderID: {
			sesiKuotaUji("sesi-1", ag.ProviderID, "kred-1"),
			sesiKuotaUji("sesi-2", ag.ProviderID, "kred-2"),
		},
	}}
	// Klien palsu ini menjawab per token: kred-1 habis, kred-2 sehat.
	klienDuaAkun := &klienDuaAkunPalsu{perToken: map[string]*oauthpkg.KuotaSummary{
		"GANTI_token_satu": ringkasanHabisKuotaUji(),
		"GANTI_token_dua": ringkasanKuotaUji(
			oauthpkg.KuotaBucket{BucketID: "b1", RemainingFraction: fraksiKuotaUji(0.5), ResetTime: resetDepanKuotaUji()},
		),
	}}
	g := NewGerbangKuota(GerbangKuotaDeps{
		Sesi: sesi,
		Kredensial: &revealKuotaPalsu{perKred: map[string]security.Secret{
			"kred-1": security.Secret("GANTI_token_satu"),
			"kred-2": security.Secret("GANTI_token_dua"),
		}},
		Klien: klienDuaAkun,
	})
	if g.ProviderHabis(context.Background(), ag) {
		t.Fatalf("ProviderHabis = true padahal akun kedua masih berfraksi 0.5, mau false")
	}
}

// klienDuaAkunPalsu menjawab ringkasan per access token.
type klienDuaAkunPalsu struct {
	perToken map[string]*oauthpkg.KuotaSummary
}

func (k *klienDuaAkunPalsu) AmbilKuotaSummary(_ context.Context, accessToken string, _ string, _ security.Secret) (*oauthpkg.KuotaSummary, error) {
	s, ada := k.perToken[accessToken]
	if !ada {
		return nil, errors.New("token tidak dikenal palsu ini")
	}
	return s, nil
}

func (k *klienDuaAkunPalsu) LoadCodeAssistProject(_ context.Context, _ string, _ security.Secret) (string, error) {
	return "", nil
}

// Test 10: egress sesi yang gagal dimuat membatalkan pengambilan
// (token TIDAK keluar langsung) dan akun dipakai — pola admin.
func TestGerbangKuota10_EgressSesiGagalAkunDipakai(t *testing.T) {
	ag := kandidatAntigravityUji("ag")
	meta := sesiKuotaUji("sesi-ag", ag.ProviderID, "kred-ag")
	pool := "pool-uji"
	meta.EgressPoolID = &pool
	sesi := &sesiKuotaPalsu{perProv: map[string][]*upstream.OAuthSessionMeta{ag.ProviderID: {meta}}}
	klien := &klienKuotaPalsu{summary: ringkasanHabisKuotaUji()}
	g := NewGerbangKuota(GerbangKuotaDeps{
		Sesi:       sesi,
		Kredensial: &revealKuotaPalsu{perKred: map[string]security.Secret{"kred-ag": security.Secret(tokenKuotaUji)}},
		Egress:     &egressKuotaPalsu{err: errors.New("pool egress tidak ditemukan")},
		Klien:      klien,
	})
	if g.ProviderHabis(context.Background(), ag) {
		t.Fatalf("ProviderHabis = true padahal egress sesi gagal dimuat, mau false")
	}
	if n := klien.jumlahPanggilan(); n != 0 {
		t.Fatalf("klien kuota dipanggil %d kali padahal egress sesi gagal, mau 0 — token tidak boleh keluar langsung", n)
	}
}

// Test 11: ringkasan kosong dan ringkasan yang hanya memuat bucket
// disabled tidak membuktikan apa pun — akun dipakai.
func TestGerbangKuota11_RingkasanKosongAtauDisabledDipakai(t *testing.T) {
	for nama, summary := range map[string]*oauthpkg.KuotaSummary{
		"kosong": {Grup: nil},
		"disabled saja": ringkasanKuotaUji(
			oauthpkg.KuotaBucket{BucketID: "b1", RemainingFraction: fraksiKuotaUji(0), ResetTime: resetDepanKuotaUji(), Disabled: true},
		),
	} {
		klien := &klienKuotaPalsu{summary: summary}
		g, _ := gerbangKuotaUji(klien)
		if g.ProviderHabis(context.Background(), kandidatAntigravityUji("ag")) {
			t.Fatalf("[%s] ProviderHabis = true, mau false", nama)
		}
	}
}
