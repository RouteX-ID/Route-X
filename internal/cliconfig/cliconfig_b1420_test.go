package cliconfig

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Berkas ini memuat test pengunci B-1420 s.d. B-1423 (Batch #37,
// sisa bentuk dua-blok dan tetangga dari B-1273/B-1283/B-1284):
//
// B-1420: referensi ${OPENAI_API_KEY} menggantung di blok model:
// PERTAMA config Hermes dua-blok lolos Configure sebagai sukses —
// resolusi warisan hanya membaca blok terakhir (uraiYAMLHermes
// last-wins), composer menggabungkan semua blok dan mempertahankan
// api_key blok pertama, verifikasi melewatkannya.
//
// B-1421: mekanisme yang sama meloloskan kunci harfiah hantu
// pra-B-1273 dari blok pertama.
//
// B-1422: nilaiVarEnv first-wins, padahal python-dotenv (pemuat
// .env Hermes, B-483) membaca kemunculan TERAKHIR (last-wins).
//
// B-1423: deteksi hook shell rc memakai substring penanda —
// penyebutan di komentar dianggap terpasang.

func b1420Hermes(t *testing.T, existing string) (string, string, error) {
	t.Helper()
	home := t.TempDir()
	dir := filepath.Join(home, ".hermes")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "config.yaml"), []byte(existing), 0o600); err != nil {
		t.Fatal(err)
	}
	def, ok := cariToolDef("hermes")
	if !ok {
		t.Fatal("hermes tidak ada di registri")
	}
	m := NewManager(newMockSettingsStore(), nil, nil)
	err := m.applyToolSpecificConfig(context.Background(), home, def, ModeModelOnly, "gpt-5", "http://localhost:8080/v1", "")
	konten, _ := os.ReadFile(filepath.Join(dir, "config.yaml"))
	return string(konten), home, err
}

func TestB1420HermesDuaBlokReferensiMenggantung(t *testing.T) {
	// Kontrol positif (B-1284, satu blok): referensi menggantung
	// tanpa kunci di .env WAJIB gagal jujur.
	satuBlok := "model:\n  provider: custom\n  default: lama\n  base_url: http://lama:1234/v1\n  api_key: ${OPENAI_API_KEY}\n"
	if _, _, err := b1420Hermes(t, satuBlok); err == nil {
		t.Fatalf("kontrol positif gagal: satu blok referensi menggantung tidak ditolak")
	}

	// Dua blok model — referensi di blok pertama, blok terakhir
	// (yang dulu dibaca resolusi) tanpa api_key: WAJIB gagal jujur
	// seperti kasus satu blok.
	duaBlok := "model:\n  provider: custom\n  default: lama\n  base_url: http://lama:1234/v1\n  api_key: ${OPENAI_API_KEY}\n" +
		"model:\n  provider: custom\n  default: lama2\n  base_url: http://lama:1234/v1\n"
	konten, _, err := b1420Hermes(t, duaBlok)
	if err == nil {
		t.Fatalf("B-1420: Configure Hermes dua-blok melaporkan SUKSES dengan api_key ${OPENAI_API_KEY} menggantung di blok pertama:\n%s", konten)
	}
	if !strings.Contains(konten, "default: lama") {
		t.Fatalf("B-1420: config berubah walau Configure gagal jujur:\n%s", konten)
	}
}

func TestB1421HermesDuaBlokHarfiahHantu(t *testing.T) {
	// Kontrol positif (B-1283, satu blok): kunci harfiah warisan
	// diadopsi — hasil akhir config.yaml memuat REFERENSI dan nilai
	// pindah ke .env.
	satuBlok := "model:\n  provider: custom\n  default: lama\n  base_url: http://lama:1234/v1\n  api_key: kunci-harfiah-b1421\n"
	konten, home, err := b1420Hermes(t, satuBlok)
	if err != nil {
		t.Fatalf("kontrol positif gagal: adopsi satu blok ditolak: %v", err)
	}
	if strings.Contains(konten, "kunci-harfiah-b1421") {
		t.Fatalf("kontrol positif gagal: kunci harfiah masih di config.yaml satu blok:\n%s", konten)
	}
	if b, errR := os.ReadFile(filepath.Join(home, ".hermes", ".env")); errR != nil || !strings.Contains(string(b), "kunci-harfiah-b1421") {
		t.Fatalf("kontrol positif gagal: .env tidak memuat kunci adopsi (err=%v):\n%s", errR, b)
	}

	// Kunci harfiah di blok PERTAMA, blok terakhir tanpa api_key —
	// resolusi wajib melihatnya dan mengadopsinya persis seperti
	// kasus satu blok: config hasil memuat referensi, nilai hidup
	// di .env, harfiah hilang dari config.yaml.
	duaBlok := "model:\n  provider: custom\n  default: lama\n  base_url: http://lama:1234/v1\n  api_key: kunci-harfiah-b1421\n" +
		"model:\n  provider: custom\n  default: lama2\n  base_url: http://lama:1234/v1\n"
	konten2, home2, err2 := b1420Hermes(t, duaBlok)
	if err2 != nil {
		t.Fatalf("B-1421: Configure dua blok ditolak, mau adopsi seperti satu blok: %v", err2)
	}
	if strings.Contains(konten2, "kunci-harfiah-b1421") {
		t.Fatalf("B-1421: kunci harfiah warisan TETAP di config.yaml hasil gabungan dua blok (hantu B-1283 lolos lewat blok pertama):\n%s", konten2)
	}
	if !strings.Contains(konten2, referensiKunciHermes) {
		t.Fatalf("B-1421: config hasil adopsi dua blok tidak memuat referensi %s:\n%s", referensiKunciHermes, konten2)
	}
	if b, errR := os.ReadFile(filepath.Join(home2, ".hermes", ".env")); errR != nil || !strings.Contains(string(b), "kunci-harfiah-b1421") {
		t.Fatalf("B-1421: .env tidak memuat kunci adopsi dua blok (err=%v):\n%s", errR, b)
	}
}

func TestB1422NilaiVarEnvDuplikatLastWins(t *testing.T) {
	konten := "OPENAI_API_KEY=kunci-basi-b1422\nOPENAI_API_KEY=kunci-aktif-b1422\n"
	nilai, ok := nilaiVarEnv(konten, "OPENAI_API_KEY")
	if !ok {
		t.Fatal("nilaiVarEnv tidak menemukan OPENAI_API_KEY")
	}
	if nilai != "kunci-aktif-b1422" {
		t.Fatalf("B-1422: nilaiVarEnv membaca %q (kemunculan pertama), tetapi python-dotenv membaca kemunculan TERAKHIR %q (last-wins, B-483)", nilai, "kunci-aktif-b1422")
	}

	// Ujung-ke-ujung: resolusi warisan atas config referensi + .env
	// berganda harus mengadopsi nilai efektif Hermes (terakhir).
	home := t.TempDir()
	dir := filepath.Join(home, ".hermes")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, ".env"), []byte(konten), 0o600); err != nil {
		t.Fatal(err)
	}
	cfgRef := "model:\n  provider: custom\n  default: lama\n  base_url: http://lama:1234/v1\n  api_key: ${OPENAI_API_KEY}\n"
	teratasi, err := selesaikanKunciWarisanHermes(cfgRef, filepath.Join(dir, ".env"))
	if err != nil {
		t.Fatalf("resolusi warisan gagal: %v", err)
	}
	if teratasi != "kunci-aktif-b1422" {
		t.Fatalf("B-1422: resolusi mengadopsi %q, mau nilai efektif dotenv (terakhir) %q", teratasi, "kunci-aktif-b1422")
	}
}

func TestB1423HookRcPenyebutanKomentar(t *testing.T) {
	home := t.TempDir()
	// Kontrol positif: hook SUNGGUHAN terpasang → berkas tidak berubah.
	hookAsli := "\n# >>> Route-X AI Gateway CLI Auto-Loader >>>\nif [ -f \"$HOME/.routex/cli-env.sh\" ]; then\n    . \"$HOME/.routex/cli-env.sh\"\nfi\n# <<< Route-X AI Gateway CLI Auto-Loader <<<\n"
	rcKontrol := filepath.Join(home, ".bashrc")
	if err := os.WriteFile(rcKontrol, []byte("# bashrc saya\n"+hookAsli), 0o644); err != nil {
		t.Fatal(err)
	}
	m := NewManager(newMockSettingsStore(), nil, nil)
	if err := m.ensureShellAutoLoad(home); err != nil {
		t.Fatalf("kontrol: ensureShellAutoLoad gagal: %v", err)
	}
	b, _ := os.ReadFile(rcKontrol)
	if strings.Count(string(b), "cli-env.sh") != 2 {
		t.Fatalf("kontrol positif gagal: hook asli berubah (digandakan?):\n%s", b)
	}

	// .bashrc hanya MENYEBUT penanda di komentar (hook sudah dicabut
	// pengguna) — hook harus terpasang sungguhan.
	home2 := t.TempDir()
	rc := filepath.Join(home2, ".bashrc")
	if err := os.WriteFile(rc, []byte("# bashrc saya\n# Route-X AI Gateway CLI Auto-Loader sudah saya cabut, jangan pasang lagi otomatis\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := m.ensureShellAutoLoad(home2); err != nil {
		t.Fatalf("ensureShellAutoLoad gagal: %v", err)
	}
	b2, _ := os.ReadFile(rc)
	if !strings.Contains(string(b2), ". \"$HOME/.routex/cli-env.sh\"") {
		t.Fatalf("B-1423: hook TIDAK terpasang padahal .bashrc hanya menyebut penanda di komentar (dinilai sudah terpasang dari substring):\n%s", b2)
	}
	if !strings.Contains(string(b2), "# >>> Route-X AI Gateway CLI Auto-Loader >>>") || !strings.Contains(string(b2), "# <<< Route-X AI Gateway CLI Auto-Loader <<<") {
		t.Fatalf("B-1423: blok hook terpasang tidak utuh (penanda awal/akhir):\n%s", b2)
	}
}
