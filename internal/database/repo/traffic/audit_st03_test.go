package traffic

import (
	"testing"
	"time"
)

// ST03 (B-1966): sumber harian dengan granularitas otomatis wajib memilih
// hari pada jendela berapa pun pendeknya — jendela dibulatkan ke satu
// hari, dan 24 jam tidak melebihi batas otomatis 48 jam sehingga versi
// lama memilih jam lalu menolaknya sendiri. Granularitas jam eksplisit
// pada sumber harian tetap ditolak.
func TestST03GranularitasOtomatisSumberHarian(t *testing.T) {
	awal := time.Date(2026, 9, 3, 10, 0, 0, 0, time.UTC)
	for _, jam := range []int{1, 24, 48, 49} {
		p, err := rencanakan("uji", Query{
			From: awal, To: awal.Add(time.Duration(jam) * time.Hour),
			Source: SourceDaily, Granularity: GranularityAuto,
		})
		if err != nil {
			t.Errorf("jendela %d jam: rencanakan gagal: %v", jam, err)
			continue
		}
		if p.gran != GranularityDay {
			t.Errorf("jendela %d jam: granularitas = %q, mau %q", jam, p.gran, GranularityDay)
		}
		if p.from != time.Date(2026, 9, 3, 0, 0, 0, 0, time.UTC) {
			t.Errorf("jendela %d jam: batas efektif from = %s, mau awal hari", jam, p.from)
		}
	}
	if _, err := rencanakan("uji", Query{
		From: awal, To: awal.Add(time.Hour),
		Source: SourceDaily, Granularity: GranularityHour,
	}); err == nil {
		t.Error("granularitas jam eksplisit pada sumber harian diterima")
	}
}

func TestIntegrationST03SummaryHarianPendekOtomatis(t *testing.T) {
	ctx, _, r := testEnv(t)
	jam := jamUji(t)
	s, err := r.Summary(ctx, Query{
		From: jam, To: jam.Add(time.Hour),
		Source: SourceDaily, Granularity: GranularityAuto,
	})
	if err != nil {
		t.Fatalf("Summary harian 1 jam otomatis: %v", err)
	}
	if s.Source != SourceDaily {
		t.Errorf("Source = %q, mau %q", s.Source, SourceDaily)
	}
}
