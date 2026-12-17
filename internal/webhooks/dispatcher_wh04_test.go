package webhooks

import (
	"errors"
	"testing"
)

// TestWH04BungkusCatat (B-1927): galat pencatatan hasil terbungkus penanda
// ErrGagalMencatatHasil dengan sebab asli tetap dapat ditelusuri, sedangkan
// pencatatan yang berhasil (termasuk HTTP gagal yang tersimpan untuk
// retry) tetap nil.
func TestWH04BungkusCatat(t *testing.T) {
	if err := bungkusCatat(nil); err != nil {
		t.Fatalf("bungkusCatat(nil) = %v, mau nil", err)
	}
	sebab := errors.New("basis data tidak terjangkau (uji)")
	err := bungkusCatat(sebab)
	if !errors.Is(err, ErrGagalMencatatHasil) {
		t.Fatalf("bungkusCatat(sebab) = %v, mau ErrGagalMencatatHasil", err)
	}
	if !errors.Is(err, sebab) {
		t.Fatalf("bungkusCatat(sebab) = %v, mau sebab asli tetap terbungkus", err)
	}
}
