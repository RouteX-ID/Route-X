package admin

import (
	"strings"
	"testing"
)

// TestPesanGalatDiscovery membuktikan helper B-1246 secara unit:
// ekstraksi error.message, penyaringan kredensial mengikuti pola
// saringKredensial (B-268), dan perilaku pada body yang tidak
// memuat pesan yang bisa dipertanggungjawabkan.
func TestPesanGalatDiscovery(t *testing.T) {
	kredensial := "ya29." + strings.Join([]string{"uji", "b1246", "unit"}, "-")

	kasus := []struct {
		nama       string
		body       string
		kredensial string
		ingin      string
	}{
		{
			nama:       "message polos terekstrak",
			body:       `{"error":{"message":"parameter tidak sah","status":"INVALID_ARGUMENT"}}`,
			kredensial: kredensial,
			ingin:      "parameter tidak sah",
		},
		{
			nama:       "token mentah di dalam message tersaring",
			body:       `{"error":{"message":"token ` + kredensial + ` ditolak"}}`,
			kredensial: kredensial,
			ingin:      "token [REDACTED] ditolak",
		},
		{
			nama:       "bentuk Bearer tersaring sebagai satu kesatuan",
			body:       `{"error":{"message":"otorisasi Bearer ` + kredensial + ` kedaluwarsa"}}`,
			kredensial: kredensial,
			ingin:      "otorisasi Bearer [REDACTED] kedaluwarsa",
		},
		{
			nama:       "kredensial kosong: message diteruskan apa adanya",
			body:       `{"error":{"message":"upstream sibuk"}}`,
			kredensial: "",
			ingin:      "upstream sibuk",
		},
		{
			nama:       "body bukan JSON menghasilkan kosong",
			body:       `<html><body>400 Bad Request</body></html>`,
			kredensial: kredensial,
			ingin:      "",
		},
		{
			nama:       "JSON tanpa error.message menghasilkan kosong",
			body:       `{"error":{"status":"INVALID_ARGUMENT"}}`,
			kredensial: kredensial,
			ingin:      "",
		},
		{
			nama:       "body kosong menghasilkan kosong",
			body:       ``,
			kredensial: kredensial,
			ingin:      "",
		},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			hasil := pesanGalatDiscovery([]byte(k.body), k.kredensial)
			if hasil != k.ingin {
				t.Errorf("pesanGalatDiscovery(%q) = %q, ingin %q", k.body, hasil, k.ingin)
			}
			if k.kredensial != "" && strings.Contains(hasil, k.kredensial) {
				t.Errorf("hasil masih memuat kredensial mentah: %q", hasil)
			}
		})
	}

	// Message yang sangat panjang dipotong pada batas yang dinyatakan.
	panjang := `{"error":{"message":"` + strings.Repeat("x", maksPesanGalatDiscovery+100) + `"}}`
	if hasil := pesanGalatDiscovery([]byte(panjang), ""); len([]rune(hasil)) != maksPesanGalatDiscovery {
		t.Errorf("message panjang: %d rune, ingin terpotong ke %d", len([]rune(hasil)), maksPesanGalatDiscovery)
	}
}
