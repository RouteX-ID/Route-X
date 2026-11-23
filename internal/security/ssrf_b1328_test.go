package security

// Spek pengunci B-1328 + B-1329 (Putaran Bersih #35, K35-13 + K35-14).
//
// B-1328: ejaan titik-Unicode (U+3002, U+FF0E — dinormalisasi menjadi "."
// oleh pemroses URL/IDNA WHATWG) lolos tampakNumerik yang hanya kenal
// digit/"."/":" ASCII, sehingga "127。0。0。1" lolos ValidateBaseURL sebagai
// "nama biasa" padahal ejaan ASCII-nya ditolak persis karena lapisan
// validasi adalah satu-satunya pemeriksaan yang berlaku lewat egress proxy.
//
// B-1329: CheckAddr meloloskan fec0::/10 (site-local IPv6, padanan historis
// alamat privat) — satu-satunya keluarga internal klasik yang tidak ada di
// blockedPrefixes dan tidak tertangkap jaring pengaman IsLoopback/IsLinkLocal*.

import (
	"errors"
	"net/netip"
	"testing"
)

func TestB1328TitikUnicodeDiperlakukanNumerik(t *testing.T) {
	for _, raw := range []string{
		"https://127\u30020\u30020\u30021/v1", // 127。0。0。1
		"https://127\uFF0E0\uFF0E0\uFF0E1/v1", // 127．0．0．1
		"https://127\uFF610\uFF610\uFF611/v1", // 127｡0｡0｡1 (halfwidth)
	} {
		err := ValidateBaseURL(raw, DefaultSSRFPolicy())
		if !errors.Is(err, ErrBlockedAddress) {
			t.Errorf("ValidateBaseURL(%q) = %v, mau ErrBlockedAddress (bentuk numerik loopback ejaan Unicode)", raw, err)
		}
		// Lapisan validasi proxy memakai tampakNumerik yang sama — ejaan yang
		// sama tidak boleh lolos di sana.
		err = ValidateProxyURL(raw, DefaultSSRFPolicy())
		if !errors.Is(err, ErrBlockedAddress) {
			t.Errorf("ValidateProxyURL(%q) = %v, mau ErrBlockedAddress", raw, err)
		}
	}
}

func TestB1328KontrolEjaanLainTidakBerubah(t *testing.T) {
	// Ejaan numerik ASCII tetap ditolak seperti sebelumnya.
	if err := ValidateBaseURL("https://2130706433/v1", DefaultSSRFPolicy()); !errors.Is(err, ErrBlockedAddress) {
		t.Errorf("ValidateBaseURL(2130706433) = %v, mau ErrBlockedAddress", err)
	}
	// Nama host huruf biasa tetap lolos lapisan validasi (resolusi diperiksa
	// saat dial, bukan di sini).
	if err := ValidateBaseURL("https://model.internal/v1", DefaultSSRFPolicy()); err != nil {
		t.Errorf("ValidateBaseURL(nama biasa) = %v, mau nil", err)
	}
	// Nama yang kebetulan memuat titik Unicode tetapi jelas bukan bentuk
	// numerik (memuat huruf non-heksadesimal) tidak boleh tertolak aturan ini.
	if err := ValidateBaseURL("https://contoh\u3002internal/v1", DefaultSSRFPolicy()); err != nil {
		t.Errorf("ValidateBaseURL(nama bertitik Unicode) = %v, mau nil", err)
	}
}

func TestB1329Fec0DiblokirCheckAddr(t *testing.T) {
	for _, raw := range []string{"fec0::1", "fec0::dead:beef", "feff:ffff::1"} {
		addr := netip.MustParseAddr(raw)
		if err := CheckAddr(addr, DefaultSSRFPolicy()); err == nil {
			t.Errorf("CheckAddr(%s) = nil — alamat site-local IPv6 lolos penjagaan SSRF", raw)
		}
	}
}

func TestB1329KontrolRentangLainTidakBerubah(t *testing.T) {
	// Alamat IPv6 publik tetap lolos.
	if err := CheckAddr(netip.MustParseAddr("2606:4700:4700::1111"), DefaultSSRFPolicy()); err != nil {
		t.Errorf("CheckAddr(IPv6 publik) = %v, mau nil", err)
	}
	// Unique-local tetap tertolak seperti sebelumnya.
	if err := CheckAddr(netip.MustParseAddr("fd00::1"), DefaultSSRFPolicy()); err == nil {
		t.Error("CheckAddr(fd00::1) = nil, mau tertolak (fc00::/7)")
	}
}
