package docs_test

import (
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"testing"
)

// B-1277: angka operasi API di README (baris "Coverage note")
// sempat basi — tertulis 158 operasi + 138 admin ketika hitungan
// sumbernya sudah 160 + 140. Test ini mengunci angka cetak README
// terhadap TIGA hitungan sumber yang independen:
//   - total operasi yang terdokumentasi di docs/openapi.yaml;
//   - operasi admin terdokumentasi (path /api/admin di openapi.yaml);
//   - registrasi rute chi di internal/admin/*.go (non-test).
//
// Klaim README berbentuk "documents **N operations**" dan
// "all **A of A** registered admin operations": N wajib sama
// dengan total openapi, dan A wajib sama dengan operasi admin
// terdokumentasi SEKALIGUS registrasi chi — jadi klaim
// "seluruhnya terdokumentasi" ikut terkunci, bukan hanya angkanya.

var metodeOpenAPI = map[string]bool{
	"get": true, "put": true, "post": true, "delete": true,
	"patch": true, "head": true, "options": true, "trace": true,
}

// hitungOperasiOpenAPI mengurai docs/openapi.yaml per indentasi
// (format berkas ini teratur: kunci path dua spasi, metode empat
// spasi di bawah "paths:") dan mengembalikan total operasi serta
// operasi pada path /api/admin.
func hitungOperasiOpenAPI(t *testing.T) (total, admin int) {
	t.Helper()
	b, err := os.ReadFile("../docs/openapi.yaml")
	if err != nil {
		t.Fatalf("B-1277: gagal membaca openapi.yaml: %v", err)
	}
	rePath := regexp.MustCompile(`^  (/\S+):\s*$`)
	reMetode := regexp.MustCompile(`^    ([a-z]+):\s*$`)
	reTop := regexp.MustCompile(`^[a-zA-Z]`)
	dalamPaths := false
	jalur := ""
	for _, baris := range strings.Split(string(b), "\n") {
		if baris == "paths:" {
			dalamPaths = true
			continue
		}
		if !dalamPaths {
			continue
		}
		if reTop.MatchString(baris) {
			dalamPaths = false
			continue
		}
		if m := rePath.FindStringSubmatch(baris); m != nil {
			jalur = m[1]
			continue
		}
		if m := reMetode.FindStringSubmatch(baris); m != nil && metodeOpenAPI[m[1]] && jalur != "" {
			total++
			if strings.HasPrefix(jalur, "/api/admin") {
				admin++
			}
		}
	}
	if total == 0 {
		t.Fatal("B-1277: nol operasi terhitung di openapi.yaml — pola urai berubah?")
	}
	return total, admin
}

// hitungRegistrasiChiAdmin menghitung registrasi rute chi di
// internal/admin/*.go (non-test): pemanggilan metode HTTP yang
// argumen pertamanya literal path berawalan "/" — bentuk yang
// dipakai seluruh pendaftaran rute paket ini (langsung pada
// router maupun lewat rantai With(...)).
func hitungRegistrasiChiAdmin(t *testing.T) int {
	t.Helper()
	re := regexp.MustCompile(`\.(Get|Post|Put|Patch|Delete)\("/`)
	berkas, err := filepath.Glob("../internal/admin/*.go")
	if err != nil || len(berkas) == 0 {
		t.Fatalf("B-1277: gagal mengglob internal/admin: %v", err)
	}
	sort.Strings(berkas)
	total := 0
	for _, f := range berkas {
		if strings.HasSuffix(f, "_test.go") {
			continue
		}
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatalf("B-1277: gagal membaca %s: %v", f, err)
		}
		total += len(re.FindAllString(string(b), -1))
	}
	if total == 0 {
		t.Fatal("B-1277: nol registrasi chi terhitung — pola hitung berubah?")
	}
	return total
}

func TestB1277AngkaOperasiReadmeSelarasSumber(t *testing.T) {
	readme, err := os.ReadFile("../README.md")
	if err != nil {
		t.Fatalf("B-1277: gagal membaca README: %v", err)
	}
	teks := string(readme)

	// Angka basi yang tercatat di backlog tidak boleh hidup lagi.
	for _, s := range []string{"**158 operations**", "**138 of 138**"} {
		if strings.Contains(teks, s) {
			t.Errorf("B-1277: README masih memuat angka basi %q", s)
		}
	}

	totalAPI, adminAPI := hitungOperasiOpenAPI(t)
	chiAdmin := hitungRegistrasiChiAdmin(t)

	mTotal := regexp.MustCompile(`documents \*\*(\d+) operations\*\*`).FindStringSubmatch(teks)
	if mTotal == nil {
		t.Fatal("B-1277: klaim 'documents **N operations**' tidak ditemukan di README")
	}
	nKlaim, _ := strconv.Atoi(mTotal[1])
	if nKlaim != totalAPI {
		t.Errorf("B-1277: README mengklaim %d operations, openapi.yaml memuat %d", nKlaim, totalAPI)
	}

	mAdmin := regexp.MustCompile(`all \*\*(\d+) of (\d+)\*\* registered admin operations`).FindStringSubmatch(teks)
	if mAdmin == nil {
		t.Fatal("B-1277: klaim 'all **A of A** registered admin operations' tidak ditemukan di README")
	}
	aDok, _ := strconv.Atoi(mAdmin[1])
	aReg, _ := strconv.Atoi(mAdmin[2])
	if aDok != adminAPI {
		t.Errorf("B-1277: README mengklaim %d operasi admin terdokumentasi, openapi.yaml memuat %d", aDok, adminAPI)
	}
	if aReg != chiAdmin {
		t.Errorf("B-1277: README mengklaim %d operasi admin terdaftar, registrasi chi internal/admin = %d", aReg, chiAdmin)
	}
	if adminAPI != chiAdmin {
		t.Errorf("B-1277: operasi admin terdokumentasi (%d) != registrasi chi (%d) — klaim 'seluruhnya terdokumentasi' gugur", adminAPI, chiAdmin)
	}
}
