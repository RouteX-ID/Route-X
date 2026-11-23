package docs_test

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"fmt"
	"math/rand"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// FASE 43 — MR-C: direktori unduh toolchain Go PER-LARI
// (B-790). Segmen fallback toolchain versi lama mengunduh
// ke "/tmp/${GO_TARBALL}" — permukaan bersama KEDUA
// installer (pola B-786 yang sama yang sudah ditutup di
// segmen rilis): W5 PB#30 membuktikan atas segmen
// sungguhan kegagalan checksum palsu 2/3 (isi identik)
// dan 10/10 (isi berbeda), plus TOCTOU — satu lari keluar
// 0 mengklaim "Checksum terverifikasi" sambil mengekstrak
// berkas yang ditulis ulang lari lain di antara verifikasi
// dan ekstrak. Kini unduh + verifikasi + ekstrak membaca
// berkas yang sama di direktori mktemp privat per lari;
// celah tertutup oleh konstruksi. Dua lapis pengunci:
//  1. Tekstual: direktori unduh toolchain per-lari ada;
//     jalur /tmp bernama tetap untuk tarball Go hilang.
//  2. Dinamis (pola harness W5): DUA proses segmen
//     toolchain sungguhan dijalankan BERSAMAAN — isi
//     identik (kedua lari wajib sukses, nol kegagalan
//     palsu) dan isi berbeda bernama sama (setiap lari
//     wajib mengekstrak isi unduhannya SENDIRI); plus
//     skenario tulis-ulang: proses lain mengotori jalur
//     lama bersama selama lari berjalan — lari tidak
//     boleh terpengaruh sama sekali.

func TestFase43InstallerToolchainPerLariTekstual(t *testing.T) {
	s := bacaInstaller(t)
	if !strings.Contains(s, `mktemp -d "/tmp/routex-go-unduh.`) {
		t.Error("direktori unduh toolchain per-lari (B-790) tidak ditemukan di installer")
	}
	if !strings.Contains(s, `wget -q "https://dl.google.com/go/${GO_TARBALL}" -O "${GO_UNDUH_DIR}/${GO_TARBALL}"`) {
		t.Error("unduhan tarball Go belum masuk direktori per-lari (B-790)")
	}
	// Bentuk ekstrak berubah di Fase 44 (B-795): ekstrak
	// kini ke direktori staging per-lari, BUKAN langsung
	// ke /usr/local — lihat TestFase44InstallerToolchain*.
	if !strings.Contains(s, `tar -C "${GO_STAGING_DIR}" -xzf "${GO_UNDUH_DIR}/${GO_TARBALL}"`) {
		t.Error("ekstrak tarball Go belum membaca direktori per-lari (B-790/B-795)")
	}
	if !strings.Contains(s, `mv "${GO_STAGING_DIR}/go" /usr/local/go`) {
		t.Error("penukaran toolchain hasil ekstrak staging belum ada (B-795)")
	}
	for _, pola := range []string{
		`"/tmp/${GO_TARBALL}"`, `"/tmp/${GO_TARBALL}.sha256"`,
	} {
		if strings.Contains(s, pola) {
			t.Errorf("installer masih memakai jalur unduh toolchain bersama %q (B-790)", pola)
		}
	}
	// Pengunci B-721 tidak melemah: verifikasi sha256 resmi
	// sebelum ekstrak tetap ada.
	if !strings.Contains(s, "GO_TARBALL}.sha256") || !strings.Contains(s, "GO_SHA_TERBIT") {
		t.Error("verifikasi sha256 tarball Go (B-721) hilang dari installer")
	}
}

// segmenToolchainInstaller memotong segmen unduh toolchain
// sungguhan dari installer: dari penetapan GO_TARBALL
// sampai penetapan PATH sesudah penukaran toolchain
// (bentuk segmen diperbarui Fase 44, B-795: ekstrak ke
// staging + trap pembersihan + rename ke /usr/local/go).
func segmenToolchainInstaller(t *testing.T, skrip string) string {
	t.Helper()
	baris := strings.Split(skrip, "\n")
	mulai := -1
	for i, b := range baris {
		if strings.Contains(b, `GO_TARBALL="go${GO_VERSION}`) {
			mulai = i
			break
		}
	}
	if mulai < 0 {
		t.Fatal("jangkar segmen toolchain GO_TARBALL tidak ditemukan di installer")
	}
	for j := mulai + 1; j < len(baris); j++ {
		if strings.Contains(baris[j], `export PATH="/usr/local/go/bin:$PATH"`) {
			seg := strings.Join(baris[mulai:j+1], "\n")
			if !strings.Contains(seg, "Checksum SHA-256 tarball Go terverifikasi") ||
				!strings.Contains(seg, "GO_UNDUH_DIR") ||
				!strings.Contains(seg, `tar -C "${GO_STAGING_DIR}" -xzf`) ||
				!strings.Contains(seg, `mv "${GO_STAGING_DIR}/go" /usr/local/go`) {
				t.Fatalf("segmen toolchain yang terpotong tidak utuh:\n%s", seg)
			}
			return seg
		}
	}
	t.Fatal("baris penutup segmen toolchain tidak ditemukan")
	return ""
}

// tarballGoPalsu membangun tarball Go tiruan: direktori
// go/ berisi berkas PENANDA berpenanda lari + ±3 MB
// entropi pengisi agar jendela unduh harness lebar.
// Mengembalikan isi tarball dan nama berkasnya.
func tarballGoPalsu(t *testing.T, penanda string) ([]byte, string) {
	t.Helper()
	nama := "go1.27.3.linux-amd64.tar.gz"
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gz)
	tulisMode := func(namaBerkas string, isi []byte, mode int64) {
		if err := tw.WriteHeader(&tar.Header{Name: namaBerkas, Mode: mode, Size: int64(len(isi))}); err != nil {
			t.Fatalf("header tar %s: %v", namaBerkas, err)
		}
		if _, err := tw.Write(isi); err != nil {
			t.Fatalf("isi tar %s: %v", namaBerkas, err)
		}
	}
	tulis := func(namaBerkas string, isi []byte) {
		tulisMode(namaBerkas, isi, 0o644)
	}
	tulis("go/PENANDA", []byte("toolchain-milik-"+penanda+"\n"))
	// B-795 (Fase 44): segmen membuktikan keutuhan hasil
	// ekstrak lewat biner go yang dapat dieksekusi —
	// tarball tiruan wajib memuatnya.
	tulisMode("go/bin/go", []byte("#!/bin/sh\necho go-tiruan\n"), 0o755)
	r := rand.New(rand.NewSource(int64(len(penanda)*104729 + 7)))
	pengisi := make([]byte, 3*1024*1024)
	for i := range pengisi {
		pengisi[i] = byte(r.Intn(256))
	}
	tulis("go/pengisi.bin", pengisi)
	if err := tw.Close(); err != nil {
		t.Fatalf("tutup tar: %v", err)
	}
	if err := gz.Close(); err != nil {
		t.Fatalf("tutup gzip: %v", err)
	}
	return buf.Bytes(), nama
}

// tulisServerGoPalsu menyiapkan direktori "server" lokal
// berisi tarball + berkas .sha256 resminya.
func tulisServerGoPalsu(t *testing.T, dir, penanda string) string {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("mkdir server: %v", err)
	}
	isi, nama := tarballGoPalsu(t, penanda)
	if err := os.WriteFile(filepath.Join(dir, nama), isi, 0o644); err != nil {
		t.Fatalf("tulis tarball server: %v", err)
	}
	jumlah := sha256.Sum256(isi)
	sha := fmt.Sprintf("%x  %s\n", jumlah, nama)
	if err := os.WriteFile(filepath.Join(dir, nama+".sha256"), []byte(sha), 0o644); err != nil {
		t.Fatalf("tulis sha server: %v", err)
	}
	return nama
}

// shimWgetLambat menulis wget tiruan yang menyalin berkas
// dari SERVER_DIR lokal secara berpotong dengan jeda —
// jendela tumpang-tindih unduh antar lari dibuat lebar
// agar tabrakan model lama tertangkap harness ini.
func shimWgetLambat(t *testing.T, dir string) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("mkdir shim: %v", err)
	}
	skrip := `#!/usr/bin/env bash
out=""; url=""
while [ $# -gt 0 ]; do
  case "$1" in
    -O) out="$2"; shift 2 ;;
    http*://*) url="$1"; shift ;;
    *) shift ;;
  esac
done
src="${SERVER_DIR}/$(basename "$url")"
: > "$out"
total=$(stat -c %s "$src"); pos=0
while [ $pos -lt $total ]; do
  dd if="$src" of="$out" bs=65536 skip=$((pos/65536)) seek=$((pos/65536)) count=1 conv=notrunc status=none
  pos=$((pos+65536)); sleep 0.02
done
`
	if err := os.WriteFile(filepath.Join(dir, "wget"), []byte(skrip), 0o755); err != nil {
		t.Fatalf("tulis shim wget: %v", err)
	}
}

type lariToolchain struct {
	keluar  string
	err     error
	prefix  string
	penanda string
}

// bangunDanJalankanToolchain menulis runner segmen
// toolchain sungguhan untuk satu lari (prefix /usr/local
// dialihkan ke direktori per-lari; /tmp tetap bersama) dan
// memulainya TANPA menunggu.
func bangunDanJalankanToolchain(t *testing.T, akar, dirServer, dirShim string) (*exec.Cmd, *strings.Builder, string) {
	t.Helper()
	if err := os.MkdirAll(akar, 0o755); err != nil {
		t.Fatalf("mkdir akar lari: %v", err)
	}
	prefix := filepath.Join(akar, "usr-local")
	// Padanan /usr/local mesin sungguhan: direktori tujuan
	// ekstrak memang sudah ada sebelum installer berjalan.
	if err := os.MkdirAll(prefix, 0o755); err != nil {
		t.Fatalf("mkdir prefix ekstrak: %v", err)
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
	if err := cmd.Start(); err != nil {
		t.Fatalf("memulai lari toolchain: %v", err)
	}
	return cmd, &buf, prefix
}

func panenToolchain(t *testing.T, cmd *exec.Cmd, buf *strings.Builder, prefix, penanda string) lariToolchain {
	t.Helper()
	err := cmd.Wait()
	return lariToolchain{keluar: buf.String(), err: err, prefix: prefix, penanda: penanda}
}

func nilaiLariToolchain(t *testing.T, l lariToolchain) {
	t.Helper()
	if l.err != nil {
		t.Errorf("lari %s gagal (mau sukses): %v\nkeluaran:\n%s", l.penanda, l.err, l.keluar)
		return
	}
	if strings.Contains(l.keluar, "TIDAK COCOK") {
		t.Errorf("lari %s mengalami kegagalan checksum PALSU:\n%s", l.penanda, l.keluar)
	}
	if !strings.Contains(l.keluar, "Checksum SHA-256 tarball Go terverifikasi") {
		t.Errorf("lari %s tidak mencapai verifikasi checksum:\n%s", l.penanda, l.keluar)
	}
	mau := "PENANDA_AKHIR=toolchain-milik-" + l.penanda
	if !strings.Contains(l.keluar, mau) {
		t.Errorf("lari %s mengekstrak isi yang BUKAN unduhannya sendiri (mau %q):\n%s", l.penanda, mau, l.keluar)
	}
}

func TestFase43InstallerToolchainBersamaan(t *testing.T) {
	akarDasar := t.TempDir()
	dirShim := filepath.Join(akarDasar, "shim")
	shimWgetLambat(t, dirShim)

	t.Run("isi-identik-dua-lari", func(t *testing.T) {
		dirServer := filepath.Join(akarDasar, "server-sama")
		tulisServerGoPalsu(t, dirServer, "sama")
		cmd1, buf1, prefix1 := bangunDanJalankanToolchain(t, filepath.Join(akarDasar, "lari-1"), dirServer, dirShim)
		cmd2, buf2, prefix2 := bangunDanJalankanToolchain(t, filepath.Join(akarDasar, "lari-2"), dirServer, dirShim)
		nilaiLariToolchain(t, panenToolchain(t, cmd1, buf1, prefix1, "sama"))
		nilaiLariToolchain(t, panenToolchain(t, cmd2, buf2, prefix2, "sama"))
	})

	t.Run("isi-berbeda-dua-lari", func(t *testing.T) {
		dirServerA := filepath.Join(akarDasar, "server-a")
		dirServerB := filepath.Join(akarDasar, "server-b")
		tulisServerGoPalsu(t, dirServerA, "alpha")
		tulisServerGoPalsu(t, dirServerB, "beta")
		cmdA, bufA, prefixA := bangunDanJalankanToolchain(t, filepath.Join(akarDasar, "lari-a"), dirServerA, dirShim)
		cmdB, bufB, prefixB := bangunDanJalankanToolchain(t, filepath.Join(akarDasar, "lari-b"), dirServerB, dirShim)
		nilaiLariToolchain(t, panenToolchain(t, cmdA, bufA, prefixA, "alpha"))
		nilaiLariToolchain(t, panenToolchain(t, cmdB, bufB, prefixB, "beta"))
	})

	// Skenario tulis-ulang verifikasi↔ekstrak model lama:
	// selama satu lari berjalan, proses lain terus
	// mengotori jalur bersama LAMA — pada konstruksi baru
	// lari tidak membaca jalur itu sama sekali, jadi
	// pengotoran tidak boleh berpengaruh.
	t.Run("jalur-lama-dikotori-tidak-berpengaruh", func(t *testing.T) {
		dirServer := filepath.Join(akarDasar, "server-kotor")
		nama := tulisServerGoPalsu(t, dirServer, "bersih")
		jalurLama := filepath.Join("/tmp", nama)
		berhenti := make(chan struct{})
		selesaiMengotori := make(chan struct{})
		go func() {
			defer close(selesaiMengotori)
			for {
				select {
				case <-berhenti:
					return
				default:
					_ = os.WriteFile(jalurLama, []byte("isi-kotor-proses-lain"), 0o644)
					time.Sleep(5 * time.Millisecond)
				}
			}
		}()
		defer func() {
			close(berhenti)
			<-selesaiMengotori
			_ = os.Remove(jalurLama)
		}()
		cmd, buf, prefix := bangunDanJalankanToolchain(t, filepath.Join(akarDasar, "lari-kotor"), dirServer, dirShim)
		nilaiLariToolchain(t, panenToolchain(t, cmd, buf, prefix, "bersih"))
	})
}
