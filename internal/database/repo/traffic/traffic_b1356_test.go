package traffic

// Spek pengunci Batch #36 Unit 5 (B-1356, B-1357):
//
//   - B-1356: List tidak memangkas Filter.Search. request_id disimpan
//     tanpa spasi pinggir (dihasilkan server), tetapi pencarian yang
//     ditempel operator dengan spasi pinggir menghasilkan 0 baris tanpa
//     error untuk catatan yang ada — kesimpulan "tidak ada request itu"
//     yang salah dari permukaan forensik.
//   - B-1357: decodeCursor hanya memeriksa ID tidak kosong dan CreatedAt
//     tidak nol. ID bukan-UUID dan Value yang tidak bisa di-cast ke tipe
//     kolom pengurutan lolos dekode lalu meledak sebagai error cast
//     PostgreSQL (22007 tidak dipetakan sentinel mana pun) — kursor rusak
//     jatuh sebagai 500 di lapisan HTTP, bukan ErrInvalidCursor.

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

// B-1356: pencarian ber-spasi pinggir tetap menemukan catatan yang ada.
func TestListSearchSpasiPinggirMenemukanCatatan(t *testing.T) {
	ctx, _, r := testEnv(t)

	rec := sampleRecord()
	if _, _, err := r.Insert(ctx, rec); err != nil {
		t.Fatalf("Insert: %v", err)
	}
	window := Filter{From: time.Now().Add(-time.Hour), To: time.Now().Add(time.Hour)}

	kontrol, err := r.List(ctx, Filter{From: window.From, To: window.To, Search: rec.RequestID}, repo.Page{Limit: 10})
	if err != nil {
		t.Fatalf("kontrol List: %v", err)
	}
	if len(kontrol.Rows) != 1 {
		t.Fatalf("kontrol: pencarian persis menemukan %d baris, mau 1", len(kontrol.Rows))
	}

	got, err := r.List(ctx, Filter{From: window.From, To: window.To, Search: "  " + rec.RequestID + " "}, repo.Page{Limit: 10})
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(got.Rows) != 1 {
		t.Errorf("pencarian request_id ber-spasi pinggir menemukan %d baris, mau 1 (B-1356)", len(got.Rows))
	}
}

// B-1357: kursor yang isinya rusak lebih dalam adalah ErrInvalidCursor.
func TestListKursorIsiRusakAdalahErrInvalidCursor(t *testing.T) {
	ctx, _, r := testEnv(t)

	raw, _ := json.Marshal(cursor{
		Sort:      SortTime,
		Value:     "bukan-waktu",
		CreatedAt: time.Now(),
		ID:        "bukan-uuid",
	})
	rusak := base64.RawURLEncoding.EncodeToString(raw)

	_, err := r.List(ctx,
		Filter{From: time.Now().Add(-time.Hour), To: time.Now().Add(time.Hour)},
		repo.Page{Limit: 10, Cursor: rusak})
	if !errors.Is(err, ErrInvalidCursor) {
		t.Errorf("List dengan kursor berisi ID bukan-UUID dan Value bukan-waktu: err = %v, mau ErrInvalidCursor (B-1357)", err)
	}
}
