package worker

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
)

// ST02 (B-1965): pemulihan historis wajib membandingkan agregat dimensi,
// token, dan biaya — bukan hanya jumlah permintaan. Koreksi biaya dan
// pemindahan satu dimensi yang menjaga jumlah tetap 100 wajib terdeteksi,
// diperbaiki jam lalu hari, dan idempoten pada putaran berikutnya.
func TestIntegrationST02PemulihanHistorisSelainJumlah(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()
	repo := traffic.New(pool)

	now := time.Now().UTC()
	hari := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC).AddDate(0, 0, -2)
	jam := hari.Add(10 * time.Hour)

	sisip := func(prefix string, jumlah int, providerID, providerName string, cost string) {
		t.Helper()
		_, err := pool.Exec(ctx, `
			insert into requests (
				request_id, method, endpoint, requested_model,
				provider_id, provider_name, model_id, model_name,
				status_code, input_tokens, output_tokens, total_tokens,
				cost_usd, latency_ms, created_at)
			select $1 || '-' || g, 'POST', '/v1/chat/completions', 'gpt-5',
				$2::uuid, $3, '22222222-2222-2222-2222-222222222222'::uuid, 'gpt-5',
				200, 10, 5, 15, $4::numeric, 100, $5
			from generate_series(1, $6) g`,
			prefix, providerID, providerName, cost, jam.Add(time.Minute), jumlah)
		if err != nil {
			t.Fatalf("menyisipkan %s: %v", prefix, err)
		}
	}
	sisip("st02", 100, "11111111-1111-1111-1111-111111111111", "lama", "0.01")
	if _, _, err := repo.RollupRange(ctx, jam, jam.Add(time.Hour)); err != nil {
		t.Fatalf("RollupRange awal: %v", err)
	}

	// Koreksi historis: biaya naik, token berubah, satu request pindah
	// provider. Jumlah permintaan tetap tepat 100.
	if _, err := pool.Exec(ctx, `
		update requests set cost_usd = 0.02, input_tokens = 20, total_tokens = 25
		where request_id like 'st02-%'`); err != nil {
		t.Fatalf("koreksi biaya/token: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		update requests
		set provider_id = '33333333-3333-3333-3333-333333333333'::uuid, provider_name = 'baru'
		where request_id = 'st02-1'`); err != nil {
		t.Fatalf("pindah dimensi: %v", err)
	}

	w := NewRollupWorker(pool, repo, nil)
	if err := w.Run(ctx); err != nil {
		t.Fatalf("Run pemulihan: %v", err)
	}
	periksaST02(t, ctx, pool, jam, hari)

	// Idempoten: putaran kedua tidak mengubah apa pun.
	if err := w.Run(ctx); err != nil {
		t.Fatalf("Run kedua: %v", err)
	}
	periksaST02(t, ctx, pool, jam, hari)

	// Hari yang menyimpang sendiri (biaya harian dikoreksi, jumlah tetap)
	// wajib diperbaiki dari jamnya.
	if _, err := pool.Exec(ctx, `
		update usage_daily set cost_usd = cost_usd + 1 where bucket = $1`, hari); err != nil {
		t.Fatalf("menggeser harian: %v", err)
	}
	if err := w.Run(ctx); err != nil {
		t.Fatalf("Run perbaikan hari: %v", err)
	}
	periksaST02(t, ctx, pool, jam, hari)
}

func periksaST02(t *testing.T, ctx context.Context, pool *pgxpool.Pool, jam, hari time.Time) {
	t.Helper()
	// Jam: 99 request provider lama + 1 provider baru, biaya 100 x 0.02,
	// input 100 x 20. Baris dimensi lama yang basi tidak boleh tersisa.
	var barisJam, reqJam, inputJam int64
	var biayaJam string
	err := pool.QueryRow(ctx, `
		select count(*), coalesce(sum(request_count),0), coalesce(sum(input_tokens),0),
		       coalesce(sum(cost_usd),0)::text
		from usage_hourly where bucket = $1`, jam).Scan(&barisJam, &reqJam, &inputJam, &biayaJam)
	if err != nil {
		t.Fatalf("membaca usage_hourly: %v", err)
	}
	if barisJam != 2 || reqJam != 100 || inputJam != 2000 || biayaJam != "2.00000000" {
		t.Errorf("hourly baris/req/input/biaya = %d/%d/%d/%s, mau 2/100/2000/2.00000000",
			barisJam, reqJam, inputJam, biayaJam)
	}
	var reqBaru int64
	if err := pool.QueryRow(ctx, `
		select coalesce(sum(request_count),0) from usage_hourly
		where bucket = $1 and provider_name = 'baru'`, jam).Scan(&reqBaru); err != nil {
		t.Fatalf("membaca dimensi baru: %v", err)
	}
	if reqBaru != 1 {
		t.Errorf("request provider baru di hourly = %d, mau 1", reqBaru)
	}
	// Hari sama persis dengan jamnya.
	var barisHari, reqHari, inputHari int64
	var biayaHari string
	err = pool.QueryRow(ctx, `
		select count(*), coalesce(sum(request_count),0), coalesce(sum(input_tokens),0),
		       coalesce(sum(cost_usd),0)::text
		from usage_daily where bucket = $1`, hari).Scan(&barisHari, &reqHari, &inputHari, &biayaHari)
	if err != nil {
		t.Fatalf("membaca usage_daily: %v", err)
	}
	if barisHari != 2 || reqHari != 100 || inputHari != 2000 || biayaHari != "2.00000000" {
		t.Errorf("daily baris/req/input/biaya = %d/%d/%d/%s, mau 2/100/2000/2.00000000",
			barisHari, reqHari, inputHari, biayaHari)
	}
}
