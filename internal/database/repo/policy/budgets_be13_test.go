package policy

// Uji pengunci BE-13 (issue #49): UpdateBudget yang menaikkan limit_usd
// atau mengubah alert_threshold_pct harus menghidupkan kembali penanda
// peringatan (alerted_at / exceeded_alerted_at) bila pemakaian saat ini
// kembali berada di bawah ambang/limit baru. Tanpa ini, peringatan ambang
// dan pelampauan mati permanen sesudah operator menaikkan pagu.

import (
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

func TestBE13UpdateBudgetMenghidupkanLagiPenandaPeringatan(t *testing.T) {
	ctx, r := newRepo(t)
	b, err := r.CreateBudget(ctx, CreateBudgetParams{
		Name: "be13", Scope: ScopeGlobal, Period: PeriodMonthly,
		LimitUSD: upstream.MustParseUSD("10"), AlertThresholdPct: 80,
	})
	if err != nil {
		t.Fatalf("CreateBudget: %v", err)
	}
	// Habiskan sampai limit: spent = 10 (100%).
	if _, err := r.AddSpend(ctx, []Target{{Scope: ScopeGlobal}}, upstream.MustParseUSD("10")); err != nil {
		t.Fatalf("AddSpend: %v", err)
	}
	// Kedua penanda terpicu.
	if ok, err := r.MarkThresholdAlerted(ctx, b.ID); err != nil || !ok {
		t.Fatalf("MarkThresholdAlerted = (%v, %v), mau (true, nil)", ok, err)
	}
	if ok, err := r.MarkExceededAlerted(ctx, b.ID); err != nil || !ok {
		t.Fatalf("MarkExceededAlerted = (%v, %v), mau (true, nil)", ok, err)
	}

	// Naikkan limit ke 100: spent 10 kini di bawah ambang baru (80) dan
	// limit baru (100) — kedua penanda harus bersih kembali.
	limit100 := upstream.MustParseUSD("100")
	sesudah, err := r.UpdateBudget(ctx, b.ID, UpdateBudgetParams{LimitUSD: &limit100})
	if err != nil {
		t.Fatalf("UpdateBudget limit 100: %v", err)
	}
	if sesudah.AlertedAt != nil {
		t.Errorf("alerted_at sesudah limit naik = %v, mau nil (spent 10 < ambang 80)", sesudah.AlertedAt)
	}
	if sesudah.ExceededAlertedAt != nil {
		t.Errorf("exceeded_alerted_at sesudah limit naik = %v, mau nil (spent 10 < limit 100)", sesudah.ExceededAlertedAt)
	}
	// Dan peringatan benar-benar bisa terpicu lagi: tambah spent ke 85
	// (di atas ambang 80), penanda ambang harus bisa diklaim ulang.
	if _, err := r.AddSpend(ctx, []Target{{Scope: ScopeGlobal}}, upstream.MustParseUSD("75")); err != nil {
		t.Fatalf("AddSpend kedua: %v", err)
	}
	if ok, err := r.MarkThresholdAlerted(ctx, b.ID); err != nil || !ok {
		t.Fatalf("MarkThresholdAlerted ulang = (%v, %v), mau (true, nil)", ok, err)
	}
}

func TestBE13UpdateBudgetMempertahankanPenandaYangMasihBerlaku(t *testing.T) {
	ctx, r := newRepo(t)
	b, err := r.CreateBudget(ctx, CreateBudgetParams{
		Name: "be13b", Scope: ScopeGlobal, Period: PeriodMonthly,
		LimitUSD: upstream.MustParseUSD("10"), AlertThresholdPct: 80,
	})
	if err != nil {
		t.Fatalf("CreateBudget: %v", err)
	}
	if _, err := r.AddSpend(ctx, []Target{{Scope: ScopeGlobal}}, upstream.MustParseUSD("10")); err != nil {
		t.Fatalf("AddSpend: %v", err)
	}
	if ok, err := r.MarkThresholdAlerted(ctx, b.ID); err != nil || !ok {
		t.Fatalf("MarkThresholdAlerted = (%v, %v), mau (true, nil)", ok, err)
	}
	if ok, err := r.MarkExceededAlerted(ctx, b.ID); err != nil || !ok {
		t.Fatalf("MarkExceededAlerted = (%v, %v), mau (true, nil)", ok, err)
	}

	// Naikkan limit hanya ke 12: spent 10 masih di atas ambang baru
	// (80% x 12 = 9,6) tetapi di bawah limit baru — alerted_at DIPERTAHANKAN,
	// exceeded_alerted_at dibersihkan.
	limit12 := upstream.MustParseUSD("12")
	sesudah, err := r.UpdateBudget(ctx, b.ID, UpdateBudgetParams{LimitUSD: &limit12})
	if err != nil {
		t.Fatalf("UpdateBudget limit 12: %v", err)
	}
	if sesudah.AlertedAt == nil {
		t.Errorf("alerted_at terhapus padahal spent 10 masih >= ambang baru 9,6")
	}
	if sesudah.ExceededAlertedAt != nil {
		t.Errorf("exceeded_alerted_at = %v, mau nil (spent 10 < limit 12)", sesudah.ExceededAlertedAt)
	}

	// Perbarui nama saja (tanpa limit/ambang): penanda tidak disentuh.
	nama := "be13b-renamed"
	sesudah, err = r.UpdateBudget(ctx, b.ID, UpdateBudgetParams{Name: &nama})
	if err != nil {
		t.Fatalf("UpdateBudget nama: %v", err)
	}
	if sesudah.AlertedAt == nil {
		t.Errorf("alerted_at terhapus oleh pembaruan nama, mau tetap terisi")
	}
}

// Ronde 2 PR #54: mengubah ambang (atau menurunkan pagu) SAAT anggaran
// sedang terlampaui tidak boleh menghapus alerted_at — pemakaian tidak
// pernah turun di bawah ambang, jadi menghapusnya membuat peringatan
// ambang menembak dua kali bila pagu kemudian dinaikkan tipis melewati
// pemakaian. ShouldAlertThreshold menjawab false selama terlampaui,
// jadi mempertahankan penanda tidak menahan peringatan sah mana pun.
func TestBE13PenandaAmbangBertahanSaatTerlampaui(t *testing.T) {
	ctx, r := newRepo(t)
	b, err := r.CreateBudget(ctx, CreateBudgetParams{
		Name: "be13-terlampaui", Scope: ScopeGlobal, Period: PeriodMonthly,
		LimitUSD: upstream.MustParseUSD("10"), AlertThresholdPct: 80,
	})
	if err != nil {
		t.Fatalf("CreateBudget: %v", err)
	}
	if _, err := r.AddSpend(ctx, []Target{{Scope: ScopeGlobal}}, upstream.MustParseUSD("10")); err != nil {
		t.Fatalf("AddSpend: %v", err)
	}
	if ok, err := r.MarkThresholdAlerted(ctx, b.ID); err != nil || !ok {
		t.Fatalf("MarkThresholdAlerted = (%v, %v), mau (true, nil)", ok, err)
	}
	if ok, err := r.MarkExceededAlerted(ctx, b.ID); err != nil || !ok {
		t.Fatalf("MarkExceededAlerted = (%v, %v), mau (true, nil)", ok, err)
	}

	// Ubah ambang 80 → 70 saat spent == limit (terlampaui): kedua
	// penanda harus bertahan.
	pct70 := 70
	sesudah, err := r.UpdateBudget(ctx, b.ID, UpdateBudgetParams{AlertThresholdPct: &pct70})
	if err != nil {
		t.Fatalf("UpdateBudget pct 70: %v", err)
	}
	if sesudah.AlertedAt == nil {
		t.Error("alerted_at terhapus saat ambang diubah dalam keadaan terlampaui — peringatan ambang akan ganda (ronde 2 BE-13)")
	}
	if sesudah.ExceededAlertedAt == nil {
		t.Error("exceeded_alerted_at terhapus padahal spent masih == limit")
	}

	// Naikkan pagu tipis ke 12: spent 10 di atas ambang baru (70% x 12
	// = 8,4) dan di bawah limit — penanda ambang tetap bertahan,
	// penanda terlampaui bersih (spent < limit baru).
	limit12 := upstream.MustParseUSD("12")
	sesudah, err = r.UpdateBudget(ctx, b.ID, UpdateBudgetParams{LimitUSD: &limit12})
	if err != nil {
		t.Fatalf("UpdateBudget limit 12: %v", err)
	}
	if sesudah.AlertedAt == nil {
		t.Error("alerted_at terhapus sesudah pagu naik tipis — MarkThresholdAlerted akan mengklaim ulang peringatan yang sama")
	}
	if sesudah.ExceededAlertedAt != nil {
		t.Errorf("exceeded_alerted_at = %v, mau nil (spent 10 < limit 12)", sesudah.ExceededAlertedAt)
	}
	if ok, err := r.MarkThresholdAlerted(ctx, b.ID); err != nil || ok {
		t.Errorf("MarkThresholdAlerted = (%v, %v), mau (false, nil) — penanda masih terpasang", ok, err)
	}
}
