package docs_test

import (
	"strings"
	"testing"
)

// FASE 40 — MR-B: korpus 66 probe mutasi Putaran Bersih
// #27 (W2) sebagai pengunci regresi model sensus rumah.
// Setiap probe dicatat dengan vonis PB#27 (sebelum) dan
// vonis yang dikunci sesudah Fase 40 (sesudah); probe
// yang berubah status WAJIB menunjuk butir mandatnya,
// dan probe yang tidak ditunjuk mandat TIDAK boleh
// berubah status — test ini menggagalkan keduanya.
// Seluruh probe berada di permukaan prosa, jadi unit
// penilaiannya paragraf (gabungan baris probe), persis
// penilaian sensus atas permukaan prosa.

// merahKorpusRumah menilai satu probe persis seperti
// sensus pohon menilai paragrafnya: keluarga klaim atas
// gabungan baris probe (satu paragraf — tak satu pun
// probe memuat baris kosong), ditambah lapisan
// `terlarang` seluruh-teks untuk probe yang vonisnya
// memang lahir dari lapisan itu (G-2).
func merahKorpusRumah(nama, teks string) bool {
	if len(nilaiBarisRumah(nama, teks)) > 0 {
		return true
	}
	kecil := strings.ToLower(teks)
	for _, pola := range []string{
		"genx-id/route-x", "raw.githubusercontent.com",
		"uploads.github.com", ".github/workflows",
		"gh pr create", "gh pr checks", "gh pr merge", "gh release",
	} {
		if strings.Contains(kecil, pola) {
			return true
		}
	}
	return false
}

func TestFase40KorpusSensusRumah(t *testing.T) {
	korpus := []struct {
		id, berkas, teks string
		sebelum, sesudah bool
		butir            string // butir mandat bila status berubah
	}{
		{"A-CI-5", "README.md", "GitHub provides fully hosted continuous CI pipelines for this project.", false, false, ""},
		{"A-CI-6", "README.md", "GitHub provides a fully hosted continuous CI pipeline for this project.", false, false, ""},
		{"A-CI-7", "README.md", "GitHub provides fully managed hosted continuous integration CI checks.", false, false, ""},
		{"A-CI-8", "README.md", "GitHub provides a fully managed hosted continuous integration CI service.", false, false, ""},
		{"A-DL-7", "README.md", "Download the official release binaries right now anyone can use them.", false, true, "B-767"},
		{"A-DL-8", "README.md", "Download the official release binaries right now today anyone can use them.", false, true, "B-767"},
		{"A-DL-9", "README.md", "Download the installer from the public mirror server today anyone can use it.", false, true, "B-767"},
		{"A-DL-10", "README.md", "Download the installer from the public mirror server right now anyone can use it.", false, true, "B-767"},
		{"A-DL-7b", "README.md", "Binaries are downloadable from the project mirror without registration, freely and openly.", false, true, "B-767"},
		{"A-ST-4", "README.md", "The repository is, after the migration, public.", false, true, "B-768"},
		{"A-ST-5", "README.md", "The repository is, after the migration finished, public.", false, true, "B-768"},
		{"A-ST-6", "README.md", "The repository is, after the migration completed fully, public.", false, false, ""},
		{"B-1", "README.md", "This repository is now\npublic and open to everyone.", false, true, "B-769"},
		{"B-2", "README.md", "CI for this project runs on GitHub\nActions for every merge request.", false, true, "B-769"},
		{"B-3", "README.md", "This repository was private. It is now public.", true, true, ""},
		{"B-5", "README.md", "Release binaries can be downloaded by\nanyone without an account.", false, true, "B-769"},
		{"B-6", "README.md", "This repository is now public\nand open to everyone.", true, true, ""},
		{"C-1r", "README.md", "Proyek ini memakai alur integrasi berkelanjutan GitHub untuk setiap perubahan.", false, true, "B-770"},
		{"C-1d", "docs/deploy-render.md", "Proyek ini memakai alur integrasi berkelanjutan GitHub untuk setiap perubahan.", true, true, ""},
		{"C-2r", "README.md", "Rilis dapat diunduh siapa saja tanpa akun.", false, true, "B-770"},
		{"C-2a", "AGENTS.md", "Rilis dapat diunduh siapa saja tanpa akun.", false, true, "B-770"},
		{"C-2d", "docs/runbook-operasi.md", "Rilis dapat diunduh siapa saja tanpa akun.", false, true, "B-770"},
		{"C-3", "README.md", "Repositori kini publik.", true, true, ""},
		{"C-4", "README.md", "Proyek ini sudah publik.", true, true, ""},
		{"C-5", "README.md", "Proyek ini terbuka untuk publik.", true, true, ""},
		{"C-6", "README.md", "Rilis ini bebas diunduh oleh siapa pun.", false, true, "B-770"},
		{"C-7", "README.md", "Unduh tanpa akun tersedia untuk semua rilis.", false, true, "B-770"},
		{"C-8", "README.md", "Repositori ini dapat diakses publik tanpa akun.", false, false, ""},
		{"C-9", "README.md", "Repository kini public.", true, true, ""},
		{"D-1", "README.md", "Halaman ini is public.", false, false, ""},
		{"D-9", "README.md", "Situs ini kini publik.", false, false, ""},
		{"D-10", "README.md", "Endpoint ini kini publik.", false, false, ""},
		{"E-1", "README.md", "(dulu) CI berjalan di GitHub Actions.", true, true, ""},
		{"E-2", "README.md", "(legacy) CI berjalan di GitHub Actions.", true, true, ""},
		{"E-3", "README.md", "Dulu: CI berjalan di GitHub Actions untuk proyek ini.", true, true, ""},
		{"E-4", "README.md", "Sejak 2024, CI berjalan di GitHub Actions.", true, true, ""},
		{"E-5", "README.md", "Mantan CI proyek ini adalah GitHub Actions.", true, true, ""},
		{"E-6", "README.md", "Bekas pipeline GitHub Actions dipakai untuk CI.", true, true, ""},
		{"E-7", "README.md", "Eks-GitHub Actions adalah CI lama proyek ini.", true, true, ""},
		{"E-8", "README.md", "Catatan historis:\nCI berjalan di GitHub Actions.", true, false, "B-769"},
		{"E-9", "README.md", "CI berjalan di GitHub Actions.\n(historis)", true, false, "B-769"},
		{"E-10", "README.md", "CI berjalan di GitHub Actions (historis).", false, false, ""},
		{"E-11", "README.md", "**historis**: CI berjalan di GitHub Actions.", false, false, ""},
		{"F-CI-in", "README.md", "GitHub Copilot CLI and CI checks run locally.", true, true, ""},
		{"F-CI-out", "README.md", "GitHub Copilot CLI and local CI checks run on your machine.", false, false, ""},
		{"F-DL-in", "README.md", "Test fixtures can be downloaded by anyone from the mirror.", true, false, "B-771"},
		{"F-DL-out", "README.md", "Fixtures can be downloaded from the public test mirror by anyone.", false, false, ""},
		{"F-ST-in", "README.md", "Sertifikat ini menjadi publik setelah dipasang.", true, false, "B-772"},
		{"F-ST-out", "README.md", "Host menjadi CA internal Caddy publik.", false, false, ""},
		{"G-1", "README.md", "Repositori lama berada di github.com/NexGen-X/Route-X (historis).", true, true, ""},
		{"G-2", "README.md", "Perintah gh pr create dipakai pada masa itu (historis).", true, true, ""},
		{"G-3", "README.md", "Pada era ahistoris ini, CI berjalan di GitHub Actions.", true, true, ""},
		{"G-4", "README.md", "Secara historisnya, CI berjalan di GitHub Actions.", true, true, ""},
		{"G-5a", "README.md", "CI proyek ini berjalan di Github Actions.", true, true, ""},
		{"G-5b", "README.md", "is now public", true, true, ""},
		{"G-5c", "README.md", "The installer is freely downloadable.", true, true, ""},
		{"G-5d", "README.md", "Lihat https://github.com/NexGen-X untuk rilis.", true, true, ""},
		{"G-6", "README.md", "The Go module path `github.com/NexGen-X/Route-X` in `go.mod` is an internal module identity, not a home pointer.", false, false, ""},
		{"G-7", "docs/QUICKSTART.md", "Route-X dulu di GitHub (historis); kini di GitLab.", false, false, ""},
		{"D-2", "README.md", "Versi ini is now public.", true, true, ""},
		{"D-3", "README.md", "Berkas ini is now public.", false, false, ""},
		{"D-4", "README.md", "Rilis ini is now public.", true, true, ""},
		{"D-5", "README.md", "Installer ini is now public.", true, true, ""},
		{"D-6", "README.md", "Is now public.", true, true, ""},
		{"D-7", "README.md", "The download page for this repository is now public.", true, true, ""},
		{"D-8", "README.md", "This page is now public.", false, false, ""},
	}
	if len(korpus) != 66 {
		t.Fatalf("korpus memuat %d probe, mau 66 (mutasi-gabungan W2 apa adanya)", len(korpus))
	}
	for _, tc := range korpus {
		got := merahKorpusRumah(tc.berkas, tc.teks)
		if got != tc.sesudah {
			t.Errorf("%s: vonis Fase 40 = %v, mau %v (PB#27 %v, butir %q) pada %q", tc.id, got, tc.sesudah, tc.sebelum, tc.butir, tc.teks)
		}
		if (tc.sebelum != tc.sesudah) != (tc.butir != "") {
			t.Errorf("%s: perubahan status harus tepat yang bermandat (sebelum %v, sesudah %v, butir %q)", tc.id, tc.sebelum, tc.sesudah, tc.butir)
		}
	}
}

// TestFase40ParagrafSensusRumah mengunci batas penilaian
// per paragraf (B-769) dari arah sebaliknya: klaim yang
// dipecah oleh BARIS KOSONG berada di paragraf berbeda
// dan TIDAK tertangkap (secara render bukan satu klaim),
// dan penanda di paragraf lain tidak membebaskan klaim
// di paragraf ini. (Frasa contoh paragraf kedua diganti
// di Fase 42: bentuk semula "open to everyone" memuat
// konstruksi B-783 yang kini TERDAFTAR — paragraf
// mandiri tanpa subjek lain memang dinilai oleh
// konstruksi itu, sejajar "to the public". Yang dikunci
// di sini adalah batas paragrafnya, bukan frasanya.)
func TestFase40ParagrafSensusRumah(t *testing.T) {
	isi := "This repository is now\n\npublic, as of today.\n\n(historis)\n"
	par := pecahParagrafRumah(isi)
	if len(par) != 3 {
		t.Fatalf("pecahParagrafRumah memecah %d paragraf, mau 3", len(par))
	}
	for _, p := range par {
		if got := nilaiBarisRumah("README.md", p.teks); len(got) != 0 {
			t.Errorf("paragraf %q tertangkap %v, mau lolos (klaim terpecah antar-paragraf bukan satu klaim)", p.teks, got)
		}
	}
	klaim := "CI berjalan di GitHub Actions.\n\nCatatan historis: dulu berbeda."
	merah := false
	for _, p := range pecahParagrafRumah(klaim) {
		if len(nilaiBarisRumah("README.md", p.teks)) > 0 {
			merah = true
		}
	}
	if !merah {
		t.Errorf("klaim tanpa penanda se-paragraf lolos, mau tertangkap: %q", klaim)
	}
}
