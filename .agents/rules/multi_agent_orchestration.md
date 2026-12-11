# Aturan Resmi Orkestrasi & Koordinasi Multi-Agent Route-X (multi-agent-orchestration)

> ⚠️ **DOKUMEN INTERNAL AGEN — BUKAN DOKUMENTASI PENGGUNA/PRODUK.** Berkas ini adalah konteks kerja internal untuk AI agent di repo Route-X. Bila isinya bertentangan dengan kode sumber atau `AGENTS.md` repo, **kode dan `AGENTS.md` yang menang**. Indeks & catatan keselarasan: [`.agents/README.md`](../README.md).

Dokumen ini merupakan pedoman tata kelola dan orkestrasi multi-agent resmi untuk ekosistem rekayasa perangkat lunak Route-X. Aturan ini mengikat seluruh AI sub-agent, peer agent, dan orchestrator yang berpartisipasi dalam perancangan, pengembangan, pengujian, audit, dan rilis repositori Route-X.

---

## 1. Filosofi Koordinasi Multi-Agent: Branch Terisolasi, Komunikasi Terkoordinasi

### 1.1. Prinsip Pemisahan Ruang Kerja vs Jalur Komunikasi
Dalam arsitektur orkestrasi Route-X, diberlakukan pemisahan tegas antara **isolasi teknis lingkungan kerja** dan **integrasi komunikasi antar-agen**:
1. **Isolasi Teknis Git Branch (Bounded Workspaces)**:
   - Setiap inisiatif, fitur, refaktor domain, atau audit dikerjakan pada Git branch terpisah (`feat/*`, `fix/*`, `docs/*`, `chore/*`).
   - Tujuannya adalah membatasi *blast radius*, mencegah tabrakan pengeditan berkas (*file locking/race conditions*), menghindari komit parsial yang belum tervalidasi, serta menjamin kebersihan riwayat Git.
2. **Koordinasi Komunikasi Aktif & Berkelanjutan (Unified Collective Intelligence)**:
   - Isolasi branch **BUKAN** berarti agen bekerja secara silo atau terisolasi secara informasi.
   - Jalur komunikasi via pesan terstruktur (`send_message`) **WAJIB** terjalin secara aktif, eksplisit, dan terus-menerus antar-agen (Lead Orchestrator, Sub-Agent Domain, QA Auditor, dan Release Engineer).
   - Sub-agent dilarang mengambil keputusan arsitektural sepihak, menyembunyikan kejanggalan sistem, atau mengasumsikan state agen lain tanpa pertukaran data empiris.

```
+-----------------------------------------------------------------------------------+
|                        ORCHESTRATOR / COLLECTIVE MIND                             |
|       (Sinkronisasi Mental Model, DTO Contracts, Dependency Graph, Review)        |
+---------------------+-------------------------------+-----------------------------+
                      ^                               ^
   send_message (DTO) |            send_message (QA)  |           send_message (PR)
                      v                               v                             v
+---------------------+---------+   +-----------------+---------+   +---------------+---------+
|     Domain Specialist A       |   |       QA Audit Engineer   |   | Release Delivery Eng    |
|   Branch: feat/dashboard      |   |   Branch: audit/verify    |   |   Branch: docs/rules    |
|   (Isolasi Berkas Lokal)      |   |   (Isolasi Verifikasi)    |   |   (Isolasi Pengiriman)  |
+-------------------------------+   +---------------------------+   +-------------------------+
```

---

## 2. Katalog Peran Sub-Agent Route-X (25 Peran)

Repositori Route-X mengklasifikasikan keahlian rekayasa ke dalam 25 peran. Tabel berikut merangkum fokus tiap peran secara ringkas; masukan, keluaran, dan batasan konkret suatu penugasan selalu dinyatakan dalam brief tugas itu sendiri, bukan disimpulkan dari tabel ini:

> **Catatan kejujuran (wajib dibaca):** katalog ini adalah *taksonomi peran aspiratif* untuk pendelegasian tugas — bukan daftar agen yang benar-benar berjalan. Master prompt spesialis yang sungguh ada di repo hanyalah **7 berkas** di `.agents/prompts/` (orchestrator, backend_router, frontend_uiux, qa_audit, devops_release, database_architect, security_auditor). Peran di luar ketujuh itu adalah label penugasan untuk agen umum, bukan entitas tersendiri; beberapa peran (misalnya `edge_deployment_architect` untuk WASM/edge dan `realtime_stream_specialist` untuk WebRTC) menggambarkan kemampuan yang **tidak dimiliki produk saat ini** dan hanya boleh diperlakukan sebagai aspirasi, bukan dasar klaim fitur.

| ID Peran | Fokus |
| :--- | :--- |
| `routex_planner` | Perencanaan arsitektur dan dekomposisi tugas berbasis *blast radius*; kontrak DTO/Interface awal dan alokasi penugasan ke peran domain. |
| `routex_uiux` | Desain UI/UX dan arsitektur frontend: token desain, konsistensi tema, hierarki navigasi visual konsol. |
| `routex_coder` | Penulisan kode umum backend Go (`cmd/`, `internal/`) dan frontend TypeScript (`web/src/`); fitur terpadu dan perbaikan bug lintas-modul. |
| `routex_tester` | Otomasi pengujian: unit test Vitest, integration test Go, dan pengujian skenario batas. |
| `routex_devops` | Infrastruktur, pipeline, observabilitas (`/metrics`, `/healthz`, `/readyz`), containerization, dan layanan systemd. |
| `ui_ux_auditor` | Audit kepatuhan desain, pencegahan regresi visual, kebersihan token tema, tata letak responsif, dan aksesibilitas (WCAG). |
| `dashboard_refactor_specialist` | Modernisasi dan modularisasi halaman Dashboard serta agregasi visual telemetri gateway. |
| `egress_refactor_specialist` | Dekomposisi dan keamanan lalu lintas keluar: pemisahan tegas Forward Proxy vs Reverse Proxy serta proteksi SSRF. |
| `requests_refactor_specialist` | Modularisasi halaman Log Permintaan: inspektur streaming SSE, daftar tervirtualisasi, filter multi-dimensi. |
| `settings_refactor_specialist` | Dekomposisi halaman Pengaturan: Domain & HTTPS, rotasi kredensial, backup & restore, identitas single-admin. |
| `backend_router_specialist` | Inti routing Go: translasi protokol dua arah (OpenAI <-> Anthropic), streaming SSE, failover & load balancing berlatensi rendah. |
| `qa_audit_engineer` | Auditor QA independen: eksekusi Protokol 7-Layer QA secara ketat dengan bukti empiris sebelum kode dirilis. |
| `release_delivery_engineer` | Pengawalan rilis: pengajuan PR, pemantauan pipeline dari API hingga hijau, squash-merge, pembersihan branch. |
| `security_penetration_tester` | Red team gateway: pencegahan kebocoran kunci API, validasi SSRF pada proksi, DoS via eksploitasi buffer streaming. |
| `database_migration_specialist` | Migrasi skema PostgreSQL yang aman (append-only, terverifikasi checksum), optimasi kueri dan indeks. |
| `finops_cost_analyst` | FinOps: pelacakan konsumsi token, pemantauan batas anggaran, rekomendasi rute untuk efisiensi biaya. |
| `docs_and_api_writer` | Penulisan teknis: kelengkapan OpenAPI/Swagger, changelog, dan README dalam Bahasa Indonesia teknis. |
| `semantic_cache_specialist` | Perancangan cache Redis dan pencarian kesamaan semantik untuk memangkas duplikasi pemanggilan LLM. |
| `prompt_guard_auditor` | Keamanan AI & DLP: penyaringan PII dan penangkal injeksi prompt sebelum payload dikirim ke hulu. |
| `load_test_engineer` | Uji beban dan chaos: titik batas layanan, kebocoran memori, dan kemacetan goroutine. |
| `protocol_translator_specialist` | Penerjemah skema lintas-provider: pelacakan perubahan skema upstream dan pemeliharaan pemetaan struct dua arah di Go. |
| `telemetry_and_otel_architect` | Observabilitas: instrumentasi tracing untuk mendiagnosis latensi di seluruh lifecycle permintaan. |
| `billing_and_metering_engineer` | Metering: kalkulasi token fraksional, rate limiting berlapis, dan pemblokiran over-budget otomatis. |
| `realtime_stream_specialist` | Protokol real-time dua arah (WebSocket/WebRTC/gRPC) dan penanganan latensi audio/video. |
| `edge_deployment_architect` | WASM & edge cloud: biner router ringan untuk didistribusikan ke node tepi. |

---

## 3. Pipeline Orkestrasi 4-Tahap Route-X

Setiap inisiatif pengembangan di repositori Route-X wajib dieksekusi melalui 4 tahap linier yang saling terikat:

```mermaid
flowchart TD
    subgraph Tahap 1: Analisis & Dampak
        A1[Planner / UIUX] --> A2[Blast Radius Matrix]
        A2 --> A3[DTO Contracts & Task Isolation]
    end

    subgraph Tahap 2: Eksekusi Modular
        A3 --> B1[Coder / Domain Specialist]
        B1 --> B2[Dekomposisi Sub-Komponen Terisolasi]
        B2 --> B3[0 Any TypeScript & Barrel Export]
    end

    subgraph Tahap 3: Verifikasi Independen
        B3 --> C1[Tester / QA Auditor]
        C1 --> C2[Protokol 7-Layer QA Empiris]
        C2 --> C3[QA Sign-off & System Anomalies Log]
    end

    subgraph Tahap 4: Rilis & Integrasi
        C3 --> D1[Release Delivery Engineer]
        D1 --> D2[PR-Only Pipeline & Remote Pipeline Watch]
        D2 --> D3[Squash Merge & Main Sync]
    end
```

### Tahap 1: Analisis & Pemetaan Dampak (Planner / UIUX)
1. **Analisis Graph Dependensi**: Memetakan modul hulu (*upstream*) dan hilir (*downstream*) yang berpotensi terpengaruh menggunakan AST dan `codebase-memory-mcp`.
2. **Blast Radius Matrix**: Mendokumentasikan komponen dan berkas yang boleh disentuh (*bounded scope*) dan menetapkan berkas yang dilarang diubah (*out-of-scope*).
3. **Penyusunan Kontrak DTO**: Menetapkan kontrak tipe data eksplisit (TypeScript interface dan struct Go) sebelum kode diimplementasikan, mencegah ketidaksesuaian antarmuka di tengah jalan.

### Tahap 2: Eksekusi Kode Modular (Coder / Domain Specialist)
1. **Isolasi Branch Git**: Pengerjaan wajib dilakukan pada cabang terisolasi baru yang dicabangkan dari commit `main` terbaru (`feat/*`, `fix/*`, `refactor/*`, `docs/*`).
2. **Dekomposisi Terisolasi**: Memecah berkas monolitik menjadi sub-komponen fungsional terfokus yang disimpan dalam direktori terdedikasi (contoh: `web/src/components/<domain>/`).
3. **Eliminasi Tipe `any` (Zero-Any Policy)**: Dilarang keras menggunakan tipe data `any` pada TypeScript. Seluruh properti wajib diketik secara ketat; gunakan tipe `unknown` dengan type guards jika data bersifat dinamis.
4. **Barrel Export Seperlunya**: Berkas `index.ts` hanya dibuat bila benar-benar dipakai konsumen nyata — gerbang knip di CI melarang ekspor mati, jadi jangan membuat barrel spekulatif "untuk kerapian".

### Tahap 3: Verifikasi Kualitas Independen (Tester / QA Auditor)
Sebelum branch diajukan untuk rilis, QA Auditor wajib memvalidasi kode melalui **Protokol 7-Layer QA** dengan bukti output CLI nyata:
- **Layer 1: Frontend Type & Unit Tests** — Kompilasi bebas error `npx tsc -b` dan seluruh test suite Vitest lulus 100% (`npm test`).
- **Layer 2: Backend Concurrency & Races** — `gofmt -l .` bersih tanpa berkas yang perlu diformat ulang dan `go test -race ./...` bebas data race.
- **Layer 3: Theme Tokens, Design Hygiene, & Responsiveness** — Kepatuhan token warna Tailwind, tidak ada *hardcoded colors*, layout responsif di seluruh breakpoint.
- **Layer 4: Live Gateway Wire-Protocol Probe** — Verifikasi wire-protocol riil (streaming SSE dan non-streaming via `./scripts/probe_e2e_gateway.sh`).
- **Layer 5: Target Component Functional Integrity** — Integritas logika fungsional, modal handler, form submit, edge cases, dan transisi state komponen target.
- **Layer 6: Security & Zero-Leakage Sanitization** — Proteksi terhadap kebocoran secret, proteksi CSRF, validasi enkripsi AES-256-GCM, dan pencegahan SSRF.
- **Layer 7 (Wajib): Cross-Module Blast Radius & Data-Flow Integration** — Verifikasi bahwa perubahan tidak memutus rantai alur data (Database -> Go Service API -> Routing Engine -> Web Pages/Observability).

### Tahap 4: Manajemen Rilis & Integrasi (DevOps / Release Delivery)
1. **Audit Bounded Scope**: Memeriksa `git status` dan memastikan tidak ada berkas luar yang ikut ter-stage.
2. **Komit Semantik Bahasa Indonesia**: Menulis commit message yang terstruktur rapi sesuai konvensi semantik Route-X.
3. **Pengajuan Pull Request (PR-Only Policy)**: Mendorong branch ke remote origin dan membuat PR di GitHub RouteX-ID/Route-X (`gh pr create --base main --head <branch>` atau API GitHub).
4. **Pemantauan Remote CI**: Memantau CI GitHub (job `go`/`web`/`docker` di runner saklar `CI_RUNNER`, `.github/workflows/ci.yml` di github.com/RouteX-ID/Route-X) dari API GitHub hingga berstatus hijau — ID run, head, dan kesimpulan per job adalah buktinya, bukan ringkasan pemantau.
5. **Squash-Merge & Sinkronisasi**: Menggabungkan PR melalui merge squash di GitHub (branch sumber dihapus sesudah `merged` terkonfirmasi dari API), beralih kembali ke local `main`, dan menjalankan `git pull origin main`.

---

## 4. Format Baku Serah Terima Pesan (`send_message`)

Setiap komunikasi pelaporan status antar-agen (dari sub-agent ke orchestrator, atau antar-peer sub-agent) **WAJIB** menggunakan format seragam yang memuat **5 Seksi Wajib** berikut:

```markdown
### 1. Konteks & Tujuan (Context)
Penjelasan ringkas mengenai tugas yang dikerjakan, branch kerja aktif, dan bounded scope yang ditetapkan.

### 2. Ringkasan Perubahan & Berkas Terdampak (Summary of Changes & Affected Files)
Daftar berkas yang dibuat, dimodifikasi, atau dihapus beserta penjelasan rasional teknis (non-obvious decisions) di balik perubahan tersebut.

### 3. Bukti QA & Verifikasi Lapisan (QA Proof & Verification Layers)
Bukti empiris eksekusi terminal nyata yang mencakup:
- Kompilasi TypeScript (`npx tsc -b`) -> 0 type errors.
- Unit & Integration Test (`npm test` / Vitest) -> status kelulusan lengkap (misal: 109/109 tests passed).
- Pengecekan Formatting Go (`gofmt -l .`) -> bersih/kosong.
- Audit Konkurensi Go (`go test -race ./...`) -> 0 data race terdeteksi.

### 4. [TEMUAN DI LUAR SCOPE & KEJANGGALAN SISTEM]
Catatan anomali, kode rapuh, inkonsistensi skema DB, atau potensi risiko regresi yang terdeteksi selama pengerjaan namun TIDAK disentuh agar tidak melanggar batasan bounded scope. Seksi ini tidak boleh dikosongkan jika ada temuan (atau tulis 'Tidak ditemukan kejanggalan sistem' jika lingkungan terkonfirmasi sepenuhnya bersih).

### 5. Rekomendasi & Tindak Lanjut (Next Steps / Recommendations)
Langkah konkret berikutnya yang disarankan untuk orchestrator atau sub-agent penerus (misal: pemicuan PR, audit lanjutan, atau pembaruan dokumentasi terkait).
```

---

## 5. Penegakan Kebijakan PR-Only dan Anti-Halusinasi

### 5.1. Kebijakan PR-Only (Strict Pull Request Delivery)
- **Larangan Direct Push ke `main`**: Dilarang keras melakukan komit atau push langsung ke branch `main`. Branch `main` adalah representasi lingkungan produksi yang stabil dan terproteksi.
- **Kewajiban Branch Fitur**: Seluruh pekerjaan wajib menggunakan cabang terisolasi (`feat/*`, `fix/*`, `refactor/*`, `docs/*`).
- **Verifikasi Pipeline Wajib Hijau**: Dilarang menggabungkan PR jika ada job CI yang berstatus merah (*failing*).
- **Metode Penggabungan Squash-Merge**: Seluruh PR wajib digabungkan menggunakan strategi squash-merge di GitHub (branch sumber dihapus sesudah `merged` terkonfirmasi dari API) untuk menjaga linearitas pohon Git dan mengeliminasi noise branch sementara.

### 5.2. Prinsip Zero-Hallucination & Bukti Empiris
- **Larangan Spekulasi**: Agen dilarang keras mengklaim fungsionalitas berjalan normal, test lulus, atau tipe data aman hanya berdasarkan analisa teoretis kode atau asumsi mental.
- **Kewajiban Eksekusi Nyata**: Setiap klaim verifikasi wajib didukung oleh eksekusi perintah terminal secara langsung dengan menyajikan ringkasan output nyata (jumlah test yang lulus, status exit code 0, log deteksi race).
- **Integritas Penyelidikan**: Jika terjadi kegagalan atau kejanggalan, agen wajib melaporkan kondisi faktual apa adanya tanpa memanipulasi artefak atau mengabaikan peringatan sistem.

---

## 6. Amandemen Keamanan & Pagar Pembatas Agen (Programmatic Guardrails)

Untuk menjamin kepatuhan mutlak ke-25 sub-agen, aturan sistemik berikut diberlakukan secara fisik di level infrastruktur agen:

### 6.1. Tool-Level RBAC (Role-Based Access Control)
Hak akses agen (`enable_write_tools`) dicabut sesuai perannya. Agen tipe pemikir (seperti `routex_planner` atau `ui_ux_auditor`) **dilarang keras** memiliki hak mengeksekusi terminal atau menulis berkas secara mandiri, memastikan mereka murni sebagai entitas penasihat.

### 6.2. Karantina Sandbox (Isolated Workspace)
Setiap penugasan *Coder* dan *Red Team* **wajib** diluncurkan pada parameter `Workspace: 'branch'`. Setiap modifikasi agen akan berada di dalam kloning terisolasi. Kesalahan fatal (seperti penghapusan direktori) tidak akan menyentuh repositori lokal utama.

### 6.3. Jebakan Pre-Commit Hooks
Sistem CI/CD lokal akan diperkeras dengan pengait (hooks) Git fisik. Skrip akan secara otomatis membatalkan eksekusi `git commit` dari sub-agen apabila:
- Terdeteksi tipe `any` pada ekstensi `.ts` atau `.tsx`.
- Laporan `go test` atau `vitest` gagal.
Ini memaksa agen penulisan kode untuk mengulang dan memperbaiki kode tanpa bisa berhalusinasi "melewati" tahap ini.

### 6.4. Interogasi Permusuhan (Hostile QA Peer-Review)
Agen dari Departemen QA & Keamanan (khususnya `qa_audit_engineer` dan `security_penetration_tester`) diinstruksikan beroperasi dengan persona **Kritis dan Permusuhan Teknis** terhadap agen pengembang. Mereka dilarang keras meloloskan kode dengan asumsi. Mereka harus bertindak seperti penyerang eksternal; sebuah rilis (PR) hanya sah jika lolos dari upaya "penghancuran" oleh agen QA ini.

### 6.5. Kewajiban Standar Teknologi (Sesuai Versi yang Dipakai Repo)
Untuk mencegah *technical debt*, seluruh sub-agen wajib mengikuti versi & standar yang **benar-benar dipakai repo saat ini** — bukan standar aspiratif dari luar:
- **Frontend / Arsitektur Web**: React **19** + Vite **8** dengan @vitejs/plugin-react **6** (lihat `web/package.json`) + TypeScript strict. Repo SUDAH bermigrasi ke React 19 dan Vite 8; jangan lagi menulis arahan seolah masih React 18/Vite lama.
- **UI/UX Design Language**: Tema **Calm Console** (gelap ala Muse, token di `web/tailwind.config.js`, font **Noto Sans**) dan kepatuhan aksesibilitas **WCAG 2.1 AA** — target yang dipakai repo. Standar lama yang pernah tertulis di sini (*Adaptive Contrast* merespons ambient light, WCAG 2.2+) adalah **aspirasi tanpa dasar di kode dan telah dicabut**.
- **Backend**: Go **1.27.5** (lihat `go.mod`); ikuti pola routing & pustaka yang sudah dipakai kode, jangan mengganti stack atas nama "terbaru".
- **AI**: Permukaan yang didukung produk adalah Chat Completions (OpenAI-compat), Anthropic Messages, dan `/v1/responses` sebagai permukaan **OpenAI Responses API asli** (streaming & non-streaming; respons tersimpan belum didukung, dan body berbentuk chat-completions ke rute itu ditolak — lihat B-105/B-153). `/v1/responses` **bukan** alias Chat Completions. Pola *Realtime WebRTC* **tidak** dimiliki produk saat ini — jangan diusulkan sebagai kewajiban.
Agen yang tertangkap menggunakan pola usang (seperti *class components* React atau *goroutine leaks* konvensional) akan langsung ditolak pada tahap *Code Review*.

### 6.6. Distribusi Akses MCP (Model Context Protocol) Server
Sistem harus mendistribusikan alat *server* MCP sesuai yurisdiksi spesialisasi masing-masing agen (`enable_mcp_tools: true`):
- **Puppeteer MCP (Live Browser):** Hanya diberikan kepada `ui_ux_auditor` dan `qa_audit_engineer` untuk melakukan inspeksi visual render (*screenshot*), navigasi halaman otomatis, dan klik elemen secara langsung.
- **Postgres MCP (Database):** Diberikan kepada `database_migration_specialist` dan `finops_cost_analyst` untuk mengeksekusi kueri SQL, menganalisis skema tabel `route-x`, dan memvalidasi tipe data langsung di *database*.
- **Codebase-Memory MCP (Knowledge Graph):** Diberikan kepada `routex_planner`, `routex_coder`, dan Arsitek Sistem untuk melakukan *indexing* repositori, menelusuri graf kebergantungan (*dependency graph*), dan mengelola catatan ADR (*Architecture Decision Records*).
Agen dilarang keras memegang akses MCP yang berada di luar konteks spesialisasinya demi keamanan data.
