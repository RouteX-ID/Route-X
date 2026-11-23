package policy

// Uji pengunci B-1286 (sisi repo): Unmark*Alerted adalah pasangan
// Mark*Alerted untuk jalur pengumuman yang gagal menerbitkan webhook
// sesudah mengklaim penanda. Kontraknya: membatalkan penanda yang
// terisi (true), no-op jujur atas penanda yang sudah kosong (false),
// dan penanda yang dibatalkan bisa diklaim ulang — itulah yang membuat
// pengumuman terbit ulang pada kesempatan berikutnya, bukan hilang.

import (
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

func TestB1286UnmarkMembatalkanDanBisaDiklaimUlang(t *testing.T) {
	ctx, r := newRepo(t)
	b, err := r.CreateBudget(ctx, CreateBudgetParams{
		Name: "b1286", Scope: ScopeGlobal, Period: PeriodMonthly,
		LimitUSD: upstream.MustParseUSD("10"), AlertThresholdPct: 80,
	})
	if err != nil {
		t.Fatalf("CreateBudget: %v", err)
	}

	// Ambang: klaim pertama menang, kedua kalah.
	if pertama, err := r.MarkThresholdAlerted(ctx, b.ID); err != nil || !pertama {
		t.Fatalf("MarkThresholdAlerted pertama = (%v, %v), mau (true, nil)", pertama, err)
	}
	if pertama, err := r.MarkThresholdAlerted(ctx, b.ID); err != nil || pertama {
		t.Fatalf("MarkThresholdAlerted kedua = (%v, %v), mau (false, nil)", pertama, err)
	}
	// Batalkan: penanda terisi → true; sesudahnya baris terbaca tak-bertanda.
	if batal, err := r.UnmarkThresholdAlerted(ctx, b.ID); err != nil || !batal {
		t.Fatalf("UnmarkThresholdAlerted = (%v, %v), mau (true, nil)", batal, err)
	}
	if batal, err := r.UnmarkThresholdAlerted(ctx, b.ID); err != nil || batal {
		t.Fatalf("UnmarkThresholdAlerted kedua = (%v, %v), mau (false, nil)", batal, err)
	}
	// Klaim ulang harus bisa: inilah terbit-ulang B-1286.
	if pertama, err := r.MarkThresholdAlerted(ctx, b.ID); err != nil || !pertama {
		t.Fatalf("MarkThresholdAlerted sesudah batal = (%v, %v), mau (true, nil)", pertama, err)
	}

	// Batas terlampaui: pola yang sama pada exceeded_alerted_at.
	if pertama, err := r.MarkExceededAlerted(ctx, b.ID); err != nil || !pertama {
		t.Fatalf("MarkExceededAlerted pertama = (%v, %v), mau (true, nil)", pertama, err)
	}
	if batal, err := r.UnmarkExceededAlerted(ctx, b.ID); err != nil || !batal {
		t.Fatalf("UnmarkExceededAlerted = (%v, %v), mau (true, nil)", batal, err)
	}
	if batal, err := r.UnmarkExceededAlerted(ctx, b.ID); err != nil || batal {
		t.Fatalf("UnmarkExceededAlerted kedua = (%v, %v), mau (false, nil)", batal, err)
	}
	if pertama, err := r.MarkExceededAlerted(ctx, b.ID); err != nil || !pertama {
		t.Fatalf("MarkExceededAlerted sesudah batal = (%v, %v), mau (true, nil)", pertama, err)
	}

	// Keadaan akhir terbaca dari ActiveBudgets: kedua penanda terisi lagi.
	aktif, err := r.ActiveBudgets(ctx)
	if err != nil {
		t.Fatalf("ActiveBudgets: %v", err)
	}
	for _, ab := range aktif {
		if ab.ID == b.ID {
			if ab.AlertedAt == nil || ab.ExceededAlertedAt == nil {
				t.Errorf("penanda akhir = (alerted %v, exceeded %v), mau keduanya terisi", ab.AlertedAt, ab.ExceededAlertedAt)
			}
			return
		}
	}
	t.Errorf("anggaran b1286 tidak ditemukan di ActiveBudgets")
}
