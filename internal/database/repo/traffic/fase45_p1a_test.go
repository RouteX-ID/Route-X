package traffic

import (
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

// TestP1ASumberUsageRoundTrip adalah pengunci Fase 45 P1-a di
// lapisan repo: penanda usage_source harus bertahan lewat
// Insert → List/Get persis seperti tertulis, dan baris tanpa
// penanda harus kembali sebagai NULL (pointer nil), bukan string
// kosong atau klaim 'upstream' karangan.
func TestP1ASumberUsageRoundTrip(t *testing.T) {
	ctx, _, r := testEnv(t)

	lantai := "lantai"
	dariLantai := sampleRecord()
	dariLantai.RequestID = "req-p1a-lantai"
	dariLantai.UsageSource = &lantai
	if _, _, err := r.Insert(ctx, dariLantai); err != nil {
		t.Fatalf("Insert baris lantai: %v", err)
	}

	upstream := "upstream"
	dariUpstream := sampleRecord()
	dariUpstream.RequestID = "req-p1a-upstream"
	dariUpstream.UsageSource = &upstream
	idUpstream, _, err := r.Insert(ctx, dariUpstream)
	if err != nil {
		t.Fatalf("Insert baris upstream: %v", err)
	}
	_ = idUpstream

	tanpa := sampleRecord()
	tanpa.RequestID = "req-p1a-tanpa"
	tanpa.UsageSource = nil
	idTanpa, _, err := r.Insert(ctx, tanpa)
	if err != nil {
		t.Fatalf("Insert baris tanpa penanda: %v", err)
	}

	hasil, err := r.List(ctx, Filter{}, repo.Page{Limit: 50})
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	sumber := map[string]*string{}
	for _, row := range hasil.Rows {
		sumber[row.RequestID] = row.UsageSource
	}
	if v := sumber["req-p1a-lantai"]; v == nil || *v != "lantai" {
		t.Errorf("List req-p1a-lantai: usage_source = %v, mau 'lantai'", v)
	}
	if v := sumber["req-p1a-upstream"]; v == nil || *v != "upstream" {
		t.Errorf("List req-p1a-upstream: usage_source = %v, mau 'upstream'", v)
	}
	if v, ada := sumber["req-p1a-tanpa"]; !ada || v != nil {
		t.Errorf("List req-p1a-tanpa: usage_source = %v (ada=%v), mau NULL", v, ada)
	}

	det, err := r.Get(ctx, idTanpa, time.Time{})
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if det.UsageSource != nil {
		t.Errorf("Detail req-p1a-tanpa: usage_source = %q, mau NULL", *det.UsageSource)
	}
}
