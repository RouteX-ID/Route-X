package admin

// Spek pengunci B-1315 (temuan Unit 6 Batch 34, diputuskan induk
// untuk diperbaiki simetris sebagai Unit 7).
//
// ErrorRate di toTrafficStatsDTO membuang penanda ada-data dari
// Totals.ErrorRate() — akar yang sama persis dengan B-1314 di field
// Availability: error_rate jendela kosong terbit sebagai 0, tak
// terbedakan dari jendela sempurna (semua permintaan berhasil).
// ErrorRate kini nullable: nil (JSON null) bila jendela tidak memuat
// permintaan apa pun, nilai persen bila ada data. Konsumen web
// (PerformanceMetricsRibbon, halaman Observability) sudah membaca
// field ini lewat ?? dan penjaga nol-permintaan B-617/B-284, jadi
// null tidak mengubah tampilan; tipe TS-nya diselaraskan menjadi
// number | null agar kontraknya jujur.

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
)

func TestB1315ErrorRateJendelaKosongNull(t *testing.T) {
	kosong := toTrafficStatsDTO(&traffic.Stats{})
	if kosong.ErrorRate != nil {
		t.Fatalf("error_rate jendela kosong = %v, mau nil (null)", *kosong.ErrorRate)
	}
	mentah, err := json.Marshal(kosong)
	if err != nil {
		t.Fatalf("marshal DTO: %v", err)
	}
	if !strings.Contains(string(mentah), `"error_rate":null`) {
		t.Fatalf("JSON error_rate bukan null untuk jendela kosong: %s", mentah)
	}

	sempurna := toTrafficStatsDTO(&traffic.Stats{Totals: traffic.Totals{
		Requests: 1000, Success: 1000, Errors: 0,
	}})
	if sempurna.ErrorRate == nil || *sempurna.ErrorRate != 0 {
		t.Fatalf("error_rate jendela sempurna = %v, mau 0 (ada data, nol galat)", sempurna.ErrorRate)
	}

	gagalTotal := toTrafficStatsDTO(&traffic.Stats{Totals: traffic.Totals{
		Requests: 1000, Success: 0, Errors: 1000,
	}})
	if gagalTotal.ErrorRate == nil || *gagalTotal.ErrorRate != 100 {
		t.Fatalf("error_rate gagal total = %v, mau 100", gagalTotal.ErrorRate)
	}

	seperempat := toTrafficStatsDTO(&traffic.Stats{Totals: traffic.Totals{
		Requests: 4, Success: 3, Errors: 1,
	}})
	if seperempat.ErrorRate == nil || *seperempat.ErrorRate != 25 {
		t.Fatalf("error_rate 1/4 = %v, mau 25", seperempat.ErrorRate)
	}
}

func TestB1315StatsNilErrorRateNull(t *testing.T) {
	dto := toTrafficStatsDTO(nil)
	if dto.ErrorRate != nil {
		t.Fatalf("error_rate Stats nil = %v, mau nil", *dto.ErrorRate)
	}
}
