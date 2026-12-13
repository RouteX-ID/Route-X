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
--    Partisi lama yang sudah terlanjur berbatas non-UTC dinormalisasi ke
--    batas UTC bulan namanya pada panggilan pertama sesudah upgrade,
--    supaya partisi bulan berikutnya tidak tumpang tindih/bercelah
--    (temuan Blacksmith PR #110; rincian di blok fungsi di bawah).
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

-- 2. create_monthly_partition: lock sebelum stash + batas UTC eksplisit
--    + transisi partisi lama berbatas non-UTC (temuan Blacksmith PR #110).
--
--    Partisi yang dibuat versi lama (0019) di sesi TimeZone non-UTC
--    berbatas bergeser: Maret America/New_York berakhir 1 April 04.00
--    UTC, sehingga partisi April UTC [00.00, ...) TUMPANG TINDIH dan
--    ditolak PostgreSQL; Maret Asia/Jakarta berakhir 31 Maret 17.00 UTC,
--    menyisakan celah yang barisnya terdampar di DEFAULT. Menyelaraskan
--    batas partisi baru ke ujung partisi lama bukan jalan keluar: bucket
--    jam awal bulan akan tinggal di partisi bulan sebelumnya dan
--    penjaga kelengkapan harian retensi usage_hourly menolak membuang
--    kedua partisi itu selamanya. Jadi panggilan pertama sesudah upgrade
--    MENORMALISASI semua partisi bulanan bergeser milik induk ini ke
--    batas UTC bulan namanya: baris penyeberang batas di-stash, partisi
--    di-detach lalu di-attach ulang berbatas UTC, baris stash dimasukkan
--    kembali lewat induk sehingga mendarat di partisi bulannya. Semua di
--    bawah lock ACCESS EXCLUSIVE induk dalam transaksi pemanggil —
--    kegagalan di tengah menggulung balik semuanya, tidak ada baris
--    hilang. Attach memvalidasi isi partisi (pindai sekali jalan per
--    partisi bergeser); sesudah transisi batas semua partisi persis UTC
--    dan jalur ini tidak pernah jalan lagi. Partisi DEFAULT wajib ada
--    selama transisi (migrasi membuatnya untuk keempat tabel) sebagai
--    tempat mendarat baris yang bulannya belum berpartisi; tanpa DEFAULT
--    baris semacam itu menggagalkan transaksi secara eksplisit, bukan
--    hilang senyap.
create or replace function create_monthly_partition(parent text, month date)
returns text as $$
declare
    start_at  timestamptz := date_trunc('month', month::timestamp) at time zone 'UTC';
    end_at    timestamptz := (date_trunc('month', month::timestamp) + interval '1 month') at time zone 'UTC';
    part      text := format('%s_%s', parent, to_char(start_at at time zone 'UTC', 'YYYYMM'));
    defpart   text := format('%s_default', parent);
    keycol    name;
    stash     text;
    stashes   text[] := '{}';
    ada_baris boolean;
    target_ada boolean;
    nama_bergeser  text[];
    awal_bergeser  timestamptz[];
    akhir_bergeser timestamptz[];
    rentang_default text := '';
    i int;
begin
    -- Sensus partisi bulanan bergeser: batas terbaca dari pg_get_expr
    -- (literalnya ber-offset, jadi instansnya benar di TimeZone sesi
    -- mana pun) dibandingkan ke batas UTC bulan pada namanya. Batas
    -- MINVALUE/MAXVALUE tidak cocok regex -> NULL -> ikut dinormalisasi.
    select coalesce(array_agg(relname order by relname), '{}'),
           coalesce(array_agg(utc_start order by relname), '{}'),
           coalesce(array_agg(utc_end order by relname), '{}')
      into nama_bergeser, awal_bergeser, akhir_bergeser
      from (
        select c.relname,
               (regexp_match(pg_get_expr(c.relpartbound, c.oid),
                    '^FOR VALUES FROM \(''([^'']+)''\) TO \(''([^'']+)''\)$'))[1]::timestamptz as bstart,
               (regexp_match(pg_get_expr(c.relpartbound, c.oid),
                    '^FOR VALUES FROM \(''([^'']+)''\) TO \(''([^'']+)''\)$'))[2]::timestamptz as bend,
               make_date(substr(c.relname, length(parent) + 2, 4)::int,
                         substr(c.relname, length(parent) + 6, 2)::int, 1)::timestamp
                   at time zone 'UTC' as utc_start,
               (make_date(substr(c.relname, length(parent) + 2, 4)::int,
                          substr(c.relname, length(parent) + 6, 2)::int, 1)
                    + interval '1 month') at time zone 'UTC' as utc_end
          from pg_inherits inh
          join pg_class c on c.oid = inh.inhrelid
          join pg_class p on p.oid = inh.inhparent
         where p.relname = parent
           and p.relnamespace = current_schema()::regnamespace
           and c.relnamespace = p.relnamespace
           and c.relname ~ ('^' || parent || '_[0-9]{6}$')
           and substr(c.relname, length(parent) + 6, 2)::int between 1 and 12
      ) batas
     where bstart is distinct from utc_start
        or bend is distinct from utc_end;
    target_ada := to_regclass(part) is not null;
    if target_ada and coalesce(array_length(nama_bergeser, 1), 0) = 0 then
        return part;
    end if;

    -- Kunci induk lebih dulu (W-3 review Neon PR #110): DML/SELECT
    -- produksi selalu mengunci parent sebelum anak, jadi mengunci
    -- defpart lebih dulu membuka AB-BA deadlock. CREATE TABLE ...
    -- PARTITION OF parent di bawah memang mengambil ACCESS EXCLUSIVE
    -- atas parent, jadi memajukannya ke sini tidak menaikkan level
    -- lock; sekaligus menserialisasi panggilan serentak, lalu sensus
    -- diulang di bawah lock (panggilan lain bisa saja baru saja
    -- menyelesaikan transisi).
    execute format('lock table %I in access exclusive mode', parent);
    select coalesce(array_agg(relname order by relname), '{}'),
           coalesce(array_agg(utc_start order by relname), '{}'),
           coalesce(array_agg(utc_end order by relname), '{}')
      into nama_bergeser, awal_bergeser, akhir_bergeser
      from (
        select c.relname,
               (regexp_match(pg_get_expr(c.relpartbound, c.oid),
                    '^FOR VALUES FROM \(''([^'']+)''\) TO \(''([^'']+)''\)$'))[1]::timestamptz as bstart,
               (regexp_match(pg_get_expr(c.relpartbound, c.oid),
                    '^FOR VALUES FROM \(''([^'']+)''\) TO \(''([^'']+)''\)$'))[2]::timestamptz as bend,
               make_date(substr(c.relname, length(parent) + 2, 4)::int,
                         substr(c.relname, length(parent) + 6, 2)::int, 1)::timestamp
                   at time zone 'UTC' as utc_start,
               (make_date(substr(c.relname, length(parent) + 2, 4)::int,
                          substr(c.relname, length(parent) + 6, 2)::int, 1)
                    + interval '1 month') at time zone 'UTC' as utc_end
          from pg_inherits inh
          join pg_class c on c.oid = inh.inhrelid
          join pg_class p on p.oid = inh.inhparent
         where p.relname = parent
           and p.relnamespace = current_schema()::regnamespace
           and c.relnamespace = p.relnamespace
           and c.relname ~ ('^' || parent || '_[0-9]{6}$')
           and substr(c.relname, length(parent) + 6, 2)::int between 1 and 12
      ) batas
     where bstart is distinct from utc_start
        or bend is distinct from utc_end;
    target_ada := to_regclass(part) is not null;
    if target_ada and coalesce(array_length(nama_bergeser, 1), 0) = 0 then
        return part;
    end if;

    select a.attname into keycol
    from pg_partitioned_table pt
    join pg_class c on c.oid = pt.partrelid
    join pg_attribute a on a.attrelid = c.oid and a.attnum = pt.partattrs[0]
    where c.relname = parent
      and c.relnamespace = current_schema()::regnamespace;

    -- Lock partisi DEFAULT dan partisi bergeser sesudah induk: penulis
    -- langsung ke partisi (melewati induk) tidak boleh menyisipkan baris
    -- penyeberang batas di antara stash dan detach/attach.
    if to_regclass(defpart) is not null then
        execute format('lock table %I in access exclusive mode', defpart);
    end if;
    for i in 1 .. coalesce(array_length(nama_bergeser, 1), 0) loop
        execute format('lock table %I in access exclusive mode', nama_bergeser[i]);
    end loop;

    if keycol is not null then
        -- Stash baris penyeberang batas dari tiap partisi bergeser.
        -- Tabel penampung sementara per-sesi dibuang eksplisit di akhir
        -- (bukan hanya ON COMMIT DROP) karena fungsi ini dipanggil
        -- berulang dalam satu transaksi oleh loop migrasi & maintainer.
        -- Semua rujukan stash berkualifikasi pg_temp. eksplisit: DROP
        -- tak berkualifikasi mengikuti search_path fungsi (skema induk)
        -- dan bisa menghapus tabel PERMANEN senama routex_pindah_*
        -- (Blacksmith P1 PR #110).
        for i in 1 .. coalesce(array_length(nama_bergeser, 1), 0) loop
            stash := 'routex_pindah_' || nama_bergeser[i];
            execute format('drop table if exists pg_temp.%I', stash);
            execute format(
                'create temp table pg_temp.%I on commit drop as select * from %I where %I < $1 or %I >= $2',
                stash, nama_bergeser[i], keycol, keycol)
                using awal_bergeser[i], akhir_bergeser[i];
            execute format('select exists (select 1 from pg_temp.%I)', stash) into ada_baris;
            if ada_baris then
                execute format('delete from %I where %I < $1 or %I >= $2',
                    nama_bergeser[i], keycol, keycol)
                    using awal_bergeser[i], akhir_bergeser[i];
                stashes := stashes || stash;
            else
                execute format('drop table pg_temp.%I', stash);
            end if;
        end loop;

        -- Stash baris DEFAULT yang masuk rentang partisi bergeser
        -- (sesudah dinormalisasi) dan rentang target bila belum ada:
        -- baris itu melanggar constraint DEFAULT begitu partisi
        -- berbatas UTC terpasang, dan harus mendarat di partisi
        -- bulannya, bukan menggagalkan attach/create. Lock ACCESS
        -- EXCLUSIVE atas DEFAULT di atas menutup jendela race antara
        -- stash dan DELETE.
        if to_regclass(defpart) is not null then
            for i in 1 .. coalesce(array_length(nama_bergeser, 1), 0) loop
                rentang_default := rentang_default || format(
                    ' or (%I >= %L and %I < %L)', keycol,
                    to_char(awal_bergeser[i] at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS+00'),
                    keycol,
                    to_char(akhir_bergeser[i] at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS+00'));
            end loop;
            if not target_ada then
                rentang_default := rentang_default || format(
                    ' or (%I >= %L and %I < %L)', keycol,
                    to_char(start_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS+00'),
                    keycol,
                    to_char(end_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS+00'));
            end if;
            if rentang_default <> '' then
                stash := 'routex_pindah_' || defpart;
                execute format('drop table if exists pg_temp.%I', stash);
                execute format(
                    'create temp table pg_temp.%I on commit drop as select * from %I where %s',
                    stash, defpart, substr(rentang_default, 5));
                execute format('select exists (select 1 from pg_temp.%I)', stash) into ada_baris;
                if ada_baris then
                    execute format('delete from %I where %s', defpart, substr(rentang_default, 5));
                    stashes := stashes || stash;
                else
                    execute format('drop table pg_temp.%I', stash);
                end if;
            end if;
        end if;
    end if;

    -- Detach semua partisi bergeser dulu (attach satu per satu bisa
    -- tumpang tindih tetangga yang masih bergeser), lalu attach ulang
    -- berbatas UTC bulan namanya. Batas ditulis literal timestamptz
    -- ber-offset +00 eksplisit agar tidak bergantung TimeZone sesi.
    for i in 1 .. coalesce(array_length(nama_bergeser, 1), 0) loop
        execute format('alter table %I detach partition %I', parent, nama_bergeser[i]);
    end loop;
    for i in 1 .. coalesce(array_length(nama_bergeser, 1), 0) loop
        execute format(
            'alter table %I attach partition %I for values from (%L) to (%L)',
            parent, nama_bergeser[i],
            to_char(awal_bergeser[i] at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS+00'),
            to_char(akhir_bergeser[i] at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS+00'));
    end loop;

    if not target_ada then
        execute format(
            'create table if not exists %I partition of %I for values from (%L) to (%L)',
            part, parent,
            to_char(start_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS+00'),
            to_char(end_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS+00'));
    end if;

    -- Masukkan kembali semua stash lewat induk: baris mendarat di
    -- partisi bulan UTC-nya, atau DEFAULT bila bulannya belum
    -- berpartisi.
    foreach stash in array stashes loop
        execute format('insert into %I select * from pg_temp.%I', parent, stash);
        execute format('drop table pg_temp.%I', stash);
    end loop;
    return part;
end;
$$ language plpgsql;

comment on function create_monthly_partition(text, date) is
    'Membuat partisi bulanan bernama <parent>_YYYYMM bila belum ada; baris partisi DEFAULT dalam rentang dipindahkan ke partisi baru, bukan menggagalkan pembuatan. Batas bulan UTC eksplisit, induk dikunci lebih dulu lalu partisi DEFAULT selama pemindahan. Partisi lama berbatas non-UTC dinormalisasi ke batas UTC bulan namanya pada panggilan pertama sesudah upgrade, baris penyeberang batas dipindahkan ke partisi bulannya. Dipakai migrasi dan worker pemeliharaan.';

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
