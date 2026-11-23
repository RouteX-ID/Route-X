package traffic

import (
	"testing"
)

// B-1449 (Putaran Bersih Logika #38, K38-17): penulis diagnostik uji
// model (catatJejakUjiModel) meneruskan status mentah upstream
// (providers.Error.StatusCode, bisa non-standar seperti 999) ke
// Insert; constraint requests_status_range (100–599) menolaknya dan
// baris diagnostik hilang, hanya menyisakan WARN. Insert kini
// menjepit status ke rentang tersimpan mengikuti pola statusTerpakai
// jalur utama (internal/usage): di luar rentang menjadi 500, baris
// tetap tertulis. Spek ini mengunci perilaku baru itu di lapisan repo
// yang dipakai kedua penulis.

func TestB1449InsertStatusDiLuarRentangTerjepit(t *testing.T) {
	ctx, _, r := testEnv(t)

	rec := sampleRecord()
	rec.StatusCode = 999
	id, createdAt, err := r.Insert(ctx, rec)
	if err != nil {
		t.Fatalf("Insert status 999 harus berhasil sesudah penjepitan: %v", err)
	}
	d, err := r.Get(ctx, id, createdAt)
	if err != nil {
		t.Fatalf("Get baris terjepit: %v", err)
	}
	if d.StatusCode != 500 {
		t.Errorf("status tersimpan = %d, mau 500 (terjepit dari 999)", d.StatusCode)
	}

	// Batas bawah: 99 juga terjepit ke 500.
	rec2 := sampleRecord()
	rec2.StatusCode = 99
	id2, createdAt2, err := r.Insert(ctx, rec2)
	if err != nil {
		t.Fatalf("Insert status 99 harus berhasil sesudah penjepitan: %v", err)
	}
	d2, err := r.Get(ctx, id2, createdAt2)
	if err != nil {
		t.Fatalf("Get baris terjepit bawah: %v", err)
	}
	if d2.StatusCode != 500 {
		t.Errorf("status tersimpan = %d, mau 500 (terjepit dari 99)", d2.StatusCode)
	}

	// Kontrol: status tepi sah tidak berubah.
	rec3 := sampleRecord()
	rec3.StatusCode = 599
	id3, createdAt3, err := r.Insert(ctx, rec3)
	if err != nil {
		t.Fatalf("Insert status 599 (kontrol): %v", err)
	}
	d3, err := r.Get(ctx, id3, createdAt3)
	if err != nil {
		t.Fatalf("Get baris kontrol: %v", err)
	}
	if d3.StatusCode != 599 {
		t.Errorf("status kontrol tersimpan = %d, mau 599", d3.StatusCode)
	}
}
