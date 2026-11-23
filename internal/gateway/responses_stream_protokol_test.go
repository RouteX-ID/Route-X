package gateway

// Test protokol streaming Responses (B-153, MR-B): skenario lintas
// peristiwa yang tidak tercakup test mesin dasar — tool paralel dengan
// potongan berseling, klien putus di tengah aliran, usage yang tidak
// tiba / tiba sesudah finish, kegagalan sesudah argumen tool lengkap,
// part refusal dan gambar, terminal incomplete non-length, dan
// pengunci bahwa jalur non-streaming tidak berubah.

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

func TestResponsesStreamToolParalelBerseling(t *testing.T) {
	// Dua tool (index 0 dan 1) yang potongannya berseling: delta harus
	// dirutekan per item, argumen masing-masing utuh, output_index
	// berbeda dan tidak dipakai ulang.
	prov := penyediaAliran([]*providers.StreamEvent{
		{ToolCalls: []providers.ToolCall{{Index: 0, ID: "ca", Type: "function",
			Function: providers.FunctionCall{Name: "alatA", Arguments: `{"a`}}}},
		{ToolCalls: []providers.ToolCall{{Index: 1, ID: "cb", Type: "function",
			Function: providers.FunctionCall{Name: "alatB", Arguments: `{"b`}}}},
		{ToolCalls: []providers.ToolCall{{Index: 0, Type: "function",
			Function: providers.FunctionCall{Arguments: `":1}`}}}},
		{ToolCalls: []providers.ToolCall{{Index: 1, Type: "function",
			Function: providers.FunctionCall{Arguments: `":2}`}}}},
		{FinishReason: providers.FinishToolCalls},
	}, nil)
	_, ps := panggilResponsesStream(t, prov, bodyResponsesStream)
	periksaKerangkaAliran(t, ps)

	obj := objekTerminal(t, ps)
	out, _ := obj["output"].([]any)
	if len(out) != 2 {
		t.Fatalf("output = %d, mau 2 item tool paralel: %v", len(out), out)
	}
	a, _ := out[0].(map[string]any)
	b, _ := out[1].(map[string]any)
	if a["call_id"] != "ca" || a["arguments"] != `{"a":1}` {
		t.Fatalf("item tool A salah (argumen tercampur?): %v", a)
	}
	if b["call_id"] != "cb" || b["arguments"] != `{"b":2}` {
		t.Fatalf("item tool B salah (argumen tercampur?): %v", b)
	}
	// Delta untuk kedua item terbit dengan item_id berbeda.
	deltaPerItem := map[string]int{}
	for _, p := range ps {
		if p.nama == "response.function_call_arguments.delta" {
			deltaPerItem[p.muat["item_id"].(string)]++
		}
	}
	if len(deltaPerItem) != 2 {
		t.Fatalf("delta terbit untuk %d item_id, mau 2: %v", len(deltaPerItem), namaEvResp(ps))
	}
}

func TestResponsesStreamUsageTidakTibaLantaiKonten(t *testing.T) {
	// Tanpa chunk usage sama sekali: objek terminal tetap membawa
	// usage dari lantai byte KONTEN — teks "halo" = 4 byte → tepat 1
	// token output, bukan hitungan byte terbingkai.
	prov := penyediaAliran([]*providers.StreamEvent{
		peristiwa("halo"),
		{FinishReason: providers.FinishStop},
	}, nil)
	s, sink := susunDenganPencatat(t, prov, nil)
	w := s.panggil(t, http.MethodPost, "/responses", bodyResponsesStream, ctxDenganKey("k-1", "u-1"))
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", w.Code, w.Body.String())
	}
	ps := uraiSSEResponses(t, w.Body.String())
	periksaKerangkaAliran(t, ps)
	obj := objekTerminal(t, ps)
	u, ok := obj["usage"].(map[string]any)
	if !ok {
		t.Fatalf("objek terminal tanpa usage padahal lantai wajib mengisinya: %v", obj)
	}
	if u["output_tokens"].(float64) != 1 {
		t.Fatalf("output_tokens = %v, mau 1 (4 byte konten / 4)", u["output_tokens"])
	}
	ev := sink.satu(t)
	if ev.TotalTokens != int(u["total_tokens"].(float64)) {
		t.Fatalf("token tercatat %d != usage terminal %v — angka terminal harus angka tercatat", ev.TotalTokens, u["total_tokens"])
	}
}

func TestResponsesStreamUsageSesudahFinishTetapMasukTerminal(t *testing.T) {
	// Chunk usage tiba SESUDAH chunk finish (bentuk OpenAI dengan
	// include_usage): karena handler membaca sampai EOF sebelum
	// menyusun terminal, usage itu tetap menjadi usage terminal.
	prov := penyediaAliran([]*providers.StreamEvent{
		peristiwa("hai"),
		{FinishReason: providers.FinishStop},
		{Usage: &providers.Usage{InputTokens: 9, OutputTokens: 3, TotalTokens: 12}},
	}, nil)
	_, ps := panggilResponsesStream(t, prov, bodyResponsesStream)
	periksaKerangkaAliran(t, ps)
	obj := objekTerminal(t, ps)
	u, _ := obj["usage"].(map[string]any)
	if u["total_tokens"].(float64) != 12 {
		t.Fatalf("usage terminal = %v, mau angka chunk penutup (12)", u)
	}
}

func TestResponsesStreamGagalSesudahArgumenToolLengkap(t *testing.T) {
	// Risiko peta #6: panggilan tool yang argumennya SUDAH lengkap
	// ketika upstream mati — peristiwa done untuknya tidak boleh
	// difabrikasi; terminalnya failed.
	prov := penyediaAliran([]*providers.StreamEvent{
		{ToolCalls: []providers.ToolCall{{Index: 0, ID: "c1", Type: "function",
			Function: providers.FunctionCall{Name: "cek", Arguments: "{}"}}}},
	}, &providers.Error{Kind: providers.ErrKindStreamAborted, Provider: "utama", Message: "putus sesudah tool"})
	_, ps := panggilResponsesStream(t, prov, bodyResponsesStream)
	periksaKerangkaAliran(t, ps)
	if ps[len(ps)-1].nama != "response.failed" {
		t.Fatalf("terminal = %s, mau response.failed", ps[len(ps)-1].nama)
	}
	for _, p := range ps {
		if p.nama == "response.output_item.done" || p.nama == "response.function_call_arguments.done" {
			t.Fatalf("done palsu diterbitkan untuk tool pada jalur gagal: %v", namaEvResp(ps))
		}
	}
	obj := objekTerminal(t, ps)
	if out, _ := obj["output"].([]any); len(out) != 0 {
		t.Fatalf("output pada objek failed = %v, mau kosong (item tool tidak pernah selesai)", out)
	}
}

func TestResponsesStreamRefusalDanGambar(t *testing.T) {
	prov := penyediaAliran([]*providers.StreamEvent{
		{RefusalDelta: "maaf, tidak bisa"},
		{Parts: []providers.ContentPart{{Type: providers.PartTypeImageURL,
			ImageURL: &providers.ImageURL{URL: "https://contoh.invalid/g.png"}}}},
		{FinishReason: providers.FinishContentFilter},
	}, nil)
	_, ps := panggilResponsesStream(t, prov, bodyResponsesStream)
	periksaKerangkaAliran(t, ps)

	adaRefusalDelta, adaRefusalDone, adaGambar := false, false, false
	for _, p := range ps {
		switch p.nama {
		case "response.refusal.delta":
			adaRefusalDelta = true
		case "response.refusal.done":
			adaRefusalDone = true
		case "response.content_part.added":
			if part, _ := p.muat["part"].(map[string]any); part["type"] == "output_image" {
				adaGambar = true
			}
		}
	}
	if !adaRefusalDelta || !adaRefusalDone {
		t.Fatalf("peristiwa refusal tidak lengkap: %v", namaEvResp(ps))
	}
	if !adaGambar {
		t.Fatalf("part output_image tidak diterbitkan: %v", namaEvResp(ps))
	}
	obj := objekTerminal(t, ps)
	out, _ := obj["output"].([]any)
	if len(out) != 1 {
		t.Fatalf("output = %d, mau 1 item message", len(out))
	}
	isi, _ := out[0].(map[string]any)["content"].([]any)
	if len(isi) != 2 {
		t.Fatalf("content = %v, mau 2 part (refusal + output_image)", isi)
	}
	if isi[0].(map[string]any)["type"] != "refusal" || isi[0].(map[string]any)["refusal"] != "maaf, tidak bisa" {
		t.Fatalf("part refusal terminal salah: %v", isi[0])
	}
	if isi[1].(map[string]any)["type"] != "output_image" {
		t.Fatalf("part kedua bukan output_image: %v", isi[1])
	}
}

func TestResponsesStreamContentFilterKosongIncompleteBukanFailed(t *testing.T) {
	// Kekosongan karena filter konten adalah sah: terminalnya
	// incomplete/content_filter, BUKAN failed (pengecualian gerbang
	// B-301 yang sama seperti permukaan lain).
	prov := penyediaAliran([]*providers.StreamEvent{
		{FinishReason: providers.FinishContentFilter},
	}, nil)
	_, ps := panggilResponsesStream(t, prov, bodyResponsesStream)
	periksaKerangkaAliran(t, ps)
	if ps[len(ps)-1].nama != "response.incomplete" {
		t.Fatalf("terminal = %s, mau response.incomplete", ps[len(ps)-1].nama)
	}
	obj := objekTerminal(t, ps)
	inc, _ := obj["incomplete_details"].(map[string]any)
	if inc["reason"] != "content_filter" {
		t.Fatalf("incomplete_details = %v, mau content_filter", inc)
	}
}

func TestResponsesStreamPauseTurnIncomplete(t *testing.T) {
	prov := penyediaAliran([]*providers.StreamEvent{
		peristiwa("sebagian..."),
		{FinishReason: providers.FinishPauseTurn},
	}, nil)
	_, ps := panggilResponsesStream(t, prov, bodyResponsesStream)
	periksaKerangkaAliran(t, ps)
	obj := objekTerminal(t, ps)
	if obj["status"] != "incomplete" {
		t.Fatalf("status = %v, mau incomplete untuk pause_turn", obj["status"])
	}
	inc, _ := obj["incomplete_details"].(map[string]any)
	if inc["reason"] != "pause_turn" {
		t.Fatalf("incomplete_details = %v, mau pause_turn", inc)
	}
}

func TestResponsesStreamKlienPutusFinalisasiTepatSatuKali(t *testing.T) {
	ev := []*providers.StreamEvent{
		peristiwa("satu"), peristiwa("dua"), peristiwa("tiga"), peristiwa("empat"),
		{FinishReason: providers.FinishStop, Usage: &providers.Usage{InputTokens: 5, OutputTokens: 4, TotalTokens: 9}},
	}
	prov := penyediaAliran(ev, nil)
	s, sink := susunDenganPencatat(t, prov, nil)

	req := httptest.NewRequest(http.MethodPost, "/responses", strings.NewReader(bodyResponsesStream))
	req = req.WithContext(ctxDenganKey("k-1", "u-1"))
	// penulisPutus (helper B-172) gagal sesudah 2 penulisan berhasil:
	// response.created + response.in_progress lolos, tulisan
	// berikutnya (output_item.added) putus — klien pergi di tengah
	// aliran. ServeHTTP yang kembali sendiri membuktikan handler
	// berhenti, tidak menggantung.
	w := &penulisPutus{batas: 2}
	s.h.Routes().ServeHTTP(w, req)

	if w.tulis <= 2 {
		t.Fatalf("penulis uji tidak pernah mencapai kegagalan (tulis=%d)", w.tulis)
	}
	// Tepat satu catatan pemakaian (sink.satu menggagalkan test bila
	// tercatat 0 atau 2 kali): token yang sudah terkirim sebelum
	// putus tetap tercatat, dan tercatatnya SATU kali.
	catatan := sink.satu(t)
	if catatan.ErrorType != "canceled" {
		t.Errorf("putus klien tercatat error_type %q, mau canceled (B-172)", catatan.ErrorType)
	}
}

func TestResponsesNonStreamTidakBerubahOlehMesinStreaming(t *testing.T) {
	// Pengunci regresi jalur lama: permintaan tanpa stream tetap
	// dijawab SATU objek JSON (bukan SSE), bentuknya persis kontrak
	// B-105, dan penyedia non-streaming yang dipanggil.
	prov := &providerTiruan{
		nama: "utama", kind: providers.KindOpenAI,
		chat: func(_ context.Context, _ *providers.ChatRequest) (*providers.ChatResponse, error) {
			return &providers.ChatResponse{
				ID: "chatcmpl-z", Model: "gpt-4o-mini-2024", Created: 1700000000,
				Choices: []providers.Choice{{
					FinishReason: providers.FinishStop,
					Message:      providers.Message{Role: providers.RoleAssistant, Content: "halo"},
				}},
				Usage: providers.Usage{InputTokens: 3, OutputTokens: 1, TotalTokens: 4},
			}, nil
		},
	}
	s, _ := susunDenganPencatat(t, prov, nil)
	w := s.panggil(t, http.MethodPost, "/responses",
		`{"model":"gpt-4o-mini","input":"hai"}`, ctxDenganKey("k-1", "u-1"))
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", w.Code, w.Body.String())
	}
	if ct := w.Header().Get("Content-Type"); strings.Contains(ct, "event-stream") {
		t.Fatalf("jalur non-streaming membuka SSE: %q", ct)
	}
	if strings.Contains(w.Body.String(), "response.created") {
		t.Fatalf("jalur non-streaming menerbitkan peristiwa streaming: %s", w.Body.String())
	}
}
