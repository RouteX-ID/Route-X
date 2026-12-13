package oauth

import (
	"net/netip"
	"net/url"
	"testing"

	"github.com/NexGen-X/Route-X/internal/security"
)

// Review PR #104: proxy egress lokal pilihan operator tidak boleh
// dipatahkan penjaga dial; alamat privat lain tetap terlarang.
func TestKebijakanDialHostOperatorPR104(t *testing.T) {
	for _, raw := range []string{"http://127.0.0.1:7890", "http://172.17.0.2:3128", "http://localhost:7890"} {
		u, _ := url.Parse(raw)
		pol := kebijakanDialHostOperator(u)
		host := u.Hostname()
		addr := netip.MustParseAddr("127.0.0.1")
		if host != "localhost" {
			addr = netip.MustParseAddr(host)
		}
		if err := security.CheckAddr(addr, pol); err != nil {
			t.Fatalf("%s: host operator harus diizinkan: %v", raw, err)
		}
		if err := security.CheckAddr(netip.MustParseAddr("10.9.9.9"), pol); err == nil {
			t.Fatalf("%s: alamat privat lain harus tetap ditolak", raw)
		}
	}
}
