-- Migrasi 0032 — preset tujuan webhook (kind + config).
--
-- Sampai migrasi ini, satu-satunya pembeda tujuan webhook adalah URL-nya:
-- dispatcher menebak Discord/Telegram dari substring URL dan membungkus
-- payload internal sebagai dump JSON mentah, Telegram tidak punya tempat
-- menyimpan chat_id (sendMessage setengah rusak secara bawaan), dan Slack
-- tidak ditangani sama sekali. Kolom kind menyatakan jenis tujuan secara
-- eksplisit dan config (jsonb) menampung konfigurasi khas tujuan yang
-- BUKAN rahasia — pola yang sama dengan tabel integrations di migrasi
-- 0008. Rahasia tetap di tempatnya: URL webhook Discord/Slack memang
-- adalah kredensialnya (tersimpan di kolom url seperti URL bertoken hari
-- ini, tersamarkan di audit/log/tampilan oleh SamarkanPathToken), token
-- bot Telegram disusun backend menjadi url, dan secret HMAC tetap wajib
-- (untuk preset dibangkitkan server — invariant V-WH-04 utuh).
--
-- Aditif murni: kedua kolom NOT NULL dengan bawaan ('generic' / '{}')
-- berarti setiap baris lama terbaca persis seperti sebelumnya. Biner lama
-- aman berjalan di atas skema ini: ia membaca kolom webhooks secara
-- eksplisit (webhookColumns), tidak pernah SELECT *, jadi kolom tambahan
-- tidak terlihat olehnya.
--
-- Klasifikasi baris lama dari pola URL menjaga perilakunya TIDAK berubah
-- saat deteksi substring di dispatcher diganti pembacaan kolom kind:
-- baris yang kemarin terkirim sebagai pesan Discord/Telegram tetap
-- terkirim ke tujuan yang sama (isinya membaik dari dump JSON mentah
-- menjadi ringkasan terstruktur — perubahan isi yang disengaja).

alter table webhooks
    add column kind text not null default 'generic',
    add column config jsonb not null default '{}'::jsonb;

alter table webhooks
    add constraint webhooks_kind_valid
    check (kind in ('generic', 'discord', 'telegram', 'slack'));

-- Pola berjangkar skema+host (bukan LIKE substring): URL lain yang
-- kebetulan memuat substring platform di path/query tidak ikut
-- terklasifikasi. Pencocokan berjalan atas lower(url) supaya skema/host
-- berhuruf besar ikut terklasifikasi — sejajar validasi runtime yang
-- menormalkan host secara case-insensitive (temuan Neon PR #27 ronde
-- 5); ekstraksi chat_id tetap dari url asli karena nilai @username
-- peka huruf. Untuk telegram, chat_id yang dulu menumpang di
-- query string URL (satu-satunya cara lama menyampaikannya ke
-- sendMessage) diekstrak ke config — tanpa itu barisnya akan gagal
-- render dan ditinggalkan dispatcher. Baris telegram tanpa chat_id
-- di mana pun memang sudah gagal di Telegram pada jalur lama juga
-- (sendMessage mewajibkan chat_id), jadi paritas perilakunya utuh.
-- Ronde 6: pola klasifikasi diselaraskan dengan ValidasiURLTujuan
-- (internal/webhooks/webhooks.go) — segmen path harus TEPAT empat
-- (Discord /api/webhooks/{id}/{token}, Slack
-- /services/{a}/{b}/{c}) dan port baku :443 diterima. Sub-endpoint
-- Discord (/slack, /github) menerima format payload lain yang tidak
-- pernah dikirim perender, jadi barisnya tetap generic: bila ikut
-- terklasifikasi discord, renderDiscord mengirim embed yang ditolak
-- sub-endpoint itu DAN operator tidak bisa mengubah nama/event lewat
-- mode Ubah (URL tersimpan yang dikirim ulang ditolak validasi
-- runtime). URL sah berport :443 sebaliknya kini ikut terklasifikasi.
update webhooks set kind = 'discord'
    where lower(url) ~ '^https://(discord\.com|discordapp\.com)(:443)?/api/webhooks/[^/?#]+/[^/?#]+/?([?#]|$)';

update webhooks set kind = 'telegram',
    config = case
        when url ~ '[?&]chat_id=(-?[0-9]{1,20}|@[A-Za-z0-9_]{5,})(&|#|$)'
        then jsonb_build_object('chat_id',
             (regexp_match(url, '[?&]chat_id=(-?[0-9]{1,20}|@[A-Za-z0-9_]{5,})(&|#|$)'))[1])
        else config
    end
    where lower(url) ~ '^https://api\.telegram\.org(:443)?/bot';

update webhooks set kind = 'slack'
    where lower(url) ~ '^https://hooks\.slack\.com(:443)?/services/[^/?#]+/[^/?#]+/[^/?#]+/?([?#]|$)';
