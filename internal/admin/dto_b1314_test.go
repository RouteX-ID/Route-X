package admin

// Spek pengunci B-1314 (Putaran Bersih Logika #34, K34-07).
//
// toTrafficStatsDTO membuang nilai bool kedua dari Totals.Availability()
// — penanda "ada data". Akibatnya availability jendela kosong terbit
// sebagai 0, persis sama dengan jendela 1.000 permintaan yang semuanya
// gagal, padahal komentar di stats.go sendiri menyatakan kedua keadaan
// itu menuntut tindakan operator yang sangat berbeda. Availability kini
// nullable: nil (JSON null) bila jendela tidak memuat permintaan apa
// pun, nilai persen bila ada data.

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
)

func TestB1314AvailabilityJendelaKosongNull(t *testing.T) {
	kosong := toTrafficStatsDTO(&traffic.Stats{})
	if kosong.Availability != nil {
		t.Fatalf("availability jendela kosong = %v, mau nil (null)", *kosong.Availability)
	}
	mentah, err := json.Marshal(kosong)
	if err != nil {
		t.Fatalf("marshal DTO: %v", err)
	}
	if !strings.Contains(string(mentah), `"availability":null`) {
		t.Fatalf("JSON availability bukan null untuk jendela kosong: %s", mentah)
	}

	gagalTotal := toTrafficStatsDTO(&traffic.Stats{Totals: traffic.Totals{
		Requests: 1000, Success: 0, Errors: 1000,
	}})
	if gagalTotal.Availability == nil {
		t.Fatal("availability jendela gagal total = nil, mau 0 (ada data, semuanya gagal)")
	}
	if *gagalTotal.Availability != 0 {
		t.Fatalf("availability gagal total = %v, mau 0", *gagalTotal.Availability)
	}

	sempurna := toTrafficStatsDTO(&traffic.Stats{Totals: traffic.Totals{
		Requests: 1000, Success: 1000,
	}})
	if sempurna.Availability == nil || *sempurna.Availability != 100 {
		t.Fatalf("availability jendela sempurna = %v, mau 100", sempurna.Availability)
	}

	setengah := toTrafficStatsDTO(&traffic.Stats{Totals: traffic.Totals{
		Requests: 4, Success: 3, Errors: 1,
	}})
	if setengah.Availability == nil || *setengah.Availability != 75 {
		t.Fatalf("availability 3/4 = %v, mau 75", setengah.Availability)
	}
}

// Jaga: Stats nil menghasilkan DTO kosong dengan availability null,
// bukan panik dan bukan 0.
func TestB1314StatsNilAvailabilityNull(t *testing.T) {
	dto := toTrafficStatsDTO(nil)
	if dto.Availability != nil {
		t.Fatalf("availability Stats nil = %v, mau nil", *dto.Availability)
	}
}
