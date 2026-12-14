package docs_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// TestPR6E2ECIB1889B1890B1900 mengunci paket audit PR-6: mount
// ci-compose menunjuk root repo, image Playwright selaras versi paket
// terkunci, actions dipin SHA penuh, job web menjalankan npm audit,
// versi Redis produksi = CI, dan deploy.sh menyimpan DOMAIN efektif
// ke .env serta memprobe host PUBLIC_URL aktual (bukan localhost).
func TestPR6E2ECIB1889B1890B1900(t *testing.T) {
	baca := func(path string) string {
		b, err := os.ReadFile(filepath.Join("..", path))
		if err != nil {
			t.Fatalf("baca %s: %v", path, err)
		}
		return string(b)
	}

	ciCompose := baca(".github/ci/ci-compose.yml")
	if strings.Count(ciCompose, "- ../..:/work") != 2 || strings.Contains(ciCompose, "- ..:/work") {
		t.Error("ci-compose.yml: mount checkout bukan ../..:/work (root repo) di kedua service")
	}

	// Versi Playwright image = versi @playwright/test terkunci.
	lock := baca("web/package-lock.json")
	m := regexp.MustCompile(`"node_modules/@playwright/test": \{\s*"version": "([^"]+)"`).FindStringSubmatch(lock)
	if m == nil {
		t.Fatal("versi @playwright/test tidak ditemukan di package-lock.json")
	}
	if !strings.Contains(ciCompose, "playwright:v"+m[1]+"-noble") {
		t.Errorf("image Playwright ci-compose tidak selaras @playwright/test %s", m[1])
	}
	e2e := baca(".github/ci/e2e.sh")
	if !strings.Contains(e2e, "playwright:v"+m[1]+"-noble") {
		t.Errorf("komentar image Playwright e2e.sh tidak selaras %s", m[1])
	}
	// Image Playwright v1.66.0-noble tidak lagi membawa python3,
	// padahal e2e.sh memakainya untuk echo upstream/probe/seed:
	// skrip wajib memasangnya bila absen sebelum layanan dimulai.
	if !strings.Contains(e2e, "apt-get install -y --no-install-recommends python3") {
		t.Error("e2e.sh tanpa pemasangan python3 untuk image Playwright tanpa python3")
	}

	// Semua actions dipin SHA 40 heksadesimal (bukan tag bergerak).
	pin := regexp.MustCompile(`uses: [\w.-]+/[\w.-]+@[0-9a-f]{40} # v`)
	for _, wf := range []string{".github/workflows/ci.yml", ".github/workflows/e2e.yml"} {
		for _, baris := range strings.Split(baca(wf), "\n") {
			if strings.Contains(baris, "uses:") && !pin.MatchString(baris) {
				t.Errorf("%s: action tidak dipin SHA penuh: %s", wf, strings.TrimSpace(baris))
			}
		}
	}

	ci := baca(".github/workflows/ci.yml")
	if !strings.Contains(ci, "npm audit --audit-level=high") {
		t.Error("job web ci.yml tanpa npm audit --audit-level=high")
	}

	// Versi Redis produksi = CI (varian alpine produksi boleh beda).
	versiRedis := func(s string) string {
		m := regexp.MustCompile(`image: redis:([0-9]+\.[0-9]+)`).FindStringSubmatch(s)
		if m == nil {
			return ""
		}
		return m[1]
	}
	prod, ciRedis, composeRedis := versiRedis(baca("docker-compose.yml")), versiRedis(ci), versiRedis(ciCompose)
	if prod == "" || prod != ciRedis || prod != composeRedis {
		t.Errorf("drift Redis: produksi=%q ci.yml=%q ci-compose=%q", prod, ciRedis, composeRedis)
	}
}

// siapkanDeploy membuat direktori goresan berisi deploy.sh + stub
// docker/curl/git dan .env awal (bila ada).
func siapkanDeploy(t *testing.T, envAwal string) string {
	t.Helper()
	dir := t.TempDir()
	skrip, err := os.ReadFile(filepath.Join("..", "deploy.sh"))
	if err != nil {
		t.Fatalf("baca deploy.sh: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "deploy.sh"), skrip, 0o755); err != nil {
		t.Fatal(err)
	}
	if envAwal != "" {
		if err := os.WriteFile(filepath.Join(dir, ".env"), []byte(envAwal), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	bin := filepath.Join(dir, "stubbin")
	if err := os.Mkdir(bin, 0o755); err != nil {
		t.Fatal(err)
	}
	stub := func(nama, isi string) {
		if err := os.WriteFile(filepath.Join(bin, nama), []byte(isi), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	stub("docker", "#!/bin/sh\necho \"DOCKER DOMAIN=${DOMAIN:-} PUBLIC_URL=${PUBLIC_URL:-} $*\"\nexit 0\n")
	stub("curl", "#!/bin/sh\necho \"CURL $*\" >> curl.log\nexit 0\n")
	stub("git", "#!/bin/sh\nexit 1\n")
	return dir
}

// jalankanDeployDi menjalankan deploy.sh di direktori goresan yang
// sudah disiapkan, mengembalikan keluaran gabungan + isi .env akhir.
func jalankanDeployDi(t *testing.T, dir string, envProses ...string) (string, string, error) {
	t.Helper()
	bin := filepath.Join(dir, "stubbin")
	cmd := exec.Command("bash", "deploy.sh")
	cmd.Dir = dir
	cmd.Env = append([]string{"PATH=" + bin + ":/usr/bin:/bin", "HOME=" + dir}, envProses...)
	keluar, err := cmd.CombinedOutput()
	envAkhir, _ := os.ReadFile(filepath.Join(dir, ".env"))
	curlLog, _ := os.ReadFile(filepath.Join(dir, "curl.log"))
	return string(keluar) + string(curlLog), string(envAkhir), err
}

// jalankanDeploy menjalankan deploy.sh sekali di direktori goresan baru.
func jalankanDeploy(t *testing.T, envAwal string, envProses ...string) (string, string, error) {
	t.Helper()
	return jalankanDeployDi(t, siapkanDeploy(t, envAwal), envProses...)
}

func TestPR6DeployDomainPersistenB1890(t *testing.T) {
	// Deploy ulang tanpa env DOMAIN: host diturunkan dari PUBLIC_URL
	// tersimpan, disimpan sebagai DOMAIN, dan probe menembak host itu.
	keluar, envAkhir, err := jalankanDeploy(t,
		"PUBLIC_URL=https://gw.example.com\nINITIAL_ADMIN_PASSWORD=GANTI_uji\n")
	if err != nil {
		t.Fatalf("deploy ulang gagal: %v\n%s", err, keluar)
	}
	if !strings.Contains(envAkhir, "DOMAIN=gw.example.com") {
		t.Errorf(".env akhir tanpa DOMAIN tersimpan:\n%s", envAkhir)
	}
	if !strings.Contains(keluar, "DOCKER DOMAIN=gw.example.com PUBLIC_URL=https://gw.example.com compose build") {
		t.Errorf("compose tidak menerima DOMAIN efektif:\n%s", keluar)
	}
	if !strings.Contains(keluar, "CURL") || !strings.Contains(keluar, "gw.example.com:443:127.0.0.1") {
		t.Errorf("probe tidak menembak host PUBLIC_URL aktual:\n%s", keluar)
	}
	if strings.Contains(keluar, "localhost:443") {
		t.Errorf("probe masih menembak localhost (sukses palsu):\n%s", keluar)
	}

	// Instalasi baru dengan DOMAIN eksplisit: DOMAIN + PUBLIC_URL
	// tersimpan selaras di .env.
	keluar, envAkhir, err = jalankanDeploy(t, "", "DOMAIN=baru.example.com")
	if err != nil {
		t.Fatalf("deploy baru gagal: %v\n%s", err, keluar)
	}
	if !strings.Contains(envAkhir, "DOMAIN=baru.example.com") ||
		!strings.Contains(envAkhir, "PUBLIC_URL=https://baru.example.com") {
		t.Errorf(".env baru tidak menyimpan DOMAIN/PUBLIC_URL selaras:\n%s", envAkhir)
	}

	// Split-brain: DOMAIN tersimpan != host PUBLIC_URL tersimpan tanpa
	// DOMAIN eksplisit gagal cepat sebelum build (Caddy host lama vs
	// gateway host baru tidak boleh dinyatakan sehat).
	keluar, _, err = jalankanDeploy(t,
		"DOMAIN=old.example.com\nPUBLIC_URL=https://new.example.com\n")
	if err == nil {
		t.Fatalf("split-brain DOMAIN/PUBLIC_URL diterima:\n%s", keluar)
	}
	if strings.Contains(keluar, "compose build") {
		t.Errorf("build tetap jalan sesudah split-brain:\n%s", keluar)
	}
	if !strings.Contains(keluar, "old.example.com") || !strings.Contains(keluar, "new.example.com") {
		t.Errorf("pesan split-brain tidak menyebut kedua host:\n%s", keluar)
	}
	// Pindah domain eksplisit tetap sah dan menyelaraskan keduanya.
	keluar, envAkhir, err = jalankanDeploy(t,
		"DOMAIN=old.example.com\nPUBLIC_URL=https://old.example.com\n",
		"DOMAIN=new.example.com")
	if err != nil {
		t.Fatalf("pindah domain eksplisit gagal: %v\n%s", err, keluar)
	}
	if !strings.Contains(envAkhir, "DOMAIN=new.example.com") ||
		!strings.Contains(envAkhir, "PUBLIC_URL=https://new.example.com") {
		t.Errorf("pindah domain tidak menyelaraskan .env:\n%s", envAkhir)
	}

	// .env tanpa newline penutup: kunci DOMAIN baru tidak menempel dan
	// mengorupsi nilai baris terakhir.
	keluar, envAkhir, err = jalankanDeploy(t,
		"PUBLIC_URL=https://gw.example.com\nPOSTGRES_PASSWORD=GANTI_uji")
	if err != nil {
		t.Fatalf("deploy .env tanpa newline gagal: %v\n%s", err, keluar)
	}
	if !strings.Contains(envAkhir, "POSTGRES_PASSWORD=GANTI_uji\nDOMAIN=gw.example.com\n") {
		t.Errorf(".env tanpa newline terkorupsi:\n%q", envAkhir)
	}

	// Nilai berkutip gaya Compose dan akhiran CRLF diterima selaras
	// parser compose.
	for nama, envAwal := range map[string]string{
		"kutip ganda":            "PUBLIC_URL=\"https://gw.example.com\"\n",
		"kutip tunggal":          "PUBLIC_URL='https://gw.example.com'\n",
		"domain kutip":           "DOMAIN=\"gw.example.com\"\nPUBLIC_URL=https://gw.example.com\n",
		"crlf":                   "PUBLIC_URL=https://gw.example.com\r\n",
		"komentar":               "PUBLIC_URL=https://gw.example.com # host utama\n",
		"kutip+komentar":         "PUBLIC_URL=\"https://gw.example.com\" # gateway\n",
		"kutip tunggal+komentar": "PUBLIC_URL='https://gw.example.com' # gateway\n",
		"domain kutip+komentar":  "DOMAIN=\"gw.example.com\" # host\nPUBLIC_URL=https://gw.example.com\n",
		"spasi sama-dengan":      "PUBLIC_URL = https://gw.example.com\n",
		"spasi awal":             "  PUBLIC_URL=https://gw.example.com\n",
		"export":                 "export PUBLIC_URL=https://gw.example.com\n",
		// Interpolasi .env gaya Compose: nilai tersimpan dibandingkan
		// dan diekspor dalam bentuk teresolusi, bukan literal rujukan.
		"interpolasi DOMAIN":        "DOMAIN=gw.example.com\nPUBLIC_URL=https://${DOMAIN}\n",
		"interpolasi polos":         "DOMAIN=gw.example.com\nPUBLIC_URL=https://$DOMAIN\n",
		"interpolasi kutip ganda":   "DOMAIN=gw.example.com\nPUBLIC_URL=\"https://${DOMAIN}\"\n",
		"interpolasi bawaan":        "PUBLIC_URL=https://${DOMAIN:-gw.example.com}\n",
		"interpolasi variabel lain": "GW_HOST=gw.example.com\nDOMAIN=${GW_HOST}\nPUBLIC_URL=https://${GW_HOST}\n",
		// Variabel Bash non-ekspor (HOSTNAME/UID/HOSTTYPE) dan variabel
		// local skrip (nama/hasil, dynamic scoping) tidak boleh
		// mengalahkan .env — compose hanya melihat env ter-export.
		"HOSTNAME non-ekspor": "HOSTNAME=gw.example.com\nDOMAIN=${HOSTNAME}\nPUBLIC_URL=https://${HOSTNAME}\n",
		"UID non-ekspor":      "UID=gw\nDOMAIN=${UID}.example.com\nPUBLIC_URL=https://${UID}.example.com\n",
		"HOSTTYPE non-ekspor": "HOSTTYPE=gw\nDOMAIN=${HOSTTYPE}.example.com\nPUBLIC_URL=https://${HOSTTYPE}.example.com\n",
		"local nama":          "nama=gw.example.com\nDOMAIN=${nama}\nPUBLIC_URL=https://${nama}\n",
		"local hasil":         "hasil=gw.example.com\nDOMAIN=${hasil}\nPUBLIC_URL=https://${hasil}\n",
		// Kunci polos tanpa "=" dan tanpa env proses tetap unset:
		// bawaan ${KUNCI-...} berlaku selaras compose.
		"kunci polos":          "GW_HOST\nDOMAIN=${GW_HOST-gw.example.com}\nPUBLIC_URL=https://${DOMAIN}\n",
		"kunci polos HOSTNAME": "HOSTNAME\nDOMAIN=${HOSTNAME:-gw.example.com}\nPUBLIC_URL=https://${DOMAIN}\n",
		// Kutip penutup diikuti tab/# langsung sah di compose.
		"kutip tab komentar":         "PUBLIC_URL=\"https://gw.example.com\"\t# tab\n",
		"kutip pagar langsung":       "PUBLIC_URL=\"https://gw.example.com\"#nospace\n",
		"kutip tunggal tab komentar": "PUBLIC_URL='https://gw.example.com'\t# tab\n",
	} {
		keluar, envAkhir, err = jalankanDeploy(t, envAwal)
		if err != nil {
			t.Errorf("%s: deploy gagal: %v\n%s", nama, err, keluar)
			continue
		}
		if !strings.Contains(keluar, "DOCKER DOMAIN=gw.example.com PUBLIC_URL=https://gw.example.com compose build") {
			t.Errorf("%s: DOMAIN efektif bukan gw.example.com:\n%s", nama, keluar)
		}
		if !strings.Contains(envAkhir, "DOMAIN=gw.example.com") {
			t.Errorf("%s: .env akhir tanpa DOMAIN tersimpan:\n%s", nama, envAkhir)
		}
	}

	// Penugasan berspasi diganti di tempat saat pindah domain: tidak
	// ada baris lama/duplikat DOMAIN/PUBLIC_URL yang tertinggal.
	keluar, envAkhir, err = jalankanDeploy(t,
		"DOMAIN = old.example.com\nPUBLIC_URL = https://old.example.com\n",
		"DOMAIN=new.example.com")
	if err != nil {
		t.Fatalf("pindah domain .env berspasi gagal: %v\n%s", err, keluar)
	}
	if strings.Contains(envAkhir, "old.example.com") ||
		strings.Count(envAkhir, "DOMAIN=") != 1 ||
		strings.Count(envAkhir, "PUBLIC_URL=") != 1 {
		t.Errorf(".env berspasi meninggalkan duplikat:\n%s", envAkhir)
	}
	// Split-brain dengan DOMAIN berspasi tetap terdeteksi.
	keluar, _, err = jalankanDeploy(t,
		"DOMAIN = old.example.com\nPUBLIC_URL=https://new.example.com\n")
	if err == nil || strings.Contains(keluar, "compose build") {
		t.Errorf("split-brain DOMAIN berspasi tidak ditolak sebelum build: %v\n%s", err, keluar)
	}

	// PUBLIC_URL terwaris di environment proses mengalahkan .env pada
	// Compose: pindah domain eksplisit mengekspor PUBLIC_URL selaras
	// ke compose, bukan host lama terwaris.
	keluar, _, err = jalankanDeploy(t,
		"DOMAIN=old.example.com\nPUBLIC_URL=https://old.example.com\n",
		"DOMAIN=new.example.com", "PUBLIC_URL=https://old.example.com")
	if err != nil {
		t.Fatalf("pindah domain dengan PUBLIC_URL terwaris gagal: %v\n%s", err, keluar)
	}
	if !strings.Contains(keluar, "DOCKER DOMAIN=new.example.com PUBLIC_URL=https://new.example.com compose build") {
		t.Errorf("compose menerima PUBLIC_URL terwaris yang menyimpang:\n%s", keluar)
	}
	// Tanpa DOMAIN eksplisit, PUBLIC_URL proses yang beda host dari
	// DOMAIN efektif ditolak sebelum build (redeploy + instalasi baru).
	for nama, tc := range map[string]struct {
		envAwal   string
		envProses []string
	}{
		"redeploy":       {"DOMAIN=old.example.com\nPUBLIC_URL=https://old.example.com\n", []string{"PUBLIC_URL=https://new.example.com"}},
		"instalasi baru": {"", []string{"PUBLIC_URL=https://gw.example.com"}},
	} {
		keluar, _, err = jalankanDeploy(t, tc.envAwal, tc.envProses...)
		if err == nil || strings.Contains(keluar, "compose build") {
			t.Errorf("%s: PUBLIC_URL proses split-brain tidak ditolak sebelum build: %v\n%s", nama, err, keluar)
		}
		if !strings.Contains(keluar, "environment proses") {
			t.Errorf("%s: pesan tidak menyebut konflik environment proses:\n%s", nama, keluar)
		}
	}

	// Sebaliknya HOSTNAME yang BENAR-BENAR diekspor menang atas .env
	// selaras compose (snapshot hanya berisi env ter-export).
	keluar, envAkhir, err = jalankanDeploy(t,
		"HOSTNAME=old.example.com\nDOMAIN=${HOSTNAME}\nPUBLIC_URL=https://${HOSTNAME}\n",
		"HOSTNAME=gw.example.com")
	if err != nil {
		t.Fatalf("HOSTNAME ter-export gagal: %v\n%s", err, keluar)
	}
	if !strings.Contains(keluar, "DOCKER DOMAIN=gw.example.com PUBLIC_URL=https://gw.example.com compose build") ||
		!strings.Contains(envAkhir, "DOMAIN=gw.example.com") {
		t.Errorf("HOSTNAME ter-export tidak menang atas .env:\n%s\n%s", keluar, envAkhir)
	}

	// Override PUBLIC_URL environment proses sehost menang atas .env
	// selaras prioritas compose dan ikut dipersistensikan — bukan
	// ditimpa balik nilai .env (http:// ditolak boot produksi
	// sesudah down, port/path lama ikut kembali).
	for nama, tc := range map[string]struct {
		envAwal   string
		envProses string
		efektif   string
	}{
		"http .env https proses": {"PUBLIC_URL=http://gw.example.com\n", "PUBLIC_URL=https://gw.example.com", "https://gw.example.com"},
		"domain+http .env":       {"DOMAIN=gw.example.com\nPUBLIC_URL=http://gw.example.com\n", "PUBLIC_URL=https://gw.example.com", "https://gw.example.com"},
		"port .env":              {"DOMAIN=gw.example.com\nPUBLIC_URL=https://gw.example.com:8443\n", "PUBLIC_URL=https://gw.example.com", "https://gw.example.com"},
		"path proses":            {"DOMAIN=gw.example.com\nPUBLIC_URL=https://gw.example.com\n", "PUBLIC_URL=https://gw.example.com/sub", "https://gw.example.com/sub"},
		"tanpa PUBLIC_URL .env":  {"DOMAIN=gw.example.com\n", "PUBLIC_URL=https://gw.example.com:8443", "https://gw.example.com:8443"},
	} {
		keluar, envAkhir, err = jalankanDeploy(t, tc.envAwal, tc.envProses)
		if err != nil {
			t.Errorf("%s: deploy gagal: %v\n%s", nama, err, keluar)
			continue
		}
		if !strings.Contains(keluar, "DOCKER DOMAIN=gw.example.com PUBLIC_URL="+tc.efektif+" compose build") {
			t.Errorf("%s: override proses tidak diteruskan ke compose:\n%s", nama, keluar)
		}
		if !strings.Contains(envAkhir, "PUBLIC_URL="+tc.efektif+"\n") {
			t.Errorf("%s: override proses tidak dipersistensikan:\n%s", nama, envAkhir)
		}
	}
	// PUBLIC_URL efektif non-https dari sumber mana pun ditolak
	// sebelum build/teardown (gateway produksi menolak boot-nya).
	for nama, tc := range map[string]struct {
		envAwal   string
		envProses []string
	}{
		"http proses atas https .env": {"DOMAIN=gw.example.com\nPUBLIC_URL=https://gw.example.com\n", []string{"PUBLIC_URL=http://gw.example.com"}},
		"http .env saja":              {"PUBLIC_URL=http://gw.example.com\n", nil},
	} {
		keluar, _, err = jalankanDeploy(t, tc.envAwal, tc.envProses...)
		if err == nil || strings.Contains(keluar, "compose build") {
			t.Errorf("%s: PUBLIC_URL non-https tidak ditolak sebelum build: %v\n%s", nama, err, keluar)
		}
		if !strings.Contains(keluar, "https://") {
			t.Errorf("%s: pesan tidak menyebut syarat https:\n%s", nama, keluar)
		}
	}

	// Rujukan interpolasi dari environment proses menang atas .env
	// selaras compose.
	keluar, _, err = jalankanDeploy(t,
		"PUBLIC_URL=https://${GW_HOST}\n", "GW_HOST=gw.example.com")
	if err != nil {
		t.Fatalf("interpolasi dari environment proses gagal: %v\n%s", err, keluar)
	}
	if !strings.Contains(keluar, "DOCKER DOMAIN=gw.example.com PUBLIC_URL=https://gw.example.com compose build") {
		t.Errorf("interpolasi environment proses tidak teresolusi:\n%s", keluar)
	}
	// Kutip tunggal TIDAK diinterpolasi compose: literal ${DOMAIN}
	// adalah split-brain sejati dan tetap ditolak sebelum build.
	keluar, _, err = jalankanDeploy(t,
		"DOMAIN=gw.example.com\nPUBLIC_URL='https://${DOMAIN}'\n")
	if err == nil || strings.Contains(keluar, "compose build") {
		t.Errorf("PUBLIC_URL kutip tunggal literal tidak ditolak sebelum build: %v\n%s", err, keluar)
	}
	// Interpolasi yang teresolusi ke host lain tetap split-brain.
	keluar, _, err = jalankanDeploy(t,
		"DOMAIN=old.example.com\nGW_HOST=new.example.com\nPUBLIC_URL=https://${GW_HOST}\n")
	if err == nil || strings.Contains(keluar, "compose build") {
		t.Errorf("split-brain hasil interpolasi tidak ditolak sebelum build: %v\n%s", err, keluar)
	}
	if !strings.Contains(keluar, "old.example.com") || !strings.Contains(keluar, "new.example.com") {
		t.Errorf("pesan split-brain interpolasi tidak menyebut host teresolusi:\n%s", keluar)
	}

	// Resolusi sekali + persistensi pasangan teresolusi: templat
	// PUBLIC_URL yang bergantung pada bawaan/env proses tidak berubah
	// arti sesudah DOMAIN ditulis ke .env. Deploy #1 dan deploy #2
	// (tanpa env tambahan) wajib idempoten dan selaras host-nya —
	// sebelumnya https://api.${DOMAIN:-example.com} menjadi
	// api.api.example.com di gateway lalu gagal pada deploy ulang,
	// dan https://${GW_HOST} menjadi https:// ber-host kosong.
	for nama, tc := range map[string]struct {
		envAwal    string
		envProses1 []string
		host       string
	}{
		"bawaan DOMAIN":       {"PUBLIC_URL=https://api.${DOMAIN:-example.com}\n", nil, "api.example.com"},
		"bawaan DOMAIN dalam": {"PUBLIC_URL=https://${DOMAIN:-gw}.example.com\n", nil, "gw.example.com"},
		"pengganti DOMAIN":    {"PUBLIC_URL=https://${DOMAIN:+prod.}gw.example.com\n", nil, "gw.example.com"},
		"DOMAIN kosong":       {"DOMAIN=\nPUBLIC_URL=https://api.${DOMAIN:-example.com}\n", nil, "api.example.com"},
		"env proses sesaat":   {"PUBLIC_URL=https://${GW_HOST}\n", []string{"GW_HOST=gw.example.com"}, "gw.example.com"},
	} {
		dir := siapkanDeploy(t, tc.envAwal)
		for i, proses := range [][]string{tc.envProses1, nil} {
			keluar, envAkhir, err = jalankanDeployDi(t, dir, proses...)
			if err != nil {
				t.Errorf("%s deploy #%d gagal: %v\n%s", nama, i+1, err, keluar)
				break
			}
			if !strings.Contains(keluar, "DOCKER DOMAIN="+tc.host+" PUBLIC_URL=https://"+tc.host+" compose build") {
				t.Errorf("%s deploy #%d: Caddy/gateway tidak selaras di %s:\n%s", nama, i+1, tc.host, keluar)
			}
			if !strings.Contains(envAkhir, "DOMAIN="+tc.host) ||
				!strings.Contains(envAkhir, "PUBLIC_URL=https://"+tc.host) ||
				strings.Contains(envAkhir, "${") {
				t.Errorf("%s deploy #%d: pasangan teresolusi tidak dipersistensikan:\n%s", nama, i+1, envAkhir)
			}
		}
	}

	// PUBLIC_URL teresolusi tanpa host ditolak sebelum build, bukan
	// diloloskan ke compose (gateway menolak boot sesudah down).
	for nama, tc := range map[string]struct {
		envAwal   string
		envProses []string
	}{
		"rujukan tak terdefinisi": {"PUBLIC_URL=https://${GW_HOST}\n", nil},
		"rujukan kosong":          {"PUBLIC_URL=https://${GW_HOST-gw.example.com}\n", []string{"GW_HOST="}},
		"rujukan ke depan":        {"PUBLIC_URL=https://${GW_HOST}\nGW_HOST=gw.example.com\n", nil},
		"host kosong literal":     {"DOMAIN=gw.example.com\nPUBLIC_URL=https://\n", nil},
	} {
		keluar, _, err = jalankanDeploy(t, tc.envAwal, tc.envProses...)
		if err == nil || strings.Contains(keluar, "compose build") {
			t.Errorf("%s: PUBLIC_URL tanpa host tidak ditolak sebelum build: %v\n%s", nama, err, keluar)
		}
		if !strings.Contains(keluar, "tanpa host") {
			t.Errorf("%s: pesan tidak menyebut host kosong:\n%s", nama, keluar)
		}
	}

	// Evaluasi .env berurutan selaras Compose: swa-rujuk berbawaan sah,
	// penugasan ulang sesudahnya tidak mengubah baris sebelumnya, dan
	// split-brain akibat urutan tetap terdeteksi.
	for nama, envAwal := range map[string]string{
		"swa-rujuk DOMAIN":  "DOMAIN=${DOMAIN:-gw.example.com}\nPUBLIC_URL=https://${DOMAIN}\n",
		"swa-rujuk saja":    "DOMAIN=${DOMAIN:-gw.example.com}\n",
		"penugasan ulang":   "GW_HOST=first.example.com\nDOMAIN=${GW_HOST}\nPUBLIC_URL=https://${GW_HOST}\nGW_HOST=second.example.com\n",
		"swa-rujuk GW_HOST": "GW_HOST=${GW_HOST:-gw.example.com}\nDOMAIN=${GW_HOST}\nPUBLIC_URL=https://${GW_HOST}\n",
	} {
		host := "gw.example.com"
		if nama == "penugasan ulang" {
			host = "first.example.com"
		}
		keluar, envAkhir, err = jalankanDeploy(t, envAwal)
		if err != nil {
			t.Errorf("%s: deploy gagal: %v\n%s", nama, err, keluar)
			continue
		}
		if !strings.Contains(keluar, "DOCKER DOMAIN="+host+" PUBLIC_URL=https://"+host+" compose build") {
			t.Errorf("%s: hasil evaluasi berurutan bukan %s:\n%s", nama, host, keluar)
		}
		if !strings.Contains(envAkhir, "DOMAIN="+host) {
			t.Errorf("%s: .env akhir tanpa DOMAIN teresolusi:\n%s", nama, envAkhir)
		}
	}
	keluar, _, err = jalankanDeploy(t,
		"GW_HOST=first.example.com\nPUBLIC_URL=https://${GW_HOST}\nGW_HOST=second.example.com\nDOMAIN=${GW_HOST}\n")
	if err == nil || strings.Contains(keluar, "compose build") {
		t.Errorf("split-brain urutan penugasan tidak ditolak sebelum build: %v\n%s", err, keluar)
	}
	if !strings.Contains(keluar, "first.example.com") || !strings.Contains(keluar, "second.example.com") {
		t.Errorf("pesan split-brain urutan tidak menyebut kedua host:\n%s", keluar)
	}

	// PUBLIC_URL malformed (port non-numerik/di luar rentang, escape
	// persen rusak) ditolak sebelum build dan .env yang bekerja tetap
	// utuh — parser Go menolaknya saat migrasi, sesudah compose down.
	for nama, tc := range map[string]struct {
		envAwal   string
		envProses []string
	}{
		"override port non-numerik": {
			"DOMAIN=gw.example.com\nPUBLIC_URL=https://gw.example.com\n",
			[]string{"PUBLIC_URL=https://gw.example.com:invalid"},
		},
		"override port di luar rentang": {
			"DOMAIN=gw.example.com\nPUBLIC_URL=https://gw.example.com\n",
			[]string{"PUBLIC_URL=https://gw.example.com:99999"},
		},
		"tersimpan port non-numerik": {
			"DOMAIN=gw.example.com\nPUBLIC_URL=https://gw.example.com:invalid\n", nil,
		},
		"override escape rusak": {
			"DOMAIN=gw.example.com\nPUBLIC_URL=https://gw.example.com\n",
			[]string{"PUBLIC_URL=https://gw.example.com/%zz"},
		},
	} {
		keluar, envAkhir, err = jalankanDeploy(t, tc.envAwal, tc.envProses...)
		if err == nil || strings.Contains(keluar, "compose build") {
			t.Errorf("%s: PUBLIC_URL malformed tidak ditolak sebelum build: %v\n%s", nama, err, keluar)
		}
		if envAkhir != tc.envAwal {
			t.Errorf("%s: .env asli berubah:\n%s", nama, envAkhir)
		}
		if !strings.Contains(keluar, "bukan URL https yang sah") {
			t.Errorf("%s: pesan tidak menyebut URL tidak sah:\n%s", nama, keluar)
		}
	}
	// Kontrol positif: port numerik sah tetap diterima.
	keluar, envAkhir, err = jalankanDeploy(t,
		"DOMAIN=gw.example.com\nPUBLIC_URL=https://gw.example.com\n",
		"PUBLIC_URL=https://gw.example.com:8443")
	if err != nil || !strings.Contains(envAkhir, "PUBLIC_URL=https://gw.example.com:8443") {
		t.Errorf("port numerik sah ditolak: %v\n%s\n%s", err, keluar, envAkhir)
	}

	// DOMAIN tidak sah (memuat skema) gagal cepat sebelum build.
	keluar, _, err = jalankanDeploy(t, "", "DOMAIN=https://jahat.example.com/x")
	if err == nil {
		t.Fatalf("DOMAIN tidak sah diterima:\n%s", keluar)
	}
	if strings.Contains(keluar, "compose build") {
		t.Errorf("build tetap jalan sesudah DOMAIN tidak sah:\n%s", keluar)
	}
}
