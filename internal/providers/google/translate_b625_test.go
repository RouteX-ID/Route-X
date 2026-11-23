package google

import (
	"encoding/json"
	"reflect"
	"testing"
)

// TestB625KebijakanEnum adalah pengunci B-625: SATU kebijakan enum
// untuk seluruh pipa skema dialek Google — "enum" hanya diterbitkan
// dengan elemen string atau null. Bukti wire (probe live preview
// 16 Nov 2026): enum integer/boolean dan const numerik ditolak 400
// oleh validator Code Assist; enum [null] dan campuran string+null
// diterima 200. Elemen tak-terdukung dibuang; larik yang kosong
// sesudah penyaringan tidak diterbitkan sama sekali. Korpus menutup
// kedua titik emisi (terjemahan const B-427 dan enum efektif B-606,
// termasuk hasil irisan dan fallback enum-menang), posisi bersarang,
// hasil deref $ref, serta jaminan nilai DATA (default/example dan
// enum non-larik) tidak disentuh.
func TestB625KebijakanEnum(t *testing.T) {
	tests := []struct {
		nama    string
		masukan string
		mau     string
	}{
		{"enum string polos utuh", `{"type":"string","enum":["a","b"]}`,
			`{"type":"string","enum":["a","b"]}`},
		{"enum integer dibuang seluruhnya", `{"type":"integer","enum":[1,2]}`,
			`{"type":"integer"}`},
		{"enum boolean dibuang seluruhnya", `{"type":"boolean","enum":[true,false]}`,
			`{"type":"boolean"}`},
		{"enum number dibuang", `{"type":"number","enum":[1.5]}`,
			`{"type":"number"}`},
		{"enum campuran hanya string dan null", `{"enum":["a",1,null,true,{"x":1},[2],"b"]}`,
			`{"enum":["a",null,"b"]}`},
		{"enum hanya null dipertahankan", `{"enum":[null]}`,
			`{"enum":[null]}`},
		{"const numerik tidak menjadi enum", `{"const":7}`, `{}`},
		{"const boolean tidak menjadi enum", `{"const":true}`, `{}`},
		{"const string menjadi enum", `{"const":"x"}`, `{"enum":["x"]}`},
		{"const null menjadi enum null", `{"const":null}`, `{"enum":[null]}`},
		{"irisan const di dalam enum lalu disaring habis", `{"const":7,"enum":[7,8]}`, `{}`},
		{"irisan const string dipertahankan", `{"const":"a","enum":["a",1]}`,
			`{"enum":["a"]}`},
		{"const di luar enum: fallback enum menang lalu disaring", `{"const":9,"enum":["a",2,"b"]}`,
			`{"enum":["a","b"]}`},
		{"enum bersarang di properties", `{"type":"object","properties":{"p":{"type":"integer","enum":[1,2]}}}`,
			`{"type":"object","properties":{"p":{"type":"integer"}}}`},
		{"enum di dalam anyOf", `{"anyOf":[{"type":"integer","enum":[3]}]}`,
			`{"anyOf":[{"type":"integer"}]}`},
		{"enum hasil deref ref ikut disaring",
			`{"properties":{"p":{"$ref":"#/defs/X"}},"defs":{"X":{"type":"integer","enum":[1,2]}}}`,
			`{"type":"object","properties":{"p":{"type":"integer"}},"defs":{"X":{"type":"integer"}}}`},
		{"enum kosong bawaan klien diteruskan utuh", `{"enum":[]}`, `{"enum":[]}`},
		{"enum bukan larik diteruskan sebagai data", `{"enum":"abc"}`, `{"enum":"abc"}`},
		{"nilai data default dan example tidak disentuh", `{"default":7,"example":true}`,
			`{"default":7,"example":true}`},
	}
	for _, tc := range tests {
		t.Run(tc.nama, func(t *testing.T) {
			out := sanitizeSchema(json.RawMessage(tc.masukan))
			var dapat, mau any
			if err := json.Unmarshal(out, &dapat); err != nil {
				t.Fatalf("keluaran bukan JSON sah: %v\n%s", err, out)
			}
			if err := json.Unmarshal([]byte(tc.mau), &mau); err != nil {
				t.Fatalf("harapan bukan JSON sah: %v", err)
			}
			if !reflect.DeepEqual(dapat, mau) {
				t.Errorf("sanitizeSchema(%s)\n dapat %s\n mau   %s", tc.masukan, out, tc.mau)
			}
		})
	}
}
