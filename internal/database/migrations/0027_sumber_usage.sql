-- ==============================================================================
-- Route-X Migration 0027: Penanda Sumber Usage (upstream | lantai)
-- ==============================================================================
-- Menambahkan kolom usage_source ke requests (Fase 45, P1-a).
--
-- Latar: finalisasi lantai pemakaian mengisi sisi usage yang kosong
-- dari upstream dengan taksiran (byte konten / taksiran prompt).
-- Sebelum kolom ini, baris requests tidak bisa dibedakan asal
-- angkanya: angka taksiran tercatat persis seperti angka laporan
-- upstream, sehingga penyelidikan tagihan dan audit kuota tidak
-- punya cara menyatakan "angka ini sebagian taksiran".
--
-- Domain kolom PERSIS dua nilai non-NULL:
--   'upstream' — angka final seluruhnya laporan upstream; lantai
--                tidak mengubah sisi mana pun.
--   'lantai'   — lantai mengisi sedikitnya satu sisi (input atau
--                output) yang kosong dari upstream.
--
-- Kolom NULLABLE tanpa nilai bawaan dan TANPA backfill: baris lama
-- (NULL) berarti sumber usagenya tidak tercatat sebelum Fase 45 —
-- bukan 'upstream', karena mengklaimnya berarti mengarang asal
-- angka yang tidak pernah dicatat. Baris baru pun tetap NULL bila
-- permintaannya tidak pernah melewati finalisasi pemakaian (gagal
-- sebelum eksekusi, penolakan middleware, cache HIT yang sumber
-- angka entrinya tidak tersimpan).
-- ==============================================================================

alter table requests
    add column if not exists usage_source text;

alter table requests
    drop constraint if exists requests_usage_source_valid;

alter table requests
    add constraint requests_usage_source_valid
    check (usage_source is null or usage_source in ('upstream', 'lantai'));

comment on column requests.usage_source is 'Sumber angka usage baris ini (Fase 45): ''upstream'' = seluruhnya laporan upstream, ''lantai'' = lantai pemakaian mengisi sedikitnya satu sisi kosong dengan taksiran. NULL = tidak tercatat — semua baris sebelum Fase 45 dan baris yang tidak melewati finalisasi pemakaian.';
