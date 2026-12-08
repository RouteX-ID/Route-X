package worker

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/observability"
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

// nilaiGaugeB1841 membaca satu gauge dari registry metrik; ada=false bila
// serinya tidak diterbitkan sama sekali (mis. sesudah DeleteLabelValues).
// Pola baca-registry langsung mengikuti kumpulkanSeriB1367 — tanpa
// prometheus/testutil.
func nilaiGaugeB1841(t *testing.T, m *observability.Metrics, namaMetrik, namaProvider string) (nilai float64, ada bool) {
	t.Helper()
	mfs, err := m.Registry().Gather()
	if err != nil {
		t.Fatalf("gather: %v", err)
	}
	for _, mf := range mfs {
		if mf.GetName() != namaMetrik {
			continue
		}
		for _, met := range mf.GetMetric() {
			for _, lp := range met.GetLabel() {
				if lp.GetName() == "provider" && lp.GetValue() == namaProvider {
					return met.GetGauge().GetValue(), true
				}
			}
		}
	}
	return 0, false
}

// TestCheckOneAdapterGagalGaugeLatensiHilang (B-1841 ronde 1 Neon): gauge
// Prometheus harus sejujur basis data — bila probe tidak pernah berjalan,
// serinya dihapus (bukan ditulis 0), sementara ProviderUp tetap tercatat 0.
func TestCheckOneAdapterGagalGaugeLatensiHilang(t *testing.T) {
	ctx := context.Background()
	p := buatProviderUjiB1841()
	src := &dummyProviderSource{providers: []*upstream.Provider{p}}
	fac := &pabrikGagalB1841{galat: errors.New("kunci API penyedia tidak ditemukan")}
	m := observability.NewMetrics()
	job := NewHealthCheckerJob(nil, src, fac, nil, m, nil)

	job.checkOne(ctx, p)

	if _, ada := nilaiGaugeB1841(t, m, "routex_provider_health_latency_ms", "openai-utama"); ada {
		t.Error("seri gauge latensi masih ada, mau hilang (probe tidak pernah berjalan)")
	}
	if nilai, ada := nilaiGaugeB1841(t, m, "routex_provider_up", "openai-utama"); !ada || nilai != 0 {
		t.Errorf("gauge up = %v (ada=%v), mau 0 dan ada (kontrol: metrik tetap ditulis)", nilai, ada)
	}
}

// TestCheckOneProbeBerjalanGaugeLatensiTerukur (B-1841 ronde 1 Neon):
// bila probe berjalan, gauge mencatat nilai terukur apa adanya —
// termasuk 0 ms, yang tetap diterbitkan sebagai seri bernilai 0.
func TestCheckOneProbeBerjalanGaugeLatensiTerukur(t *testing.T) {
	kasus := []struct {
		nama    string
		sehat   bool
		latensi time.Duration
		mau     float64
	}{
		{"sehat 150 ms", true, 150 * time.Millisecond, 150},
		{"sehat 0 ms terukur", true, 0, 0},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			ctx := context.Background()
			p := buatProviderUjiB1841()
			src := &dummyProviderSource{providers: []*upstream.Provider{p}}
			adapter := &dummyProvider{name: "openai-utama", healthy: k.sehat, latency: k.latensi}
			fac := &dummyFactory{provider: adapter}
			m := observability.NewMetrics()
			job := NewHealthCheckerJob(nil, src, fac, nil, m, nil)

			job.checkOne(ctx, p)

			nilai, ada := nilaiGaugeB1841(t, m, "routex_provider_health_latency_ms", "openai-utama")
			if !ada {
				t.Fatalf("seri gauge latensi hilang, mau ada dengan nilai %v", k.mau)
			}
			if nilai != k.mau {
				t.Errorf("gauge latensi = %v, mau %v", nilai, k.mau)
			}
		})
	}
}
