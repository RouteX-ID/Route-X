package gateway

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// TestInventarisV1ResponsesNonStreamCustomTool membuktikan encoder
// non-streaming /v1/responses menjaga jenis tool: tool yang dideklarasikan
// custom oleh klien diterbitkan sebagai custom_tool_call dengan input teks
// bebas yang sudah diurai dari pembungkus kanonik, sejajar jalur streaming.
// Tool function biasa tetap diterbitkan sebagai function_call.
func TestInventarisV1ResponsesNonStreamCustomTool(t *testing.T) {
	kanonik := &providers.ChatResponse{
		ID: "chatcmpl-inventaris-v1", Model: "model-uji",
		Choices: []providers.Choice{{
			FinishReason: providers.FinishToolCalls,
			Message: providers.Message{
				Role: providers.RoleAssistant,
				ToolCalls: []providers.ToolCall{
					{
						ID:   "call_custom",
						Type: "custom",
						Function: providers.FunctionCall{
							Name:      "catat_bebas",
							Arguments: `{"input":"teks bebas dari model"}`,
						},
					},
					{
						ID:   "call_fungsi",
						Type: "function",
						Function: providers.FunctionCall{
							Name:      "cuaca",
							Arguments: `{"kota":"Makassar"}`,
						},
					},
				},
			},
		}},
	}

	raw := kodekanResponsResponses(kanonik, "model-uji", false, map[string]bool{"catat_bebas": true}, nil, nil)
	var obj struct {
		Output []struct {
			Type      string `json:"type"`
			ID        string `json:"id"`
			CallID    string `json:"call_id"`
			Name      string `json:"name"`
			Arguments string `json:"arguments"`
			Input     string `json:"input"`
			Status    string `json:"status"`
		} `json:"output"`
	}
	if err := json.Unmarshal(raw, &obj); err != nil {
		t.Fatalf("respons bukan JSON: %v (%s)", err, raw)
	}
	if len(obj.Output) != 2 {
		t.Fatalf("output = %d item, mau 2: %s", len(obj.Output), raw)
	}

	custom := obj.Output[0]
	if custom.Type != "custom_tool_call" || !strings.HasPrefix(custom.ID, "ctc_") ||
		custom.CallID != "call_custom" || custom.Name != "catat_bebas" ||
		custom.Input != "teks bebas dari model" || custom.Arguments != "" ||
		custom.Status != "completed" {
		t.Fatalf("item custom salah: %+v", custom)
	}

	fungsi := obj.Output[1]
	if fungsi.Type != "function_call" || !strings.HasPrefix(fungsi.ID, "fc_") ||
		fungsi.CallID != "call_fungsi" || fungsi.Name != "cuaca" ||
		fungsi.Arguments != `{"kota":"Makassar"}` || fungsi.Input != "" ||
		fungsi.Status != "completed" {
		t.Fatalf("item function salah: %+v", fungsi)
	}
}
