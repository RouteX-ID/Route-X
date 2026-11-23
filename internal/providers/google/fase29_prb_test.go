package google

// fase29_prb_test.go — pengunci Fase 29 PR-B (skema Gemini di
// translate.go):
//
//	B-629 saudara $ref ber-items tuple tidak boleh menghapus
//	      skema sisa target (SEBAGIAN dari B-608, s13).
//	B-630 "defs" (Vertex, tanpa "$") dinormalisasi seperti
//	      wadah skema, sejajar kasus wadah.
//
// Semua test memanggil sanitizeSchema — pintu masuk nyata
// normalisasi skema tool untuk provider Google — sehingga
// jalur yang dinamai tiap butir (normalizeSchema /
// resolusiRef) sungguh dijalankan.

import (
	"reflect"
	"testing"
)

// TestB629SaudaraTupleTakHapusSisaTarget mengunci B-629.
//
// Keputusan tertulis (opsi (b) dari entri B-629): bila tuple
// saudara gugur oleh penjaga B-609 — node gabungan sudah punya
// "prefixItems" dan tidak ada "additionalItems" yang menjadi
// sisa — maka "items" skema-tunggal target yang tertimpa tuple
// itu di gabung mentah DIKEMBALIKAN sebagai "items" sisa.
// Penjaga B-609 hanya menggugurkan tuple posisional, bukan
// skema sisa; tidak satu pun aturan memerintahkan penghapusan
// sisa itu.
//
// Opsi (a) — terjemahkan tuple → prefixItems SEBELUM gabung
// mentah — DITOLAK karena mengubah perilaku cermin yang sah:
// target tuple + saudara items skema-tunggal kini lolos
// (saudara-menang: tuple terganti utuh), tetapi di bawah (a)
// tuple target akan bangkit kembali sebagai prefixItems dan
// berdampingan dengan items saudara. Opsi (a) yang hanya
// diterapkan pada saudara pun ditolak: ia membalik pemenang
// prefix — prefixItems saudara menimpa prefixItems target —
// tanpa aturan yang memerintahkannya, sementara penjaga B-609
// yang sudah terkunci menyatakan prefixItems yang sudah ada
// MENANG atas tuple. Opsi (b) mempertahankan kedua aturan
// terkunci itu dan hanya mengembalikan nilai yang tidak satu
// pun aturan perintahkan hapus.
//
// Diulang 200 lari atas SELURUH dokumen: hasil tidak boleh
// bergantung pada urutan iterasi peta Go (kelas B-542).
func TestB629SaudaraTupleTakHapusSisaTarget(t *testing.T) {
	skema := `{
		"$defs": {
			"t13": {"type": "array", "prefixItems": [{"type": "number"}], "items": {"type": "boolean"}},
			"tCermin": {"type": "array", "items": [{"type": "string"}]},
			"tTambahan": {"type": "array", "prefixItems": [{"type": "number"}], "items": {"type": "boolean"}},
			"tTanpaPrefix": {"type": "array", "items": {"type": "boolean"}},
			"tBool": {"type": "array", "prefixItems": [{"type": "number"}], "items": false},
			"tPrefixSaudara": {"type": "array", "prefixItems": [{"type": "number"}], "items": {"type": "boolean"}}
		},
		"type": "object",
		"properties": {
			"s13": {"$ref": "#/$defs/t13", "items": [{"type": "string"}]},
			"cermin": {"$ref": "#/$defs/tCermin", "items": {"type": "string"}},
			"tambahan": {"$ref": "#/$defs/tTambahan", "items": [{"type": "string"}], "additionalItems": {"type": "integer"}},
			"tanpaPrefix": {"$ref": "#/$defs/tTanpaPrefix", "items": [{"type": "string"}]},
			"bool": {"$ref": "#/$defs/tBool", "items": [{"type": "string"}]},
			"prefixSaudara": {"$ref": "#/$defs/tPrefixSaudara", "prefixItems": [{"type": "string"}], "items": [{"type": "integer"}]}
		}
	}`
	mau := map[string]map[string]any{
		// s13: tuple saudara gugur (prefixItems target menang),
		// sisa target {boolean} kembali sebagai items.
		"s13": {"type": "array", "prefixItems": []any{map[string]any{"type": "number"}}, "items": map[string]any{"type": "boolean"}},
		// Cermin (kontrol, sudah lolos pra-B-629): saudara-menang,
		// tuple target terganti utuh oleh items skema saudara.
		"cermin": {"type": "array", "items": map[string]any{"type": "string"}},
		// additionalItems saudara menjadi sisa (pasangan tuple
		// saudara diterjemahkan utuh): sisa target TIDAK kembali,
		// karena sisa sudah diisi additionalItems saudara.
		"tambahan": {"type": "array", "prefixItems": []any{map[string]any{"type": "number"}}, "items": map[string]any{"type": "integer"}},
		// Tanpa prefixItems di mana pun, tuple saudara TIDAK
		// gugur — ia diterjemahkan menjadi prefixItems (B-609)
		// dan penggantian items oleh saudara berdiri penuh:
		// sisa target tidak punya pembawa dan tidak kembali.
		// Batas keputusan yang didokumentasikan, bukan celah
		// penjaga: yang hilang di sini diganti saudara, bukan
		// digugurkan penjaga.
		"tanpaPrefix": {"type": "array", "prefixItems": []any{map[string]any{"type": "string"}}},
		// Sisa target boleh berbentuk skema boolean.
		"bool": {"type": "array", "prefixItems": []any{map[string]any{"type": "number"}}, "items": false},
		// prefixItems datang dari saudara (menang atas prefixItems
		// target), tuple saudara gugur, sisa target kembali.
		"prefixSaudara": {"type": "array", "prefixItems": []any{map[string]any{"type": "string"}}, "items": map[string]any{"type": "boolean"}},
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

// TestB630DefsDinormalisasiSebagaiWadah mengunci B-630 (kasus
// PB16-3 persis).
//
// Keputusan tertulis: "defs" diperlakukan seperti wadah skema
// — isi tiap entri dinormalisasi sebagai node, sejajar kasus
// wadah (properties & keluarga) — dan BUKAN dibuang seperti
// "$defs". Alasan: referensi Vertex AI Schema menyatakan
// "defs provides a map of schema definitions… Only allowed at
// root level" — "defs" adalah field sah di root yang diterima
// Vertex, dan pipa sendiri mengantisipasi bentuk "#/defs/…"
// lewat cariPointerLokal; membuangnya menghapus blok definisi
// yang sah dari wire dan mengubah makna referensi yang
// menunjuk ke sana. Menormalkannya mempertahankan "defs" yang
// sah di wire dengan isi yang sudah sesuai subset OpenAPI 3.0
// Gemini, konsisten dengan perlakuan "$ref" yang didereferensi
// dari dokumen mentah. "$defs"/"definitions" tetap dibuang
// (keputusan B-161, tidak berubah).
//
// Tabel kelas di doc-comment normalizeSchema kini menamai
// "defs" pada kelas (2) wadah.
func TestB630DefsDinormalisasiSebagaiWadah(t *testing.T) {
	skema := `{
		"type": "object",
		"defs": {
			"X": {"type": ["string", "null"], "exclusiveMinimum": 5, "const": "a", "enum": ["a", "b"]},
			"Y": {"type": "array", "items": [{"type": ["string", "null"]}]},
			"const": {"type": "string"}
		},
		"$defs": {
			"Z": {"type": ["string", "null"]}
		},
		"definitions": {
			"W": {"type": ["string", "null"]}
		},
		"properties": {
			"p": {"$ref": "#/defs/X"}
		}
	}`
	// B-1265: exclusiveMinimum 5 pada node ini terbit sebagai
	// minimum inklusif 5 TANPA kunci exclusive* (bentuk boolean
	// B-584 gugur oleh bukti wire).
	mauDefX := map[string]any{"type": "string", "minimum": float64(5), "enum": []any{"a"}}
	for i := 0; i < 20; i++ {
		out := nodeSkema(t, skema)
		defs, ok := out["defs"].(map[string]any)
		if !ok {
			t.Fatalf("lari %d: defs hilang/bukan peta: %v", i, out)
		}
		if got := defs["X"]; !reflect.DeepEqual(got, mauDefX) {
			t.Fatalf("lari %d: defs.X:\ndapat %v\nmau   %v", i, got, mauDefX)
		}
		// Tuple di dalam entri defs ikut diterjemahkan (B-609).
		mauY := map[string]any{"type": "array", "prefixItems": []any{map[string]any{"type": "string", "nullable": true}}}
		if got := defs["Y"]; !reflect.DeepEqual(got, mauY) {
			t.Fatalf("lari %d: defs.Y:\ndapat %v\nmau   %v", i, got, mauY)
		}
		// Nama entri wadah tidak pernah ditafsirkan sebagai kata
		// kunci (sejajar B-462): entri bernama "const" tetap
		// menjadi node, bukan enum karangan.
		mauConst := map[string]any{"type": "string"}
		if got := defs["const"]; !reflect.DeepEqual(got, mauConst) {
			t.Fatalf("lari %d: defs.const:\ndapat %v\nmau   %v", i, got, mauConst)
		}
		// properties.p dari $ref yang sama ternormalisasi sama
		// dengan defs.X (kontrol konsistensi PB16-3).
		props := out["properties"].(map[string]any)
		if got := props["p"]; !reflect.DeepEqual(got, mauDefX) {
			t.Fatalf("lari %d: properties.p:\ndapat %v\nmau   %v", i, got, mauDefX)
		}
		// $defs/definitions tetap dibuang (kontrol, B-161).
		if _, ada := out["$defs"]; ada {
			t.Fatalf("lari %d: $defs lolos, mau dibuang: %v", i, out)
		}
		if _, ada := out["definitions"]; ada {
			t.Fatalf("lari %d: definitions lolos, mau dibuang: %v", i, out)
		}
	}
}
