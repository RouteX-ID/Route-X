package contentfilter

import (
	"context"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
)

// P58 K-2: alasan penolakan menyebut sisi yang benar-benar tertahan.
// Penolakan sisi jawaban yang berbunyi "isi permintaan" menuduh muatan
// yang salah — permintaan klien lolos bersih, yang ditahan adalah jawaban
// upstream — sehingga penerima 400 tidak tahu sisi mana yang bermasalah.

func TestP58AlasanMenyebutSisiYangTertahan(t *testing.T) {
	kasus := []struct {
		nama    string
		kind    string
		pattern string
		subjek  Subject
		mau     string
		larang  string
	}{
		{
			nama: "blokir pola sisi permintaan",
			kind: policy.FilterBlockedPattern, pattern: "TANDA58",
			subjek: Subject{Text: "ada TANDA58"},
			mau:    "isi permintaan tertahan",
			larang: "isi jawaban",
		},
		{
			nama: "blokir pola sisi jawaban",
			kind: policy.FilterBlockedPattern, pattern: "TANDA58",
			subjek: Subject{Text: "ada TANDA58", Response: true},
			mau:    "isi jawaban tertahan",
			larang: "isi permintaan",
		},
		{
			nama: "daftar putih sisi jawaban",
			kind: policy.FilterAllowedPattern, pattern: "WAJIB58",
			subjek: Subject{Text: "tanpa kata wajib", Response: true},
			mau:    "isi jawaban tidak memenuhi",
			larang: "isi permintaan",
		},
		{
			nama: "daftar putih sisi permintaan",
			kind: policy.FilterAllowedPattern, pattern: "WAJIB58",
			subjek: Subject{Text: "tanpa kata wajib"},
			mau:    "isi permintaan tidak memenuhi",
			larang: "isi jawaban",
		},
	}

	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			applies := policy.AppliesToRequest
			if k.subjek.Response {
				applies = policy.AppliesToResponse
			}
			src := &sumber{rows: []*policy.ContentFilter{
				row("f1", "aturan-uji", k.kind, func(f *policy.ContentFilter) {
					f.AppliesTo = applies
					f.Pattern = k.pattern
					f.PatternType = policy.PatternSubstring
				}),
			}}
			e := NewEngine(src, nil)
			v := e.Check(context.Background(), k.subjek)
			if !v.Blocked {
				t.Fatalf("tidak terblokir, mau terblokir")
			}
			if !strings.Contains(v.Reason, k.mau) {
				t.Errorf("Reason = %q, mau memuat %q", v.Reason, k.mau)
			}
			if strings.Contains(v.Reason, k.larang) {
				t.Errorf("Reason = %q, tidak boleh memuat %q", v.Reason, k.larang)
			}
		})
	}
}
