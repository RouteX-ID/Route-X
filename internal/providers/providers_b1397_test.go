package providers

import "testing"

// Spek pengunci B-1397 (Putaran Bersih #37, K37-31): status 402 (Payment Required) dari upstream.
// Gateway sendiri memakai 402 untuk budget_exceeded, dan Classify
// punya ErrKindQuota khusus untuk "kuota/saldo habis" yang
// failoverable. 402 tanpa kode upstream saat ini jatuh ke
// ErrKindInvalidRequest (tidak failover, tidak retry).
func TestB1397Classify402Kuota(t *testing.T) {
	if got := Classify(402, ""); got != ErrKindQuota {
		t.Errorf("Classify(402, \"\") = %s, mau %s", got, ErrKindQuota)
	}
	if got := Classify(402, "402"); got != ErrKindQuota {
		t.Errorf("Classify(402, \"402\") = %s, mau %s", got, ErrKindQuota)
	}
}

// Kontrol positif: klasifikasi mapan tidak berubah.
func TestB1397ClassifyKontrol(t *testing.T) {
	if got := Classify(400, ""); got != ErrKindInvalidRequest {
		t.Errorf("Classify(400) = %s, mau invalid_request", got)
	}
	if got := Classify(429, ""); got != ErrKindRateLimit {
		t.Errorf("Classify(429) = %s, mau rate_limit", got)
	}
	if got := Classify(401, ""); got != ErrKindAuth {
		t.Errorf("Classify(401) = %s, mau auth", got)
	}
}
