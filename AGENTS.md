# Route-X — AGENTS.md

AI Gateway (Go 1.27 + React/Vite). Repo: github.com/RouteX-ID/Route-X (publik), branch utama `main`.

## Khusus Muse Code dari Meta
Baca tiga aturan wajib di bawah. Sebagai agen utama, ikuti [alur kerja `routex-ketat`](.agents/skills/routex-ketat/SKILL.md) meski pengguna tidak mengetik `/routex-ketat`. Bedakan permintaan tinjauan dari implementasi. Tetapkan batas perubahan sebelum mengedit, lalu tangani pekerjaan sampai batas izin pengguna. Jika izin atau bukti wajib belum ada, hentikan langkah yang bergantung padanya dan laporkan kekurangannya. Aturan PR bukan izin otomatis untuk mengirim atau menggabungkan perubahan.

Subagen hanya menjalankan bagian yang ditugaskan. Koordinator wajib menyertakan instruksi dan konteks yang diperlukan bagi subagen tanpa akses berkas, termasuk [peninjau kedua](.agents/agents/routex-reviewer.md).

## Struktur
- `cmd/ai-gateway/` — binary utama gateway; `cmd/routex-rotate/` — rotasi kredensial; `cmd/routex-apikey/` — perkakas CLI pengelolaan kunci API
- `internal/` — admin, apikey, auth, billing, cache, config, database (+migrations, repo, seed), gateway, models, providers, router, worker, dsb.
- `web/` — dashboard React 19 + Vite + TS (`routex-dashboard`); `docs/` — openapi.yaml + embed docs, panduan pengguna & runbook operasi

## Perintah
- Build: `go build ./...` (dari root repo)
- Test Go: `go test ./...` (butuh `TEST_DATABASE_URL` atau `DATABASE_URL` postgres:// menunjuk DB sekali pakai)
- Format: `gofmt -l .` harus kosong sebelum commit
- Web: `cd web && npm install && npm run build` (tsc + vite)

## Database & Redis
- Postgres utama: localhost:5432, DB `routex` (owner `routex`), Redis utama: localhost:6379
- Test integrasi memakai schema sekali pakai (`test_*`) + `search_path` di DSN, dibersihkan otomatis — JANGAN menulis ke schema `public` maupun DB development saat test

## Konfigurasi app & Arsitektur Identitas
- Wajib: `DATABASE_URL` (postgres://), `REDIS_URL` (redis://), `SESSION_SECRET`, `ENCRYPTION_KEY`, `API_KEY_PEPPER`
- Opsional: `INITIAL_ADMIN_EMAIL` (bawaan `admin@routex.local`); `INITIAL_ADMIN_PASSWORD` wajib disetel agar seed membuat admin pertama (dengan `MustChangePassword: true`) — jika kosong, TIDAK ada admin yang dibuat dan tidak ada password default.
- Arsitektur identitas dua tingkat (B-102): RBAC telah dihapus (migrasi 0010); sejak migrasi 0020 kewenangan dibedakan oleh kolom `users.is_admin`. Rujukan kanoniknya adalah [routex-dev.md §3](.agents/rules/routex-dev.md) — jangan menuliskan ulang penjelasannya di berkas lain.
- Endpoint `GET /api/auth/setup-hint` mendeteksi status onboarding awal dan dinonaktifkan otomatis begitu kata sandi diperbarui.
- Tidak ada `.env` di repo — baca `internal/config/config.go` untuk daftar env lengkap

## Aturan
- **Pedoman Aturan & Tata Kelola Agen Resmi (WAJIB DIBACA sebelum bekerja)**: Kebanyakan alat agen hanya memuat berkas ini secara otomatis; ketiga berkas aturan di bawah adalah bagian yang mengikat dari pedoman yang sama dan wajib dibuka serta diikuti, bukan sekadar dirujuk:
  - [Aturan Orkestrasi & Koordinasi Multi-Agent](.agents/rules/multi_agent_orchestration.md) — Tata kelola resmi koordinasi multi-agent, katalog 25 peran sub-agent Route-X (master prompt spesialis yang benar-benar ada: 7 berkas di `.agents/prompts/`), pipeline orkestrasi 4-tahap, format serah terima pesan 5-seksi (`send_message`), isolasi branch Git kerja vs koordinasi komunikasi aktif, dan zero-any TypeScript.
  - [Aturan Pengembangan & Standar Kerja (routex-dev)](.agents/rules/routex-dev.md) — Konvensi Go & TS, zero-race, arsitektur single-admin, dan keamanan zero-trust.
  - [Standar Verifikasi Multi-Aspek](.agents/rules/multi_aspect_verification.md) — 4 lapisan verifikasi empiris, wire protocol live probe, protokol anti-halusinasi, dan disiplin bukti pekerjaan (saksi, bukti pipeline dari API, merge berlapis, backlog, vonis).
- Bahasa komentar/log di codebase ini: Indonesia. Ikuti gaya yang ada.
- Migrasi baru: tambah file `internal/database/migrations/NNNN_nama.sql` berurutan (nomor berikutnya mengikuti jumlah berkas di direktori itu; jangan menulis angka terakhir di sini)
- **Alur Kerja Git Wajib PR (PR-Only Policy)**: Dilarang keras melakukan komit atau push langsung ke branch `main`. Setiap perubahan wajib dibuat pada branch terisolasi (`feat/*`, `fix/*`, `chore/*`), didorong ke remote, diajukan sebagai pull request di GitHub (API GitHub), dipantau hingga CI-nya hijau — job `go`/`web`/`docker` di runner saklar `CI_RUNNER` (Namespace selama trial, lalu Blacksmith, cadangan GitHub-hosted) (`.github/workflows/ci.yml`) wajib sukses, dibuktikan dari API GitHub (ID run + head cocok + kesimpulan per job), bukan dari ringkasan pemantau — dan digabungkan melalui merge PR (squash, branch sumber dihapus sesudah `merged` terkonfirmasi). Rumah proyek sejak 11 Des 2026 adalah github.com/RouteX-ID/Route-X; era GitLab/Buildkite (8 Nov–11 Des 2026) adalah historis.
- **Forge Bersifat Kondisional (deteksi dari remote)**: Rumah proyek berpindah mengikuti keputusan pemilik; jangan menganggap satu forge sebagai kebenaran permanen. Tentukan forge aktif dari `git remote -v` pada checkout ini, lalu ikuti adaptornya:
  - **Inti bersama (berlaku di forge mana pun)**: disiplin bukti pada [multi_aspect_verification.md](.agents/rules/multi_aspect_verification.md) — saksi atas pohon final, bukti pipeline hanya dari API forge, merge berlapis, disiplin backlog, dan disiplin vonis — berlaku tanpa kecuali di semua forge.
  - **Jika remote menunjuk GitLab (historis)**: era GitLab berakhir 11 Des 2026; alur merge request dan pelajaran pipeline duplikat `head_pipeline` adalah catatan sejarah, bukan alur yang berlaku — rumah proyek kini GitHub (butir Alur Kerja Git Wajib PR di atas).
  - **Jika remote menunjuk GitHub**: alur yang sejajar berlaku dalam bentuk pull request — buat PR dari branch terisolasi, buktikan status pemeriksaan otomatis dari API forge (ID run terbukti ada + head cocok + kesimpulan per job), gabungkan lewat API dengan metode PUT, dan JANGAN menghapus branch sumber sebelum status tergabung (`merged`) terkonfirmasi dari API (menghapus branch lebih dulu menutup PR dalam keadaan tidak tergabung).
  - **Aturan seri**: bila dua remote dari dua forge ada bersamaan, adaptor yang menang adalah adaptor forge tempat perubahan akan digabungkan — ikuti `origin` checkout ini.
- **Standar Verifikasi Multi-Aspek & Protokol 7-Layer QA (Wajib Bukti Nyata)**:
  - Dilarang keras menyajikan hasil mentah, asumsi, atau klaim penyelesaian tugas hanya berdasarkan spekulasi kode atau mock lokal semata.
  - Setiap integrasi sistem luar (LLM provider, proxy tunnel, cloud gateway, API eksternal) wajib dibedah dan diverifikasi perilakunya secara nyata terhadap spesifikasi resmi dan wire protocol (uji curl/probe live) sebelum diimplementasikan.
  - Wajib membedakan secara tegas antara Forward Proxy (L4/L7 HTTP CONNECT tunnel) dengan Reverse Proxy (L7 BaseURL routing). Keduanya tidak boleh dicampuradukkan.
  - Setiap penyetoran hasil pekerjaan wajib membuktikan **Protokol 7-Layer QA**:
    1. **Layer 1: Frontend Type & Unit Tests** — Kompilasi `npm run build` bebas error TypeScript (0 errors) dan seluruh test suite lulus (`npm test`).
    2. **Layer 2: Backend Concurrency & Races** — Audit konkurensi Go bebas data race (`go test -race ./...`).
    3. **Layer 3: Theme Tokens, Design Hygiene, & Responsiveness** — Kepatuhan token warna Tailwind/CSS, UI bersih, dan responsif lintas ukuran viewport.
    4. **Layer 4: Live Gateway Wire-Protocol Probe** — Uji probe live (`./scripts/probe_e2e_gateway.sh`) untuk rute completions non-streaming & SSE streaming serta headers protokol.
    5. **Layer 5: Target Component Functional Integrity** — Integritas logika fungsional, state management, form handlers, dan edge cases pada komponen target.
    6. **Layer 6: Security & Zero-Leakage Sanitization** — Penanganan kredensial aman (`security.Secret`), redaksi data sensitif tak diekspor, proteksi CSRF & token sanitization.
    7. **Layer 7 (Wajib): Cross-Module Blast Radius & Data-Flow Integration** — Verifikasi alur data menyeluruh lintas modul (Database -> Backend API -> Routing Engine -> Web Pages/CLI Integrations/Observability) guna mencegah putusnya data flow pada komponen dependen.
- **Aturan Wajib Operasional & Komunikasi**:
  - **Zero-Hallucination & Empirical Proof**: Dilarang keras berasumsi atau mengklaim fungsionalitas berjalan tanpa bukti eksekusi riil (output terminal nyata, log status HTTP, DTO query aktual).
  - **Pelaporan Kejanggalan di Luar Scope (Disiplin Backlog)**: Jika menemukan kejanggalan, anomali, kode usang/rapuh, atau risiko regresi di luar cakupan tugas saat ini, agent WAJIB mencatatnya sebagai butir backlog temuan — dengan tanggal, konteks penemuan, tingkat keparahan, dan status — bukan sekadar menyebutnya sambil lalu, dan menyajikannya dalam laporan akhir sebagai temuan + dampak + keputusan (diperbaiki atau tidak, beserta alasannya), pada seksi khusus *[TEMUAN DI LUAR SCOPE & KEJANGGALAN SISTEM]*.
  - **Disiplin Vonis**: Vonis "tidak bisa", "mustahil", atau "batas upstream" dilarang disampaikan sebelum lolos tiga periksa: (1) ada bukti nyata yang menjalankannya; (2) bukti itu RELEVAN — probe menguji klaimnya sendiri, bukan proksi atau lapisan perantara; (3) referensi tepercaya sudah diperiksa untuk jalur alternatif. Kesimpulan draf dari pekerjaan yang masih berjalan BUKAN vonis dan tidak boleh disampaikan sebagai vonis sebelum verifikasi finalnya tiba. Rumusan lengkapnya di [multi_aspect_verification.md](.agents/rules/multi_aspect_verification.md).
  - **Konsultasi Antar-Agent**: Komunikasi antar-agent (coder, tester, reviewer, orchestrator) wajib menggunakan format baku, bertukar temuan empiris, dan tidak membuat asumsi sepihak tanpa validasi lintas peran.
- Jangan commit secret; jangan ubah `go.mod` tanpa alasan.
- MCP yang biasa terpasang di lingkungan kerja repo ini (ketersediaan bergantung mesin — verifikasi sebelum mengandalkan):
  - `codebase-memory-mcp`: Knowledge Graph & AST indeks kode Go & TS (`search_graph`, `trace_path`, `get_code_snippet`)
  - `postgres`: Akses langsung inspeksi DB `routex` (localhost:5432)
  - `redis`: Akses langsung inspeksi cache & sliding-window rate limit (localhost:6379)
  - `puppeteer`: Browser headless untuk validasi UI konsol web React (`web/`)

## Prosedur Rilis & Patch Modern Route-X (Checklist Pra-Rilis)
Sebelum mempublikasikan patch atau rilis baru, lakukan verifikasi berurutan berikut:
1. **Audit Data Race**: Jalankan `go test -race ./...` (wajib 0 data race terdeteksi).
2. **Formatting Go**: Jalankan `gofmt -l .` (wajib kosong/bersih).
3. **Integritas Database**: Pastikan berkas migrasi `internal/database/migrations/` berurutan rapi tanpa celah dari 0001 dan tidak merusak skema produksi.
4. **Build Frontend**: Jalankan `cd web && npm run build && npm test` (wajib kompilasi `tsc`, `vite build`, dan unit test lolos tanpa error).
5. **Uji Probing Gateway E2E**: Jalankan `./scripts/probe_e2e_gateway.sh` untuk memvalidasi rute `/v1/chat/completions` (non-stream & SSE stream) serta `/v1/messages` native Anthropic.
6. **Validasi Observabilitas**: Jalankan `./scripts/check_metrics.sh` untuk memverifikasi endpoint `/metrics` tidak merekam kegagalan terselubung.
7. **Sinkronisasi Versi**:
   - Perbarui versi pada `web/package.json` sesuai target rilis (misal `1.5.2`).
   - Tambahkan catatan perubahan rilis pada `CHANGELOG.md` di bawah seksi versi terkait (pindahkan isi `[Unreleased]` yang relevan).
   - Perbarui badge versi di `README.md` dan fallback versi di `Makefile` serta skrip instalasi/operasional.
8. **Git Tagging & Publikasi**:
   - Lakukan commit perubahan: `git commit -m "release: vX.Y.Z - ..."`
   - Buat tag git: `git tag -a vX.Y.Z -m "Release vX.Y.Z"`
   - Buat release di GitHub: `gh release create vX.Y.Z --repo RouteX-ID/Route-X --title "vX.Y.Z" --notes-file ...` (atau API GitHub) pada repo `github.com/RouteX-ID/Route-X`.
   - Terbitkan checksum SATU berkas per tarball di rilis yang sama: `sha256sum routex-vX.Y.Z-linux-amd64.tar.gz > routex-vX.Y.Z-linux-amd64.tar.gz.sha256` (ulangi untuk arm64), lalu unggah tarball dan tiap `.sha256` sebagai aset rilis GitHub itu (mis. `gh release upload vX.Y.Z <berkas> --repo RouteX-ID/Route-X`) — installer native mengunduh `<tarball>.sha256` dari rilis dan memverifikasinya; tanpa berkas ini installer MEMBATALKAN pemasangan (B-798) — penimpaan hanya lewat penanda eksplisit `ROUTEX_ALLOW_UNVERIFIED=1`.
