package usage

// Spek pengunci B-1447 (Batch Keputusan): timeline menerbitkan
// sungguhan kind attempt_started, retry_scheduled, dan failover.
//
// Sebelum perbaikan ini ketiga konstanta kind itu ada di kosakata
// constraint dan di paket traffic, tetapi timeline() hanya pernah
// menerbitkan event HASIL percobaan (gagal/berhasil/lewatan) —
// inspector tidak pernah bisa menunjukkan kapan percobaan dimulai,
// kapan pengulangan dijadwalkan, dan kapan permintaan berpindah
// provider. Derivasi penyela mengikuti preseden catatMetrik:
// ProviderID berbeda → failover; Nth naik pada kandidat sama →
// retry_scheduled — dengan satu pengecualian wajib: eksekusi-ulang
// auth P1-e BUKAN retry.

import (
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
)

func jenisTimeline(t *testing.T, ev Event) []string {
	t.Helper()
	tl := ev.timeline()
	kinds := make([]string, 0, len(tl))
	for i, e := range tl {
		if e.Seq != i+1 {
			t.Fatalf("event %d Seq = %d, mau penomoran menaik utuh mulai 1", i, e.Seq)
		}
		kinds = append(kinds, e.Kind)
	}
	return kinds
}

func samaUrutan(t *testing.T, got, mau []string) {
	t.Helper()
	if len(got) != len(mau) {
		t.Fatalf("urutan kind = %v, mau %v", got, mau)
	}
	for i := range mau {
		if got[i] != mau[i] {
			t.Fatalf("urutan kind = %v, mau %v (beda pertama di indeks %d)", got, mau, i)
		}
	}
}

// Skenario wajib brief: retry pada kandidat yang sama, lalu failover
// ke provider lain yang berhasil.
func TestB1447UrutanRetryLaluFailover(t *testing.T) {
	ev := Event{Attempts: []Attempt{
		{ProviderID: "p1", ProviderName: "prov-a", UpstreamModel: "m-a", Nth: 1,
			Duration: 30 * time.Millisecond, ErrorKind: "network", ErrorMessage: "koneksi ditolak"},
		{ProviderID: "p1", ProviderName: "prov-a", UpstreamModel: "m-a", Nth: 2,
			Duration: 40 * time.Millisecond, ErrorKind: "network", ErrorMessage: "koneksi ditolak"},
		{ProviderID: "p2", ProviderName: "prov-b", UpstreamModel: "m-b", Nth: 1,
			Duration: 50 * time.Millisecond},
	}}
	samaUrutan(t, jenisTimeline(t, ev), []string{
		traffic.EventAttemptStarted,
		traffic.EventAttemptFailed,
		traffic.EventRetryScheduled,
		traffic.EventAttemptStarted,
		traffic.EventAttemptFailed,
		traffic.EventFailover,
		traffic.EventAttemptStarted,
		traffic.EventAttemptSucceeded,
	})

	tl := ev.timeline()
	// attempt_started membawa provider/model percobaannya dan tidak
	// mengarang status maupun latensi.
	mulai := tl[0]
	if mulai.ProviderID == nil || *mulai.ProviderID != "p1" ||
		mulai.ProviderName == nil || *mulai.ProviderName != "prov-a" ||
		mulai.UpstreamModel == nil || *mulai.UpstreamModel != "m-a" {
		t.Errorf("attempt_started = %+v, mau membawa provider/model percobaan p1/m-a", mulai)
	}
	if mulai.LatencyMS != nil || mulai.StatusCode != nil {
		t.Errorf("attempt_started berlatency/status (%v/%v); keduanya belum ada saat percobaan dimulai",
			mulai.LatencyMS, mulai.StatusCode)
	}
	// Event penyela membawa provider/model TUJUAN dan berlatency NULL.
	for _, idx := range []int{2, 5} {
		if tl[idx].LatencyMS != nil {
			t.Errorf("event penyela %s berlatency %v; mau NULL", tl[idx].Kind, *tl[idx].LatencyMS)
		}
	}
	if tl[2].ProviderID == nil || *tl[2].ProviderID != "p1" {
		t.Errorf("retry_scheduled ProviderID = %v, mau p1 (kandidat yang diulang)", tl[2].ProviderID)
	}
	if tl[5].ProviderID == nil || *tl[5].ProviderID != "p2" {
		t.Errorf("failover ProviderID = %v, mau p2 (provider tujuan)", tl[5].ProviderID)
	}
	// Hasil percobaan tetap membawa latensinya seperti sebelumnya.
	if tl[7].LatencyMS == nil || *tl[7].LatencyMS != 50 {
		t.Errorf("attempt_succeeded LatencyMS = %v, mau 50", tl[7].LatencyMS)
	}
}

// Percobaan lewatan tidak pernah menghubungi upstream: tidak boleh
// ada attempt_started untuknya.
func TestB1447LewatanTanpaAttemptStarted(t *testing.T) {
	ev := Event{Attempts: []Attempt{
		{ProviderID: "p1", ProviderName: "prov-a", Nth: 1,
			Duration: 30 * time.Millisecond, ErrorKind: "network", ErrorMessage: "koneksi ditolak"},
		{ProviderID: "p2", ProviderName: "prov-b", Nth: 1,
			SkipReason: "pemutus arus terbuka"},
	}}
	samaUrutan(t, jenisTimeline(t, ev), []string{
		traffic.EventAttemptStarted,
		traffic.EventAttemptFailed,
		traffic.EventFailover,
		traffic.EventCircuitOpen,
	})
}

// Eksekusi-ulang auth P1-e: kegagalan auth pada kandidat yang sama
// dilanjutkan Nth berikutnya sesudah refresh kredensial berhasil.
// Ia BUKAN retry — tidak boleh ada retry_scheduled di antaranya.
func TestB1447EksekusiUlangAuthBukanRetry(t *testing.T) {
	ev := Event{Attempts: []Attempt{
		{ProviderID: "p1", ProviderName: "prov-a", UpstreamModel: "m-a", Nth: 1,
			Duration: 30 * time.Millisecond, ErrorKind: "auth", ErrorMessage: "kredensial ditolak"},
		{ProviderID: "p1", ProviderName: "prov-a", UpstreamModel: "m-a", Nth: 2,
			Duration: 45 * time.Millisecond},
	}}
	samaUrutan(t, jenisTimeline(t, ev), []string{
		traffic.EventAttemptStarted,
		traffic.EventAttemptFailed,
		traffic.EventAttemptStarted,
		traffic.EventAttemptSucceeded,
	})
}

// Percobaan tunggal yang berhasil: started mendahului succeeded,
// tanpa penyela apa pun.
func TestB1447PercobaanTunggalBerhasil(t *testing.T) {
	ev := Event{Attempts: []Attempt{
		{ProviderID: "p1", ProviderName: "prov-a", Nth: 1, Duration: 25 * time.Millisecond},
	}}
	samaUrutan(t, jenisTimeline(t, ev), []string{
		traffic.EventAttemptStarted,
		traffic.EventAttemptSucceeded,
	})
}
