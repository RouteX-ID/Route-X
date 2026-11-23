# Standar Verifikasi Multi-Aspek & Protokol Anti-Halusinasi

> ⚠️ **DOKUMEN INTERNAL AGEN — BUKAN DOKUMENTASI PENGGUNA/PRODUK.** Berkas ini adalah konteks kerja internal untuk AI agent di repo Route-X. Bila isinya bertentangan dengan kode sumber atau `AGENTS.md` repo, **kode dan `AGENTS.md` yang menang**. Indeks & catatan keselarasan: [`.agents/README.md`](../README.md).

## Konteks & Prinsip Wajib
Dilarang keras menyajikan hasil mentah, asumsi teoretis, atau klaim penyelesaian tugas hanya berdasarkan spekulasi kode atau mock lokal semata.
Semua klaim hasil pekerjaan, integrasi provider luar, maupun perbaikan bug wajib dibuktikan dengan bukti empiris nyata melalui 4 lapisan verifikasi.

## 4 Lapisan Verifikasi Sebelum Melaporkan Hasil

1. **Wire & Network Protocol (Protokol Jaringan Nyata)**:
   - Wajib membedah dan menguji wire protocol nyata (menggunakan `curl` atau probe langsung) sebelum dan sesudah koding.
   - Periksa status code riil, payload JSON, dan header penting (`cf-ray`, `x-request-id`).
   - Bedakan secara tegas antara Forward Proxy (L4/L7 HTTP CONNECT tunnel) dengan Reverse Proxy (L7 BaseURL routing).
   - Uji mode streaming (SSE framing: `data: ...\n\n`) dan non-streaming secara terpisah.

2. **Backend Architecture & Database Integrity**:
   - `go test -v ./...` wajib lulus (zero failure); pengujian yang diskip karena prasyarat lingkungan harus tercatat alasannya, bukan disembunyikan.
   - Verifikasi data nyata di database PostgreSQL via SQL riil: periksa skema kolom, constraint, dan enkripsi AES-256-GCM pada data rahasia.
   - Periksa status layanan systemd (`routex.service`) dan endpoint probe `/healthz` & `/readyz`.

3. **Frontend & API Contract Interface**:
   - Kompilasi TypeScript `npm --prefix web run build` wajib bersih tanpa type error.
   - Penuhi kontrak arsitektur DTO (`adalahDTO()`) agar tidak membocorkan data sensitif ke browser.
   - Pastikan perlindungan CSRF dan cookie sesi bekerja dengan benar.

4. **Live Ground-Truth End-to-End**:
   - Uji alur utuh (*roundtrip*): Klien -> Gateway Route-X -> Upstream Pihak Ketiga -> Klien.
   - Sajikan data metrik riil: angka latensi nyata (ms), IP keluar publik (*exit IP*), dan lokasi datacenter PoP yang terdeteksi.

## Disiplin Bukti Pekerjaan (Saksi, Pipeline, Merge, Backlog, Vonis)

Empat lapisan di atas menilai HASIL teknis; disiplin ini menilai KLAIM tentang pekerjaan itu sendiri — status pipeline, keberhasilan merge, dan vonis atas suatu batas. Ia lahir dari insiden nyata selama kampanye pembuktian proyek ini dan berlaku di forge mana pun.

### 1. Saksi (Pemeriksa Independen Kedua)
Sesudah seluruh perubahan satu fase ter-merge, jalankan suite penuh (Go + web) atas pohon `main` final yang persis — bukan atas branch, bukan atas pohon gabungan tebakan — sebagai pemeriksa independen kedua di luar pipeline per-merge-request. Vonis saksi diambil dari keluaran larinya sendiri. Kode yang belum dijalankan bukan pekerjaan yang selesai; saksi yang merah menghentikan klaim selesai, apa pun kata pipeline.

### 2. Bukti Pipeline Hanya dari API
Status pipeline hanya sah bila dibuktikan dari query API forge secara langsung:
- ID run/pipeline harus terbukti ADA lewat query tersendiri, bukan dari keluaran alat pemantau;
- head commit run itu harus cocok dengan head yang dinilai;
- kesimpulan dibaca per job, bukan dari status agregat semata;
- vonis diambil dari loop pembacaan API di dalam satu proses sampai dua snapshot berturut-turut identik dengan ID job yang stabil.

Ringkasan watcher/poller lokal, ringkasan notifikasi otomatis, dan ringkasan serah-terima proses latar TIDAK sah sebagai bukti hijau — keluarga ringkasan itu terbukti pernah melaporkan keberhasilan untuk run yang tidak pernah ada. Bila ringkasan dan API berbeda, API yang menang.

### 3. Protokol Merge Berlapis
Tiga gerbang, berurutan, untuk setiap penggabungan:
1. Sebelum pipeline berjalan: daftar berkas perubahan dari API harus sama dengan cakupan niat (diff kosong atau berkas di luar niat = berhenti).
2. Sebelum merge: run dibuktikan ada via query langsung + head cocok + kesimpulan per job hijau.
3. Sesudah merge: query perbandingan (compare) dari API membuktikan berkas yang diniatkan benar-benar berubah di branch tujuan.

Penggabungan yang "berhasil" tanpa isi adalah kegagalan, bukan keberhasilan. Perintah merge yang terputus di tengah jalan bukan bukti merge gagal atau berhasil — buktikan dulu keadaannya dari API sebelum mengulang apa pun.

### 4. Disiplin Backlog
Setiap temuan ganjil di luar cakupan tugas yang sedang berjalan wajib dicatat sebagai butir backlog temuan dengan tanggal, konteks penemuan, tingkat keparahan, dan status — dan wajib tampil dalam laporan akhir pekerjaan sebagai temuan + dampak + keputusan (diperbaiki atau tidak, beserta alasannya). Temuan yang hanya disebut sambil lalu dianggap tidak pernah dilaporkan.

### 5. Disiplin Vonis
Vonis "tidak bisa / mustahil / jalan buntu upstream" wajib lolos tiga periksa sebelum disampaikan:
1. **Bukti nyata** — vonis bertumpu pada eksekusi atau probe yang benar-benar dijalankan, bukan pada ingatan atau pola umum.
2. **Relevansi bukti** — probe harus menguji klaimnya sendiri, bukan proksi. Kasus terapan dari proyek ini: sebuah probe yang menyatakan suatu mode "ditolak upstream" ternyata melewati lapisan terjemahan lama yang menerbitkan mode lain — buktinya nyata tetapi tidak relevan, jalur mentahnya belum pernah dicoba, dan vonisnya gugur oleh bukti final (B-1270). Kasus lain: vonis "batas klien" untuk sebuah alat gugur karena harness ujinya sendiri yang terbukti rusak, sesudah resep konfigurasi dari referensi tepercaya dijalankan (B-1269).
3. **Jalur alternatif dari referensi tepercaya** — sebelum menyatakan mustahil, periksa dokumentasi resmi dan implementasi pembanding yang tepercaya untuk jalur lain; verifikasi klaim referensi itu terhadap bukti nyata sebelum mengadopsinya, karena referensi juga bisa salah.

Kesimpulan draf dari pekerjaan yang masih berjalan bukan vonis; jangan menyampaikannya sebagai vonis sebelum verifikasi finalnya tiba.
