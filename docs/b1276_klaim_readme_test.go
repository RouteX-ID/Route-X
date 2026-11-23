package docs_test

import (
	"fmt"
	"os"
	"regexp"
	"strings"
	"testing"
)

// B-1276: klaim prosa README tentang dukungan perkakas CLI dan
// komentar UnsupportedReason di internal/cliconfig/types.go sempat
// basi sesudah pencabutan label Codex (MR !221) dan penutupan
// B-153 — README menyatakan Codex "belum dapat dikonfigurasi" dan
// gerbang live-nya "belum lulus", padahal keduanya sudah beres.
// Test ini mengunci keselarasan itu dari sumbernya langsung:
//   - string basi TIDAK boleh muncul lagi di README maupun
//     types.go;
//   - angka "all N registered tools" di README WAJIB sama dengan
//     hitungan entri registri di internal/cliconfig/tools.go;
//   - TIDAK boleh ada entri registri yang membawa
//     UnsupportedReason non-kosong selama README mengklaim
//     seluruh entri terdaftar dapat dikonfigurasi.

func bacaBerkasB1276(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("B-1276: gagal membaca %s: %v", path, err)
	}
	return string(b)
}

func TestB1276KlaimCLIDiReadmeSelarasRegistri(t *testing.T) {
	readme := bacaBerkasB1276(t, "../README.md")
	tools := bacaBerkasB1276(t, "../internal/cliconfig/tools.go")

	// String basi pasca-!221 tidak boleh hidup lagi di README.
	basi := []string{
		"10 of the 11",
		"not yet configurable",
		"remains honestly labelled temporarily unsupported",
		"stays labelled unsupported for now",
		"which has not happened yet",
		"which it has not yet",
	}
	for _, s := range basi {
		if strings.Contains(readme, s) {
			t.Errorf("B-1276: README masih memuat klaim basi %q", s)
		}
	}

	// Angka registri dihitung dari sumbernya, bukan ditebak.
	n := len(regexp.MustCompile(`(?m)^\s+ID:\s+"`).FindAllString(tools, -1))
	if n == 0 {
		t.Fatal("B-1276: tidak ada entri registri terhitung di tools.go — pola hitung berubah?")
	}
	for _, klaim := range []string{
		fmt.Sprintf("all %d registered tools", n),
		fmt.Sprintf("all %d registered terminal tools", n),
	} {
		if !strings.Contains(readme, klaim) {
			t.Errorf("B-1276: README tidak memuat klaim %q yang selaras registri (%d entri)", klaim, n)
		}
	}

	// Codex wajib hadir di enumerasi nama pada butir sinkronisasi CLI.
	if !strings.Contains(readme, "OpenAI Codex CLI, Grok Build") {
		t.Error("B-1276: enumerasi nama tool di README tidak memuat OpenAI Codex CLI")
	}

	// Premis "seluruhnya dapat dikonfigurasi": tidak ada entri yang
	// membawa alasan tidak-didukung non-kosong.
	if regexp.MustCompile(`UnsupportedReason:\s*"`).MatchString(tools) {
		t.Error("B-1276: ada entri tools.go dengan UnsupportedReason non-kosong — klaim README tidak lagi selaras")
	}
}

func TestB1276KomentarTypesGoTidakBasi(t *testing.T) {
	types := bacaBerkasB1276(t, "../internal/cliconfig/types.go")
	// Komentar Go dibungkus per baris dengan penanda "//" — ratakan
	// dulu agar frasa yang terpotong bungkus tetap tertangkap.
	rata := regexp.MustCompile(`[\s/]+`).ReplaceAllString(types, " ")
	for _, s := range []string{
		"hidup lagi untuk SATU entri SEMENTARA",
		"tetapi Configure-nya ditolak sampai gateway mendukung streaming pada v1 responses",
	} {
		if strings.Contains(rata, s) {
			t.Errorf("B-1276: komentar types.go masih memuat rumusan basi %q", s)
		}
	}
}
