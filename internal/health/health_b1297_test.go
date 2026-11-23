package health

// Uji pengunci B-1297: hasil pemeriksaan /readyz yang berasal dari
// probe ber-context BATAL tidak boleh masuk cache kesiapan. Sebelum
// perbaikan, probe pertama yang ctx-nya dibatalkan (klien/LB memutus)
// menyimpan hasil "down" selama readyCacheTTL, dan probe sehat
// berikutnya menerima 503 palsu dari cache padahal dependensinya
// tidak pernah dinilai gagal.

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// pemeriksaPekaCtxB1297 gagal hanya bila ctx pemeriksaan sudah
// dibatalkan — meniru Checker dependensi nyata yang menghormati ctx.
type pemeriksaPekaCtxB1297 struct{}

func (pemeriksaPekaCtxB1297) Name() string { return "peka-ctx" }
func (pemeriksaPekaCtxB1297) Check(ctx context.Context) error {
	return ctx.Err()
}

func TestB1297HasilProbeCtxBatalTidakMasukCache(t *testing.T) {
	h := New("uji", "uji", nil, pemeriksaPekaCtxB1297{})

	// Probe pertama datang dengan ctx yang sudah dibatalkan.
	ctxBatal, batal := context.WithCancel(context.Background())
	batal()
	req1 := httptest.NewRequest(http.MethodGet, "/readyz", nil).WithContext(ctxBatal)
	rec1 := httptest.NewRecorder()
	h.Ready(rec1, req1)
	if rec1.Code != http.StatusServiceUnavailable {
		t.Fatalf("probe ctx batal = %d, mau 503 (prasyarat skenario)", rec1.Code)
	}

	// Probe kedua sehat dan segera sesudahnya (masih dalam TTL cache
	// 2 detik): ia wajib dinilai segar, bukan disuguhi 503 ter-cache.
	time.Sleep(50 * time.Millisecond)
	req2 := httptest.NewRequest(http.MethodGet, "/readyz", nil)
	rec2 := httptest.NewRecorder()
	h.Ready(rec2, req2)
	if rec2.Code != http.StatusOK {
		t.Errorf("probe sehat kedua menerima %d — hasil dari ctx batal ter-cache: %s", rec2.Code, rec2.Body.String())
	}
}
