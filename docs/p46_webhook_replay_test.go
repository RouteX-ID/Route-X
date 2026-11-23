package docs_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Putaran Bersih #46 (K-3): bagian "Webhook signatures" di README dulu hanya
// menyuruh penerima menghitung ulang HMAC. HMAC yang sah tidak pernah
// kedaluwarsa, jadi penerima yang mengikuti dokumen persis tetap bisa
// di-replay selamanya dengan tangkapan lama (terbukti live di putaran ini:
// tuple tertangkap tetap lolos verifikasi; menggeser timestamp membuatnya
// gagal — pengikatnya ada, tetapi dokumen tidak pernah menyuruh memeriksanya).
// Test ini mengunci panduan anti-replay itu tetap ada di bagian yang sama:
// jendela kesegaran X-RouteX-Timestamp + dedup X-RouteX-Delivery.
func TestP46ReadmePanduanAntiReplayWebhook(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "README.md"))
	if err != nil {
		t.Fatalf("membaca README: %v", err)
	}
	readme := string(raw)

	awal := strings.Index(readme, "### Webhook signatures")
	if awal < 0 {
		t.Fatal("bagian '### Webhook signatures' tidak ditemukan di README")
	}
	bagian := readme[awal:]
	if akhir := strings.Index(bagian[len("### Webhook signatures"):], "\n### "); akhir >= 0 {
		bagian = bagian[:len("### Webhook signatures")+akhir]
	}

	for _, wajib := range []string{
		"X-RouteX-Timestamp", // jendela kesegaran dihitung dari header ini
		"X-RouteX-Delivery",  // dedup/idempotensi memakai ID pengiriman
		"replay",             // ancaman yang dilawan harus disebut namanya
		"five minutes",       // toleransi konkret harus dinyatakan
	} {
		if !strings.Contains(bagian, wajib) {
			t.Errorf("bagian Webhook signatures kehilangan panduan anti-replay: tidak memuat %q", wajib)
		}
	}
}
