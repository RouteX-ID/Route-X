package apikey

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"sync"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/httpx"
)

// B-1565: middleware Limit() adalah produser peristiwa
// ratelimit.exceeded, dan penerbitannya terdedup per (cakupan,
// pengenal, jenis batas) per jendela — badai 429 tidak menjadi badai
// webhook. Test-test di berkas ini adalah penguncinya.

// sinkPeristiwaPalsu merekam panggilan Enqueue dari limiter.
type sinkPeristiwaPalsu struct {
	mu       sync.Mutex
	events   []string
	payloads []map[string]any
}

func (s *sinkPeristiwaPalsu) Enqueue(_ context.Context, event string, payload any) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.events = append(s.events, event)
	if m, ok := payload.(map[string]any); ok {
		s.payloads = append(s.payloads, m)
	}
	return 1, nil
}

func (s *sinkPeristiwaPalsu) jumlah() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.events)
}

func (s *sinkPeristiwaPalsu) payloadKe(i int) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.payloads[i]
}

// Penolakan per key di middleware menerbitkan tepat satu peristiwa
// dengan payload mengikuti pola produser gateway (scope/limit/
// limit_value/retry_after_second + api_key tersamar).
func TestB1565MiddlewareMemancarkanPeristiwaApikey(t *testing.T) {
	sink := &sinkPeristiwaPalsu{}
	env := newLimiterEnv(t, WithRateLimitEventSink(sink))
	rps := 1
	key := testKey()
	key.RateLimitRPS = &rps

	handler := httpx.RealIP(nil)(env.limiter.Limit()(okHandler(nil)))
	tembak := func() int {
		r := httptest.NewRequest("POST", "/v1/chat/completions", nil)
		r = r.WithContext(WithPrincipal(r.Context(), &Principal{Key: key}))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, r)
		return rec.Code
	}

	if kode := tembak(); kode != http.StatusOK {
		t.Fatalf("request pertama status = %d, mau 200", kode)
	}
	if kode := tembak(); kode != http.StatusTooManyRequests {
		t.Fatalf("request kedua status = %d, mau 429", kode)
	}
	if n := sink.jumlah(); n != 1 {
		t.Fatalf("peristiwa = %d, mau tepat 1", n)
	}
	p := sink.payloadKe(0)
	if p["event"] != "ratelimit.exceeded" {
		t.Errorf("payload event = %v, mau ratelimit.exceeded", p["event"])
	}
	if p["scope"] != ScopeAPIKey || p["limit"] != LimitRPS {
		t.Errorf("payload scope/limit = %v/%v, mau apikey/rps", p["scope"], p["limit"])
	}
	if p["limit_value"] != int64(1) {
		t.Errorf("payload limit_value = %v, mau 1", p["limit_value"])
	}
	if p["api_key"] != key.Masked() {
		t.Errorf("payload api_key = %v, mau tersamar %q", p["api_key"], key.Masked())
	}
	if _, ada := p["timestamp"]; !ada {
		t.Error("payload tanpa timestamp")
	}
}

// Badai penolakan dalam satu jendela dedup menghasilkan SATU peristiwa;
// peristiwa jendela berikutnya melaporkan jumlah yang tertahan sebagai
// suppressed_count.
func TestB1565MiddlewareBadaiDiredamDanDilaporkan(t *testing.T) {
	sink := &sinkPeristiwaPalsu{}
	env := newLimiterEnv(t, WithRateLimitEventSink(sink))
	rpm := 1
	key := testKey()
	key.RateLimitRPM = &rpm

	handler := httpx.RealIP(nil)(env.limiter.Limit()(okHandler(nil)))
	tembak := func() int {
		r := httptest.NewRequest("POST", "/v1/chat/completions", nil)
		r = r.WithContext(WithPrincipal(r.Context(), &Principal{Key: key}))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, r)
		return rec.Code
	}

	if kode := tembak(); kode != http.StatusOK {
		t.Fatalf("request pertama status = %d, mau 200", kode)
	}
	// Lima penolakan dalam menit yang sama: tepat satu peristiwa.
	for i := 0; i < 5; i++ {
		if kode := tembak(); kode != http.StatusTooManyRequests {
			t.Fatalf("penolakan ke-%d status = %d, mau 429", i+1, kode)
		}
	}
	if n := sink.jumlah(); n != 1 {
		t.Fatalf("peristiwa sesudah badai = %d, mau tepat 1", n)
	}
	if _, ada := sink.payloadKe(0)["suppressed_count"]; ada {
		t.Error("peristiwa pertama tidak boleh membawa suppressed_count (belum ada yang tertahan)")
	}

	// Menit berikutnya: satu lolos, satu ditolak → peristiwa kedua
	// membawa suppressed_count = 4 (5 penolakan jendela lalu, 1 terbit).
	env.advance(61 * time.Second)
	if kode := tembak(); kode != http.StatusOK {
		t.Fatalf("request menit baru status = %d, mau 200", kode)
	}
	if kode := tembak(); kode != http.StatusTooManyRequests {
		t.Fatalf("penolakan menit baru status = %d, mau 429", kode)
	}
	if n := sink.jumlah(); n != 2 {
		t.Fatalf("peristiwa total = %d, mau 2", n)
	}
	if got := sink.payloadKe(1)["suppressed_count"]; got != int64(4) {
		t.Errorf("suppressed_count peristiwa kedua = %v, mau 4", got)
	}
}

// Penolakan cakupan IP dan global menerbitkan peristiwa dengan
// pengenal cakupannya masing-masing.
func TestB1565MiddlewarePeristiwaCakupanIPDanGlobal(t *testing.T) {
	t.Run("ip", func(t *testing.T) {
		sink := &sinkPeristiwaPalsu{}
		env := newLimiterEnv(t,
			WithIPLimits(Limits{RPS: 1}),
			WithRateLimitEventSink(sink))
		key := testKey() // tanpa batas sendiri: yang membatasi murni IP

		handler := httpx.RealIP(nil)(env.limiter.Limit()(okHandler(nil)))
		tembak := func() int {
			r := httptest.NewRequest("POST", "/v1/chat/completions", nil)
			r.RemoteAddr = testIP.String() + ":4321"
			r = r.WithContext(WithPrincipal(r.Context(), &Principal{Key: key}))
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, r)
			return rec.Code
		}
		if kode := tembak(); kode != http.StatusOK {
			t.Fatalf("request pertama status = %d, mau 200", kode)
		}
		if kode := tembak(); kode != http.StatusTooManyRequests {
			t.Fatalf("request kedua status = %d, mau 429", kode)
		}
		if n := sink.jumlah(); n != 1 {
			t.Fatalf("peristiwa = %d, mau tepat 1", n)
		}
		p := sink.payloadKe(0)
		if p["scope"] != ScopeIP {
			t.Errorf("payload scope = %v, mau ip", p["scope"])
		}
		if p["ip"] != testIP.String() {
			t.Errorf("payload ip = %v, mau %s", p["ip"], testIP.String())
		}
	})

	t.Run("global", func(t *testing.T) {
		sink := &sinkPeristiwaPalsu{}
		env := newLimiterEnv(t,
			WithScopeResolver(func(context.Context, *Principal, netip.Addr) []ScopeLimits {
				return []ScopeLimits{{Scope: ScopeGlobal, ID: GlobalID, Limits: Limits{RPM: 1}}}
			}),
			WithRateLimitEventSink(sink))
		key := testKey()

		handler := httpx.RealIP(nil)(env.limiter.Limit()(okHandler(nil)))
		tembak := func() int {
			r := httptest.NewRequest("POST", "/v1/chat/completions", nil)
			r = r.WithContext(WithPrincipal(r.Context(), &Principal{Key: key}))
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, r)
			return rec.Code
		}
		if kode := tembak(); kode != http.StatusOK {
			t.Fatalf("request pertama status = %d, mau 200", kode)
		}
		if kode := tembak(); kode != http.StatusTooManyRequests {
			t.Fatalf("request kedua status = %d, mau 429", kode)
		}
		if n := sink.jumlah(); n != 1 {
			t.Fatalf("peristiwa = %d, mau tepat 1", n)
		}
		p := sink.payloadKe(0)
		if p["scope"] != ScopeGlobal {
			t.Errorf("payload scope = %v, mau global", p["scope"])
		}
		if _, ada := p["api_key"]; ada {
			t.Error("payload cakupan global tidak boleh mengklaim api_key sebagai pengenal cakupan")
		}
	})
}

// Penolakan fail-closed (Redis mati) TIDAK diterbitkan: ia penolakan
// infrastruktur, bukan kuota yang terlampaui.
func TestB1565FailClosedTanpaPeristiwa(t *testing.T) {
	sink := &sinkPeristiwaPalsu{}
	env := newLimiterEnv(t,
		WithFailClosed(true),
		WithRateLimitEventSink(sink))
	rps := 1
	key := testKey()
	key.RateLimitRPS = &rps

	env.mr.Close()

	r := httptest.NewRequest("POST", "/v1/chat/completions", nil)
	r = r.WithContext(WithPrincipal(r.Context(), &Principal{Key: key}))
	rec := httptest.NewRecorder()
	env.limiter.Limit()(okHandler(nil)).ServeHTTP(rec, r)

	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, mau 429 fail-closed", rec.Code)
	}
	if n := sink.jumlah(); n != 0 {
		t.Fatalf("peristiwa = %d, mau 0 untuk penolakan fail-closed", n)
	}
}

// Klaim dedup itu sendiri: pertama dalam bucket terbit, berikutnya
// ditekan, bucket baru terbit lagi dengan hitungan tertahan yang benar,
// dan tuple lain tidak ikut terpengaruh.
func TestB1565KlaimPeristiwaBatas(t *testing.T) {
	env := newLimiterEnv(t)
	ctx := context.Background()
	l := env.limiter

	if terbit, tertahan := l.KlaimPeristiwaBatas(ctx, ScopeAPIKey, "k1", LimitRPM); !terbit || tertahan != 0 {
		t.Fatalf("klaim pertama = (%v, %d), mau (true, 0)", terbit, tertahan)
	}
	for i := 0; i < 3; i++ {
		if terbit, _ := l.KlaimPeristiwaBatas(ctx, ScopeAPIKey, "k1", LimitRPM); terbit {
			t.Fatalf("klaim ke-%d dalam bucket yang sama terbit, mau ditekan", i+2)
		}
	}
	// Tuple lain (jenis batas berbeda, pengenal berbeda) tidak terpengaruh.
	if terbit, _ := l.KlaimPeristiwaBatas(ctx, ScopeAPIKey, "k1", LimitDaily); !terbit {
		t.Error("klaim jenis batas lain ikut ditekan")
	}
	if terbit, _ := l.KlaimPeristiwaBatas(ctx, ScopeAPIKey, "k2", LimitRPM); !terbit {
		t.Error("klaim pengenal lain ikut ditekan")
	}
	// Bucket menit baru: terbit lagi, tertahan = 3 dari bucket sebelumnya.
	env.advance(61 * time.Second)
	if terbit, tertahan := l.KlaimPeristiwaBatas(ctx, ScopeAPIKey, "k1", LimitRPM); !terbit || tertahan != 3 {
		t.Fatalf("klaim bucket baru = (%v, %d), mau (true, 3)", terbit, tertahan)
	}
}
