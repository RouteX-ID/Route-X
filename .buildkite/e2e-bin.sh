#!/usr/bin/env bash
# Terjemahan 1:1 script job `e2e-bin` di .gitlab-ci.yml untuk
# Buildkite (produksi, cutover 19 Nov 2026). Dijalankan step `e2e-bin` pada .buildkite/pipeline-e2e.yml di
# dalam kontainer golang:1.27.4 dengan checkout ter-mount pada /work;
# artefak web/dist sudah diunduh step ke checkout sebelum kontainer jalan.
# Penyimpangan terpaksa dari sumber: GOCACHE/GOMODCACHE /ci-cache tidak
# dipakai — di agen hosted tidak ada volume host bersama antar-step
# (agen efemeral per job), jadi cache Go bawaan kontainer adalah padanan
# jujurnya di sini.
set -e
test -s web/dist/index.html
go build -trimpath -o e2e-bin/ai-gateway ./cmd/ai-gateway
./e2e-bin/ai-gateway -version || true
