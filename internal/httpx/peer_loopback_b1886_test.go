package httpx

import (
	"net/http/httptest"
	"testing"
)

// B-1886: peer loopback saja tidak membuktikan pemanggil lokal — reverse
// proxy same-host meneruskan trafik internet dengan peer 127.0.0.1 dan
// header forwarding.
func TestPeerLoopbackLangsungB1886(t *testing.T) {
	buat := func(remote string, header map[string]string) bool {
		r := httptest.NewRequest("GET", "/api/internal/tls-check", nil)
		r.RemoteAddr = remote
		for k, v := range header {
			r.Header.Set(k, v)
		}
		return PeerLoopbackLangsung(r)
	}
	if !buat("127.0.0.1:51000", nil) {
		t.Fatal("peer loopback tanpa header forwarding harus lolos")
	}
	for _, h := range []string{"X-Forwarded-For", "X-Real-Ip", "Forwarded", "CF-Connecting-IP"} {
		if buat("127.0.0.1:51000", map[string]string{h: "203.0.113.9"}) {
			t.Fatalf("header %s harus menggugurkan klaim lokal", h)
		}
	}
	if buat("203.0.113.9:51000", nil) {
		t.Fatal("peer publik tidak boleh lolos")
	}
}
