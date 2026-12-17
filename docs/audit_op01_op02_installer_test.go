package docs_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// AUDIT OP01+OP02 (17 Des 2026) — installer native:
//   OP01: port kustom gateway (mis. PORT=18099 di routex.env yang
//     sudah ada) tidak diikuti konfigurasi Caddy native — tiga
//     target reverse_proxy terpatri 127.0.0.1:8080 sementara probe
//     lokal memakai PORT, jadi health lokal sukses tetapi jalur
//     reverse proxy tidak menuju layanan yang sama.
//   OP02: status keluar installer tidak membedakan edge HTTPS yang
//     gagal — restart Caddy ditelan `|| true` dan skrip berakhir
//     0 walau probe HTTPS gagal, jadi otomasi yang hanya membaca
//     exit code melanjutkan deployment yang belum siap publik.
//
// Pengunci dua lapis seperti fase41: tekstual atas skrip utuh +
// dinamis menjalankan segmen sungguhan (port, Caddy, sinkron env,
// dan ringkasan akhir) terhadap stub systemctl/curl/sleep di
// direktori sementara — tanpa menyentuh /etc mesin uji.

// segmenAntaraPenanda memotong segmen installer di antara dua
// baris penanda persis (pola penanda B-1262), penanda ikut serta.
func segmenAntaraPenanda(t *testing.T, skrip, mulai, selesai string) string {
	t.Helper()
	baris := strings.Split(skrip, "\n")
	awal, akhir := -1, -1
	for i, b := range baris {
		if b == mulai && awal < 0 {
			awal = i
		}
		if b == selesai && awal >= 0 {
			akhir = i
			break
		}
	}
	if awal < 0 || akhir < 0 {
		t.Fatalf("penanda segmen tidak ditemukan: %q .. %q", mulai, selesai)
	}
	return strings.Join(baris[awal:akhir+1], "\n")
}

// segmenAkhirInstaller memotong dari EDGE_SEHAT=0 sampai akhir
// berkas: probe edge + ringkasan + vonis status keluar (OP02).
func segmenAkhirInstaller(t *testing.T, skrip string) string {
	t.Helper()
	idx := strings.Index(skrip, "\nEDGE_SEHAT=0\n")
	if idx < 0 {
		t.Fatal("jangkar EDGE_SEHAT=0 tidak ditemukan di installer")
	}
	return skrip[idx+1:]
}

func jalankanBash(t *testing.T, runner string, envTambahan ...string) (string, int) {
	t.Helper()
	jalur := filepath.Join(t.TempDir(), "runner.sh")
	if err := os.WriteFile(jalur, []byte(runner), 0o755); err != nil {
		t.Fatalf("menulis runner: %v", err)
	}
	cmd := exec.Command("bash", jalur)
	// Buang penanda yang bisa bocor dari proses induk agar tiap
	// kasus deterministik.
	env := []string{}
	for _, e := range os.Environ() {
		if strings.HasPrefix(e, "PORT=") || strings.HasPrefix(e, "ROUTEX_ALLOW_EDGE_UNVERIFIED=") ||
			strings.HasPrefix(e, "ROUTEX_ENV_FILE=") || strings.HasPrefix(e, "ROUTEX_CADDYFILE=") {
			continue
		}
		env = append(env, e)
	}
	cmd.Env = append(env, envTambahan...)
	keluar, err := cmd.CombinedOutput()
	kode := 0
	if err != nil {
		ee, ok := err.(*exec.ExitError)
		if !ok {
			t.Fatalf("menjalankan runner: %v\n%s", err, keluar)
		}
		kode = ee.ExitCode()
	}
	return string(keluar), kode
}

func TestAuditOP01OP02InstallerTekstual(t *testing.T) {
	s := bacaInstaller(t)

	// OP01: tidak ada lagi upstream terpatri 8080; ketiga blok
	// (http penuh, https penuh, blok tempel manual) memakai
	// satu nilai ${PORT} yang sama dengan probe.
	if strings.Contains(s, "reverse_proxy 127.0.0.1:8080") {
		t.Error("installer masih mematri reverse_proxy 127.0.0.1:8080 (OP01)")
	}
	if n := strings.Count(s, "reverse_proxy 127.0.0.1:${PORT}"); n != 3 {
		t.Errorf("reverse_proxy 127.0.0.1:${PORT} muncul %d kali, mau 3 (OP01)", n)
	}
	if strings.Contains(s, "\nPORT=8080\n") {
		t.Error("templat routex.env masih mematri PORT=8080 (OP01)")
	}
	if !strings.Contains(s, "\nPORT=${PORT}\n") {
		t.Error("templat routex.env tidak menulis PORT=${PORT} (OP01)")
	}
	// OP02: kegagalan restart Caddy tidak lagi ditelan, ada
	// penanda toleran eksplisit, status terbaca mesin, dan
	// kode keluar khusus edge belum terverifikasi.
	if strings.Contains(s, "systemctl restart caddy || true") {
		t.Error("installer masih menelan kegagalan restart caddy dengan || true (OP02)")
	}
	for _, mau := range []string{
		"CADDY_RESTART_OK",
		"ROUTEX_ALLOW_EDGE_UNVERIFIED",
		"ROUTEX_EDGE_STATUS=",
		"exit 3",
	} {
		if !strings.Contains(s, mau) {
			t.Errorf("installer tidak memuat %q (OP02)", mau)
		}
	}
}

func TestAuditOP01PortGatewayDinamis(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("harness installer hanya untuk linux")
	}
	segmen := segmenAntaraPenanda(t, bacaInstaller(t),
		"# === PORT GATEWAY (OP01) MULAI ===", "# === PORT GATEWAY (OP01) SELESAI ===")

	kasus := []struct {
		nama     string
		portEnv  string // "" = tidak disetel pemanggil
		isiEnv   string // "" = berkas env tidak ada
		mauPort  string
		mauGagal bool
	}{
		{"eksplisit-kustom", "18099", "", "18099", false},
		{"dari-routex-env-ada", "", "PORT=18099\n", "18099", false},
		{"eksplisit-menang-atas-env", "19000", "PORT=18099\n", "19000", false},
		{"bawaan-8080", "", "", "8080", false},
		{"nol-di-depan-dinormalisasi", "018099", "", "18099", false},
		{"bukan-angka-ditolak", "abc", "", "", true},
		{"nol-ditolak", "0", "", "", true},
		{"di-atas-65535-ditolak", "65536", "", "", true},
		{"env-rusak-ditolak", "", "PORT=abc\n", "", true},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			akar := t.TempDir()
			berkasEnv := filepath.Join(akar, "routex.env")
			if tc.isiEnv != "" {
				if err := os.WriteFile(berkasEnv, []byte(tc.isiEnv), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			runner := "#!/usr/bin/env bash\nset -euo pipefail\n" + segmen +
				"\necho \"HASIL_PORT=$PORT\"\n"
			env := []string{"ROUTEX_ENV_FILE=" + berkasEnv}
			if tc.portEnv != "" {
				env = append(env, "PORT="+tc.portEnv)
			}
			keluar, kode := jalankanBash(t, runner, env...)
			if tc.mauGagal && kode == 0 {
				t.Errorf("port %q diterima, mau ditolak; keluaran:\n%s", tc.portEnv, keluar)
			}
			if !tc.mauGagal {
				if kode != 0 {
					t.Errorf("segmen port gagal kode %d; keluaran:\n%s", kode, keluar)
				}
				if !strings.Contains(keluar, "HASIL_PORT="+tc.mauPort) {
					t.Errorf("HASIL_PORT bukan %s; keluaran:\n%s", tc.mauPort, keluar)
				}
			}
		})
	}
}

// stubEdge menulis stub systemctl/curl/sleep yang perilakunya
// dikendalikan env STUB_RESTART_CADDY / STUB_PROBE (1 = sukses).
func stubEdge(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	systemctl := `#!/bin/sh
case "$*" in
  "restart caddy") [ "${STUB_RESTART_CADDY:-1}" = "1" ] ;;
  "is-active --quiet caddy") [ "${STUB_CADDY_ACTIVE:-1}" = "1" ] ;;
  "is-active caddy") if [ "${STUB_CADDY_ACTIVE:-1}" = "1" ]; then echo active; else echo inactive; exit 3; fi ;;
  is-active*) echo active ;;
  *) exit 0 ;;
esac
`
	for nama, isi := range map[string]string{
		"systemctl": systemctl,
		"curl":      "#!/bin/sh\n[ \"${STUB_PROBE:-1}\" = \"1\" ]\n",
		"sleep":     "#!/bin/sh\nexit 0\n",
	} {
		if err := os.WriteFile(filepath.Join(dir, nama), []byte(isi), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

// jalankanCaddyDanAkhir menjalankan segmen Caddy sungguhan lalu
// segmen akhir sungguhan (probe + ringkasan + vonis keluar)
// terhadap Caddyfile sementara dan stub edge.
func jalankanCaddyDanAkhir(t *testing.T, caddyfile, port string, envTambahan ...string) (string, int) {
	t.Helper()
	skrip := bacaInstaller(t)
	segCaddy := segmenAntaraPenanda(t, skrip,
		"# === CADDY (OP01+OP02) MULAI ===", "# === CADDY (OP01+OP02) SELESAI ===")
	segAkhir := segmenAkhirInstaller(t, skrip)
	stub := stubEdge(t)
	runner := "#!/usr/bin/env bash\nset -euo pipefail\n" +
		"export PATH=" + kuotipShell(stub) + ":\"$PATH\"\n" +
		"ROUTEX_HOST=\"example.test\"\nCADDY_TLS_LINE=\"\"\nADMIN_PASS=GANTI_ADMIN_PASS\n" +
		"PORT=" + kuotipShell(port) + "\n" +
		"ROUTEX_CADDYFILE=" + kuotipShell(caddyfile) + "\n" +
		segCaddy + "\n" + segAkhir + "\n"
	return jalankanBash(t, runner, envTambahan...)
}

const caddyManual = "lain.example.test {\n    reverse_proxy 127.0.0.1:9000\n}\n"

const caddyPenuhLama8080 = `{
    auto_https disable_redirects
}

http://example.test, :80 {
    handle {
        reverse_proxy 127.0.0.1:8080 {
            header_up X-Real-Ip {remote_host}
        }
    }
}

# Route-X Gateway — host publik: example.test
example.test {
    handle {
        reverse_proxy 127.0.0.1:8080 {
            header_up X-Real-Ip {remote_host}
        }
    }
}
`

const caddyTempelLama8080 = caddyManual + `
# Route-X Gateway — host publik: example.test
example.test {
    reverse_proxy 127.0.0.1:8080 {
        header_up X-Real-Ip {remote_host}
    }
}
`

func TestAuditOP01CaddyPortKustomDinamis(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("harness installer hanya untuk linux")
	}

	t.Run("segar-port-kustom", func(t *testing.T) {
		cf := filepath.Join(t.TempDir(), "Caddyfile")
		keluar, kode := jalankanCaddyDanAkhir(t, cf, "18099")
		if kode != 0 {
			t.Fatalf("kode %d, mau 0; keluaran:\n%s", kode, keluar)
		}
		isi := string(mustRead(t, cf))
		if n := strings.Count(isi, "reverse_proxy 127.0.0.1:18099"); n != 2 {
			t.Errorf("upstream 18099 muncul %d kali, mau 2 (http+https):\n%s", n, isi)
		}
		if strings.Contains(isi, "127.0.0.1:8080") {
			t.Errorf("Caddyfile segar masih menunjuk 8080:\n%s", isi)
		}
		if !strings.Contains(keluar, "ROUTEX_EDGE_STATUS=terverifikasi") {
			t.Errorf("status edge bukan terverifikasi:\n%s", keluar)
		}
	})

	t.Run("segar-port-bawaan", func(t *testing.T) {
		cf := filepath.Join(t.TempDir(), "Caddyfile")
		_, kode := jalankanCaddyDanAkhir(t, cf, "8080")
		if kode != 0 {
			t.Fatalf("kode %d, mau 0", kode)
		}
		if n := strings.Count(string(mustRead(t, cf)), "reverse_proxy 127.0.0.1:8080"); n != 2 {
			t.Errorf("upstream bawaan 8080 muncul %d kali, mau 2", n)
		}
	})

	t.Run("manual-dipertahankan-lalu-port-berubah", func(t *testing.T) {
		cf := filepath.Join(t.TempDir(), "Caddyfile")
		if err := os.WriteFile(cf, []byte(caddyManual), 0o644); err != nil {
			t.Fatal(err)
		}
		if _, kode := jalankanCaddyDanAkhir(t, cf, "18099"); kode != 0 {
			t.Fatalf("lari pertama kode %d, mau 0", kode)
		}
		isi := string(mustRead(t, cf))
		if !strings.Contains(isi, "lain.example.test") || !strings.Contains(isi, "127.0.0.1:9000") {
			t.Errorf("konfigurasi manual hilang sesudah tempel blok:\n%s", isi)
		}
		if n := strings.Count(isi, "reverse_proxy 127.0.0.1:18099"); n != 1 {
			t.Errorf("blok tempel 18099 muncul %d kali, mau 1:\n%s", n, isi)
		}
		// Lari ulang dengan port baru: manual tetap utuh, blok
		// Route-X tepat satu dan menunjuk port baru.
		if _, kode := jalankanCaddyDanAkhir(t, cf, "19000"); kode != 0 {
			t.Fatalf("lari kedua kode %d, mau 0", kode)
		}
		isi = string(mustRead(t, cf))
		if !strings.Contains(isi, "lain.example.test") || !strings.Contains(isi, "127.0.0.1:9000") {
			t.Errorf("konfigurasi manual hilang pada lari ulang:\n%s", isi)
		}
		if strings.Contains(isi, "127.0.0.1:18099") {
			t.Errorf("upstream lama 18099 masih tertinggal:\n%s", isi)
		}
		if n := strings.Count(isi, "reverse_proxy 127.0.0.1:19000"); n != 1 {
			t.Errorf("blok 19000 muncul %d kali, mau tepat 1:\n%s", n, isi)
		}
		if n := strings.Count(isi, "# Route-X Gateway — host publik:"); n != 1 {
			t.Errorf("penanda blok Route-X muncul %d kali, mau tepat 1:\n%s", n, isi)
		}
	})

	t.Run("penuh-lama-8080-ditulis-ulang-ke-port-kustom", func(t *testing.T) {
		dir := t.TempDir()
		cf := filepath.Join(dir, "Caddyfile")
		if err := os.WriteFile(cf, []byte(caddyPenuhLama8080), 0o644); err != nil {
			t.Fatal(err)
		}
		if _, kode := jalankanCaddyDanAkhir(t, cf, "18099"); kode != 0 {
			t.Fatalf("kode %d, mau 0", kode)
		}
		isi := string(mustRead(t, cf))
		if n := strings.Count(isi, "reverse_proxy 127.0.0.1:18099"); n != 2 {
			t.Errorf("upstream 18099 muncul %d kali, mau 2:\n%s", n, isi)
		}
		if strings.Contains(isi, "127.0.0.1:8080") {
			t.Errorf("upstream lama 8080 masih tertinggal:\n%s", isi)
		}
		if bak, _ := filepath.Glob(cf + ".bak-*"); len(bak) == 0 {
			t.Error("Caddyfile lama tidak dicadangkan sebelum ditulis ulang")
		}
	})

	t.Run("tempel-lama-8080-manual-dipertahankan", func(t *testing.T) {
		cf := filepath.Join(t.TempDir(), "Caddyfile")
		if err := os.WriteFile(cf, []byte(caddyTempelLama8080), 0o644); err != nil {
			t.Fatal(err)
		}
		if _, kode := jalankanCaddyDanAkhir(t, cf, "18099"); kode != 0 {
			t.Fatalf("kode %d, mau 0", kode)
		}
		isi := string(mustRead(t, cf))
		if !strings.Contains(isi, "lain.example.test") || !strings.Contains(isi, "127.0.0.1:9000") {
			t.Errorf("konfigurasi manual hilang:\n%s", isi)
		}
		if strings.Contains(isi, "127.0.0.1:8080") {
			t.Errorf("blok tempel lama 8080 masih tertinggal:\n%s", isi)
		}
		if n := strings.Count(isi, "# Route-X Gateway — host publik:"); n != 1 {
			t.Errorf("blok Route-X muncul %d kali, mau tepat 1:\n%s", n, isi)
		}
	})
}

func TestAuditOP02StatusKeluarEdgeDinamis(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("harness installer hanya untuk linux")
	}
	kasus := []struct {
		nama      string
		env       []string
		mauKode   int
		mauStatus string
		mauPesan  string
	}{
		{"sehat-penuh", nil, 0, "terverifikasi", "BERHASIL"},
		{"restart-gagal-probe-ok", []string{"STUB_RESTART_CADDY=0"}, 3, "gagal-restart", "BELUM TERVERIFIKASI"},
		{"restart-ok-edge-belum-siap", []string{"STUB_PROBE=0"}, 3, "belum-siap", "BELUM TERVERIFIKASI"},
		{"restart-gagal-mode-toleran", []string{"STUB_RESTART_CADDY=0", "ROUTEX_ALLOW_EDGE_UNVERIFIED=1"}, 0, "gagal-restart", "MODE TOLERAN"},
		{"edge-belum-siap-mode-toleran", []string{"STUB_PROBE=0", "ROUTEX_ALLOW_EDGE_UNVERIFIED=1"}, 0, "belum-siap", "MODE TOLERAN"},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			cf := filepath.Join(t.TempDir(), "Caddyfile")
			keluar, kode := jalankanCaddyDanAkhir(t, cf, "18099", tc.env...)
			if kode != tc.mauKode {
				t.Errorf("kode keluar %d, mau %d; keluaran:\n%s", kode, tc.mauKode, keluar)
			}
			if !strings.Contains(keluar, "ROUTEX_EDGE_STATUS="+tc.mauStatus) {
				t.Errorf("status terbaca mesin bukan %s; keluaran:\n%s", tc.mauStatus, keluar)
			}
			if !strings.Contains(keluar, tc.mauPesan) {
				t.Errorf("keluaran tidak memuat %q:\n%s", tc.mauPesan, keluar)
			}
		})
	}
}

func TestAuditOP01SinkronPortEnvDinamis(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("harness installer hanya untuk linux")
	}
	segmen := segmenAntaraPenanda(t, bacaInstaller(t),
		"# === SINKRON PORT (OP01) MULAI ===", "# === SINKRON PORT (OP01) SELESAI ===")
	kasus := []struct {
		nama   string
		isiEnv string
		port   string
		mau    string
	}{
		{"port-lama-diperbarui", "PORT=18099\nAPP_ENV=production\n", "19000", "PORT=19000\nAPP_ENV=production\n"},
		{"port-belum-ada-ditambah", "APP_ENV=production\n", "18099", "APP_ENV=production\nPORT=18099\n"},
		{"port-sama-tidak-berubah", "PORT=18099\n", "18099", "PORT=18099\n"},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			berkasEnv := filepath.Join(t.TempDir(), "routex.env")
			if err := os.WriteFile(berkasEnv, []byte(tc.isiEnv), 0o600); err != nil {
				t.Fatal(err)
			}
			runner := "#!/usr/bin/env bash\nset -euo pipefail\nPORT=" + kuotipShell(tc.port) + "\n" +
				"ROUTEX_ENV_FILE=" + kuotipShell(berkasEnv) + "\n" + segmen + "\n"
			keluar, kode := jalankanBash(t, runner)
			if kode != 0 {
				t.Fatalf("kode %d; keluaran:\n%s", kode, keluar)
			}
			if isi := string(mustRead(t, berkasEnv)); isi != tc.mau {
				t.Errorf("routex.env = %q, mau %q", isi, tc.mau)
			}
		})
	}
}
