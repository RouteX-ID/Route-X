package anthropic

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// B-1896: Anthropic menolak tool_choice tanpa tools. Pilihan tool apa pun —
// termasuk objek auto yang dibuat hanya untuk menyampaikan
// parallel_tool_calls=false — tidak boleh dikirim bila tidak ada tool yang
// benar-benar terkirim, baik karena daftarnya kosong maupun karena semua
// tool tersaring buildTools.
func TestToolChoiceTanpaToolsTidakDikirim(t *testing.T) {
	kasus := []struct {
		nama     string
		raw      string
		parallel *bool
		tools    []providers.Tool
	}{
		{"auto tanpa tools", `"auto"`, nil, nil},
		{"none tanpa tools", `"none"`, nil, nil},
		{"required tanpa tools", `"required"`, nil, nil},
		{"fungsi tertentu tanpa tools", `{"type":"function","function":{"name":"cuaca"}}`, nil, nil},
		{"parallel false tanpa tools", ``, ptrBool(false), nil},
		{"parallel false dan required tanpa tools", `"required"`, ptrBool(false), nil},
		{"semua tool tersaring", `"required"`, nil, []providers.Tool{
			{Type: "code_interpreter", Function: providers.FunctionDef{Name: "abaikan-aku"}},
		}},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			p, rec := newScriptedServer(t, textResponse)
			req := simpleRequest()
			req.Tools = tc.tools
			if tc.raw != "" {
				req.ToolChoice = json.RawMessage(tc.raw)
			}
			req.ParallelToolCalls = tc.parallel
			if _, err := p.ChatCompletion(context.Background(), req); err != nil {
				t.Fatalf("ChatCompletion() error: %v", err)
			}
			body := rec.at(t, 0)
			if len(body.Tools) != 0 {
				t.Fatalf("tools terkirim = %+v, mau kosong pada kasus ini", body.Tools)
			}
			if body.ToolChoice != nil {
				t.Errorf("tool_choice = %v, mau tidak terkirim tanpa tools", body.ToolChoice)
			}
		})
	}
}
