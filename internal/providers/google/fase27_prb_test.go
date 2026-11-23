package google

// fase27_prb_test.go — pengunci Fase 27 PR-B (skema Gemini di
// translate.go):
//
//	B-584 gabung exclusiveMinimum/exclusiveMaximum numerik
//	      dengan batas eksplisit numerik menjadi batas
//	      efektif — arti konjungsi dipertahankan eksak.
//	      B-1265 (16 Nov 2026) MENGGANTI bentuk terbitnya:
//	      probe live membuktikan validator Code Assist menolak
//	      kunci exclusive* dalam bentuk boolean B-584 maupun
//	      numerik, jadi yang diterbitkan kini SATU batas
//	      inklusif hasil konversi (eksak untuk integer,
//	      aproksimasi satu titik untuk number — lihat
//	      batasEfektifB1265). Penggabungan terketat B-584
//	      dipertahankan; test B-584 di bawah mengunci kontrak
//	      baru itu.
//	B-585 segmen indeks larik di cariPointerLokal (RFC 6901).
//	B-586 dekode persen tiap segmen pointer SESUDAH
//	      pemisahan atas "/" (url.PathUnescape).
//
// Semua test memanggil sanitizeSchema — pintu masuk nyata
// normalisasi skema tool untuk provider Google — sehingga
// jalur yang dinamai tiap butir (normalizeSchema /
// resolusiRef / cariPointerLokal) sungguh dijalankan.

import (
	"reflect"
	"testing"
)

// nodeSkema menjalankan sanitizeSchema atas satu node skema dan
// mengembalikannya sebagai peta.
func nodeSkema(t *testing.T, raw string) map[string]any {
	t.Helper()
	doc := dekodeSkema(t, raw)
	peta, ok := doc.(map[string]any)
	if !ok {
		t.Fatalf("hasil sanitizeSchema bukan peta: %v (%s)", doc, raw)
	}
	return peta
}

// TestB584BatasEfektifExclusive mengunci tabel batas efektif:
// batas yang diterbitkan adalah batas inklusif TERKETAT dari
// konjungsi kedua kunci SESUDAH konversi B-1265, dan kunci
// exclusive* TIDAK PERNAH muncul di keluaran (validator menolaknya
// dalam segala bentuk — itulah akar B-1265). Baris number memakai
// aproksimasi satu titik batas (nilai eksklusif menjadi inklusif
// pada nilai yang sama); baris integer EKSAK (geser satu).
//
// Diulang 200 lari: hasil tidak boleh bergantung pada urutan
// iterasi peta Go (kelas cacat B-542 — dua kunci menulis
// keluaran yang sama).
func TestB584BatasEfektifExclusive(t *testing.T) {
	kasus := []struct {
		nama      string
		skema     string
		batas     string // "minimum" atau "maximum"
		eksklusif string // "exclusiveMinimum" atau "exclusiveMaximum"
		mauBatas  float64
	}{
		// Number, sisi minimum: eksklusif lebih besar → nilainya
		// berlaku sebagai inklusif (aproksimasi terdokumentasi).
		{"min 5 + exclMin 10 (number) → >=10", `{"type":"number","minimum":5,"exclusiveMinimum":10}`, "minimum", "exclusiveMinimum", 10},
		// Number, sisi minimum: eksplisit lebih besar → ia berlaku.
		{"min 15 + exclMin 10 (number) → >=15", `{"type":"number","minimum":15,"exclusiveMinimum":10}`, "minimum", "exclusiveMinimum", 15},
		// Number, sisi maximum: eksklusif lebih kecil → nilainya berlaku.
		{"max 100 + exclMax 50 (number) → <=50", `{"type":"number","maximum":100,"exclusiveMaximum":50}`, "maximum", "exclusiveMaximum", 50},
		// Number, sisi maximum: eksplisit lebih kecil → ia berlaku.
		{"max 40 + exclMax 50 (number) → <=40", `{"type":"number","maximum":40,"exclusiveMaximum":50}`, "maximum", "exclusiveMaximum", 40},
		// Number tanpa batas eksplisit.
		{"exclMin 10 saja (number) → >=10", `{"type":"number","exclusiveMinimum":10}`, "minimum", "exclusiveMinimum", 10},
		{"exclMax 50 saja (number) → <=50", `{"type":"number","exclusiveMaximum":50}`, "maximum", "exclusiveMaximum", 50},
		// Integer EKSAK: eksklusif bergeser satu.
		{"exclMin 0 saja (integer) → >=1", `{"type":"integer","exclusiveMinimum":0}`, "minimum", "exclusiveMinimum", 1},
		{"exclMax 10 saja (integer) → <=9", `{"type":"integer","exclusiveMaximum":10}`, "maximum", "exclusiveMaximum", 9},
		{"min 5 + exclMin 10 (integer) → >=11", `{"type":"integer","minimum":5,"exclusiveMinimum":10}`, "minimum", "exclusiveMinimum", 11},
		{"min 15 + exclMin 10 (integer) → >=15", `{"type":"integer","minimum":15,"exclusiveMinimum":10}`, "minimum", "exclusiveMinimum", 15},
		{"max 100 + exclMax 50 (integer) → <=49", `{"type":"integer","maximum":100,"exclusiveMaximum":50}`, "maximum", "exclusiveMaximum", 49},
		{"max 40 + exclMax 50 (integer) → <=40", `{"type":"integer","maximum":40,"exclusiveMaximum":50}`, "maximum", "exclusiveMaximum", 40},
		// Integer dengan eksklusif pecahan: floor/ceil yang benar.
		{"exclMin 0.5 (integer) → >=1", `{"type":"integer","exclusiveMinimum":0.5}`, "minimum", "exclusiveMinimum", 1},
		{"exclMax 10.2 (integer) → <=10", `{"type":"integer","exclusiveMaximum":10.2}`, "maximum", "exclusiveMaximum", 10},
	}
	for _, tc := range kasus {
		for i := 0; i < 200; i++ {
			out := nodeSkema(t, tc.skema)
			if got := out[tc.batas]; got != tc.mauBatas {
				t.Fatalf("%s (lari %d): %s = %v, mau %v (keluaran %v)", tc.nama, i, tc.batas, got, tc.mauBatas, out)
			}
			if got, ada := out[tc.eksklusif]; ada {
				t.Fatalf("%s (lari %d): %s = %v, mau TIDAK PERNAH diterbitkan (keluaran %v)", tc.nama, i, tc.eksklusif, got, out)
			}
		}
	}
}

// TestB584BentukBooleanWarisanDikonversi mengunci perlakuan
// bentuk boolean warisan exclusive* (subset OpenAPI) pada kontrak
// B-1265: boolean true menandai batas saudara sebagai eksklusif
// dan ikut DIKONVERSI (integer eksak: 5 → 6; number aproksimasi:
// tetap 5 sebagai inklusif); boolean false menegaskan inklusif.
// Kuncinya sendiri tidak pernah diterbitkan — perilaku lama
// "diteruskan apa adanya" gugur bersama asumsi B-584 oleh bukti
// wire B-1265 (validator menolak kunci itu juga dalam bentuk
// boolean).
func TestB584BentukBooleanWarisanDikonversi(t *testing.T) {
	for _, tc := range []struct {
		skema string
		mau   map[string]any
	}{
		{
			`{"type":"number","minimum":5,"exclusiveMinimum":true}`,
			map[string]any{"type": "number", "minimum": float64(5)},
		},
		{
			`{"type":"integer","minimum":5,"exclusiveMinimum":true}`,
			map[string]any{"type": "integer", "minimum": float64(6)},
		},
		{
			`{"type":"number","maximum":50,"exclusiveMaximum":false}`,
			map[string]any{"type": "number", "maximum": float64(50)},
		},
		{
			`{"type":"integer","maximum":50,"exclusiveMaximum":true}`,
			map[string]any{"type": "integer", "maximum": float64(49)},
		},
	} {
		out := nodeSkema(t, tc.skema)
		if !reflect.DeepEqual(out, tc.mau) {
			t.Errorf("bentuk boolean %s:\ndapat %v\nmau   %v", tc.skema, out, tc.mau)
		}
	}
}

// TestB584BatasSamaMembunuhMutan mengunci baris batas-sama pada
// kontrak B-1265 — penerus baris PB14-7/B-584: konjungsi
// minimum:10 (>=10) dengan exclusiveMinimum:10 (>10) adalah >10.
// Pada node INTEGER artinya tetap eksak sebagai >=11 — mutan
// yang membuang ketegasan eksklusif saat nilai sama (membaca
// harfiah "exclusiveMinimum <= minimum → buang") menghasilkan
// 10 dan GAGAL di sini. Pada node number, >10 tidak punya padanan
// inklusif eksak: terbit >=10 sebagai aproksimasi satu titik
// terdokumentasi. Kedua baris juga membunuh mutan yang masih
// menerbitkan kunci exclusive* (DeepEqual atas SELURUH node).
func TestB584BatasSamaMembunuhMutan(t *testing.T) {
	for _, tc := range []struct {
		skema string
		mau   map[string]any
	}{
		{
			`{"type":"integer","minimum":10,"exclusiveMinimum":10}`,
			map[string]any{"type": "integer", "minimum": float64(11)},
		},
		{
			`{"type":"integer","maximum":50,"exclusiveMaximum":50}`,
			map[string]any{"type": "integer", "maximum": float64(49)},
		},
		{
			`{"type":"number","minimum":10,"exclusiveMinimum":10}`,
			map[string]any{"type": "number", "minimum": float64(10)},
		},
		{
			`{"type":"number","maximum":50,"exclusiveMaximum":50}`,
			map[string]any{"type": "number", "maximum": float64(50)},
		},
	} {
		out := nodeSkema(t, tc.skema)
		if !reflect.DeepEqual(out, tc.mau) {
			t.Errorf("batas sama %s:\ndapat %v\nmau   %v", tc.skema, out, tc.mau)
		}
	}
}

// TestB585RefIndeksLarik mengunci keempat baris tabel B-585 +
// kontrol peta, lewat sanitizeSchema (jalur $ref sungguhan):
// #/allOf/0, #/prefixItems/1, dan #/properties/wadah/allOf/1
// menyelesaikan elemen lariknya; penolakan RFC 6901 ("-",
// indeks di luar rentang, angka ber-nol-di-depan, segmen
// bukan-angka) menjadi skema terbuka {} seperti referensi
// menggantung; kontrol peta #/$defs/… tetap menyelesaikan
// targetnya.
func TestB585RefIndeksLarik(t *testing.T) {
	skema := `{
		"$defs": {"pilihan": {"type": "string", "enum": ["a", "b"]}},
		"type": "object",
		"properties": {
			"nol": {"$ref": "#/allOf/0"},
			"satu": {"$ref": "#/prefixItems/1"},
			"bersarang": {"$ref": "#/properties/wadah/allOf/1"},
			"dalam": {"$ref": "#/allOf/0/properties/dalam"},
			"nolDiDepan": {"$ref": "#/allOf/01"},
			"setrip": {"$ref": "#/allOf/-"},
			"diLuar": {"$ref": "#/allOf/2"},
			"bukanAngka": {"$ref": "#/allOf/0x"},
			"kontrolPeta": {"$ref": "#/$defs/pilihan"},
			"wadah": {"allOf": [{"type": "integer"}, {"type": "number"}]}
		},
		"allOf": [
			{"type": "object", "properties": {"dalam": {"type": "string"}}},
			{"type": "boolean"}
		],
		"prefixItems": [{"type": "string"}, {"type": "number"}]
	}`
	props := nodeSkema(t, skema)["properties"].(map[string]any)
	ambil := func(nama string) map[string]any {
		t.Helper()
		peta, ok := props[nama].(map[string]any)
		if !ok {
			t.Fatalf("properties.%s hilang/bukan peta: %v", nama, props)
		}
		return peta
	}
	mau := map[string]map[string]any{
		"nol":         {"type": "object", "properties": map[string]any{"dalam": map[string]any{"type": "string"}}},
		"satu":        {"type": "number"},
		"bersarang":   {"type": "number"},
		"dalam":       {"type": "string"},
		"kontrolPeta": {"type": "string", "enum": []any{"a", "b"}},
	}
	for nama, mauPeta := range mau {
		if got := ambil(nama); !reflect.DeepEqual(got, mauPeta) {
			t.Errorf("properties.%s:\ndapat %v\nmau   %v", nama, got, mauPeta)
		}
	}
	for _, nama := range []string{"nolDiDepan", "setrip", "diLuar", "bukanAngka"} {
		if got := ambil(nama); len(got) != 0 {
			t.Errorf("properties.%s = %v, mau {} (segmen indeks tak sah harus gagal seperti ref menggantung)", nama, got)
		}
	}
}

// TestB585CariPointerLokalLangsung mengunci cariPointerLokal
// pada tingkat segmen: indeks sah (termasuk "0"), dan
// penolakan "-"/di-luar-rentang/nol-di-depan/"+" —
// masing-masing satu baris, tanpa melalui $ref.
func TestB585CariPointerLokalLangsung(t *testing.T) {
	root := map[string]any{
		"allOf": []any{
			map[string]any{"type": "integer"},
			map[string]any{"type": "boolean"},
		},
		"nama": "x",
	}
	kasus := []struct {
		ref   string
		mauOk bool
		mau   any
	}{
		{"#/allOf/0", true, map[string]any{"type": "integer"}},
		{"#/allOf/1", true, map[string]any{"type": "boolean"}},
		{"#/allOf/01", false, nil},
		{"#/allOf/00", false, nil},
		{"#/allOf/-", false, nil},
		{"#/allOf/2", false, nil},
		{"#/allOf/+1", false, nil},
		{"#/allOf/1x", false, nil},
		{"#/nama", true, "x"},
	}
	for _, tc := range kasus {
		got, ok := cariPointerLokal(root, tc.ref)
		if ok != tc.mauOk {
			t.Errorf("cariPointerLokal(%q): ok = %v, mau %v (nilai %v)", tc.ref, ok, tc.mauOk, got)
			continue
		}
		if tc.mauOk && !reflect.DeepEqual(got, tc.mau) {
			t.Errorf("cariPointerLokal(%q) = %v, mau %v", tc.ref, got, tc.mau)
		}
	}
}

// TestB586SegmenPointerBerkodePersen mengunci ketiga baris
// tabel B-586 lewat sanitizeSchema (jalur $ref sungguhan):
// "#/properties/a%20b" menyelesaikan kunci "a b" (bentuk baku
// RFC 6901 §6); kontrol spasi-mentah dan kontrol biasa tetap
// menyelesaikan targetnya. Tambahan yang diamanatkan
// keputusan: "%2F" di dalam segmen TIDAK membelah segmen
// (dekode sesudah pemisahan atas "/"), dan "%25" menjadi
// persen literal.
func TestB586SegmenPointerBerkodePersen(t *testing.T) {
	skema := `{
		"type": "object",
		"properties": {
			"spasi": {"$ref": "#/properties/a%20b"},
			"garisMiring": {"$ref": "#/properties/a%2Fb"},
			"persen": {"$ref": "#/properties/a%25b"},
			"mentah": {"$ref": "#/properties/a b"},
			"biasa": {"$ref": "#/properties/ab"},
			"escapeBuruk": {"$ref": "#/properties/a%2"},
			"tilde": {"$ref": "#/properties/a~1b"},
			"a b": {"type": "string"},
			"a/b": {"type": "integer"},
			"a%b": {"type": "boolean"},
			"ab": {"type": "number"}
		}
	}`
	props := nodeSkema(t, skema)["properties"].(map[string]any)
	ambil := func(nama string) map[string]any {
		t.Helper()
		peta, ok := props[nama].(map[string]any)
		if !ok {
			t.Fatalf("properties.%s hilang/bukan peta: %v", nama, props)
		}
		return peta
	}
	mau := map[string]map[string]any{
		"spasi":       {"type": "string"},
		"garisMiring": {"type": "integer"},
		"persen":      {"type": "boolean"},
		"mentah":      {"type": "string"},
		"biasa":       {"type": "number"},
		"tilde":       {"type": "integer"},
	}
	for nama, mauPeta := range mau {
		if got := ambil(nama); !reflect.DeepEqual(got, mauPeta) {
			t.Errorf("properties.%s:\ndapat %v\nmau   %v", nama, got, mauPeta)
		}
	}
	if got := ambil("escapeBuruk"); len(got) != 0 {
		t.Errorf("properties.escapeBuruk = %v, mau {} (escape persen tak sah gagal seperti ref menggantung)", got)
	}
}

// TestB586CariPointerLokalLangsung mengunci dekode persen pada
// tingkat segmen: "%20" → spasi, "%2F" → "/" tanpa membelah
// segmen, "%25" → "%", dan pelepasan "~0"/"~1" tetap berlaku
// sesudah dekode persen.
func TestB586CariPointerLokalLangsung(t *testing.T) {
	root := map[string]any{
		"properties": map[string]any{
			"a b": map[string]any{"type": "string"},
			"a/b": map[string]any{"type": "integer"},
			"a%b": map[string]any{"type": "boolean"},
			"ab":  map[string]any{"type": "number"},
		},
	}
	kasus := []struct {
		ref   string
		mauOk bool
		mau   any
	}{
		{"#/properties/a%20b", true, map[string]any{"type": "string"}},
		{"#/properties/a%2Fb", true, map[string]any{"type": "integer"}},
		{"#/properties/a%25b", true, map[string]any{"type": "boolean"}},
		{"#/properties/a b", true, map[string]any{"type": "string"}},
		{"#/properties/ab", true, map[string]any{"type": "number"}},
		{"#/properties/a~1b", true, map[string]any{"type": "integer"}},
		{"#/properties/a%2", false, nil},
		{"#/properties/a%ZZb", false, nil},
	}
	for _, tc := range kasus {
		got, ok := cariPointerLokal(root, tc.ref)
		if ok != tc.mauOk {
			t.Errorf("cariPointerLokal(%q): ok = %v, mau %v (nilai %v)", tc.ref, ok, tc.mauOk, got)
			continue
		}
		if tc.mauOk && !reflect.DeepEqual(got, tc.mau) {
			t.Errorf("cariPointerLokal(%q) = %v, mau %v", tc.ref, got, tc.mau)
		}
	}
}

// TestB585B586RefIndeksBerkodePersen mengunci gabungan kedua
// perbaikan pada satu pointer: indeks larik yang segmen
// sebelumnya berkode-persen, dan kunci peta berkode-persen
// yang dicapai lewat indeks larik.
func TestB585B586RefIndeksBerkodePersen(t *testing.T) {
	skema := `{
		"type": "object",
		"properties": {
			"campur": {"$ref": "#/allOf/0/properties/a%20b"},
			"indeksPersen": {"$ref": "#/prefixItems/1"}
		},
		"allOf": [{"type": "object", "properties": {"a b": {"type": "string"}}}],
		"prefixItems": [{"type": "string"}, {"type": "number"}]
	}`
	props := nodeSkema(t, skema)["properties"].(map[string]any)
	if got := props["campur"].(map[string]any); !reflect.DeepEqual(got, map[string]any{"type": "string"}) {
		t.Errorf("properties.campur = %v, mau {type:string}", got)
	}
	if got := props["indeksPersen"].(map[string]any); !reflect.DeepEqual(got, map[string]any{"type": "number"}) {
		t.Errorf("properties.indeksPersen = %v, mau {type:number}", got)
	}
}
