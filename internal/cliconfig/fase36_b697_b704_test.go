package cliconfig

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	yaml "go.yaml.in/yaml/v3"
)

// FASE 36 — MR-A: penutup keluarga jangkar YAML (B-697…B-702),
// gerbang .env arah-balik (B-698), dotted-key TOML (B-703), dan
// pelestarian cli-env.sh (B-704). Pengunci keluarga jangkar adalah
// GRID MEKANIS properti-node (jangkar × tag × urutan × bentuk
// peta × posisi rujukan), bukan test per-kasus temuan — pelajaran
// PB #23: residu kelas ini selalu bersembunyi di varian sintaksis
// sah yang tidak masuk enumerasi fase sebelumnya.

// susunHermes36 menjalankan penyusun blok model + verifikasi
// produk, sama seperti helper B-688.
func susunHermes36(t *testing.T, masukan string) string {
	t.Helper()
	hasil := susunBlokModelHermes(masukan, "model-baru", "http://gw.local/v1", "GANTI_kunciuji")
	if err := verifikasiHasilHermes(hasil, "model-baru", "http://gw.local/v1", "GANTI_kunciuji"); err != nil {
		t.Fatalf("verifikasi hasil menolak keluaran: %v\nkeluaran:\n%s", err, hasil)
	}
	return hasil
}

func urai36(t *testing.T, hasil string) map[string]any {
	t.Helper()
	var doc map[string]any
	if err := yaml.Unmarshal([]byte(hasil), &doc); err != nil {
		t.Fatalf("keluaran tidak terurai: %v\n%s", err, hasil)
	}
	return doc
}

// TestB697GridPropertiNodeHermes — grid properti-node atas tiga
// posisi jangkar di permukaan Hermes: header blok, sub-kunci
// terkelola bentuk blok, dan entri terkelola bentuk flow
// (termasuk flow SERBA-terkelola — residu B-697/PB23-01: cabang
// panen dulu dipilih dari aliran != nil sehingga jangkar flow
// tanpa entri tak-terkelola tidak pernah dibaca).
func TestB697GridPropertiNodeHermes(t *testing.T) {
	// Bentuk properti: polos, jangkar saja, tag→jangkar,
	// jangkar→tag. Nilai acuan alias harus membaca nilai BARU
	// blok gabungan di semua bentuk berjangkar.
	bentuk := []struct {
		nama     string
		properti string // teks properti node ("" = polos)
		berjang  bool
	}{
		{"polos", "", false},
		{"jangkar", "&a ", true},
		{"tag-lalu-jangkar", "!!str &a ", true},
		{"jangkar-lalu-tag", "&a !!str ", true},
	}
	// Header peta memakai !!map; sub-kunci/flow memakai !!str.
	gantiTag := func(prop, tag string) string {
		return strings.Replace(prop, "!!str", tag, 1)
	}

	t.Run("header-blok", func(t *testing.T) {
		for _, b := range bentuk {
			t.Run(b.nama, func(t *testing.T) {
				prop := gantiTag(b.properti, "!!map")
				masukan := "model: " + prop + "\n" +
					"  default: \"model-lama\"\n" +
					"salinan: *a\n"
				if !b.berjang {
					masukan = "model:\n  default: \"model-lama\"\n"
				}
				hasil := susunHermes36(t, masukan)
				if b.berjang {
					doc := urai36(t, hasil)
					if doc["salinan"] == nil {
						t.Fatalf("alias header tidak terbaca:\n%s", hasil)
					}
					blok, _ := doc["salinan"].(map[string]any)
					if blok["default"] != "model-baru" {
						t.Errorf("alias header terbaca %v, mau blok gabungan (default=model-baru)", doc["salinan"])
					}
					if !strings.Contains(hasil, "&a") {
						t.Errorf("jangkar header hilang dari keluaran:\n%s", hasil)
					}
				}
			})
		}
	})

	t.Run("subkunci-blok", func(t *testing.T) {
		for _, b := range bentuk {
			if !b.berjang {
				continue
			}
			t.Run(b.nama, func(t *testing.T) {
				masukan := "model:\n" +
					"  default: " + b.properti + "\"model-lama\"\n" +
					"salinan: *a\n"
				hasil := susunHermes36(t, masukan)
				doc := urai36(t, hasil)
				if doc["salinan"] != "model-baru" {
					t.Errorf("alias sub-kunci terbaca %v, mau model-baru:\n%s", doc["salinan"], hasil)
				}
			})
		}
	})

	t.Run("entri-flow", func(t *testing.T) {
		for _, b := range bentuk {
			if !b.berjang {
				continue
			}
			// Dua komposisi flow: serba-terkelola (residu B-697)
			// dan campuran dengan entri tak-terkelola.
			komposisi := map[string]string{
				"serba-terkelola": "model: {default: " + b.properti + "model-lama}\n",
				"campuran":        "model: {default: " + b.properti + "model-lama, catatan: disimpan}\n",
				"multibaris":      "model: {\n  default: " + b.properti + "model-lama,\n  provider: custom\n}\n",
			}
			for namaK, masukan := range komposisi {
				t.Run(b.nama+"/"+namaK, func(t *testing.T) {
					hasil := susunHermes36(t, masukan+"salinan: *a\n")
					doc := urai36(t, hasil)
					if doc["salinan"] != "model-baru" {
						t.Errorf("alias entri flow terbaca %v, mau model-baru:\n%s", doc["salinan"], hasil)
					}
					if namaK == "campuran" {
						blok := doc["model"].(map[string]any)
						if blok["catatan"] != "disimpan" {
							t.Errorf("entri tak-terkelola flow hilang: %v", blok)
						}
					}
				})
			}
		}
	})
}

// TestB697FlowSerbaTerkelolaVarianPB23 — lima varian persis
// bukti PB23-01 (satu entri, dua entri, bertag, multibaris,
// ber-api_key) sebagai regresi bernama di luar grid.
func TestB697FlowSerbaTerkelolaVarianPB23(t *testing.T) {
	kasus := map[string]string{
		"satu-entri":   "model: {default: &fd model-lama}\nturunan: *fd\n",
		"dua-entri":    "model: {default: &fd model-lama, provider: &fp custom}\nturunan: *fd\nkedua: *fp\n",
		"dengan-tag":   "model: {default: !!str &fd model-lama}\nturunan: *fd\n",
		"multibaris":   "model: {\n  default: &fd model-lama,\n  api_mode: chat_completions\n}\nturunan: *fd\n",
		"ber-api-key":  "model: {api_key: &fk kunci-lama, default: model-lama}\nturunan: *fk\n",
		"tag-di-depan": "model: {default: &fd !!str model-lama}\nturunan: *fd\n",
	}
	for nama, masukan := range kasus {
		t.Run(nama, func(t *testing.T) {
			hasil := susunHermes36(t, masukan)
			doc := urai36(t, hasil)
			mau := "model-baru"
			if nama == "ber-api-key" {
				// B-1273: nilai terkelola api_key kini adalah
				// referensi ${OPENAI_API_KEY} — jangkar entri
				// tetap dipanen dan alias menunjuk nilai baru
				// itu, sama seperti perilaku B-697 sebelumnya.
				mau = "${OPENAI_API_KEY}"
			}
			if doc["turunan"] != mau {
				t.Errorf("alias terbaca %v, mau %v:\n%s", doc["turunan"], mau, hasil)
			}
			if nama == "dua-entri" && doc["kedua"] != "custom" {
				t.Errorf("alias kedua terbaca %v, mau custom:\n%s", doc["kedua"], hasil)
			}
		})
	}
}

// TestB699GridUrutanTagJangkarTingkatAtas — grid urutan
// properti pada kunci terkelola YAML tingkat-atas (goose +
// aider): jangkar SEBELUM/SESUDAH tag, dengan alias dan tanpa
// alias (wajah senyap PB23-03: tanpa alias, jangkar dulu hilang
// tanpa jejak saat Configure sukses).
func TestB699GridUrutanTagJangkarTingkatAtas(t *testing.T) {
	permukaan := []struct {
		nama  string
		kunci string
		pairs [][2]string
	}{
		{"goose", "GOOSE_MODEL", [][2]string{{"GOOSE_PROVIDER", "openai"}, {"GOOSE_MODEL", "model-baru"}, {"OPENAI_HOST", "http://gw.local/v1"}}},
		{"aider", "model", [][2]string{{"openai-api-base", "http://gw.local/v1"}, {"model", "model-baru"}}},
	}
	bentuk := []struct {
		nama     string
		properti string
	}{
		{"jangkar-saja", "&g "},
		{"tag-lalu-jangkar", "!!str &g "},
		{"jangkar-lalu-tag", "&g !!str "},
	}
	for _, p := range permukaan {
		for _, b := range bentuk {
			for _, alias := range []bool{true, false} {
				nama := p.nama + "/" + b.nama
				if alias {
					nama += "/beralias"
				} else {
					nama += "/tanpa-alias"
				}
				t.Run(nama, func(t *testing.T) {
					masukan := p.kunci + ": " + b.properti + "\"model-lama\"\n"
					if alias {
						masukan += "salinan: *g\n"
					}
					hasil := perbaruiYAMLTopLevel(masukan, p.pairs)
					if err := verifikasiHasilYAMLTingkatAtas(hasil, p.pairs); err != nil {
						t.Fatalf("verifikasi menolak keluaran: %v\n%s", err, hasil)
					}
					if !strings.Contains(hasil, "&g") {
						t.Errorf("jangkar &g hilang dari keluaran (alias=%v):\n%s", alias, hasil)
					}
					if alias {
						doc := urai36(t, hasil)
						if doc["salinan"] != "model-baru" {
							t.Errorf("alias terbaca %v, mau model-baru:\n%s", doc["salinan"], hasil)
						}
					}
				})
			}
		}
	}
}

// TestB701FlowDuplikatTakTerkelolaDilipat — PB23-05: entri
// tak-terkelola duplikat di flow map wajib dilipat last-wins
// seperti jalur blok (H09), bukan dipertahankan sampai
// verifikasi menolak duplikat.
func TestB701FlowDuplikatTakTerkelolaDilipat(t *testing.T) {
	masukan := "model: {catatan: pertama, default: model-lama, catatan: kedua}\n"
	hasil := susunHermes36(t, masukan)
	doc := urai36(t, hasil)
	blok := doc["model"].(map[string]any)
	if blok["catatan"] != "kedua" {
		t.Errorf("duplikat flow terbaca %v, mau kedua (last-wins):\n%s", blok["catatan"], hasil)
	}
	// Paritas bentuk blok: config yang sama bentuk blok sukses
	// dengan nilai efektif yang sama.
	hasilBlok := susunHermes36(t, "model:\n  catatan: pertama\n  default: model-lama\n  catatan: kedua\n")
	blokB := urai36(t, hasilBlok)["model"].(map[string]any)
	if blokB["catatan"] != blok["catatan"] {
		t.Errorf("paritas blok/flow putus: blok=%v flow=%v", blokB["catatan"], blok["catatan"])
	}
}

// TestB698GridInterpolasiEnvArahBalik — arah sebaliknya dari
// grid B-689 (PB23-02): bentuk ${ TAK tertutup dibaca oracle
// persis dan wajib LULUS; bentuk yang benar-benar terbentuk
// tetap wajib DITOLAK. Dinilai lewat jalur produksi yang sama
// dengan grid B-689.
func TestB698GridInterpolasiEnvArahBalik(t *testing.T) {
	kasus := []struct {
		nama    string
		nilai   string
		ditolak bool
	}{
		// Tak tertutup — oracle membaca persis: wajib lulus.
		{"tak-tertutup-nama", "${W1FOO", false},
		{"tak-tertutup-telanjang", "${", false},
		{"tak-tertutup-di-ujung", "abc${", false},
		{"tak-tertutup-tengah", "x${Y", false},
		{"kurung-tutup-sebelum", "a}b${c", false},
		{"dolar-saja", "a$b", false},
		// Terbentuk — oracle menginterpolasi: wajib ditolak.
		{"terbentuk-penuh", "${FOO}", true},
		{"terbentuk-kosong", "${}", true},
		{"terbentuk-spasi", "${ }", true},
		{"terbentuk-default", "${FOO:-cadangan}", true},
		{"terbentuk-tengah", "a${FOO}b", true},
		{"terbentuk-bersarang", "${${X}}", true},
		{"terbentuk-backslash", "\\${FOO}", true},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			hasil := perbaruiBarisEnv("", "OPENAI_API_KEY", tc.nilai)
			err := verifikasiEnvHermes(hasil, "OPENAI_API_KEY", tc.nilai)
			if tc.ditolak && err == nil {
				t.Errorf("nilai %q LULUS padahal interpolasinya terbentuk (oracle mengubahnya) — sukses-bohong", tc.nilai)
			}
			if !tc.ditolak && err != nil {
				t.Errorf("nilai %q DITOLAK padahal oracle membacanya persis: %v — tolak-palsu B-698", tc.nilai, err)
			}
		})
	}
}

// TestB703DottedKeyCodexDanGrok — PB23-07: tabel terkelola yang
// ditulis dotted-key di preamble wajib dikenali penulis; urutan
// panggilan penulis + verifikasi meniru persis case codex/grok
// di applyToolSpecificConfig.
func TestB703DottedKeyCodexDanGrok(t *testing.T) {
	t.Run("codex", func(t *testing.T) {
		existing := "model_provider = \"routex\"\n" +
			"model = \"model-lama\"\n" +
			"model_providers.routex.base_url = \"http://lama/v1\"\n" +
			"model_providers.routex.request_max_retries = 5\n" +
			"\n[profiles.dev]\nmodel = \"lain\"\n"
		pre := [][2]string{{"model_provider", "routex"}, {"model", "model-baru"}}
		seksi := [][2]string{{"name", "Route-X"}, {"base_url", "http://gw.local/v1"}, {"env_key", "OPENAI_API_KEY"}, {"wire_api", "responses"}}
		konten := perbaruiPreambleTOML(existing, pre)
		konten = perbaruiKunciSeksiTOML(konten, "model_providers.routex", seksi)
		if strings.Contains(konten, "[model_providers.routex]") {
			t.Errorf("header seksi ditempel di atas bentuk dotted:\n%s", konten)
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
		if !strings.Contains(konten, "model_providers.routex.request_max_retries = 5") {
			t.Errorf("penetapan dotted tak-terkelola hilang:\n%s", konten)
		}
	})

	t.Run("grok", func(t *testing.T) {
		existing := "models.default = \"lama\"\n"
		models := [][2]string{{"default", "routex"}}
		routex := [][2]string{{"model", "model-baru"}, {"name", "Route-X"}, {"base_url", "http://gw.local/v1"}, {"env_key", "XAI_API_KEY"}}
		konten := perbaruiKunciSeksiTOML(existing, "models", models)
		konten = perbaruiKunciSeksiTOML(konten, "model.routex", routex)
		if !strings.Contains(konten, "models.default = \"routex\"") {
			t.Errorf("penetapan dotted models.default tidak diperbarui di tempat:\n%s", konten)
		}
		if strings.Contains(konten, "[models]") {
			t.Errorf("header [models] ditempel di atas bentuk dotted:\n%s", konten)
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
	})

	t.Run("kontrol-tanpa-dotted-tetap-header", func(t *testing.T) {
		konten := perbaruiKunciSeksiTOML("model = \"x\"\n", "models", [][2]string{{"default", "routex"}})
		if !strings.Contains(konten, "[models]") {
			t.Errorf("config tanpa dotted tidak lagi mendapat header seksi:\n%s", konten)
		}
	})
}

// TestB704CliEnvTanpaShebangIsiPenggunaLestari — PB23-08:
// cli-env.sh yang sudah ada TANPA awalan persis "#!/bin/bash"
// isinya adalah isi pengguna: header ditempel di atasnya dan
// blok marker ditambahkan seperti biasa; tidak ada lagi
// penggantian total senyap.
func TestB704CliEnvTanpaShebangIsiPenggunaLestari(t *testing.T) {
	home := t.TempDir()
	dir := filepath.Join(home, ".routex")
	if err := os.MkdirAll(dir, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "cli-env.sh"),
		[]byte("export FOO_PENGGUNA=bar\n# catatan tangan\n"), 0644); err != nil {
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
	if !strings.HasPrefix(konten, "#!/bin/bash") {
		t.Errorf("header tidak terpasang di kepala berkas:\n%s", konten)
	}
	if !strings.Contains(konten, "export FOO_PENGGUNA=bar") || !strings.Contains(konten, "# catatan tangan") {
		t.Errorf("isi pengguna hilang dari cli-env.sh:\n%s", konten)
	}
	if !strings.Contains(konten, "BEGIN ROUTE-X OPENCODE") {
		t.Errorf("blok marker tool tidak ditambahkan:\n%s", konten)
	}
}
