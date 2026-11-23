package cliconfig

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// FASE 34 — B-681 (PB21-01, Putaran Bersih #21): penulis preamble
// TOML menelan seluruh kunci tak-terkelola sesudah CR pertama pada
// segmen Split("\n") yang sama bila kunci pertamanya terkelola —
// dokumen dipecah hanya pada "\n", jadi berkas CR-murni adalah
// satu "baris" dan terapkanPasanganTOML membuang sisa sesudah CR
// sebagai "sisa nilai". verifikasiHasilTOML hanya memeriksa
// pasangan terkelola sehingga kehilangan itu lolos dan Configure
// melaporkan sukses. Pengunci ini mereproduksi 3 tingkat bukti
// PB21-01: (1) fungsi perbaruiPreambleTOML, (2)
// applyToolSpecificConfig Codex atas berkas nyata, (3) varian
// sisipan-CR pada berkas CRLF.

// TestB681PreambleCRKunciTakTerkelolaLestari — tingkat fungsi:
// kunci pertama terkelola, kunci tak-terkelola sesudah CR pertama
// pada segmen yang sama WAJIB lestari (bentuk persis probe W4-K1).
// Nilai catatan memuat CR telanjang DI DALAM string multiline —
// bentuk yang parser TOML produk sendiri menolaknya sejak awal
// (W4 §1: penolakan fail-closed konsisten) — jadi yang dituntut
// di sini bukan hasil yang terurai, melainkan: kunci TIDAK
// tertelan penulis, pelestarian terverifikasi, dan jalur sunting
// MENOLAK secara jujur (bukan sukses atas kehilangan).
func TestB681PreambleCRKunciTakTerkelolaLestari(t *testing.T) {
	masukan := "model = \"lama\"\rcatatan = \"\"\"a\rb\"\"\"\r"
	keluaran := perbaruiPreambleTOML(masukan, [][2]string{{"model", "model-baru"}})
	if !strings.Contains(keluaran, "catatan = \"\"\"a\rb\"\"\"") {
		t.Fatalf("kunci tak-terkelola 'catatan' tertelan/diubah penulis preamble:\n%q", keluaran)
	}
	if !strings.Contains(keluaran, "model = \"model-baru\"") {
		t.Errorf("kunci terkelola tidak diperbarui:\n%q", keluaran)
	}
	terkelola := map[string]map[string]bool{"": {"model": true}}
	if err := verifikasiPelestarianTOML(masukan, keluaran, terkelola); err != nil {
		t.Errorf("verifikasi pelestarian menolak keluaran yang lestari: %v", err)
	}
	if err := verifikasiHasilTOML(keluaran, [][2]string{{"model", "model-baru"}}, nil); err == nil {
		t.Errorf("verifikasiHasilTOML LOLOS atas nilai ber-CR telanjang yang parser produk tolak — sukses semu")
	}
}

// TestB681PreambleCRStringBiasaLestari — varian nilai string satu
// baris: beberapa kunci tak-terkelola berurutan sesudah CR pertama
// semuanya lestari, termasuk yang berada di preamble sesudah kunci
// terkelola kedua.
func TestB681PreambleCRStringBiasaLestari(t *testing.T) {
	masukan := "model = \"lama\"\rcatatan = \"penting\"\rpenjaga = 42\r"
	keluaran := perbaruiPreambleTOML(masukan, [][2]string{{"model", "model-baru"}})
	doc := uraiTOMLUji(t, keluaran)
	if doc["model"] != "model-baru" {
		t.Errorf("model = %v, mau model-baru:\n%q", doc["model"], keluaran)
	}
	if doc["catatan"] != "penting" {
		t.Errorf("catatan = %v, mau penting:\n%q", doc["catatan"], keluaran)
	}
	if doc["penjaga"] != int64(42) {
		t.Errorf("penjaga = %v, mau 42:\n%q", doc["penjaga"], keluaran)
	}
}

// TestB681PreambleSisipanCRpadaCRLF — varian sisipan-CR pada
// berkas CRLF (probe W4-K1 bentuk ketiga): baris CRLF normal yang
// kunci pertamanya terkelola membawa kunci tak-terkelola sesudah
// CR telanjang di tengah barisnya.
func TestB681PreambleSisipanCRpadaCRLF(t *testing.T) {
	masukan := "model = \"lama\"\rcatatan = \"penting\"\r\nmodel_provider = \"lama\"\r\n"
	keluaran := perbaruiPreambleTOML(masukan, [][2]string{
		{"model", "model-baru"},
		{"model_provider", "routex"},
	})
	doc := uraiTOMLUji(t, keluaran)
	if doc["model"] != "model-baru" || doc["model_provider"] != "routex" {
		t.Errorf("pasangan terkelola tidak efektif: %v\n%q", doc, keluaran)
	}
	if doc["catatan"] != "penting" {
		t.Errorf("catatan = %v, mau penting (tertelan sisipan CR):\n%q", doc["catatan"], keluaran)
	}
}

// TestB681CodexApplyCR — tingkat applyToolSpecificConfig: berkas
// config.toml Codex CR-murni ditulis ulang TANPA menghilangkan
// kunci pengguna, dan Configure melaporkan sukses secara sah.
func TestB681CodexApplyCR(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	dir := filepath.Join(home, ".codex")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	awal := "model = \"lama\"\rcatatan = \"penting\"\r"
	jalur := filepath.Join(dir, "config.toml")
	if err := os.WriteFile(jalur, []byte(awal), 0o644); err != nil {
		t.Fatal(err)
	}
	def, ok := cariToolDef("codex")
	if !ok {
		t.Fatal("codex tidak ditemukan di registri")
	}
	mgr := manajerUjiToolBaru(newMockSettingsStore())
	if err := mgr.applyToolSpecificConfig(context.Background(), home, def, ModeModelOnly, "model-baru", "http://localhost:8080/v1", ""); err != nil {
		t.Fatalf("applyToolSpecificConfig codex atas berkas CR-murni: %v", err)
	}
	konten := bacaBerkasUji(t, jalur)
	doc := uraiTOMLUji(t, konten)
	if doc["model"] != "model-baru" || doc["model_provider"] != "routex" {
		t.Errorf("pasangan preamble codex tidak efektif: %v\n%s", doc, konten)
	}
	if doc["catatan"] != "penting" {
		t.Errorf("kunci pengguna 'catatan' hilang dari berkas hasil: %v\n%s", doc["catatan"], konten)
	}
}

// TestB681CodexApplyCRMultilineDitolakJujur — varian multiline
// probe W4-K1 di tingkat apply: nilai pengguna memuat CR telanjang
// di dalam string multiline (tak terurai parser produk), jadi
// Configure WAJIB menolak dengan galat dan berkas tetap byte-utuh
// — bukan menulis ulang berkas tanpa kunci itu sambil sukses.
func TestB681CodexApplyCRMultilineDitolakJujur(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	dir := filepath.Join(home, ".codex")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	awal := "model = \"lama\"\rcatatan = \"\"\"a\rb\"\"\"\r"
	jalur := filepath.Join(dir, "config.toml")
	if err := os.WriteFile(jalur, []byte(awal), 0o644); err != nil {
		t.Fatal(err)
	}
	def, ok := cariToolDef("codex")
	if !ok {
		t.Fatal("codex tidak ditemukan di registri")
	}
	mgr := manajerUjiToolBaru(newMockSettingsStore())
	if err := mgr.applyToolSpecificConfig(context.Background(), home, def, ModeModelOnly, "model-baru", "http://localhost:8080/v1", ""); err == nil {
		t.Fatalf("applyToolSpecificConfig melaporkan sukses atas berkas ber-CR telanjang dalam nilai; berkas kini:\n%q", bacaBerkasUji(t, jalur))
	}
	if konten := bacaBerkasUji(t, jalur); konten != awal {
		t.Errorf("berkas berubah padahal sunting ditolak:\n%q", konten)
	}
}
