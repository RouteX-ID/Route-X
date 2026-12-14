package docs_test

import (
	"os"
	"strings"
	"testing"
)

// FASE 36 — pengunci permukaan installer (MR-D, B-720…B-724;
// temuan W5 Putaran Bersih #23). install-native.sh adalah artefak
// distribusi yang tidak disentuh suite Go mana pun, jadi
// regresinya senyap: installer pernah menunjuk rumah lama
// berminggu-minggu sesudah proyek pindah (B-720, keparahan
// TINGGI). Rumah resmi sejak 11 Des 2026 adalah GitHub
// RouteX-ID/Route-X (publik sejak 13 Des 2026, B-1903);
// era GitLab/Buildkite historis.
// Test ini menegaskan penunjuk rumah resmi + perbaikan jalurnya
// langsung dari berkas skrip.

func bacaInstaller(t *testing.T) string {
	t.Helper()
	b, err := os.ReadFile("../install-native.sh")
	if err != nil {
		t.Fatalf("membaca install-native.sh: %v", err)
	}
	return string(b)
}

func TestInstallerMenunjukRumahResmiGitHub(t *testing.T) {
	s := bacaInstaller(t)

	// Rumah resmi proyek adalah GitHub RouteX-ID/Route-X sejak
	// 11 Des 2026; slug era GitLab di sini adalah persis regresi
	// yang dikunci test ini (sejajar B-720/B-739 pada masanya).
	if !strings.Contains(s, `REPO_URL="${REPO_URL:-https://github.com/RouteX-ID/Route-X.git}"`) {
		t.Error("REPO_URL bawaan installer tidak menunjuk github.com/RouteX-ID/Route-X")
	}
	if !strings.Contains(s, "https://github.com/RouteX-ID/Route-X/releases/download/") {
		t.Error("basis unduhan rilis installer tidak menunjuk rilis GitHub rumah kini")
	}
	if strings.Contains(s, "gitlab.com/alfacorp-group/route-x") {
		t.Error("installer masih menamai slug GitLab era historis")
	}
	if strings.Contains(s, "gitlab.com/GenX-id/route-x") {
		t.Error("installer masih menamai namespace GitLab lama (B-739)")
	}
	// Penunjuk GitHub lama (akun tertangguh) tidak boleh hidup lagi
	// dalam bentuk URL unduhan/clone. (Nama modul Go di go.mod — string
	// "github.com/NexGen-X/Route-X" tanpa akhiran .git/releases —
	// adalah jalur modul internal, bukan penunjuk rumah, dan tetap
	// sah untuk deteksi checkout.)
	if strings.Contains(s, "github.com/NexGen-X/Route-X.git") {
		t.Error("installer masih memuat URL clone GitHub")
	}
	if strings.Contains(s, "github.com/NexGen-X/Route-X/releases") {
		t.Error("installer masih memuat URL rilis GitHub")
	}
	// Kegagalan clone wajib dinamai dengan jujur: repo kini publik
	// (B-1903), jadi penyebabnya tag rilis belum terbit atau
	// jaringan — bukan lagi penolakan akses privat.
	if !strings.Contains(s, "Pastikan tag ${RELEASE_TAG} sudah diterbitkan di github.com/RouteX-ID/Route-X") {
		t.Error("pesan gagal clone jujur (tag belum terbit) tidak ditemukan di installer")
	}
	if strings.Contains(s, "PRIVAT:") {
		t.Error("installer masih menyebut repo privat (B-1903)")
	}
}

func TestInstallerFallbackTerverifikasi(t *testing.T) {
	s := bacaInstaller(t)

	// B-721: tidak ada lagi eksekusi skrip unduhan sebagai root
	// tanpa verifikasi (pola curl|bash / setup NodeSource).
	if strings.Contains(s, "setup_24.x") {
		t.Error("installer masih menjalankan skrip setup NodeSource")
	}
	if strings.Contains(s, "| bash") {
		t.Error("installer masih memuat pola pipe-ke-bash")
	}
	if !strings.Contains(s, "signed-by=/usr/share/keyrings/nodesource.gpg") {
		t.Error("repo NodeSource tidak dirujuk dengan signed-by keyring (B-721)")
	}
	// Tarball Go fallback wajib diverifikasi sha256 dari berkas
	// resmi sebelum ekstrak.
	if !strings.Contains(s, "GO_TARBALL}.sha256") || !strings.Contains(s, "GO_SHA_TERBIT") {
		t.Error("verifikasi sha256 tarball Go fallback tidak ditemukan (B-721)")
	}
}

func TestInstallerKlaimSuksesDanKunciTag(t *testing.T) {
	s := bacaInstaller(t)

	// B-723: klaim sukses penuh hanya sesudah probe edge HTTPS
	// lewat Caddy; ada cabang klaim yang diturunkan dengan jujur.
	if !strings.Contains(s, "EDGE_SEHAT") || !strings.Contains(s, "--resolve") {
		t.Error("probe edge HTTPS (B-723) tidak ditemukan di installer")
	}
	if !strings.Contains(s, "EDGE HTTPS BELUM TERVERIFIKASI") {
		t.Error("cabang klaim sukses yang diturunkan (B-723) tidak ditemukan")
	}
	// B-724: src installer dikunci ke RELEASE_TAG, bukan
	// origin/main yang bergerak.
	if strings.Contains(s, "reset --hard origin/main") || strings.Contains(s, "fetch origin main") {
		t.Error("installer masih mengunci src ke origin/main (B-724)")
	}
	if !strings.Contains(s, `reset --hard "${RELEASE_TAG}"`) {
		t.Error("penguncian src ke RELEASE_TAG (B-724) tidak ditemukan")
	}
}
