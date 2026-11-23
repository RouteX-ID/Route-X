package docs_test

import (
	"os"
	"strings"
	"testing"
)

// Putaran #60 (K-3): komentar .env.example dulu menyamaratakan dua
// syarat kunci yang berbeda — "ENCRYPTION_KEY & API_KEY_PEPPER wajib
// base64 yang didekode 32 byte". Kode (internal/config) mewajibkan
// ENCRYPTION_KEY tepat 32 byte (requiredKeyBytes) tetapi
// API_KEY_PEPPER minimal 32 byte (requiredKeyBytesMin). Bukti live
// Putaran #60 (goresan, biner main 4e692dd9): boot dengan
// API_KEY_PEPPER base64 48 byte LOLOS dan gateway sehat, sementara
// ENCRYPTION_KEY 48 byte (heksadesimal 64 karakter) ditolak. Templat
// .env.fly.example sudah benar sejak awal ("API_KEY_PEPPER base64
// min 32 byte"); test ini mengunci .env.example agar tidak kembali
// menyamaratakan keduanya.

func TestP60EnvExampleBedakanSyaratKunci(t *testing.T) {
	b, err := os.ReadFile("../.env.example")
	if err != nil {
		t.Fatalf("P60: gagal membaca ../.env.example: %v", err)
	}
	isi := string(b)

	// Frasa penyamarataan lama tidak boleh hidup lagi.
	if strings.Contains(isi, "ENCRYPTION_KEY & API_KEY_PEPPER wajib base64 yang didekode 32 byte") {
		t.Error("P60: .env.example masih menyamaratakan syarat ENCRYPTION_KEY dan API_KEY_PEPPER sebagai tepat 32 byte")
	}
	// Syarat masing-masing wajib dinyatakan dengan kata yang benar.
	if !strings.Contains(isi, "ENCRYPTION_KEY wajib base64 yang didekode TEPAT 32 byte") {
		t.Error("P60: .env.example tidak menyatakan ENCRYPTION_KEY tepat 32 byte")
	}
	if !strings.Contains(isi, "API_KEY_PEPPER wajib base64 yang didekode") ||
		!strings.Contains(isi, "MINIMAL 32 byte") {
		t.Error("P60: .env.example tidak menyatakan API_KEY_PEPPER minimal 32 byte")
	}
}
