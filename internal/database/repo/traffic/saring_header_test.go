package traffic

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// TestSaringHeaderMembuangKredensial adalah pengunci syarat DATA-004:
// header pembawa kredensial tidak boleh pernah mencapai request_payloads,
// dalam ejaan kanonik maupun tidak.
func TestSaringHeaderMembuangKredensial(t *testing.T) {
	h := http.Header{}
	h.Set("Authorization", "Bearer GANTI_rahasia")
	h.Set("X-Api-Key", "GANTI_kunci")
	h.Set("Cookie", "sesi=GANTI_sesi")
	h.Set("Set-Cookie", "sesi=GANTI_sesi")
	h.Set("Proxy-Authorization", "Basic GANTI_dasar")
	h.Set("X-Session-Token", "GANTI_token")
	h.Set("X-CSRF-Token", "GANTI_csrf")
	h.Set("Content-Type", "application/json")
	h.Add("X-Jejak", "satu")
	h.Add("X-Jejak", "dua")

	mentah := SaringHeader(h)
	var out map[string]string
	if err := json.Unmarshal(mentah, &out); err != nil {
		t.Fatalf("keluaran bukan objek JSON: %v (%s)", err, mentah)
	}
	for _, nama := range []string{
		"Authorization", "Proxy-Authorization", "Cookie", "Set-Cookie",
		"X-Api-Key", "X-Session-Token", "X-Csrf-Token",
	} {
		if _, ada := out[nama]; ada {
			t.Errorf("header sensitif %q lolos saringan: %s", nama, mentah)
		}
	}
	if strings.Contains(string(mentah), "GANTI_") {
		t.Errorf("nilai kredensial bocor ke keluaran: %s", mentah)
	}
	if out["Content-Type"] != "application/json" {
		t.Errorf("Content-Type = %q, mau application/json", out["Content-Type"])
	}
	if out["X-Jejak"] != "satu, dua" {
		t.Errorf("X-Jejak = %q, mau nilai tergabung %q", out["X-Jejak"], "satu, dua")
	}
	if len(out) != 2 {
		t.Errorf("jumlah header tersimpan = %d, mau 2: %s", len(out), mentah)
	}
}

// TestSaringHeaderKosongMenghasilkanObjekKosong menjaga keluaran selalu
// objek JSON yang sah walau tidak ada header sama sekali.
func TestSaringHeaderKosongMenghasilkanObjekKosong(t *testing.T) {
	if got := string(SaringHeader(http.Header{})); got != "{}" {
		t.Errorf("SaringHeader kosong = %s, mau {}", got)
	}
	if got := string(SaringHeader(nil)); got != "{}" {
		t.Errorf("SaringHeader nil = %s, mau {}", got)
	}
}
