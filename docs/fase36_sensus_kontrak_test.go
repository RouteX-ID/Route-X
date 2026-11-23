package docs_test

import (
	"strings"
	"testing"

	"go.yaml.in/yaml/v3"
)

// Fase 36 — MR-B: penutupan sensus kontrak jilid dua
// (Putaran Bersih #23, W3-K1…K7 → B-705…B-711):
//
//   - B-705: titik-buta nama struct kembar pada sensus respons
//     (mutasi PB23-09 lolos di Fase 35) — semantik gabungan
//     fieldJSONStructJamak dikunci di sini secara sintetis, dan
//     mutasinya dibuktikan ulang terhadap pohon nyata saat fase.
//   - B-706: permukaan /api/auth masuk kontrak respons + sensus:
//     kelima operasi wajib menyatakan skema 200 dan respons
//     galat yang benar-benar dipancarkan handler-nya.
//   - B-707: ChatMessageRequest terpisah dari ChatMessage —
//     field request berfungsi terdeklarasi, role tanpa enum.
//   - B-708: 413/415 terdeklarasi di semua operasi /v1 ber-body.
//   - B-709: kosakata event SSE terdokumentasi di deskripsi 200.
//   - B-710: field tervalidasi CountTokensRequest terdeklarasi
//     (dikunci juga lewat fieldBerfungsiLLM Fase 34).
//   - B-711: sisi Go-nya di internal/httpx (TestB711*); di sini
//     kontraknya dikunci: ErrorEnvelope.error.code string wajib,
//     TIDAK nullable (param yang nullable by design).

// ---------------------------------------------------------------------------
// B-705 — kunci semantik gabungan nama kembar
// ---------------------------------------------------------------------------

func TestB705JamakNamaKembarSemantikGabungan(t *testing.T) {
	// Bentuk mutasi PB23-09: field selalu-terpancar BARU hanya di
	// SATU definisi nama kembar. Di bawah semantik irisan lama ia
	// turun menjadi "opsional" dan sensus LOLOS; semantik
	// gabungan wajib menempatkannya di himpunan selalu-hadir
	// sehingga skema yang tak menyatakannya GAGAL sensus.
	semua := map[string][]definisiStruct{
		"StatusResponse": {
			{fieldJSON: map[string]bool{"status": true, "probe_b705": true}, fieldJSONOpsional: map[string]bool{}},
			{fieldJSON: map[string]bool{"status": true}, fieldJSONOpsional: map[string]bool{"revoked_sessions": true}},
		},
	}
	selalu, opsional, err := fieldJSONStructJamak(semua, "StatusResponse")
	if err != nil {
		t.Fatalf("fieldJSONStructJamak: %v", err)
	}
	if !selalu["probe_b705"] {
		t.Errorf("probe_b705 (non-omitempty, satu definisi) tidak masuk himpunan selalu-hadir — titik-buta B-705 kambuh")
	}
	if !selalu["status"] {
		t.Errorf("status harus selalu-hadir")
	}
	if selalu["revoked_sessions"] || !opsional["revoked_sessions"] {
		t.Errorf("revoked_sessions (omitempty) harus opsional, bukan selalu-hadir")
	}
	// Field yang omitempty di satu definisi tetapi non-omitempty
	// di definisi lain adalah selalu-hadir (definisi kedua
	// memancarkannya tanpa syarat).
	semua["Campuran"] = []definisiStruct{
		{fieldJSON: map[string]bool{}, fieldJSONOpsional: map[string]bool{"x": true}},
		{fieldJSON: map[string]bool{"x": true}, fieldJSONOpsional: map[string]bool{}},
	}
	selalu, _, err = fieldJSONStructJamak(semua, "Campuran")
	if err != nil {
		t.Fatalf("fieldJSONStructJamak Campuran: %v", err)
	}
	if !selalu["x"] {
		t.Errorf("x non-omitempty di satu definisi harus selalu-hadir")
	}
}

// ---------------------------------------------------------------------------
// Pembantu operasi
// ---------------------------------------------------------------------------

// responsOperasi mengembalikan peta kode→node respons satu operasi.
func responsOperasi(t *testing.T, doc dokumen35, path, metode string) map[string]*yaml.Node {
	t.Helper()
	op, ada := doc.Paths[path][metode]
	if !ada {
		t.Fatalf("operasi %s %s tidak ada di OpenAPI", metode, path)
	}
	resp := nodePeta(nodePeta(&op)["responses"])
	if resp == nil {
		t.Fatalf("operasi %s %s tanpa responses", metode, path)
	}
	return resp
}

// refSkema200 mengembalikan nama skema $ref pada respons 200 JSON
// satu operasi ("" bila tidak ada content/skema).
func refSkema200(t *testing.T, doc dokumen35, path, metode string) string {
	t.Helper()
	resp := responsOperasi(t, doc, path, metode)
	n200, ada := resp["200"]
	if !ada {
		t.Fatalf("%s %s tanpa respons 200", metode, path)
	}
	konten := nodePeta(nodePeta(n200)["content"])
	media := nodePeta(konten["application/json"])
	sk := nodePeta(media["schema"])
	if sk == nil {
		return ""
	}
	if ref, ok := sk["$ref"]; ok {
		return strings.TrimPrefix(ref.Value, "#/components/schemas/")
	}
	return ""
}

// ---------------------------------------------------------------------------
// B-706 — permukaan auth di dalam kontrak & sensus
// ---------------------------------------------------------------------------

func TestB706PermukaanAuthTerKontrak(t *testing.T) {
	doc := muatDokumen35(t)
	// path → metode, skema 200, kode galat yang wajib terdeklarasi.
	// Himpunan galat diturunkan dari handler nyata: decodeJSON
	// auth (400/415), kegagalan kredensial (401), CSRF/sesi
	// (403), pembatas laju login (429), dan h.fail (500).
	// setup-hint publik tanpa sesi: hanya 500 dari jalurnya.
	// Koreksi Batch #41 (B-1480): sensus emisi Putaran #41
	// membuktikan tiga entri warisan templat tak pernah terbit —
	// login dipasang tanpa penjaga/CSRF apa pun (403 tak terbit),
	// logout tanpa pembatas laju (429 tak terbit), dan /me tanpa
	// gerbang admin maupun pembatas (403/429 tak terbit; pengguna
	// non-admin tetap 200). Tabel di bawah adalah himpunan yang
	// terbukti terpancar; deklarasi mati yang bersesuaian sudah
	// dihapus dari openapi.yaml.
	auth := map[string]struct {
		metode string
		skema  string
		galat  []string
	}{
		"/api/auth/login":           {"post", "PrincipalResponse", []string{"400", "401", "415", "429", "500"}},
		"/api/auth/me":              {"get", "PrincipalResponse", []string{"401", "500"}},
		"/api/auth/logout":          {"post", "StatusResponse", []string{"401", "403", "500"}},
		"/api/auth/change-password": {"post", "StatusResponse", []string{"400", "401", "403", "415", "429", "500"}},
		"/api/auth/setup-hint":      {"get", "SetupHintResponse", []string{"500"}},
	}
	for path, mau := range auth {
		if got := refSkema200(t, doc, path, mau.metode); got != mau.skema {
			t.Errorf("%s %s: skema 200 %q, want %q — body terpancar handler wajib terdeklarasi (B-706)", mau.metode, path, got, mau.skema)
		}
		resp := responsOperasi(t, doc, path, mau.metode)
		for _, kode := range mau.galat {
			if _, ada := resp[kode]; !ada {
				t.Errorf("%s %s: respons galat %s dipancarkan handler tetapi tidak terdeklarasi (B-706)", mau.metode, path, kode)
			}
		}
	}
}

// ---------------------------------------------------------------------------
// B-707 — ChatMessageRequest
// ---------------------------------------------------------------------------

func TestB707ChatMessageRequestTerpisah(t *testing.T) {
	doc := muatDokumen35(t)
	sk, ada := doc.Components.Schemas["ChatMessageRequest"]
	if !ada {
		t.Fatalf("skema ChatMessageRequest tidak ada — pesan request wajib skema sendiri (B-707)")
	}
	props := nodePeta(nodePeta(&sk)["properties"])
	for _, f := range []string{"role", "content", "name", "tool_calls", "tool_call_id", "thought_signature"} {
		if _, ok := props[f]; !ok {
			t.Errorf("ChatMessageRequest.%s dibaca pengurai pesanMasuk tetapi tidak terdeklarasi (B-707)", f)
		}
	}
	// role request TANPA enum tertutup: pengurai meneruskan role
	// asing apa adanya (mis. developer) secara sadar.
	if role := nodePeta(props["role"]); role != nil {
		if _, adaEnum := role["enum"]; adaEnum {
			t.Errorf("ChatMessageRequest.role masih ber-enum tertutup — pengurai meneruskan role asing, kontrak tidak boleh kurang-janji (B-707)")
		}
	}
	// ChatCompletionRequest.messages menunjuk skema request;
	// ChatCompletionResponse.choices[].message tetap ChatMessage.
	req, ada := doc.Components.Schemas["ChatCompletionRequest"]
	if !ada {
		t.Fatalf("ChatCompletionRequest hilang")
	}
	items := nodePeta(nodePeta(nodePeta(nodePeta(&req)["properties"])["messages"])["items"])
	if ref, ok := items["$ref"]; !ok || ref.Value != "#/components/schemas/ChatMessageRequest" {
		t.Errorf("ChatCompletionRequest.messages.items tidak menunjuk ChatMessageRequest")
	}
	// Arah respons utuh: skema ChatMessage tetap ada dan tetap
	// ber-enum (klasifikasi Fase 34 menguncinya).
	if _, ada := doc.Components.Schemas["ChatMessage"]; !ada {
		t.Errorf("ChatMessage arah respons hilang — pemisahan B-707 tidak boleh membuangnya")
	}
}

// ---------------------------------------------------------------------------
// B-708 — 413/415 di semua operasi /v1 ber-body
// ---------------------------------------------------------------------------

func TestB708GalatPraSemantikV1(t *testing.T) {
	doc := muatDokumen35(t)
	// Operasi /v1 yang membaca body lewat pembaca bersama
	// (bacaBody): chat, messages (+alias), responses, embeddings,
	// count_tokens (+alias). GET /v1/models tak ber-body: di luar
	// himpunan ini secara sah.
	berbody := map[string]string{
		"/v1/chat/completions":         "post",
		"/v1/messages":                 "post",
		"/v1/v1/messages":              "post",
		"/v1/responses":                "post",
		"/v1/embeddings":               "post",
		"/v1/messages/count_tokens":    "post",
		"/v1/v1/messages/count_tokens": "post",
	}
	for path, metode := range berbody {
		resp := responsOperasi(t, doc, path, metode)
		for _, kode := range []string{"413", "415"} {
			if _, ada := resp[kode]; !ada {
				t.Errorf("%s %s: respons %s dipancarkan bacaBody tetapi tidak terdeklarasi (B-708)", metode, path, kode)
			}
		}
	}
}

// ---------------------------------------------------------------------------
// B-709 — kosakata SSE terdokumentasi
// ---------------------------------------------------------------------------

func TestB709KosakataSSE(t *testing.T) {
	doc := muatDokumen35(t)
	desk := func(path, metode string) string {
		resp := responsOperasi(t, doc, path, metode)
		m := nodePeta(resp["200"])
		if m == nil || m["description"] == nil {
			return ""
		}
		return m["description"].Value
	}
	chat := desk("/v1/chat/completions", "post")
	for _, kata := range []string{"[DONE]", "ErrorEnvelope"} {
		if !strings.Contains(chat, kata) {
			t.Errorf("deskripsi 200 chat/completions tidak menyebut %q — kosakata SSE tak terdokumentasi (B-709)", kata)
		}
	}
	for _, path := range []string{"/v1/messages", "/v1/v1/messages"} {
		d := desk(path, "post")
		for _, kata := range []string{"message_start", "content_block_delta", "message_stop", "error"} {
			if !strings.Contains(d, kata) {
				t.Errorf("deskripsi 200 %s tidak menyebut event %q (B-709)", path, kata)
			}
		}
	}
}

// ---------------------------------------------------------------------------
// B-711 — sisi kontrak: code wajib, tidak nullable
// ---------------------------------------------------------------------------

func TestB711CodeEnvelopeWajibNonNull(t *testing.T) {
	doc := muatDokumen35(t)
	env, ada := doc.Components.Schemas["ErrorEnvelope"]
	if !ada {
		t.Fatalf("ErrorEnvelope hilang")
	}
	errObj := nodePeta(nodePeta(&env)["properties"])["error"]
	if ref, ok := nodePeta(errObj)["$ref"]; ok {
		nama := strings.TrimPrefix(ref.Value, "#/components/schemas/")
		target, ada := doc.Components.Schemas[nama]
		if !ada {
			t.Fatalf("ErrorEnvelope.error merujuk skema tak dikenal %q", nama)
		}
		errObj = &target
	}
	m := nodePeta(errObj)
	props := nodePeta(m["properties"])
	code := nodePeta(props["code"])
	if code == nil {
		t.Fatalf("ErrorEnvelope.error.code tidak terdeklarasi")
	}
	if n, ok := code["nullable"]; ok && n.Value == "true" {
		t.Errorf("error.code dinyatakan nullable — WriteError mengganti kode kosong dengan bawaan per status (B-711), kontrak wajib menyatakan string non-null")
	}
	if code["type"] == nil || code["type"].Value != "string" {
		t.Errorf("error.code harus type string")
	}
	wajib := map[string]bool{}
	if req := m["required"]; req != nil {
		for _, el := range req.Content {
			wajib[el.Value] = true
		}
	}
	if !wajib["code"] {
		t.Errorf("error.code harus masuk required envelope")
	}
}
