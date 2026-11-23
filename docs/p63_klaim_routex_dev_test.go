package docs_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Putaran #63 (B-1571): sensus klaim .agents/rules/routex-dev.md
// membuktikan empat penyimpangan dokumen terhadap perilaku terkunci
// proyek. Test ini mengunci keempatnya agar tidak kembali:
//
//   K-1 Bentuk gofmt kanonis proyek adalah `gofmt -l .` (gerbang CI
//       .gitlab-ci.yml + routex-dev §1/§6 + AGENTS.md repo). Tiga
//       berkas prompt master memakai `gofmt -s -l .` yang lebih
//       ketat (perluasan B-1544) sehingga dua pekerja bisa berbeda
//       vonis atas berkas yang sama.
//   K-2 Daftar "Verifikasi Lokal Sebelum Push" §6 wajib memuat tiga
//       gerbang CI nyata: deadcode Go, `npm run test`, dan
//       `npm run check:deadcode` (knip) — tanpa itu pekerja yang
//       patuh pada buku aturan tetap membakar siklus pipeline.
//   K-3 §4 wajib menulis dua konvensi hidup yang digerbang CI/kode:
//       placeholder rahasia `GANTI_...` (satu-satunya bentuk yang
//       dikecualikan TestSecretLeakLint selain ${...}/$...) dan
//       kontrak sanitasi pesan upstream lewat pembangun kanonis
//       internal/providers/pesan.go (B-1546).
//   K-4 Contoh §2 tidak boleh lagi menamai fungsi `dropSchema`
//       yang tidak ada; pola nyata adalah helper skema uji +
//       t.Cleanup (drop schema cascade).

func bacaRoutexDevP63(t *testing.T) string {
	t.Helper()
	b, err := os.ReadFile("../.agents/rules/routex-dev.md")
	if err != nil {
		t.Fatalf("P63: gagal membaca ../.agents/rules/routex-dev.md: %v", err)
	}
	return string(b)
}

// seksiP63 memotong isi dari awal tajuk "## <nomor>." sampai tajuk
// berikutnya (atau akhir berkas).
func seksiP63(t *testing.T, isi, nomor string) string {
	t.Helper()
	awal := strings.Index(isi, "## "+nomor+".")
	if awal < 0 {
		t.Fatalf("P63: tajuk seksi %s tidak ditemukan di routex-dev.md", nomor)
	}
	sisa := isi[awal+1:]
	berikut := strings.Index(sisa, "\n## ")
	if berikut < 0 {
		return isi[awal:]
	}
	return isi[awal : awal+1+berikut]
}

func TestP63PromptGofmtKanonis(t *testing.T) {
	dir := "../.agents/prompts"
	entri, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("P63: gagal membaca direktori prompt: %v", err)
	}
	ditemukan := 0
	for _, e := range entri {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".md") {
			continue
		}
		ditemukan++
		b, err := os.ReadFile(filepath.Join(dir, e.Name()))
		if err != nil {
			t.Fatalf("P63: gagal membaca prompt %s: %v", e.Name(), err)
		}
		if strings.Contains(string(b), "gofmt -s") {
			t.Errorf("P63 K-1: %s masih memakai bentuk non-kanonis `gofmt -s` (kanonis proyek: `gofmt -l .`)", e.Name())
		}
	}
	if ditemukan == 0 {
		t.Fatal("P63: tidak ada berkas prompt .md ditemukan — jalur relatif salah?")
	}
}

func TestP63Seksi6MemuatGerbangCI(t *testing.T) {
	s6 := seksiP63(t, bacaRoutexDevP63(t), "6")
	if !strings.Contains(s6, "deadcode") {
		t.Error("P63 K-2: §6 routex-dev tidak menyebut gerbang deadcode Go yang digerbang CI")
	}
	if !strings.Contains(s6, "npm run test") {
		t.Error("P63 K-2: §6 routex-dev tidak menyebut gerbang `npm run test` yang digerbang CI")
	}
	if !strings.Contains(s6, "check:deadcode") {
		t.Error("P63 K-2: §6 routex-dev tidak menyebut gerbang `npm run check:deadcode` (knip) yang digerbang CI")
	}
}

func TestP63Seksi2TanpaDropSchema(t *testing.T) {
	s2 := seksiP63(t, bacaRoutexDevP63(t), "2")
	if strings.Contains(s2, "dropSchema") {
		t.Error("P63 K-4: §2 routex-dev masih merujuk fungsi `dropSchema` yang tidak ada (pola nyata: helper skema uji + t.Cleanup)")
	}
}

func TestP63Seksi4MemuatDuaKonvensi(t *testing.T) {
	s4 := seksiP63(t, bacaRoutexDevP63(t), "4")
	if !strings.Contains(s4, "GANTI_") {
		t.Error("P63 K-3a: §4 routex-dev tidak menulis konvensi placeholder rahasia `GANTI_...` (TestSecretLeakLint)")
	}
	if !strings.Contains(s4, "pesan.go") {
		t.Error("P63 K-3b: §4 routex-dev tidak menulis kontrak sanitasi pesan upstream lewat internal/providers/pesan.go (B-1546)")
	}
}
