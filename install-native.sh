#!/usr/bin/env bash
# ==============================================================================
# Route-X Automated Native Linux Installer (All-in-One)
# Memasang dan mengonfigurasi otomatis:
# 1. PostgreSQL (Database primer & auto-setup database/role)
# 2. Redis Server (Distributed cache & rate limiter)
# 3. Caddy Web Server (Edge reverse proxy & auto TLS)
# 4. Route-X Core & Web UI (Biner rilis resmi dari GitHub Releases +
#    verifikasi checksum .sha256; kompilasi dari sumber hanya fallback
#    bila unduhan tidak tersedia, dengan cap versi dev-<sha>)
#    Pemasangan biner rilis bersifat ATOMIK (staging + rename; B-778)
#    dan installer MENOLAK downgrade senyap — penurunan versi hanya
#    lewat penanda eksplisit ROUTEX_ALLOW_DOWNGRADE=1 (B-779).
#    Rilis TANPA berkas .sha256 membatalkan pemasangan sebagai
#    bawaan (B-798) — pemasangan tanpa verifikasi integritas hanya
#    berjalan lewat penanda eksplisit ROUTEX_ALLOW_UNVERIFIED=1.
# Port gateway kustom diikuti Caddy, probe, dan routex.env dari
# satu nilai PORT tervalidasi (OP01). Edge HTTPS yang belum
# terverifikasi (restart Caddy gagal dan/atau probe HTTPS gagal)
# membuat installer keluar dengan kode 3 sesudah ringkasan —
# penundaan sertifikat hanya ditoleransi lewat penanda eksplisit
# ROUTEX_ALLOW_EDGE_UNVERIFIED=1, dengan status terbaca mesin
# ROUTEX_EDGE_STATUS=... tercetak pada semua jalur akhir (OP02).
# ==============================================================================
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
export PATH="/usr/local/go/bin:/usr/local/bin:$PATH"

echo "=================================================================="
echo " 🚀 ROUTE-X AUTOMATED NATIVE LINUX INSTALLER"
echo "=================================================================="

# 1. Pastikan dijalankan sebagai root / sudo
if [ "$(id -u)" -ne 0 ]; then
    echo "❌ Error: Skrip ini wajib dijalankan sebagai root (atau gunakan sudo)." >&2
    exit 1
fi

# 2. Pastikan sistem berbasis Debian / Ubuntu
if ! command -v apt-get &>/dev/null; then
    echo "❌ Error: Skrip instalasi native otomatis ini dirancang untuk Debian / Ubuntu." >&2
    exit 1
fi

# === PRASYARAT SUDO (B-1262) MULAI ===
# 2b. Prasyarat sudo: tahap PostgreSQL menjalankan psql sebagai
# pengguna postgres lewat `sudo -u postgres`, tetapi sudo tidak
# dijamin ada di host minimal dan versi lama tidak memeriksanya —
# installer mati EXIT 127 di tengah tahap PostgreSQL, SESUDAH
# sistem terubah oleh tahap-tahap awal (B-1262, temuan drill G-7).
# Periksa dan lengkapi SEKARANG, sebelum tahap mana pun mengubah
# sistem: bila pemasangan otomatis gagal, berhenti di sini dengan
# pesan yang bisa ditindaklanjuti — bukan mati di tengah jalan.
if ! command -v sudo &>/dev/null; then
    echo "⚠️ sudo tidak ditemukan — memasangnya sebagai prasyarat..."
    if ! apt-get update -y || ! apt-get install -y sudo; then
        echo "❌ Error: sudo tidak tersedia dan gagal dipasang otomatis." >&2
        echo "   Pasang manual sebagai root: apt-get update && apt-get install -y sudo" >&2
        echo "   lalu jalankan ulang installer ini. Belum ada perubahan sistem lain yang dibuat." >&2
        exit 1
    fi
fi
# === PRASYARAT SUDO (B-1262) SELESAI ===

# 3. Menentukan lokasi kode sumber: checkout repo dipakai langsung; di luar
# checkout, source di-clone segar ke /opt/routex/src — baik skrip dijalankan
# dari berkas lokal maupun via pipe/curl, hanya pesannya yang dibedakan.
# Rumah resmi proyek adalah GitHub (sejak 11 Des 2026):
# github.com/RouteX-ID/Route-X, publik. Era GitLab/Buildkite
# (8 Nov-11 Des 2026) adalah historis — menunjuk rumah lama
# membuat instalasi segar mati total (pelajaran B-720, Fase 36).
# REPO_URL bisa ditimpa lewat env (mis. cermin).
REPO_URL="${REPO_URL:-https://github.com/RouteX-ID/Route-X.git}"
# RELEASE_TAG adalah satu-satunya tempat versi rilis disebut di
# installer ini — perbarui di sini saat menerbitkan rilis baru
# (masuk checklist rilis). Didefinisikan di atas karena tahap clone
# di bawah mengunci src ke tag ini (B-724).
RELEASE_TAG="v1.9.0"
INSTALL_DIR="/opt/routex"
SRC_DIR=""

if [ -f "./go.mod" ] && grep -q "github.com/NexGen-X/Route-X" "./go.mod" 2>/dev/null; then
    SRC_DIR="$(pwd)"
elif [ -f "$(dirname "$0")/go.mod" ] && grep -q "github.com/NexGen-X/Route-X" "$(dirname "$0")/go.mod" 2>/dev/null; then
    SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
else
    # Bedakan dua keadaan di luar checkout: berkas lokal di luar repo ($0
    # adalah berkas skrip yang nyata) vs pipe/curl ($0 hanya nama shell,
    # bukan berkas). Versi lama melaporkan keduanya sebagai pipe/curl,
    # menyesatkan operator yang menjalankan berkas lokal (B-082).
    if [ -f "$0" ]; then
        echo "📥 Skrip dijalankan dari berkas lokal di luar checkout repo. Mengunduh source code Route-X ke /opt/routex/src..."
    else
        echo "📥 Mendeteksi eksekusi via pipe/curl. Mengunduh source code Route-X ke /opt/routex/src..."
    fi
    mkdir -p /opt/routex/src
    if [ -d "/opt/routex/src/.git" ]; then
        # Instalasi ulang (B-084): pada lari berikutnya /opt/routex/src
        # dimiliki pengguna layanan 'routex' (tahap konfigurasi di bawah
        # me-chown -R $INSTALL_DIR), sedangkan installer berjalan sebagai
        # root — git menolak membuka repo milik pengguna lain ("detected
        # dubious ownership") dan jalur upgrade macet total di tahap ini.
        # safe.directory diberikan PER-PANGGILAN lewat -c, hanya untuk src
        # installer sendiri: konfigurasi global operator tidak disentuh dan
        # perlindungan kepemilikan untuk direktori lain tidak dilemahkan.
        # B-724: src dikunci ke RELEASE_TAG — tag yang sama dengan biner
        # rilis — BUKAN origin/main yang bergerak: templat systemd dan
        # daftar migrasi yang dibaca dari src wajib berasal dari pohon
        # yang sama dengan biner yang dipasang.
        if ! git -c safe.directory=/opt/routex/src -C /opt/routex/src fetch origin "refs/tags/${RELEASE_TAG}:refs/tags/${RELEASE_TAG}"; then
            echo "❌ Gagal mengambil tag rilis ${RELEASE_TAG} dari ${REPO_URL}." >&2
            echo "   Pastikan tag ${RELEASE_TAG} sudah diterbitkan di github.com/RouteX-ID/Route-X," >&2
            echo "   atau jalankan installer dari checkout yang sudah ada." >&2
            exit 1
        fi
        git -c safe.directory=/opt/routex/src -C /opt/routex/src reset --hard "${RELEASE_TAG}"
    else
        # Clone membuat repo BARU (bukan membuka repo yang sudah ada), jadi
        # pemeriksaan kepemilikan tidak berlaku di sini. Clone dikunci ke
        # RELEASE_TAG (B-724) dan kegagalannya dinamai dengan jujur
        # (B-720): repo github.com/RouteX-ID/Route-X publik, jadi kegagalan
        # di sini berarti tag RELEASE_TAG belum terbit atau jaringan bermasalah.
        apt-get update -y && apt-get install -y git
        if ! git clone --depth 1 --branch "${RELEASE_TAG}" "$REPO_URL" /opt/routex/src; then
            echo "❌ Gagal mengunduh source code Route-X dari ${REPO_URL}." >&2
            echo "   Pastikan tag ${RELEASE_TAG} sudah diterbitkan di github.com/RouteX-ID/Route-X," >&2
            echo "   atau jalankan installer dari checkout yang sudah ada." >&2
            exit 1
        fi
    fi
    SRC_DIR="/opt/routex/src"
fi

echo "📁 Direktori Sumber: $SRC_DIR"

# Menentukan host publik yang melayani Route-X. PUBLIC_URL divalidasi wajib
# https saat APP_ENV=production, dan CSRF dashboard membandingkan origin request
# dengan origin PUBLIC_URL, jadi edge server (Caddy) juga harus melayani HTTPS
# pada host ini. Operator dengan domain menyetel variabel DOMAIN sebelum
# instalasi; tanpa domain, alamat IP keluar rute default server dipakai.
ROUTEX_HOST="${DOMAIN:-${PUBLIC_URL_HOST:-}}"
if [ -z "$ROUTEX_HOST" ]; then
    ROUTEX_HOST="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i=1;i<=NF;i++) if ($i=="src") {print $(i+1); exit}}' || true)"
fi
if [ -z "$ROUTEX_HOST" ]; then
    ROUTEX_HOST="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
fi
if [ -z "$ROUTEX_HOST" ]; then
    ROUTEX_HOST="$(hostname -f 2>/dev/null || hostname)"
fi
echo "🌐 Host publik: ${ROUTEX_HOST}"

# Tidak ada CA publik yang menerbitkan sertifikat untuk alamat IP, jadi Caddy
# memakai CA internalnya (self-signed) untuk IP; domain mendapat sertifikat
# Let's Encrypt otomatis.
CADDY_TLS_LINE=""
case "$ROUTEX_HOST" in
    [0-9]*.[0-9]*.[0-9]*.[0-9]*)
        CADDY_TLS_LINE="    tls internal  # host berupa IP: sertifikat internal Caddy (self-signed)"
        ;;
esac

# Peringatan jebakan domain belakangan (B-082): instalasi tanpa DOMAIN
# melayani sertifikat internal untuk alamat IP. Domain yang dipasang
# SESUDAHNYA (apalagi diproksi Cloudflare) menunjuk ke instalasi ini, tetapi
# Caddy tetap menjawab dengan sertifikat internal itu sehingga domain gagal
# — gejala khasnya error 525 di Cloudflare. Jebakan ini sudah terbukti
# memakan korban nyata, jadi peringatkan sejak awal dan di ringkasan akhir.
if [ -n "$CADDY_TLS_LINE" ]; then
    echo ""
    echo "⚠️ PERINGATAN: Instalasi berjalan TANPA domain (DOMAIN tidak disetel) —"
    echo "   Route-X dilayani lewat alamat IP dengan sertifikat internal Caddy."
    echo "   Bila nanti Anda memasang domain (apalagi diproksi Cloudflare), WAJIB"
    echo "   jalankan ulang installer ini dengan DOMAIN=<domain-anda>: tanpa itu"
    echo "   Caddy tetap melayani sertifikat internal untuk IP dan domain akan"
    echo "   gagal (gejala khas di Cloudflare: error 525)."
fi

# === PORT GATEWAY (OP01) MULAI ===
# Satu nilai port untuk upstream Caddy, probe /healthz, dan
# routex.env. Versi lama mematri reverse_proxy ke 8080 sementara
# probe memakai PORT: konfigurasi lama dengan PORT=18099 sehat
# pada pemeriksaan lokal tetapi jalur publik menunjuk layanan
# yang salah (OP01). Urutan sumber sama dengan §8 (S-2): PORT
# eksplisit pemanggil menang, lalu PORT terakhir di routex.env
# yang sudah ada, lalu bawaan 8080. Nilai divalidasi SEKARANG —
# sebelum konfigurasi layanan mana pun dibentuk/diubah — dengan rentang yang
# sama dengan gateway (internal/config: PORT 1..65535); nilai
# rusak ditolak terang, bukan jatuh senyap ke 8080.
if [ -z "${PORT:-}" ] && [ -r "${ROUTEX_ENV_FILE:-/etc/routex/routex.env}" ]; then
    PORT="$(grep -E '^PORT=' "${ROUTEX_ENV_FILE:-/etc/routex/routex.env}" | tail -n 1 | cut -d'=' -f2- | tr -d ' "'"'"'' || true)"
fi
PORT="${PORT:-8080}"
case "$PORT" in
    ''|*[!0-9]*)
        echo "❌ Error: PORT '${PORT}' bukan angka port yang sah (1-65535). Perbaiki PORT pemanggil atau routex.env, lalu jalankan ulang. Belum ada konfigurasi layanan yang diubah." >&2
        exit 1
        ;;
esac
# Normalisasi nol di depan (018099 -> 18099) SEBELUM pemeriksaan
# panjang/rentang: gateway membaca angka yang sama, Caddy tidak
# menerima bentuk ber-nol-depan.
while [ "${#PORT}" -gt 1 ]; do
    case "$PORT" in
        0*) PORT="${PORT#0}" ;;
        *) break ;;
    esac
done
if [ "${#PORT}" -gt 5 ]; then
    echo "❌ Error: PORT '${PORT}' di luar rentang 1-65535. Perbaiki PORT pemanggil atau routex.env, lalu jalankan ulang. Belum ada konfigurasi layanan yang diubah." >&2
    exit 1
fi
PORT=$((10#$PORT))
if [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
    echo "❌ Error: PORT '${PORT}' di luar rentang 1-65535. Perbaiki PORT pemanggil atau routex.env, lalu jalankan ulang. Belum ada konfigurasi layanan yang diubah." >&2
    exit 1
fi
echo "🔌 Port gateway: ${PORT} (upstream Caddy, probe, dan routex.env memakai nilai yang sama)."
# === PORT GATEWAY (OP01) SELESAI ===

# 4. Memperbarui paket sistem dan utilitas dasar
echo ""
echo "📦 [1/6] Memperbarui sistem dan memasang paket inti..."
apt-get update -y
apt-get install -y curl wget git openssl ca-certificates gnupg lsb-release build-essential sudo

# 5. Memasang dan mengonfigurasi PostgreSQL
echo ""
echo "🐘 [2/6] Memeriksa dan memasang PostgreSQL..."
if ! command -v psql &>/dev/null; then
    apt-get install -y postgresql postgresql-contrib
fi
systemctl enable postgresql
systemctl start postgresql

DB_USER="routex"
DB_NAME="routex_prod"
DB_PASS=""

if [ -f /etc/routex/routex.env ]; then
    DB_PASS=$(grep -E '^DATABASE_URL=' /etc/routex/routex.env | sed -E 's/.*:\/\/routex:([^@]+)@.*/\1/' || true)
fi
if [ -z "$DB_PASS" ]; then
    DB_PASS=$(openssl rand -hex 16)
fi

# Inisialisasi role dan database bila belum ada.
# CREATEDB (B-104): restore dari panel admin memakai mekanisme skratch-swap
# (B-045) — gateway sebagai role ini harus bisa CREATE DATABASE skratch,
# ALTER DATABASE ... RENAME untuk penukaran, dan DROP DATABASE salinan
# pengaman lama, semuanya atas database MILIKNYA SENDIRI. Tanpa CREATEDB,
# restore selalu gagal 42501 pada instalasi native standar sementara ekspor
# bekerja, jadi fitur pemulihan mati tepat saat paling dibutuhkan. Hak ini
# SENGAJA sempit: hanya CREATEDB pada role aplikasi ini saja — BUKAN
# SUPERUSER, BUKAN CREATEROLE — sehingga role tidak bisa membuat role lain,
# menaikkan haknya, atau menyentuh database milik role lain di luar hak
# pemilik database-nya sendiri (rincian trade-off: PR B-104 dan
# docs/DISASTER_RECOVERY.md §3). Jalur compose tidak lewat sini: di sana
# POSTGRES_USER adalah superuser bawaan image PostgreSQL.
if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='${DB_USER}'" | grep -q 1; then
    sudo -u postgres psql -c "CREATE USER ${DB_USER} WITH CREATEDB PASSWORD '${DB_PASS}';"
    echo "   User database '${DB_USER}' berhasil dibuat."
fi
# Selalu selaraskan password role dengan yang tercatat di routex.env
# (audit3 V-DP-06): versi lama hanya menyetel password saat CREATE, jadi
# instalasi ulang sesudah rotasi manual membuat role dan env berbeda dan
# gateway gagal login selamanya. ALTER yang sama kini juga selalu
# menyelaraskan CREATEDB (B-104): menjalankan ulang installer (jalur
# upgrade) menyembuhkan instalasi lama yang role-nya lahir tanpa CREATEDB,
# pola yang sama dengan penyembuhan home pengguna layanan (B-095).
sudo -u postgres psql -c "ALTER USER ${DB_USER} WITH CREATEDB PASSWORD '${DB_PASS}';" >/dev/null
if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'" | grep -q 1; then
    sudo -u postgres psql -c "CREATE DATABASE ${DB_NAME} OWNER ${DB_USER};"
    echo "   Database '${DB_NAME}' berhasil dibuat."
fi
sudo -u postgres psql -c "GRANT ALL PRIVILEGES ON DATABASE ${DB_NAME} TO ${DB_USER};" 2>/dev/null || true

# 6. Memasang dan mengonfigurasi Redis
echo ""
echo "⚡ [3/6] Memeriksa dan memasang Redis Server..."
if ! command -v redis-server &>/dev/null; then
    apt-get install -y redis-server
fi
systemctl enable redis-server
systemctl start redis-server

# 7. Memasang dan mengonfigurasi Caddy Web Server
echo ""
echo "🔒 [4/6] Memeriksa dan memasang Caddy Web Server..."
if ! command -v caddy &>/dev/null; then
    apt-get install -y debian-keyring debian-archive-keyring apt-transport-https
    # Verifikasi GPG WAJIB (audit3 V-DP-07): versi lama menandai repo
    # [trusted=yes], membungkam kegagalan gpg, dan memasang paket dengan
    # --allow-unauthenticated — rantai pasok tanpa verifikasi apa pun.
    # Kegagalan di sini menghentikan instalasi, bukan ditelan.
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg --yes
    echo "deb [signed-by=/usr/share/keyrings/caddy-stable-archive-keyring.gpg] https://dl.cloudsmith.io/public/caddy/stable/deb/debian any-version main" > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -y
    apt-get install -y caddy
fi

# === CADDY (OP01+OP02) MULAI ===
# Route-X mengharuskan HTTPS pada host publik (PUBLIC_URL produksi wajib https
# dan CSRF membandingkan origin), jadi Caddy melayani ${ROUTEX_HOST} langsung
# dengan TLS: Let's Encrypt untuk domain, CA internal untuk IP.
# Upstream memakai ${PORT} yang sama dengan probe dan routex.env
# (OP01) — bukan lagi 8080 terpatri. ROUTEX_CADDYFILE hanya
# penimpa untuk uji segmen; jalur produksi tetap /etc/caddy/Caddyfile.
CADDYFILE="${ROUTEX_CADDYFILE:-/etc/caddy/Caddyfile}"
mkdir -p "$(dirname "$CADDYFILE")"

# Deteksi kepemilikan berkas (OP01): deteksi lama hanya mencari
# "127.0.0.1:8080", jadi (a) Caddyfile terkelola ber-port kustom
# tidak dikenali pada lari berikutnya dan blok host yang sama
# ditempel ganda, dan (b) blok tempel lama di berkas manual
# membuat SELURUH berkas manual ditulis ulang. Kini:
# - penuh terkelola: penanda baris pertama berkas ini, atau bentuk
#   lama installer (auto_https + penanda blok + >=2 upstream
#   loopback) -> ditulis ulang utuh;
# - blok terkelola di berkas manual: di antara penanda MULAI/
#   SELESAI, atau blok tempel lama (penanda blok tanpa penanda
#   MULAI, menempel di akhir berkas oleh konstruksi versi lama)
#   -> hanya blok itu yang diganti, isi manual dipertahankan;
# - manual tanpa Route-X -> blok terkelola ditempel.
CADDY_PENUH_TERKELOLA=0
CADDY_BLOK_TERKELOLA=0
if [ -f "$CADDYFILE" ]; then
    if grep -q '^# Route-X terkelola installer (Caddyfile penuh)' "$CADDYFILE" 2>/dev/null; then
        CADDY_PENUH_TERKELOLA=1
    elif grep -q 'auto_https disable_redirects' "$CADDYFILE" 2>/dev/null && \
         grep -q '^# Route-X Gateway — host publik:' "$CADDYFILE" 2>/dev/null && \
         [ "$(grep -cE 'reverse_proxy 127\.0\.0\.1:[0-9]+' "$CADDYFILE" 2>/dev/null || true)" -ge 2 ]; then
        CADDY_PENUH_TERKELOLA=1
    elif grep -q '^# === Route-X terkelola installer MULAI ===' "$CADDYFILE" 2>/dev/null || \
         grep -q '^# Route-X Gateway — host publik:' "$CADDYFILE" 2>/dev/null; then
        CADDY_BLOK_TERKELOLA=1
    fi
    # Caddyfile yang ada bisa memuat penyesuaian operator: JANGAN
    # ubah senyap (audit3 V-DP-04). Cadangkan dulu dengan cap waktu
    # pada setiap lari yang menyentuhnya, termasuk tempel blok.
    SALINAN_CADDY="${CADDYFILE}.bak-$(date +%Y%m%d%H%M%S)"
    cp "$CADDYFILE" "$SALINAN_CADDY"
    echo "   ⚠️ Caddyfile lama dicadangkan ke $SALINAN_CADDY sebelum diubah."
fi

tulis_caddy_penuh() {
    # Penyelarasan KOSMETIK ke templat compose (deploy/caddy/Caddyfile),
    # rider B-079: keepalive 90s, dial_timeout 5s, encode minimum_length 512,
    # dan HSTS ber-token preload pada blok HTTPS. Ini BUKAN perbaikan
    # buffering — uji A/B B-079 membuktikan penerusan SSE identik pada kedua
    # bentuk, jadi flush_interval sengaja TIDAK ditambahkan di sini.
    cat << EOF > "$CADDYFILE"
# Route-X terkelola installer (Caddyfile penuh) — ditulis ulang installer setiap lari; penyesuaian manual dicadangkan ke Caddyfile.bak-* lalu ditimpa.
{
    auto_https disable_redirects
}

http://${ROUTEX_HOST}, :80 {
    encode zstd gzip {
        minimum_length 512
    }

    handle {
        reverse_proxy 127.0.0.1:${PORT} {
            header_up X-Real-Ip {remote_host}
            transport http {
                dial_timeout 5s
                keepalive 90s
                keepalive_idle_conns 250
            }
        }
    }
}

# Route-X Gateway — host publik: ${ROUTEX_HOST}
${ROUTEX_HOST} {
${CADDY_TLS_LINE}
    encode zstd gzip {
        minimum_length 512
    }

    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains; preload"
    }

    handle {
        reverse_proxy 127.0.0.1:${PORT} {
            header_up X-Real-Ip {remote_host}
            transport http {
                dial_timeout 5s
                keepalive 90s
                keepalive_idle_conns 250
            }
        }
    }
}
EOF
}

tambah_blok_caddy() {
    cat << EOF >> "$CADDYFILE"

# === Route-X terkelola installer MULAI ===
# Route-X Gateway — host publik: ${ROUTEX_HOST}
${ROUTEX_HOST} {
${CADDY_TLS_LINE}
    encode zstd gzip {
        minimum_length 512
    }

    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains; preload"
    }

    reverse_proxy 127.0.0.1:${PORT} {
        header_up X-Real-Ip {remote_host}

        transport http {
            dial_timeout 5s
            keepalive 90s
            keepalive_idle_conns 250
        }
    }
}
# === Route-X terkelola installer SELESAI ===
EOF
}

if [ ! -f "$CADDYFILE" ] || [ "$CADDY_PENUH_TERKELOLA" -eq 1 ]; then
    tulis_caddy_penuh
elif [ "$CADDY_BLOK_TERKELOLA" -eq 1 ]; then
    # Buang blok terkelola lama saja; isi manual di luar blok
    # dipertahankan byte-per-baris. Blok tempel lama (tanpa
    # penanda MULAI) dibuang dari penanda bloknya sampai akhir
    # berkas — di situlah versi lama menempelkannya; salinan
    # cadangan di atas menjaga isi apa pun yang ikut terbuang.
    CADDY_TMP="$(mktemp "$(dirname "$CADDYFILE")/.Caddyfile.routex.XXXXXX")"
    awk '
        /^# === Route-X terkelola installer MULAI ===/ { lewat = 1; next }
        /^# === Route-X terkelola installer SELESAI ===/ { lewat = 0; next }
        lewat == 1 { next }
        /^# Route-X Gateway — host publik:/ { lewat = 2; next }
        lewat == 2 { next }
        { print }
    ' "$CADDYFILE" > "$CADDY_TMP"
    if grep -q '[^[:space:]]' "$CADDY_TMP"; then
        chmod 644 "$CADDY_TMP"
        mv -f "$CADDY_TMP" "$CADDYFILE"
        tambah_blok_caddy
    else
        # Tidak ada isi manual tersisa: berkas ini murni milik
        # Route-X, tulis bentuk penuh (termasuk blok http).
        rm -f "$CADDY_TMP"
        tulis_caddy_penuh
    fi
else
    # Caddyfile operator lain yang belum memproksi Route-X: tambahkan blok ini.
    tambah_blok_caddy
fi
systemctl enable caddy
# OP02: hasil restart dicatat terpisah, TIDAK ditelan `|| true`.
# Instalasi diteruskan agar gateway tetap terpasang dan ringkasan
# akhir lengkap, tetapi vonis akhir (probe edge + kode keluar 3)
# memperhitungkan kegagalan ini: Caddy lama yang masih berjalan
# tidak membuktikan konfigurasi baru sudah live.
CADDY_RESTART_OK=0
if systemctl restart caddy; then
    CADDY_RESTART_OK=1
else
    echo "   ⚠️ Restart Caddy GAGAL — dicatat; edge HTTPS akan dinyatakan belum terverifikasi pada vonis akhir (kode keluar 3 kecuali ROUTEX_ALLOW_EDGE_UNVERIFIED=1)."
fi
# === CADDY (OP01+OP02) SELESAI ===

# 8. Memasang Biner Route-X Core dari rilis resmi.
# RELEASE_TAG didefinisikan di bagian atas berkas ini (satu-satunya
# tempat versi rilis disebut) karena tahap clone membutuhkannya.
echo ""
echo "🛠️ [5/6] Menyiapkan biner resmi Route-X Gateway ${RELEASE_TAG}..."
mkdir -p "$INSTALL_DIR"

# B-1898: hanya cadangan dari lari INI yang boleh di-rollback, dan
# handler-nya hidup di §8 agar deploy standalone ikut membawanya.
CADANGAN_LARI=0
# R-2 (PR #126): nama cadangan UNIK per lari + kunci serialisasi per
# direktori pasang — dua installer paralel tidak lagi saling menimpa/
# menghapus cadangan, dan tahap tukar+sehat+rollback terserialisasi.
CADANGAN_BINER="$INSTALL_DIR/.ai-gateway.bak.$$"
# S-2 (PR #126): probe /healthz §8 (standalone + rollback) wajib
# menunjuk port layanan yang sebenarnya. Pada installer penuh
# PORT sudah dinormalisasi+divalidasi segmen OP01 di atas, jadi
# blok ini hanya bekerja pada segmen §8 standalone (B-877) yang
# diekstrak tanpa segmen itu: PORT diekstrak aman dari routex.env
# bila pemanggil belum menyetelnya (pola scripts/ops/update-live.sh);
# PORT eksplisit pemanggil tetap menang. Penugasan TERAKHIR yang
# menang, sama seperti source di §9 (P2 Blacksmith PR #126).
if [ -z "${PORT:-}" ] && [ -r "${ROUTEX_ENV_FILE:-/etc/routex/routex.env}" ]; then
    PORT_DARI_ENV="$(grep -E '^PORT=' "${ROUTEX_ENV_FILE:-/etc/routex/routex.env}" | tail -n1 | cut -d'=' -f2 | tr -d ' "'"'"'' || true)"
    case "$PORT_DARI_ENV" in
        ''|*[!0-9]*) ;;
        *) PORT="$PORT_DARI_ENV" ;;
    esac
fi
if command -v flock >/dev/null 2>&1; then
    exec 9>"$INSTALL_DIR/.routex-install.lock"
    flock 9
fi
# P3 Blacksmith PR #126: tenggat KESELURUHAN probe /healthz.
# Tanpa ini 30 percobaan x (curl 5 dtk + tidur 2 dtk) bisa ±210
# detik, bukan ±60 detik yang dilaporkan. Helper ini membatasi
# totalnya (bawaan 60 detik, ROUTEX_HEALTHZ_DEADLINE_S untuk uji),
# memangkas --max-time/--connect-timeout/tidur ke sisa tenggat,
# dan mencatat waktu nyata di HEALTHZ_ELAPSED untuk pesan jujur.
HEALTHZ_ELAPSED=0
probe_healthz() {
    _mulai=$SECONDS
    _tenggat="${ROUTEX_HEALTHZ_DEADLINE_S:-60}"
    case "$_tenggat" in ''|*[!0-9]*|0) _tenggat=60 ;; esac
    for _try in $(seq 1 "${ROUTEX_HEALTHZ_TRIES:-30}"); do
        _sisa=$((_tenggat - (SECONDS - _mulai)))
        [ "$_sisa" -gt 0 ] || break
        _maks=5; [ "$_sisa" -lt 5 ] && _maks="$_sisa"
        _sambung=2; [ "$_sisa" -lt 2 ] && _sambung="$_sisa"
        # S-1: batas waktu eksplisit — gateway yang menerima TCP
        # tetapi tidak menjawab tidak boleh menggantung probe,
        # membatalkan rollback, dan menahan flock selamanya.
        if curl -fsS --connect-timeout "$_sambung" --max-time "$_maks" "http://127.0.0.1:${PORT:-8080}/healthz" >/dev/null 2>&1; then
            HEALTHZ_ELAPSED=$((SECONDS - _mulai))
            return 0
        fi
        _sisa=$((_tenggat - (SECONDS - _mulai)))
        [ "$_sisa" -gt 0 ] || break
        _tidur=2; [ "$_sisa" -lt 2 ] && _tidur="$_sisa"
        sleep "$_tidur"
    done
    HEALTHZ_ELAPSED=$((SECONDS - _mulai))
    return 1
}
rollback_biner_lama() {
    if [ "${CADANGAN_LARI:-0}" = "1" ] && [ -f "$CADANGAN_BINER" ]; then
        echo "   Mengembalikan biner sebelumnya dari cadangan lari ini..." >&2
        mv -f "$CADANGAN_BINER" "$INSTALL_DIR/ai-gateway"
        CADANGAN_LARI=0
        RESTART_ROLLBACK=0
        if systemctl cat routex >/dev/null 2>&1; then
            if systemctl restart routex; then
                RESTART_ROLLBACK=1
            fi
        fi
        if [ "$RESTART_ROLLBACK" = "1" ] && probe_healthz; then
            echo "   Rollback berhasil: biner sebelumnya sehat kembali." >&2
        fi
    fi
}

INSTALLED_FROM_RELEASE=0
if [ -f "$SRC_DIR/bin/ai-gateway" ]; then
    echo "   Ditemukan biner lokal $SRC_DIR/bin/ai-gateway. Memasang secara atomik ke $INSTALL_DIR..."
    # B-891: penukaran atomik pola cabang rilis (B-778). Versi
    # lama menimpa tujuan DI TEMPAT (install -m 755) — pada
    # mesin live itu berisiko ETXTBSY dan biner setengah
    # tertukar. Kini biner disalin ke direktori staging DI
    # DALAM $INSTALL_DIR (filesystem yang sama dengan tujuan),
    # izin ditetapkan di staging, dan pertukaran ke nama akhir
    # adalah rename(2) lewat mv -f — atomik. Pada jalur gagal
    # sebelum mv itu, biner lama utuh dan staging dibersihkan.
    # Pemeriksaan downgrade B-779 SENGAJA tidak ditambahkan di
    # cabang ini: biner lokal adalah biner yang sengaja
    # dibangun operator dari checkout-nya sendiri.
    STAGE_DIR="$(mktemp -d "$INSTALL_DIR/.routex-staging.XXXXXX")"
    if ! cp "$SRC_DIR/bin/ai-gateway" "$STAGE_DIR/ai-gateway"; then
        echo "❌ Penyalinan biner lokal ke direktori staging gagal — instalasi dibatalkan; biner yang terpasang tidak disentuh." >&2
        rm -rf "$STAGE_DIR"
        exit 1
    fi
    if ! chmod 755 "$STAGE_DIR/ai-gateway"; then
        echo "❌ Penetapan izin biner lokal di direktori staging gagal — instalasi dibatalkan; biner yang terpasang tidak disentuh." >&2
        rm -rf "$STAGE_DIR"
        exit 1
    fi
    # B-1898: cadangkan biner lama SEBELUM pertukaran, atomik lewat
    # staging per-lari + nama unik per lari, INLINE di §8 —
    # segmen §8 diekstrak verbatim untuk deploy standalone (B-877),
    # helper di luar §8 tidak ikut terbawa.
    if [ -f "$INSTALL_DIR/ai-gateway" ]; then
        CADANGAN_BINER="${CADANGAN_BINER:-$INSTALL_DIR/.ai-gateway.bak.$$}"
        cp -pf "$INSTALL_DIR/ai-gateway" "$STAGE_DIR/ai-gateway.bak"
        mv -f "$STAGE_DIR/ai-gateway.bak" "$CADANGAN_BINER"
        CADANGAN_LARI=1
        echo "   Biner lama dicadangkan ke $CADANGAN_BINER (rollback bila gagal)."
    fi
    mv -f "$STAGE_DIR/ai-gateway" "$INSTALL_DIR/ai-gateway"
    rmdir "$STAGE_DIR"
    INSTALLED_FROM_RELEASE=1
else
    # Arsitektur dipilih dari uname -m (audit3 V-DP-01): versi lama selalu
    # mengambil tarball amd64 — di mesin ARM64 unduhan "berhasil" tetapi
    # binernya tidak bisa dieksekusi sama sekali. Arsitektur tak dikenal
    # tidak ditebak: lewati unduhan dan pakai fallback kompilasi sumber.
    ARCH="$(uname -m)"
    TARBALL_NAME=""
    case "$ARCH" in
        x86_64|amd64) TARBALL_NAME="routex-${RELEASE_TAG}-linux-amd64.tar.gz" ;;
        aarch64|arm64) TARBALL_NAME="routex-${RELEASE_TAG}-linux-arm64.tar.gz" ;;
        *) echo "   ⚠️ Arsitektur '${ARCH}' tidak dikenal; melewati unduhan biner rilis." ;;
    esac

    if [ -n "$TARBALL_NAME" ]; then
        # Basis unduhan rilis adalah GitHub Releases (rumah resmi
        # proyek sejak 11 Des 2026). RELEASE_BASE_URL bisa ditimpa
        # env (cermin rilis). Format path mengikuti URL aset rilis
        # GitHub: /releases/download/<tag>/<aset>.
        RELEASE_BASE_URL="${RELEASE_BASE_URL:-https://github.com/RouteX-ID/Route-X/releases/download/${RELEASE_TAG}}"
        DOWNLOAD_URL="${RELEASE_BASE_URL}/${TARBALL_NAME}"
        echo "   Mengunduh biner rilis statis resmi dari GitHub: ${DOWNLOAD_URL}..."
        # B-786 (Fase 42): direktori unduh PER-LARI. Versi lama
        # mengunduh ke /tmp dengan nama tarball yang tetap —
        # dipakai BERSAMA semua proses pemasangan di mesin yang
        # sama: dua pemasangan bersamaan saling menimpa berkas
        # itu (kegagalan checksum/integritas PALSU atas rilis
        # yang sah) dan satu lari terbukti memasang tarball
        # milik lari tetangganya di bawah klaim suksesnya
        # sendiri. Kini unduhan masuk direktori mktemp unik
        # per lari — pola yang sama dengan direktori staging
        # B-778 — dan direktori itu dibersihkan pada SEMUA
        # jalur keluar segmen ini.
        UNDUH_DIR="$(mktemp -d "/tmp/routex-unduh.XXXXXX")"
        UNDUH_TARBALL="${UNDUH_DIR}/${TARBALL_NAME}"
        UNDUH_SHA="${UNDUH_DIR}/${TARBALL_NAME}.sha256"
        # Tarball disimpan dengan NAMA ASLINYA di dalam direktori
        # per-lari itu: berkas .sha256 di sisi rilis merekam nama
        # itu, dan sha256sum -c mencocokkan berdasarkannya.
        if curl -fsSL "$DOWNLOAD_URL" -o "$UNDUH_TARBALL" 2>/dev/null; then
            # Verifikasi checksum dari berkas .sha256 DI SISI RILIS yang
            # sama (audit3 V-DP-02) — bukan dari tarball yang kebetulan ada
            # di repo lokal. Checksum tersedia tetapi TIDAK COCOK = batalkan
            # instalasi. Berkas .sha256 TIDAK TERSEDIA juga membatalkan
            # instalasi sebagai bawaan (B-798): tanpa checksum sisi rilis,
            # integritas tarball tidak dapat dibuktikan sama sekali.
            # Pemasangan tanpa verifikasi hanya berjalan bila operator
            # memberi penanda eksplisit ROUTEX_ALLOW_UNVERIFIED=1, dan
            # penerusan itu pun tercetak terang menyebut penandanya.
            if curl -fsSL "${DOWNLOAD_URL}.sha256" -o "$UNDUH_SHA" 2>/dev/null; then
                if ! (cd "$UNDUH_DIR" && sha256sum -c "${TARBALL_NAME}.sha256" >/dev/null 2>&1); then
                    echo "❌ Checksum tarball rilis TIDAK COCOK — unduhan dibuang, instalasi dibatalkan." >&2
                    rm -rf "$UNDUH_DIR"
                    exit 1
                fi
                echo "   Checksum SHA-256 tarball terverifikasi dari sisi rilis."
            elif [ "${ROUTEX_ALLOW_UNVERIFIED:-0}" = "1" ]; then
                echo "   ⚠️ PEMASANGAN TANPA VERIFIKASI EKSPILIT: rilis ${RELEASE_TAG} tidak menerbitkan berkas .sha256;"
                echo "      integritas tarball TIDAK terverifikasi, tetapi pemasangan dilanjutkan"
                echo "      karena penanda ROUTEX_ALLOW_UNVERIFIED=1 diberikan operator. Melanjutkan."
            else
                echo "❌ Berkas .sha256 rilis ${RELEASE_TAG} TIDAK TERSEDIA — unduhan dibuang, instalasi dibatalkan; biner yang terpasang tidak disentuh." >&2
                echo "   Tanpa checksum sisi rilis, integritas tarball tidak dapat diverifikasi. Bila ketiadaan" >&2
                echo "   berkas ini memang disengaja dan jalur unduhan dipercaya, jalankan ulang dengan" >&2
                echo "   ROUTEX_ALLOW_UNVERIFIED=1 untuk memberi penanda eksplisit." >&2
                rm -rf "$UNDUH_DIR"
                exit 1
            fi
            rm -f "$UNDUH_SHA"
            # B-778 (Fase 41): pemasangan biner ATOMIK. Versi lama
            # mengekstrak tarball LANGSUNG ke $INSTALL_DIR — pada
            # cabang tanpa verifikasi checksum (kini hanya
            # reachable lewat penanda ROUTEX_ALLOW_UNVERIFIED=1,
            # B-798), unduhan terpotong menulis fragmen korup
            # DI ATAS biner lama yang berfungsi
            # lalu tar mati oleh set -e: instalasi lama hancur,
            # instalasi baru tidak ada. Kini: uji integritas arsip
            # selalu berjalan (tar -tzf membaca seluruh aliran —
            # tarball terpotong/korup gugur di sini), ekstrak ke
            # direktori staging DI DALAM $INSTALL_DIR (filesystem
            # yang sama), dan pertukaran ke nama akhir adalah
            # rename(2) lewat mv — atomik. Pada SEMUA jalur gagal
            # sebelum mv itu, biner lama utuh byte-persis.
            if ! tar -tzf "$UNDUH_TARBALL" >/dev/null 2>&1; then
                echo "❌ Tarball rilis TIDAK UTUH atau rusak (uji integritas arsip gagal) — unduhan dibuang, instalasi dibatalkan; biner yang terpasang tidak disentuh." >&2
                rm -rf "$UNDUH_DIR"
                exit 1
            fi
            STAGE_DIR="$(mktemp -d "$INSTALL_DIR/.routex-staging.XXXXXX")"
            if ! tar -xzf "$UNDUH_TARBALL" -C "$STAGE_DIR" ai-gateway; then
                echo "❌ Ekstraksi tarball rilis gagal — instalasi dibatalkan; biner yang terpasang tidak disentuh." >&2
                rm -rf "$STAGE_DIR"
                rm -rf "$UNDUH_DIR"
                exit 1
            fi
            chmod 755 "$STAGE_DIR/ai-gateway"
            # B-779 separuh (a) (Fase 41): installer MENOLAK downgrade
            # senyap. Versi biner staged dibandingkan dengan versi
            # biner yang sedang terpasang (keduanya dibaca dari
            # keluaran -version masing-masing); target yang LEBIH LAMA
            # menghentikan pemasangan dengan pesan jelas — penurunan
            # versi hanya berjalan bila operator memberi penanda
            # eksplisit ROUTEX_ALLOW_DOWNGRADE=1, dan penerusan itu
            # pun tercetak terang. Versi yang tidak terbaca sebagai
            # semver (mis. cap dev-<sha> hasil kompilasi fallback)
            # tidak dapat diurutkan terhadap tag rilis dan gerbang
            # ini lewati dengan catatan tercetak — bukan senyap.
            if [ -x "$INSTALL_DIR/ai-gateway" ]; then
                VER_TERPASANG="$("$INSTALL_DIR/ai-gateway" -version 2>/dev/null | grep -oE 'v[0-9]+\.[0-9]+\.[0-9]+' | head -n 1 || true)"
                VER_BARU="$("$STAGE_DIR/ai-gateway" -version 2>/dev/null | grep -oE 'v[0-9]+\.[0-9]+\.[0-9]+' | head -n 1 || true)"
                if [ -n "$VER_TERPASANG" ] && [ -n "$VER_BARU" ] && [ "$VER_BARU" != "$VER_TERPASANG" ] && \
                   [ "$(printf '%s\n%s\n' "$VER_TERPASANG" "$VER_BARU" | sort -V | head -n 1)" = "$VER_BARU" ]; then
                    if [ "${ROUTEX_ALLOW_DOWNGRADE:-0}" = "1" ]; then
                        echo "   ⚠️ DOWNGRADE EKSPILIT: biner terpasang ${VER_TERPASANG} diturunkan ke ${VER_BARU}"
                        echo "      karena penanda ROUTEX_ALLOW_DOWNGRADE=1 diberikan operator. Melanjutkan."
                    else
                        echo "❌ DOWNGRADE DITOLAK: biner yang terpasang adalah ${VER_TERPASANG}, lebih baru dari" >&2
                        echo "   target rilis ${VER_BARU} (${RELEASE_TAG}). Installer tidak menurunkan versi secara" >&2
                        echo "   senyap. Bila penurunan ini memang disengaja, jalankan ulang dengan" >&2
                        echo "   ROUTEX_ALLOW_DOWNGRADE=1 untuk memberi penanda eksplisit." >&2
                        rm -rf "$STAGE_DIR"
                        rm -rf "$UNDUH_DIR"
                        exit 1
                    fi
                elif [ -z "$VER_TERPASANG" ] || [ -z "$VER_BARU" ]; then
                    echo "   Catatan: versi biner terpasang/staged tidak terbaca sebagai semver — pemeriksaan downgrade dilewati."
                fi
            fi
            # B-1898: cadangkan biner lama SEBELUM pertukaran, atomik lewat
            # staging per-lari + nama unik per lari, INLINE di §8 —
            # segmen §8 diekstrak verbatim untuk deploy standalone (B-877).
            if [ -f "$INSTALL_DIR/ai-gateway" ]; then
                CADANGAN_BINER="${CADANGAN_BINER:-$INSTALL_DIR/.ai-gateway.bak.$$}"
                cp -pf "$INSTALL_DIR/ai-gateway" "$STAGE_DIR/ai-gateway.bak"
                mv -f "$STAGE_DIR/ai-gateway.bak" "$CADANGAN_BINER"
                CADANGAN_LARI=1
                echo "   Biner lama dicadangkan ke $CADANGAN_BINER (rollback bila gagal)."
            fi
            mv -f "$STAGE_DIR/ai-gateway" "$INSTALL_DIR/ai-gateway"
            rmdir "$STAGE_DIR"
            rm -rf "$UNDUH_DIR"
            echo "   Biner Route-X ${RELEASE_TAG} (${ARCH}) berhasil dipasang (bebas kompilasi)!"
            INSTALLED_FROM_RELEASE=1
        else
            rm -rf "$UNDUH_DIR"
            echo "   Peringatan: Gagal mengunduh biner rilis dari GitHub. Bila rilis ${RELEASE_TAG}"
            echo "   memang belum diterbitkan di GitHub (rumah proyek kini), keadaan itu wajar;"
            echo "   beralih ke fallback kompilasi dari sumber..."
        fi
    fi
fi

# Fallback kompilasi dari source code bila pengunduhan biner tidak tersedia
if [ "$INSTALLED_FROM_RELEASE" -eq 0 ]; then
    echo "   Memeriksa toolchain kompilasi Node.js & Golang..."
    if ! command -v node &>/dev/null; then
        # B-721 (Fase 36): TANPA curl|bash — versi lama mengeksekusi
        # skrip setup NodeSource sebagai root tanpa verifikasi apa
        # pun. Jalur terverifikasi: kunci GPG NodeSource dipasang
        # sebagai keyring, repo apt dirujuk dengan signed-by, dan
        # integritas paket Node.js dijaga verifikasi tanda tangan
        # apt itu sendiri.
        apt-get install -y ca-certificates curl gnupg
        mkdir -p /usr/share/keyrings
        curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/nodesource.gpg
        echo "deb [signed-by=/usr/share/keyrings/nodesource.gpg] https://deb.nodesource.com/node_24.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
        apt-get update -y
        apt-get install -y nodejs
    fi

    if ! command -v go &>/dev/null; then
        # Versi ini wajib mengikuti go.mod (saat ini 1.27.5); toolchain lebih lama
        # menolak membangun modul.
        GO_VERSION="1.27.5"
        ARCH="$(uname -m)"
        case "$ARCH" in
            x86_64) GO_ARCH="amd64" ;;
            aarch64|arm64) GO_ARCH="arm64" ;;
            *) echo "❌ Arsitektur '${ARCH}' tidak didukung untuk fallback kompilasi." >&2; exit 1 ;;
        esac
        # B-721 (Fase 36): sha256 tarball Go diverifikasi dari berkas
        # .sha256 resmi dl.google.com SEBELUM ekstrak — pola yang
        # sama dengan tarball rilis di atas. Checksum tidak tersedia
        # atau tidak cocok = batal, bukan lanjut tanpa verifikasi.
        # B-790 (Fase 43): unduhan masuk DIREKTORI PER-LARI
        # (pola B-786 segmen rilis) — jalur tetap di /tmp atas
        # nama tarball yang sama dipakai bersama semua proses:
        # lari bersamaan saling menimpa berkas di antara unduh,
        # verifikasi, dan ekstrak (kegagalan checksum palsu dan
        # TOCTOU terbukti PB#30: satu lari keluar 0 mengklaim
        # checksum terverifikasi sambil mengekstrak isi lari
        # lain). Di direktori mktemp privat per lari, verifikasi
        # dan ekstrak membaca berkas yang sama yang tidak bisa
        # dijangkau lari lain — celah tertutup oleh konstruksi.
        GO_TARBALL="go${GO_VERSION}.linux-${GO_ARCH}.tar.gz"
        GO_UNDUH_DIR="$(mktemp -d "/tmp/routex-go-unduh.XXXXXX")"
        GO_STAGING_DIR="$(mktemp -d "/usr/local/.routex-go-staging.XXXXXX")"
        # B-795 (Fase 44): kedua direktori privat per-lari
        # dibersihkan pada SEMUA jalur keluar lewat trap
        # EXIT — pola lama hanya mencapai rm -rf pada
        # jalur lurus, sehingga gagal unduh di tengah
        # (set -e), gagal verifikasi, dan gagal ekstrak
        # meninggalkan direktori privat (terbukti PB#31
        # W5-S1). Trap dilepas lagi sesudah pembersihan
        # jalur sukses di bawah. (Proses yang mati oleh
        # sinyal tak-tertangkap seperti SIGKILL tetap
        # meninggalkan direktorinya — tak ada skrip yang
        # dapat membersihkan sesudah SIGKILL; nama unik
        # per lari membuatnya tak dibaca lari mana pun.)
        trap 'rm -rf "$GO_UNDUH_DIR" "$GO_STAGING_DIR"' EXIT
        if ! wget -q "https://dl.google.com/go/${GO_TARBALL}" -O "${GO_UNDUH_DIR}/${GO_TARBALL}"; then
            echo "❌ Tahap unduh tarball Go GAGAL — instalasi dibatalkan; toolchain lama tidak diubah." >&2
            exit 1
        fi
        if ! wget -q "https://dl.google.com/go/${GO_TARBALL}.sha256" -O "${GO_UNDUH_DIR}/${GO_TARBALL}.sha256"; then
            echo "❌ Tahap unduh berkas .sha256 tarball Go GAGAL — instalasi dibatalkan; toolchain lama tidak diubah." >&2
            exit 1
        fi
        GO_SHA_TERBIT="$(awk '{print $1}' "${GO_UNDUH_DIR}/${GO_TARBALL}.sha256" 2>/dev/null || true)"
        GO_SHA_AKTUAL="$(sha256sum "${GO_UNDUH_DIR}/${GO_TARBALL}" | awk '{print $1}')"
        if [ -z "$GO_SHA_TERBIT" ] || [ "$GO_SHA_TERBIT" != "$GO_SHA_AKTUAL" ]; then
            echo "❌ Checksum tarball Go TIDAK COCOK atau berkas .sha256 resmi tidak tersedia — instalasi dibatalkan." >&2
            exit 1
        fi
        echo "   Checksum SHA-256 tarball Go terverifikasi dari dl.google.com."
        # B-795 (Fase 44): ekstrak ke direktori STAGING
        # per-lari di filesystem yang sama dengan tujuan
        # (pola atomik B-778); /usr/local/go lama hanya
        # diganti — lewat rename satu filesystem — sesudah
        # ekstrak pengganti terbukti utuh (biner go ada
        # dan dapat dieksekusi). Pola lama "rm -rf
        # /usr/local/go && tar -C /usr/local" menghapus
        # toolchain lama SEBELUM ekstrak: ekstrak yang
        # gagal meninggalkan mesin tanpa toolchain lama
        # sama sekali (PB#31 W5-S1).
        if ! tar -C "${GO_STAGING_DIR}" -xzf "${GO_UNDUH_DIR}/${GO_TARBALL}"; then
            echo "❌ Tahap ekstrak tarball Go GAGAL — instalasi dibatalkan; toolchain lama tidak diubah." >&2
            exit 1
        fi
        if [ ! -x "${GO_STAGING_DIR}/go/bin/go" ]; then
            echo "❌ Hasil ekstrak tarball Go TIDAK UTUH (go/bin/go tidak ditemukan) — instalasi dibatalkan; toolchain lama tidak diubah." >&2
            exit 1
        fi
        rm -rf /usr/local/go
        mv "${GO_STAGING_DIR}/go" /usr/local/go
        rm -rf "$GO_UNDUH_DIR" "$GO_STAGING_DIR"
        trap - EXIT
        export PATH="/usr/local/go/bin:$PATH"
    fi

    echo "   Membangun Web Frontend (npm run build)..."
    cd "$SRC_DIR/web"
    npm install --no-audit --no-fund
    npm run build
    cd "$SRC_DIR"

    echo "   Membangun Biner Core Route-X (go build)..."
    # Cap versi build sumber adalah dev-<sha pendek>: mencap ${RELEASE_TAG}
    # pada biner hasil kompilasi lokal adalah klaim palsu (audit3 V-DP-03).
    # safe.directory per-panggilan juga di sini (B-084): $SRC_DIR dapat berupa
    # src instalasi ulang di atas atau checkout milik pengguna lain sementara
    # installer berjalan sebagai root — tanpa ini cap versi jatuh diam-diam
    # ke "dev-unknown".
    CAP_VERSI="dev-$(git -c safe.directory="$SRC_DIR" -C "$SRC_DIR" rev-parse --short HEAD 2>/dev/null || echo unknown)"
    CAP_KOMIT="$(git -c safe.directory="$SRC_DIR" -C "$SRC_DIR" rev-parse --short HEAD 2>/dev/null || echo unknown)"
    CAP_WAKTU="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w -X main.version=${CAP_VERSI} -X main.commit=${CAP_KOMIT} -X main.builtAt=${CAP_WAKTU}" -o ai-gateway ./cmd/ai-gateway
    # B-971: penukaran atomik pola cabang rilis (B-778) dan
    # cabang biner lokal (B-891). Versi lama menimpa tujuan
    # DI TEMPAT (install -m 755) — pada mesin live itu
    # berisiko ETXTBSY dan biner setengah tertukar bila
    # penimpaan gagal di tengah. Kini biner hasil kompilasi
    # disalin ke direktori staging DI DALAM $INSTALL_DIR
    # (filesystem yang sama dengan tujuan), izin ditetapkan
    # di staging, dan pertukaran ke nama akhir adalah
    # rename(2) lewat mv -f — atomik. Pada jalur gagal
    # sebelum mv itu, biner lama utuh dan staging
    # dibersihkan.
    STAGE_DIR="$(mktemp -d "$INSTALL_DIR/.routex-staging.XXXXXX")"
    if ! cp "ai-gateway" "$STAGE_DIR/ai-gateway"; then
        echo "❌ Penyalinan biner hasil kompilasi ke direktori staging gagal — instalasi dibatalkan; biner yang terpasang tidak disentuh." >&2
        rm -rf "$STAGE_DIR"
        exit 1
    fi
    if ! chmod 755 "$STAGE_DIR/ai-gateway"; then
        echo "❌ Penetapan izin biner hasil kompilasi di direktori staging gagal — instalasi dibatalkan; biner yang terpasang tidak disentuh." >&2
        rm -rf "$STAGE_DIR"
        exit 1
    fi
    # B-1898: cadangkan biner lama SEBELUM pertukaran, atomik lewat
    # staging per-lari + nama unik per lari, INLINE di §8 —
    # segmen §8 diekstrak verbatim untuk deploy standalone (B-877),
    # helper di luar §8 tidak ikut terbawa.
    if [ -f "$INSTALL_DIR/ai-gateway" ]; then
        CADANGAN_BINER="${CADANGAN_BINER:-$INSTALL_DIR/.ai-gateway.bak.$$}"
        cp -pf "$INSTALL_DIR/ai-gateway" "$STAGE_DIR/ai-gateway.bak"
        mv -f "$STAGE_DIR/ai-gateway.bak" "$CADANGAN_BINER"
        CADANGAN_LARI=1
        echo "   Biner lama dicadangkan ke $CADANGAN_BINER (rollback bila gagal)."
    fi
    mv -f "$STAGE_DIR/ai-gateway" "$INSTALL_DIR/ai-gateway"
    rmdir "$STAGE_DIR"
fi

# B-877: segmen pasang ini WAJIB diakhiri restart layanan bila unit
# routex.service SUDAH ada. Prosedur deploy memakai segmen §8 ini
# SENDIRIAN (diekstrak verbatim dari berkas ini) untuk menukar biner
# pada mesin yang sudah terpasang: tanpa restart di sini, biner baru
# terpasang di cakram tetapi proses lama terus mengeksekusi inode
# biner lama — deploy berkeadaan "terpasang tetapi tidak live"
# TANPA sinyal gagal apa pun (terbukti pada deploy preview
# 12 Nov 2026; hanya tertangkap karena aset tersaji diperiksa).
# Keberadaan unit dibaca lewat `systemctl cat` (membaca berkas unit
# dari cakram):
# - Instalasi BARU: unit belum ada di tahap ini (dipasang pada §9),
#   jadi restart dilewati tanpa gagal dan alur §9 tidak berubah.
# - Pemasangan ulang / upgrade: unit ada → di-restart di sini.
#   Restart ini mendahului migrasi eksplisit §9 dan itu aman:
#   gateway menjalankan migrasi otomatis saat boot
#   (cmd/ai-gateway memanggil database.Migrate pada jalur run
#   normal), dan §9 tetap menjalankan -migrate + restart
#   terakhirnya beserta gerbang /healthz-nya sendiri — klaim
#   sukses installer penuh tidak berubah.
# Kegagalan restart TIDAK ditelan: set -e menghentikan skrip.
# Deploy yang tidak live harus berbunyi, bukan senyap.
if systemctl cat routex >/dev/null 2>&1; then
    echo "   Unit routex.service sudah ada — me-restart layanan agar biner baru live..."
    if ! systemctl restart routex; then
        echo "❌ Restart routex gagal sesudah penukaran biner." >&2
        rollback_biner_lama
        exit 1
    fi
    echo "   routex.service di-restart: yang tersaji kini biner yang baru terpasang."
    # P1 Blacksmith vs risiko Neon (PR #126): probe /healthz + rollback
    # di §8 HANYA pada mode standalone eksplisit — pada upgrade penuh §9
    # belum memigrasi routex.env/unit, probe paksa di sini bisa
    # me-rollback upgrade sah sebelum §9 berjalan. Pemanggil standalone
    # WAJIB menyetel ROUTEX_SEGMENT_STANDALONE=1 (runbook-deploy §3).
    if [ "${ROUTEX_SEGMENT_STANDALONE:-0}" = "1" ]; then
        SEHAT8=0
        if probe_healthz; then
            SEHAT8=1
        fi
        if [ "$SEHAT8" -ne 1 ]; then
            echo "❌ Biner baru tidak menjawab /healthz (standalone §8) sesudah ${HEALTHZ_ELAPSED} detik — rollback." >&2
            rollback_biner_lama
            exit 1
        fi
        if [ "${CADANGAN_LARI:-0}" = "1" ]; then
            rm -f "$CADANGAN_BINER"
            CADANGAN_LARI=0
        fi
        echo "   Biner baru sehat (/healthz menjawab, standalone §8)."
    fi
else
    echo "   Unit routex.service belum ada (instalasi baru) — restart dilewati; service dipasang dan dijalankan pada tahap konfigurasi."
fi

# 9. Konfigurasi Lingkungan, Systemd Service & Migrasi Database
echo ""
echo "⚙️ [6/6] Menyiapkan konfigurasi, service systemd & migrasi..."
mkdir -p /etc/routex
if [ ! -f /etc/routex/routex.env ]; then
    # Kunci wajib base64 (config mendedekode nilai dan AES-256-GCM
    # mensyaratkan tepat 32 byte); hex 64 karakter didekode menjadi 48 byte
    # dan gateway menolak boot. Format identik scripts/ops/generate-secrets.sh.
    SESSION_SECRET="$(openssl rand -base64 48 | tr -d '\n')"
    ENCRYPTION_KEY="$(openssl rand -base64 32 | tr -d '\n')"
    API_KEY_PEPPER="$(openssl rand -base64 32 | tr -d '\n')"
    METRICS_TOKEN="$(openssl rand -hex 32 | tr -d '\n')"
    ADMIN_PASS="$(openssl rand -base64 18 | tr -d '\n')"

    cat << EOF > /etc/routex/routex.env
APP_ENV=production
PORT=${PORT}
PUBLIC_URL=https://${ROUTEX_HOST}
DATABASE_URL=postgres://${DB_USER}:${DB_PASS}@127.0.0.1:5432/${DB_NAME}?sslmode=prefer
REDIS_URL=redis://127.0.0.1:6379/0
SESSION_SECRET="${SESSION_SECRET}"
ENCRYPTION_KEY="${ENCRYPTION_KEY}"
API_KEY_PEPPER="${API_KEY_PEPPER}"
METRICS_TOKEN="${METRICS_TOKEN}"
RATE_LIMIT_FAIL_CLOSED=false
UPSTREAM_ALLOW_HTTP=false
UPSTREAM_ALLOWED_PRIVATE_ADDRS=127.0.0.1,::1,127.0.0.0/8
TRUSTED_PROXIES=127.0.0.1,::1
ANTIGRAVITY_CLIENT_SECRET=
INITIAL_ADMIN_EMAIL=admin@routex.local
INITIAL_ADMIN_PASSWORD="${ADMIN_PASS}"
EOF
    chmod 600 /etc/routex/routex.env
    echo "   Berkas /etc/routex/routex.env berhasil dibuat."
else
    # Migrasi instalasi lama: koreksi nilai yang membuat validasi produksi
    # menolak boot atau mengendurkan postur keamanan.
    if grep -Eq '^PUBLIC_URL=http://' /etc/routex/routex.env; then
        sed -i -E "s|^PUBLIC_URL=.*|PUBLIC_URL=https://${ROUTEX_HOST}|" /etc/routex/routex.env
        echo "   PUBLIC_URL diperbarui ke https (produksi mewajibkan https)."
    fi
    if grep -q "sslmode=disable" /etc/routex/routex.env; then
        sed -i 's|sslmode=disable|sslmode=prefer|g' /etc/routex/routex.env
        echo "   DATABASE_URL: sslmode=disable -> sslmode=prefer."
    fi
    if grep -Eq '^UPSTREAM_ALLOW_HTTP=true' /etc/routex/routex.env; then
        sed -i -E 's|^UPSTREAM_ALLOW_HTTP=true|UPSTREAM_ALLOW_HTTP=false|' /etc/routex/routex.env
        echo "   UPSTREAM_ALLOW_HTTP dinonaktifkan (bawaan aman produksi)."
    fi
    grep -q "UPSTREAM_ALLOWED_PRIVATE_ADDRS" /etc/routex/routex.env || \
        echo "UPSTREAM_ALLOWED_PRIVATE_ADDRS=127.0.0.1,::1,127.0.0.0/8" >> /etc/routex/routex.env
    # TRUSTED_PROXIES tidak pernah disetel installer native versi lama
    # (audit3 V-DP-20): Caddy di host yang sama adalah proxy satu-satunya,
    # jadi loopback adalah nilai yang tepat dan sempit.
    grep -q "^TRUSTED_PROXIES=" /etc/routex/routex.env || \
        echo "TRUSTED_PROXIES=127.0.0.1,::1" >> /etc/routex/routex.env
    grep -q "^ANTIGRAVITY_CLIENT_SECRET=" /etc/routex/routex.env || \
        echo "ANTIGRAVITY_CLIENT_SECRET=" >> /etc/routex/routex.env
    # PUBLIC_URL https dengan host LAMA (audit3 V-DP-05): hanya diperbarui
    # bila operator menjalankan installer ini dengan DOMAIN/PUBLIC_URL_HOST
    # eksplisit — tanpa itu perbedaan host bisa jadi domain sah pilihan
    # operator dan hanya diperingatkan, tidak ditimpa.
    if grep -Eq '^PUBLIC_URL=https://' /etc/routex/routex.env && \
       ! grep -q "^PUBLIC_URL=https://${ROUTEX_HOST}" /etc/routex/routex.env; then
        if [ -n "${DOMAIN:-${PUBLIC_URL_HOST:-}}" ]; then
            sed -i -E "s|^PUBLIC_URL=.*|PUBLIC_URL=https://${ROUTEX_HOST}|" /etc/routex/routex.env
            echo "   PUBLIC_URL diperbarui ke host yang diminta: https://${ROUTEX_HOST}."
        else
            echo "   ⚠️ PUBLIC_URL di routex.env menunjuk host selain ${ROUTEX_HOST}; dibiarkan apa adanya."
            echo "      Bila host itu sudah usang, jalankan ulang dengan DOMAIN=<host-baru> untuk memperbaruinya."
        fi
    fi
fi

# === SINKRON PORT (OP01) MULAI ===
# routex.env adalah yang dibaca systemd (EnvironmentFile), jadi
# PORT di sana wajib sama dengan nilai tunggal OP01 yang sudah
# dipakai upstream Caddy dan probe: PORT eksplisit pemanggil yang
# berbeda dari env lama berarti operator memindahkan port, dan
# env diperbarui mengikutinya — bukan dibiarkan berbeda senyap.
# ROUTEX_ENV_FILE hanya penimpa untuk uji segmen.
ENV_SINKRON_PORT="${ROUTEX_ENV_FILE:-/etc/routex/routex.env}"
if grep -q '^PORT=' "$ENV_SINKRON_PORT"; then
    if ! grep -qx "PORT=${PORT}" "$ENV_SINKRON_PORT"; then
        sed -i -E "s|^PORT=.*|PORT=${PORT}|" "$ENV_SINKRON_PORT"
        echo "   PORT di routex.env diselaraskan ke ${PORT} (sama dengan upstream Caddy)."
    fi
else
    echo "PORT=${PORT}" >> "$ENV_SINKRON_PORT"
    echo "   PORT=${PORT} ditambahkan ke routex.env (sama dengan upstream Caddy)."
fi
# === SINKRON PORT (OP01) SELESAI ===

# Pengguna sistem khusus untuk service (audit3 V-DP-22): unit systemd
# menjalankan gateway sebagai 'routex', bukan root.
if ! id routex &>/dev/null; then
    useradd --system --no-create-home --shell /usr/sbin/nologin routex
    echo "   Pengguna sistem 'routex' dibuat."
fi
# Direktori home pengguna layanan WAJIB ada dan dimiliki routex (B-095):
# gateway menyelesaikan $HOME dari entri passwd pengguna ini dan menulis
# konfigurasi CLI ke $HOME/.routex (internal/cliconfig) — useradd di atas
# memakai --no-create-home, jadi tanpa langkah ini /home/routex tidak
# pernah ada dan POST /api/admin/cli/configure gagal permanen dengan
# "mkdir /home/routex: permission denied" (proses layanan tidak bisa
# membuat direktori di /home yang dimiliki root). Langkah ini SENGAJA di
# luar blok pembuatan pengguna: ia berjalan pada SETIAP lari installer,
# sehingga menjalankan ulang installer (jalur upgrade) menyembuhkan
# instalasi lama yang terlanjur tidak punya home.
ROUTEX_HOME="$(getent passwd routex | cut -d: -f6)"
if [ -z "$ROUTEX_HOME" ] || [ "$ROUTEX_HOME" = "/" ]; then
    ROUTEX_HOME="/home/routex"
fi
mkdir -p "$ROUTEX_HOME"
chown routex:routex "$ROUTEX_HOME"
chmod 755 "$ROUTEX_HOME"
echo "   Direktori home pengguna layanan dipastikan ada: $ROUTEX_HOME (milik routex:routex)."
mkdir -p /var/lib/route-x
# Direktori cadangan server (B-1676): cadangan pra-reset Reset Data
# ditulis proses layanan ke /var/lib/route-x/backups (utama) atau
# /var/backups/routex (cadangan, lokasi yang sama dengan
# scripts/ops/backup-db.sh) — keduanya wajib ada dan dimiliki routex,
# kalau tidak fitur reset selalu batal di langkah cadangan.
mkdir -p /var/backups/routex
chown -R routex:routex "$INSTALL_DIR" /etc/routex /var/lib/route-x /var/backups/routex
chmod 600 /etc/routex/routex.env

# Pasang routex.service
if [ -f "$SRC_DIR/deploy/systemd/routex.service" ]; then
    cp "$SRC_DIR/deploy/systemd/routex.service" /etc/systemd/system/routex.service
fi

# Jalankan migrasi database
MIG_TERAKHIR="$(ls "$SRC_DIR/internal/database/migrations" 2>/dev/null | sort | tail -n 1 || true)"
echo "   Menjalankan migrasi skema database (idempoten; migrasi terakhir di sumber: ${MIG_TERAKHIR:-tidak diketahui})..."
set -a
# shellcheck disable=SC1091
source /etc/routex/routex.env
set +a
cd "$INSTALL_DIR"
if ! ./ai-gateway -migrate; then
    echo "❌ Migrasi database gagal." >&2
    rollback_biner_lama
    exit 1
fi

# Aktifkan dan jalankan routex.service
systemctl daemon-reload
systemctl enable routex
if ! systemctl restart routex; then
    echo "❌ Restart routex gagal." >&2
    rollback_biner_lama
    exit 1
fi

# Klaim BERHASIL hanya sesudah /healthz benar-benar menjawab (audit3
# V-DP-08): service yang crash-loop tidak boleh dilaporkan sebagai
# instalasi selesai.
echo "   Memeriksa kesehatan gateway (http://127.0.0.1:${PORT:-8080}/healthz)..."
SEHAT=0
if probe_healthz; then
    SEHAT=1
fi
if [ "$SEHAT" -ne 1 ]; then
    echo "❌ Gateway tidak menjawab /healthz sesudah ${HEALTHZ_ELAPSED} detik — instalasi TIDAK dinyatakan berhasil." >&2
    rollback_biner_lama
    echo "   Periksa: journalctl -u routex -n 100 --no-pager" >&2
    exit 1
fi
echo "   Gateway sehat (/healthz menjawab)."
# B-1898: biner baru terbukti sehat — cadangan lari ini tidak lagi
# diperlukan; hapus agar .bak basi tidak di-rollback lari berikutnya.
if [ "${CADANGAN_LARI:-0}" = "1" ]; then
    rm -f "$CADANGAN_BINER"
    CADANGAN_LARI=0
fi

# B-723 (Fase 36): klaim sukses wajib memverifikasi EDGE Caddy/HTTPS,
# bukan hanya gateway langsung — instalasi bisa sehat di
# 127.0.0.1:${PORT} sementara jalur publik (satu-satunya yang dipakai
# pengguna) mati. Probe melewati Caddy lokal dengan --resolve
# (nama belum tentu terarah ke mesin ini dari DNS publik; yang diuji
# rantai Caddy→gateway + TLS lokalnya). -k karena sertifikat bisa
# internal atau belum terbit untuk nama baru. Bila edge belum
# terverifikasi, klaim DITURUNKAN secara jujur di ringkasan akhir —
# bukan dilaporkan sebagai berhasil penuh.
# OP02: hasil restart Caddy (§7, CADDY_RESTART_OK) dan hasil probe
# dicatat TERPISAH, dan edge hanya terverifikasi bila keduanya
# sukses — restart gagal dengan probe sukses bisa berarti Caddy
# lama masih melayani konfigurasi lama. Vonis status keluarnya
# ada di akhir berkas: kode 3 pada mode wajib HTTPS (bawaan),
# atau 0 hanya lewat penanda toleran eksplisit
# ROUTEX_ALLOW_EDGE_UNVERIFIED=1 (mis. sertifikat memang ditunda).
EDGE_SEHAT=0
EDGE_PROBE_OK=0
CADDY_RESTART_OK="${CADDY_RESTART_OK:-0}"
if systemctl is-active --quiet caddy; then
    echo "   Memeriksa edge HTTPS lewat Caddy (https://${ROUTEX_HOST}/healthz via 127.0.0.1)..."
    for _try in $(seq 1 10); do
        if curl -fsSk --connect-timeout 2 --max-time 5 --resolve "${ROUTEX_HOST}:443:127.0.0.1" "https://${ROUTEX_HOST}/healthz" >/dev/null 2>&1; then
            EDGE_PROBE_OK=1
            break
        fi
        sleep 2
    done
fi
if [ "$CADDY_RESTART_OK" -eq 1 ] && [ "$EDGE_PROBE_OK" -eq 1 ]; then
    EDGE_SEHAT=1
    EDGE_STATUS="terverifikasi"
elif [ "$CADDY_RESTART_OK" -ne 1 ]; then
    EDGE_STATUS="gagal-restart"
else
    EDGE_STATUS="belum-siap"
fi
if [ "$EDGE_SEHAT" -eq 1 ]; then
    echo "   Edge HTTPS sehat (restart Caddy sukses dan probe /healthz lewat Caddy menjawab)."
elif [ "$EDGE_STATUS" = "gagal-restart" ]; then
    echo "   ⚠️ Edge HTTPS BELUM terverifikasi: restart Caddy GAGAL (probe HTTPS: $([ "$EDGE_PROBE_OK" -eq 1 ] && echo menjawab || echo gagal))."
    echo "      Gateway sendiri sehat; periksa 'systemctl status caddy' dan"
    echo "      'journalctl -u caddy' — klaim di bawah diturunkan sesuai keadaan ini."
else
    echo "   ⚠️ Edge HTTPS BELUM terverifikasi: restart Caddy sukses tetapi probe lewat"
    echo "      https://${ROUTEX_HOST}/healthz gagal. Gateway sendiri sehat; periksa"
    echo "      'systemctl status caddy' dan 'journalctl -u caddy' — klaim di bawah"
    echo "      diturunkan sesuai keadaan ini."
fi

echo ""
echo "=================================================================="
if [ "$EDGE_SEHAT" -eq 1 ]; then
echo " ✅ INSTALASI NATIVE ROUTE-X SELESAI & BERHASIL!"
else
echo " ⚠️ INSTALASI NATIVE ROUTE-X SELESAI — EDGE HTTPS BELUM TERVERIFIKASI"
fi
echo "=================================================================="
echo " 📊 Status Layanan Native:"
echo "   - Route-X Core : $(systemctl is-active routex || true)"
echo "   - Caddy Edge   : $(systemctl is-active caddy || true) — restart: $([ "$CADDY_RESTART_OK" -eq 1 ] && echo sukses || echo GAGAL), probe HTTPS: $([ "$EDGE_PROBE_OK" -eq 1 ] && echo terverifikasi || echo BELUM terverifikasi)"
echo "   - PostgreSQL   : $(systemctl is-active postgresql || true)"
echo "   - Redis Server : $(systemctl is-active redis-server || true)"
echo "------------------------------------------------------------------"
echo " 📝 Monitoring Log:"
echo "   journalctl -fu routex"
echo "   journalctl -fu caddy"
echo "------------------------------------------------------------------"
echo " 🎉 SETUP AWAL (FIRST-RUN ONBOARDING):"
echo "   Akses Dashboard : https://${ROUTEX_HOST}/login"
echo "   Email Admin     : admin@routex.local"
if [ -n "${ADMIN_PASS:-}" ]; then
echo "   Password Admin  : ${ADMIN_PASS}"
else
echo "   Password Admin  : (sudah tersimpan di /etc/routex/routex.env)"
fi
echo "   (Dihasilkan acak untuk instalasi ini; tersimpan sebagai INITIAL_ADMIN_PASSWORD"
echo "    di /etc/routex/routex.env — ganti saat login pertama.)"
echo "   * Anda akan otomatis diminta membuat password baru saat login."
echo "------------------------------------------------------------------"
echo " ℹ️ CATATAN HTTPS:"
echo "   Produksi mewajibkan HTTPS (PUBLIC_URL=https://${ROUTEX_HOST})."
[ -n "$CADDY_TLS_LINE" ] && \
    echo "   Host berupa IP sehingga Caddy memakai sertifikat internal (self-signed):" && \
    echo "   browser akan memperingatkan sertifikat tak terpercaya — lanjutkan untuk" && \
    echo "   uji coba, atau pasang domain dan jalankan ulang dengan DOMAIN=domainanda." && \
    echo "   Tanpa menjalankan ulang itu, domain yang dipasang belakangan akan gagal" && \
    echo "   (di Cloudflare tampak sebagai error 525) karena Caddy tetap melayani" && \
    echo "   sertifikat internal untuk IP ini."
[ -z "$CADDY_TLS_LINE" ] && \
    echo "   Sertifikat Let's Encrypt diterbitkan otomatis oleh Caddy untuk domain ini."
echo "   Konfigurasi: /etc/routex/routex.env  |  Caddy: /etc/caddy/Caddyfile"
echo "=================================================================="
# OP02: status terbaca mesin pada SEMUA jalur akhir, lalu vonis
# status keluar. Mode wajib HTTPS adalah bawaan: edge belum
# terverifikasi = kode keluar 3 (khusus, beda dari kegagalan
# umum 1) sesudah ringkasan lengkap di atas, agar otomasi yang
# hanya membaca exit code tidak melanjutkan deployment yang
# belum siap di jalur publik. Penundaan sertifikat yang memang
# disengaja dinyatakan operator lewat penanda eksplisit
# ROUTEX_ALLOW_EDGE_UNVERIFIED=1 — barulah kode keluar 0, dan
# penerusan itu pun tercetak terang menyebut penandanya.
echo "ROUTEX_EDGE_STATUS=${EDGE_STATUS}"
echo "ROUTEX_EDGE_RESTART=$([ "$CADDY_RESTART_OK" -eq 1 ] && echo ok || echo gagal)"
echo "ROUTEX_EDGE_PROBE=$([ "$EDGE_PROBE_OK" -eq 1 ] && echo ok || echo gagal)"
if [ "$EDGE_SEHAT" -ne 1 ]; then
    if [ "${ROUTEX_ALLOW_EDGE_UNVERIFIED:-0}" = "1" ]; then
        echo "⚠️ MODE TOLERAN EKSPILIT: edge HTTPS belum terverifikasi (status: ${EDGE_STATUS}),"
        echo "   tetapi installer keluar dengan kode 0 karena penanda"
        echo "   ROUTEX_ALLOW_EDGE_UNVERIFIED=1 diberikan operator. Jalur publik"
        echo "   BELUM terbukti siap — verifikasi manual sebelum dinyatakan live."
    else
        echo "❌ Edge HTTPS belum terverifikasi (status: ${EDGE_STATUS}) — installer keluar dengan kode 3; deployment BELUM siap di jalur publik." >&2
        echo "   Perbaiki Caddy lalu jalankan ulang installer ini. Bila penundaan sertifikat" >&2
        echo "   memang disengaja, jalankan ulang dengan ROUTEX_ALLOW_EDGE_UNVERIFIED=1." >&2
        exit 3
    fi
fi
