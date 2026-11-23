package docs_test

import (
	"crypto/sha256"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// B-891 — cabang biner LOKAL §8 installer atomik, menyamai
// pola cabang unduh rilis (B-778). Cacatnya: cabang lokal
// menimpa tujuan DI TEMPAT lewat
// `install -m 755 "$SRC_DIR/bin/ai-gateway" "$INSTALL_DIR/ai-gateway"`
// — pada mesin live itu berisiko ETXTBSY dan biner setengah
// tertukar, sementara cabang rilis di berkas yang sama sudah
// atomik sejak Fase 41. Perbaikannya: salin ke direktori
// staging di dalam $INSTALL_DIR (filesystem yang sama),
// chmod di staging, lalu rename(2) lewat mv -f ke nama akhir;
// pada jalur gagal sebelum mv, biner lama utuh dan staging
// dibersihkan. Pemeriksaan downgrade B-779 SENGAJA tidak
// ditambahkan ke cabang ini: biner lokal adalah biner yang
// dibangun operator sendiri dari checkout-nya.
//
// Dua lapis pengunci (pola fase41/b877):
//  1. Tekstual: baris penimpaan langsung hilang dari seluruh
//     naskah; cabang lokal memuat staging + cp + chmod +
//     mv -f + rmdir dalam urutan itu, dan INSTALLED_FROM_RELEASE=1
//     tetap ter-set di cabang ini.
//  2. Dinamis: segmen §8 sungguhan (ekstraksi yang sama
//     dengan pengunci fase41) dijalankan lewat cabang lokal
//     dengan sabotase PATH — lari sukses memasang byte-persis
//     dengan izin 755; cp yang gagal membatalkan dengan pesan
//     bersuara, biner lama utuh, staging bersih; mv yang
//     gagal juga menggagalkan lari dengan biner lama utuh.

// cabangLokalInstaller memotong cabang biner lokal §8: dari
// baris `if [ -f "$SRC_DIR/bin/ai-gateway" ]; then` sampai
// baris "else" kolom-0 yang menutup cabangnya.
func cabangLokalInstaller(t *testing.T, skrip string) string {
	t.Helper()
	baris := strings.Split(skrip, "\n")
	mulai := -1
	for i, b := range baris {
		if b == `if [ -f "$SRC_DIR/bin/ai-gateway" ]; then` {
			mulai = i
			break
		}
	}
	if mulai < 0 {
		t.Fatal("jangkar cabang biner lokal tidak ditemukan di installer")
	}
	for j := mulai + 1; j < len(baris); j++ {
		if baris[j] == "else" {
			return strings.Join(baris[mulai:j], "\n")
		}
	}
	t.Fatal("penutup cabang biner lokal (else kolom-0) tidak ditemukan")
	return ""
}

func TestB891InstallerAtomikLokalTekstual(t *testing.T) {
	s := bacaInstaller(t)

	// Baris penimpaan langsung lama tidak boleh hidup lagi
	// di mana pun di dalam naskah.
	if strings.Contains(s, `install -m 755 "$SRC_DIR/bin/ai-gateway" "$INSTALL_DIR/ai-gateway"`) {
		t.Error("installer masih menimpa biner lokal DI TEMPAT (install -m 755 langsung ke tujuan) — B-891")
	}

	cab := cabangLokalInstaller(t, s)
	// Tidak ada baris PERINTAH install -m 755 di cabang ini
	// (penyebutan di komentar penjelas bukan perintah).
	for _, b := range strings.Split(cab, "\n") {
		if strings.HasPrefix(strings.TrimSpace(b), "install -m 755") {
			t.Error("cabang biner lokal masih memakai perintah install -m 755 — B-891")
		}
	}
	langkah := []string{
		`mktemp -d "$INSTALL_DIR/.routex-staging.`,
		`cp "$SRC_DIR/bin/ai-gateway" "$STAGE_DIR/ai-gateway"`,
		`chmod 755 "$STAGE_DIR/ai-gateway"`,
		`mv -f "$STAGE_DIR/ai-gateway" "$INSTALL_DIR/ai-gateway"`,
		`rmdir "$STAGE_DIR"`,
		"INSTALLED_FROM_RELEASE=1",
	}
	sebelum := -1
	for _, l := range langkah {
		idx := strings.Index(cab, l)
		if idx < 0 {
			t.Errorf("langkah %q tidak ditemukan di cabang biner lokal — B-891", l)
			continue
		}
		if idx < sebelum {
			t.Errorf("langkah %q berada di luar urutan staging→salin→chmod→mv→rmdir→tanda — B-891", l)
		}
		sebelum = idx
	}
	// Jalur gagal sebelum mv membersihkan staging secara
	// eksplisit (disiplin cabang rilis).
	if !strings.Contains(cab, `rm -rf "$STAGE_DIR"`) {
		t.Error("pembersihan staging pada jalur gagal (rm -rf \"$STAGE_DIR\") tidak ditemukan di cabang biner lokal — B-891")
	}
}

// shimPerintahGagal menulis perintah tiruan yang selalu
// keluar 1 ke dir — sabotase PATH untuk harness dinamis.
func shimPerintahGagal(t *testing.T, dir, nama string) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("mkdir shim: %v", err)
	}
	isi := "#!/bin/sh\n# Sabotase uji B-891: perintah ini selalu gagal.\nexit 1\n"
	if err := os.WriteFile(filepath.Join(dir, nama), []byte(isi), 0o755); err != nil {
		t.Fatalf("tulis shim %s: %v", nama, err)
	}
}

func TestB891InstallerSabotaseLokal(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("harness installer hanya untuk linux")
	}
	if _, err := exec.LookPath("bash"); err != nil {
		t.Skip("bash tidak tersedia")
	}
	segmen := segmenRilisInstaller(t, bacaInstaller(t))
	shaHex := func(b []byte) string { return fmt.Sprintf("%x", sha256.Sum256(b)) }

	// jalankan menyiapkan pohon buang (biner lama terpasang +
	// biner lokal baru di SRC_DIR/bin) lalu menjalankan segmen
	// §8 sungguhan; sabotase menamai perintah PATH yang digagalkan
	// ("" = tanpa sabotase).
	jalankan := func(t *testing.T, sabotase string) (string, error, string, string) {
		t.Helper()
		akar := t.TempDir()
		dirSrc := filepath.Join(akar, "src")
		dirPasang := filepath.Join(akar, "pasang")
		for _, d := range []string{filepath.Join(dirSrc, "bin"), dirPasang} {
			if err := os.MkdirAll(d, 0o755); err != nil {
				t.Fatalf("mkdir %s: %v", d, err)
			}
		}
		binerPalsuBerversi(t, filepath.Join(dirSrc, "bin", "ai-gateway"), "v9.9.9-lokal")
		binerPalsuBerversi(t, filepath.Join(dirPasang, "ai-gateway"), "v1.8.0")
		shaLama := shaHex(mustRead(t, filepath.Join(dirPasang, "ai-gateway")))

		path := "/usr/bin:/bin"
		if sabotase != "" {
			dirShim := filepath.Join(akar, "shim")
			shimPerintahGagal(t, dirShim, sabotase)
			path = dirShim + ":" + path
		}
		runner := "#!/usr/bin/env bash\nset -euo pipefail\n" +
			"INSTALL_DIR=" + kuotipShell(dirPasang) + "\n" +
			"SRC_DIR=" + kuotipShell(dirSrc) + "\n" +
			"RELEASE_TAG=\"v1.8.0\"\n" +
			segmen + "\n" +
			"echo \"HASIL_INSTALLED_FROM_RELEASE=$INSTALLED_FROM_RELEASE\"\n"
		jalurRunner := filepath.Join(akar, "segmen.sh")
		if err := os.WriteFile(jalurRunner, []byte(runner), 0o755); err != nil {
			t.Fatalf("menulis runner: %v", err)
		}
		cmd := exec.Command("bash", jalurRunner)
		cmd.Env = append(os.Environ(), "PATH="+path)
		keluar, err := cmd.CombinedOutput()
		return string(keluar), err, shaLama, dirPasang
	}

	t.Run("sukses-memasang-atomik", func(t *testing.T) {
		keluar, err, _, dirPasang := jalankan(t, "")
		if err != nil {
			t.Fatalf("segmen gagal padahal cabang lokal sehat: %v\n%s", err, keluar)
		}
		if !strings.Contains(keluar, "HASIL_INSTALLED_FROM_RELEASE=1") {
			t.Errorf("tanda INSTALLED_FROM_RELEASE=1 tidak ter-set oleh cabang lokal:\n%s", keluar)
		}
		terpasang := mustRead(t, filepath.Join(dirPasang, "ai-gateway"))
		if !strings.Contains(string(terpasang), "v9.9.9-lokal") {
			t.Errorf("biner terpasang bukan biner lokal baru:\n%s", terpasang)
		}
		info, e := os.Stat(filepath.Join(dirPasang, "ai-gateway"))
		if e != nil {
			t.Fatalf("stat biner terpasang: %v", e)
		}
		if info.Mode().Perm() != 0o755 {
			t.Errorf("izin biner terpasang %v, mau 0755", info.Mode().Perm())
		}
		sisa, _ := filepath.Glob(filepath.Join(dirPasang, ".routex-staging.*"))
		if len(sisa) > 0 {
			t.Errorf("sisa direktori staging tertinggal: %v", sisa)
		}
	})

	t.Run("cp-gagal-biner-lama-utuh", func(t *testing.T) {
		keluar, err, shaLama, dirPasang := jalankan(t, "cp")
		if err == nil {
			t.Fatalf("segmen SUKSES padahal cp digagalkan — kegagalan ditelan senyap:\n%s", keluar)
		}
		if !strings.Contains(keluar, "tidak disentuh") {
			t.Errorf("pesan batal yang menyebut biner lama tidak disentuh tidak tercetak:\n%s", keluar)
		}
		if shaKini := shaHex(mustRead(t, filepath.Join(dirPasang, "ai-gateway"))); shaKini != shaLama {
			t.Errorf("biner lama BERUBAH pada jalur gagal cp (sha %s -> %s)", shaLama, shaKini)
		}
		sisa, _ := filepath.Glob(filepath.Join(dirPasang, ".routex-staging.*"))
		if len(sisa) > 0 {
			t.Errorf("sisa direktori staging tertinggal pada jalur gagal cp: %v", sisa)
		}
	})

	t.Run("mv-gagal-biner-lama-utuh", func(t *testing.T) {
		keluar, err, shaLama, dirPasang := jalankan(t, "mv")
		if err == nil {
			t.Fatalf("segmen SUKSES padahal mv digagalkan — kegagalan ditelan senyap:\n%s", keluar)
		}
		if shaKini := shaHex(mustRead(t, filepath.Join(dirPasang, "ai-gateway"))); shaKini != shaLama {
			t.Errorf("biner lama BERUBAH pada jalur gagal mv (sha %s -> %s)", shaLama, shaKini)
		}
	})
}
