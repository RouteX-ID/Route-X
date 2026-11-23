package cliconfig

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
)

// Berkas ini memuat test pengunci B-1273: Configure Hermes menulis
// REFERENSI `${OPENAI_API_KEY}` sebagai api_key di
// ~/.hermes/config.yaml (resep terverifikasi 9router, terbukti live
// oleh selidik Hermes 16 Nov 2026 — Hermes menyelesaikan referensi
// itu dari ~/.hermes/.env dan mengautentikasi), sedangkan NILAI
// kunci hanya hidup di ~/.hermes/.env. Bentuk lama (B-164) menanam
// nilai harfiah di config.yaml sehingga rahasia hidup di dua berkas.

// TestB1273BlokModelHermesMemakaiReferensiEnv mengunci bentuk blok
// model: tanpa nilai kunci harfiah, dengan baris referensi persis,
// dan lolos verifikasi hasil Hermes.
func TestB1273BlokModelHermesMemakaiReferensiEnv(t *testing.T) {
	const kunci = "GANTI_kunci-b1273"
	hasil := susunBlokModelHermes("", "model-uji", "http://localhost:8080/v1", kunci)
	if strings.Contains(hasil, kunci) {
		t.Errorf("B-1273: blok model memuat nilai kunci harfiah:\n%s", hasil)
	}
	if !strings.Contains(hasil, "  api_key: ${OPENAI_API_KEY}") {
		t.Errorf("B-1273: blok model tidak memuat referensi ${OPENAI_API_KEY}:\n%s", hasil)
	}
	if err := verifikasiHasilHermes(hasil, "model-uji", "http://localhost:8080/v1", kunci); err != nil {
		t.Errorf("B-1273: verifikasi hasil menolak bentuk referensi: %v", err)
	}
}

// TestB1273ConfigureHermesKunciHanyaDiEnv mengunci jalur Configure
// penuh: config.yaml di cakram bebas nilai kunci dan memuat
// referensi, .env menerima nilainya; konfigurasi ulang tanpa kunci
// baru mempertahankan bentuk itu (kunci efektif tersimpan ala
// B-215, kini sebagai referensi + .env).
func TestB1273ConfigureHermesKunciHanyaDiEnv(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	ctx := context.Background()
	store := newMockSettingsStore()
	mgr := manajerUjiCipher(t, store)

	const kunci = "GANTI_kunci-b1273"
	if _, err := mgr.Configure(ctx, ConfigureParams{
		ToolID: "hermes", Mode: ModeModelOnly, Target: "model-uji",
		GatewayURL: "http://localhost:8080/v1", APIKey: kunci,
	}, "http://localhost:8080/v1"); err != nil {
		t.Fatalf("Configure hermes: %v", err)
	}
	cfg := bacaBerkasUji(t, filepath.Join(home, ".hermes", "config.yaml"))
	if strings.Contains(cfg, kunci) {
		t.Errorf("B-1273: config.yaml memuat nilai kunci harfiah:\n%s", cfg)
	}
	if !strings.Contains(cfg, "api_key: ${OPENAI_API_KEY}") {
		t.Errorf("B-1273: config.yaml tidak memuat referensi ${OPENAI_API_KEY}:\n%s", cfg)
	}
	env := bacaBerkasUji(t, filepath.Join(home, ".hermes", ".env"))
	if !strings.Contains(env, "OPENAI_API_KEY="+kunci) {
		t.Errorf("B-1273: .env tidak menerima nilai kunci:\n%s", env)
	}

	if _, err := mgr.Configure(ctx, ConfigureParams{
		ToolID: "hermes", Mode: ModeModelOnly, Target: "model-lain",
		GatewayURL: "http://localhost:8080/v1",
	}, "http://localhost:8080/v1"); err != nil {
		t.Fatalf("Configure hermes ulang tanpa kunci: %v", err)
	}
	cfg2 := bacaBerkasUji(t, filepath.Join(home, ".hermes", "config.yaml"))
	if strings.Contains(cfg2, kunci) {
		t.Errorf("B-1273: konfigurasi ulang menanam lagi nilai kunci harfiah:\n%s", cfg2)
	}
	if !strings.Contains(cfg2, "api_key: ${OPENAI_API_KEY}") {
		t.Errorf("B-1273: konfigurasi ulang menghilangkan referensi ${OPENAI_API_KEY}:\n%s", cfg2)
	}
	env2 := bacaBerkasUji(t, filepath.Join(home, ".hermes", ".env"))
	if !strings.Contains(env2, "OPENAI_API_KEY="+kunci) {
		t.Errorf("B-1273: konfigurasi ulang menghilangkan nilai kunci dari .env:\n%s", env2)
	}
}
