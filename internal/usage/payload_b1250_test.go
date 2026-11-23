package usage

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
)

// TestRecorderMenyimpanPayloadDenganKunciBaris adalah pengunci B-1250 di sisi
// pencatat: payload sebuah event disimpan dengan kunci (pk, created_at) yang
// DIKEMBALIKAN Insert untuk baris yang sama — kunci lain berarti payload
// yatim yang tidak akan pernah terbaca endpoint.
func TestRecorderMenyimpanPayloadDenganKunciBaris(t *testing.T) {
	r, store, _, _ := pencatatUji(t)

	ev := eventLengkap()
	ev.Payload = &traffic.Payload{
		RequestHeaders:  json.RawMessage(`{"Content-Type":"application/json"}`),
		RequestBody:     json.RawMessage(`{"model":"gpt-5"}`),
		ResponseHeaders: json.RawMessage(`{"Content-Type":"application/json"}`),
		ResponseBody:    json.RawMessage(`{"choices":[]}`),
		SizeBytes:       42,
	}
	r.Record(context.Background(), ev)
	tutup(t, r)

	pls := store.semuaPayload()
	if len(pls) != 1 {
		t.Fatalf("SavePayload terpanggil %d kali, mau 1", len(pls))
	}
	if pls[0].pk != "pk-1" {
		t.Errorf("pk payload = %q, mau pk-1 (kunci baris dari Insert)", pls[0].pk)
	}
	if !pls[0].createdAt.Equal(time.Unix(1_760_000_000, 0).UTC()) {
		t.Errorf("created_at payload = %v, mau created_at baris dari Insert", pls[0].createdAt)
	}
	if string(pls[0].payload.RequestBody) != `{"model":"gpt-5"}` || pls[0].payload.SizeBytes != 42 {
		t.Errorf("payload tersimpan berubah: %+v", pls[0].payload)
	}
}

// TestRecorderTanpaPayloadTidakMenyimpan menjaga keadaan lama: event tanpa
// tangkapan badan tidak menghasilkan baris payload.
func TestRecorderTanpaPayloadTidakMenyimpan(t *testing.T) {
	r, store, _, _ := pencatatUji(t)

	r.Record(context.Background(), eventLengkap())
	tutup(t, r)

	if pls := store.semuaPayload(); len(pls) != 0 {
		t.Errorf("SavePayload terpanggil %d kali untuk event tanpa payload, mau 0", len(pls))
	}
}

// TestRecorderKegagalanPayloadTidakMenggagalkanCatatan: payload murni
// diagnostik — kegagalan menyimpannya tidak boleh mengubah hasil catatan
// pemakaian (baris tetap tertulis, anggaran tetap naik).
func TestRecorderKegagalanPayloadTidakMenggagalkanCatatan(t *testing.T) {
	r, store, spend, _ := pencatatUji(t)
	store.errPayload = errors.New("request_payloads tidak tersedia")

	ev := eventLengkap()
	ev.Payload = &traffic.Payload{RequestBody: json.RawMessage(`{}`), SizeBytes: 2}
	r.Record(context.Background(), ev)
	tutup(t, r)

	if baris := store.semua(); len(baris) != 1 {
		t.Fatalf("baris tertulis = %d, mau 1 walau payload gagal", len(baris))
	}
	if total := spend.total(); len(total) != 1 {
		t.Errorf("AddSpend terpanggil %d kali, mau 1 walau payload gagal", len(total))
	}
}
