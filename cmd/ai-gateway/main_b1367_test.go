package main

// Spek pengunci B-1367 (Putaran #37 K37-01) untuk sisi penulis gauge:
// labelGaugeBreaker memetakan ID provider ke NAMA-nya untuk label
// routex_circuit_breaker_state, dengan fallback ID bila resolusi gagal —
// meniru pemetaan ID→nama ProviderAvailability di internal/usage.
// Pembersihan serinya dikunci di internal/worker
// (TestB1367BreakerStateDibersihkanDanBerlabelNama).

import (
	"context"
	"errors"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

type pencariNamaPalsu struct {
	p   *upstream.Provider
	err error
}

func (f pencariNamaPalsu) Get(context.Context, string) (*upstream.Provider, error) {
	return f.p, f.err
}

func TestB1367LabelGaugeBreakerMemakaiNama(t *testing.T) {
	const id = "11111111-2222-3333-4444-555555555555"
	ctx := context.Background()

	if got := labelGaugeBreaker(ctx, pencariNamaPalsu{p: &upstream.Provider{ID: id, Name: "penyedia-uji"}}, id); got != "penyedia-uji" {
		t.Errorf("label = %q, mau nama provider %q", got, "penyedia-uji")
	}
	// Fallback: repo gagal / provider hilang → ID, supaya transisi tetap
	// tercatat (seri berkunci ID dibersihkan health job lewat ID-nya).
	if got := labelGaugeBreaker(ctx, pencariNamaPalsu{err: errors.New("tidak ditemukan")}, id); got != id {
		t.Errorf("label saat repo gagal = %q, mau fallback ID %q", got, id)
	}
	// Fallback: nama kosong → ID (baris sangat lama; sama seperti usage index).
	if got := labelGaugeBreaker(ctx, pencariNamaPalsu{p: &upstream.Provider{ID: id}}, id); got != id {
		t.Errorf("label saat nama kosong = %q, mau fallback ID %q", got, id)
	}
	// Fallback: pencari nil → ID.
	if got := labelGaugeBreaker(ctx, nil, id); got != id {
		t.Errorf("label saat pencari nil = %q, mau fallback ID %q", got, id)
	}
}
