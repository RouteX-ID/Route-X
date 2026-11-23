package webhooks

import (
	"strings"
	"testing"
)

// Spek pengunci B-1402 (K37-36): SanitizeErrorMessage membuang query + userinfo + token
// path, tetapi fragmen URL (#...) dibiarkan utuh oleh u.Redacted().
func TestB1402SanitizeFragmenURL(t *testing.T) {
	raw := "dial gagal: https://hooks.example.com/jalur#GANTI_rahasia_fragmen_123"
	out := SanitizeErrorMessage(raw)
	if strings.Contains(out, "GANTI_rahasia_fragmen_123") {
		t.Errorf("fragmen URL bocor dari SanitizeErrorMessage: %q", out)
	}
}

// Kontrol positif: sanitasi mapan tetap bekerja.
func TestB1402SanitizeKontrol(t *testing.T) {
	out := SanitizeErrorMessage("gagal https://user:GANTI_pass@hooks.example.com/x?token=GANTI_q")
	if strings.Contains(out, "GANTI_pass") || strings.Contains(out, "GANTI_q") {
		t.Errorf("kontrol sanitasi rusak: %q", out)
	}
}
