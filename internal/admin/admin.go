// Package admin menyediakan endpoint REST API administratif untuk mengelola dashboard,
// upstream, aturan gateway, kebijakan pembatasan, manajemen akses, otomasi webhooks,
// dan observabilitas sistem Route-X.
package admin

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/cliconfig"
	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
	"github.com/NexGen-X/Route-X/internal/database/repo/keys"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/gateway"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/oauth"
	"github.com/NexGen-X/Route-X/internal/observability"
	"github.com/NexGen-X/Route-X/internal/responsecache"
	"github.com/NexGen-X/Route-X/internal/router"
	"github.com/NexGen-X/Route-X/internal/security"
	"github.com/NexGen-X/Route-X/internal/webhooks"
	"github.com/NexGen-X/Route-X/internal/worker"
)

// maxAdminBodyBytes membatasi ukuran request body untuk rute admin (1 MB).
const maxAdminBodyBytes = 1 << 20

// Handlers adalah pengontrol utama REST API admin yang mengorkestrasi seluruh repository.
type Handlers struct {
	pool    *pgxpool.Pool
	redis   *redis.Client
	authSvc *auth.Service
	csrf    *auth.CSRF
	logger  *slog.Logger

	// Repositories
	providerRepo   *upstream.ProviderRepo
	credentialRepo *upstream.CredentialRepo
	modelRepo      *upstream.ModelRepo
	pricingRepo    *upstream.PricingRepo
	routingRepo    *upstream.RoutingRepo
	egressRepo     *upstream.EgressRepo
	policyRepo     *policy.Repo
	keyRepo        *keys.Repo
	usersRepo      *identity.Users
	sessionsRepo   *identity.Sessions
	settingsRepo   *identity.Settings
	auditRepo      *identity.Audit
	trafficRepo    *traffic.Repo
	webhooksRepo   *webhooks.Repo
	dispatcher     *webhooks.Dispatcher
	// webhookEvents adalah produser event webhook dari tindakan admin
	// (api_key.created/revoked, ban.created). Opsional: nil berarti event
	// dari permukaan admin tidak diproduksi (audit3 V-WH-08).
	webhookEvents webhooks.EnqueueSink
	factory       *gateway.Factory
	breaker       *gateway.Breaker
	supervisor    *worker.Supervisor
	cipher        *security.Cipher
	responseCache *responsecache.Engine
	cliManager    *cliconfig.Manager
	// engine router gateway; nil bila tidak di-injeksi (lihat Config.Engine).
	engine      *router.Engine
	oauthRepo   *upstream.OAuthRepo
	oauthClient *oauth.GoogleOAuthClient
	// priceCache adalah cuplikan harga milik pencatat/router; nil bila tidak
	// di-injeksi (lihat Config.PriceCache).
	priceCache PriceCache
	// usageIndex adalah cuplikan latensi/ketersediaan milik strategi
	// routing; nil bila tidak di-injeksi (lihat Config.UsageIndex).
	usageIndex UsageIndex
	// rateLimits & contentFilters adalah salinan kebijakan milik gateway;
	// nil bila tidak di-injeksi (lihat Config.RateLimits/Config.ContentFilters).
	rateLimits     PolicyCache
	contentFilters PolicyCache
	// budgetCache adalah salinan anggaran milik penegak gateway; nil bila
	// tidak di-injeksi (lihat Config.BudgetCache).
	budgetCache PolicyCache
	// Identitas biner untuk diagnostics: diisi dari ldflags main.
	version string
	commit  string
	builtAt string

	// publicURL adalah PUBLIC_URL dari konfigurasi env: sumber tepercaya
	// untuk resolveGatewayURL, di atas turunan request (lihat Config).
	publicURL string
	// trustedProxies adalah prefix proxy tepercaya untuk gerbang header
	// Forwarded-* di resolveGatewayURL. Kosong = tidak percaya sama sekali.
	trustedProxies []netip.Prefix
	// budgetTimezone adalah zona waktu operator untuk batas kalender
	// periode anggaran pada reset manual (lihat Config.BudgetTimezone).
	// Nil berarti UTC; AkhirPeriodeDi menormalkannya.
	budgetTimezone *time.Location

	// kuotaCache adalah cache + dedup in-flight kuota sesi OAuth
	// (lihat kuota.go). Diinisialisasi di NewHandlers dan secara
	// malas ber-mutex di titik pakai (cacheKuota di kuota.go — mutex
	// pengawalnya tinggal di paket, bukan di struct ini, karena
	// Handlers punya method String() bereceiver nilai dan go vet
	// menolak struct yang menyalin lock), supaya Handlers yang
	// dibangun manual di test tidak nil-panic.
	kuotaCache *kuotaCacheState
}

// PriceCache adalah cuplikan harga di memori yang dipakai pencatat pemakaian
// dan strategi lowest_cost. Dipenuhi *usage.Pricer. Admin hanya butuh satu
// method-nya: membatalkan cuplikan sesudah harga diubah lewat API, supaya
// harga baru berlaku seketika di instance ini (audit3 V-AB-09).
type PriceCache interface {
	Invalidate()
}

// UsageIndex adalah cuplikan latensi/ketersediaan di memori yang
// dipakai strategi lowest_latency dan gauge ketersediaan. Dipenuhi
// *usage.Index. Admin hanya butuh satu method-nya: menyegarkan
// cuplikan sesudah reset, supaya rute dan metrik tidak membaca angka
// pra-reset sampai penyegar berkala (1 menit) berjalan (temuan
// tinjauan PR #23 putaran 9). Opsional: nil berarti tidak ada
// penyegaran instan.
type UsageIndex interface {
	Refresh(ctx context.Context) error
}

// PolicyCache adalah salinan kebijakan di memori (batas laju atau filter
// konten) yang bisa dibatalkan sesudah mutasi admin, supaya perubahan
// berlaku seketika di instance ini tanpa menunggu TTL 5 detik. Dipenuhi
// *ratelimit.Engine dan *contentfilter.Engine (triage B-005: kedua method
// Invalidate itu sebelumnya tidak dipanggil jalur produksi mana pun).
// Lintas instance tetap menunggu TTL — belum ada pub/sub antar instance,
// sama seperti batasan yang didokumentasikan pada kedua Engine.
type PolicyCache interface {
	Invalidate()
}

// Config membawa seluruh dependensi yang dibutuhkan oleh Admin Handlers.
type Config struct {
	Pool           *pgxpool.Pool
	Redis          *redis.Client
	AuthSvc        *auth.Service
	Logger         *slog.Logger
	ProviderRepo   *upstream.ProviderRepo
	CredentialRepo *upstream.CredentialRepo
	OAuthRepo      *upstream.OAuthRepo
	OAuthClient    *oauth.GoogleOAuthClient
	ModelRepo      *upstream.ModelRepo
	PricingRepo    *upstream.PricingRepo
	RoutingRepo    *upstream.RoutingRepo
	EgressRepo     *upstream.EgressRepo
	PolicyRepo     *policy.Repo
	KeyRepo        *keys.Repo
	UsersRepo      *identity.Users
	SessionsRepo   *identity.Sessions
	SettingsRepo   *identity.Settings
	AuditRepo      *identity.Audit
	TrafficRepo    *traffic.Repo
	WebhooksRepo   *webhooks.Repo
	Dispatcher     *webhooks.Dispatcher
	// WebhookEvents adalah antrean event webhook untuk tindakan admin
	// (api_key.created/revoked, ban.created). Opsional: nil berarti tidak
	// ada event yang diproduksi dari permukaan admin (audit3 V-WH-08).
	WebhookEvents webhooks.EnqueueSink
	Factory       *gateway.Factory
	Breaker       *gateway.Breaker
	Supervisor    *worker.Supervisor
	Cipher        *security.Cipher
	ResponseCache *responsecache.Engine
	CLIManager    *cliconfig.Manager
	// Engine router gateway. Dipakai untuk membatalkan cache aturan aktif setelah
	// mutasi lewat API admin, supaya perubahan (termasuk virtual_alias) segera efektif
	// tanpa menunggu TTL 5 detik. Opsional: nil berarti tidak ada invalidasi instan.
	Engine *router.Engine
	// PriceCache adalah cuplikan harga pencatat/router. Dipakai membatalkannya
	// sesudah setPricing berhasil, supaya harga baru tidak menunggu TTL cuplikan
	// 30 detik untuk menagih. Opsional: nil berarti tidak ada invalidasi instan.
	PriceCache PriceCache
	// UsageIndex adalah cuplikan latensi/ketersediaan di memori
	// (lihat UsageIndex di atas). Dipakai menyegarkannya sesudah
	// reset data, supaya strategi lowest_latency dan gauge
	// ketersediaan tidak membaca angka pra-reset sampai penyegar
	// berkala berjalan. Opsional: nil berarti tidak ada penyegaran
	// instan.
	UsageIndex UsageIndex
	// RateLimits adalah mesin kebijakan batas laju gateway. Dipakai
	// membatalkan salinan kebijakannya sesudah mutasi batas laju lewat API
	// admin, supaya perubahan segera efektif tanpa menunggu TTL 5 detik.
	// Opsional: nil berarti tidak ada invalidasi instan (triage B-005).
	RateLimits PolicyCache
	// ContentFilters adalah mesin penyaring konten gateway. Dipakai
	// membatalkan salinan aturannya sesudah mutasi filter konten lewat API
	// admin, dengan alasan yang sama seperti RateLimits. Opsional: nil
	// berarti tidak ada invalidasi instan (triage B-005).
	ContentFilters PolicyCache
	// BudgetCache adalah penegak anggaran gateway (billing.Enforcer).
	// Dipakai membatalkan salinan anggarannya sesudah mutasi anggaran
	// lewat API admin — buat, ubah, toggle, reset, hapus — supaya
	// perubahan plafon/status berlaku di jalur request SEKETIKA di
	// instance ini, bukan sesudah TTL salinan 5 detik (B-106: jeda
	// buat/reset/toggle anggaran adalah separuh temuan penegakan
	// asinkron). Opsional: nil berarti tidak ada invalidasi instan.
	BudgetCache PolicyCache
	// Identitas biner untuk diagnostics: diisi dari ldflags main.
	Version string
	Commit  string
	BuiltAt string

	// PublicURL adalah PUBLIC_URL dari konfigurasi env. Dipakai
	// resolveGatewayURL sebagai sumber tepercaya di atas turunan request
	// (audit3 V-AU-19): URL yang ditulis ke konfigurasi CLI tidak boleh
	// dibentuk dari header Host/X-Forwarded-* mentah.
	PublicURL string
	// TrustedProxies adalah daftar prefix proxy yang boleh dipercaya untuk
	// header X-Forwarded-Proto/Host di resolveGatewayURL (dari env
	// TRUSTED_PROXIES). Kosong berarti header itu tidak pernah dipercaya.
	TrustedProxies []netip.Prefix
	// BudgetTimezone adalah zona waktu operator untuk batas kalender
	// periode anggaran (dari env BUDGET_TIMEZONE lewat konfigurasi utama).
	// Dipakai reset manual anggaran; pembuatan (policy repo) dan worker
	// reset menerima nilai yang sama dari sumber yang sama, supaya satu
	// anggaran tidak dihitung dengan dua kalender berbeda. Nil berarti UTC.
	BudgetTimezone *time.Location
}

// NewHandlers menginisialisasi controller REST API admin.
func NewHandlers(cfg Config) *Handlers {
	var l *slog.Logger
	if cfg.Logger != nil {
		l = cfg.Logger
	} else {
		l = slog.Default()
	}

	var csrf *auth.CSRF
	if cfg.AuthSvc != nil {
		csrf = cfg.AuthSvc.CSRF()
	} else {
		// Salah-pasang yang berbahaya bila diam: Routes() akan gagal-tertutup
		// dan menolak semua permintaan admin (audit3 V-AU-12), tetapi operator
		// harus melihat sebabnya di log sejak proses start, bukan dari keluhan
		// dashboard yang mati total.
		l.Error("admin.NewHandlers: AuthSvc tidak terpasang — seluruh rute admin akan ditolak (fail-closed) sampai ini diperbaiki")
	}

	return &Handlers{
		pool:           cfg.Pool,
		redis:          cfg.Redis,
		authSvc:        cfg.AuthSvc,
		csrf:           csrf,
		logger:         l,
		providerRepo:   cfg.ProviderRepo,
		credentialRepo: cfg.CredentialRepo,
		modelRepo:      cfg.ModelRepo,
		pricingRepo:    cfg.PricingRepo,
		routingRepo:    cfg.RoutingRepo,
		egressRepo:     cfg.EgressRepo,
		policyRepo:     cfg.PolicyRepo,
		keyRepo:        cfg.KeyRepo,
		usersRepo:      cfg.UsersRepo,
		sessionsRepo:   cfg.SessionsRepo,
		settingsRepo:   cfg.SettingsRepo,
		auditRepo:      cfg.AuditRepo,
		trafficRepo:    cfg.TrafficRepo,
		webhooksRepo:   cfg.WebhooksRepo,
		dispatcher:     cfg.Dispatcher,
		webhookEvents:  cfg.WebhookEvents,
		factory:        cfg.Factory,
		breaker:        cfg.Breaker,
		supervisor:     cfg.Supervisor,
		cipher:         cfg.Cipher,
		responseCache:  cfg.ResponseCache,
		cliManager:     cfg.CLIManager,
		engine:         cfg.Engine,
		priceCache:     cfg.PriceCache,
		usageIndex:     cfg.UsageIndex,
		rateLimits:     cfg.RateLimits,
		contentFilters: cfg.ContentFilters,
		budgetCache:    cfg.BudgetCache,
		oauthRepo:      cfg.OAuthRepo,
		oauthClient:    cfg.OAuthClient,
		version:        cfg.Version,
		commit:         cfg.Commit,
		builtAt:        cfg.BuiltAt,
		publicURL:      cfg.PublicURL,
		trustedProxies: cfg.TrustedProxies,
		budgetTimezone: cfg.BudgetTimezone,
		kuotaCache:     newKuotaCacheState(),
	}
}

// Redaksi rahasia untuk log dan format string dengan receiver nilai.
func (h Handlers) String() string       { return "admin.Handlers{[REDACTED]}" }
func (h Handlers) GoString() string     { return h.String() }
func (h Handlers) LogValue() slog.Value { return slog.StringValue(h.String()) }

// writeAuditTx mencatat satu aksi audit di dalam transaksi yang sedang berjalan (atau pool).
// Memastikan integritas ACID: bila transaksi dibatalkan (rollback), catatan audit ikut
// dibatalkan agar tidak meninggalkan jejak mutasi yang sebenarnya gagal.
func (h *Handlers) writeAuditTx(ctx context.Context, q repo.Querier, r *http.Request, action, resourceType, resourceID string, metadata any) error {
	return h.writeAuditTxAktor(ctx, q, r, action, resourceType, resourceID, metadata, nil)
}

// writeAuditTxAktor adalah writeAuditTx dengan aktor yang ditentukan
// pemanggil (aktorPengganti != nil). Dipakai jalur yang aktor dari
// principal-nya tidak sah di database tujuan — saat ini hanya audit
// restore lintas-instance (B-114, lihat writeAuditRestore): di sana
// pemanggil menyerahkan aktor bercuplikan email/peran yang sama tetapi
// TANPA UserID, supaya baris audit lolos dari foreign key actor_user_id
// dan tetap menjawab "siapa yang melakukan ini" lewat cuplikannya.
func (h *Handlers) writeAuditTxAktor(ctx context.Context, q repo.Querier, r *http.Request, action, resourceType, resourceID string, metadata any, aktorPengganti *identity.Actor) error {
	var actor identity.Actor
	if aktorPengganti != nil {
		actor = *aktorPengganti
	} else if p, ok := auth.PrincipalFrom(ctx); ok && p != nil {
		role := ""
		if len(p.Roles) > 0 {
			role = p.Roles[0]
		}
		actor = identity.Actor{
			UserID: p.User.ID,
			Email:  p.User.Email,
			Role:   role,
		}
	} else {
		actor = identity.Actor{
			Email: "system@internal",
			Role:  "System",
		}
	}

	ip := ""
	if resolved, ok := httpx.ClientIPFrom(ctx); ok {
		ip = resolved.String()
	} else {
		ip = r.RemoteAddr
		if host, _, ok := strings.Cut(ip, ":"); ok && host != "" {
			ip = host
		}
	}

	var metaMap map[string]any
	if metadata != nil {
		if m, ok := metadata.(map[string]any); ok {
			metaMap = m
		} else {
			metaBytes, _ := json.Marshal(metadata)
			_ = json.Unmarshal(metaBytes, &metaMap)
		}
	}

	event := identity.Event{
		Actor:        actor,
		Action:       action,
		ResourceType: resourceType,
		ResourceID:   resourceID,
		IP:           ip,
		UserAgent:    r.UserAgent(),
		RequestID:    observability.RequestIDFrom(ctx),
		Metadata:     metaMap,
	}

	audit := identity.NewAudit(q)
	return audit.Write(ctx, event)
}

func (h *Handlers) writeAudit(ctx context.Context, r *http.Request, action, resourceType, resourceID string, metadata any) {
	// Audit bersifat best-effort: kegagalannya dicatat, bukan menggagalkan
	// aksi. Tanpa pool (handler yang dibangun telanjang, mis. unit test
	// per-handler) tidak ada tempat menulisnya — dan memanggil repo audit
	// dengan pool nil justru PANIK, menjatuhkan aksi yang sudah berhasil.
	// Produksi selalu memasang pool; pengaman ini menjaga janji
	// best-effort itu tetap benar di semua konstruksi handler.
	if h.pool == nil {
		return
	}
	if err := h.writeAuditTx(ctx, h.pool, r, action, resourceType, resourceID, metadata); err != nil {
		h.logger.LogAttrs(ctx, slog.LevelError, "gagal menulis audit log",
			slog.String("action", action),
			slog.String("resource_type", resourceType),
			slog.String("resource_id", resourceID),
			slog.String("error", err.Error()),
		)
	}
}

// pancarkanEvent memasukkan satu event tindakan admin ke antrean webhook
// (produser untuk api_key.created, api_key.revoked, ban.created — audit3
// V-WH-08: ketiga event ini sebelumnya boleh dilanggani tetapi tidak punya
// produser sama sekali).
//
// Kegagalannya hanya dicatat: tindakan adminnya sudah berhasil dan tidak
// boleh digagalkan oleh antrean notifikasi. Payload TIDAK boleh memuat
// rahasia — untuk api_key.* hanya ID, nama, dan awalan publik key.
func (h *Handlers) pancarkanEvent(ctx context.Context, event string, payload map[string]any) {
	if h.webhookEvents == nil {
		return
	}
	if payload == nil {
		payload = map[string]any{}
	}
	payload["event"] = event
	payload["timestamp"] = time.Now().UTC().Format(time.RFC3339)
	if _, err := h.webhookEvents.Enqueue(ctx, event, payload); err != nil {
		h.logger.WarnContext(ctx, "gagal memasukkan event admin ke antrean webhook",
			"event", event, "error", err)
	}
}

// invalidateRules membatalkan cache aturan routing gateway bila engine di-injeksi.
// Dipanggil setelah mutasi aturan (create/update/delete/toggle) supaya perubahan
// segera efektif — termasuk resolusi virtual_alias — tanpa menunggu TTL cache.
// Best-effort: kegagalan invalidasi tidak membatalkan mutasi yang sudah COMMIT.
func (h *Handlers) invalidateRules(ctx context.Context) {
	if h.engine == nil {
		return
	}
	h.engine.Invalidate()
}

// invalidateRateLimits membatalkan salinan kebijakan batas laju gateway bila
// engine di-injeksi. Dipanggil sesudah mutasi batas laju (create/update/
// delete/toggle) supaya perubahan segera efektif di instance ini, mengikuti
// pola invalidateRules (triage B-005). Best-effort: instance lain tetap
// menyegarkan salinannya lewat TTL 5 detik.
func (h *Handlers) invalidateRateLimits() {
	if h.rateLimits != nil {
		h.rateLimits.Invalidate()
	}
}

// invalidateContentFilters membatalkan salinan aturan filter konten gateway
// bila engine di-injeksi. Dipanggil sesudah mutasi filter konten (create/
// update/delete/toggle) dengan alasan yang sama seperti
// invalidateRateLimits (triage B-005).
func (h *Handlers) invalidateContentFilters() {
	if h.contentFilters != nil {
		h.contentFilters.Invalidate()
	}
}

// invalidateBudgets membatalkan salinan anggaran penegak gateway bila
// di-injeksi. Dipanggil sesudah mutasi anggaran (create/update/delete/
// toggle/reset) supaya plafon, status, dan angka spent hasil reset
// terbaca jalur request seketika di instance ini (B-106). Pola yang sama
// seperti invalidateRateLimits; lintas instance tetap TTL salinan.
func (h *Handlers) invalidateBudgets() {
	if h.budgetCache != nil {
		h.budgetCache.Invalidate()
	}
}

// hapusPolimorfikTx menghapus baris kebijakan polimorfik (budgets,
// rate_limits, bans aktif) yang menunjuk entitas yang sedang dihapus,
// di dalam transaksi yang sama dengan penghapusan induknya (B-1897).
// Tanpa ini barisnya yatim: alert anggaran bisa menembak untuk entitas
// yang sudah tidak ada dan cache kebijakan menyimpan rujukan mati.
// Ban yang sudah dicabut dipertahankan sebagai riwayat audit.
// scope memakai nilai kanonik policy (api_key/user/provider/model);
// bans hanya mengenal api_key/user.
func hapusPolimorfikTx(ctx context.Context, q repo.Querier, scope, id string) error {
	for _, tabel := range []string{"budgets", "rate_limits"} {
		if _, err := q.Exec(ctx,
			`delete from `+tabel+` where scope = $1 and scope_id = lower($2)`, scope, id); err != nil {
			return err
		}
	}
	if scope == policy.ScopeAPIKey || scope == policy.ScopeUser {
		if _, err := q.Exec(ctx,
			`delete from bans where subject_kind = $1 and subject = lower($2) and lifted_at is null`,
			scope, id); err != nil {
			return err
		}
	}
	return nil
}

// hapusPolimorfikTurunanUserTx membersihkan baris polimorfik entitas
// turunan pengguna (api key + provider BYOK miliknya) yang ikut
// ter-cascade saat pengguna dihapus — tanpa ini scope api_key/provider
// mereka yatim walau scope user-nya bersih. Wajib dipanggil SEBELUM
// users.Delete dalam tx yang sama, selagi baris turunannya masih ada.
func hapusPolimorfikTurunanUserTx(ctx context.Context, q repo.Querier, userID string) error {
	for _, t := range []struct{ tabel, scope, induk string }{
		{"budgets", policy.ScopeAPIKey, "api_keys"},
		{"rate_limits", policy.ScopeAPIKey, "api_keys"},
		{"budgets", policy.ScopeProvider, "providers"},
		{"rate_limits", policy.ScopeProvider, "providers"},
	} {
		kolom := "owner_user_id"
		if _, err := q.Exec(ctx,
			`delete from `+t.tabel+` where scope = $1 and scope_id in
			 (select id::text from `+t.induk+` where `+kolom+` = $2)`,
			t.scope, userID); err != nil {
			return err
		}
	}
	if _, err := q.Exec(ctx,
		`delete from bans where subject_kind = $1 and lifted_at is null and subject in
		 (select id::text from api_keys where owner_user_id = $2)`,
		policy.ScopeAPIKey, userID); err != nil {
		return err
	}
	return nil
}

// invalidateKebijakanPolimorfik membatalkan salinan cache kebijakan
// sesudah penghapusan induk + baris polimorfiknya ter-commit.
func (h *Handlers) invalidateKebijakanPolimorfik(ctx context.Context) {
	h.invalidateBudgets()
	h.invalidateRateLimits()
	h.invalidateRules(ctx)
}

// kosongkanCacheRespons membuang seluruh entri response cache bila engine
// terpasang — TANPA syarat keadaan enabled (B-436). Dipanggil sesudah
// mutasi kredensial (buat/hapus/toggle): himpunan kredensial menentukan
// akun hulu yang melayani, dan sidik rute di kunci cache tidak memuat
// identitas kredensial — jadi perubahan kredensial adalah satu-satunya
// perubahan konteks jawaban yang tidak menghasilkan kunci baru dengan
// sendirinya (sisa V-GW-03, Batch C1). Perubahan provider/routing/
// pemetaan tidak memerlukan ini karena sidik rute mengubah kuncinya
// sendiri — DENGAN SATU PENGECUALIAN (B-392): egress_pool_id provider.
// Jalur egress menentukan perantara yang melayani jawaban, tetapi sidik
// rute (gateway.sidikRuteCache) hanya memuat kandidat terpilih + versi
// katalog, bukan pool egress kandidatnya — mengganti pool provider tidak
// mengubah kunci, jadi updateProvider WAJIB memanggil ini bila field itu
// disebut. Enumerasi lengkap mutasi vs flush ada di badan PR Fase 19
// PR-A. Best-effort mengikuti pola invalidate* di atas: kegagalan
// dicatat, tidak menggagalkan mutasi yang sudah berhasil.
//
// Syarat enabled dicabut pada B-436: Engine.Flush sendiri tidak
// mensyaratkan enabled (ia hanya memeriksa redis nil), jadi gerbang itu
// murni buatan pemanggil — dan ia menggugurkan SELURUH keluarga flush
// untuk jendela cache nonaktif. Entri yang tersimpan sebelum cache
// dimatikan tetap hidup di Redis; mutasi yang terjadi selama jendela itu
// (skenario persis rotasi kredensial saat insiden) wajib tetap menyiram,
// kalau tidak entri basi itu tersaji lagi begitu cache diaktifkan
// kembali dalam TTL-nya.
func (h *Handlers) kosongkanCacheRespons(ctx context.Context) {
	if h.responseCache == nil {
		return
	}
	if _, err := h.responseCache.Flush(ctx); err != nil {
		h.logger.WarnContext(ctx, "gagal mengosongkan response cache sesudah mutasi kredensial", "error", err)
	}
}

// siramanCacheRespons adalah varian kosongkanCacheRespons yang
// MENGEMBALIKAN errornya (B-475). Mayoritas pemanggil memang
// best-effort — mutasi mereka sudah berhasil dan kegagalan siraman
// cukup tercatat di log — tetapi pemanggil yang hasil akhirnya
// mengklaim keadaan sesudah-mutasi (restore database) wajib bisa
// MENAMAI kegagalan siraman di respons & auditnya, bukan menelannya.
// Engine tidak terpasang bukan kegagalan: tidak ada yang disiram.
func (h *Handlers) siramanCacheRespons(ctx context.Context) error {
	if h.responseCache == nil {
		return nil
	}
	_, err := h.responseCache.Flush(ctx)
	return err
}

// errBodyJSON adalah satu-satunya kesalahan yang boleh keluar dari decodeJSON.
// Teks error mentah encoding/json memuat nama struct & field Go serta cuplikan
// body ("json: cannot unmarshal string into Go struct field
// createAPIKeyReq.rate_limit_rpm of type int") — rincian internal yang tidak
// membantu klien dan membocorkan bentuk kode (audit3 V-EM-09). Permukaan auth
// sudah lama menelan teks parser dengan alasan yang sama; di sini alasannya
// ditambah: body admin bisa memuat rahasia (kredensial provider, token), dan
// cuplikannya tidak boleh terpantul. Rincian asli dicatat pemanggil lewat log
// bila perlu, tidak lewat respons.
var errBodyJSON = errors.New("body request bukan JSON yang sah, memuat field yang tidak dikenal, atau tipe nilainya tidak sesuai")

// errBodyTerlaluBesar menandai body yang melewati maxAdminBodyBytes
// (B-1902): kelasnya 413 payload_too_large, bukan 400 invalid_json —
// LimitReader lama memotong body di batas lalu parser gagal di tengah
// nilai sehingga klien disuruh memperbaiki JSON yang sebenarnya sah,
// hanya terlalu besar. Batas global middleware (MAX_REQUEST_MIB)
// bisa sama persis dengan batas ini (minimum 1 MiB): body chunked
// yang melewatinya membuat MaxBytesReader middleware gagal di byte
// ke-(batas+1) dengan *http.MaxBytesError — errBacaBody memetakannya
// ke kelas yang sama agar tidak menyamar 400 invalid_json dan
// menelan fallback 413 middleware (PR-9-02).
var errBodyTerlaluBesar = errors.New("body request melebihi batas ukuran 1 MiB")

// errBacaBody memetakan kegagalan membaca body ke kelas kontraknya:
// *http.MaxBytesError dari MaxBytesReader middleware (MAX_REQUEST_MIB
// bisa sama dengan maxAdminBodyBytes, body chunked tanpa
// Content-Length) adalah 413, kegagalan baca lain 400 invalid_json.
func errBacaBody(err error) error {
	var maxErr *http.MaxBytesError
	if errors.As(err, &maxErr) {
		return errBodyTerlaluBesar
	}
	return errBodyJSON
}

// decodeJSON membaca request body JSON dengan batas ukuran aman maxAdminBodyBytes.
// Body wajib memuat TEPAT satu nilai JSON: data berlebih sesudah nilai pertama
// ditolak, sama seperti field tak dikenal — body yang ditafsirkan sebagian lalu
// sisanya dibuang diam-diam adalah kontrak yang ambigu.
func decodeJSON(r *http.Request, v any) error {
	defer r.Body.Close()
	// Baca satu byte di atas batas: kelebihan ukuran terdeteksi
	// eksplisit, bukan menyamar sebagai JSON rusak.
	mentah, err := io.ReadAll(io.LimitReader(r.Body, maxAdminBodyBytes+1))
	if err != nil {
		return errBacaBody(err)
	}
	if len(mentah) > maxAdminBodyBytes {
		return errBodyTerlaluBesar
	}
	dec := json.NewDecoder(bytes.NewReader(mentah))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return errBodyJSON
	}
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return errBodyJSON
	}
	return nil
}

// tolakDecodeJSON menulis penolakan decodeJSON dengan kelas yang
// benar: 413 payload_too_large untuk body kelewat besar (B-1902),
// 400 invalid_json untuk sisanya. Prefiks opsional mempertahankan
// konteks handler pada pesan 400.
func tolakDecodeJSON(w http.ResponseWriter, r *http.Request, err error, prefiks ...string) {
	if errors.Is(err, errBodyTerlaluBesar) {
		httpx.WriteError(w, r, http.StatusRequestEntityTooLarge, httpx.ErrTypeInvalidRequest, "payload_too_large", err.Error())
		return
	}
	pesan := err.Error()
	if len(prefiks) > 0 && prefiks[0] != "" {
		pesan = prefiks[0] + pesan
	}
	httpx.BadRequest(w, r, "invalid_json", pesan)
}

// limitQueryAtau400 mengurai ?limit= bersama endpoint daftar
// (B-1902): absen memakai DefaultPageLimit dan nilai di atas
// MaxPageLimit dijepit repo.Page.Normalize seperti sebelumnya,
// tetapi nilai rusak (bukan bilangan / <= 0) dijawab 400
// invalid_parameter — pola lama mengabaikannya diam-diam sehingga
// klien mengira batasnya berlaku padahal bawaan yang dipakai.
func limitQueryAtau400(w http.ResponseWriter, r *http.Request) (int, bool) {
	s := r.URL.Query().Get("limit")
	if s == "" {
		return repo.DefaultPageLimit, true
	}
	n, err := strconv.Atoi(s)
	if err != nil || n <= 0 {
		httpx.BadRequest(w, r, "invalid_parameter", "limit harus bilangan positif")
		return 0, false
	}
	return n, true
}

// boolQueryAtau400 mengurai parameter query boolean (B-1902):
// hanya "true"/"false" yang sah; nilai lain (mis. "1", "ya",
// salah ketik) dijawab 400 invalid_parameter, bukan diam-diam
// dianggap false seperti perbandingan == "true" lama.
func boolQueryAtau400(w http.ResponseWriter, r *http.Request, nama string) (nilai, ada, ok bool) {
	switch r.URL.Query().Get(nama) {
	case "":
		return false, false, true
	case "true":
		return true, true, true
	case "false":
		return false, true, true
	default:
		httpx.BadRequest(w, r, "invalid_parameter", nama+" harus true atau false")
		return false, false, false
	}
}

// orderQueryAtau400 mengurai ?order= daftar log request (LS-03
// sapuan audit): absen dan "desc" berarti menurun (bawaan lama),
// "asc" menaik; nilai lain dijawab 400 invalid_parameter, bukan
// diam-diam dianggap desc seperti perbandingan == "asc" lama —
// klien yang salah ketik mengira urutannya berlaku padahal tidak.
func orderQueryAtau400(w http.ResponseWriter, r *http.Request) (naik, ok bool) {
	switch r.URL.Query().Get("order") {
	case "", "desc":
		return false, true
	case "asc":
		return true, true
	default:
		httpx.BadRequest(w, r, "invalid_parameter", "order harus asc atau desc")
		return false, false
	}
}

// fieldTeks adalah field string JSON yang MENCATAT KEHADIRAN
// kuncinya (B-398): *string polos melebur "tidak disebut" dan
// "disebut null" menjadi nil yang sama, padahal untuk field yang
// nilai kosongnya bermakna (mis. melepas ikatan) keduanya adalah
// perintah yang berbeda — yang pertama "biarkan", yang kedua
// "lepaskan". Disebut terisi true bila kunci muncul di body dengan
// nilai apa pun (termasuk null); Nilai membawa stringnya, atau nil
// untuk null eksplisit.
type fieldTeks struct {
	Disebut bool
	Nilai   *string
}

// UnmarshalJSON mencatat kehadiran kunci lalu mengurai nilainya.
func (f *fieldTeks) UnmarshalJSON(b []byte) error {
	f.Disebut = true
	if string(b) == "null" {
		f.Nilai = nil
		return nil
	}
	var s string
	if err := json.Unmarshal(b, &s); err != nil {
		return err
	}
	f.Nilai = &s
	return nil
}

// fieldNullable adalah field JSON yang MENCATAT KEHADIRAN kuncinya
// (B-632) — generalisasi fieldTeks (B-398) untuk nilai non-string.
// *int/*string polos melebur "tidak disebut" dan "disebut null"
// menjadi nil yang sama, padahal untuk field Opt yang kolomnya boleh
// NULL keduanya adalah perintah yang berbeda: yang pertama "biarkan",
// yang kedua "kosongkan" (Clear). Disebut terisi true bila kunci
// muncul di body dengan nilai apa pun (termasuk null); Nilai membawa
// nilainya, atau nil untuk null eksplisit.
type fieldNullable[T any] struct {
	Disebut bool
	Nilai   *T
}

// UnmarshalJSON mencatat kehadiran kunci lalu mengurai nilainya.
func (f *fieldNullable[T]) UnmarshalJSON(b []byte) error {
	f.Disebut = true
	if string(b) == "null" {
		f.Nilai = nil
		return nil
	}
	var v T
	if err := json.Unmarshal(b, &v); err != nil {
		return err
	}
	f.Nilai = &v
	return nil
}

// toggleEnabledReq adalah body bersama SEMUA endpoint toggle admin
// (provider, kredensial, sesi OAuth, kunci API, webhook, aturan routing,
// batas laju, anggaran, filter konten).
//
// Enabled bertipe *bool dengan sengaja (B-088): bool polos tidak bisa
// membedakan "field enabled tidak dikirim" dari "enabled: false", sehingga
// body kosong {} atau body tanpa field itu dulu terbaca sebagai perintah
// MEMATIKAN resource dan dijawab 200 — klien yang salah bentuk bisa
// mematikan provider/kredensial/kunci tanpa sadar. Kini field yang absen
// (termasuk "enabled": null) ditolak 400 oleh decodeToggleEnabled; toggle
// tidak pernah menebak niat pemanggil.
type toggleEnabledReq struct {
	Enabled *bool `json:"enabled"`
}

// errEnabledAbsen menandai body toggle tanpa field enabled yang eksplisit.
var errEnabledAbsen = errors.New("field enabled wajib diisi pada body toggle")

// decodeToggleEnabled membaca body toggle dan mengembalikan nilai enabled
// yang diminta. Error-nya errBodyJSON/errBodyTerlaluBesar (dari
// decodeJSON) atau errEnabledAbsen; tolakToggle memetakannya ke
// 400/413 sesuai kelasnya.
func decodeToggleEnabled(r *http.Request) (bool, error) {
	var req toggleEnabledReq
	if err := decodeJSON(r, &req); err != nil {
		return false, err
	}
	if req.Enabled == nil {
		return false, errEnabledAbsen
	}
	return *req.Enabled, nil
}

// tolakToggle membalas penolakan body toggle yang tidak sah: 400
// untuk JSON rusak/field tak dikenal/enabled absen (B-088), 413
// untuk body kelewat besar (lewat tolakDecodeJSON).
func tolakToggle(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, errEnabledAbsen) {
		httpx.BadRequest(w, r, "enabled_required", err.Error())
		return
	}
	tolakDecodeJSON(w, r, err)
}

// tidakTersedia membalas 503 untuk dependensi internal yang tidak terpasang
// pada instalasi ini (manajer CLI, klien OAuth, dispatcher, supervisor, engine
// cache, pabrik provider, pemutus arus). Keadaan itu bukan kesalahan masukan
// klien, jadi 400 — petanya sebelumnya — menyuruh klien memperbaiki sesuatu
// yang tidak ia kendalikan (audit3 V-EM-05).
func tidakTersedia(w http.ResponseWriter, r *http.Request, code, message string) {
	httpx.WriteError(w, r, http.StatusServiceUnavailable, httpx.ErrTypeOverloaded, code, message)
}

// gagalHulu mencatat error mentah dependensi EKSTERNAL (endpoint OAuth,
// Cloudflare, Deno, adapter provider) ke log server lalu membalas 502 dengan
// pesan umum berkode tetap. Teks error aslinya — string *url.Error utuh berisi
// URL endpoint internal dan rincian timeout, atau pesan API pihak ketiga —
// tidak pernah mencapai klien (audit3 V-EM-01, V-EM-03); yang menerimanya
// hanya perlu tahu aksi apa yang gagal dan bahwa sebabnya ada di hulu.
func (h *Handlers) gagalHulu(w http.ResponseWriter, r *http.Request, aksi, code, pesan string, err error) {
	h.logger.ErrorContext(r.Context(), aksi, "error", err)
	httpx.WriteError(w, r, http.StatusBadGateway, httpx.ErrTypeAPI, code, pesan)
}

// gagalInternal mencatat error kegagalan internal (database dan sejenisnya)
// lalu membalas 500 generik lewat httpx.InternalError, dengan kode khusus
// aksi dipertahankan pada log — bukan pada respons, agar klien tidak menerima
// teks driver mentah yang dibungkus pesan "Gagal ..." seperti sebelumnya
// (audit3 V-EM-01).
func (h *Handlers) gagalInternal(w http.ResponseWriter, r *http.Request, aksi string, err error) {
	h.logger.ErrorContext(r.Context(), aksi, "error", err)
	httpx.InternalError(w, r)
}

// mapRepoError memetakan error repository ke respons HTTP standar httpx.
func mapRepoError(w http.ResponseWriter, r *http.Request, err error, resource string) {
	if err == nil {
		return
	}
	switch {
	case errors.Is(err, repo.ErrNotFound):
		httpx.NotFound(w, r, fmt.Sprintf("%s tidak ditemukan", resource))
	case errors.Is(err, repo.ErrConflict):
		// 409, bukan 400: konflik keunikan bukan kesalahan bentuk masukan, dan
		// komentar pemanggil memang menjanjikan 409 sejak lama (audit3 V-EM-04).
		httpx.Conflict(w, r, fmt.Sprintf("%s sudah ada atau melanggar keunikan", resource))
	case errors.Is(err, repo.ErrInvalidReference):
		httpx.BadRequest(w, r, "invalid_reference", fmt.Sprintf("referensi data untuk %s tidak valid", resource))
	case errors.Is(err, repo.ErrInvalidParameter):
		// Kesalahan parameter klien (rentang kosong, sumber/dimensi tak dikenal)
		// adalah 400, bukan 500: cabang default di bawah mengubahnya menjadi
		// internal_error dan menyembunyikan kesalahan pemanggil (audit3 V-EM-31).
		httpx.BadRequest(w, r, "invalid_parameter", fmt.Sprintf("parameter untuk %s tidak sah", resource))
	case errors.Is(err, identity.ErrInvalidCursor) || errors.Is(err, keys.ErrInvalidCursor) ||
		errors.Is(err, webhooks.ErrInvalidCursor) || errors.Is(err, traffic.ErrInvalidCursor):
		// Cursor paginasi yang rusak adalah kesalahan pemanggil (400),
		// bukan kegagalan server (B-1371/B-1372/B-1373): sentinel milik
		// repo identity, keys, dan webhooks sebelumnya tidak dikenal di
		// sini dan jatuh ke default 500 — listUsers, listAPIKeys, dan
		// listWebhookDeliveries semuanya lewat mapRepoError, jadi
		// terjemahannya terpusat di sini. B-1431: sentinel repo traffic
		// menyusul — listRequests adalah permukaan keempat keluarga
		// yang sama dan ikut diterjemahkan di cabang ini. Kodenya invalid_parameter,
		// sama seperti terjemahan lokal kesalahan pemanggil repo
		// identity di listAuditLogs (B-139) dan cabang
		// ErrInvalidParameter di atas.
		httpx.BadRequest(w, r, "invalid_parameter", fmt.Sprintf("cursor paginasi untuk %s tidak sah", resource))
	case errors.Is(err, webhooks.ErrFieldTooLong):
		// Field webhook yang melebihi batas ukurannya (nama 1024 byte,
		// URL/secret 64 KiB — B-1339) adalah kesalahan pemanggil (400),
		// bukan kegagalan server (B-1377): repo webhooks dulu menerbitkan
		// penolakan batas ini sebagai error polos tanpa sentinel sehingga
		// jatuh ke default 500, sementara field lain di handler yang sama
		// (max_retries, timeout, events) sudah dijaga ke 400. Kodenya
		// invalid_parameter, sama seperti cabang kesalahan pemanggil
		// terpusat lain di atas.
		httpx.BadRequest(w, r, "invalid_parameter", fmt.Sprintf("field untuk %s melebihi batas ukuran", resource))
	case errors.Is(err, upstream.ErrNoChanges) || errors.Is(err, keys.ErrNoChanges) ||
		errors.Is(err, policy.ErrNoChanges) || errors.Is(err, webhooks.ErrNoChanges):
		// Pembaruan tanpa satu pun field yang diubah adalah kesalahan
		// pemanggil (400 no_changes), bukan kegagalan server (B-306):
		// sebelumnya ErrNoChanges dari repo upstream maupun keys jatuh
		// ke cabang default dan menjadi 500 internal_error. B-354(ii)
		// menyeragamkan kontraknya: repo policy (budgets/rate-limits)
		// dan webhooks kini ikut menolak params kosong dengan
		// sentinelnya masing-masing, bukan menjawab 200 idempoten.
		httpx.BadRequest(w, r, "no_changes", fmt.Sprintf("tidak ada perubahan yang diminta untuk %s", resource))
	case errors.Is(err, security.ErrBlockedScheme) || errors.Is(err, security.ErrBlockedAddress) ||
		errors.Is(err, security.ErrCredentialsInURL) || errors.Is(err, security.ErrInvalidBaseURL):
		// B-470: URL yang ditolak kebijakan SSRF (skema atau alamat
		// terlarang) adalah kesalahan masukan pemanggil, bukan
		// kegagalan server. Repo webhook menjalankan ValidateBaseURL
		// atas setiap URL yang disebut pada update — termasuk ""
		// dari klien yang bermaksud mengosongkan URL — dan
		// sentinelnya dulu tidak punya cabang di sini, jadi penolakan
		// masukan yang murni ini jatuh ke default 500.
		// B-496: keluarga sentinel ValidateBaseURL dilengkapi —
		// ErrCredentialsInURL (URL memuat userinfo) dan
		// ErrInvalidBaseURL (tak terurai/tanpa host) adalah kesalahan
		// masukan yang sama kelasnya dan jalur provider sudah
		// menjawab 400 untuk semuanya; keduanya dulu tetap jatuh ke
		// default 500 di jalur webhook.
		httpx.BadRequest(w, r, "blocked_url", fmt.Sprintf("URL untuk %s tidak diizinkan oleh kebijakan keamanan", resource))
	case errors.Is(err, repo.ErrConstraint):
		cName := repo.ConstraintName(err)
		observability.LoggerFrom(r.Context()).LogAttrs(r.Context(), slog.LevelWarn,
			"constraint violation",
			slog.String("resource", resource),
			slog.String("constraint", cName),
			slog.String("error", err.Error()),
		)
		msg := fmt.Sprintf("nilai input melanggar batasan untuk %s", resource)
		switch cName {
		case "providers_name_format":
			msg = "format nama identifier provider hanya boleh diawali huruf kecil/angka dan mengandung huruf kecil, angka, tanda hubung (-), atau garis bawah (_)"
		case "providers_kind_valid":
			msg = "jenis adaptor provider tidak valid. Pilihan yang didukung: openai, anthropic, google, openai_compatible, custom"
		case "providers_base_url_scheme":
			msg = "Base URL upstream wajib diawali dengan http:// atau https://"
		case "providers_priority_range":
			msg = "nilai prioritas harus berada di antara 0 dan 100.000"
		case "providers_weight_positive":
			msg = "bobot provider harus lebih besar dari 0"
		case "providers_timeout_range":
			msg = "batas waktu timeout harus di antara 1.000 ms dan 900.000 ms"
		case "providers_retries_range":
			msg = "jumlah percobaan ulang (retries) harus di antara 0 dan 10"
		// Constraint positif migrasi 0033 (M-1 sapuan audit): jalur
		// repo/non-handler yang melanggarnya wajib menyebut field,
		// bukan pesan generik — pola B-1515.
		case "providers_rate_limit_rpm_positive":
			msg = "field rate_limit_rpm pada provider harus lebih besar dari 0; kosongkan untuk tanpa batas"
		case "providers_rate_limit_tpm_positive":
			msg = "field rate_limit_tpm pada provider harus lebih besar dari 0; kosongkan untuk tanpa batas"
		case "providers_max_concurrent_positive":
			msg = "field max_concurrent pada provider harus lebih besar dari 0; kosongkan untuk tanpa batas"
		case "provider_models_max_context_window_positive":
			msg = "field max_context_window pada pemetaan model provider harus lebih besar dari 0; kosongkan untuk tanpa batas"
		case "budgets_scope_id_presence":
			msg = "untuk cakupan global, target ID harus kosong; untuk cakupan selain global, target ID wajib diisi"
		case "budgets_limit_positive":
			msg = "batas nominal anggaran harus lebih besar dari 0 USD"
		case "budgets_threshold_range":
			msg = "ambang batas peringatan anggaran harus berada di antara 1% dan 100%"
		// Constraint kebijakan yang dulu jatuh ke pesan generik (B-196):
		// masing-masing kini menyebut field dan nilai sahnya.
		case "rate_limits_scope_valid":
			msg = "scope tidak dikenal: gunakan global, api_key, user, provider, model, atau ip"
		case "rate_limits_scope_id_presence":
			msg = "untuk cakupan global, target ID harus kosong; untuk cakupan selain global, target ID wajib diisi"
		case "rate_limits_at_least_one":
			msg = "minimal satu batas wajib diisi: requests_per_second, requests_per_minute, tokens_per_minute, atau salah satu batas harian/bulanan"
		case "rate_limits_limits_positive":
			msg = "semua batas laju yang terisi harus lebih besar dari 0; kosongkan field untuk menyatakan tanpa batas"
		case "budgets_name_not_empty":
			msg = "name anggaran wajib diisi (tidak boleh kosong atau hanya spasi)"
		case "budgets_scope_valid":
			msg = "scope tidak dikenal: gunakan global, api_key, user, provider, atau model"
		case "budgets_period_valid":
			msg = "period tidak dikenal: gunakan daily, weekly, monthly, atau total"
		case "budgets_action_valid":
			msg = "action_on_exceed tidak dikenal: gunakan block atau warn"
		case "egress_pool_kind_valid":
			msg = "jenis proxy egress harus salah satu dari: http, https, atau socks5"
		case "egress_pool_name_not_empty":
			msg = "nama jalur egress pool tidak boleh kosong"
		case "egress_pool_weight_positive":
			msg = "bobot egress pool harus lebih besar dari 0"
		case "webhooks_retries_range":
			msg = "max_retries harus antara 0 dan 20"
		case "webhooks_timeout_range":
			msg = "timeout_ms harus antara 1000 dan 120000"
		case "webhooks_events_known":
			msg = "events memuat nama event yang tidak dikenal"
		case "webhooks_events_not_empty":
			msg = "events wajib berisi minimal satu event yang dilanggani"
		case "webhooks_name_not_empty":
			msg = "nama webhook tidak boleh kosong"
		// Filter konten (B-116 butir 10): pesan WAJIB menyebut field yang
		// melanggar beserta enum sahnya — versi lama hanya menjawab
		// "nilai input melanggar batasan untuk filter konten" tanpa field,
		// sehingga operator menebak-nebak dari seluruh formulir.
		case "content_filters_name_not_empty":
			msg = "field name pada filter konten tidak boleh kosong"
		case "content_filters_kind_valid":
			msg = "field kind pada filter konten tidak valid. Pilihan yang didukung: blocked_pattern, allowed_pattern, model_restriction, provider_restriction, request_size, moderation"
		case "content_filters_priority_range":
			msg = "field priority pada filter konten harus berada di antara 0 dan 100000"
		case "content_filters_applies_to_valid":
			msg = "field applies_to pada filter konten tidak valid. Pilihan yang didukung: request, response, both"
		case "content_filters_action_valid":
			msg = "field action pada filter konten tidak valid. Pilihan yang didukung: block, warn"
		case "content_filters_pattern_type_valid":
			msg = "field pattern_type pada filter konten tidak valid. Pilihan yang didukung: substring, regex"
		case "content_filters_pattern_not_empty":
			msg = "field pattern pada filter konten tidak boleh kosong"
		case "content_filters_eval_budget_range":
			msg = "field max_eval_ms pada filter konten harus berada di antara 1 dan 5000"
		case "content_filters_size_positive":
			msg = "field max_request_bytes pada filter konten harus lebih besar dari 0"
		case "content_filters_threshold_range":
			msg = "field moderation_threshold pada filter konten harus berada di antara 0 dan 1"
		case "content_filters_shape_valid":
			msg = "field yang wajib untuk kind filter konten ini belum diisi: blocked_pattern/allowed_pattern membutuhkan pattern + pattern_type, model_restriction membutuhkan model_id, provider_restriction membutuhkan provider_id, request_size membutuhkan max_request_bytes, moderation membutuhkan moderation_integration_id"
		// Aturan routing (B-1436): keluarga ini dulu jatuh ke pesan
		// generik tanpa nama field, berbeda dari keluarga lain di atas —
		// kini setiap constraint rentang/enumnya menyebut field dan
		// nilai sahnya, sejajar pola provider/budget/filter.
		case "routing_rules_name_not_empty":
			msg = "name aturan routing wajib diisi (tidak boleh kosong atau hanya spasi)"
		case "routing_rules_priority_range":
			msg = "field priority pada aturan routing harus berada di antara 0 dan 100000"
		case "routing_rules_strategy_valid":
			msg = "field strategy pada aturan routing tidak valid. Pilihan yang didukung: priority, round_robin, weighted, lowest_latency, lowest_cost, capability"
		case "routing_rules_capabilities_known":
			msg = "field match_capabilities pada aturan routing memuat kapabilitas yang tidak dikenal. Pilihan yang didukung: text, vision, reasoning, tools, embeddings"
		case "routing_rules_attempts_range":
			msg = "field max_attempts pada aturan routing harus berada di antara 1 dan 10"
		case "routing_rules_backoff_range":
			msg = "field backoff_ms pada aturan routing harus berada di antara 0 dan 60000"
		case "routing_rules_failure_threshold":
			msg = "field failure_threshold (ambang kegagalan) pada aturan routing harus berada di antara 1 dan 1000"
		case "routing_rules_open_duration":
			msg = "field open_duration_ms pada aturan routing harus berada di antara 1000 dan 3600000"
		case "routing_rules_half_open_range":
			msg = "field half_open_probes pada aturan routing harus berada di antara 1 dan 100"
		// Ban dan sisa aturan routing (B-1515): tiga keluarga ini
		// tertinggal dari pola pesan-menunjuk-field keluarga lain di
		// atas dan jatuh ke pesan generik tanpa nama field.
		case "bans_subject_kind_valid":
			msg = "field subject_kind pada ban tidak valid. Pilihan yang didukung: ip, ip_range, api_key, user"
		case "bans_subject_not_empty":
			msg = "field subject pada ban wajib diisi (tidak boleh kosong atau hanya spasi)"
		case "bans_reason_not_empty":
			msg = "field reason pada ban wajib diisi (tidak boleh kosong atau hanya spasi)"
		case "routing_rule_providers_weight_positive":
			msg = "field weight pada provider aturan routing harus lebih besar dari 0"
		case "routing_rules_pipeline_strategy_valid":
			msg = "field pipeline pada aturan routing tidak valid: strategy harus salah satu dari priority, round_robin, lowest_latency, lowest_cost, models berisi 1 sampai 8 entri, dan attempts berada di antara 1 dan 20"
		}
		httpx.BadRequest(w, r, "constraint_violation", msg)
	default:
		observability.LoggerFrom(r.Context()).LogAttrs(r.Context(), slog.LevelError,
			"kegagalan database di admin API",
			slog.String("resource", resource),
			slog.String("error", err.Error()),
		)
		httpx.InternalError(w, r)
	}
}

// respond menuliskan respons JSON yang mewajibkan tipe data mengimplementasikan antarmuka dto.
// Penegakan ini dilakukan oleh compiler Go sehingga tidak ada struct repository atau map inline
// yang dapat lolos ke respons publik tanpa melalui kontrak DTO yang telah diaudit.
func (h *Handlers) respond(w http.ResponseWriter, r *http.Request, status int, body dto) error {
	return httpx.JSON(w, status, body)
}
