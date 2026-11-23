package docs_test

// p78_b1594_paritas_cli_test.go — pengunci B-1594 K-2 (Putaran Bersih #78):
// routex-rotate tidak punya jalur bangun apa pun.
//
// Runbook operasi (docs/runbook-operasi.md) memerintahkan operator
// menjalankan routex-rotate pada prosedur rotasi ENCRYPTION_KEY —
// prosedur keamanan kritis — tetapi target build-cli Makefile hanya
// membangun routex-apikey. Operator yang hanya berbekal artefak hasil
// `make build` tidak bisa mengikuti runbook itu.
//
// Test ini mengunci paritasnya dari dua arah:
//  1. Setiap biner pembantu di cmd/ (semua cmd selain ai-gateway,
//     sang gateway itu sendiri) wajib dibangun oleh target build-cli
//     Makefile — daftar pembantu dibaca dari pohon cmd/, bukan
//     ditulis tangan, supaya pembantu ketiga di masa depan ikut
//     terjaga.
//  2. Setiap biner pembantu yang dirujuk runbook operasi sebagai
//     perintah wajib termasuk yang dibangun build-cli.

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

func p78Baca(t *testing.T, jalur string) string {
	t.Helper()
	b, err := os.ReadFile(jalur)
	if err != nil {
		t.Fatalf("baca %s: %v", jalur, err)
	}
	return string(b)
}

// p78Pembantu mengembalikan nama-nama biner pembantu: direktori di
// cmd/ selain ai-gateway.
func p78Pembantu(t *testing.T) []string {
	t.Helper()
	entri, err := os.ReadDir("../cmd")
	if err != nil {
		t.Fatalf("baca ../cmd: %v", err)
	}
	var nama []string
	for _, e := range entri {
		if e.IsDir() && e.Name() != "ai-gateway" {
			nama = append(nama, e.Name())
		}
	}
	if len(nama) == 0 {
		t.Fatal("tidak ada biner pembantu yang terbaca dari ../cmd — penjaga hampa tidak sah")
	}
	return nama
}

// p78ResepBuildCLI mengekstrak baris-baris resep target build-cli
// dari Makefile (baris sesudah "build-cli:" yang diawali tab, sampai
// baris pertama yang bukan resep).
func p78ResepBuildCLI(t *testing.T, makefile string) string {
	t.Helper()
	baris := strings.Split(makefile, "\n")
	var resep []string
	diDalam := false
	for _, b := range baris {
		if strings.HasPrefix(b, "build-cli:") {
			diDalam = true
			continue
		}
		if diDalam {
			if strings.HasPrefix(b, "\t") {
				resep = append(resep, b)
				continue
			}
			break
		}
	}
	if len(resep) == 0 {
		t.Fatal("resep target build-cli tidak ditemukan di Makefile")
	}
	return strings.Join(resep, "\n")
}

func TestP78B1594BuildCLIMembangunSemuaPembantu(t *testing.T) {
	makefile := p78Baca(t, "../Makefile")
	resep := p78ResepBuildCLI(t, makefile)

	for _, nama := range p78Pembantu(t) {
		if !strings.Contains(resep, "./cmd/"+nama) || !strings.Contains(resep, "bin/"+nama) {
			t.Errorf("target build-cli tidak membangun %s (resep: %q) — runbook/dokumen yang merujuknya tidak bisa diikuti dari hasil make build-cli", nama, resep)
		}
	}
}

var polaPerintahPembantu = regexp.MustCompile(`routex-[a-z]+`)

func TestP78B1594RunbookHanyaMerujukPembantuYangTerbangun(t *testing.T) {
	makefile := p78Baca(t, "../Makefile")
	resep := p78ResepBuildCLI(t, makefile)
	runbook := p78Baca(t, "../docs/runbook-operasi.md")

	pembantu := map[string]bool{}
	for _, nama := range p78Pembantu(t) {
		pembantu[nama] = true
	}

	dirujuk := map[string]bool{}
	for _, token := range polaPerintahPembantu.FindAllString(runbook, -1) {
		if pembantu[token] {
			dirujuk[token] = true
		}
	}
	if !dirujuk["routex-rotate"] {
		t.Fatal("runbook operasi tidak lagi merujuk routex-rotate — prasyarat penjaga berubah, periksa ulang test ini")
	}
	for nama := range dirujuk {
		if !strings.Contains(resep, "./cmd/"+nama) {
			t.Errorf("runbook operasi merujuk %s sebagai perintah, tetapi build-cli tidak membangunnya", nama)
		}
	}
}
