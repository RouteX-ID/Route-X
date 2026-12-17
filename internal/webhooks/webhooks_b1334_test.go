package webhooks

// Spek pengunci Batch #36 Unit 1 (B-1334 s/d B-1339), diadaptasi dari tes
// kandidat Putaran Bersih Logika #36 (K36-01 s/d K36-06). Setiap tes
// menyatakan perilaku yang seharusnya; di pohon pra-perbaikan tes-tes ini
// MERAH by assertion.

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/security"
)

func buatWebhookB1334(t *testing.T, r *Repo, cipher *security.Cipher, name, url string, events []string) *Webhook {
	t.Helper()
	wh, err := r.Create(context.Background(), CreateWebhookParams{
		Name:       name,
		URL:        url,
		Events:     events,
		RawSecret:  "whsec_b1334_rahasia_panjang",
		Cipher:     cipher,
		Enabled:    true,
		MaxRetries: 3,
		TimeoutMS:  10000,
	})
	if err != nil {
		t.Fatalf("buat webhook %q: %v", name, err)
	}
	return wh
}

func satuDeliveryB1335(t *testing.T, nama string) (*Repo, *Delivery) {
	t.Helper()
	pool, cipher := testPool(t)
	ctx := context.Background()
	r := NewRepo(pool)
	wh := buatWebhookB1334(t, r, cipher, nama, "https://example.com/hook", []string{"request.completed"})
	if _, err := r.Enqueue(ctx, "request.completed", map[string]any{"x": 1}); err != nil {
		t.Fatalf("enqueue: %v", err)
	}
	items, _, err := r.ListDeliveries(ctx, wh.ID, repo.Page{Limit: 10})
	if err != nil || len(items) != 1 {
		t.Fatalf("list deliveries: err=%v n=%d", err, len(items))
	}
	return r, items[0]
}

// B-1334: cursor ListDeliveries yang tidak sah tidak boleh ditelan diam-diam
// menjadi halaman pertama; repo paginasi lain (traffic, identity audit)
// menolaknya dengan ErrInvalidCursor.
func TestB1334CursorDeliveriesTidakSahHarusError(t *testing.T) {
	pool, cipher := testPool(t)
	ctx := context.Background()
	r := NewRepo(pool)
	wh := buatWebhookB1334(t, r, cipher, "b1334-cursor", "https://example.com/hook", []string{"request.completed"})
	if _, err := r.Enqueue(ctx, "request.completed", map[string]any{"x": 1}); err != nil {
		t.Fatalf("enqueue: %v", err)
	}

	for _, cursor := range []string{"sampah-bukan-angka", "2xyz", "-5", "0"} {
		items, _, err := r.ListDeliveries(ctx, wh.ID, repo.Page{Cursor: cursor})
		if err == nil {
			t.Fatalf("cursor %q diterima diam-diam: err=nil, %d item dikembalikan; mau ErrInvalidCursor", cursor, len(items))
		}
		if !errors.Is(err, ErrInvalidCursor) {
			t.Fatalf("cursor %q: err = %v, mau ErrInvalidCursor", cursor, err)
		}
	}
}

// B-1335: RecordFailure menulis dua tabel; tanpa transaksi kegagalan langkah
// kedua meninggalkan delivery berubah sementara induk tidak.
func TestB1335RecordFailureHarusAtomik(t *testing.T) {
	r, d := satuDeliveryB1335(t, "b1335-atomik-gagal")
	ctx := context.Background()

	err := r.RecordFailure(ctx, d.ID, "bukan-uuid-sama-sekali", d.ClaimToken(), 1, 3, time.Now().Add(time.Minute), nil, "gagal uji")
	if err == nil {
		t.Fatalf("RecordFailure dengan webhookID bukan UUID harus gagal di langkah induk")
	}
	sesudah, err := r.GetDelivery(ctx, d.ID)
	if err != nil {
		t.Fatalf("get delivery: %v", err)
	}
	if sesudah.Status != StatusPending || sesudah.AttemptCount != 0 {
		t.Fatalf("RecordFailure TIDAK atomik: operasi gagal tetapi delivery berubah menjadi status=%q attempt=%d (mau tetap pending/0)",
			sesudah.Status, sesudah.AttemptCount)
	}
}

// B-1335: RecordAbandoned punya cacat yang sama persis.
func TestB1335RecordAbandonedHarusAtomik(t *testing.T) {
	r, d := satuDeliveryB1335(t, "b1335-atomik-tinggal")
	ctx := context.Background()

	err := r.RecordAbandoned(ctx, d.ID, "bukan-uuid-sama-sekali", d.ClaimToken(), 1, "ditinggalkan uji")
	if err == nil {
		t.Fatalf("RecordAbandoned dengan webhookID bukan UUID harus gagal di langkah induk")
	}
	sesudah, err := r.GetDelivery(ctx, d.ID)
	if err != nil {
		t.Fatalf("get delivery: %v", err)
	}
	if sesudah.Status != StatusPending || sesudah.AttemptCount != 0 {
		t.Fatalf("RecordAbandoned TIDAK atomik: operasi gagal tetapi delivery berubah menjadi status=%q attempt=%d (mau tetap pending/0)",
			sesudah.Status, sesudah.AttemptCount)
	}
}

// B-1336: Update tidak boleh menerima RawSecret spasi-saja sebagai rotasi
// sah; Create menolaknya eksplisit (V-WH-04).
func TestB1336UpdateSecretSpasiSajaHarusDitolak(t *testing.T) {
	pool, cipher := testPool(t)
	ctx := context.Background()
	r := NewRepo(pool)
	wh := buatWebhookB1334(t, r, cipher, "b1336-secret-spasi", "https://example.com/hook", []string{"request.completed"})

	_, err := r.Update(ctx, wh.ID, UpdateWebhookParams{RawSecret: "    ", Cipher: cipher})
	if err == nil {
		t.Fatalf("Update menerima secret spasi-saja sebagai rotasi sah; mau ditolak seperti Create")
	}
}

// B-1337: events duplikat tidak boleh tersimpan mentah (pola B-1301).
func TestB1337EventsDuplikatHarusDidedupe(t *testing.T) {
	pool, cipher := testPool(t)
	ctx := context.Background()
	r := NewRepo(pool)
	wh := buatWebhookB1334(t, r, cipher, "b1337-dup", "https://example.com/hook",
		[]string{"request.completed", "request.completed", "request.failed"})

	segar, err := r.Get(ctx, wh.ID)
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	if len(segar.Events) != 2 {
		t.Fatalf("events duplikat tersimpan mentah: %v (len=%d), mau 2 entri unik", segar.Events, len(segar.Events))
	}

	baru := []string{"request.failed", "request.failed", "budget.exceeded"}
	if _, err := r.Update(ctx, wh.ID, UpdateWebhookParams{Events: baru}); err != nil {
		t.Fatalf("update events: %v", err)
	}
	segar, err = r.Get(ctx, wh.ID)
	if err != nil {
		t.Fatalf("get sesudah update: %v", err)
	}
	if len(segar.Events) != 2 {
		t.Fatalf("events duplikat tersimpan mentah lewat Update: %v (len=%d), mau 2 entri unik", segar.Events, len(segar.Events))
	}
}

// B-1338: nama yang diperiksa terpangkas harus disimpan terpangkas juga,
// di Create maupun di Update (asimetri B-1322).
func TestB1338NamaHarusDisimpanTerpangkas(t *testing.T) {
	pool, cipher := testPool(t)
	ctx := context.Background()
	r := NewRepo(pool)
	wh := buatWebhookB1334(t, r, cipher, "  b1338-spasi  ", "https://example.com/hook", []string{"request.completed"})

	segar, err := r.Get(ctx, wh.ID)
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	if segar.Name != "b1338-spasi" {
		t.Fatalf("nama tersimpan tidak terpangkas: %q, mau %q", segar.Name, "b1338-spasi")
	}

	namaBaru := "  b1338-spasi-baru  "
	if _, err := r.Update(ctx, wh.ID, UpdateWebhookParams{Name: &namaBaru}); err != nil {
		t.Fatalf("update nama: %v", err)
	}
	segar, err = r.Get(ctx, wh.ID)
	if err != nil {
		t.Fatalf("get sesudah update: %v", err)
	}
	if segar.Name != "b1338-spasi-baru" {
		t.Fatalf("nama hasil Update tidak terpangkas: %q, mau %q", segar.Name, "b1338-spasi-baru")
	}
}

// B-1339: field teks pemanggil wajib berbatas ukuran (pola B-1321) — URL
// 1 MiB tidak boleh diterima Create maupun Update.
func TestB1339FieldTeksRaksasaHarusDitolak(t *testing.T) {
	pool, cipher := testPool(t)
	ctx := context.Background()
	r := NewRepo(pool)
	urlRaksasa := "https://example.com/" + strings.Repeat("a", 1<<20)

	_, err := r.Create(ctx, CreateWebhookParams{
		Name:       "b1339-raksasa",
		URL:        urlRaksasa,
		Events:     []string{"request.completed"},
		RawSecret:  "whsec_b1334_rahasia_panjang",
		Cipher:     cipher,
		Enabled:    true,
		MaxRetries: 3,
		TimeoutMS:  10000,
	})
	if err == nil {
		t.Fatalf("Create menerima URL sebesar %d byte tanpa satu pun batas ukuran; mau ditolak", len(urlRaksasa))
	}

	wh := buatWebhookB1334(t, r, cipher, "b1339-normal", "https://example.com/hook", []string{"request.completed"})
	if _, err := r.Update(ctx, wh.ID, UpdateWebhookParams{URL: &urlRaksasa}); err == nil {
		t.Fatalf("Update menerima URL sebesar %d byte tanpa satu pun batas ukuran; mau ditolak", len(urlRaksasa))
	}
	namaRaksasa := strings.Repeat("n", 2000)
	if _, err := r.Update(ctx, wh.ID, UpdateWebhookParams{Name: &namaRaksasa}); err == nil {
		t.Fatalf("Update menerima Name sebesar %d byte tanpa satu pun batas ukuran; mau ditolak", len(namaRaksasa))
	}
}
