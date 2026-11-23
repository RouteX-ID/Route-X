package gateway

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/usage"
)

// Test pengunci Fase 45 P1-a: penanda sumber usage (upstream|lantai)
// dihitung di titik penerapan lantai dan mengalir jejak → usage.Event.
//
// Semantik yang dikunci persis definisi Fase 45: 'lantai' bila
// finalisasi lantai mengisi SEDIKITNYA SATU sisi (input atau output)
// yang kosong dari upstream; 'upstream' bila angka final seluruhnya
// laporan upstream (lantai tidak mengubah apa pun); baris yang tidak
// pernah melewati finalisasi pemakaian TIDAK berpenanda (kosong di
// Event, NULL di kolom requests.usage_source).

func TestSumberUsageDariLantaiChat(t *testing.T) {
	req := &providers.ChatRequest{
		Model:    "gpt-4o-mini",
		Messages: []providers.Message{{Role: providers.RoleUser, Content: "halo dunia"}},
	}

	kasus := []struct {
		nama       string
		masuk      providers.Usage
		byteKonten int64
		mauSumber  string
	}{
		{
			nama:       "upstream penuh",
			masuk:      providers.Usage{InputTokens: 7, OutputTokens: 9, TotalTokens: 16},
			byteKonten: 4000,
			mauSumber:  usage.SumberUsageUpstream,
		},
		{
			nama:       "input hilang diisi lantai",
			masuk:      providers.Usage{OutputTokens: 9, TotalTokens: 9},
			byteKonten: 0,
			mauSumber:  usage.SumberUsageLantai,
		},
		{
			nama:       "output hilang diisi lantai",
			masuk:      providers.Usage{InputTokens: 7, TotalTokens: 7},
			byteKonten: 400,
			mauSumber:  usage.SumberUsageLantai,
		},
		{
			nama:       "keduanya hilang diisi lantai",
			masuk:      providers.Usage{},
			byteKonten: 400,
			mauSumber:  usage.SumberUsageLantai,
		},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			got, sumber := terapkanLantaiPemakaian(req, k.masuk, k.byteKonten)
			if sumber != k.mauSumber {
				t.Errorf("sumber = %q, mau %q (usage final %+v)", sumber, k.mauSumber, got)
			}
			if k.mauSumber == usage.SumberUsageUpstream && got != k.masuk {
				t.Errorf("usage upstream diubah lantai: got %+v, mau utuh %+v", got, k.masuk)
			}
			if k.mauSumber == usage.SumberUsageLantai && got.InputTokens <= 0 && got.OutputTokens <= 0 {
				t.Errorf("tertandai lantai tetapi tidak ada sisi yang terisi: %+v", got)
			}
		})
	}
}

func TestSumberUsageDariLantaiEmbeddings(t *testing.T) {
	req := &providers.EmbeddingsRequest{Input: []string{"hai dunia ini teks masukan embeddings"}}

	// Tanpa usage sama sekali: taksiran masukan mengisi sisi input.
	u, sumber := lantaiPemakaianEmbeddings(req, providers.Usage{})
	if sumber != usage.SumberUsageLantai {
		t.Errorf("embeddings tanpa usage: sumber = %q, mau %q", sumber, usage.SumberUsageLantai)
	}
	if u.InputTokens <= 0 || u.TotalTokens != u.InputTokens {
		t.Errorf("embeddings tanpa usage: pemakaian = %+v, mau taksiran masukan terisi", u)
	}

	// Usage upstream utuh: lantai tidak mengubah apa pun.
	u, sumber = lantaiPemakaianEmbeddings(req, providers.Usage{InputTokens: 9, TotalTokens: 9})
	if sumber != usage.SumberUsageUpstream || u.InputTokens != 9 || u.TotalTokens != 9 {
		t.Errorf("embeddings usage utuh: sumber/pemakaian = %q/%+v, mau upstream/9/9", sumber, u)
	}

	// Total dilengkapi dari input upstream BUKAN lantai: tidak ada
	// taksiran, angkanya seluruhnya laporan upstream.
	u, sumber = lantaiPemakaianEmbeddings(req, providers.Usage{InputTokens: 7})
	if sumber != usage.SumberUsageUpstream || u.TotalTokens != 7 {
		t.Errorf("embeddings input saja: sumber/total = %q/%d, mau upstream/7", sumber, u.TotalTokens)
	}
}

// Propagasi jejak → usage.Event pada jalur handler nyata: usage
// lengkap dari upstream tercatat 'upstream', respons tanpa usage
// yang diselamatkan lantai tercatat 'lantai'.
func TestSumberUsageMengalirKeEvent(t *testing.T) {
	s, sink := susunDenganPencatat(t, providerDenganUsage("utama", 40), nil)
	w := s.panggil(t, http.MethodPost, "/chat/completions", bodyChatMinimal, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200: %s", w.Code, w.Body.String())
	}
	if ev := sink.satu(t); ev.UsageSource != usage.SumberUsageUpstream {
		t.Errorf("usage lengkap: UsageSource event = %q, mau %q", ev.UsageSource, usage.SumberUsageUpstream)
	}

	// providerSukses tidak melaporkan usage sama sekali: lantai
	// mengisi kedua sisi, jadi penandanya 'lantai'.
	s2, sink2 := susunDenganPencatat(t, providerSukses(), nil)
	w = s2.panggil(t, http.MethodPost, "/chat/completions", bodyChatMinimal, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200: %s", w.Code, w.Body.String())
	}
	ev := sink2.satu(t)
	if ev.UsageSource != usage.SumberUsageLantai {
		t.Errorf("tanpa usage upstream: UsageSource event = %q, mau %q", ev.UsageSource, usage.SumberUsageLantai)
	}
	if ev.InputTokens <= 0 || ev.OutputTokens <= 0 {
		t.Errorf("tanpa usage upstream: token tercatat = %d/%d, mau terisi lantai", ev.InputTokens, ev.OutputTokens)
	}
}

// Embeddings tanpa usage di jalur handler nyata: Event-nya
// berpenanda 'lantai' (perluasan cakupan P1-a ke lantai embeddings —
// celah kejujuran yang sama, jalur jejak yang sama).
func TestSumberUsageEmbeddingsMengalirKeEvent(t *testing.T) {
	prov := &providerTiruan{
		nama: "utama", kind: providers.KindOpenAI,
		embed: func(context.Context, *providers.EmbeddingsRequest) (*providers.EmbeddingsResponse, error) {
			return &providers.EmbeddingsResponse{
				Raw: json.RawMessage(`{"object":"list","data":[]}`),
			}, nil
		},
	}
	s, sink := susunDenganPencatat(t, prov, func(su *susunan, _ *HandlersDeps) {
		su.cands.cands = []*upstream.RouteCandidate{kandidatRute("utama", "embed-1")}
		su.models.model.Capabilities = []string{upstream.CapEmbeddings}
	})

	w := s.panggil(t, http.MethodPost, "/embeddings",
		`{"model":"gpt-4o-mini","input":"hai dunia ini teks masukan embeddings"}`, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200: %s", w.Code, w.Body.String())
	}
	if ev := sink.satu(t); ev.UsageSource != usage.SumberUsageLantai {
		t.Errorf("embeddings tanpa usage: UsageSource event = %q, mau %q", ev.UsageSource, usage.SumberUsageLantai)
	}
}

// Permintaan yang gagal SEBELUM eksekusi tidak pernah melewati
// finalisasi pemakaian: penandanya kosong (NULL di kolom), bukan
// klaim sumber apa pun.
func TestSumberUsageKosongBilaGagalSebelumEksekusi(t *testing.T) {
	s, sink := susunDenganPencatat(t, providerSukses(), func(su *susunan, _ *HandlersDeps) {
		su.models.err = repo.ErrNotFound
	})

	w := s.panggil(t, http.MethodPost, "/chat/completions",
		`{"model":"model-tidak-ada","messages":[{"role":"user","content":"hai"}]}`, nil)
	if w.Code != http.StatusNotFound {
		t.Fatalf("status = %d, mau 404", w.Code)
	}
	if ev := sink.satu(t); ev.UsageSource != "" {
		t.Errorf("gagal sebelum eksekusi: UsageSource event = %q, mau kosong (NULL)", ev.UsageSource)
	}
}
