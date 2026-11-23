package docs_test

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"
)

// Batch 2 Putaran #33 — Unit A (dokumen):
//   - B-1280: README menyebut rentang migrasi "0001–0019" padahal
//     pohon migrations memuat 27 berkas s/d 0027. Test ini mengunci
//     angka rentang di README terhadap hitungan pohon migrations
//     yang sebenarnya (awalan numerik terkecil–terbesar).
//   - B-1281: README (bagian Option A) mengklaim installer
//     memasang "PostgreSQL 16, Redis 7", padahal install-native.sh
//     memasang paket postgresql/redis-server dari repositori
//     distro tanpa pin versi. Klaim basi itu tidak boleh hidup
//     lagi; bunyi penggantinya menyatakan versi mengikuti distro.
//   - B-1282: peta cmd/ di AGENTS.md menghilangkan
//     cmd/routex-apikey yang nyata ada dan dibangun Makefile.

func bacaBerkasB1280(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("B-1280: gagal membaca %s: %v", path, err)
	}
	return string(b)
}

func TestB1280RentangMigrasiReadmeSelarasPohon(t *testing.T) {
	berkas, err := filepath.Glob("../internal/database/migrations/*.sql")
	if err != nil || len(berkas) == 0 {
		t.Fatalf("B-1280: pohon migrations kosong/tidak terbaca: %v (%d berkas)", err, len(berkas))
	}
	angka := make([]int, 0, len(berkas))
	for _, f := range berkas {
		nama := filepath.Base(f)
		n, err := strconv.Atoi(strings.SplitN(nama, "_", 2)[0])
		if err != nil {
			t.Fatalf("B-1280: nama migrasi tanpa awalan numerik: %s", nama)
		}
		angka = append(angka, n)
	}
	sort.Ints(angka)
	rentang := fmt.Sprintf("%04d–%04d", angka[0], angka[len(angka)-1])

	readme := bacaBerkasB1280(t, "../README.md")
	if !strings.Contains(readme, rentang) {
		t.Errorf("B-1280: README tidak menyebut rentang migrasi aktual %q (%d berkas)", rentang, len(angka))
	}
	if rentang != "0001–0019" && strings.Contains(readme, "0001–0019") {
		t.Errorf("B-1280: README masih memuat rentang basi \"0001–0019\"")
	}
}

func TestB1281KlaimInstallerReadmeJujurSoalVersi(t *testing.T) {
	readme := bacaBerkasB1280(t, "../README.md")
	if strings.Contains(readme, "Installs Route-X, PostgreSQL 16, Redis 7, and Caddy") {
		t.Errorf("B-1281: README masih mengklaim installer memasang versi terpaku " +
			"\"PostgreSQL 16, Redis 7\" padahal install-native.sh tidak mem-pin versi")
	}
}

func TestB1282PetaCmdAgentsMemuatRoutexApikey(t *testing.T) {
	agents := bacaBerkasB1280(t, "../AGENTS.md")
	if !strings.Contains(agents, "cmd/routex-apikey/") {
		t.Errorf("B-1282: peta cmd/ di AGENTS.md tidak memuat cmd/routex-apikey/")
	}
	if _, err := os.Stat("../cmd/routex-apikey"); err != nil {
		t.Fatalf("B-1282: direktori cmd/routex-apikey tidak ada: %v", err)
	}
}
