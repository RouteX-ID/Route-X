package security

import "testing"

// TestKlasifikasiRelayWorker membuktikan keluarga relay Worker dikenali dari
// HOST hasil uraian (workers.dev dan subdomainnya) dan — sama pentingnya —
// host peniru (lookalike) TIDAK ikut terklasifikasi: klasifikasi yang longgar
// akan membelokkan lalu lintas proxy biasa menjadi relay dan sebaliknya
// melewatkan relay ke tumpukan forward proxy.
func TestKlasifikasiRelayWorker(t *testing.T) {
	kasis := []struct {
		raw   string
		ingin string
	}{
		// Positif: host persis dan subdomain workers.dev, termasuk dengan
		// userinfo token dan path.
		{"https://workers.dev", RelayWorker},
		{"https://akun.workers.dev", RelayWorker},
		{"https://relay:tok3n-uji@akun.workers.dev/", RelayWorker},
		{"https://akun.workers.dev/jalur/relay?x=1", RelayWorker},
		{"https://Akun.Workers.Dev./", RelayWorker}, // kapital + titik akhir dinormalisasi
		// Lookalike: BUKAN subdomain workers.dev.
		{"https://evilworkers.dev/", RelayTidakAda},
		{"https://not-workers.dev/", RelayTidakAda},
		{"https://workersdev.com/", RelayTidakAda},
		{"https://workers.dev.evil.com/", RelayTidakAda},
		{"https://foo.workers.dev.evil.com/", RelayTidakAda},
		// Tipuan posisi: workers.dev di userinfo/path/query, bukan host.
		{"https://workers.dev@evil.example/", RelayTidakAda},
		{"http://proxy.internal:3128/workers.dev", RelayTidakAda},
		{"http://proxy.internal:3128/?next=.workers.dev", RelayTidakAda},
		// Regresi keluarga lama tidak berubah.
		{"https://gateway.ai.cloudflare.com/v1/acc/gw", RelayCloudflare},
		{"https://proj.deno.dev/relay", RelayDeno},
		{"https://deno.dev/x", RelayDeno},
		{"https://evil-deno.dev/", RelayTidakAda},
		{"http://proxy.internal:3128/", RelayTidakAda},
		{"bukan url", RelayTidakAda},
		{"", RelayTidakAda},
	}
	for _, k := range kasis {
		got, _ := KlasifikasiRelay(k.raw)
		if got != k.ingin {
			t.Errorf("KlasifikasiRelay(%q) = %q, ingin %q", k.raw, got, k.ingin)
		}
	}
}
