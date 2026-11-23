package gateway

// Spek pengunci Batch Perbaikan #37 Unit 4 (B-1390 s/d B-1396), diadaptasi
// dari tes bukti sensus Putaran Bersih #37 pekerja W-C (pb37wc_test.go,
// K37-24…K37-30). Semua penolakan di sini mengikuti preseden terkunci:
// B-1308 (kehilangan data senyap di decode = error), B-1310 (tool tanpa
// nama ditolak), B-1311 (parameters non-objek ditolak di codec Chat),
// B-331 (permintaan tanpa pesan percakapan ditolak).

import (
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// Kontrol positif — bentuk sah di semua permukaan yang disentuh unit ini
// harus tetap diterima, dan penjaga lama (B-1311 di Chat, allowed_tools,
// gerbang input kosong tanpa instructions) harus tetap bekerja.
func TestB1390SampaiB1396KontrolPositif(t *testing.T) {
	// Chat: deklarasi tool sah (parameters objek) diterima.
	if _, err := DecodeChatRequest([]byte(`{"model":"m","messages":[{"role":"user","content":"halo"}],"tools":[{"type":"function","function":{"name":"f","parameters":{"type":"object"}}}]}`)); err != nil {
		t.Fatalf("kontrol chat tool sah ditolak: %v", err)
	}
	// Chat: parameters non-objek DITOLAK (B-1311, permukaan yang sudah diperbaiki).
	if _, err := DecodeChatRequest([]byte(`{"model":"m","messages":[{"role":"user","content":"halo"}],"tools":[{"type":"function","function":{"name":"f","parameters":"bukan-objek"}}]}`)); err == nil {
		t.Fatal("kontrol B-1311: parameters string di Chat harus ditolak")
	}
	// Anthropic: tool bernama + skema objek + gambar base64 sah diterima utuh.
	req, err := DecodeAnthropicMessagesRequest([]byte(`{"model":"m","max_tokens":64,"messages":[{"role":"user","content":[{"type":"text","text":"apa ini?"},{"type":"image","source":{"type":"base64","media_type":"image/png","data":"aGVsbG8="}}]}],"tools":[{"name":"f","input_schema":{"type":"object"}}]}`))
	if err != nil {
		t.Fatalf("kontrol anthropic sah ditolak: %v", err)
	}
	if len(req.Tools) != 1 || req.Tools[0].Function.Name != "f" {
		t.Fatalf("kontrol anthropic: tools=%+v", req.Tools)
	}
	adaGambar := false
	for _, m := range req.Messages {
		for _, p := range m.Parts {
			if p.Type == providers.PartTypeImageURL {
				adaGambar = true
			}
		}
	}
	if !adaGambar {
		t.Fatal("kontrol anthropic: gambar sah harus menjadi ContentPart")
	}
	// Anthropic: block tak dikenal DITOLAK (preseden penolakan eksplisit).
	if _, err := DecodeAnthropicMessagesRequest([]byte(`{"model":"m","max_tokens":64,"messages":[{"role":"user","content":[{"type":"tipe_asing","text":"x"}]}]}`)); err == nil {
		t.Fatal("kontrol anthropic: block asing harus ditolak")
	}
	// Responses: input kosong TANPA instructions ditolak (gerbang yang ada bekerja).
	if _, err := uraiPermintaanResponses([]byte(`{"model":"m","input":[]}`)); err == nil {
		t.Fatal("kontrol responses: input [] tanpa instructions harus ditolak")
	}
	// Responses: permintaan lengkap sah diterima.
	if _, err := uraiPermintaanResponses([]byte(`{"model":"m","input":"halo","tools":[{"type":"function","name":"f","parameters":{"type":"object"}}]}`)); err != nil {
		t.Fatalf("kontrol responses sah ditolak: %v", err)
	}
	// Responses tool_choice: allowed_tools ditolak; function bernama diterjemahkan.
	if _, err := uraiToolChoiceResponses([]byte(`{"type":"allowed_tools","tools":[]}`), nil); err == nil {
		t.Fatal("kontrol responses: allowed_tools harus ditolak")
	}
	tc, err := uraiToolChoiceResponses([]byte(`{"type":"function","name":"f"}`), nil)
	if err != nil || !strings.Contains(string(tc), `"name":"f"`) {
		t.Fatalf("kontrol responses: function bernama harus diterjemahkan, dapat %s err=%v", tc, err)
	}
	// Responses text.format: json_schema lengkap diterjemahkan; tipe asing ditolak.
	rf, err := uraiFormatTeksResponses([]byte(`{"type":"json_schema","name":"skema","schema":{"type":"object"},"strict":true}`))
	if err != nil || !strings.Contains(string(rf), `"schema":{"type":"object"}`) {
		t.Fatalf("kontrol responses: json_schema lengkap harus diterjemahkan, dapat %s err=%v", rf, err)
	}
	if _, err := uraiFormatTeksResponses([]byte(`{"type":"tipe_asing"}`)); err == nil {
		t.Fatal("kontrol responses: text.format asing harus ditolak")
	}
	// teksPermintaan (sisi permintaan) MEMUAT argumen tool_call (V-GW-49).
	permintaan := &providers.ChatRequest{Messages: []providers.Message{{
		Role: providers.RoleAssistant,
		ToolCalls: []providers.ToolCall{{ID: "c1", Type: "function",
			Function: providers.FunctionCall{Name: "kirim", Arguments: `{"alamat":"PENANDA37"}`}}},
	}}}
	if !strings.Contains(teksPermintaan(permintaan), "PENANDA37") {
		t.Fatal("kontrol: teksPermintaan harus memuat argumen tool_call")
	}
}

// B-1390: block image Anthropic bersumber kosong adalah kehilangan data
// senyap di decode (pola B-1308) — harus menjadi error, bukan dibuang.
func TestB1390GambarAnthropicTanpaSumberDitolak(t *testing.T) {
	_, err := DecodeAnthropicMessagesRequest([]byte(`{"model":"m","max_tokens":64,"messages":[{"role":"user","content":[{"type":"text","text":"jelaskan gambar ini"},{"type":"image","source":{"type":"base64","media_type":"image/png","data":""}}]}]}`))
	if err == nil {
		t.Fatal("B-1390: block image bersumber kosong harus ditolak di pintu (seperti block asing/document tanpa sumber), bukan dibuang senyap")
	}
}

func TestB1390GambarToolResultAnthropicDitolak(t *testing.T) {
	_, err := DecodeAnthropicMessagesRequest([]byte(`{"model":"m","max_tokens":64,"messages":[{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":[{"type":"text","text":"hasilnya"},{"type":"image","source":{"type":"url","url":""}}]}]}]}`))
	if err == nil {
		t.Fatal("B-1390: gambar di dalam tool_result bersumber kosong harus ditolak, bukan dibuang senyap")
	}
}

// B-1391: deklarasi tool Anthropic tanpa nama ditolak di pintu (jalur
// deklarasi dari B-1310; codec Chat dan Responses sudah menolaknya).
func TestB1391DeklarasiToolAnthropicTanpaNama(t *testing.T) {
	req, err := DecodeAnthropicMessagesRequest([]byte(`{"model":"m","max_tokens":64,"messages":[{"role":"user","content":"halo"}],"tools":[{"name":"","description":"d","input_schema":{"type":"object"}}]}`))
	if err != nil {
		return // ditolak di pintu = perilaku yang dikunci
	}
	t.Fatalf("B-1391: deklarasi tool Anthropic bernama kosong harus ditolak di pintu; decode lolos dengan Tools[0].Function.Name=%q", req.Tools[0].Function.Name)
}

// B-1392: parameters/input_schema tool non-objek ditolak di pintu
// Anthropic dan Responses — penjaga B-1311 yang sama seperti codec Chat.
func TestB1392ParametersNonObjekAnthropic(t *testing.T) {
	for _, skema := range []string{`"bukan-objek"`, `null`, `123`, `[1,2]`} {
		body := `{"model":"m","max_tokens":64,"messages":[{"role":"user","content":"halo"}],"tools":[{"name":"f","input_schema":` + skema + `}]}`
		if _, err := DecodeAnthropicMessagesRequest([]byte(body)); err == nil {
			t.Errorf("B-1392: input_schema %s harus ditolak di pintu Anthropic (B-1311 di Chat menolak padanannya); decode lolos", skema)
		}
	}
}

func TestB1392ParametersNonObjekResponses(t *testing.T) {
	for _, skema := range []string{`"bukan-objek"`, `null`, `123`, `[1,2]`} {
		body := `{"model":"m","input":"halo","tools":[{"type":"function","name":"f","parameters":` + skema + `}]}`
		if _, err := uraiPermintaanResponses([]byte(body)); err == nil {
			t.Errorf("B-1392: parameters %s harus ditolak di pintu Responses (B-1311 di Chat menolak padanannya); decode lolos", skema)
		}
	}
}

// B-1393: instructions saja tidak menyelamatkan permintaan Responses
// tanpa satu pun pesan percakapan (gerbang B-331).
func TestB1393ResponsesInstructionsTanpaPesanPercakapan(t *testing.T) {
	for _, body := range []string{
		`{"model":"m","instructions":"kamu asisten","input":[]}`,
		`{"model":"m","instructions":"kamu asisten","input":[{"type":"reasoning","summary":[]}]}`,
	} {
		req, err := uraiPermintaanResponses([]byte(body))
		if err != nil {
			continue // ditolak = perilaku yang dikunci
		}
		t.Errorf("B-1393: instructions tanpa satu pun pesan percakapan harus ditolak (selaras B-331); body %s lolos dengan %d pesan (peran pertama %q)", body, len(req.Messages), req.Messages[0].Role)
	}
}

// B-1394: tool_choice Responses di luar subset ditolak eksplisit;
// function/custom tanpa nama ditolak, bukan pemaksaan bernama kosong.
func TestB1394ToolChoiceResponsesDiLuarSubset(t *testing.T) {
	if out, err := uraiToolChoiceResponses([]byte(`{"type":"function"}`), nil); err == nil {
		t.Errorf("B-1394a: tool_choice function tanpa nama harus ditolak; diterjemahkan menjadi %s tanpa error", out)
	}
	if out, err := uraiToolChoiceResponses([]byte(`{"type":"file_search"}`), nil); err == nil {
		t.Errorf("B-1394b: tool_choice bertipe tak dikenal harus ditolak eksplisit; diteruskan mentah %s tanpa error", out)
	}
	if out, err := uraiToolChoiceResponses([]byte(`"banana"`), nil); err == nil {
		t.Errorf("B-1394c: tool_choice string di luar auto/none/required harus ditolak; diteruskan mentah %s tanpa error", out)
	}
}

// B-1395: text.format json_schema tanpa name dan/atau schema ditolak,
// bukan difabrikasi menjadi {"name":"","schema":null}.
func TestB1395FormatTeksJsonSchemaTakLengkap(t *testing.T) {
	for _, body := range []string{
		`{"type":"json_schema"}`,
		`{"type":"json_schema","name":"skema"}`,
		`{"type":"json_schema","schema":{"type":"object"}}`,
	} {
		out, err := uraiFormatTeksResponses([]byte(body))
		if err == nil {
			t.Errorf("B-1395: text.format %s tanpa name/schema lengkap harus ditolak di pintu; diterjemahkan menjadi %s tanpa error", body, out)
		}
	}
}

// B-1396: teksJawaban memuat argumen tool_call respons (cermin
// teksPermintaan V-GW-49) supaya SaringJawaban memeriksanya.
func TestB1396TeksJawabanMemuatArgumenTool(t *testing.T) {
	resp := &providers.ChatResponse{Choices: []providers.Choice{{
		Message: providers.Message{
			Role: providers.RoleAssistant,
			ToolCalls: []providers.ToolCall{{ID: "c1", Type: "function",
				Function: providers.FunctionCall{Name: "kirim", Arguments: `{"alamat":"PENANDA37"}`}}},
		},
		FinishReason: providers.FinishToolCalls,
	}}}
	teks := teksJawaban(resp)
	if !strings.Contains(teks, "PENANDA37") {
		t.Fatalf("B-1396: teksJawaban harus memuat argumen tool_call jawaban (selaras teksPermintaan V-GW-49) supaya SaringJawaban memeriksanya; dapat %q", teks)
	}
}
