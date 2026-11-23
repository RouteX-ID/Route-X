package worker

// Spek pengunci B-1367 (Putaran #37 K37-01): gauge
// routex_circuit_breaker_state (a) berlabel NAMA provider seperti keluarga
// metrik provider lain, bukan UUID; dan (b) serinya ikut dibersihkan oleh
// bersihkanSeriProviderHilang saat provider hilang — termasuk seri warisan
// berkunci UUID yang sempat diterbitkan listener lama / jalur fallback.
//
// Adaptasi dari tes bukti pb37_lapis1_test.go: klaim label pada tes bukti
// memasang seri langsung dengan UUID lalu menuntut label nama — bentuk itu
// tidak bisa lulus oleh perbaikan produksi mana pun, karena penulis
// produksinya adalah listener di cmd/ai-gateway. Di sini seri dipasang
// dengan nama (persis perilaku listener sesudah perbaikan; resolusinya
// sendiri dikunci TestB1367LabelGaugeBreakerMemakaiNama di cmd/ai-gateway),
// dan seri warisan UUID dipasang sebagai seri kedua untuk klaim
// pembersihan.

import (
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/observability"
)

// kumpulkanSeriB1367 mengembalikan peta nama-metrik -> daftar nilai label
// "provider" dari seluruh seri yang terkumpul di registry.
func kumpulkanSeriB1367(t *testing.T, m *observability.Metrics) map[string][]string {
	t.Helper()
	mfs, err := m.Registry().Gather()
	if err != nil {
		t.Fatalf("gather: %v", err)
	}
	keluar := make(map[string][]string)
	for _, mf := range mfs {
		for _, met := range mf.GetMetric() {
			for _, lp := range met.GetLabel() {
				if lp.GetName() == "provider" {
					keluar[mf.GetName()] = append(keluar[mf.GetName()], lp.GetValue())
				}
			}
		}
	}
	return keluar
}

func TestB1367BreakerStateDibersihkanDanBerlabelNama(t *testing.T) {
	m := observability.NewMetrics()
	job := &HealthCheckerJob{
		metrics:          m,
		namaSeriTerakhir: make(map[string]struct{}),
	}
	penyedia := &upstream.Provider{
		ID:      "11111111-2222-3333-4444-555555555555",
		Name:    "penyedia-uji",
		Enabled: true,
	}

	// Putaran 1: provider ada. Seri dipasang seperti produksi sesudah
	// perbaikan: ProviderUp berkunci nama, CircuitBreaker berkunci nama
	// (listener), plus satu seri warisan CircuitBreaker berkunci UUID.
	job.bersihkanSeriProviderHilang([]*upstream.Provider{penyedia})
	m.ProviderUp.WithLabelValues(penyedia.Name).Set(1)
	m.CircuitBreaker.WithLabelValues(penyedia.Name, "model-uji").Set(2)
	m.CircuitBreaker.WithLabelValues(penyedia.ID, "model-warisan").Set(2)

	seri := kumpulkanSeriB1367(t, m)
	if len(seri["routex_provider_up"]) != 1 || len(seri["routex_circuit_breaker_state"]) != 2 {
		t.Fatalf("prasyarat: seri awal tidak terpasang seperti produksi: %v", seri)
	}

	// Putaran 2: provider dihapus dari daftar aktif.
	job.bersihkanSeriProviderHilang(nil)

	seri = kumpulkanSeriB1367(t, m)
	// Kontrol: seri ProviderUp memang terhapus oleh mekanisme ini.
	if sisa := seri["routex_provider_up"]; len(sisa) != 0 {
		t.Fatalf("kontrol gagal: routex_provider_up masih menyisakan seri %v sesudah provider hilang", sisa)
	}
	// Klaim 1 (hantu): seluruh seri breaker provider yang sama — bernama
	// maupun warisan UUID — harus ikut hilang.
	if sisa := seri["routex_circuit_breaker_state"]; len(sisa) != 0 {
		t.Errorf("routex_circuit_breaker_state meninggalkan seri hantu %v sesudah provider dihapus; mau 0 seri", sisa)
	}

	// Klaim 2 (label): seri breaker untuk provider yang hidup berlabel
	// NAMA provider (kunci join keluarga metrik provider), bukan UUID.
	m.CircuitBreaker.WithLabelValues(penyedia.Name, "model-uji").Set(0)
	seri = kumpulkanSeriB1367(t, m)
	for _, v := range seri["routex_circuit_breaker_state"] {
		if v != penyedia.Name {
			t.Errorf("label provider routex_circuit_breaker_state = %q, mau nama provider %q (kunci join keluarga metrik provider)", v, penyedia.Name)
		}
	}
}
