package apikey

// Spek pengunci B-1417 (Putaran #37 K37-51): dedupeScopeLimits /
// dedupeScopeTokenLimits (B-1298) tidak boleh membuang batas yang LEBIH
// KETAT milik entri duplikat (Scope, ID) yang sama. Duplikat digabungkan
// dengan mempertahankan, per field, batas positif terkecil; field tak
// terbatas (<= 0) pada satu entri tidak melonggarkan batas positif entri
// lain. Adaptasi tes bukti pb37wf_test.go pekerja F.

import (
	"context"
	"testing"
)

func TestB1417DedupeMelemparBatasLebihKetat(t *testing.T) {
	env := newLimiterEnv(t)
	ctx := context.Background()

	scopes := []ScopeLimits{
		{Scope: ScopeAPIKey, ID: testKeyID, Limits: Limits{RPM: 100}},
		{Scope: ScopeAPIKey, ID: testKeyID, Limits: Limits{RPM: 2}},
	}
	for i := 1; i <= 2; i++ {
		if d := env.limiter.AllowScopes(ctx, scopes); !d.Allowed {
			t.Fatalf("panggilan %d ditolak, mau lolos (kedua batas belum terlampaui)", i)
		}
	}
	d := env.limiter.AllowScopes(ctx, scopes)
	if !d.Allowed {
		return // batas ketat 2/min ditegakkan — perilaku yang diharapkan
	}
	t.Fatalf("panggilan ke-3 LOLOS padahal ada batas RPM=2 untuk cakupan+ID yang sama; dedupe membuang batas ketat (LimitValue terlapor=%d)", d.LimitValue)
}

// Urutan terbalik (ketat lebih dulu) harus menghasilkan penegakan yang sama.
func TestB1417DedupeBatasKetatUrutanTerbalik(t *testing.T) {
	env := newLimiterEnv(t)
	ctx := context.Background()

	scopes := []ScopeLimits{
		{Scope: ScopeAPIKey, ID: testKeyID, Limits: Limits{RPM: 2}},
		{Scope: ScopeAPIKey, ID: testKeyID, Limits: Limits{RPM: 100}},
	}
	for i := 1; i <= 2; i++ {
		if d := env.limiter.AllowScopes(ctx, scopes); !d.Allowed {
			t.Fatalf("panggilan %d ditolak, mau lolos", i)
		}
	}
	if d := env.limiter.AllowScopes(ctx, scopes); d.Allowed {
		t.Fatalf("panggilan ke-3 LOLOS padahal ada batas RPM=2; dedupe urutan terbalik melonggarkan batas (LimitValue terlapor=%d)", d.LimitValue)
	}
}

// Padanan token: duplikat dengan TPM lebih ketat harus menang.
func TestB1417DedupeTokenMelemparBatasLebihKetat(t *testing.T) {
	gabung := dedupeScopeTokenLimits([]ScopeTokenLimits{
		{Scope: ScopeAPIKey, ID: "k", Limits: TokenLimits{TPM: 1000, Daily: 5000}},
		{Scope: ScopeAPIKey, ID: "k", Limits: TokenLimits{TPM: 10}},
	})
	if len(gabung) != 1 {
		t.Fatalf("dedupe token menghasilkan %d entri, mau 1", len(gabung))
	}
	if gabung[0].Limits.TPM != 10 {
		t.Errorf("TPM tergabung = %d, mau 10 (yang lebih ketat)", gabung[0].Limits.TPM)
	}
	if gabung[0].Limits.Daily != 5000 {
		t.Errorf("Daily tergabung = %d, mau 5000 (satu-satunya batas positif; entri kedua tak terbatas pada field ini)", gabung[0].Limits.Daily)
	}
}

// Kontrol positif B-1298: duplikat yang BENAR-BENAR identik (batas sama)
// tetap dihitung satu kali — regresi ini harus tetap hijau.
func TestB1417DedupeIdentikKontrolB1298(t *testing.T) {
	env := newLimiterEnv(t)
	ctx := context.Background()

	scopes := []ScopeLimits{
		{Scope: ScopeAPIKey, ID: testKeyID, Limits: Limits{RPM: 2}},
		{Scope: ScopeAPIKey, ID: testKeyID, Limits: Limits{RPM: 2}},
	}
	for i := 1; i <= 2; i++ {
		if d := env.limiter.AllowScopes(ctx, scopes); !d.Allowed {
			t.Fatalf("panggilan %d ditolak, mau lolos", i)
		}
	}
	if d := env.limiter.AllowScopes(ctx, scopes); d.Allowed {
		t.Fatal("kontrol B-1298 gagal: panggilan ke-3 lolos padahal RPM=2")
	}
}
