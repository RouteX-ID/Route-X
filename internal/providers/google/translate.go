package google

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"net/url"
	"reflect"
	"strconv"
	"strings"
	"time"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// Peran yang dikenal Gemini. Tidak ada "assistant" maupun "tool": jawaban model berperan
// "model", dan hasil tool dikirim sebagai part functionResponse di dalam peran "user".
const (
	roleUser  = "user"
	roleModel = "model"
)

// generateRequest adalah body POST :generateContent.
type generateRequest struct {
	Contents          []geminiContent `json:"contents"`
	SystemInstruction *geminiContent  `json:"systemInstruction,omitempty"`
	GenerationConfig  *genConfig      `json:"generationConfig,omitempty"`
	Tools             []geminiTool    `json:"tools,omitempty"`
	ToolConfig        *toolConfig     `json:"toolConfig,omitempty"`
}

type geminiContent struct {
	Role  string       `json:"role,omitempty"`
	Parts []geminiPart `json:"parts"`
}

type geminiPart struct {
	Text string `json:"text,omitempty"`
	// Thought menandai part berisi ringkasan penalaran, bukan jawaban.
	Thought bool `json:"thought,omitempty"`
	// ThoughtSignature adalah field part (sejajar functionCall) yang memuat
	// tanda tangan berpikir model thinking; wajib dipertahankan lintas giliran
	// (B-162) — sebelumnya field ini tidak ada sehingga unmarshal respons
	// membuangnya diam-diam.
	ThoughtSignature providers.SignatureToleran `json:"thoughtSignature,omitempty"`
	InlineData       *geminiBlob                `json:"inlineData,omitempty"`
	FileData         *geminiFileData            `json:"fileData,omitempty"`
	FunctionCall     *geminiFunctionCall        `json:"functionCall,omitempty"`
	FunctionResponse *geminiFunctionResp        `json:"functionResponse,omitempty"`
	// ExecutableCode dan CodeExecutionResult adalah part keluaran fitur
	// eksekusi kode Gemini (B-211): kode yang ditulis model untuk
	// dijalankan lingkungannya, dan hasil jalannya. Sebelumnya kedua field
	// ini tidak ada di struct, jadi unmarshal membuangnya diam-diam —
	// respons eksekusi kode tiba di klien sebagai teks kosong.
	ExecutableCode      *geminiExecutableCode      `json:"executableCode,omitempty"`
	CodeExecutionResult *geminiCodeExecutionResult `json:"codeExecutionResult,omitempty"`
}

// geminiExecutableCode adalah part kode yang ditulis model untuk dieksekusi
// lingkungan Gemini (fitur code execution).
type geminiExecutableCode struct {
	Language string `json:"language,omitempty"`
	Code     string `json:"code,omitempty"`
}

// geminiCodeExecutionResult adalah part hasil eksekusi kode oleh lingkungan
// Gemini: status akhir (mis. OUTCOME_OK) dan keluaran programnya.
type geminiCodeExecutionResult struct {
	Outcome string `json:"outcome,omitempty"`
	Output  string `json:"output,omitempty"`
}

type geminiBlob struct {
	MimeType string `json:"mimeType"`
	Data     string `json:"data"`
}

type geminiFileData struct {
	MimeType string `json:"mimeType,omitempty"`
	FileURI  string `json:"fileUri"`
}

type geminiFunctionCall struct {
	// ID adalah identitas panggilan yang dipakai model Claude di belakang
	// Code Assist/Vertex (padanan tool_use.id Anthropic) (B-163). Gemini murni
	// tidak mengirim dan tidak memintanya — ia mengaitkan hasil lewat nama —
	// jadi field ini hanya terisi pada permukaan Code Assist.
	ID   string          `json:"id,omitempty"`
	Name string          `json:"name"`
	Args json.RawMessage `json:"args,omitempty"`
}

type geminiFunctionResp struct {
	// ID adalah pasangan id functionCall yang dijawab part ini (B-1264):
	// untuk model Claude di belakang Code Assist, riwayat diterjemahkan
	// ke semantik Anthropic yang memasangkan tool_result ke tool_use
	// LEWAT id — functionCall sudah membawanya sejak B-163, tetapi
	// functionResponse tidak, sehingga pasangan tidak bisa dibentuk dan
	// upstream menolak seluruh permintaan putaran lanjutan (400).
	// Hanya terisi pada permukaan Code Assist, sejajar gerbang fc.ID.
	ID       string          `json:"id,omitempty"`
	Name     string          `json:"name"`
	Response json.RawMessage `json:"response"`
}

type genConfig struct {
	MaxOutputTokens  *int            `json:"maxOutputTokens,omitempty"`
	Temperature      *float64        `json:"temperature,omitempty"`
	TopP             *float64        `json:"topP,omitempty"`
	TopK             *int            `json:"topK,omitempty"`
	StopSequences    []string        `json:"stopSequences,omitempty"`
	Seed             *int            `json:"seed,omitempty"`
	ResponseMimeType string          `json:"responseMimeType,omitempty"`
	ResponseSchema   json.RawMessage `json:"responseSchema,omitempty"`
	ThinkingConfig   *thinkingConfig `json:"thinkingConfig,omitempty"`
}

type thinkingConfig struct {
	IncludeThoughts bool `json:"includeThoughts,omitempty"`
	ThinkingBudget  *int `json:"thinkingBudget,omitempty"`
}

type geminiTool struct {
	FunctionDeclarations []functionDeclaration `json:"functionDeclarations,omitempty"`
}

type functionDeclaration struct {
	Name        string          `json:"name"`
	Description string          `json:"description,omitempty"`
	Parameters  json.RawMessage `json:"parameters,omitempty"`
}

type toolConfig struct {
	FunctionCallingConfig *functionCallingConfig `json:"functionCallingConfig,omitempty"`
}

type functionCallingConfig struct {
	Mode                 string   `json:"mode,omitempty"`
	AllowedFunctionNames []string `json:"allowedFunctionNames,omitempty"`
}

// generateResponse adalah respons :generateContent, dan juga bentuk setiap peristiwa pada
// aliran alt=sse — Gemini mengirim objek respons UTUH per peristiwa, bukan delta.
type generateResponse struct {
	Candidates     []geminiCandidate `json:"candidates"`
	PromptFeedback *promptFeedback   `json:"promptFeedback,omitempty"`
	UsageMetadata  *usageMetadata    `json:"usageMetadata,omitempty"`
	ModelVersion   string            `json:"modelVersion,omitempty"`
	ResponseID     string            `json:"responseId,omitempty"`
	// Error muncul bila Gemini menyisipkan kegagalan ke tengah aliran.
	Error *struct {
		Code    int                     `json:"code"`
		Message string                  `json:"message"`
		Status  string                  `json:"status"`
		Details []providers.ErrorDetail `json:"details,omitempty"`
	} `json:"error,omitempty"`
}

type geminiCandidate struct {
	Content      geminiContent `json:"content"`
	FinishReason string        `json:"finishReason,omitempty"`
	Index        int           `json:"index"`

	// KEPUTUSAN TERCATAT (B-466): kandidat Gemini bisa membawa
	// "groundingMetadata" (kueri penelusuran + potongan sumber) dan
	// struct ini sengaja TIDAK memuatnya — grounding dibuang saat
	// penerjemahan, sama seperti sitasi Anthropic di adapter
	// anthropic. Alasannya sejajar: bentuk kanonik tidak punya slot
	// grounding dan tidak ada konsumen yang membacanya; Raw adapter
	// ini disusun ulang dari bentuk kanonik sehingga tidak ada jalur
	// lolos apa-adanya; teks jawaban selalu utuh — yang hilang hanya
	// atribusi sumbernya. Preseden pola: B-416. Test pengunci:
	// TestB466GroundingGeminiDibuangTercatat.
}

type promptFeedback struct {
	BlockReason string `json:"blockReason,omitempty"`
}

type usageMetadata struct {
	PromptTokenCount        int `json:"promptTokenCount"`
	CandidatesTokenCount    int `json:"candidatesTokenCount"`
	CachedContentTokenCount int `json:"cachedContentTokenCount"`
	ThoughtsTokenCount      int `json:"thoughtsTokenCount"`
	TotalTokenCount         int `json:"totalTokenCount"`
}

type embedRequest struct {
	Model                string        `json:"model,omitempty"`
	Content              geminiContent `json:"content"`
	OutputDimensionality *int          `json:"outputDimensionality,omitempty"`
}

type batchEmbedRequest struct {
	Requests []embedRequest `json:"requests"`
}

type embeddingValues struct {
	Values []float32 `json:"values"`
}

// buildGenerateRequest menerjemahkan permintaan kanonik menjadi body Gemini.
func (p *Provider) buildGenerateRequest(req *providers.ChatRequest) ([]byte, error) {
	system, conversation, err := splitSystem(p.name, req.Messages)
	if err != nil {
		return nil, err
	}

	// Mitigasi B-1267 (opt-in per provider, khusus Antigravity): Code
	// Assist menolak 429 atas ISI instruksi agen nyata pada peran system,
	// sementara isi yang sama lolos sebagai pesan user (biseksi 16 Nov
	// 2026). Bila sakelar provider menyala, system TIDAK menjadi
	// systemInstruction: ia disisipkan sebagai pesan user kanonik
	// TERDEPAN, dan buildContents menggabungkannya ke content user
	// pertama lewat mesin gabung peran-sama yang sudah ada (parts system
	// mendahului parts user pertama), atau menjadikannya content user
	// tersendiri bila pesan pertama berperan model. Percakapan tanpa
	// pesan non-system tidak disisipi: contents kosong tetap berakhir
	// pada error yang sama seperti perilaku lama.
	sebagaiUser := p.systemAsUser && p.isAntigravity() && system != "" && len(conversation) > 0
	if sebagaiUser {
		terdepan := providers.Message{Role: providers.RoleUser, Content: system}
		conversation = append([]providers.Message{terdepan}, conversation...)
	}

	contents, err := p.buildContents(conversation)
	if err != nil {
		return nil, err
	}
	if len(contents) == 0 {
		return nil, providers.Newf(providers.ErrKindInvalidRequest, p.name,
			"percakapan tidak memuat satu pun pesan berisi selain system")
	}

	body := generateRequest{Contents: contents}
	if system != "" && !sebagaiUser {
		// systemInstruction adalah field tingkat atas: peran system TIDAK boleh tertinggal
		// di contents, karena Gemini hanya mengenal "user" dan "model" di sana.
		body.SystemInstruction = &geminiContent{Parts: []geminiPart{{Text: system}}}
	}
	body.GenerationConfig = generationConfigFor(req)

	tools, err := p.buildTools(req.Tools)
	if err != nil {
		return nil, err
	}
	body.Tools = tools
	body.ToolConfig = toolConfigFor(req.ToolChoice, p.isAntigravity())

	// Field kanonik tanpa padanan (User, ParallelToolCalls, ChatRequest.Extra) diabaikan,
	// bukan diteruskan: Gemini menolak body dengan field asing, jadi meneruskan sisa
	// parameter bergaya OpenAI akan mengubah parameter tak berbahaya menjadi 400.
	raw, err := json.Marshal(body)
	if err != nil {
		return nil, providers.Newf(providers.ErrKindInvalidRequest, p.name, "permintaan tidak bisa diserialisasi")
	}
	return raw, nil
}

// splitSystem memindahkan pesan system dan developer ke systemInstruction.
//
// Beberapa pesan digabung dengan baris kosong sebagai pemisah: masing-masing adalah blok
// instruksi tersendiri, dan menyambungnya tanpa jarak melebur kalimat antar blok.
//
// Pesan system yang membawa bagian NON-TEKS ditolak dengan error
// (B-388): systemInstruction Gemini adalah teks, jadi bagian
// gambar/audio pada pesan system tidak punya padanan — membuangnya
// senyap (perilaku lama: Text() hanya memanen bagian teks)
// menghilangkan sebagian instruksi yang diminta klien tanpa jejak.
// Adapter anthropic menutup celah yang sama di splitSystem-nya;
// permukaan Messages sudah menolak bentuk ini di pintunya (B-359),
// jalur Chat sampai di sini tanpa pemeriksaan itu.
func splitSystem(nama string, messages []providers.Message) (string, []providers.Message, error) {
	var parts []string
	rest := make([]providers.Message, 0, len(messages))
	for i := range messages {
		m := &messages[i]
		if m.Role != providers.RoleSystem && m.Role != providers.RoleDeveloper {
			rest = append(rest, *m)
			continue
		}
		for _, part := range m.Parts {
			if part.Type != providers.PartTypeText {
				return "", nil, providers.Newf(providers.ErrKindInvalidRequest, nama,
					"pesan %s memuat bagian %q yang tidak dapat diterjemahkan ke instruksi system teks", m.Role, part.Type)
			}
		}
		if text := m.Text(); text != "" {
			parts = append(parts, text)
		}
	}
	return strings.Join(parts, "\n\n"), rest, nil
}

// buildContents menerjemahkan pesan kanonik menjadi contents Gemini.
//
// Content berperan sama yang berurutan digabung. Gemini lebih longgar daripada Anthropic
// soal ini, tetapi penggabungan tetap perlu untuk alur tool: bentuk kanonik mengirim satu
// pesan per hasil tool, sedangkan seluruh functionResponse dari satu putaran seharusnya
// berada dalam satu content di belakang functionCall-nya.
func (p *Provider) buildContents(messages []providers.Message) ([]geminiContent, error) {
	// Nama fungsi diambil dari pesan assistant yang memuat panggilannya, karena
	// functionResponse Gemini dikaitkan lewat NAMA — Gemini tidak punya id panggilan.
	names := toolNameIndex(messages)

	out := make([]geminiContent, 0, len(messages))
	for i := range messages {
		m := &messages[i]
		role, parts, err := p.partsFor(m, names)
		if err != nil {
			return nil, err
		}
		if len(parts) == 0 {
			continue
		}
		if n := len(out); n > 0 && out[n-1].Role == role {
			out[n-1].Parts = append(out[n-1].Parts, parts...)
			continue
		}
		out = append(out, geminiContent{Role: role, Parts: parts})
	}
	if p.isAntigravity() {
		isiBalikSignatureFunctionCall(out)
	}
	return out, nil
}

// signatureBawaanFunctionCall adalah tanda tangan berpikir ASLI yang
// diterbitkan upstream Code Assist untuk satu panggilan tool sintetis
// sepele (dipanen 16 Nov 2026 lewat putaran-1 sesi uji). Ia BUKAN
// kredensial: tidak mengautentikasi apa pun, hanya blob buram yang
// diterbitkan model untuk percakapan uji sekali pakai.
//
// B-1264: validator Code Assist (Gemini 3+ maupun Claude di
// belakangnya) MENOLAK riwayat yang part functionCall-nya tidak
// membawa thoughtSignature (400 pada putaran lanjutan). Klien CLI
// nyata menyusun ulang riwayat dari state mereka sendiri dan
// membuang field itu, jadi signature asli giliran sebelumnya hampir
// selalu hilang di praktiknya — padahal plambing gateway sudah
// membawanya dua arah bagi klien yang menyimpannya (B-162/B-371).
// Probe live 16 Nov 2026 membuktikan signature TIDAK terikat pada
// panggilan yang menerbitkannya: signature basi dari panggilan lain
// diterima (200), sedangkan string sampah ditolak — validator
// memeriksa keaslian bentuknya, bukan pasangannya. Karena itu
// functionCall pertama tiap content model yang signature-nya kosong
// diisi-balik dengan konstanta ini; signature asli dari klien SELALU
// menang dan tidak pernah ditimpa. Pola yang sama berjalan di
// produksi pada penerjemah referensi (9router, executor Antigravity).
const signatureBawaanFunctionCall = "EtMCCtACAWkUfRPOHTIAsqUbvCGnzNeFen3fYWslG2cwImroCsY5yMuElYUwXLBls+F/IYWLvIwP6zFE6mHBegHv7QNzhYZ33bGn/TqxKF5/43jvfhG9ZtJQ4MmGLI3jde4ReSQegYKO/+0lQKYuollTwc6bp2L3YX46DLCPPShtuXJaiCp9oWRDLX+hBq/f3eTVz7Qmut0l3BMxB1RGAKhfDEW6sax4AQbYL73qK/N/hJRtwv5ZFnjGWHE+oZyT2lFauWE40jR0ISXG1UPvjlQE3dY8WIb62WTPa5fBgDVZ5kSV1Zx6JgoNN46GsjU4C8NmmATnOVzX5Y2ilD4A9NhbN0Q5/Dx42TXMvzreoG79VW2vkz64n3VLoDkRS4+YlrTMQpGO6tr5h47bjfBxrez8R2hzWKduS+TaqRj8MVyFntkVy3V+Z+4wlh9dCAkNZpcdKQXp"

// isiBalikSignatureFunctionCall memasang signatureBawaanFunctionCall
// pada part functionCall PERTAMA yang belum bertanda tangan di tiap
// content model (B-1264). Hanya part pertama: panggilan paralel dalam
// satu giliran berbagi satu konteks berpikir, dan bentuk itulah yang
// terbukti diterima wire; part sesudahnya yang kosong dibiarkan
// kosong, part yang membawa signature asli klien tidak disentuh.
func isiBalikSignatureFunctionCall(contents []geminiContent) {
	for ci := range contents {
		if contents[ci].Role != roleModel {
			continue
		}
		for pi := range contents[ci].Parts {
			part := &contents[ci].Parts[pi]
			if part.FunctionCall == nil {
				continue
			}
			if part.ThoughtSignature == "" {
				part.ThoughtSignature = providers.SignatureToleran(signatureBawaanFunctionCall)
			}
			break
		}
	}
}

// toolNameIndex memetakan id panggilan tool ke nama fungsinya.
func toolNameIndex(messages []providers.Message) map[string]string {
	names := make(map[string]string)
	for i := range messages {
		for j := range messages[i].ToolCalls {
			tc := &messages[i].ToolCalls[j]
			if tc.ID != "" && tc.Function.Name != "" {
				names[tc.ID] = tc.Function.Name
			}
		}
	}
	return names
}

// partsFor menerjemahkan satu pesan kanonik menjadi peran Gemini dan daftar part.
func (p *Provider) partsFor(m *providers.Message, names map[string]string) (string, []geminiPart, error) {
	switch m.Role {
	case providers.RoleUser:
		parts, err := p.contentParts(m)
		return roleUser, parts, err

	case providers.RoleAssistant:
		parts, err := p.contentParts(m)
		if err != nil {
			return "", nil, err
		}
		// ReasoningContent tidak dikirim ulang: part ber-thought hanya bermakna sebagai
		// keluaran model, dan Gemini tidak menerimanya sebagai riwayat.
		for i := range m.ToolCalls {
			tc := &m.ToolCalls[i]
			args, err := p.functionArgs(tc)
			if err != nil {
				return "", nil, err
			}
			fc := &geminiFunctionCall{
				Name: tc.Function.Name,
				Args: args,
			}
			if p.isAntigravity() {
				// Hanya permukaan Code Assist yang membawa id panggilan (B-163):
				// di sana id kanonik adalah tool_use.id yang diwajibkan riwayat
				// Vertex ("tool_use.id: Field required" bila hilang). Jalur
				// Gemini murni dibiarkan persis seperti sebelumnya — validator
				// Gemini mengaitkan hasil lewat nama dan field asing pada
				// functionCall belum terbukti ditoleransi di sana; pembuktiannya
				// adalah gerbang probe wire B-163, bukan tebakan di kode ini.
				fc.ID = tc.ID
			}
			parts = append(parts, geminiPart{
				FunctionCall: fc,
				// Tanda tangan berpikir dari giliran model sebelumnya dipasang
				// kembali pada part yang sama (B-162): upstream menolak riwayat
				// functionCall model thinking yang tidak membawanya.
				ThoughtSignature: providers.SignatureToleran(tc.ThoughtSignature),
			})
		}
		return roleModel, parts, nil

	case providers.RoleTool:
		// Inilah tempat ketiadaan id panggilan di Gemini harus dijembatani: bentuk kanonik
		// mengikat hasil ke panggilan lewat tool_call_id, Gemini lewat nama fungsi.
		name := names[m.ToolCallID]
		if name == "" {
			// Cadangan: id yang kami sintesis sendiri memuat nama fungsinya, jadi masih
			// bisa dipulihkan walau klien tidak mengirim ulang pesan assistant-nya.
			name = functionNameFromCallID(m.ToolCallID)
		}
		if name == "" {
			return "", nil, providers.Newf(providers.ErrKindInvalidRequest, p.name,
				"hasil tool dengan tool_call_id %q tidak bisa dikaitkan ke nama fungsi mana pun; sertakan pesan assistant yang memuat panggilan tool tersebut", m.ToolCallID)
		}
		fr := &geminiFunctionResp{
			Name:     name,
			Response: functionResponsePayload(m.Text()),
		}
		if p.isAntigravity() {
			// B-1264: pasangan id untuk semantik tool_result Anthropic
			// di belakang Code Assist (lihat komentar ID pada
			// geminiFunctionResp). Id-nya id kanonik pesan hasil ini —
			// nilai yang sama dengan fc.ID panggilan yang dijawab.
			fr.ID = m.ToolCallID
		}
		parts := []geminiPart{{FunctionResponse: fr}}
		// B-429: bagian gambar pada hasil tool ikut sebagai part
		// inlineData/fileData PENDAMPING dalam content yang sama —
		// functionResponse Gemini hanya membawa teks/objek, jadi
		// tanpa part pendamping ini gambar hasil tool (mis.
		// tangkapan layar MCP) hilang senyap. Pemetaan mengikuti
		// pola contentParts: data URI menjadi inlineData, URL
		// biasa menjadi fileData.
		// B-464: audio hasil tool ikut sebagai part inlineData
		// pendamping dengan pemetaan yang sama seperti contentParts
		// (Gemini menerima audio); dokumen hasil tool ditolak
		// eksplisit, sejajar penolakan dokumen pada contentParts —
		// PDF hanya bisa dilayani Anthropic, dan membuangnya
		// diam-diam membuat model menjawab tanpa lampirannya.
		if m.IsMultimodal() {
			for i := range m.Parts {
				part := &m.Parts[i]
				switch part.Type {
				case providers.PartTypeImageURL:
					if part.ImageURL == nil || part.ImageURL.URL == "" {
						continue
					}
					if mimeType, data, ok := parseDataURI(part.ImageURL.URL); ok {
						parts = append(parts, geminiPart{InlineData: &geminiBlob{MimeType: mimeType, Data: data}})
						continue
					}
					parts = append(parts, geminiPart{FileData: &geminiFileData{FileURI: part.ImageURL.URL}})
				case providers.PartTypeAudio:
					if part.Audio == nil || part.Audio.Data == "" {
						continue
					}
					parts = append(parts, geminiPart{InlineData: &geminiBlob{
						MimeType: "audio/" + strings.TrimPrefix(part.Audio.Format, "audio/"),
						Data:     part.Audio.Data,
					}})
				case providers.PartTypeDocument:
					if part.Document == nil || part.Document.Data == "" {
						continue
					}
					return "", nil, providers.Newf(providers.ErrKindInvalidRequest, p.name,
						"dokumen PDF hanya bisa dilayani provider Anthropic")
				}
			}
		}
		return roleUser, parts, nil

	default:
		return "", nil, providers.Newf(providers.ErrKindInvalidRequest, p.name,
			"peran pesan %q tidak dikenal", string(m.Role))
	}
}

// contentParts menerjemahkan isi pesan, termasuk bentuk multimodal.
func (p *Provider) contentParts(m *providers.Message) ([]geminiPart, error) {
	if !m.IsMultimodal() {
		if m.Content == "" {
			return nil, nil
		}
		return []geminiPart{{Text: m.Content}}, nil
	}

	parts := make([]geminiPart, 0, len(m.Parts))
	for i := range m.Parts {
		part := &m.Parts[i]
		switch part.Type {
		case providers.PartTypeText:
			if part.Text == "" {
				continue
			}
			parts = append(parts, geminiPart{Text: part.Text})

		case providers.PartTypeImageURL:
			if part.ImageURL == nil || part.ImageURL.URL == "" {
				continue
			}
			if mimeType, data, ok := parseDataURI(part.ImageURL.URL); ok {
				parts = append(parts, geminiPart{InlineData: &geminiBlob{MimeType: mimeType, Data: data}})
				continue
			}
			// URL biasa diteruskan sebagai fileData. Gemini hanya menerima URI Files API
			// atau gs://, jadi tautan https sembarang akan ditolak upstream — dan itu
			// disengaja: mengunduhnya sendiri akan menjadikan gateway pengambil URL
			// pilihan klien, yakni tepat SSRF yang dijaga di seluruh repositori ini.
			parts = append(parts, geminiPart{FileData: &geminiFileData{FileURI: part.ImageURL.URL}})

		case providers.PartTypeAudio:
			if part.Audio == nil || part.Audio.Data == "" {
				continue
			}
			// Berbeda dari Anthropic, Gemini menerima audio sebagai inlineData.
			parts = append(parts, geminiPart{InlineData: &geminiBlob{
				MimeType: "audio/" + strings.TrimPrefix(part.Audio.Format, "audio/"),
				Data:     part.Audio.Data,
			}})

		case providers.PartTypeDocument:
			// Dokumen biner (PDF) di gateway ini hanya dilayani Anthropic:
			// gateway menyaring kandidat di permukaan Anthropic supaya
			// bagian ini tidak tiba di sini. Bila ia tiba juga (jalur lain
			// di masa depan), ia ditolak eksplisit — membuangnya diam-diam
			// membuat model menjawab tanpa lampirannya (Batch C2).
			return nil, providers.Newf(providers.ErrKindInvalidRequest, p.name,
				"dokumen PDF hanya bisa dilayani provider Anthropic")

		default:
			// Jenis bagian baru diabaikan: adapter tidak boleh menolak permintaan hanya
			// karena ada field yang belum dikenalnya.
			continue
		}
	}
	return parts, nil
}

// functionArgs menyiapkan field args part functionCall.
//
// Gemini menuntut objek. Argumen kosong menjadi objek kosong, tetapi argumen yang ada dan
// bukan objek tidak diperbaiki diam-diam: model akan membaca panggilan tanpa argumen dan
// menjawab salah tanpa jejak penyebabnya.
func (p *Provider) functionArgs(tc *providers.ToolCall) (json.RawMessage, error) {
	args := strings.TrimSpace(tc.Function.Arguments)
	if args == "" {
		return json.RawMessage(`{}`), nil
	}
	var probe map[string]json.RawMessage
	if err := json.Unmarshal([]byte(args), &probe); err != nil {
		return nil, providers.Newf(providers.ErrKindInvalidRequest, p.name,
			"argumen tool %q bukan objek JSON yang sah", tc.Function.Name)
	}
	return json.RawMessage(args), nil
}

// functionResponsePayload membungkus hasil tool menjadi objek JSON.
//
// Hasil tool di bentuk kanonik berupa teks bebas, sedangkan functionResponse.response
// Gemini harus objek. Teks yang sudah berupa objek JSON dipakai apa adanya; sisanya
// dibungkus di bawah "output" agar isinya tetap sampai utuh ke model.
func functionResponsePayload(text string) json.RawMessage {
	trimmed := strings.TrimSpace(text)
	if trimmed != "" {
		var probe map[string]json.RawMessage
		if json.Unmarshal([]byte(trimmed), &probe) == nil {
			return json.RawMessage(trimmed)
		}
	}
	wrapped, err := json.Marshal(map[string]string{"output": text})
	if err != nil {
		return json.RawMessage(`{}`)
	}
	return wrapped
}

// synthesizeCallID membuat id panggilan tool yang tidak dimiliki Gemini.
//
// Bentuk kanonik dan klien berdialek OpenAI mengikat hasil tool ke panggilannya lewat id,
// sedangkan Gemini hanya mengirim nama fungsi. Tanpa id buatan, klien tidak punya apa pun
// untuk dikirim balik sebagai tool_call_id, dan dua panggilan ke fungsi yang sama dalam
// satu putaran tidak bisa dibedakan.
//
// Formatnya "call_<urutan>_<nama>". Urutan panggilan membuatnya unik walau namanya sama,
// dan nama fungsi ikut tertanam sehingga masih bisa dipulihkan dari id saja — jalur
// cadangan bila klien mengirim hasil tanpa menyertakan ulang pesan assistant-nya.
func synthesizeCallID(seq int, name string) string {
	return fmt.Sprintf("call_%d_%s", seq, name)
}

// functionNameFromCallID memulihkan nama fungsi dari id buatan synthesizeCallID.
// Mengembalikan string kosong bila id tidak berbentuk demikian.
func functionNameFromCallID(id string) string {
	rest, ok := strings.CutPrefix(id, "call_")
	if !ok {
		return ""
	}
	seq, name, ok := strings.Cut(rest, "_")
	if !ok || seq == "" || name == "" {
		return ""
	}
	for _, r := range seq {
		if r < '0' || r > '9' {
			return ""
		}
	}
	// Nama fungsi boleh memuat "_" — hanya urutannya yang dipotong di pemisah pertama.
	return name
}

// generationConfigFor mengumpulkan parameter generasi kanonik ke generationConfig.
func generationConfigFor(req *providers.ChatRequest) *genConfig {
	cfg := &genConfig{
		MaxOutputTokens: req.MaxTokens,
		Temperature:     req.Temperature,
		TopP:            req.TopP,
		// B-1405: TopK kanonik diteruskan ke generationConfig.topK —
		// sebelumnya dibuang senyap di kedua jalur (genConfig tidak
		// punya fieldnya dan fungsi ini tidak pernah mengisinya).
		TopK:           req.TopK,
		StopSequences:  req.Stop,
		Seed:           req.Seed,
		ThinkingConfig: thinkingFor(req.ReasoningEffort),
	}
	cfg.ResponseMimeType, cfg.ResponseSchema = responseFormatFor(req.ResponseFormat)

	if cfg.MaxOutputTokens == nil && cfg.Temperature == nil && cfg.TopP == nil && cfg.TopK == nil &&
		len(cfg.StopSequences) == 0 && cfg.Seed == nil && cfg.ResponseMimeType == "" &&
		cfg.ThinkingConfig == nil {
		return nil
	}
	return cfg
}

// responseFormatFor menerjemahkan response_format bergaya OpenAI ke bentuk Gemini.
func responseFormatFor(raw json.RawMessage) (string, json.RawMessage) {
	if len(bytes.TrimSpace(raw)) == 0 {
		return "", nil
	}
	var format struct {
		Type       string `json:"type"`
		JSONSchema struct {
			Schema json.RawMessage `json:"schema"`
		} `json:"json_schema"`
	}
	if err := json.Unmarshal(raw, &format); err != nil {
		return "", nil
	}
	switch format.Type {
	case "json_object":
		return "application/json", nil
	case "json_schema":
		if len(bytes.TrimSpace(format.JSONSchema.Schema)) == 0 {
			return "application/json", nil
		}
		return "application/json", sanitizeSchema(format.JSONSchema.Schema)
	default:
		// "text" dan bentuk baru lainnya: biarkan bawaan Gemini.
		return "", nil
	}
}

// thinkingFor menerjemahkan ReasoningEffort kanonik menjadi thinkingConfig.
//
// Hanya diaktifkan bila klien memintanya secara eksplisit. Bila model yang dituju tidak
// mendukung thinking, Gemini akan menolak dengan sebab yang jelas — itu jawaban yang benar
// untuk permintaan yang memang meminta penalaran.
//
// ChatRequest.Thinking bergaya Anthropic TIDAK dibaca di sini: "adaptive"
// (B-096) tidak punya padanan di Gemini, dan maknanya — model memutuskan
// sendiri — paling setia diwakili dengan tidak mengirim thinkingConfig
// sama sekali (bawaan Gemini), bukan dengan mengarang thinkingBudget.
// Gateway juga menstrip "adaptive" per kandidat non-Anthropic di
// untukKandidat.
func thinkingFor(effort string) *thinkingConfig {
	budget := 0
	switch strings.ToLower(strings.TrimSpace(effort)) {
	case "minimal":
		// 0 mematikan thinking; itulah arti terdekat dari "minimal".
		budget = 0
	case "low":
		budget = 1024
	case "medium":
		budget = 8192
	case "high":
		budget = 24576
	default:
		return nil
	}
	return &thinkingConfig{IncludeThoughts: budget > 0, ThinkingBudget: &budget}
}

// buildTools menerjemahkan tool kanonik menjadi functionDeclarations.
func (p *Provider) buildTools(tools []providers.Tool) ([]geminiTool, error) {
	if len(tools) == 0 {
		return nil, nil
	}
	decls := make([]functionDeclaration, 0, len(tools))
	for i := range tools {
		t := &tools[i]
		// Jenis tool selain function tidak punya padanan dan dilewati, bukan ditolak.
		if t.Type != "" && t.Type != "function" {
			continue
		}
		if t.Function.Name == "" {
			return nil, providers.Newf(providers.ErrKindInvalidRequest, p.name, "definisi tool tanpa nama")
		}
		decls = append(decls, functionDeclaration{
			Name:        t.Function.Name,
			Description: t.Function.Description,
			// Gemini memakai "parameters" bergaya OpenAPI, bukan "function.parameters"
			// bergaya OpenAI, dan menolak beberapa kata kunci JSON Schema.
			Parameters: sanitizeSchema(t.Function.Parameters),
		})
	}
	if len(decls) == 0 {
		return nil, nil
	}
	// Seluruh deklarasi dikumpulkan dalam SATU entri tools: Gemini memperlakukan tiap
	// entri sebagai satu jenis tool, bukan satu fungsi.
	return []geminiTool{{FunctionDeclarations: decls}}, nil
}

// toolConfigFor menerjemahkan tool_choice bergaya OpenAI ke functionCallingConfig.
//
// B-1270: mode ANY ditolak Code Assist (permukaan Antigravity) dengan
// 400 pada putaran pertama — terbukti probe live 16 Nov 2026:
// tool_choice "required" maupun objek fungsi-spesifik (keduanya ANY,
// yang kedua dengan allowedFunctionNames) sama-sama 400, sedangkan
// mode VALIDATED diterima pada instans kloning DB preview berbiner
// varian (required → 200 + tool dipanggil; objek spesifik → 200 +
// allowedFunctionNames dipertahankan). Jadi pada permukaan Antigravity
// mode pemaksa diterbitkan sebagai VALIDATED — pola yang sama dengan
// penerjemah referensi di permukaan ini. Tukar-tambahnya terdokumentasi
// dan terukur oleh probe yang sama: VALIDATED TIDAK memaksa panggilan
// (prompt tanpa kebutuhan tool dijawab teks biasa), semantiknya auto
// plus validasi skema argumen — "required" kehilangan daya paksa di
// permukaan ini, tetapi alternatifnya (ANY) menggagalkan SELURUH
// permintaan. Di permukaan Gemini murni ANY adalah mode sah
// terdokumentasi dan tidak ada bukti penolakan, jadi ANY dipertahankan
// di sana (disiplin gerbang permukaan yang sama seperti B-163/B-1264).
func toolConfigFor(raw json.RawMessage, antigravity bool) *toolConfig {
	if len(bytes.TrimSpace(raw)) == 0 {
		return nil
	}
	modePaksa := "ANY"
	if antigravity {
		modePaksa = "VALIDATED"
	}
	mode, allowed := "", []string(nil)

	var name string
	if err := json.Unmarshal(raw, &name); err == nil {
		switch name {
		case "auto":
			mode = "AUTO"
		case "none":
			mode = "NONE"
		case "required", "any":
			mode = modePaksa
		default:
			return nil
		}
	} else {
		var obj struct {
			Type     string `json:"type"`
			Name     string `json:"name"`
			Function struct {
				Name string `json:"name"`
			} `json:"function"`
		}
		if err := json.Unmarshal(raw, &obj); err != nil {
			return nil
		}
		// Nama boleh bersarang di function.name (bentuk Chat) atau datar
		// di name tingkat atas (bentuk Responses, dan bentuk yang dibaca
		// penerjemah Anthropic sebagai cadangan). Melewatkan bentuk datar
		// membuat pemaksaan tool hilang senyap (B-1307).
		nama := obj.Function.Name
		if nama == "" {
			nama = obj.Name
		}
		// B-1347: bentuk objek mode ({"type":"none"} dsb.) adalah bentuk
		// kanonik nyata — permukaan Responses meneruskannya apa adanya
		// dan codec Chat membacanya apa adanya. Versi lama hanya menerima
		// type "function" dan membuang sisanya menjadi tanpa toolConfig
		// (= bawaan AUTO upstream); kasus terberatnya {"type":"none"}:
		// larangan tool dari klien hilang dan model bebas memanggil
		// tool, kebalikan instruksi klien tanpa jejak. Mode diterjemahkan
		// dengan kosakata yang sama dengan bentuk string di atas.
		switch obj.Type {
		case "auto":
			mode = "AUTO"
		case "none":
			mode = "NONE"
		case "required", "any":
			mode = modePaksa
		case "function":
			if nama == "" {
				return nil
			}
			// Memaksa satu fungsi tertentu: mode pemaksa dengan daftar yang hanya memuat fungsi itu.
			mode, allowed = modePaksa, []string{nama}
		default:
			// Tipe objek yang sungguh tidak dikenal: tanpa toolConfig,
			// sama seperti bentuk string yang tidak dikenal di atas.
			return nil
		}
	}
	return &toolConfig{FunctionCallingConfig: &functionCallingConfig{Mode: mode, AllowedFunctionNames: allowed}}
}

// unsupportedSchemaKeys adalah kata kunci JSON Schema yang ditolak Gemini.
//
// Gemini hanya menerima subset OpenAPI 3.0, dan klien yang menulis skema untuk OpenAI
// hampir selalu menyertakan "additionalProperties" serta "$schema" — dua field yang
// membuat SELURUH permintaan gagal di Gemini. Keduanya tidak berpengaruh pada makna skema
// di sana (Gemini menerapkan skema secara ketat), jadi dibuang alih-alih menggagalkan
// permintaan.
//
// Grup kedua adalah kata kunci validasi/kondisi lanjutan (B-161): validator subset
// OpenAPI Gemini menolak NAMANYA ("Unknown name ..."), jadi mempertahankan mereka berarti
// menggagalkan seluruh permintaan — dibuang dengan tukar-tambah yang sama seperti
// additionalProperties: makna kondisionalnya hilang, skema intinya tetap berlaku.
var unsupportedSchemaKeys = map[string]bool{
	"$schema":              true,
	"$defs":                true,
	"definitions":          true,
	"additionalProperties": true,
	"patternProperties":    true,
	"strict":               true,
	// Grup B-161: di luar subset OpenAPI 3.0 yang diterima Gemini.
	"contains":              true,
	"minContains":           true,
	"maxContains":           true,
	"if":                    true,
	"then":                  true,
	"else":                  true,
	"propertyNames":         true,
	"unevaluatedProperties": true,
	// "unevaluatedItems" (B-524, keputusan sapuan Fase 22): saudara
	// 2019-09+ dari unevaluatedProperties — aplikator "unevaluated*"
	// sama-sama di luar subset OpenAPI 3.0 Gemini, jadi alasan grup
	// B-161 berlaku untuk seluruh keluarganya. Versi lama
	// meneruskannya (ternormalisasi) sementara saudaranya dibuang:
	// tidak konsisten, dan mempertahankan nama yang ditolak
	// validator menggagalkan seluruh permintaan.
	"unevaluatedItems": true,
	// "not" (B-427): sama-sama di luar subset Gemini dan tanpa
	// terjemahan setia — dibuang seperti grup B-161. "const" TIDAK
	// ada di peta ini: ia diterjemahkan menjadi enum:[nilai] di
	// normalisasiNode (pola convertConstToEnum referensi), bukan
	// dibuang, karena membuangnya menghilangkan diskriminatornya.
	"not": true,
	// "$dynamicRef"/"$recursiveRef" (B-549): mekanisme referensi
	// dinamis draft 2019-09/2020-12. Pipa ini TIDAK PERNAH
	// mendereferensi keduanya — $ref non-lokal saja dibuang di
	// normalisasiNode karena tidak bisa didereferensi di sini —
	// dan nama keduanya di luar subset OpenAPI 3.0 Gemini.
	// Meneruskannya (perilaku lama, lewat cabang bawaan) berarti
	// referensi menggantung yang namanya sendiri ditolak
	// validator: dibuang di sini, saudara kandung skemanya tetap
	// berlaku — keputusan yang sama dengan $ref non-lokal.
	"$dynamicRef":   true,
	"$recursiveRef": true,
}

// kunciSubskemaDirekursi adalah kata kunci yang nilainya NODE
// skema (atau larik node skema) di luar kasus-kasus khusus
// normalisasiNode — nilainya direkursi sebagai skema. Daftar ini
// adalah himpunan TERTUTUP dari kosakata aplikator JSON Schema
// (draft 4–2020-12) + kosakata konten: di luar daftar ini dan
// kasus-kasus khusus di normalisasiNode, sebuah kunci di posisi
// node BUKAN pembawa subskema (B-533).
var kunciSubskemaDirekursi = map[string]bool{
	"items":           true,
	"prefixItems":     true,
	"additionalItems": true,
	"allOf":           true,
	"anyOf":           true,
	"oneOf":           true,
	"contentSchema":   true,
}

// sanitizeSchema menormalkan skema JSON Schema modern menjadi subset OpenAPI 3.0 yang
// diterima Gemini, secara rekursif (B-161). Skema yang bukan JSON sah diteruskan apa
// adanya supaya upstream yang melaporkan sebabnya.
func sanitizeSchema(raw json.RawMessage) json.RawMessage {
	if len(bytes.TrimSpace(raw)) == 0 {
		return nil
	}
	var doc any
	if err := json.Unmarshal(raw, &doc); err != nil {
		return raw
	}
	cleaned, err := json.Marshal(normalizeSchema(doc))
	if err != nil {
		return raw
	}
	return cleaned
}

// batasKedalamanRef membatasi rantai dereferensi $ref supaya skema yang merujuk dirinya
// sendiri tidak mengembang tanpa akhir.
const batasKedalamanRef = 8

// normalizeSchema adalah penormalisasi rekursif B-161. Selain membuang kata kunci pada
// unsupportedSchemaKeys, ia MENERJEMAHKAN tiga bentuk yang terbukti ditolak validator
// Google dari skema nyata klien CLI:
//
//   - "type" berupa array union → tipe non-"null" pertama, plus "nullable": true bila
//     union memuat "null" (field proto Gemini tidak mengizinkan daftar). B-607: "nullable"
//     turunan itu DICABUT bila batas nilai node mengecualikan null (enum efektif tanpa
//     null, atau const bukan null); penjaga B-542 ("nullable" eksplisit menang) tidak
//     berubah. B-605 (batas terdokumentasi): union yang HANYA berisi "null" tetap menjadi
//     {"nullable":true} — enum:[null] sengaja tidak diterbitkan karena referensi resmi
//     Gemini API menyatakan enum adalah `string array` dan elemen bukan-string ditolak
//     wire (400 TYPE_STRING); lihat komentar kasus "type" di normalisasiNode.
//   - const + enum → irisan const∧enum (B-606): const ∈ enum menerbitkan enum:[const];
//     const ∉ enum mempertahankan enum sebagai fallback terdokumentasi (hindari enum:[]).
//   - exclusiveMinimum/exclusiveMaximum (draft 2020-12 maupun boolean warisan) →
//     TIDAK diterbitkan sama sekali (B-1265): probe live membuktikan validator Code
//     Assist menolak kunci itu dalam SEGALA bentuk (asumsi bentuk boolean B-584
//     gugur). Nilainya DICONVERT menjadi batas inklusif — eksak untuk node integer
//     (floor(n)+1 / ceil(n)−1), aproksimasi satu titik batas terdokumentasi untuk
//     number — dan bila batas eksplisit numerik berdampingan, keduanya DIGABUNG
//     menjadi batas inklusif efektif yang terketat sesudah konversi (pola
//     penggabungan B-584 dipertahankan, bentuk terbitnya yang diganti). Rincian:
//     batasEfektifB1265.
//   - "items" berbentuk larik (tuple draft-7) → "prefixItems" (B-609); "additionalItems"
//     yang menyertai menjadi "items" (skema sisa 2020-12).
//   - "$ref" lokal → didereferensi terhadap dokumen yang sama SEBELUM $defs/definitions
//     dibuang, supaya tidak ada referensi menggantung. B-608: kunci mentah saudara
//     digabung di atas kunci mentah target DAHULU, lalu gabungan dinormalisasi SEKALI
//     (atomik per kunci masukan). B-629: bila tuple "items" saudara gugur oleh penjaga
//     B-609 (node gabungan sudah punya "prefixItems", tanpa "additionalItems"), maka
//     "items" skema-tunggal target yang tertimpa tuple itu dikembalikan sebagai "items"
//     sisa — penjaga hanya menggugurkan tuple posisional, bukan skema sisa.
//   - "defs" (B-630) → dinormalisasi sebagai wadah skema: isi tiap entri dinormalisasi
//     sebagai node, sejajar kasus wadah. "defs" adalah field sah di root yang diterima
//     Vertex, jadi dibuang seperti "$defs" akan menghapus blok definisi yang sah;
//     "$defs"/"definitions" tetap dibuang (B-161).
//
// Fase 45 P1-c menambahkan satu lintasan pengetatan SESUDAH deref di atas
// (ketatkanSkema): tipe objek/array yang tersirat dari kunci struktural ditegaskan,
// "array" tanpa "items" diberi items penampung, dan "required" yatim dibersihkan —
// pola empat fase referensi (ensureObjectType, ensureArrayItems,
// enforceTypeConstraints, cleanupRequired), ditulis ulang konservatif: tidak ada
// kunci klien yang dihapus untuk menegakkan tipe (lihat tegakkanBatasanTipe), lintasan
// ini tidak menyentuh nilai "enum" (kebijakan enum B-625 ditegakkan di normalisasiNode —
// lihat saringEnumB625), dan
// convertEnumValuesToStrings/addPlaceholders referensi TIDAK diadopsi.
//
// anyOf/oneOf/allOf TIDAK dibuang: validator menerimanya, dan normalisasi masuk ke
// dalamnya secara rekursif (error Cline berasal dari exclusiveMinimum di dalam anyOf,
// bukan dari anyOf itu sendiri).
//
// Perlakuan per kunci di posisi node terbagi dalam kelas-kelas
// (B-533/B-540): (1) dibuang — unsupportedSchemaKeys (termasuk
// "$dynamicRef"/"$recursiveRef" sejak B-549: referensi dinamis
// tidak pernah didereferensi pipa ini — $ref non-lokal pun
// dibuang — dan namanya di luar subset OpenAPI 3.0 Gemini);
// (2) wadah nama → node — properties & keluarga, serta "defs"
// (B-630); (3) DATA,
// diteruskan utuh tanpa rekursi — default/example(s) &
// keluarga B-504, $vocabulary/externalDocs/xml, ekstensi vendor
// "x-*", dan SETIAP kunci lain yang tidak terdaftar di kelas
// mana pun. Kelas (3) itu mencakup DUA kelompok yang statusnya
// kini dinamai persis (koreksi redaksi B-533): kunci DALAM
// kosakata JSON Schema/OpenAPI yang tidak terdaftar di mana pun
// — yakni setiap kunci kosakata lain, apa pun bentuknya
// (pembatas nilai, anotasi, maupun penanda metadata) — DAN kunci
// di luar kosakata — menurut semantik JSON Schema keduanya
// anotasi yang nilainya data bebas, diteruskan lewat cabang
// bawaan, dan merekursinya sebagai skema merusak data itu senyap
// (entri "not"/"$ref" hilang, "const" menjadi enum karangan,
// daftar runtuh); (4) diterjemahkan — type union, const,
// exclusive*, dan "enum" (diterbitkan lewat kebijakan B-625); (5) subskema — kunciSubskemaDirekursi, direkursi
// sebagai node.
// Klaim "lolos utuh" hanya berlaku bagi nilai DATA pada kelas
// (3); node skema di bawah kunci kosakata yang terdaftar selalu
// dinormalisasi.
func normalizeSchema(doc any) any {
	root, _ := doc.(map[string]any)
	hasil := normalisasiNode(doc, root, nil, 0)
	// Fase 45 P1-c: lintasan pengetatan berjalan SESUDAH seluruh
	// normalisasi di atas selesai — khususnya sesudah dereferensi
	// $ref — atas pohon hasil, bukan di tengah rekursi. Dengan
	// begitu bentuk longgar yang BARU MUNCUL dari hasil deref
	// (target $ref yang longgar, gabungan saudara+target) ikut
	// diketatkan di posisi pemakaiannya, dan keputusan pengetatan
	// selalu membaca node final, bukan keadaan setengah jalan.
	ketatkanSkema(hasil)
	return hasil
}

// batasEfektifB1265 menghitung SATU batas inklusif efektif untuk
// sisi yang dinamai kunciInklusif ("minimum"/"maximum") dari peta
// ASLI node v, menggabungkan batas inklusif eksplisit dengan
// pasangan exclusive*-nya (B-1265, menyempurnakan penggabungan
// B-584):
//
//   - exclusive* numerik n adalah batas eksklusif di nilai n.
//   - exclusive* boolean true menandai batas inklusif saudaranya
//     sebagai eksklusif (bentuk warisan subset OpenAPI); boolean
//     false menegaskan inklusif. Boolean tanpa saudara numerik
//     tidak bermakna sendiri dan gugur.
//   - Konversi eksklusif → inklusif: untuk node bertipe integer
//     EKSAK (exclusiveMinimum n → floor(n)+1, exclusiveMaximum n →
//     ceil(n)−1 — himpunan bilangan bulat yang lolos identik).
//     Untuk number/tanpa tipe tidak ada padanan inklusif yang
//     eksak di dialek tujuan, jadi dipakai nilai yang sama sebagai
//     batas inklusif: pelebaran tepat SATU titik batas (nilai
//     batasnya sendiri kini lolos), aproksimasi terdokumentasi —
//     alternatif membuang batasnya (perilaku penerjemah referensi)
//     kehilangan seluruh batas, yang lebih jauh dari maksud klien.
//   - Bila kedua bentuk hadir, yang berlaku adalah yang TERKETAT
//     sesudah konversi (konjungsi keduanya, pola B-584).
//
// ok=false berarti node tidak memuat batas yang bisa dihitung
// (tidak ada inklusif numerik dan tidak ada eksklusif numerik).
func batasEfektifB1265(v map[string]any, kunciInklusif, kunciEksklusif string) (float64, bool) {
	sisiBawah := kunciInklusif == "minimum"
	inklusif, adaInklusif := v[kunciInklusif].(float64)
	eksklusif, adaEksklusif := v[kunciEksklusif].(float64)
	if !adaEksklusif {
		// Bentuk boolean warisan: true menjadikan saudara numerik
		// eksklusif; false/tidak-ada berarti tidak ada batas
		// eksklusif yang ikut bermain.
		if tanda, ok := v[kunciEksklusif].(bool); ok && tanda && adaInklusif {
			eksklusif, adaEksklusif = inklusif, true
		}
	}
	if !adaInklusif && !adaEksklusif {
		return 0, false
	}
	konversi := func(n float64) float64 { return n }
	if tipeNodeIntegerB1265(v) {
		if sisiBawah {
			konversi = func(n float64) float64 { return math.Floor(n) + 1 }
		} else {
			konversi = func(n float64) float64 { return math.Ceil(n) - 1 }
		}
	}
	efektif := inklusif
	if adaEksklusif {
		kandidat := konversi(eksklusif)
		if !adaInklusif || (sisiBawah && kandidat > efektif) || (!sisiBawah && kandidat < efektif) {
			efektif = kandidat
		}
	}
	return efektif, true
}

// tipeNodeIntegerB1265 melaporkan apakah tipe EFEKTIF node adalah
// "integer": tipe string langsung, atau union yang elemen
// non-"null" pertamanya "integer" (pilihan yang sama dengan yang
// diterbitkan kasus "type" lewat tipeDariUnion).
func tipeNodeIntegerB1265(v map[string]any) bool {
	switch t := v["type"].(type) {
	case string:
		return t == "integer"
	case []any:
		tipe, _ := tipeDariUnion(t)
		return tipe == "integer"
	}
	return false
}

func normalisasiNode(node any, root map[string]any, rantaiRef map[string]bool, kedalaman int) any {
	switch v := node.(type) {
	case map[string]any:
		if ref, ok := v["$ref"].(string); ok && strings.HasPrefix(ref, "#/") {
			return resolusiRef(v, ref, root, rantaiRef, kedalaman)
		}
		out := make(map[string]any, len(v))
		for key, val := range v {
			if unsupportedSchemaKeys[key] || key == "$ref" {
				// "$ref" non-lokal tidak bisa didereferensi di sini; namanya tetap
				// ditolak validator, jadi dibuang dan saudara kandungnya dipertahankan.
				continue
			}
			if key == "const" {
				// B-427: const diterjemahkan setia menjadi enum:[nilai]
				// (pola convertConstToEnum pada pipa referensi Gemini).
				// B-606 (koreksi redaksi B-427): bila node sudah punya
				// enum sendiri, irisan const∧enum ADALAH makna yang
				// diminta klien — bukan pelonggaran. Irisan itu
				// dihitung SATU kali di kasus "enum" di bawah (penulis
				// tunggal out["enum"] bila enum ada, supaya hasilnya
				// tidak bergantung urutan iterasi peta Go — kelas
				// cacat B-542); di sini const hanya menulis bila
				// node TIDAK punya enum. Bila const ∉ enum, irisan
				// kosong tak bisa diterbitkan sebagai enum:[] —
				// enum menang sebagai fallback TERDOKUMENTASI
				// (lihat irisanConstEnumB606).
				// B-625: nilai const non-string/non-null TIDAK
				// diterbitkan sebagai enum — validator menolak
				// elemen number/boolean dengan 400 (probe live
				// 16 Nov 2026: const 7 → 400); const null tetap
				// menjadi enum:[null] karena wire membuktikan
				// bentuk itu diterima (probe yang sama, 200).
				if _, sudah := v["enum"]; !sudah {
					if bersih := saringEnumB625([]any{val}); len(bersih) > 0 {
						out["enum"] = bersih
					}
				}
				continue
			}
			if strings.HasPrefix(key, "x-") {
				// B-533: ekstensi vendor (pola "^x-" OpenAPI/JSON
				// Schema) adalah DATA bebas — diteruskan utuh,
				// tidak pernah direkursi sebagai node skema.
				out[key] = val
				continue
			}
			switch key {
			case "properties", "dependentSchemas", "dependentRequired", "dependencies", "defs":
				// B-462: kunci-kunci ini adalah WADAH — nilainya peta
				// NAMA → node skema, bukan node skema itu sendiri.
				// Mengiterasi peta wadah sebagai node (perilaku lama)
				// membuat nama properti yang kebetulan sama dengan
				// kata kunci ("const", "not", "type", …) ditafsirkan
				// sebagai kata kunci: properti bernama const berubah
				// menjadi enum karangan di level wadah, properti
				// bernama not terhapus, dan isi properti bernama
				// type lolos tanpa normalisasi. Kini yang dinormalkan
				// adalah NILAI tiap entri sebagai node; nama entri
				// tidak pernah ditafsirkan. B-503 menambahkan
				// dependentRequired (wadah nama → daftar nama, keluarga
				// yang sama; nilai daftarnya lolos sebagai daun).
				// B-524 menambahkan dependencies (JSON Schema
				// draft ≤7): wadah CAMPURAN — nilai entri boleh
				// berbentuk skema (dinormalkan sebagai node) atau
				// daftar nama string (lolos sebagai daun lewat
				// cabang larik), persis dua bentuk yang ditangani
				// badan kasus ini per entri.
				//
				// B-515 (kejelasan, tanpa perubahan perilaku): "$defs",
				// "definitions", dan "patternProperties" TIDAK ada di
				// daftar kasus ini — di posisi node ketiganya anggota
				// unsupportedSchemaKeys dan sudah dibuang oleh saringan
				// di atas switch ini (keputusan B-161) sebelum kasus
				// wadah sempat tercapai; dereferensi $ref membaca
				// dokumen akar MENTAH, jadi pembuangan itu tidak
				// menggantungkan referensi. Ketiganya selamat dalam
				// dua posisi bukan-node saja: sebagai NAMA entri di
				// dalam wadah di atas, dan sebagai NILAI data pada
				// kunci-kunci data (kasus B-504 di bawah) — tidak
				// pernah sebagai kata kunci di posisi node.
				//
				// B-630: "defs" (tanpa "$") BERBEDA dari "$defs" —
				// ia ADA di daftar kasus ini. "defs" adalah field
				// sah di root yang diterima Vertex ("defs provides
				// a map of schema definitions… Only allowed at
				// root level"), dan pipa mengantisipasi bentuk
				// "#/defs/…" lewat cariPointerLokal; membuangnya
				// seperti "$defs" menghapus blok definisi yang sah
				// dari wire. Isi tiap entri dinormalisasi sebagai
				// node, sejajar wadah lain di kasus ini.
				if wadah, ok := val.(map[string]any); ok {
					isi := make(map[string]any, len(wadah))
					for nama, sub := range wadah {
						isi[nama] = normalisasiNode(sub, root, rantaiRef, kedalaman)
					}
					out[key] = isi
					continue
				}
				out[key] = normalisasiNode(val, root, rantaiRef, kedalaman)
			case "enum", "default", "example", "examples", "propertyDependencies", "discriminator", "$vocabulary", "externalDocs", "xml":
				// B-504: nilai di kunci-kunci ini adalah DATA, bukan
				// skema — isi enum, nilai bawaan, dan contoh boleh
				// berbentuk objek apa pun (termasuk yang kuncinya
				// kebetulan bernama kata kunci skema). Merekursi
				// mereka sebagai node (perilaku lama) merusak mereka
				// senyap: kunci data "not" terhapus, "const" berubah
				// menjadi enum karangan. Kini diteruskan utuh.
				//
				// B-528: propertyDependencies adalah data murni
				// (nama → nama → daftar nama). B-529: discriminator
				// adalah objek OpenAPI yang mapping-nya data
				// (nama varian → string). Keduanya masuk kasus ini
				// dengan alasan yang sama: merekursinya sebagai
				// node menggerus nama-nama di dalamnya yang
				// kebetulan kata kunci. (Apakah validator Gemini
				// menerima NAMA discriminator itu sendiri belum
				// terbukti — kelas peringatan yang sama seperti
				// kata kunci lolos lainnya; yang diperbaiki di
				// sini adalah perusakan isinya.)
				//
				// B-540: "$vocabulary" (peta URI → bool),
				// "externalDocs" dan "xml" (objek metadata OpenAPI
				// berfield tetap) masuk keluarga yang sama. Klaim
				// sapuan Fase 22 "lolos utuh" untuk ketiganya dulu
				// hanya benar pada bentuk sahnya — nilai di
				// bawahnya direkursi sebagai node dan rusak di
				// bawah kunci bermusuhan; sebagai data ketiganya
				// kini utuh pada bentuk apa pun.
				//
				// B-606: "enum" di sini adalah penulis TUNGGAL
				// out["enum"] bila node punya const — irisannya
				// dihitung irisanConstEnumB606; kasus "const" di
				// atas sengaja tidak menulis apa pun bila enum ada.
				// Tanpa penunggalan ini, kasus "const" dan kasus
				// "enum" balapan menulis kunci keluaran yang sama
				// dan hasilnya bergantung urutan iterasi peta Go
				// (kelas cacat B-542).
				if key == "enum" {
					if efektif, ok := irisanConstEnumB606(v); ok {
						// B-625: enum efektif (enum klien, irisan
						// B-606, atau fallback enum-menang) disaring
						// saringEnumB625 sebelum diterbitkan — elemen
						// non-string/non-null tidak pernah lolos
						// mentah ke wire; larik yang kosong sesudah
						// penyaringan tidak diterbitkan sama sekali.
						// Enum kosong bawaan klien diteruskan utuh
						// (lihat saringEnumB625).
						if len(efektif) == 0 {
							out["enum"] = efektif
							continue
						}
						if bersih := saringEnumB625(efektif); len(bersih) > 0 {
							out["enum"] = bersih
						}
						continue
					}
					// "enum" bukan larik (bentuk tak sah): diteruskan
					// sebagai data seperti sebelumnya; const yang
					// menyertai tetap dibuang (perilaku lama).
				}
				out[key] = val
			case "type":
				if gabungan, ok := val.([]any); ok {
					tipe, nullable := tipeDariUnion(gabungan)
					if tipe != "" {
						out["type"] = tipe
					} else if nullable {
						// B-605 (DIKEMBALIKAN, bukan diperbaiki — 8 Nov
						// 2026): union yang hanya berisi "null"
						// sengaja TIDAK diterbitkan sebagai
						// enum:[null] di sini. Referensi resmi
						// Gemini API (ai.google.dev/api/generate-content,
						// sumber Schema): "enum" adalah `string array`
						// — "Possible values of the element of
						// Type.STRING" — dan nilai enum bukan-string
						// ditolak wire dengan 400 (laporan live
						// Vertex: "Invalid value at '...enum[0]'
						// (TYPE_STRING)" untuk enum boolean/integer).
						// Elemen null bukan string, jadi enum:[null]
						// akan menggagalkan SELURUH permintaan (keras)
						// alih-alih melonggarkan satu node — tukar
						// tambah yang lebih buruk daripada pelonggaran
						// sekarang, dan keputusan induk mensyaratkan
						// pengembalian bila terbukti bermasalah di
						// wire. Pelonggaran {"type":["null"]} →
						// {"nullable":true} TETAP BERLAKU sebagai
						// batas terdokumentasi sampai induk memutuskan
						// alternatifnya (kandidat yang belum terbukti:
						// type NULL tunggal — Type enum Schema
						// memang memuat NULL — wajib probe live dulu).
						// Preseden yang sama (const:null → enum:[null],
						// B-427) ikut tercemar bukti wire ini dan
						// dilaporkan sebagai temuan sampingan Fase 28.
						// KOREKSI probe B-625 (16 Nov 2026): enum:[null]
						// ternyata DITERIMA wire Code Assist (200) —
						// yang ditolak validator adalah elemen enum
						// number/boolean; batas B-605 di atas tetap
						// berdiri untuk union, tetapi alasan
						// "preseden tercemar"-nya gugur.
					}
					if nullable {
						// B-542: nullable EKSPLISIT pada node yang
						// sama MENANG atas turunan union — pola
						// penjaga yang sama seperti const→enum dan
						// exclusive*→minimum/maximum di fungsi ini.
						// Tanpa penjaga, hasil bergantung pada
						// urutan iterasi peta Go: "nullable": false
						// eksplisit tertimpa true turunan pada
						// sebagian lari (tak deterministik antar
						// permintaan atas skema yang sama).
						if _, sudah := v["nullable"]; !sudah {
							// B-607: turunan union DICABUT bila batas
							// nilai node mengecualikan null — enum
							// efektif (sesudah irisan B-606) tanpa
							// null, atau const bukan null. Bila
							// const ∉ enum, enum-menang yang dipakai
							// (bukan const): {"const":null,"enum":
							// ["a","b"]} tetap mencabut, karena
							// nilai efektifnya {a,b}. Bila enum
							// memuat null atau const adalah null,
							// nullable turunan dipertahankan (benar;
							// untuk const:null ia redundan dengan
							// enum:[null] tetapi tidak salah).
							cabut := false
							if efektif, ok := irisanConstEnumB606(v); ok {
								cabut = !memuatNull(efektif)
							} else if konst, ada := v["const"]; ada {
								cabut = konst != nil
							}
							if !cabut {
								out["nullable"] = true
							}
						}
					}
					continue
				}
				out[key] = val
			case "minimum", "maximum":
				// B-1265 (menyempurnakan B-584): validator Code
				// Assist menolak KUNCI exclusiveMinimum/
				// exclusiveMaximum dalam bentuk numerik MAUPUN
				// boolean — asumsi B-584 bahwa bentuk boolean
				// subset OpenAPI diterima tidak pernah terbukti
				// di wire dan gugur oleh probe live 16 Nov 2026
				// (skema Read Claude Code verbatim: 400 dengan
				// kunci itu dalam bentuk apa pun, 200 tanpa).
				// Jadi kunci exclusive* TIDAK PERNAH diterbitkan
				// lagi: pasangan batas + exclusive* digabung
				// menjadi SATU batas inklusif efektif lewat
				// batasEfektifB1265 (konversi setia: eksak untuk
				// node integer, aproksimasi satu titik batas
				// terdokumentasi untuk number). Keputusan tetap
				// dibuat DI SINI membaca peta ASLI v (penulis
				// tunggal, kelas B-542): kasus exclusive* di
				// bawah tidak menulis apa pun bila kunci batas
				// ada.
				eksKunci := "exclusiveMinimum"
				if key == "maximum" {
					eksKunci = "exclusiveMaximum"
				}
				if _, adaEks := v[eksKunci]; adaEks {
					if efektif, ok := batasEfektifB1265(v, key, eksKunci); ok {
						out[key] = efektif
						continue
					}
				}
				out[key] = val
			case "exclusiveMinimum", "exclusiveMaximum":
				// B-1265: kunci ini tidak pernah diterbitkan
				// (validator menolaknya dalam segala bentuk).
				// Bila kunci batas inklusifnya ada, kasus
				// "minimum"/"maximum" di atas adalah penulis
				// tunggal batas efektifnya — di sini tidak ada
				// yang ditulis. Bila berdiri sendiri, batas
				// efektif hasil konversinya ditulis di sini.
				batas := "minimum"
				if key == "exclusiveMaximum" {
					batas = "maximum"
				}
				if _, ada := v[batas]; ada {
					continue
				}
				if efektif, ok := batasEfektifB1265(v, batas, key); ok {
					out[batas] = efektif
				}
				continue
			default:
				// B-609: "items" berbentuk LARIK adalah tuple
				// draft-7 — diterjemahkan ke "prefixItems"
				// (2020-12); bila "additionalItems" menyertai, ia
				// menjadi "items" (skema sisa 2020-12) dan kunci
				// "additionalItems" sendiri DITELAN (cabang di
				// bawah tidak menulisnya bila items berbentuk
				// larik — penunggalan ini yang membuat hasilnya
				// tidak bergantung urutan iterasi peta Go, kelas
				// cacat B-542: bila additionalItems ditulis dulu
				// lalu items menimpanya, urutan sebaliknya
				// meninggalkan kedua kunci). Bila node SUDAH punya
				// "prefixItems" asli (2020-12), prefixItems asli
				// itu MENANG dan tuple gugur — tanpa penjaga ini,
				// kasus "items" dan kasus "prefixItems" balapan
				// menulis out["prefixItems"] (kelas B-542 yang
				// sama); additionalItems tetap menjadi "items"
				// (skema sisa sesudah prefixItems asli).
				// Grounding wire: referensi Vertex AI Schema —
				// items adalah SATU objek Schema ("If type is
				// ARRAY, items specifies the schema of elements
				// in the array"), bukan larik; meneruskan tuple
				// apa adanya ditolak upstream (kegagalan KERAS).
				// "items" skema tunggal dan "additionalItems"
				// tanpa tuple diteruskan seperti sebelumnya
				// (cabang rekursi di bawah); "prefixItems" +
				// "items" skema yang sudah berbentuk 2020-12
				// lestari berdampingan.
				if key == "items" {
					if larik, ok := val.([]any); ok {
						if _, adaPrefix := v["prefixItems"]; !adaPrefix {
							out["prefixItems"] = normalisasiNode(larik, root, rantaiRef, kedalaman)
						}
						if sisa, ada := v["additionalItems"]; ada {
							out["items"] = normalisasiNode(sisa, root, rantaiRef, kedalaman)
						}
						continue
					}
				}
				if key == "additionalItems" {
					if _, tuple := v["items"].([]any); tuple {
						// Ditelan kasus "items" di atas: menjadi
						// "items" (skema sisa) di sana.
						continue
					}
				}
				if kunciSubskemaDirekursi[key] {
					// Nilai adalah node skema (atau larik node):
					// direkursi sebagai skema.
					out[key] = normalisasiNode(val, root, rantaiRef, kedalaman)
					continue
				}
				// B-533: kunci di luar kosakata JSON Schema /
				// OpenAPI adalah ANOTASI — nilainya data bebas
				// menurut semantik spek, jadi diteruskan utuh.
				// Versi lama merekursi SEMUA kunci tak dikenal
				// sebagai node skema: data di bawah kunci
				// ekstensi/asing rusak senyap (entri "not"/"$ref"
				// hilang, "const" menjadi enum karangan, daftar
				// "type" runtuh). Nilai skalar/larik-skalar tidak
				// berubah oleh perubahan ini (rekursi atasnya
				// identitas); yang berubah hanya nilai berbentuk
				// peta/larik-peta di bawah kunci asing — persis
				// kelas datanya.
				out[key] = val
			}
		}
		return out
	case []any:
		out := make([]any, 0, len(v))
		for _, item := range v {
			out = append(out, normalisasiNode(item, root, rantaiRef, kedalaman))
		}
		return out
	default:
		return node
	}
}

// --- Pengetatan skema Fase 45 P1-c (sesudah deref) ---
//
// Empat fase pola referensi, diterapkan sebagai satu lintasan atas
// pohon HASIL normalisasiNode (jadi selalu sesudah dereferensi $ref):
// (1) lengkapiTipeObjek ← ensureObjectType, (2) lengkapiItemsArray ←
// ensureArrayItems, (3) tegakkanBatasanTipe ← enforceTypeConstraints,
// (4) bersihkanRequiredYatim ← cleanupRequired. Urutan jalan di sini
// 1 → 3 → 2 → 4: batasan tipe (3) harus diputuskan sebelum items (2)
// supaya node yang tipenya dikoreksi menjadi "array" ikut dilengkapi
// items-nya, dan node yang dikoreksi menjadi "object" tidak diberi
// items karangan.
//
// Lintasan ini SADAR POSISI, bukan rekursi buta atas semua peta:
// ia hanya masuk ke posisi yang memang node skema (isi wadah
// "properties"/"dependentSchemas"/"defs", "items"/"additionalItems"/
// "contentSchema", dan elemen "prefixItems"/"allOf"/"anyOf"/"oneOf").
// Nilai DATA tidak pernah dimasuki — isi "enum" (kebijakannya ditegakkan di
// normalisasiNode, B-625; bagi lintasan ini bukan posisi node), default/example & keluarga
// kelas (3) B-504, discriminator, propertyDependencies, dependentRequired
// (daftar nama), dan wadah campuran warisan "dependencies" (B-524:
// entrinya nama → skema|daftar-nama dan keluaran ternormalisasinya
// terkunci apa adanya) — supaya isi data yang kebetulan berbentuk
// skema longgar tidak "diketatkan" menjadi makna baru. Konsekuensi
// yang disengaja: entri skema di dalam "dependencies" tidak
// diketatkan di posisinya; bila skema yang sama dipakai lewat $ref,
// salinan hasil deref di posisi pemakaian tetap diketatkan.
//
// Jaminan nol-perubahan: node yang sudah ketat tidak diubah — fase
// hanya menulis bila ada yang kurang/bertentangan secara struktural,
// dan required yang tidak berubah diteruskan sebagai irisan aslinya.
func ketatkanSkema(node any) {
	switch v := node.(type) {
	case map[string]any:
		lengkapiTipeObjek(v)
		tegakkanBatasanTipe(v)
		lengkapiItemsArray(v)
		bersihkanRequiredYatim(v)
		for kunci, nilai := range v {
			switch kunci {
			case "properties", "dependentSchemas", "defs":
				if wadah, ok := nilai.(map[string]any); ok {
					for _, sub := range wadah {
						ketatkanSkema(sub)
					}
				}
			case "items", "additionalItems", "contentSchema":
				ketatkanSkema(nilai)
			case "prefixItems", "allOf", "anyOf", "oneOf":
				if larik, ok := nilai.([]any); ok {
					for _, sub := range larik {
						ketatkanSkema(sub)
					}
				}
			}
		}
	case []any:
		for _, item := range v {
			ketatkanSkema(item)
		}
	}
}

// skemaPunyaKunci melaporkan apakah node memuat kunci dengan nilai
// bukan null — kehadiran struktural yang dipakai pengetatan. Nilai
// null JSON di posisi kata kunci skema adalah bentuk tak sah dan
// tidak dihitung sebagai bukti apa pun.
func skemaPunyaKunci(node map[string]any, kunci string) bool {
	nilai, ada := node[kunci]
	return ada && nilai != nil
}

// lengkapiTipeObjek adalah fase (1) — pola ensureObjectType
// referensi, diperluas ke "required" sesuai rumusan fase ini:
// Gemini mensyaratkan "type" eksplisit, jadi node yang membawa
// "properties" atau "required" tetapi tanpa "type" (atau dengan
// "type" string kosong) ditegaskan sebagai objek. "type" bukan
// string adalah bentuk tak sah yang tidak ditebak — dibiarkan.
func lengkapiTipeObjek(node map[string]any) {
	if !skemaPunyaKunci(node, "properties") && !skemaPunyaKunci(node, "required") {
		return
	}
	if tipe, ok := node["type"].(string); ok && tipe != "" {
		return
	}
	if _, ada := node["type"]; ada {
		if _, ok := node["type"].(string); !ok {
			return
		}
	}
	node["type"] = "object"
}

// tegakkanBatasanTipe adalah fase (3) — pola enforceTypeConstraints
// referensi, dengan SATU penyimpangan yang disengaja: referensi
// MENEGAKKAN tipe dengan MENGHAPUS kunci yang bertentangan (node
// non-objek kehilangan properties/required, node non-array
// kehilangan items). Menghapus kunci klien senyap mengubah makna
// skema — ditolak oleh prinsip studi Fase 45 — jadi di sini arahnya
// dibalik: "type" adalah kunci yang dikoreksi mengikuti bukti
// struktural yang hadir, kunci strukturalnya tidak pernah dihapus.
// Bukti yang dihitung hanya yang paling langsung: properties/
// required menyiratkan objek, items/prefixItems menyiratkan array.
// Bila tepat satu arah tersirat dan "type" kosong/bertentangan,
// tipe ditegaskan ke arah itu. Bila KEDUA arah tersirat sekaligus
// node memang bertentangan dua arah — tidak ada tebakan yang sah,
// node dibiarkan apa adanya. Bila tidak ada bukti, atau "type"
// bukan string (bentuk tak sah), node juga dibiarkan.
func tegakkanBatasanTipe(node map[string]any) {
	objek := skemaPunyaKunci(node, "properties") || skemaPunyaKunci(node, "required")
	larik := skemaPunyaKunci(node, "items") || skemaPunyaKunci(node, "prefixItems")
	if objek == larik {
		return
	}
	ingin := "object"
	if larik {
		ingin = "array"
	}
	tipe, ok := node["type"].(string)
	if !ok {
		if _, ada := node["type"]; ada {
			return
		}
		node["type"] = ingin
		return
	}
	if tipe != ingin {
		node["type"] = ingin
	}
}

// lengkapiItemsArray adalah fase (2) — pola ensureArrayItems
// referensi: Gemini menolak skema "array" tanpa "items" ("missing
// field"), jadi items diisi penampung permisif {"type":"string"}
// persis pola referensi — juga bila "items" yang ada hanyalah peta
// kosong {}. Bila "items" ada tetapi tanpa "type", tipenya
// disimpulkan dari isi items itu sendiri (properties → object,
// items → array, selain itu string) persis cabang referensi.
//
// Dua penjaga konservatif di luar pola mentah referensi:
//   - Node yang membawa "prefixItems" TIDAK diberi items: di pipa
//     ini prefixItems adalah bentuk lestari B-609 (tuple yang sudah
//     diterjemahkan), dan menambahkan items string akan membatasi
//     elemen sisa tuple yang tidak pernah dibatasi klien.
//   - "items" bukan peta (mis. skema boolean false, B-609/B-629)
//     diteruskan apa adanya — menggantinya dengan penampung akan
//     menghapus larangan/makna boolean itu.
func lengkapiItemsArray(node map[string]any) {
	if tipe, _ := node["type"].(string); tipe != "array" {
		return
	}
	if skemaPunyaKunci(node, "prefixItems") {
		return
	}
	items, ada := node["items"]
	if !ada || items == nil {
		node["items"] = map[string]any{"type": "string"}
		return
	}
	peta, ok := items.(map[string]any)
	if !ok {
		return
	}
	if len(peta) == 0 {
		node["items"] = map[string]any{"type": "string"}
		return
	}
	if nilai, adaTipe := peta["type"]; adaTipe {
		if s, okStr := nilai.(string); !okStr || s != "" {
			return
		}
	}
	switch {
	case skemaPunyaKunci(peta, "properties"):
		peta["type"] = "object"
	case skemaPunyaKunci(peta, "items"):
		peta["type"] = "array"
	default:
		peta["type"] = "string"
	}
}

// bersihkanRequiredYatim adalah fase (4) — pola cleanupRequired
// referensi, persis kondisinya: pembersihan hanya berjalan bila
// node punya "properties" berbentuk peta untuk dibandingkan (tanpa
// properties, entri required bisa sah menunjuk properti yang tidak
// dideklarasikan di properties, jadi daftarnya dibiarkan). Entri
// yang namanya tidak ada di properties — termasuk entri bukan
// string, yang tidak mungkin nama properti — dibuang karena
// Gemini menolak required yatim; urutan entri yang selamat
// dipertahankan, dan bila semuanya yatim kunci "required" dihapus
// seluruhnya (daftar kosong sama-sama ditolak). Bila tidak ada
// entri yang dibuang, irisan aslinya tidak ditulis ulang.
func bersihkanRequiredYatim(node map[string]any) {
	daftar, ok := node["required"].([]any)
	if !ok {
		return
	}
	props, ok := node["properties"].(map[string]any)
	if !ok {
		return
	}
	bersih := make([]any, 0, len(daftar))
	berubah := false
	for _, entri := range daftar {
		nama, okNama := entri.(string)
		if !okNama {
			berubah = true
			continue
		}
		if _, ada := props[nama]; !ada {
			berubah = true
			continue
		}
		bersih = append(bersih, entri)
	}
	if !berubah {
		return
	}
	if len(bersih) == 0 {
		delete(node, "required")
		return
	}
	node["required"] = bersih
}

// resolusiRef mendereferensi satu $ref lokal terhadap dokumen akar. Siklus, rantai yang
// terlalu dalam, dan referensi menggantung semuanya diganti skema terbuka {} yang sah —
// tidak satu pun boleh menggagalkan atau menggantungkan permintaan.
//
// B-608: kunci MENTAH saudara digabungkan di atas kunci MENTAH target DAHULU, lalu
// gabungan itu dinormalisasi SEKALI (atomik per kunci masukan). Perilaku lama menormalisasi
// target dan saudara TERPISAH lalu menimpa hasil normalisasi — provenance turunan-vs-eksplisit
// hilang sesudah normalisasi target, sehingga saudara hanya menimpa SATU kunci pasangan
// terjemahan dan kunci pendamping target tertinggal: target {exclusiveMinimum:10} + saudara
// {minimum:15} menjadi {"minimum":15,"exclusiveMinimum":true} (>15, seharusnya ≥15);
// target {type:["string","null"]} + saudara {type:"integer"} menjadi {"type":"integer",
// "nullable":true} (seharusnya {"type":"integer"}). Penggabungan mentah membuat pasangan
// terjemahan (minimum/exclusiveMinimum, type/nullable, const/enum) selalu diputuskan dari
// SATU peta masukan yang sama, konsisten dengan semantik saudara-menang yang terdokumentasi:
// saudara yang membawa pasangan terjemahannya sendiri tetap menimpa kedua kunci (s1/s3/s9).
// Target bukan-peta (mis. skema boolean) berperilaku seperti sebelumnya: hanya saudara yang
// dinormalisasi.
func resolusiRef(node map[string]any, ref string, root map[string]any, rantaiRef map[string]bool, kedalaman int) any {
	if kedalaman >= batasKedalamanRef || rantaiRef[ref] {
		return map[string]any{}
	}
	target, ok := cariPointerLokal(root, ref)
	if !ok {
		return map[string]any{}
	}
	rantaiBaru := make(map[string]bool, len(rantaiRef)+1)
	for r := range rantaiRef {
		rantaiBaru[r] = true
	}
	rantaiBaru[ref] = true

	// Saudara kandung $ref (diizinkan draft 2020-12), tanpa "$ref" itu sendiri.
	saudara := make(map[string]any, len(node))
	for key, val := range node {
		if key != "$ref" {
			saudara[key] = val
		}
	}
	targetPeta, ok := target.(map[string]any)
	if !ok {
		// B-656: target boolean false adalah PENIADA konjungsi —
		// false ∧ saudara = false, tanpa memandang saudara. Jalur
		// lama memperlakukan semua target bukan-peta seperti true
		// (identitas konjungsi: true ∧ saudara = saudara) dan hanya
		// meneruskan saudara, sehingga batas "tidak pernah sah"
		// pada node itu lenyap total dan node melonggar menjadi
		// skema saudara. Kini false dikembalikan apa adanya.
		if b, adalahBool := target.(bool); adalahBool && !b {
			return false
		}
		// Target bukan-peta lain (mis. skema boolean true): tanpa
		// saudara ia diteruskan apa adanya seperti sebelumnya;
		// dengan saudara, hanya saudara yang dinormalisasi
		// (perilaku lama — untuk true itu memang semantiknya).
		if len(saudara) == 0 {
			return normalisasiNode(target, root, rantaiBaru, kedalaman+1)
		}
		return normalisasiNode(saudara, root, rantaiBaru, kedalaman+1)
	}
	// B-629 (keputusan opsi (b) — kembalikan sisa target bila
	// tuple gugur; alasan lengkap di TestB629...): "items"
	// skema-tunggal target dicatat SEBELUM gabung mentah, karena
	// gabungan per kunci menghapus pembedaan bentuk nilainya
	// (tuple vs skema tunggal).
	var sisaTarget any
	adaSisaTarget := false
	if sisa, ada := targetPeta["items"]; ada {
		if _, tuple := sisa.([]any); !tuple {
			sisaTarget, adaSisaTarget = sisa, true
		}
	}
	gabungan := make(map[string]any, len(targetPeta)+len(saudara))
	for key, val := range targetPeta {
		gabungan[key] = val
	}
	for key, val := range saudara {
		gabungan[key] = val
	}
	// Bila tuple dalam gabungan gugur oleh penjaga B-609 — node
	// sudah punya "prefixItems" dan tidak ada "additionalItems"
	// yang menjadi sisa — maka sisa target itu dikembalikan
	// sebagai "items": penjaga hanya menggugurkan tuple
	// posisional, bukan skema sisa, dan tidak satu pun aturan
	// memerintahkan penghapusannya. Di luar kedua syarat gugur
	// itu tidak ada yang dikembalikan: tanpa "prefixItems" tuple
	// diterjemahkan menjadi prefixItems (penggantian saudara
	// berdiri penuh), dan bila "additionalItems" ada, dialah yang
	// menjadi sisa.
	if adaSisaTarget {
		if _, adaPrefix := gabungan["prefixItems"]; adaPrefix {
			if _, adaTambahan := gabungan["additionalItems"]; !adaTambahan {
				if _, tuple := gabungan["items"].([]any); tuple {
					gabungan["items"] = sisaTarget
				}
			}
		}
	}
	return normalisasiNode(gabungan, root, rantaiBaru, kedalaman+1)
}

// cariPointerLokal menelusuri pointer JSON lokal ("#/a/b") pada dokumen akar,
// termasuk pelepasan "~0"/"~1" menurut RFC 6901. Segmen yang menunjuk
// elemen larik didukung (B-585): bila simpul kini []any dan segmennya
// angka desimal tanpa nol-di-depan dalam rentang, elemen itu ditelusuri
// ("-", indeks di luar rentang, dan angka ber-nol-di-depan ditolak).
// Tiap segmen didekode persen (B-586) dengan url.PathUnescape SESUDAH
// pemisahan atas "/" — supaya "%2F" di dalam segmen tidak terbelah
// menjadi pemisah — dan SEBELUM pelepasan "~0"/"~1" (dekode URI adalah
// lapisan luar, pelepasan pointer lapisan dalam, RFC 6901 §6). Segmen
// yang escape persennya tak sah dibiarkan mentah: pencariannya
// berlangsung harfiah, sama seperti sebelum B-586.
func cariPointerLokal(root map[string]any, ref string) (any, bool) {
	var kini any = root
	for _, seg := range strings.Split(strings.TrimPrefix(ref, "#/"), "/") {
		if lepas, err := url.PathUnescape(seg); err == nil {
			seg = lepas
		}
		seg = strings.ReplaceAll(strings.ReplaceAll(seg, "~1", "/"), "~0", "~")
		if larik, ok := kini.([]any); ok {
			indeks, ok := indeksSegmen(seg)
			if !ok || indeks >= len(larik) {
				return nil, false
			}
			kini = larik[indeks]
			continue
		}
		peta, ok := kini.(map[string]any)
		if !ok {
			return nil, false
		}
		kini, ok = peta[seg]
		if !ok {
			return nil, false
		}
	}
	return kini, true
}

// indeksSegmen mengurai segmen pointer menjadi indeks larik menurut
// RFC 6901: hanya angka desimal ("0" atau tanpa nol-di-depan),
// tanpa tanda ("-"/"+") dan tanpa karakter lain. Angka yang
// meluap strconv.Atoi ditolak (di luar rentang mana pun).
func indeksSegmen(seg string) (int, bool) {
	if seg == "" {
		return 0, false
	}
	for i := 0; i < len(seg); i++ {
		if seg[i] < '0' || seg[i] > '9' {
			return 0, false
		}
	}
	if len(seg) > 1 && seg[0] == '0' {
		return 0, false
	}
	indeks, err := strconv.Atoi(seg)
	if err != nil || indeks < 0 {
		return 0, false
	}
	return indeks, true
}

// saringEnumB625 menegakkan SATU kebijakan enum pipa ini (B-625):
// "enum" hanya diterbitkan dengan elemen STRING atau NULL. Bukti wire
// (probe live preview 16 Nov 2026, deklarasi tool, permukaan Code
// Assist): enum integer [1,2] → 400, const 7 (→ enum:[7]) → 400, enum
// boolean [true,false] → 400 — konsisten dengan bukti Vertex
// TYPE_STRING yang dikutip B-605 — sedangkan enum:[null] dan campuran
// ["a",null] DITERIMA (200), jadi null dipertahankan dan asumsi lama
// "semua non-string ditolak" terbukti terlalu luas. Elemen number/
// boolean/objek/larik dibuang dari larik; bila tidak ada elemen
// tersisa, kunci "enum" tidak diterbitkan sama sekali (pelonggaran
// terdokumentasi — alternatifnya 400 untuk SELURUH permintaan).
// Satu-satunya pengecualian: enum yang klien terbitkan KOSONG apa
// adanya (enum:[]) diteruskan utuh — bentuk eksplisit klien yang
// semantiknya dibaca logika B-607 dari peta asli, bukan hasil
// penyaringan pipa ini.
// Kebijakan ini diterapkan di kedua titik emisi (terjemahan const
// B-427 dan enum efektif B-606), BUKAN di irisanConstEnumB606:
// logika B-607 membaca irisan mentahnya dari peta asli. Nilai di
// kunci DATA (default/example, B-504) bukan enum dan tidak disaring.
func saringEnumB625(daftar []any) []any {
	bersih := make([]any, 0, len(daftar))
	for _, nilai := range daftar {
		switch nilai.(type) {
		case string, nil:
			bersih = append(bersih, nilai)
		}
	}
	return bersih
}

// irisanConstEnumB606 menghitung enum EFEKTIF satu node sesudah irisan const∧enum
// (B-606): bila node punya const yang ∈ enum, enum efektif adalah [const] (irisan
// const∧enum ADALAH makna yang diminta klien — koreksi atas redaksi B-427 yang terbalik);
// bila const ∉ enum, enum menang sebagai fallback TERDOKUMENTASI (irisan kosong tak bisa
// diterbitkan sebagai enum:[]); bila tak ada const, enum apa adanya. Mengembalikan false
// bila "enum" node bukan larik (bentuk tak sah — pemanggil meneruskannya sebagai data
// seperti sebelumnya) atau bila node tidak punya "enum" sama sekali (pemanggil memakai
// aturan const saja).
func irisanConstEnumB606(v map[string]any) ([]any, bool) {
	daftar, ok := v["enum"].([]any)
	if !ok {
		return nil, false
	}
	konst, ada := v["const"]
	if !ada {
		return daftar, true
	}
	for _, nilai := range daftar {
		if reflect.DeepEqual(nilai, konst) {
			return []any{konst}, true
		}
	}
	return daftar, true
}

// memuatNull melaporkan apakah daftar nilai memuat null JSON (nil Go sesudah unmarshal).
func memuatNull(daftar []any) bool {
	for _, nilai := range daftar {
		if nilai == nil {
			return true
		}
	}
	return false
}

// tipeDariUnion memilih tipe tunggal dari union "type": tipe non-"null" pertama,
// dan melaporkan apakah union memuat "null".
func tipeDariUnion(gabungan []any) (tipe string, nullable bool) {
	for _, item := range gabungan {
		s, ok := item.(string)
		if !ok {
			continue
		}
		if s == "null" {
			nullable = true
			continue
		}
		if tipe == "" {
			tipe = s
		}
	}
	return tipe, nullable
}

// parseDataURI memisahkan mime type dan muatan base64 dari sebuah data URI.
func parseDataURI(raw string) (mimeType, data string, ok bool) {
	if !strings.HasPrefix(raw, "data:") {
		return "", "", false
	}
	meta, payload, found := strings.Cut(raw[len("data:"):], ",")
	if !found || payload == "" {
		return "", "", false
	}
	if !strings.HasSuffix(meta, ";base64") {
		return "", "", false
	}
	meta = strings.TrimSuffix(meta, ";base64")
	if i := strings.IndexByte(meta, ';'); i >= 0 {
		meta = meta[:i]
	}
	if meta == "" {
		meta = "application/octet-stream"
	}
	return meta, payload, true
}

func textContent(text string) geminiContent {
	return geminiContent{Parts: []geminiPart{{Text: text}}}
}

// toCanonicalUsage menerjemahkan usageMetadata ke bentuk kanonik.
//
// Dua hal yang mudah salah:
//
//   - promptTokenCount Gemini SUDAH memuat cachedContentTokenCount, jadi keduanya tidak
//     boleh dijumlahkan lagi — berbeda dari Anthropic, yang melaporkannya terpisah.
//   - thoughtsTokenCount ditagih sebagai keluaran, sementara candidatesTokenCount tidak
//     memuatnya. Bentuk kanonik mengikuti OpenAI, yang completion_tokens-nya memuat token
//     penalaran dan menyebut reasoning_tokens sebagai bagiannya, jadi keduanya dijumlahkan
//     ke OutputTokens dan thoughts tetap dilaporkan terpisah di ReasoningTokens.
func toCanonicalUsage(u *usageMetadata) providers.Usage {
	if u == nil {
		return providers.Usage{}
	}
	out := providers.Usage{
		InputTokens:       u.PromptTokenCount,
		CachedInputTokens: u.CachedContentTokenCount,
		OutputTokens:      providers.TambahToken(u.CandidatesTokenCount, u.ThoughtsTokenCount), // B-352: jenuh, bukan membungkus
		ReasoningTokens:   u.ThoughtsTokenCount,
		// totalTokenCount dipakai bila ada: itu angka Gemini sendiri dan bisa memuat token
		// yang tidak terwakili field lain (mis. pemakaian tool bawaan).
		TotalTokens: u.TotalTokenCount,
	}
	if out.TotalTokens == 0 {
		out.TotalTokens = providers.TambahToken(out.InputTokens, out.OutputTokens) // B-352
	}
	return out
}

// mapFinishReason menerjemahkan finishReason Gemini ke bentuk kanonik.
//
// SAFETY dan RECITATION menjadi content_filter, dan itu keputusan dengan konsekuensi:
// content_filter sengaja TIDAK di-failover, karena provider lain kemungkinan besar menolak
// muatan yang sama dan mencoba semuanya berarti mengirim muatan itu ke banyak pihak.
func mapFinishReason(reason string) string {
	switch strings.ToUpper(strings.TrimSpace(reason)) {
	case "":
		return ""
	case "MAX_TOKENS":
		return providers.FinishLength
	case "SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "IMAGE_SAFETY":
		return providers.FinishContentFilter
	default:
		// STOP, OTHER, MALFORMED_FUNCTION_CALL, dan alasan baru apa pun: dari sisi klien
		// artinya model berhenti.
		return providers.FinishStop
	}
}

// partKeluaranNonTeks menerjemahkan part multimedia keluaran Gemini
// (inlineData) menjadi ContentPart kanonik (B-211). ok=false berarti part
// ini bukan part multimedia berisi yang bisa diteruskan.
//
// Pemetaannya menjaga isi persis: gambar/audio inline menjadi part
// multimedia dengan data yang sama (gambar sebagai data URI — bentuk yang
// dirender permukaan OpenAI dan Anthropic gateway). Part kode eksekusi
// dan hasil eksekusi TIDAK lewat sini: keduanya teks apa adanya dan
// ditangani sebagai segmen teks oleh pemanggil, karena di permukaan chat
// keduanya memang dibaca sebagai teks dan mengarang pembungkus di
// sekelilingnya akan mengubah isi.
func partKeluaranNonTeks(part *geminiPart) (providers.ContentPart, bool) {
	// B-463: fileData keluaran (hasil generasi/edit yang dikembalikan
	// sebagai URI berkas) kini dibaca juga — sebelumnya field ini ada
	// di struct wire tetapi tidak pernah dibaca di jalur keluaran,
	// jadi respons yang hanya memuat fileData dilaporkan sebagai
	// kegagalan server ("tidak memuat konten") oleh penjaga
	// kekosongan, dan teks+fileData kehilangan fileData-nya senyap.
	// Gambar dipetakan ke slot yang sama seperti inlineData
	// (PartTypeImageURL, URL-nya URI berkas apa adanya — permukaan
	// klien memang merender URL); mime lain mengikuti keputusan yang
	// sama seperti video inlineData di bawah: tidak diteruskan,
	// dinyatakan eksplisit di sini.
	if part.FileData != nil && part.FileData.FileURI != "" {
		if strings.HasPrefix(part.FileData.MimeType, "image/") {
			return providers.ContentPart{
				Type:     providers.PartTypeImageURL,
				ImageURL: &providers.ImageURL{URL: part.FileData.FileURI},
			}, true
		}
		return providers.ContentPart{}, false
	}
	if part.InlineData == nil || part.InlineData.Data == "" {
		return providers.ContentPart{}, false
	}
	mime := part.InlineData.MimeType
	switch {
	case strings.HasPrefix(mime, "image/"):
		return providers.ContentPart{
			Type:     providers.PartTypeImageURL,
			ImageURL: &providers.ImageURL{URL: "data:" + mime + ";base64," + part.InlineData.Data},
		}, true
	case strings.HasPrefix(mime, "audio/"):
		return providers.ContentPart{
			Type:  providers.PartTypeAudio,
			Audio: &providers.Audio{Data: part.InlineData.Data, Format: strings.TrimPrefix(mime, "audio/")},
		}, true
	}
	// inlineData bermime lain (mis. video) tidak diteruskan: kontrak
	// kanonik tidak punya slot generik untuknya — PartTypeDocument
	// dikhususkan bagi PDF Anthropic oleh definisinya, dan meminjamnya
	// akan merusak penyaringan kandidat dokumen di gateway. Batasan ini
	// dinyatakan di sini secara eksplisit, bukan disembunyikan.
	return providers.ContentPart{}, false
}

// toCanonicalResponse menerjemahkan respons Gemini ke bentuk kanonik.
// Header opsional diteruskan ke checkBlocked untuk B-431.
func (p *Provider) toCanonicalResponse(model string, u *generateResponse, header ...http.Header) (*providers.ChatResponse, error) {
	if err := p.checkBlocked(u, header...); err != nil {
		return nil, err
	}
	if len(u.Candidates) == 0 {
		p.catatBentukDitolak(u, "tanpa-kandidat")
		return nil, providers.Newf(providers.ErrKindServer, p.name, "respons Gemini tidak memuat kandidat jawaban")
	}

	resp := &providers.ChatResponse{
		ID:    u.ResponseID,
		Model: firstNonEmpty(u.ModelVersion, model),
		// Gemini tidak mengirim waktu pembuatan, sedangkan klien berdialek OpenAI
		// mengharapkannya; waktu penerimaan adalah perkiraan terdekat yang tersedia.
		Created: time.Now().Unix(),
		Choices: make([]providers.Choice, 0, len(u.Candidates)),
		Usage:   toCanonicalUsage(u.UsageMetadata),
	}
	if resp.ID == "" {
		resp.ID = fmt.Sprintf("gemini-%d", resp.Created)
	}

	// Penomoran panggilan tool berjalan lintas kandidat supaya id yang disintesis tetap
	// unik dalam satu respons.
	seq := 0
	for i := range u.Candidates {
		cand := &u.Candidates[i]
		var text, reasoning strings.Builder
		var calls []providers.ToolCall
		// sigPikiran menampung tanda tangan part thought PERTAMA yang
		// membawanya (B-262): bentuk kanonik hanya punya satu slot
		// ReasoningSignature per pesan, sejajar perlakuan signature pada
		// thinking block Anthropic.
		var sigPikiran string
		// parts menampung urutan keluaran persis seperti dikirim upstream,
		// termasuk segmen teksnya, dan hanya DIPAKAI bila ada part non-teks
		// (B-211): Message.Text() membaca dari Parts bila terisi, jadi
		// mengisinya tanpa segmen teks akan menghilangkan teks dari
		// konsumen yang membaca lewat Parts.
		var parts []providers.ContentPart
		adaNonTeks := false

		for j := range cand.Content.Parts {
			part := &cand.Content.Parts[j]
			switch {
			case part.FunctionCall != nil:
				args := "{}"
				if len(bytes.TrimSpace(part.FunctionCall.Args)) > 0 {
					args = string(part.FunctionCall.Args)
				}
				// ID dari upstream dipertahankan bila ada (B-163): untuk model
				// Claude via Code Assist itulah tool_use.id yang akan diminta
				// kembali oleh riwayat Vertex. Gemini murni tidak mengirim id,
				// jadi di sana sintesis berjalan persis seperti sebelumnya.
				callID := part.FunctionCall.ID
				if callID == "" {
					callID = synthesizeCallID(seq, part.FunctionCall.Name)
				}
				calls = append(calls, providers.ToolCall{
					Index:    len(calls),
					ID:       callID,
					Type:     "function",
					Function: providers.FunctionCall{Name: part.FunctionCall.Name, Arguments: args},
					// Tanda tangan berpikir disalin ke bentuk kanonik (B-162);
					// tanpa ini ia berhenti di adapter dan tidak pernah sampai
					// ke klien untuk dikirim balik pada giliran berikutnya.
					ThoughtSignature: string(part.ThoughtSignature),
				})
				seq++
			case part.Thought:
				reasoning.WriteString(part.Text)
				// Signature part thought sebelumnya dibuang di sini —
				// hanya part functionCall yang menyalinnya (B-162) —
				// padahal untuk model thinking murni ia menempel pada
				// part thought; kehilangannya memutus kelanjutan
				// penalaran lintas giliran (B-262).
				if sigPikiran == "" {
					sigPikiran = string(part.ThoughtSignature)
				}
			case part.Text != "":
				text.WriteString(part.Text)
				parts = append(parts, providers.ContentPart{Type: providers.PartTypeText, Text: part.Text})
			case part.ExecutableCode != nil && part.ExecutableCode.Code != "":
				// Kode yang ditulis model untuk dieksekusi lingkungannya
				// adalah teks jawaban (B-211): ia masuk Content sekaligus
				// urutan Parts, apa adanya tanpa pembungkus karangan.
				text.WriteString(part.ExecutableCode.Code)
				parts = append(parts, providers.ContentPart{Type: providers.PartTypeText, Text: part.ExecutableCode.Code})
			case part.CodeExecutionResult != nil && part.CodeExecutionResult.Output != "":
				// Hasil eksekusi sama: keluaran program adalah teks (B-211).
				text.WriteString(part.CodeExecutionResult.Output)
				parts = append(parts, providers.ContentPart{Type: providers.PartTypeText, Text: part.CodeExecutionResult.Output})
			default:
				if cp, ok := partKeluaranNonTeks(part); ok {
					parts = append(parts, cp)
					adaNonTeks = true
				}
			}
		}

		finish := mapFinishReason(cand.FinishReason)
		// Gemini menjawab STOP walau yang dihasilkannya adalah panggilan tool; klien
		// berdialek OpenAI menunggu tool_calls untuk tahu bahwa putarannya belum selesai.
		if len(calls) > 0 && (finish == providers.FinishStop || finish == "") {
			finish = providers.FinishToolCalls
		}
		msg := providers.Message{
			Role:               providers.RoleAssistant,
			Content:            text.String(),
			ToolCalls:          calls,
			ReasoningContent:   reasoning.String(),
			ReasoningSignature: sigPikiran,
		}
		if adaNonTeks {
			msg.Parts = parts
		}
		resp.Choices = append(resp.Choices, providers.Choice{
			Index:        cand.Index,
			Message:      msg,
			FinishReason: finish,
		})
	}

	// B-298: penjaga kekosongan kanonik, sejajar B-261 di adapter
	// Anthropic. Sebelumnya kandidat STOP tanpa part sama sekali (atau
	// hanya part yang tidak diteruskan, mis. inlineData video) lolos
	// sebagai sukses kosong: gateway mencatat request berhasil tanpa
	// jawaban. Kandidat yang berhenti karena filter konten dikecualikan
	// — kekosongannya sah dan bermakna bagi klien.
	semuaKosong := true
	for _, c := range resp.Choices {
		if c.FinishReason == providers.FinishContentFilter || !pesanKanonikKosong(c.Message) {
			semuaKosong = false
			break
		}
	}
	if semuaKosong {
		p.catatBentukDitolak(u, "semua-kandidat-kosong")
		return nil, providers.Newf(providers.ErrKindServer, p.name, "respons Gemini tidak memuat konten yang bisa diterjemahkan")
	}

	resp.Raw = encodeCompletion(resp)
	return resp, nil
}

// catatBentukDitolak mencatat WARN tersaring berisi BENTUK ringkas
// respons yang ditolak penjaga kekosongan atau pemeriksaan kandidat
// (B-1248). Sebelumnya body respons dibuang begitu penerjemahan
// gagal, jadi kegagalan kelas "kandidat ada tetapi isinya tak bisa
// diterjemahkan" tidak pernah bisa didiagnosis dari log — kasus
// pemicunya uji model Claude varian thinking yang kandidatnya hanya
// memuat part thought/thoughtSignature tanpa teks. Yang dicatat
// hanya struktur: jumlah kandidat, finishReason per kandidat, jenis
// part beserta PANJANG muatannya, dan angka usageMetadata. Isi teks,
// isi signature, prompt, dan kredensial TIDAK pernah dicatat.
func (p *Provider) catatBentukDitolak(u *generateResponse, alasan string) {
	slog.Default().Warn("respons Gemini ditolak penjaga kekosongan; bentuk respons dicatat untuk diagnosis",
		slog.String("provider", p.name),
		slog.String("alasan", alasan),
		slog.String("bentuk", ringkasanBentukRespons(u)))
}

// ringkasanBentukRespons merangkai potret struktural satu respons
// generateContent tanpa satu pun isi muatannya (B-1248).
func ringkasanBentukRespons(u *generateResponse) string {
	var b strings.Builder
	fmt.Fprintf(&b, "kandidat=%d", len(u.Candidates))
	for i := range u.Candidates {
		cand := &u.Candidates[i]
		finish := cand.FinishReason
		if finish == "" {
			finish = "-"
		}
		fmt.Fprintf(&b, " [%d finish=%s parts={", cand.Index, finish)
		for j := range cand.Content.Parts {
			if j > 0 {
				b.WriteString(",")
			}
			b.WriteString(deskripsiPart(&cand.Content.Parts[j]))
		}
		b.WriteString("}]")
	}
	if u.UsageMetadata != nil {
		um := u.UsageMetadata
		fmt.Fprintf(&b, " usage{prompt=%d candidates=%d thoughts=%d total=%d}",
			um.PromptTokenCount, um.CandidatesTokenCount, um.ThoughtsTokenCount, um.TotalTokenCount)
	} else {
		b.WriteString(" usage{-}")
	}
	return b.String()
}

// deskripsiPart menamai jenis satu part Gemini beserta panjang
// muatan teks/datanya — tidak pernah isinya (B-1248).
func deskripsiPart(part *geminiPart) string {
	switch {
	case part.FunctionCall != nil:
		return fmt.Sprintf("functionCall(nama=%s,args=%d)", part.FunctionCall.Name, len(part.FunctionCall.Args))
	case part.Thought:
		return fmt.Sprintf("thought(teks=%d,sig=%d)", len(part.Text), len(string(part.ThoughtSignature)))
	case part.Text != "":
		return fmt.Sprintf("text(teks=%d)", len(part.Text))
	case part.ThoughtSignature != "":
		return fmt.Sprintf("thoughtSignature(sig=%d)", len(string(part.ThoughtSignature)))
	case part.FunctionResponse != nil:
		return fmt.Sprintf("functionResponse(nama=%s)", part.FunctionResponse.Name)
	case part.ExecutableCode != nil:
		return fmt.Sprintf("executableCode(kode=%d)", len(part.ExecutableCode.Code))
	case part.CodeExecutionResult != nil:
		return fmt.Sprintf("codeExecutionResult(keluaran=%d)", len(part.CodeExecutionResult.Output))
	case part.InlineData != nil:
		return fmt.Sprintf("inlineData(mime=%s,data=%d)", part.InlineData.MimeType, len(part.InlineData.Data))
	case part.FileData != nil:
		return fmt.Sprintf("fileData(mime=%s)", part.FileData.MimeType)
	default:
		return "part-kosong"
	}
}

// pesanKanonikKosong melaporkan apakah pesan kanonik tidak memuat apa
// pun yang bisa diteruskan ke klien (B-298) — kriteria yang sama
// dengan penjaga B-261 di adapter Anthropic: tanpa teks, tanpa bagian,
// tanpa tool call, tanpa penalaran, tanpa penolakan, tanpa transkrip
// audio. Signature penalaran sendirian BUKAN konten.
func pesanKanonikKosong(m providers.Message) bool {
	return m.Content == "" && len(m.Parts) == 0 && len(m.ToolCalls) == 0 &&
		m.ReasoningContent == "" && m.Refusal == "" && m.AudioTranscript == ""
}

// checkBlocked menerjemahkan penolakan kebijakan konten dan error yang menumpang di body.
//
// B-431: header respons boleh diteruskan pemanggil non-streaming —
// Retry-After header didahulukan atas RetryInfo body (pola
// errorFromResponse B-266: header adalah keputusan terbaru lapisan
// transport, body cadangannya). Pemanggil streaming tidak punya
// akses header di titik ini dan tetap memakai RetryInfo saja.
func (p *Provider) checkBlocked(u *generateResponse, header ...http.Header) error {
	if u.PromptFeedback != nil && u.PromptFeedback.BlockReason != "" {
		// blockReason berarti PERMINTAAN yang diblokir kebijakan konten, bukan kegagalan
		// generik. Klasifikasinya penting: content_filter tidak di-failover, sehingga
		// muatan yang sama tidak dikirim berkeliling ke provider lain yang akan menolaknya
		// dengan alasan serupa. Nilai yang disisipkan adalah token enum dari
		// kosakata tertutup Google; ia tetap teks pihak ketiga, jadi disanitasi
		// + disamarkan kredensialnya lewat safeCode (B-1546).
		return providers.Newf(providers.ErrKindContentFilter, p.name,
			"Gemini memblokir permintaan karena kebijakan konten (%s)", p.safeCode(u.PromptFeedback.BlockReason))
	}
	if u.Error != nil {
		// B-1546: pesan upstream (u.Error.Message) TIDAK lagi disimpan —
		// kontrak providers/errors.go hanya mengizinkan klasifikasi + kode
		// mesin tersanitasi yang menetap di log/database/respons. Pola jalur
		// body-200 adapter OpenAI: awalan menyebut galat tiba di dalam body,
		// kode statusnya dari body itu sendiri.
		code := p.safeCode(u.Error.Status)
		// B-266: petunjuk jeda dari RetryInfo di details body.
		jeda := providers.RetryAfterFromDetails(u.Error.Details)
		if len(header) > 0 && header[0] != nil {
			if dariHeader := providers.ParseRetryAfter(header[0]); dariHeader > 0 {
				jeda = dariHeader
			}
		}
		return &providers.Error{
			Kind:       providers.Classify(u.Error.Code, code),
			Provider:   p.name,
			StatusCode: u.Error.Code,
			Message: providers.WithCode(
				fmt.Sprintf("upstream melaporkan galat pada respons berstatus %d", u.Error.Code), code),
			UpstreamCode: code,
			RetryAfter:   jeda,
		}
	}
	return nil
}

// embeddingsResponse menyusun respons embeddings kanonik.
func (p *Provider) embeddingsResponse(model string, values []embeddingValues) *providers.EmbeddingsResponse {
	out := &providers.EmbeddingsResponse{
		Model: model,
		Data:  make([]providers.Embedding, 0, len(values)),
	}
	for i, v := range values {
		out.Data = append(out.Data, providers.Embedding{Index: i, Vector: v.Values})
	}
	// Gemini tidak melaporkan token pada endpoint embeddings, jadi Usage tetap nol.
	out.Raw = encodeEmbeddings(out)
	return out
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if v != "" {
			return v
		}
	}
	return ""
}
