#!/bin/bash
# ==============================================================================
# Route-X — Deploy Docker (4 layanan: routex, db, redis, caddy)
# ==============================================================================
# Prasyarat : Docker + Docker Compose v2, dijalankan dari root repo.
# Perilaku  : - Membuat .env otomatis (rahasia acak unik, izin 600) bila
#               belum ada; MENOLAK membuat .env baru di atas volume data
#               lama yang yatim (pulihkan .env dari cadangan Anda).
#             - Build image SEBELUM kontainer lama dimatikan.
#             - Sukses hanya diklaim sesudah /healthz menjawab lewat Caddy.
# Variabel  : DOMAIN=domainanda.com  -> PUBLIC_URL memakai domain itu dan
#               DOMAIN disimpan ke .env agar deploy berikutnya (tanpa env
#               DOMAIN) tetap melayani domain yang sama; tanpa DOMAIN
#               pada instalasi baru, host adalah IP publik utama server
#               dan sertifikat Caddy untuk IP adalah CA internal.
#             VERSION=vX.Y.Z         -> menimpa cap versi biner Docker
#               (bawaan: dari web/package.json).
# ==============================================================================
set -e

echo "🚀 Menyiapkan arsitektur Docker Route-X (4 Layanan: Route-X, DB, Redis, Caddy)..."

# rand_b64 menghasilkan N byte acak terenkode base64 standar.
#
# ENCRYPTION_KEY dan API_KEY_PEPPER wajib dikirimkan sebagai base64: validasi
# config (internal/config/config.go) mendedekode nilainya, dan AES-256-GCM
# mensyaratkan tepat 32 byte. openssl rand -hex 32 menghasilkan 64 karakter
# heksadesimal yang justru didekode menjadi 48 byte, sehingga gateway menolak
# boot. Format ini identik dengan scripts/ops/generate-secrets.sh.
rand_b64() {
    local out
    out="$(openssl rand -base64 "$1" 2>/dev/null)"
    if [ -z "$out" ]; then
        out="$(head -c "$1" /dev/urandom | base64 2>/dev/null)"
    fi
    printf '%s' "$out"
}

# rand_hex menghasilkan 2*N karakter heksadesimal untuk sandi dan token bebas
# format (tidak didekode panjang tetap oleh config).
rand_hex() {
    openssl rand -hex "$1" 2>/dev/null || head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'
}

# detect_host mencari alamat publik utama server: IP keluar rute default adalah
# alamat yang dilihat oleh klien eksternal. Dipakai sebagai host HTTPS default
# PUBLIC_URL; operator dengan domain sendiri menyetel variabel DOMAIN.
detect_host() {
    local host
    host="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i=1;i<=NF;i++) if ($i=="src") {print $(i+1); exit}}' || true)"
    if [ -z "$host" ]; then
        host="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
    fi
    if [ -z "$host" ]; then
        host="localhost"
    fi
    printf '%s' "$host"
}

# Parser .env satu lintasan berurutan selaras Docker Compose
# (compose-go/dotenv): baris diproses atas ke bawah, sisi kanan hanya
# melihat environment proses dan variabel yang sudah didefinisikan
# baris-baris sebelumnya. Scan seluruh berkas (grep | tail -n 1) +
# rekursi global menyimpang: DOMAIN=${DOMAIN:-gw.example.com} yang
# sah di compose membaca baris dirinya sendiri sampai batas rekursi,
# dan penugasan ulang sesudahnya mengubah nilai baris sebelumnya.
# Hasil resolusi per baris disimpan di peta ENV_PETA.
declare -A ENV_PETA=()
declare -A ENV_PETA_ADA=()

# Snapshot environment proses yang BENAR-BENAR diekspor, diambil sekali
# sebelum variabel skrip lain ditetapkan. Ekspansi ${!nama} memeriksa
# lingkup shell Bash — termasuk variabel internal non-ekspor
# (HOSTNAME, UID, HOSTTYPE) dan variabel local pemanggil lewat dynamic
# scoping (nama, hasil, ...) — padahal docker compose hanya menerima
# variabel yang diekspor ke proses anak. Tanpa snapshot ini .env sah
# seperti HOSTNAME=gateway.example.com + DOMAIN=${HOSTNAME} dibelokkan
# senyap ke hostname mesin lokal lalu ditimpa permanen ke .env.
declare -A PROC_ENV=()
declare -A PROC_ENV_ADA=()
while IFS= read -r -d '' _entri_env; do
    case "$_entri_env" in
        *=*)
            PROC_ENV["${_entri_env%%=*}"]="${_entri_env#*=}"
            PROC_ENV_ADA["${_entri_env%%=*}"]=1
            ;;
    esac
done < <(env -0)
unset _entri_env

# nilai_var menyelesaikan rujukan variabel gaya Compose ke VAR_NILAI
# (VAR_ADA=1 bila terdefinisi): environment proses ter-export menang
# atas .env, sisanya hanya entri peta dari baris-baris sebelumnya.
nilai_var() {
    VAR_ADA=0
    VAR_NILAI=""
    if [ -n "${PROC_ENV_ADA[$1]:-}" ]; then
        VAR_ADA=1
        VAR_NILAI="${PROC_ENV[$1]}"
        return 0
    fi
    if [ -n "${ENV_PETA_ADA[$1]:-}" ]; then
        VAR_ADA=1
        VAR_NILAI="${ENV_PETA[$1]}"
    fi
}

# interpola mengekspansi rujukan $VAR / ${VAR} / ${VAR:-bawaan} /
# ${VAR-bawaan} / ${VAR:+pengganti} / ${VAR+pengganti} /
# ${VAR:?galat} / ${VAR?galat} dan escape $$ selaras interpolasi
# Docker Compose atas nilai .env — mis. PUBLIC_URL=https://${DOMAIN}
# yang sah di compose tidak boleh dibandingkan/diekspor sebagai
# literal "${DOMAIN}". Kedalaman dibatasi agar rujukan melingkar
# berhenti (hasil literalnya lalu ditolak validasi host di bawah).
interpola() {
    local sisa="$1" hasil="" kedalaman="${2:-0}"
    local isi nama sisa_isi operator argumen tingkat karakter tambahan
    if [ "$kedalaman" -gt 10 ]; then
        printf '%s' "$sisa"
        return 0
    fi
    while [ -n "$sisa" ]; do
        case "$sisa" in
            '$$'*)
                hasil="${hasil}\$"
                sisa="${sisa#\$\$}"
                ;;
            '${'*)
                # Cari kurung kurawal tutup yang seimbang (argumen
                # bawaan/pengganti boleh memuat rujukan bersarang).
                isi=""
                tingkat=1
                sisa="${sisa#\$\{}"
                while [ -n "$sisa" ] && [ "$tingkat" -gt 0 ]; do
                    karakter="${sisa:0:1}"
                    sisa="${sisa:1}"
                    case "$karakter" in
                        '{') tingkat=$((tingkat + 1)); isi="${isi}${karakter}" ;;
                        '}')
                            tingkat=$((tingkat - 1))
                            if [ "$tingkat" -gt 0 ]; then
                                isi="${isi}${karakter}"
                            fi
                            ;;
                        *) isi="${isi}${karakter}" ;;
                    esac
                done
                if [ "$tingkat" -gt 0 ]; then
                    # Tanpa penutup: compose menolak; pertahankan
                    # literal agar validasi host menolaknya dengan jelas.
                    hasil="${hasil}\${${isi}"
                    break
                fi
                if [[ "$isi" =~ ^([A-Za-z_][A-Za-z0-9_]*)(.*)$ ]]; then
                    nama="${BASH_REMATCH[1]}"
                    sisa_isi="${BASH_REMATCH[2]}"
                else
                    hasil="${hasil}\${${isi}}"
                    continue
                fi
                operator=""
                argumen=""
                case "$sisa_isi" in
                    ':-'*) operator=":-"; argumen="${sisa_isi#:-}" ;;
                    ':+'*) operator=":+"; argumen="${sisa_isi#:+}" ;;
                    ':?'*) operator=":?"; argumen="${sisa_isi#:?}" ;;
                    '-'*) operator="-"; argumen="${sisa_isi#-}" ;;
                    '+'*) operator="+"; argumen="${sisa_isi#+}" ;;
                    '?'*) operator="?"; argumen="${sisa_isi#?}" ;;
                    '') ;;
                    *)
                        hasil="${hasil}\${${isi}}"
                        continue
                        ;;
                esac
                nilai_var "$nama" $((kedalaman + 1))
                case "$operator" in
                    '')
                        hasil="${hasil}${VAR_NILAI}"
                        ;;
                    ':-')
                        if [ "$VAR_ADA" = "1" ] && [ -n "$VAR_NILAI" ]; then
                            hasil="${hasil}${VAR_NILAI}"
                        else
                            tambahan="$(interpola "$argumen" $((kedalaman + 1)))" || return 1
                            hasil="${hasil}${tambahan}"
                        fi
                        ;;
                    '-')
                        if [ "$VAR_ADA" = "1" ]; then
                            hasil="${hasil}${VAR_NILAI}"
                        else
                            tambahan="$(interpola "$argumen" $((kedalaman + 1)))" || return 1
                            hasil="${hasil}${tambahan}"
                        fi
                        ;;
                    ':+')
                        if [ "$VAR_ADA" = "1" ] && [ -n "$VAR_NILAI" ]; then
                            tambahan="$(interpola "$argumen" $((kedalaman + 1)))" || return 1
                            hasil="${hasil}${tambahan}"
                        fi
                        ;;
                    '+')
                        if [ "$VAR_ADA" = "1" ]; then
                            tambahan="$(interpola "$argumen" $((kedalaman + 1)))" || return 1
                            hasil="${hasil}${tambahan}"
                        fi
                        ;;
                    ':?')
                        if [ "$VAR_ADA" = "1" ] && [ -n "$VAR_NILAI" ]; then
                            hasil="${hasil}${VAR_NILAI}"
                        else
                            echo "❌ Interpolasi .env gagal: ${argumen:-variabel $nama wajib terisi}." >&2
                            return 1
                        fi
                        ;;
                    '?')
                        if [ "$VAR_ADA" = "1" ]; then
                            hasil="${hasil}${VAR_NILAI}"
                        else
                            echo "❌ Interpolasi .env gagal: ${argumen:-variabel $nama wajib terdefinisi}." >&2
                            return 1
                        fi
                        ;;
                esac
                ;;
            '$'[A-Za-z_]*)
                if [[ "$sisa" =~ ^\$([A-Za-z_][A-Za-z0-9_]*) ]]; then
                    nama="${BASH_REMATCH[1]}"
                    sisa="${sisa#\$${nama}}"
                    nilai_var "$nama" $((kedalaman + 1))
                    hasil="${hasil}${VAR_NILAI}"
                else
                    hasil="${hasil}${sisa:0:1}"
                    sisa="${sisa:1}"
                fi
                ;;
            *)
                hasil="${hasil}${sisa:0:1}"
                sisa="${sisa:1}"
                ;;
        esac
    done
    printf '%s' "$hasil"
}

# muat_env mengevaluasi .env satu lintasan berurutan ke ENV_PETA:
# spasi awal, prefiks export, dan spasi sekitar "=" diterima; akhiran
# CRLF dibuang, spasi tepi dipangkas, nilai berkutip "..." / '...'
# dikupas sampai kutip penutupnya (spasi + komentar inline sesudahnya
# diabaikan), komentar inline nilai tanpa kutip dibuang, dan nilai
# berkutip tunggal TIDAK diinterpolasi (literal, selaras compose).
# Kegagalan interpolasi wajib (:?/?) pada DOMAIN/PUBLIC_URL menggagalkan
# deploy; pada kunci lain nilai dikosongkan di peta (compose sendiri
# yang akan menolaknya saat up, bukan penjaga DOMAIN ini).
muat_env() {
    [ -f .env ] || return 0
    local baris kunci nilai kutip
    while IFS= read -r baris || [ -n "$baris" ]; do
        baris="${baris%$'\r'}"
        baris="${baris#"${baris%%[![:space:]]*}"}"
        case "$baris" in
            ''|'#'*) continue ;;
            export[[:space:]]*)
                baris="${baris#export}"
                baris="${baris#"${baris%%[![:space:]]*}"}"
                ;;
        esac
        if [[ "$baris" =~ ^([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=(.*)$ ]]; then
            kunci="${BASH_REMATCH[1]}"
            nilai="${BASH_REMATCH[2]}"
        elif [[ "$baris" =~ ^([A-Za-z_][A-Za-z0-9_]*)$ ]]; then
            # Kunci tanpa "=": nilainya dari environment proses
            # ter-export saja; bila tidak ada di sana kunci tetap
            # unset selaras compose (bawaan ${KUNCI-...} berlaku),
            # bukan terdefinisi kosong dari variabel Bash non-ekspor.
            kunci="${BASH_REMATCH[1]}"
            if [ -n "${PROC_ENV_ADA[$kunci]:-}" ]; then
                ENV_PETA["$kunci"]="${PROC_ENV[$kunci]}"
                ENV_PETA_ADA["$kunci"]=1
            fi
            continue
        else
            continue
        fi
        nilai="${nilai#"${nilai%%[![:space:]]*}"}"
        nilai="${nilai%"${nilai##*[![:space:]]}"}"
        kutip="polos"
        case "$nilai" in
            \"*) kutip="ganda"; nilai="${nilai#\"}"; nilai="${nilai%%\"[[:space:]]*}"; nilai="${nilai%%\"#*}"; nilai="${nilai%%\"}" ;;
            \'*) kutip="tunggal"; nilai="${nilai#\'}"; nilai="${nilai%%\'[[:space:]]*}"; nilai="${nilai%%\'#*}"; nilai="${nilai%%\'}" ;;
            *)
                nilai="${nilai%%[[:space:]]#*}"
                nilai="${nilai%"${nilai##*[![:space:]]}"}"
                ;;
        esac
        if [ "$kutip" != "tunggal" ]; then
            if ! nilai="$(interpola "$nilai" 2>/dev/null)"; then
                if [ "$kunci" = "DOMAIN" ] || [ "$kunci" = "PUBLIC_URL" ]; then
                    echo "❌ Interpolasi .env gagal pada ${kunci}: rujukan variabel wajib tidak terisi." >&2
                    return 1
                fi
                nilai=""
            fi
        fi
        ENV_PETA["$kunci"]="$nilai"
        ENV_PETA_ADA["$kunci"]=1
    done < .env
}

# env_peta_get membaca nilai teresolusi KEY dari peta .env (kosong
# bila tidak ada).
env_peta_get() {
    printf '%s' "${ENV_PETA[$1]:-}"
}

# set_env menulis/mengganti KEY=nilai di .env dan mengunci izin 600.
# Pola baris yang sama dengan muat_env agar penugasan berspasi/export
# yang valid di Compose diganti di tempat, bukan diduplikasi.
set_env() {
    local nilai_aman="${2//\\/\\\\}"
    nilai_aman="${nilai_aman//&/\\&}"
    nilai_aman="${nilai_aman//|/\\|}"
    if grep -Eq "^[[:space:]]*(export[[:space:]]+)?$1[[:space:]]*=" .env 2>/dev/null; then
        sed -i -E "s|^[[:space:]]*(export[[:space:]]+)?$1[[:space:]]*=.*|$1=${nilai_aman}|" .env
    else
        # .env tanpa newline penutup: tambahkan pemisah baris dulu agar
        # kunci baru tidak menempel dan mengorupsi nilai baris terakhir.
        if [ -s .env ] && [ -n "$(tail -c 1 .env)" ]; then
            printf '\n' >> .env
        fi
        printf '%s=%s\n' "$1" "$2" >> .env
    fi
    chmod 600 .env
}

# host_valid menolak nilai yang bukan hostname/IP polos (skema, path,
# spasi, port) sebelum nilai itu masuk .env dan alamat situs Caddy.
host_valid() {
    case "$1" in
        ''|*[!A-Za-z0-9.-]*|-*|.*|*-|*.|*..*) return 1 ;;
        *) return 0 ;;
    esac
}

# public_url_valid memvalidasi URL https utuh sebelum .env ditulis
# atau layanan dimatikan: skema saja tidak cukup — port non-numerik
# (https://gw.example.com:invalid) lolos pemeriksaan host tetapi
# ditolak parser URL Go saat migrasi memuat konfigurasi, sesudah
# docker compose down dan .env yang bekerja tertimpa. Port wajib
# numerik 1-65535, otoritas tanpa userinfo, dan seluruh URL tanpa
# spasi/kontrol/backslash serta escape persen yang sah.
public_url_valid() {
    local sisa otoritas host port persen
    case "$1" in
        https://*) ;;
        *) return 1 ;;
    esac
    if [[ "$1" =~ [[:space:][:cntrl:]\\] ]]; then
        return 1
    fi
    persen="$1"
    while [[ "$persen" == *%* ]]; do
        persen="${persen#*%}"
        if ! [[ "$persen" =~ ^[0-9A-Fa-f]{2} ]]; then
            return 1
        fi
        persen="${persen:2}"
    done
    sisa="${1#https://}"
    otoritas="${sisa%%[/?#]*}"
    case "$otoritas" in
        ''|*@*) return 1 ;;
    esac
    host="${otoritas%%:*}"
    host_valid "$host" || return 1
    if [ "$otoritas" != "$host" ]; then
        port="${otoritas#*:}"
        case "$port" in
            ''|*[!0-9]*|??????*) return 1 ;;
        esac
        if [ "$((10#$port))" -lt 1 ] || [ "$((10#$port))" -gt 65535 ]; then
            return 1
        fi
    fi
    return 0
}

# Resolusi DOMAIN efektif (B-1890): env eksplisit menang, lalu DOMAIN
# tersimpan di .env, lalu host PUBLIC_URL tersimpan, terakhir IP publik
# utama (instalasi baru). Sebelumnya DOMAIN hanya hidup di env proses:
# deploy ulang tanpa DOMAIN membuat Caddy kembali ke localhost sementara
# PUBLIC_URL tetap domain operator — probe localhost sukses palsu dan
# domain publik mati. DOMAIN efektif kini diekspor ke compose DAN
# disimpan ke .env sesudah .env dipastikan ada (di bawah).
DOMAIN_EKSPLISIT="${DOMAIN:-${PUBLIC_URL_HOST:-}}"
# Nilai tersimpan dibandingkan dalam bentuk TERINTERPOLASI compose
# hasil evaluasi berurutan muat_env: PUBLIC_URL=https://${DOMAIN}
# adalah host DOMAIN itu sendiri, bukan literal "${DOMAIN}" yang
# memblokir deploy ulang yang sah. Resolusi dilakukan SEKALI di sini,
# sebelum DOMAIN ditetapkan/diekspor/ditulis ke .env — resolusi kedua
# sesudah mutasi DOMAIN mengubah hasil templat yang sama
# (https://api.${DOMAIN:-example.com} menjadi api.api.example.com)
# dan menciptakan split-brain senyap yang gagal pada deploy berikutnya.
muat_env
DOMAIN_DARI_ENV="$(env_peta_get DOMAIN)"
PUBLIC_URL_TERSIMPAN="$(env_peta_get PUBLIC_URL)"
PUBLIC_URL_ADA="${ENV_PETA_ADA[PUBLIC_URL]:-}"
# host_dari_url mengekstrak host dari URL (skema/path/port dibuang).
host_dari_url() {
    _host="${1#https://}"
    _host="${_host#http://}"
    _host="${_host%%/*}"
    _host="${_host%%:*}"
    printf '%s' "$_host"
}
HOST_PUBLIC_URL="$(host_dari_url "$PUBLIC_URL_TERSIMPAN")"
# PUBLIC_URL yang diekspor di environment proses mengalahkan .env pada
# Docker Compose, jadi ia ikut diperiksa: tanpa DOMAIN eksplisit, host
# yang berbeda dari DOMAIN efektif adalah split-brain senyap (Caddy
# satu host, gateway host lain, probe sehat di host yang salah).
PUBLIC_URL_PROSES="${PUBLIC_URL:-}"
HOST_PUBLIC_URL_PROSES="$(host_dari_url "$PUBLIC_URL_PROSES")"
# Split-brain: tanpa DOMAIN eksplisit, DOMAIN tersimpan (Caddy) dan host
# PUBLIC_URL tersimpan (gateway: CSRF/cookie/OAuth) wajib sama. Bila
# operator hanya mengubah PUBLIC_URL di .env, memilih salah satu diam-
# diam membuat Caddy melayani host lama sementara gateway memakai host
# baru dan probe menyatakan sehat di host yang salah — berhenti lebih
# awal, sebelum build/teardown, dan minta penyelarasan eksplisit.
if [ -z "$DOMAIN_EKSPLISIT" ] && [ -n "$DOMAIN_DARI_ENV" ] && [ -n "$HOST_PUBLIC_URL" ] \
    && [ "$DOMAIN_DARI_ENV" != "$HOST_PUBLIC_URL" ]; then
    echo "❌ DOMAIN tersimpan ('${DOMAIN_DARI_ENV}') berbeda dari host PUBLIC_URL tersimpan ('${HOST_PUBLIC_URL}') di .env." >&2
    echo "   Selaraskan keduanya di .env, atau jalankan ulang dengan DOMAIN=<host-baru> untuk pindah domain." >&2
    exit 1
fi
# PUBLIC_URL tersimpan yang teresolusi tanpa host (https://) tidak
# boleh lolos ke compose: gateway menolak boot PUBLIC_URL ber-host
# kosong di produksi, sesudah layanan lama dimatikan. Terjadi mis.
# PUBLIC_URL=https://${GW_HOST} pada deploy ulang tanpa GW_HOST di
# shell. Berhenti sebelum build; DOMAIN eksplisit tetap jalan keluar
# karena ia menyelaraskan PUBLIC_URL ke host baru.
if [ -z "$DOMAIN_EKSPLISIT" ] && [ "$PUBLIC_URL_ADA" = "1" ] \
    && [ -n "$PUBLIC_URL_TERSIMPAN" ] && [ -z "$HOST_PUBLIC_URL" ]; then
    echo "❌ PUBLIC_URL tersimpan teresolusi tanpa host ('${PUBLIC_URL_TERSIMPAN}') di .env." >&2
    echo "   Selaraskan PUBLIC_URL di .env ke URL ber-host, atau jalankan ulang dengan DOMAIN=<host-baru>." >&2
    exit 1
fi
DOMAIN="${DOMAIN_EKSPLISIT:-${DOMAIN_DARI_ENV:-$HOST_PUBLIC_URL}}"
if [ -z "$DOMAIN" ]; then
    DOMAIN="$(detect_host)"
    echo "⚠️ DOMAIN tidak disetel: PUBLIC_URL memakai alamat IP publik utama server"
    echo "   dan sertifikat Caddy untuk IP adalah CA internal (tidak tepercaya publik)."
    echo "   Untuk produksi nyata, jalankan ulang dengan DOMAIN=domainanda.com."
fi
if ! host_valid "$DOMAIN"; then
    echo "❌ DOMAIN tidak sah: '${DOMAIN}' — pakai hostname/IP polos, mis. DOMAIN=domainanda.com." >&2
    exit 1
fi
if [ -z "$DOMAIN_EKSPLISIT" ] && [ -n "$PUBLIC_URL_PROSES" ] \
    && [ "$HOST_PUBLIC_URL_PROSES" != "$DOMAIN" ]; then
    echo "❌ PUBLIC_URL di environment proses ('${PUBLIC_URL_PROSES}') berbeda host dari DOMAIN efektif ('${DOMAIN}')." >&2
    echo "   Docker Compose memberi PUBLIC_URL proses prioritas di atas .env, jadi gateway dan Caddy akan beda host." >&2
    echo "   Hapus PUBLIC_URL dari environment, atau jalankan ulang dengan DOMAIN=<host-baru> untuk pindah domain." >&2
    exit 1
fi
# PUBLIC_URL efektif ditetapkan SEKALI dari resolusi tunggal di atas:
# DOMAIN eksplisit (pindah domain) memakai https://DOMAIN; tanpa itu
# override PUBLIC_URL environment proses (host sudah terbukti sama
# dengan DOMAIN efektif di atas) menang atas .env selaras prioritas
# Docker Compose — menimpanya balik dengan nilai .env membuang
# override sah operator, mis. https:// atas .env http:// yang lalu
# ditolak boot gateway produksi sesudah layanan lama dimatikan.
# Selain itu bentuk teresolusi tersimpan dipertahankan apa adanya
# (port/path operator tidak diubah).
if [ -n "$DOMAIN_EKSPLISIT" ]; then
    PUBLIC_URL_EFEKTIF="https://${DOMAIN}"
elif [ -n "$PUBLIC_URL_PROSES" ]; then
    PUBLIC_URL_EFEKTIF="$PUBLIC_URL_PROSES"
elif [ -z "$PUBLIC_URL_TERSIMPAN" ]; then
    PUBLIC_URL_EFEKTIF="https://${DOMAIN}"
else
    PUBLIC_URL_EFEKTIF="$PUBLIC_URL_TERSIMPAN"
fi
# Gateway produksi menolak PUBLIC_URL non-https saat boot
# (internal/config), sesudah docker compose down mematikan layanan
# lama — skema salah wajib gagal cepat sebelum build/teardown,
# dari sumber mana pun (override proses maupun .env tersimpan).
case "$PUBLIC_URL_EFEKTIF" in
    https://*) ;;
    *)
        echo "❌ PUBLIC_URL efektif ('${PUBLIC_URL_EFEKTIF}') tidak berawalan https:// — gateway produksi menolak boot skema itu." >&2
        echo "   Selaraskan PUBLIC_URL ke https:// di .env/environment, atau jalankan ulang dengan DOMAIN=<host-baru>." >&2
        exit 1
        ;;
esac
# URL utuh wajib sah sebelum .env ditulis/layanan dimatikan: port
# malformed dari override proses maupun .env tersimpan ditolak parser
# Go saat migrasi, sesudah down — .env yang bekerja tidak boleh
# tertimpa nilai yang membuat gateway offline.
if ! public_url_valid "$PUBLIC_URL_EFEKTIF"; then
    echo "❌ PUBLIC_URL efektif ('${PUBLIC_URL_EFEKTIF}') bukan URL https yang sah (host/port/escape tidak valid) — gateway menolak memuatnya." >&2
    echo "   Perbaiki PUBLIC_URL di .env/environment, atau jalankan ulang dengan DOMAIN=<host-baru>. File .env tidak diubah." >&2
    exit 1
fi
export DOMAIN

# 1. Pastikan folder konfigurasi tersedia
mkdir -p deploy/caddy

# 2. Otomatis inisialisasi file .env bila belum ada.
# PENJAGA DATA LAMA (audit3 V-DP-10): .env hilang TETAPI volume data
# PostgreSQL masih ada berarti ini BUKAN instalasi baru — menghasilkan
# rahasia baru di atas data lama membuat gateway tidak bisa membaca
# databasenya sendiri (password & kunci enkripsi berubah). Berhenti dan
# minta operator memulihkan .env dari cadangannya.
if [ ! -f .env ] && docker volume ls -q 2>/dev/null | grep -q 'routex_pgdata$'; then
    echo "❌ DITEMUKAN volume data PostgreSQL lama (routex_pgdata) tetapi file .env HILANG." >&2
    echo "   Membuat .env baru akan menghasilkan kunci enkripsi & password DB baru yang" >&2
    echo "   TIDAK cocok dengan data lama. Pulihkan .env dari cadangan Anda, letakkan di" >&2
    echo "   direktori ini, lalu jalankan ulang. Untuk instalasi yang BENAR-BENAR baru," >&2
    echo "   hapus volume lama dulu: docker volume rm <nama>_routex_pgdata" >&2
    exit 1
fi
if [ ! -f .env ]; then
    echo "🔑 Membuat file konfigurasi .env baru dengan kunci rahasia unik..."
    if [ -f .env.example ]; then
        cp .env.example .env
    else
        touch .env
    fi

    # Hasilkan kunci kriptografi acak aman
    SEC_SESSION="$(rand_b64 48)"
    SEC_ENC="$(rand_b64 32)"
    SEC_PEPPER="$(rand_b64 32)"
    SEC_PGPASS="$(rand_hex 16)"
    SEC_METRICS="$(rand_hex 32)"
    SEC_ADMIN="$(rand_hex 12)"
    SEC_ADMIN_PRINT="$SEC_ADMIN"

    # PUBLIC_URL wajib https saat APP_ENV=production (validasi config menolak
    # boot bila skemanya http). Host diambil dari DOMAIN operator atau alamat
    # publik utama server.
    SEC_PUBLIC_URL="https://${DOMAIN}"

    KEY_SESS="SESSION_SECRET"
    KEY_ENC="ENCRYPTION_KEY"
    KEY_PEPPER="API_KEY_PEPPER"
    KEY_PG="POSTGRES_PASSWORD"
    KEY_METRICS="METRICS_TOKEN"
    KEY_PURL="PUBLIC_URL"
    KEY_ADMIN="INITIAL_ADMIN_PASSWORD"

    sed -i "s|^${KEY_SESS}=.*|${KEY_SESS}=${SEC_SESSION}|" .env 2>/dev/null || true
    sed -i "s|^${KEY_ENC}=.*|${KEY_ENC}=${SEC_ENC}|" .env 2>/dev/null || true
    sed -i "s|^${KEY_PEPPER}=.*|${KEY_PEPPER}=${SEC_PEPPER}|" .env 2>/dev/null || true
    sed -i "s|^${KEY_PG}=.*|${KEY_PG}=${SEC_PGPASS}|" .env 2>/dev/null || true
    sed -i "s|^${KEY_METRICS}=.*|${KEY_METRICS}=${SEC_METRICS}|" .env 2>/dev/null || true
    sed -i "s|^${KEY_PURL}=.*|${KEY_PURL}=${SEC_PUBLIC_URL}|" .env 2>/dev/null || true
    sed -i "s|^${KEY_ADMIN}=.*|${KEY_ADMIN}=${SEC_ADMIN}|" .env 2>/dev/null || true
    chmod 600 .env
    echo "   File .env berhasil dibuat dengan aman (izin 600)."
fi

# Simpan DOMAIN efektif ke .env (B-1890) agar compose pada deploy
# berikutnya — tanpa env DOMAIN di shell — tetap mengikat Caddy ke host
# yang sama dengan PUBLIC_URL. DOMAIN eksplisit dari operator juga
# menyelaraskan PUBLIC_URL tersimpan ke host baru itu.
set_env DOMAIN "$DOMAIN"
# Pasangan DOMAIN + PUBLIC_URL dipersistensikan dalam bentuk
# TERESOLUSI yang selaras, bukan templat mentah: templat yang
# bergantung pada env proses (https://${GW_HOST}) atau bawaan
# (https://api.${DOMAIN:-example.com}) berubah arti sesudah DOMAIN
# ditulis, sehingga deploy berikutnya split-brain atau ber-host
# kosong. Bentuk teresolusi membuat deploy ulang idempoten.
set_env PUBLIC_URL "$PUBLIC_URL_EFEKTIF"
# Ekspor PUBLIC_URL efektif agar PUBLIC_URL terwaris di environment
# proses (mis. host lama saat pindah domain eksplisit) tidak
# mengalahkan .env pada Docker Compose. Nilai proses tidak
# diinterpolasi ulang oleh compose, jadi literal https://${DOMAIN}
# tidak boleh lolos ke kontainer.
PUBLIC_URL="$PUBLIC_URL_EFEKTIF"
export PUBLIC_URL

# Instalasi lama yang .env-nya masih berisi placeholder publik bawaan
# .env.example (awalan GANTI_, 32 karakter) diperbaiki otomatis: nilai itu
# BUKAN password rahasia karena tercetak di repositori publik.
KEY_ADMIN="INITIAL_ADMIN_PASSWORD"
ADMIN_VAL="$(grep "^${KEY_ADMIN}=" .env 2>/dev/null | head -1 | cut -d= -f2-)"
if [ "${ADMIN_VAL#GANTI_}" != "$ADMIN_VAL" ] && [ "${#ADMIN_VAL}" = "32" ]; then
    SEC_ADMIN_PRINT="$(rand_hex 12)"
    sed -i "s|^${KEY_ADMIN}=.*|${KEY_ADMIN}=${SEC_ADMIN_PRINT}|" .env
    chmod 600 .env
    echo "🔐 INITIAL_ADMIN_PASSWORD di .env lama masih placeholder publik — diganti nilai acak unik."
fi

# Cap versi biner Docker: sumber versi tunggal repo adalah web/package.json
# (audit3 V-DP-12 — tanpa ini biner Docker selalu tercap "dev"). Operator
# boleh menimpa lewat env VERSION; bila ekstraksi gagal, "dev" dipertahankan
# sebagai cap yang jujur untuk build tanpa identitas rilis.
if [ -z "${VERSION:-}" ] && [ -f web/package.json ]; then
    PKG_VERSION="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' web/package.json | head -n 1)"
    if [ -n "$PKG_VERSION" ]; then
        VERSION="v${PKG_VERSION}"
    fi
fi
export VERSION="${VERSION:-dev}"
# B-1738: metadata build untuk diagnostics — deploy.sh sumbernya dari
# checkout ini (bila tidak tersedia, cap "unknown" adalah jujur).
if [ -z "${COMMIT:-}" ]; then
    COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
fi
if [ -z "${BUILT_AT:-}" ]; then
    BUILT_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
fi
export COMMIT BUILT_AT
echo "🏷️  Versi biner: ${VERSION} (commit ${COMMIT}, dibuat ${BUILT_AT})"

# Build SEBELUM down (audit3 V-DP-09): versi lama mematikan layanan dulu
# baru membangun, jadi kegagalan build memperpanjang downtime tanpa alasan.
echo "📦 Membangun image Docker (Kompilasi Frontend & Backend)..."
docker compose build

echo "🧹 Membersihkan kontainer lama..."
docker compose down --remove-orphans
docker rm -f routex-postgres routex-core routex-caddy routex-redis 2>/dev/null || true

echo "🛠️ Menjalankan layanan infrastruktur dasar (PostgreSQL, Redis)..."
docker compose up -d db redis

echo "⏳ Menunggu PostgreSQL siap menerima koneksi..."
for _try in $(seq 1 30); do
    if docker compose exec -T db pg_isready -U routex -d routex_prod >/dev/null 2>&1; then
        echo "   PostgreSQL siap."
        break
    fi
    if [ "$_try" = "30" ]; then
        echo "❌ PostgreSQL tidak siap setelah ±60 detik — periksa: docker compose logs db"
        exit 1
    fi
    sleep 2
done

echo "🔄 Menjalankan inisialisasi dan migrasi database..."
# Menjalankan container routex sementara hanya untuk flag -migrate
docker compose run --rm routex ./ai-gateway -migrate

echo "🌐 Menyalakan Route-X Core dan Caddy Edge Router..."
docker compose up -d routex caddy

# Klaim BERHASIL hanya sesudah /healthz menjawab lewat Caddy (audit3
# V-DP-08) — kontainer 'up' bukan bukti aplikasi sehat.
PROBE_HOST="$DOMAIN"
echo "⏳ Memeriksa kesehatan gateway (https://${PROBE_HOST}/healthz)..."
SEHAT=0
for _try in $(seq 1 30); do
    if curl -fsSk --resolve "${PROBE_HOST}:443:127.0.0.1" "https://${PROBE_HOST}/healthz" >/dev/null 2>&1; then
        SEHAT=1
        break
    fi
    sleep 2
done
if [ "$SEHAT" -ne 1 ]; then
    echo "❌ Gateway tidak menjawab /healthz sesudah ±60 detik — deployment TIDAK dinyatakan berhasil." >&2
    echo "   Periksa: docker compose logs routex" >&2
    exit 1
fi

echo ""
echo "✅ DEPLOYMENT BERHASIL!"
echo "Semua 4 layanan kini berjalan secara terisolasi di dalam kontainer Docker."
echo "--------------------------------------------------------"
echo "📊 Cek status layanan : docker compose ps"
echo "📝 Pantau log Route-X : docker compose logs -f routex"
echo "🔐 Pantau log Caddy   : docker compose logs -f caddy"
echo "--------------------------------------------------------"
echo "🎉 SETUP AWAL (FIRST-RUN ONBOARDING):"
if [ -n "${SEC_ADMIN_PRINT:-}" ]; then
    echo "   Email admin    : admin@routex.local (atau INITIAL_ADMIN_EMAIL di .env)"
    echo "   Password admin : ${SEC_ADMIN_PRINT}"
    echo "   (Dihasilkan acak untuk deploy ini — simpan sekarang dan ganti saat"
    echo "    login pertama. Nilai yang sama tersimpan di .env yang berizin 600.)"
else
    echo "   Gunakan INITIAL_ADMIN_EMAIL / INITIAL_ADMIN_PASSWORD dari file .env Anda."
    echo "   (Tidak ada password default — admin awal hanya dibuat bila variabel"
    echo "    itu terisi sebelum start pertama.)"
fi
echo "--------------------------------------------------------"
