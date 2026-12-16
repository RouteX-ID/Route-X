# `.agents/` — Konteks Kerja Internal Agen (BUKAN Dokumentasi Pengguna)

> ⚠️ **Seluruh isi folder ini adalah konteks kerja internal untuk AI agent yang bekerja di repositori Route-X.** Ini bukan dokumentasi pengguna, bukan dokumentasi produk, dan bukan janji fitur. Pembaca manusia yang mencari dokumentasi Route-X harus mulai dari [`README.md`](../README.md) dan [`docs/`](../docs/).
>
> **Aturan menang:** bila isi berkas mana pun di folder ini bertentangan dengan kode sumber atau [`AGENTS.md`](../AGENTS.md) repo, **kode dan `AGENTS.md` yang menang**. Fakta keras di folder ini terakhir diselaraskan ke kode pada 3 Nov 2026, dan aturan kerjanya dipoles ulang pada 16 Nov 2026 (disiplin bukti, adaptor forge kondisional, katalog peran padat); sesudah itu, verifikasi ulang ke kode sebelum mengandalkan angka apa pun di sini.

## Isi folder

### Alur kerja Muse Code (`skills/`)

[Muse Code dari Meta](https://dev.meta.ai/docs/muse-code/configuration#agents-md) membaca `AGENTS.md` di ruang kerja tepercaya. Agen utama mengikuti [routex-ketat](skills/routex-ketat/SKILL.md) tanpa perlu awalan pada setiap permintaan. Ini panduan agen, bukan pengunci Git atau pengganti CI.

Setelah meninjau dan memercayai proyek, mulai sesi baru dengan `muse` dari akar repositori agar [definisi subagen proyek](https://dev.meta.ai/docs/muse-code/agents) ikut terbaca. Dari terminal, `muse skills list --source project --enabled-only` harus menampilkan `routex-ketat`. Jika muncul `project-skills-untrusted`, periksa keputusan kepercayaan untuk ruang kerja ini. Jangan matikan isolasi atau persetujuan.

Contoh perintah di sesi interaktif, pilih sesuai tujuan:

```text
/routex-ketat Tinjau PR ini tanpa mengubah berkas. Beri lokasi dan solusi untuk setiap temuan.
/routex-ketat Selidiki filter tanggal yang hilang saat pindah halaman. Beri rencana saja.
/routex-ketat Perbaiki filter tanggal yang hilang saat pindah halaman, tambahkan uji regresi dan berhenti di diff lokal.
/routex-ketat Perbaiki kegagalan CI pada PR ini. Jika pemeriksaan lokal lulus, commit dan push ke cabang PR yang sama. Jangan merge.
```

[routex-reviewer](agents/routex-reviewer.md) adalah peninjau kedua untuk materi yang diberikan koordinator. Ia tidak diberi alat. Pemeriksaan ini tidak menggantikan eksekusi QA. Jika subagen tidak tersedia, koordinator melaporkan keterbatasan tersebut.

### `prompts/` — 7 master prompt spesialis

| Berkas | Peran |
| :--- | :--- |
| `orchestrator_master_prompt.md` | Lead System Orchestrator — koordinasi & dekomposisi tugas |
| `backend_router_master_prompt.md` | Backend Router Specialist — inti gateway Go |
| `frontend_uiux_master_prompt.md` | Frontend UI/UX Architect — dashboard Calm Console |
| `qa_audit_master_prompt.md` | Independent QA Auditor — Protokol 7-Layer QA |
| `devops_release_master_prompt.md` | Release Delivery & DevOps Specialist — PR-only & rilis |
| `database_architect_master_prompt.md` | Database Architect — migrasi & PostgreSQL |
| `security_auditor_master_prompt.md` | Security & Red Team Auditor |
| `MASTER_PROMPT_FRAMEWORK.md` | Kerangka anatomi master prompt + format handoff 5 seksi |

### `rules/` — 3 berkas aturan

| Berkas | Isi |
| :--- | :--- |
| `routex-dev.md` | Aturan pengembangan & standar kerja (paling dekat ke kode; bila ragu, berkas ini + `AGENTS.md` yang dipegang) |
| `multi_agent_orchestration.md` | Tata kelola orkestrasi multi-agent + katalog peran (tabel ringkas) |
| `multi_aspect_verification.md` | Standar verifikasi multi-aspek, anti-halusinasi, dan disiplin bukti pekerjaan (saksi, bukti pipeline dari API, merge berlapis, backlog, vonis) |

## Catatan keselarasan (3 Nov 2026; diperbarui 16 Nov 2026)

- **Polesan 16 Nov 2026:** disiplin bukti kampanye (saksi atas pohon final, bukti pipeline hanya dari API, protokol merge berlapis, disiplin backlog, disiplin vonis) kini tertulis sebagai seksi tersendiri di `rules/multi_aspect_verification.md` dengan inti ringkas di `AGENTS.md`; aturan forge dinyatakan kondisional (deteksi `git remote -v`, inti bersama yang forge-agnostic + adaptor per forge, aturan seri mengikuti `origin`); penjelasan arsitektur identitas dikanonikkan ke `rules/routex-dev.md` §3; judul §6 routex-dev diselaraskan dari PR-Only menjadi MR-Only.
- **Hitungan agen:** katalog di `rules/multi_agent_orchestration.md` mendaftar **25 peran** (kini berbentuk tabel ringkas satu baris per peran; sebelumnya 25 sub-bagian panjang). Itu taksonomi peran *aspiratif* untuk pendelegasian tugas, bukan daftar agen yang berjalan; master prompt spesialis yang benar-benar ada adalah **7 berkas** di `prompts/` di atas. Penyebutan "13 sub-agent" di berkas yang sama sebelumnya adalah sisa versi lama katalog dan sudah dikoreksi.
- **Fakta keras yang diselaraskan ke kode:** Go **1.27.5** (`go.mod`), React **19** + Node **24** (`web/package.json`, `Dockerfile`), PostgreSQL **16**, migrasi sebanyak jumlah berkas di `internal/database/migrations/` (sumber kebenaran hitungannya, agar tidak basi di tiap migrasi), font UI **Noto Sans** (mono: JetBrains Mono) dengan token Calm Console, tabel log permintaan bernama **`requests`**, `/v1/responses` berstatus permukaan **OpenAI Responses API asli** streaming & non-streaming (B-105/B-153; bukan alias Chat Completions), nama cookie sesi `routex_session` (prefiks `__Host-` hanya pada produksi/HTTPS), target aksesibilitas **WCAG 2.1 AA**, dan model **single-admin** (RBAC dihapus pada migrasi 0010).
- **Yang sengaja TIDAK dijadikan klaim:** standar "WCAG 2.2+", "Adaptive Contrast", peran edge/WASM & realtime WebRTC, dan kompatibilitas absolut "100%" — semuanya aspirasi lama tanpa dasar di kode dan sudah dilabeli/dihapus dari berkas terkait.
