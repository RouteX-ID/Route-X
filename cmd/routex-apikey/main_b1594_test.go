package main

// main_b1594_test.go — pengunci B-1594 K-3 (Putaran Bersih #78):
// teks usage() utama routex-apikey menghilangkan flag -expires-days.
//
// Flag itu nyata: terdaftar di FlagSet create, tervalidasi 1–730 di
// validate(), dan tampil pada keluaran `create -h` (PrintDefaults dari
// FlagSet yang sama). Tetapi daftar "Flag create" pada usage utama
// tidak memuatnya, sehingga operator yang hanya membaca --help utama
// tidak tahu fitur kedaluwarsa ada.
//
// Test ini mengunci paritasnya secara mekanis, bukan dengan daftar
// flag yang ditulis tangan (daftar tangan akan basi lagi): nama flag
// diambil dari PrintDefaults FlagSet create yang sebenarnya, lalu
// setiap nama wajib muncul di teks usage utama.

import (
	"bytes"
	"context"
	"regexp"
	"strings"
	"testing"
)

// polaFlagDefaults menangkap nama flag dari keluaran PrintDefaults:
// baris flag diawali dua spasi lalu "-nama".
var polaFlagDefaults = regexp.MustCompile(`(?m)^  -([a-z][a-z0-9-]*)\b`)

func TestB1594UsageMemuatSemuaFlagCreate(t *testing.T) {
	// Teks usage utama persis seperti yang dicetak --help.
	out := &bytes.Buffer{}
	if code := run(context.Background(), []string{"--help"}, out, &bytes.Buffer{}); code != 0 {
		t.Fatalf("run --help = %d, mau 0", code)
	}
	usage := out.String()

	// PrintDefaults dari FlagSet create: `create -h` berhenti di
	// fs.Parse dengan ErrHelp dan mencetak seluruh flag terdaftar ke
	// errOut, sebelum ada sentuhan DB. Kode keluarnya 1 pada jalur
	// ini (perilaku lama, di luar cakupan B-1594) — yang dipakai di
	// sini hanya teksnya.
	errOut := &bytes.Buffer{}
	_ = run(context.Background(), []string{"create", "-h"}, &bytes.Buffer{}, errOut)
	defaults := errOut.String()

	nama := polaFlagDefaults.FindAllStringSubmatch(defaults, -1)
	if len(nama) == 0 {
		t.Fatalf("tidak ada flag yang terbaca dari PrintDefaults create; keluaran: %q", defaults)
	}

	terdaftar := map[string]bool{}
	for _, m := range nama {
		terdaftar[m[1]] = true
	}
	// Penjaga anti-hampa: FlagSet create memang memuat flag-flag ini;
	// bila ekstraksi di atas suatu hari membaca nol darinya, test
	// harus gagal keras, bukan lulus kosong.
	for _, wajib := range []string{"name", "live", "scope", "owner", "db-url", "expires-days"} {
		if !terdaftar[wajib] {
			t.Fatalf("flag %q tidak ditemukan pada PrintDefaults create; ekstraksi membaca %v", wajib, terdaftar)
		}
	}

	for namaFlag := range terdaftar {
		if !strings.Contains(usage, "-"+namaFlag) {
			t.Errorf("usage utama tidak memuat flag create -%s, padahal flag itu terdaftar dan berfungsi", namaFlag)
		}
	}
}
