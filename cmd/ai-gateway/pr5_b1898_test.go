package main

import (
	"os"
	"strings"
	"testing"

	"github.com/pelletier/go-toml/v2"
)

// TestPR5KeandalanOpsB1898 mengunci B-1898: grace shutdown compose/fly
// menampung worst-case 55 detik, retention-check menampilkan partisi
// anak, dan installer punya rollback .bak inline di §8.
func TestPR5KeandalanOpsB1898(t *testing.T) {
	baca := func(path string) string {
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("baca %s: %v", path, err)
		}
		return string(b)
	}
	compose := baca("../../docker-compose.yml")
	if !strings.Contains(compose, "stop_grace_period: 60s") {
		t.Error("docker-compose.yml tanpa stop_grace_period 60s")
	}
	// Redis tidak boleh memblokir start (cold-start degraded); db wajib sehat.
	if !strings.Contains(compose, "redis:\n        condition: service_started") {
		t.Error("docker-compose.yml: redis bukan service_started")
	}
	if !strings.Contains(compose, "db:\n        condition: service_healthy") {
		t.Error("docker-compose.yml: db bukan service_healthy")
	}
	// fly.toml diparse sungguhan: kill_timeout WAJIB top-level, bukan [env].
	var fly map[string]any
	if err := toml.Unmarshal([]byte(baca("../../fly.toml")), &fly); err != nil {
		t.Fatalf("parse fly.toml: %v", err)
	}
	if kt, ok := fly["kill_timeout"].(int64); !ok || kt != 60 {
		t.Errorf("kill_timeout top-level fly.toml = %v, mau 60", fly["kill_timeout"])
	}
	if env, ok := fly["env"].(map[string]any); ok {
		if _, ada := env["kill_timeout"]; ada {
			t.Error("kill_timeout terperangkap di [env] fly.toml")
		}
	}
	ret := baca("../../scripts/ops/retention-check.sql")
	if !strings.Contains(ret, "c.relname as partisi") || strings.Contains(ret, "p.relname as partisi") {
		t.Error("retention-check.sql masih menampilkan nama induk sebagai partisi")
	}
	inst := baca("../../install-native.sh")
	for _, wajib := range []string{"ai-gateway.bak", "Rollback berhasil", "rollback_biner_lama", "CADANGAN_LARI"} {
		if !strings.Contains(inst, wajib) {
			t.Errorf("install-native.sh tanpa %q", wajib)
		}
	}
	if strings.Contains(inst, "cadangkan_biner_lama") {
		t.Error("helper cadangkan_biner_lama di luar §8 masih ada — segmen standalone patah")
	}
	if n := strings.Count(inst, `mv -f "$STAGE_DIR/ai-gateway.bak" "$CADANGAN_BINER"`); n != 3 {
		t.Errorf("pencadangan atomik inline %d kali, mau 3 (tiga jalur pasang)", n)
	}
	// Definisi rollback + pencadangan pertama wajib di dalam §8.
	awal8 := strings.Index(inst, "# 8. Memasang Biner")
	akhir8 := strings.Index(inst, "# 9. Konfigurasi")
	if awal8 < 0 || akhir8 < 0 || awal8 > akhir8 {
		t.Fatal("jangkar §8/§9 tidak ditemukan")
	}
	seg8 := inst[awal8:akhir8]
	for _, wajib := range []string{"rollback_biner_lama() {", "CADANGAN_LARI=1", ".ai-gateway.bak.$$", "flock 9", "ROUTEX_SEGMENT_STANDALONE"} {
		if !strings.Contains(seg8, wajib) {
			t.Errorf("segmen §8 tanpa %q", wajib)
		}
	}
}
