-- Migrasi 0029 — penjaga nilai yang hilang: unpriced_count terikat
-- (B-1448) dan batas laju positif (lapisan DB B-1446).
--
-- 1. usage_hourly/usage_daily.unpriced_count lahir di 0024 TANPA
--    penjaga, padahal semua kolom hitung saudaranya dijaga di 0007
--    (counts_nonneg, outcome_consistent, sample_bounded). Satu-satunya
--    penulisnya adalah rollup, yang menurut konstruksinya selalu
--    menulis 0 <= unpriced_count <= request_count — tetapi kolomnya
--    sendiri menerima -1 atau request_count+1 dari penulis mana pun.
--    Constraint baru menegaskan batas yang sama: nonnegatif dan tidak
--    melebihi request_count bucket-nya.
--
-- 2. rate_limits tidak punya penjaga positif, tidak seperti tabel
--    saudaranya di migrasi yang sama (api_keys_limits_positive dan
--    budgets_limit_positive di 0005). Penegak membaca nilai <= 0
--    sebagai "dimensi tidak ditegakkan", jadi baris yang batasnya 0
--    atau negatif tersimpan "aktif" tanpa menegakkan apa pun.
--    Constraint baru mengikuti pola api_keys_limits_positive persis:
--    NULL tetap sah (tanpa batas), nilai yang hadir harus > 0.
--
-- Data warisan: mengikuti pola 0019 — bila ada baris lama yang
-- melanggar, constraint dipasang NOT VALID (baris baru tetap dijaga,
-- baris lama diteriakkan lewat warning + sensus NOT VALID pasca-
-- migrasi) alih-alih menggagalkan migrasi; instalasi bersih mendapat
-- constraint tervalidasi penuh.

do $$
declare
    pelanggar bigint;
begin
    select count(*) into pelanggar
    from usage_hourly
    where not (unpriced_count >= 0 and unpriced_count <= request_count);

    alter table usage_hourly drop constraint if exists usage_hourly_unpriced_bounded;

    if pelanggar > 0 then
        raise warning 'migrasi 0029: % baris usage_hourly melanggar batas unpriced_count baru; constraint dipasang NOT VALID. Perbaiki baris tersebut, lalu jalankan: alter table usage_hourly validate constraint usage_hourly_unpriced_bounded;', pelanggar;
        alter table usage_hourly
            add constraint usage_hourly_unpriced_bounded
            check (unpriced_count >= 0 and unpriced_count <= request_count) not valid;
    else
        alter table usage_hourly
            add constraint usage_hourly_unpriced_bounded
            check (unpriced_count >= 0 and unpriced_count <= request_count);
    end if;
end $$;

do $$
declare
    pelanggar bigint;
begin
    select count(*) into pelanggar
    from usage_daily
    where not (unpriced_count >= 0 and unpriced_count <= request_count);

    alter table usage_daily drop constraint if exists usage_daily_unpriced_bounded;

    if pelanggar > 0 then
        raise warning 'migrasi 0029: % baris usage_daily melanggar batas unpriced_count baru; constraint dipasang NOT VALID. Perbaiki baris tersebut, lalu jalankan: alter table usage_daily validate constraint usage_daily_unpriced_bounded;', pelanggar;
        alter table usage_daily
            add constraint usage_daily_unpriced_bounded
            check (unpriced_count >= 0 and unpriced_count <= request_count) not valid;
    else
        alter table usage_daily
            add constraint usage_daily_unpriced_bounded
            check (unpriced_count >= 0 and unpriced_count <= request_count);
    end if;
end $$;

do $$
declare
    pelanggar bigint;
begin
    select count(*) into pelanggar
    from rate_limits
    where not (
        (requests_per_second   is null or requests_per_second   > 0) and
        (requests_per_minute   is null or requests_per_minute   > 0) and
        (tokens_per_minute     is null or tokens_per_minute     > 0) and
        (daily_request_limit   is null or daily_request_limit   > 0) and
        (monthly_request_limit is null or monthly_request_limit > 0) and
        (daily_token_limit     is null or daily_token_limit     > 0) and
        (monthly_token_limit   is null or monthly_token_limit   > 0)
    );

    alter table rate_limits drop constraint if exists rate_limits_limits_positive;

    if pelanggar > 0 then
        raise warning 'migrasi 0029: % baris rate_limits mempunyai batas <= 0; constraint dipasang NOT VALID. Perbaiki baris tersebut (isi nilai positif atau kosongkan kolomnya), lalu jalankan: alter table rate_limits validate constraint rate_limits_limits_positive;', pelanggar;
        alter table rate_limits
            add constraint rate_limits_limits_positive check (
                (requests_per_second   is null or requests_per_second   > 0) and
                (requests_per_minute   is null or requests_per_minute   > 0) and
                (tokens_per_minute     is null or tokens_per_minute     > 0) and
                (daily_request_limit   is null or daily_request_limit   > 0) and
                (monthly_request_limit is null or monthly_request_limit > 0) and
                (daily_token_limit     is null or daily_token_limit     > 0) and
                (monthly_token_limit   is null or monthly_token_limit   > 0)
            ) not valid;
    else
        alter table rate_limits
            add constraint rate_limits_limits_positive check (
                (requests_per_second   is null or requests_per_second   > 0) and
                (requests_per_minute   is null or requests_per_minute   > 0) and
                (tokens_per_minute     is null or tokens_per_minute     > 0) and
                (daily_request_limit   is null or daily_request_limit   > 0) and
                (monthly_request_limit is null or monthly_request_limit > 0) and
                (daily_token_limit     is null or daily_token_limit     > 0) and
                (monthly_token_limit   is null or monthly_token_limit   > 0)
            );
    end if;
end $$;
