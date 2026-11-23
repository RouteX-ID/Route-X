package gateway

// Spek pengunci B-1309 + B-1310 + B-1311 (Putaran Bersih Logika #34,
// K34-04/05/06) — satu tema: validasi pintu gateway tidak selaras
// antar-permukaan dan dengan perilaku adapter di belakangnya.
//
//   - B-1309: uraikanTools menolak SELURUH request Chat bila satu
//     entri tools[] tidak bernama — termasuk tool non-function
//     (hosted, mis. web_search) yang oleh ketiga adapter memang
//     dilewati dan oleh permukaan Responses diabaikan dengan catatan
//     (B-1266). Satu tool asing menggagalkan semua tool sah.
//   - B-1311: function.parameters tidak pernah diperiksa bentuknya;
//     nilai non-objek (termasuk null) lolos dan diterbitkan adapter
//     apa adanya ke upstream (Google: literal "parameters": null).
//   - B-1310: riwayat function_call / function_call_output / tool_use
//     tanpa nama / call_id diterima pintu Responses dan Messages,
//     lalu gagal di hilir sebagai error provider; codec Chat menolak
//     padanannya di pintu.

import (
	"strings"
	"testing"
)

// ---------- B-1309 ----------

func TestB1309ToolNonFunctionDilewati(t *testing.T) {
	body := []byte(`{
		"model":"m",
		"messages":[{"role":"user","content":"halo"}],
		"tools":[
			{"type":"web_search"},
			{"type":"function","function":{"name":"cuaca","parameters":{"type":"object"}}}
		]}`)
	req, err := DecodeChatRequest(body)
	if err != nil {
		t.Fatalf("request berisi tool hosted DITOLAK seluruhnya: %v", err)
	}
	if len(req.Tools) != 1 || req.Tools[0].Function.Name != "cuaca" {
		t.Fatalf("tools kanonik = %+v, mau hanya function cuaca", req.Tools)
	}
}

func TestB1309FunctionTanpaNamaTetapDitolak(t *testing.T) {
	for _, tools := range []string{
		`[{"type":"function","function":{"parameters":{"type":"object"}}}]`,
		`[{"function":{"parameters":{"type":"object"}}}]`,
	} {
		body := []byte(`{"model":"m","messages":[{"role":"user","content":"halo"}],"tools":` + tools + `}`)
		if _, err := DecodeChatRequest(body); err == nil {
			t.Fatalf("function tanpa nama LOLOS untuk tools=%s", tools)
		}
	}
}

// ---------- B-1311 ----------

func TestB1311ParametersWajibObjek(t *testing.T) {
	for _, params := range []string{`"teks"`, `null`, `[1,2]`, `42`, `true`} {
		body := []byte(`{"model":"m","messages":[{"role":"user","content":"halo"}],
			"tools":[{"type":"function","function":{"name":"cuaca","parameters":` + params + `}}]}`)
		if _, err := DecodeChatRequest(body); err == nil {
			t.Fatalf("parameters non-objek %s LOLOS dari pintu Chat", params)
		}
	}
	for _, fragmen := range []string{
		`"parameters":{"type":"object","properties":{}}`,
		`"parameters":{}`,
		``,
	} {
		tool := `{"type":"function","function":{"name":"cuaca"`
		if fragmen != "" {
			tool += "," + fragmen
		}
		tool += `}}`
		body := []byte(`{"model":"m","messages":[{"role":"user","content":"halo"}],"tools":[` + tool + `]}`)
		if _, err := DecodeChatRequest(body); err != nil {
			t.Fatalf("parameters sah (%q) ditolak: %v", fragmen, err)
		}
	}
}

// ---------- B-1310: Responses ----------

func TestB1310ResponsesRiwayatCacatDitolak(t *testing.T) {
	cacat := map[string]string{
		"function_call tanpa nama": `{"model":"m","input":[
			{"type":"function_call","call_id":"call_1","name":"","arguments":"{}"},
			{"type":"function_call_output","call_id":"call_1","output":"ok"}]}`,
		"function_call_output tanpa call_id": `{"model":"m","input":[
			{"type":"function_call","call_id":"call_1","name":"cuaca","arguments":"{}"},
			{"type":"function_call_output","output":"ok"}]}`,
	}
	for nama, body := range cacat {
		if _, err := uraiPermintaanResponses([]byte(body)); err == nil {
			t.Fatalf("%s LOLOS dari pintu Responses", nama)
		}
	}
	sah := `{"model":"m","input":[
		{"type":"function_call","call_id":"call_1","name":"cuaca","arguments":"{}"},
		{"type":"function_call_output","call_id":"call_1","output":"ok"}]}`
	if _, err := uraiPermintaanResponses([]byte(sah)); err != nil {
		t.Fatalf("riwayat Responses sah ditolak: %v", err)
	}
}

// ---------- B-1310: Messages (Anthropic) ----------

func TestB1310AnthropicToolUseTanpaNamaDitolak(t *testing.T) {
	body := []byte(`{
		"model":"m","max_tokens":100,
		"messages":[
			{"role":"assistant","content":[{"type":"tool_use","id":"toolu_1","name":"","input":{}}]},
			{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_1","content":"ok"}]}
		]}`)
	if _, err := DecodeAnthropicMessagesRequest(body); err == nil {
		t.Fatal("tool_use tanpa nama LOLOS dari pintu Messages")
	}
	sah := []byte(`{
		"model":"m","max_tokens":100,
		"messages":[
			{"role":"assistant","content":[{"type":"tool_use","id":"toolu_1","name":"cuaca","input":{}}]},
			{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_1","content":"ok"}]}
		]}`)
	req, err := DecodeAnthropicMessagesRequest(sah)
	if err != nil {
		t.Fatalf("tool_use bernama ditolak: %v", err)
	}
	ketemu := false
	for _, m := range req.Messages {
		for _, tc := range m.ToolCalls {
			if tc.Function.Name == "cuaca" {
				ketemu = true
			}
		}
	}
	if !ketemu {
		t.Fatalf("tool_use sah tidak terbawa ke bentuk kanonik: %+v", req.Messages)
	}
}

// Penolakan B-1310 di permukaan Responses memakai idiom tolakResponses
// (error permintaan tidak valid), bukan error polos tanpa konteks.
func TestB1310PesanPenolakanMenyebutKekurangan(t *testing.T) {
	_, err := uraiPermintaanResponses([]byte(`{"model":"m","input":[
		{"type":"function_call_output","output":"ok"}]}`))
	if err == nil || !strings.Contains(err.Error(), "call_id") {
		t.Fatalf("pesan penolakan tidak menyebut call_id: %v", err)
	}
}
