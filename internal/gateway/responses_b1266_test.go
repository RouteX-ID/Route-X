package gateway

// Uji pengunci B-1266: payload tool stok Codex 0.166.0 (7 function +
// namespace multi_agent_v1 + web_search tanpa nama) dulu ditolak utuh
// oleh validasi Responses sebelum perutean. Perbaikan: namespace
// diratakan menjadi function kanonik "namespace__anak" dengan
// pemetaan balik saat penerbitan, web_search diabaikan dengan
// catatan, dan tipe yang sungguh asing tetap ditolak jelas. Payload
// 9-tool di bawah adalah rekonstruksi setia dari tangkapan Tahap 4
// (nama + bentuk persis; skema parameter dipadatkan karena pengurai
// tidak memaknainya lebih dalam dari penerusan).

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

const toolsCodexStokB1266 = `[
	{"type":"function","name":"exec_command","description":"Runs a command in a PTY","parameters":{"type":"object","properties":{"cmd":{"type":"string"}}}},
	{"type":"function","name":"write_stdin","description":"Writes to a session","parameters":{"type":"object","properties":{}}},
	{"type":"function","name":"request_user_input","description":"Asks the user","parameters":{"type":"object","properties":{}}},
	{"type":"function","name":"view_image","description":"Views an image","parameters":{"type":"object","properties":{}}},
	{"type":"function","name":"get_goal","description":"Gets the goal","parameters":{"type":"object","properties":{}}},
	{"type":"function","name":"create_goal","description":"Creates a goal","parameters":{"type":"object","properties":{}}},
	{"type":"function","name":"update_goal","description":"Updates the goal","parameters":{"type":"object","properties":{}}},
	{"type":"namespace","name":"multi_agent_v1","description":"Sub-agen","tools":[
		{"type":"function","name":"spawn_agent","description":"Buat agen","parameters":{"type":"object","properties":{}}},
		{"type":"function","name":"wait_agent","description":"Tunggu agen","parameters":{"type":"object","properties":{}}}
	]},
	{"type":"web_search","external_web_access":true}
]`

func TestB1266PayloadCodexStok9ToolDiterima(t *testing.T) {
	req, err := uraiPermintaanResponses([]byte(`{
		"model": "gpt-5-codex", "input": "kerjakan tugasnya",
		"tools": ` + toolsCodexStokB1266 + `
	}`))
	if err != nil {
		t.Fatalf("payload Codex stok ditolak: %v", err)
	}
	// 7 function datar + 2 anak namespace teratakan = 9 tool kanonik;
	// web_search TIDAK menjadi tool kanonik.
	if len(req.Tools) != 9 {
		t.Fatalf("tool kanonik = %d, mau 9: %+v", len(req.Tools), req.Tools)
	}
	nama := map[string]bool{}
	for _, tl := range req.Tools {
		nama[tl.Function.Name] = true
	}
	for _, mau := range []string{
		"exec_command", "write_stdin", "request_user_input", "view_image",
		"get_goal", "create_goal", "update_goal",
		"multi_agent_v1__spawn_agent", "multi_agent_v1__wait_agent",
	} {
		if !nama[mau] {
			t.Errorf("tool kanonik %q hilang; dapat %v", mau, nama)
		}
	}
	// Pemetaan balik anak namespace tercatat persis.
	asal, ok := req.ToolNamespaces["multi_agent_v1__spawn_agent"]
	if !ok || asal.Namespace != "multi_agent_v1" || asal.Nama != "spawn_agent" {
		t.Errorf("peta namespace spawn_agent salah: %+v (ok=%v)", asal, ok)
	}
	asal, ok = req.ToolNamespaces["multi_agent_v1__wait_agent"]
	if !ok || asal.Namespace != "multi_agent_v1" || asal.Nama != "wait_agent" {
		t.Errorf("peta namespace wait_agent salah: %+v (ok=%v)", asal, ok)
	}
	if len(req.ToolNamespaces) != 2 {
		t.Errorf("peta namespace = %d entri, mau tepat 2", len(req.ToolNamespaces))
	}
	// web_search tercatat sebagai diabaikan — tidak senyap, tidak
	// menjadi tool, dan tidak menggagalkan request.
	if len(req.IgnoredTools) != 1 || req.IgnoredTools[0] != "web_search" {
		t.Errorf("IgnoredTools = %v, mau tepat [web_search]", req.IgnoredTools)
	}
}

func TestB1266RiwayatNamespaceDiratakanKembali(t *testing.T) {
	req, err := uraiPermintaanResponses([]byte(`{
		"model": "gpt-5-codex",
		"input": [
			{"type":"function_call","call_id":"call_1","name":"spawn_agent","namespace":"multi_agent_v1","arguments":"{\"prompt\":\"x\"}"},
			{"type":"function_call_output","call_id":"call_1","output":"agen jalan"}
		],
		"tools": ` + toolsCodexStokB1266 + `
	}`))
	if err != nil {
		t.Fatal(err)
	}
	if len(req.Messages) != 2 {
		t.Fatalf("pesan = %d, mau 2 (assistant+tool)", len(req.Messages))
	}
	tc := req.Messages[0].ToolCalls
	if len(tc) != 1 || tc[0].Function.Name != "multi_agent_v1__spawn_agent" {
		t.Fatalf("riwayat function_call namespace tidak diratakan ke nama kanonik: %+v", tc)
	}
	if req.Messages[1].Role != providers.RoleTool || req.Messages[1].Content != "agen jalan" {
		t.Fatalf("riwayat function_call_output salah: %+v", req.Messages[1])
	}
}

func TestB1266EncoderNonStreamingNamaAnakNamespace(t *testing.T) {
	ns := map[string]providers.AsalToolNamespace{
		"multi_agent_v1__spawn_agent": {Namespace: "multi_agent_v1", Nama: "spawn_agent"},
	}
	resp := &providers.ChatResponse{
		Model: "gpt-5-codex",
		Choices: []providers.Choice{{
			Message: providers.Message{
				Role: providers.RoleAssistant,
				ToolCalls: []providers.ToolCall{
					{ID: "call_1", Type: "function", Function: providers.FunctionCall{Name: "multi_agent_v1__spawn_agent", Arguments: "{}"}},
					{ID: "call_2", Type: "function", Function: providers.FunctionCall{Name: "exec_command", Arguments: "{}"}},
				},
			},
			FinishReason: providers.FinishToolCalls,
		}},
	}
	var obj struct {
		Output []map[string]any `json:"output"`
	}
	if err := json.Unmarshal(kodekanResponsResponses(resp, "gpt-5-codex", false, nil, ns, nil), &obj); err != nil {
		t.Fatal(err)
	}
	if len(obj.Output) != 2 {
		t.Fatalf("output = %d, mau 2: %v", len(obj.Output), obj.Output)
	}
	anak := obj.Output[0]
	if anak["type"] != "function_call" || anak["name"] != "spawn_agent" || anak["namespace"] != "multi_agent_v1" {
		t.Errorf("item anak namespace salah terbit: %v", anak)
	}
	datar := obj.Output[1]
	if datar["name"] != "exec_command" {
		t.Errorf("item datar berubah nama: %v", datar)
	}
	if _, ada := datar["namespace"]; ada {
		t.Errorf("item datar biasa tidak boleh membawa field namespace: %v", datar)
	}
}

func TestB1266StreamNamespaceDiterbitkanKeKlien(t *testing.T) {
	prov := penyediaAliran([]*providers.StreamEvent{
		{ToolCalls: []providers.ToolCall{{Index: 0, ID: "call_1", Type: "function",
			Function: providers.FunctionCall{Name: "multi_agent_v1__spawn_agent"}}}},
		{ToolCalls: []providers.ToolCall{{Index: 0, Type: "function",
			Function: providers.FunctionCall{Arguments: `{"prompt":"x"}`}}}},
		{FinishReason: providers.FinishToolCalls},
	}, nil)
	body := `{"model":"gpt-5-codex","input":"hai","stream":true,"tools":` + toolsCodexStokB1266 + `}`
	isi, ps := panggilResponsesStream(t, prov, body)
	periksaKerangkaAliran(t, ps)
	if strings.Contains(isi, "multi_agent_v1__spawn_agent") {
		t.Fatalf("nama rataan kanonik bocor ke klien streaming:\n%s", isi)
	}
	var added, doneArgs map[string]any
	for _, p := range ps {
		switch p.nama {
		case "response.output_item.added":
			item, _ := p.muat["item"].(map[string]any)
			if item["type"] == "function_call" {
				added = item
			}
		case "response.function_call_arguments.done":
			doneArgs = p.muat
		}
	}
	if added == nil || added["name"] != "spawn_agent" || added["namespace"] != "multi_agent_v1" {
		t.Fatalf("output_item.added anak namespace salah: %v", added)
	}
	if doneArgs == nil || doneArgs["name"] != "spawn_agent" {
		t.Fatalf("function_call_arguments.done salah nama: %v", doneArgs)
	}
	obj := objekTerminal(t, ps)
	out, _ := obj["output"].([]any)
	if len(out) != 1 {
		t.Fatalf("output terminal = %d, mau 1", len(out))
	}
	fc, _ := out[0].(map[string]any)
	if fc["name"] != "spawn_agent" || fc["namespace"] != "multi_agent_v1" || fc["call_id"] != "call_1" {
		t.Fatalf("item terminal anak namespace salah: %v", fc)
	}
}

func TestB1266ToolChoiceNamespaceDanWebSearch(t *testing.T) {
	// Pemaksaan anak namespace diterjemahkan ke nama rataan kanonik.
	req, err := uraiPermintaanResponses([]byte(`{
		"model": "gpt-5-codex", "input": "x",
		"tools": ` + toolsCodexStokB1266 + `,
		"tool_choice": {"type":"function","name":"spawn_agent","namespace":"multi_agent_v1"}
	}`))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(req.ToolChoice), `"name":"multi_agent_v1__spawn_agent"`) {
		t.Errorf("tool_choice namespace tidak diratakan: %s", req.ToolChoice)
	}
	// Pemaksaan web_search dilipat ke auto (tool-nya diabaikan).
	req, err = uraiPermintaanResponses([]byte(`{
		"model": "gpt-5-codex", "input": "x",
		"tools": [{"type":"web_search"}],
		"tool_choice": {"type":"web_search"}
	}`))
	if err != nil {
		t.Fatal(err)
	}
	if string(req.ToolChoice) != `"auto"` {
		t.Errorf("tool_choice web_search = %s, mau \"auto\"", req.ToolChoice)
	}
	if len(req.Tools) != 0 || len(req.IgnoredTools) != 1 {
		t.Errorf("payload web_search murni: tools=%v ignored=%v, mau 0 tool + 1 catatan", req.Tools, req.IgnoredTools)
	}
}

func TestB1266PenolakanTetapJelas(t *testing.T) {
	kasus := []struct {
		nama       string
		tools      string
		mengandung string
	}{
		{"tipe asing file_search", `[{"type":"file_search","name":"fs"}]`, "tipe tool file_search tidak didukung"},
		{"namespace tanpa nama", `[{"type":"namespace","tools":[{"type":"function","name":"a"}]}]`, "tool namespace wajib bernama"},
		{"namespace kosong", `[{"type":"namespace","name":"ns1","tools":[]}]`, "tidak memuat tool apa pun"},
		{"namespace bersarang", `[{"type":"namespace","name":"ns1","tools":[{"type":"namespace","name":"ns2","tools":[{"type":"function","name":"a"}]}]}]`, "namespace bersarang"},
		{"anak namespace tanpa nama", `[{"type":"namespace","name":"ns1","tools":[{"type":"function"}]}]`, "wajib bernama"},
		{"anak namespace tipe asing", `[{"type":"namespace","name":"ns1","tools":[{"type":"file_search","name":"a"}]}]`, "tidak didukung"},
		{"tabrakan rataan sesudah datar", `[{"type":"function","name":"multi_agent_v1__spawn_agent"},{"type":"namespace","name":"multi_agent_v1","tools":[{"type":"function","name":"spawn_agent"}]}]`, "bertabrakan"},
		{"tabrakan datar sesudah rataan", `[{"type":"namespace","name":"multi_agent_v1","tools":[{"type":"function","name":"spawn_agent"}]},{"type":"function","name":"multi_agent_v1__spawn_agent"}]`, "bertabrakan"},
		{"function tanpa nama tetap ditolak", `[{"type":"function"}]`, "tool wajib bernama"},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			_, err := uraiPermintaanResponses([]byte(`{"model":"m","input":"x","tools":` + k.tools + `}`))
			if err == nil {
				t.Fatal("payload diterima, mau ditolak")
			}
			if !strings.Contains(err.Error(), k.mengandung) {
				t.Errorf("pesan = %q, mau memuat %q", err.Error(), k.mengandung)
			}
		})
	}
}

func TestB1266RegresiFunctionMurniTidakBerubah(t *testing.T) {
	req, err := uraiPermintaanResponses([]byte(`{
		"model": "m", "input": "x",
		"tools": [{"type":"function","name":"cuaca","description":"d","parameters":{"type":"object"}}]
	}`))
	if err != nil {
		t.Fatal(err)
	}
	if len(req.Tools) != 1 || req.Tools[0].Function.Name != "cuaca" {
		t.Fatalf("tool function murni berubah: %+v", req.Tools)
	}
	if req.ToolNamespaces != nil || len(req.IgnoredTools) != 0 {
		t.Fatalf("payload murni tidak boleh membawa penanda baru: ns=%v ignored=%v", req.ToolNamespaces, req.IgnoredTools)
	}
}
