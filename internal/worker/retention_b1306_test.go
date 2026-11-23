package worker

// Spek pengunci B-1306 (Putaran Bersih Logika #34, K34-01).
//
// deleteHealthChecksBatch adalah satu-satunya dari empat pembersih
// berbatch yang berhenti DIAM-DIAM saat plafon iterasinya tercapai
// (50 × 5.000 = 250.000 baris per putaran): tidak ada peringatan,
// Run() tercatat sukses penuh, dan sisa tunggakan tak terlihat dari
// sinyal operasional mana pun — sementara deleteAuditLogsBatch,
// deletePayloadsBatch, dan deleteWebhookDeliveriesBatch semuanya
// memperingatkan "mencapai batas iterasi" pada keadaan yang sama.
// Spek ini mengunci paritasnya: plafon tercapai → peringatan tercatat;
// di bawah plafon → tuntas tanpa peringatan.

import (
	"bytes"
	"context"
	"log/slog"
	"strings"
	"testing"
	"time"
)

func TestB1306HealthChecksPlafonMemperingatkan(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()

	var provID string
	if err := pool.QueryRow(ctx, `insert into providers (name, display_name, kind, base_url)
		values ('b1306-hc-cap', 'B1306 HC Cap', 'openai', 'https://example.invalid') returning id::text`).Scan(&provID); err != nil {
		t.Fatalf("tanam provider: %v", err)
	}
	const total = 250001
	if _, err := pool.Exec(ctx, `insert into health_checks (provider_id, checked_at, status)
		select $1::uuid, now() - interval '30 days', 'healthy' from generate_series(1, $2)`, provID, total); err != nil {
		t.Fatalf("tanam health_checks: %v", err)
	}

	var logBuf bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&logBuf, nil))
	w := NewRetentionWorker(pool, nil, nil, 30, 7, 365, logger)

	cutoff := time.Now().UTC().AddDate(0, 0, -7)
	if err := w.deleteHealthChecksBatch(ctx, cutoff); err != nil {
		t.Fatalf("deleteHealthChecksBatch: %v", err)
	}

	var sisa int
	if err := pool.QueryRow(ctx, `select count(*) from health_checks where checked_at < $1`, cutoff).Scan(&sisa); err != nil {
		t.Fatalf("hitung sisa: %v", err)
	}
	if sisa != total-250000 {
		t.Fatalf("sisa = %d, mau %d (plafon 50×5000 harus yang berhenti, bukan kegagalan lain)", sisa, total-250000)
	}
	if !strings.Contains(logBuf.String(), "penghapusan health_checks mencapai batas iterasi") {
		t.Fatalf("plafon tercapai tetapi TIDAK ada peringatan batas iterasi di log: %q", logBuf.String())
	}
}

func TestB1306HealthChecksDiBawahPlafonTuntasDiam(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()

	var provID string
	if err := pool.QueryRow(ctx, `insert into providers (name, display_name, kind, base_url)
		values ('b1306-hc-bawah', 'B1306 HC Bawah', 'openai', 'https://example.invalid') returning id::text`).Scan(&provID); err != nil {
		t.Fatalf("tanam provider: %v", err)
	}
	if _, err := pool.Exec(ctx, `insert into health_checks (provider_id, checked_at, status)
		select $1::uuid, now() - interval '30 days', 'healthy' from generate_series(1, 10)`, provID); err != nil {
		t.Fatalf("tanam health_checks: %v", err)
	}

	var logBuf bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&logBuf, nil))
	w := NewRetentionWorker(pool, nil, nil, 30, 7, 365, logger)

	cutoff := time.Now().UTC().AddDate(0, 0, -7)
	if err := w.deleteHealthChecksBatch(ctx, cutoff); err != nil {
		t.Fatalf("deleteHealthChecksBatch: %v", err)
	}
	var sisa int
	if err := pool.QueryRow(ctx, `select count(*) from health_checks where checked_at < $1`, cutoff).Scan(&sisa); err != nil {
		t.Fatalf("hitung sisa: %v", err)
	}
	if sisa != 0 {
		t.Fatalf("sisa = %d, mau 0 untuk beban di bawah plafon", sisa)
	}
	if strings.Contains(logBuf.String(), "batas iterasi") {
		t.Fatalf("peringatan batas iterasi muncul padahal beban tuntas: %q", logBuf.String())
	}
}
