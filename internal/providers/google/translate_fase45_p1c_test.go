package google

// translate_fase45_p1c_test.go — pengunci Fase 45 P1-c: paket
// pengetatan skema Google SESUDAH deref $ref di jalur
// normalizeSchema (ketatkanSkema di translate.go).
//
// Empat fase pola referensi (gemini.js 9router), ditulis ulang
// konservatif: (1) ensureObjectType — properties/required tanpa
// type menjadi type:"object"; (2) ensureArrayItems — array tanpa
// items diberi items {"type":"string"}; (3) enforceTypeConstraints
// — versi kita mengoreksi "type" mengikuti bukti struktural, BUKAN
// menghapus properties/items seperti referensi; (4)
// cleanupRequired — entri required yang tidak ada di properties
// node yang sama dibuang.
//
// Terkunci juga di sini: jaminan nol-perubahan untuk skema yang
// sudah ketat, enum lolos PERSIS apa adanya dalam bentuk apa pun
// (B-625 adalah keputusan terpisah yang masih terbuka — fase ini
// dilarang menyentuhnya), dan daftar Tolak studi:
// convertEnumValuesToStrings serta addPlaceholders TIDAK diadopsi
// (skema objek kosong/tanpa properties TIDAK diberi properti
// karangan "reason").
//
// Semua test memanggil sanitizeSchema — pintu masuk nyata
// normalisasi skema tool untuk provider Google.

import (
	"encoding/json"
	"reflect"
	"testing"
)

// TestFase45P1cObjekTanpaTipe mengunci fase (1): node dengan
// properties/required tetapi tanpa type ditegaskan type:"object",
// termasuk bentuk longgar yang bersarang di properties anak dan
// "type" string kosong.
func TestFase45P1cObjekTanpaTipe(t *testing.T) {
	t.Run("properties saja", func(t *testing.T) {
		doc := dekodeSkema(t, `{"properties":{"a":{"type":"string"}}}`)
		mau := map[string]any{
			"type":       "object",
			"properties": map[string]any{"a": map[string]any{"type": "string"}},
		}
		if !reflect.DeepEqual(doc, mau) {
			t.Errorf("dapat %v\nmau   %v", doc, mau)
		}
	})

	t.Run("properties dan required", func(t *testing.T) {
		doc := dekodeSkema(t, `{"properties":{"a":{"type":"string"}},"required":["a"]}`)
		peta := doc.(map[string]any)
		if got := peta["type"]; got != "object" {
			t.Errorf("type = %v, mau object", got)
		}
		if got := peta["required"]; !reflect.DeepEqual(got, []any{"a"}) {
			t.Errorf("required = %v, mau [a] utuh", got)
		}
	})

	t.Run("type string kosong dianggap tanpa type", func(t *testing.T) {
		doc := dekodeSkema(t, `{"type":"","properties":{"a":{"type":"string"}}}`)
		if got := doc.(map[string]any)["type"]; got != "object" {
			t.Errorf("type = %v, mau object", got)
		}
	})

	t.Run("bersarang di anak properties ikut ditegaskan", func(t *testing.T) {
		doc := dekodeSkema(t, `{"type":"object","properties":{"anak":{"properties":{"b":{"type":"integer"}},"required":["b"]}}}`)
		anak := doc.(map[string]any)["properties"].(map[string]any)["anak"].(map[string]any)
		if got := anak["type"]; got != "object" {
			t.Errorf("type anak = %v, mau object", got)
		}
	})
}

// TestFase45P1cArrayTanpaItems mengunci fase (2): array tanpa
// items diberi penampung {"type":"string"} persis pola referensi;
// items yang ada tetapi tanpa type disimpulkan tipenya dari isi
// items itu sendiri; node yang terbukti array dari items-nya
// (tanpa type) ditegaskan dulu oleh fase (3) lalu dilengkapi.
func TestFase45P1cArrayTanpaItems(t *testing.T) {
	kasus := []struct {
		nama  string
		masuk string
		mau   map[string]any
	}{
		{
			nama:  "type array saja",
			masuk: `{"type":"array"}`,
			mau:   map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
		},
		{
			nama:  "items peta kosong diganti penampung",
			masuk: `{"type":"array","items":{}}`,
			mau:   map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
		},
		{
			nama:  "items tanpa type dan tanpa bukti menjadi string",
			masuk: `{"type":"array","items":{"description":"bebas"}}`,
			mau:   map[string]any{"type": "array", "items": map[string]any{"description": "bebas", "type": "string"}},
		},
		{
			nama:  "items ber-properties disimpulkan object",
			masuk: `{"type":"array","items":{"properties":{"a":{"type":"string"}}}}`,
			mau: map[string]any{"type": "array", "items": map[string]any{
				"type":       "object",
				"properties": map[string]any{"a": map[string]any{"type": "string"}},
			}},
		},
		{
			nama:  "items ber-items disimpulkan array",
			masuk: `{"type":"array","items":{"items":{"type":"integer"}}}`,
			mau:   map[string]any{"type": "array", "items": map[string]any{"type": "array", "items": map[string]any{"type": "integer"}}},
		},
		{
			nama:  "tanpa type tetapi terbukti array dari items",
			masuk: `{"items":{"type":"string"}}`,
			mau:   map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
		},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			if got := dekodeSkema(t, tc.masuk); !reflect.DeepEqual(got, tc.mau) {
				t.Errorf("dapat %v\nmau   %v", got, tc.mau)
			}
		})
	}

	t.Run("prefixItems lestari B-609 tidak diberi items karangan", func(t *testing.T) {
		// Menambahkan items {"type":"string"} di samping
		// prefixItems akan membatasi elemen sisa tuple yang
		// tidak pernah dibatasi klien — di luar pola fase ini.
		doc := dekodeSkema(t, `{"type":"array","prefixItems":[{"type":"string"}]}`)
		mau := map[string]any{"type": "array", "prefixItems": []any{map[string]any{"type": "string"}}}
		if !reflect.DeepEqual(doc, mau) {
			t.Errorf("dapat %v\nmau   %v", doc, mau)
		}
	})

	t.Run("items boolean lestari tidak diganti penampung", func(t *testing.T) {
		doc := dekodeSkema(t, `{"type":"array","items":false}`)
		mau := map[string]any{"type": "array", "items": false}
		if !reflect.DeepEqual(doc, mau) {
			t.Errorf("dapat %v\nmau   %v", doc, mau)
		}
	})
}

// TestFase45P1cBatasanTipe mengunci fase (3) versi konservatif:
// type yang bertentangan dengan bukti struktural tunggal
// DIKOREKSI ke arah bukti itu dan kunci strukturalnya TIDAK
// dihapus (penyimpangan sengaja dari referensi yang menghapus);
// node dua-arah yang ambigu dan node tanpa bukti struktural
// dibiarkan apa adanya.
func TestFase45P1cBatasanTipe(t *testing.T) {
	t.Run("type string dengan properties menjadi object, properties lestari", func(t *testing.T) {
		doc := dekodeSkema(t, `{"type":"string","properties":{"a":{"type":"string"}},"required":["a"]}`)
		mau := map[string]any{
			"type":       "object",
			"properties": map[string]any{"a": map[string]any{"type": "string"}},
			"required":   []any{"a"},
		}
		if !reflect.DeepEqual(doc, mau) {
			t.Errorf("dapat %v\nmau   %v (properties/required tidak boleh dihapus)", doc, mau)
		}
	})

	t.Run("type object dengan items menjadi array, items lestari", func(t *testing.T) {
		doc := dekodeSkema(t, `{"type":"object","items":{"type":"integer"}}`)
		mau := map[string]any{"type": "array", "items": map[string]any{"type": "integer"}}
		if !reflect.DeepEqual(doc, mau) {
			t.Errorf("dapat %v\nmau   %v (items tidak boleh dihapus)", doc, mau)
		}
	})

	t.Run("type integer dengan items menjadi array lalu dilengkapi bila perlu", func(t *testing.T) {
		doc := dekodeSkema(t, `{"type":"integer","items":{"type":"string"}}`)
		if got := doc.(map[string]any)["type"]; got != "array" {
			t.Errorf("type = %v, mau array", got)
		}
	})

	t.Run("ambigu dua arah dibiarkan apa adanya", func(t *testing.T) {
		mentah := `{"type":"string","properties":{"a":{"type":"string"}},"items":{"type":"integer"}}`
		var mau any
		if err := json.Unmarshal([]byte(mentah), &mau); err != nil {
			t.Fatal(err)
		}
		if got := dekodeSkema(t, mentah); !reflect.DeepEqual(got, mau) {
			t.Errorf("node ambigu berubah:\ndapat %v\nmau   %v", got, mau)
		}
	})

	t.Run("constraint skalar bukan bukti tipe dan tidak ditebak", func(t *testing.T) {
		mentah := `{"type":"string","minLength":2,"minimum":1}`
		var mau any
		if err := json.Unmarshal([]byte(mentah), &mau); err != nil {
			t.Fatal(err)
		}
		if got := dekodeSkema(t, mentah); !reflect.DeepEqual(got, mau) {
			t.Errorf("node tanpa bukti struktural berubah:\ndapat %v\nmau   %v", got, mau)
		}
	})
}

// TestFase45P1cRequiredYatim mengunci fase (4): entri required
// yang tidak ada di properties node yang sama dibuang (urutan
// selamat dipertahankan); semua yatim menghapus kunci required;
// tanpa properties daftar required dibiarkan persis pola
// referensi (entri bisa menunjuk properti tak terdeklarasi).
func TestFase45P1cRequiredYatim(t *testing.T) {
	t.Run("sebagian yatim", func(t *testing.T) {
		doc := dekodeSkema(t, `{"type":"object","properties":{"a":{"type":"string"},"b":{"type":"string"}},"required":["a","hantu","b"]}`)
		if got := doc.(map[string]any)["required"]; !reflect.DeepEqual(got, []any{"a", "b"}) {
			t.Errorf("required = %v, mau [a b] (urutan selamat dipertahankan)", got)
		}
	})

	t.Run("semua yatim menghapus kunci required", func(t *testing.T) {
		doc := dekodeSkema(t, `{"type":"object","properties":{"a":{"type":"string"}},"required":["hantu"]}`)
		if _, ada := doc.(map[string]any)["required"]; ada {
			t.Errorf("required masih ada: %v", doc)
		}
	})

	t.Run("yatim bersarang di anak properties ikut dibersihkan", func(t *testing.T) {
		doc := dekodeSkema(t, `{"type":"object","properties":{"anak":{"type":"object","properties":{"x":{"type":"string"}},"required":["x","yatim"]}}}`)
		anak := doc.(map[string]any)["properties"].(map[string]any)["anak"].(map[string]any)
		if got := anak["required"]; !reflect.DeepEqual(got, []any{"x"}) {
			t.Errorf("required anak = %v, mau [x]", got)
		}
	})

	t.Run("tanpa properties required dibiarkan", func(t *testing.T) {
		doc := dekodeSkema(t, `{"type":"object","required":["a"]}`)
		if got := doc.(map[string]any)["required"]; !reflect.DeepEqual(got, []any{"a"}) {
			t.Errorf("required = %v, mau [a] utuh (tanpa properties tidak ada pembanding)", got)
		}
	})
}

// TestFase45P1cHasilDerefLonggar mengunci titik sisipnya:
// pengetatan berjalan SESUDAH deref, jadi target $ref lokal yang
// longgar tiba di posisi pemakaiannya sudah ketat.
func TestFase45P1cHasilDerefLonggar(t *testing.T) {
	doc := dekodeSkema(t, `{
		"$defs": {
			"obj": {"properties": {"a": {"type": "string"}}, "required": ["a", "hantu"]},
			"arr": {"type": "array"}
		},
		"type": "object",
		"properties": {
			"satu": {"$ref": "#/$defs/obj"},
			"dua": {"$ref": "#/$defs/arr"}
		}
	}`)
	if skemaMemuatKunci(doc, "$ref") {
		t.Fatalf("keluaran masih memuat $ref: %v", doc)
	}
	props := doc.(map[string]any)["properties"].(map[string]any)

	mauSatu := map[string]any{
		"type":       "object",
		"properties": map[string]any{"a": map[string]any{"type": "string"}},
		"required":   []any{"a"},
	}
	if got := props["satu"]; !reflect.DeepEqual(got, mauSatu) {
		t.Errorf("hasil deref obj:\ndapat %v\nmau   %v", got, mauSatu)
	}
	mauDua := map[string]any{"type": "array", "items": map[string]any{"type": "string"}}
	if got := props["dua"]; !reflect.DeepEqual(got, mauDua) {
		t.Errorf("hasil deref arr:\ndapat %v\nmau   %v", got, mauDua)
	}
}

// TestFase45P1cSkemaKetatTidakBerubah adalah jaminan
// nol-perubahan fase ini: skema yang sudah benar keluar identik
// (DeepEqual atas nilai terurai, plus satu pembanding byte-persis
// untuk masukan yang sudah kanonik urutan kuncinya). Kasus
// {"type":"object"} telanjang dan {} sekaligus mengunci daftar
// Tolak: addPlaceholders referensi TIDAK diadopsi, jadi tidak
// ada properti karangan yang ditambahkan.
func TestFase45P1cSkemaKetatTidakBerubah(t *testing.T) {
	kasus := []string{
		`{"type":"object","description":"skema biasa","properties":{"nama":{"type":"string","default":"x","enum":["a","b"]},"umur":{"type":"integer","minimum":0,"maximum":150}},"required":["nama"]}`,
		`{"type":"array","items":{"type":"object","properties":{"id":{"type":"integer"}},"required":["id"]}}`,
		`{"anyOf":[{"type":"number","minimum":5},{"type":"string"}]}`,
		`{"type":"object"}`,
		`{"type":"object","properties":{}}`,
		`{}`,
		`{"type":"string","enum":["a","b"],"minLength":1}`,
	}
	for _, mentah := range kasus {
		var mau any
		if err := json.Unmarshal([]byte(mentah), &mau); err != nil {
			t.Fatal(err)
		}
		if got := dekodeSkema(t, mentah); !reflect.DeepEqual(got, mau) {
			t.Errorf("skema ketat berubah:\nmasuk %s\ndapat %v\nmau   %v", mentah, got, mau)
		}
	}

	mentah := `{"description":"x","properties":{"a":{"type":"string"}},"required":["a"],"type":"object"}`
	if got := string(sanitizeSchema(json.RawMessage(mentah))); got != mentah {
		t.Errorf("keluaran byte berubah:\ndapat %s\nmau   %s", got, mentah)
	}
}

// TestFase45P1cEnumKebijakanB625 — dulu TestFase45P1cEnumTidakDisentuh:
// fase ini dulu melarang enum disentuh dalam bentuk apa pun dan
// menyerahkan enum campuran bukan-string ke "keputusan terpisah
// B-625". Keputusan itu kini JATUH (16 Nov 2026, bukti wire):
// kebijakan B-625 di normalisasiNode membuang elemen enum
// non-string/non-null sebelum terbit. Yang tetap dikunci di sini:
// (1) lintasan PENGETATAN sendiri tetap tidak menyentuh enum —
// penyaringan hidup di normalisasiNode, bukan di sini; (2) elemen
// objek yang dibuang TIDAK dinormalisasi lebih dulu (tidak
// memperoleh type karangan dari lintasan mana pun); (3) node di
// sekitar dan node pemilik enum tetap diketatkan seperti biasa.
func TestFase45P1cEnumKebijakanB625(t *testing.T) {
	doc := dekodeSkema(t, `{
		"properties": {
			"mode": {"type": "string", "enum": ["a", 1, true, null, {"properties": {"mentah": {"type": "string"}}}]},
			"daftar": {"type": "array"},
			"aneh": {"properties": {"y": {"type": "string"}}, "enum": ["bebas", {"properties": {"z": {"type": "string"}}}]}
		},
		"required": ["mode"]
	}`)
	root := doc.(map[string]any)
	// Kontrol: bagian lain skema memang diketatkan.
	if got := root["type"]; got != "object" {
		t.Fatalf("type akar = %v, mau object (kontrol pengetatan berjalan)", got)
	}
	props := root["properties"].(map[string]any)
	daftar := props["daftar"].(map[string]any)
	if got := daftar["items"]; !reflect.DeepEqual(got, map[string]any{"type": "string"}) {
		t.Fatalf("items daftar = %v, mau penampung string (kontrol pengetatan berjalan)", got)
	}
	aneh := props["aneh"].(map[string]any)
	if got := aneh["type"]; got != "object" {
		t.Fatalf("type aneh = %v, mau object (kontrol pengetatan pada pemilik enum)", got)
	}

	var mauEnumMode, mauEnumAneh any
	if err := json.Unmarshal([]byte(`["a", null]`), &mauEnumMode); err != nil {
		t.Fatal(err)
	}
	if got := props["mode"].(map[string]any)["enum"]; !reflect.DeepEqual(got, mauEnumMode) {
		t.Errorf("enum mode berubah:\ndapat %v\nmau   %v (kebijakan B-625: hanya string dan null yang terbit)", got, mauEnumMode)
	}
	if err := json.Unmarshal([]byte(`["bebas"]`), &mauEnumAneh); err != nil {
		t.Fatal(err)
	}
	if got := aneh["enum"]; !reflect.DeepEqual(got, mauEnumAneh) {
		t.Errorf("enum aneh berubah:\ndapat %v\nmau   %v (elemen objek dibuang B-625 tanpa dinormalisasi)", got, mauEnumAneh)
	}
}

// TestFase45P1cDataBukanNodeSkema mengunci kesadaran posisi
// lintasan ini: nilai DATA yang berbentuk skema longgar tidak
// diketatkan — objek "default" diteruskan utuh (keluarga B-504),
// dan entri skema di wadah campuran warisan "dependencies"
// dibiarkan persis keluaran normalisasinya (B-524).
func TestFase45P1cDataBukanNodeSkema(t *testing.T) {
	doc := dekodeSkema(t, `{
		"type": "object",
		"properties": {
			"a": {"type": "string", "default": {"properties": {"x": {}}}}
		},
		"dependencies": {
			"pemicu": {"properties": {"a": {"type": "string"}}, "required": ["a"]}
		}
	}`)
	a := doc.(map[string]any)["properties"].(map[string]any)["a"].(map[string]any)
	mauDefault := map[string]any{"properties": map[string]any{"x": map[string]any{}}}
	if got := a["default"]; !reflect.DeepEqual(got, mauDefault) {
		t.Errorf("default = %v, mau utuh %v (data, bukan skema)", got, mauDefault)
	}
	dep := doc.(map[string]any)["dependencies"].(map[string]any)
	mauPemicu := map[string]any{
		"properties": map[string]any{"a": map[string]any{"type": "string"}},
		"required":   []any{"a"},
	}
	if got := dep["pemicu"]; !reflect.DeepEqual(got, mauPemicu) {
		t.Errorf("dependencies.pemicu = %v, mau %v (wadah campuran B-524 tidak dimasuki lintasan)", got, mauPemicu)
	}
}

// TestFase45P1cIdempoten mengunci bahwa lintasan pengetatan
// stabil: menjalankan sanitizeSchema atas keluarannya sendiri
// tidak mengubah apa pun lagi.
func TestFase45P1cIdempoten(t *testing.T) {
	mentah := json.RawMessage(`{"properties":{"a":{"type":"array"},"b":{"properties":{"c":{"type":"string"}},"required":["c","hantu"]}},"required":["a","b","hantu"]}`)
	pertama := sanitizeSchema(mentah)
	kedua := sanitizeSchema(pertama)
	if string(pertama) != string(kedua) {
		t.Errorf("pengetatan tidak idempoten:\npertama %s\nkedua   %s", pertama, kedua)
	}
}
