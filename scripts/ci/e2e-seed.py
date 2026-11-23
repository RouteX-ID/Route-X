#!/usr/bin/env python3
"""Seed instance goresan untuk suite Playwright e2e di CI (B-1458).

Menyiapkan di gateway yang baru menyala (DB kosong):
  1. login admin awal (INITIAL_ADMIN_*), ganti password bila MustChangePassword;
  2. akun admin e2e + akun pengguna kedua (runbook beban-e2e §8);
  3. provider echo-sisa (prio 1, :19091) + echo-konten (prio 10, :19093),
     masing-masing dengan kredensial + mapping model gpt-5.

Hanya pustaka standar. Semua nilai dari env; gagal keras (exit 1) pada
respons non-2xx pertama supaya job CI merah dengan sebab yang jelas.
"""
import http.cookiejar
import json
import os
import sys
import urllib.request

BASE = os.environ.get("BASE_URL", "http://127.0.0.1:18080").rstrip("/")


def env_wajib(nama):
    v = os.environ.get(nama, "")
    if not v:
        print(f"seed: env {nama} kosong", file=sys.stderr)
        sys.exit(1)
    return v


jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def panggil(metode, path, body=None, csrf=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=metode)
    req.add_header("Content-Type", "application/json")
    if csrf:
        req.add_header("Origin", BASE)
        req.add_header("X-CSRF-Token", csrf)
    try:
        with opener.open(req, timeout=30) as resp:
            teks = resp.read().decode()
            return resp.status, json.loads(teks) if teks else {}
    except urllib.error.HTTPError as e:
        teks = e.read().decode(errors="replace")
        print(f"seed: {metode} {path} -> {e.code}: {teks[:300]}", file=sys.stderr)
        sys.exit(1)


def main():
    email_awal = env_wajib("INITIAL_ADMIN_EMAIL")
    sandi_awal = env_wajib("INITIAL_ADMIN_PASSWORD")
    admin_email = env_wajib("E2E_ADMIN_EMAIL")
    admin_sandi = env_wajib("E2E_ADMIN_PASSWORD")
    user_email = env_wajib("E2E_EMAIL")
    user_sandi = env_wajib("E2E_PASSWORD")

    _, login = panggil("POST", "/api/auth/login",
                       {"email": email_awal, "password": sandi_awal})
    print("seed: login admin awal ok")
    _, me = panggil("GET", "/api/auth/me")
    csrf = me.get("csrf_token", "")
    if not csrf:
        print("seed: csrf_token kosong dari /api/auth/me", file=sys.stderr)
        sys.exit(1)
    if me.get("must_change_password"):
        sandi_baru = sandi_awal + "-ci1"
        panggil("POST", "/api/auth/change-password",
                {"current_password": sandi_awal, "new_password": sandi_baru},
                csrf=csrf)
        # TANPA login ulang (B-1533): change-password mempertahankan sesi
        # yang sedang dipakai (hanya sesi LAIN yang dicabut produk), jadi
        # cookie di jar ini tetap sah dan csrf segar cukup diambil dari
        # /me. Login ulang di sini membuang 1 hit limiter login produk
        # (20/IP/15 mnt; change-password sendiri juga memakainya) yang
        # dibutuhkan suite Playwright sesudah seed.
        _, me = panggil("GET", "/api/auth/me")
        csrf = me.get("csrf_token", csrf)
        print("seed: password admin awal diganti")

    panggil("POST", "/api/admin/access/users",
            {"email": admin_email, "name": "E2E Admin", "password": admin_sandi,
             "must_change_password": False, "role": "admin"}, csrf=csrf)
    print("seed: akun admin e2e dibuat")
    panggil("POST", "/api/admin/access/users",
            {"email": user_email, "name": "E2E User", "password": user_sandi,
             "must_change_password": False, "role": "user"}, csrf=csrf)
    print("seed: akun pengguna kedua dibuat")

    for nama, port, prio in (("echo-sisa", 19091, 1), ("echo-konten", 19093, 10)):
        _, prov = panggil("POST", "/api/admin/upstreams/providers",
                          {"name": nama, "kind": "openai_compatible",
                           "base_url": f"http://127.0.0.1:{port}",
                           "enabled": True, "priority": prio}, csrf=csrf)
        pid = prov.get("id") or prov.get("provider", {}).get("id")
        if not pid:
            print(f"seed: respons provider {nama} tanpa id: {prov}", file=sys.stderr)
            sys.exit(1)
        panggil("POST", f"/api/admin/upstreams/providers/{pid}/models",
                {"name": "gpt-5"}, csrf=csrf)
        panggil("POST", f"/api/admin/upstreams/providers/{pid}/credentials",
                {"label": "echo-dummy", "api_key": "e2e-dummy"}, csrf=csrf)
        print(f"seed: provider {nama} siap (id {pid})")
    print("seed: SELESAI")


if __name__ == "__main__":
    main()
