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

// B-1896: urutan interleaved A→B→A. Delta lanjutan A tiba sesudah block A
// ditutup oleh B; ia tidak boleh dipancarkan ke index block yang sudah
// tertutup. Ia dibuffer dan dikirim di akhir aliran sebagai block tool_use
// baru ber-ID sama, sesudah block B ditutup.
func TestAnthropicStreamToolInterleaved(t *testing.T) {
	aliran := &aliranTiruan{ev: []*providers.StreamEvent{
		peristiwaToolMulai(0, "toolu_a", "alat_a"),
		{ToolCalls: []providers.ToolCall{{
			Index: 0, ID: "toolu_a",
			Function: providers.FunctionCall{Arguments: `{"a":`},
		}}},
		peristiwaToolMulai(1, "toolu_b", "alat_b"),
		{ToolCalls: []providers.ToolCall{{
			Index: 1, ID: "toolu_b",
			Function: providers.FunctionCall{Arguments: `{"b":2}`},
		}}},
		// A kembali sesudah B: block A (index 0) sudah tertutup.
		{ToolCalls: []providers.ToolCall{{
			Index: 0, ID: "toolu_a",
			Function: providers.FunctionCall{Arguments: `1}`},
		}}},
		{ToolCalls: []providers.ToolCall{{
			Index: 0, ID: "toolu_a",
			Function: providers.FunctionCall{Arguments: ``},
		}}},
		{FinishReason: providers.FinishToolCalls,
			Usage: &providers.Usage{InputTokens: 12, OutputTokens: 9, TotalTokens: 21}},
	}}
	ps := panggilStreamMessages(t, aliran)

	// Setiap delta wajib menunjuk block yang sedang terbuka saat itu, dan
	// gabungan partial_json per ID tool wajib utuh.
	terbuka := -1
	deltaPerID := map[string]string{}
	namaPerIndex := map[int]string{}
	idPerIndex := map[int]string{}
	var urutanBlok []string
	for _, p := range ps {
		m := muatJSON(t, p)
		idx, _ := m["index"].(float64)
		switch p.nama {
		case "content_block_start":
			if terbuka != -1 {
				t.Fatalf("block %v dibuka selagi block %d masih terbuka", idx, terbuka)
			}
			terbuka = int(idx)
			cb := contentBlock(t, p)
			namaPerIndex[terbuka], _ = cb["name"].(string)
			idPerIndex[terbuka], _ = cb["id"].(string)
			urutanBlok = append(urutanBlok, idPerIndex[terbuka])
		case "content_block_delta":
			if int(idx) != terbuka {
				t.Fatalf("delta ke index %v padahal block terbuka %d (delta ke block tertutup = B-1896): %s",
					idx, terbuka, p.muat)
			}
			d := deltaBlok(t, p)
			if d["type"] == "input_json_delta" {
				deltaPerID[idPerIndex[terbuka]] += d["partial_json"].(string)
			}
		case "content_block_stop":
			if int(idx) != terbuka {
				t.Fatalf("stop index %v padahal block terbuka %d", idx, terbuka)
			}
			terbuka = -1
		}
	}
	if terbuka != -1 {
		t.Fatalf("block %d tidak pernah ditutup", terbuka)
	}
	if deltaPerID["toolu_a"] != `{"a":1}` {
		t.Errorf("argumen toolu_a = %q, mau {\"a\":1} utuh", deltaPerID["toolu_a"])
	}
	if deltaPerID["toolu_b"] != `{"b":2}` {
		t.Errorf("argumen toolu_b = %q, mau {\"b\":2}", deltaPerID["toolu_b"])
	}
	// Sisa A tiba sebagai block ketiga ber-ID dan nama yang sama.
	if len(urutanBlok) != 3 || urutanBlok[0] != "toolu_a" || urutanBlok[1] != "toolu_b" || urutanBlok[2] != "toolu_a" {
		t.Errorf("urutan block = %v, mau [toolu_a toolu_b toolu_a]", urutanBlok)
	}
	if namaPerIndex[2] != "alat_a" {
		t.Errorf("nama block flush = %q, mau alat_a", namaPerIndex[2])
	}
}
