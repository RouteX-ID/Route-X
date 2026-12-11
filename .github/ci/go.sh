#!/usr/bin/env bash
# Terjemahan 1:1 job `go` di .gitlab-ci.yml (before_script + script digabung
# dalam satu shell, meneladani semantik GitLab) untuk Buildkite (produksi, cutover 19 Nov 2026).
# Dijalankan step `go` pada .github/workflows/ci.yml di dalam kontainer
# golang:1.27.5 (service `go` di .github/ci/ci-compose.yml) dengan layanan
# postgres/redis menyala di jaringan compose. Env TEST_DATABASE_URL,
# TEST_REDIS_URL, GOCACHE, GOMODCACHE, GOFLAGS, GIT_CONFIG_* disuplai
# ci-compose.yml.
# Komentar per blok dipertahankan dari sumbernya di .gitlab-ci.yml.
set -e

# --- before_script (GitLab) ---
# B-1451: tes ekspor/restore cadangan mengeksekusi pg_dump/psql dari
# PATH, tetapi image golang tidak membawa perkakas klien PostgreSQL
# dan service postgres adalah kontainer terpisah yang binernya tidak
# masuk PATH job — 15 tes itu SKIP senyap di CI sementara paket tetap
# PASS. Pasang klien versi 16 (persis versi server service) dari repo
# PGDG; klien bawaan Debian bisa versi lebih tua dan pg_dump-nya
# menolak server yang lebih baru. Gagal keras bila versi akhir bukan
# 16, supaya perubahan basis image tidak mengembalikan kematian
# senyap itu.
apt-get update -qq
apt-get install -y -qq --no-install-recommends curl ca-certificates
install -d /usr/share/postgresql-common/pgdg
curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
. /etc/os-release
echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" > /etc/apt/sources.list.d/pgdg.list
apt-get update -qq
apt-get install -y -qq --no-install-recommends postgresql-client-16
pg_dump --version | grep -qF "(PostgreSQL) 16" || { echo "pg_dump bukan versi 16:"; pg_dump --version; exit 1; }
psql --version | grep -qF "(PostgreSQL) 16" || { echo "psql bukan versi 16:"; psql --version; exit 1; }

# --- script (GitLab) ---
test -z "$(gofmt -l .)"
go build ./...
go install golang.org/x/vuln/cmd/govulncheck@v1.9.0
export PATH="$PATH:$(go env GOPATH)/bin"
govulncheck ./...
go vet ./...
go run golang.org/x/tools/cmd/deadcode@v0.52.0 -test ./... > /tmp/deadcode.txt
sisa=$(grep -vE "unreachable func: (Handlers|Service|DB)\.(String|GoString|LogValue)$" /tmp/deadcode.txt || true)
if [ -n "$sisa" ]; then echo "$sisa"; echo "deadcode: fungsi tak terjangkau baru"; exit 1; fi
go test -race -timeout=20m ./... -count=1
go test -race ./internal/security/ -run TestSecretLeakLint -count=1
go test -fuzz=FuzzSSEReader -fuzztime=30s ./internal/providers/

# Verifikasi B-1451/B-1452/B-1453: tes integrasi yang dulu mati senyap
# di CI (SKIP sementara paket tetap PASS) kini wajib BERJALAN. Jalankan
# ulang secara eksplisit dengan -v; pipeline gagal bila satu pun SKIP
# atau jumlah PASS teratas tidak sesuai hitungan nama yang dikunci.
gagal=0
periksa() {
  paket="$1"; pola="$2"; mau="$3"; log="$4"
  if ! go test -race -v -count=1 -run "$pola" "$paket" > "$log" 2>&1; then
    echo "verifikasi $paket: go test gagal"; tail -40 "$log"; gagal=1; return
  fi
  if grep -q '^--- SKIP' "$log"; then
    echo "verifikasi $paket: masih ada tes yang SKIP:"; grep '^--- SKIP' "$log"; gagal=1
  fi
  n=$(grep -c '^--- PASS' "$log" || true)
  if [ "$n" -ne "$mau" ]; then
    echo "verifikasi $paket: PASS teratas=$n, mau $mau"; gagal=1
  fi
  echo "verifikasi $paket: $n/$mau PASS, 0 SKIP"
}
periksa ./internal/admin/ '^(TestAdminBackupEndpoints|TestRestoreMetaCommandTidakDieksekusi|TestRestoreErrorDiTengahTidakMengubahProduksi|TestRestoreVersiSkemaMasaDepanDitolak|TestRestoreRoundTripEksporRestore|TestRestoreAuditTercatatSesudahTukar|TestWriteAuditRestorePulihDariPoolMati|TestRestoreB104RoleAplikasiButuhCreatedb|TestRestoreGzipTerpotongDitolak400|TestRestoreGzipChecksumRusakDitolak400|TestRestoreGzipSahBerhasil|TestB437RestoreMenyiramCacheRespons|TestB475RestoreGagalSiramBernama|TestB475KontrolRestoreSehatTanpaPeringatan|TestWriteAuditRestoreLintasInstanceB114)$' 15 /tmp/verif-admin.log
periksa ./internal/cache/ '^(TestIntegrationRedisRoundTrip|TestIntegrationRedisTTLBerlaku|TestIntegrationRedisSkripLuaAtomik|TestIntegrationRedisFallbackNoscript)$' 4 /tmp/verif-cache.log
periksa ./internal/webhooks/ '^TestIntegrationWebhooksCRUDDanListDeliveries$' 1 /tmp/verif-webhooks.log
[ "$gagal" -eq 0 ]
