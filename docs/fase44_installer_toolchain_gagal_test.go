package docs_test

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// FASE 44 — MR-B: jalur GAGAL segmen toolchain installer
// (B-795; temuan sampingan W5-S1 Putaran Bersih #31).
// Konstruksi lama menghapus toolchain lama SEBELUM
// ekstrak ("rm -rf /usr/local/go && tar -C /usr/local")
// dan hanya membersihkan direktori privat per-lari pada
// jalur lurus: ekstrak yang gagal meninggalkan mesin
// TANPA toolchain lama dan direktori privat tertinggal
// pada semua jalur gagal. Konstruksi kini: unduh ke
// direktori privat per-lari (B-790), ekstrak ke
// direktori STAGING per-lari pada filesystem tujuan,
// keutuhan hasil ekstrak dibuktikan (go/bin/go dapat
// dieksekusi), barulah toolchain lama ditukar lewat
// rename; kedua direktori privat dibersihkan pada
// semua jalur keluar oleh trap EXIT, dan setiap tahap
// yang gagal menyebut tahapnya di pesan galat.
//
// Pengunci di berkas ini menjalankan segmen toolchain
// SUNGGUHAN (pemotong yang sama dengan harness Fase
// 43) atas prefix yang SUDAH memuat toolchain lama:
// setiap skenario gagal wajib membuktikan toolchain
// lama utuh byte-persis dan nol direktori privat baru
// tertinggal; skenario sukses membuktikan penukaran
// terjadi dan nol sisa. Batas jujur: proses yang mati
// oleh SIGKILL tidak dapat menjalankan trap — sisa
// direktorinya ber-nama unik dan tak dibaca lari mana
// pun (dinyatakan juga di komentar installer).

var (
	penandaLamaToolchain = []byte("toolchain-milik-LAMA\n")
	binerLamaToolchain   = []byte("#!/bin/sh\necho go-LAMA\n")
)

// jalankanToolchainDenganLama menjalankan SATU lari
// segmen toolchain sampai selesai atas prefix yang
// sudah ditanami toolchain lama, memakai shim+server
// yang diberikan pemanggil.
func jalankanToolchainDenganLama(t *testing.T, akar, dirServer, dirShim string) (string, error, string) {
	t.Helper()
	if err := os.MkdirAll(akar, 0o755); err != nil {
		t.Fatalf("mkdir akar lari: %v", err)
	}
	prefix := filepath.Join(akar, "usr-local")
	// Tanam toolchain LAMA yang utuh: inilah yang tidak
	// boleh hilang oleh kegagalan tahap mana pun.
	if err := os.MkdirAll(filepath.Join(prefix, "go", "bin"), 0o755); err != nil {
		t.Fatalf("mkdir toolchain lama: %v", err)
	}
	if err := os.WriteFile(filepath.Join(prefix, "go", "PENANDA"), penandaLamaToolchain, 0o644); err != nil {
		t.Fatalf("tulis penanda lama: %v", err)
	}
	if err := os.WriteFile(filepath.Join(prefix, "go", "bin", "go"), binerLamaToolchain, 0o755); err != nil {
		t.Fatalf("tulis biner lama: %v", err)
	}
	segmen := strings.ReplaceAll(segmenToolchainInstaller(t, bacaInstaller(t)), "/usr/local", prefix)
	runner := "#!/usr/bin/env bash\nset -euo pipefail\n" +
		"GO_VERSION=\"1.27.3\"\nGO_ARCH=\"amd64\"\n" +
		segmen + "\n" +
		"echo \"PENANDA_AKHIR=$(cat " + prefix + "/go/PENANDA)\"\n"
	jalurRunner := filepath.Join(akar, "segmen-toolchain.sh")
	if err := os.WriteFile(jalurRunner, []byte(runner), 0o755); err != nil {
		t.Fatalf("menulis runner toolchain: %v", err)
	}
	cmd := exec.Command("bash", jalurRunner)
	cmd.Env = append(os.Environ(),
		"PATH="+dirShim+":/usr/bin:/bin",
		"SERVER_DIR="+dirServer,
	)
	var buf strings.Builder
	cmd.Stdout = &buf
	cmd.Stderr = &buf
	err := cmd.Run()
	return buf.String(), err, prefix
}

func potretDirUnduhTmp(t *testing.T) map[string]bool {
	t.Helper()
	hasil := map[string]bool{}
	entri, _ := filepath.Glob("/tmp/routex-go-unduh.*")
	for _, e := range entri {
		hasil[e] = true
	}
	return hasil
}

func nilaiJalurGagalToolchain(t *testing.T, keluar string, err error, prefix, tahap string, sebelum map[string]bool) {
	t.Helper()
	if err == nil {
		t.Fatalf("lari toolchain sukses padahal skenario %q wajib gagal:\n%s", tahap, keluar)
	}
	if !strings.Contains(keluar, tahap) {
		t.Errorf("pesan galat tidak menyebut tahap %q:\n%s", tahap, keluar)
	}
	penanda, e1 := os.ReadFile(filepath.Join(prefix, "go", "PENANDA"))
	biner, e2 := os.ReadFile(filepath.Join(prefix, "go", "bin", "go"))
	if e1 != nil || e2 != nil || !bytes.Equal(penanda, penandaLamaToolchain) || !bytes.Equal(biner, binerLamaToolchain) {
		t.Errorf("toolchain lama TIDAK utuh sesudah kegagalan %q (penanda=%q biner=%q, err=%v/%v)",
			tahap, penanda, biner, e1, e2)
	}
	sesudah := potretDirUnduhTmp(t)
	for e := range sesudah {
		if !sebelum[e] {
			t.Errorf("direktori privat unduh tertinggal sesudah kegagalan %q: %s", tahap, e)
		}
	}
	sisaStaging, _ := filepath.Glob(filepath.Join(prefix, ".routex-go-staging.*"))
	if len(sisaStaging) > 0 {
		t.Errorf("direktori staging tertinggal sesudah kegagalan %q: %v", tahap, sisaStaging)
	}
}

// tulisServerGoDenganIsi menulis tarball bernama resmi
// berisi byte mentah yang diberikan + .sha256 yang
// BENAR atas byte itu (verifikasi lulus; yang diuji
// adalah tahap sesudahnya).
func tulisServerGoDenganIsi(t *testing.T, dir string, isi []byte) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("mkdir server: %v", err)
	}
	nama := "go1.27.3.linux-amd64.tar.gz"
	if err := os.WriteFile(filepath.Join(dir, nama), isi, 0o644); err != nil {
		t.Fatalf("tulis tarball server: %v", err)
	}
	jumlah := sha256.Sum256(isi)
	sha := fmt.Sprintf("%x  %s\n", jumlah, nama)
	if err := os.WriteFile(filepath.Join(dir, nama+".sha256"), []byte(sha), 0o644); err != nil {
		t.Fatalf("tulis sha server: %v", err)
	}
}

// tarballGoTanpaBin membangun tarball Go tiruan yang
// strukturnya sah tetapi TIDAK memuat go/bin/go —
// hasil ekstraknya tidak utuh menurut pemeriksaan
// segmen.
func tarballGoTanpaBin(t *testing.T) []byte {
	t.Helper()
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gz)
	isi := []byte("toolchain-tanpa-biner\n")
	if err := tw.WriteHeader(&tar.Header{Name: "go/PENANDA", Mode: 0o644, Size: int64(len(isi))}); err != nil {
		t.Fatalf("header tar: %v", err)
	}
	if _, err := tw.Write(isi); err != nil {
		t.Fatalf("isi tar: %v", err)
	}
	if err := tw.Close(); err != nil {
		t.Fatalf("tutup tar: %v", err)
	}
	if err := gz.Close(); err != nil {
		t.Fatalf("tutup gzip: %v", err)
	}
	return buf.Bytes()
}

func shimWgetGagalTotal(t *testing.T, dir string) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("mkdir shim: %v", err)
	}
	skrip := "#!/usr/bin/env bash\necho 'wget: tidak dapat terhubung (tiruan gagal total)' >&2\nexit 1\n"
	if err := os.WriteFile(filepath.Join(dir, "wget"), []byte(skrip), 0o755); err != nil {
		t.Fatalf("tulis shim wget gagal: %v", err)
	}
}

func TestFase44InstallerToolchainJalurGagal(t *testing.T) {
	akarDasar := t.TempDir()
	dirShim := filepath.Join(akarDasar, "shim")
	shimWgetLambat(t, dirShim)

	t.Run("ekstrak-gagal-toolchain-lama-utuh", func(t *testing.T) {
		sebelum := potretDirUnduhTmp(t)
		dirServer := filepath.Join(akarDasar, "server-korup")
		// Isi bukan tar sama sekali, tetapi .sha256
		// resmi cocok atas isi itu: verifikasi LULUS,
		// ekstrak yang gagal.
		tulisServerGoDenganIsi(t, dirServer, bytes.Repeat([]byte("bukan-tar-sama-sekali-"), 4096))
		keluar, err, prefix := jalankanToolchainDenganLama(t, filepath.Join(akarDasar, "lari-korup"), dirServer, dirShim)
		nilaiJalurGagalToolchain(t, keluar, err, prefix, "Tahap ekstrak tarball Go GAGAL", sebelum)
	})

	t.Run("ekstrak-tak-utuh-toolchain-lama-utuh", func(t *testing.T) {
		sebelum := potretDirUnduhTmp(t)
		dirServer := filepath.Join(akarDasar, "server-tak-utuh")
		tulisServerGoDenganIsi(t, dirServer, tarballGoTanpaBin(t))
		keluar, err, prefix := jalankanToolchainDenganLama(t, filepath.Join(akarDasar, "lari-tak-utuh"), dirServer, dirShim)
		nilaiJalurGagalToolchain(t, keluar, err, prefix, "TIDAK UTUH", sebelum)
	})

	t.Run("unduh-gagal-toolchain-lama-utuh", func(t *testing.T) {
		sebelum := potretDirUnduhTmp(t)
		dirShimGagal := filepath.Join(akarDasar, "shim-gagal")
		shimWgetGagalTotal(t, dirShimGagal)
		dirServer := filepath.Join(akarDasar, "server-sukses")
		tulisServerGoPalsu(t, dirServer, "tak-tercapai")
		keluar, err, prefix := jalankanToolchainDenganLama(t, filepath.Join(akarDasar, "lari-unduh-gagal"), dirServer, dirShimGagal)
		nilaiJalurGagalToolchain(t, keluar, err, prefix, "Tahap unduh tarball Go GAGAL", sebelum)
	})

	t.Run("checksum-gagal-toolchain-lama-utuh", func(t *testing.T) {
		sebelum := potretDirUnduhTmp(t)
		dirServer := filepath.Join(akarDasar, "server-sha-salah")
		if err := os.MkdirAll(dirServer, 0o755); err != nil {
			t.Fatalf("mkdir server: %v", err)
		}
		isi, nama := tarballGoPalsu(t, "sha-salah")
		if err := os.WriteFile(filepath.Join(dirServer, nama), isi, 0o644); err != nil {
			t.Fatalf("tulis tarball server: %v", err)
		}
		salah := sha256.Sum256([]byte("isi-lain-sama-sekali"))
		if err := os.WriteFile(filepath.Join(dirServer, nama+".sha256"),
			[]byte(fmt.Sprintf("%x  %s\n", salah, nama)), 0o644); err != nil {
			t.Fatalf("tulis sha server: %v", err)
		}
		keluar, err, prefix := jalankanToolchainDenganLama(t, filepath.Join(akarDasar, "lari-sha-salah"), dirServer, dirShim)
		nilaiJalurGagalToolchain(t, keluar, err, prefix, "TIDAK COCOK", sebelum)
	})

	t.Run("sukses-tertukar-tak-ada-sisa", func(t *testing.T) {
		sebelum := potretDirUnduhTmp(t)
		dirServer := filepath.Join(akarDasar, "server-baik")
		tulisServerGoPalsu(t, dirServer, "baru")
		keluar, err, prefix := jalankanToolchainDenganLama(t, filepath.Join(akarDasar, "lari-baik"), dirServer, dirShim)
		if err != nil {
			t.Fatalf("lari sukses-wajib gagal: %v\n%s", err, keluar)
		}
		if !strings.Contains(keluar, "PENANDA_AKHIR=toolchain-milik-baru") {
			t.Errorf("toolchain tidak tertukar ke isi baru:\n%s", keluar)
		}
		if _, e := os.Stat(filepath.Join(prefix, "go", "bin", "go")); e != nil {
			t.Errorf("biner go hasil tukar tidak ada: %v", e)
		}
		sesudah := potretDirUnduhTmp(t)
		for e := range sesudah {
			if !sebelum[e] {
				t.Errorf("direktori privat unduh tertinggal sesudah lari sukses: %s", e)
			}
		}
		sisaStaging, _ := filepath.Glob(filepath.Join(prefix, ".routex-go-staging.*"))
		if len(sisaStaging) > 0 {
			t.Errorf("direktori staging tertinggal sesudah lari sukses: %v", sisaStaging)
		}
	})
}
