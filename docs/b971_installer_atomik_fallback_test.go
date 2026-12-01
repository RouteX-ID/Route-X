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

// B-971 — cabang fallback kompilasi sumber §8 installer
// atomik, menyamai pola cabang rilis (B-778) dan cabang
// biner lokal (B-891). Cacatnya: cabang fallback menimpa
// tujuan DI TEMPAT lewat
// `install -m 755 ai-gateway "$INSTALL_DIR/ai-gateway"`
// — pada mesin live itu berisiko ETXTBSY dan biner
// setengah tertukar bila penimpaan gagal di tengah,
// sementara dua cabang lain di berkas yang sama sudah
// atomik. Perbaikannya: hasil `go build -o ai-gateway`
// di direktori sumber disalin ke direktori staging di
// dalam $INSTALL_DIR (filesystem yang sama), chmod di
// staging, lalu rename(2) lewat mv -f ke nama akhir;
// pada jalur gagal sebelum mv, biner lama utuh dan
// staging dibersihkan. Cap versi CAP_VERSI (dev-<sha>)
// dan baris go build itu sendiri TIDAK berubah.
//
// Dua lapis pengunci (pola B-891):
//  1. Tekstual: baris penimpaan langsung hilang dari
//     seluruh naskah; cabang fallback memuat staging +
//     cp + chmod + mv -f + rmdir dalam urutan itu,
//     sesudah baris go build dengan cap CAP_VERSI yang
//     dipertahankan persis.
//  2. Dinamis: sub-segmen penukaran atomik DIEKSTRAK
//     verbatim dari cabang fallback sungguhan dan
//     dijalankan dengan sabotase PATH — lari sukses
//     memasang byte-persis dengan izin 755; cp yang
//     gagal membatalkan dengan pesan bersuara, biner
//     lama utuh, staging bersih; mv yang gagal juga
//     menggagalkan lari dengan biner lama utuh.
//
// Batas jujur harness dinamis: yang dijalankan dinamis
// HANYA sub-segmen penukaran (staging→mv) hasil
// ekstraksi verbatim, dengan cwd di direktori sumber
// tiruan berisi berkas `ai-gateway` hasil "kompilasi"
// tiruan — persis keadaan cwd ($SRC_DIR) dan nama
// keluaran go build pada skrip sungguhan. Seluruh blok
// fallback (pemeriksaan toolchain, unduh Go, npm
// install/build, go build sungguhan) TIDAK dapat jujur
// dijalankan di sini: ia butuh jaringan, apt, dan
// toolchain penuh, dan baris-baris itu tidak diubah
// oleh perbaikan ini — keberadaan serta posisinya
// terhadap sub-segmen penukaran dikunci lapis tekstual.

// cabangFallbackKompilasiInstaller memotong cabang
// fallback kompilasi §8: dari baris
// `if [ "$INSTALLED_FROM_RELEASE" -eq 0 ]; then` sampai
// baris "fi" kolom-0 yang menutup cabangnya.
func cabangFallbackKompilasiInstaller(t *testing.T, skrip string) string {
	t.Helper()
	baris := strings.Split(skrip, "\n")
	mulai := -1
	for i, b := range baris {
		if b == `if [ "$INSTALLED_FROM_RELEASE" -eq 0 ]; then` {
			mulai = i
			break
		}
	}
	if mulai < 0 {
		t.Fatal("jangkar cabang fallback kompilasi tidak ditemukan di installer")
	}
	for j := mulai + 1; j < len(baris); j++ {
		if baris[j] == "fi" {
			return strings.Join(baris[mulai:j], "\n")
		}
	}
	t.Fatal("penutup cabang fallback kompilasi (fi kolom-0) tidak ditemukan")
	return ""
}

// segmenTukarFallbackInstaller memotong sub-segmen
// penukaran atomik di dalam cabang fallback: dari baris
// penetapan STAGE_DIR lewat mktemp sampai baris
// `rmdir "$STAGE_DIR"` yang mengikutinya.
func segmenTukarFallbackInstaller(t *testing.T, cab string) string {
	t.Helper()
	baris := strings.Split(cab, "\n")
	mulai := -1
	for i, b := range baris {
		if strings.HasPrefix(strings.TrimSpace(b), `STAGE_DIR="$(mktemp -d "$INSTALL_DIR/.routex-staging.`) {
			mulai = i
			break
		}
	}
	if mulai < 0 {
		t.Fatal("jangkar staging (mktemp) tidak ditemukan di cabang fallback — B-971")
	}
	for j := mulai + 1; j < len(baris); j++ {
		if strings.TrimSpace(baris[j]) == `rmdir "$STAGE_DIR"` {
			return strings.Join(baris[mulai:j+1], "\n")
		}
	}
	t.Fatal("penutup sub-segmen penukaran fallback (rmdir) tidak ditemukan — B-971")
	return ""
}

func TestB971InstallerAtomikFallbackTekstual(t *testing.T) {
	s := bacaInstaller(t)

	// Baris penimpaan langsung lama tidak boleh hidup
	// lagi di mana pun di dalam naskah.
	if strings.Contains(s, `install -m 755 ai-gateway "$INSTALL_DIR/ai-gateway"`) {
		t.Error("installer masih menimpa biner hasil kompilasi DI TEMPAT (install -m 755 langsung ke tujuan) — B-971")
	}

	cab := cabangFallbackKompilasiInstaller(t, s)
	// Tidak ada baris PERINTAH install -m 755 di cabang
	// ini (penyebutan di komentar penjelas bukan
	// perintah).
	for _, b := range strings.Split(cab, "\n") {
		if strings.HasPrefix(strings.TrimSpace(b), "install -m 755") {
			t.Error("cabang fallback kompilasi masih memakai perintah install -m 755 — B-971")
		}
	}

	// Cap versi dan baris kompilasi dipertahankan persis,
	// dan penukaran atomik berada SESUDAH kompilasi.
	// Baris ini diperbarui pada sapuan B-1738 (PR #47 ronde 2):
	// ldflags kini ikut meneruskan main.commit + main.builtAt
	// (CAP_KOMIT/CAP_WAKTU) agar diagnostics installer-native
	// tidak lagi melaporkan "none"/"unknown".
	idxBuild := strings.Index(cab, `CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w -X main.version=${CAP_VERSI} -X main.commit=${CAP_KOMIT} -X main.builtAt=${CAP_WAKTU}" -o ai-gateway ./cmd/ai-gateway`)
	if idxBuild < 0 {
		t.Error("baris go build dengan cap CAP_VERSI tidak ditemukan utuh di cabang fallback — B-971")
	}
	if !strings.Contains(cab, `CAP_VERSI="dev-$(git -c safe.directory="$SRC_DIR" -C "$SRC_DIR" rev-parse --short HEAD`) {
		t.Error("penetapan CAP_VERSI (dev-<sha>) tidak ditemukan utuh di cabang fallback — B-971")
	}

	langkah := []string{
		`mktemp -d "$INSTALL_DIR/.routex-staging.`,
		`cp "ai-gateway" "$STAGE_DIR/ai-gateway"`,
		`chmod 755 "$STAGE_DIR/ai-gateway"`,
		`mv -f "$STAGE_DIR/ai-gateway" "$INSTALL_DIR/ai-gateway"`,
		`rmdir "$STAGE_DIR"`,
	}
	sebelum := idxBuild
	for _, l := range langkah {
		idx := strings.Index(cab, l)
		if idx < 0 {
			t.Errorf("langkah %q tidak ditemukan di cabang fallback kompilasi — B-971", l)
			continue
		}
		if idx < sebelum {
			t.Errorf("langkah %q berada di luar urutan build→staging→salin→chmod→mv→rmdir — B-971", l)
		}
		sebelum = idx
	}
	// Jalur gagal sebelum mv membersihkan staging secara
	// eksplisit dan membatalkan dengan pesan yang menyebut
	// biner terpasang tidak disentuh (disiplin cabang lain).
	if !strings.Contains(cab, `rm -rf "$STAGE_DIR"`) {
		t.Error("pembersihan staging pada jalur gagal (rm -rf \"$STAGE_DIR\") tidak ditemukan di cabang fallback — B-971")
	}
	if !strings.Contains(cab, "biner yang terpasang tidak disentuh") {
		t.Error("pesan batal yang menyebut biner terpasang tidak disentuh tidak ditemukan di cabang fallback — B-971")
	}
}

func TestB971InstallerSabotaseFallback(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("harness installer hanya untuk linux")
	}
	if _, err := exec.LookPath("bash"); err != nil {
		t.Skip("bash tidak tersedia")
	}
	segmen := segmenTukarFallbackInstaller(t, cabangFallbackKompilasiInstaller(t, bacaInstaller(t)))
	shaHex := func(b []byte) string { return fmt.Sprintf("%x", sha256.Sum256(b)) }

	// jalankan menyiapkan pohon buang (biner lama
	// terpasang + berkas ai-gateway "hasil kompilasi" di
	// direktori sumber) lalu menjalankan sub-segmen
	// penukaran sungguhan dengan cwd di direktori sumber
	// — keadaan yang sama dengan skrip sungguhan sesudah
	// `cd "$SRC_DIR"` dan go build. sabotase menamai
	// perintah PATH yang digagalkan ("" = tanpa sabotase).
	jalankan := func(t *testing.T, sabotase string) (string, error, string, string) {
		t.Helper()
		akar := t.TempDir()
		dirSrc := filepath.Join(akar, "src")
		dirPasang := filepath.Join(akar, "pasang")
		for _, d := range []string{dirSrc, dirPasang} {
			if err := os.MkdirAll(d, 0o755); err != nil {
				t.Fatalf("mkdir %s: %v", d, err)
			}
		}
		binerPalsuBerversi(t, filepath.Join(dirSrc, "ai-gateway"), "v9.9.9-fallback")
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
			"cd " + kuotipShell(dirSrc) + "\n" +
			segmen + "\n"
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
			t.Fatalf("sub-segmen gagal padahal penukaran fallback sehat: %v\n%s", err, keluar)
		}
		terpasang := mustRead(t, filepath.Join(dirPasang, "ai-gateway"))
		if !strings.Contains(string(terpasang), "v9.9.9-fallback") {
			t.Errorf("biner terpasang bukan biner hasil kompilasi baru:\n%s", terpasang)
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
			t.Fatalf("sub-segmen SUKSES padahal cp digagalkan — kegagalan ditelan senyap:\n%s", keluar)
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
			t.Fatalf("sub-segmen SUKSES padahal mv digagalkan — kegagalan ditelan senyap:\n%s", keluar)
		}
		if shaKini := shaHex(mustRead(t, filepath.Join(dirPasang, "ai-gateway"))); shaKini != shaLama {
			t.Errorf("biner lama BERUBAH pada jalur gagal mv (sha %s -> %s)", shaLama, shaKini)
		}
	})
}
