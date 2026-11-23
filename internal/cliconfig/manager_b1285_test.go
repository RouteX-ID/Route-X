package cliconfig

// Uji pengunci B-1285: cabang nvm pada findBinary wajib menerapkan
// uji kelayakan yang sama dengan cabang kandidat standar — berkas
// harus ada, bukan direktori, dan berbit eksekusi. Sebelum perbaikan
// hasil glob nvm dikembalikan apa adanya: berkas non-eksekutabel
// bahkan direktori bernama sama terbaca sebagai biner terpasang
// (positif palsu "terpasang").

import (
	"os"
	"path/filepath"
	"testing"
)

func TestB1285FindBinaryNvmMenolakNonEksekutabel(t *testing.T) {
	m := &Manager{}

	// Berkas biasa tanpa bit eksekusi di jalur nvm: ditolak.
	home := t.TempDir()
	p := filepath.Join(home, ".nvm", "versions", "node", "v20.0.0", "bin", "claude")
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte("bukan biner"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := m.findBinary([]string{"claude"}, home); got != "" {
		t.Errorf("findBinary mengembalikan berkas non-eksekutabel %q, mau \"\"", got)
	}

	// Direktori bernama sama di jalur nvm: ditolak.
	home2 := t.TempDir()
	p2 := filepath.Join(home2, ".nvm", "versions", "node", "v20.0.0", "bin", "claude")
	if err := os.MkdirAll(p2, 0o755); err != nil {
		t.Fatal(err)
	}
	if got := m.findBinary([]string{"claude"}, home2); got != "" {
		t.Errorf("findBinary mengembalikan direktori %q, mau \"\"", got)
	}

	// Kontrol positif: eksekutabel sungguhan di jalur nvm tetap
	// ditemukan, dan versi tertinggi yang LAYAK yang menang walau
	// versi lebih tinggi ada tetapi tidak eksekutabel.
	home3 := t.TempDir()
	p3 := filepath.Join(home3, ".nvm", "versions", "node", "v20.0.0", "bin", "claude")
	if err := os.MkdirAll(filepath.Dir(p3), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p3, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	p4 := filepath.Join(home3, ".nvm", "versions", "node", "v99.0.0", "bin", "claude")
	if err := os.MkdirAll(filepath.Dir(p4), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p4, []byte("bukan biner"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := m.findBinary([]string{"claude"}, home3); got != p3 {
		t.Errorf("kontrol positif gagal: findBinary=%q mau %q (v99 non-eksekutabel harus dilewati)", got, p3)
	}
}
