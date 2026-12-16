package gateway

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/providers"
)

// --- B-799: paritas Retry-After antarpermukaan --------------------------------
//
// Permukaan Anthropic sebelumnya tidak pernah memasang Retry-After pada
// jawaban galat jalur eksekusinya, sementara permukaan OpenAI (chat dan
// responses, lewat tulisKegagalan) memasangnya bila galat membawa
// RetryAfter > 0 untuk status 429/503. Test-test di berkas ini mengunci
// paritasnya pada KEADAAN YANG SAMA di ketiga permukaan: kehadiran header
// dan nilainya dalam semantik formatter yang sama (retryAfterHeader,
// dibulatkan ke atas, minimal 1 detik).

const bodyAnthropicMinimal = `{"model":"gpt-4o-mini","max_tokens":10,"messages":[{"role":"user","content":"halo"}]}`

const bodyResponsesMinimal = `{"model":"gpt-4o-mini","input":"halo"}`

// permukaanUji adalah satu permukaan inferensi untuk uji paritas: jalur
// routernya, body minimalnya, dan pemeriksa statusnya. Chat dan responses
// menjawab galat ber-envelope OpenAI; anthropic ber-envelope Anthropic —
// yang dibandingkan di sini hanya status dan header Retry-After-nya.
type permukaanUji struct {
	nama  string
	jalur string
	body  string
}

var permukaanParitas = []permukaanUji{
	{"chat", "/chat/completions", bodyChatMinimal},
	{"responses", "/responses", bodyResponsesMinimal},
	{"anthropic", "/v1/messages", bodyAnthropicMinimal},
}

// panggilSemuaPermukaan mengirim keadaan yang sama ke ketiga permukaan
// (masing-masing susunan baru supaya tidak ada keadaan bersama) dan
// mengembalikan recorder per permukaan.
func panggilSemuaPermukaan(t *testing.T, buat func() *susunan) map[string]*httptest.ResponseRecorder {
	t.Helper()
	hasil := make(map[string]*httptest.ResponseRecorder, len(permukaanParitas))
	for _, p := range permukaanParitas {
		s := buat()
		hasil[p.nama] = s.panggil(t, http.MethodPost, p.jalur, p.body, nil)
	}
	return hasil
}

// periksaParitasRetryAfter menegaskan status dan Retry-After yang sama di
// ketiga permukaan.
func periksaParitasRetryAfter(t *testing.T, hasil map[string]*httptest.ResponseRecorder, status int, mauRetry string) {
	t.Helper()
	for _, p := range permukaanParitas {
		w := hasil[p.nama]
		if w.Code != status {
			t.Errorf("permukaan %s: status = %d, mau %d (body: %s)", p.nama, w.Code, status, w.Body.String())
		}
		if got := w.Header().Get("Retry-After"); got != mauRetry {
			t.Errorf("permukaan %s: Retry-After = %q, mau %q", p.nama, got, mauRetry)
		}
	}
}

// TestB799Paritas429UpstreamBerRetryAfter membuktikan keadaan (b):
// penerusan 429 upstream yang membawa RetryAfter gabungan menghasilkan
// Retry-After yang setara di chat, responses, dan anthropic. Jeda 90 detik
// dipilih di atas maxRetryAfter executor (5 detik) supaya kandidat langsung
// dilewati tanpa percobaan ulang — galat akhir yang diteruskan ke klien
// adalah galat upstream itu sendiri beserta jedanya.
func TestB799Paritas429UpstreamBerRetryAfter(t *testing.T) {
	buat := func() *susunan {
		prov := &providerTiruan{
			nama: "utama", kind: providers.KindOpenAI,
			chat: func(_ context.Context, _ *providers.ChatRequest) (*providers.ChatResponse, error) {
				return nil, &providers.Error{
					Kind: providers.ErrKindRateLimit, Provider: "utama",
					Message: "dibatasi", RetryAfter: 90 * time.Second,
				}
			},
			alir: func(_ context.Context, _ *providers.ChatRequest) (providers.Stream, error) {
				return nil, &providers.Error{
					Kind: providers.ErrKindRateLimit, Provider: "utama",
					Message: "dibatasi", RetryAfter: 90 * time.Second,
				}
			},
		}
		return susun(t, prov, nil)
	}

	hasil := panggilSemuaPermukaan(t, buat)
	periksaParitasRetryAfter(t, hasil, http.StatusTooManyRequests, "90")

	// Envelope anthropic tidak berubah bentuk: type error Anthropic dan
	// pesan generik rate-limit dari httpUntuk.
	var env struct {
		Type  string `json:"type"`
		Error struct {
			Type    string `json:"type"`
			Message string `json:"message"`
		} `json:"error"`
	}
	w := hasil["anthropic"]
	if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
		t.Fatalf("body anthropic bukan JSON: %v (%s)", err, w.Body.String())
	}
	if env.Type != "error" || env.Error.Type != "rate_limit_error" {
		t.Errorf("envelope anthropic = %s, mau type error/rate_limit_error", w.Body.String())
	}
}

// TestB799ParitasKunciKuotaP1d membuktikan keadaan (a): penolakan karena
// kunci kuota P1-d aktif — semua kandidat dilewati tanpa kontak upstream —
// menghasilkan Retry-After sisa kunci yang setara di ketiga permukaan.
// Kunci dipasang pada (provider, model) kandidat susunan uji:
// ProviderID "prov-utama" dan model kanonik "gpt-4o-mini" (Plan.Model).
func TestB799ParitasKunciKuotaP1d(t *testing.T) {
	buat := func() *susunan {
		kunci := kunciKuotaUji()
		_ = kunci.Pasang(context.Background(), "prov-utama", "gpt-4o-mini", 2*time.Minute)
		prov := &providerTiruan{
			nama: "utama", kind: providers.KindOpenAI,
			chat: func(_ context.Context, _ *providers.ChatRequest) (*providers.ChatResponse, error) {
				return nil, &providers.Error{Kind: providers.ErrKindServer, Provider: "utama", Message: "tidak akan tercapai: kandidat terkunci"}
			},
			alir: func(_ context.Context, _ *providers.ChatRequest) (providers.Stream, error) {
				return nil, &providers.Error{Kind: providers.ErrKindServer, Provider: "utama", Message: "tidak akan tercapai: kandidat terkunci"}
			},
		}
		return susun(t, prov, func(_ *susunan, d *HandlersDeps) {
			d.Executor = executorP1(penjaga(), WithKunciKuota(kunci))
		})
	}

	hasil := panggilSemuaPermukaan(t, buat)
	periksaParitasRetryAfter(t, hasil, http.StatusTooManyRequests, "120")
}

// TestB799ParitasAliranAnthropic membuktikan jalur streaming permukaan
// Anthropic: galat akhir eksekusi aliran yang membawa RetryAfter juga
// dipasang sebagai header, karena titik tulisnya masih pra-aliran
// (sebelum PrepareSSE). Permukaan chat/responses streaming memakai
// penulis yang sama (tulisKegagalan) pada titik pra-alirannya.
func TestB799ParitasAliranAnthropic(t *testing.T) {
	prov := &providerTiruan{
		nama: "utama", kind: providers.KindOpenAI,
		alir: func(_ context.Context, _ *providers.ChatRequest) (providers.Stream, error) {
			return nil, &providers.Error{
				Kind: providers.ErrKindRateLimit, Provider: "utama",
				Message: "dibatasi", RetryAfter: 90 * time.Second,
			}
		},
	}
	s := susun(t, prov, nil)
	w := s.panggil(t, http.MethodPost, "/v1/messages",
		`{"model":"gpt-4o-mini","max_tokens":10,"stream":true,"messages":[{"role":"user","content":"halo"}]}`, nil)
	if w.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, mau 429 (body: %s)", w.Code, w.Body.String())
	}
	if got := w.Header().Get("Retry-After"); got != "90" {
		t.Errorf("Retry-After = %q, mau \"90\"", got)
	}
}

// TestB799TanpaJedaDiketahuiTanpaHeader membuktikan sisi negatifnya di
// ketiga permukaan: galat yang jedanya TIDAK diketahui gateway (tanpa
// RetryAfter, atau status yang bukan 429/503 walau membawa RetryAfter)
// tidak pernah dipasangi header karangan.
func TestB799TanpaJedaDiketahuiTanpaHeader(t *testing.T) {
	kasus := map[string]struct {
		galat  *providers.Error
		status int
	}{
		"rate-limit tanpa RetryAfter": {
			galat:  &providers.Error{Kind: providers.ErrKindRateLimit, Provider: "utama", Message: "dibatasi"},
			status: http.StatusTooManyRequests,
		},
		"kuota ber-RetryAfter bermuara 502": {
			// httpUntuk memetakan kuota ke 502, dan tulisKegagalan memang
			// tidak memasang Retry-After di 502 — paritas berarti
			// anthropic juga tidak memasangnya.
			galat:  &providers.Error{Kind: providers.ErrKindQuota, Provider: "utama", Message: "habis", RetryAfter: time.Minute},
			status: http.StatusBadGateway,
		},
		"server tanpa RetryAfter": {
			galat:  &providers.Error{Kind: providers.ErrKindServer, Provider: "utama", Message: "rusak"},
			status: http.StatusBadGateway,
		},
	}
	for nama, tc := range kasus {
		t.Run(nama, func(t *testing.T) {
			buat := func() *susunan {
				prov := &providerTiruan{
					nama: "utama", kind: providers.KindOpenAI,
					chat: func(_ context.Context, _ *providers.ChatRequest) (*providers.ChatResponse, error) {
						return nil, tc.galat
					},
					alir: func(_ context.Context, _ *providers.ChatRequest) (providers.Stream, error) {
						return nil, tc.galat
					},
				}
				return susun(t, prov, nil)
			}
			hasil := panggilSemuaPermukaan(t, buat)
			periksaParitasRetryAfter(t, hasil, tc.status, "")
		})
	}
}

// TestB799PenulisBerjedaSemantikFormatter mengunci semantik formatter pada
// penulis berjeda secara langsung: pembulatan ke atas (1,5 detik menjadi
// "2", sama seperti TestRateLimitMengirimRetryAfter di permukaan chat),
// dan gerbang statusnya (503 ikut terpasang, 502 tidak).
func TestB799PenulisBerjedaSemantikFormatter(t *testing.T) {
	kasus := []struct {
		nama   string
		status int
		jeda   time.Duration
		mau    string
	}{
		{"429 pecahan detik dibulatkan ke atas", http.StatusTooManyRequests, 1500 * time.Millisecond, "2"},
		{"503 berjeda terpasang", http.StatusServiceUnavailable, 90 * time.Second, "90"},
		{"502 berjeda tidak terpasang", http.StatusBadGateway, 90 * time.Second, ""},
		{"429 tanpa jeda tidak terpasang", http.StatusTooManyRequests, 0, ""},
		{"429 jeda di bawah sedetik minimal satu", http.StatusTooManyRequests, 500 * time.Millisecond, "1"},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			rec := httptest.NewRecorder()
			writeAnthropicErrorBerjeda(rec, tc.status, "rate_limit_error", "dibatasi", tc.jeda)
			if rec.Code != tc.status {
				t.Errorf("status = %d, mau %d", rec.Code, tc.status)
			}
			if got := rec.Header().Get("Retry-After"); got != tc.mau {
				t.Errorf("Retry-After = %q, mau %q", got, tc.mau)
			}
		})
	}
}

// TestB799PenolakanAnthropicMembawaJedaDanHeader membuktikan penulis
// penolakan: Rejection ber-RetryAfter (bentuk rejectionBatas 429) yang di
// permukaan OpenAI ditulis Rejection.Tulis kini membawa Retry-After DAN
// header tambahannya ke permukaan Anthropic, dengan envelope yang sama.
func TestB799PenolakanAnthropicMembawaJedaDanHeader(t *testing.T) {
	rj := &Rejection{
		Status: http.StatusTooManyRequests, Type: httpx.ErrTypeRateLimit, Code: CodeRateLimited,
		Message: "sedang melewati batas lajunya", RetryAfter: 45 * time.Second,
		Headers: func(w http.ResponseWriter) { w.Header().Set("X-RateLimit-Sisa", "0") },
	}
	rec := httptest.NewRecorder()
	tulisPenolakanAnthropic(rec, nil, rj)
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, mau 429", rec.Code)
	}
	if got := rec.Header().Get("Retry-After"); got != "45" {
		t.Errorf("Retry-After = %q, mau \"45\"", got)
	}
	if got := rec.Header().Get("X-RateLimit-Sisa"); got != "0" {
		t.Errorf("X-RateLimit-Sisa = %q, mau \"0\" (header tambahan penolakan diteruskan)", got)
	}
	var env httpx.AnthropicErrorEnvelope
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
		t.Fatalf("body bukan envelope anthropic: %v", err)
	}
	if env.Type != "error" || env.Error.Type != httpx.ErrTypeRateLimit || env.Error.Code != "" {
		t.Errorf("envelope = %s, mau bentuk anthropic tanpa kode mesin (tidak berubah)", rec.Body.String())
	}

	// Penolakan tanpa jeda tetap tanpa header — tidak ada nilai karangan.
	rec2 := httptest.NewRecorder()
	tulisPenolakanAnthropic(rec2, nil, &Rejection{
		Status: http.StatusBadRequest, Type: httpx.ErrTypeInvalidRequest,
		Code: CodeContentFilter, Message: "ditolak penyaring",
	})
	if got := rec2.Header().Get("Retry-After"); got != "" {
		t.Errorf("Retry-After = %q pada penolakan tanpa jeda, mau kosong", got)
	}
}

// TestB799TeruskanPersiapanMempertahankanRetryAfter mengunci jalur
// persiapan (anthropic_respons.go teruskanSebagaiErrorAnthropic): header
// Retry-After yang sudah dipasang penulis OpenAI pada penangkap selama
// persiapan diteruskan apa adanya ke envelope Anthropic — perilaku yang
// sudah benar sebelum B-799 dan tidak boleh rusak oleh perubahan ini.
func TestB799TeruskanPersiapanMempertahankanRetryAfter(t *testing.T) {
	tangkap := penangkapBaru()
	perr := &providers.Error{
		Kind: providers.ErrKindRateLimit, Provider: "utama",
		Message: "dibatasi", RetryAfter: 1500 * time.Millisecond,
	}
	tulisKegagalan(tangkap, httptest.NewRequest(http.MethodPost, "/v1/messages", nil), perr)
	if got := tangkap.header.Get("Retry-After"); got != "2" {
		t.Fatalf("penangkap: Retry-After = %q, mau \"2\" (prasyarat test)", got)
	}

	rec := httptest.NewRecorder()
	teruskanSebagaiErrorAnthropic(rec, nil, tangkap)
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, mau 429", rec.Code)
	}
	if got := rec.Header().Get("Retry-After"); got != "2" {
		t.Errorf("Retry-After = %q, mau \"2\" (diteruskan dari persiapan)", got)
	}
	var env httpx.AnthropicErrorEnvelope
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil || env.Error.Type != "rate_limit_error" {
		t.Errorf("envelope = %s (err %v), mau anthropic rate_limit_error", rec.Body.String(), err)
	}
}
