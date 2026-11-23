package gateway

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/security"
)

// --- Fake P1-e ---------------------------------------------------------------

// penanyaRefreshPalsu adalah PenanyaRefreshAuth dengan jawaban tetap,
// untuk menguji keputusan executor tanpa factory sungguhan. Yang
// membuktikan jawaban factory sendiri jujur ada di test factory di
// bawah (TestP1eSinyalRefresh...).
type penanyaRefreshPalsu struct {
	berhasil bool
}

func (p *penanyaRefreshPalsu) RefreshAuthBerhasil(_ string, _ time.Time) bool {
	return p.berhasil
}

// executorP1 membuat Executor deterministik seperti executorUji,
// ditambah opsi fitur yang sedang diuji.
func executorP1(g CircuitGuard, opts ...ExecutorOption) *Executor {
	semua := []ExecutorOption{
		WithJitterFunc(func(n int64) int64 { return n }),
		WithSleepFunc(func(ctx context.Context, _ time.Duration) error { return ctx.Err() }),
	}
	semua = append(semua, opts...)
	return NewExecutor(g, nil, semua...)
}

func galatAuth() *providers.Error {
	return &providers.Error{Kind: providers.ErrKindAuth, Message: "kredensial ditolak"}
}

// TestP1eRefreshBerhasilEksekusiUlangSukses membuktikan inti P1-e:
// penolakan auth yang refresh paksa-nya terbukti berhasil selama
// percobaan berjalan membuat kandidat yang sama dieksekusi ulang
// tepat satu kali — dan berhasil. Tanpa fitur ini ErrKindAuth tidak
// retryable, jadi op hanya akan terpanggil satu kali.
func TestP1eRefreshBerhasilEksekusiUlangSukses(t *testing.T) {
	g := penjaga()
	e := executorP1(g, WithPenanyaRefreshAuth(&penanyaRefreshPalsu{berhasil: true}))

	var dipanggil int
	out := Execute(context.Background(), e, rencana("m", 3, 0, kandidat("a")),
		func(context.Context, *upstream.RouteCandidate) (string, error) {
			dipanggil++
			if dipanggil == 1 {
				return "", galatAuth()
			}
			return "jawaban-baru", nil
		})

	if dipanggil != 2 {
		t.Fatalf("op dipanggil %d kali, mau tepat 2 (gagal auth + satu eksekusi-ulang)", dipanggil)
	}
	if out.Err != nil || out.Value != "jawaban-baru" {
		t.Fatalf("Outcome = (%q, %v), mau sukses dari eksekusi-ulang", out.Value, out.Err)
	}
	if len(out.Attempts) != 2 {
		t.Fatalf("jejak = %d percobaan, mau 2", len(out.Attempts))
	}
	if out.Attempts[0].Err == nil || out.Attempts[0].Err.Kind != providers.ErrKindAuth || out.Attempts[0].Nth != 1 {
		t.Errorf("percobaan pertama tidak tercatat jujur sebagai gagal auth Nth=1: %+v", out.Attempts[0])
	}
	if out.Attempts[1].Err != nil || out.Attempts[1].Nth != 2 {
		t.Errorf("eksekusi-ulang tidak tercatat sebagai percobaan biasa Nth=2 yang berhasil: %+v", out.Attempts[1])
	}
	// Pencatatan breaker atas kegagalan pertama TIDAK berubah: gagal
	// tercatat, lalu keberhasilan eksekusi-ulang tercatat.
	if got := g.catatan(); len(got) != 2 || got[0] != "prov-a:false" || got[1] != "prov-a:true" {
		t.Errorf("catatan pemutus arus = %v, mau [prov-a:false prov-a:true]", got)
	}
}

// TestP1eTanpaBuktiRefreshJalurHariIni membuktikan dua keadaan yang
// harus persis perilaku lama: refresh gagal/tidak terbukti (penanya
// menjawab tidak), dan penanya tidak terpasang sama sekali — yang
// mencakup kandidat non-OAuth, karena factory tidak pernah mencatat
// keberhasilan untuk kredensial tanpa sesi OAuth.
func TestP1eTanpaBuktiRefreshJalurHariIni(t *testing.T) {
	kasus := map[string][]ExecutorOption{
		"penanya menjawab tidak":  {WithPenanyaRefreshAuth(&penanyaRefreshPalsu{berhasil: false})},
		"penanya tidak terpasang": {},
	}
	for nama, opts := range kasus {
		t.Run(nama, func(t *testing.T) {
			g := penjaga()
			e := executorP1(g, opts...)
			var dipanggil int
			out := Execute(context.Background(), e, rencana("m", 3, 0, kandidat("a")),
				func(context.Context, *upstream.RouteCandidate) (string, error) {
					dipanggil++
					return "", galatAuth()
				})
			if dipanggil != 1 {
				t.Fatalf("op dipanggil %d kali, mau 1 (perilaku hari ini)", dipanggil)
			}
			if out.Err == nil || out.Err.Kind != providers.ErrKindAuth {
				t.Fatalf("Err = %v, mau gagal auth", out.Err)
			}
			if len(out.Attempts) != 1 {
				t.Errorf("jejak = %d percobaan, mau 1", len(out.Attempts))
			}
		})
	}
}

// TestP1eEksekusiUlangGagalAuthBerhenti membuktikan penjaga tepat-satu-
// kali: eksekusi-ulang yang juga ditolak auth TIDAK memicu percobaan
// ketiga, walau penanya tetap menjawab refresh berhasil.
func TestP1eEksekusiUlangGagalAuthBerhenti(t *testing.T) {
	g := penjaga()
	e := executorP1(g, WithPenanyaRefreshAuth(&penanyaRefreshPalsu{berhasil: true}))

	var dipanggil int
	out := Execute(context.Background(), e, rencana("m", 3, 0, kandidat("a")),
		func(context.Context, *upstream.RouteCandidate) (string, error) {
			dipanggil++
			return "", galatAuth()
		})

	if dipanggil != 2 {
		t.Fatalf("op dipanggil %d kali, mau tepat 2 (asli + satu eksekusi-ulang, tidak ada ketiga)", dipanggil)
	}
	if out.Err == nil || out.Err.Kind != providers.ErrKindAuth {
		t.Fatalf("Err = %v, mau gagal auth terakhir", out.Err)
	}
	if len(out.Attempts) != 2 {
		t.Errorf("jejak = %d percobaan, mau 2", len(out.Attempts))
	}
}

// --- Fake P1-d ---------------------------------------------------------------

// kunciKuotaPalsu adalah KunciKuota di memori dengan jam yang dikuasai
// test, meniru semantik implementasi Redis: kunci berlaku sampai
// waktu bukanya, dan pemasangan hanya memperpanjang.
type kunciKuotaPalsu struct {
	mu       sync.Mutex
	sekarang time.Time
	buka     map[string]time.Time
	pasangN  int
}

func kunciKuotaUji() *kunciKuotaPalsu {
	return &kunciKuotaPalsu{
		sekarang: time.Date(2026, 11, 10, 12, 0, 0, 0, time.UTC),
		buka:     make(map[string]time.Time),
	}
}

func kunciKuotaKey(providerID, model string) string { return providerID + "|" + model }

func (k *kunciKuotaPalsu) Terkunci(_ context.Context, providerID, model string) (bool, time.Duration, error) {
	k.mu.Lock()
	defer k.mu.Unlock()
	buka, ada := k.buka[kunciKuotaKey(providerID, model)]
	if !ada || !k.sekarang.Before(buka) {
		return false, 0, nil
	}
	return true, buka.Sub(k.sekarang), nil
}

func (k *kunciKuotaPalsu) Pasang(_ context.Context, providerID, model string, durasi time.Duration) error {
	k.mu.Lock()
	defer k.mu.Unlock()
	k.pasangN++
	kunci := kunciKuotaKey(providerID, model)
	if bukaBaru := k.sekarang.Add(durasi); bukaBaru.After(k.buka[kunci]) {
		k.buka[kunci] = bukaBaru
	}
	return nil
}

func (k *kunciKuotaPalsu) maju(d time.Duration) {
	k.mu.Lock()
	defer k.mu.Unlock()
	k.sekarang = k.sekarang.Add(d)
}

func (k *kunciKuotaPalsu) jumlahPasang() int {
	k.mu.Lock()
	defer k.mu.Unlock()
	return k.pasangN
}

func (k *kunciKuotaPalsu) sisa(providerID, model string) time.Duration {
	terkunci, sisa, _ := k.Terkunci(context.Background(), providerID, model)
	if !terkunci {
		return 0
	}
	return sisa
}

// TestP1dRateLimitBerpetunjukMemasangKunci membuktikan pemicu P1-d:
// kegagalan rate-limit ber-RetryAfter memasang kunci (akun, model),
// dan permintaan berikutnya melewati kandidat itu tanpa menghubungi
// upstream sama sekali.
func TestP1dRateLimitBerpetunjukMemasangKunci(t *testing.T) {
	kunci := kunciKuotaUji()
	e := executorP1(penjaga(), WithKunciKuota(kunci))

	var dipanggil int
	op := func(context.Context, *upstream.RouteCandidate) (string, error) {
		dipanggil++
		return "", &providers.Error{Kind: providers.ErrKindRateLimit, RetryAfter: 2 * time.Minute}
	}
	out := Execute(context.Background(), e, rencana("m", 1, 0, kandidat("a")), op)
	if out.Err == nil || out.Err.Kind != providers.ErrKindRateLimit {
		t.Fatalf("Err = %v, mau rate_limit", out.Err)
	}
	if got := kunci.sisa("prov-a", "m"); got != 2*time.Minute {
		t.Fatalf("sisa kunci (prov-a, m) = %v, mau 2m dari petunjuk", got)
	}

	// Permintaan berikutnya: kandidat dilewati tanpa kontak upstream.
	dipanggil = 0
	out = Execute(context.Background(), e, rencana("m", 1, 0, kandidat("a")), op)
	if dipanggil != 0 {
		t.Fatalf("op dipanggil %d kali pada kandidat terkunci, mau 0", dipanggil)
	}
	if len(out.Attempts) != 1 || out.Attempts[0].SkipReason == "" {
		t.Fatalf("jejak = %+v, mau satu percobaan lewatan ber-SkipReason", out.Attempts)
	}
	if out.Err == nil || out.Err.RetryAfter != 2*time.Minute {
		t.Errorf("Err akhir = %v, mau membawa RetryAfter sisa kunci 2m", out.Err)
	}
}

// TestP1dKuotaBerpetunjukMemasangKunci membuktikan kind kedua pada
// himpunan pemicu: ErrKindQuota berpetunjuk juga mengunci.
func TestP1dKuotaBerpetunjukMemasangKunci(t *testing.T) {
	kunci := kunciKuotaUji()
	e := executorP1(penjaga(), WithKunciKuota(kunci))

	out := Execute(context.Background(), e, rencana("m", 1, 0, kandidat("a")),
		func(context.Context, *upstream.RouteCandidate) (string, error) {
			return "", &providers.Error{Kind: providers.ErrKindQuota, RetryAfter: 3 * time.Minute}
		})
	if out.Err == nil || out.Err.Kind != providers.ErrKindQuota {
		t.Fatalf("Err = %v, mau quota", out.Err)
	}
	if got := kunci.sisa("prov-a", "m"); got != 3*time.Minute {
		t.Errorf("sisa kunci (prov-a, m) = %v, mau 3m", got)
	}
}

// TestP1dTerkunciDilewatiKandidatLainTetapDicoba membuktikan kunci
// hanya menyingkirkan (akun, model) miliknya: kandidat lain tetap
// dihubungi dan bisa berhasil.
func TestP1dTerkunciDilewatiKandidatLainTetapDicoba(t *testing.T) {
	kunci := kunciKuotaUji()
	_ = kunci.Pasang(context.Background(), "prov-a", "m", 5*time.Minute)
	e := executorP1(penjaga(), WithKunciKuota(kunci))

	var terlihat []string
	out := Execute(context.Background(), e, rencana("m", 1, 0, kandidat("a"), kandidat("b")),
		func(_ context.Context, c *upstream.RouteCandidate) (string, error) {
			terlihat = append(terlihat, c.ProviderName)
			return "jawaban-b", nil
		})
	if out.Err != nil || out.Value != "jawaban-b" {
		t.Fatalf("Outcome = (%q, %v), mau sukses dari kandidat b", out.Value, out.Err)
	}
	if len(terlihat) != 1 || terlihat[0] != "b" {
		t.Errorf("op dipanggil untuk %v, mau hanya [b]", terlihat)
	}
	if len(out.Attempts) != 2 || out.Attempts[0].SkipReason == "" {
		t.Errorf("jejak = %+v, mau lewatan a lalu percobaan b", out.Attempts)
	}
}

// TestP1dSemuaTerkunciRetryAfterTerawal membuktikan jawaban akhir
// ketika SEMUA kandidat terkunci: kegagalannya berkind rate_limit
// (bermuara 429) dan membawa Retry-After waktu buka kunci TERawal,
// yang benar-benar terpasang penulis kegagalan sebagai header.
func TestP1dSemuaTerkunciRetryAfterTerawal(t *testing.T) {
	kunci := kunciKuotaUji()
	_ = kunci.Pasang(context.Background(), "prov-a", "m", 5*time.Minute)
	_ = kunci.Pasang(context.Background(), "prov-b", "m", 2*time.Minute)
	e := executorP1(penjaga(), WithKunciKuota(kunci))

	var dipanggil int
	out := Execute(context.Background(), e, rencana("m", 1, 0, kandidat("a"), kandidat("b")),
		func(context.Context, *upstream.RouteCandidate) (string, error) {
			dipanggil++
			return "tidak-akan-terjadi", nil
		})
	if dipanggil != 0 {
		t.Fatalf("op dipanggil %d kali padahal semua terkunci, mau 0", dipanggil)
	}
	if out.Err == nil || out.Err.Kind != providers.ErrKindRateLimit {
		t.Fatalf("Err akhir = %v, mau rate_limit", out.Err)
	}
	if out.Err.RetryAfter != 2*time.Minute {
		t.Fatalf("RetryAfter akhir = %v, mau 2m (terawal, milik prov-b)", out.Err.RetryAfter)
	}

	rec := httptest.NewRecorder()
	tulisKegagalan(rec, httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil), out.Err)
	if rec.Code != http.StatusTooManyRequests {
		t.Errorf("status = %d, mau 429", rec.Code)
	}
	if got := rec.Header().Get("Retry-After"); got != "120" {
		t.Errorf("header Retry-After = %q, mau \"120\"", got)
	}
}

// TestP1dTanpaPetunjukTidakMengunci membuktikan kegagalan rate-limit
// TANPA petunjuk terstruktur tidak memasang kunci apa pun — perilaku
// hari ini persis.
func TestP1dTanpaPetunjukTidakMengunci(t *testing.T) {
	kunci := kunciKuotaUji()
	e := executorP1(penjaga(), WithKunciKuota(kunci))

	Execute(context.Background(), e, rencana("m", 1, 0, kandidat("a")),
		func(context.Context, *upstream.RouteCandidate) (string, error) {
			return "", &providers.Error{Kind: providers.ErrKindRateLimit}
		})
	if kunci.jumlahPasang() != 0 {
		t.Errorf("Pasang terpanggil %d kali, mau 0 tanpa petunjuk", kunci.jumlahPasang())
	}
}

// TestP1dJenisLainBerRetryAfterTidakMengunci membuktikan RetryAfter
// saja tidak cukup: kind di luar himpunan rate-limit/kuota — termasuk
// overloaded yang sama-sama 5xx — tidak memasang kunci walau membawa
// petunjuk.
func TestP1dJenisLainBerRetryAfterTidakMengunci(t *testing.T) {
	for _, kind := range []providers.ErrorKind{providers.ErrKindServer, providers.ErrKindOverloaded} {
		t.Run(string(kind), func(t *testing.T) {
			kunci := kunciKuotaUji()
			e := executorP1(penjaga(), WithKunciKuota(kunci))
			Execute(context.Background(), e, rencana("m", 1, 0, kandidat("a")),
				func(context.Context, *upstream.RouteCandidate) (string, error) {
					return "", &providers.Error{Kind: kind, RetryAfter: 2 * time.Minute}
				})
			if kunci.jumlahPasang() != 0 {
				t.Errorf("Pasang terpanggil %d kali untuk kind %s, mau 0", kunci.jumlahPasang(), kind)
			}
		})
	}
}

// TestP1dKunciKedaluwarsaKandidatDicobaLagi membuktikan kunci yang
// masa petunjuknya lewat berhenti menghalangi: kandidat yang sama
// dihubungi lagi pada permintaan berikutnya.
func TestP1dKunciKedaluwarsaKandidatDicobaLagi(t *testing.T) {
	kunci := kunciKuotaUji()
	e := executorP1(penjaga(), WithKunciKuota(kunci))

	Execute(context.Background(), e, rencana("m", 1, 0, kandidat("a")),
		func(context.Context, *upstream.RouteCandidate) (string, error) {
			return "", &providers.Error{Kind: providers.ErrKindRateLimit, RetryAfter: time.Minute}
		})
	if kunci.sisa("prov-a", "m") <= 0 {
		t.Fatal("kunci belum terpasang sesudah kegagalan berpetunjuk")
	}

	kunci.maju(61 * time.Second)
	var dipanggil int
	out := Execute(context.Background(), e, rencana("m", 1, 0, kandidat("a")),
		func(context.Context, *upstream.RouteCandidate) (string, error) {
			dipanggil++
			return "pulih", nil
		})
	if dipanggil != 1 || out.Err != nil || out.Value != "pulih" {
		t.Errorf("sesudah kedaluwarsa: dipanggil=%d Outcome=(%q, %v), mau kandidat dicoba dan berhasil",
			dipanggil, out.Value, out.Err)
	}
}

// --- Sinyal refresh di factory ------------------------------------------------

// penyegarKredMengubah adalah OAuthCredentialRefresher yang meniru
// refresh OAuth sungguhan: sesudahnya, kredensial aktif provider
// membawa rahasia BARU (hasil SimpanHasilRefresh di jalur produksi).
type penyegarKredMengubah struct {
	sumber *sumberKredensial
}

func (p *penyegarKredMengubah) RefreshKredensial(_ context.Context, _, _ string) error {
	p.sumber.ganti("cred-1", security.Secret("GANTI_token-sesudah-refresh"))
	return nil
}

// TestP1eSinyalRefreshHanyaSaatBahanBerubah membuktikan kontrak bukti
// PenanyaRefreshAuth di factory: keberhasilan hanya tercatat bila
// refresh paksa benar-benar mengganti bahan kredensial aktif.
// Refresh yang kembali nil TANPA mengubah apa pun — bentuk no-op
// kredensial non-OAuth di jalur produksi — tidak mencatat apa pun.
func TestP1eSinyalRefreshHanyaSaatBahanBerubah(t *testing.T) {
	ctx := context.Background()
	srv := serverTolakAuth(t)
	kandidat := kandidatUji(providers.KindOpenAI, srv.URL)

	t.Run("bahan berubah sesudah refresh", func(t *testing.T) {
		sumber := kredensialUji()
		f := pabrikUji(t, sumber, nil,
			WithAuthFailureReporter(&pelaporAuthPalsu{}),
			WithOAuthCredentialRefresher(&penyegarKredMengubah{sumber: sumber}))

		adapter, err := f.Provider(ctx, kandidat)
		if err != nil {
			t.Fatalf("Provider: %v", err)
		}
		sebelum := time.Now()
		if _, err := adapter.ChatCompletion(ctx, permintaanChatUji()); err == nil {
			t.Fatal("ChatCompletion ke upstream 401 tidak menghasilkan error")
		}
		if !f.RefreshAuthBerhasil(kandidat.ProviderID, sebelum) {
			t.Error("RefreshAuthBerhasil = false, mau true: refresh mengganti bahan kredensial selama percobaan")
		}
		if f.RefreshAuthBerhasil(kandidat.ProviderID, time.Now().Add(time.Hour)) {
			t.Error("RefreshAuthBerhasil = true untuk `sejak` di masa depan, mau false")
		}
		if f.RefreshAuthBerhasil("provider-lain", sebelum) {
			t.Error("RefreshAuthBerhasil = true untuk provider lain, mau false")
		}
	})

	t.Run("refresh no-op tanpa perubahan bahan", func(t *testing.T) {
		sumber := kredensialUji()
		f := pabrikUji(t, sumber, nil,
			WithAuthFailureReporter(&pelaporAuthPalsu{}),
			WithOAuthCredentialRefresher(&penyegarKredPalsu{}))

		adapter, err := f.Provider(ctx, kandidat)
		if err != nil {
			t.Fatalf("Provider: %v", err)
		}
		sebelum := time.Now()
		if _, err := adapter.ChatCompletion(ctx, permintaanChatUji()); err == nil {
			t.Fatal("ChatCompletion ke upstream 401 tidak menghasilkan error")
		}
		if f.RefreshAuthBerhasil(kandidat.ProviderID, sebelum) {
			t.Error("RefreshAuthBerhasil = true padahal bahan kredensial tidak berubah, mau false")
		}
	})
}

// --- Implementasi Redis -------------------------------------------------------

// TestKunciKuotaRedisPasangDanKedaluwarsa menguji penyimpanan Redis
// sungguhan (miniredis, pola breaker_test): kunci terpasang,
// pemasangan yang lebih pendek tidak memperpendek sisa, dan kunci
// berhenti menghalangi sesudah TTL-nya lewat.
func TestKunciKuotaRedisPasangDanKedaluwarsa(t *testing.T) {
	env := newBreakerEnv(t, cfgUji())
	k := NewKunciKuotaRedis(env.rdb, nil)
	ctx := context.Background()

	if terkunci, _, err := k.Terkunci(ctx, "prov-x", "m"); err != nil || terkunci {
		t.Fatalf("sebelum pasang: terkunci=%v err=%v, mau false/nil", terkunci, err)
	}
	if err := k.Pasang(ctx, "prov-x", "m", time.Minute); err != nil {
		t.Fatalf("Pasang: %v", err)
	}
	terkunci, sisa, err := k.Terkunci(ctx, "prov-x", "m")
	if err != nil || !terkunci || sisa <= 0 || sisa > time.Minute {
		t.Fatalf("sesudah pasang: terkunci=%v sisa=%v err=%v, mau true/(0,1m]/nil", terkunci, sisa, err)
	}

	// Petunjuk yang lebih pendek tidak memperpendek kunci yang berlaku.
	if err := k.Pasang(ctx, "prov-x", "m", 10*time.Second); err != nil {
		t.Fatalf("Pasang pendek: %v", err)
	}
	if _, sisa, _ := k.Terkunci(ctx, "prov-x", "m"); sisa <= 50*time.Second {
		t.Errorf("sisa = %v sesudah pasang 10s, mau tetap ≈1m (yang terlama berlaku)", sisa)
	}

	env.mr.FastForward(2 * time.Minute)
	if terkunci, _, err := k.Terkunci(ctx, "prov-x", "m"); err != nil || terkunci {
		t.Errorf("sesudah kedaluwarsa: terkunci=%v err=%v, mau false/nil", terkunci, err)
	}
}
