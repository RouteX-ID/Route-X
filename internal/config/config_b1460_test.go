package config

import (
	"strings"
	"testing"
	"time"
)

// Berkas ini memuat test pengunci B-1460, B-1461, dan B-1463 (Batch #40):
//
// B-1460: METRICS_ALLOW_LOOPBACK= (kosong, persis seperti tercetak di
// .env.example) dulu dinilai "disetel" oleh lookup mentah sehingga
// terbaca boolean false — penyalin .env.example mematikan loopback
// /metrics di non-produksi melawan bawaan terdokumentasi. Kosong kini
// dinilai absen (raw), sama seperti semua pembaca nilai lain.
//
// B-1461: APP_ENV= (kosong) dulu lolos dari peringatan "APP_ENV tidak
// disetel" (audit3 V-LN-20/21) karena cek keberadaannya memakai lookup
// mentah, padahal oneOf membaca kosong sebagai absen dan mode
// development diasumsikan — pengerasan produksi mati tanpa tanda.
//
// B-1463: HEALTH_CHECK_INTERVAL=0 / USAGE_ROLLUP_INTERVAL=0 dulu
// diterima senyap oleh loader lalu diganti 1 menit oleh
// worker.Supervisor.Register — cocok dengan tak satu pun bawaan
// terdokumentasi (60 detik / 5 menit). Kini 0 diganti bawaan dokumen
// di loader dan diperingatkan, sejajar keluarga peringatan-nol
// B-1425/B-1426.

func b1460AdaPeringatan(cfg *Config, kunci string) bool {
	for _, w := range cfg.Warnings {
		if strings.Contains(w, kunci) {
			return true
		}
	}
	return false
}

func TestB1460MetricsAllowLoopbackKosongSamaDenganAbsen(t *testing.T) {
	// Kontrol: kunci ABSEN di non-produksi -> bawaan menyala.
	env := valid()
	env["APP_ENV"] = "development"
	cfg, err := loadEnv(t, env)
	if err != nil {
		t.Fatalf("kontrol: load gagal: %v", err)
	}
	if !cfg.MetricsAllowLoopback {
		t.Fatal("kontrol gagal: kunci absen di development harusnya true")
	}

	// Kunci hadir tetapi KOSONG (baris METRICS_ALLOW_LOOPBACK= pada
	// .env.example) harus berperilaku persis seperti absen.
	env2 := valid()
	env2["APP_ENV"] = "development"
	env2["METRICS_ALLOW_LOOPBACK"] = ""
	cfg2, err := loadEnv(t, env2)
	if err != nil {
		t.Fatalf("load METRICS_ALLOW_LOOPBACK= (kosong) gagal: %v", err)
	}
	if !cfg2.MetricsAllowLoopback {
		t.Fatal("B-1460: METRICS_ALLOW_LOOPBACK= (kosong) menghasilkan false di development; kosong harus dinilai absen sehingga bawaan non-produksi (menyala) berlaku")
	}

	// Di produksi, kosong juga sama dengan absen: bawaan mati.
	env3 := valid()
	env3["APP_ENV"] = "production"
	env3["PUBLIC_URL"] = "https://gateway.example.com"
	env3["DATABASE_URL"] = "postgres://routex:pw@127.0.0.1:5432/routex?sslmode=require"
	env3["METRICS_TOKEN"] = "0123456789abcdef0123456789abcdef"
	env3["METRICS_ALLOW_LOOPBACK"] = ""
	cfg3, err := loadEnv(t, env3)
	if err != nil {
		t.Fatalf("load produksi dengan METRICS_ALLOW_LOOPBACK= (kosong) gagal: %v", err)
	}
	if cfg3.MetricsAllowLoopback {
		t.Fatal("B-1460: METRICS_ALLOW_LOOPBACK= (kosong) di produksi harusnya false (bawaan produksi)")
	}

	// Nilai eksplisit tetap menang atas bawaan di kedua arah.
	env4 := valid()
	env4["APP_ENV"] = "development"
	env4["METRICS_ALLOW_LOOPBACK"] = "false"
	cfg4, err := loadEnv(t, env4)
	if err != nil {
		t.Fatalf("load METRICS_ALLOW_LOOPBACK=false gagal: %v", err)
	}
	if cfg4.MetricsAllowLoopback {
		t.Fatal("nilai eksplisit false harus menang atas bawaan non-produksi")
	}
}

func TestB1461AppEnvKosongTetapDiperingatkan(t *testing.T) {
	// Kontrol: APP_ENV absen -> peringatan terbit.
	env := valid()
	cfg, err := loadEnv(t, env)
	if err != nil {
		t.Fatalf("kontrol: load gagal: %v", err)
	}
	if !b1460AdaPeringatan(cfg, "APP_ENV tidak disetel") {
		t.Fatalf("kontrol gagal: APP_ENV absen harusnya diperingatkan, warnings=%v", cfg.Warnings)
	}

	// APP_ENV= (kosong): development diasumsikan DAN peringatan terbit.
	env2 := valid()
	env2["APP_ENV"] = ""
	cfg2, err := loadEnv(t, env2)
	if err != nil {
		t.Fatalf("load APP_ENV= (kosong) gagal: %v", err)
	}
	if cfg2.AppEnv != EnvDevelopment {
		t.Fatalf("prasyarat: APP_ENV kosong harusnya terbaca development, dapat %q", cfg2.AppEnv)
	}
	if !b1460AdaPeringatan(cfg2, "APP_ENV tidak disetel") {
		t.Fatalf("B-1461: APP_ENV= (kosong) diasumsikan development TANPA peringatan (warnings=%v), padahal akibatnya identik dengan APP_ENV hilang total", cfg2.Warnings)
	}

	// APP_ENV eksplisit tidak memicu peringatan itu.
	env3 := valid()
	env3["APP_ENV"] = "development"
	cfg3, err := loadEnv(t, env3)
	if err != nil {
		t.Fatalf("load APP_ENV=development gagal: %v", err)
	}
	if b1460AdaPeringatan(cfg3, "APP_ENV tidak disetel") {
		t.Fatalf("APP_ENV=development eksplisit tidak boleh diperingatkan sebagai tidak disetel, warnings=%v", cfg3.Warnings)
	}
}

func TestB1463IntervalNolDigantiBawaanDanDiperingatkan(t *testing.T) {
	// Kontrol: kunci absen -> bawaan dokumen tanpa peringatan.
	env := valid()
	env["APP_ENV"] = "development"
	cfg, err := loadEnv(t, env)
	if err != nil {
		t.Fatalf("kontrol: load gagal: %v", err)
	}
	if cfg.HealthCheckInterval != 60*time.Second || cfg.UsageRollupInterval != 5*time.Minute {
		t.Fatalf("kontrol gagal: bawaan interval = %v / %v, mau 60s / 5m", cfg.HealthCheckInterval, cfg.UsageRollupInterval)
	}
	if b1460AdaPeringatan(cfg, "HEALTH_CHECK_INTERVAL") || b1460AdaPeringatan(cfg, "USAGE_ROLLUP_INTERVAL") {
		t.Fatalf("kontrol gagal: kunci absen tidak boleh diperingatkan, warnings=%v", cfg.Warnings)
	}

	// 0 (segala ejaan) -> bawaan dokumen yang berlaku + peringatan.
	for _, ejaan := range []string{"0", "0s", "0ms"} {
		env2 := valid()
		env2["APP_ENV"] = "development"
		env2["HEALTH_CHECK_INTERVAL"] = ejaan
		env2["USAGE_ROLLUP_INTERVAL"] = ejaan
		cfg2, err := loadEnv(t, env2)
		if err != nil {
			t.Fatalf("load interval %q gagal: %v", ejaan, err)
		}
		if cfg2.HealthCheckInterval != 60*time.Second {
			t.Fatalf("B-1463: HEALTH_CHECK_INTERVAL=%s menghasilkan %v, mau bawaan 60 detik (bukan 1 menit pengganti konsumen)", ejaan, cfg2.HealthCheckInterval)
		}
		if cfg2.UsageRollupInterval != 5*time.Minute {
			t.Fatalf("B-1463: USAGE_ROLLUP_INTERVAL=%s menghasilkan %v, mau bawaan 5 menit", ejaan, cfg2.UsageRollupInterval)
		}
		if !b1460AdaPeringatan(cfg2, "HEALTH_CHECK_INTERVAL") || !b1460AdaPeringatan(cfg2, "USAGE_ROLLUP_INTERVAL") {
			t.Fatalf("B-1463: interval %q diterima tanpa peringatan (warnings=%v)", ejaan, cfg2.Warnings)
		}
	}

	// Nilai eksplisit sah dihormati apa adanya tanpa peringatan.
	env3 := valid()
	env3["APP_ENV"] = "development"
	env3["HEALTH_CHECK_INTERVAL"] = "30s"
	env3["USAGE_ROLLUP_INTERVAL"] = "2m"
	cfg3, err := loadEnv(t, env3)
	if err != nil {
		t.Fatalf("load interval eksplisit gagal: %v", err)
	}
	if cfg3.HealthCheckInterval != 30*time.Second || cfg3.UsageRollupInterval != 2*time.Minute {
		t.Fatalf("interval eksplisit berubah: %v / %v, mau 30s / 2m", cfg3.HealthCheckInterval, cfg3.UsageRollupInterval)
	}
	if b1460AdaPeringatan(cfg3, "HEALTH_CHECK_INTERVAL") || b1460AdaPeringatan(cfg3, "USAGE_ROLLUP_INTERVAL") {
		t.Fatalf("interval eksplisit sah tidak boleh diperingatkan, warnings=%v", cfg3.Warnings)
	}
}
