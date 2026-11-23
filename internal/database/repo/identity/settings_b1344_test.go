package identity

// Spek pengunci Batch #36 Unit 2 (B-1344), diadaptasi dari tes kandidat
// Putaran Bersih Logika #36 (K36-11): Settings.Put membatasi Value pada
// 64 KiB (B-1323) tetapi Description — field teks lain dari pemanggil yang
// sama, ikut terbawa All() pada setiap pembacaan — tanpa batas apa pun.

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func TestB1344SettingsDeskripsiRaksasaDitolak(t *testing.T) {
	ctx, db := newTestDB(t)
	settings := NewSettings(db.Pool)

	desc := strings.Repeat("d", 256*1024)
	_, err := settings.Put(ctx, SettingWrite{
		Key:         "b1344.deskripsi",
		Value:       json.RawMessage(`"ok"`),
		Description: desc,
	})
	if err == nil {
		t.Fatalf("Settings.Put menerima Description sebesar %d byte tanpa batas; mau ditolak seperti Value pada B-1323", len(desc))
	}
	if !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("error = %v, mau ErrInvalidInput (sentinel yang sama dengan penolakan Value)", err)
	}

	// Kontrol: deskripsi wajar tetap diterima.
	if _, err := settings.Put(ctx, SettingWrite{
		Key:         "b1344.deskripsi",
		Value:       json.RawMessage(`"ok"`),
		Description: "deskripsi wajar",
	}); err != nil {
		t.Fatalf("kontrol deskripsi wajar ditolak: %v", err)
	}
}
