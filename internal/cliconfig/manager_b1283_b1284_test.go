package cliconfig

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Berkas ini memuat test pengunci B-1283 + B-1284 (satu akar:
// jalur Configure Hermes TANPA kunci efektif — Configure tidak
// membawa kunci baru dan produk tidak menyimpan kunci untuk
// Hermes, jadi kunciEfektif kosong).
//
// B-1283: config warisan pra-B-1273 memuat api_key HARFIAH.
// Penulis blok (susunBlokModelHermes) hanya mengelola api_key
// bila kunci efektif ada, jadi pada jalur tanpa kunci kredensial
// hantu itu dipertahankan apa adanya di config.yaml. Yang benar:
// nilai harfiah warisan DIADOPSI sebagai kunci efektif jalannya
// Configure ini — ia adalah kredensial yang sedang dipakai
// Hermes — lalu diperlakukan persis seperti kunci biasa:
// config.yaml menerima referensi ${OPENAI_API_KEY} dan nilainya
// pindah ke .env. Kredensial tidak dimusnahkan, hanya dipindah
// ke rumah kanonik pasca-B-1273.
//
// B-1284: config warisan berbentuk REFERENSI ${OPENAI_API_KEY}
// tetapi .env tidak memuat nilainya dan tidak ada kunci di mana
// pun — Configure lama melaporkan sukses atas referensi yang
// menggantung (Hermes pasti gagal autentikasi: keadaan rusak
// berlabel sehat). Yang benar: Configure GAGAL JUJUR sebelum
// berkas apa pun ditulis. Bila .env memang memuat nilainya,
// referensi terselesaikan dan Configure tetap sukses (kontrol).

// TestB1283HermesWarisanHarfiahDiadopsiKeEnv mengunci B-1283:
// Configure tanpa kunci atas config berharfiah warisan berhasil,
// config.yaml akhir bebas nilai harfiah + memuat referensi, dan
// .env menerima nilai warisan itu.
func TestB1283HermesWarisanHarfiahDiadopsiKeEnv(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	const kunciWarisan = "GANTI_kunci-warisan-b1283"
	tulisBerkasUji(t, filepath.Join(home, ".hermes", "config.yaml"),
		"model:\n  provider: custom\n  default: model-lama\n  base_url: http://localhost:8080/v1\n  api_mode: chat_completions\n  api_key: "+kunciWarisan+"\n", 0600)
	mgr := manajerUjiCipher(t, newMockSettingsStore())
	if _, err := mgr.Configure(context.Background(), ConfigureParams{
		ToolID: "hermes", Mode: ModeModelOnly, Target: "model-baru",
		GatewayURL: "http://localhost:8080/v1",
	}, "http://localhost:8080/v1"); err != nil {
		t.Fatalf("B-1283: Configure tanpa kunci atas warisan harfiah harus berhasil (adopsi): %v", err)
	}
	cfg := bacaBerkasUji(t, filepath.Join(home, ".hermes", "config.yaml"))
	if strings.Contains(cfg, kunciWarisan) {
		t.Errorf("B-1283: config.yaml tetap memuat kunci harfiah warisan:\n%s", cfg)
	}
	if !strings.Contains(cfg, "api_key: ${OPENAI_API_KEY}") {
		t.Errorf("B-1283: config.yaml tidak memuat referensi ${OPENAI_API_KEY}:\n%s", cfg)
	}
	env := bacaBerkasUji(t, filepath.Join(home, ".hermes", ".env"))
	if !strings.Contains(env, "OPENAI_API_KEY="+kunciWarisan) {
		t.Errorf("B-1283: .env tidak menerima nilai kunci warisan hasil adopsi:\n%s", env)
	}
}

// TestB1283HermesWarisanFlowHarfiahDiadopsi mengunci B-1283 pada
// bentuk flow map: api_key harfiah di dalam flow map warisan ikut
// diadopsi (hilang dari config, pindah ke .env), sub-kunci
// tak-terkelola flow dipertahankan.
func TestB1283HermesWarisanFlowHarfiahDiadopsi(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	const kunciWarisan = "GANTI_kunci-flow-b1283"
	tulisBerkasUji(t, filepath.Join(home, ".hermes", "config.yaml"),
		"model: {default: model-lama, api_key: "+kunciWarisan+", catatan: jaga-saya}\n", 0600)
	mgr := manajerUjiCipher(t, newMockSettingsStore())
	if _, err := mgr.Configure(context.Background(), ConfigureParams{
		ToolID: "hermes", Mode: ModeModelOnly, Target: "model-baru",
		GatewayURL: "http://localhost:8080/v1",
	}, "http://localhost:8080/v1"); err != nil {
		t.Fatalf("B-1283: Configure atas warisan flow harfiah harus berhasil (adopsi): %v", err)
	}
	cfg := bacaBerkasUji(t, filepath.Join(home, ".hermes", "config.yaml"))
	if strings.Contains(cfg, kunciWarisan) {
		t.Errorf("B-1283: config.yaml tetap memuat kunci harfiah flow warisan:\n%s", cfg)
	}
	if !strings.Contains(cfg, "api_key: ${OPENAI_API_KEY}") || !strings.Contains(cfg, "catatan: jaga-saya") {
		t.Errorf("B-1283: hasil adopsi flow salah bentuk:\n%s", cfg)
	}
	env := bacaBerkasUji(t, filepath.Join(home, ".hermes", ".env"))
	if !strings.Contains(env, "OPENAI_API_KEY="+kunciWarisan) {
		t.Errorf("B-1283: .env tidak menerima nilai kunci flow hasil adopsi:\n%s", env)
	}
}

// TestB1284HermesReferensiMenggantungGagalJujur mengunci B-1284:
// config berbentuk referensi + .env absen + tanpa kunci di mana
// pun → Configure gagal jujur dan TIDAK menulis berkas apa pun
// (config.yaml utuh byte-persis, .env tetap absen).
func TestB1284HermesReferensiMenggantungGagalJujur(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	const asal = "model:\n  provider: custom\n  default: model-lama\n  base_url: http://localhost:8080/v1\n  api_mode: chat_completions\n  api_key: ${OPENAI_API_KEY}\n"
	cfgPath := filepath.Join(home, ".hermes", "config.yaml")
	tulisBerkasUji(t, cfgPath, asal, 0600)
	mgr := manajerUjiCipher(t, newMockSettingsStore())
	_, err := mgr.Configure(context.Background(), ConfigureParams{
		ToolID: "hermes", Mode: ModeModelOnly, Target: "model-baru",
		GatewayURL: "http://localhost:8080/v1",
	}, "http://localhost:8080/v1")
	if err == nil {
		t.Fatalf("B-1284: Configure sukses atas referensi ${OPENAI_API_KEY} yang menggantung (tanpa kunci baru/tersimpan, .env kosong)")
	}
	if got := bacaBerkasUji(t, cfgPath); got != asal {
		t.Errorf("B-1284: config.yaml berubah walau Configure gagal jujur:\n%s", got)
	}
	if _, errStat := os.Stat(filepath.Join(home, ".hermes", ".env")); !os.IsNotExist(errStat) {
		t.Errorf("B-1284: .env terbuat walau Configure gagal jujur")
	}
}

// TestB1284HermesReferensiTerselesaikanDariEnv adalah kontrol
// B-1284: config berbentuk referensi dan .env MEMANG memuat
// OPENAI_API_KEY → Configure tanpa kunci tetap sukses, referensi
// bertahan di config, nilai .env utuh.
func TestB1284HermesReferensiTerselesaikanDariEnv(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	const kunciEnv = "GANTI_kunci-env-b1284"
	tulisBerkasUji(t, filepath.Join(home, ".hermes", "config.yaml"),
		"model:\n  provider: custom\n  default: model-lama\n  base_url: http://localhost:8080/v1\n  api_mode: chat_completions\n  api_key: ${OPENAI_API_KEY}\n", 0600)
	tulisBerkasUji(t, filepath.Join(home, ".hermes", ".env"),
		"OPENAI_API_KEY="+kunciEnv+"\n", 0600)
	mgr := manajerUjiCipher(t, newMockSettingsStore())
	if _, err := mgr.Configure(context.Background(), ConfigureParams{
		ToolID: "hermes", Mode: ModeModelOnly, Target: "model-baru",
		GatewayURL: "http://localhost:8080/v1",
	}, "http://localhost:8080/v1"); err != nil {
		t.Fatalf("B-1284 kontrol: Configure harus sukses bila referensi terselesaikan dari .env: %v", err)
	}
	cfg := bacaBerkasUji(t, filepath.Join(home, ".hermes", "config.yaml"))
	if !strings.Contains(cfg, "api_key: ${OPENAI_API_KEY}") || strings.Contains(cfg, kunciEnv) {
		t.Errorf("B-1284 kontrol: config.yaml salah bentuk:\n%s", cfg)
	}
	env := bacaBerkasUji(t, filepath.Join(home, ".hermes", ".env"))
	if !strings.Contains(env, "OPENAI_API_KEY="+kunciEnv) {
		t.Errorf("B-1284 kontrol: nilai .env tidak utuh:\n%s", env)
	}
}
