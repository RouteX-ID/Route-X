package traffic

import (
	"errors"
	"math"
	"strings"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

// ST01 (B-1964): total biaya agregat yang melewati rentang int64 satuan
// 10^-8 USD wajib gagal dengan galat rentang khusus — bukan galat cast
// bigint PostgreSQL, dan tidak pernah dipangkas diam-diam. Tepat pada
// maksimum dan satu unit di bawahnya wajib tetap terbaca persis.
func TestIntegrationST01RentangAgregatUSD(t *testing.T) {
	// 922 baris pada maksimum numeric(16,8) per baris, ditambah satu baris
	// sisa, menjumlah tepat ke math.MaxInt64 satuan.
	const barisPenuh = 922
	sisaTepat := "33720368.54776729" // MaxInt64 satuan dikurangi 922 baris penuh

	for _, tc := range []struct {
		nama    string
		sisa    string
		mauUnit int64
		galat   bool
	}{
		{"satu unit di bawah maksimum", "33720368.54776728", math.MaxInt64 - 1, false},
		{"tepat maksimum int64", sisaTepat, math.MaxInt64, false},
		{"satu unit di atas maksimum", "33720368.54776730", 0, true},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			ctx, pool, r := testEnv(t)
			jam := jamUji(t)
			_, err := pool.Exec(ctx, `
				insert into requests (
					request_id, method, endpoint, requested_model,
					status_code, input_tokens, output_tokens, total_tokens,
					cost_usd, latency_ms, created_at)
				select 'st01-' || g, 'POST', '/v1/chat/completions', 'gpt-5',
					200, 1, 1, 2, 99999999.99999999, 10, $1
				from generate_series(1, $2) g`, jam.Add(time.Minute), barisPenuh)
			if err != nil {
				t.Fatalf("menyisipkan baris penuh: %v", err)
			}
			_, err = pool.Exec(ctx, `
				insert into requests (
					request_id, method, endpoint, requested_model,
					status_code, input_tokens, output_tokens, total_tokens,
					cost_usd, latency_ms, created_at)
				values ('st01-sisa', 'POST', '/v1/chat/completions', 'gpt-5',
					200, 1, 1, 2, $1::numeric, 10, $2)`, tc.sisa, jam.Add(2*time.Minute))
			if err != nil {
				t.Fatalf("menyisipkan baris sisa: %v", err)
			}

			q := Query{From: jam, To: jam.Add(time.Hour), Source: SourceRequests}
			s, err := r.Summary(ctx, q)
			if tc.galat {
				if err == nil {
					t.Fatalf("Summary menerima total di atas maksimum int64: %s", s.CostUSD)
				}
				if !errors.Is(err, ErrBiayaDiLuarRentang) {
					t.Errorf("galat Summary = %v, mau ErrBiayaDiLuarRentang", err)
				}
				if strings.Contains(err.Error(), "bigint") {
					t.Errorf("galat Summary masih galat cast bigint mentah: %v", err)
				}
				// Seri wajib konsisten dengan ringkasan.
				if _, err := r.Series(ctx, q); !errors.Is(err, ErrBiayaDiLuarRentang) {
					t.Errorf("galat Series = %v, mau ErrBiayaDiLuarRentang", err)
				}
				return
			}
			if err != nil {
				t.Fatalf("Summary: %v", err)
			}
			if s.CostUSD != upstream.USD(tc.mauUnit) {
				t.Errorf("biaya = %d satuan, mau %d", s.CostUSD.Units(), tc.mauUnit)
			}
			titik, err := r.Series(ctx, q)
			if err != nil {
				t.Fatalf("Series: %v", err)
			}
			if len(titik) != 1 || titik[0].CostUSD != s.CostUSD {
				t.Errorf("seri tidak konsisten dengan ringkasan: %+v vs %s", titik, s.CostUSD)
			}
		})
	}

	// Sumber rollup numeric(20,8) memuat total yang sama dari dua baris.
	t.Run("rollup di atas maksimum", func(t *testing.T) {
		ctx, pool, r := testEnv(t)
		jam := jamUji(t)
		_, err := pool.Exec(ctx, `
			insert into usage_hourly (bucket, provider_id, provider_name, request_count, cost_usd)
			values ($1, '11111111-1111-1111-1111-111111111111', 'a', 1, 46116860184.27387904),
			       ($1, '22222222-2222-2222-2222-222222222222', 'b', 1, 46116860184.27387904)`, jam)
		if err != nil {
			t.Fatalf("menyisipkan usage_hourly: %v", err)
		}
		q := Query{From: jam, To: jam.Add(time.Hour), Source: SourceHourly}
		if _, err := r.Summary(ctx, q); !errors.Is(err, ErrBiayaDiLuarRentang) {
			t.Errorf("galat Summary rollup = %v, mau ErrBiayaDiLuarRentang", err)
		}
	})
}
