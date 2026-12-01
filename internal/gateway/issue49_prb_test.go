package gateway

// issue49_prb_test.go — pengunci PR-B kampanye issue #49:
// BE-06 (batas token provider dari tabel rate_limits), BE-07 (gerbang
// kebijakan per anggota combo), BE-08 (combo terstruktur di embeddings).

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/apikey"
	"github.com/NexGen-X/Route-X/internal/contentfilter"
	"github.com/NexGen-X/Route-X/internal/database/repo/keys"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/router"
)

// TestBE06BatasTokenProviderDitegakkanDanDicatat membuktikan limit
// token cakupan provider dari tabel rate_limits kini bekerja dua arah:
// pemakaian tercatat lewat jalur pencatatan bersama, dan pemeriksaan
// batas provider menolak sesudahnya. Sebelumnya kolom token pada
// rate_limits tidak pernah dibaca gerbang mana pun.
func TestBE06BatasTokenProviderDitegakkanDanDicatat(t *testing.T) {
	src := &sumberKebijakan{limits: []*policy.RateLimit{{
		Scope: policy.ScopeProvider, ScopeID: "prov-token",
		TokensPerMinute: pointerG(100), Enabled: true,
	}}}
	sink := &sinkWebhookPalsu{}
	g := guardUjiEvent(t, src, sink)
	ctx := context.Background()

	if err := g.PeriksaBatasProvider(ctx, "prov-token", "Token"); err != nil {
		t.Fatalf("sebelum ada pemakaian pemeriksaan menolak: %+v", err)
	}
	cand := &upstream.RouteCandidate{ProviderID: "prov-token", ProviderName: "Token"}
	g.CatatTokenProvider(ctx, cand, 150)
	if err := g.PeriksaBatasProvider(ctx, "prov-token", "Token"); err == nil {
		t.Fatal("sesudah 150 token tercatat melewati limit 100/menit, pemeriksaan tetap lolos")
	} else if err.Kind != providers.ErrKindRateLimit {
		t.Fatalf("jenis galat = %v, mau rate limit", err.Kind)
	}
}

// TestBE07AnggotaComboTersaringKontenDilewati membuktikan anggota resep
// combo yang terkena pembatasan model penyaring konten tidak lagi
// melayani: kandidatCombo melewatinya dan hanya menyisakan anggota
// yang lolos gerbang kebijakan.
func TestBE07AnggotaComboTersaringKontenDilewati(t *testing.T) {
	m1 := &upstream.Model{ID: "m-t1", ModelID: "tier1-model", Enabled: true}
	m2 := &upstream.Model{ID: "m-t2", ModelID: "tier2-model", Enabled: true}
	src := &sumberKebijakan{filters: []*policy.ContentFilter{
		filterBaris("f-blok-t2", "larang tier2", policy.FilterModelRestriction, func(f *policy.ContentFilter) {
			f.ModelID = "m-t2"
		}),
	}}
	h := &Handlers{
		models: &petaModel{models: map[string]*upstream.Model{
			"tier1-model": m1, "tier2-model": m2,
		}},
		candidates: &petaKandidat{cands: map[string][]*upstream.RouteCandidate{
			"m-t1": {kandidatRute("prov-t1", "upstream-t1")},
			"m-t2": {kandidatRute("prov-t2", "upstream-t2")},
		}},
		guard: NewGuard(GuardDeps{
			Filters: contentfilter.NewEngine(src, loggerSenyap()),
			Logger:  loggerSenyap(),
		}),
		engine: router.NewEngine(&sumberAturanTiruan{}, nil, loggerSenyap()),
		logger: loggerSenyap(),
	}
	rule := &router.Rule{
		ID: "r-combo-be07", Strategy: router.StrategyPriority,
		Pipeline: &router.ComboPipeline{
			Strategy: router.StrategyPriority, Attempts: 2,
			Models: []string{"tier1-model", "tier2-model"},
		},
	}
	pr := &persiapan{
		model:    m1,
		decision: router.Decision{Rule: rule},
		principal: &apikey.Principal{
			Key: &keys.Key{ID: "key-be07", OwnerUserID: "user-be07", Prefix: "sk_live_", Last4: "0007"},
		},
	}
	gabungan, _, ok := h.kandidatCombo(context.Background(), pr, router.Request{ModelID: "m-t1"})
	if !ok {
		t.Fatal("kandidatCombo tidak menghasilkan kandidat; anggota sehat ikut gugur")
	}
	for _, c := range gabungan {
		if c.ProviderID == "prov-t2" {
			t.Fatalf("anggota tersaring konten tetap masuk gabungan: %+v", gabungan)
		}
	}
	if len(gabungan) != 1 {
		t.Fatalf("gabungan = %d kandidat, mau tepat 1 (anggota sehat)", len(gabungan))
	}
}

// TestBE08EmbeddingsComboTerstrukturMengembang membuktikan resep combo
// jsonb (jalur baru) kini melayani embeddings: model utama gagal,
// anggota kedua melayani — sebelumnya embeddings mengabaikan resep
// terstruktur sepenuhnya dan hanya mencoba kandidat model yang diminta.
func TestBE08EmbeddingsComboTerstrukturMengembang(t *testing.T) {
	m1 := &upstream.Model{ID: "m-e1", ModelID: "emb-utama", Enabled: true, Capabilities: []string{upstream.CapEmbeddings}}
	m2 := &upstream.Model{ID: "m-e2", ModelID: "emb-cadangan", Enabled: true, Capabilities: []string{upstream.CapEmbeddings}}
	rule := &upstream.RoutingRule{
		ID: "r-emb-be08", Name: "Combo embeddings terstruktur", MatchModelID: ptrString("m-e1"),
		Strategy: "priority", MaxAttempts: 1, Enabled: true,
		Pipeline: []byte(`{"strategy":"priority","attempts":2,"models":["emb-utama","emb-cadangan"]}`),
	}
	engine := router.NewEngine(&sumberAturanTiruan{rules: []*upstream.RoutingRule{rule}}, nil, loggerSenyap())
	factory := &pabrikTiruan{perNama: map[string]providers.Provider{
		"prov-e1": &providerTiruan{nama: "prov-e1", kind: providers.KindOpenAI, embed: embedGagal},
		"prov-e2": &providerTiruan{nama: "prov-e2", kind: providers.KindOpenAI, embed: embedSuksesTier2},
	}}
	h, err := NewHandlers(HandlersDeps{
		Models: &petaModel{models: map[string]*upstream.Model{"emb-utama": m1, "emb-cadangan": m2}},
		Lister: &pendaftarModel{},
		Candidates: &petaKandidat{cands: map[string][]*upstream.RouteCandidate{
			"m-e1": {kandidatRute("prov-e1", "emb-up-1")},
			"m-e2": {kandidatRute("prov-e2", "emb-up-2")},
		}},
		Factory:  factory,
		Engine:   engine,
		Executor: NewExecutor(nil, loggerSenyap(), WithSleepFunc(func(context.Context, time.Duration) error { return nil })),
		Logger:   loggerSenyap(),
	})
	if err != nil {
		t.Fatalf("NewHandlers: %v", err)
	}
	w := panggilEmbeddings(t, h, `{"model":"emb-utama","input":"halo"}`)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200 dari anggota kedua (body: %s)", w.Code, w.Body.String())
	}
	if !strings.Contains(w.Body.String(), `"penanda":"tier2"`) {
		t.Errorf("respons bukan dari anggota kedua: %s", w.Body.String())
	}
	if urutan := factory.urutan(); len(urutan) != 2 || urutan[0] != "prov-e1" || urutan[1] != "prov-e2" {
		t.Errorf("urutan eksekusi = %v, mau [prov-e1 prov-e2]", urutan)
	}
}

// TestBE08b (temuan Codex pada PR #51): anggota resep combo
// embeddings TANPA CapEmbeddings wajib dilewati sejak pengembangan
// kandidat — bukan dicoba lebih dulu lalu gagal. Provider anggota
// non-embeddings di sini justru SUKSES bila dipanggil, jadi satu-
// satunya cara respons berasal dari anggota kedua adalah anggota
// pertama tidak pernah dieksekusi.
func TestBE08bEmbeddingsComboLewatiAnggotaNonEmbeddings(t *testing.T) {
	m1 := &upstream.Model{ID: "m-x1", ModelID: "emb-utama", Enabled: true, Capabilities: []string{upstream.CapEmbeddings}}
	mNon := &upstream.Model{ID: "m-x2", ModelID: "bukan-emb", Enabled: true, Capabilities: []string{upstream.CapText}}
	m2 := &upstream.Model{ID: "m-x3", ModelID: "emb-cadangan", Enabled: true, Capabilities: []string{upstream.CapEmbeddings}}
	rule := &upstream.RoutingRule{
		ID: "r-emb-be08b", Name: "Combo embeddings anggota non-emb", MatchModelID: ptrString("m-x1"),
		Strategy: "priority", MaxAttempts: 1, Enabled: true,
		Pipeline: []byte(`{"strategy":"priority","attempts":2,"models":["bukan-emb","emb-cadangan"]}`),
	}
	engine := router.NewEngine(&sumberAturanTiruan{rules: []*upstream.RoutingRule{rule}}, nil, loggerSenyap())
	factory := &pabrikTiruan{perNama: map[string]providers.Provider{
		"prov-x2": &providerTiruan{nama: "prov-x2", kind: providers.KindOpenAI, embed: embedSuksesTier2},
		"prov-x3": &providerTiruan{nama: "prov-x3", kind: providers.KindOpenAI, embed: embedSuksesTier2},
	}}
	h, err := NewHandlers(HandlersDeps{
		Models: &petaModel{models: map[string]*upstream.Model{"emb-utama": m1, "bukan-emb": mNon, "emb-cadangan": m2}},
		Lister: &pendaftarModel{},
		Candidates: &petaKandidat{cands: map[string][]*upstream.RouteCandidate{
			"m-x2": {kandidatRute("prov-x2", "bukan-emb-up")},
			"m-x3": {kandidatRute("prov-x3", "emb-up-3")},
		}},
		Factory:  factory,
		Engine:   engine,
		Executor: NewExecutor(nil, loggerSenyap(), WithSleepFunc(func(context.Context, time.Duration) error { return nil })),
		Logger:   loggerSenyap(),
	})
	if err != nil {
		t.Fatalf("NewHandlers: %v", err)
	}
	w := panggilEmbeddings(t, h, `{"model":"emb-utama","input":"halo"}`)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200 dari anggota embeddings (body: %s)", w.Code, w.Body.String())
	}
	if urutan := factory.urutan(); len(urutan) != 1 || urutan[0] != "prov-x3" {
		t.Errorf("urutan eksekusi = %v, mau [prov-x3] — anggota non-embeddings wajib dilewati, bukan dicoba", urutan)
	}
}
