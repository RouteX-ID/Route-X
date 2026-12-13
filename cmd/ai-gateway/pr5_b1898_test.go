package main

import (
	"os"
	"strings"
	"testing"
)

// TestPR5KeandalanOpsB1898 mengunci B-1898: grace shutdown compose/fly
// menampung worst-case 55 detik, retention-check menampilkan partisi
// anak, dan installer punya rollback .bak.
func TestPR5KeandalanOpsB1898(t *testing.T) {
	baca := func(path string) string {
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("baca %s: %v", path, err)
		}
		return string(b)
	}
	if compose := baca("../../docker-compose.yml"); !strings.Contains(compose, "stop_grace_period: 60s") {
		t.Error("docker-compose.yml tanpa stop_grace_period 60s")
	}
	if fly := baca("../../fly.toml"); !strings.Contains(fly, "kill_timeout = 60") {
		t.Error("fly.toml tanpa kill_timeout 60")
	}
	ret := baca("../../scripts/ops/retention-check.sql")
	if !strings.Contains(ret, "c.relname as partisi") || strings.Contains(ret, "p.relname as partisi") {
		t.Error("retention-check.sql masih menampilkan nama induk sebagai partisi")
	}
	inst := baca("../../install-native.sh")
	for _, wajib := range []string{"cadangkan_biner_lama", "ai-gateway.bak", "Rollback berhasil"} {
		if !strings.Contains(inst, wajib) {
			t.Errorf("install-native.sh tanpa %q", wajib)
		}
	}
	if n := strings.Count(inst, "cadangkan_biner_lama\n"); n < 3 {
		t.Errorf("cadangkan_biner_lama dipanggil %d kali, mau >=3 (tiga jalur pasang)", n)
	}
}
