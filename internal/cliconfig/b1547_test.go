package cliconfig

// b1547_test.go — pengunci Batch B-1547 bagian (b): galat panduan
// berkas/instalasi milik pengguna pada Configure kini berjenis
// *ValidationError, supaya handler admin menjawabnya 400 dengan
// pesan asli (kelas validasi), bukan 500 generik. Pesan setiap
// situs TIDAK berubah — yang berubah hanya jenis galatnya.
// Sebelum B-1547 situs-situs ini mengembalikan fmt.Errorf polos,
// jadi errors.As ke *ValidationError gagal (MERAH); sesudahnya
// lolos (HIJAU).

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func wajibValidationErrorB1547(t *testing.T, err error, potonganPesan string) {
	t.Helper()
	if err == nil {
		t.Fatalf("galat nil, mau *ValidationError berpesan %q", potonganPesan)
	}
	var ve *ValidationError
	if !errors.As(err, &ve) {
		t.Fatalf("galat berjenis %T, mau *ValidationError (pesan: %v)", err, err)
	}
	if !strings.Contains(ve.Error(), potonganPesan) {
		t.Errorf("pesan ValidationError = %q, mau memuat %q", ve.Error(), potonganPesan)
	}
}

// Berkas konfigurasi JSON yang tidak bisa diurai: panduan
// memperbaiki/memindahkan berkas adalah milik pengguna.
func TestB1547MuatKonfigJSONTakTeruraiValidationError(t *testing.T) {
	jalur := filepath.Join(t.TempDir(), "konfig.json")
	if err := os.WriteFile(jalur, []byte("{ini bukan json"), 0o600); err != nil {
		t.Fatalf("tulis berkas uji: %v", err)
	}
	_, err := muatKonfigJSON(jalur, false)
	wajibValidationErrorB1547(t, err, "tidak bisa diurai")
	wajibValidationErrorB1547(t, err, "lalu coba lagi")
}

// .env Hermes berkode non-UTF8 (UTF-16LE dengan BOM): panduan
// menyimpan ulang sebagai UTF-8 adalah milik pengguna.
func TestB1547BacaEnvHermesNonUTF8ValidationError(t *testing.T) {
	isi := "OPENAI_API_KEY=<redacted>"
	var b []byte
	b = append(b, 0xFF, 0xFE) // BOM UTF-16LE
	for _, r := range isi {
		b = append(b, byte(r), 0)
	}
	jalur := filepath.Join(t.TempDir(), ".env")
	if err := os.WriteFile(jalur, b, 0o600); err != nil {
		t.Fatalf("tulis berkas uji: %v", err)
	}
	_, err := bacaEnvHermesTerjaga(jalur)
	wajibValidationErrorB1547(t, err, "simpan ulang berkas itu sebagai UTF-8")
}

// Isi sesudah penanda akhir dokumen '...' pada config Hermes:
// panduan menggabungkan dokumen adalah milik pengguna.
func TestB1547TolakIsiSesudahPenandaValidationError(t *testing.T) {
	err := tolakIsiSesudahPenandaHermes("config.yaml", "model: x\n...\nsisa: 1\n")
	wajibValidationErrorB1547(t, err, "memuat isi sesudah penanda akhir dokumen")
}

// TAB di posisi pemisah YAML: panduan mengganti TAB dengan
// spasi adalah milik pengguna.
func TestB1547TolakTabPemisahValidationError(t *testing.T) {
	err := tolakTabPemisahYAML("config.yaml", "model:\n  default:\tlama\n", "PyYAML safe_load menolaknya")
	wajibValidationErrorB1547(t, err, "memuat TAB di posisi pemisah")
}

// Banyak dokumen YAML dalam satu berkas: panduan menggabungkan
// menjadi satu dokumen adalah milik pengguna.
func TestB1547TolakDokumenGandaValidationError(t *testing.T) {
	err := tolakYAMLDokumenGanda("config.yaml", "a: 1\n---\nb: 2\n", "PyYAML safe_load hanya membaca dokumen pertama")
	wajibValidationErrorB1547(t, err, "memuat 2 dokumen YAML")
}

// Biner cline tidak terpasang: panduan memasang tool dulu
// adalah milik pengguna (keadaan instalasi mesinnya).
func TestB1547ClineBinerHilangValidationError(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("PATH", t.TempDir())
	mgr := manajerUjiToolBaru(newMockSettingsStore())
	_, err := mgr.Configure(context.Background(), ConfigureParams{
		ToolID: "cline", Mode: ModeModelOnly, Target: "gpt-5",
		GatewayURL: "http://localhost:8080/v1", APIKey: "kunci-cline",
	}, "http://localhost:8080/v1")
	wajibValidationErrorB1547(t, err, "biner cline tidak ditemukan")
}

// Hasil sunting .env Hermes yang bukan UTF-8 sah (gerbang
// pasca-sunting B-578): berkas sumbernya milik pengguna dan
// pesannya menamai keadaan berkas itu.
func TestB1547HasilSuntingEnvNonUTF8ValidationError(t *testing.T) {
	home := t.TempDir()
	envPath := filepath.Join(home, ".hermes", ".env")
	data := append(append([]byte{}, utf32TanpaBOM("A=😀\nB=2\nOPENAI_API_KEY=<redacted>\n", false)...), []byte(strings.Repeat("X", 8))...)
	tulisBerkasPRD(t, envPath, data)

	err := terapkanPRD(t, home, "hermes", "GANTI_kunci-prd")
	wajibValidationErrorB1547(t, err, "hasil sunting .env bukan UTF-8 sah")
}
