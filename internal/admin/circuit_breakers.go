package admin

import (
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/NexGen-X/Route-X/internal/cache"
	"github.com/NexGen-X/Route-X/internal/gateway"
	"github.com/NexGen-X/Route-X/internal/httpx"
)

// -----------------------------------------------------------------------------
// Circuit Breakers Handlers
// -----------------------------------------------------------------------------

func (h *Handlers) listCircuitBreakers(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	items := make([]CircuitBreakerDTO, 0)
	if h.redis != nil {
		// Pindai kunci di bawah namespace sirkuit breaker resmi routex:cb:*
		pattern := cache.Key(cache.NamespaceCircuitBreaker) + ":*"
		iter := h.redis.Scan(ctx, 0, pattern, 500).Iterator()
		for iter.Next(ctx) {
			k := iter.Val()
			// Segmen kunci: routex:cb:<provider_id>[:<model>]
			parts := strings.Split(k, ":")
			if len(parts) < 3 {
				continue
			}
			providerID, _ := url.PathUnescape(parts[2])
			model := ""
			if len(parts) >= 4 {
				model, _ = url.PathUnescape(parts[3])
			}

			// Ambil status keputusan state sesungguhnya dari Breaker.State().
			// Bila tidak bisa ditentukan, laporkan "unknown" (audit F5):
			// versi lama membiarkan nilai bawaan "closed" sehingga breaker
			// yang sebenarnya terbuka tampil sehat saat Redis bermasalah.
			//
			// Kunci bersegmen lima adalah varian konfigurasi per-aturan
			// (audit3 B-024): state-nya hanya bisa dijawab dari kuncinya
			// sendiri, karena (provider, model) saja menunjuk breaker
			// konfigurasi global — melaporkan state breaker lain di baris
			// ini akan menampilkan breaker terbuka sebagai tertutup.
			stateStr := "unknown"
			if h.breaker != nil {
				var st gateway.State
				var err error
				if len(parts) >= 5 {
					st, err = h.breaker.StateUntukKunci(ctx, k)
				} else {
					st, err = h.breaker.State(ctx, providerID, model)
				}
				if err == nil {
					stateStr = string(st)
				} else {
					h.logger.WarnContext(ctx, "gagal membaca status circuit breaker", "key", k, "error", err)
				}
			}

			// Ambil metrik kegagalan dan jadwal probe dari Redis hash
			hashData, hashErr := h.redis.HGetAll(ctx, k).Result()
			if hashErr != nil {
				h.logger.WarnContext(ctx, "gagal membaca metrik circuit breaker", "key", k, "error", hashErr)
			}
			var failureCount int64
			for fKey, fVal := range hashData {
				if strings.HasPrefix(fKey, "f") {
					if cnt, err := strconv.ParseInt(fVal, 10, 64); err == nil {
						failureCount += cnt
					}
				}
			}
			// Breaker yang TERBUKA tidak lagi mempunyai ember f*: pencatat
			// menghapus hash saat membuka dan menyisakan open_until saja,
			// jadi jumlah di atas selalu 0 tepat pada breaker yang sedang
			// mengisolasi provider (B-110). Pencatat kini juga menulis
			// open_failures pada transisi membuka — angka itulah jumlah
			// kegagalan pemicunya, dan itulah yang dilaporkan di sini.
			if failureCount == 0 {
				if v, ok := hashData["open_failures"]; ok {
					if cnt, err := strconv.ParseInt(v, 10, 64); err == nil {
						failureCount = cnt
					}
				}
			}

			var nextProbeAt string
			if openUntilStr, ok := hashData["open_until"]; ok {
				if openUntilMs, err := strconv.ParseInt(openUntilStr, 10, 64); err == nil && openUntilMs > 0 {
					nextProbeAt = time.UnixMilli(openUntilMs).Format(time.RFC3339)
				}
			}

			items = append(items, CircuitBreakerDTO{
				Key:          k,
				ProviderID:   providerID,
				Model:        model,
				State:        stateStr,
				FailureCount: failureCount,
				NextProbeAt:  nextProbeAt,
			})
		}
		// Iterator yang gagal di tengah = daftar parsial yang menyesatkan;
		// laporkan sebagai error (audit F5).
		if err := iter.Err(); err != nil {
			h.logger.ErrorContext(ctx, "gagal memindai kunci circuit breaker", "error", err)
			httpx.InternalError(w, r)
			return
		}
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[CircuitBreakerDTO]{
		Items: items,
	})
}

type resetBreakerReq struct {
	ProviderID string `json:"provider_id"`
	Model      string `json:"model"`
}

func (h *Handlers) resetCircuitBreaker(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var req resetBreakerReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	if strings.TrimSpace(req.ProviderID) == "" {
		// Putaran #44 (C-K6): kode spesifik per field, bukan
		// invalid_request generik.
		httpx.BadRequest(w, r, "missing_provider_id", "provider_id wajib diisi")
		return
	}

	// Kunci Redis SELALU dirakit di sisi server menggunakan helper cache.CircuitBreakerKey.
	// Klien dilarang menyuplai kunci Redis mentah untuk mencegah penghapusan namespace lain
	// (misal routex:rl:apikey:* untuk menghapus rate limit).
	serverKey := cache.CircuitBreakerKey(req.ProviderID, req.Model)

	// B-658 (pola B-648; terbukti sekeluarga lewat probe Redis
	// nyata): audit hanya lahir bila reset sungguhan menghapus
	// keadaan. Reset ulangan atas breaker yang sudah bersih —
	// atau atas pasangan yang tidak pernah terbuka — adalah
	// no-op: tetap 200 idempoten, tanpa audit semu.
	berubah := false
	if h.breaker != nil {
		var err error
		berubah, err = h.breaker.Reset(ctx, req.ProviderID, req.Model)
		if err != nil {
			httpx.InternalError(w, r)
			return
		}
	} else if h.redis != nil {
		// Error Del diteruskan (audit F5): reset yang gagal tidak boleh
		// dicatat audit sebagai berhasil.
		terhapus, err := h.redis.Del(ctx, serverKey).Result()
		if err != nil {
			h.logger.ErrorContext(ctx, "gagal mereset circuit breaker via redis", "key", serverKey, "error", err)
			httpx.InternalError(w, r)
			return
		}
		berubah = terhapus > 0
	} else {
		// Tidak ada backend breaker sama sekali: jangan pura-pura mereset.
		tidakTersedia(w, r, "breaker_unavailable", "Circuit breaker tidak tersedia pada instalasi ini")
		return
	}

	if berubah {
		h.writeAudit(ctx, r, "reset", "circuit_breaker", serverKey, map[string]any{
			"provider_id": req.ProviderID,
			"model":       req.Model,
		})
	}
	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "reset"})
}
