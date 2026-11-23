package usage

// Spek pengunci B-1324 (Putaran Bersih #35, K35-09).
//
// timeline() mencatat SEMUA percobaan lewatan (SkipReason terisi) sebagai
// circuit_open, padahal mesin eksekusi menghasilkan empat alasan lewatan
// lain: kunci kuota P1-d, gerbang kuota Antigravity habis, slot konkurensi
// penuh, dan model sudah ditolak invalid_request. Inspector menampilkan
// "circuit open" untuk provider yang breaker-nya tidak pernah terbuka, dan
// ErrorKind yang menyertai lewatan (rate_limit) ikut terbuang. alasan()
// membuat kesalahan yang sama untuk label metrik failover/retry.

import (
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
)

func TestB1324TimelineLewatanSesuaiSebabnya(t *testing.T) {
	kasus := []struct {
		nama       string
		skipReason string
		errorKind  string
		mauKind    string
		mauErrKind string
	}{
		{"pemutus arus sungguhan", "pemutus arus terbuka", "", traffic.EventCircuitOpen, ""},
		{"kunci kuota P1-d", "kuota (akun, model) terkunci mengikuti petunjuk reset upstream", "rate_limit", traffic.EventRateLimited, "rate_limit"},
		{"gerbang kuota Antigravity", "kuota Antigravity terbukti habis: semua bucket akun provider ini tersisa ≤ 0 dan resetnya masih di masa depan (pre-filter kuota)", "", traffic.EventRateLimited, "rate_limit"},
		{"slot konkurensi penuh", "batas konkurensi provider penuh", "rate_limit", traffic.EventRateLimited, "rate_limit"},
		{"model sudah ditolak", "model kandidat sudah ditolak invalid_request pada permintaan ini", "", "attempt_skipped", ""},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			ev := Event{Attempts: []Attempt{{
				ProviderID: "p1", ProviderName: "prov", Nth: 1,
				SkipReason: k.skipReason, ErrorKind: k.errorKind,
			}}}
			tl := ev.timeline()
			if len(tl) != 1 {
				t.Fatalf("timeline = %d entri, mau 1", len(tl))
			}
			if tl[0].Kind != k.mauKind {
				t.Errorf("Kind = %q, mau %q (SkipReason=%q)", tl[0].Kind, k.mauKind, k.skipReason)
			}
			gotErr := ""
			if tl[0].ErrorKind != nil {
				gotErr = *tl[0].ErrorKind
			}
			if gotErr != k.mauErrKind {
				t.Errorf("ErrorKind = %q, mau %q — ErrorKind percobaan tidak boleh terbuang", gotErr, k.mauErrKind)
			}
			// Pesan lewatan tetap kalimat manusianya, apa pun kind-nya.
			if tl[0].ErrorMessage == nil || *tl[0].ErrorMessage != k.skipReason {
				t.Errorf("ErrorMessage = %v, mau SkipReason apa adanya", tl[0].ErrorMessage)
			}
		})
	}
}

func TestB1324AlasanLewatanSesuaiSebabnya(t *testing.T) {
	kasus := []struct {
		nama string
		a    Attempt
		mau  string
	}{
		{"pemutus arus", Attempt{SkipReason: "pemutus arus terbuka"}, "circuit_open"},
		{"kunci kuota", Attempt{SkipReason: "kuota (akun, model) terkunci mengikuti petunjuk reset upstream", ErrorKind: "rate_limit"}, "rate_limit"},
		{"gerbang kuota", Attempt{SkipReason: "kuota Antigravity terbukti habis: semua bucket akun provider ini tersisa ≤ 0 dan resetnya masih di masa depan (pre-filter kuota)"}, "rate_limit"},
		{"slot penuh", Attempt{SkipReason: "batas konkurensi provider penuh", ErrorKind: "rate_limit"}, "rate_limit"},
		{"model ditolak", Attempt{SkipReason: "model kandidat sudah ditolak invalid_request pada permintaan ini"}, "skipped"},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			if got := alasan(k.a); got != k.mau {
				t.Errorf("alasan() = %q, mau %q", got, k.mau)
			}
		})
	}
}
