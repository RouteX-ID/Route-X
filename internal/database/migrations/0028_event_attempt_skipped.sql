-- Migrasi 0028 — jenis event attempt_skipped (B-1324).
--
-- Timeline request_events mencatat SEMUA percobaan yang dilewati mesin
-- eksekusi (SkipReason terisi) sebagai circuit_open, padahal hanya satu
-- dari lima alasan lewatan yang benar-benar pemutus arus: sisanya kunci
-- kuota dan gerbang kuota habis serta slot konkurensi penuh (ketiganya
-- rate_limited, sudah ada di kosakata) dan model kandidat yang sudah
-- ditolak invalid_request pada permintaan yang sama. Untuk sebab terakhir
-- itu tidak ada jenis yang jujur di kosakata lama: attempt_failed akan
-- mengklaim upstream dihubungi padahal tidak pernah. Constraint diganti
-- dengan daftar lama + satu nilai baru; tidak ada baris lama yang
-- ditulis ulang — baris lewatan lama tetap circuit_open apa adanya
-- sebagai catatan zamannya.

alter table request_events
    drop constraint if exists request_events_kind_valid;

alter table request_events
    add constraint request_events_kind_valid check (kind in (
        'attempt_started', 'attempt_succeeded', 'attempt_failed',
        'retry_scheduled', 'failover', 'circuit_open', 'rate_limited',
        'budget_exceeded', 'content_blocked', 'stream_started', 'stream_completed',
        'cache_hit', 'finish_reason_unknown', 'attempt_skipped'
    ));
