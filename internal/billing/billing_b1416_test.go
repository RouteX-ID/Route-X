package billing

// Spek pengunci B-1416 (Putaran #37 K37-50): Enforcer.Check harus membuka
// dengan dedupeTarget seperti Tahan (B-1289), supaya target identik ganda
// tidak menggandakan entri Verdict.Alerts untuk anggaran yang sama.
// Adaptasi tes bukti pb37wf_test.go pekerja F.

import (
	"context"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
)

func TestB1416CheckTargetGandaAlertsTidakGanda(t *testing.T) {
	// Anggaran pada 85% dari batas: ShouldAlertThreshold true, belum blokir.
	src := &sumber{budgets: []*policy.Budget{
		anggaran("key-1", policy.ScopeAPIKey, "key-1", "100", "85", nil),
	}}
	e := NewEnforcer(src, nil)

	target := policy.Target{Scope: policy.ScopeAPIKey, ID: "key-1"}
	v := e.Check(context.Background(), []policy.Target{target, target})
	if len(v.Alerts) != 1 {
		t.Fatalf("Check dengan target identik ganda menghasilkan %d entri Alerts untuk SATU anggaran yang sama, mau 1", len(v.Alerts))
	}
}

// Kontrol positif: target tunggal menghasilkan tepat satu Alerts.
func TestB1416CheckTargetTunggalKontrol(t *testing.T) {
	src := &sumber{budgets: []*policy.Budget{
		anggaran("key-1", policy.ScopeAPIKey, "key-1", "100", "85", nil),
	}}
	e := NewEnforcer(src, nil)

	v := e.Check(context.Background(), []policy.Target{{Scope: policy.ScopeAPIKey, ID: "key-1"}})
	if len(v.Alerts) != 1 {
		t.Fatalf("kontrol: Check target tunggal Alerts = %d, mau 1", len(v.Alerts))
	}
}
