package gateway

// Uji pengunci B-1251: penolakan anggaran dari pra-cek ESTIMASI tidak boleh
// lagi dilaporkan sebagai "anggaran sudah habis". Dua keadaan — belanja $0
// dengan estimasi besar vs anggaran sungguh habis — harus menghasilkan dua
// galat yang terbedakan (kode + redaksi), tanpa melonggarkan penegakannya
// (keduanya tetap 402) dan tanpa membocorkan angka anggaran ke pesan klien.

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

func anggaranGuardUji(limit, spent string) *sumberKebijakan {
	return &sumberKebijakan{budgets: []*policy.Budget{{
		ID: "b1", Name: "anggaran uji", Scope: policy.ScopeGlobal, Period: policy.PeriodMonthly,
		LimitUSD: upstream.MustParseUSD(limit), SpentUSD: upstream.MustParseUSD(spent),
		ActionOnExceed: policy.ActionBlock, AlertThresholdPct: 80, Enabled: true,
	}}}
}

// Skenario temuan Tahap 1: batas $0.001, belanja $0, estimasi terburuk $0.008.
func TestB1251BelanjaNolEstimasiBesarBukanHabis(t *testing.T) {
	g := guardUji(t, anggaranGuardUji("0.001", "0"))

	rj, _ := g.PeriksaAnggaranDenganReservasi(context.Background(), nil, upstream.MustParseUSD("0.008"))
	if rj == nil {
		t.Fatal("penolakan nil, mau 402 estimasi")
	}
	if rj.Status != http.StatusPaymentRequired {
		t.Errorf("status = %d, mau 402 (penegakan tidak boleh melonggar)", rj.Status)
	}
	if rj.Code != CodeBudgetEstimateExceeds {
		t.Errorf("code = %q, mau %q", rj.Code, CodeBudgetEstimateExceeds)
	}
	if !strings.Contains(rj.Message, "estimasi") {
		t.Errorf("pesan tidak menyebut estimasi: %q", rj.Message)
	}
	if strings.Contains(rj.Message, "sudah habis") {
		t.Errorf("pesan estimasi masih mengklaim sudah habis: %q", rj.Message)
	}
	// Kunci privasi yang sama dengan TestAnggaranHabisJadi402: angka anggaran
	// tidak dikirim ke pemegang kunci.
	if strings.ContainsAny(rj.Message, "$") || strings.Contains(rj.Message, "0.008") {
		t.Errorf("pesan membocorkan angka anggaran: %q", rj.Message)
	}
}

func TestB1251AnggaranSungguhHabisTetapBudgetExceeded(t *testing.T) {
	g := guardUji(t, anggaranGuardUji("0.001", "0.001"))

	rj := g.PeriksaAnggaran(context.Background(), nil)
	if rj == nil {
		t.Fatal("penolakan nil, mau 402 habis")
	}
	if rj.Code != CodeBudgetExceeded {
		t.Errorf("code = %q, mau %q", rj.Code, CodeBudgetExceeded)
	}
	if !strings.Contains(rj.Message, "sudah habis") {
		t.Errorf("pesan habis kehilangan frasa 'sudah habis': %q", rj.Message)
	}
}

func TestB1251HabisLewatJalurReservasiTetapBentukHabis(t *testing.T) {
	// Pemakaian tercatat sudah melewati batas: walau penolakan datang dari
	// jalur reservasi, sebab sebenarnya adalah anggaran habis — bentuk
	// estimasi tidak boleh menutupi keadaan itu.
	g := guardUji(t, anggaranGuardUji("0.001", "0.002"))

	rj, _ := g.PeriksaAnggaranDenganReservasi(context.Background(), nil, upstream.MustParseUSD("0.008"))
	if rj == nil {
		t.Fatal("penolakan nil, mau 402 habis")
	}
	if rj.Code != CodeBudgetExceeded {
		t.Errorf("code = %q, mau %q", rj.Code, CodeBudgetExceeded)
	}
	if !strings.Contains(rj.Message, "sudah habis") {
		t.Errorf("pesan = %q, mau mengandung 'sudah habis'", rj.Message)
	}
}

func TestB1251DuaSkenarioTerbedakan(t *testing.T) {
	estimasi, _ := guardUji(t, anggaranGuardUji("0.001", "0")).
		PeriksaAnggaranDenganReservasi(context.Background(), nil, upstream.MustParseUSD("0.008"))
	habis := guardUji(t, anggaranGuardUji("0.001", "0.001")).
		PeriksaAnggaran(context.Background(), nil)
	if estimasi == nil || habis == nil {
		t.Fatal("salah satu skenario tidak menghasilkan penolakan")
	}
	if estimasi.Code == habis.Code {
		t.Errorf("kode kedua skenario sama (%q) — tidak terbedakan", estimasi.Code)
	}
	if estimasi.Message == habis.Message {
		t.Errorf("pesan kedua skenario sama — tidak terbedakan: %q", estimasi.Message)
	}
}
