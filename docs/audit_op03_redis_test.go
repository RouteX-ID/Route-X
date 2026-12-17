package docs_test

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// AUDIT OP03 (B-1969): panduan menyebut "Redis 7" seolah satu
// versi untuk semua jalur, padahal Docker Compose dan kedua
// definisi CI mengunci Redis 8.2, sedangkan paket native
// mengikuti distribusi. Operator/kontributor bisa mereproduksi
// masalah dengan versi berbeda dari CI tanpa menyadarinya.
//
// Matriks yang dikunci uji ini (sebagian sesuai panduan audit —
// tidak ada klaim dua versi sama-sama diuji CI):
//   - minimum yang didukung: Redis 7 atau lebih baru;
//   - paket native: mengikuti distribusi (mis. Ubuntu 24.04
//     menyediakan Redis 7), bukan pin installer;
//   - Docker Compose + CI: dikunci ke versi image yang sama,
//     dan versi kunci itu disebut eksplisit di README +
//     CONTRIBUTING supaya perubahan versi image memaksa
//     pembaruan panduan pada perubahan yang sama.
func TestAuditOP03MatriksVersiRedis(t *testing.T) {
	baca := func(path string) string {
		t.Helper()
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("OP03: gagal membaca %s: %v", path, err)
		}
		return string(b)
	}
	readme := baca("../README.md")
	contributing := baca("../CONTRIBUTING.md")
	compose := baca("../docker-compose.yml")
	ci := baca("../.github/workflows/ci.yml")
	ciCompose := baca("../.github/ci/ci-compose.yml")

	// Versi kunci kontainer harus sama di ketiga definisi.
	versiImage := func(nama, isi string) string {
		t.Helper()
		m := regexp.MustCompile(`image:\s*redis:([0-9]+\.[0-9]+)`).FindStringSubmatch(isi)
		if m == nil {
			t.Fatalf("OP03: %s tidak memuat image redis:<versi>", nama)
		}
		return m[1]
	}
	versiCompose := versiImage("docker-compose.yml", compose)
	versiCI := versiImage(".github/workflows/ci.yml", ci)
	versiCICompose := versiImage(".github/ci/ci-compose.yml", ciCompose)
	if versiCompose != versiCI || versiCompose != versiCICompose {
		t.Fatalf("OP03: versi Redis kontainer tidak seragam: compose=%s ci=%s ci-compose=%s",
			versiCompose, versiCI, versiCICompose)
	}
	terkunci := "Redis " + versiCompose

	// Badge dan prasyarat menyebut minimum, bukan satu versi.
	for _, mau := range []string{
		"badge/Redis-7%2B",
		`alt="Redis 7 or newer"`,
		"**Redis 7 or newer**",
		"Redis 7 or newer reachable",
		"Redis 7+<br/>",
	} {
		if !strings.Contains(readme, mau) {
			t.Errorf("OP03: README tidak memuat %q (minimum Redis 7+)", mau)
		}
	}
	if !strings.Contains(contributing, "**Redis 7 or newer**") {
		t.Error("OP03: CONTRIBUTING tidak menyebut minimum **Redis 7 or newer**")
	}

	// Versi kunci Docker/CI disebut eksplisit di kedua panduan.
	for nama, isi := range map[string]string{"README": readme, "CONTRIBUTING": contributing} {
		if !strings.Contains(isi, terkunci) {
			t.Errorf("OP03: %s tidak menyebut versi kunci kontainer/CI %q", nama, terkunci)
		}
		if !strings.Contains(isi, "Docker") || !strings.Contains(isi, "CI") {
			t.Errorf("OP03: %s tidak membedakan jalur Docker/CI dari minimum", nama)
		}
	}

	// Paket native dibedakan: mengikuti distribusi, contoh
	// Ubuntu 24.04 = Redis 7, tanpa klaim itulah versi yang
	// dikembangkan/diuji (CI justru memakai versi kunci).
	if !strings.Contains(readme, "Ubuntu 24.04, for example, provides PostgreSQL 16 and Redis 7") {
		t.Error("OP03: README tidak memberi contoh paket native distro (Ubuntu 24.04 Redis 7)")
	}
	if strings.Contains(readme, "the versions Route-X is developed and tested against") {
		t.Error("OP03: README masih mengklaim versi distro adalah versi yang dikembangkan/diuji, padahal CI mengunci " + terkunci)
	}

	// Tidak ada lagi klaim telanjang "Redis 7" sebagai syarat
	// tunggal di titik-titik prasyarat lama.
	for _, basi := range []string{
		"badge/Redis-7-",
		"**Redis 7** are required",
		"PostgreSQL 16 and Redis 7 reachable",
		"**PostgreSQL 16**, **Redis 7**",
		"Redis 7<br/>",
	} {
		if strings.Contains(readme, basi) {
			t.Errorf("OP03: README masih memuat klaim versi tunggal basi %q", basi)
		}
	}
	if strings.Contains(contributing, "**PostgreSQL 16**, **Redis 7**") {
		t.Error("OP03: CONTRIBUTING masih memuat klaim versi tunggal basi")
	}
}
