package google

// translate_b1264_b1265_test.go — uji pengunci B-1264 + B-1265
// (kampanye pembuktian live 16 Nov 2026):
//
//	B-1264 riwayat berisi tool_call assistant ditolak 400 oleh
//	       Code Assist pada putaran lanjutan. Dua cacat wire:
//	       (a) part functionCall tanpa thoughtSignature — klien
//	       CLI nyata tidak menyimpan signature, jadi gateway
//	       mengisi-balik signature bawaan pada functionCall
//	       pertama tiap content model (permukaan Antigravity);
//	       (b) part functionResponse tanpa id pasangan untuk
//	       model Claude (semantik tool_result Anthropic).
//	B-1265 skema tool dengan exclusiveMinimum/exclusiveMaximum
//	       ditolak validator dalam bentuk numerik MAUPUN boolean
//	       (asumsi B-584 gugur di wire) — kunci itu tidak pernah
//	       diterbitkan lagi; nilainya dikonversi ke batas
//	       inklusif (integer eksak, number aproksimasi).
//
// Test B-1264 berjalan lewat ChatCompletion ke server Antigravity
// terskrip dan mengasersi badan permintaan yang benar-benar
// dikirim; test B-1265 memakai sanitizeSchema atas skema korpus.

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

const responsTeksCodeAssist = `{"response": {
  "candidates": [{
    "content": {"role": "model", "parts": [{"text": "baik"}]},
    "finishReason": "STOP"
  }],
  "usageMetadata": {"promptTokenCount": 10, "candidatesTokenCount": 2, "totalTokenCount": 12}
}}`

// kirimPutaranDua menjalankan satu ChatCompletion putaran-2
// (riwayat lengkap) ke server Antigravity terskrip dan
// mengembalikan contents dari amplop permintaan yang terkirim.
func kirimPutaranDua(t *testing.T, p *Provider, log *requestLog, messages []providers.Message) []wireContent {
	t.Helper()
	tools := []providers.Tool{{Type: "function", Function: providers.FunctionDef{
		Name:       "tulis_berkas",
		Parameters: json.RawMessage(`{"type":"object","properties":{"path":{"type":"string"},"isi":{"type":"string"}}}`),
	}}}
	_, err := p.ChatCompletion(context.Background(), &providers.ChatRequest{
		Model:    "claude-sonnet-5-5-medium",
		Messages: messages,
		Tools:    tools,
	})
	if err != nil {
		t.Fatalf("ChatCompletion putaran 2 error: %v", err)
	}
	var envelope struct {
		Request wireRequest `json:"request"`
	}
	if err := json.Unmarshal(log.raw(t, 0), &envelope); err != nil {
		t.Fatalf("amplop permintaan bukan JSON: %v", err)
	}
	return envelope.Request.Contents
}

func serverAntigravityUji(t *testing.T) (*Provider, *requestLog) {
	t.Helper()
	return newAntigravityServer(t, "proj-uji", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(responsTeksCodeAssist))
	})
}

// TestB1264PutaranDuaCodeAssist mengunci bentuk wire putaran-2
// persis: riwayat [user, assistant tool_call TANPA signature,
// hasil tool, user] harus terbit sebagai functionCall ber-id +
// ber-signature-bawaan dan functionResponse ber-id pasangan —
// bentuk yang dibuktikan diterima upstream oleh probe live.
func TestB1264PutaranDuaCodeAssist(t *testing.T) {
	p, log := serverAntigravityUji(t)
	contents := kirimPutaranDua(t, p, log, []providers.Message{
		{Role: providers.RoleUser, Content: "Tulis berkas hasil.txt berisi halo."},
		{Role: providers.RoleAssistant, ToolCalls: []providers.ToolCall{{
			ID:       "call_pancing_1",
			Type:     "function",
			Function: providers.FunctionCall{Name: "tulis_berkas", Arguments: `{"path":"hasil.txt","isi":"halo"}`},
		}}},
		{Role: providers.RoleTool, ToolCallID: "call_pancing_1", Content: "Berhasil ditulis."},
		{Role: providers.RoleUser, Content: "Selesai? Balas singkat."},
	})
	if len(contents) != 3 {
		t.Fatalf("jumlah contents = %d, mau 3 (user, model, user): %+v", len(contents), contents)
	}
	// Content model: satu part functionCall dengan id, nama,
	// argumen, dan signature hasil isi-balik.
	model := contents[1]
	if model.Role != "model" || len(model.Parts) != 1 {
		t.Fatalf("contents[1] = %+v, mau satu part model", model)
	}
	fc := model.Parts[0].FunctionCall
	if fc == nil {
		t.Fatalf("part model bukan functionCall: %+v", model.Parts[0])
	}
	if fc.ID != "call_pancing_1" {
		t.Errorf("functionCall.id = %q, mau %q", fc.ID, "call_pancing_1")
	}
	if fc.Name != "tulis_berkas" {
		t.Errorf("functionCall.name = %q, mau tulis_berkas", fc.Name)
	}
	var args map[string]any
	if err := json.Unmarshal(fc.Args, &args); err != nil || args["path"] != "hasil.txt" || args["isi"] != "halo" {
		t.Errorf("functionCall.args = %s, mau argumen asli utuh {path:hasil.txt isi:halo}", fc.Args)
	}
	if model.Parts[0].ThoughtSignature != signatureBawaanFunctionCall {
		t.Errorf("thoughtSignature = %q, mau signature bawaan B-1264 (isi-balik)", model.Parts[0].ThoughtSignature)
	}
	// Content user penutup: functionResponse ber-id pasangan di
	// depan, lalu teks user (penggabungan content berperan sama).
	user := contents[2]
	if user.Role != "user" || len(user.Parts) != 2 {
		t.Fatalf("contents[2] = %+v, mau functionResponse + teks", user)
	}
	fr := user.Parts[0].FunctionResponse
	if fr == nil {
		t.Fatalf("part pertama contents[2] bukan functionResponse: %+v", user.Parts[0])
	}
	if fr.ID != "call_pancing_1" {
		t.Errorf("functionResponse.id = %q, mau %q (pasangan functionCall.id)", fr.ID, "call_pancing_1")
	}
	if fr.Name != "tulis_berkas" {
		t.Errorf("functionResponse.name = %q, mau tulis_berkas", fr.Name)
	}
	if string(fr.Response) != `{"output":"Berhasil ditulis."}` {
		t.Errorf("functionResponse.response = %s, mau {\"output\":\"Berhasil ditulis.\"}", fr.Response)
	}
	if user.Parts[1].Text != "Selesai? Balas singkat." {
		t.Errorf("part teks penutup = %q, mau teks user terakhir", user.Parts[1].Text)
	}
}

// TestB1264SignatureAsliKlienDipertahankan: signature yang
// sungguh dikirim klien selalu menang atas isi-balik bawaan.
func TestB1264SignatureAsliKlienDipertahankan(t *testing.T) {
	p, log := serverAntigravityUji(t)
	contents := kirimPutaranDua(t, p, log, []providers.Message{
		{Role: providers.RoleUser, Content: "Tulis berkas."},
		{Role: providers.RoleAssistant, ToolCalls: []providers.ToolCall{{
			ID:               "call_asli",
			Type:             "function",
			ThoughtSignature: "signature-asli-dari-klien",
			Function:         providers.FunctionCall{Name: "tulis_berkas", Arguments: `{"path":"a.txt","isi":"x"}`},
		}}},
		{Role: providers.RoleTool, ToolCallID: "call_asli", Content: "ok"},
	})
	model := contents[1]
	if len(model.Parts) != 1 {
		t.Fatalf("contents model = %+v, mau satu part", model)
	}
	if got := model.Parts[0].ThoughtSignature; got != "signature-asli-dari-klien" {
		t.Errorf("thoughtSignature = %q, mau signature asli klien (tidak ditimpa bawaan)", got)
	}
}

// TestB1264ParalelHanyaPertamaDiisiBalik: pada giliran dengan dua
// panggilan paralel tanpa signature, hanya functionCall PERTAMA
// yang menerima isi-balik (satu konteks berpikir per giliran);
// kedua functionResponse tetap membawa id pasangannya masing-masing.
func TestB1264ParalelHanyaPertamaDiisiBalik(t *testing.T) {
	p, log := serverAntigravityUji(t)
	contents := kirimPutaranDua(t, p, log, []providers.Message{
		{Role: providers.RoleUser, Content: "Tulis dua berkas."},
		{Role: providers.RoleAssistant, ToolCalls: []providers.ToolCall{
			{ID: "call_satu", Type: "function", Function: providers.FunctionCall{Name: "tulis_berkas", Arguments: `{"path":"1.txt","isi":"a"}`}},
			{ID: "call_dua", Type: "function", Function: providers.FunctionCall{Name: "tulis_berkas", Arguments: `{"path":"2.txt","isi":"b"}`}},
		}},
		{Role: providers.RoleTool, ToolCallID: "call_satu", Content: "ok1"},
		{Role: providers.RoleTool, ToolCallID: "call_dua", Content: "ok2"},
	})
	model := contents[1]
	if len(model.Parts) != 2 {
		t.Fatalf("contents model = %+v, mau dua functionCall", model)
	}
	if got := model.Parts[0].ThoughtSignature; got != signatureBawaanFunctionCall {
		t.Errorf("thoughtSignature panggilan pertama = %q, mau bawaan", got)
	}
	if got := model.Parts[1].ThoughtSignature; got != "" {
		t.Errorf("thoughtSignature panggilan kedua = %q, mau kosong (hanya pertama yang diisi-balik)", got)
	}
	user := contents[2]
	if len(user.Parts) != 2 {
		t.Fatalf("contents user = %+v, mau dua functionResponse", user)
	}
	if user.Parts[0].FunctionResponse == nil || user.Parts[0].FunctionResponse.ID != "call_satu" {
		t.Errorf("functionResponse[0] = %+v, mau ber-id call_satu", user.Parts[0].FunctionResponse)
	}
	if user.Parts[1].FunctionResponse == nil || user.Parts[1].FunctionResponse.ID != "call_dua" {
		t.Errorf("functionResponse[1] = %+v, mau ber-id call_dua", user.Parts[1].FunctionResponse)
	}
}

// TestB1264GeminiMurniTidakBerubah: jalur Gemini murni tidak
// disentuh perbaikan ini — tanpa id pada functionCall maupun
// functionResponse, tanpa isi-balik signature (gerbang yang sama
// seperti B-163: permukaan itu menunggu bukti wire-nya sendiri).
func TestB1264GeminiMurniTidakBerubah(t *testing.T) {
	p, log := newScriptedServer(t, textResponse)
	_, err := p.ChatCompletion(context.Background(), &providers.ChatRequest{
		Model: "gemini-2.5-flash",
		Messages: []providers.Message{
			{Role: providers.RoleUser, Content: "Tulis berkas."},
			{Role: providers.RoleAssistant, ToolCalls: []providers.ToolCall{{
				ID:       "call_gemini",
				Type:     "function",
				Function: providers.FunctionCall{Name: "tulis_berkas", Arguments: `{"path":"a.txt","isi":"x"}`},
			}}},
			{Role: providers.RoleTool, ToolCallID: "call_gemini", Content: "ok"},
		},
	})
	if err != nil {
		t.Fatalf("ChatCompletion error: %v", err)
	}
	body := decodeRequest(t, log.raw(t, 0))
	model := body.Contents[1]
	if len(model.Parts) != 1 || model.Parts[0].FunctionCall == nil {
		t.Fatalf("contents model = %+v, mau satu functionCall", model)
	}
	if model.Parts[0].FunctionCall.ID != "" {
		t.Errorf("functionCall.id = %q, mau kosong pada Gemini murni", model.Parts[0].FunctionCall.ID)
	}
	if model.Parts[0].ThoughtSignature != "" {
		t.Errorf("thoughtSignature = %q, mau kosong pada Gemini murni (tanpa isi-balik)", model.Parts[0].ThoughtSignature)
	}
	user := body.Contents[2]
	if len(user.Parts) != 1 || user.Parts[0].FunctionResponse == nil {
		t.Fatalf("contents user = %+v, mau satu functionResponse", user)
	}
	if user.Parts[0].FunctionResponse.ID != "" {
		t.Errorf("functionResponse.id = %q, mau kosong pada Gemini murni", user.Parts[0].FunctionResponse.ID)
	}
}

// skemaReadClaudeCode adalah parameter tool Read Claude Code
// VERBATIM dari tangkapan kampanye Tahap-4
// (pembuktian-live-2026/tahap4/bukti/tangkap-claude.json) —
// properti limit membawa exclusiveMinimum numerik yang membunuh
// putaran pertama Claude Code dan OpenCode (B-1265).
const skemaReadClaudeCode = `{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","properties":{"file_path":{"description":"The absolute path to the file to read","type":"string"},"offset":{"description":"The line number to start reading from. Only provide if the file is too large to read at once","type":"integer","minimum":0,"maximum":9007199254740991},"limit":{"description":"The number of lines to read. Only provide if the file is too large to read at once.","type":"integer","exclusiveMinimum":0,"maximum":9007199254740991},"pages":{"description":"Page range for PDF files (e.g., \"1-5\", \"3\", \"10-20\"). Only applicable to PDF files. Maximum 20 pages per request.","type":"string"},"allow_large":{"description":"Set to true to read a text file, or a line range of one, that is over the usual size limits, up to what still fits in your context. Only use this when you genuinely need all of it or the user asked for the whole file; otherwise read it in parts with offset and limit, or search it.","type":"boolean"}},"required":["file_path"],"additionalProperties":false}`

// TestB1265KorpusReadClaudeCode mengasersi keluaran sanitasi
// skema Read: tidak ada kunci exclusive* di mana pun, limit
// terkonversi EKSAK sebagai integer (>0 menjadi >=1), batas lain
// tidak berubah.
func TestB1265KorpusReadClaudeCode(t *testing.T) {
	out := sanitizeSchema(json.RawMessage(skemaReadClaudeCode))
	if strings.Contains(string(out), "exclusiveMinimum") || strings.Contains(string(out), "exclusiveMaximum") {
		t.Fatalf("keluaran masih memuat kunci exclusive*: %s", out)
	}
	var doc map[string]any
	if err := json.Unmarshal(out, &doc); err != nil {
		t.Fatalf("keluaran bukan JSON sah: %v", err)
	}
	props := doc["properties"].(map[string]any)
	limit := props["limit"].(map[string]any)
	if got := limit["minimum"]; got != float64(1) {
		t.Errorf("limit.minimum = %v, mau 1 (konversi integer eksak dari exclusiveMinimum 0)", got)
	}
	if got := limit["maximum"]; got != float64(9007199254740991) {
		t.Errorf("limit.maximum = %v, mau 9007199254740991 (tidak berubah)", got)
	}
	if got := limit["type"]; got != "integer" {
		t.Errorf("limit.type = %v, mau integer", got)
	}
	offset := props["offset"].(map[string]any)
	if got := offset["minimum"]; got != float64(0) {
		t.Errorf("offset.minimum = %v, mau 0 (tidak berubah)", got)
	}
	if got := offset["maximum"]; got != float64(9007199254740991) {
		t.Errorf("offset.maximum = %v, mau 9007199254740991 (tidak berubah)", got)
	}
}

// TestB1265KorpusPolaBashOpenCode: laporan Tahap-4 mendokumentasikan
// tool bash OpenCode membawa tepat satu exclusiveMinimum (skema
// verbatimnya tidak lagi tersimpan — tangkapan tertimpa sesi lain);
// node timeout berpola itu diasersi di sini dalam bentuk node-nya:
// number exclusiveMinimum 0 → minimum inklusif 0, kunci dibuang.
func TestB1265KorpusPolaBashOpenCode(t *testing.T) {
	out := sanitizeSchema(json.RawMessage(`{"type":"object","properties":{"command":{"type":"string"},"timeout":{"type":"number","exclusiveMinimum":0}}}`))
	if strings.Contains(string(out), "exclusiveMinimum") {
		t.Fatalf("keluaran masih memuat exclusiveMinimum: %s", out)
	}
	var doc map[string]any
	if err := json.Unmarshal(out, &doc); err != nil {
		t.Fatalf("keluaran bukan JSON sah: %v", err)
	}
	timeout := doc["properties"].(map[string]any)["timeout"].(map[string]any)
	if got := timeout["minimum"]; got != float64(0) {
		t.Errorf("timeout.minimum = %v, mau 0 (aproksimasi number terdokumentasi)", got)
	}
}

// TestB1265SkemaPolosTidakBerubah: regresi — skema tanpa
// exclusive* dan tanpa kata kunci bermasalah terbit byte-sama.
func TestB1265SkemaPolosTidakBerubah(t *testing.T) {
	masukan := `{"maximum":10,"minimum":0,"type":"integer"}`
	if got := string(sanitizeSchema(json.RawMessage(masukan))); got != masukan {
		t.Errorf("skema polos berubah:\ndapat %s\nmau   %s", got, masukan)
	}
}
