package contentfilter

import (
	"context"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
)

// TestB1424InertSebelumMuatPertama mengunci B-1424 (Batch #37):
// Inert() sebelum pemuatan pertama selalu kosong, padahal
// satu-satunya pemanggil produksi (cmd/ai-gateway/main.go) memanggilnya
// tepat sesudah NewEngine saat start — sebelum Check pertama —
// sehingga peringatan start untuk aturan rusak tidak pernah menyala.
// Inert() kini memicu pemuatan yang sama seperti Check.
func TestB1424InertSebelumMuatPertama(t *testing.T) {
	src := &sumber{rows: []*policy.ContentFilter{
		row("f1", "pola-rusak-b1424", policy.FilterBlockedPattern, func(f *policy.ContentFilter) {
			f.Pattern = "(["
			f.PatternType = policy.PatternRegex
		}),
	}}
	e := NewEngine(src, nil)

	// Kontrol positif: sesudah Check (pemuatan berjalan), Inert WAJIB
	// memuat aturan rusak itu — jalur ini memang bekerja.
	_ = e.Check(context.Background(), Subject{Text: "halo"})
	if got := e.Inert(); len(got) != 1 || got[0] != "pola-rusak-b1424" {
		t.Fatalf("kontrol positif gagal: Inert sesudah Check = %v, mau [pola-rusak-b1424]", got)
	}

	// Engine BARU (keadaan persis seperti di main.go saat start:
	// NewEngine lalu Inert, tanpa Check) harus tetap bisa
	// melaporkan aturan rusak dari sumbernya.
	e2 := NewEngine(src, nil)
	got := e2.Inert()
	if len(got) != 1 || got[0] != "pola-rusak-b1424" {
		t.Fatalf("B-1424: Inert sebelum muat pertama = %v, mau [pola-rusak-b1424]: peringatan start di main.go tidak pernah bisa menyala", got)
	}

	// Arah penegakan TIDAK berubah: aturan rusak tetap tidak
	// menegakkan (daftar hitam rusak meloloskan).
	if v := e2.Check(context.Background(), Subject{Text: "halo"}); v.Blocked {
		t.Fatalf("B-1424: arah penegakan berubah — aturan rusak kini memblokir: %+v", v)
	}

	// Engine tanpa sumber tetap kosong dan tidak panik.
	if got := NewEngine(nil, nil).Inert(); len(got) != 0 {
		t.Fatalf("engine tanpa sumber: Inert = %v, mau kosong", got)
	}
}
