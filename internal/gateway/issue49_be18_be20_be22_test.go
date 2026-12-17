package gateway

// Uji pengunci BE-18, BE-20, BE-22 (issue #49, sisi gateway):
//
// BE-18: tool_choice Responses berbentuk objek mode ({type:auto|none|
// required}) dinormalkan ke string kanonik; auto/none TIDAK menuntut
// kemampuan tool, sedangkan required dan pilihan tool bernama
// memaksa (konsisten dengan bentuk stringnya).
//
// BE-20: kandidatCacheHIT memindai plan.Candidates (daftar eksekusi
// hasil penyaringan) sebelum decision.Candidates mentah.
//
// BE-22: (a) Smart Context Bypass mengembalikan kenaikan kuota model
// Tier 1; (b) peek TPM kolom provider berjalan sebelum konsumsi RPM;
// (c) saringKandidatTier2 menyaring kandidat tak pendukung tool bila
// permintaan menuntut CapTools.

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/apikey"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/responsecache"
	"github.com/NexGen-X/Route-X/internal/router"
)

func TestBE18ToolChoiceObjekModeDinormalkan(t *testing.T) {
	for _, mode := range []string{"auto", "none", "required"} {
		raw := json.RawMessage(`{"type":"` + mode + `"}`)
		out, err := uraiToolChoiceResponses(raw, nil)
		if err != nil {
			t.Fatalf("uraiToolChoiceResponses(%s): %v", mode, err)
		}
		if string(out) != `"`+mode+`"` {
			t.Errorf("objek mode %s diterjemahkan menjadi %s, mau string kanonik %q", mode, out, mode)
		}
	}
	// auto/none tidak memaksa dalam bentuk apa pun; required MEMAKSA
	// (ronde 2 PR #54): model wajib memanggil tool, konsisten dengan
	// cabang string toolChoiceMemaksa dan penerjemahan Anthropic
	// any -> "required".
	for _, mode := range []string{"auto", "none"} {
		if toolChoiceMemaksa(json.RawMessage(`{"type":"` + mode + `"}`)) {
			t.Errorf("toolChoiceMemaksa({type:%s}) = true, mau false (BE-18)", mode)
		}
	}
	if !toolChoiceMemaksa(json.RawMessage(`{"type":"required"}`)) {
		t.Error("toolChoiceMemaksa({type:required}) = false, mau true — konsisten dengan bentuk string required")
	}
	if !toolChoiceMemaksa(json.RawMessage(`"required"`)) {
		t.Error("toolChoiceMemaksa(\"required\") = false, mau true")
	}

	// Pilihan tool bernama tetap memaksa, dalam kedua dialek.
	for _, raw := range []json.RawMessage{
		json.RawMessage(`{"type":"function","name":"cuaca"}`),
		json.RawMessage(`{"type":"custom","name":"alat"}`),
		json.RawMessage(`{"type":"function","function":{"name":"cuaca"}}`),
	} {
		if !toolChoiceMemaksa(raw) {
			t.Errorf("toolChoiceMemaksa(%s) = false, mau true", raw)
		}
	}

	// RequiredCapabilities: mode auto/none tidak menuntut CapTools;
	// required dan pilihan bernama menuntutnya.
	reqMode := &providers.ChatRequest{ToolChoice: json.RawMessage(`{"type":"none"}`)}
	if caps := RequiredCapabilities(reqMode); containsStr(caps, upstream.CapTools) {
		t.Errorf("RequiredCapabilities({type:none}) memuat CapTools: %v (BE-18)", caps)
	}
	reqWajib := &providers.ChatRequest{ToolChoice: json.RawMessage(`{"type":"required"}`)}
	if caps := RequiredCapabilities(reqWajib); !containsStr(caps, upstream.CapTools) {
		t.Errorf("RequiredCapabilities({type:required}) tidak memuat CapTools: %v", caps)
	}
	reqPaksa := &providers.ChatRequest{ToolChoice: json.RawMessage(`{"type":"function","name":"cuaca"}`)}
	if caps := RequiredCapabilities(reqPaksa); !containsStr(caps, upstream.CapTools) {
		t.Errorf("RequiredCapabilities(function bernama) tidak memuat CapTools: %v", caps)
	}
}

func containsStr(xs []string, mau string) bool {
	for _, x := range xs {
		if x == mau {
			return true
		}
	}
	return false
}

func TestBE20KandidatCacheHITMemindaiPlanDulu(t *testing.T) {
	tpm := 12345
	dariPlan := &upstream.RouteCandidate{
		ProviderID: "prov-a", ProviderName: "Penyedia A",
		ProviderModelID: "pm-a", RateLimitTPM: &tpm,
	}
	dariKeputusan := &upstream.RouteCandidate{ProviderID: "prov-a"}
	pr := &persiapan{
		plan:     Plan{Candidates: []*upstream.RouteCandidate{dariPlan}},
		decision: router.Decision{Candidates: []*upstream.RouteCandidate{dariKeputusan}},
	}
	got := kandidatCacheHIT(pr, &responsecache.Entry{ProviderID: "prov-a", Model: "model-a"})
	if got != dariPlan {
		t.Fatalf("kandidatCacheHIT = %+v, mau kandidat plan yang kaya metadata (BE-20)", got)
	}
	// Provider yang hanya ada di decision tetap ditemukan (cadangan).
	pr2 := &persiapan{decision: router.Decision{Candidates: []*upstream.RouteCandidate{dariKeputusan}}}
	if got := kandidatCacheHIT(pr2, &responsecache.Entry{ProviderID: "prov-a", Model: "model-a"}); got != dariKeputusan {
		t.Errorf("cadangan decision.Candidates rusak: %+v", got)
	}
	// Provider tak dikenal: kandidat sintetis dari entri.
	got = kandidatCacheHIT(pr, &responsecache.Entry{ProviderID: "prov-hilang", Model: "model-x"})
	if got == nil || got.ProviderID != "prov-hilang" || got.UpstreamModelName != "model-x" {
		t.Errorf("kandidat sintetis = %+v, mau prov-hilang/model-x", got)
	}
}

func TestBE22aBypassMengembalikanKuotaModelTier1(t *testing.T) {
	m1 := &upstream.Model{ID: "m-t1", ModelID: "tier1-model", Enabled: true}
	m2 := &upstream.Model{ID: "m-t2", ModelID: "tier2-model", Enabled: true}
	models := &petaModel{models: map[string]*upstream.Model{
		"tier1-model": m1, "tier2-model": m2,
	}}
	jendelaKecil := 10
	kandKecil := kandidatRute("utama", "upstream-t1")
	kandKecil.MaxContextWindow = &jendelaKecil
	cands := &petaKandidat{cands: map[string][]*upstream.RouteCandidate{
		"m-t1": {kandKecil},
		"m-t2": {kandidatRute("utama", "upstream-t2")},
	}}
	rule := &upstream.RoutingRule{
		ID:           "r-be22a",
		Name:         "Aturan Tier BE-22a",
		MatchModelID: ptrString("m-t1"),
		Strategy:     "priority",
		MaxAttempts:  1,
		Enabled:      true,
		Description:  ptrString(`[combo:pipeline=[{"tier":2,"model":"tier2-model"}]]`),
	}
	engine := router.NewEngine(&sumberAturanTiruan{rules: []*upstream.RoutingRule{rule}}, nil, loggerSenyap())
	tiruan := &providerTiruan{
		nama: "utama", kind: providers.KindOpenAI,
		chat: chatSukses("jawaban tier 2"),
	}
	factory := &pabrikTiruan{perNama: map[string]providers.Provider{"utama": tiruan}}
	// Model Tier 1 ber-RPM 1: slot tunggalnya dinaikkan kebijakan()
	// sebelum routing. Bypass ke Tier 2 WAJIB mengembalikannya.
	src := &sumberKebijakan{
		limits: []*policy.RateLimit{{
			Scope: policy.ScopeModel, ScopeID: "m-t1", RequestsPerMinute: pointerG(1), Enabled: true,
		}},
	}
	guard := guardUji(t, src)
	h, err := NewHandlers(HandlersDeps{
		Models:     models,
		Lister:     &pendaftarModel{},
		Candidates: cands,
		Factory:    factory,
		Engine:     engine,
		Guard:      guard,
		Executor:   NewExecutor(nil, loggerSenyap()),
		Logger:     loggerSenyap(),
	})
	if err != nil {
		t.Fatalf("NewHandlers: %v", err)
	}

	body := `{"model":"tier1-model","messages":[{"role":"user","content":"` +
		strings.Repeat("kata pembuka yang cukup panjang ", 30) + `"}]}`
	r := httptest.NewRequest(http.MethodPost, "/chat/completions", strings.NewReader(body))
	r = r.WithContext(ctxDenganKey("k-be22a", "u-be22a"))
	w := httptest.NewRecorder()
	h.Routes().ServeHTTP(w, r)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200 dari tier 2 (body: %s)", w.Code, w.Body.String())
	}

	// Slot model Tier 1 harus sudah kembali: pemeriksaan baru diterima.
	if _, rj := guard.PeriksaBatasModel(context.Background(), "m-t1", ""); rj != nil {
		t.Fatalf("PeriksaBatasModel tier-1 tertolak (%s) — kenaikan kuota Tier 1 bocor pada bypass (BE-22a)", rj.Message)
	}
}

func TestBE22bPeekTPMKolomProviderTidakMembakarRPM(t *testing.T) {
	sink := &sinkWebhookPalsu{}
	g := guardUjiEvent(t, &sumberKebijakan{}, sink)
	ctx := context.Background()

	// Habiskan TPM kolom provider ini lewat pencatatan token.
	tpm := 100
	g.limiter.RecordTokensScopes(ctx, []apikey.ScopeTokenLimits{{
		Scope:  cakupanKolomProvider,
		ID:     "prov-be22b",
		Limits: apikey.TokenLimits{TPM: tpm},
	}}, 150)

	rpm := 1
	cand := &upstream.RouteCandidate{
		ProviderID: "prov-be22b", ProviderName: "BE22B",
		RateLimitRPM: &rpm, RateLimitTPM: &tpm,
	}
	// Kandidat ditolak TPM — dan penolakan itu TIDAK boleh mengonsumsi
	// slot RPM tunggalnya.
	if err := g.PeriksaKolomProvider(ctx, cand); err == nil {
		t.Fatal("PeriksaKolomProvider lolos padahal TPM kolom sudah habis")
	}
	// Buktinya: kandidat yang sama tanpa TPM kini diterima tepat sekali
	// (slot RPM masih utuh), lalu tertolak pada pemeriksaan berikutnya.
	candTanpaTPM := &upstream.RouteCandidate{
		ProviderID: "prov-be22b", ProviderName: "BE22B", RateLimitRPM: &rpm,
	}
	if err := g.PeriksaKolomProvider(ctx, candTanpaTPM); err != nil {
		t.Fatalf("slot RPM terbakar oleh penolakan TPM (BE-22b): %v", err)
	}
	if err := g.PeriksaKolomProvider(ctx, candTanpaTPM); err == nil {
		t.Fatal("pemeriksaan RPM kedua lolos padahal RPM=1 sudah terpakai")
	}
}

func TestBE22cSaringTier2MenyaringKandidatTanpaTools(t *testing.T) {
	h := &Handlers{guard: guardUji(t, &sumberKebijakan{}), logger: loggerSenyap()}
	tanpaTools := kandidatRute("tanpa", "model-tanpa-tools")
	tanpaTools.SupportsTools = false
	denganTools := kandidatRute("dengan", "model-dengan-tools")
	cands := []*upstream.RouteCandidate{tanpaTools, denganTools}
	p := &apikey.Principal{}

	out, ok := h.saringKandidatTier2(context.Background(), cands, p, false, true, false, false, 0, nil)
	if !ok {
		t.Fatal("saringKandidatTier2 gagal")
	}
	if len(out) != 1 || out[0] != denganTools {
		t.Errorf("perluTools=true menyisakan %d kandidat, mau tepat kandidat pendukung tool (BE-22c)", len(out))
	}
	out, ok = h.saringKandidatTier2(context.Background(), cands, p, false, false, false, false, 0, nil)
	if !ok || len(out) != 2 {
		t.Errorf("perluTools=false menyisakan %d kandidat, mau 2", len(out))
	}
}
