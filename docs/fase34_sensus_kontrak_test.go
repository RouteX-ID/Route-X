package docs_test

import (
	"fmt"
	"sort"
	"testing"

	"github.com/NexGen-X/Route-X/docs"
	"go.yaml.in/yaml/v3"
)

// Fase 34 — MR-B: B-684/B-685/B-686/B-687 (Putaran Bersih #21,
// PB21-04…07). Sensus Fase 33 menutup nullable untuk 13 skema
// PUT, tetapi Putaran #21 membuktikan keluarga kontrak lebih
// lebar dari lingkupnya:
//
//   - B-687 (PB21-07): enumerator hanya mengikuti $ref langsung
//     pada operasi PUT — body inline/allOf/requestBody-$ref
//     lolos senyap (mutasi M5a/b/c PASS), dan nullable skema POST
//     penimpa keadaan tidak terjaga sama sekali (M8: mencabut
//     nullable SetPriceRequest.cached_input_per_1m_usd PASS
//     senyap).
//   - B-686 (PB21-06): 11 field himpunan-tertutup tanpa enum.
//   - B-685 (PB21-05): field berfungsi permukaan LLM tak
//     terdeklarasi.
//   - B-684 (PB21-04): field hantu CreateFilterRequest.enabled —
//     penguncinya perilaku di internal/admin
//     (TestB684CreateFilterEnabledDihormati); di sini field itu
//     ikut terklasifikasi nullable-nya.
//
// Berkas ini memperluas sensus dalam SATU sapuan:
//  1. Resolver bentuk body: requestBody operasi apa pun
//     diselesaikan mengikuti requestBody-$ref, schema-$ref, dan
//     komposisi allOf/anyOf/oneOf; skema inline dikembalikan
//     sebagai skema bernama-sintetis per operasi. Bentuk yang
//     tidak dikenal GAGAL — tidak pernah terlewat senyap.
//  2. Sensus nullable diperluas ke SEMUA metode tulis (POST+PUT)
//     pada path /api/: setiap skema yang melayani wajib
//     terklasifikasi (klasifikasiNullablePUT Fase 33 +
//     klasifikasiNullablePOST di bawah), himpunan properti sama
//     persis, flag cocok dua arah. Skema yang melayani PUT
//     memakai klasifikasi PUT-nya (satu klasifikasi per skema).
//  3. Sensus enum dua arah atas SEMUA skema komponen: setiap
//     enum yang terdeklarasi (properti, items, dan sub-properti
//     objek inline, dinyatakan dengan jalur titik) wajib sama
//     persis dengan tabel klasifikasiEnum, dan sebaliknya.
//  4. Pengunci B-685: field berfungsi permukaan LLM wajib
//     terdeklarasi, dan system Anthropic wajib menerima bentuk
//     array block teks selain string.

// ---------------------------------------------------------------------------
// Resolver bentuk body (B-687)
// ---------------------------------------------------------------------------

type dokumenSensus struct {
	Paths      map[string]map[string]yaml.Node `yaml:"paths"`
	Components struct {
		Schemas       map[string]yaml.Node `yaml:"schemas"`
		RequestBodies map[string]yaml.Node `yaml:"requestBodies"`
	} `yaml:"components"`
}

func muatDokumenSensus(t *testing.T) dokumenSensus {
	t.Helper()
	var doc dokumenSensus
	if err := yaml.Unmarshal(docs.OpenAPIYAML, &doc); err != nil {
		t.Fatalf("mengurai OpenAPI tertanam: %v", err)
	}
	return doc
}

// nodePeta membaca node sebagai peta string→node; nil bila bukan
// peta.
func nodePeta(n *yaml.Node) map[string]*yaml.Node {
	if n == nil || n.Kind != yaml.MappingNode {
		return nil
	}
	m := make(map[string]*yaml.Node, len(n.Content)/2)
	for i := 0; i+1 < len(n.Content); i += 2 {
		m[n.Content[i].Value] = n.Content[i+1]
	}
	return m
}

// skemaTerselesaikan adalah satu skema hasil penyelesaian body:
// bernama (komponen) atau inline per operasi.
type skemaTerselesaikan struct {
	nama string
	node *yaml.Node
}

// kumpulkanSkemaDariNodeSkema mengikuti $ref dan komposisi pada
// node skema, menambahkan skema bernama/inline ke hasil.
func (d dokumenSensus) kumpulkanSkemaDariNodeSkema(n *yaml.Node, namaInline string, hasil *[]skemaTerselesaikan, sudah map[string]bool) error {
	m := nodePeta(n)
	if m == nil {
		return fmt.Errorf("node skema bukan peta")
	}
	if ref, ok := m["$ref"]; ok {
		const awalan = "#/components/schemas/"
		if len(ref.Value) <= len(awalan) || ref.Value[:len(awalan)] != awalan {
			return fmt.Errorf("$ref skema tidak dikenal: %q", ref.Value)
		}
		nama := ref.Value[len(awalan):]
		target, ada := d.Components.Schemas[nama]
		if !ada {
			return fmt.Errorf("skema %q dirujuk tetapi tidak ada di components", nama)
		}
		if !sudah[nama] {
			sudah[nama] = true
			*hasil = append(*hasil, skemaTerselesaikan{nama: nama, node: &target})
		}
		return nil
	}
	komposisi := false
	for _, kunci := range []string{"allOf", "anyOf", "oneOf"} {
		sub, ok := m[kunci]
		if !ok {
			continue
		}
		komposisi = true
		if sub.Kind != yaml.SequenceNode {
			return fmt.Errorf("%s bukan daftar", kunci)
		}
		for _, el := range sub.Content {
			if err := d.kumpulkanSkemaDariNodeSkema(el, namaInline, hasil, sudah); err != nil {
				return err
			}
		}
	}
	if komposisi {
		return nil
	}
	if _, ok := m["properties"]; ok {
		// Skema inline: skema sungguhan tanpa nama komponen.
		if !sudah[namaInline] {
			sudah[namaInline] = true
			*hasil = append(*hasil, skemaTerselesaikan{nama: namaInline, node: n})
		}
		return nil
	}
	return fmt.Errorf("bentuk skema tidak dikenal (tanpa $ref/komposisi/properties)")
}

// selesaikanBodyOperasi menyelesaikan requestBody satu operasi
// (node operasi) menjadi himpunan skema yang dirujuknya.
func (d dokumenSensus) selesaikanBodyOperasi(op *yaml.Node, namaInline string) ([]skemaTerselesaikan, error) {
	m := nodePeta(op)
	rb, ok := m["requestBody"]
	if !ok {
		return nil, nil
	}
	rbm := nodePeta(rb)
	if rbm == nil {
		return nil, fmt.Errorf("requestBody bukan peta")
	}
	if ref, ok := rbm["$ref"]; ok {
		const awalan = "#/components/requestBodies/"
		if len(ref.Value) <= len(awalan) || ref.Value[:len(awalan)] != awalan {
			return nil, fmt.Errorf("$ref requestBody tidak dikenal: %q", ref.Value)
		}
		target, ada := d.Components.RequestBodies[ref.Value[len(awalan):]]
		if !ada {
			return nil, fmt.Errorf("requestBodies %q dirujuk tetapi tidak ada", ref.Value)
		}
		rbm = nodePeta(&target)
		if rbm == nil {
			return nil, fmt.Errorf("requestBodies %q bukan peta", ref.Value)
		}
	}
	konten := nodePeta(rbm["content"])
	if konten == nil {
		return nil, fmt.Errorf("requestBody tanpa content")
	}
	var hasil []skemaTerselesaikan
	sudah := map[string]bool{}
	for _, media := range konten {
		mm := nodePeta(media)
		sk, ok := mm["schema"]
		if !ok {
			continue
		}
		if err := d.kumpulkanSkemaDariNodeSkema(sk, namaInline, &hasil, sudah); err != nil {
			return nil, err
		}
	}
	return hasil, nil
}

// skemaMelayaniMetodeTulis mengenumerasi, untuk path berawalan
// awalanPath, semua skema yang menjadi body operasi POST/PUT —
// mengikuti resolver bentuk body (B-687).
func (d dokumenSensus) skemaMelayaniMetodeTulis(t *testing.T, awalanPath string) map[string]*yaml.Node {
	t.Helper()
	hasil := map[string]*yaml.Node{}
	jalan := make([]string, 0, len(d.Paths))
	for p := range d.Paths {
		jalan = append(jalan, p)
	}
	sort.Strings(jalan)
	for _, path := range jalan {
		if awalanPath != "" && (len(path) < len(awalanPath) || path[:len(awalanPath)] != awalanPath) {
			continue
		}
		for _, metode := range []string{"post", "put"} {
			op, ada := d.Paths[path][metode]
			if !ada {
				continue
			}
			namaInline := fmt.Sprintf("inline:%s %s", metode, path)
			skema2, err := d.selesaikanBodyOperasi(&op, namaInline)
			if err != nil {
				t.Fatalf("menyelesaikan body %s %s: %v — bentuk body tidak boleh lolos dari sensus (B-687)", metode, path, err)
			}
			for _, s := range skema2 {
				hasil[s.nama] = s.node
			}
		}
	}
	return hasil
}

// propertiSkema membaca peta properti→(nullable, ada) dari node
// skema komponen/inline.
func propertiSkema(t *testing.T, nama string, n *yaml.Node) map[string]bool {
	t.Helper()
	m := nodePeta(n)
	props := nodePeta(m["properties"])
	hasil := map[string]bool{}
	for namaProp, sub := range props {
		sm := nodePeta(sub)
		nullable := false
		if nv, ok := sm["nullable"]; ok {
			nullable = nv.Value == "true"
		}
		// Bentuk OpenAPI 3.1 (audit API02): null dinyatakan
		// type: [.., 'null'] atau anyOf ber-type null, bukan
		// nullable gaya 3.0. Klasifikasi semantiknya sama.
		if tv, ok := sm["type"]; ok && tv.Kind == yaml.SequenceNode {
			for _, el := range tv.Content {
				if el.Value == "null" {
					nullable = true
				}
			}
		}
		if av, ok := sm["anyOf"]; ok && av.Kind == yaml.SequenceNode {
			for _, el := range av.Content {
				if em := nodePeta(el); em != nil {
					if tv, ok := em["type"]; ok && tv.Value == "null" {
						nullable = true
					}
				}
			}
		}
		hasil[namaProp] = nullable
	}
	_ = nama
	return hasil
}

// periksaKlasifikasiNullable membandingkan satu skema terhadap
// tabel klasifikasinya: himpunan properti sama persis dan flag
// nullable cocok dua arah.
func periksaKlasifikasiNullable(t *testing.T, nama string, n *yaml.Node, klas map[string]bool) {
	t.Helper()
	props := propertiSkema(t, nama, n)
	for f, mau := range klas {
		punya, ada := props[f]
		if !ada {
			t.Errorf("%s.%s terklasifikasi tetapi tidak terdeklarasi di OpenAPI", nama, f)
			continue
		}
		if punya != mau {
			t.Errorf("%s.%s: nullable=%v, seharusnya %v (keadaan kolom/DTO; lihat tabel klasifikasi)", nama, f, punya, mau)
		}
	}
	for f := range props {
		if _, ada := klas[f]; !ada {
			t.Errorf("%s.%s terdeklarasi di OpenAPI tetapi belum terklasifikasi — tentukan keadaan nullable-nya secara sadar", nama, f)
		}
	}
}

// ---------------------------------------------------------------------------
// Sensus nullable semua metode tulis (B-687)
// ---------------------------------------------------------------------------

// klasifikasiNullablePOST: klasifikasi untuk skema yang HANYA
// melayani POST (skema yang juga melayani PUT memakai
// klasifikasiNullablePUT Fase 33 — satu klasifikasi per skema).
// Diturunkan dari DTO handler per skema: nullable:true hanya
// bila null bermakna nyata — field penunjuk (*T) yang nil-nya
// diteruskan sebagai keadaan (kolom NULL = tanpa batas/tanpa
// kedaluwarsa, atau bawaan terdefinisi pada create), bukan
// melebur "absen" atas kolom NOT NULL.
var klasifikasiNullablePOST = map[string]map[string]bool{
	// POST access/api-keys. Limit + expires_at: penunjuk,
	// nil → kolom NULL (tanpa batas / tanpa kedaluwarsa).
	"CreateAPIKeyRequest": {
		"name": false, "label": false, "owner_user_id": false,
		"live": false, "scopes": false,
		"rate_limit_rps": true, "rate_limit_rpm": true,
		"rate_limit_tpm": true, "rpm_limit": true, "tpm_limit": true,
		"daily_request_limit": true, "monthly_request_limit": true,
		"daily_token_limit": true, "monthly_token_limit": true,
		"ip_allowlist": false, "expires_at": true,
		"model_ids": false, "provider_ids": false,
		"allowed_models": false, "allowed_providers": false,
	},
	// Toggle×9: enabled wajib (required), null → 400
	// enabled_required — tanpa semantik null.
	"ToggleAPIKeyRequest":        {"enabled": false},
	"ToggleBudgetRequest":        {"enabled": false},
	"ToggleContentFilterRequest": {"enabled": false},
	"ToggleCredentialRequest":    {"enabled": false},
	"ToggleOAuthSessionRequest":  {"enabled": false},
	"ToggleProviderRequest":      {"enabled": false},
	"ToggleRateLimitRequest":     {"enabled": false},
	"ToggleRoutingRuleRequest":   {"enabled": false},
	"ToggleWebhookRequest":       {"enabled": false},
	// POST access/users: semua nilai polos.
	"CreateUserRequest": {
		"email": false, "name": false, "password": false,
		"must_change_password": false, "role": false,
	},
	"ForceResetPasswordRequest": {"temp_password": false},
	// POST automation/webhooks. enabled/max_retries/timeout_ms:
	// penunjuk *bool/*int, nil → bawaan pembuatan (dinyatakan
	// type [.., 'null'] sejak audit API02).
	"CreateWebhookRequest": {
		"name": false, "url": false, "events": false,
		"secret": false, "enabled": true, "max_retries": true,
		"timeout_ms": true,
		// Preset tujuan (migrasi 0032): kind string polos (kosong =
		// generic), bot_token string polos. config RawMessage:
		// absen/null sama-sama config kosong yang sah
		// (configKosong), jadi null bermakna nyata.
		"kind": false, "config": true, "bot_token": false,
	},
	// POST automation/webhooks/test-draft (audit API01): hanya
	// field tujuan; timeout_ms penunjuk nil → bawaan, config
	// null = kosong, sisanya string polos.
	"TestWebhookDraftRequest": {
		"kind": false, "config": true, "bot_token": false,
		"url": false, "secret": false, "timeout_ms": true,
	},
	// POST cli/configure: semua nilai polos.
	"CLIConfigureRequestDTO": {
		"tool_id": false, "mode": false, "target": false,
		"api_key": false, "gateway_url": false,
	},
	// POST gateway/bans. expires_at: *string, nil → tanpa
	// kedaluwarsa (kolom NULL).
	"CreateBanRequest": {
		"subject_kind": false, "subject": false, "reason": false,
		"expires_at": true,
	},
	// POST gateway/budgets: semua nilai polos (sama doktrin
	// UpdateBudgetRequest B-671).
	"CreateBudgetRequest": {
		"name": false, "scope": false, "scope_id": false,
		"period": false, "limit_usd": false, "max_spend_usd": false,
		"action_on_exceed": false, "action": false,
		"alert_threshold_pct": false, "alert_threshold": false,
	},
	"ResetBreakerRequest": {"provider_id": false, "model": false},
	// POST gateway/content-filters. max_request_bytes: *int64,
	// nil → kolom NULL (tanpa batas). enabled: *bool (B-684),
	// nil → bawaan aktif — keduanya bermakna, bukan hantu.
	"CreateFilterRequest": {
		"name": false, "description": false, "kind": false,
		"priority": false, "applies_to": false, "action": false,
		"pattern": false, "pattern_type": false,
		"case_sensitive": false, "max_eval_ms": false,
		"model_id": false, "provider_id": false,
		"max_request_bytes": true, "enabled": true,
	},
	// POST gateway/rate-limits: seluruh limit penunjuk, nil →
	// kolom NULL (tanpa batas) — sejajar UpdateRateLimitRequest.
	"CreateRateLimitRequest": {
		"scope": false, "scope_id": false,
		"requests_per_second": true, "requests_per_minute": true,
		"tokens_per_minute": true, "daily_request_limit": true,
		"monthly_request_limit": true, "daily_token_limit": true,
		"monthly_token_limit": true,
	},
	"SetRuleProvidersRequest": {"provider_ids": false, "weights": false},
	// POST system/cache/settings: null melebur absen (W6 #21),
	// tanpa semantik Clear.
	"CacheSettingsRequest": {"enabled": false, "ttl_seconds": false},
	"UpdateDomainRequestDTO": {
		"domain": false, "mode": false,
	},
	// POST egress-pools/provision/*. region: *string, nil →
	// wilayah bawaan provisioning.
	"ProvisionCloudflareRequest": {
		"account_id": false, "api_token": false,
		"gateway_id": false, "name": false, "collect_logs": false,
		"enable_cache": false, "region": true,
	},
	"ProvisionDenoRequest": {
		"access_token": false, "project_name": false,
		"name": false, "region": true,
	},
	// POST models mappings pricing (M8): cached_input adalah
	// Clear nyata (null → kolom cached NULL = ikuti harga
	// input); input/output tanpa semantik null.
	"SetPriceRequest": {
		"input_per_1m_usd": false, "output_per_1m_usd": false,
		"cached_input_per_1m_usd": true,
	},
	"AddModelAliasRequest": {"alias": false},
	// POST models/{id}/mappings (attach): null = bawaan repo
	// untuk priority/weight/enabled (W6 #21 — jujur create).
	"AttachProviderRequest": {
		"provider_id": false, "upstream_model": false,
		"priority": true, "weight": true, "enabled": true,
	},
	"SetCredentialStrategyRequest": {"strategy": false},
	// POST providers/{id}/credentials. expires_at: nil → tanpa
	// kedaluwarsa; egress_pool_id: nil → tanpa pool (B-398).
	"CreateCredentialRequest": {
		"label": false, "api_key": false, "expires_at": true,
		"egress_pool_id": true,
	},
	"AddProviderModelRequest": {"name": false},
	// POST providers/{id}/oauth/exchange. egress_pool_id:
	// *string, nil → tanpa pool.
	"ExchangeOAuthCodeRequest": {
		"code": false, "redirect_uri": false, "egress_pool_id": true,
	},
	"RefreshOAuthSessionRequest": {"session_id": false},
	"TestProviderModelRequest":   {"model": false},
	// Body inline operasi tulis /api/ (nama sintetis resolver).
	"inline:post /api/auth/login": {
		"email": false, "password": false,
	},
	"inline:post /api/auth/change-password": {
		"current_password": false, "new_password": false,
	},
	"inline:post /api/admin/system/backup/restore": {
		"file": false,
	},
	// POST system/reset-data (B-1676): kedua field wajib dan
	// divalidasi handler; null ditolak decoder ketat/validasi.
	"ResetDataRequest": {"scope": false, "confirmation": false},
	// POST gateway/routing-rules/simulate (D13): semua nilai
	// polos di simulasiRoutingReq — null melebur absen
	// (model_id null → "" → 400, capabilities null → tanpa
	// tuntutan, streaming/token null → false/0), tanpa
	// semantik penunjuk/Clear.
	"SimulasiRoutingRequest": {
		"model_id": false, "capabilities": false,
		"streaming": false, "input_tokens": false,
		"output_tokens": false,
	},
}

func TestFase34SensusNullableMetodeTulis(t *testing.T) {
	doc := muatDokumenSensus(t)
	melayani := doc.skemaMelayaniMetodeTulis(t, "/api/")

	// Setiap skema yang melayani POST/PUT /api/ wajib
	// terklasifikasi; setiap klasifikasi POST wajib masih
	// melayani (tidak basi). Klasifikasi PUT diperiksa dua arah
	// terhadap PUT oleh TestSensusNullableSkemaPUT Fase 33.
	for nama := range melayani {
		_, diPUT := klasifikasiNullablePUT[nama]
		_, diPOST := klasifikasiNullablePOST[nama]
		if !diPUT && !diPOST {
			t.Errorf("skema %s melayani metode tulis /api/ tetapi belum terklasifikasi "+
				"— klasifikasikan keadaan nullable tiap field-nya secara sadar", nama)
		}
		if diPUT && diPOST {
			t.Errorf("skema %s terklasifikasi di KEDUA tabel — satu klasifikasi per skema", nama)
		}
	}
	for nama := range klasifikasiNullablePOST {
		if _, ada := melayani[nama]; !ada {
			t.Errorf("klasifikasi POST %s basi: skema itu tidak (lagi) melayani metode tulis /api/", nama)
		}
	}

	namaSkema := make([]string, 0, len(melayani))
	for nama := range melayani {
		namaSkema = append(namaSkema, nama)
	}
	sort.Strings(namaSkema)
	for _, nama := range namaSkema {
		klas, ok := klasifikasiNullablePOST[nama]
		if !ok {
			klas = klasifikasiNullablePUT[nama]
		}
		periksaKlasifikasiNullable(t, nama, melayani[nama], klas)
	}
}

// TestFase34ResolverBentukBody mengunci kemampuan resolver
// (B-687) atas fixture sintetis: ketiga bentuk yang lolos senyap
// di Putaran #21 (M5a inline, M5b allOf, M5c requestBody-$ref)
// harus terselesaikan menjadi skema yang bisa diklasifikasi —
// dan himpunan skema PUT hasil resolver harus sama dengan
// enumerator lama Fase 33 pada spesifikasi nyata.
func TestFase34ResolverBentukBody(t *testing.T) {
	mentah := `
openapi: 3.0.0
info: {title: fixture, version: '1'}
paths:
  /inline:
    put:
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties:
                nama: {type: string, nullable: true}
  /gabungan:
    put:
      requestBody:
        content:
          application/json:
            schema:
              allOf:
                - $ref: '#/components/schemas/SkemaFixture'
  /rujukan-body:
    post:
      requestBody:
        $ref: '#/components/requestBodies/BodyFixture'
components:
  schemas:
    SkemaFixture:
      type: object
      properties:
        wajib: {type: string}
  requestBodies:
    BodyFixture:
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/SkemaFixture'
`
	var doc dokumenSensus
	if err := yaml.Unmarshal([]byte(mentah), &doc); err != nil {
		t.Fatalf("mengurai fixture: %v", err)
	}
	melayani := doc.skemaMelayaniMetodeTulis(t, "")
	for _, mau := range []string{"inline:put /inline", "SkemaFixture"} {
		if _, ada := melayani[mau]; !ada {
			t.Errorf("resolver tidak menemukan skema %q dari fixture bentuk body", mau)
		}
	}
	// Skema inline hasil resolver bisa diklasifikasi seperti
	// skema bernama.
	if node, ada := melayani["inline:put /inline"]; ada {
		periksaKlasifikasiNullable(t, "inline:put /inline", node,
			map[string]bool{"nama": true})
	}

	// Uji silang enumerasi pada spesifikasi nyata.
	nyata := muatDokumenSensus(t)
	dariResolver := map[string]bool{}
	for path, ops := range nyata.Paths {
		op, ada := ops["put"]
		if !ada {
			continue
		}
		skema2, err := nyata.selesaikanBodyOperasi(&op, "inline:put "+path)
		if err != nil {
			t.Fatalf("menyelesaikan PUT %s: %v", path, err)
		}
		for _, s := range skema2 {
			dariResolver[s.nama] = true
		}
	}
	var specLama specSensus
	if err := yaml.Unmarshal(docs.OpenAPIYAML, &specLama); err != nil {
		t.Fatalf("mengurai OpenAPI untuk enumerator lama: %v", err)
	}
	dariLama := skemaMelayaniPUT(t, specLama)
	for nama := range dariLama {
		if !dariResolver[nama] {
			t.Errorf("skema PUT %s ditemukan enumerator lama tetapi tidak oleh resolver baru", nama)
		}
	}
	for nama := range dariResolver {
		if !dariLama[nama] {
			t.Errorf("skema PUT %s ditemukan resolver baru tetapi tidak oleh enumerator lama", nama)
		}
	}
}

// ---------------------------------------------------------------------------
// Sensus enum (B-686)
// ---------------------------------------------------------------------------

// klasifikasiEnum: nama skema → jalur field → himpunan nilai sah.
// Jalur memakai "." untuk sub-properti objek inline dan "[]" untuk
// items array (mis. "events[]", "messages[].role"). Himpunan
// diturunkan dari sumber penegak tunggalnya: CHECK migrasi,
// katalog kode (webhooks.KnownEvents), atau penolakan eksplisit
// handler — sebagaimana dibuktikan Putaran #21 (W6 §3): enum yang
// terdeklarasi sebelum Fase 34 semuanya persis terhadap
// penegaknya, dan 11 field himpunan-tertutup belum menyatakannya.
var klasifikasiEnum = map[string]map[string][]string{
	"AnthropicErrorEnvelope": {
		"type": {"error"},
	},
	"ResetDataRequest": {
		// Penegak: penolakan eksplisit handler resetData
		// (internal/admin/reset.go) — lingkup di luar himpunan
		// ini menjawab 400 invalid_scope (B-1676).
		"scope": {"operasional", "pabrik"},
	},
	"AnthropicMessageRequest": {
		// Pengurai Anthropic menerima role system di dalam messages
		// dan mengangkatnya menjadi system prompt.
		"messages[].role":  {"user", "assistant", "system"},
		"system[].type":    {"text"},
		"tool_choice.type": {"auto", "any", "tool", "none"},
		"thinking.type":    {"enabled", "disabled", "adaptive"},
	},
	"ChatMessage": {
		"role": {"system", "user", "assistant", "tool"},
	},
	"CountTokensRequest": {
		// B-694 (Fase 35): system disamakan dengan pengurai
		// bersama /v1/messages — cabang array block teks
		// membawa enum type yang sama dengan
		// AnthropicMessageRequest.system[].type.
		"system[].type": {"text"},
		// B-710 (Fase 36): tool_choice/thinking ikut divalidasi
		// pengurai bersama yang sama, jadi enum penegaknya pun
		// sama dengan AnthropicMessageRequest.
		"tool_choice.type": {"auto", "any", "tool", "none"},
		"thinking.type":    {"enabled", "disabled", "adaptive"},
	},
	"ContentFilterDTO": {
		"kind":         {"blocked_pattern", "allowed_pattern", "model_restriction", "provider_restriction", "request_size", "moderation"},
		"applies_to":   {"request", "response", "both"},
		"action":       {"block", "warn"},
		"pattern_type": {"substring", "regex"},
	},
	"CreateFilterRequest": {
		"kind":         {"blocked_pattern", "allowed_pattern", "model_restriction", "provider_restriction", "request_size", "moderation"},
		"applies_to":   {"request", "response", "both"},
		"action":       {"block", "warn"},
		"pattern_type": {"substring", "regex"},
	},
	"UpdateContentFilterRequest": {
		"kind":         {"blocked_pattern", "allowed_pattern", "model_restriction", "provider_restriction", "request_size", "moderation"},
		"applies_to":   {"request", "response", "both"},
		"action":       {"block", "warn"},
		"pattern_type": {"substring", "regex"},
	},
	"CreateUserRequest": {
		"role": {"admin", "user"},
	},
	"TrafficRowDTO": {
		// requests_usage_source_valid (migrasi 0027, Fase 45):
		// penanda sumber usage hanya dua nilai non-NULL.
		"usage_source": {"upstream", "lantai"},
	},
	"TrafficDetailDTO": {
		// Sama seperti TrafficRowDTO — detail menanam row-nya.
		"usage_source": {"upstream", "lantai"},
	},
	"KuotaSesiResponseDTO": {
		// Fase kuota: himpunan status ditutup oleh konstanta
		// StatusKuota* di internal/admin/kuota.go — handler hanya
		// pernah mengisi DTO dari konstanta itu (dibuktikan uji
		// handler kuota_test.go per status).
		"status": {"ok", "tidak_ada_data", "token_kedaluwarsa", "akses_ditolak", "egress_tidak_tersedia", "gagal"},
	},
	"ResponsesObject": {
		// Objek yang sama dipakai respons non-streaming dan peristiwa
		// streaming: dua status pertama untuk jawaban akhir, dua
		// terakhir untuk objek yang sedang berjalan/gagal di aliran.
		"status": {"completed", "incomplete", "in_progress", "failed"},
	},
	// ResponsesRequest.reasoning.effort SENGAJA tidak terdaftar:
	// pengurai Responses menyalin nilainya apa adanya tanpa
	// validasi lokal, jadi himpunannya bukan himpunan tertutup
	// di pintu gateway.
	// --- B-686: himpunan tertutup yang kini dinyatakan ---
	"CreateProviderRequest": {
		// providers_kind_valid (migrasi).
		"kind": {"openai", "anthropic", "google", "openai_compatible", "custom"},
	},
	"CreateEgressRequest": {
		// egress_pool_kind_valid.
		"kind": {"http", "https", "socks5"},
	},
	"CreateRateLimitRequest": {
		// rate_limits_scope_valid.
		"scope": {"global", "api_key", "user", "provider", "model", "ip"},
	},
	"CreateBudgetRequest": {
		// budgets_scope_valid (tanpa ip — berbeda dari
		// rate-limit), budgets_period_valid, budgets_action_valid.
		"scope":            {"global", "api_key", "user", "provider", "model"},
		"period":           {"daily", "weekly", "monthly", "total"},
		"action_on_exceed": {"block", "warn"},
		"action":           {"block", "warn"},
	},
	"CreateBanRequest": {
		// bans_subject_kind_valid.
		"subject_kind": {"ip", "ip_range", "api_key", "user"},
	},
	"CreateRoutingRuleRequest": {
		// routing_rules_strategy_valid +
		// routing_rules_capabilities_known.
		"strategy":             {"priority", "round_robin", "weighted", "lowest_latency", "lowest_cost", "capability"},
		"match_capabilities[]": {"text", "vision", "reasoning", "tools", "embeddings"},
	},
	"CreateModelRequest": {
		// models_strategy_valid + models_capabilities_known.
		"routing_strategy": {"priority", "round_robin", "weighted", "lowest_latency", "lowest_cost", "capability"},
		"capabilities[]":   {"text", "vision", "reasoning", "tools", "embeddings"},
	},
	"SetCredentialStrategyRequest": {
		// providers_credential_strategy_valid.
		"strategy": {"round_robin", "priority"},
	},
	"UpdateUserRequest": {
		"role": {"admin", "user"},
		// users_status_valid — tetangga role yang sudah ber-enum
		// lebih dulu (B-686).
		"status": {"active", "disabled", "locked"},
	},
	"CreateWebhookRequest": {
		// webhooks.KnownEvents (WAJIB sama dengan CHECK
		// webhooks_events_known migrasi 0008).
		"events[]": {"*", "request.completed", "request.failed", "provider.unhealthy", "provider.recovered", "circuit.opened", "circuit.closed", "budget.threshold", "budget.exceeded", "ratelimit.exceeded", "content.blocked", "api_key.created", "api_key.revoked", "ban.created"},
		// webhooks.ValidKind (WAJIB sama dengan CHECK
		// webhooks_kind_valid migrasi 0032) + "" yang dipetakan
		// handler ke generic (audit API01).
		"kind": {"", "generic", "discord", "telegram", "slack"},
	},
	"TestWebhookDraftRequest": {
		// Sumber penegak yang sama dengan CreateWebhookRequest.kind.
		"kind": {"", "generic", "discord", "telegram", "slack"},
	},
	"WebhookDTO": {
		// Sumber penegak yang sama dengan CreateWebhookRequest.kind:
		// webhooks.ValidKind + CHECK webhooks_kind_valid migrasi 0032.
		"kind": {"generic", "discord", "telegram", "slack"},
	},
	"UpdateWebhookRequest": {
		"events[]": {"*", "request.completed", "request.failed", "provider.unhealthy", "provider.recovered", "circuit.opened", "circuit.closed", "budget.threshold", "budget.exceeded", "ratelimit.exceeded", "content.blocked", "api_key.created", "api_key.revoked", "ban.created"},
	},
	// --- D13: simulasi keputusan routing ---
	"SimulasiRoutingRequest": {
		// Penegak: penolakan eksplisit handler simulateRouting
		// terhadap kapabilitasSimulasi (upstream.CapVision/
		// CapTools/CapReasoning) — di luar himpunan ini 400
		// invalid_parameter; text selalu ikut, embeddings
		// permukaan lain.
		"capabilities[]": {"vision", "tools", "reasoning"},
	},
	"SimulasiRoutingDTO": {
		// strategi: konstanta router.Strategy* — Engine.Simulate
		// hanya mengembalikan strategi aturan yang Valid() atau
		// bawaan priority, jadi himpunannya tertutup enam nilai
		// yang sama dengan routing_rules_strategy_valid.
		"strategi": {"priority", "round_robin", "weighted", "lowest_latency", "lowest_cost", "capability"},
		// gugur[].alasan: konstanta router.AlasanGugur* —
		// saringan Selector.Simulate hanya menerbitkan enam
		// sebab ini.
		"gugur[].alasan": {"tidak_diizinkan_aturan", "streaming_tidak_didukung", "tools_tidak_didukung", "vision_tidak_didukung", "reasoning_tidak_didukung", "konteks_tidak_muat"},
		// catatan[]: konstanta catatan* di
		// internal/admin/simulasi_routing.go — handler hanya
		// mengisi DTO dari konstanta itu.
		"catatan[]": {"tanpa_kunci_dan_kebijakan", "kandidat_bersama_saja", "tanpa_breaker_dan_failover", "combo_tidak_disimulasikan", "weighted_satu_sampel", "round_robin_intipan_berikutnya", "biaya_basis_satuan", "model_nonaktif"},
	},
}

// kumpulkanEnum berjalan rekursif atas node skema dan mencatat
// setiap enum yang ditemukan dengan jalurnya. $ref tidak diikuti
// (skema bernama dinilai di tempatnya sendiri).
func kumpulkanEnum(n *yaml.Node, jalur string, hasil map[string][]string) {
	m := nodePeta(n)
	if m == nil {
		return
	}
	if e, ok := m["enum"]; ok && e.Kind == yaml.SequenceNode {
		nilai := make([]string, 0, len(e.Content))
		for _, v := range e.Content {
			nilai = append(nilai, v.Value)
		}
		hasil[jalur] = nilai
	}
	if props := nodePeta(m["properties"]); props != nil {
		for nama, sub := range props {
			j := nama
			if jalur != "" {
				j = jalur + "." + nama
			}
			kumpulkanEnum(sub, j, hasil)
		}
	}
	if items, ok := m["items"]; ok {
		kumpulkanEnum(items, jalur+"[]", hasil)
	}
	for _, kunci := range []string{"allOf", "anyOf", "oneOf"} {
		if sub, ok := m[kunci]; ok && sub.Kind == yaml.SequenceNode {
			for _, el := range sub.Content {
				kumpulkanEnum(el, jalur, hasil)
			}
		}
	}
}

func himpunanSama(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	sa := append([]string(nil), a...)
	sb := append([]string(nil), b...)
	sort.Strings(sa)
	sort.Strings(sb)
	for i := range sa {
		if sa[i] != sb[i] {
			return false
		}
	}
	return true
}

func TestFase34SensusEnum(t *testing.T) {
	doc := muatDokumenSensus(t)

	// Enumerasi mekanis SEMUA enum di semua skema komponen.
	temuan := map[string]map[string][]string{}
	namaSkema := make([]string, 0, len(doc.Components.Schemas))
	for nama := range doc.Components.Schemas {
		namaSkema = append(namaSkema, nama)
	}
	sort.Strings(namaSkema)
	for _, nama := range namaSkema {
		sk := doc.Components.Schemas[nama]
		perSkema := map[string][]string{}
		kumpulkanEnum(&sk, "", perSkema)
		if len(perSkema) > 0 {
			temuan[nama] = perSkema
		}
	}

	// Dua arah: temuan == klasifikasi, per skema per jalur.
	for nama, perSkema := range temuan {
		klas, ok := klasifikasiEnum[nama]
		if !ok {
			t.Errorf("skema %s mempunyai enum %v tetapi belum terklasifikasi — nyatakan sumber penegaknya secara sadar", nama, perSkema)
			continue
		}
		for jalur, nilai := range perSkema {
			mau, ada := klas[jalur]
			if !ada {
				t.Errorf("%s.%s: enum %v terdeklarasi tetapi belum terklasifikasi", nama, jalur, nilai)
				continue
			}
			if !himpunanSama(nilai, mau) {
				t.Errorf("%s.%s: enum kontrak %v, seharusnya %v (sumber penegak; lihat tabel klasifikasi)", nama, jalur, nilai, mau)
			}
		}
	}
	for nama, klas := range klasifikasiEnum {
		perSkema, ok := temuan[nama]
		if !ok {
			t.Errorf("klasifikasi enum %s basi: skema itu tidak menyatakan enum apa pun", nama)
			continue
		}
		for jalur := range klas {
			if _, ada := perSkema[jalur]; !ada {
				t.Errorf("%s.%s terklasifikasi tetapi tidak terdeklarasi di OpenAPI", nama, jalur)
			}
		}
	}
}

// ---------------------------------------------------------------------------
// Pengunci field LLM berfungsi (B-685)
// ---------------------------------------------------------------------------

// fieldBerfungsiLLM: field yang terbukti terbawa pengurai produksi
// (Putaran #21 W6-K2, probe decode atas bentuk kanonik) dan wajib
// terdeklarasi di kontrak.
var fieldBerfungsiLLM = map[string][]string{
	"AnthropicMessageRequest": {
		"top_p", "top_k", "stop_sequences", "tool_choice",
		"thinking", "metadata",
	},
	"ChatCompletionRequest": {"parallel_tool_calls"},
	"EmbeddingRequest":      {"dimensions", "encoding_format", "user"},
	// B-710 (Fase 36): field pesan Anthropic yang ikut terurai
	// & divalidasi pengurai bersama pada count_tokens walau tak
	// berpengaruh ke hitungan — wajib terdeklarasi juga.
	"CountTokensRequest": {
		"temperature", "top_p", "top_k", "stop_sequences",
		"tool_choice", "thinking", "metadata",
	},
}

func TestB685FieldLLMBerfungsiTerdeklarasi(t *testing.T) {
	doc := muatDokumenSensus(t)
	for nama, fields := range fieldBerfungsiLLM {
		sk, ada := doc.Components.Schemas[nama]
		if !ada {
			t.Fatalf("skema %s hilang dari OpenAPI", nama)
		}
		props := propertiSkema(t, nama, &sk)
		for _, f := range fields {
			if _, ok := props[f]; !ok {
				t.Errorf("%s.%s berfungsi di pengurai produksi tetapi tidak terdeklarasi di kontrak (B-685)", nama, f)
			}
		}
	}

	// system Anthropic: kontrak lama hanya menyatakan string,
	// padahal pengurai menerima array block teks juga (dan
	// menolak block non-teks). Wajib ada cabang array.
	sk := doc.Components.Schemas["AnthropicMessageRequest"]
	sys := nodePeta(nodePeta(&sk)["properties"])["system"]
	sysM := nodePeta(sys)
	adaArray := false
	for _, kunci := range []string{"oneOf", "anyOf"} {
		if sub, ok := sysM[kunci]; ok && sub.Kind == yaml.SequenceNode {
			for _, el := range sub.Content {
				if tm := nodePeta(el); tm != nil && tm["type"] != nil && tm["type"].Value == "array" {
					adaArray = true
				}
			}
		}
	}
	if sysM["type"] != nil && sysM["type"].Value == "array" {
		adaArray = true
	}
	if !adaArray {
		t.Errorf("AnthropicMessageRequest.system tidak menyatakan bentuk array block teks yang diterima pengurai (B-685)")
	}
}
