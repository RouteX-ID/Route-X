-- Migrasi 0033 — CHECK batas provider, partisi aman race/TZ, yatim polimorfik.
--
-- Tiga perbaikan data dari audit 13 Des 2026 (B-1897):
--
-- 1. providers.rate_limit_rpm/tpm/max_concurrent dan
--    provider_models.max_context_window selama ini int tanpa CHECK,
--    padahal konsumennya tidak konsisten membaca nilai <= 0 (guard
--    mensyaratkan > 0, gateway membaca <= 0 sebagai tanpa batas, router
--    mengecualikan). Semantik yang dipertahankan adalah konsumen utama:
--    NULL = tanpa batas. Nilai lama <= 0 dinormalisasi menjadi NULL
--    SEBELUM constraint dipasang, supaya baris warisan tidak menggagalkan
--    migrasi dan perilakunya tidak berubah. Normalisasi ini tidak dapat
--    dibalik dari data saja (nilai asli <= 0 hilang); dump pra-deploy
--    adalah jalan pulangnya.
--
-- 2. create_monthly_partition (0019) memindahkan baris partisi DEFAULT
--    dengan CREATE TEMP AS SELECT lalu DELETE rentang yang sama sebagai
--    pernyataan terpisah tanpa lock: baris yang masuk di antara keduanya
--    ikut terhapus tanpa pernah ter-stash (hilang permanen senyap).
--    Batasnya juga `date` tanpa zona yang dibandingkan ke kolom
--    timestamptz, sehingga bergeser mengikuti TimeZone sesi. Versi ini
--    mengunci partisi DEFAULT ACCESS EXCLUSIVE sebelum stash dan memakai
--    batas timestamptz eksplisit UTC. Tanda tangan fungsi tidak berubah.
--
-- 3. budgets/rate_limits (scope+scope_id) dan bans (subject_kind+subject)
--    adalah rujukan polimorfik tanpa FK: menghapus induk meninggalkan
--    baris yatim. Migrasi ini membersihkan yatim lama; jalur delete
--    aplikasi kini menghapusnya dalam tx yang sama. scope global/ip dan
--    subject ip/ip_range tidak disentuh (tidak punya induk). Ban yang
--    sudah dicabut (lifted_at terisi) adalah riwayat audit dan
--    dipertahankan; hanya ban aktif yatim yang dibersihkan.
--    Perbandingan memakai id::text = scope_id, BUKAN cast scope_id ke
--    uuid: baris sampah warisan tidak boleh menggagalkan migrasi.
--    scope model menunjuk models.id (UUID), bukan nama model.

-- 1a. Normalisasi nilai lama <= 0 menjadi NULL (tanpa batas).
update providers set rate_limit_rpm = null where rate_limit_rpm <= 0;
update providers set rate_limit_tpm = null where rate_limit_tpm <= 0;
update providers set max_concurrent = null where max_concurrent <= 0;
update provider_models set max_context_window = null where max_context_window <= 0;

-- 1b. CHECK: NULL atau positif.
alter table providers
    add constraint providers_rate_limit_rpm_positive
        check (rate_limit_rpm is null or rate_limit_rpm > 0),
    add constraint providers_rate_limit_tpm_positive
        check (rate_limit_tpm is null or rate_limit_tpm > 0),
    add constraint providers_max_concurrent_positive
        check (max_concurrent is null or max_concurrent > 0);

alter table provider_models
    add constraint provider_models_max_context_window_positive
        check (max_context_window is null or max_context_window > 0);

-- 2. create_monthly_partition: lock sebelum stash + batas UTC eksplisit.
create or replace function create_monthly_partition(parent text, month date)
returns text as $$
declare
    start_at  timestamptz := date_trunc('month', month::timestamp) at time zone 'UTC';
    end_at    timestamptz := (date_trunc('month', month::timestamp) + interval '1 month') at time zone 'UTC';
    part      text := format('%s_%s', parent, to_char(start_at at time zone 'UTC', 'YYYYMM'));
    defpart   text := format('%s_default', parent);
    keycol    name;
    stash     text;
    ada_baris boolean := false;
begin
    if to_regclass(part) is not null then
        return part;
    end if;

    -- Kunci induk lebih dulu (W-3 review Neon PR #110): DML/SELECT
    -- produksi selalu mengunci parent sebelum anak, jadi mengunci
    -- defpart lebih dulu membuka AB-BA deadlock. CREATE TABLE ...
    -- PARTITION OF parent di bawah memang mengambil ACCESS EXCLUSIVE
    -- atas parent, jadi memajukannya ke sini tidak menaikkan level
    -- lock; sekaligus menserialisasi panggilan serentak, lalu cek
    -- ulang partisi di bawah lock.
    execute format('lock table %I in access exclusive mode', parent);
    if to_regclass(part) is not null then
        return part;
    end if;

    -- Pindahkan baris DEFAULT yang masuk rentang bulan ini keluar dulu.
    -- Lock ACCESS EXCLUSIVE atas partisi DEFAULT menutup jendela race
    -- antara stash dan DELETE: penulis bersamaan menunggu sampai
    -- transaksi pemanggil selesai, jadi tidak ada baris yang terhapus
    -- tanpa ter-stash. Tabel penampung bersifat sementara per-sesi dan
    -- dibuang eksplisit di akhir (bukan hanya ON COMMIT DROP) karena
    -- fungsi ini dipanggil berulang dalam satu transaksi oleh loop
    -- migrasi & maintainer.
    if to_regclass(defpart) is not null then
        execute format('lock table %I in access exclusive mode', defpart);
        select a.attname into keycol
        from pg_partitioned_table pt
        join pg_class c on c.oid = pt.partrelid
        join pg_attribute a on a.attrelid = c.oid and a.attnum = pt.partattrs[0]
        where c.relname = parent
          and c.relnamespace = current_schema()::regnamespace;
        if keycol is not null then
            stash := 'routex_pindah_' || part;
            execute format('drop table if exists %I', stash);
            execute format(
                'create temp table %I on commit drop as select * from %I where %I >= $1 and %I < $2',
                stash, defpart, keycol, keycol)
                using start_at, end_at;
            execute format('select exists (select 1 from %I)', stash) into ada_baris;
            if ada_baris then
                execute format('delete from %I where %I >= $1 and %I < $2', defpart, keycol, keycol)
                    using start_at, end_at;
            else
                -- N-3: jangan tunggu ON COMMIT DROP; fungsi ini bisa
                -- dipanggil berulang dalam satu transaksi.
                execute format('drop table %I', stash);
            end if;
        end if;
    end if;

    -- Batas ditulis sebagai literal timestamptz ber-offset +00 eksplisit
    -- agar tidak bergantung TimeZone sesi yang membuat partisi.
    execute format(
        'create table if not exists %I partition of %I for values from (%L) to (%L)',
        part, parent,
        to_char(start_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS+00'),
        to_char(end_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS+00')
    );

    if ada_baris then
        execute format('insert into %I select * from %I', parent, stash);
        execute format('drop table %I', stash);
    end if;
    return part;
end;
$$ language plpgsql;

comment on function create_monthly_partition(text, date) is
    'Membuat partisi bulanan bernama <parent>_YYYYMM bila belum ada; baris partisi DEFAULT dalam rentang dipindahkan ke partisi baru, bukan menggagalkan pembuatan. Batas bulan UTC eksplisit, induk dikunci lebih dulu lalu partisi DEFAULT selama pemindahan. Dipakai migrasi dan worker pemeliharaan.';

-- Pakukan search_path fungsi ke skema tempat ia dibuat (pola migrasi 0018:
-- skema dibaca dinamis dari current_schema(), bukan literal).
do $$
begin
    execute format('alter function %I.create_monthly_partition(text, date) set search_path = %I',
        current_schema(), current_schema());
end $$;

-- 3. Bersihkan yatim polimorfik lama. global/ip/ip_range tidak disentuh.
delete from budgets b
where b.scope = 'api_key'
  and not exists (select 1 from api_keys k where k.id::text = b.scope_id);
delete from budgets b
where b.scope = 'user'
  and not exists (select 1 from users u where u.id::text = b.scope_id);
delete from budgets b
where b.scope = 'provider'
  and not exists (select 1 from providers p where p.id::text = b.scope_id);
delete from budgets b
where b.scope = 'model'
  and not exists (select 1 from models m where m.id::text = b.scope_id);

delete from rate_limits r
where r.scope = 'api_key'
  and not exists (select 1 from api_keys k where k.id::text = r.scope_id);
delete from rate_limits r
where r.scope = 'user'
  and not exists (select 1 from users u where u.id::text = r.scope_id);
delete from rate_limits r
where r.scope = 'provider'
  and not exists (select 1 from providers p where p.id::text = r.scope_id);
delete from rate_limits r
where r.scope = 'model'
  and not exists (select 1 from models m where m.id::text = r.scope_id);

-- Ban aktif yatim saja; ban tercabut adalah riwayat audit.
delete from bans b
where b.subject_kind = 'api_key'
  and b.lifted_at is null
  and not exists (select 1 from api_keys k where k.id::text = b.subject);
delete from bans b
where b.subject_kind = 'user'
  and b.lifted_at is null
  and not exists (select 1 from users u where u.id::text = b.subject);
