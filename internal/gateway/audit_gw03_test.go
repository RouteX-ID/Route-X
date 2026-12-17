package gateway

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// TestAuditGW03AlasanAkhirHilangNull adalah pengunci GW03/B-1963:
// aliran berisi teks lalu usage tanpa finish reason dulu ditutup gateway
// sebagai stop_reason "end_turn" — klaim akhir normal tanpa bukti dari
// upstream. Alasan yang tidak diketahui kini jujur null (bentuk yang
// dikenal dialek Anthropic untuk stop_reason belum diketahui) dan
// dicatat di jejak; alasan yang dikenal tetap dipetakan setia.
func TestAuditGW03AlasanAkhirHilangNull(t *testing.T) {
	// Streaming: teks + usage saja, tanpa finish reason.
	prov := providerSukses()
	prov.alir = func(_ context.Context, _ *providers.ChatRequest) (providers.Stream, error) {
		return &aliranTiruan{ev: []*providers.StreamEvent{
			peristiwa("hai"),
			{Usage: &providers.Usage{InputTokens: 2, OutputTokens: 1, TotalTokens: 3}},
		}}, nil
	}
	s, sink := susunDenganPencatat(t, prov, nil)
	w := s.panggil(t, http.MethodPost, "/messages",
		`{"model":"gpt-4o-mini","max_tokens":10,"stream":true,"messages":[{"role":"user","content":"halo"}]}`, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("stream tanpa finish: status = %d, mau 200: %s", w.Code, w.Body.String())
	}
	ps := uraikanSSE(t, w.Body.String())
	var delta *ssePeristiwa
	for i := range ps {
		if ps[i].nama == "message_delta" {
			delta = &ps[i]
		}
	}
	if delta == nil {
		t.Fatalf("peristiwa = %v, mau message_delta penutup", namaPeristiwa(ps))
	}
	d := deltaBlok(t, *delta)
	nilai, ada := d["stop_reason"]
	if !ada || nilai != nil {
		t.Errorf("stop_reason = %v (ada=%v), mau null eksplisit, bukan end_turn karangan", nilai, ada)
	}
	ev := sink.satu(t)
	tercatat := false
	for _, n := range ev.Notes {
		if n.Kind == "finish_reason_unknown" && strings.Contains(n.Message, "tidak menyebut") {
			tercatat = true
		}
	}
	if !tercatat {
		t.Errorf("jejak tidak mencatat finish reason hilang; notes=%v", ev.Notes)
	}

	// Kontrol streaming: alasan dikenal dipetakan setia, tanpa catatan.
	for fr, mau := range map[string]string{
		providers.FinishStop:          "end_turn",
		providers.FinishToolCalls:     "tool_use",
		providers.FinishLength:        "max_tokens",
		providers.FinishStopSequence:  "stop_sequence",
		providers.FinishPauseTurn:     "pause_turn",
		providers.FinishContentFilter: "refusal",
	} {
		ps := panggilStreamMessages(t, &aliranTiruan{ev: []*providers.StreamEvent{
			peristiwa("hai"),
			{FinishReason: fr, Usage: &providers.Usage{InputTokens: 2, OutputTokens: 1, TotalTokens: 3}},
		}})
		var got any
		for _, p := range ps {
			if p.nama == "message_delta" {
				got = muatJSON(t, p)["delta"].(map[string]any)["stop_reason"]
			}
		}
		if got != mau {
			t.Errorf("finish %q: stop_reason = %v, mau %q", fr, got, mau)
		}
	}

	// Non-streaming: pilihan tanpa finish reason juga null, bukan end_turn.
	prov2 := providerSukses()
	prov2.chat = func(_ context.Context, _ *providers.ChatRequest) (*providers.ChatResponse, error) {
		return &providers.ChatResponse{
			ID:  "chatcmpl-x",
			Raw: json.RawMessage(`{"id":"chatcmpl-x","choices":[{"index":0,"message":{"role":"assistant","content":"hai"}}]}`),
			Choices: []providers.Choice{{Index: 0,
				Message: providers.Message{Role: providers.RoleAssistant, Content: "hai"}}},
		}, nil
	}
	s2, sink2 := susunDenganPencatat(t, prov2, nil)
	w2 := s2.panggil(t, http.MethodPost, "/messages",
		`{"model":"gpt-4o-mini","max_tokens":10,"messages":[{"role":"user","content":"halo"}]}`, nil)
	if w2.Code != http.StatusOK {
		t.Fatalf("non-stream tanpa finish: status = %d, mau 200: %s", w2.Code, w2.Body.String())
	}
	var obj map[string]any
	if err := json.Unmarshal(w2.Body.Bytes(), &obj); err != nil {
		t.Fatalf("body bukan JSON: %v", err)
	}
	nilai, ada = obj["stop_reason"]
	if !ada || nilai != nil {
		t.Errorf("non-stream stop_reason = %v (ada=%v), mau null eksplisit", nilai, ada)
	}
	tercatat = false
	for _, n := range sink2.satu(t).Notes {
		if n.Kind == "finish_reason_unknown" && strings.Contains(n.Message, "tidak menyebut") {
			tercatat = true
		}
	}
	if !tercatat {
		t.Error("jejak non-stream tidak mencatat finish reason hilang")
	}
}
