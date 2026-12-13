package security

import (
	"net/netip"
	"testing"
)

// Audit 13 Des 2026: alamat ber-zone melewati Prefix.Contains.
func TestCheckAddrZoneIDDitolak(t *testing.T) {
	for _, s := range []string{"fd00:ec2::254%lo", "64:ff9b::127.0.0.1%lo", "fe80::1%eth0"} {
		if err := CheckAddr(netip.MustParseAddr(s), DefaultSSRFPolicy()); err == nil {
			t.Fatalf("CheckAddr(%s) harus ditolak", s)
		}
	}
	if err := ValidateBaseURL("https://[fd00:ec2::254%25lo]/", DefaultSSRFPolicy()); err == nil {
		t.Fatal("ValidateBaseURL literal ber-zone harus ditolak")
	}
	// Pengecualian operator untuk alamat privat polos tetap bekerja.
	pol := SSRFPolicy{AllowedPrivateAddrs: []netip.Prefix{netip.MustParsePrefix("10.0.0.5/32")}}
	if err := CheckAddr(netip.MustParseAddr("10.0.0.5"), pol); err != nil {
		t.Fatalf("pengecualian operator patah: %v", err)
	}
}
