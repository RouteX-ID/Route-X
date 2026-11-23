package config

import (
	"strings"
	"testing"
)

// Berkas ini memuat test pengunci B-1425 s.d. B-1427 (Batch #37):
//
// B-1425: UPSTREAM_TIMEOUT=0 diterima tanpa peringatan, padahal
// konsumennya (gateway.WithDefaultTimeout) mengabaikan nilai <= 0
// secara senyap ke fallback.
//
// B-1426: peringatan timeout nol hanya mengenali ejaan harfiah
// "0s"; ejaan "0", "0ms", "0m" yang sama-sama terurai ke durasi 0
// lolos tanpa peringatan.
//
// B-1427: validasi produksi PUBLIC_URL hanya memeriksa skema
// https; "https://" tanpa host lolos.

func b1425AdaPeringatan(cfg *Config, kunci string) bool {
	for _, w := range cfg.Warnings {
		if strings.Contains(w, kunci) {
			return true
		}
	}
	return false
}

func TestB1425UpstreamTimeoutNolDiperingatkan(t *testing.T) {
	// Kontrol positif: SHUTDOWN_GRACE=0s memang menghasilkan peringatan.
	env := valid()
	env["APP_ENV"] = "development"
	env["SHUTDOWN_GRACE"] = "0s"
	cfg, err := loadEnv(t, env)
	if err != nil {
		t.Fatalf("kontrol: load gagal: %v", err)
	}
	if !b1425AdaPeringatan(cfg, "SHUTDOWN_GRACE") {
		t.Fatalf("kontrol positif gagal: peringatan SHUTDOWN_GRACE tidak ada di %v", cfg.Warnings)
	}

	env2 := valid()
	env2["APP_ENV"] = "development"
	env2["UPSTREAM_TIMEOUT"] = "0s"
	cfg2, err := loadEnv(t, env2)
	if err != nil {
		t.Fatalf("load UPSTREAM_TIMEOUT=0s gagal: %v", err)
	}
	if cfg2.UpstreamTimeout != 0 {
		t.Fatalf("prasyarat: UpstreamTimeout terbaca %v, mau 0", cfg2.UpstreamTimeout)
	}
	if !b1425AdaPeringatan(cfg2, "UPSTREAM_TIMEOUT") {
		t.Fatalf("B-1425: UPSTREAM_TIMEOUT=0 diterima tanpa peringatan apa pun (warnings=%v), padahal nilai 0 diabaikan senyap oleh gateway.WithDefaultTimeout", cfg2.Warnings)
	}
}

func TestB1426TimeoutNolEjaanLainDiperingatkan(t *testing.T) {
	// Kontrol positif: ejaan "0s" diperingatkan.
	env := valid()
	env["APP_ENV"] = "development"
	env["READ_TIMEOUT"] = "0s"
	cfg, err := loadEnv(t, env)
	if err != nil {
		t.Fatalf("kontrol: load gagal: %v", err)
	}
	if !b1425AdaPeringatan(cfg, "READ_TIMEOUT") {
		t.Fatalf("kontrol positif gagal: peringatan READ_TIMEOUT=0s tidak ada di %v", cfg.Warnings)
	}

	for _, kunci := range []string{"READ_TIMEOUT", "WRITE_TIMEOUT", "UPSTREAM_TIMEOUT"} {
		for _, ejaan := range []string{"0", "0ms", "0m", "0s"} {
			env2 := valid()
			env2["APP_ENV"] = "development"
			env2[kunci] = ejaan
			cfg2, err := loadEnv(t, env2)
			if err != nil {
				t.Fatalf("load %s=%s gagal: %v", kunci, ejaan, err)
			}
			if !b1425AdaPeringatan(cfg2, kunci) {
				t.Fatalf("B-1426: %s=%s (terurai ke 0) diterima tanpa peringatan; hanya ejaan harfiah \"0s\" yang diperingatkan (warnings=%v)", kunci, ejaan, cfg2.Warnings)
			}
		}
	}

	// Kontrol negatif: nilai bukan nol TIDAK diperingatkan.
	env3 := valid()
	env3["APP_ENV"] = "development"
	env3["READ_TIMEOUT"] = "30s"
	cfg3, err := loadEnv(t, env3)
	if err != nil {
		t.Fatalf("load READ_TIMEOUT=30s gagal: %v", err)
	}
	if b1425AdaPeringatan(cfg3, "READ_TIMEOUT") {
		t.Fatalf("kontrol negatif gagal: READ_TIMEOUT=30s ikut diperingatkan: %v", cfg3.Warnings)
	}
}

func TestB1427PublicURLProduksiTanpaHost(t *testing.T) {
	// Kontrol positif: PUBLIC_URL https berhost sah lolos di produksi.
	env := valid()
	env["APP_ENV"] = "production"
	env["DATABASE_URL"] = "postgres://routex:pw@127.0.0.1:5432/routex?sslmode=require"
	env["PUBLIC_URL"] = "https://contoh.invalid"
	env["METRICS_TOKEN"] = "12345678901234567890123456789012"
	if _, err := loadEnv(t, env); err != nil {
		t.Fatalf("kontrol positif gagal: load produksi sah ditolak: %v", err)
	}

	env2 := valid()
	env2["APP_ENV"] = "production"
	env2["DATABASE_URL"] = "postgres://routex:pw@127.0.0.1:5432/routex?sslmode=require"
	env2["PUBLIC_URL"] = "https://"
	env2["METRICS_TOKEN"] = "12345678901234567890123456789012"
	cfg, err := loadEnv(t, env2)
	if err == nil {
		t.Fatalf("B-1427: PUBLIC_URL produksi %q (tanpa host) LOLOS validasi; cfg.PublicURL=%q", "https://", cfg.PublicURL)
	}
}
