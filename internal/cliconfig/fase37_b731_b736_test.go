package cliconfig

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// FASE 37 — MR-A: residu grid jilid dua (B-731…B-736). Pengunci
// B-731/B-732 adalah GRID ORACLE python-dotenv yang sama dengan
// yang dipakai Putaran Bersih #24 (kasus-kasus probe W1 menjadi
// test repo); B-733/B-734/B-735 dikunci pada kasus probe W1
// masing-masing; B-736 pada kedua varian shebang terbukti.
// Satu test terakhir menutup celah kedalaman yang dicatat
// PB #24: keluarga ini dikunci juga lewat jalur bernama
// applyToolSpecificConfig (jalur yang dipanggil Configure),
// bukan hanya lewat fungsi penulisnya.

// TestB731B732GridInterpolasiEnvOracle — pemindai
// memuatInterpolasiEnv wajib setuju dengan regex oracle
// python-dotenv (`\$\{([^\}:]*)(?::-([^\}]*))?\}`) pada SELURUH
// grid: "{" sah di dalam nama/default (B-731, dulu lolos sebagai
// sukses-bohong) dan operator POSIX selain ":-" dibaca literal
// oleh oracle (B-732, dulu ditolak sebagai tolak-palsu). Dinilai
// lewat jalur produksi perbaruiBarisEnv + verifikasiEnvHermes,
// sama seperti grid B-689/B-698.
func TestB731B732GridInterpolasiEnvOracle(t *testing.T) {
	kasus := []struct {
		nama    string
		nilai   string
		ditolak bool // oracle MENGUBAH nilai ini (interpolasi terbentuk)
	}{
		// Terbentuk — oracle menginterpolasi: wajib ditolak.
		{"penuh", "${FOO}", true},
		{"kosong", "${}", true},
		{"spasi", "${ }", true},
		{"default", "${FOO:-cadangan}", true},
		{"default-isi", "${FOO:-x}", true},
		{"tengah", "a${FOO}b", true},
		{"bersarang", "${${X}}", true},
		{"backslash", "\\${FOO}", true},
		{"backslash-ganda", "\\\\$${FOO}", true},
		{"kurung-di-ujung", "${FOO}}", true},
		{"dolar-ganda", "$${FOO}", true},
		{"dolar-tiga", "$$${FOO}", true},
		{"dolar-penutup", "${FOO}$", true},
		{"spasi-dalam-nama-kanan", "${FOO }", true},
		{"spasi-dalam-nama-kiri", "${ FOO}", true},
		{"dua-rujukan-satu-tertutup", "${FOO} ${BAR", true},
		{"dua-rujukan", "${FOO}${BAR}", true},
		{"nama-backslash", "${FOO\\}", true},
		{"tertutup-di-tengah", "pre${FOO}post${", true},
		{"nama-strip", "${-}", true},
		{"nama-underscore-angka", "${FOO_BAR1}", true},
		{"nama-angka", "${1}", true},
		{"nama-tanda-seru", "${FOO!}", true},
		{"nama-tanda-sama", "${FOO=x}", true},
		{"nama-garis-bawah", "${FOO-bar}", true},
		// B-731: "{" di dalam nama/default — regex oracle
		// mengizinkannya ([^\}:]* / [^\}]*), pemindai lama
		// berhenti di "{" pertama dan MELEWATKANNYA.
		{"B731-nama-brace-tutup-ganda", "${FOO{bar}}", true},
		{"B731-nama-brace", "${FOO{bar}", true},
		{"B731-nama-brace-pendek", "${A{B}", true},
		{"B731-nama-brace-genap", "${A{B}}", true},
		{"B731-nama-dollar-brace", "${FOO${BAR}}", true},
		{"B731-default-dollar-brace", "${FOO:-${BAR}}", true},
		{"B731-default-brace", "${FOO:-a{b}", true},
		{"B731-default-brace-tutup", "${FOO:-a{b}}", true},
		// Tak terbentuk — oracle membaca persis: wajib lulus.
		{"tak-tertutup-nama", "${W1FOO", false},
		{"tak-tertutup-telanjang", "${", false},
		{"tak-tertutup-di-ujung", "abc${", false},
		{"tak-tertutup-tengah", "x${Y", false},
		{"kurung-tutup-sebelum", "a}b${c", false},
		{"dolar-saja", "a$b", false},
		{"dolar-spasi", "$ {FOO}", false},
		{"tak-tertutup-sesudah-nilai", "a${FOO", false},
		{"default-tak-tertutup", "${FOO:-x", false},
		{"default-tak-tertutup-kosong", "${FOO:-", false},
		// B-732: operator POSIX yang TIDAK didukung
		// python-dotenv — dibaca literal, wajib lulus.
		{"B732-assign", "${FOO:=x}", false},
		{"B732-plus", "${FOO:+x}", false},
		{"B732-substring", "${FOO:1:2}", false},
		{"B732-titik-dua-telanjang", "${FOO:}", false},
		{"B732-error", "${FOO:?x}", false},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			hasil := perbaruiBarisEnv("", "OPENAI_API_KEY", tc.nilai)
			err := verifikasiEnvHermes(hasil, "OPENAI_API_KEY", tc.nilai)
			if tc.ditolak && err == nil {
				t.Errorf("nilai %q LULUS padahal oracle menginterpolasinya — sukses-bohong", tc.nilai)
			}
			if !tc.ditolak && err != nil {
				t.Errorf("nilai %q DITOLAK padahal oracle membacanya persis: %v — tolak-palsu", tc.nilai, err)
			}
		})
	}
}

// TestB733DottedRelatifBawahHeader — PB24-03: dotted-key TOML
// RELATIF di bawah header induknya (bentuk tulisan tangan yang
// wajar) wajib dikenali penulis codex+grok; urutan panggilan
// meniru persis case codex/grok di applyToolSpecificConfig.
func TestB733DottedRelatifBawahHeader(t *testing.T) {
	t.Run("codex", func(t *testing.T) {
		existing := "[model_providers]\n" +
			"routex.base_url = \"http://lama/v1\"\n" +
			"routex.request_max_retries = 5\n"
		pre := [][2]string{{"model_provider", "routex"}, {"model", "model-baru"}}
		seksi := [][2]string{{"name", "Route-X"}, {"base_url", "http://gw.local/v1"}, {"env_key", "OPENAI_API_KEY"}, {"wire_api", "responses"}}
		konten := perbaruiPreambleTOML(existing, pre)
		konten = perbaruiKunciSeksiTOML(konten, "model_providers.routex", seksi)
		if strings.Contains(konten, "[model_providers.routex]") {
			t.Errorf("header seksi ditempel di atas bentuk dotted relatif:\n%s", konten)
		}
		if err := verifikasiHasilTOML(konten, pre, map[string][][2]string{"model_providers.routex": seksi}); err != nil {
			t.Fatalf("verifikasi hasil: %v\n%s", err, konten)
		}
		if err := verifikasiPelestarianTOML(existing, konten, map[string]map[string]bool{
			"":                       himpunanKunciTOML(pre),
			"model_providers.routex": himpunanKunciTOML(seksi),
		}); err != nil {
			t.Fatalf("verifikasi pelestarian: %v\n%s", err, konten)
		}
		if !strings.Contains(konten, "routex.request_max_retries = 5") {
			t.Errorf("penetapan dotted relatif tak-terkelola hilang:\n%s", konten)
		}
		if !strings.Contains(konten, "routex.base_url = \"http://gw.local/v1\"") {
			t.Errorf("penetapan dotted relatif terkelola tidak diperbarui di tempat:\n%s", konten)
		}
	})

	t.Run("grok", func(t *testing.T) {
		existing := "[model]\n" +
			"routex.model = \"lama\"\n" +
			"routex.base_url = \"http://lama/v1\"\n" +
			"routex.extra = \"simpan\"\n"
		models := [][2]string{{"default", "routex"}}
		routex := [][2]string{{"model", "model-baru"}, {"name", "Route-X"}, {"base_url", "http://gw.local/v1"}, {"env_key", "XAI_API_KEY"}}
		konten := perbaruiKunciSeksiTOML(existing, "models", models)
		konten = perbaruiKunciSeksiTOML(konten, "model.routex", routex)
		if strings.Contains(konten, "[model.routex]") {
			t.Errorf("header seksi ditempel di atas bentuk dotted relatif:\n%s", konten)
		}
		if err := verifikasiHasilTOML(konten, nil, map[string][][2]string{"models": models, "model.routex": routex}); err != nil {
			t.Fatalf("verifikasi hasil: %v\n%s", err, konten)
		}
		if err := verifikasiPelestarianTOML(existing, konten, map[string]map[string]bool{
			"models":       himpunanKunciTOML(models),
			"model.routex": himpunanKunciTOML(routex),
		}); err != nil {
			t.Fatalf("verifikasi pelestarian: %v\n%s", err, konten)
		}
		if !strings.Contains(konten, "routex.extra = \"simpan\"") {
			t.Errorf("penetapan dotted relatif tak-terkelola hilang:\n%s", konten)
		}
	})

	t.Run("kontrol-dotted-di-header-asing-tidak-terpicu", func(t *testing.T) {
		// Penetapan bernama sama di bawah header LAIN bukan
		// tabel terkelola: jalur header biasa tetap berlaku.
		konten := perbaruiKunciSeksiTOML("[lain]\nroutex.model = \"x\"\n", "model.routex",
			[][2]string{{"model", "model-baru"}})
		if !strings.Contains(konten, "[model.routex]") {
			t.Errorf("dotted relatif di header asing salah dikenali sebagai tabel terkelola:\n%s", konten)
		}
		if !strings.Contains(konten, "routex.model = \"x\"") {
			t.Errorf("penetapan di header asing berubah:\n%s", konten)
		}
	})
}

// TestB734PelipatanDuplikatLintasBlokHermes — PB24-04: klaim
// kop saringIsiBlokHermes soal pelipatan lintas-blok kini
// perilaku nyata di susunBlokModelHermes (kasus probe XBLOK W1).
func TestB734PelipatanDuplikatLintasBlokHermes(t *testing.T) {
	t.Run("blok-blok", func(t *testing.T) {
		hasil := susunHermes36(t, "model:\n  catatan: pertama\n  default: model-lama\nmodel:\n  catatan: kedua\n")
		blok := urai36(t, hasil)["model"].(map[string]any)
		if blok["catatan"] != "kedua" {
			t.Errorf("duplikat lintas-blok terbaca %v, mau kedua (last-wins):\n%s", blok["catatan"], hasil)
		}
	})
	t.Run("blok-flow", func(t *testing.T) {
		hasil := susunHermes36(t, "model:\n  catatan: pertama\n  default: model-lama\nmodel: {catatan: kedua}\n")
		blok := urai36(t, hasil)["model"].(map[string]any)
		if blok["catatan"] != "kedua" {
			t.Errorf("duplikat blok/flow terbaca %v, mau kedua:\n%s", blok["catatan"], hasil)
		}
	})
	t.Run("flow-blok", func(t *testing.T) {
		hasil := susunHermes36(t, "model: {catatan: pertama, default: model-lama}\nmodel:\n  catatan: kedua\n")
		blok := urai36(t, hasil)["model"].(map[string]any)
		if blok["catatan"] != "kedua" {
			t.Errorf("duplikat flow/blok terbaca %v, mau kedua:\n%s", blok["catatan"], hasil)
		}
	})
	t.Run("pemenang-berjangkar", func(t *testing.T) {
		hasil := susunHermes36(t, "model:\n  catatan: pertama\n  default: model-lama\nmodel:\n  catatan: &c kedua\nturunan: *c\n")
		doc := urai36(t, hasil)
		if doc["turunan"] != "kedua" {
			t.Errorf("alias ke segmen pemenang terbaca %v, mau kedua:\n%s", doc["turunan"], hasil)
		}
		if doc["model"].(map[string]any)["catatan"] != "kedua" {
			t.Errorf("catatan terbaca %v, mau kedua:\n%s", doc["model"].(map[string]any)["catatan"], hasil)
		}
	})
	t.Run("kalah-berjangkar-tetap-gagal-jujur", func(t *testing.T) {
		// Batas B-702 berlaku lintas-blok juga: segmen kalah
		// berjangkar gugur utuh, aliasnya menggantung, dan
		// verifikasi produk menolak — berkas tidak pernah
		// ditulis pemanggil dalam keadaan ini.
		hasil := susunBlokModelHermes("model:\n  catatan: &c pertama\n  default: model-lama\nmodel:\n  catatan: kedua\nturunan: *c\n",
			"model-baru", "http://gw.local/v1", "GANTI_kunciuji")
		if err := verifikasiHasilHermes(hasil, "model-baru", "http://gw.local/v1", "GANTI_kunciuji"); err == nil {
			t.Errorf("kasus kalah-berjangkar lintas-blok LULUS verifikasi padahal aliasnya menggantung:\n%s", hasil)
		}
	})
}

// TestB735FlowTagVerbatimHermes — PB24-05: tag verbatim
// !<tag:yaml.org,2002:str> pada entri DI DALAM flow map Hermes:
// koma di dalam tag bukan pemisah entri (kasus probe FLOW/HF19 W1).
func TestB735FlowTagVerbatimHermes(t *testing.T) {
	t.Run("terkelola-berjangkar", func(t *testing.T) {
		hasil := susunHermes36(t, "model: {default: !<tag:yaml.org,2002:str> &fd model-lama}\nturunan: *fd\n")
		doc := urai36(t, hasil)
		blok := doc["model"].(map[string]any)
		if blok["default"] != "model-baru" {
			t.Errorf("default terbaca %v, mau model-baru:\n%s", blok["default"], hasil)
		}
		if doc["turunan"] != "model-baru" {
			t.Errorf("jangkar entri flow bertag tidak terpanen (alias terbaca %v):\n%s", doc["turunan"], hasil)
		}
	})
	t.Run("terkelola-tanpa-jangkar", func(t *testing.T) {
		hasil := susunHermes36(t, "model: {default: !<tag:yaml.org,2002:str> model-lama}\n")
		blok := urai36(t, hasil)["model"].(map[string]any)
		if blok["default"] != "model-baru" {
			t.Errorf("default terbaca %v, mau model-baru:\n%s", blok["default"], hasil)
		}
	})
	t.Run("tak-terkelola", func(t *testing.T) {
		hasil := susunHermes36(t, "model: {default: model-lama, catatan: !<tag:yaml.org,2002:str> disimpan}\n")
		blok := urai36(t, hasil)["model"].(map[string]any)
		if blok["catatan"] != "disimpan" {
			t.Errorf("entri tak-terkelola bertag terbaca %v, mau disimpan:\n%s", blok["catatan"], hasil)
		}
		if blok["default"] != "model-baru" {
			t.Errorf("default terbaca %v, mau model-baru:\n%s", blok["default"], hasil)
		}
	})
}

// TestB736VarianShebangCliEnv — PB24-06: varian shebang bash
// (argumen sesudah path, CRLF) tidak lagi membuat sinkronisasi
// header no-op senyap: pemuat key.env wajib terpasang dan isi
// pengguna lestari pada semua varian.
func TestB736VarianShebangCliEnv(t *testing.T) {
	kasus := []struct {
		nama    string
		awal    string
		shebang string // awalan berkas yang diharapkan sesudah sinkronisasi
	}{
		{"argumen-sesudah-path", "#!/bin/bash -e\nexport FOO_PENGGUNA=bar\n", "#!/bin/bash\n"},
		{"crlf", "#!/bin/bash\r\nexport FOO_PENGGUNA=bar\r\n", "#!/bin/bash\n"},
		{"shebang-saja-berargumen", "#!/bin/bash -e", "#!/bin/bash\n"},
		{"bukan-shebang-bash", "#!/bin/bashrc\nexport FOO_PENGGUNA=bar\n", "#!/bin/bash\n"},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			home := t.TempDir()
			dir := filepath.Join(home, ".routex")
			if err := os.MkdirAll(dir, 0755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(dir, "cli-env.sh"), []byte(tc.awal), 0644); err != nil {
				t.Fatal(err)
			}
			mgr, def := manajerDanDef(t, "opencode")
			if err := mgr.syncGlobalEnvScript(home, def, map[string]string{"OPENCODE_API_KEY": "GANTI_kunci"}); err != nil {
				t.Fatalf("syncGlobalEnvScript: %v", err)
			}
			data, err := os.ReadFile(filepath.Join(dir, "cli-env.sh"))
			if err != nil {
				t.Fatal(err)
			}
			konten := string(data)
			if !strings.HasPrefix(konten, tc.shebang) {
				t.Errorf("berkas tidak berawalan shebang+header kanonis %q:\n%q", tc.shebang, konten)
			}
			if !strings.Contains(konten, ". \"$HOME/.routex/key.env\"") {
				t.Errorf("pemuat key.env TIDAK terpasang (sukses-tanpa-fungsi B-736):\n%q", konten)
			}
			if strings.Contains(tc.awal, "FOO_PENGGUNA") && !strings.Contains(konten, "export FOO_PENGGUNA=bar") {
				t.Errorf("isi pengguna hilang:\n%q", konten)
			}
			if !strings.Contains(konten, "BEGIN ROUTE-X OPENCODE") {
				t.Errorf("blok marker tool tidak ditambahkan:\n%q", konten)
			}
		})
	}
}

// TestB733B734JalurNyataConfigure — celah kedalaman PB #24:
// pengunci keluarga cliconfig selama ini meniru urutan panggilan
// penulis secara manual. Test ini mengunci B-733 dan B-734 lewat
// jalur bernama yang benar-benar dipanggil Configure
// (applyToolSpecificConfig atas berkas tool sungguhan di home
// sementara).
func TestB733B734JalurNyataConfigure(t *testing.T) {
	t.Run("codex-dotted-relatif", func(t *testing.T) {
		home := t.TempDir()
		dir := filepath.Join(home, ".codex")
		if err := os.MkdirAll(dir, 0755); err != nil {
			t.Fatal(err)
		}
		jalur := filepath.Join(dir, "config.toml")
		awal := "[model_providers]\nroutex.base_url = \"http://lama/v1\"\nroutex.request_max_retries = 5\n"
		if err := os.WriteFile(jalur, []byte(awal), 0644); err != nil {
			t.Fatal(err)
		}
		mgr, def := manajerDanDef(t, "codex")
		if err := mgr.applyToolSpecificConfig(context.Background(), home, def, ModeModelOnly, "model-baru", "http://gw.local/v1", ""); err != nil {
			t.Fatalf("applyToolSpecificConfig codex atas dotted relatif: %v", err)
		}
		data, err := os.ReadFile(jalur)
		if err != nil {
			t.Fatal(err)
		}
		konten := string(data)
		if strings.Contains(konten, "[model_providers.routex]") {
			t.Errorf("header ditempel di atas dotted relatif lewat jalur nyata:\n%s", konten)
		}
		if !strings.Contains(konten, "routex.base_url = \"http://gw.local/v1\"") ||
			!strings.Contains(konten, "routex.request_max_retries = 5") {
			t.Errorf("hasil jalur nyata tidak sesuai harapan:\n%s", konten)
		}
	})

	t.Run("hermes-dua-blok-duplikat", func(t *testing.T) {
		home := t.TempDir()
		dir := filepath.Join(home, ".hermes")
		if err := os.MkdirAll(dir, 0755); err != nil {
			t.Fatal(err)
		}
		jalur := filepath.Join(dir, "config.yaml")
		awal := "model:\n  catatan: pertama\n  default: model-lama\nmodel:\n  catatan: kedua\n"
		if err := os.WriteFile(jalur, []byte(awal), 0644); err != nil {
			t.Fatal(err)
		}
		mgr, def := manajerDanDef(t, "hermes")
		if err := mgr.applyToolSpecificConfig(context.Background(), home, def, ModeModelOnly, "model-baru", "http://gw.local/v1", ""); err != nil {
			t.Fatalf("applyToolSpecificConfig hermes atas dua blok berduplikat: %v", err)
		}
		data, err := os.ReadFile(jalur)
		if err != nil {
			t.Fatal(err)
		}
		doc := urai36(t, string(data))
		blok := doc["model"].(map[string]any)
		if blok["catatan"] != "kedua" {
			t.Errorf("catatan terbaca %v lewat jalur nyata, mau kedua:\n%s", blok["catatan"], data)
		}
		if blok["default"] != "model-baru" {
			t.Errorf("default terbaca %v lewat jalur nyata, mau model-baru:\n%s", blok["default"], data)
		}
	})
}
