package docs_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// B-877 — segmen pasang §8 installer me-restart routex.service.
// Cacatnya: segmen §8 menukar biner ke $INSTALL_DIR tetapi tidak
// me-restart layanan. Installer penuh selamat karena §9 me-restart
// di akhir, tetapi prosedur deploy memakai segmen §8 SENDIRIAN
// (diekstrak verbatim dari berkas ini) — sesudah segmen selesai,
// proses lama terus mengeksekusi inode biner lama dan yang tersaji
// tetap build lama, TANPA sinyal gagal apa pun (deploy preview
// 12 Nov 2026; hanya tertangkap karena hash aset tersaji
// diperiksa). Perbaikannya: blok penutup §8 memeriksa keberadaan
// unit lewat `systemctl cat` — unit ada → `systemctl restart`
// (kegagalannya menghentikan skrip lewat set -e, tidak ditelan);
// unit belum ada (instalasi baru; unit dipasang §9) → dilewati
// tercetak, tanpa gagal.
//
// Dua lapis pengunci di berkas ini:
//  1. Tekstual: pemeriksaan unit + restart hidup DI DALAM batas
//     §8 (di luar segmen, ekstraksi verbatim tidak membawanya)
//     dan berada sesudah penukaran biner terakhir segmen; restart
//     §9 yang lama tetap ada.
//  2. Dinamis: segmen §8 SUNGGUHAN dijalankan utuh atas
//     systemctl shim dengan tiga keadaan — unit ada (restart
//     wajib tercatat), unit tidak ada (dilewati, keluar 0), dan
//     restart gagal (skrip wajib gagal, bukan sukses senyap).
//
// Batas jujur harness dinamis: segmen dijalankan lewat cabang
// biner lokal ($SRC_DIR/bin/ai-gateway ditanam) agar deterministik
// tanpa server rilis; cabang unduh dan cabang kompilasi tidak
// ditempuh di sini karena ketiganya bermuara ke blok restart yang
// sama di akhir segmen — posisi blok itu terhadap penukaran
// terakhir dikunci lapis tekstual di atas.

// segmenPasangInstaller memotong KESELURUHAN segmen §8 dari
// installer sungguhan: dari baris "# 8. Memasang Biner" sampai
// tepat sebelum "# 9. Konfigurasi" — batas yang sama dengan
// ekstraksi verbatim yang dipakai prosedur deploy.
func segmenPasangInstaller(t *testing.T, skrip string) string {
	t.Helper()
	baris := strings.Split(skrip, "\n")
	mulai, akhir := -1, -1
	for i, b := range baris {
		if strings.HasPrefix(b, "# 8. Memasang Biner") {
			mulai = i
		}
		if strings.HasPrefix(b, "# 9. Konfigurasi") {
			akhir = i
			break
		}
	}
	if mulai < 0 || akhir < 0 || akhir <= mulai {
		t.Fatalf("jangkar batas segmen §8 tidak ditemukan (mulai=%d akhir=%d)", mulai, akhir)
	}
	seg := strings.Join(baris[mulai:akhir], "\n")
	if !strings.Contains(seg, "INSTALLED_FROM_RELEASE=0") || !strings.Contains(seg, "INSTALLED_FROM_RELEASE=1") {
		t.Fatalf("segmen §8 yang terpotong tidak memuat jalur pasang penuh:\n%s", seg)
	}
	return seg
}

func TestB877InstallerRestartTekstual(t *testing.T) {
	s := bacaInstaller(t)
	seg := segmenPasangInstaller(t, s)

	// Pemeriksaan keberadaan unit + restart wajib hidup DI
	// DALAM segmen §8.
	if !strings.Contains(seg, "systemctl cat routex") {
		t.Error("pemeriksaan keberadaan unit (systemctl cat routex) tidak ditemukan di dalam segmen §8 (B-877)")
	}
	if !strings.Contains(seg, "systemctl restart routex") {
		t.Error("restart layanan (systemctl restart routex) tidak ditemukan di dalam segmen §8 (B-877)")
	}
	// Restart berada SESUDAH penukaran biner terakhir segmen
	// (penukaran atomik cabang fallback — mv dari staging,
	// B-971; sebelumnya baris install di tempat — adalah
	// penempatan biner terakhir secara tekstual di segmen
	// ini, jadi kemunculan TERAKHIR mv atomik yang dipakai).
	idxPasang := strings.LastIndex(seg, `mv -f "$STAGE_DIR/ai-gateway" "$INSTALL_DIR/ai-gateway"`)
	// Kemunculan TERAKHIR: helper rollback_biner_lama di awal §8
	// (B-1898) juga memuat restart, tetapi restart penutup segmen
	// sesudah penukaran terakhir adalah kontrak B-877.
	idxRestart := strings.LastIndex(seg, "systemctl restart routex")
	if idxPasang < 0 {
		t.Fatal("baris penempatan biner cabang fallback tidak ditemukan di segmen §8")
	}
	if idxRestart < idxPasang {
		t.Error("restart §8 tidak berada sesudah penukaran biner terakhir segmen (B-877)")
	}
	// Restart §9 installer penuh tidak boleh hilang oleh
	// tambalan ini: naskah memuat keduanya.
	if strings.Count(s, "systemctl restart routex") < 2 {
		t.Error("installer wajib memuat restart §8 (B-877) DAN restart §9 yang lama")
	}
}

// shimSystemctlB877 menulis systemctl tiruan ke dir: setiap
// panggilan dicatat satu baris ke berkas $SYSTEMCTL_UJI_LOG;
// subperintah cat keluar 0 hanya bila SYSTEMCTL_UJI_UNIT_ADA=1;
// restart keluar 1 bila SYSTEMCTL_UJI_RESTART_GAGAL=1.
func shimSystemctlB877(t *testing.T, dir string) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("mkdir shim: %v", err)
	}
	skrip := "#!/bin/sh\n" +
		"printf '%s\\n' \"$*\" >> \"$SYSTEMCTL_UJI_LOG\"\n" +
		"case \"${1:-}\" in\n" +
		"  cat) [ \"${SYSTEMCTL_UJI_UNIT_ADA:-0}\" = \"1\" ] ;;\n" +
		"  restart) [ \"${SYSTEMCTL_UJI_RESTART_GAGAL:-0}\" != \"1\" ] ;;\n" +
		"  *) true ;;\n" +
		"esac\n"
	if err := os.WriteFile(filepath.Join(dir, "systemctl"), []byte(skrip), 0o755); err != nil {
		t.Fatalf("tulis shim systemctl: %v", err)
	}
}

// jalankanSegmenPasangB877 menjalankan segmen §8 sungguhan lewat
// cabang biner lokal atas direktori buang, dengan systemctl shim
// berkeadaan yang diminta. Mengembalikan keluaran gabungan, galat
// lari, isi log systemctl, dan direktori pasang.
func jalankanSegmenPasangB877(t *testing.T, unitAda, restartGagal bool) (string, error, string, string) {
	t.Helper()
	akar := t.TempDir()
	dirSrc := filepath.Join(akar, "src")
	dirPasang := filepath.Join(akar, "pasang")
	dirShim := filepath.Join(akar, "shim")
	if err := os.MkdirAll(filepath.Join(dirSrc, "bin"), 0o755); err != nil {
		t.Fatalf("mkdir src/bin: %v", err)
	}
	binerPalsuBerversi(t, filepath.Join(dirSrc, "bin", "ai-gateway"), "v1.8.0")
	shimSystemctlB877(t, dirShim)
	logSystemctl := filepath.Join(akar, "systemctl.log")

	runner := "#!/usr/bin/env bash\nset -euo pipefail\n" +
		"RELEASE_TAG=\"v1.8.0\"\n" +
		"INSTALL_DIR=\"" + dirPasang + "\"\n" +
		"SRC_DIR=\"" + dirSrc + "\"\n" +
		segmenPasangInstaller(t, bacaInstaller(t)) + "\n"
	jalurRunner := filepath.Join(akar, "segmen-pasang.sh")
	if err := os.WriteFile(jalurRunner, []byte(runner), 0o755); err != nil {
		t.Fatalf("menulis runner segmen pasang: %v", err)
	}
	envUnit, envGagal := "0", "0"
	if unitAda {
		envUnit = "1"
	}
	if restartGagal {
		envGagal = "1"
	}
	cmd := exec.Command("bash", jalurRunner)
	cmd.Env = append(os.Environ(),
		"PATH="+dirShim+":/usr/bin:/bin",
		"SYSTEMCTL_UJI_LOG="+logSystemctl,
		"SYSTEMCTL_UJI_UNIT_ADA="+envUnit,
		"SYSTEMCTL_UJI_RESTART_GAGAL="+envGagal,
	)
	var buf strings.Builder
	cmd.Stdout = &buf
	cmd.Stderr = &buf
	err := cmd.Run()
	logIsi := ""
	if b, e := os.ReadFile(logSystemctl); e == nil {
		logIsi = string(b)
	}
	return buf.String(), err, logIsi, dirPasang
}

func TestB877SegmenPasangRestartDinamis(t *testing.T) {
	t.Run("unit-ada-layanan-di-restart", func(t *testing.T) {
		keluar, err, logSystemctl, dirPasang := jalankanSegmenPasangB877(t, true, false)
		if err != nil {
			t.Fatalf("lari segmen gagal padahal unit ada dan restart sehat: %v\n%s", err, keluar)
		}
		if !strings.Contains(logSystemctl, "cat routex") {
			t.Errorf("keberadaan unit tidak diperiksa:\n%s", logSystemctl)
		}
		if !strings.Contains(logSystemctl, "restart routex") {
			t.Errorf("unit ada tetapi restart TIDAK dipanggil — cacat B-877 hidup lagi:\n%s", logSystemctl)
		}
		if _, e := os.Stat(filepath.Join(dirPasang, "ai-gateway")); e != nil {
			t.Errorf("biner tidak terpasang: %v", e)
		}
	})

	t.Run("unit-tidak-ada-dilewati-tanpa-gagal", func(t *testing.T) {
		keluar, err, logSystemctl, dirPasang := jalankanSegmenPasangB877(t, false, false)
		if err != nil {
			t.Fatalf("lari segmen gagal padahal unit tidak ada wajib dilewati tanpa gagal: %v\n%s", err, keluar)
		}
		if strings.Contains(logSystemctl, "restart") {
			t.Errorf("restart dipanggil padahal unit tidak ada:\n%s", logSystemctl)
		}
		if !strings.Contains(keluar, "dilewati") {
			t.Errorf("pesan lewati untuk instalasi baru tidak tercetak:\n%s", keluar)
		}
		if _, e := os.Stat(filepath.Join(dirPasang, "ai-gateway")); e != nil {
			t.Errorf("biner tidak terpasang: %v", e)
		}
	})

	t.Run("restart-gagal-skrip-gagal-bersuara", func(t *testing.T) {
		keluar, err, logSystemctl, _ := jalankanSegmenPasangB877(t, true, true)
		if err == nil {
			t.Fatalf("lari segmen SUKSES padahal restart gagal — kegagalan ditelan senyap:\n%s", keluar)
		}
		if !strings.Contains(logSystemctl, "restart routex") {
			t.Errorf("restart tidak dicoba:\n%s", logSystemctl)
		}
	})
}

// TestPR5StandaloneHealthzRollback: mode standalone eksplisit mem-probe
// /healthz sesudah restart §8; biner baru crash (probe gagal selama
// biner baru terpasang, sukses sesudah biner lama pulih) wajib
// rollback ke biner lama + skrip gagal (P1 Blacksmith PR #126).
// S-1/S-2/S-3: probe ber- --max-time, port dibaca dari routex.env,
// dan pertukaran + dua restart terbukti — bukan sekadar biner lama
// utuh karena gagal sebelum tukar. P2/P3 Blacksmith: penugasan
// PORT terakhir menang (seperti source §9) dan tenggat keseluruhan
// probe menghentikan loop walau percobaan masih banyak.
func TestPR5StandaloneHealthzRollback(t *testing.T) {
	akar := t.TempDir()
	dirSrc := filepath.Join(akar, "src")
	dirPasang := filepath.Join(akar, "pasang")
	dirShim := filepath.Join(akar, "shim")
	if err := os.MkdirAll(filepath.Join(dirSrc, "bin"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(dirPasang, 0o755); err != nil {
		t.Fatal(err)
	}
	binerPalsuBerversi(t, filepath.Join(dirSrc, "bin", "ai-gateway"), "v1.8.0")
	if err := os.WriteFile(filepath.Join(dirPasang, "ai-gateway"), []byte("BINER-LAMA-SEHAT"), 0o755); err != nil {
		t.Fatal(err)
	}
	shimSystemctlB877(t, dirShim)
	// Shim curl: catat argumen (bukti --max-time + port dari
	// routex.env), gagal selama biner BARU terpasang, sukses
	// sesudah rollback memulihkan biner lama.
	// Shim tidur 2 detik selama biner baru terpasang: dengan
	// tenggat keseluruhan 1 detik, loop standalone wajib berhenti
	// sesudah probe pertama walau ROUTEX_HEALTHZ_TRIES=30 (P3).
	shimCurl := "#!/bin/sh\n" +
		"printf '%s\\n' \"$*\" >> \"$CURL_UJI_LOG\"\n" +
		"if grep -q BINER-LAMA-SEHAT \"" + filepath.Join(dirPasang, "ai-gateway") + "\"; then exit 0; fi\n" +
		"sleep 2\nexit 1\n"
	if err := os.WriteFile(filepath.Join(dirShim, "curl"), []byte(shimCurl), 0o755); err != nil {
		t.Fatal(err)
	}
	berkasEnv := filepath.Join(akar, "routex.env")
	// P2: dua penugasan PORT — yang terakhir (18099) wajib menang,
	// sama seperti source routex.env di §9.
	if err := os.WriteFile(berkasEnv, []byte("PORT=8080\nPORT=18099\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	runner := "#!/usr/bin/env bash\nset -euo pipefail\n" +
		"RELEASE_TAG=\"v1.8.0\"\nINSTALL_DIR=\"" + dirPasang + "\"\nSRC_DIR=\"" + dirSrc + "\"\n" +
		segmenPasangInstaller(t, bacaInstaller(t)) + "\n"
	jalur := filepath.Join(akar, "segmen.sh")
	if err := os.WriteFile(jalur, []byte(runner), 0o755); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command("bash", jalur)
	cmd.Env = append(os.Environ(),
		"PATH="+dirShim+":/usr/bin:/bin",
		"SYSTEMCTL_UJI_LOG="+filepath.Join(akar, "systemctl.log"),
		"SYSTEMCTL_UJI_UNIT_ADA=1", "SYSTEMCTL_UJI_RESTART_GAGAL=0",
		"CURL_UJI_LOG="+filepath.Join(akar, "curl.log"),
		"PORT=", "ROUTEX_ENV_FILE="+berkasEnv,
		"ROUTEX_SEGMENT_STANDALONE=1", "ROUTEX_HEALTHZ_TRIES=30",
		"ROUTEX_HEALTHZ_DEADLINE_S=1")
	var buf strings.Builder
	cmd.Stdout, cmd.Stderr = &buf, &buf
	if err := cmd.Run(); err == nil {
		t.Fatalf("standalone sukses padahal /healthz gagal:\n%s", buf.String())
	}
	isi, err := os.ReadFile(filepath.Join(dirPasang, "ai-gateway"))
	if err != nil || string(isi) != "BINER-LAMA-SEHAT" {
		t.Fatalf("rollback tidak memulihkan biner lama: %q %v\n%s", isi, err, buf.String())
	}
	if !strings.Contains(buf.String(), "Rollback berhasil") {
		t.Errorf("pesan rollback berhasil tidak tercetak:\n%s", buf.String())
	}
	// Pertukaran + rollback benar-benar terjadi: tepat dua
	// restart (pasca-tukar dan pasca-rollback), bukan gagal
	// sebelum tukar yang menyisakan biner lama secara palsu.
	logSystemctl, _ := os.ReadFile(filepath.Join(akar, "systemctl.log"))
	if n := strings.Count(string(logSystemctl), "restart routex"); n != 2 {
		t.Errorf("restart routex tercatat %d kali, wajib tepat 2:\n%s", n, logSystemctl)
	}
	if sisa, _ := filepath.Glob(filepath.Join(dirPasang, ".ai-gateway.bak.*")); len(sisa) != 0 {
		t.Errorf("cadangan tertinggal sesudah rollback: %v", sisa)
	}
	if !regexp.MustCompile(`tidak menjawab /healthz \(standalone §8\) sesudah [0-9]+ detik`).MatchString(buf.String()) {
		t.Errorf("pesan kegagalan tidak melaporkan waktu nyata:\n%s", buf.String())
	}
	// S-1/S-2: setiap probe ber- --max-time dan menunjuk port
	// terakhir dari routex.env (18099), bukan 8080. P3: tepat dua
	// probe total (1 standalone yang kena tenggat keseluruhan +
	// 1 rollback sukses), bukan 30 percobaan standalone.
	logCurl, _ := os.ReadFile(filepath.Join(akar, "curl.log"))
	if len(logCurl) == 0 {
		t.Fatal("probe curl tidak pernah dipanggil")
	}
	barisCurl := strings.Split(strings.TrimSpace(string(logCurl)), "\n")
	if len(barisCurl) != 2 {
		t.Errorf("probe tercatat %d kali, wajib tepat 2 (tenggat keseluruhan):\n%s", len(barisCurl), logCurl)
	}
	for _, baris := range barisCurl {
		if !strings.Contains(baris, "--max-time") || !strings.Contains(baris, "--connect-timeout") {
			t.Errorf("probe tanpa batas waktu: %s", baris)
		}
		if !strings.Contains(baris, "127.0.0.1:18099/healthz") {
			t.Errorf("probe tidak memakai PORT dari routex.env: %s", baris)
		}
	}
}
