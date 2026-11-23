package traffic

// Uji pengunci B-1292: filter header DATA-004 (SaringHeader) wajib
// membuang header kredensial yang diakui registri sensitif proyek
// sendiri (internal/observability: x-goog-api-key dan api-key adalah
// nama atribut sensitif). Sebelum perbaikan keduanya lolos utuh ke
// request_payloads — padahal x-goog-api-key adalah header kredensial
// nyata jalur Google. Tes ini mengunci SETIAP nama pada daftar
// sensitif satu per satu, bukan hanya dua nama baru.

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func TestB1292SaringHeaderMembuangHeaderKredensial(t *testing.T) {
	sensitif := []string{
		"Authorization",
		"Proxy-Authorization",
		"Cookie",
		"Set-Cookie",
		"X-Api-Key",
		"X-Goog-Api-Key",
		"Api-Key",
		"X-Session-Token",
		"X-Csrf-Token",
	}
	for _, nama := range sensitif {
		h := http.Header{}
		h.Set(nama, "GANTI_nilai-rahasia-uji")
		h.Set("X-Penanda-Aman", "terlihat")
		out := SaringHeader(h)
		var hasil map[string]string
		if err := json.Unmarshal(out, &hasil); err != nil {
			t.Fatalf("%s: keluaran bukan JSON sah: %v", nama, err)
		}
		for k := range hasil {
			if strings.EqualFold(k, nama) {
				t.Errorf("header sensitif %s LOLOS ke payload tersimpan: %s", nama, out)
			}
		}
		if strings.Contains(string(out), "GANTI_nilai-rahasia-uji") {
			t.Errorf("nilai header sensitif %s ikut tersimpan: %s", nama, out)
		}
		if hasil["X-Penanda-Aman"] != "terlihat" {
			t.Errorf("%s: header aman ikut terbuang: %s", nama, out)
		}
	}
}
