#!/usr/bin/env bash
# Terjemahan 1:1 blok compose-smoke job `docker` di .gitlab-ci.yml (B-1518)
# untuk Buildkite (produksi, cutover 19 Nov 2026). Dijalankan step `docker` pada .github/workflows/ci.yml
# langsung di agen (Docker agen adalah daemon-nya; tidak ada dind).
# Satu-satunya penyimpangan dari sumber: biner compose cadangan dipasang ke
# $HOME/.local/bin, bukan /usr/local/bin, karena pengguna agen hosted belum
# tentu punya izin tulis ke /usr/local/bin.
#
# B-1518: compose-smoke. Jalur pasang docker-compose.yml tidak terjangkau
# tes unit — bug crash-loop khusus compose (B-1260) pernah lolos semua
# gerbang. Smoke ini membuktikan di daemon agen sendiri:
# (1) berkas compose lolos validasi + interpolasi env termasuk penjaga
# :? wajib; (2) ketiga image yang dirujuk compose (caddy/postgres/redis)
# bisa di-pull dari agen; (3) jalur build compose (arg VERSION)
# membangun service routex; (4) tumpukan db+redis+routex MENYALA di DB
# kosong sampai healthcheck gateway menyatakan sehat. Bukan hijau
# karena dilewati: kegagalan langkah mana pun menggagalkan job, dan
# gerbang akhirnya adalah status healthy yang dibaca dari daemon.
set -eu
if docker compose version >/dev/null 2>&1; then
  DC="docker compose"
else
  mkdir -p "$HOME/.local/bin"
  curl -fsSL "https://github.com/docker/compose/releases/download/v2.32.4/docker-compose-linux-x86_64" -o "$HOME/.local/bin/docker-compose"
  chmod +x "$HOME/.local/bin/docker-compose"
  DC="$HOME/.local/bin/docker-compose"
fi
export POSTGRES_PASSWORD="$(head -c 24 /dev/urandom | base64 | tr -d '/+=\n' | cut -c1-24)"
export SESSION_SECRET="$(head -c 48 /dev/urandom | base64 | tr -d '\n')"
export ENCRYPTION_KEY="$(head -c 32 /dev/urandom | base64 | tr -d '\n')"
export API_KEY_PEPPER="$(head -c 32 /dev/urandom | base64 | tr -d '\n')"
export METRICS_TOKEN="$(head -c 32 /dev/urandom | base64 | tr -d '\n')"
$DC config --quiet
echo "compose-smoke: config valid"
$DC pull caddy db redis
echo "compose-smoke: image ter-pull"
$DC build routex
echo "compose-smoke: build compose selesai"
$DC up -d db redis routex
sehat=""
for i in $(seq 1 36); do
  st="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{end}}' routex-core 2>/dev/null || true)"
  echo "compose-smoke: kesehatan routex=$st (percobaan $i/36)"
  if [ "$st" = "healthy" ]; then sehat=1; break; fi
  if [ "$st" = "unhealthy" ]; then break; fi
  sleep 5
done
$DC logs routex | tail -20 || true
$DC down -v >/dev/null 2>&1 || true
[ -n "$sehat" ] || { echo "compose-smoke GAGAL: gateway tidak pernah healthy"; exit 1; }
echo "compose-smoke LULUS"
