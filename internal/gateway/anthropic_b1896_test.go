package gateway

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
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

// urutanTipeBlok mengembalikan tipe content_block berurutan kedatangan di
// klien, untuk membuktikan konten tertahan dikirim sesudah block tool.
func urutanTipeBlok(t *testing.T, ps []ssePeristiwa) []string {
	t.Helper()
	var hasil []string
	for _, p := range ps {
		if p.nama == "content_block_start" {
			hasil = append(hasil, contentBlock(t, p)["type"].(string))
		}
	}
	return hasil
}

func samaString(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// Blacksmith P2 PR #121: argumen tool yang tiba SESUDAH teks/gambar/thinking
// tidak boleh hilang senyap. Konten non-tool tidak menutup block tool yang
// terbuka; ia ditahan dan dikirim sesudah block tool, argumen telat tetap
// masuk utuh ke tool-nya.
func TestAnthropicStreamArgumenTelatSesudahKontenLain(t *testing.T) {
	akhir := &providers.StreamEvent{FinishReason: providers.FinishToolCalls,
		Usage: &providers.Usage{InputTokens: 12, OutputTokens: 9, TotalTokens: 21}}
	kasus := []struct {
		nama    string
		ev      []*providers.StreamEvent
		mauTipe []string
		mauTeks string
	}{
		{
			nama: "teks di tengah argumen",
			ev: []*providers.StreamEvent{
				peristiwaToolMulai(0, "toolu_a", "alat_a"),
				peristiwaArgumenID(0, "toolu_a", `{"a":`),
				{Delta: "tengah"},
				peristiwaArgumenID(0, "toolu_a", `1}`),
				akhir,
			},
			mauTipe: []string{"tool_use", "text"},
			mauTeks: "tengah",
		},
		{
			nama: "teks dan argumen satu peristiwa gabungan",
			ev: []*providers.StreamEvent{
				peristiwaToolMulai(0, "toolu_a", "alat_a"),
				peristiwaArgumenID(0, "toolu_a", `{"a":`),
				{Delta: "gabungan", ToolCalls: []providers.ToolCall{{
					Index: 0, ID: "toolu_a",
					Function: providers.FunctionCall{Arguments: `1}`},
				}}},
				akhir,
			},
			mauTipe: []string{"tool_use", "text"},
			mauTeks: "gabungan",
		},
		{
			nama: "gambar di tengah argumen",
			ev: []*providers.StreamEvent{
				peristiwaToolMulai(0, "toolu_a", "alat_a"),
				peristiwaArgumenID(0, "toolu_a", `{"a":`),
				{Parts: []providers.ContentPart{
					{Type: providers.PartTypeImageURL, ImageURL: &providers.ImageURL{URL: "data:image/png;base64,aGVsbG8="}},
				}},
				peristiwaArgumenID(0, "toolu_a", `1}`),
				akhir,
			},
			mauTipe: []string{"tool_use", "image"},
		},
		{
			nama: "thinking di tengah argumen",
			ev: []*providers.StreamEvent{
				peristiwaToolMulai(0, "toolu_a", "alat_a"),
				peristiwaArgumenID(0, "toolu_a", `{"a":`),
				{ReasoningDelta: "berpikir", ReasoningSignature: "sig"},
				peristiwaArgumenID(0, "toolu_a", `1}`),
				akhir,
			},
			mauTipe: []string{"tool_use", "thinking"},
		},
		{
			nama: "teks lalu tool saudara lalu argumen telat keduanya",
			ev: []*providers.StreamEvent{
				peristiwaToolMulai(0, "toolu_a", "alat_a"),
				peristiwaArgumenID(0, "toolu_a", `{"a":`),
				{Delta: "tengah"},
				peristiwaToolMulai(1, "toolu_b", "alat_b"),
				peristiwaArgumenID(1, "toolu_b", `{"b":2}`),
				peristiwaArgumenID(0, "toolu_a", `1}`),
				akhir,
			},
			mauTipe: []string{"tool_use", "text", "tool_use"},
			mauTeks: "tengah",
		},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			ps := panggilStreamMessages(t, &aliranTiruan{ev: tc.ev})
			got := kumpulkanBlokTool(t, ps)
			if len(got) == 0 || got[0].partial != `{"a":1}` {
				t.Fatalf("block tool = %+v, mau argumen utuh {\"a\":1} (argumen telat hilang = P2)", got)
			}
			if tipe := urutanTipeBlok(t, ps); !samaString(tipe, tc.mauTipe) {
				t.Errorf("urutan tipe block = %v, mau %v", tipe, tc.mauTipe)
			}
			if tc.mauTeks != "" {
				var teks string
				for _, p := range ps {
					if p.nama == "content_block_delta" && deltaBlok(t, p)["type"] == "text_delta" {
						teks += deltaBlok(t, p)["text"].(string)
					}
				}
				if teks != tc.mauTeks {
					t.Errorf("teks tertahan = %q, mau %q", teks, tc.mauTeks)
				}
			}
		})
	}
}

// Blacksmith P3 + W-2 PR #121: validasi argumen rusak (bukan objek JSON
// sah menjadi {}, objek sah diteruskan ter-trim) dipertahankan penuh untuk
// tool SAUDARA tertahan yang memang dibuffer; argumen tool AKTIF mengalir
// langsung apa adanya seperti native Anthropic (potongan yang sudah
// terkirim tidak bisa ditarik, partial_json tidak memicu 500 marshal).
func TestAnthropicStreamArgumenRusakJadiObjekKosong(t *testing.T) {
	akhir := &providers.StreamEvent{FinishReason: providers.FinishToolCalls,
		Usage: &providers.Usage{InputTokens: 12, OutputTokens: 9, TotalTokens: 21}}
	ps := panggilStreamMessages(t, &aliranTiruan{ev: []*providers.StreamEvent{
		peristiwaToolMulai(0, "toolu_a", "alat_a"),
		peristiwaArgumenID(0, "toolu_a", "bukan-"),
		peristiwaToolMulai(1, "toolu_b", "alat_b"),
		peristiwaArgumenID(1, "toolu_b", `[1,2]`),
		peristiwaArgumenID(0, "toolu_a", "json"),
		peristiwaToolMulai(2, "toolu_c", "alat_c"),
		peristiwaArgumenID(2, "toolu_c", "  {\"c\":3}\n"),
		akhir,
	}})
	// kumpulkanBlokTool tidak dipakai di sini: ia menuntut partial_json
	// terurai saat stop, padahal tool aktif memang meneruskan argumen rusak
	// apa adanya (W-2). Kumpulkan manual per index block.
	var got []blokToolHasil
	perIndex := map[int]int{}
	for _, p := range ps {
		m := muatJSON(t, p)
		idxF, ok := m["index"].(float64)
		if !ok {
			continue
		}
		idx := int(idxF)
		switch p.nama {
		case "content_block_start":
			cb := contentBlock(t, p)
			if cb["type"] != "tool_use" {
				continue
			}
			perIndex[idx] = len(got)
			got = append(got, blokToolHasil{id: cb["id"].(string), nama: cb["name"].(string)})
		case "content_block_delta":
			d := deltaBlok(t, p)
			if d["type"] == "input_json_delta" {
				got[perIndex[idx]].partial += d["partial_json"].(string)
			}
		}
	}
	mau := []blokToolHasil{
		{"toolu_a", "alat_a", `bukan-json`}, // aktif: pass-through live (W-2)
		{"toolu_b", "alat_b", `{}`},         // saudara: tervalidasi (P3)
		{"toolu_c", "alat_c", `{"c":3}`},    // saudara sah: ter-trim (P3)
	}
	if len(got) != len(mau) {
		t.Fatalf("block = %+v, mau %+v", got, mau)
	}
	for i := range mau {
		if got[i] != mau[i] {
			t.Errorf("block %d = %+v, mau %+v", i, got[i], mau[i])
		}
	}
}

// aliranBerpengait membungkus daftar peristiwa dengan pengait yang dipanggil
// pada Recv ke-n (1-based) SEBELUM peristiwa itu dikembalikan — untuk
// membuktikan apa yang sudah tertulis ke klien di tengah aliran, bukan
// sesudah EOF.
type aliranBerpengait struct {
	ev       []*providers.StreamEvent
	i        int
	padaRecv int
	pengait  func()
}

func (s *aliranBerpengait) Recv() (*providers.StreamEvent, error) {
	s.i++
	if s.i == s.padaRecv && s.pengait != nil {
		s.pengait()
	}
	if s.i <= len(s.ev) {
		return s.ev[s.i-1], nil
	}
	return nil, io.EOF
}

func (s *aliranBerpengait) Close() error { return nil }

// W-2 PR #121: argumen tool aktif wajib sampai ke klien SEBELUM upstream
// selesai (live input_json_delta), bukan ditahan sampai EOF. Pengait pada
// Recv ketiga memeriksa body yang sudah tertulis sesudah potongan argumen
// pertama diproses tetapi sebelum peristiwa berikutnya tiba.
func TestAnthropicStreamArgumenAktifMengalirLive(t *testing.T) {
	akhir := &providers.StreamEvent{FinishReason: providers.FinishToolCalls,
		Usage: &providers.Usage{InputTokens: 12, OutputTokens: 9, TotalTokens: 21}}
	w := httptest.NewRecorder()
	liveTerlihat := false
	aliran := &aliranBerpengait{
		ev: []*providers.StreamEvent{
			peristiwaToolMulai(0, "toolu_a", "alat_a"),
			peristiwaArgumenID(0, "toolu_a", `{"a":`),
			peristiwaArgumenID(0, "toolu_a", `1}`),
			akhir,
		},
		padaRecv: 3,
		pengait: func() {
			liveTerlihat = strings.Contains(w.Body.String(), `"partial_json":"{\"a\":`)
		},
	}
	prov := &providerTiruan{
		nama: "utama", kind: providers.KindAnthropic,
		alir: func(_ context.Context, _ *providers.ChatRequest) (providers.Stream, error) {
			return aliran, nil
		},
	}
	s := susun(t, prov, nil)
	r := httptest.NewRequest(http.MethodPost, "/v1/messages",
		strings.NewReader(bodyMessagesStreaming))
	s.h.Routes().ServeHTTP(w, r)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200 (body: %s)", w.Code, w.Body.String())
	}
	if !liveTerlihat {
		t.Fatalf("potongan argumen tool aktif belum tertulis ke klien sebelum EOF (W-2); body: %s",
			w.Body.String())
	}
	got := kumpulkanBlokTool(t, uraikanSSE(t, w.Body.String()))
	if len(got) != 1 || got[0].partial != `{"a":1}` {
		t.Errorf("block tool = %+v, mau satu block argumen utuh {\"a\":1}", got)
	}
}

// W-2 PR #121: selagi ada konten tertahan di antrian dan kawat hening
// melewati jedaPingSSE, keepalive "event: ping" standar Anthropic dikirim
// agar fase antrian panjang tidak kena idle timeout proxy/CDN.
func TestAnthropicStreamPingSelagiAntrianTertahan(t *testing.T) {
	lama := jedaPingSSE
	jedaPingSSE = 0
	defer func() { jedaPingSSE = lama }()
	akhir := &providers.StreamEvent{FinishReason: providers.FinishToolCalls,
		Usage: &providers.Usage{InputTokens: 12, OutputTokens: 9, TotalTokens: 21}}
	ps := panggilStreamMessages(t, &aliranTiruan{ev: []*providers.StreamEvent{
		peristiwaToolMulai(0, "toolu_a", "alat_a"),
		peristiwaArgumenID(0, "toolu_a", `{"a":1}`),
		peristiwaToolMulai(1, "toolu_b", "alat_b"),
		peristiwaArgumenID(1, "toolu_b", `{"b":2}`),
		akhir,
	}})
	pingPertama, mulaiB := -1, -1
	for i, p := range ps {
		if p.nama == "ping" && pingPertama < 0 {
			pingPertama = i
			if p.muat != `{"type":"ping"}` {
				t.Errorf("muatan ping = %s, mau {\"type\":\"ping\"}", p.muat)
			}
		}
		if p.nama == "content_block_start" && contentBlock(t, p)["id"] == "toolu_b" {
			mulaiB = i
		}
	}
	if pingPertama < 0 {
		t.Fatalf("tidak ada event ping selagi antrian tertahan (W-2); peristiwa: %v", namaPeristiwa(ps))
	}
	if mulaiB < 0 || pingPertama > mulaiB {
		t.Errorf("ping pertama di %d, block tool saudara mulai di %d; ping wajib mendahului flush antrian",
			pingPertama, mulaiB)
	}
	got := kumpulkanBlokTool(t, ps)
	if len(got) != 2 || got[0].partial != `{"a":1}` || got[1].partial != `{"b":2}` {
		t.Errorf("block tool = %+v, mau dua block argumen utuh", got)
	}
}
