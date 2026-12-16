// Permukaan API /v1: endpoint berdialek OpenAI yang dilihat aplikasi klien.
//
// Janji fase ini satu kalimat: aplikasi yang sudah memakai klien OpenAI cukup menukar base
// URL dan API key. Itu yang menentukan setiap pilihan di paket ini — bentuk body, bentuk
// error, bentuk peristiwa SSE, dan penanda penutup — semuanya mengikuti apa yang klien
// resmi mereka harapkan, bukan apa yang paling rapi bagi kami.
//
// # Batas yang tidak boleh dilewati
//
// Begitu satu byte respons terkirim, status HTTP tidak bisa diubah lagi. Untuk permintaan
// streaming itu berarti SELURUH validasi, resolusi model, pemilihan rute, dan pembukaan
// aliran upstream harus selesai SEBELUM httpx.PrepareSSE dipanggil. Kegagalan setelah titik
// itu hanya bisa dilaporkan sebagai peristiwa di dalam stream, dan klien yang tidak
// membacanya akan melihat percakapan yang berhenti di tengah tanpa penjelasan.
package gateway

import (
	"bytes"
	"compress/gzip"
	"context"
	"errors"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/apikey"
	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/keys"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/responsecache"
	"github.com/NexGen-X/Route-X/internal/router"
	"github.com/NexGen-X/Route-X/internal/webhooks"
)

// maxBodyBytes adalah batas body yang dibaca handler di paket ini.
//
// Middleware httpx.MaxBytes sudah membatasi di tingkat server; batas kedua ini ada karena
// handler membaca seluruh body ke memori (perlu, karena field tak dikenal harus dipungut
// utuh untuk diteruskan), dan batas server bisa disetel jauh lebih longgar untuk keperluan
// lain seperti unggahan di dashboard.
const maxBodyBytes = 32 << 20

// ModelResolver menyelesaikan nama model yang diminta klien menjadi model kanonik.
//
// Dipenuhi *upstream.ModelRepo. Resolve menerima alias maupun nama kanonik.
type ModelResolver interface {
	Resolve(ctx context.Context, requested string) (*upstream.Model, error)
}

// ModelLister mendaftar model yang dilayani gateway ini.
type ModelLister interface {
	List(ctx context.Context, f upstream.ModelFilter, page repo.Page) ([]*upstream.Model, string, error)
}

// CandidateSource mengambil kandidat rute satu model.
type CandidateSource interface {
	RouteCandidates(ctx context.Context, q upstream.RouteQuery) ([]*upstream.RouteCandidate, error)
}

// KeyRestrictions memeriksa pembatasan model dan provider satu API key.
//
// Dipenuhi *keys.Repo. Kedua method mengembalikan true bila key TIDAK punya pembatasan,
// yang merupakan keadaan paling umum.
type KeyRestrictions interface {
	AllowsModel(ctx context.Context, keyID, modelID string) (bool, error)
	AllowsProvider(ctx context.Context, keyID, providerID string) (bool, error)
}

// ProviderFactory membuat adapter dari kandidat rute.
//
// Antarmuka, bukan *Factory langsung, supaya handler bisa diuji dengan provider tiruan
// tanpa menyentuh kredensial maupun jaringan.
//
// BisaDilayani adalah separuh katalog dari kontrak yang sama (B-1290):
// katalog /v1/models hanya boleh menawarkan model yang setidaknya satu
// kandidatnya lolos pemeriksaan ini.
type ProviderFactory interface {
	Provider(ctx context.Context, c *upstream.RouteCandidate) (providers.Provider, error)
	// BisaDilayani melaporkan apakah kandidat ini benar-benar bisa
	// melayani request: kredensial aktif tersedia, atau providernya
	// sah berjalan tanpa kredensial (B-103). Kesehatan TIDAK dinilai di
	// sini — itu keadaan dinamis jalur request (B-1258).
	BisaDilayani(ctx context.Context, c *upstream.RouteCandidate) (bool, error)
}

// Handlers menyajikan endpoint /v1.
type Handlers struct {
	models     ModelResolver
	lister     ModelLister
	candidates CandidateSource
	restrict   KeyRestrictions
	factory    ProviderFactory
	engine     *router.Engine
	exec       *Executor
	guard      *Guard
	usage      UsageSink
	webhooks   webhooks.EnqueueSink
	respCache  *responsecache.Engine
	penaksir   router.CostSource
	// pembatasLaju adalah middleware pembatas laju inferensi; lihat
	// HandlersDeps.PembatasLaju soal mengapa ia hanya membungkus rute inferensi.
	pembatasLaju func(http.Handler) http.Handler
	logger       *slog.Logger
}

// HandlersDeps mengumpulkan dependensi Handlers.
//
// Struct alih-alih tujuh parameter berurut: konstruktor dengan banyak parameter bertipe
// antarmuka adalah tempat dua argumen tertukar tanpa satu pun keluhan dari compiler.
type HandlersDeps struct {
	Models     ModelResolver
	Lister     ModelLister
	Candidates CandidateSource
	Factory    ProviderFactory
	Engine     *router.Engine
	Executor   *Executor

	// Restrict boleh nil, yang berarti tanpa pembatasan model/provider per API key.
	Restrict KeyRestrictions
	// Penaksir adalah sumber harga untuk estimasi biaya pra-permintaan, dipakai
	// reservasi anggaran (audit3 V-AB-16). Boleh nil: tanpa penaksir, anggaran
	// ditegakkan tanpa reservasi (perilaku lama).
	Penaksir router.CostSource
	// Guard menegakkan penyaring konten, batas laju cakupan model dan provider, serta
	// anggaran biaya. nil berarti tidak satu pun kebijakan itu ditegakkan.
	Guard *Guard
	// Usage menerima hasil setiap permintaan: token, biaya, latensi, dan jejak
	// percobaannya. nil berarti TIDAK ADA baris log request yang ditulis dan tidak ada
	// pemakaian anggaran yang naik — sah untuk test, tetapi di produksi berarti halaman
	// Requests kosong dan setiap anggaran menegakkan angka yang tidak bergerak.
	Usage UsageSink
	// Webhooks adalah produser event request.completed dan request.failed,
	// dipancarkan dari jejak selesai setiap permintaan. nil berarti kedua
	// event itu tidak diproduksi (audit3 V-WH-08).
	Webhooks webhooks.EnqueueSink
	// PembatasLaju adalah middleware pembatas laju inferensi (apikey.Limiter.Limit
	// di produksi). Ia dipasang DI DALAM Routes, hanya pada rute inferensi — bukan
	// pada seluruh permukaan seperti sebelumnya. Alasannya terbukti di audit3
	// V-GW-38/V-EM-06: pembatas yang membungkus seluruh router ikut memakan kuota
	// untuk polling GET /v1/models (klien seperti Open WebUI melakukannya berkala)
	// sampai jatah chat ikut habis, dan membakar kuota untuk path yang bahkan
	// tidak dikenal (404). Katalog model adalah bacaan murah yang tidak menyentuh
	// upstream; yang dilindungi kuota adalah inferensinya. nil berarti tanpa
	// pembatas (test yang menyuntik principal langsung ke context).
	PembatasLaju func(http.Handler) http.Handler
	// ResponseCache opsional; jika terpasang, menghemat latensi dan biaya untuk prompt berulang.
	ResponseCache *responsecache.Engine
	Logger        *slog.Logger
}

// NewHandlers membuat Handlers. Mengembalikan error bila ada dependensi wajib yang kosong.
//
// Diperiksa di sini, bukan dibiarkan menjadi nil-pointer di jalur permintaan: kegagalan
// susunan seperti ini harus muncul saat start, bukan pada permintaan pertama pengguna.
func NewHandlers(d HandlersDeps) (*Handlers, error) {
	switch {
	case d.Models == nil:
		return nil, errors.New("gateway: ModelResolver wajib diisi")
	case d.Candidates == nil:
		return nil, errors.New("gateway: CandidateSource wajib diisi")
	case d.Factory == nil:
		return nil, errors.New("gateway: ProviderFactory wajib diisi")
	case d.Executor == nil:
		return nil, errors.New("gateway: Executor wajib diisi")
	}

	engine := d.Engine
	if engine == nil {
		// Tanpa mesin aturan, seluruh permintaan memakai strategi bawaan atas semua
		// kandidat. Itu perilaku yang benar untuk pemasangan yang belum punya aturan.
		engine = router.NewEngine(nil, nil, d.Logger)
	}
	logger := d.Logger
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}

	guard := d.Guard
	if guard == nil {
		// Guard kosong, bukan nil: setiap pemeriksaan di dalamnya sudah menangani dependensi
		// yang tidak terpasang, jadi jalur request tidak perlu memeriksa nil di enam tempat.
		guard = NewGuard(GuardDeps{Logger: logger})
	}

	return &Handlers{
		models: d.Models, lister: d.Lister, candidates: d.Candidates,
		restrict: d.Restrict, factory: d.Factory,
		engine: engine, exec: d.Executor, guard: guard, usage: d.Usage,
		webhooks:  d.Webhooks,
		respCache: d.ResponseCache, penaksir: d.Penaksir,
		pembatasLaju: d.PembatasLaju, logger: logger,
	}, nil
}

// Routes mengembalikan sub-router /v1.
//
// CSRF TIDAK dipasang di sini, dan itu bukan kelalaian: rute ini berautentikasi Bearer API
// key, dan browser tidak pernah melampirkan header Authorization sendiri pada permintaan
// lintas situs. CSRF hanya bermakna untuk kredensial yang dikirim browser secara otomatis,
// yaitu cookie sesi dashboard.
//
// Autentikasi API key dipasang PEMANGGIL, bukan di sini, supaya susunan middleware seluruh
// server tetap terbaca di satu tempat.
func (h *Handlers) Routes() http.Handler {
	r := chi.NewRouter()
	// CORS diizinkan untuk rute API /v1 agar aplikasi frontend eksternal (Open WebUI, LibreChat, dsb.)
	// dapat melakukan panggilan inferensi langsung tanpa terblokir preflight OPTIONS oleh browser.
	r.Use(httpx.CORS(nil))
	// Metode yang salah pada rute yang ada wajib menjawab envelope error, bukan
	// body kosong bawaan chi (audit3 V-EM-06).
	r.MethodNotAllowed(httpx.MethodNotAllowedHandler)
	// Putaran #44 (A-K1/B-K8): rute asing di bawah permukaan ini
	// sebelumnya jatuh ke teks polos bawaan chi ("404 page not found")
	// — router akar punya NotFound dasbor, tetapi ia terdaftar sesudah
	// Mount sehingga tak pernah diwarisi, dan sub-path Anthropic
	// (mis. /v1/messages/batches) berada di luar dialek yang diklaim
	// IsAnthropicPath. NotFound di mux terdalam ini mencakup semua
	// jalur di bawah permukaan; envelope mengikuti dialek rute.
	r.NotFound(func(w http.ResponseWriter, r *http.Request) {
		if httpx.IsAnthropicPath(r.URL.Path) {
			writeAnthropicError(w, http.StatusNotFound,
				tipeErrorAnthropic(http.StatusNotFound, ""), "sumber daya tidak ditemukan")
			return
		}
		httpx.NotFound(w, r, "sumber daya tidak ditemukan")
	})

	// Rute inferensi dibungkus pembatas laju; katalog model di luar grup ini.
	// Lihat HandlersDeps.PembatasLaju untuk alasan pemisahannya (audit3 V-GW-38).
	r.Group(func(r chi.Router) {
		if h.pembatasLaju != nil {
			r.Use(h.pembatasLaju)
		}
		r.Post("/chat/completions", h.ChatCompletions)
		// /v1/responses adalah permukaan Responses API dengan handler
		// tersendiri: decoder, encoder, dan synthesizer streaming-nya
		// menerjemahkan dialek Responses ke/dari bentuk kanonik, dan
		// konstruksi di luar subset yang didukung ditolak eksplisit.
		r.Post("/responses", h.Responses)
		// /v1/messages melayani Anthropic Messages API (Claude Code, dsb.)
		r.Post("/messages", h.AnthropicMessages)
		r.Post("/v1/messages", h.AnthropicMessages)
		r.Post("/embeddings", h.Embeddings)
	})
	// count_tokens adalah pendamping wajib permukaan messages pada kontrak
	// Anthropic; klien resmi memanggilnya sebelum mengirim percakapan besar.
	// Ia didaftarkan di LUAR grup pembatas laju (B-170), dengan alasan yang
	// sama seperti katalog model di bawah: ia bacaan lokal yang tidak
	// menyentuh upstream. Di dalam grup, setiap panggilan membakar kuota
	// laju key dan tidak pernah dikembalikan — handler inferensi memasang
	// jagaKuotaPraUpstream untuk mengembalikannya, endpoint ini tidak —
	// sehingga klien yang rajin menaksir konteks (perilaku normal Claude
	// Code sebelum konteks besar) menghabiskan RPM-nya sendiri sampai
	// chat-nya ikut kena 429 untuk endpoint yang tidak memanggil model.
	r.Post("/messages/count_tokens", h.AnthropicCountTokens)
	r.Post("/v1/messages/count_tokens", h.AnthropicCountTokens)
	r.Get("/models", h.Models)
	r.Get("/models/{model}", h.ModelDetail)
	return r
}

// GerbangScope adalah middleware penegak cakupan kunci API untuk
// permukaan /v1 (B-1558). Dipasang pemanggil (buildGatewaySurface di
// cmd/ai-gateway) tepat di belakang Authenticate — sejajar dengan cara
// autentikasi sendiri dipasang pemanggil, supaya susunan rantai
// permukaan ini terbaca di satu tempat. Petanya tinggal di berkas yang
// sama dengan definisi rute (Routes di atas) supaya keduanya sulit
// basi terpisah:
//
//   - Rute inferensi — chat completions, responses, messages (kedua
//     bentuk pendaftarannya), embeddings, dan count_tokens pendamping
//     messages — menuntut cakupan inference.
//   - Katalog model (GET /models dan /models/{model}) menerima
//     models:read ATAU inference: key baca-khusus memang diterbitkan
//     dengan models:read, sedangkan key bawaan seluruh permukaan
//     pembuatan hanya membawa inference dan tidak boleh kehilangan
//     akses katalognya.
//   - Path lain dibiarkan lewat tanpa gerbang: rute tak dikenal
//     dijawab NotFound permukaan ini dan metode yang salah pada rute
//     yang dikenal dijawab 405 — persis seperti sebelum gerbang ini
//     ada, karena yang ditegakkan di sini adalah kewenangan atas rute
//     yang benar-benar melayani.
//
// Penolakan ditulis RequireScope/RequireAnyScope di paket apikey:
// 403 sadar-dialek yang menyebut cakupan yang kurang (B-1521).
// Sejak B-1603 penolakan itu juga menjadi baris requests: gerbang
// mencatatnya lewat RejectionSink yang ditanam Authenticate pada
// context request (gerbangnya sendiri tanpa penerima), sejajar
// penolakan 401/429 middleware.
func GerbangScope() func(http.Handler) http.Handler {
	gerbangInferensi := apikey.RequireScope(keys.ScopeInference)
	gerbangKatalog := apikey.RequireAnyScope(keys.ScopeModelsRead, keys.ScopeInference)
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch {
			case ruteInferensiScope(r):
				gerbangInferensi(next).ServeHTTP(w, r)
			case ruteKatalogScope(r):
				gerbangKatalog(next).ServeHTTP(w, r)
			default:
				next.ServeHTTP(w, r)
			}
		})
	}
}

// ruteInferensiScope melaporkan apakah request menyasar rute inferensi
// permukaan ini. Path yang dinilai adalah path PENUH termasuk prefiks
// mount /v1 — chi tidak memangkas prefiks dari URL.Path.
func ruteInferensiScope(r *http.Request) bool {
	if r.Method != http.MethodPost {
		return false
	}
	switch r.URL.Path {
	case "/v1/chat/completions",
		"/v1/responses",
		"/v1/messages", "/v1/v1/messages",
		"/v1/embeddings",
		"/v1/messages/count_tokens", "/v1/v1/messages/count_tokens":
		return true
	}
	return false
}

// ruteKatalogScope melaporkan apakah request menyasar katalog model
// permukaan ini.
func ruteKatalogScope(r *http.Request) bool {
	if r.Method != http.MethodGet {
		return false
	}
	return r.URL.Path == "/v1/models" || strings.HasPrefix(r.URL.Path, "/v1/models/")
}

// bacaBody membaca body permintaan dengan batas, sambil menegakkan kontrak
// header yang dijanjikan permukaan ini:
//
//   - Content-Type yang DIKIRIM klien wajib application/json. Header yang salah
//     label (text/plain, form) sebelumnya diproses penuh seolah JSON — klien
//     yang salah konfigurasi tidak pernah tahu (audit3 V-GW-45). Header yang
//     TIDAK dikirim sama sekali tetap diterima: klien non-browser yang sah ada
//     yang tidak menyetelnya, dan menolaknya tidak membeli keamanan apa pun
//     di permukaan Bearer-token ini (beda dengan permukaan auth berbasis
//     cookie, yang mewajibkannya sebagai penutup CSRF struktural).
//   - Content-Encoding gzip dibuka; pengkodean lain ditolak 415. Sebelumnya
//     header ini tidak pernah diperiksa: JSON tergzip ditolak sebagai "bukan
//     JSON yang sah" dan header gzip bohong di atas body polos diabaikan
//     diam-diam (audit3 V-GW-44).
//   - Body yang melewati batas ukuran dijawab 413 juga pada pengiriman
//     chunked. Jalur Content-Length sudah 413 dari middleware, tetapi pada
//     chunked kesalahan MaxBytesReader dari lapisan yang sama sebelumnya
//     tersapu menjadi 400 generik (audit3 V-GW-41).
func (h *Handlers) bacaBody(w http.ResponseWriter, r *http.Request) ([]byte, bool) {
	if r.Body == nil {
		httpx.BadRequest(w, r, httpx.CodeInvalidRequest, "body permintaan kosong")
		return nil, false
	}

	if ct := r.Header.Get("Content-Type"); ct != "" {
		mediaType, _, err := mime.ParseMediaType(ct)
		if err != nil || mediaType != "application/json" {
			httpx.WriteError(w, r, http.StatusUnsupportedMediaType, httpx.ErrTypeInvalidRequest,
				"unsupported_media_type", "Content-Type harus application/json")
			return nil, false
		}
	}

	body, err := io.ReadAll(io.LimitReader(r.Body, maxBodyBytes+1))
	if err != nil {
		var terlalu *http.MaxBytesError
		if errors.As(err, &terlalu) {
			httpx.WriteError(w, r, http.StatusRequestEntityTooLarge, httpx.ErrTypeInvalidRequest,
				httpx.CodePayloadTooLarge, "ukuran body request melebihi batas yang diizinkan")
			return nil, false
		}
		// Kegagalan membaca body hampir selalu berarti klien memutus koneksi di tengah
		// pengiriman. Tidak ada yang bisa dilaporkan ke pihak yang sudah pergi, tetapi
		// status tetap ditulis supaya log mencatat sebabnya.
		httpx.BadRequest(w, r, httpx.CodeInvalidRequest, "body permintaan tidak bisa dibaca sampai selesai")
		return nil, false
	}
	if len(body) > maxBodyBytes {
		httpx.PayloadTooLarge(w, r, maxBodyBytes)
		return nil, false
	}

	switch enc := strings.ToLower(strings.TrimSpace(r.Header.Get("Content-Encoding"))); enc {
	case "", "identity":
	case "gzip":
		gz, err := gzip.NewReader(bytes.NewReader(body))
		if err != nil {
			httpx.BadRequest(w, r, httpx.CodeInvalidRequest,
				"body dinyatakan tergzip tetapi tidak bisa dibuka")
			return nil, false
		}
		terbuka, err := io.ReadAll(io.LimitReader(gz, maxBodyBytes+1))
		_ = gz.Close()
		if err != nil {
			httpx.BadRequest(w, r, httpx.CodeInvalidRequest,
				"body tergzip tidak bisa dibaca sampai selesai")
			return nil, false
		}
		if len(terbuka) > maxBodyBytes {
			httpx.PayloadTooLarge(w, r, maxBodyBytes)
			return nil, false
		}
		body = terbuka
	default:
		httpx.WriteError(w, r, http.StatusUnsupportedMediaType, httpx.ErrTypeInvalidRequest,
			"unsupported_media_type",
			"Content-Encoding "+kutip(enc)+" tidak didukung; kirim tanpa pengkodean atau dengan gzip")
		return nil, false
	}

	if len(body) == 0 {
		httpx.BadRequest(w, r, httpx.CodeInvalidRequest, "body permintaan kosong")
		return nil, false
	}
	return body, true
}

// bentukUUID melaporkan apakah s berbentuk UUID baku (36 karakter, tanda
// hubung pada posisi baku, sisanya heksadesimal). Duplikasi sadar dari
// pemeriksaan yang sama di repo upstream (idOK): di sini ia dipakai untuk
// menolak pengenal internal di batas klien, bukan untuk validasi database.
func bentukUUID(s string) bool {
	if len(s) != 36 {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch i {
		case 8, 13, 18, 23:
			if c != '-' {
				return false
			}
		default:
			if !('0' <= c && c <= '9' || 'a' <= c && c <= 'f' || 'A' <= c && c <= 'F') {
				return false
			}
		}
	}
	return true
}

// selesaikanModel mengubah nama yang diminta klien menjadi model kanonik.
//
// Tiga jawaban yang berbeda dibedakan di sini, dan ketiganya berarti tindak lanjut yang
// berbeda bagi pengguna: nama tidak dikenal, model dimatikan operator, dan model ditandai
// usang. Menyamakan ketiganya menjadi "model tidak ditemukan" membuat pengguna mengganti
// nama model yang sebenarnya sudah benar.
func (h *Handlers) selesaikanModel(w http.ResponseWriter, r *http.Request, diminta string) (*upstream.Model, bool) {
	// Nama model dari klien adalah nama kanonik atau alias — tidak pernah UUID
	// baris internal. Resolve di lapisan repo memang menerima UUID, tetapi itu
	// untuk pemanggil internal yang memegang pengenal baris (target aturan
	// routing, normalisasi cakupan admin); meneruskannya ke permukaan klien
	// membocorkan pengenal internal sebagai "nama model" yang bisa dipakai
	// siapa pun yang mengetahuinya (audit3 V-GW-39).
	if bentukUUID(diminta) {
		httpx.WriteError(w, r, http.StatusNotFound, httpx.ErrTypeInvalidRequest, "model_not_found",
			"model "+kutip(diminta)+" tidak dikenal gateway ini; lihat GET /v1/models")
		return nil, false
	}
	model, err := h.models.Resolve(r.Context(), diminta)
	if errors.Is(err, repo.ErrNotFound) && h.engine != nil {
		if targetModelID := h.engine.FindRuleTargetModelID(r.Context(), diminta); targetModelID != "" {
			model, err = h.models.Resolve(r.Context(), targetModelID)
		}
	}
	switch {
	case errors.Is(err, repo.ErrNotFound):
		httpx.WriteError(w, r, http.StatusNotFound, httpx.ErrTypeInvalidRequest, "model_not_found",
			"model "+kutip(diminta)+" tidak dikenal gateway ini; lihat GET /v1/models")
		return nil, false
	case err != nil:
		h.logger.ErrorContext(r.Context(), "resolusi model gagal", "model", diminta, "error", err)
		httpx.InternalError(w, r)
		return nil, false
	}

	// Model yang dimatikan sengaja tetap dikembalikan Resolve, supaya bisa dibedakan di
	// sini. Lihat komentar ModelRepo.Resolve.
	if !model.Enabled {
		httpx.WriteError(w, r, http.StatusNotFound, httpx.ErrTypeInvalidRequest, "model_disabled",
			"model "+kutip(diminta)+" dimatikan pada gateway ini")
		return nil, false
	}
	// Model usang MASIH DILAYANI: menandainya usang adalah pemberitahuan, bukan pemutusan,
	// dan menolaknya di sini akan mematikan lalu lintas pelanggan tanpa masa peralihan.
	// Yang dilakukan hanya mencatatnya, supaya operator punya angka nyata sebelum benar-benar
	// mematikannya.
	if model.IsDeprecated() {
		h.logger.InfoContext(r.Context(), "permintaan ke model yang sudah ditandai usang",
			"model", model.ModelID, "usang_sejak", model.DeprecatedAt)
	}
	return model, true
}

// izinModel memeriksa pembatasan model pada API key.
func (h *Handlers) izinModel(w http.ResponseWriter, r *http.Request, p *apikey.Principal, model *upstream.Model) bool {
	if h.restrict == nil || p.ID() == "" {
		return true
	}
	boleh, err := h.restrict.AllowsModel(r.Context(), p.ID(), model.ID)
	if err != nil {
		h.logger.ErrorContext(r.Context(), "pemeriksaan pembatasan model gagal",
			"api_key", p.Masked(), "model", model.ModelID, "error", err)
		// GAGAL-TERTUTUP, berbeda dari pembatas laju. Ini kontrol kewenangan: melewatkannya
		// saat database tidak bisa dibaca berarti key yang dibatasi mendapat akses ke model
		// yang justru dilarang untuknya. Batas laju yang terlewat hanya membebani kuota;
		// kewenangan yang terlewat adalah pelanggaran.
		httpx.InternalError(w, r)
		return false
	}
	if !boleh {
		httpx.WriteError(w, r, http.StatusForbidden, httpx.ErrTypePermission, "model_not_allowed",
			"API key ini tidak diizinkan memakai model "+kutip(model.ModelID))
		return false
	}
	return true
}

// jagaKuota adalah penjaga pengembalian kuota Limit() untuk satu permintaan
// (audit3 V-AB-17).
//
// Middleware Limit() menaikkan penghitung sebelum handler berjalan. Penjaga
// ini dipasang di awal handler dan ditutup lewat defer: bila handler keluar
// TANPA pernah memanggil lolos(), permintaan itu ditolak sebelum satu pun
// percobaan upstream — kuotanya dikembalikan. lolos() dipanggil begitu
// persiapan berhasil, karena sesudah itu eksekusi upstream pasti dicoba dan
// kuota yang terbakar memang sah.
type jagaKuota struct {
	h     *Handlers
	r     *http.Request
	aktif bool
}

// jagaKuotaPraUpstream memasang penjaga kuota pada permintaan ini.
func (h *Handlers) jagaKuotaPraUpstream(r *http.Request) *jagaKuota {
	return &jagaKuota{h: h, r: r, aktif: true}
}

// lolos menandai persiapan berhasil dan eksekusi upstream akan dicoba.
func (j *jagaKuota) lolos() { j.aktif = false }

// tutup mengembalikan kuota bila permintaan berakhir sebagai penolakan
// pra-upstream. Aman dipanggil berulang.
func (j *jagaKuota) tutup() {
	if !j.aktif {
		return
	}
	j.aktif = false
	p, ok := apikey.PrincipalFrom(j.r.Context())
	if !ok || p == nil {
		return
	}
	ip, _ := httpx.ClientIPFrom(j.r.Context())
	j.h.guard.KembalikanKuota(j.r.Context(), p, ip)
}

// pasangMemoBatas menanam memo keputusan batas SATU kali per permintaan
// (B-256). Desain memo memang "hidup di context permintaan; dipasang
// handler sebelum Execute/ExecuteStream" — tetapi penanamannya sempat
// tinggal di titik-titik Execute, dan karena DenganMemoBatas tidak
// menimpa memo yang sudah ada, setiap Execute berikutnya dalam permintaan
// yang sama (Execute→ExecuteStream, cascade tingkat/combo yang membungkus
// context segar) bekerja dengan memo BARU: keputusan batas cakupan
// provider diperiksa — dan kuotanya termakan — sekali lagi.
//
// Penanaman mengganti *r, bukan mengikat ulang variabel lokal, supaya
// semua pemegang pointer yang sama (penjaga kuota, persiapan, dan tahap
// lanjutan) membaca context yang sama persis.
func (h *Handlers) pasangMemoBatas(r *http.Request) {
	if h.guard == nil || r == nil {
		return
	}
	*r = *r.WithContext(h.guard.DenganMemoBatas(r.Context()))
}

func (h *Handlers) ChatCompletions(w http.ResponseWriter, r *http.Request) {
	h.pasangMemoBatas(r)
	// Jejak dibuat sebelum apa pun dan diserahkan lewat defer, sehingga SETIAP jalan keluar
	// — termasuk yang belum ada saat baris ini ditulis — menghasilkan satu baris log
	// request. Writer yang dipakai selanjutnya adalah writer dari jejak, karena itulah yang
	// tahu status dan envelope apa yang benar-benar terkirim.
	j, w := h.mulaiJejak(w, r)
	// W-4: pelepas reservasi didaftarkan SEBELUM j.selesai agar LIFO
	// menjalankannya SESUDAH j.selesai (pencatatan usage). Jendela
	// kurang-hitung yang tersisa jujur: latensi antrean Recorder
	// asinkron + TTL salinan Enforcer (5 detik) — diterima sadar,
	// ttlTahan tetap jaring pengaman kebocoran.
	var prTahan *persiapan
	defer func() { prTahan.lepasTahan() }()
	defer j.selesai(r.Context())

	jaga := h.jagaKuotaPraUpstream(r)
	defer jaga.tutup()

	pr, ok := h.siapkanChat(w, r, j)
	if !ok {
		return
	}
	prTahan = pr
	jaga.lolos()
	if pr.req.Stream {
		h.chatMengalir(w, r, pr, j)
		return
	}
	h.chatSekali(w, r, pr, j)
}
