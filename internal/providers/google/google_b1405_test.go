package google

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// Spek pengunci B-1405 (K37-39): TopK kanonik dibuang adapter Google padahal
// generationConfig Gemini punya field topK yang sah. Adapter
// Anthropic meneruskan TopK; adapter OpenAI membuangnya dengan
// benar karena dialek itu memang tidak punya top_k.
func TestB1405GoogleTopKHilang(t *testing.T) {
	p := &Provider{name: "google-uji"}
	topK := 40
	req := &providers.ChatRequest{
		Model:    "gemini-uji",
		TopK:     &topK,
		Messages: []providers.Message{{Role: providers.RoleUser, Content: "halo"}},
	}
	raw, err := p.buildGenerateRequest(req)
	if err != nil {
		t.Fatalf("buildGenerateRequest: %v", err)
	}
	var body struct {
		GenerationConfig map[string]json.RawMessage `json:"generationConfig"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		t.Fatalf("unmarshal body: %v", err)
	}
	got, ada := body.GenerationConfig["topK"]
	if !ada {
		t.Fatalf("generationConfig tidak memuat topK; body: %s", raw)
	}
	if strings.TrimSpace(string(got)) != "40" {
		t.Errorf("topK = %s, mau 40", got)
	}
}

// Kontrol positif: bentuk mapan B-1347 tetap bekerja.
func TestB1405GoogleKontrol(t *testing.T) {
	got := toolConfigFor(json.RawMessage(`{"type":"none"}`), false)
	if got == nil || got.FunctionCallingConfig.Mode != "NONE" {
		t.Fatalf("kontrol type none berubah: %+v", got)
	}
}
