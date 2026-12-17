package docs_test

// audit_api01_api02_test.go — pengunci audit Astra API01/API02
// (B-1928/B-1929): skema CreateWebhookRequest tidak boleh menerima
// nilai yang ditolak handler createWebhook (nama/events wajib,
// rentang max_retries/timeout_ms, syarat per kind), dan penanda
// nullable gaya OpenAPI 3.0 tidak boleh dipakai di dokumen 3.1 —
// null yang sah (enabled/max_retries/timeout_ms, penunjuk DTO)
// dinyatakan type: [.., 'null'] agar validator JSON Schema
// 2020-12 menerimanya. Endpoint test-draft memakai skema sendiri
// karena name/events tidak dipakai di sana.
//
// Evaluator di bawah sengaja minimal: hanya kata kunci yang
// dipakai kedua skema ini (type/enum/const/required/properties/
// pattern/minItems/items/minimum/maximum/allOf/if-then-else/
// not/anyOf/$ref lokal). Ia menilai instans contoh terhadap
// skema persis seperti validator 2020-12 untuk kata kunci itu.

import (
	"os"
	"regexp"
	"testing"

	"go.yaml.in/yaml/v3"
)

func muatSkemaAuditAPI(t *testing.T, nama string) (map[string]any, map[string]any) {
	t.Helper()
	mentah, err := os.ReadFile("openapi.yaml")
	if err != nil {
		t.Fatalf("baca openapi.yaml: %v", err)
	}
	var dok map[string]any
	if err := yaml.Unmarshal(mentah, &dok); err != nil {
		t.Fatalf("urai openapi.yaml: %v", err)
	}
	komponen, _ := dok["components"].(map[string]any)
	skema, _ := komponen["schemas"].(map[string]any)
	s, ok := skema[nama].(map[string]any)
	if !ok {
		t.Errorf("skema %s tidak ditemukan di components.schemas", nama)
		return map[string]any{}, skema
	}
	return s, skema
}

func sahAuditAPI(skema map[string]any, nilai any, semua map[string]any) bool {
	if ref, ok := skema["$ref"].(string); ok {
		nama := ref[len("#/components/schemas/"):]
		target, ok := semua[nama].(map[string]any)
		if !ok {
			return false
		}
		return sahAuditAPI(target, nilai, semua)
	}
	if c, ok := skema["const"]; ok && nilai != c {
		return false
	}
	if e, ok := skema["enum"].([]any); ok {
		cocok := false
		for _, v := range e {
			if nilai == v {
				cocok = true
			}
		}
		if !cocok {
			return false
		}
	}
	if tp, ok := skema["type"]; ok {
		tipe := []string{}
		switch v := tp.(type) {
		case string:
			tipe = []string{v}
		case []any:
			for _, x := range v {
				tipe = append(tipe, x.(string))
			}
		}
		cocok := false
		for _, tt := range tipe {
			switch tt {
			case "null":
				cocok = cocok || nilai == nil
			case "boolean":
				_, ok := nilai.(bool)
				cocok = cocok || ok
			case "string":
				_, ok := nilai.(string)
				cocok = cocok || ok
			case "object":
				_, ok := nilai.(map[string]any)
				cocok = cocok || ok
			case "array":
				_, ok := nilai.([]any)
				cocok = cocok || ok
			case "integer":
				f, ok := nilai.(float64)
				cocok = cocok || (ok && f == float64(int64(f)))
			}
		}
		if !cocok {
			return false
		}
	}
	if p, ok := skema["pattern"].(string); ok {
		s, ok := nilai.(string)
		if !ok || !regexp.MustCompile(p).MatchString(s) {
			return false
		}
	}
	if f, ok := nilai.(float64); ok {
		if mn, ok := skema["minimum"].(int); ok && f < float64(mn) {
			return false
		}
		if mx, ok := skema["maximum"].(int); ok && f > float64(mx) {
			return false
		}
	}
	if arr, ok := nilai.([]any); ok {
		if mi, ok := skema["minItems"].(int); ok && len(arr) < mi {
			return false
		}
		if item, ok := skema["items"].(map[string]any); ok {
			for _, el := range arr {
				if !sahAuditAPI(item, el, semua) {
					return false
				}
			}
		}
	}
	if obj, ok := nilai.(map[string]any); ok {
		if req, ok := skema["required"].([]any); ok {
			for _, r := range req {
				if _, ada := obj[r.(string)]; !ada {
					return false
				}
			}
		}
		if props, ok := skema["properties"].(map[string]any); ok {
			for nama, sub := range props {
				if v, ada := obj[nama]; ada {
					if !sahAuditAPI(sub.(map[string]any), v, semua) {
						return false
					}
				}
			}
		}
	}
	if semua2, ok := skema["allOf"].([]any); ok {
		for _, sub := range semua2 {
			if !sahAuditAPI(sub.(map[string]any), nilai, semua) {
				return false
			}
		}
	}
	if salahSatu, ok := skema["anyOf"].([]any); ok {
		cocok := false
		for _, sub := range salahSatu {
			cocok = cocok || sahAuditAPI(sub.(map[string]any), nilai, semua)
		}
		if !cocok {
			return false
		}
	}
	if bukan, ok := skema["not"].(map[string]any); ok && sahAuditAPI(bukan, nilai, semua) {
		return false
	}
	if jika, ok := skema["if"].(map[string]any); ok {
		if sahAuditAPI(jika, nilai, semua) {
			if maka, ok := skema["then"].(map[string]any); ok && !sahAuditAPI(maka, nilai, semua) {
				return false
			}
		} else if lain, ok := skema["else"].(map[string]any); ok && !sahAuditAPI(lain, nilai, semua) {
			return false
		}
	}
	return true
}

func tanpaNullableAuditAPI(t *testing.T, nama string, v any) {
	t.Helper()
	switch x := v.(type) {
	case map[string]any:
		if _, ada := x["nullable"]; ada {
			t.Errorf("%s masih memakai nullable gaya 3.0 (API02)", nama)
		}
		for _, sub := range x {
			tanpaNullableAuditAPI(t, nama, sub)
		}
	case []any:
		for _, sub := range x {
			tanpaNullableAuditAPI(t, nama, sub)
		}
	}
}

func TestAuditAPI01API02SkemaWebhook(t *testing.T) {
	buat, semua := muatSkemaAuditAPI(t, "CreateWebhookRequest")
	draf, _ := muatSkemaAuditAPI(t, "TestWebhookDraftRequest")
	tanpaNullableAuditAPI(t, "CreateWebhookRequest", buat)
	tanpaNullableAuditAPI(t, "TestWebhookDraftRequest", draf)

	dasar := func() map[string]any {
		return map[string]any{
			"name": "webhook-uji", "url": "https://contoh.example/hook",
			"events": []any{"request.completed"}, "secret": "rahasia-uji",
		}
	}
	ubah := func(k string, v any) map[string]any {
		b := dasar()
		if v == nil && k != "enabled" && k != "max_retries" && k != "timeout_ms" {
			b[k] = nil
			return b
		}
		b[k] = v
		return b
	}
	hapus := func(k string) map[string]any {
		b := dasar()
		delete(b, k)
		return b
	}
	telegram := map[string]any{
		"name": "tg", "kind": "telegram", "events": []any{"*"},
		"bot_token": "123456789:AAEabcdefghijklmnopqrstuvwxyz0123456789",
		"config":    map[string]any{"chat_id": "-1001234567890"},
	}

	kasus := []struct {
		nama  string
		skema map[string]any
		nilai map[string]any
		sah   bool
	}{
		{"dasar generic sah", buat, dasar(), true},
		{"objek kosong ditolak", buat, map[string]any{}, false},
		{"name absen ditolak", buat, hapus("name"), false},
		{"name spasi ditolak", buat, ubah("name", "   "), false},
		{"name null ditolak", buat, ubah("name", nil), false},
		{"events absen ditolak", buat, hapus("events"), false},
		{"events kosong ditolak", buat, ubah("events", []any{}), false},
		{"events null ditolak", buat, ubah("events", nil), false},
		{"event ngawur ditolak", buat, ubah("events", []any{"event.ngawur"}), false},
		{"max_retries -1 ditolak", buat, ubah("max_retries", float64(-1)), false},
		{"max_retries 0 sah", buat, ubah("max_retries", float64(0)), true},
		{"max_retries 20 sah", buat, ubah("max_retries", float64(20)), true},
		{"max_retries 21 ditolak", buat, ubah("max_retries", float64(21)), false},
		{"max_retries null sah (bawaan)", buat, ubah("max_retries", nil), true},
		{"timeout_ms 999 ditolak", buat, ubah("timeout_ms", float64(999)), false},
		{"timeout_ms 1000 sah", buat, ubah("timeout_ms", float64(1000)), true},
		{"timeout_ms 120000 sah", buat, ubah("timeout_ms", float64(120000)), true},
		{"timeout_ms 120001 ditolak", buat, ubah("timeout_ms", float64(120001)), false},
		{"timeout_ms null sah (bawaan)", buat, ubah("timeout_ms", nil), true},
		{"enabled null sah (bawaan)", buat, ubah("enabled", nil), true},
		{"enabled false sah", buat, ubah("enabled", false), true},
		{"enabled true sah", buat, ubah("enabled", true), true},
		{"enabled string ditolak", buat, ubah("enabled", "ya"), false},
		{"kind kosong = generic sah", buat, ubah("kind", ""), true},
		{"kind ngawur ditolak", buat, ubah("kind", "ngawur"), false},
		{"generic tanpa secret ditolak", buat, hapus("secret"), false},
		{"generic tanpa url ditolak", buat, hapus("url"), false},
		{"discord tanpa url ditolak", buat, func() map[string]any {
			b := dasar()
			b["kind"] = "discord"
			delete(b, "url")
			delete(b, "secret")
			return b
		}(), false},
		{"discord sah tanpa secret", buat, func() map[string]any {
			b := dasar()
			b["kind"] = "discord"
			delete(b, "secret")
			return b
		}(), true},
		{"discord dengan bot_token ditolak", buat, func() map[string]any {
			b := dasar()
			b["kind"] = "discord"
			b["bot_token"] = "123456789:AAEabcdefghijklmnopqrstuvwxyz0123456789"
			return b
		}(), false},
		{"telegram sah tanpa url/secret", buat, telegram, true},
		{"telegram tanpa bot_token ditolak", buat, func() map[string]any {
			b := map[string]any{}
			for k, v := range telegram {
				b[k] = v
			}
			delete(b, "bot_token")
			return b
		}(), false},
		{"telegram tanpa chat_id ditolak", buat, func() map[string]any {
			b := map[string]any{}
			for k, v := range telegram {
				b[k] = v
			}
			b["config"] = map[string]any{}
			return b
		}(), false},
		{"draf generic tanpa name/events sah", draf, map[string]any{
			"url": "https://contoh.example/hook", "secret": "rahasia-uji",
		}, true},
		{"draf kosong ditolak", draf, map[string]any{}, false},
		{"draf timeout 900 ditolak", draf, map[string]any{
			"url": "https://contoh.example/hook", "secret": "rahasia-uji",
			"timeout_ms": float64(900),
		}, false},
		{"draf timeout null sah", draf, map[string]any{
			"url": "https://contoh.example/hook", "secret": "rahasia-uji",
			"timeout_ms": nil,
		}, true},
		{"draf telegram sah", draf, map[string]any{
			"kind":      "telegram",
			"bot_token": "123456789:AAEabcdefghijklmnopqrstuvwxyz0123456789",
			"config":    map[string]any{"chat_id": "@kanalpublik"},
		}, true},
	}
	for _, k := range kasus {
		if got := sahAuditAPI(k.skema, k.nilai, semua); got != k.sah {
			t.Errorf("%s: skema menerima=%v, mau %v", k.nama, got, k.sah)
		}
	}
}
