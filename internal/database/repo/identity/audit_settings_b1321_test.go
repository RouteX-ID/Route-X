package identity

// Spek pengunci B-1321 + B-1322 + B-1323 (Putaran Bersih #35,
// K35-06 + K35-07 + K35-08).
//
// B-1321: Audit.Write hanya memotong UserAgent (512) dan RequestID
// (128) — dengan alasan eksplisit bahwa satu nilai raksasa cukup untuk
// menggelembungkan tabel audit — sementara Metadata (jsonb) dan field
// teks lain (ResourceID, Actor.Role, Actor.Email, Action, ResourceType)
// tersimpan utuh sebesar apa pun. Kini: field teks dibatasi 1024 byte
// (dipotong, seperti UA/RequestID) dan metadata ditolak bila hasil
// marshalnya melewati 64 KiB (memotong JSON akan merusaknya; penolakan
// ErrInvalidInput adalah jawaban jujurnya).
//
// B-1322: Write memangkas Action/ResourceType sebelum menyimpan, List
// tidak memangkas filter yang sama — filter ber-spasi menghasilkan 0
// catatan untuk catatan yang ada. List kini memangkas filternya persis
// seperti Write menormalisasi simpanannya.
//
// B-1323: Settings.Put menerima nilai JSON sebesar apa pun, dan All()
// memuat seluruh tabel pada setiap pembacaan. Nilai kini ditolak bila
// melewati 64 KiB — ambang yang sama dengan metadata audit.

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

func TestB1321MetadataRaksasaDitolak(t *testing.T) {
	ctx, db := newTestDB(t)
	audit := NewAudit(db.Pool)

	besar := strings.Repeat("a", 2<<20) // 2 MiB
	err := audit.Write(ctx, Event{
		Action:       ActionSettingUpdate,
		ResourceType: ResourceSetting,
		Metadata:     map[string]any{"isi": besar},
	})
	if err == nil {
		t.Fatal("Write menerima metadata 2 MiB tanpa error — mau penolakan di pintu repo")
	}
	if !errors.Is(err, ErrInvalidInput) {
		t.Errorf("error = %v, mau ErrInvalidInput", err)
	}

	// Metadata besar yang masih wajar (di bawah 64 KiB) tetap diterima.
	sedang := strings.Repeat("b", 32<<10)
	if err := audit.Write(ctx, Event{
		Action:       ActionSettingUpdate,
		ResourceType: ResourceSetting,
		Metadata:     map[string]any{"isi": sedang},
	}); err != nil {
		t.Errorf("Write menolak metadata 32 KiB: %v", err)
	}
}

func TestB1321FieldTeksSelainUADibatasi(t *testing.T) {
	ctx, db := newTestDB(t)
	audit := NewAudit(db.Pool)

	panjang := strings.Repeat("r", 100_000)
	if err := audit.Write(ctx, Event{
		Actor:        Actor{Email: panjang, Role: panjang},
		Action:       ActionLogin,
		ResourceType: ResourceSession,
		ResourceID:   panjang,
		UserAgent:    panjang,
	}); err != nil {
		t.Fatalf("Write: %v", err)
	}
	page, err := audit.List(ctx, AuditFilter{Action: ActionLogin}, repo.Page{})
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(page.Entries) != 1 {
		t.Fatalf("jumlah catatan = %d, mau 1", len(page.Entries))
	}
	got := page.Entries[0]
	if len(got.UserAgent) > 512 {
		t.Errorf("kontrol gagal: UserAgent tersimpan %d byte, mau ≤512", len(got.UserAgent))
	}
	if len(got.ResourceID) > 1024 {
		t.Errorf("ResourceID tersimpan %d byte, mau ≤1024", len(got.ResourceID))
	}
	if len(got.ActorRole) > 1024 {
		t.Errorf("ActorRole tersimpan %d byte, mau ≤1024", len(got.ActorRole))
	}
	if len(got.ActorEmail) > 1024 {
		t.Errorf("ActorEmail tersimpan %d byte, mau ≤1024", len(got.ActorEmail))
	}
}

func TestB1322ListMemangkasFilterSepertiWrite(t *testing.T) {
	ctx, db := newTestDB(t)
	audit := NewAudit(db.Pool)

	if err := audit.Write(ctx, Event{
		Action:       "  " + ActionLogin + "  ",
		ResourceType: "  " + ResourceSession + "  ",
		ResourceID:   "  sumber-1  ",
	}); err != nil {
		t.Fatalf("Write: %v", err)
	}
	berspasi, err := audit.List(ctx, AuditFilter{
		Action:       "  " + ActionLogin + "  ",
		ResourceType: "  " + ResourceSession + "  ",
		ResourceID:   "  sumber-1  ",
	}, repo.Page{})
	if err != nil {
		t.Fatalf("List ber-spasi: %v", err)
	}
	if len(berspasi.Entries) != 1 {
		t.Errorf("filter ber-spasi menemukan %d catatan, mau 1 "+
			"(Write menormalisasi nilai sebelum menyimpan, List harus menormalisasi filter-nya)",
			len(berspasi.Entries))
	}
}

func TestB1323SettingsNilaiRaksasaDitolak(t *testing.T) {
	ctx, db := newTestDB(t)
	settings := NewSettings(db.Pool)

	nilai := json.RawMessage(`"` + strings.Repeat("a", 2<<20) + `"`)
	if _, err := settings.Put(ctx, SettingWrite{Key: "uji.raksasa", Value: nilai}); err == nil {
		t.Fatal("Put menerima nilai 2 MiB tanpa error — mau penolakan di pintu repo")
	} else if !errors.Is(err, ErrInvalidInput) {
		t.Errorf("error = %v, mau ErrInvalidInput", err)
	}

	// Nilai besar yang masih wajar (di bawah 64 KiB) tetap diterima.
	sedang := json.RawMessage(`"` + strings.Repeat("b", 32<<10) + `"`)
	if _, err := settings.Put(ctx, SettingWrite{Key: "uji.sedang", Value: sedang}); err != nil {
		t.Errorf("Put menolak nilai 32 KiB: %v", err)
	}
}
