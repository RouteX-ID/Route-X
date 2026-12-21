#!/usr/bin/env bash
# Terjemahan 1:1 blok script job `e2e` di .gitlab-ci.yml (B-1458) untuk
# Buildkite (produksi, cutover 19 Nov 2026). Dijalankan step `e2e` pada .github/workflows/e2e.yml di
# dalam kontainer mcr.microsoft.com/playwright:v1.66.1-noble (service `e2e`
# di .github/ci/ci-compose.yml) dengan postgres/redis menyala di jaringan
# compose; artefak e2e-bin sudah diunduh step ke checkout dan binernya
# terlihat di /work/e2e-bin lewat mount checkout.
# Target uji adalah instance goresan dari pohon ini sendiri (DB kosong,
# seed scripts/ci/e2e-seed.py) — TIDAK PERNAH menembak preview/produksi.
set -eu
acak() { head -c 32 /dev/urandom | base64 | tr -d '/+=\n' | cut -c1-28; }
export APP_ENV=staging PORT=18080
export DATABASE_URL="postgres://routex@postgres:5432/routex_e2e?sslmode=disable"
export REDIS_URL="redis://redis:6379/0"
# SESSION_SECRET + API_KEY_PEPPER TIDAK memakai acak(): keluaran
# acak() (28 karakter) gagal syarat gateway — SESSION_SECRET wajib
# ≥32 karakter dan API_KEY_PEPPER wajib ≥32 byte sesudah didekode
# base64 (acak() hanya menghasilkan 21 byte terdekode), sehingga
# gateway goresan tidak pernah bisa start (B-1523). Pola di bawah
# sama dengan blok compose-smoke job docker (baris 158/160).
export SESSION_SECRET="$(head -c 48 /dev/urandom | base64 | tr -d '\n')"
export ENCRYPTION_KEY="$(head -c 32 /dev/urandom | base64 | tr -d '\n')"
export API_KEY_PEPPER="$(head -c 32 /dev/urandom | base64 | tr -d '\n')"
export METRICS_TOKEN="$(acak)"
# Alamat e2e WAJIB domain bertitik (routex.local = bawaan produk di
# .env.example): validator formulir login & pengguna menolak domain
# tanpa titik, sehingga alamat @local tidak pernah bisa login UI (B-1524).
export INITIAL_ADMIN_EMAIL=admin-awal@routex.local
# Kata sandi seed UNIK per lari (disposisi CodeRabbit PR #278):
# gateway goresan tidak boleh bisa dimasuki kredensial tetap yang
# terbaca di repo; awalan Aa1! menjamin kebijakan ≥2 jenis karakter.
export INITIAL_ADMIN_PASSWORD="$(printf 'Aa1!%s' "$(acak)")"
export UPSTREAM_ALLOW_HTTP=true
export UPSTREAM_ALLOWED_PRIVATE_ADDRS=127.0.0.1/32
export BASE_URL=http://127.0.0.1:18080
export E2E_ADMIN_EMAIL=admin-e2e@routex.local
export E2E_ADMIN_PASSWORD="$(printf 'Aa1!%s' "$(acak)")"
export E2E_EMAIL=e2e-viewer@routex.local
export E2E_PASSWORD="$(printf 'Aa1!%s' "$(acak)")"
# Image Playwright v1.66.1-noble tidak lagi membawa python3 (v1.65.2
# masih: 3.12.3), padahal echo upstream, probe healthz, dan seed di
# bawah semua python3. Pasang bila absen — kontainer berjalan sebagai
# root (bawaan image), jadi apt-get langsung bisa.
if ! command -v python3 >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq > /tmp/apt-e2e.log 2>&1
  apt-get install -y --no-install-recommends python3 >> /tmp/apt-e2e.log 2>&1 || { cat /tmp/apt-e2e.log; exit 1; }
fi
chmod +x e2e-bin/ai-gateway
./e2e-bin/ai-gateway > gateway.log 2>&1 &
python3 scripts/load/echo-upstream.py 19091 > echo-sisa.log 2>&1 &
python3 scripts/load/echo-konten.py 19093 > echo-konten.log 2>&1 &
siap=""
for i in $(seq 1 60); do
  if python3 -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:18080/healthz', timeout=2)" 2>/dev/null; then siap=1; break; fi
  sleep 2
done
[ -n "$siap" ] || { echo "e2e: gateway goresan tidak pernah sehat"; tail -30 gateway.log; exit 1; }
echo "e2e: gateway goresan sehat di :18080"
python3 scripts/ci/e2e-seed.py
cd web
npm ci --no-audit --no-fund
# QA01 (audit Astra B-1950): E2E_PLAYWRIGHT_ARGS membatasi lari ke
# jalur singkat CI perubahan biasa (mis. satu proyek Chromium + satu
# berkas spek interaksi). Tanpa env ini (jadwal mingguan/manual)
# suite Playwright penuh yang berjalan, persis seperti sebelumnya.
# Pemecahan kata disengaja: nilai env adalah daftar argumen CLI.
# shellcheck disable=SC2086
npx playwright test --workers=1 ${E2E_PLAYWRIGHT_ARGS:-}
