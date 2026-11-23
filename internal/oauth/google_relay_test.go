package oauth

import (
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/security"
)

// TestHTTPClientForProxyKlasifikasiRelay mengunci matriks httpClientForProxy
// sesudah B-1249: pool relay generik tidak lagi dipasang sebagai forward
// proxy (akar refresh token gagal "Bad Request" di preview), Worker tanpa
// token ditolak fail-closed, Cloudflare AI Gateway ditolak dengan pesan
// jelas, dan perilaku lama untuk pool kosong / proxy polos / URL rusak
// tidak berubah.
func TestHTTPClientForProxyKlasifikasiRelay(t *testing.T) {
	bawaan := &http.Client{}
	c := NewGoogleOAuthClient(bawaan)

	// Pool kosong → client bawaan apa adanya (regresi).
	got, err := c.httpClientForProxy(security.Secret(""))
	if err != nil || got != bawaan {
		t.Errorf("pool kosong: client=%v err=%v, ingin client bawaan tanpa error", got, err)
	}

	// URL tak terurai → pesan lama, detail parse tidak bocor (regresi
	// V-EO-23).
	if _, err := c.httpClientForProxy(security.Secret("://rusak")); err == nil ||
		!strings.Contains(err.Error(), "URL proxy tidak sah") {
		t.Errorf("URL rusak: err = %v, ingin 'URL proxy tidak sah'", err)
	}

	// Proxy polos → transport forward proxy seperti sebelumnya (regresi).
	got, err = c.httpClientForProxy(security.Secret("http://user:sandi@proxy.internal:3128"))
	if err != nil {
		t.Fatalf("proxy polos: err = %v, ingin nil", err)
	}
	trPolos, ok := got.Transport.(*http.Transport)
	if !ok || trPolos.Proxy == nil {
		t.Errorf("proxy polos: transport = %T (Proxy=%v), ingin *http.Transport ber-Proxy",
			got.Transport, trPolos)
	}

	// Worker + token → RelayRoundTripper (bukan ProxyURL).
	got, err = c.httpClientForProxy(security.Secret("https://relay:tok3n-uji@akun.workers.dev"))
	if err != nil {
		t.Fatalf("Worker+token: err = %v, ingin nil", err)
	}
	if _, ok := got.Transport.(*security.RelayRoundTripper); !ok {
		t.Errorf("Worker+token: transport = %T, ingin *security.RelayRoundTripper", got.Transport)
	}

	// Worker tanpa token → galat konstruksi fail-closed menyebut token.
	if _, err := c.httpClientForProxy(security.Secret("https://akun.workers.dev")); err == nil ||
		!strings.Contains(err.Error(), "token") {
		t.Errorf("Worker tanpa token: err = %v, ingin penolakan token kosong", err)
	}

	// Deno tanpa token → RelayRoundTripper, ditoleransi (historis).
	got, err = c.httpClientForProxy(security.Secret("https://proyek.deno.dev"))
	if err != nil {
		t.Fatalf("Deno tanpa token: err = %v, ingin nil", err)
	}
	if _, ok := got.Transport.(*security.RelayRoundTripper); !ok {
		t.Errorf("Deno tanpa token: transport = %T, ingin *security.RelayRoundTripper", got.Transport)
	}

	// Cloudflare AI Gateway → penolakan jelas: gateway tidak memetakan
	// endpoint OAuth Google sama sekali.
	if _, err := c.httpClientForProxy(security.Secret("https://gateway.ai.cloudflare.com/v1/akun/gateway")); err == nil ||
		!strings.Contains(err.Error(), "AI Gateway") {
		t.Errorf("Cloudflare: err = %v, ingin penolakan AI Gateway", err)
	}
}
