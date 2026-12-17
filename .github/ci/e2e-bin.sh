#!/usr/bin/env bash
# Terjemahan 1:1 script job `e2e-bin` di .gitlab-ci.yml untuk
# Buildkite (produksi, cutover 19 Nov 2026). Dijalankan step `e2e-bin` pada .github/workflows/e2e.yml di
# dalam kontainer golang:1.27.5 dengan checkout ter-mount pada /work;
# artefak web/dist sudah diunduh step ke checkout sebelum kontainer jalan.
# Penyimpangan terpaksa dari sumber: GOCACHE/GOMODCACHE /ci-cache tidak
# dipakai — di agen hosted tidak ada volume host bersama antar-step
# (agen efemeral per job), jadi cache Go bawaan kontainer adalah padanan
# jujurnya di sini.
set -e
test -s web/dist/index.html
# QA01 (B-1950): kontainer berjalan sebagai root di atas checkout
# milik pengguna runner — penanda VCS `go build` membaca git dan
# ditolak dubious ownership (exit 128), persis alasan GOFLAGS yang
# sama di job go ci.yml dan service go ci-compose.yml. Tanpa baris
# ini langkah build biner e2e.yml mingguan gagal (run RouteX
# 49245031264) dan e2e-singkat ikut gagal di langkah yang sama.
# Penanda VCS tidak dipakai artefak goresan ini.
export GOFLAGS="-buildvcs=false"
mkdir -p e2e-bin
go build -trimpath -o e2e-bin/ai-gateway ./cmd/ai-gateway
./e2e-bin/ai-gateway -version || true
