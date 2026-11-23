package gateway

// Test mesin peristiwa streaming Responses (B-153): urutan peristiwa
// terhadap upstream palsu terskrip, bentuk terminal tiga keadaan,
// identitas tool, custom tool, dan pencatatan jejak. Skenario protokol
// yang lebih luas (paralel, putus klien, lantai tanpa usage) ada di
// responses_stream_protokol_test.go.

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// evResp adalah satu peristiwa SSE Responses terurai: nama event dan
// payload JSON-nya sebagai map (dibangun di atas uraikanSSE bersama).
type evResp struct {
	nama string
	muat map[string]any
}

func uraiSSEResponses(t *testing.T, body string) []evResp {
	t.Helper()
	mentah := uraikanSSE(t, body)
	hasil := make([]evResp, 0, len(mentah))
	for _, m := range mentah {
		var muat map[string]any
		if err := json.Unmarshal([]byte(m.muat), &muat); err != nil {
			t.Fatalf("data peristiwa %s bukan JSON sah: %v (%s)", m.nama, err, m.muat)
		}
		hasil = append(hasil, evResp{nama: m.nama, muat: muat})
	}
	return hasil
}

func namaEvResp(ps []evResp) []string {
	out := make([]string, len(ps))
	for i, p := range ps {
		out[i] = p.nama
	}
	return out
}

// periksaKerangkaAliran adalah asersi yang berlaku untuk SEMUA skenario:
// sequence_number monoton mulai 0 tanpa celah, nama event == type
// payload, dan tepat satu peristiwa terminal di posisi terakhir.
func periksaKerangkaAliran(t *testing.T, ps []evResp) {
	t.Helper()
	if len(ps) == 0 {
		t.Fatal("tidak ada peristiwa sama sekali")
	}
	terminal := 0
	for i, p := range ps {
		if p.muat["type"] != p.nama {
			t.Fatalf("peristiwa %d: nama %q != type payload %q", i, p.nama, p.muat["type"])
		}
		seq, ok := p.muat["sequence_number"].(float64)
		if !ok || int(seq) != i {
			t.Fatalf("peristiwa %d (%s): sequence_number = %v, mau %d (monoton tanpa celah)", i, p.nama, p.muat["sequence_number"], i)
		}
		switch p.nama {
		case "response.completed", "response.incomplete", "response.failed":
			terminal++
			if i != len(ps)-1 {
				t.Fatalf("peristiwa terminal %s bukan yang terakhir (index %d dari %d)", p.nama, i, len(ps))
			}
		}
	}
	if terminal != 1 {
		t.Fatalf("peristiwa terminal = %d, mau tepat 1; urutan: %v", terminal, namaEvResp(ps))
	}
}

// objekTerminal mengambil objek response dari peristiwa terminal.
func objekTerminal(t *testing.T, ps []evResp) map[string]any {
	t.Helper()
	terakhir := ps[len(ps)-1]
	obj, ok := terakhir.muat["response"].(map[string]any)
	if !ok {
		t.Fatalf("peristiwa terminal %s tanpa objek response: %v", terakhir.nama, terakhir.muat)
	}
	return obj
}

func penyediaAliran(ev []*providers.StreamEvent, akhir error) *providerTiruan {
	aliran := &aliranTiruan{ev: ev, akhir: akhir}
	return &providerTiruan{
		nama: "utama", kind: providers.KindOpenAI,
		alir: func(_ context.Context, _ *providers.ChatRequest) (providers.Stream, error) {
			return aliran, nil
		},
	}
}

const bodyResponsesStream = `{"model":"gpt-4o-mini","input":"hai","stream":true}`

func panggilResponsesStream(t *testing.T, prov *providerTiruan, body string) (string, []evResp) {
	t.Helper()
	s, _ := susunDenganPencatat(t, prov, nil)
	w := s.panggil(t, http.MethodPost, "/responses", body, ctxDenganKey("k-1", "u-1"))
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200: %s", w.Code, w.Body.String())
	}
	if ct := w.Header().Get("Content-Type"); !strings.Contains(ct, "event-stream") {
		t.Fatalf("Content-Type = %q, mau event-stream", ct)
	}
	isi := w.Body.String()
	return isi, uraiSSEResponses(t, isi)
}

func TestResponsesStreamTeksMurniUrutanEmas(t *testing.T) {
	prov := penyediaAliran([]*providers.StreamEvent{
		peristiwa("ha"),
		peristiwa("lo"),
		{FinishReason: providers.FinishStop, Usage: &providers.Usage{InputTokens: 5, OutputTokens: 2, TotalTokens: 7}},
	}, nil)
	_, ps := panggilResponsesStream(t, prov, bodyResponsesStream)
	periksaKerangkaAliran(t, ps)

	mau := []string{
		"response.created", "response.in_progress",
		"response.output_item.added", "response.content_part.added",
		"response.output_text.delta", "response.output_text.delta",
		"response.output_text.done", "response.content_part.done",
		"response.output_item.done", "response.completed",
	}
	if got := namaEvResp(ps); strings.Join(got, ",") != strings.Join(mau, ",") {
		t.Fatalf("urutan peristiwa salah:\n dapat: %v\n mau:   %v", got, mau)
	}

	obj := objekTerminal(t, ps)
	if obj["status"] != "completed" {
		t.Fatalf("status terminal = %v, mau completed", obj["status"])
	}
	out, _ := obj["output"].([]any)
	if len(out) != 1 {
		t.Fatalf("output terminal = %d item, mau 1", len(out))
	}
	item, _ := out[0].(map[string]any)
	isi, _ := item["content"].([]any)
	if len(isi) != 1 || isi[0].(map[string]any)["text"] != "halo" {
		t.Fatalf("content terminal salah: %v", item["content"])
	}
	u, _ := obj["usage"].(map[string]any)
	if u["input_tokens"].(float64) != 5 || u["output_tokens"].(float64) != 2 || u["total_tokens"].(float64) != 7 {
		t.Fatalf("usage terminal salah: %v", u)
	}
	// ID respons pada created == ID pada terminal.
	created, _ := ps[0].muat["response"].(map[string]any)
	if created["id"] != obj["id"] {
		t.Fatalf("id respons berubah di tengah aliran: %v vs %v", created["id"], obj["id"])
	}
}

func TestResponsesStreamTercatatSebagaiStreaming(t *testing.T) {
	prov := penyediaAliran([]*providers.StreamEvent{
		peristiwa("halo"),
		{FinishReason: providers.FinishStop, Usage: &providers.Usage{InputTokens: 5, OutputTokens: 2, TotalTokens: 7}},
	}, nil)
	s, sink := susunDenganPencatat(t, prov, nil)
	w := s.panggil(t, http.MethodPost, "/responses", bodyResponsesStream, ctxDenganKey("k-1", "u-1"))
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", w.Code, w.Body.String())
	}
	ev := sink.satu(t)
	if !ev.Stream {
		t.Error("permintaan streaming Responses tidak tercatat Stream pada jejak")
	}
	if ev.TotalTokens != 7 {
		t.Errorf("token tercatat = %d, mau 7 (angka terminal)", ev.TotalTokens)
	}
	if ev.ErrorType != "" {
		t.Errorf("permintaan berhasil tercatat ber-error: %q", ev.ErrorType)
	}
}

func TestResponsesStreamToolTerpotongDanTanpaID(t *testing.T) {
	prov := penyediaAliran([]*providers.StreamEvent{
		{ToolCalls: []providers.ToolCall{{Index: 0, ID: "call_9", Type: "function",
			Function: providers.FunctionCall{Name: "cuaca"}}}},
		{ToolCalls: []providers.ToolCall{{Index: 0, Type: "function",
			Function: providers.FunctionCall{Arguments: `{"kota":`}}}},
		{ToolCalls: []providers.ToolCall{{Index: 0, Type: "function",
			Function: providers.FunctionCall{Arguments: `"Jakarta"}`}}}},
		{FinishReason: providers.FinishToolCalls},
	}, nil)
	_, ps := panggilResponsesStream(t, prov, bodyResponsesStream)
	periksaKerangkaAliran(t, ps)

	mau := []string{
		"response.created", "response.in_progress",
		"response.output_item.added",
		"response.function_call_arguments.delta", "response.function_call_arguments.delta",
		"response.function_call_arguments.done", "response.output_item.done",
		"response.completed",
	}
	if got := namaEvResp(ps); strings.Join(got, ",") != strings.Join(mau, ",") {
		t.Fatalf("urutan peristiwa salah:\n dapat: %v\n mau:   %v", got, mau)
	}
	obj := objekTerminal(t, ps)
	out, _ := obj["output"].([]any)
	if len(out) != 1 {
		t.Fatalf("output = %d, mau 1", len(out))
	}
	fc, _ := out[0].(map[string]any)
	if fc["type"] != "function_call" || fc["call_id"] != "call_9" || fc["name"] != "cuaca" ||
		fc["arguments"] != `{"kota":"Jakarta"}` || fc["status"] != "completed" {
		t.Fatalf("item function_call terminal salah: %v", fc)
	}

	// Varian tanpa ID sama sekali: ID ditempa stabil, argumen utuh.
	prov2 := penyediaAliran([]*providers.StreamEvent{
		{ToolCalls: []providers.ToolCall{{Index: 0, Type: "function",
			Function: providers.FunctionCall{Name: "waktu", Arguments: "{}"}}}},
		{FinishReason: providers.FinishToolCalls},
	}, nil)
	_, ps2 := panggilResponsesStream(t, prov2, bodyResponsesStream)
	periksaKerangkaAliran(t, ps2)
	obj2 := objekTerminal(t, ps2)
	out2, _ := obj2["output"].([]any)
	if len(out2) != 1 {
		t.Fatalf("output tanpa-ID = %d, mau 1 (call tidak boleh hilang senyap)", len(out2))
	}
	fc2, _ := out2[0].(map[string]any)
	if fc2["call_id"] != "call_1" {
		t.Fatalf("call_id tempaan = %v, mau call_1", fc2["call_id"])
	}
}

func TestResponsesStreamCampuranTeksToolTeks(t *testing.T) {
	prov := penyediaAliran([]*providers.StreamEvent{
		peristiwa("sebentar"),
		{ToolCalls: []providers.ToolCall{{Index: 0, ID: "c1", Type: "function",
			Function: providers.FunctionCall{Name: "cek", Arguments: "{}"}}}},
		peristiwa("selesai"),
		{FinishReason: providers.FinishStop},
	}, nil)
	_, ps := panggilResponsesStream(t, prov, bodyResponsesStream)
	periksaKerangkaAliran(t, ps)

	obj := objekTerminal(t, ps)
	out, _ := obj["output"].([]any)
	if len(out) != 3 {
		t.Fatalf("output = %d item, mau 3 (message, function_call, message): %v", len(out), out)
	}
	if out[0].(map[string]any)["type"] != "message" ||
		out[1].(map[string]any)["type"] != "function_call" ||
		out[2].(map[string]any)["type"] != "message" {
		t.Fatalf("jenis item terminal tidak berurutan teks-tool-teks: %v", out)
	}
	// output_index pada peristiwa added harus 0,1,2 berurutan.
	var idx []float64
	for _, p := range ps {
		if p.nama == "response.output_item.added" {
			idx = append(idx, p.muat["output_index"].(float64))
		}
	}
	if len(idx) != 3 || idx[0] != 0 || idx[1] != 1 || idx[2] != 2 {
		t.Fatalf("output_index added = %v, mau [0 1 2]", idx)
	}
}

func TestResponsesStreamLengthMenjadiIncomplete(t *testing.T) {
	prov := penyediaAliran([]*providers.StreamEvent{
		peristiwa("terpotong"),
		{FinishReason: providers.FinishLength},
	}, nil)
	_, ps := panggilResponsesStream(t, prov, bodyResponsesStream)
	periksaKerangkaAliran(t, ps)
	terakhir := ps[len(ps)-1]
	if terakhir.nama != "response.incomplete" {
		t.Fatalf("terminal = %s, mau response.incomplete untuk finish length", terakhir.nama)
	}
	obj := objekTerminal(t, ps)
	if obj["status"] != "incomplete" {
		t.Fatalf("status = %v, mau incomplete", obj["status"])
	}
	inc, _ := obj["incomplete_details"].(map[string]any)
	if inc["reason"] != "max_output_tokens" {
		t.Fatalf("incomplete_details = %v, mau max_output_tokens", inc)
	}
}

func TestResponsesStreamGagalDiTengahTidakDifabrikasi(t *testing.T) {
	prov := penyediaAliran([]*providers.StreamEvent{
		peristiwa("ha"),
	}, &providers.Error{Kind: providers.ErrKindStreamAborted, Provider: "utama", Message: "aliran terputus"})
	s, sink := susunDenganPencatat(t, prov, nil)
	w := s.panggil(t, http.MethodPost, "/responses", bodyResponsesStream, ctxDenganKey("k-1", "u-1"))
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200 (sudah terkunci)", w.Code)
	}
	ps := uraiSSEResponses(t, w.Body.String())
	periksaKerangkaAliran(t, ps)
	terakhir := ps[len(ps)-1]
	if terakhir.nama != "response.failed" {
		t.Fatalf("terminal = %s, mau response.failed; urutan: %v", terakhir.nama, namaEvResp(ps))
	}
	// Ada peristiwa error sebelum failed, dan item message yang terbuka
	// TIDAK ditutup dengan done palsu.
	adaError := false
	for _, p := range ps {
		if p.nama == "error" {
			adaError = true
		}
		if p.nama == "response.output_item.done" || p.nama == "response.output_text.done" {
			t.Fatalf("item terbuka ditutup dengan done palsu pada jalur gagal: %v", namaEvResp(ps))
		}
	}
	if !adaError {
		t.Fatalf("tidak ada peristiwa error sebelum failed: %v", namaEvResp(ps))
	}
	obj := objekTerminal(t, ps)
	if obj["status"] != "failed" {
		t.Fatalf("status objek = %v, mau failed", obj["status"])
	}
	// ID respons pada failed == ID pada created (bukan ID baru).
	created, _ := ps[0].muat["response"].(map[string]any)
	if created["id"] != obj["id"] {
		t.Fatalf("id failed berbeda dari id created: %v vs %v", obj["id"], created["id"])
	}
	// Jejak tercatat GAGAL, bukan sukses.
	ev := sink.satu(t)
	if ev.ErrorType == "" && ev.StatusCode == http.StatusOK {
		t.Errorf("kegagalan tengah aliran tercatat sebagai sukses bersih")
	}
}

func TestResponsesStreamKosongAdalahKegagalan(t *testing.T) {
	// Aliran yang membuka tetapi tidak menghasilkan isi terbit apa pun
	// (hanya penalaran, yang memang tidak diterbitkan permukaan ini):
	// gerbang B-301 di handler — response.failed di dalam SSE, bukan
	// completed ber-output kosong.
	prov := penyediaAliran([]*providers.StreamEvent{
		{ReasoningDelta: "berpikir panjang lebar"},
		{FinishReason: providers.FinishStop},
	}, nil)
	_, ps := panggilResponsesStream(t, prov, bodyResponsesStream)
	periksaKerangkaAliran(t, ps)
	if ps[len(ps)-1].nama != "response.failed" {
		t.Fatalf("aliran tanpa isi terbit ditutup sebagai %s, mau response.failed (B-301)", ps[len(ps)-1].nama)
	}

	// Aliran yang benar-benar kosong (nol peristiwa) gagal lebih
	// awal: intipan ExecuteStream menjadikannya kegagalan MEMBUKA,
	// dijawab envelope HTTP sebelum SSE — failover masih sah di sana.
	prov2 := penyediaAliran(nil, nil)
	s, _ := susunDenganPencatat(t, prov2, nil)
	w := s.panggil(t, http.MethodPost, "/responses", bodyResponsesStream, ctxDenganKey("k-1", "u-1"))
	if w.Code == http.StatusOK {
		t.Fatalf("aliran nol-peristiwa dijawab 200: %s", w.Body.String())
	}
	if ct := w.Header().Get("Content-Type"); strings.Contains(ct, "event-stream") {
		t.Fatalf("aliran nol-peristiwa membuka SSE: %q", ct)
	}
}

func TestResponsesStreamCustomToolTidakBocorPembungkus(t *testing.T) {
	body := `{"model":"gpt-4o-mini","input":"jalankan ls","stream":true,` +
		`"tools":[{"type":"custom","name":"exec","description":"jalankan perintah"}]}`
	prov := penyediaAliran([]*providers.StreamEvent{
		{ToolCalls: []providers.ToolCall{{Index: 0, ID: "call_x", Type: "function",
			Function: providers.FunctionCall{Name: "exec", Arguments: `{"inp`}}}},
		{ToolCalls: []providers.ToolCall{{Index: 0, Type: "function",
			Function: providers.FunctionCall{Arguments: `ut":"ls -la"}`}}}},
		{FinishReason: providers.FinishToolCalls},
	}, nil)
	_, ps := panggilResponsesStream(t, prov, body)
	periksaKerangkaAliran(t, ps)

	// Fragmen argumen mentah dari upstream (potongan pembungkus
	// {"input": ...}) tidak boleh muncul sebagai nilai delta apa pun:
	// yang boleh terbit hanyalah input yang sudah diurai ("ls -la").
	for _, p := range ps {
		if d, ok := p.muat["delta"].(string); ok &&
			(strings.Contains(d, `{"inp`) || strings.Contains(d, `ut":`)) {
			t.Fatalf("fragmen pembungkus custom bocor mentah sebagai delta pada %s: %q", p.nama, d)
		}
	}
	nama := namaEvResp(ps)
	for _, n := range nama {
		if n == "response.function_call_arguments.delta" {
			t.Fatalf("tool custom menerbitkan delta argumen function: %v", nama)
		}
	}
	var deltaCustom []string
	for _, p := range ps {
		if p.nama == "response.custom_tool_call_input.delta" {
			deltaCustom = append(deltaCustom, p.muat["delta"].(string))
		}
	}
	if len(deltaCustom) != 1 || deltaCustom[0] != "ls -la" {
		t.Fatalf("custom_tool_call_input.delta = %v, mau tepat satu berisi input utuh", deltaCustom)
	}
	obj := objekTerminal(t, ps)
	out, _ := obj["output"].([]any)
	if len(out) != 1 {
		t.Fatalf("output = %d, mau 1", len(out))
	}
	ctc, _ := out[0].(map[string]any)
	if ctc["type"] != "custom_tool_call" || ctc["input"] != "ls -la" || ctc["call_id"] != "call_x" {
		t.Fatalf("item custom terminal salah: %v", ctc)
	}
}

func TestUraiResponsesCustomToolDanRiwayat(t *testing.T) {
	req, err := uraiPermintaanResponses([]byte(`{
		"model": "m1",
		"input": [
			{"type": "custom_tool_call", "call_id": "call_1", "name": "exec", "input": "ls"},
			{"type": "custom_tool_call_output", "call_id": "call_1", "output": "berkas.txt"}
		],
		"tools": [{"type": "custom", "name": "exec", "description": "d"}],
		"tool_choice": {"type": "custom", "name": "exec"}
	}`))
	if err != nil {
		t.Fatal(err)
	}
	if !req.CustomTools["exec"] {
		t.Fatalf("tool custom tidak ditandai: %v", req.CustomTools)
	}
	if len(req.Tools) != 1 || req.Tools[0].Function.Name != "exec" {
		t.Fatalf("tool custom tidak diterjemahkan ke function kanonik: %+v", req.Tools)
	}
	if !strings.Contains(string(req.Tools[0].Function.Parameters), `"input"`) {
		t.Fatalf("skema tool custom tanpa parameter input: %s", req.Tools[0].Function.Parameters)
	}
	if len(req.Messages) != 2 {
		t.Fatalf("pesan = %d, mau 2 (assistant+tool)", len(req.Messages))
	}
	asst := req.Messages[0]
	if len(asst.ToolCalls) != 1 || asst.ToolCalls[0].Function.Arguments != `{"input":"ls"}` {
		t.Fatalf("riwayat custom_tool_call salah: %+v", asst.ToolCalls)
	}
	tool := req.Messages[1]
	if tool.Role != providers.RoleTool || tool.ToolCallID != "call_1" || tool.Content != "berkas.txt" {
		t.Fatalf("riwayat custom_tool_call_output salah: %+v", tool)
	}
	if !strings.Contains(string(req.ToolChoice), `"function":{"name":"exec"}`) {
		t.Fatalf("tool_choice custom tidak diterjemahkan: %s", req.ToolChoice)
	}
	// Format grammar ditolak eksplisit.
	if _, err := uraiPermintaanResponses([]byte(`{
		"model": "m1", "input": "x",
		"tools": [{"type": "custom", "name": "exec", "format": {"type": "grammar"}}]
	}`)); err == nil {
		t.Fatal("format grammar harus ditolak eksplisit")
	}
}
