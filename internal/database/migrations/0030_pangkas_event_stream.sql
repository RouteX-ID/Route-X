-- Migrasi 0030 — memangkas stream_started + stream_completed dari
-- kosakata kind timeline (B-1447).
--
-- Dua kind aliran itu lahir di kosakata migrasi 0006 tetapi tidak
-- pernah diterbitkan satu pun kode produksi: siklus hidup aliran
-- tidak pernah ditulis ke request_events, dan konstanta Go-nya pun
-- tidak mempunyai pemakai. Yang diterbitkan mulai B-1447 adalah
-- attempt_started / retry_scheduled / failover — ketiganya sudah
-- ada di kosakata sejak 0006, jadi migrasi ini murni pemangkasan:
-- constraint diganti dengan daftar 0028 dikurangi dua kind stream;
-- tidak ada baris lama yang ditulis ulang (dan tidak ada baris
-- stream yang bisa ada, karena kind-nya tidak pernah diterbitkan).

alter table request_events
    drop constraint if exists request_events_kind_valid;

alter table request_events
    add constraint request_events_kind_valid check (kind in (
        'attempt_started', 'attempt_succeeded', 'attempt_failed',
        'retry_scheduled', 'failover', 'circuit_open', 'rate_limited',
        'budget_exceeded', 'content_blocked',
        'cache_hit', 'finish_reason_unknown', 'attempt_skipped'
    ));
