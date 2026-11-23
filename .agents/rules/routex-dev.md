# Route-X — Aturan Pengembangan & Standar Kerja (routex-dev)

> ⚠️ **DOKUMEN INTERNAL AGEN — BUKAN DOKUMENTASI PENGGUNA/PRODUK.** Berkas ini adalah konteks kerja internal untuk AI agent di repo Route-X. Bila isinya bertentangan dengan kode sumber atau `AGENTS.md` repo, **kode dan `AGENTS.md` yang menang**. Indeks & catatan keselarasan: [`.agents/README.md`](../README.md).

Aturan ini berlaku wajib bagi AI agent dan pengembang yang bekerja di repositori Route-X.

---

## 1. Konvensi Bahasa & Gaya Kode
- **Bahasa**: Seluruh komentar kode, pesan commit, dokumentasi, dan pesan log wajib menggunakan **Bahasa Indonesia** teknis yang jelas dan konsisten.
- **Formatting**: Jalankan `gofmt -l .` sebelum commit. Hasilnya harus bersih (kosong tanpa berkas yang perlu diformat ulang).
- **Integritas Dependensi**: Dilarang mengubah atau menambahkan paket pada `go.mod` / `go.sum` tanpa alasan arsitektural yang jelas dan persetujuan eksplisit.

---

## 2. Pengujian & Penegakan Integritas (Zero-Race)
- **Race Detection**: Seluruh unit test dan integration test harus lolos pemeriksaan detektor balapan data:
  ```bash
  go test -race ./...
  ```
- **Isolasi Database Pengujian**:
  - Dilarang keras menulis data uji ke skema `public` atau basis data operasional/development.
  - Seluruh pengujian database wajib menggunakan skema sekali pakai (*ephemeral schema* `test_*`) dengan pengaturan `search_path` pada DSN koneksi.
  - Skema uji dibuat lewat helper uji (mis. `newTestSchema`) dan harus dibersihkan secara otomatis di akhir siklus pengujian lewat `t.Cleanup` (drop schema cascade).

---

## 3. Arsitektur Identitas & Otorisasi (Dua Tingkat, B-102)
Seksi ini adalah rujukan kanonik arsitektur identitas untuk seluruh berkas agen; berkas lain cukup menunjuk ke sini dan tidak menuliskan ulang penjelasannya.
- **Tanpa RBAC**: Seluruh peran dan izin RBAC (`roles`, `permissions`, `user_roles`) telah dihapus secara permanen pada migrasi `0010_drop_roles.sql`. Dilarang merekonstruksi tabel atau middleware RBAC multi-role.
- **Dua tingkat kewenangan**: sejak migrasi `0020`, kolom `users.is_admin` membedakan admin (`Admin`, hak penuh `*`) dari pengguna biasa (tanpa izin admin, 403 di rute admin). Bawaan pembuatan pengguna adalah NON-admin; admin hanya dari field `role: "admin"` yang eksplisit atau bootstrap admin pertama.
- **Onboarding Awal**: Endpoint `GET /api/auth/setup-hint` digunakan untuk mendeteksi instalasi baru dan wajib dinonaktifkan otomatis segera setelah kata sandi awal diganti.

---

## 4. Keamanan & Kriptografi (Zero-Trust)
- **Enkripsi Kredensial**: Kunci API penyedia (provider upstream) dan secret wajib dienkripsi menggunakan **AES-256-GCM** dengan verifikasi tamper AEAD.
- **Hasing Kata Sandi**: Seluruh kata sandi pengguna wajib diamankan menggunakan algoritma **Argon2id** dengan verifikasi waktu konstan (*constant-time comparison*).
- **Proteksi CSRF & SSRF**:
  - Semua mutasi admin wajib lolos validasi *Double-Submit Cookie* dan verifikasi header `Origin`/`Host`.
  - Dialer HTTP keluar (*egress*) wajib menerapkan blokir SSRF terhadap subnet privat, loopback, dan endpoint metadata cloud (`169.254.169.254`).
- **Placeholder Rahasia di Berkas Terlacak**: Contoh kata sandi/rahasia pada berkas yang terlacak git wajib memakai awalan `GANTI_...` (atau bentuk `${...}`/`$...`) — `TestSecretLeakLint` yang digerbang CI menolak gaya placeholder lain sebagai kata sandi literal.
- **Sanitasi Pesan Upstream**: Pesan galat upstream yang menetap (basis data, log, maupun respons ke klien) wajib dibangun lewat pembangun pesan kanonis `internal/providers/pesan.go` — teks mentah upstream tidak boleh disimpan. Pengecualian tercatat: `internal/oauth` mempertahankan teks upstream yang tersaring kredensial (keputusan B-268).

---

## 5. Dual-Protocol Engine & Streaming (Standar Fitur Berjalan)
- **Kompatibilitas OpenAI**: Rute `/v1/chat/completions` mematuhi spesifikasi OpenAI Chat Completions, baik non-streaming maupun streaming SSE. Rute `/v1/responses` adalah implementasi **OpenAI Responses API asli** streaming & non-streaming (B-105/B-153) — BUKAN alias Chat Completions; jangan mengklaim kepatuhan Responses API penuh (respons tersimpan belum didukung).
- **Kompatibilitas Anthropic**: Rute `/v1/messages` dan `/v1/v1/messages` harus menangani konversi dua arah secara presisi (roles, multi-modal content parts, tool calls).
- **Integritas Streaming SSE**: Chunk streaming tidak boleh memotong karakter UTF-8 multibyte atau merusak framing JSON event `data: {...}`.
- **Kesetaraan Alat CLI**: Konfigurasi otomatis berlaku sama untuk seluruh alat CLI pengembang yang terdaftar (Claude Code, OpenCode, OpenAI Codex CLI, Grok Build, Qwen Code, Crush, Hermes Agent, Cline, Aider, Goose, dan GitHub Copilot CLI) — tidak ada tool yang dikunci, dilindungi khusus, atau diistimewakan.

---

## 6. Alur Kerja Git & Penegakan Wajib Merge Request (MR-Only Policy)
- **Larangan Keras Direct Push**: Dilarang keras melakukan komit langsung atau `git push origin main`. Cabang `main` adalah cabang produksi yang dilindungi.
- **Wajib Feature / Task Branch**: Setiap perubahan (fitur, bugfix, refaktor, perapian UI, atau dokumentasi) wajib dikerjakan pada cabang terisolasi baru yang dicabangkan dari `main` mutakhir (`git checkout -b feat/...`, `fix/...`, atau `chore/...`).
- **Verifikasi Lokal Sebelum Push**:
  - `gofmt -l .` (wajib bersih tanpa berkas yang perlu diformat).
  - `go test -race ./...` (wajib 0 data race terdeteksi).
  - `go run golang.org/x/tools/cmd/deadcode@v0.52.0 -test ./...` (wajib tak ada fungsi tak terjangkau di luar baseline CI).
  - `cd web && npm run build` (wajib lulus kompilasi TypeScript dan Vite tanpa error).
  - `cd web && npm run test` (wajib seluruh suite web lulus; vonis dari exit code lari yang selesai, bukan hitungan tes).
  - `cd web && npm run check:deadcode` (knip; wajib tak ada ekspor yatim baru).
- **Wajib Merge Request**: Seluruh integrasi kode ke cabang `main` WAJIB melalui merge request di GitLab (`glab mr create --target-branch main --source-branch <branch>` atau API GitLab) — rumah resmi proyek sejak 8 Nov 2026 adalah gitlab.com/alfacorp-group/route-x; alur GitHub/`gh` pada dokumen lama adalah historis.
- **Pemantauan & Kepatuhan CI**: Setelah MR dibuat, status pipeline GitLab (job gerbang `jembatan`, cermin vonis Buildkite pipeline `route-x`; suite `go`/`web`/`docker` berjalan di Buildkite) wajib dipantau hingga hijau dan dibuktikan dari API GitLab (ID pipeline + kesimpulan per job), bukan dari ringkasan pemantau. Dilarang menggabungkan MR jika ada job yang gagal atau merah.
- **Metode Penggabungan**: Penggabungan ke `main` hanya diizinkan melalui merge MR (squash, branch sumber dihapus) setelah pipeline berstatus hijau.
- **Pipeline Duplikat**: Bila satu push menciptakan dua pipeline untuk head yang sama, JANGAN membatalkan pipeline yang lebih baru — forge menjadikannya `head_pipeline`, dan membatalkannya membuat merge ditolak walau pipeline lama hijau. Batalkan yang lebih lama, atau biarkan keduanya berjalan.
- **Forge Kondisional**: Seksi ini adalah adaptor GitLab (rumah proyek saat ini). Forge aktif ditentukan dari `git remote -v`; inti disiplin buktinya forge-agnostic (lihat `multi_aspect_verification.md`) dan adaptor forge lain dinyatakan di `AGENTS.md` repo — ikuti adaptor forge tempat perubahan akan digabungkan.

---

## 7. Konvensi Status Galat API Admin/Auth (B-1547)
Keputusan pemilik produk 19 Nov 2026; berlaku untuk permukaan `/api/admin/**` dan `/api/auth/**` (permukaan gateway `/v1/**` mengikuti dialek protokolnya masing-masing):
- **409 Conflict** — kelas "permintaan sah, keadaan melarang": entitas sudah ada/sudah terpasang/duplikat, transisi keadaan yang ditolak keadaan tersimpan (entitas nonaktif, admin terakhir, akun sendiri), atau kebijakan kelas data (mis. setelan reserved). Ditulis `httpx.WriteError(..., http.StatusConflict, httpx.ErrTypeInvalidRequest, <kode>, <pesan>)` — kode mesin dipertahankan dari nama lamanya.
- **400 Bad Request** — permintaan memang tidak sah bentuk/isinya: JSON rusak, field hilang/kosong, nilai di luar rentang/format, rujukan tak dikenal, dan permintaan tanpa delta (`no_changes`). Khusus Configure: galat panduan berkas/instalasi milik pengguna yang bisa diperbaiki pengguna dari pesannya (berkas tak terurai, pengkodean non-UTF8, CLI belum terpasang) adalah kelas validasi — dibungkus `cliconfig.ValidationError` dan dijawab 400 dengan pesan aslinya.
- **500** — kegagalan sisi server sungguhan: selalu generik (`httpx.InternalError`), teks mentah hanya di log, tidak pernah di respons.

