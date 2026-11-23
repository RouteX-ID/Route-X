package gateway

// Spek pengunci B-1308 (Putaran Bersih Logika #34, K34-03).
//
// extractToolResultContent semula hanya memanen teks dari block
// tool_result Anthropic — block image di dalamnya dibuang senyap,
// padahal arah keluar kedua adapter (B-429) meneruskan gambar hasil
// tool. Pesan tool kanonik untuk tool_result bergambar kini WAJIB
// membawa gambarnya sebagai Parts multimodal.

import (
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

func pesanToolDari(t *testing.T, body []byte) *providers.Message {
	t.Helper()
	req, err := DecodeAnthropicMessagesRequest(body)
	if err != nil {
		t.Fatalf("decode error: %v", err)
	}
	for i := range req.Messages {
		if req.Messages[i].Role == providers.RoleTool {
			return &req.Messages[i]
		}
	}
	t.Fatalf("tidak ada pesan tool: %+v", req.Messages)
	return nil
}

func TestB1308ToolResultBergambarDipanen(t *testing.T) {
	body := []byte(`{
		"model":"m","max_tokens":100,
		"messages":[
			{"role":"assistant","content":[{"type":"tool_use","id":"toolu_1","name":"shot","input":{}}]},
			{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_1","content":[
				{"type":"text","text":"ini tangkapannya"},
				{"type":"image","source":{"type":"base64","media_type":"image/png","data":"GANTI_bukan_data_asli"}}
			]}]}
		]}`)
	toolMsg := pesanToolDari(t, body)
	var gambar *providers.ContentPart
	teksAda := false
	for i, p := range toolMsg.Parts {
		if p.Type == providers.PartTypeImageURL {
			gambar = &toolMsg.Parts[i]
		}
		if p.Type == providers.PartTypeText && strings.Contains(p.Text, "ini tangkapannya") {
			teksAda = true
		}
	}
	if gambar == nil {
		t.Fatalf("gambar pada tool_result HILANG: pesan tool = %+v (Parts=%v)", toolMsg, toolMsg.Parts)
	}
	if gambar.ImageURL == nil || gambar.ImageURL.URL != "data:image/png;base64,GANTI_bukan_data_asli" {
		t.Fatalf("part gambar tidak sesuai: %+v", gambar)
	}
	if !teksAda {
		t.Fatalf("teks tool_result hilang dari Parts: %+v", toolMsg.Parts)
	}
}

// Jaga: tool_result teks saja — bentuk string maupun daftar block —
// mempertahankan perilaku lama persis (Content string, tanpa Parts).
func TestB1308ToolResultTeksSajaTetap(t *testing.T) {
	dariString := pesanToolDari(t, []byte(`{
		"model":"m","max_tokens":100,
		"messages":[
			{"role":"assistant","content":[{"type":"tool_use","id":"toolu_1","name":"shot","input":{}}]},
			{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_1","content":"hasil polos"}]}
		]}`))
	if dariString.Content != "hasil polos" || len(dariString.Parts) != 0 {
		t.Fatalf("tool_result string berubah: %+v", dariString)
	}
	dariBlocks := pesanToolDari(t, []byte(`{
		"model":"m","max_tokens":100,
		"messages":[
			{"role":"assistant","content":[{"type":"tool_use","id":"toolu_1","name":"shot","input":{}}]},
			{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_1","content":[
				{"type":"text","text":"satu"},
				{"type":"text","text":"dua"}
			]}]}
		]}`))
	if dariBlocks.Content != "satu\ndua" || len(dariBlocks.Parts) != 0 {
		t.Fatalf("tool_result blocks teks berubah: %+v", dariBlocks)
	}
}
