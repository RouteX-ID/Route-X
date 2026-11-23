package usage

// Spek pengunci B-1520: metrik routex_gateway_retries_total TIDAK
// boleh menghitung eksekusi-ulang auth P1-e sebagai retry.
//
// Timeline B-1447 sudah jujur soal ini (kindTransisi mengecualikan
// kelanjutan sesudah kegagalan auth), tetapi catatMetrik menghitung
// setiap kenaikan Nth pada kandidat yang sama sebagai retry — jadi
// angka /metrics melebihi retry routing yang sebenarnya setiap kali
// P1-e menolong satu permintaan. Eksekusi-ulang auth bukan retry:
// ErrKindAuth tidak Retryable(), dan kelanjutannya lahir dari refresh
// kredensial yang berhasil, bukan penjadwalan ulang percobaan.

import (
	"context"
	"strings"
	"testing"
	"time"
)

// Skenario murni P1-e: auth ditolak, kredensial di-refresh, kandidat
// yang sama dieksekusi ulang dan berhasil. Tidak ada retry sama
// sekali — metrik retries tidak boleh bergerak, sementara metrik
// kegagalan upstream tetap mencatat penolakan auth per percobaan.
func TestB1520EksekusiUlangAuthTidakMenghitungRetries(t *testing.T) {
	r, _, _, metrics := pencatatUji(t)

	ev := eventLengkap()
	ev.Attempts = []Attempt{
		{ProviderID: "p1", ProviderName: "prov-a", Nth: 1,
			Duration: 30 * time.Millisecond, ErrorKind: "auth", ErrorMessage: "kredensial ditolak"},
		{ProviderID: "p1", ProviderName: "prov-a", Nth: 2,
			Duration: 45 * time.Millisecond},
	}
	r.Record(context.Background(), ev)
	tutup(t, r)

	body := scrape(t, metrics)
	if strings.Contains(body, `routex_gateway_retries_total{provider="prov-a"`) {
		t.Errorf("/metrics memuat retries untuk prov-a pada skenario P1-e murni; eksekusi-ulang auth bukan retry:\n%s", body)
	}
	if !strings.Contains(body, `routex_gateway_upstream_failures_total{kind="auth",provider="prov-a"} 1`) {
		t.Errorf("kegagalan upstream auth tetap wajib tercatat sekali; body:\n%s", body)
	}
}

// Skenario campuran: P1-e menolong percobaan pertama, lalu kegagalan
// timeout pada eksekusi-ulangnya dijadwalkan ulang secara sah.
// Hanya transisi timeout → Nth berikutnya yang boleh terhitung,
// tepat satu retry beralasan timeout; transisi auth tetap nol.
func TestB1520RetrySahSesudahP1eTetapTerhitungSekali(t *testing.T) {
	r, _, _, metrics := pencatatUji(t)

	ev := eventLengkap()
	ev.Attempts = []Attempt{
		{ProviderID: "p1", ProviderName: "prov-a", Nth: 1,
			Duration: 30 * time.Millisecond, ErrorKind: "auth", ErrorMessage: "kredensial ditolak"},
		{ProviderID: "p1", ProviderName: "prov-a", Nth: 2,
			Duration: 40 * time.Millisecond, ErrorKind: "timeout", ErrorMessage: "batas waktu tercapai"},
		{ProviderID: "p1", ProviderName: "prov-a", Nth: 3,
			Duration: 50 * time.Millisecond},
	}
	r.Record(context.Background(), ev)
	tutup(t, r)

	body := scrape(t, metrics)
	if !strings.Contains(body, `routex_gateway_retries_total{provider="prov-a",reason="timeout"} 1`) {
		t.Errorf("retry sah sesudah timeout wajib terhitung tepat satu; body:\n%s", body)
	}
	if strings.Contains(body, `reason="auth"`) {
		t.Errorf("/metrics memuat retry beralasan auth; transisi P1-e tidak boleh terhitung:\n%s", body)
	}
}
