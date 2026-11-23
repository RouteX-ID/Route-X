package google

import (
	"reflect"
	"testing"
)

// FASE 31 — B-656 (Putaran Bersih #18 W2-K1): $ref ke skema
// boolean false DENGAN saudara kehilangan false-nya di
// resolusiRef — jalur target bukan-peta hanya meneruskan
// saudara, memperlakukan false (peniada konjungsi) seperti
// true (identitas konjungsi). Node yang seharusnya menolak
// semua nilai melonggar total menjadi skema saudara.
// Semantik JSON Schema: false ∧ saudara = false;
// true ∧ saudara = saudara. Kedua arah dikunci di sini.
func TestB656RefTargetFalseDenganSaudara(t *testing.T) {
	t.Run("false-saudara-type", func(t *testing.T) {
		skema := `{
			"$defs": {"t": false},
			"type": "object",
			"properties": {"p": {"$ref": "#/$defs/t", "type": "string"}}
		}`
		props := nodeSkema(t, skema)["properties"].(map[string]any)
		if got := props["p"]; got != false {
			t.Errorf("properties.p = %v (%T), mau false (peniada konjungsi)", got, got)
		}
	})

	t.Run("false-saudara-kaya", func(t *testing.T) {
		skema := `{
			"defs": {"t": false},
			"type": "object",
			"properties": {"p": {"$ref": "#/defs/t", "type": "string", "enum": ["a"]}}
		}`
		props := nodeSkema(t, skema)["properties"].(map[string]any)
		if got := props["p"]; got != false {
			t.Errorf("properties.p = %v (%T), mau false", got, got)
		}
	})

	t.Run("false-saudara-anotasi-murni", func(t *testing.T) {
		skema := `{
			"$defs": {"F": false},
			"type": "object",
			"properties": {"p": {"$ref": "#/$defs/F", "description": "x"}}
		}`
		props := nodeSkema(t, skema)["properties"].(map[string]any)
		if got := props["p"]; got != false {
			t.Errorf("properties.p = %v (%T), mau false — bukan skema terbuka beranotasi", got, got)
		}
	})

	t.Run("false-di-anyof", func(t *testing.T) {
		skema := `{
			"$defs": {"F": false},
			"anyOf": [{"$ref": "#/$defs/F", "type": "string"}]
		}`
		anyOf := nodeSkema(t, skema)["anyOf"].([]any)
		if got := anyOf[0]; got != false {
			t.Errorf("anyOf[0] = %v (%T), mau false", got, got)
		}
	})

	t.Run("false-rantai-dua-tingkat", func(t *testing.T) {
		skema := `{
			"defs": {"F": false, "A": {"$ref": "#/defs/F"}},
			"type": "object",
			"properties": {"p": {"$ref": "#/defs/A", "type": "string"}}
		}`
		props := nodeSkema(t, skema)["properties"].(map[string]any)
		if got := props["p"]; got != false {
			t.Errorf("properties.p = %v (%T), mau false lewat rantai", got, got)
		}
	})

	// Kontrol arah sebaliknya: true adalah identitas konjungsi —
	// dengan saudara, saudara yang terbit (perilaku terkunci
	// B-608 tidak berubah); tanpa saudara, true utuh.
	t.Run("true-saudara-kontrol", func(t *testing.T) {
		skema := `{
			"$defs": {"t": true},
			"type": "object",
			"properties": {
				"polos": {"$ref": "#/$defs/t"},
				"bersaudara": {"$ref": "#/$defs/t", "type": "string"}
			}
		}`
		props := nodeSkema(t, skema)["properties"].(map[string]any)
		if got := props["polos"]; got != true {
			t.Errorf("properties.polos = %v (%T), mau true", got, got)
		}
		if got, ok := props["bersaudara"].(map[string]any); !ok || !reflect.DeepEqual(got, map[string]any{"type": "string"}) {
			t.Errorf("properties.bersaudara = %v, mau {type:string}", props["bersaudara"])
		}
	})

	// Kontrol tanpa saudara: false utuh, termasuk lewat rantai.
	t.Run("false-tanpa-saudara-kontrol", func(t *testing.T) {
		skema := `{
			"defs": {"F": false, "A": {"$ref": "#/defs/F"}},
			"type": "object",
			"properties": {
				"langsung": {"$ref": "#/defs/F"},
				"rantai": {"$ref": "#/defs/A"}
			}
		}`
		props := nodeSkema(t, skema)["properties"].(map[string]any)
		if got := props["langsung"]; got != false {
			t.Errorf("properties.langsung = %v (%T), mau false", got, got)
		}
		if got := props["rantai"]; got != false {
			t.Errorf("properties.rantai = %v (%T), mau false", got, got)
		}
	})
}
