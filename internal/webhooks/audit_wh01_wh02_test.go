package webhooks

// Uji pengunci audit e175746 WH01 (B-1924) dan WH02 (B-1925).
//
// WH01: gangguan baca sesaat pada induk webhook tidak boleh menghentikan
// pengiriman permanen; hanya induk yang benar-benar terhapus (ErrNotFound)
// yang terminal.
// WH02: hasil dari klaim lama yang sewanya sudah dipulihkan dan diklaim
// ulang (termasuk oleh proses yang sama) tidak boleh menimpa klaim baru,
// baik lewat finalisasi sukses/gagal/ditinggalkan maupun perpanjangan sewa,
// dan penghitung induk tidak boleh ikut berubah.

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/NexGen-X/Route-X/internal/security"
)

// querierGagalBacaSekali membungkus pool asli dan menggagalkan QueryRow
// pertama yang membaca tabel webhooks dengan galat operasional generik
// (bukan ErrNotFound), meniru gangguan baca sesaat. Semua query lain
// diteruskan apa adanya.
type querierGagalBacaSekali struct {
	pool *pgxpool.Pool

	mu    sync.Mutex
	gagal bool
}

type barisGalat struct{ err error }

func (b barisGalat) Scan(...any) error { return b.err }

func (q *querierGagalBacaSekali) Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	return q.pool.Exec(ctx, sql, args...)
}

func (q *querierGagalBacaSekali) Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error) {
	return q.pool.Query(ctx, sql, args...)
}

func (q *querierGagalBacaSekali) QueryRow(ctx context.Context, sql string, args ...any) pgx.Row {
	q.mu.Lock()
	defer q.mu.Unlock()
	if !q.gagal && strings.Contains(sql, "from webhooks where id") {
		q.gagal = true
		return barisGalat{err: errors.New("koneksi terputus sesaat (uji WH01)")}
	}
	return q.pool.QueryRow(ctx, sql, args...)
}

func buatWebhookAuditWH(t *testing.T, r *Repo, cipher *security.Cipher, nama, url string) *Webhook {
	t.Helper()
	wh, err := r.Create(context.Background(), CreateWebhookParams{
		Name:       nama,
		URL:        url,
		Events:     []string{"provider.unhealthy"},
		RawSecret:  "whsec_audit_wh_rahasia_panjang",
		Cipher:     cipher,
		Enabled:    true,
		MaxRetries: 3,
		TimeoutMS:  5000,
		SSRFPolicy: security.SSRFPolicy{AllowHTTP: true, AllowPrivate: true},
	})
	if err != nil {
		t.Fatalf("buat webhook %q: %v", nama, err)
	}
	return wh
}

func antreDanKlaimAuditWH(t *testing.T, r *Repo, workerID string) *Delivery {
	t.Helper()
	ctx := context.Background()
	if _, err := r.Enqueue(ctx, "provider.unhealthy", map[string]any{"event": "provider.unhealthy"}); err != nil {
		t.Fatalf("enqueue: %v", err)
	}
	claimed, err := r.ClaimDue(ctx, workerID, 10)
	if err != nil {
		t.Fatalf("ClaimDue: %v", err)
	}
	if len(claimed) != 1 {
		t.Fatalf("ClaimDue mengambil %d baris, mau 1", len(claimed))
	}
	return claimed[0]
}

func dispatcherAuditWH(r *Repo, cipher *security.Cipher, client *http.Client) *Dispatcher {
	d := NewDispatcher(r, cipher, client, security.SSRFPolicy{
		AllowHTTP:           true,
		AllowedPrivateAddrs: []netip.Prefix{netip.MustParsePrefix("127.0.0.1/32")},
	}, nil)
	d.SetRandJitter(func(n int64) int64 { return 0 })
	return d
}

// TestWH01GagalBacaSesaatTidakAbandoned: Get induk gagal sekali dengan galat
// operasional lalu pulih. Delivery tidak boleh abandoned, hitungan upaya
// HTTP tidak boleh naik, klaim dilepas dan dijadwalkan ulang; pengiriman
// berikutnya harus dapat berhasil.
func TestWH01GagalBacaSesaatTidakAbandoned(t *testing.T) {
	pool, cipher := testPool(t)
	ctx := context.Background()
	r := NewRepo(pool)

	var panggilan atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		panggilan.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	wh := buatWebhookAuditWH(t, r, cipher, "wh01-gagal-baca", srv.URL)
	d := antreDanKlaimAuditWH(t, r, "worker-wh01")

	sebelum := time.Now()
	dispGagal := dispatcherAuditWH(NewRepo(&querierGagalBacaSekali{pool: pool}), cipher, srv.Client())
	if err := dispGagal.Dispatch(ctx, d); err == nil {
		t.Fatal("Dispatch dengan Get gagal sesaat harus melaporkan galat, dapat nil")
	}

	sesudah, err := r.GetDelivery(ctx, d.ID)
	if err != nil {
		t.Fatalf("get delivery: %v", err)
	}
	if sesudah.Status == StatusAbandoned {
		t.Fatalf("WH01: gangguan baca sesaat menghentikan pengiriman permanen (status=%q error=%v)",
			sesudah.Status, sesudah.ErrorMessage)
	}
	if sesudah.Status != StatusPending {
		t.Fatalf("status sesudah gagal baca = %q, mau %q (dijadwalkan ulang)", sesudah.Status, StatusPending)
	}
	if sesudah.AttemptCount != 0 {
		t.Fatalf("attempt_count = %d, mau 0: gagal membaca bukan upaya HTTP", sesudah.AttemptCount)
	}
	if sesudah.ReadFailureCount != 1 {
		t.Fatalf("read_failure_count = %d, mau 1 (hitungan gagal baca terpisah)", sesudah.ReadFailureCount)
	}
	if sesudah.LockedAt != nil || sesudah.LockedBy != nil {
		t.Fatalf("klaim harus dilepas sesudah gagal baca, locked_at=%v locked_by=%v", sesudah.LockedAt, sesudah.LockedBy)
	}
	if !sesudah.NextAttemptAt.After(sebelum) {
		t.Fatalf("next_attempt_at = %v, mau sesudah %v (jeda terbatas, bukan putaran panas)",
			sesudah.NextAttemptAt, sebelum)
	}
	if panggilan.Load() != 0 {
		t.Fatalf("HTTP terpanggil %d kali padahal induk gagal dibaca", panggilan.Load())
	}

	// Koneksi pulih: majukan jadwal, klaim ulang, kirim sampai berhasil.
	if _, err := pool.Exec(ctx, `update webhook_deliveries set next_attempt_at = now() where id = $1`, d.ID); err != nil {
		t.Fatalf("majukan jadwal: %v", err)
	}
	claimed, err := r.ClaimDue(ctx, "worker-wh01", 10)
	if err != nil || len(claimed) != 1 {
		t.Fatalf("ClaimDue sesudah pulih: err=%v n=%d", err, len(claimed))
	}
	if err := dispatcherAuditWH(r, cipher, srv.Client()).Dispatch(ctx, claimed[0]); err != nil {
		t.Fatalf("Dispatch sesudah pulih: %v", err)
	}
	akhir, err := r.GetDelivery(ctx, d.ID)
	if err != nil {
		t.Fatalf("get delivery akhir: %v", err)
	}
	if akhir.Status != StatusDelivered {
		t.Fatalf("status akhir = %q, mau %q", akhir.Status, StatusDelivered)
	}
	if akhir.ReadFailureCount != 0 {
		t.Fatalf("read_failure_count akhir = %d, mau 0 sesudah baca+HTTP berhasil", akhir.ReadFailureCount)
	}
	induk, err := r.Get(ctx, wh.ID)
	if err != nil {
		t.Fatalf("get induk: %v", err)
	}
	if induk.ConsecutiveFailures != 0 {
		t.Fatalf("consecutive_failures induk = %d, mau 0", induk.ConsecutiveFailures)
	}
}

// TestWH01IndukTerhapusTetapTerminal: kontrol WH01 — induk yang benar-benar
// terhapus (ErrNotFound) tetap abandoned dan tidak mengulang tanpa batas.
func TestWH01IndukTerhapusTetapTerminal(t *testing.T) {
	pool, cipher := testPool(t)
	ctx := context.Background()
	r := NewRepo(pool)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	wh := buatWebhookAuditWH(t, r, cipher, "wh01-induk-hilang", srv.URL)
	d := antreDanKlaimAuditWH(t, r, "worker-wh01-hilang")

	if _, err := pool.Exec(ctx, `delete from webhooks where id = $1::uuid`, wh.ID); err != nil {
		t.Fatalf("hapus induk: %v", err)
	}
	if err := dispatcherAuditWH(r, cipher, srv.Client()).Dispatch(ctx, d); err != nil {
		t.Fatalf("Dispatch induk terhapus: %v", err)
	}
	sesudah, err := r.GetDelivery(ctx, d.ID)
	if err != nil {
		t.Fatalf("get delivery: %v", err)
	}
	if sesudah.Status != StatusAbandoned {
		t.Fatalf("status = %q, mau %q untuk induk terhapus", sesudah.Status, StatusAbandoned)
	}
	claimed, err := r.ClaimDue(ctx, "worker-wh01-hilang", 10)
	if err != nil {
		t.Fatalf("ClaimDue sesudah abandoned: %v", err)
	}
	if len(claimed) != 0 {
		t.Fatalf("delivery abandoned terambil lagi %d baris, mau 0", len(claimed))
	}
}

// klaimUlangAuditWH memulihkan sewa klaim A lalu mengklaim baris yang sama
// sebagai B dengan workerID yang SAMA (proses yang sama mengklaim ulang).
func klaimUlangAuditWH(t *testing.T, pool *pgxpool.Pool, r *Repo, a *Delivery, workerID string) *Delivery {
	t.Helper()
	ctx := context.Background()
	if _, err := pool.Exec(ctx,
		`update webhook_deliveries set locked_at = now() - interval '10 minutes' where id = $1`, a.ID); err != nil {
		t.Fatalf("tua-kan sewa A: %v", err)
	}
	if _, err := r.RecoverStuck(ctx, 5*time.Minute); err != nil {
		t.Fatalf("RecoverStuck: %v", err)
	}
	claimed, err := r.ClaimDue(ctx, workerID, 10)
	if err != nil {
		t.Fatalf("ClaimDue B: %v", err)
	}
	if len(claimed) != 1 || claimed[0].ID != a.ID {
		t.Fatalf("klaim B mengambil %d baris, mau baris %d saja", len(claimed), a.ID)
	}
	return claimed[0]
}

func potretIndukAuditWH(t *testing.T, r *Repo, webhookID string) (int, string) {
	t.Helper()
	wh, err := r.Get(context.Background(), webhookID)
	if err != nil {
		t.Fatalf("get induk: %v", err)
	}
	status := ""
	if wh.LastDeliveryStatus != nil {
		status = *wh.LastDeliveryStatus
	}
	return wh.ConsecutiveFailures, status
}

// TestWH02KlaimBasiTidakMenimpaKlaimBaru: untuk ketiga jalur finalisasi,
// hasil terlambat dari klaim A tidak mengubah baris milik B maupun
// penghitung induk; B sesudah itu menutup tepat sekali.
func TestWH02KlaimBasiTidakMenimpaKlaimBaru(t *testing.T) {
	kasus := []struct {
		nama       string
		statusHTTP int32 // status yang dilihat dispatch A (dan B kecuali diubah)
		nonaktif   bool  // nonaktifkan induk sebelum dispatch A (jalur abandoned)
		statusB    string
	}{
		{nama: "sukses", statusHTTP: http.StatusOK, statusB: StatusDelivered},
		{nama: "gagal-http", statusHTTP: http.StatusInternalServerError, statusB: StatusFailed},
		{nama: "ditinggalkan", statusHTTP: http.StatusOK, nonaktif: true, statusB: StatusAbandoned},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			pool, cipher := testPool(t)
			ctx := context.Background()
			r := NewRepo(pool)

			var statusSrv atomic.Int32
			statusSrv.Store(k.statusHTTP)
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(int(statusSrv.Load()))
			}))
			defer srv.Close()

			wh := buatWebhookAuditWH(t, r, cipher, "wh02-"+k.nama, srv.URL)
			a := antreDanKlaimAuditWH(t, r, "worker-sama")
			b := klaimUlangAuditWH(t, pool, r, a, "worker-sama")
			if a.LockedBy == nil || b.LockedBy == nil || *a.LockedBy == *b.LockedBy {
				t.Fatalf("identitas klaim A=%v B=%v harus unik per klaim walau worker sama", a.LockedBy, b.LockedBy)
			}

			if k.nonaktif {
				if _, err := pool.Exec(ctx, `update webhooks set enabled = false where id = $1::uuid`, wh.ID); err != nil {
					t.Fatalf("nonaktifkan induk: %v", err)
				}
			}
			gagalIndukSebelum, statusIndukSebelum := potretIndukAuditWH(t, r, wh.ID)

			// A kembali membawa hasil terlambat.
			errA := dispatcherAuditWH(r, cipher, srv.Client()).Dispatch(ctx, a)
			if !errors.Is(errA, ErrStaleClaim) {
				t.Fatalf("Dispatch klaim basi err = %v, mau ErrStaleClaim", errA)
			}

			sesudahA, err := r.GetDelivery(ctx, b.ID)
			if err != nil {
				t.Fatalf("get delivery sesudah A: %v", err)
			}
			if sesudahA.Status != StatusDelivering {
				t.Fatalf("WH02: finalisasi klaim basi mengubah status baris B menjadi %q, mau tetap %q",
					sesudahA.Status, StatusDelivering)
			}
			if sesudahA.LockedBy == nil || *sesudahA.LockedBy != *b.LockedBy {
				t.Fatalf("locked_by sesudah A = %v, mau klaim B %q", sesudahA.LockedBy, *b.LockedBy)
			}
			if sesudahA.AttemptCount != b.AttemptCount {
				t.Fatalf("attempt_count sesudah A = %d, mau %d (tidak berubah)", sesudahA.AttemptCount, b.AttemptCount)
			}
			gagalIndukSesudahA, statusIndukSesudahA := potretIndukAuditWH(t, r, wh.ID)
			if gagalIndukSesudahA != gagalIndukSebelum || statusIndukSesudahA != statusIndukSebelum {
				t.Fatalf("penghitung induk berubah oleh klaim basi: (%d,%q) -> (%d,%q)",
					gagalIndukSebelum, statusIndukSebelum, gagalIndukSesudahA, statusIndukSesudahA)
			}

			// B menutup tepat sekali.
			if err := dispatcherAuditWH(r, cipher, srv.Client()).Dispatch(ctx, b); err != nil {
				t.Fatalf("Dispatch B: %v", err)
			}
			akhir, err := r.GetDelivery(ctx, b.ID)
			if err != nil {
				t.Fatalf("get delivery akhir: %v", err)
			}
			if akhir.Status != k.statusB {
				t.Fatalf("status akhir sesudah B = %q, mau %q", akhir.Status, k.statusB)
			}
			if akhir.LockedBy != nil || akhir.LockedAt != nil {
				t.Fatalf("sewa harus lepas sesudah B menutup: locked_by=%v locked_at=%v", akhir.LockedBy, akhir.LockedAt)
			}
		})
	}
}

// TestWH02PerpanjanganSewaKlaimBasi: RenewLeases dari klaim A tidak boleh
// memperbarui sewa baris yang kini milik B; perpanjangan B sendiri bekerja.
func TestWH02PerpanjanganSewaKlaimBasi(t *testing.T) {
	pool, cipher := testPool(t)
	ctx := context.Background()
	r := NewRepo(pool)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	_ = buatWebhookAuditWH(t, r, cipher, "wh02-sewa", srv.URL)
	a := antreDanKlaimAuditWH(t, r, "worker-sama")
	b := klaimUlangAuditWH(t, pool, r, a, "worker-sama")

	// Cap sewa B ke titik yang diketahui supaya perubahan terbaca.
	if _, err := pool.Exec(ctx,
		`update webhook_deliveries set locked_at = now() - interval '1 minute' where id = $1`, b.ID); err != nil {
		t.Fatalf("cap sewa B: %v", err)
	}
	sebelum, err := r.GetDelivery(ctx, b.ID)
	if err != nil {
		t.Fatalf("get delivery: %v", err)
	}

	if err := r.RenewLeases(ctx, []*Delivery{a}); err != nil {
		t.Fatalf("RenewLeases klaim basi: %v", err)
	}
	sesudahBasi, err := r.GetDelivery(ctx, b.ID)
	if err != nil {
		t.Fatalf("get delivery sesudah renew basi: %v", err)
	}
	if !sesudahBasi.LockedAt.Equal(*sebelum.LockedAt) {
		t.Fatalf("WH02: perpanjangan klaim basi mengubah locked_at B %v -> %v", sebelum.LockedAt, sesudahBasi.LockedAt)
	}

	if err := r.RenewLeases(ctx, []*Delivery{b}); err != nil {
		t.Fatalf("RenewLeases B: %v", err)
	}
	sesudahB, err := r.GetDelivery(ctx, b.ID)
	if err != nil {
		t.Fatalf("get delivery sesudah renew B: %v", err)
	}
	if !sesudahB.LockedAt.After(*sebelum.LockedAt) {
		t.Fatalf("perpanjangan B tidak memajukan locked_at: %v -> %v", sebelum.LockedAt, sesudahB.LockedAt)
	}
}

// TestWH02TokenKlaimUnikPerBaris: satu ClaimDue batch memberi token klaim
// berbeda ke tiap baris, bukan satu token bersama per proses/batch.
func TestWH02TokenKlaimUnikPerBaris(t *testing.T) {
	pool, cipher := testPool(t)
	ctx := context.Background()
	r := NewRepo(pool)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	_ = buatWebhookAuditWH(t, r, cipher, "wh02-token-a", srv.URL)
	_ = buatWebhookAuditWH(t, r, cipher, "wh02-token-b", srv.URL)
	if _, err := r.Enqueue(ctx, "provider.unhealthy", map[string]any{"event": "provider.unhealthy"}); err != nil {
		t.Fatalf("enqueue: %v", err)
	}
	claimed, err := r.ClaimDue(ctx, "worker-sama", 10)
	if err != nil {
		t.Fatalf("ClaimDue: %v", err)
	}
	if len(claimed) != 2 {
		t.Fatalf("ClaimDue mengambil %d baris, mau 2", len(claimed))
	}
	if claimed[0].ClaimToken() == "" || claimed[0].ClaimToken() == claimed[1].ClaimToken() {
		t.Fatalf("token klaim batch tidak unik per baris: %q vs %q",
			claimed[0].ClaimToken(), claimed[1].ClaimToken())
	}
	for _, d := range claimed {
		if !strings.HasPrefix(d.ClaimToken(), "worker-sama:") {
			t.Fatalf("token klaim %q tidak berawalan identitas worker", d.ClaimToken())
		}
	}
}
