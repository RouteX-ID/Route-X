package health

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"testing"
)

// AUDIT OP04 (B-1970): dua pemeriksa bernama sama menulis hasil
// ke kunci map yang sama — entri terakhir menang, tetapi status
// total dihitung flag terpisah, jadi /readyz bisa "down" dengan
// rincian yang tampak "ok" (atau sebaliknya) tergantung urutan
// selesai goroutine. Nama kosong sama rusaknya. Keduanya galat
// konfigurasi perakitan: harus ditolak SEBELUM menerima trafik,
// bukan ditambal di respons.
func TestAuditOP04NamaDuplikatDanKosongDitolakSaatPerakitan(t *testing.T) {
	gagal := func(context.Context) error { return errors.New("down") }
	sehat := func(context.Context) error { return nil }

	kasus := []struct {
		nama     string
		checkers []Checker
	}{
		{"duplikat kritis gagal + sehat", []Checker{NewChecker("postgres", gagal), NewChecker("postgres", sehat)}},
		{"duplikat sehat + kritis gagal", []Checker{NewChecker("postgres", sehat), NewChecker("postgres", gagal)}},
		{"duplikat nonkritis", []Checker{NewCheckerNonKritis("redis", gagal), NewCheckerNonKritis("redis", sehat)}},
		{"nama kosong", []Checker{NewChecker("", sehat)}},
		{"nama hanya spasi", []Checker{NewChecker("  ", sehat)}},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			defer func() {
				r := recover()
				if r == nil {
					t.Fatal("New menerima konfigurasi pemeriksa tidak sah; mau penolakan saat perakitan (OP04)")
				}
				if !strings.Contains(r.(error).Error(), "pemeriksa kesiapan") {
					t.Fatalf("pesan penolakan tidak menyebut pemeriksa kesiapan: %v", r)
				}
			}()
			_ = New("1.0.0", "c0ffee", quietLogger(), k.checkers...)
		})
	}
}

// Nama unik tetap memberi status kritis/nonkritis yang tepat:
// penjaga OP04 tidak boleh mengubah semantik /readyz yang sah.
func TestAuditOP04NamaUnikStatusTetapTepat(t *testing.T) {
	gagal := func(context.Context) error { return errors.New("down") }
	sehat := func(context.Context) error { return nil }

	// Kritis gagal + nonkritis sehat: down/503, rincian selaras.
	h := New("1.0.0", "c0ffee", quietLogger(),
		NewChecker("postgres", gagal), NewCheckerNonKritis("redis", sehat))
	rec := doRequest(t, h.Ready, "/readyz")
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("kritis gagal: kode = %d, mau 503", rec.Code)
	}
	var body readyResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("body bukan JSON: %v", err)
	}
	if body.Status != StatusDown || body.Checks["postgres"].Status != StatusDown || body.Checks["redis"].Status != StatusOK {
		t.Errorf("kritis gagal: status/rincian tidak selaras: %+v", body)
	}

	// Kritis sehat + nonkritis gagal: degraded/200, rincian selaras.
	h = New("1.0.0", "c0ffee", quietLogger(),
		NewChecker("postgres", sehat), NewCheckerNonKritis("redis", gagal))
	rec = doRequest(t, h.Ready, "/readyz")
	if rec.Code != http.StatusOK {
		t.Fatalf("nonkritis gagal: kode = %d, mau 200", rec.Code)
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("body bukan JSON: %v", err)
	}
	if body.Status != StatusDegraded || body.Checks["postgres"].Status != StatusOK || body.Checks["redis"].Status != StatusDown {
		t.Errorf("nonkritis gagal: status/rincian tidak selaras: %+v", body)
	}
}

// Varian bergalat untuk jalur produksi: galatnya bisa dikenali
// errors.Is dan handler tidak dibuat.
func TestAuditOP04NewDenganValidasiMengembalikanGalat(t *testing.T) {
	sehat := func(context.Context) error { return nil }
	h, err := NewDenganValidasi("1.0.0", "c0ffee", quietLogger(),
		NewChecker("redis", sehat), NewCheckerNonKritis("redis", sehat))
	if h != nil {
		t.Errorf("handler dibuat walau nama duplikat: %+v", h)
	}
	if !errors.Is(err, ErrNamaPemeriksaTidakSah) {
		t.Fatalf("galat = %v, mau membungkus ErrNamaPemeriksaTidakSah", err)
	}
	if _, err := NewDenganValidasi("1.0.0", "c0ffee", quietLogger(),
		NewChecker("postgres", sehat), NewCheckerNonKritis("redis", sehat)); err != nil {
		t.Errorf("nama unik ditolak: %v", err)
	}
}
