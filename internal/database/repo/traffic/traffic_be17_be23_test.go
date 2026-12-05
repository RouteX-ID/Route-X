package traffic

// Uji pengunci BE-17 + BE-23 (issue #49, sisi repo traffic):
//
// BE-17: OnlySuccess memakai definisi agregat (status < 400 DAN
// error_type kosong). Baris 200 dengan error_type terisi — stream yang
// terputus sesudah status terkunci — tidak boleh muncul di himpunan
// sukses; baris itu milik himpunan Errors.
//
// BE-23: decodeCursor menolak nilai penanda di luar tipe kolomnya:
// latency/tokens di luar rentang int32 (dulu lolos ParseInt-64 lalu
// 22003 di cast) dan cost berbentuk non-desimal yang diterima
// ParseFloat ("NaN", "Inf", "1_000") — semuanya ErrInvalidCursor (400),
// bukan error cast PostgreSQL (500).

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

func TestBE17OnlySuccessMengecualikanStreamTerputus(t *testing.T) {
	ctx, _, r := testEnv(t)

	bersih := sampleRecord()
	bersih.RequestID = "req_be17_bersih"
	if _, _, err := r.Insert(ctx, bersih); err != nil {
		t.Fatalf("Insert bersih: %v", err)
	}
	terputus := sampleRecord()
	terputus.RequestID = "req_be17_putus"
	jenis := "stream_interrupted"
	terputus.ErrorType = &jenis // status tetap 200, error_type terisi
	if _, _, err := r.Insert(ctx, terputus); err != nil {
		t.Fatalf("Insert terputus: %v", err)
	}
	gagal := sampleRecord()
	gagal.RequestID = "req_be17_gagal"
	gagal.StatusCode = 500
	if _, _, err := r.Insert(ctx, gagal); err != nil {
		t.Fatalf("Insert gagal: %v", err)
	}

	window := Filter{From: time.Now().Add(-time.Hour), To: time.Now().Add(time.Hour)}

	sukses, err := r.List(ctx, Filter{From: window.From, To: window.To, OnlySuccess: true}, repo.Page{Limit: 10})
	if err != nil {
		t.Fatalf("List OnlySuccess: %v", err)
	}
	if len(sukses.Rows) != 1 || sukses.Rows[0].RequestID != "req_be17_bersih" {
		t.Errorf("OnlySuccess menemukan %d baris, mau tepat 1 (req_be17_bersih)", len(sukses.Rows))
	}

	errorsRes, err := r.List(ctx, Filter{From: window.From, To: window.To, OnlyErrors: true}, repo.Page{Limit: 10})
	if err != nil {
		t.Fatalf("List OnlyErrors: %v", err)
	}
	if len(errorsRes.Rows) != 2 {
		t.Errorf("OnlyErrors menemukan %d baris, mau 2 (stream terputus + 500)", len(errorsRes.Rows))
	}
}

func TestBE23DecodeCursorMenolakNilaiDiLuarTipeKolom(t *testing.T) {
	kursorkan := func(sort, value string) string {
		raw, _ := json.Marshal(cursor{
			Sort:      sort,
			Value:     value,
			CreatedAt: time.Now(),
			ID:        "018f6f2a-7b1c-7c3a-9e2d-5a4b3c2d1e0f",
		})
		return base64.RawURLEncoding.EncodeToString(raw)
	}
	ctx, _, r := testEnv(t)
	window := Filter{From: time.Now().Add(-time.Hour), To: time.Now().Add(time.Hour)}

	kasus := []struct {
		nama, sort, value string
	}{
		{"latency di luar int32", SortLatency, "9999999999"},
		{"tokens di luar int32", SortTokens, "3000000000"},
		{"cost NaN", SortCost, "NaN"},
		{"cost Inf", SortCost, "+Inf"},
		{"cost pemisah grup", SortCost, "1_000.5"},
		{"cost eksponen", SortCost, "1e5"},
	}
	for _, k := range kasus {
		_, err := r.List(ctx, Filter{From: window.From, To: window.To, Sort: k.sort},
			repo.Page{Limit: 10, Cursor: kursorkan(k.sort, k.value)})
		if !errors.Is(err, ErrInvalidCursor) {
			t.Errorf("%s: err = %v, mau ErrInvalidCursor (BE-23)", k.nama, err)
		}
	}

	// Kontrol positif: nilai sah dalam rentang tetap diterima.
	for _, k := range []struct{ sort, value string }{
		{SortLatency, "2147483647"},
		{SortTokens, "42"},
		{SortCost, "0.01234567"},
		{SortCost, "-1.50000000"},
	} {
		if _, err := decodeCursor(kursorkan(k.sort, k.value)); err != nil {
			t.Errorf("kursor sah %s=%q ditolak: %v", k.sort, k.value, err)
		}
	}
}
