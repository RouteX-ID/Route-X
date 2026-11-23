package apikey

import (
	"context"
	"net/netip"
	"time"

	"github.com/NexGen-X/Route-X/internal/cache"
)

// --- Peristiwa ratelimit.exceeded (B-1565) -----------------------------------
//
// Peristiwa ini adalah alarm bagi pelanggan webhook: "satu tuple batas
// sedang menolak". Produsernya ada di dua paket: middleware Limit() di
// paket ini (penolakan per key/pengguna/IP/global) dan gateway.Guard
// (cakupan model, gerbang token, batas provider). Keduanya menerbitkan
// lewat KlaimPeristiwaBatas di sini, supaya semantik dedupnya SATU:
//
//   - Peristiwa pertama untuk satu tuple (cakupan, pengenal, jenis batas)
//     dalam satu jendela dedup terbit SEGERA.
//   - Penolakan berikutnya dalam jendela yang sama DITEKAN; jumlahnya
//     dihitung dan dilaporkan sebagai suppressed_count pada peristiwa
//     berikutnya untuk tuple itu.
//
// Tanpa dedup ini, satu klien yang lepas kendali mengubah badai 429
// menjadi badai webhook: setiap penolakan adalah satu baris antrean,
// satu percobaan kirim HTTP, dan satu notifikasi ke pelanggan — persis
// banjir yang hendak dilaporkan peristiwa itu sendiri.
//
// Jendela dedup mengikuti jenis batasnya, dengan lantai 60 detik:
// rps/rpm/tpm memakai bucket menit (batas sub-menit tidak boleh
// menghasilkan lebih dari satu peristiwa per menit), daily memakai
// bucket hari, monthly memakai bucket bulan. Embernya nomor jendela
// yang sama dengan yang dipakai penghitung kuota, dan keadaannya hidup
// di Redis — dedup berlaku lintas instance, sama seperti limiternya.

// RateLimitEventSink adalah antrean peristiwa untuk penolakan batas laju.
// Bentuknya sama persis dengan webhooks.EnqueueSink dan
// billing.WebhookEnqueuer; didefinisikan lokal supaya paket ini tidak
// perlu mengimpor paket webhook (preseden RejectionSink di paket ini
// dan WebhookEnqueuer di internal/billing).
type RateLimitEventSink interface {
	Enqueue(ctx context.Context, event string, payload any) (int, error)
}

// WithRateLimitEventSink memasang antrean peristiwa ratelimit.exceeded
// untuk penolakan yang diputuskan middleware Limit().
//
// Tanpa opsi ini middleware tetap menolak persis sama — hanya tidak
// menerbitkan peristiwa (keadaan test dan pemasangan parsial).
func WithRateLimitEventSink(s RateLimitEventSink) LimiterOption {
	return func(lim *Limiter) { lim.eventSink = s }
}

// jendelaDedupPeristiwa memetakan jenis batas ke bucket dedupnya:
// nomor bucket, akhir bucket, dan rentang satu bucket (untuk umur
// penghitung tertahan). Jenis yang tidak dikenal jatuh ke bucket menit
// — jendela terpendek yang diizinkan lantai dedup.
func jendelaDedupPeristiwa(limit string, now time.Time) (bucket string, resetAt time.Time, rentang time.Duration) {
	switch limit {
	case LimitDaily, LimitDailyTokens:
		bucket, resetAt = dayWindow(now)
		return bucket, resetAt, 24 * time.Hour
	case LimitMonthly, LimitMonthlyTokens:
		bucket, resetAt = monthWindow(now)
		return bucket, resetAt, 31 * 24 * time.Hour
	default:
		bucket, resetAt = minuteWindow(now)
		return bucket, resetAt, time.Minute
	}
}

// skripKlaimPeristiwa adalah klaim dedup atomik satu penolakan.
//
// KEYS[1] penghitung penolakan tuple ini, KEYS[2] nilai penghitung saat
// klaim terakhir, KEYS[3] kunci klaim bucket ini. ARGV[1] umur
// penghitung/penanda (ms), ARGV[2] umur klaim (ms, sisa bucket).
//
// Kembali {1, tertahan} bila panggilan ini yang menerbitkan, atau
// {0, 0} bila ditekan. tertahan adalah penolakan sejak klaim terakhir
// yang tidak diterbitkan, tidak termasuk yang sedang diterbitkan ini.
var skripKlaimPeristiwa = cache.NewScript(`
local n = redis.call('INCR', KEYS[1])
redis.call('PEXPIRE', KEYS[1], ARGV[1])
local ok = redis.call('SET', KEYS[3], '1', 'NX', 'PX', ARGV[2])
if not ok then
  return {0, 0}
end
local terakhir = tonumber(redis.call('GET', KEYS[2]) or '0')
redis.call('SET', KEYS[2], tostring(n), 'PX', ARGV[1])
local tertahan = n - 1 - terakhir
if tertahan < 0 then
  tertahan = 0
end
return {1, tertahan}
`)

// KlaimPeristiwaBatas mencatat satu penolakan untuk tuple (scope, id,
// limit) dan memutuskan apakah penolakan ini yang menerbitkan peristiwa
// ratelimit.exceeded-nya.
//
// terbit false berarti penolakan ini ditekan dedup. tertahan hanya
// bermakna bila terbit true: jumlah penolakan tuple yang sama sejak
// penerbitan terakhir yang tidak sempat diterbitkan satu per satu.
//
// Kegagalan Redis menjawab (false, 0) — tidak menerbitkan. Itu arah
// yang aman: penolakan kuota yang nyata hampir selalu berarti limiter
// baru saja berhasil bicara dengan Redis, jadi klaim yang gagal adalah
// keadaan infrastruktur yang sedang terganggu, dan menerbitkan tanpa
// dedup di tengah gangguan itu adalah persis banjir yang dicegah
// mekanisme ini. Penolakannya sendiri tidak berubah.
func (l *Limiter) KlaimPeristiwaBatas(ctx context.Context, scope, id, limit string) (terbit bool, tertahan int64) {
	if l == nil || l.redis == nil || scope == "" || id == "" || limit == "" {
		return false, 0
	}
	ctx, cancel := context.WithTimeout(ctx, batasPerintahLimiter)
	defer cancel()

	now := l.now()
	bucket, resetAt, rentang := jendelaDedupPeristiwa(limit, now)
	ttlKlaim := resetAt.Sub(now).Milliseconds()
	if ttlKlaim < 1 {
		ttlKlaim = 1
	}
	// Penghitung hidup sampai akhir bucket berikutnya: cukup lama untuk
	// melaporkan penolakan tertahan pada peristiwa bucket berikutnya,
	// cukup pendek untuk hilang sendiri sesudah badainya berhenti.
	ttlHitung := ttlKlaim + rentang.Milliseconds()

	res, err := l.redis.RunScript(ctx, skripKlaimPeristiwa,
		[]string{
			cache.RateLimitEventKey(scope, id, limit+"-tertahan"),
			cache.RateLimitEventKey(scope, id, limit+"-terakhir"),
			cache.RateLimitEventKey(scope, id, limit+"-"+bucket),
		},
		ttlHitung, ttlKlaim)
	if err != nil {
		l.log(ctx).DebugContext(ctx, "klaim dedup peristiwa batas laju gagal; peristiwa tidak diterbitkan",
			"scope", scope, "limit", limit, "error", err)
		return false, 0
	}
	values, ok := res.([]any)
	if !ok || len(values) != 2 {
		l.log(ctx).DebugContext(ctx, "bentuk kembalian skrip klaim peristiwa tidak dikenali; peristiwa tidak diterbitkan",
			"scope", scope, "limit", limit)
		return false, 0
	}
	terbitInt, ok1 := values[0].(int64)
	tertahanInt, ok2 := values[1].(int64)
	if !ok1 || !ok2 {
		l.log(ctx).DebugContext(ctx, "bentuk kembalian skrip klaim peristiwa tidak dikenali; peristiwa tidak diterbitkan",
			"scope", scope, "limit", limit)
		return false, 0
	}
	return terbitInt == 1, tertahanInt
}

// terbitkanPenolakanBatas menerbitkan peristiwa ratelimit.exceeded untuk
// satu penolakan middleware, sesudah melewati klaim dedup.
//
// Penolakan Degraded (fail-closed saat Redis mati) SENGAJA tidak
// diterbitkan: cakupannya "infrastruktur", bukan kuota yang terlampaui,
// dan melaporkannya sebagai ratelimit.exceeded akan memberi tahu
// pelanggan bahwa kuotanya habis padahal yang mati adalah Redis kami.
// Keadaan itu sudah terlihat dari metrik fail-open dan log galatnya.
func (l *Limiter) terbitkanPenolakanBatas(ctx context.Context, p *Principal, ip netip.Addr, d Decision) {
	if l.eventSink == nil || d.Degraded {
		return
	}
	var id string
	payload := map[string]any{
		"scope":              d.Scope,
		"limit":              d.Limit,
		"limit_value":        d.LimitValue,
		"retry_after_second": int64(d.RetryAfter / time.Second),
	}
	switch d.Scope {
	case ScopeAPIKey:
		id = p.ID()
		payload["api_key"] = p.Masked()
	case ScopeUser:
		id = p.OwnerUserID()
		payload["user_id"] = id
	case ScopeIP:
		if ip.IsValid() {
			id = ip.String()
		}
		payload["ip"] = id
	case ScopeGlobal:
		id = GlobalID
	default:
		// Cakupan tanpa pengenal yang dikenal di sini tidak bisa
		// membentuk tuple dedup yang jujur; jangan terbitkan.
		return
	}
	if id == "" {
		return
	}
	terbit, tertahan := l.KlaimPeristiwaBatas(ctx, d.Scope, id, d.Limit)
	if !terbit {
		return
	}
	if tertahan > 0 {
		payload["suppressed_count"] = tertahan
	}
	payload["event"] = "ratelimit.exceeded"
	payload["timestamp"] = time.Now().UTC().Format(time.RFC3339)
	if _, err := l.eventSink.Enqueue(ctx, "ratelimit.exceeded", payload); err != nil {
		l.log(ctx).WarnContext(ctx, "gagal memasukkan peristiwa ratelimit.exceeded ke antrean webhook",
			"scope", d.Scope, "limit", d.Limit, "error", err)
	}
}
