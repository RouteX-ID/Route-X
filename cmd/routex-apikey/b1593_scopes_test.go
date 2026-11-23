package main

// b1593_scopes_test.go — pengunci B-1593 sisi CLI routex-apikey:
// pembuatan kunci berscope hampa (usage:read/admin:read/admin:write)
// ditolak validate() dengan pesan yang menyebut daftar valid yang
// baru, dan teks usage() tidak lagi mengiklankan ketiganya. Di pohon
// lama validate() menerimanya dan usage() memuat contoh
// --scope admin:read (MERAH); sesudah B-1593 keduanya bersih (HIJAU).

import (
	"bytes"
	"strings"
	"testing"
)

func TestB1593ValidateMenolakScopeHampa(t *testing.T) {
	for _, s := range []string{"usage:read", "admin:read", "admin:write"} {
		err := createOptions{name: "ci", scopes: scopeFlag{s}}.validate()
		if err == nil {
			t.Errorf("validate() menerima scope hampa %q, mau ditolak (B-1593)", s)
			continue
		}
		if !strings.Contains(err.Error(), "inference, models:read") {
			t.Errorf("pesan penolakan %q tidak menyebut daftar valid baru: %v", s, err)
		}
	}
}

func TestB1593UsageTanpaScopeHampa(t *testing.T) {
	out := &bytes.Buffer{}
	usage(out)
	teks := out.String()
	for _, s := range []string{"usage:read", "admin:read", "admin:write"} {
		if strings.Contains(teks, s) {
			t.Errorf("usage() masih mengiklankan scope hampa %q (B-1593)", s)
		}
	}
	if !strings.Contains(teks, "inference, models:read") {
		t.Errorf("usage() tidak menyebut daftar cakupan valid yang baru")
	}
}
