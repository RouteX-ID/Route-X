// Package gateway memuat perkakas jalur request. Berkas ini memuat kunci
// (akun, model) dari petunjuk reset terstruktur (P1-d, Fase 45): penyimpanan
// Redis-nya, berpola Breaker di breaker.go.
package gateway

import (
	"context"
	"log/slog"
	"time"

	"github.com/NexGen-X/Route-X/internal/cache"
)

// Segmen namespace kunci kuota, mengikuti konvensi cache.Key: seluruh
// kunci aplikasi berbentuk routex:<segmen>:<bagian...>. Segmennya
// berbeda dari milik pemutus arus ("cb") karena keduanya subsistem
// yang berbeda keadaan — kunci kuota yang terbaca sebagai state
// breaker (atau sebaliknya) akan mengarang pemadaman yang tidak ada.
const segmenKunciKuota = "kuota"

// kunciKuotaRedis menyusun kunci Redis satu pasangan (provider, model)
// untuk kunci kuota. Modelnya nama model KANONIK, sama seperti kunci
// pemutus arus (cache.CircuitBreakerKey): satu model kanonik yang
// dipetakan berbeda di tiap provider tetap satu kunci per provider.
func kunciKuotaRedis(providerID, model string) string {
	return cache.Key(segmenKunciKuota, providerID, model)
}

// pasangKunciScript memasang kunci kuota, hanya memperpanjang.
//
// KEYS[1] kunci kuota. ARGV[1] masa kunci baru (ms).
// Kembalian: 1 bila kunci (baru) terpasang/diperpanjang, 0 bila sisa
// yang berlaku lebih panjang.
//
// Dua permintaan paralel ke akun yang sama bisa membawa petunjuk
// reset yang berbeda; yang lebih pendek tidak boleh membuka kunci
// lebih awal dari janji yang lebih panjang, jadi yang berlaku adalah
// sisa TERLAMA. Membaca sisa lalu menulis dipisah akan berlomba —
// dua penulis bisa sama-sama membaca sisa pendek lalu yang menulis
// terakhir menimpa dengan nilainya — jadi perbandingannya satu skrip,
// pola yang sama dengan skrip-skrip breaker.
var pasangKunciScript = cache.NewScript(`
local sisa = redis.call('PTTL', KEYS[1])
local baru = tonumber(ARGV[1])
if sisa < baru then
	redis.call('SET', KEYS[1], '1', 'PX', baru)
	return 1
end
return 0
`)

// KunciKuotaRedis adalah penyimpanan kunci (akun, model) P1-d di
// Redis: satu kunci per pasangan, masa berlakunya persis durasi
// petunjuk reset upstream (PX eksplisit — kunci berhenti menghalangi
// karena kedaluwarsa, bukan karena ada yang membersihkannya).
//
// Kesederhanaan bentuknya disengaja dan berbeda dari Breaker: breaker
// menghitung sampel dan menurunkan state, sehingga ia butuh hash +
// skrip besar; kunci kuota hanya menyimpan SATU tenggat, dan tenggat
// itu adalah TTL kuncinya sendiri. Tidak ada state turunan, tidak ada
// memo keputusan di memori — pembacaannya satu PTTL per kandidat per
// permintaan, dan keputusan yang salah baca di sini paling jauh
// berarti satu kandidat terlewati atau terlewat satu putaran.
//
// Penerima nil dan Redis nil sah dan berarti tanpa penguncian, sama
// seperti Breaker: seluruh pasangan terbaca tidak terkunci dan
// pemasangan tidak melakukan apa pun. Error Redis dikembalikan ke
// pemanggil (executor) yang memperlakukannya gagal-terbuka.
type KunciKuotaRedis struct {
	redis  *cache.Redis
	logger *slog.Logger
}

// KunciKuota wajib dipenuhi implementasi Redis ini.
var _ KunciKuota = (*KunciKuotaRedis)(nil)

// NewKunciKuotaRedis membuat penyimpanan kunci kuota di atas Redis.
// rdb nil menghasilkan penyimpanan yang selalu meloloskan.
func NewKunciKuotaRedis(rdb *cache.Redis, logger *slog.Logger) *KunciKuotaRedis {
	if logger == nil {
		logger = slog.Default()
	}
	return &KunciKuotaRedis{redis: rdb, logger: logger}
}

// Terkunci melaporkan apakah (providerID, model) sedang terkunci
// beserta sisa masa kuncinya, dari TTL kunci itu sendiri.
func (k *KunciKuotaRedis) Terkunci(ctx context.Context, providerID, model string) (bool, time.Duration, error) {
	if k == nil || k.redis == nil {
		return false, 0, nil
	}
	sisa, err := k.redis.Client().PTTL(ctx, kunciKuotaRedis(providerID, model)).Result()
	if err != nil {
		return false, 0, err
	}
	// PTTL negatif berarti kunci tidak ada (-2) atau tanpa kedaluwarsa
	// (-1; tidak pernah ditulis jalur ini — kunci selalu ber-PX).
	// Keduanya terbaca tidak terkunci.
	if sisa <= 0 {
		return false, 0, nil
	}
	return true, sisa, nil
}

// Pasang mengunci (providerID, model) selama durasi petunjuk.
// Durasi <= 0 adalah no-op: petunjuk yang tidak positif bukan
// petunjuk, dan executor memang hanya memanggil ini untuk
// RetryAfter > 0.
func (k *KunciKuotaRedis) Pasang(ctx context.Context, providerID, model string, durasi time.Duration) error {
	if k == nil || k.redis == nil || durasi <= 0 {
		return nil
	}
	_, err := k.redis.RunScript(ctx, pasangKunciScript,
		[]string{kunciKuotaRedis(providerID, model)}, durasi.Milliseconds())
	return err
}
