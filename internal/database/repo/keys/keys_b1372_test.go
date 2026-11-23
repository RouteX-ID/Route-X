package keys

// Spek pengunci B-1372 (Putaran Bersih Logika #37, K37-06): decodeCursor
// repo keys wajib mengembalikan sentinel ErrInvalidCursor untuk cursor
// yang rusak — sebelumnya error polos tanpa sentinel, jadi lapisan HTTP
// tidak punya apa pun untuk diterjemahkan dan cursor rusak
// GET /access/api-keys jatuh ke 500. Pola sentinel yang sama seperti
// repo identity dan webhooks.

import (
	"errors"
	"testing"
	"time"
)

func TestB1372DecodeCursorMengembalikanSentinel(t *testing.T) {
	// Kontrol: cursor sah hasil encodeCursor tetap terbaca utuh.
	ts := time.Date(2026, 10, 5, 8, 30, 0, 123456000, time.UTC)
	id := "11111111-1111-1111-1111-111111111111"
	gotTS, gotID, err := decodeCursor("uji", encodeCursor(ts, id))
	if err != nil {
		t.Fatalf("kontrol decodeCursor sah: %v", err)
	}
	if !gotTS.Equal(ts) || gotID != id {
		t.Fatalf("kontrol decodeCursor sah = (%v, %q), mau (%v, %q)", gotTS, gotID, ts, id)
	}
	// Kontrol: cursor warisan waktu-saja tetap diterima (paginasi yang
	// sedang berjalan saat deploy tidak boleh putus).
	if _, _, err := decodeCursor("uji", ts.Format(time.RFC3339Nano)); err != nil {
		t.Fatalf("kontrol decodeCursor warisan: %v", err)
	}

	// Cursor rusak dalam segala bentuknya membawa sentinel.
	for _, cursor := range []string{
		"bukan-kursor-sama-sekali",
		ts.Format(time.RFC3339Nano) + "|",
		"bukan-waktu|" + id,
	} {
		if _, _, err := decodeCursor("uji", cursor); !errors.Is(err, ErrInvalidCursor) {
			t.Errorf("decodeCursor(%q) = %v, mau ErrInvalidCursor", cursor, err)
		}
	}
}
