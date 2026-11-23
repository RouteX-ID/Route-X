package docs_test

import (
	"crypto/sha256"
	"fmt"
	"math/rand"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// FASE 42 — MR-C: direktori unduh installer PER-LARI
// (B-786). Versi lama mengunduh tarball rilis ke
// "/tmp/${TARBALL_NAME}" — nama tetap yang dipakai bersama
// semua proses pemasangan di mesin: dua pemasangan
// bersamaan saling menimpa berkas itu (kegagalan
// checksum/integritas PALSU atas rilis sah — W5 PB#29:
// 2/5 iterasi) dan satu lari terbukti memasang tarball
// milik lari tetangganya di bawah klaim suksesnya
// (iterasi beda-isi 3). Kini unduhan masuk direktori
// mktemp unik per lari. Dua lapis pengunci:
//  1. Tekstual: direktori unduh per-lari ada; jalur /tmp
//     bernama tetap untuk tarball rilis hilang dari kode.
//  2. Dinamis (pola harness W5): DUA proses segmen rilis
//     sungguhan dijalankan BERSAMAAN — rilis identik ke
//     tujuan yang sama (kedua lari wajib sukses, nol
//     kegagalan palsu) dan rilis beda-isi bernama sama ke
//     tujuan berbeda (setiap lari wajib memasang isi
//     unduhannya SENDIRI). Tarball dibuat besar (±3 MB
//     entropi) agar jendela tumpang-tindih unduh +
//     verifikasi lebar — pada model lama harness ini
//     menangkap tabrakannya.

func TestFase42InstallerUnduhPerLariTekstual(t *testing.T) {
	s := bacaInstaller(t)
	if !strings.Contains(s, `mktemp -d "/tmp/routex-unduh.`) {
		t.Error("direktori unduh per-lari (B-786) tidak ditemukan di installer")
	}
	if !strings.Contains(s, `curl -fsSL "$DOWNLOAD_URL" -o "$UNDUH_TARBALL"`) {
		t.Error("unduhan tarball belum masuk direktori per-lari (B-786)")
	}
	// Jalur bersama bernama tetap tidak boleh hidup lagi
	// dalam bentuk kode apa pun (unduh, verifikasi,
	// integritas, ekstrak, hapus).
	for _, pola := range []string{
		`"/tmp/${TARBALL_NAME}"`, `"/tmp/${TARBALL_NAME}.sha256"`,
		`(cd /tmp && sha256sum -c`,
	} {
		if strings.Contains(s, pola) {
			t.Errorf("installer masih memakai jalur unduh bersama %q (B-786)", pola)
		}
	}
}

// binerBesarBerversi: biner palsu berversi yang sama
// perilakunya dengan binerPalsuBerversi tetapi berbadan
// ±3 MB entropi (baris komentar pseudo-acak) agar jendela
// unduh + checksum harness konkurensi lebar.
func binerBesarBerversi(t *testing.T, versi, penanda string) []byte {
	t.Helper()
	var sb strings.Builder
	sb.WriteString("#!/bin/sh\n")
	sb.WriteString("if [ \"${1:-}\" = \"-version\" ]; then echo \"ai-gateway " + versi + " (commit uji, dibuat uji)\"; exit 0; fi\n")
	sb.WriteString("echo \"biner palsu " + penanda + "\"\n")
	r := rand.New(rand.NewSource(int64(len(penanda)*7919 + 17)))
	const huruf = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
	baris := make([]byte, 1000)
	for i := 0; i < 3000; i++ {
		for j := range baris {
			baris[j] = huruf[r.Intn(len(huruf))]
		}
		sb.WriteString("# ")
		sb.Write(baris)
		sb.WriteString("\n")
	}
	return []byte(sb.String())
}

type lariSegmen struct {
	keluar string
	err    error
}

// bangunDanJalankanSegmen menulis runner segmen rilis
// (pola Fase 41) untuk satu lari dan memulainya TANPA
// menunggu — pemanggil menjalankan beberapa lari
// bersamaan lalu memanen semuanya.
func bangunDanJalankanSegmen(t *testing.T, akar, dirRilis, dirPasang string) (*exec.Cmd, *strings.Builder) {
	t.Helper()
	dirSrc := filepath.Join(akar, "src")
	if err := os.MkdirAll(dirSrc, 0o755); err != nil {
		t.Fatalf("mkdir src: %v", err)
	}
	runner := "#!/usr/bin/env bash\nset -euo pipefail\n" +
		"INSTALL_DIR=" + kuotipShell(dirPasang) + "\n" +
		"SRC_DIR=" + kuotipShell(dirSrc) + "\n" +
		"RELEASE_TAG=\"v1.7.4\"\n" +
		"RELEASE_BASE_URL=" + kuotipShell("file://"+dirRilis) + "\n" +
		segmenRilisInstaller(t, bacaInstaller(t)) + "\n" +
		"echo \"HASIL_INSTALLED_FROM_RELEASE=$INSTALLED_FROM_RELEASE\"\n"
	jalurRunner := filepath.Join(akar, "segmen.sh")
	if err := os.WriteFile(jalurRunner, []byte(runner), 0o755); err != nil {
		t.Fatalf("menulis runner: %v", err)
	}
	cmd := exec.Command("bash", jalurRunner)
	var buf strings.Builder
	cmd.Stdout = &buf
	cmd.Stderr = &buf
	if err := cmd.Start(); err != nil {
		t.Fatalf("memulai segmen: %v", err)
	}
	return cmd, &buf
}

func siapkanRilis(t *testing.T, akar string, isiBiner []byte) string {
	t.Helper()
	arch := runtime.GOARCH
	namaTarball := "routex-v1.7.4-linux-" + arch + ".tar.gz"
	dirRilis := filepath.Join(akar, "rilis")
	if err := os.MkdirAll(dirRilis, 0o755); err != nil {
		t.Fatalf("mkdir rilis: %v", err)
	}
	tarball := tarballBerisiBiner(t, isiBiner)
	if err := os.WriteFile(filepath.Join(dirRilis, namaTarball), tarball, 0o644); err != nil {
		t.Fatalf("menulis tarball: %v", err)
	}
	isiSha := fmt.Sprintf("%x  %s\n", sha256.Sum256(tarball), namaTarball)
	if err := os.WriteFile(filepath.Join(dirRilis, namaTarball+".sha256"), []byte(isiSha), 0o644); err != nil {
		t.Fatalf("menulis .sha256: %v", err)
	}
	return dirRilis
}

func siapkanPasang(t *testing.T, akar string) string {
	t.Helper()
	dirPasang := filepath.Join(akar, "pasang")
	if err := os.MkdirAll(dirPasang, 0o755); err != nil {
		t.Fatalf("mkdir pasang: %v", err)
	}
	binerPalsuBerversi(t, filepath.Join(dirPasang, "ai-gateway"), "v1.7.3")
	return dirPasang
}

func sisaDirektoriUnduh(t *testing.T) []string {
	t.Helper()
	sisa, _ := filepath.Glob(filepath.Join(os.TempDir(), "routex-unduh.*"))
	return sisa
}

func TestFase42InstallerDuaPemasanganBersamaan(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("harness installer hanya untuk linux")
	}
	if _, err := exec.LookPath("bash"); err != nil {
		t.Skip("bash tidak tersedia")
	}
	shaHex := func(b []byte) string { return fmt.Sprintf("%x", sha256.Sum256(b)) }

	t.Run("rilis-identik-tujuan-sama", func(t *testing.T) {
		for iter := 0; iter < 5; iter++ {
			akar := t.TempDir()
			isi := binerBesarBerversi(t, "v1.7.4", "identik")
			dirRilis := siapkanRilis(t, filepath.Join(akar, "satu"), isi)
			dirPasang := siapkanPasang(t, filepath.Join(akar, "satu"))
			cmdA, bufA := bangunDanJalankanSegmen(t, filepath.Join(akar, "lariA"), dirRilis, dirPasang)
			cmdB, bufB := bangunDanJalankanSegmen(t, filepath.Join(akar, "lariB"), dirRilis, dirPasang)
			errA := cmdA.Wait()
			errB := cmdB.Wait()
			for sisi, lari := range map[string]lariSegmen{"A": {bufA.String(), errA}, "B": {bufB.String(), errB}} {
				if lari.err != nil {
					t.Fatalf("iterasi %d lari %s GAGAL (%v) atas rilis sah — kegagalan palsu konkurensi:\n%s", iter, sisi, lari.err, lari.keluar)
				}
				if strings.Contains(lari.keluar, "TIDAK COCOK") || strings.Contains(lari.keluar, "TIDAK UTUH") {
					t.Fatalf("iterasi %d lari %s memuat kegagalan integritas PALSU:\n%s", iter, sisi, lari.keluar)
				}
				if !strings.Contains(lari.keluar, "berhasil dipasang") {
					t.Fatalf("iterasi %d lari %s tidak melaporkan keberhasilan:\n%s", iter, sisi, lari.keluar)
				}
			}
			if got := shaHex(mustRead(t, filepath.Join(dirPasang, "ai-gateway"))); got != shaHex(isi) {
				t.Fatalf("iterasi %d: biner akhir bukan isi rilis (sha %s)", iter, got)
			}
			if sisa := sisaDirektoriUnduh(t); len(sisa) > 0 {
				t.Fatalf("iterasi %d: sisa direktori unduh tertinggal: %v", iter, sisa)
			}
		}
	})

	t.Run("rilis-beda-isi-tujuan-berbeda", func(t *testing.T) {
		for iter := 0; iter < 5; iter++ {
			akar := t.TempDir()
			isiA := binerBesarBerversi(t, "v1.7.4", "isi-AAA")
			isiB := binerBesarBerversi(t, "v1.7.4", "isi-BBB")
			dirRilisA := siapkanRilis(t, filepath.Join(akar, "sisiA"), isiA)
			dirRilisB := siapkanRilis(t, filepath.Join(akar, "sisiB"), isiB)
			dirPasangA := siapkanPasang(t, filepath.Join(akar, "sisiA"))
			dirPasangB := siapkanPasang(t, filepath.Join(akar, "sisiB"))
			cmdA, bufA := bangunDanJalankanSegmen(t, filepath.Join(akar, "lariA"), dirRilisA, dirPasangA)
			cmdB, bufB := bangunDanJalankanSegmen(t, filepath.Join(akar, "lariB"), dirRilisB, dirPasangB)
			errA := cmdA.Wait()
			errB := cmdB.Wait()
			if errA != nil || errB != nil {
				t.Fatalf("iterasi %d: lari gagal (A=%v, B=%v):\nA:\n%s\nB:\n%s", iter, errA, errB, bufA.String(), bufB.String())
			}
			if got := shaHex(mustRead(t, filepath.Join(dirPasangA, "ai-gateway"))); got != shaHex(isiA) {
				t.Fatalf("iterasi %d: tujuan A memasang isi BUKAN unduhannya sendiri (sha %s)", iter, got)
			}
			if got := shaHex(mustRead(t, filepath.Join(dirPasangB, "ai-gateway"))); got != shaHex(isiB) {
				t.Fatalf("iterasi %d: tujuan B memasang isi BUKAN unduhannya sendiri (sha %s)", iter, got)
			}
			if sisa := sisaDirektoriUnduh(t); len(sisa) > 0 {
				t.Fatalf("iterasi %d: sisa direktori unduh tertinggal: %v", iter, sisa)
			}
		}
	})
}
