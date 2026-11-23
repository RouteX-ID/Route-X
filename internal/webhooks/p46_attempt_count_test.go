package webhooks

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"sync/atomic"
	"testing"

	"github.com/NexGen-X/Route-X/internal/security"
)

// Putaran Bersih #46 (K-2): attempt_count di riwayat pengiriman harus
// menghitung percobaan yang BERHASIL juga — semantiknya "jumlah percobaan
// yang sudah dilakukan", sama seperti yang RecordFailure/RecordAbandoned
// simpan di jalan gagal. Perilaku lama: RecordSuccess tidak menyentuh
// attempt_count, jadi pengiriman yang berhasil pada percobaan pertama
// tercatat 0 percobaan (dashboard menampilkan "Att: 0") dan yang berhasil
// sesudah satu retry tercatat 1, bukan 2. Kedua asersi di bawah merah di
// pohon lama dan hijau sesudah perbaikan.
func TestP46AttemptCountMenghitungPercobaanBerhasil(t *testing.T) {
	pool, cipher := testPool(t)
	ctx := context.Background()
	r := NewRepo(pool)

	policy := security.SSRFPolicy{AllowHTTP: true, AllowPrivate: true}
	dispPolicy := security.SSRFPolicy{
		AllowHTTP:           true,
		AllowedPrivateAddrs: []netip.Prefix{netip.MustParsePrefix("127.0.0.1/32")},
	}

	buatDanKirim := func(t *testing.T, gagalDulu int32) *Delivery {
		t.Helper()
		var panggilan atomic.Int32
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
			_, _ = io.ReadAll(req.Body)
			if panggilan.Add(1) <= gagalDulu {
				w.WriteHeader(http.StatusInternalServerError)
				return
			}
			w.WriteHeader(http.StatusOK)
		}))
		t.Cleanup(srv.Close)

		testID := testUUID(t)
		wh, err := r.Create(ctx, CreateWebhookParams{
			ID:         testID,
			Name:       "webhook-p46-" + testID[:8],
			URL:        srv.URL,
			Events:     []string{"provider.unhealthy"},
			RawSecret:  "whsec_p46_attemptcount_123456",
			Cipher:     cipher,
			Enabled:    true,
			MaxRetries: 3,
			TimeoutMS:  5000,
			SSRFPolicy: policy,
		})
		if err != nil {
			t.Fatalf("Create webhook: %v", err)
		}
		t.Cleanup(func() {
			_, _ = pool.Exec(ctx, "delete from webhooks where id = $1::uuid", wh.ID)
		})
		if _, err := r.Enqueue(ctx, "provider.unhealthy", map[string]any{"event": "provider.unhealthy"}); err != nil {
			t.Fatalf("Enqueue: %v", err)
		}

		disp := NewDispatcher(r, cipher, srv.Client(), dispPolicy, nil)
		var terakhir *Delivery
		for i := int32(0); i <= gagalDulu; i++ {
			antre, err := r.ClaimDue(ctx, "worker-p46", 10)
			if err != nil {
				t.Fatalf("ClaimDue: %v", err)
			}
			var target *Delivery
			for _, d := range antre {
				if d.WebhookID == wh.ID {
					target = d
					break
				}
			}
			if target == nil {
				t.Fatalf("delivery untuk webhook %s tidak ditemukan di antrean", wh.ID)
			}
			if err := disp.Dispatch(ctx, target); err != nil {
				t.Fatalf("Dispatch percobaan %d: %v", i+1, err)
			}
			terakhir, err = r.GetDelivery(ctx, target.ID)
			if err != nil {
				t.Fatalf("GetDelivery: %v", err)
			}
			if i < gagalDulu {
				if _, err := pool.Exec(ctx, "update webhook_deliveries set next_attempt_at = now() - interval '1 second' where id = $1", target.ID); err != nil {
					t.Fatalf("memajukan next_attempt_at: %v", err)
				}
			}
		}
		return terakhir
	}

	t.Run("berhasil pada percobaan pertama tercatat 1", func(t *testing.T) {
		d := buatDanKirim(t, 0)
		if d.Status != StatusDelivered {
			t.Fatalf("status = %s, mau delivered", d.Status)
		}
		if d.AttemptCount != 1 {
			t.Errorf("attempt_count = %d, mau 1 (percobaan pertama yang berhasil ikut terhitung)", d.AttemptCount)
		}
	})

	t.Run("gagal sekali lalu berhasil tercatat 2", func(t *testing.T) {
		d := buatDanKirim(t, 1)
		if d.Status != StatusDelivered {
			t.Fatalf("status = %s, mau delivered", d.Status)
		}
		if d.AttemptCount != 2 {
			t.Errorf("attempt_count = %d, mau 2 (satu gagal + satu berhasil)", d.AttemptCount)
		}
	})
}
