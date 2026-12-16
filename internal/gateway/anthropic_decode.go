package gateway

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// teksSystemAnthropic mengekstrak teks dari field system (string atau daftar
// block teks) pada body Anthropic.
//
// B-337: kesalahan unmarshal kini DIKEMBALIKAN, bukan ditelan. Versi
// lama mengembalikan "" untuk bentuk apa pun yang tak terurai —
// system berbentuk block dengan text bukan-string ter-decode
// "sukses" dengan system prompt hilang senyap, sementara kesalahan
// decode di tempat lain pada permukaan yang sama adalah 400.
// Bentuk kosong yang sah (tidak ada field, null, larik kosong)
// tetap "" tanpa error.
func teksSystemAnthropic(raw json.RawMessage) (string, error) {
	if len(raw) == 0 {
		return "", nil
	}
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		return s, nil
	}
	var blocks []anthropicBlock
	if err := json.Unmarshal(raw, &blocks); err != nil {
		return "", fmt.Errorf("field 'system' tidak sah: %w", pesanDecodeAnthropic(err))
	}
	var parts []string
	for _, b := range blocks {
		// B-359: block non-teks yang well-typed (mis. image) DITOLAK,
		// bukan dibuang senyap. Kontrak Anthropic hanya mengizinkan
		// block teks pada system; versi lama hanya mengumpulkan
		// type=="text" dan membiarkan jenis lain lenyap — klien
		// menerima jawaban atas permintaan yang berbeda dari yang
		// ia kirim. Ini pasangan arah well-typed dari B-337 (yang
		// menutup bentuk salah-tipe JSON-nya).
		if b.Type != "text" {
			return "", fmt.Errorf("field 'system' hanya boleh berisi block teks; ditemukan block bertipe %q", b.Type)
		}
		if b.Text != "" {
			parts = append(parts, b.Text)
		}
	}
	return strings.Join(parts, "\n\n"), nil
}

// DecodeAnthropicMessagesRequest menerjemahkan permintaan Anthropic Messages API ke bentuk kanonik providers.ChatRequest.
func DecodeAnthropicMessagesRequest(body []byte) (*providers.ChatRequest, error) {
	return decodeAnthropicMessagesRequest(body, true)
}

// pesanDecodeAnthropic menerjemahkan kegagalan json.Unmarshal menjadi
// pesan yang aman dikirim ke klien (turunan B-253): pesan stdlib
// menyebut nama struct Go internal — "cannot unmarshal string into Go
// struct field anthropicRequest.max_tokens" — dan tidak boleh
// diteruskan. Kesalahan tipe menyebut field JSON-nya; kesalahan
// sintaks cukup dinyatakan tidak sah, sejajar sanitasi codec OpenAI.
func pesanDecodeAnthropic(err error) error {
	var ute *json.UnmarshalTypeError
	if errors.As(err, &ute) && ute.Field != "" {
		return fmt.Errorf("field '%s' memiliki tipe yang tidak sesuai", ute.Field)
	}
	return errors.New("body JSON Anthropic tidak sah")
}

// decodeAnthropicMessagesRequest adalah pengurai bersama permukaan messages.
//
// wajibMaxTokens membedakan dua pemanggil: /v1/messages mewajibkan max_tokens
// (spec Anthropic dan OpenAPI repo sama-sama menyatakannya required, jadi
// ketiadaannya ditolak, bukan diganti diam-diam dengan 4096 — audit3 V-GW-30),
// sedangkan /v1/messages/count_tokens tidak pernah memintanya.
func decodeAnthropicMessagesRequest(body []byte, wajibMaxTokens bool) (*providers.ChatRequest, error) {
	var aReq anthropicRequest
	if err := json.Unmarshal(body, &aReq); err != nil {
		return nil, pesanDecodeAnthropic(err)
	}
	if strings.TrimSpace(aReq.Model) == "" {
		return nil, errors.New("field 'model' wajib diisi")
	}
	if wajibMaxTokens {
		if aReq.MaxTokens == nil {
			return nil, errors.New("field 'max_tokens' wajib diisi pada permukaan Anthropic")
		}
		if *aReq.MaxTokens <= 0 {
			return nil, errors.New("field 'max_tokens' harus lebih besar dari 0")
		}
	}

	// Validasi rentang sampling (B-249), pasangan B-171 di codec
	// OpenAI dan Responses: nilai mustahil ditolak lokal di sini,
	// bukan diteruskan untuk ditolak upstream sebagai kegagalan
	// provider. Rentangnya mengikuti kontrak dialek Anthropic
	// sendiri — temperature 0..1, bukan 0..2 milik OpenAI — karena
	// permukaan inilah yang menjanjikan kontrak itu ke kliennya.
	if aReq.Temperature != nil && (*aReq.Temperature < 0 || *aReq.Temperature > 1) {
		return nil, errors.New("field 'temperature' harus antara 0 dan 1")
	}
	if aReq.TopP != nil && (*aReq.TopP < 0 || *aReq.TopP > 1) {
		return nil, errors.New("field 'top_p' harus antara 0 dan 1")
	}
	if aReq.TopK != nil && *aReq.TopK <= 0 {
		return nil, errors.New("field 'top_k' harus lebih besar dari 0")
	}

	out := &providers.ChatRequest{
		Model:       aReq.Model,
		Stream:      aReq.Stream,
		Temperature: aReq.Temperature,
		TopP:        aReq.TopP,
		TopK:        aReq.TopK,
		Stop:        aReq.StopSequences,
	}
	if aReq.MaxTokens != nil && *aReq.MaxTokens > 0 {
		out.MaxTokens = aReq.MaxTokens
	}

	// Seluruh parameter sah klien wajib terbawa ke bentuk kanonik. Versi lama
	// pengurai ini tidak punya field untuk keempatnya, jadi tool_choice,
	// top_k, metadata.user_id, dan thinking terbuang pada saat decode — sebelum
	// adapter mana pun bisa melihatnya (audit3 V-GW-17).
	if aReq.Metadata != nil && aReq.Metadata.UserID != "" {
		out.User = aReq.Metadata.UserID
	}
	if aReq.Thinking != nil && aReq.Thinking.Type != "" {
		// B-338: budget_tokens negatif adalah satu-satunya nilai tak
		// sah untuk field ini, dan dulu satu-satunya validasi numerik
		// yang hilang (temperature/top_p/top_k semuanya divalidasi).
		// Nol TIDAK ditolak: field ini int polos, jadi 0 tak
		// terbedakan dari "tidak disetel" — menolaknya menghukum
		// klien yang mengirim type "enabled" tanpa budget.
		if aReq.Thinking.BudgetTokens < 0 {
			return nil, fmt.Errorf("field 'thinking.budget_tokens' tidak boleh negatif: %d", aReq.Thinking.BudgetTokens)
		}
		switch aReq.Thinking.Type {
		case "enabled", "disabled", "adaptive":
			// "adaptive" DITERIMA di sini (B-096): decode belum tahu upstream
			// mana yang akan melayani — kandidat baru dipilih routing
			// sesudahnya — jadi menolaknya di sini menghukum semua rute
			// untuk keterbatasan sebagian upstream. Nilai kanoniknya
			// dibawa apa adanya; keputusan meneruskan atau membuangnya
			// diambil di titik yang tahu targetnya: untukKandidat (per
			// kandidat) dan adapter masing-masing upstream.
			out.Thinking = &providers.ThinkingParam{
				Type:         aReq.Thinking.Type,
				BudgetTokens: aReq.Thinking.BudgetTokens,
				Extra:        aReq.Thinking.Extra,
			}
		default:
			return nil, fmt.Errorf("thinking.type %q tidak dikenal; gunakan \"enabled\", \"disabled\", atau \"adaptive\"", aReq.Thinking.Type)
		}
	}
	if len(aReq.ToolChoice) > 0 {
		pilihan, parallel, err := terjemahkanToolChoiceAnthropic(aReq.ToolChoice)
		if err != nil {
			return nil, err
		}
		out.ToolChoice = pilihan
		if parallel != nil {
			out.ParallelToolCalls = parallel
		}
	}

	// System prompt: field tingkat atas DAN pesan berperan system di tengah
	// daftar messages. Permukaan Anthropic tidak mengenal peran system di
	// dalam messages — tempatnya hanya field system — jadi pesan seperti itu
	// diangkat ke system prompt di sini, pada saat decode, untuk SEMUA rute.
	// Sebelumnya pengangkatan hanya terjadi di adapter Anthropic, sehingga
	// permintaan yang sama berarti dua hal berbeda tergantung upstream yang
	// melayaninya (audit3 V-GW-33).
	var sistem []string
	teksSistem, err := teksSystemAnthropic(aReq.System)
	if err != nil {
		return nil, err
	}
	if teksSistem != "" {
		sistem = append(sistem, teksSistem)
	}

	for _, m := range aReq.Messages {
		if m.Role == "system" {
			msgs, err := decodePesanAnthropic(m)
			if err != nil {
				return nil, err
			}
			for _, sm := range msgs {
				// B-359: part non-teks pada pesan berperan system
				// ditolak, bukan lenyap di sm.Text() yang hanya
				// menyambung part teks — pasangan jalur field
				// system di teksSystemAnthropic.
				for _, part := range sm.Parts {
					if part.Type != providers.PartTypeText {
						return nil, fmt.Errorf("pesan system hanya boleh berisi teks; ditemukan bagian bertipe %q", part.Type)
					}
				}
				if t := sm.Text(); t != "" {
					sistem = append(sistem, t)
				}
			}
			continue
		}
		// B-334: peran selain user/assistant (system sudah ditangani
		// di atas) ditolak di pintu dengan menyebut perannya. Dulu
		// peran asing — dan peran "" — diteruskan apa adanya ke
		// bentuk kanonik, tidak seperti decoder Messages OpenAI
		// yang menolaknya; upstream lalu menerima pesan berperan
		// karangan atau tanpa peran.
		if m.Role != "user" && m.Role != "assistant" {
			return nil, fmt.Errorf("role pesan %q tidak dikenal; gunakan \"user\" atau \"assistant\"", m.Role)
		}
		msgs, err := decodePesanAnthropic(m)
		if err != nil {
			return nil, err
		}
		out.Messages = append(out.Messages, msgs...)
	}

	// B-331: sesudah penguraian, nol pesan percakapan berarti
	// permintaan ini tidak sah — messages hilang/kosong, atau setiap
	// pesan menguap saat decode (content "" / [] menghasilkan
	// (nil, nil) dari decodePesanAnthropic). Meloloskannya
	// meneruskan permintaan nol-percakapan ke upstream dan
	// mencatat penolakannya sebagai kegagalan provider. System
	// prompt saja tidak menyelamatkan permintaan: yang dihitung
	// hanya pesan percakapan (pesan system dalam daftar sudah
	// dialihkan ke `sistem` di atas). Pemeriksaan ini hidup di
	// pengurai bersama, jadi count_tokens — yang memakai pengurai
	// yang sama — tunduk pada kontrak yang sama.
	if len(out.Messages) == 0 {
		return nil, errors.New("messages tidak boleh kosong: sertakan minimal satu pesan user atau assistant")
	}

	if len(sistem) > 0 {
		out.Messages = append([]providers.Message{{
			Role:    providers.RoleSystem,
			Content: strings.Join(sistem, "\n\n"),
		}}, out.Messages...)
	}

	// Parsing tools
	for i, t := range aReq.Tools {
		// Deklarasi tool tanpa nama tidak bisa dipasangkan ke panggilan
		// mana pun; codec Chat dan Responses menolak padanannya di
		// pintu, dan B-1310 sudah menolak jalur riwayatnya di permukaan
		// ini — jalur deklarasi ditutup di sini (B-1391).
		if t.Name == "" {
			return nil, fmt.Errorf("deklarasi tool tanpa nama tidak bisa diterjemahkan")
		}
		// input_schema adalah skema JSON dan hanya bermakna sebagai
		// objek — penjaga B-1311 yang sama seperti codec Chat,
		// diterapkan di pintu ini (B-1392).
		if skemaToolBukanObjek(t.InputSchema) {
			return nil, fmt.Errorf("field 'tools[%d].input_schema' harus berupa objek JSON", i)
		}
		out.Tools = append(out.Tools, providers.Tool{
			Type: "function",
			Function: providers.FunctionDef{
				Name:        t.Name,
				Description: t.Description,
				Parameters:  t.InputSchema,
			},
		})
	}

	return out, nil
}

// terjemahkanToolChoiceAnthropic mengubah tool_choice dialek Anthropic ke
// bentuk kanonik bergaya OpenAI yang disimpan ChatRequest.ToolChoice.
//
// Peta maknanya: auto→"auto", any→"required" (OpenAI menyebut pemaksaan
// memanggil salah satu tool dengan nama itu), none→"none", dan tool dengan
// nama→objek function bernama sama. disable_parallel_tool_use adalah
// kebalikan persis parallel_tool_calls kanonik.
func terjemahkanToolChoiceAnthropic(raw json.RawMessage) (json.RawMessage, *bool, error) {
	var tc struct {
		Type                   string `json:"type"`
		Name                   string `json:"name"`
		DisableParallelToolUse bool   `json:"disable_parallel_tool_use"`
	}
	if err := json.Unmarshal(raw, &tc); err != nil {
		// B-292: sama seperti decodePesanAnthropic — jangan teruskan
		// jeroan stdlib/struct ke klien; sebut field JSON-nya.
		return nil, nil, fmt.Errorf("tool_choice Anthropic tidak sah: %w", pesanDecodeAnthropic(err))
	}
	var parallel *bool
	if tc.DisableParallelToolUse {
		f := false
		parallel = &f
	}
	switch tc.Type {
	case "auto":
		return json.RawMessage(`"auto"`), parallel, nil
	case "none":
		return json.RawMessage(`"none"`), parallel, nil
	case "any":
		return json.RawMessage(`"required"`), parallel, nil
	case "tool":
		if tc.Name == "" {
			return nil, nil, errors.New("tool_choice bertipe \"tool\" wajib menyebut nama tool pada field 'name'")
		}
		b, err := json.Marshal(map[string]any{
			"type":     "function",
			"function": map[string]any{"name": tc.Name},
		})
		if err != nil {
			return nil, nil, err
		}
		return b, parallel, nil
	default:
		return nil, nil, fmt.Errorf("tool_choice.type %q tidak dikenal; gunakan \"auto\", \"any\", \"tool\", atau \"none\"", tc.Type)
	}
}
