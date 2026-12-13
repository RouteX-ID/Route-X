package gateway

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// B-1896: Arguments upstream yang bukan objek JSON sah (spasi, terpotong di
// batas token, bukan JSON, bukan objek) tidak boleh mencapai encoder
// sebagai json.RawMessage — pemakaian sudah dicatat sebelum serialisasi,
// jadi kegagalan encode mengubah jawaban tertagih menjadi 500. Bentuk
// tidak sah menjadi input objek kosong; objek sah diteruskan utuh.
func TestAnthropicArgumentsTidakSahJadiObjekKosong(t *testing.T) {
	kasus := []struct {
		nama    string
		argumen string
		mau     string
	}{
		{"kosong", "", `{}`},
		{"hanya spasi", "   ", `{}`},
		{"terpotong", `{"kota":`, `{}`},
		{"bukan json", "bukan-json", `{}`},
		{"array", `[1,2]`, `{}`},
		{"string", `"teks"`, `{}`},
		{"null", `null`, `{}`},
		{"objek sah", `{"kota":"Jakarta","n":1}`, `{"kota":"Jakarta","n":1}`},
		{"objek sah berpadding", "  {\"kota\":\"Bandung\"}\n", `{"kota":"Bandung"}`},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			prov := &providerTiruan{
				nama: "utama", kind: providers.KindAnthropic,
				chat: func(_ context.Context, _ *providers.ChatRequest) (*providers.ChatResponse, error) {
					return &providers.ChatResponse{
						ID: "msg_uji",
						Choices: []providers.Choice{{
							Message: providers.Message{
								Role: providers.RoleAssistant,
								ToolCalls: []providers.ToolCall{{
									ID: "toolu_1", Type: "function",
									Function: providers.FunctionCall{Name: "cuaca", Arguments: tc.argumen},
								}},
							},
							FinishReason: providers.FinishToolCalls,
						}},
						Usage: providers.Usage{InputTokens: 10, OutputTokens: 5, TotalTokens: 15},
					}, nil
				},
			}
			s := susun(t, prov, nil)
			w := s.panggil(t, http.MethodPost, "/v1/messages",
				`{"model":"claude-sonnet-4-5","max_tokens":1024,"messages":[{"role":"user","content":"cuaca?"}]}`, nil)
			if w.Code != http.StatusOK {
				t.Fatalf("status = %d, mau 200 (body: %s)", w.Code, w.Body.String())
			}
			var resp struct {
				Content []struct {
					Type  string          `json:"type"`
					Input json.RawMessage `json:"input"`
				} `json:"content"`
			}
			if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
				t.Fatalf("body bukan JSON: %v (%s)", err, w.Body.String())
			}
			if len(resp.Content) != 1 || resp.Content[0].Type != "tool_use" {
				t.Fatalf("content = %+v, mau satu block tool_use", resp.Content)
			}
			if string(resp.Content[0].Input) != tc.mau {
				t.Errorf("input = %s, mau %s", resp.Content[0].Input, tc.mau)
			}
		})
	}
}

// blokToolHasil adalah satu block tool_use sebagaimana dilihat klien SDK
// Anthropic: input dibangun HANYA dari partial_json block itu sendiri dan
// diurai pada content_block_stop-nya.
type blokToolHasil struct {
	id, nama, partial string
}

// kumpulkanBlokTool memvalidasi kontrak SSE Anthropic per block secara
// independen: tepat satu block terbuka dalam satu waktu, delta/stop selalu
// menunjuk block yang terbuka, ID tool unik, dan partial_json tiap block
// terurai sebagai JSON utuh (kosong berarti input {} dari block_start).
func kumpulkanBlokTool(t *testing.T, ps []ssePeristiwa) []blokToolHasil {
	t.Helper()
	terbuka := -1
	perIndex := map[int]*blokToolHasil{}
	var urutan []*blokToolHasil
	idTerlihat := map[string]bool{}
	for _, p := range ps {
		m := muatJSON(t, p)
		idxF, _ := m["index"].(float64)
		idx := int(idxF)
		switch p.nama {
		case "content_block_start":
			if terbuka != -1 {
				t.Fatalf("block %d dibuka selagi block %d masih terbuka", idx, terbuka)
			}
			cb := contentBlock(t, p)
			terbuka = idx
			if cb["type"] != "tool_use" {
				continue
			}
			b := &blokToolHasil{}
			b.id, _ = cb["id"].(string)
			b.nama, _ = cb["name"].(string)
			if idTerlihat[b.id] {
				t.Fatalf("tool_use.id duplikat %q (W-1)", b.id)
			}
			idTerlihat[b.id] = true
			perIndex[idx] = b
			urutan = append(urutan, b)
		case "content_block_delta":
			if idx != terbuka {
				t.Fatalf("delta ke index %d padahal block terbuka %d: %s", idx, terbuka, p.muat)
			}
			d := deltaBlok(t, p)
			if d["type"] == "input_json_delta" && perIndex[idx] != nil {
				perIndex[idx].partial += d["partial_json"].(string)
			}
		case "content_block_stop":
			if idx != terbuka {
				t.Fatalf("stop index %d padahal block terbuka %d", idx, terbuka)
			}
			if b := perIndex[idx]; b != nil && b.partial != "" {
				var objek map[string]any
				if err := json.Unmarshal([]byte(b.partial), &objek); err != nil {
					t.Fatalf("partial_json block %d (%s) = %q tidak terurai saat stop: %v (W-1)",
						idx, b.id, b.partial, err)
				}
			}
			terbuka = -1
		}
	}
	if terbuka != -1 {
		t.Fatalf("block %d tidak pernah ditutup", terbuka)
	}
	hasil := make([]blokToolHasil, len(urutan))
	for i, b := range urutan {
		hasil[i] = *b
	}
	return hasil
}

func peristiwaArgumenID(index int, id, argumen string) *providers.StreamEvent {
	return &providers.StreamEvent{ToolCalls: []providers.ToolCall{{
		Index: index, ID: id,
		Function: providers.FunctionCall{Arguments: argumen},
	}}}
}

// B-1896/W-1: urutan interleaved tool paralel tidak boleh memecah satu
// tool_use menjadi dua block ber-ID sama dengan partial_json terpotong.
// Block tool pertama tetap terbuka sampai argumennya utuh; tool saudara
// ditahan dan dikirim sebagai satu block utuh di akhir aliran.
func TestAnthropicStreamToolInterleaved(t *testing.T) {
	akhir := &providers.StreamEvent{FinishReason: providers.FinishToolCalls,
		Usage: &providers.Usage{InputTokens: 12, OutputTokens: 9, TotalTokens: 21}}
	kasus := []struct {
		nama string
		ev   []*providers.StreamEvent
		mau  []blokToolHasil
	}{
		{
			nama: "A B A",
			ev: []*providers.StreamEvent{
				peristiwaToolMulai(0, "toolu_a", "alat_a"),
				peristiwaArgumenID(0, "toolu_a", `{"a":`),
				peristiwaToolMulai(1, "toolu_b", "alat_b"),
				peristiwaArgumenID(1, "toolu_b", `{"b":2}`),
				peristiwaArgumenID(0, "toolu_a", `1}`),
				akhir,
			},
			mau: []blokToolHasil{
				{"toolu_a", "alat_a", `{"a":1}`},
				{"toolu_b", "alat_b", `{"b":2}`},
			},
		},
		{
			nama: "header A header B args A args B",
			ev: []*providers.StreamEvent{
				peristiwaToolMulai(0, "toolu_a", "alat_a"),
				peristiwaToolMulai(1, "toolu_b", "alat_b"),
				peristiwaArgumenID(0, "toolu_a", `{"a":1}`),
				peristiwaArgumenID(1, "toolu_b", `{"b":2}`),
				akhir,
			},
			mau: []blokToolHasil{
				{"toolu_a", "alat_a", `{"a":1}`},
				{"toolu_b", "alat_b", `{"b":2}`},
			},
		},
		{
			nama: "tool saudara tanpa argumen tidak hilang",
			ev: []*providers.StreamEvent{
				peristiwaToolMulai(0, "toolu_a", "alat_a"),
				peristiwaArgumenID(0, "toolu_a", `{"a":`),
				peristiwaToolMulai(1, "toolu_b", "alat_b"),
				peristiwaArgumenID(0, "toolu_a", `1}`),
				akhir,
			},
			mau: []blokToolHasil{
				{"toolu_a", "alat_a", `{"a":1}`},
				{"toolu_b", "alat_b", ``},
			},
		},
		{
			nama: "tiga tool interleaved",
			ev: []*providers.StreamEvent{
				peristiwaToolMulai(0, "toolu_a", "alat_a"),
				peristiwaArgumenID(0, "toolu_a", `{"a":`),
				peristiwaToolMulai(1, "toolu_b", "alat_b"),
				peristiwaToolMulai(2, "toolu_c", "alat_c"),
				peristiwaArgumenID(2, "toolu_c", `{"c":3}`),
				peristiwaArgumenID(0, "toolu_a", `1}`),
				peristiwaArgumenID(1, "toolu_b", `{"b":2}`),
				akhir,
			},
			mau: []blokToolHasil{
				{"toolu_a", "alat_a", `{"a":1}`},
				{"toolu_b", "alat_b", `{"b":2}`},
				{"toolu_c", "alat_c", `{"c":3}`},
			},
		},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			ps := panggilStreamMessages(t, &aliranTiruan{ev: tc.ev})
			got := kumpulkanBlokTool(t, ps)
			if len(got) != len(tc.mau) {
				t.Fatalf("block = %+v, mau %+v", got, tc.mau)
			}
			for i := range tc.mau {
				if got[i] != tc.mau[i] {
					t.Errorf("block %d = %+v, mau %+v", i, got[i], tc.mau[i])
				}
			}
		})
	}
}
