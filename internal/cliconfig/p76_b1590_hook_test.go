package cliconfig

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Test pengunci B-1590 (Putaran #76, K-1 + K-2 — satu akar): pasangHook
// tidak punya jalur normalisasi/penggantian blok. Blok berpenanda
// Route-X yang interiornya basi dibiarkan selamanya (K-1: ekspor basi
// di dalam blok mengalahkan konfigurasi terkini walau Configure
// melaporkan sukses), dan blok basi berpenanda sama tidak dibersihkan
// saat blok baru ditambah (K-2: blok ganda terakumulasi).

const blokHookKanonikUji = "# >>> Route-X AI Gateway CLI Auto-Loader >>>\n" +
	"if [ -f \"$HOME/.routex/cli-env.sh\" ]; then\n" +
	"    . \"$HOME/.routex/cli-env.sh\"\n" +
	"fi\n" +
	"# <<< Route-X AI Gateway CLI Auto-Loader <<<\n"

const hookPenuhUji = "\n" + blokHookKanonikUji

// Blok S4c-A persis dari driver Putaran #76: struktural sah, ekspor
// basi di dalam blok sesudah baris pemuat.
const blokBasiAUji = "# Catatan operator di atas blok\n" +
	"# >>> Route-X AI Gateway CLI Auto-Loader >>>\n" +
	"if [ -f \"$HOME/.routex/cli-env.sh\" ]; then\n" +
	"    . \"$HOME/.routex/cli-env.sh\"\n" +
	"fi\n" +
	"export ANTHROPIC_API_KEY='GANTI_kunci_basi_p76'\n" +
	"# <<< Route-X AI Gateway CLI Auto-Loader <<<\n" +
	"export EDITOR=vim\n"

// Blok S4c-B persis dari driver Putaran #76: penanda sama, pemuat
// menunjuk berkas lama env-lama.sh.
const blokBasiBUji = "# bashrc operator\n" +
	"# >>> Route-X AI Gateway CLI Auto-Loader >>>\n" +
	"if [ -f \"$HOME/.routex/env-lama.sh\" ]; then\n" +
	"    . \"$HOME/.routex/env-lama.sh\"\n" +
	"fi\n" +
	"# <<< Route-X AI Gateway CLI Auto-Loader <<<\n"

func tulisBerkasHook1590(t *testing.T, jalur, isi string, mode os.FileMode) {
	t.Helper()
	if err := os.WriteFile(jalur, []byte(isi), mode); err != nil {
		t.Fatal(err)
	}
}

func bacaBerkasHook1590(t *testing.T, jalur string) string {
	t.Helper()
	b, err := os.ReadFile(jalur)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// K-1 butir 1: blok basi ternormalisasi; isi di luar blok byte-persis;
// shell terisolasi memuat kunci TERKINI dari cli-env.sh, bukan ekspor
// basi di dalam blok.
func TestB1590K1NormalisasiBlokBasi(t *testing.T) {
	home := t.TempDir()
	if err := os.MkdirAll(filepath.Join(home, ".routex"), 0o755); err != nil {
		t.Fatal(err)
	}
	tulisBerkasHook1590(t, filepath.Join(home, ".routex", "cli-env.sh"),
		"export ANTHROPIC_API_KEY='GANTI_kunci_terkini_p76'\n", 0o600)
	rc := filepath.Join(home, ".bashrc")
	tulisBerkasHook1590(t, rc, blokBasiAUji, 0o600)

	m := NewManager(newMockSettingsStore(), nil, nil)
	if err := m.ensureShellAutoLoad(home); err != nil {
		t.Fatalf("ensureShellAutoLoad gagal: %v", err)
	}
	sesudah := bacaBerkasHook1590(t, rc)
	harapan := "# Catatan operator di atas blok\n" + blokHookKanonikUji + "export EDITOR=vim\n"
	if sesudah != harapan {
		t.Fatalf("B-1590 K-1: blok basi TIDAK ternormalisasi byte-persis.\nDapat:\n%s\nMau:\n%s", sesudah, harapan)
	}
	if strings.Contains(sesudah, "GANTI_kunci_basi_p76") {
		t.Fatalf("B-1590 K-1: ekspor basi masih ada di dalam blok:\n%s", sesudah)
	}
	fi, err := os.Stat(rc)
	if err != nil {
		t.Fatal(err)
	}
	if fi.Mode().Perm() != 0o600 {
		t.Fatalf("B-1590 K-1: mode berubah menjadi %v, mau 0600", fi.Mode().Perm())
	}

	// Shell terisolasi: kunci terkini yang termuat, bukan yang basi.
	bash, err := exec.LookPath("bash")
	if err != nil {
		t.Skip("bash tidak tersedia untuk pemeriksaan source shell")
	}
	cmd := exec.Command(bash, "-c", "source \"$HOME/.bashrc\" >/dev/null 2>&1; printf %s \"$ANTHROPIC_API_KEY\"")
	cmd.Env = []string{"HOME=" + home, "PATH=/usr/bin:/bin"}
	keluaran, err := cmd.Output()
	if err != nil {
		t.Fatalf("source .bashrc gagal: %v", err)
	}
	if string(keluaran) != "GANTI_kunci_terkini_p76" {
		t.Fatalf("B-1590 K-1: shell memuat %q, mau kunci terkini %q (ekspor basi di dalam blok menang)",
			string(keluaran), "GANTI_kunci_terkini_p76")
	}
}

// K-1 butir 2: blok yang sudah kanonik TIDAK ditulis ulang sama sekali
// (idempotensi byte-identik; dibuktikan juga lewat mtime yang dibekukan).
func TestB1590K1BlokKanonikTanpaTulisUlang(t *testing.T) {
	home := t.TempDir()
	rc := filepath.Join(home, ".bashrc")
	isi := "# bashrc saya\n" + hookPenuhUji + "export EDITOR=vim\n"
	tulisBerkasHook1590(t, rc, isi, 0o644)
	beku := time.Date(2001, 1, 1, 0, 0, 0, 0, time.UTC)
	if err := os.Chtimes(rc, beku, beku); err != nil {
		t.Fatal(err)
	}
	m := NewManager(newMockSettingsStore(), nil, nil)
	if err := m.ensureShellAutoLoad(home); err != nil {
		t.Fatalf("ensureShellAutoLoad gagal: %v", err)
	}
	if sesudah := bacaBerkasHook1590(t, rc); sesudah != isi {
		t.Fatalf("B-1590 K-1: blok kanonik berubah isi.\nDapat:\n%s\nMau:\n%s", sesudah, isi)
	}
	fi, err := os.Stat(rc)
	if err != nil {
		t.Fatal(err)
	}
	if !fi.ModTime().Equal(beku) {
		t.Fatalf("B-1590 K-1: blok kanonik DITULIS ULANG (mtime %v, mau tetap %v)", fi.ModTime(), beku)
	}
}

// K-1 butir 4: jalur normalisasi menjaga symlink + mode target asli.
func TestB1590K1NormalisasiSymlinkMode(t *testing.T) {
	home := t.TempDir()
	if err := os.MkdirAll(filepath.Join(home, "dotfiles"), 0o755); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(home, "dotfiles", "bashrc-asli")
	tulisBerkasHook1590(t, target, blokBasiAUji, 0o640)
	rc := filepath.Join(home, ".bashrc")
	if err := os.Symlink(target, rc); err != nil {
		t.Fatal(err)
	}
	m := NewManager(newMockSettingsStore(), nil, nil)
	if err := m.ensureShellAutoLoad(home); err != nil {
		t.Fatalf("ensureShellAutoLoad gagal: %v", err)
	}
	fi, err := os.Lstat(rc)
	if err != nil {
		t.Fatal(err)
	}
	if fi.Mode()&os.ModeSymlink == 0 {
		t.Fatalf("B-1590 K-1: .bashrc bukan symlink lagi sesudah normalisasi")
	}
	sesudah := bacaBerkasHook1590(t, target)
	harapan := "# Catatan operator di atas blok\n" + blokHookKanonikUji + "export EDITOR=vim\n"
	if sesudah != harapan {
		t.Fatalf("B-1590 K-1: target symlink tidak ternormalisasi byte-persis.\nDapat:\n%s\nMau:\n%s", sesudah, harapan)
	}
	tfi, err := os.Stat(target)
	if err != nil {
		t.Fatal(err)
	}
	if tfi.Mode().Perm() != 0o640 {
		t.Fatalf("B-1590 K-1: mode target berubah menjadi %v, mau 0640", tfi.Mode().Perm())
	}
}

// K-2 butir 1: blok basi pemuat lama dibersihkan; tepat 1 blok kanonik
// pada posisi aturan .bashrc (prepend); isi operator utuh.
func TestB1590K2BlokPemuatLamaDibersihkan(t *testing.T) {
	home := t.TempDir()
	rc := filepath.Join(home, ".bashrc")
	tulisBerkasHook1590(t, rc, blokBasiBUji, 0o644)
	m := NewManager(newMockSettingsStore(), nil, nil)
	if err := m.ensureShellAutoLoad(home); err != nil {
		t.Fatalf("ensureShellAutoLoad gagal: %v", err)
	}
	sesudah := bacaBerkasHook1590(t, rc)
	if n := strings.Count(sesudah, "# >>> Route-X AI Gateway CLI Auto-Loader >>>"); n != 1 {
		t.Fatalf("B-1590 K-2: jumlah penanda awal = %d, mau tepat 1:\n%s", n, sesudah)
	}
	if strings.Contains(sesudah, "env-lama.sh") {
		t.Fatalf("B-1590 K-2: blok basi env-lama.sh masih ada:\n%s", sesudah)
	}
	harapan := hookPenuhUji + "\n" + "# bashrc operator\n"
	if sesudah != harapan {
		t.Fatalf("B-1590 K-2: hasil tidak byte-persis.\nDapat:\n%s\nMau:\n%s", sesudah, harapan)
	}
}

// K-2 butir 1 (append): blok basi di .zshrc dibersihkan dan blok
// kanonik ditulis di AKHIR sesuai aturan append; isi di luar blok
// byte-persis.
func TestB1590K2BlokBasiZshrcAppend(t *testing.T) {
	home := t.TempDir()
	rc := filepath.Join(home, ".zshrc")
	isi := "export EDITOR=vim\n" +
		"# >>> Route-X AI Gateway CLI Auto-Loader >>>\n" +
		"if [ -f \"$HOME/.routex/env-lama.sh\" ]; then\n" +
		"    . \"$HOME/.routex/env-lama.sh\"\n" +
		"fi\n" +
		"# <<< Route-X AI Gateway CLI Auto-Loader <<<\n" +
		"alias ll='ls -la'\n"
	tulisBerkasHook1590(t, rc, isi, 0o644)
	m := NewManager(newMockSettingsStore(), nil, nil)
	if err := m.ensureShellAutoLoad(home); err != nil {
		t.Fatalf("ensureShellAutoLoad gagal: %v", err)
	}
	sesudah := bacaBerkasHook1590(t, rc)
	harapan := "export EDITOR=vim\nalias ll='ls -la'\n" + hookPenuhUji
	if sesudah != harapan {
		t.Fatalf("B-1590 K-2 (zshrc): hasil tidak byte-persis.\nDapat:\n%s\nMau:\n%s", sesudah, harapan)
	}
	if strings.Contains(sesudah, "env-lama.sh") {
		t.Fatalf("B-1590 K-2 (zshrc): blok basi masih ada:\n%s", sesudah)
	}
}

// K-2 butir 3: dua blok lama sekaligus — keduanya dibersihkan, tepat
// 1 blok akhir, isi operator di luar blok utuh byte-persis.
func TestB1590K2DuaBlokLamaDibersihkan(t *testing.T) {
	home := t.TempDir()
	rc := filepath.Join(home, ".bashrc")
	blokLama := func(jalur string) string {
		return "# >>> Route-X AI Gateway CLI Auto-Loader >>>\n" +
			"if [ -f \"$HOME/.routex/" + jalur + "\" ]; then\n" +
			"    . \"$HOME/.routex/" + jalur + "\"\n" +
			"fi\n" +
			"# <<< Route-X AI Gateway CLI Auto-Loader <<<\n"
	}
	isi := "# kepala operator\n" + blokLama("env-lama.sh") +
		"export EDITOR=vim\n" + blokLama("env-basi.sh") + "# ekor operator\n"
	tulisBerkasHook1590(t, rc, isi, 0o644)
	m := NewManager(newMockSettingsStore(), nil, nil)
	if err := m.ensureShellAutoLoad(home); err != nil {
		t.Fatalf("ensureShellAutoLoad gagal: %v", err)
	}
	sesudah := bacaBerkasHook1590(t, rc)
	if n := strings.Count(sesudah, "# >>> Route-X AI Gateway CLI Auto-Loader >>>"); n != 1 {
		t.Fatalf("B-1590 K-2: jumlah penanda awal = %d, mau tepat 1:\n%s", n, sesudah)
	}
	if strings.Contains(sesudah, "env-lama.sh") || strings.Contains(sesudah, "env-basi.sh") {
		t.Fatalf("B-1590 K-2: sisa blok lama masih ada:\n%s", sesudah)
	}
	harapan := hookPenuhUji + "\n" + "# kepala operator\nexport EDITOR=vim\n# ekor operator\n"
	if sesudah != harapan {
		t.Fatalf("B-1590 K-2: hasil tidak byte-persis.\nDapat:\n%s\nMau:\n%s", sesudah, harapan)
	}
}

// K-2 butir 2: tanpa blok lama, perilaku byte-persis lama tidak
// berubah — prepend .bashrc (S1) dan append .zshrc (S3).
func TestB1590K2TanpaBlokLamaPerilakuLama(t *testing.T) {
	home := t.TempDir()
	isiBash := "# bashrc operator\nexport EDITOR=vim\n"
	isiZsh := "# zshrc operator\nalias ll='ls -la'\n"
	tulisBerkasHook1590(t, filepath.Join(home, ".bashrc"), isiBash, 0o600)
	tulisBerkasHook1590(t, filepath.Join(home, ".zshrc"), isiZsh, 0o644)
	m := NewManager(newMockSettingsStore(), nil, nil)
	if err := m.ensureShellAutoLoad(home); err != nil {
		t.Fatalf("ensureShellAutoLoad gagal: %v", err)
	}
	if sesudah := bacaBerkasHook1590(t, filepath.Join(home, ".bashrc")); sesudah != hookPenuhUji+"\n"+isiBash {
		t.Fatalf("B-1590 K-2: prepend .bashrc berubah dari perilaku lama.\nDapat:\n%s", sesudah)
	}
	if sesudah := bacaBerkasHook1590(t, filepath.Join(home, ".zshrc")); sesudah != isiZsh+hookPenuhUji {
		t.Fatalf("B-1590 K-2: append .zshrc berubah dari perilaku lama.\nDapat:\n%s", sesudah)
	}
}
