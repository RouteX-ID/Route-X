package docs_test

// p69_klaim_skrip_test.go — pengunci Putaran Bersih #69:
// penanda rahasia echo-konten ↔ pola filter suite e2e.
//
// Sensus #69 menemukan satu selisih (B-1581):
//
//   - K-1: kepala docstring scripts/load/echo-konten.py mengklaim
//     prompt RAHASIA-E2E dijawab dengan teks mengandung
//     `sk_live_RAHASIA`, tetapi konstanta RAHASIA di berkas yang
//     sama sesungguhnya menjawab penanda `«redacted:sk_live_…»`,
//     dan suite e2e sisa-kritis memasang TEPAT penanda itu
//     sebagai pola blocked_pattern responsnya. Pasangan
//     skrip↔suite konsisten dan hijau; hanya klaim docstring
//     yang basi — operator yang memercayai docstring lalu
//     memasang pola lama tidak akan pernah memicu blokir.
//
// Test ini mengunci ketiganya agar tidak berpisah lagi:
// penanda di konstanta RAHASIA, pola filter di suite, dan
// docstring yang menyebut penanda yang sama.

import (
	"os"
	"strings"
	"testing"
)

func p69Baca(t *testing.T, jalur string) string {
	t.Helper()
	b, err := os.ReadFile(jalur)
	if err != nil {
		t.Fatalf("baca %s: %v", jalur, err)
	}
	return string(b)
}

func TestP69PenandaEchoKontenKonsisten(t *testing.T) {
	skrip := p69Baca(t, "../scripts/load/echo-konten.py")
	suite := p69Baca(t, "../web/e2e/sisa-kritis.spec.ts")

	const penanda = "«redacted:sk_live_…»"

	// Konstanta RAHASIA menjawab penanda itu.
	idx := strings.Index(skrip, "RAHASIA = ")
	if idx < 0 {
		t.Fatal("konstanta RAHASIA tidak ditemukan di echo-konten.py")
	}
	baris := skrip[idx:]
	if i := strings.Index(baris, "\n"); i >= 0 {
		baris = baris[:i]
	}
	if !strings.Contains(baris, penanda) {
		t.Errorf("konstanta RAHASIA tidak mengandung penanda %q: %s", penanda, baris)
	}

	// Suite e2e memasang penanda yang sama sebagai pola filter.
	if !strings.Contains(suite, "pattern: '"+penanda+"'") {
		t.Errorf("sisa-kritis.spec.ts tidak memasang pola filter %q", penanda)
	}

	// Docstring menyebut penanda yang sama (bukan literal lama):
	// penanda harus muncul sekurang-kurangnya dua kali di skrip
	// (docstring + konstanta), dan klaim lama tidak boleh ada.
	if strings.Contains(skrip, "mengandung sk_live_RAHASIA") {
		t.Error("docstring echo-konten.py masih mengklaim jawaban mengandung sk_live_RAHASIA (klaim basi B-1581)")
	}
	if n := strings.Count(skrip, penanda); n < 2 {
		t.Errorf("penanda %q muncul %d kali di echo-konten.py, mau >= 2 (docstring + konstanta RAHASIA)", penanda, n)
	}
}
