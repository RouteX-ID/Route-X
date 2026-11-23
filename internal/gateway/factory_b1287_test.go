package gateway

// Uji pengunci B-1287 (jalur factory): konstruksi target relay generik
// menolak base URL provider berport non-standar atau berskema non-https
// — templat relay (Deno & Worker) selalu meneruskan ke https:443, jadi
// meneruskan target semacam itu berarti mengirim request beserta
// kredensial provider ke layanan yang salah secara senyap. Penolakan
// terjadi saat konstruksi target, dengan pesan yang menyebut sebabnya.

import (
	"net/url"
	"strings"
	"testing"
)

func TestB1287TargetRelayMenolakPortDanSkema(t *testing.T) {
	relayDeno, err := url.Parse("https://relay:tok3n-uji@proj-abc.deno.dev")
	if err != nil {
		t.Fatalf("parse relay deno: %v", err)
	}
	relayWorker, err := url.Parse("https://relay:tok3n-uji@routex-relay.akun.workers.dev")
	if err != nil {
		t.Fatalf("parse relay worker: %v", err)
	}

	menolak := []string{
		"https://api.contoh.internal:8443/v1",
		"https://api.contoh.internal:8080/v1",
		"http://api.contoh.internal/v1",
		"http://api.contoh.internal:8080/v1",
	}
	for _, base := range menolak {
		if _, _, err := targetRelayDeno(base, relayDeno); err == nil {
			t.Errorf("targetRelayDeno(%s) = nil, mau penolakan B-1287", base)
		}
		if _, _, err := targetRelayWorker(base, relayWorker); err == nil {
			t.Errorf("targetRelayWorker(%s) = nil, mau penolakan B-1287", base)
		}
	}
	// Pesan penolakan port menyebut port tujuannya.
	if _, _, err := targetRelayDeno("https://api.contoh.internal:8443/v1", relayDeno); err == nil ||
		!strings.Contains(err.Error(), "8443") {
		t.Errorf("pesan penolakan = %v, mau menyebut 8443", err)
	}
}

// TestB1287TargetRelayStandarTetapJalan: kontrol — base URL https port
// standar (implisit maupun eksplisit :443) tetap menyusun target relay
// seperti sebelumnya untuk kedua keluarga.
func TestB1287TargetRelayStandarTetapJalan(t *testing.T) {
	relayDeno, _ := url.Parse("https://relay:tok3n-uji@proj-abc.deno.dev")
	relayWorker, _ := url.Parse("https://relay:tok3n-uji@routex-relay.akun.workers.dev")

	for _, base := range []string{
		"https://api.contoh.internal/v1",
		"https://api.contoh.internal:443/v1",
	} {
		if _, header, err := targetRelayDeno(base, relayDeno); err != nil {
			t.Errorf("targetRelayDeno(%s): %v", base, err)
		} else if header["x-target-host"] != "api.contoh.internal" {
			t.Errorf("targetRelayDeno(%s): x-target-host = %q", base, header["x-target-host"])
		}
		if _, header, err := targetRelayWorker(base, relayWorker); err != nil {
			t.Errorf("targetRelayWorker(%s): %v", base, err)
		} else if header["x-target-host"] != "api.contoh.internal" {
			t.Errorf("targetRelayWorker(%s): x-target-host = %q", base, header["x-target-host"])
		}
	}
}
