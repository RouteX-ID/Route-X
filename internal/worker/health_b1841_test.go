package worker

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/providers"
)

// pabrikGagalB1841 adalah ProviderFactory tiruan yang selalu gagal
// menyiapkan adapter — meniru provider yang konfigurasinya rusak
// sehingga probe tidak pernah berjalan.
type pabrikGagalB1841 struct{ galat error }

func (f *pabrikGagalB1841) ProviderFor(_ context.Context, _ *upstream.Provider) (providers.Provider, error) {
	return nil, f.galat
}

func buatProviderUjiB1841() *upstream.Provider {
	return &upstream.Provider{
		ID:        "p-b1841",
		Name:      "openai-utama",
		Enabled:   true,
		TimeoutMS: 5000,
	}
}

// TestCheckOneAdapterGagalLatensiNil (B-1841): bila factory.ProviderFor
// gagal, probe tidak pernah berjalan — LatencyMS yang dicatat harus nil
// (API last_latency_ms = null), bukan &0 yang tak terbedakan dari
// latensi terukur 0 ms.
func TestCheckOneAdapterGagalLatensiNil(t *testing.T) {
	ctx := context.Background()
	p := buatProviderUjiB1841()
	src := &dummyProviderSource{providers: []*upstream.Provider{p}}
	fac := &pabrikGagalB1841{galat: errors.New("kunci API penyedia tidak ditemukan")}
	job := NewHealthCheckerJob(nil, src, fac, nil, nil, nil)

	job.checkOne(ctx, p)

	src.mu.Lock()
	defer src.mu.Unlock()
	if len(src.reports) != 1 {
		t.Fatalf("jumlah laporan = %d, mau 1", len(src.reports))
	}
	laporan := src.reports[0]
	if laporan.Status != "unhealthy" {
		t.Errorf("status = %q, mau %q", laporan.Status, "unhealthy")
	}
	if laporan.LatencyMS != nil {
		t.Errorf("LatencyMS = %d, mau nil (probe tidak pernah berjalan)", *laporan.LatencyMS)
	}
	if laporan.ErrorKind == "" {
		t.Error("ErrorKind kosong, mau terisi (penyebab kegagalan adapter)")
	}
}

// TestCheckOneProbeBerjalanLatensiTerukur (B-1841): jalur probe yang
// benar-benar berjalan tidak berubah — latensi terukur tetap dicatat
// apa adanya sebagai non-nil.
func TestCheckOneProbeBerjalanLatensiTerukur(t *testing.T) {
	ctx := context.Background()
	p := buatProviderUjiB1841()
	src := &dummyProviderSource{providers: []*upstream.Provider{p}}
	adapter := &dummyProvider{name: "openai-utama", healthy: true, latency: 150 * time.Millisecond}
	fac := &dummyFactory{provider: adapter}
	job := NewHealthCheckerJob(nil, src, fac, nil, nil, nil)

	job.checkOne(ctx, p)

	src.mu.Lock()
	defer src.mu.Unlock()
	if len(src.reports) != 1 {
		t.Fatalf("jumlah laporan = %d, mau 1", len(src.reports))
	}
	laporan := src.reports[0]
	if laporan.Status != "healthy" {
		t.Errorf("status = %q, mau %q", laporan.Status, "healthy")
	}
	if laporan.LatencyMS == nil {
		t.Fatal("LatencyMS = nil, mau non-nil (probe berjalan, 150 ms terukur)")
	}
	if *laporan.LatencyMS != 150 {
		t.Errorf("LatencyMS = %d, mau 150", *laporan.LatencyMS)
	}
}

// TestCheckOneProbeBerjalanLatensiNolTerukur (B-1841): latensi terukur
// 0 ms adalah nilai sah yang TETAP dicatat sebagai &0 — bedakan dari
// nil (tidak terukur). Inilah pembeda yang diperbaiki B-1841.
func TestCheckOneProbeBerjalanLatensiNolTerukur(t *testing.T) {
	ctx := context.Background()
	p := buatProviderUjiB1841()
	src := &dummyProviderSource{providers: []*upstream.Provider{p}}
	adapter := &dummyProvider{name: "openai-utama", healthy: true, latency: 0}
	fac := &dummyFactory{provider: adapter}
	job := NewHealthCheckerJob(nil, src, fac, nil, nil, nil)

	job.checkOne(ctx, p)

	src.mu.Lock()
	defer src.mu.Unlock()
	if len(src.reports) != 1 {
		t.Fatalf("jumlah laporan = %d, mau 1", len(src.reports))
	}
	laporan := src.reports[0]
	if laporan.LatencyMS == nil {
		t.Fatal("LatencyMS = nil, mau &0 (probe berjalan dan mengukur 0 ms)")
	}
	if *laporan.LatencyMS != 0 {
		t.Errorf("LatencyMS = %d, mau 0", *laporan.LatencyMS)
	}
}

// TestCheckOneProbeGagalBerjalanLatensiTetapTerukur (B-1841): probe yang
// berjalan lalu gagal (mis. timeout) tetap mencatat latensi yang
// terukurnya — hanya kegagalan menyiapkan adapter yang menghasilkan nil.
func TestCheckOneProbeGagalBerjalanLatensiTetapTerukur(t *testing.T) {
	ctx := context.Background()
	p := buatProviderUjiB1841()
	src := &dummyProviderSource{providers: []*upstream.Provider{p}}
	adapter := &dummyProvider{
		name:    "openai-utama",
		healthy: false,
		latency: 250 * time.Millisecond,
		errKind: providers.ErrKindTimeout,
		errMsg:  "batas waktu probe terlampaui",
	}
	fac := &dummyFactory{provider: adapter}
	job := NewHealthCheckerJob(nil, src, fac, nil, nil, nil)

	job.checkOne(ctx, p)

	src.mu.Lock()
	defer src.mu.Unlock()
	if len(src.reports) != 1 {
		t.Fatalf("jumlah laporan = %d, mau 1", len(src.reports))
	}
	laporan := src.reports[0]
	if laporan.Status != "unhealthy" {
		t.Errorf("status = %q, mau %q", laporan.Status, "unhealthy")
	}
	if laporan.LatencyMS == nil {
		t.Fatal("LatencyMS = nil, mau non-nil (probe berjalan 250 ms lalu gagal)")
	}
	if *laporan.LatencyMS != 250 {
		t.Errorf("LatencyMS = %d, mau 250", *laporan.LatencyMS)
	}
}
