package google

// fase28_prb_test.go — pengunci Fase 28 PR-B (skema Gemini di
// translate.go):
//
//	B-605 union type yang hanya berisi "null" — DIKEMBALIKAN,
//	      bukan diperbaiki (enum:[null] terbukti bermasalah di
//	      wire: referensi resmi Gemini API menyatakan enum
//	      adalah `string array`; elemen bukan-string ditolak
//	      400 TYPE_STRING). Test mengunci perilaku sekarang
//	      sebagai batas terdokumentasi + preseden const:null.
//	B-606 irisan const∧enum: const ∈ enum → enum:[const];
//	      const ∉ enum → enum menang sebagai fallback
//	      terdokumentasi; redaksi B-427 yang terbalik diperbaiki.
//	B-607 nullable turunan union dicabut bila enum efektif
//	      (sesudah irisan B-606) tanpa null, atau const bukan
//	      null; penjaga B-542 (nullable eksplisit menang) tidak
//	      berubah.
//	B-608 resolusiRef: kunci MENTAH saudara digabung di atas
//	      kunci MENTAH target DAHULU, lalu normalisasi SEKALI
//	      (atomik per kunci masukan). Kasus s1–s10 + determinisme.
//	B-609 items-larik (tuple draft-7) → prefixItems; bila
//	      additionalItems menyertai, jadikan items (skema sisa
//	      2020-12).
//
// Semua test memanggil sanitizeSchema — pintu masuk nyata
// normalisasi skema tool untuk provider Google — sehingga
// jalur yang dinamai tiap butir (normalizeSchema /
// normalisasiNode / resolusiRef / tipeDariUnion /
// irisanConstEnumB606) sungguh dijalankan.

import (
	"reflect"
	"testing"
)

// TestB605UnionHanyaNullDikembalikan mengunci keputusan
// pengembalian B-605: {"type":["null"]} TIDAK diterbitkan
// sebagai enum:[null]. Bukti wire yang memaksa pengembalian:
// referensi resmi Gemini API (ai.google.dev/api/generate-content,
// sumber Schema) menyatakan "enum" adalah `string array` —
// "Possible values of the element of Type.STRING" — dan nilai
// enum bukan-string ditolak wire dengan 400 (laporan live
// Vertex: "Invalid value at '...enum[0]' (TYPE_STRING)" untuk
// enum boolean/integer). Elemen null bukan string, jadi
// enum:[null] akan menggagalkan SELURUH permintaan (keras)
// alih-alih melonggarkan satu node. Pelonggaran sekarang
// ({"nullable":true}) tetap berlaku sebagai batas
// terdokumentasi sampai induk memutuskan alternatifnya
// (kandidat yang belum terbukti: type NULL tunggal — wajib
// probe live dulu, bukan tebakan di sini).
func TestB605UnionHanyaNullDikembalikan(t *testing.T) {
	for _, tc := range []struct {
		skema string
		mau   map[string]any
	}{
		{
			`{"type":["null"]}`,
			map[string]any{"nullable": true},
		},
		{
			`{"type":["null","null"]}`,
			map[string]any{"nullable": true},
		},
		{
			`{"type":["null"],"nullable":false}`,
			map[string]any{"nullable": false},
		},
	} {
		out := nodeSkema(t, tc.skema)
		if !reflect.DeepEqual(out, tc.mau) {
			t.Errorf("%s:\ndapat %v\nmau   %v", tc.skema, out, tc.mau)
		}
		if _, ada := out["enum"]; ada {
			t.Errorf("%s: enum lolos (%v) — B-605 dikembalikan, enum:[null] dilarang sampai probe live membuktikan sebaliknya", tc.skema, out)
		}
		if _, ada := out["type"]; ada {
			t.Errorf("%s: type lolos (%v) — union hanya-null tidak boleh menulis type", tc.skema, out)
		}
	}
}

// TestB605ConstNullPresedenTercatat mengunci perilaku preseden
// B-427 yang SUDAH ADA (const:null → enum:[null]) apa adanya —
// tanpa memberkatinya di wire. Bukti wire yang sama dengan
// TestB605UnionHanyaNullDikembalikan (enum adalah `string
// array` di referensi resmi) ikut mencemari preseden ini:
// const:null yang diteruskan ke Gemini/Vertex membawa risiko
// 400 yang sama. Test ini merekam perilaku sekarang supaya
// perubahan apa pun pada preseden itu (mis. keputusan induk
// sesudah probe live) disengaja dan terlihat, bukan diam-diam.
// Dilaporkan sebagai temuan sampingan Fase 28.
func TestB605ConstNullPresedenTercatat(t *testing.T) {
	out := nodeSkema(t, `{"const":null}`)
	if !reflect.DeepEqual(out, map[string]any{"enum": []any{nil}}) {
		t.Errorf(`{"const":null} = %v, mau {"enum":[null]} (preseden B-427)`, out)
	}
	out = nodeSkema(t, `{"type":["null"],"const":null}`)
	if !reflect.DeepEqual(out, map[string]any{"enum": []any{nil}, "nullable": true}) {
		t.Errorf(`{"type":["null"],"const":null} = %v, mau {"enum":[null],"nullable":true}`, out)
	}
}

// TestB606ConstDiirisKeEnum mengunci B-606: irisan const∧enum
// ADALAH makna yang diminta klien (koreksi atas redaksi B-427
// yang terbalik). const ∈ enum → enum:[const]; const ∉ enum →
// enum menang sebagai fallback TERDOKUMENTASI (irisan kosong
// tak bisa diterbitkan sebagai enum:[]).
//
// Catatan B-625 (16 Nov 2026): dua baris korpus di bawah ini
// ("const angka ∈ enum" dan "const objek ∈ enum") dulu mengharap
// enum numerik/objek diterbitkan — bukti wire membantahnya
// (probe live: const 7 → 400; validator hanya menerima elemen
// string/null). Semantik IRISAN tidak berubah; yang berubah
// adalah emisi sesudahnya disaring kebijakan B-625, sehingga
// kedua baris itu kini mengharap node tanpa "enum".
//
// Diulang 200 lari per baris: kasus "const" dan kasus "enum"
// menulis kunci keluaran yang sama, jadi satu lari tidak
// membuktikan ketiadaan balapan urutan iterasi peta Go (kelas
// cacat B-542).
func TestB606ConstDiirisKeEnum(t *testing.T) {
	kasus := []struct {
		nama  string
		skema string
		mau   map[string]any
	}{
		{"const ∈ enum", `{"const":"a","enum":["a","b"]}`, map[string]any{"enum": []any{"a"}}},
		{"const ∉ enum (fallback)", `{"const":"c","enum":["a","b"]}`, map[string]any{"enum": []any{"a", "b"}}},
		{"const saja", `{"const":"a"}`, map[string]any{"enum": []any{"a"}}},
		{"enum saja", `{"enum":["a","b"]}`, map[string]any{"enum": []any{"a", "b"}}},
		{"const null ∈ enum", `{"const":null,"enum":[null,"a"]}`, map[string]any{"enum": []any{nil}}},
		{"const angka ∈ enum", `{"const":7,"enum":[7,8]}`, map[string]any{}},
		{"const objek ∈ enum", `{"const":{"x":1},"enum":[{"x":1},{"y":2}]}`, map[string]any{}},
		{"enum bukan larik (tak sah)", `{"const":"a","enum":"bukan-larik"}`, map[string]any{"enum": "bukan-larik"}},
	}
	for _, tc := range kasus {
		for i := 0; i < 200; i++ {
			out := nodeSkema(t, tc.skema)
			if !reflect.DeepEqual(out, tc.mau) {
				t.Fatalf("%s (lari %d):\ndapat %v\nmau   %v", tc.nama, i, out, tc.mau)
			}
		}
	}
}

// TestB606ConstEnumBersarang mengunci bahwa irisan B-606 juga
// berlaku bersarang — pola yang sama teruji di dalam anyOf
// (entri B-606) dan di dalam properties.
func TestB606ConstEnumBersarang(t *testing.T) {
	out := nodeSkema(t, `{
		"type": "object",
		"properties": {
			"mode": {"const": "a", "enum": ["a", "b"]},
			"lain": {"const": "c", "enum": ["a", "b"]}
		},
		"anyOf": [
			{"const": "x", "enum": ["x", "y"]},
			{"const": "z", "enum": ["x", "y"]}
		]
	}`)
	props := out["properties"].(map[string]any)
	if got := props["mode"].(map[string]any); !reflect.DeepEqual(got, map[string]any{"enum": []any{"a"}}) {
		t.Errorf("properties.mode = %v, mau {enum:[a]}", got)
	}
	if got := props["lain"].(map[string]any); !reflect.DeepEqual(got, map[string]any{"enum": []any{"a", "b"}}) {
		t.Errorf("properties.lain = %v, mau {enum:[a b]} (fallback)", got)
	}
	anyOf := out["anyOf"].([]any)
	if got := anyOf[0].(map[string]any); !reflect.DeepEqual(got, map[string]any{"enum": []any{"x"}}) {
		t.Errorf("anyOf[0] = %v, mau {enum:[x]}", got)
	}
	if got := anyOf[1].(map[string]any); !reflect.DeepEqual(got, map[string]any{"enum": []any{"x", "y"}}) {
		t.Errorf("anyOf[1] = %v, mau {enum:[x y]} (fallback)", got)
	}
}

// TestB607NullableTurunanDicabut mengunci B-607: nullable
// turunan union DICABUT bila batas nilai node mengecualikan
// null — enum efektif (sesudah irisan B-606) tanpa null, atau
// const bukan null. Penjaga B-542 (nullable eksplisit menang)
// TIDAK berubah. Diulang 200 lari per baris (kelas B-542).
func TestB607NullableTurunanDicabut(t *testing.T) {
	kasus := []struct {
		nama  string
		skema string
		mau   map[string]any
	}{
		{"enum tanpa null → cabut", `{"type":["string","null"],"enum":["a","b"]}`, map[string]any{"type": "string", "enum": []any{"a", "b"}}},
		{"const bukan null → cabut", `{"type":["string","null"],"const":"a"}`, map[string]any{"type": "string", "enum": []any{"a"}}},
		{"enum DENGAN null → tetap", `{"type":["string","null"],"enum":["a",null]}`, map[string]any{"type": "string", "nullable": true, "enum": []any{"a", nil}}},
		{"const null → tetap", `{"type":["string","null"],"const":null}`, map[string]any{"type": "string", "enum": []any{nil}, "nullable": true}},
		{"const ∉ enum → enum menang, tetap cabut", `{"type":["string","null"],"const":"c","enum":["a","b"]}`, map[string]any{"type": "string", "enum": []any{"a", "b"}}},
		{"const null ∉ enum → enum menang, tetap cabut", `{"type":["string","null"],"const":null,"enum":["a","b"]}`, map[string]any{"type": "string", "enum": []any{"a", "b"}}},
		{"nullable:false eksplisit tetap menang (B-542)", `{"type":["string","null"],"nullable":false}`, map[string]any{"type": "string", "nullable": false}},
		{"nullable:true eksplisit tetap", `{"type":["string","null"],"nullable":true}`, map[string]any{"type": "string", "nullable": true}},
		{"tanpa batas nilai → tetap (kontrol)", `{"type":["string","null"]}`, map[string]any{"type": "string", "nullable": true}},
		{"enum kosong → cabut (null ∉ [])", `{"type":["string","null"],"enum":[]}`, map[string]any{"type": "string", "enum": []any{}}},
	}
	for _, tc := range kasus {
		for i := 0; i < 200; i++ {
			out := nodeSkema(t, tc.skema)
			if !reflect.DeepEqual(out, tc.mau) {
				t.Fatalf("%s (lari %d):\ndapat %v\nmau   %v", tc.nama, i, out, tc.mau)
			}
		}
	}
}

// TestB608SaudaraRefAtomik mengunci B-608 atas kesepuluh kasus
// s1–s10: kunci MENTAH saudara digabung di atas kunci MENTAH
// target DAHULU, lalu normalisasi SEKALI atas gabungan.
//
// Rekonstruksi s1/s3/s9 yang jujur dicatat di sini: entri B-608
// hanya mengeja s2/s4/s5 sebagai pelanggaran dan s6/s7/s8/s10
// sebagai kontrol, sementara s1/s3/s9 dideskripsikan semata
// sebagai "arah sebaliknya ... saudara membawa pasangan
// terjemahannya sendiri dan menimpa kedua kunci". Ketiga baris
// itu di sini adalah pasangan-balik s2/s4/s5 (saudara membawa
// bentuk eksklusif/union dan menimpa kedua kunci pasangan):
// s1 = balik s2, s3 = balik s4, s9 = union-atas-union.
//
// s7/s8 memakai irisan B-606: di bawah penggabungan mentah,
// {"const":"a"} + {"enum":["a","b"]} (arah mana pun) menjadi
// enum:[a] — B-606 dan B-608 tersusun; perilaku lama s8 adalah
// enum:[a b] (enum-menang pra-B-606).
//
// Diulang 200 lari atas SELURUH dokumen: hasil tidak boleh
// bergantung pada urutan iterasi peta Go (kelas B-542).
func TestB608SaudaraRefAtomik(t *testing.T) {
	skema := `{
		"$defs": {
			"t1": {"minimum": 5},
			"t2": {"exclusiveMinimum": 10},
			"t3": {"maximum": 100},
			"t4": {"exclusiveMaximum": 50},
			"t5": {"type": ["string", "null"]},
			"t6": {"type": "string"},
			"t7": {"enum": ["a", "b"]},
			"t8": {"const": "a"},
			"t9": {"type": ["string", "null"]},
			"t10": {"type": ["string", "null"]}
		},
		"type": "object",
		"properties": {
			"s1": {"$ref": "#/$defs/t1", "exclusiveMinimum": 10},
			"s2": {"$ref": "#/$defs/t2", "minimum": 15},
			"s3": {"$ref": "#/$defs/t3", "exclusiveMaximum": 50},
			"s4": {"$ref": "#/$defs/t4", "maximum": 40},
			"s5": {"$ref": "#/$defs/t5", "type": "integer"},
			"s6": {"$ref": "#/$defs/t6", "type": ["integer", "null"]},
			"s7": {"$ref": "#/$defs/t7", "const": "a"},
			"s8": {"$ref": "#/$defs/t8", "enum": ["a", "b"]},
			"s9": {"$ref": "#/$defs/t9", "type": ["integer", "null"]},
			"s10": {"$ref": "#/$defs/t10", "nullable": false}
		}
	}`
	// B-1265: s1/s3 kini mengunci bentuk inklusif hasil konversi —
	// kunci exclusive* tidak diterbitkan lagi (dulu s1/s3 memuat
	// penanda boolean B-584, yang gugur oleh bukti wire B-1265).
	mau := map[string]map[string]any{
		"s1":  {"minimum": float64(10)},
		"s2":  {"minimum": float64(15)},
		"s3":  {"maximum": float64(50)},
		"s4":  {"maximum": float64(40)},
		"s5":  {"type": "integer"},
		"s6":  {"type": "integer", "nullable": true},
		"s7":  {"enum": []any{"a"}},
		"s8":  {"enum": []any{"a"}},
		"s9":  {"type": "integer", "nullable": true},
		"s10": {"type": "string", "nullable": false},
	}
	for i := 0; i < 200; i++ {
		props := nodeSkema(t, skema)["properties"].(map[string]any)
		for nama, mauPeta := range mau {
			got, ok := props[nama].(map[string]any)
			if !ok {
				t.Fatalf("lari %d: properties.%s hilang/bukan peta: %v", i, nama, props)
			}
			if !reflect.DeepEqual(got, mauPeta) {
				t.Fatalf("lari %d: properties.%s:\ndapat %v\nmau   %v", i, nama, got, mauPeta)
			}
		}
	}
}

// TestB608RefTargetBukanPeta mengunci bahwa penulisan-ulang
// B-608 tidak mengubah jalur target bukan-peta: $ref ke skema
// boolean tanpa saudara diteruskan apa adanya (perilaku lama),
// dan dengan saudara hanya saudara yang dinormalisasi.
func TestB608RefTargetBukanPeta(t *testing.T) {
	skema := `{
		"$defs": {"benar": true},
		"type": "object",
		"properties": {
			"polos": {"$ref": "#/$defs/benar"},
			"bersaudara": {"$ref": "#/$defs/benar", "type": "string"}
		}
	}`
	props := nodeSkema(t, skema)["properties"].(map[string]any)
	if got := props["polos"]; got != true {
		t.Errorf("properties.polos = %v (%T), mau true (skema boolean target)", got, got)
	}
	if got, ok := props["bersaudara"].(map[string]any); !ok || !reflect.DeepEqual(got, map[string]any{"type": "string"}) {
		t.Errorf("properties.bersaudara = %v, mau {type:string}", props["bersaudara"])
	}
}

// TestB609ItemsLarikMenjadiPrefixItems mengunci B-609:
// items-larik (tuple draft-7) diterjemahkan ke prefixItems;
// bila additionalItems menyertai, jadikan items (skema sisa
// 2020-12) dan kunci additionalItems sendiri hilang (ditelan).
// Grounding wire: referensi Vertex AI Schema — items adalah
// SATU objek Schema ("If type is ARRAY, items specifies the
// schema of elements in the array"), bukan larik.
//
// Diulang 200 lari per baris: kasus "items" dan kasus
// "additionalItems" menulis kunci keluaran yang sama, jadi
// satu lari tidak membuktikan ketiadaan balapan urutan iterasi
// peta Go (kelas cacat B-542).
func TestB609ItemsLarikMenjadiPrefixItems(t *testing.T) {
	kasus := []struct {
		nama  string
		skema string
		mau   map[string]any
	}{
		{
			"tuple saja → prefixItems",
			`{"type":"array","items":[{"type":"string"},{"type":"number"}]}`,
			map[string]any{"type": "array", "prefixItems": []any{map[string]any{"type": "string"}, map[string]any{"type": "number"}}},
		},
		{
			"tuple + additionalItems skema → items sisa",
			`{"type":"array","items":[{"type":"string"}],"additionalItems":{"type":"boolean"}}`,
			map[string]any{"type": "array", "prefixItems": []any{map[string]any{"type": "string"}}, "items": map[string]any{"type": "boolean"}},
		},
		{
			"tuple + additionalItems:false → items:false",
			`{"type":"array","items":[{"type":"string"}],"additionalItems":false}`,
			map[string]any{"type": "array", "prefixItems": []any{map[string]any{"type": "string"}}, "items": false},
		},
		{
			"items skema tunggal → tetap (kontrol)",
			`{"type":"array","items":{"type":"string"}}`,
			map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
		},
		{
			"additionalItems tanpa tuple → tetap (kontrol)",
			`{"type":"array","items":{"type":"string"},"additionalItems":{"type":"boolean"}}`,
			map[string]any{"type": "array", "items": map[string]any{"type": "string"}, "additionalItems": map[string]any{"type": "boolean"}},
		},
		{
			"prefixItems + items skema lestari (kontrol)",
			`{"type":"array","prefixItems":[{"type":"string"}],"items":{"type":"number"}}`,
			map[string]any{"type": "array", "prefixItems": []any{map[string]any{"type": "string"}}, "items": map[string]any{"type": "number"}},
		},
		{
			"tuple + prefixItems asli → prefixItems asli menang, tuple gugur",
			`{"type":"array","items":[{"type":"string"}],"prefixItems":[{"type":"number"}]}`,
			map[string]any{"type": "array", "prefixItems": []any{map[string]any{"type": "number"}}},
		},
		{
			"tuple + prefixItems asli + additionalItems → items sisa tetap",
			`{"type":"array","items":[{"type":"string"}],"prefixItems":[{"type":"number"}],"additionalItems":{"type":"boolean"}}`,
			map[string]any{"type": "array", "prefixItems": []any{map[string]any{"type": "number"}}, "items": map[string]any{"type": "boolean"}},
		},
		{
			"tuple kosong → prefixItems kosong",
			`{"type":"array","items":[]}`,
			map[string]any{"type": "array", "prefixItems": []any{}},
		},
		{
			"elemen tuple ikut dinormalisasi",
			`{"type":"array","items":[{"type":["string","null"]},{"const":"x"}]}`,
			map[string]any{"type": "array", "prefixItems": []any{map[string]any{"type": "string", "nullable": true}, map[string]any{"enum": []any{"x"}}}},
		},
	}
	for _, tc := range kasus {
		for i := 0; i < 200; i++ {
			out := nodeSkema(t, tc.skema)
			if !reflect.DeepEqual(out, tc.mau) {
				t.Fatalf("%s (lari %d):\ndapat %v\nmau   %v", tc.nama, i, out, tc.mau)
			}
		}
	}
}

// TestB609TupleBersarang mengunci bahwa terjemahan B-609 juga
// berlaku bersarang di properties dan di dalam anyOf (entri
// B-609: "Teruji bersarang di properties dan bersama
// additionalItems").
func TestB609TupleBersarang(t *testing.T) {
	out := nodeSkema(t, `{
		"type": "object",
		"properties": {
			"pasangan": {"type": "array", "items": [{"type": "string"}, {"type": "number"}], "additionalItems": {"type": "boolean"}}
		},
		"anyOf": [
			{"type": "array", "items": [{"type": "integer"}]}
		]
	}`)
	props := out["properties"].(map[string]any)
	mauPasangan := map[string]any{
		"type":        "array",
		"prefixItems": []any{map[string]any{"type": "string"}, map[string]any{"type": "number"}},
		"items":       map[string]any{"type": "boolean"},
	}
	if got := props["pasangan"].(map[string]any); !reflect.DeepEqual(got, mauPasangan) {
		t.Errorf("properties.pasangan = %v, mau %v", got, mauPasangan)
	}
	anyOf := out["anyOf"].([]any)
	mauAnyOf := map[string]any{"type": "array", "prefixItems": []any{map[string]any{"type": "integer"}}}
	if got := anyOf[0].(map[string]any); !reflect.DeepEqual(got, mauAnyOf) {
		t.Errorf("anyOf[0] = %v, mau %v", got, mauAnyOf)
	}
}

// TestB605B606B607CabangUnionConstEnum menyapu SEMUA cabang
// union/const/enum yang relevan dalam satu tempat, supaya
// klaim kelengkapan atas keluarga B-605…B-607 bersifat
// mekanis, bukan hafalan: tiap baris adalah satu kombinasi
// (bentuk union × kehadiran enum/const × isi null) dengan
// keluaran eksak. Baris-baris yang sudah dikunci test lain di
// atas diulang di sini sebagai sapuan tunggal yang gagal bila
// satu cabang mana pun bergeser.
func TestB605B606B607CabangUnionConstEnum(t *testing.T) {
	kasus := []struct {
		nama  string
		skema string
		mau   map[string]any
	}{
		// Union: kosong / hanya-null / null+tipe / tipe-saja / non-string.
		{"union kosong", `{"type":[]}`, map[string]any{}},
		{"union hanya-null (B-605 dikembalikan)", `{"type":["null"]}`, map[string]any{"nullable": true}},
		{"union null+string", `{"type":["null","string"]}`, map[string]any{"type": "string", "nullable": true}},
		{"union string-saja", `{"type":["string"]}`, map[string]any{"type": "string"}},
		{"union string+null (urutan balik)", `{"type":["string","null"]}`, map[string]any{"type": "string", "nullable": true}},
		{"union dua non-null (pertama menang)", `{"type":["integer","string"]}`, map[string]any{"type": "integer"}},
		{"union dua non-null + null", `{"type":["integer","string","null"]}`, map[string]any{"type": "integer", "nullable": true}},
		{"union berisi non-string (diabaikan)", `{"type":["null",5]}`, map[string]any{"nullable": true}},
		{"union berisi non-string saja", `{"type":[5]}`, map[string]any{}},
		// Const/enum × union ber-null (B-606 × B-607).
		{"union null + const ∈ enum", `{"type":["string","null"],"const":"a","enum":["a","b"]}`, map[string]any{"type": "string", "enum": []any{"a"}}},
		{"union null + const ∉ enum", `{"type":["string","null"],"const":"c","enum":["a","b"]}`, map[string]any{"type": "string", "enum": []any{"a", "b"}}},
		{"union null + enum berisi null", `{"type":["string","null"],"enum":[null,"a"]}`, map[string]any{"type": "string", "nullable": true, "enum": []any{nil, "a"}}},
		{"union null + const null", `{"type":["string","null"],"const":null}`, map[string]any{"type": "string", "nullable": true, "enum": []any{nil}}},
		{"union tanpa null + enum tanpa null (tak ada nullable)", `{"type":["string"],"enum":["a"]}`, map[string]any{"type": "string", "enum": []any{"a"}}},
		{"union tanpa null + nullable eksplisit true", `{"type":["string"],"nullable":true}`, map[string]any{"type": "string", "nullable": true}},
	}
	for _, tc := range kasus {
		out := nodeSkema(t, tc.skema)
		if !reflect.DeepEqual(out, tc.mau) {
			t.Errorf("%s (%s):\ndapat %v\nmau   %v", tc.nama, tc.skema, out, tc.mau)
		}
	}
}
