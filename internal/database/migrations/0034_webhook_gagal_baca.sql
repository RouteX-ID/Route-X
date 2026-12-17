-- Migrasi 0034 — hitungan gagal membaca induk webhook (audit e175746 WH01/B-1924).
--
-- Gangguan baca sesaat saat dispatcher mengambil induk webhook sebelumnya
-- diperlakukan sama seperti induk terhapus: delivery ditinggalkan permanen
-- walau belum pernah dikirim. Kini kegagalan baca operasional dijadwalkan
-- ulang dengan jeda terbatas, dan hitungannya dipisah dari attempt_count
-- (upaya HTTP) supaya retry HTTP tidak terkuras oleh gangguan baca dan
-- kegagalan baca permanen tetap berhenti pada batasnya sendiri.

alter table webhook_deliveries
    add column read_failure_count int not null default 0,
    add constraint webhook_deliveries_read_failures_nonneg
        check (read_failure_count >= 0);

comment on column webhook_deliveries.read_failure_count is
    'Jumlah kegagalan berurutan membaca induk webhook sebelum pengiriman (WH01); terpisah dari attempt_count upaya HTTP, direset saat baca+HTTP tercatat.';
