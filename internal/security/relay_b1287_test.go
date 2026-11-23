package security

// Uji pengunci B-1287: relay generik TIDAK boleh lagi membuang port
// (dan skema) tujuan secara senyap. Kedua templat relay memaksa
// https:443, jadi tujuan berport non-standar atau berskema non-https
// yang dipasangi pool relay harus DITOLAK keras — bukan diteruskan ke
// :443 beserta kredensialnya. Reproduksi Putaran #33:
// TestPB33W3RelayMembuangPortTujuan (x-target-host kehilangan ":8443").

import (
	"net/http"
	"strings"
	"testing"
)

func TestB1287PeriksaTujuanRelay(t *testing.T) {
	kasus := []struct {
		nama    string
		url     string
		menolak bool
	}{
		{"https tanpa port", "https://api.contoh.internal/v1", false},
		{"https port 443 eksplisit", "https://api.contoh.internal:443/v1", false},
		{"https port 8443", "https://api.contoh.internal:8443/v1", true},
		{"https port 8080", "https://api.contoh.internal:8080/v1", true},
		{"http tanpa port", "http://api.contoh.internal/v1", true},
		{"http port 8080", "http://api.contoh.internal:8080/v1", true},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			err := PeriksaTujuanRelay(urai(t, k.url))
			if k.menolak && err == nil {
				t.Errorf("PeriksaTujuanRelay(%s) = nil, mau penolakan", k.url)
			}
			if !k.menolak && err != nil {
				t.Errorf("PeriksaTujuanRelay(%s) = %v, mau nil", k.url, err)
			}
		})
	}
	// Pesan penolakan menyebut port yang bermasalah, bukan galat generik.
	err := PeriksaTujuanRelay(urai(t, "https://api.contoh.internal:8443/v1"))
	if err == nil || !strings.Contains(err.Error(), "8443") {
		t.Errorf("pesan penolakan port = %v, mau menyebut 8443", err)
	}
}

// TestB1287RoundTripMenolakSebelumMeneruskan: penolakan terjadi di
// RoundTripper dan transport dasar TIDAK menerima apa pun — tidak ada
// kredensial yang meninggalkan proses menuju relay untuk tujuan yang
// memang tidak bisa dihormati templat.
func TestB1287RoundTripMenolakSebelumMeneruskan(t *testing.T) {
	for _, tujuan := range []string{
		"https://api.contoh.internal:8443/v1/chat/completions",
		"http://api.contoh.internal:8080/v1/chat/completions",
		"http://api.contoh.internal/v1/chat/completions",
	} {
		dasar := &transportPenangkap{}
		rt, err := NewRelayRoundTripper(RelayWorker,
			urai(t, "https://relay:tok3n-uji@akun.workers.dev"), dasar)
		if err != nil {
			t.Fatalf("konstruksi: %v", err)
		}
		req, err := http.NewRequest(http.MethodPost, tujuan, strings.NewReader(`{}`))
		if err != nil {
			t.Fatalf("NewRequest: %v", err)
		}
		req.Header.Set("Authorization", "Bearer <redacted>")
		if _, err := rt.RoundTrip(req); err == nil {
			t.Errorf("RoundTrip(%s) = nil, mau penolakan B-1287", tujuan)
		}
		if dasar.terakhir != nil {
			t.Errorf("RoundTrip(%s): transport dasar menerima request — penolakan harus mendahului penerusan", tujuan)
		}
	}
}

// TestB1287RoundTripTujuanStandarTetapJalan: kontrol — tujuan https
// port standar (implisit maupun eksplisit 443) tetap diteruskan dengan
// x-target-host yang benar.
func TestB1287RoundTripTujuanStandarTetapJalan(t *testing.T) {
	for _, tujuan := range []string{
		"https://api.contoh.internal/v1/chat/completions",
		"https://api.contoh.internal:443/v1/chat/completions",
	} {
		dasar := &transportPenangkap{}
		rt, err := NewRelayRoundTripper(RelayWorker,
			urai(t, "https://relay:tok3n-uji@akun.workers.dev"), dasar)
		if err != nil {
			t.Fatalf("konstruksi: %v", err)
		}
		req, err := http.NewRequest(http.MethodPost, tujuan, strings.NewReader(`{}`))
		if err != nil {
			t.Fatalf("NewRequest: %v", err)
		}
		resp, err := rt.RoundTrip(req)
		if err != nil {
			t.Fatalf("RoundTrip(%s): %v", tujuan, err)
		}
		resp.Body.Close()
		if dasar.terakhir == nil {
			t.Fatalf("RoundTrip(%s): transport dasar tidak menerima request", tujuan)
		}
		if got := dasar.terakhir.Header.Get("x-target-host"); got != "api.contoh.internal" {
			t.Errorf("RoundTrip(%s): x-target-host = %q, mau api.contoh.internal", tujuan, got)
		}
	}
}
