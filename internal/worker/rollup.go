package worker

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

// batasPulihJamPerPutaran membatasi berapa jam tertunggak yang dikejar dalam
// satu putaran pemulihan. Tanpa batas, mengejar tunggakan berminggu-minggu
// dalam satu Run mengunci worker sangat lama; dengan batas, tunggakan dicicil
// putaran demi putaran, tertua dulu, dan jendela biasa selalu didahulukan.
const batasPulihJamPerPutaran = 96

// batasPulihHariPerPutaran membatasi hari tak-lengkap yang diperbaiki dalam
// satu putaran (satu panggilan RollupDaily per hari).
const batasPulihHariPerPutaran = 31

// RollupRepo mendefinisikan operasi agregasi usage. Dipenuhi oleh *traffic.Repo.
type RollupRepo interface {
	RollupRange(ctx context.Context, from, to time.Time) (jam, hari int64, err error)
	RollupDaily(ctx context.Context, day time.Time) (int64, error)
}

// RollupWorker menjalankan agregasi berkala pemakaian token dan biaya.
//
// Sesuai aturan 4 (ROLLUP DULU, RETENSI KEMUDIAN):
//   - Menghitung ulang jam-jam pada jendela belakang (misal 3 jam terakhir) untuk menangkap
//     lalu lintas yang mendarat lambat atau agregasi yang terlewat saat restart.
//   - Menimpa hasil agregasi secara idempoten (ON CONFLICT DO UPDATE).
//   - Memakai pg_advisory_lock LockRollup agar hanya satu instance yang melakukan kalkulasi.
type RollupWorker struct {
	pool    *pgxpool.Pool
	repo    RollupRepo
	logger  *slog.Logger
	backlog time.Duration
}

// NewRollupWorker membuat instance baru RollupWorker.
func NewRollupWorker(pool *pgxpool.Pool, repo RollupRepo, logger *slog.Logger) *RollupWorker {
	if logger == nil {
		logger = slog.Default()
	}
	return &RollupWorker{
		pool:    pool,
		repo:    repo,
		logger:  logger,
		backlog: 3 * time.Hour,
	}
}

func (w *RollupWorker) Name() string { return "usage_rollup_scheduler" }

// jamTakLengkapTertua mengembalikan awal jam tertua pada [sejak, sampai)
// yang agregat usage_hourly-nya tidak sama dengan agregasi ulang requests
// mentah — per dimensi (api key/provider/model), termasuk nama cuplikan,
// cacah hasil, token, biaya, latensi/TTFT, histogram, dan unpriced.
//
// Versi lama hanya membandingkan jumlah permintaan (ST02/B-1965): koreksi
// historis biaya/token atau pemindahan dimensi yang menjaga jumlah tetap
// tidak pernah memicu perhitungan ulang, dan laporan menyimpang dari
// sumber selamanya. Jam yang baris mentahnya sudah dibuang retensi tidak
// dinilai (tidak ada di CTE mentah), jadi ringkasannya tidak dituntut
// nol. Nil berarti semua jam pada rentang cocok persis.
func (w *RollupWorker) jamTakLengkapTertua(ctx context.Context, sejak, sampai time.Time) (*time.Time, error) {
	var bucket *time.Time
	err := w.pool.QueryRow(ctx, `
		with mentah as (
			select date_trunc('hour', created_at, 'UTC') as b,
				api_key_id, max(api_key_name) as api_key_name,
				provider_id, max(provider_name) as provider_name,
				model_id, max(model_name) as model_name,
				count(*) as request_count,
				count(*) filter (where status_code < 400 and error_type is null) as success_count,
				count(*) filter (where status_code >= 400 or error_type is not null) as error_count,
				count(*) filter (where error_type = 'timeout') as timeout_count,
				coalesce(sum(retry_count), 0) as retry_count,
				coalesce(sum(failover_count), 0) as failover_count,
				coalesce(sum(input_tokens), 0) as input_tokens,
				coalesce(sum(output_tokens), 0) as output_tokens,
				coalesce(sum(cached_input_tokens), 0) as cached_input_tokens,
				coalesce(sum(reasoning_tokens), 0) as reasoning_tokens,
				coalesce(sum(total_tokens), 0) as total_tokens,
				coalesce(sum(cost_usd), 0) as cost_usd,
				coalesce(sum(latency_ms), 0) as latency_sum_ms,
				count(latency_ms) as latency_count,
				max(latency_ms) as latency_max_ms,
				percentile_disc(0.50) within group (order by latency_ms) as latency_p50_ms,
				percentile_disc(0.90) within group (order by latency_ms) as latency_p90_ms,
				percentile_disc(0.95) within group (order by latency_ms) as latency_p95_ms,
				percentile_disc(0.99) within group (order by latency_ms) as latency_p99_ms,
				usage_histogram_of(latency_ms) as latency_hist,
				coalesce(sum(ttft_ms), 0) as ttft_sum_ms,
				count(ttft_ms) as ttft_count,
				max(ttft_ms) as ttft_max_ms,
				percentile_disc(0.50) within group (order by ttft_ms) as ttft_p50_ms,
				percentile_disc(0.90) within group (order by ttft_ms) as ttft_p90_ms,
				percentile_disc(0.95) within group (order by ttft_ms) as ttft_p95_ms,
				percentile_disc(0.99) within group (order by ttft_ms) as ttft_p99_ms,
				usage_histogram_of(ttft_ms) as ttft_hist,
				count(*) filter (where unpriced) as unpriced_count
			from requests
			where created_at >= $1 and created_at < $2
			group by 1, api_key_id, provider_id, model_id
		)
		select coalesce(m.b, a.bucket)
		from mentah m
		full join usage_hourly a
		  on a.bucket = m.b
		 and a.api_key_id is not distinct from m.api_key_id
		 and a.provider_id is not distinct from m.provider_id
		 and a.model_id is not distinct from m.model_id
		where (m.b is not null or a.bucket in (select b from mentah))
		  and (m.b is null or a.bucket is null
			or a.api_key_name is distinct from m.api_key_name
			or a.provider_name is distinct from m.provider_name
			or a.model_name is distinct from m.model_name
			or a.request_count <> m.request_count
			or a.success_count <> m.success_count
			or a.error_count <> m.error_count
			or a.timeout_count <> m.timeout_count
			or a.retry_count <> m.retry_count
			or a.failover_count <> m.failover_count
			or a.input_tokens <> m.input_tokens
			or a.output_tokens <> m.output_tokens
			or a.cached_input_tokens <> m.cached_input_tokens
			or a.reasoning_tokens <> m.reasoning_tokens
			or a.total_tokens <> m.total_tokens
			or a.cost_usd <> m.cost_usd
			or a.latency_sum_ms <> m.latency_sum_ms
			or a.latency_count <> m.latency_count
			or a.latency_max_ms is distinct from m.latency_max_ms
			or a.latency_p50_ms is distinct from m.latency_p50_ms
			or a.latency_p90_ms is distinct from m.latency_p90_ms
			or a.latency_p95_ms is distinct from m.latency_p95_ms
			or a.latency_p99_ms is distinct from m.latency_p99_ms
			or a.latency_hist <> m.latency_hist
			or a.ttft_sum_ms <> m.ttft_sum_ms
			or a.ttft_count <> m.ttft_count
			or a.ttft_max_ms is distinct from m.ttft_max_ms
			or a.ttft_p50_ms is distinct from m.ttft_p50_ms
			or a.ttft_p90_ms is distinct from m.ttft_p90_ms
			or a.ttft_p95_ms is distinct from m.ttft_p95_ms
			or a.ttft_p99_ms is distinct from m.ttft_p99_ms
			or a.ttft_hist <> m.ttft_hist
			or a.unpriced_count <> m.unpriced_count)
		order by 1 asc
		limit 1`, sejak, sampai).Scan(&bucket)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	return bucket, nil
}

// lantaiData mengembalikan batas bawah pemindaian pemulihan: jam terawal yang
// datanya MASIH ADA, dari requests mentah maupun usage_hourly. Nil berarti
// belum ada data sama sekali.
//
// Versi lama memindai dari jendela tetap "45 hari yang lalu" (audit3 V-DT-08):
// jam tak-ter-rollup yang lebih tua dari 45 hari tidak pernah ditemukan lagi
// (audit3 V-DT-07), sementara datanya sendiri sudah lama dibuang retensi atau
// justru masih ada — tak satu pun dibuktikan. Memindai dari data tertua yang
// benar-benar ada membuat lantai itu sebuah watermark yang jujur: yang sudah
// dibuang retensi memang tidak bisa (dan tidak perlu) dipulihkan, yang masih
// ada pasti terjangkau.
func (w *RollupWorker) lantaiData(ctx context.Context) (*time.Time, error) {
	var lantai *time.Time
	err := w.pool.QueryRow(ctx, `
		select least(
			(select date_trunc('hour', min(created_at), 'UTC') from requests),
			(select date_trunc('hour', min(bucket), 'UTC') from usage_hourly)
		)`).Scan(&lantai)
	if err != nil {
		return nil, err
	}
	return lantai, nil
}

// hariTakLengkap mengembalikan awal hari-hari lampau (sebelum awalHariIni) pada
// [sejak, awalHariIni) yang agregat usage_daily-nya tidak sama dengan
// gabungan usage_hourly hari itu — per dimensi, termasuk nama, cacah,
// token, biaya, latensi/TTFT, histogram gabungan, persentil turunannya,
// dan unpriced (ST02/B-1965; versi lama hanya membandingkan jumlah
// permintaan). Tertua dulu, maksimal batas hari.
func (w *RollupWorker) hariTakLengkap(ctx context.Context, sejak, awalHariIni time.Time, batas int) ([]time.Time, error) {
	rows, err := w.pool.Query(ctx, `
		with per_jam as (
			select date_trunc('day', bucket, 'UTC') as harinya,
				api_key_id, max(api_key_name) as api_key_name,
				provider_id, max(provider_name) as provider_name,
				model_id, max(model_name) as model_name,
				coalesce(sum(request_count), 0) as request_count,
				coalesce(sum(success_count), 0) as success_count,
				coalesce(sum(error_count), 0) as error_count,
				coalesce(sum(timeout_count), 0) as timeout_count,
				coalesce(sum(retry_count), 0) as retry_count,
				coalesce(sum(failover_count), 0) as failover_count,
				coalesce(sum(input_tokens), 0) as input_tokens,
				coalesce(sum(output_tokens), 0) as output_tokens,
				coalesce(sum(cached_input_tokens), 0) as cached_input_tokens,
				coalesce(sum(reasoning_tokens), 0) as reasoning_tokens,
				coalesce(sum(total_tokens), 0) as total_tokens,
				coalesce(sum(cost_usd), 0) as cost_usd,
				coalesce(sum(latency_sum_ms), 0) as latency_sum_ms,
				coalesce(sum(latency_count), 0) as latency_count,
				max(latency_max_ms) as latency_max_ms,
				usage_histogram_sum(latency_hist) as latency_hist,
				coalesce(sum(ttft_sum_ms), 0) as ttft_sum_ms,
				coalesce(sum(ttft_count), 0) as ttft_count,
				max(ttft_max_ms) as ttft_max_ms,
				usage_histogram_sum(ttft_hist) as ttft_hist,
				coalesce(sum(unpriced_count), 0) as unpriced_count
			from usage_hourly
			where bucket >= $1 and bucket < $2
			group by 1, api_key_id, provider_id, model_id
		)
		select distinct coalesce(j.harinya, h.bucket)
		from per_jam j
		full join usage_daily h
		  on h.bucket = j.harinya
		 and h.api_key_id is not distinct from j.api_key_id
		 and h.provider_id is not distinct from j.provider_id
		 and h.model_id is not distinct from j.model_id
		where coalesce(j.harinya, h.bucket) >= date_trunc('day', $1::timestamptz, 'UTC')
		  and coalesce(j.harinya, h.bucket) < $2
		  and (j.harinya is null or h.bucket is null
			or h.api_key_name is distinct from j.api_key_name
			or h.provider_name is distinct from j.provider_name
			or h.model_name is distinct from j.model_name
			or h.request_count <> j.request_count
			or h.success_count <> j.success_count
			or h.error_count <> j.error_count
			or h.timeout_count <> j.timeout_count
			or h.retry_count <> j.retry_count
			or h.failover_count <> j.failover_count
			or h.input_tokens <> j.input_tokens
			or h.output_tokens <> j.output_tokens
			or h.cached_input_tokens <> j.cached_input_tokens
			or h.reasoning_tokens <> j.reasoning_tokens
			or h.total_tokens <> j.total_tokens
			or h.cost_usd <> j.cost_usd
			or h.latency_sum_ms <> j.latency_sum_ms
			or h.latency_count <> j.latency_count
			or h.latency_max_ms is distinct from j.latency_max_ms
			or h.latency_p50_ms is distinct from usage_histogram_percentile(j.latency_hist, 0.50)::int
			or h.latency_p90_ms is distinct from usage_histogram_percentile(j.latency_hist, 0.90)::int
			or h.latency_p95_ms is distinct from usage_histogram_percentile(j.latency_hist, 0.95)::int
			or h.latency_p99_ms is distinct from usage_histogram_percentile(j.latency_hist, 0.99)::int
			or h.latency_hist <> j.latency_hist
			or h.ttft_sum_ms <> j.ttft_sum_ms
			or h.ttft_count <> j.ttft_count
			or h.ttft_max_ms is distinct from j.ttft_max_ms
			or h.ttft_p50_ms is distinct from usage_histogram_percentile(j.ttft_hist, 0.50)::int
			or h.ttft_p90_ms is distinct from usage_histogram_percentile(j.ttft_hist, 0.90)::int
			or h.ttft_p95_ms is distinct from usage_histogram_percentile(j.ttft_hist, 0.95)::int
			or h.ttft_p99_ms is distinct from usage_histogram_percentile(j.ttft_hist, 0.99)::int
			or h.ttft_hist <> j.ttft_hist
			or h.unpriced_count <> j.unpriced_count)
		order by 1 asc
		limit $3`, sejak, awalHariIni, batas)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []time.Time
	for rows.Next() {
		var h time.Time
		if err := rows.Scan(&h); err != nil {
			return nil, err
		}
		out = append(out, h)
	}
	return out, rows.Err()
}

// Run mengeksekusi perhitungan rollup pemakaian untuk jendela waktu ke belakang.
//
// Tiga tahap, urutannya penting:
//  1. Jendela biasa (3 jam terakhir) — selalu didahulukan agar dasbor dekat
//     tidak pernah menunggu tunggakan lama selesai.
//  2. Pemulihan jam: jam tak-lengkap tertua sejak lantai data dikejar,
//     dicicil maksimal batasPulihJamPerPutaran jam per putaran.
//  3. Perbaikan hari: hari lampau yang total hariannya menyimpang dari total
//     jamnya ditulis ulang, maksimal batasPulihHariPerPutaran hari.
//
// Kegagalan tahap 2/3 tidak membatalkan tahap lain, tetapi membuat Run
// mengembalikan error gabungan: putaran yang sebagian gagal tidak boleh
// tercatat sukses.
func (w *RollupWorker) Run(ctx context.Context) error {
	unlock, ok, err := TryAdvisoryLock(ctx, w.pool, LockRollup)
	if err != nil {
		return repo.Err("advisory lock rollup", err)
	}
	if !ok {
		return ErrJobSkipped
	}
	defer unlock()

	now := time.Now().UTC()
	// Jendela belakang: dari 3 jam lalu sampai akhir jam berjalan.
	from := now.Add(-w.backlog).Truncate(time.Hour)
	to := now.Add(time.Hour).Truncate(time.Hour)

	jam, hari, err := w.repo.RollupRange(ctx, from, to)
	if err != nil {
		return repo.Err(fmt.Sprintf("eksekusi RollupRange [%s..%s]", from.Format(time.RFC3339), to.Format(time.RFC3339)), err)
	}
	w.logger.DebugContext(ctx, "rollup pemakaian berhasil dieksekusi",
		"dari", from.Format(time.RFC3339),
		"sampai", to.Format(time.RFC3339),
		"baris_jam", jam,
		"baris_hari", hari,
	)

	lantai, err := w.lantaiData(ctx)
	if err != nil {
		return repo.Err("menentukan lantai data rollup", err)
	}
	if lantai == nil {
		return nil // belum ada data sama sekali; tidak ada yang dipulihkan
	}

	var errs []error

	// Tahap 2: kejar jam tak-lengkap yang lebih tua dari jendela biasa.
	if tertua, err := w.jamTakLengkapTertua(ctx, *lantai, from); err != nil {
		errs = append(errs, repo.Err("pencarian jam rollup tak lengkap", err))
	} else if tertua != nil {
		sampai := tertua.Add(time.Duration(batasPulihJamPerPutaran) * time.Hour)
		if sampai.After(from) {
			sampai = from
		}
		w.logger.InfoContext(ctx, "rollup memulihkan jam tak lengkap akibat downtime",
			"dari", tertua.Format(time.RFC3339), "sampai", sampai.Format(time.RFC3339))
		if _, _, err := w.repo.RollupRange(ctx, *tertua, sampai); err != nil {
			errs = append(errs, repo.Err(fmt.Sprintf("pemulihan rollup jam [%s..%s]", tertua.Format(time.RFC3339), sampai.Format(time.RFC3339)), err))
		}
	}

	// Tahap 3: perbaiki hari lampau yang hariannya menyimpang dari jamnya.
	awalHariIni := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	if hariBermasalah, err := w.hariTakLengkap(ctx, *lantai, awalHariIni, batasPulihHariPerPutaran); err != nil {
		errs = append(errs, repo.Err("pencarian hari rollup tak lengkap", err))
	} else {
		for _, h := range hariBermasalah {
			w.logger.InfoContext(ctx, "rollup memperbaiki hari tak lengkap", "hari", h.Format("2006-01-02"))
			if _, err := w.repo.RollupDaily(ctx, h); err != nil {
				errs = append(errs, repo.Err(fmt.Sprintf("perbaikan rollup harian %s", h.Format("2006-01-02")), err))
			}
		}
	}

	return errors.Join(errs...)
}
