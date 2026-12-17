package upstream

import (
	"errors"
	"math"
	"testing"
)

// ST05 (B-1968): format dan pembacaan USD wajib simetris di seluruh
// rentang int64, termasuk minimum: Decimal(MinInt64) =
// "-92233720368.54775808" wajib terbaca kembali persis, dan satu unit di
// luar kedua batas wajib ditolak.
func TestST05ParseUSDSimterisDiBatasInt64(t *testing.T) {
	for _, units := range []int64{math.MinInt64, math.MinInt64 + 1, -1, 0, 1, math.MaxInt64 - 1, math.MaxInt64} {
		teks := USD(units).Decimal()
		got, err := ParseUSD(teks)
		if err != nil {
			t.Errorf("ParseUSD(%q) gagal: %v", teks, err)
			continue
		}
		if got.Units() != units {
			t.Errorf("ParseUSD(%q) = %d satuan, mau %d", teks, got.Units(), units)
		}
	}
	for _, teks := range []string{"-92233720368.54775809", "92233720368.54775808"} {
		if _, err := ParseUSD(teks); !errors.Is(err, ErrInvalidAmount) {
			t.Errorf("ParseUSD(%q) = %v, mau ErrInvalidAmount (satu unit di luar batas)", teks, err)
		}
	}
}
