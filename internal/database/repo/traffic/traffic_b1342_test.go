package traffic

// Spek pengunci Batch #36 Unit 2 (B-1342, sisi repo), diadaptasi dari tes
// kandidat Putaran Bersih Logika #36 (K36-09 sisi repo): Payload adalah
// satu-satunya pembaca traffic yang mengikat created_at secara literal —
// Get/Events menoleransi waktu nol sebagai "tanpa batas", Payload mencari
// baris bertanda tahun 1 dan selalu menjawab tidak ditemukan.

import (
	"encoding/json"
	"testing"
	"time"
)

func TestB1342PayloadTanpaCreatedAtMenemukanPayload(t *testing.T) {
	ctx, _, r := testEnv(t)

	id, createdAt, err := r.Insert(ctx, sampleRecord())
	if err != nil {
		t.Fatalf("Insert: %v", err)
	}
	payload := Payload{
		RequestHeaders:  json.RawMessage(`{"content-type":"application/json"}`),
		RequestBody:     json.RawMessage(`{"model":"gpt-5","messages":[]}`),
		ResponseHeaders: json.RawMessage(`{"content-type":"application/json"}`),
		ResponseBody:    json.RawMessage(`{"choices":[]}`),
		SizeBytes:       128,
	}
	if err := r.SavePayload(ctx, id, createdAt, payload); err != nil {
		t.Fatalf("SavePayload: %v", err)
	}
	// Kontrol: dengan createdAt yang benar payload ketemu.
	if _, err := r.Payload(ctx, id, createdAt); err != nil {
		t.Fatalf("kontrol Payload(createdAt benar): %v", err)
	}

	got, err := r.Payload(ctx, id, time.Time{})
	if err != nil {
		t.Errorf("Payload(createdAt nol) = err %v, mau payload yang ada ditemukan seperti Get/Events memperlakukan nol sebagai tanpa batas", err)
	} else if got.SizeBytes != payload.SizeBytes {
		t.Errorf("Payload(createdAt nol) SizeBytes = %d, mau %d", got.SizeBytes, payload.SizeBytes)
	}
}
