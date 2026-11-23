package traffic

// Spek pengunci sisi basis data untuk B-1324: jenis event attempt_skipped
// harus benar-benar bisa ditulis ke request_events — kosakata Go dan
// constraint request_events_kind_valid (migrasi 0028) tidak boleh berpisah.
// Tanpa tes ini, pemetaan timeline di internal/usage bisa menghasilkan
// kind yang ditolak constraint dan baris timeline gagal ditulis senyap di
// jalur best-effort pencatatan.

import "testing"

func TestB1324AttemptSkippedBisaDitulis(t *testing.T) {
	ctx, _, r := testEnv(t)

	id, createdAt, err := r.Insert(ctx, sampleRecord())
	if err != nil {
		t.Fatalf("Insert: %v", err)
	}

	events := []Event{
		{Seq: 1, Kind: EventAttemptSkipped, ProviderName: ptr("openai"),
			ErrorMessage: ptr("model kandidat sudah ditolak invalid_request pada permintaan ini")},
		{Seq: 2, Kind: EventRateLimited, ProviderName: ptr("anthropic"),
			ErrorKind: ptr("rate_limit"), ErrorMessage: ptr("kuota Antigravity terbukti habis")},
	}
	if err := r.AppendEvents(ctx, id, createdAt, events); err != nil {
		t.Fatalf("AppendEvents dengan attempt_skipped: %v", err)
	}

	got, err := r.Events(ctx, id, createdAt)
	if err != nil {
		t.Fatalf("Events: %v", err)
	}
	if len(got) != len(events) {
		t.Fatalf("jumlah event = %d, mau %d", len(got), len(events))
	}
	for i, e := range got {
		if e.Kind != events[i].Kind {
			t.Errorf("event %d kind = %q, mau %q", i, e.Kind, events[i].Kind)
		}
	}
}
