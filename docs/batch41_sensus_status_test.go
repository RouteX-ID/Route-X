package docs_test

import (
	"strings"
	"testing"
)

// Batch #41 — pengunci deklarasi status OpenAPI terhadap emisi
// nyata hasil Putaran Bersih #41 (sensus emisi vs deklarasi).
// Sensus B-693 menjaga FIELD skema respons; berkas ini menjaga
// KUNCI STATUS per operasi untuk keluarga yang terbukti menyimpang:
// emisi yang tak terdeklarasi ditambahkan (B-1474…B-1479) dan —
// di TestB1480… lanjutan batch ini — deklarasi mati yang dihapus.
// Pemeriksaan mekanis dua arah: kunci wajib ada, dan untuk
// keluarga 500 himpunan pengecualiannya persis yang terbukti
// tak bisa menerbitkan 500.

// refResponsOperasi mengembalikan nilai $ref komponen respons
// satu status operasi ("" bila responsnya inline).
func refResponsOperasi(t *testing.T, doc dokumen35, path, metode, status string) string {
	t.Helper()
	resp := responsOperasi(t, doc, path, metode)
	node, ada := resp[status]
	if !ada {
		t.Fatalf("%s %s: status %s tidak terdeklarasi", metode, path, status)
	}
	m := nodePeta(node)
	if m == nil {
		return ""
	}
	if ref, ok := m["$ref"]; ok {
		return ref.Value
	}
	return ""
}

func wajibStatus(t *testing.T, doc dokumen35, kasus map[string][]string, status string) {
	t.Helper()
	for path, metode := range kasus {
		for _, m := range metode {
			resp := responsOperasi(t, doc, path, m)
			if _, ada := resp[status]; !ada {
				t.Errorf("%s %s: status %s dipancarkan handler tetapi tidak terdeklarasi", m, path, status)
			}
		}
	}
}

// B-1474 (K41-01): 500 internal_error terbit di hampir seluruh
// permukaan admin lewat cabang default mapRepoError +
// gagalInternal, tetapi pola deklarasi admin tak mencantumkannya.
// Semua operasi /api/admin/* wajib mendeklarasikan 500 KECUALI
// lima non-anggota yang terbukti tak punya jalur 500:
// reference-catalog (tertampung kunci default), GET domain
// (galat ditelan → 200), GET cache (cabang InternalError tak
// tercapai), GET jobs dan GET diagnostics system (tanpa jalur
// galat).
func TestB1474Keluarga500AdminTerdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	pengecualian := map[string]bool{
		"get /api/admin/upstreams/models/pricing/reference-catalog": true,
		"get /api/admin/system/domain":                              true,
		"get /api/admin/system/cache":                               true,
		"get /api/admin/system/jobs":                                true,
		"get /api/admin/system/diagnostics":                         true,
	}
	jumlah := 0
	for path, item := range doc.Paths {
		if !strings.HasPrefix(path, "/api/admin/") {
			continue
		}
		for metode := range item {
			jumlah++
			resp := responsOperasi(t, doc, path, metode)
			_, ada := resp["500"]
			if pengecualian[metode+" "+path] {
				if ada {
					t.Errorf("%s %s: 500 terdeklarasi padahal terbukti tak punya jalur emisi 500 (B-1474)", metode, path)
				}
				continue
			}
			if !ada {
				t.Errorf("%s %s: 500 dipancarkan (mapRepoError/gagalInternal) tetapi tidak terdeklarasi (B-1474)", metode, path)
			}
		}
	}
	// 142 sejak fitur Preset Tujuan Webhook: POST
	// /api/admin/automation/webhooks/test-draft.
	// 143 sejak D13: POST
	// /api/admin/gateway/routing-rules/simulate (500 terdeklarasi,
	// bukan pengecualian — mapRepoError/gagalInternal handler-nya).
	if jumlah != 143 {
		t.Errorf("jumlah operasi admin terurai = %d, mau 143 — tabel pengecualian B-1474 perlu ditinjau", jumlah)
	}
}

// B-1475 (K41-02): parameter query yang terdokumentasi (cursor,
// window, source, filter, sort) divalidasi dan ditolak 400
// invalid_parameter/constraint_violation pada operasi GET ini.
func TestB1475Keluarga400QueryTerdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	wajibStatus(t, doc, map[string][]string{
		"/api/admin/observability/summary":                                  {"get"},
		"/api/admin/observability/series":                                   {"get"},
		"/api/admin/observability/breakdown":                                {"get"},
		"/api/admin/summary":                                                {"get"},
		"/api/admin/requests":                                               {"get"},
		"/api/admin/upstreams/providers":                                    {"get"},
		"/api/admin/upstreams/providers/{id}/health-checks":                 {"get"},
		"/api/admin/upstreams/models/mappings/{mapping_id}/pricing/history": {"get"},
		"/api/admin/access/api-keys":                                        {"get"},
		"/api/admin/access/users":                                           {"get"},
		"/api/admin/gateway/routing-rules":                                  {"get"},
		"/api/admin/gateway/rate-limits":                                    {"get"},
		"/api/admin/gateway/budgets":                                        {"get"},
		"/api/admin/gateway/content-filters":                                {"get"},
		"/api/admin/system/audit-logs":                                      {"get"},
	}, "400")
}

// B-1476 (K41-03, perincian B-1473): helper bersama tidakTersedia
// menerbitkan 503 berkode khusus dependensi pada 12 operasi ini;
// deklarasinya menunjuk komponen bersama 503DependencyUnavailable
// yang daftar kodenya tertutup dan memuat kedelapan kode keluarga.
// Operasi ke-12 sejak D13: POST routing-rules/simulate
// (simulasi_tidak_tersedia).
func TestB1476Keluarga503TidakTersediaTerdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	kasus := map[string][]string{
		"/api/admin/upstreams/providers/{id}/oauth/exchange": {"post"},
		"/api/admin/upstreams/providers/{id}/oauth/refresh":  {"post"},
		"/api/admin/upstreams/providers/{id}/probe":          {"post"},
		"/api/admin/upstreams/providers/{id}/test-model":     {"post"},
		"/api/admin/cli/detected":                            {"get"},
		"/api/admin/cli/configure":                           {"post"},
		"/api/admin/cli/env-export":                          {"get"},
		"/api/admin/automation/webhooks/{id}/test":           {"post"},
		"/api/admin/gateway/circuit-breakers/reset":          {"post"},
		"/api/admin/system/jobs/{name}/run":                  {"post"},
		"/api/admin/system/cache/settings":                   {"post"},
		"/api/admin/gateway/routing-rules/simulate":          {"post"},
	}
	for path, metode := range kasus {
		for _, m := range metode {
			if ref := refResponsOperasi(t, doc, path, m, "503"); ref != "#/components/responses/503DependencyUnavailable" {
				t.Errorf("%s %s: 503 ber-$ref %q, mau komponen 503DependencyUnavailable (B-1476)", m, path, ref)
			}
		}
	}
	komp, ada := doc.Components.Responses["503DependencyUnavailable"]
	if !ada {
		t.Fatal("komponen 503DependencyUnavailable tidak ada")
	}
	desk := nodePeta(&komp)["description"].Value
	for _, kode := range []string{"oauth_unavailable", "factory_unavailable", "cli_manager_unavailable", "dispatcher_unavailable", "breaker_unavailable", "supervisor_unavailable", "cache_unavailable", "simulasi_tidak_tersedia"} {
		if !strings.Contains(desk, kode) {
			t.Errorf("deskripsi 503DependencyUnavailable tidak menyebut code %q (B-1476)", kode)
		}
	}
}

// B-1477 (K41-04): GET quota — prosa operasi sudah menyebut 503
// oauth_unavailable + 500, kunci responses kini menyatakannya juga.
func TestB1477Kuota503Dan500Terdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	const path = "/api/admin/upstreams/providers/{id}/oauth/sessions/{session_id}/quota"
	if ref := refResponsOperasi(t, doc, path, "get", "503"); ref != "#/components/responses/503DependencyUnavailable" {
		t.Errorf("GET quota: 503 ber-$ref %q, mau 503DependencyUnavailable (B-1477)", ref)
	}
	if ref := refResponsOperasi(t, doc, path, "get", "500"); ref != "#/components/responses/500InternalError" {
		t.Errorf("GET quota: 500 ber-$ref %q, mau 500InternalError (B-1477)", ref)
	}
}

// B-1478 (K41-05): 502 kegagalan hulu lewat gagalHulu pada 7
// operasi admin yang memanggil hulu nyata; komponen bersama
// 502UpstreamFailure memuat ketujuh kode keluarga.
func TestB1478Keluarga502HuluTerdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	kasus := map[string][]string{
		"/api/admin/upstreams/providers/{id}/probe":              {"post"},
		"/api/admin/upstreams/providers/{id}/test-model":         {"post"},
		"/api/admin/upstreams/providers/{id}/sync-models":        {"post"},
		"/api/admin/upstreams/providers/{id}/oauth/exchange":     {"post"},
		"/api/admin/upstreams/providers/{id}/oauth/refresh":      {"post"},
		"/api/admin/upstreams/egress-pools/provision/cloudflare": {"post"},
		"/api/admin/upstreams/egress-pools/provision/deno":       {"post"},
	}
	for path, metode := range kasus {
		for _, m := range metode {
			if ref := refResponsOperasi(t, doc, path, m, "502"); ref != "#/components/responses/502UpstreamFailure" {
				t.Errorf("%s %s: 502 ber-$ref %q, mau komponen 502UpstreamFailure (B-1478)", m, path, ref)
			}
		}
	}
	komp, ada := doc.Components.Responses["502UpstreamFailure"]
	if !ada {
		t.Fatal("komponen 502UpstreamFailure tidak ada")
	}
	desk := nodePeta(&komp)["description"].Value
	for _, kode := range []string{"adapter_error", "upstream_error", "upstream_unreachable", "oauth_exchange_failed", "refresh_failed", "cloudflare_provision_failed", "deno_provision_failed"} {
		if !strings.Contains(desk, kode) {
			t.Errorf("deskripsi 502UpstreamFailure tidak menyebut code %q (B-1478)", kode)
		}
	}
}

// B-1479 (K41-06): pengenal cacat pada operasi berpenjaga idOK
// yang absen menjawab 400 (cast UUID 22P02 → ErrInvalidReference,
// atau invalid_id dari ParseInt), bukan 404 yang dijanjikan.
func TestB1479Keluarga400PengenalTerdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	wajibStatus(t, doc, map[string][]string{
		"/api/admin/requests/{id}":                         {"get"},
		"/api/admin/requests/{id}/events":                  {"get"},
		"/api/admin/requests/{id}/payload":                 {"get"},
		"/api/admin/upstreams/models/{id}/aliases/{alias}": {"delete"},
		"/api/admin/access/api-keys/{id}":                  {"get"},
		"/api/admin/access/api-keys/{id}/allowed":          {"get"},
		"/api/admin/automation/webhooks/{id}":              {"get", "delete"},
		"/api/admin/automation/webhooks/{id}/deliveries":   {"get"},
		"/api/admin/automation/deliveries/{delivery_id}":   {"get"},
	}, "400")
}

// ---------------------------------------------------------------------------
// U2 — operasi tunggal (B-1480…B-1499)
// ---------------------------------------------------------------------------

// deskripsiResponsOperasi mengembalikan teks description respons
// satu status operasi, mengikuti $ref komponen bila ada.
func deskripsiResponsOperasi(t *testing.T, doc dokumen35, path, metode, status string) string {
	t.Helper()
	resp := responsOperasi(t, doc, path, metode)
	node, ada := resp[status]
	if !ada {
		t.Fatalf("%s %s: status %s tidak terdeklarasi", metode, path, status)
	}
	m := nodePeta(node)
	if ref, ok := m["$ref"]; ok {
		const awalan = "#/components/responses/"
		target, ada := doc.Components.Responses[strings.TrimPrefix(ref.Value, awalan)]
		if !ada {
			t.Fatalf("%s %s %s: komponen %q tidak ada", metode, path, status, ref.Value)
		}
		m = nodePeta(&target)
	}
	if d := m["description"]; d != nil {
		return d.Value
	}
	return ""
}

func dilarangStatus(t *testing.T, doc dokumen35, kasus map[string][]string, status string) {
	t.Helper()
	for path, metode := range kasus {
		for _, m := range metode {
			resp := responsOperasi(t, doc, path, m)
			if _, ada := resp[status]; ada {
				t.Errorf("%s %s: status %s terdeklarasi padahal terbukti tak pernah terbit", m, path, status)
			}
		}
	}
}

// B-1480 (K41-07): deklarasi templat auth yang tak pernah terbit
// dihapus; emisi tetangga yang hidup tetap terdeklarasi.
func TestB1480TemplatAuthMatiDihapus(t *testing.T) {
	doc := muatDokumen35(t)
	dilarangStatus(t, doc, map[string][]string{"/api/auth/login": {"post"}}, "403")
	dilarangStatus(t, doc, map[string][]string{"/api/auth/logout": {"post"}}, "429")
	dilarangStatus(t, doc, map[string][]string{"/api/auth/me": {"get"}}, "403")
	dilarangStatus(t, doc, map[string][]string{"/api/auth/me": {"get"}}, "429")
	wajibStatus(t, doc, map[string][]string{"/api/auth/login": {"post"}}, "429")
	wajibStatus(t, doc, map[string][]string{"/api/auth/logout": {"post"}}, "403")
}

// B-1481 (K41-08): 409 pada operasi PUT tak pernah terbit —
// pernyataan UPDATE-nya tak menyentuh kolom berindeks unik mana pun.
// B-1547 memperbarui kunci ini: PUT users/{id} dan PUT settings/{key}
// kini SUNGGUH menerbitkan 409 konflik-keadaan dari handler
// (self_demote_forbidden/self_disable_forbidden/last_admin_forbidden
// dan reserved_setting), jadi keduanya keluar dari daftar larangan
// dan justru wajib terdeklarasi (lihat b1547_openapi_test.go).
// Lima operasi lain tetap dilarang.
func TestB1481KonflikPUTMatiDihapus(t *testing.T) {
	doc := muatDokumen35(t)
	dilarangStatus(t, doc, map[string][]string{
		"/api/admin/upstreams/providers/{id}/credentials/{cred_id}/egress-pool": {"put"},
		"/api/admin/access/api-keys/{id}":                                       {"put"},
		"/api/admin/access/api-keys/{id}/allowed":                               {"put"},
		"/api/admin/gateway/rate-limits/{id}":                                   {"put"},
		"/api/admin/gateway/budgets/{id}":                                       {"put"},
	}, "409")
}

// B-1482 (K41-09): 400 pada operasi tanpa pembaca body tak pernah
// terbit. Anggota nyata 8 — DELETE system/domain terbukti memang
// tidak pernah mendeklarasikan 400 (koreksi atas tabel sensus).
func TestB1482BadRequestTanpaBodyMatiDihapus(t *testing.T) {
	doc := muatDokumen35(t)
	dilarangStatus(t, doc, map[string][]string{
		"/api/admin/upstreams/providers/{id}/probe":    {"post"},
		"/api/admin/access/users/{id}/revoke-sessions": {"post"},
		"/api/admin/access/users/{id}/unlock":          {"post"},
		"/api/admin/access/sessions/revoke-all":        {"post"},
		"/api/admin/gateway/budgets/{id}/reset":        {"post"},
		"/api/admin/gateway/bans/{id}/lift":            {"post"},
		"/api/admin/system/jobs/{name}/run":            {"post"},
		"/api/admin/system/cache/flush":                {"post"},
	}, "400")
}

// B-1483 (K41-10): GET events memakai Query (bukan QueryRow) —
// ID tak ada menjawab 200 daftar kosong, 404 tak pernah terbit.
func TestB1483Events404MatiDihapus(t *testing.T) {
	doc := muatDokumen35(t)
	dilarangStatus(t, doc, map[string][]string{"/api/admin/requests/{id}/events": {"get"}}, "404")
}

// B-1484 (K41-11): sync-models menerbitkan 409
// provider_credentials_inactive untuk provider tanpa kredensial aktif.
func TestB1484SyncModels409Terdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	desk := deskripsiResponsOperasi(t, doc, "/api/admin/upstreams/providers/{id}/sync-models", "post", "409")
	if !strings.Contains(desk, "provider_credentials_inactive") {
		t.Errorf("deskripsi 409 sync-models tidak menyebut provider_credentials_inactive: %q", desk)
	}
}

// B-1485 (K41-12): provider disebut dua kali pada setRuleProviders
// ditolak ErrConflict → 409 conflict.
func TestB1485SetRuleProviders409Terdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	wajibStatus(t, doc, map[string][]string{"/api/admin/gateway/routing-rules/{id}/providers": {"post"}}, "409")
}

// B-1486 (K41-13): kunci advisory refresh yang sedang dipegang
// menjawab 409 refresh_in_progress.
func TestB1486Refresh409Terdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	desk := deskripsiResponsOperasi(t, doc, "/api/admin/upstreams/providers/{id}/oauth/refresh", "post", "409")
	if !strings.Contains(desk, "refresh_in_progress") {
		t.Errorf("deskripsi 409 oauth/refresh tidak menyebut refresh_in_progress: %q", desk)
	}
}

// B-1487 (K41-14): rotate/toggle atas kunci revoked menjawab 409.
func TestB1487RotateToggle409Terdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	wajibStatus(t, doc, map[string][]string{
		"/api/admin/access/api-keys/{id}/rotate": {"post"},
		"/api/admin/access/api-keys/{id}/toggle": {"post"},
	}, "409")
}

// B-1488 (K41-15): setPricing menjawab 200 DTO lama pada jalan
// pintas idempoten; 201 tetap untuk baris harga baru.
func TestB1488SetPricing200Terdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	const path = "/api/admin/upstreams/models/mappings/{mapping_id}/pricing"
	wajibStatus(t, doc, map[string][]string{path: {"post"}}, "200")
	wajibStatus(t, doc, map[string][]string{path: {"post"}}, "201")
}

// B-1489 (K41-16): model/provider tak ada pada POST aliases dan
// POST mappings selalu 400 invalid_reference — 404 tak terbit.
func TestB1489AliasesMappings404MatiDihapus(t *testing.T) {
	doc := muatDokumen35(t)
	dilarangStatus(t, doc, map[string][]string{
		"/api/admin/upstreams/models/{id}/aliases":  {"post"},
		"/api/admin/upstreams/models/{id}/mappings": {"post"},
	}, "404")
}

// B-1490 (K41-17): PUT settings adalah upsert ON CONFLICT yang
// selalu menghasilkan baris — 404 tak pernah terbit.
func TestB1490PutSetting404MatiDihapus(t *testing.T) {
	doc := muatDokumen35(t)
	dilarangStatus(t, doc, map[string][]string{"/api/admin/system/settings/{key}": {"put"}}, "404")
}

// B-1491 (K41-18): user_id bukan UUID pada GET sessions dipetakan
// penjaga validUUID ke ErrNotFound → 404 not_found.
func TestB1491ListSessions404Terdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	wajibStatus(t, doc, map[string][]string{"/api/admin/access/sessions": {"get"}}, "404")
}

// B-1492 (K41-19): hapus-diri menjawab 400 self_delete_forbidden.
func TestB1492DeleteUser400Terdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	wajibStatus(t, doc, map[string][]string{"/api/admin/access/users/{id}": {"delete"}}, "400")
}

// B-1493 (K41-20): force-reset-password menerbitkan 500 berkode
// khusus revoke_failed; sejak B-1897 resetnya atomik (kata sandi
// tidak berubah bila pencabutan sesi gagal — M-3 sapuan audit
// menyelaraskan deskripsi OpenAPI-nya, string revoke_failed tetap).
func TestB1493ForceReset500RevokeFailedTerdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	desk := deskripsiResponsOperasi(t, doc, "/api/admin/access/users/{id}/force-reset-password", "post", "500")
	if !strings.Contains(desk, "revoke_failed") {
		t.Errorf("deskripsi 500 force-reset-password tidak menyebut revoke_failed: %q", desk)
	}
}

// B-1494 (K41-21): POST & PUT routing-rules menerbitkan 409
// alias_conflict di luar "(code conflict)" deskripsi komponen.
func TestB1494RoutingRulesAliasConflictTerdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	for _, kasus := range [][3]string{
		{"/api/admin/gateway/routing-rules", "post", "409"},
		{"/api/admin/gateway/routing-rules/{id}", "put", "409"},
	} {
		desk := deskripsiResponsOperasi(t, doc, kasus[0], kasus[1], kasus[2])
		if !strings.Contains(desk, "alias_conflict") {
			t.Errorf("deskripsi 409 %s %s tidak menyebut alias_conflict: %q", kasus[1], kasus[0], desk)
		}
	}
}

// B-1495 (K41-22): GET /metrics di balik RequireSessionOrBearer
// menjawab 401 session_required tanpa kredensial.
func TestB1495Metrics401Terdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	wajibStatus(t, doc, map[string][]string{"/metrics": {"get"}}, "401")
}

// B-1496 (K41-23): 413 permukaan Anthropic bertipe
// request_too_large (tipe resmi Anthropic), bukan invalid_request_error.
func TestB1496Tipe413AnthropicBenar(t *testing.T) {
	doc := muatDokumen35(t)
	komp := doc.Components.Responses["413PayloadTooLargeAnthropic"]
	desk := nodePeta(&komp)["description"].Value
	if !strings.Contains(desk, "request_too_large") {
		t.Errorf("deskripsi 413 Anthropic tidak menyebut tipe request_too_large: %q", desk)
	}
}

// B-1497 (K41-24): pemeta tipe gateway awalnya tak punya cabang 415 —
// yang terbit adalah tipe bawaan api_error, dan deskripsi dibuat jujur
// terhadapnya. B-1507 kemudian mengubah emisi itu sendiri: 415 yang
// disebabkan klien terbit invalid_request_error, jadi deskripsi wajib
// mengikuti tipe baru.
func TestB1497Tipe415AnthropicBenar(t *testing.T) {
	doc := muatDokumen35(t)
	komp := doc.Components.Responses["415UnsupportedMediaTypeAnthropic"]
	desk := nodePeta(&komp)["description"].Value
	if !strings.Contains(desk, "(tipe invalid_request_error)") {
		t.Errorf("deskripsi 415 Anthropic tidak menyebut tipe invalid_request_error yang benar-benar terbit: %q", desk)
	}
}

// B-1498 (K41-25): 502 /v1/messages meneruskan tipe upstream
// authentication_error / permission_error / billing_error selain api_error.
func TestB1498Tipe502AnthropicLengkap(t *testing.T) {
	doc := muatDokumen35(t)
	komp := doc.Components.Responses["502BadGatewayAnthropic"]
	desk := nodePeta(&komp)["description"].Value
	for _, tipe := range []string{"api_error", "authentication_error", "permission_error", "billing_error"} {
		if !strings.Contains(desk, tipe) {
			t.Errorf("deskripsi 502 Anthropic tidak menyebut tipe %q: %q", tipe, desk)
		}
	}
}

// B-1499 (K41-26): 402 jalur cascade aturan combo warisan
// menerbitkan tipe api_error, bukan billing_error jalur utama.
func TestB1499Tipe402CascadeTercatat(t *testing.T) {
	doc := muatDokumen35(t)
	komp := doc.Components.Responses["402BudgetExceededAnthropic"]
	desk := nodePeta(&komp)["description"].Value
	if !strings.Contains(desk, "billing_error") || !strings.Contains(desk, "api_error") {
		t.Errorf("deskripsi 402 Anthropic wajib menyebut billing_error (jalur utama) dan api_error (cascade warisan): %q", desk)
	}
}
