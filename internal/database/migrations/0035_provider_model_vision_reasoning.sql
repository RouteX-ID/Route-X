-- Migrasi 0035 — kemampuan vision/reasoning per pemetaan (RT01 audit Astra).
--
-- supports_streaming/supports_tools sudah per pemetaan, tetapi gambar dan
-- penalaran hanya dinyatakan di models.capabilities (per model kanonik):
-- dua pemetaan model yang sama tidak bisa dibedakan, jadi permintaan
-- bergambar bisa jatuh ke pemetaan yang tidak menerima gambar padahal
-- pemetaan lain sanggup.
--
-- Tri-state yang disengaja: NULL = belum diketahui, true = mendukung,
-- false = eksplisit tidak mendukung. Tanpa DEFAULT dan tanpa backfill:
-- baris lama tetap NULL dan TIDAK disaring (perilaku persis sebelum
-- migrasi), hanya false eksplisit yang menyaring kandidat di router.
-- Biner lama aman: ia membaca kolom provider_models secara eksplisit.
alter table provider_models
    add column supports_vision boolean,
    add column supports_reasoning boolean;

comment on column provider_models.supports_vision is 'Tri-state: null belum diketahui (tidak disaring), false eksplisit tidak mendukung gambar.';
comment on column provider_models.supports_reasoning is 'Tri-state: null belum diketahui (tidak disaring), false eksplisit tidak mendukung penalaran.';
