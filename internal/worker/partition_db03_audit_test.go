package worker

import (
	"bytes"
	"context"
	"log/slog"
	"strings"
	"testing"
	"time"
)

// TestPartitionMaintainerGagalHitungDefaultGagalPutaran membuktikan
// DB03 (audit e175746, B-1948): kegagalan menghitung baris satu
// partisi DEFAULT adalah kegagalan pemeriksaan, bukan temuan —
// putaran harus tercatat gagal (galat menyebut nama tabelnya),
// hitungan tabel berikutnya tetap dilakukan, dan jumlah positif di
// partisi DEFAULT tetap sekadar peringatan, bukan galat. Versi lama
// hanya menulis peringatan lalu continue, sehingga errors.Join
// kosong dan supervisor menyimpan status ok untuk pemeriksaan yang
// sebagian gagal.
func TestPartitionMaintainerGagalHitungDefaultGagalPutaran(t *testing.T) {
	pool := testPoolDatabaseSendiri(t)
	ctx := context.Background()

	// Baris nyasar di partisi DEFAULT tabel TERAKHIR: peringatan
	// kritisnya di log membuktikan hitungan tetap berjalan sampai
	// tabel terakhir sesudah kegagalan di tabel pertama, sekaligus
	// menjadi kasus jumlah positif pada putaran pemulihan di bawah.
	if _, err := pool.Exec(ctx,
		"insert into usage_hourly_default (bucket) values ('2000-01-01 00:00:00+00')"); err != nil {
		t.Fatalf("menyisipkan baris DEFAULT usage_hourly: %v", err)
	}

	// Paksa COUNT tabel pertama gagal: partisi DEFAULT-nya
	// disembunyikan dengan rename. Pembuatan partisi bulanan tetap
	// berhasil (fungsi DDL melewati DEFAULT yang tidak ada), jadi
	// satu-satunya kegagalan putaran ini adalah COUNT tersebut.
	if _, err := pool.Exec(ctx,
		"alter table requests_default rename to requests_default_sembunyi"); err != nil {
		t.Fatalf("menyembunyikan requests_default: %v", err)
	}

	var logBuf bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&logBuf, nil))
	job := NewPartitionMaintainerJob(pool, logger)
	runCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	err := job.Run(runCtx)
	if err == nil {
		t.Fatal("Run sukses senyap padahal COUNT requests_default gagal (DB03)")
	}
	if !strings.Contains(err.Error(), "requests_default") {
		t.Errorf("galat putaran tidak menyebut nama tabel yang gagal dihitung: %v", err)
	}
	if !strings.Contains(logBuf.String(), "usage_hourly_default") ||
		!strings.Contains(logBuf.String(), "PERINGATAN KRITIS") {
		t.Errorf("hitungan tabel sesudah kegagalan tidak terbukti berjalan; log:\n%s", logBuf.String())
	}

	// Pemulihan: semua COUNT berhasil lagi. Jumlah positif di
	// usage_hourly_default adalah temuan (peringatan), bukan
	// kegagalan pemeriksaan, jadi putaran kembali normal.
	if _, err := pool.Exec(ctx,
		"alter table requests_default_sembunyi rename to requests_default"); err != nil {
		t.Fatalf("memulihkan requests_default: %v", err)
	}
	runCtx2, cancel2 := context.WithTimeout(ctx, 30*time.Second)
	defer cancel2()
	if err := job.Run(runCtx2); err != nil {
		t.Fatalf("Run sesudah pemulihan harus normal (jumlah positif hanya peringatan): %v", err)
	}
}
