package google

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// TestB1270ToolConfigAntigravity adalah pengunci B-1270: pada
// permukaan Antigravity (Code Assist), tool_choice pemaksa TIDAK
// boleh lagi diterbitkan sebagai mode ANY — validator upstream
// menolaknya 400 pada putaran pertama (probe live 16 Nov 2026,
// R1/R2 di preview). Mode pemaksa diterbitkan sebagai VALIDATED
// (terbukti diterima pada kloning berbiner varian: required → 200 +
// tool dipanggil; objek spesifik → 200, allowedFunctionNames
// dipertahankan). AUTO/NONE tidak berubah di permukaan ini, dan
// permukaan Gemini murni tetap ANY (dikunci
// TestToolConfigDiterjemahkan yang sudah ada).
func TestB1270ToolConfigAntigravity(t *testing.T) {
	tools := []providers.Tool{{Type: "function", Function: providers.FunctionDef{
		Name:       "cuaca",
		Parameters: json.RawMessage(`{"type":"object","properties":{"kota":{"type":"string"}}}`),
	}}}
	tests := []struct {
		nama       string
		raw        string
		mauMode    string
		mauAllowed []string
		mauKosong  bool
	}{
		{nama: "required menjadi VALIDATED", raw: `"required"`, mauMode: "VALIDATED"},
		{nama: "any menjadi VALIDATED", raw: `"any"`, mauMode: "VALIDATED"},
		{nama: "fungsi tertentu menjadi VALIDATED + nama", raw: `{"type":"function","function":{"name":"cuaca"}}`,
			mauMode: "VALIDATED", mauAllowed: []string{"cuaca"}},
		{nama: "auto tetap AUTO", raw: `"auto"`, mauMode: "AUTO"},
		{nama: "none tetap NONE", raw: `"none"`, mauMode: "NONE"},
		{nama: "tidak dikenal diabaikan", raw: `"entah"`, mauKosong: true},
	}
	for _, tc := range tests {
		t.Run(tc.nama, func(t *testing.T) {
			p, log := newAntigravityServer(t, "proj-uji", func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				_, _ = io.WriteString(w, responsTeksCodeAssist)
			})
			req := &providers.ChatRequest{
				Model:      "claude-sonnet-5-5-medium",
				Messages:   []providers.Message{{Role: providers.RoleUser, Content: "halo"}},
				Tools:      tools,
				ToolChoice: json.RawMessage(tc.raw),
			}
			if _, err := p.ChatCompletion(context.Background(), req); err != nil {
				t.Fatalf("ChatCompletion() error: %v", err)
			}
			var envelope struct {
				Request wireRequest `json:"request"`
			}
			if err := json.Unmarshal(log.raw(t, 0), &envelope); err != nil {
				t.Fatalf("amplop permintaan bukan JSON: %v", err)
			}
			got := envelope.Request.ToolConfig
			if tc.mauKosong {
				if got != nil {
					t.Fatalf("toolConfig = %v, mau tidak terkirim", got)
				}
				return
			}
			cfg, _ := got["functionCallingConfig"].(map[string]any)
			if cfg == nil {
				t.Fatalf("functionCallingConfig hilang: %v", got)
			}
			if cfg["mode"] != tc.mauMode {
				t.Errorf("mode = %v, mau %q", cfg["mode"], tc.mauMode)
			}
			allowed, _ := cfg["allowedFunctionNames"].([]any)
			if len(allowed) != len(tc.mauAllowed) {
				t.Fatalf("allowedFunctionNames = %v, mau %v", allowed, tc.mauAllowed)
			}
			for i, name := range tc.mauAllowed {
				if allowed[i] != name {
					t.Errorf("allowedFunctionNames[%d] = %v, mau %q", i, allowed[i], name)
				}
			}
		})
	}
}
