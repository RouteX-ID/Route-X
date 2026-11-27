package docs_test

import (
	"sort"
	"testing"

	"github.com/NexGen-X/Route-X/docs"
	"go.yaml.in/yaml/v3"
)

// Fase 33 — MR-A: B-675/B-676/B-677/B-678 (Putaran Bersih #20,
// PB20-01…04). Pengunci ini MENGGANTIKAN daftar-keras B-671
// (Fase 32) dengan SENSUS MEKANIS, sesuai keputusan induk:
// perbaikan B-671 hanya membersihkan dua skema bernama dan
// penguncinya yang berbentuk daftar-keras 13 field secara
// struktural tidak bisa melihat residu di skema lain — terbukti
// di Putaran #20 masih ada 19 field NOT NULL ber-nullable keliru
// di 7 skema PUT lain, 3 field Clear-bermakna tanpa nullable,
// 1 field tak terdeklarasi (secret webhook), dan 1 field hantu.
//
// Sensus ini:
//  1. Mengenumerasi MEKANIS semua skema yang melayani operasi
//     PUT dari `paths` spesifikasi tertanam yang benar-benar
//     disajikan (docs.OpenAPIYAML) — bukan daftar nama skema.
//  2. Mengharuskan himpunan skema itu SAMA PERSIS dengan tabel
//     klasifikasi di bawah: skema PUT baru tanpa klasifikasi
//     GAGAL, klasifikasi basi tanpa skema juga GAGAL.
//  3. Untuk tiap skema, mengharuskan himpunan propertinya SAMA
//     PERSIS dengan klasifikasi, dan flag `nullable` tiap field
//     cocok dengan keadaan semantiknya (kolom DB + DTO handler,
//     sebagaimana dibuktikan dinamis Putaran #20 dari skema DB
//     hidup 26 migrasi × DTO × probe HTTP+SQL):
//     nullable:true HANYA sah bila null bermakna nyata di
//     handler — kolom nullable dengan semantik Clear
//     (fieldNullable/Opt: rate-limit, egress, metadata Clear,
//     pipeline combo, display_name) atau kolom nullable polos.
//     Field NOT NULL (penunjuk/nilai polos; null melebur
//     "absen" dan sendirian ditolak 400 jujur) TIDAK boleh
//     menyatakan nullable — kontrak yang menyatakannya
//     mengundang null yang lalu terabaikan senyap.
//
// Konsekuensinya mutasi flag nullable pada field MANA PUN di
// skema PUT mana pun — termasuk di luar daftar lama B-671 —
// tertangkap, dan field/skema baru tidak bisa lolos tanpa
// klasifikasi sadar.

// klasifikasiNullablePUT: nama skema → nama field → nullable
// yang seharusnya. false = tidak boleh menyatakan nullable:true
// (flag absen atau false keduanya diterima sebagai false).
var klasifikasiNullablePUT = map[string]map[string]bool{
	// PUT egress-pools/{id}. region: kolom nullable + Clear
	// (B-659). enabled/weight: NOT NULL (PB20-01).
	"CreateEgressRequest": {
		"name": false, "description": false, "kind": false,
		"proxy_url": false, "enabled": false, "weight": false,
		"region": true,
	},
	// PUT models/{id}. family/context_window/max_output_tokens/
	// routing_strategy: Clear sah (kolom nullable). enabled/
	// routing_priority: NOT NULL (PB20-01).
	"CreateModelRequest": {
		"model_id": false, "display_name": false,
		"family": true, "capabilities": false,
		"context_window": true, "max_output_tokens": true,
		"enabled": false, "routing_priority": false,
		"routing_strategy": true,
	},
	// PUT providers/{id}. rate_limit_rpm/tpm, max_concurrent,
	// egress_pool_id: Clear sah. enabled/priority/weight/
	// timeout_ms/max_retries: NOT NULL (PB20-01). metadata:
	// tanpa flag — null dinormalkan Clear ke {} oleh handler
	// (B-647) dan deskripsi "nilai JSON bebas" membacanya
	// mencakup null (catatan abu-abu W6 #20, dipertahankan).
	"CreateProviderRequest": {
		"name": false, "display_name": false, "kind": false,
		"base_url": false, "enabled": false, "priority": false,
		"weight": false, "timeout_ms": false, "max_retries": false,
		"rate_limit_rpm": true, "rate_limit_tpm": true,
		"max_concurrent": true, "egress_pool_id": true,
		"metadata": false,
		// system_as_user: kolom boolean NOT NULL (B-1267),
		// mengikuti enabled — null bukan Clear.
		"system_as_user": false,
	},
	// PUT routing-rules/{id}. match_model_id/match_api_key_id/
	// virtual_alias: Clear sah; pipeline: null = perintah
	// Clear pipeline combo (B-676). max_attempts/backoff_ms/
	// failure_threshold/open_duration_ms/half_open_probes/
	// enabled: NOT NULL (PB20-01).
	"CreateRoutingRuleRequest": {
		"name": false, "description": false, "strategy": false,
		"priority": false, "match_model_id": true,
		"match_api_key_id": true, "match_capabilities": false,
		"max_attempts": false, "backoff_ms": false,
		"failure_threshold": false, "open_duration_ms": false,
		"half_open_probes": false, "enabled": false,
		"provider_ids": false, "weights": false,
		"pipeline": true, "virtual_alias": true,
	},
	// PUT system/settings/{key}: tidak ada semantik null.
	"PutSettingRequest": {
		"value": false, "description": false,
	},
	// PUT access/api-keys/{id}/allowed: daftar id; null tak
	// bermakna.
	"SetAllowedAPIKeyRequest": {
		"model_ids": false, "provider_ids": false,
		"allowed_models": false, "allowed_providers": false,
	},
	// PUT .../credentials/{cred_id}/egress-pool: null = lepas
	// ikatan pool (B-398) — Clear sah.
	"SetCredentialEgressPoolRequest": {
		"egress_pool_id": true,
	},
	// PUT access/api-keys/{id}. Seluruh limit + expires_at:
	// Clear sah (B-646). name/label (alias): NOT NULL
	// (PB20-01). ip_allowlist: tanpa semantik null.
	"UpdateAPIKeyRequest": {
		"name": false, "label": false,
		"rate_limit_rps": true, "rate_limit_rpm": true,
		"rate_limit_tpm": true, "rpm_limit": true,
		"tpm_limit": true, "daily_request_limit": true,
		"monthly_request_limit": true, "daily_token_limit": true,
		"monthly_token_limit": true, "ip_allowlist": false,
		"expires_at": true,
	},
	// PUT gateway/budgets/{id}: seluruhnya NOT NULL (B-671).
	"UpdateBudgetRequest": {
		"name": false, "limit_usd": false, "max_spend_usd": false,
		"action_on_exceed": false, "action": false,
		"alert_threshold_pct": false, "alert_threshold": false,
		"enabled": false,
	},
	// PUT gateway/content-filters/{id}. max_request_bytes
	// (B-657), pattern_type (B-676), model_id, provider_id:
	// Clear sah. enabled: NOT NULL (PB20-01). description/
	// pattern: null tak bermakna (B-418).
	"UpdateContentFilterRequest": {
		"name": false, "description": false, "kind": false,
		"priority": false, "applies_to": false, "action": false,
		"pattern": false, "pattern_type": true,
		"case_sensitive": false, "max_eval_ms": false,
		"max_request_bytes": true, "enabled": false,
		"model_id": true, "provider_id": true,
	},
	// PUT gateway/rate-limits/{id}. Seluruh limit: Clear sah
	// (B-645). enabled: NOT NULL (PB20-01).
	"UpdateRateLimitRequest": {
		"requests_per_second": true, "requests_per_minute": true,
		"tokens_per_minute": true, "daily_request_limit": true,
		"monthly_request_limit": true, "daily_token_limit": true,
		"monthly_token_limit": true, "enabled": false,
	},
	// PUT access/users/{id}. name → display_name: Clear sah
	// (B-663/B-676). status/role: NOT NULL.
	"UpdateUserRequest": {
		"name": true, "status": false, "role": false,
	},
	// PUT automation/webhooks/{id}: seluruhnya NOT NULL
	// (B-671). secret WAJIB terdeklarasi (B-677): PUT secret
	// merotasi ciphertext; write-only, null tak bermakna.
	"UpdateWebhookRequest": {
		"name": false, "url": false, "events": false,
		"secret": false, "enabled": false, "max_retries": false,
		"timeout_ms": false,
		// Preset tujuan (migrasi 0032): config *json.RawMessage dan
		// bot_token *string — nil berarti tidak disebut, null tak
		// bermakna, sama seperti secret.
		"config": false, "bot_token": false,
	},
}

type specSensus struct {
	Paths      map[string]map[string]yaml.Node `yaml:"paths"`
	Components struct {
		Schemas map[string]struct {
			Properties map[string]struct {
				Nullable *bool `yaml:"nullable"`
			} `yaml:"properties"`
		} `yaml:"schemas"`
	} `yaml:"components"`
}

// skemaMelayaniPUT mengenumerasi mekanis nama skema yang menjadi
// requestBody operasi PUT mana pun di spesifikasi.
func skemaMelayaniPUT(t *testing.T, spec specSensus) map[string]bool {
	t.Helper()
	hasil := map[string]bool{}
	for path, ops := range spec.Paths {
		nodePUT, ada := ops["put"]
		if !ada {
			continue
		}
		var op struct {
			RequestBody struct {
				Content map[string]struct {
					Schema struct {
						Ref string `yaml:"$ref"`
					} `yaml:"schema"`
				} `yaml:"content"`
			} `yaml:"requestBody"`
		}
		if err := nodePUT.Decode(&op); err != nil {
			t.Fatalf("mengurai operasi PUT %s: %v", path, err)
		}
		for _, media := range op.RequestBody.Content {
			ref := media.Schema.Ref
			const awalan = "#/components/schemas/"
			if len(ref) > len(awalan) && ref[:len(awalan)] == awalan {
				hasil[ref[len(awalan):]] = true
			}
		}
	}
	return hasil
}

func TestSensusNullableSkemaPUT(t *testing.T) {
	var spec specSensus
	if err := yaml.Unmarshal(docs.OpenAPIYAML, &spec); err != nil {
		t.Fatalf("mengurai OpenAPI tertanam: %v", err)
	}

	melayani := skemaMelayaniPUT(t, spec)

	// (2) Himpunan skema PUT == himpunan klasifikasi, dua arah.
	for nama := range melayani {
		if _, ok := klasifikasiNullablePUT[nama]; !ok {
			t.Errorf("skema %s melayani PUT tetapi belum terklasifikasi "+
				"— klasifikasikan keadaan nullable tiap field-nya secara sadar", nama)
		}
	}
	for nama := range klasifikasiNullablePUT {
		if !melayani[nama] {
			t.Errorf("klasifikasi %s basi: skema itu tidak (lagi) melayani PUT", nama)
		}
	}

	// (3) Per skema: himpunan properti sama persis + flag cocok.
	namaSkema := make([]string, 0, len(klasifikasiNullablePUT))
	for nama := range klasifikasiNullablePUT {
		namaSkema = append(namaSkema, nama)
	}
	sort.Strings(namaSkema)
	for _, nama := range namaSkema {
		klas := klasifikasiNullablePUT[nama]
		skema, ok := spec.Components.Schemas[nama]
		if !ok {
			t.Errorf("skema %s hilang dari components OpenAPI", nama)
			continue
		}
		for f, mau := range klas {
			prop, ada := skema.Properties[f]
			if !ada {
				t.Errorf("%s.%s terklasifikasi tetapi tidak terdeklarasi di OpenAPI", nama, f)
				continue
			}
			punya := prop.Nullable != nil && *prop.Nullable
			if punya != mau {
				t.Errorf("%s.%s: nullable=%v, seharusnya %v "+
					"(keadaan kolom/DTO; lihat tabel klasifikasi)", nama, f, punya, mau)
			}
		}
		for f := range skema.Properties {
			if _, ada := klas[f]; !ada {
				t.Errorf("%s.%s terdeklarasi di OpenAPI tetapi belum terklasifikasi "+
					"— tentukan keadaan nullable-nya secara sadar", nama, f)
			}
		}
	}
}

// TestB678AttachTanpaFieldHantu mengunci B-678: AttachProviderRequest
// tidak boleh lagi mendeklarasikan `timeout_ms` — field itu diterima
// 201 tetapi tidak diteruskan ke params/kolom/DTO mana pun, nilainya
// hilang senyap. (Attach adalah POST, di luar sensus PUT di atas.)
func TestB678AttachTanpaFieldHantu(t *testing.T) {
	var spec specSensus
	if err := yaml.Unmarshal(docs.OpenAPIYAML, &spec); err != nil {
		t.Fatalf("mengurai OpenAPI tertanam: %v", err)
	}
	skema, ok := spec.Components.Schemas["AttachProviderRequest"]
	if !ok {
		t.Fatalf("skema AttachProviderRequest hilang dari OpenAPI")
	}
	if _, ada := skema.Properties["timeout_ms"]; ada {
		t.Errorf("AttachProviderRequest.timeout_ms masih terdeklarasi — " +
			"field hantu B-678: diterima tetapi tidak disimpan di mana pun")
	}
}
