-- Migrasi 0031 — kolom system_as_user pada providers (B-1267).
--
-- Sakelar opt-in per provider untuk mitigasi batas hulu Antigravity:
-- Google Code Assist menolak (429) permintaan yang systemInstruction-nya
-- memuat isi instruksi agen nyata, sementara isi yang sama lolos sebagai
-- pesan user. Bila sakelar ini menyala, adapter Google meneruskan system
-- prompt klien sebagai pesan user terdepan menggantikan systemInstruction
-- — HANYA pada permukaan Antigravity; penegakannya ada di adapter
-- (isAntigravity), kolom ini sendiri tidak mengubah perilaku provider
-- lain maupun provider Google non-Antigravity.
--
-- Aditif murni: boolean NOT NULL dengan bawaan false berarti setiap baris
-- lama terbaca sebagai "mati" — perilaku persis sebelum migrasi. Biner
-- lama aman berjalan di atas skema ini: ia membaca kolom providers secara
-- eksplisit (providerColumns), tidak pernah SELECT *, jadi kolom tambahan
-- tidak terlihat olehnya dan tidak ada data yang ditulis ulang.

alter table providers
    add column system_as_user boolean not null default false;
