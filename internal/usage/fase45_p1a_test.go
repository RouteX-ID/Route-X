package usage

import "testing"

// TestRecordMembawaSumberUsage mengunci propagasi Event →
// traffic.Record (Fase 45, P1-a): dua nilai domain sah diteruskan
// sebagai pointer kolom, kosong dan nilai asing menjadi nil (NULL)
// — nilai asing tidak boleh menggagalkan INSERT lewat CHECK
// constraint migrasi 0027, dan tidak boleh pula tercatat sebagai
// klaim sumber.
func TestRecordMembawaSumberUsage(t *testing.T) {
	for _, tc := range []struct {
		nama  string
		masuk string
		mau   string // kosong berarti mau nil (NULL)
	}{
		{"upstream diteruskan", SumberUsageUpstream, SumberUsageUpstream},
		{"lantai diteruskan", SumberUsageLantai, SumberUsageLantai},
		{"kosong menjadi NULL", "", ""},
		{"nilai asing menjadi NULL", "karangan", ""},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			ev := Event{UsageSource: tc.masuk}
			rec := ev.record(0, false)
			switch {
			case tc.mau == "" && rec.UsageSource != nil:
				t.Errorf("UsageSource record = %q, mau nil (NULL)", *rec.UsageSource)
			case tc.mau != "" && (rec.UsageSource == nil || *rec.UsageSource != tc.mau):
				t.Errorf("UsageSource record = %v, mau %q", rec.UsageSource, tc.mau)
			}
		})
	}
}
