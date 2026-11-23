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
	"runtime"
	"strings"
	"testing"
)

// FASE 41 — MR-C: pemasangan biner rilis installer ATOMIK
// (B-778) + penolakan downgrade senyap (B-779 separuh a).
// Dua lapis pengunci:
//  1. Tekstual: mekanisme staging/rename/gerbang ada di
//     skrip dan ekstraksi langsung ke INSTALL_DIR hilang.
//  2. Dinamis (pola harness sabotase W5 PB#28, kini sebagai
//     test repo): segmen pemasangan rilis §8 DIEKSTRAK dari
//     install-native.sh sungguhan dan dijalankan utuh
//     terhadap server rilis lokal (file://) + biner palsu
//     berversi — unduhan terpotong/korup pada cabang tanpa
//     verifikasi (kini hanya lewat penanda B-798), checksum
//     salah, downgrade dengan dan tanpa penanda, upgrade
//     normal, serta semantik B-798 untuk .sha256 yang hilang:
//     ABORT sebagai bawaan dengan biner lama utuh, dan
//     pemasangan hanya berjalan lewat penanda eksplisit
//     ROUTEX_ALLOW_UNVERIFIED=1 dengan peringatan yang
//     menyebut penandanya.

// segmenRilisInstaller memotong segmen pemasangan biner
// rilis dari skrip sungguhan: dari baris
// "INSTALLED_FROM_RELEASE=0" sampai "fi" kolom-0 pertama
// sesudahnya (penutup if terluar segmen itu).
func segmenRilisInstaller(t *testing.T, skrip string) string {
	t.Helper()
	baris := strings.Split(skrip, "\n")
	mulai := -1
	for i, b := range baris {
		if b == "INSTALLED_FROM_RELEASE=0" {
			mulai = i
			break
		}
	}
	if mulai < 0 {
		t.Fatal("jangkar segmen rilis INSTALLED_FROM_RELEASE=0 tidak ditemukan di installer")
	}
	for j := mulai + 1; j < len(baris); j++ {
		if baris[j] == "fi" {
			seg := strings.Join(baris[mulai:j+1], "\n")
			if !strings.Contains(seg, "berhasil dipasang") || !strings.Contains(seg, "INSTALLED_FROM_RELEASE=1") {
				t.Fatalf("segmen rilis yang terpotong tidak memuat jalur sukses penuh:\n%s", seg)
			}
			return seg
		}
	}
	t.Fatal("penutup segmen rilis (fi kolom-0) tidak ditemukan")
	return ""
}

func TestFase41InstallerAtomikTekstual(t *testing.T) {
	s := bacaInstaller(t)

	// B-778: staging di dalam INSTALL_DIR + uji integritas
	// arsip + pertukaran rename; ekstraksi langsung ke
	// INSTALL_DIR tidak boleh hidup lagi.
	if !strings.Contains(s, `mktemp -d "$INSTALL_DIR/.routex-staging.`) {
		t.Error("direktori staging atomik (B-778) tidak ditemukan di installer")
	}
	if !strings.Contains(s, "tar -tzf") {
		t.Error("uji integritas arsip tar -tzf (B-778) tidak ditemukan di installer")
	}
	if !strings.Contains(s, `mv -f "$STAGE_DIR/ai-gateway" "$INSTALL_DIR/ai-gateway"`) {
		t.Error("pertukaran atomik mv dari staging (B-778) tidak ditemukan di installer")
	}
	if strings.Contains(s, `tar -xzf "/tmp/${TARBALL_NAME}" -C "$INSTALL_DIR"`) {
		t.Error("installer masih mengekstrak tarball LANGSUNG ke INSTALL_DIR (B-778)")
	}
	// B-779: penolakan downgrade + penanda eksplisitnya.
	if !strings.Contains(s, "DOWNGRADE DITOLAK") {
		t.Error("pesan penolakan downgrade (B-779) tidak ditemukan di installer")
	}
	if !strings.Contains(s, "ROUTEX_ALLOW_DOWNGRADE") {
		t.Error("penanda eksplisit ROUTEX_ALLOW_DOWNGRADE (B-779) tidak ditemukan di installer")
	}
	// Pengunci lama tidak melemah: verifikasi checksum sisi
	// rilis tetap membatalkan instalasi.
	if !strings.Contains(s, "Checksum tarball rilis TIDAK COCOK") {
		t.Error("gerbang checksum sisi rilis (B-720-era) hilang dari installer")
	}
	// B-798: .sha256 yang hilang membatalkan instalasi
	// sebagai bawaan; pemasangan tanpa verifikasi hanya
	// lewat penanda eksplisit, dan perilaku lama (peringatan
	// keras lalu lanjut senyap) tidak boleh hidup lagi.
	if !strings.Contains(s, "ROUTEX_ALLOW_UNVERIFIED") {
		t.Error("penanda eksplisit ROUTEX_ALLOW_UNVERIFIED (B-798) tidak ditemukan di installer")
	}
	if !strings.Contains(s, "TIDAK TERSEDIA") || !strings.Contains(s, "instalasi dibatalkan; biner yang terpasang tidak disentuh") {
		t.Error("pesan abort ketiadaan .sha256 (B-798) tidak ditemukan di installer")
	}
	if strings.Contains(s, "PERINGATAN KERAS") {
		t.Error("installer masih memakai cabang PERINGATAN KERAS tanpa .sha256 (perilaku lama B-798)")
	}
}

// binerPalsuBerversi menulis biner skrip tiruan yang
// menjawab -version dengan string versi persis format
// biner sungguhan ("ai-gateway vX.Y.Z (commit …, dibuat …)").
func binerPalsuBerversi(t *testing.T, jalur, versi string) {
	t.Helper()
	isi := "#!/bin/sh\n" +
		"if [ \"${1:-}\" = \"-version\" ]; then echo \"ai-gateway " + versi + " (commit uji, dibuat uji)\"; exit 0; fi\n" +
		"echo \"biner palsu " + versi + "\"\n"
	if err := os.WriteFile(jalur, []byte(isi), 0o755); err != nil {
		t.Fatalf("menulis biner palsu: %v", err)
	}
}

func tarballBerisiBiner(t *testing.T, isiBiner []byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gz)
	if err := tw.WriteHeader(&tar.Header{Name: "ai-gateway", Mode: 0o755, Size: int64(len(isiBiner))}); err != nil {
		t.Fatalf("header tar: %v", err)
	}
	if _, err := tw.Write(isiBiner); err != nil {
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

func TestFase41InstallerSabotaseRilis(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("harness installer hanya untuk linux")
	}
	if _, err := exec.LookPath("bash"); err != nil {
		t.Skip("bash tidak tersedia")
	}
	segmen := segmenRilisInstaller(t, bacaInstaller(t))
	arch := runtime.GOARCH // amd64/arm64 — pemetaan installer sama
	namaTarball := "routex-v1.7.4-linux-" + arch + ".tar.gz"

	binerBaru := func(versi string) []byte {
		return []byte("#!/bin/sh\nif [ \"${1:-}\" = \"-version\" ]; then echo \"ai-gateway " + versi + " (commit uji, dibuat uji)\"; exit 0; fi\necho \"biner palsu " + versi + "\"\n")
	}
	shaHex := func(b []byte) string { return fmt.Sprintf("%x", sha256.Sum256(b)) }

	kasus := []struct {
		nama         string
		versiLama    string // biner yang sudah terpasang
		versiBaru    string // biner di dalam tarball rilis
		isiTarball   func(utuh []byte) []byte
		terbitSha    bool // rilis menerbitkan .sha256 (isi: sha tarball UTUH)
		izinTurun    bool // ROUTEX_ALLOW_DOWNGRADE=1
		izinTakVerif bool // ROUTEX_ALLOW_UNVERIFIED=1
		mauGagal     bool
		mauPesan     string
		mauTerpasang string // "" = biner lama utuh; "baru" = tarball terpasang
	}{
		// B-798 skenario (a): .sha256 hilang tanpa penanda →
		// ABORT, biner lama utuh.
		{"tanpa-sha-abort-bawaan", "v1.7.3", "v1.7.4", func(u []byte) []byte { return u }, false, false, false, true, "TIDAK TERSEDIA", ""},
		// Cabang tanpa verifikasi (hanya reachable lewat
		// penanda B-798) tetap dijaga integritas arsip B-778:
		// tarball terpotong/korup gugur dan biner lama utuh.
		{"terpotong-tanpa-sha-dengan-penanda", "v1.7.3", "v1.7.4", func(u []byte) []byte { return u[:len(u)*3/5] }, false, false, true, true, "TIDAK UTUH", ""},
		{"korup-tanpa-sha-dengan-penanda", "v1.7.3", "v1.7.4", func(u []byte) []byte { return []byte("ini bukan arsip gzip sama sekali") }, false, false, true, true, "TIDAK UTUH", ""},
		// Skenario (c): checksum tidak cocok → abort
		// (perilaku lama, tetap terkunci).
		{"terpotong-dengan-sha", "v1.7.3", "v1.7.4", func(u []byte) []byte { return u[:len(u)*3/5] }, true, false, false, true, "Checksum tarball rilis TIDAK COCOK", ""},
		// B-798 skenario (b): .sha256 hilang + penanda →
		// terpasang, keluaran memuat peringatan penandanya.
		{"utuh-tanpa-sha-dengan-penanda", "v1.7.3", "v1.7.4", func(u []byte) []byte { return u }, false, false, true, false, "ROUTEX_ALLOW_UNVERIFIED=1", "baru"},
		// Skenario (d): checksum cocok → pemasangan normal.
		{"upgrade-normal-dengan-sha", "v1.7.3", "v1.7.4", func(u []byte) []byte { return u }, true, false, false, false, "berhasil dipasang", "baru"},
		{"downgrade-ditolak", "v1.7.5", "v1.7.3", func(u []byte) []byte { return u }, true, false, false, true, "DOWNGRADE DITOLAK", ""},
		{"downgrade-dengan-penanda", "v1.7.5", "v1.7.3", func(u []byte) []byte { return u }, true, true, false, false, "DOWNGRADE EKSPILIT", "baru"},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			akar := t.TempDir()
			dirRilis := filepath.Join(akar, "rilis")
			dirPasang := filepath.Join(akar, "pasang")
			dirSrc := filepath.Join(akar, "src")
			for _, d := range []string{dirRilis, dirPasang, dirSrc} {
				if err := os.MkdirAll(d, 0o755); err != nil {
					t.Fatalf("mkdir %s: %v", d, err)
				}
			}
			// Biner lama terpasang.
			binerPalsuBerversi(t, filepath.Join(dirPasang, "ai-gateway"), tc.versiLama)
			shaLama := shaHex(mustRead(t, filepath.Join(dirPasang, "ai-gateway")))
			// Tarball rilis (utuh → dimanipulasi per kasus).
			isiBaru := binerBaru(tc.versiBaru)
			utuh := tarballBerisiBiner(t, isiBaru)
			if err := os.WriteFile(filepath.Join(dirRilis, namaTarball), tc.isiTarball(utuh), 0o644); err != nil {
				t.Fatalf("menulis tarball: %v", err)
			}
			if tc.terbitSha {
				isiSha := fmt.Sprintf("%s  %s\n", shaHex(utuh), namaTarball)
				if err := os.WriteFile(filepath.Join(dirRilis, namaTarball+".sha256"), []byte(isiSha), 0o644); err != nil {
					t.Fatalf("menulis .sha256: %v", err)
				}
			}
			// Runner: prelude + segmen sungguhan + epilog.
			runner := "#!/usr/bin/env bash\nset -euo pipefail\n" +
				"INSTALL_DIR=" + kuotipShell(dirPasang) + "\n" +
				"SRC_DIR=" + kuotipShell(dirSrc) + "\n" +
				"RELEASE_TAG=\"v1.7.4\"\n" +
				"RELEASE_BASE_URL=" + kuotipShell("file://"+dirRilis) + "\n" +
				segmen + "\n" +
				"echo \"HASIL_INSTALLED_FROM_RELEASE=$INSTALLED_FROM_RELEASE\"\n"
			jalurRunner := filepath.Join(akar, "segmen.sh")
			if err := os.WriteFile(jalurRunner, []byte(runner), 0o755); err != nil {
				t.Fatalf("menulis runner: %v", err)
			}
			// Penanda lingkungan dari proses induk dibuang
			// dulu agar setiap kasus deterministik: penanda
			// hanya ada bila kasus menyatakannya eksplisit.
			env := []string{}
			for _, e := range os.Environ() {
				if strings.HasPrefix(e, "ROUTEX_ALLOW_DOWNGRADE=") || strings.HasPrefix(e, "ROUTEX_ALLOW_UNVERIFIED=") {
					continue
				}
				env = append(env, e)
			}
			if tc.izinTurun {
				env = append(env, "ROUTEX_ALLOW_DOWNGRADE=1")
			}
			if tc.izinTakVerif {
				env = append(env, "ROUTEX_ALLOW_UNVERIFIED=1")
			}
			cmd := exec.Command("bash", jalurRunner)
			cmd.Env = env
			keluar, err := cmd.CombinedOutput()
			teks := string(keluar)
			if tc.mauGagal && err == nil {
				t.Errorf("segmen berhasil, mau GAGAL; keluaran:\n%s", teks)
			}
			if !tc.mauGagal && err != nil {
				t.Errorf("segmen gagal (%v), mau berhasil; keluaran:\n%s", err, teks)
			}
			if !strings.Contains(teks, tc.mauPesan) {
				t.Errorf("keluaran tidak memuat pesan %q; keluaran:\n%s", tc.mauPesan, teks)
			}
			shaKini := shaHex(mustRead(t, filepath.Join(dirPasang, "ai-gateway")))
			if tc.mauTerpasang == "" && shaKini != shaLama {
				t.Errorf("biner lama BERUBAH pada jalur yang wajib utuh (sha %s -> %s)", shaLama, shaKini)
			}
			if tc.mauTerpasang == "baru" && shaKini != shaHex(isiBaru) {
				t.Errorf("biner terpasang bukan biner rilis (sha %s, mau %s)", shaKini, shaHex(isiBaru))
			}
			// Tak ada sisa staging tertinggal di INSTALL_DIR.
			sisa, _ := filepath.Glob(filepath.Join(dirPasang, ".routex-staging.*"))
			if len(sisa) > 0 {
				t.Errorf("sisa direktori staging tertinggal: %v", sisa)
			}
		})
	}
}

func mustRead(t *testing.T, jalur string) []byte {
	t.Helper()
	b, err := os.ReadFile(jalur)
	if err != nil {
		t.Fatalf("membaca %s: %v", jalur, err)
	}
	return b
}

func kuotipShell(s string) string {
	return "'" + strings.ReplaceAll(s, "'", "'\\''") + "'"
}
