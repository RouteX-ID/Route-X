package gateway

// Permukaan OpenAI Responses API (POST /v1/responses) — B-105.
//
// Sebelum berkas ini, rute /v1/responses adalah alias ChatCompletions: ia
// menuntut field `messages` dan membalas bentuk `chat.completion`. Itu
// kebohongan kontrak — klien Responses API (SDK resmi OpenAI dengan
// client.responses.create, Codex dalam mode Responses, dan sejenisnya)
// mengirim `input`/`instructions` dan mengharap objek `response`.
//
// Subset yang JUJUR dan teruji di sini:
//
//   - input berupa string, atau daftar item: message (content string atau
//     part input_text/output_text/input_image), function_call,
//     function_call_output, custom_tool_call, custom_tool_call_output;
//     item reasoning diterima dan dilewati (opaque — isinya jejak internal
//     model yang memang tidak diteruskan ke panggilan berikut oleh klien
//     mana pun selain OpenAI sendiri).
//   - instructions menjadi pesan system terdepan; tools bentuk datar
//     Responses diterjemahkan ke bentuk kanonik (termasuk strict); tool
//     bertipe namespace (wadah function anak, mis. multi_agent_v1 milik
//     Codex) diratakan menjadi function kanonik "namespace__anak" dan
//     diterbitkan kembali sebagai nama anak + field namespace (B-1266);
//     tool hosted web_search tidak bisa dilayani gateway dan diabaikan
//     dengan catatan terlog, bukan menolak seluruh request (B-1266);
//     tool bertipe custom (freeform, mis. `exec` milik Codex) diterjemahkan
//     menjadi function kanonik bernama sama dengan satu parameter teks
//     `input`, dan ditandai lewat ChatRequest.CustomTools supaya
//     penerbitan keluarannya kembali memakai semantik custom; tool_choice
//     string/objek fungsi/objek custom; max_output_tokens;
//     reasoning.effort; text.format (text/json_object/json_schema).
//   - Respons adalah objek `response` yang benar: id berawalan resp_,
//     object "response", created_at, status, output[] berisi item
//     message/output_text, function_call, dan reasoning (ringkasan kosong:
//     jejak penalaran mentah tidak disamarkan sebagai ringkasan), serta
//     usage {input_tokens, output_tokens, total_tokens}.
//   - stream:true DIDUKUNG sejak B-153 lewat responsesMengalir di berkas
//     ini juga: peristiwa SSE Responses disintesis dari aliran chat
//     kanonik (pola permukaan Anthropic), BUKAN diteruskan dari upstream.
//     Subset streaming yang dinyatakan: item reasoning TIDAK diterbitkan
//     sama sekali pada mode streaming (jejak penalaran mentah tidak
//     disamarkan sebagai ringkasan — lihat catatan di responsesMengalir),
//     dan field khusus upstream tanpa padanan kanonik (logprobs,
//     annotations) tidak diteruskan.
//
// Di luar subset — DITOLAK EKSPLISIT, tidak diterjemahkan diam-diam:
// previous_response_id & item_reference (gateway tidak menyimpan respons),
// part input_file (file_id tidak bisa diunduh gateway), tool_choice
// allowed_tools, dan tipe item tak dikenal.
//
// Eksekusi menumpang perancah yang sama seperti permukaan lain: persiapan
// bersama (resolusi model, kewenangan key, anggaran, kandidat, rute),
// Execute + cascade tier lama, lantai pemakaian, pencatatan token, penyaring
// jawaban, dan response cache dengan cakupan permukaan "responses" sendiri.

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/responsecache"
)

const permukaanResponses = "responses"

// kekeliruanResponses membawa kode + pesan untuk penolakan decode permukaan
// ini, supaya handler menulisnya apa adanya (mengikuti pola penolakan
// eksplisit permukaan Anthropic).
type kekeliruanResponses struct {
	kode  string
	pesan string
}

func (e *kekeliruanResponses) Error() string { return e.pesan }

func tolakResponses(pesan string) *kekeliruanResponses {
	return &kekeliruanResponses{kode: httpx.CodeInvalidRequest, pesan: pesan}
}

// Responses melayani POST /v1/responses.
func (h *Handlers) Responses(w http.ResponseWriter, r *http.Request) {
	h.pasangMemoBatas(r)
	j, w := h.mulaiJejak(w, r)
	var prTahan *persiapan // W-4, lihat ChatCompletions
	defer func() { prTahan.lepasTahan() }()
	defer j.selesai(r.Context())

	// Penjaga kuota konkurensi yang sama seperti permukaan chat: slot dipegang
	// sampai handler selesai supaya burst klien ini tidak menenggelamkan
	// burst yang sudah berjalan (audit3 V-GW-16).
	jaga := h.jagaKuotaPraUpstream(r)
	defer jaga.tutup()

	body, ok := h.bacaBody(w, r)
	if !ok {
		return
	}
	req, err := uraiPermintaanResponses(body)
	if err != nil {
		// Penolakan validasi tetap mencatat stream yang diminta (B-1268) —
		// jalur inilah bukti kampanye H26 berasal.
		j.pasangStream(streamDimintaDariBody(body))
		if ke, ok := err.(*kekeliruanResponses); ok {
			httpx.BadRequest(w, r, ke.kode, ke.pesan)
			return
		}
		httpx.BadRequest(w, r, httpx.CodeInvalidRequest, err.Error())
		return
	}
	// Tool yang diabaikan penerjemah (B-1266: web_search hosted) dicatat
	// terang di log operator — klien tidak diberi tahu lewat respons
	// karena permintaannya tetap dilayani, tetapi pengabaiannya tidak
	// boleh senyap.
	for _, tipe := range req.IgnoredTools {
		h.logger.WarnContext(r.Context(), "tool Responses diabaikan: tipe hosted yang tidak bisa dilayani gateway",
			"tipe_tool", tipe, "model", req.Model)
	}

	pr, ok := h.siapkanChatParsed(w, r, req, body, j)
	if !ok {
		return
	}
	prTahan = pr // W-4
	// Persiapan berhasil: eksekusi upstream pasti dicoba, jadi kuota yang
	// terbakar memang sah. Tanpa baris ini penjaga mengembalikannya lewat
	// tutup() dan penghitung RPM/RPD permukaan ini tidak pernah
	// terakumulasi (B-166) — permukaan lain memanggil lolos() di titik
	// yang sama persis sesudah persiapannya berhasil.
	jaga.lolos()
	if req.Stream {
		h.responsesMengalir(w, r, pr, j)
		return
	}
	h.responsesSekali(w, r, pr, j)
}

// bentukPermintaanResponses adalah kerangka JSON permukaan Responses.
// Field kontrol penyimpanan milik OpenAI dibaca hanya untuk diperlakukan
// secara JUJUR (Putaran #45): store:true dan background:true DITOLAK
// eksplisit (gateway tidak menyimpan respons dan tidak menjalankan
// respons latar — mengabaikannya senyap akan berpura-pura mendukung),
// dan metadata dibaca untuk digemakan pada objek respons seperti yang
// dijanjikan spesifikasi. Field yang benar-benar tidak dibaca (include,
// service_tier, truncation) adalah petunjuk penyajian milik OpenAI
// yang tidak mengubah panggilan model maupun isi objek respons subset
// ini.
type bentukPermintaanResponses struct {
	Model             string            `json:"model"`
	Input             json.RawMessage   `json:"input"`
	Instructions      string            `json:"instructions"`
	Tools             []alatResponses   `json:"tools"`
	ToolChoice        json.RawMessage   `json:"tool_choice"`
	ParallelToolCalls *bool             `json:"parallel_tool_calls"`
	Temperature       *float64          `json:"temperature"`
	TopP              *float64          `json:"top_p"`
	MaxOutputTokens   *int              `json:"max_output_tokens"`
	Stream            bool              `json:"stream"`
	Store             *bool             `json:"store"`
	Background        *bool             `json:"background"`
	Metadata          map[string]string `json:"metadata"`
	PreviousResponse  string            `json:"previous_response_id"`
	Reasoning         *struct {
		Effort string `json:"effort"`
	} `json:"reasoning"`
	Text *struct {
		Format json.RawMessage `json:"format"`
	} `json:"text"`
}

// alatResponses adalah tool bentuk datar permukaan Responses:
// {type:"function", name, description, parameters, strict} — berbeda dari
// bentuk bersarang chat-completions ({type, function:{...}}). Tipe
// "custom" (freeform) memakai field yang sama minus parameters, plus
// format opsional {type:"text"|"grammar"}. Tipe "namespace" (B-1266)
// adalah wadah: field Tools-nya memuat alatResponses anak (function/
// custom) yang diratakan menjadi function kanonik bernama
// "namespace__anak".
type alatResponses struct {
	Type        string          `json:"type"`
	Name        string          `json:"name"`
	Description string          `json:"description"`
	Parameters  json.RawMessage `json:"parameters"`
	Strict      *bool           `json:"strict"`
	Format      json.RawMessage `json:"format"`
	Tools       []alatResponses `json:"tools"`
}

// pesanDecodeResponses membersihkan kesalahan unmarshal body Responses
// sebelum sampai ke klien (B-253): kesalahan encoding/json menyebut nama
// struct Go ("Go struct field bentukPermintaanResponses...") dan detail
// stdlib lain yang merupakan jeroan implementasi. Yang boleh tahu klien
// hanyalah nama field dalam ejaan JSON-nya dan fakta tipenya tak cocok —
// pola yang sama seperti pesanDecodeAnthropic di permukaan Messages.
func pesanDecodeResponses(err error) error {
	var ute *json.UnmarshalTypeError
	if errors.As(err, &ute) && ute.Field != "" {
		return tolakResponses("field '" + ute.Field + "' memiliki tipe yang tidak sesuai")
	}
	return tolakResponses("body bukan JSON yang sah")
}

// uraiPermintaanResponses menerjemahkan body Responses API menjadi
// ChatRequest kanonik. Penolakan eksplisit untuk semua yang di luar subset.
func uraiPermintaanResponses(body []byte) (*providers.ChatRequest, error) {
	var b bentukPermintaanResponses
	if err := json.Unmarshal(body, &b); err != nil {
		return nil, pesanDecodeResponses(err)
	}
	if b.PreviousResponse != "" {
		return nil, tolakResponses("previous_response_id tidak didukung: gateway tidak menyimpan respons; kirim riwayat lengkap lewat input")
	}
	// Putaran #45: store:true dan background:true sebelumnya diterima
	// lalu diabaikan senyap — klien yang meminta penyimpanan menerima
	// 200 tanpa pernah bisa mengambil responsnya kembali, dan klien
	// yang meminta jawaban latar menerima jawaban sinkron. Keduanya
	// kini ditolak eksplisit dengan alasan yang sama seperti
	// previous_response_id; nilai false/absen tetap dilayani.
	if b.Store != nil && *b.Store {
		return nil, tolakResponses("store: true tidak didukung: gateway tidak menyimpan respons; kirim store: false atau hilangkan field ini")
	}
	if b.Background != nil && *b.Background {
		return nil, tolakResponses("background: true tidak didukung: gateway hanya menjawab sinkron; hilangkan field ini untuk jawaban langsung")
	}
	// Metadata digemakan pada objek respons, jadi ia divalidasi
	// mengikuti batas resmi permukaan ini (16 pasang, kunci ≤64
	// karakter, nilai ≤512 karakter) alih-alih diteruskan membabi
	// buta ke objek yang dibaca klien.
	if len(b.Metadata) > 16 {
		return nil, tolakResponses("field metadata melebihi batas 16 pasang kunci-nilai")
	}
	for k, v := range b.Metadata {
		if len(k) > 64 || len(v) > 512 {
			return nil, tolakResponses("field metadata melanggar batas panjang kunci (64) atau nilai (512)")
		}
	}
	if b.Model == "" {
		return nil, tolakResponses("field model wajib diisi")
	}
	if len(b.Input) == 0 {
		return nil, tolakResponses("field input wajib diisi (string atau daftar item)")
	}

	// Validasi rentang (B-171), pasangan blok yang sama di
	// DecodeChatRequest: nilai di luar rentang kontrak ditolak lokal,
	// bukan diteruskan untuk ditolak upstream sebagai kegagalan
	// provider.
	if b.MaxOutputTokens != nil && *b.MaxOutputTokens <= 0 {
		return nil, tolakResponses("field max_output_tokens harus lebih besar dari 0")
	}
	if b.Temperature != nil && (*b.Temperature < 0 || *b.Temperature > 2) {
		return nil, tolakResponses("field temperature harus antara 0 dan 2")
	}
	if b.TopP != nil && (*b.TopP < 0 || *b.TopP > 1) {
		return nil, tolakResponses("field top_p harus antara 0 dan 1")
	}

	req := &providers.ChatRequest{
		Model:             b.Model,
		Temperature:       b.Temperature,
		TopP:              b.TopP,
		MaxTokens:         b.MaxOutputTokens,
		ParallelToolCalls: b.ParallelToolCalls,
		Metadata:          b.Metadata,
		// Streaming kini diterjemahkan penuh: persiapan bersama membaca
		// flag ini untuk menyaring kandidat SupportsStreaming dan
		// menandai jejak, dan handler bercabang ke responsesMengalir.
		Stream: b.Stream,
	}
	if b.Reasoning != nil {
		req.ReasoningEffort = b.Reasoning.Effort
	}
	if b.Instructions != "" {
		req.Messages = append(req.Messages, providers.Message{
			Role: providers.RoleSystem, Content: b.Instructions,
		})
	}

	pesan, err := uraiInputResponses(b.Input)
	if err != nil {
		return nil, err
	}
	req.Messages = append(req.Messages, pesan...)
	// Gerbang B-331: yang dituntut adalah ≥1 pesan PERCAKAPAN.
	// Instructions menjadi pesan system dan tidak menghitung —
	// instructions + input kosong/reasoning-only dulu lolos membawa
	// nol pesan percakapan ke upstream (B-1393).
	if len(pesan) == 0 {
		return nil, tolakResponses("input tidak menghasilkan pesan apa pun")
	}

	// semuaNama menampung nama kanonik yang sudah dideklarasikan, untuk
	// penjaga tabrakan nama hasil rataan namespace (B-1266).
	semuaNama := map[string]bool{}
	for _, t := range b.Tools {
		switch t.Type {
		case "web_search", "web_search_preview":
			// Tool hosted sisi-server OpenAI (B-1266): ia dieksekusi
			// OpenAI sendiri di API aslinya dan tidak punya padanan
			// yang bisa dilayani gateway di jalur ini. Ia DIABAIKAN
			// dengan catatan (req.IgnoredTools, dilog handler), bukan
			// menolak seluruh request: bukti Tahap 4 menunjukkan tugas
			// dasar Codex berjalan tanpa tool ini, dan tool lain di
			// payload yang sama sah — menghukum mereka karena satu
			// tool hosted adalah penolakan yang tidak proporsional.
			req.IgnoredTools = append(req.IgnoredTools, t.Type)
			continue
		case "namespace":
			if err := ratakanToolNamespace(req, t, semuaNama); err != nil {
				return nil, err
			}
			continue
		}
		if t.Name == "" {
			return nil, tolakResponses("tool wajib bernama")
		}
		if t.Type != "" && t.Type != "function" && t.Type != "custom" {
			return nil, tolakResponses("tipe tool " + t.Type + " tidak didukung; hanya function atau custom")
		}
		if _, tabrak := req.ToolNamespaces[t.Name]; tabrak {
			return nil, tolakResponses("nama tool " + t.Name + " bertabrakan dengan nama hasil rataan namespace")
		}
		if err := tambahToolFungsiResponses(req, t, t.Name); err != nil {
			return nil, err
		}
		semuaNama[t.Name] = true
	}
	if len(b.ToolChoice) > 0 {
		tc, err := uraiToolChoiceResponses(b.ToolChoice, req.ToolNamespaces)
		if err != nil {
			return nil, err
		}
		req.ToolChoice = tc
	}
	if b.Text != nil && len(b.Text.Format) > 0 {
		rf, err := uraiFormatTeksResponses(b.Text.Format)
		if err != nil {
			return nil, err
		}
		req.ResponseFormat = rf
	}
	return req, nil
}

// namaRataanNamespace menyusun nama kanonik satu function anak
// namespace: "namespace__anak" (B-1266). Pemisah "__" dipilih karena
// sah di semua dialek tool (Google, Anthropic, OpenAI) dan kecil
// kemungkinannya bertabrakan dengan nama function datar bawaan klien;
// tabrakan yang tetap terjadi ditolak eksplisit saat deklarasi.
func namaRataanNamespace(namespace, nama string) string {
	return namespace + "__" + nama
}

// tambahToolFungsiResponses menerjemahkan satu tool function/custom
// bentuk datar Responses menjadi tool kanonik bernama namaKanonik dan
// menambahkannya ke req. Untuk tool teratas namaKanonik adalah nama
// deklarasinya sendiri; untuk anak namespace ia nama hasil rataannya
// (B-1266) — terjemahannya identik, termasuk penanda CustomTools yang
// dikunci pada nama kanonik.
func tambahToolFungsiResponses(req *providers.ChatRequest, t alatResponses, namaKanonik string) error {
	if t.Type == "custom" {
		// Tool custom/freeform (B-153): argumennya teks bebas, bukan
		// JSON berparameter. Di jalur kanonik ia berjalan sebagai
		// function bernama sama dengan satu parameter teks "input"
		// — itulah bentuk yang bisa diminta dari model chat — dan
		// namanya ditandai supaya penerbitan keluaran (streaming
		// maupun riwayat) memakai semantik custom kembali. Format
		// grammar tidak bisa dihormati gateway (tidak ada mesin
		// grammar di jalur chat), jadi ia ditolak eksplisit, bukan
		// diterima lalu dilanggar diam-diam.
		if len(t.Format) > 0 {
			var f struct {
				Type string `json:"type"`
			}
			if err := json.Unmarshal(t.Format, &f); err == nil && f.Type == "grammar" {
				return tolakResponses("format grammar pada tool custom " + namaKanonik + " tidak didukung; hanya teks bebas")
			}
		}
		if req.CustomTools == nil {
			req.CustomTools = map[string]bool{}
		}
		req.CustomTools[namaKanonik] = true
		req.Tools = append(req.Tools, providers.Tool{
			Type: "function",
			Function: providers.FunctionDef{
				Name:        namaKanonik,
				Description: t.Description,
				Parameters:  json.RawMessage(`{"type":"object","properties":{"input":{"type":"string","description":"teks bebas untuk tool ini"}},"required":["input"]}`),
			},
		})
		return nil
	}
	// parameters adalah skema JSON dan hanya bermakna sebagai objek —
	// penjaga B-1311 yang sama seperti codec Chat, diterapkan di pintu
	// ini (B-1392). Tool custom di atas tidak melewati pemeriksaan ini:
	// parameternya disintesis gateway, bukan disalin dari klien.
	if skemaToolBukanObjek(t.Parameters) {
		return tolakResponses("parameters tool " + namaKanonik + " harus berupa objek JSON")
	}
	req.Tools = append(req.Tools, providers.Tool{
		Type: "function",
		Function: providers.FunctionDef{
			Name: namaKanonik, Description: t.Description,
			Parameters: t.Parameters, Strict: t.Strict,
		},
	})
	return nil
}

// ratakanToolNamespace menerjemahkan tool bertipe namespace (B-1266):
// wadah function anak — mis. multi_agent_v1 milik Codex — diratakan
// menjadi function kanonik bernama "namespace__anak", dan asal tiap
// nama rataan dicatat di req.ToolNamespaces supaya penerbitan tool
// call mengembalikan nama anak asli plus field namespace. Namespace
// bersarang dan anak bertipe selain function/custom ditolak eksplisit:
// keduanya di luar bentuk yang dikirim klien Responses mana pun yang
// dikenal, dan menerjemahkannya diam-diam akan mengarang struktur.
func ratakanToolNamespace(req *providers.ChatRequest, t alatResponses, semuaNama map[string]bool) error {
	if t.Name == "" {
		return tolakResponses("tool namespace wajib bernama")
	}
	if len(t.Tools) == 0 {
		return tolakResponses("tool namespace " + t.Name + " tidak memuat tool apa pun")
	}
	for _, anak := range t.Tools {
		if anak.Type == "namespace" {
			return tolakResponses("namespace bersarang di dalam namespace " + t.Name + " tidak didukung")
		}
		if anak.Name == "" {
			return tolakResponses("tool di dalam namespace " + t.Name + " wajib bernama")
		}
		if anak.Type != "" && anak.Type != "function" && anak.Type != "custom" {
			return tolakResponses("tipe tool " + anak.Type + " di dalam namespace " + t.Name + " tidak didukung; hanya function atau custom")
		}
		rata := namaRataanNamespace(t.Name, anak.Name)
		if len(rata) > 64 {
			return tolakResponses("nama tool hasil rataan " + rata + " melebihi batas 64 karakter nama tool upstream")
		}
		if semuaNama[rata] {
			return tolakResponses("nama tool " + rata + " (hasil rataan namespace " + t.Name + ") bertabrakan dengan tool lain yang sudah dideklarasikan")
		}
		if err := tambahToolFungsiResponses(req, anak, rata); err != nil {
			return err
		}
		if req.ToolNamespaces == nil {
			req.ToolNamespaces = map[string]providers.AsalToolNamespace{}
		}
		req.ToolNamespaces[rata] = providers.AsalToolNamespace{Namespace: t.Name, Nama: anak.Name}
		semuaNama[rata] = true
	}
	return nil
}

// uraiInputResponses mengurai field input: string bebas menjadi satu pesan
// user; daftar item diterjemahkan per tipe. Item function_call yang
// berurutan digabung menjadi SATU pesan assistant dengan banyak ToolCalls —
// itulah semantik satu giliran model pada Responses API.
func uraiInputResponses(raw json.RawMessage) ([]providers.Message, error) {
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		if strings.TrimSpace(s) == "" {
			return nil, tolakResponses("input string kosong")
		}
		return []providers.Message{{Role: providers.RoleUser, Content: s}}, nil
	}
	var items []json.RawMessage
	if err := json.Unmarshal(raw, &items); err != nil {
		return nil, tolakResponses("input harus string atau daftar item")
	}

	var hasil []providers.Message
	var panggilan []providers.ToolCall // function_call berurutan yang belum dibuang
	buangPanggilan := func() {
		if len(panggilan) == 0 {
			return
		}
		hasil = append(hasil, providers.Message{Role: providers.RoleAssistant, ToolCalls: panggilan})
		panggilan = nil
	}

	for _, mentah := range items {
		var kepala struct {
			Type string `json:"type"`
			Role string `json:"role"`
		}
		if err := json.Unmarshal(mentah, &kepala); err != nil {
			return nil, tolakResponses("item input bukan objek JSON yang sah")
		}
		switch {
		case kepala.Type == "function_call":
			var fc struct {
				CallID    string          `json:"call_id"`
				ID        string          `json:"id"`
				Name      string          `json:"name"`
				Namespace string          `json:"namespace"`
				Arguments json.RawMessage `json:"arguments"`
			}
			if err := json.Unmarshal(mentah, &fc); err != nil {
				return nil, tolakResponses("item function_call tidak sah")
			}
			// Riwayat panggilan tanpa nama tidak bisa dipasangkan ke
			// deklarasi tool mana pun; codec Chat menolak padanannya di
			// pintu, jadi permukaan ini pun menolaknya di sini alih-alih
			// membiarkannya gagal sebagai error provider di hilir (B-1310).
			if fc.Name == "" {
				return nil, tolakResponses("item function_call tanpa nama fungsi")
			}
			id := fc.CallID
			if id == "" {
				id = fc.ID
			}
			args := ""
			if len(fc.Arguments) > 0 {
				var argStr string
				if err := json.Unmarshal(fc.Arguments, &argStr); err == nil {
					args = argStr
				} else {
					args = string(fc.Arguments) // bentuk objek: padatkan apa adanya
				}
			}
			// Panggilan anak namespace (B-1266) tiba sebagai nama anak
			// + field namespace; di jalur kanonik ia wajib kembali ke
			// nama rataan yang sama dengan deklarasinya.
			nama := fc.Name
			if fc.Namespace != "" {
				nama = namaRataanNamespace(fc.Namespace, fc.Name)
			}
			panggilan = append(panggilan, providers.ToolCall{
				ID: id, Type: "function",
				Function: providers.FunctionCall{Name: nama, Arguments: args},
			})
		case kepala.Type == "function_call_output":
			buangPanggilan()
			var fo struct {
				CallID string          `json:"call_id"`
				Output json.RawMessage `json:"output"`
			}
			if err := json.Unmarshal(mentah, &fo); err != nil {
				return nil, tolakResponses("item function_call_output tidak sah")
			}
			// Keluaran tanpa call_id tidak bisa dipasangkan ke panggilan
			// mana pun; tolak di pintu selaras B-1310.
			if fo.CallID == "" {
				return nil, tolakResponses("item function_call_output tanpa call_id")
			}
			teks, err := teksDariKeluaranTool(fo.Output)
			if err != nil {
				return nil, err
			}
			hasil = append(hasil, providers.Message{
				Role: providers.RoleTool, ToolCallID: fo.CallID, Content: teks,
			})
		case kepala.Type == "custom_tool_call":
			// Riwayat panggilan tool custom (B-153): input-nya teks bebas.
			// Di jalur kanonik panggilan yang sama berbentuk function
			// dengan argumen {"input": ...} — persis bentuk yang diminta
			// dari model untuk tool custom — jadi input mentah dibungkus
			// ke bentuk itu, dan panggilan ini bergabung dengan deretan
			// function_call di sekelilingnya seperti keluarga tool lain.
			var cc struct {
				CallID    string          `json:"call_id"`
				ID        string          `json:"id"`
				Name      string          `json:"name"`
				Namespace string          `json:"namespace"`
				Input     json.RawMessage `json:"input"`
			}
			if err := json.Unmarshal(mentah, &cc); err != nil {
				return nil, tolakResponses("item custom_tool_call tidak sah")
			}
			// Keluarga yang sama dengan function_call: tanpa nama,
			// panggilan ini tidak bisa dipasangkan ke deklarasinya (B-1310).
			if cc.Name == "" {
				return nil, tolakResponses("item custom_tool_call tanpa nama fungsi")
			}
			id := cc.CallID
			if id == "" {
				id = cc.ID
			}
			masukan := ""
			if len(cc.Input) > 0 {
				var s string
				if err := json.Unmarshal(cc.Input, &s); err == nil {
					masukan = s
				} else {
					masukan = string(cc.Input)
				}
			}
			bungkus, _ := json.Marshal(map[string]string{"input": masukan})
			// Anak namespace berlaku sama seperti function_call
			// (B-1266): nama anak + namespace → nama rataan kanonik.
			nama := cc.Name
			if cc.Namespace != "" {
				nama = namaRataanNamespace(cc.Namespace, cc.Name)
			}
			panggilan = append(panggilan, providers.ToolCall{
				ID: id, Type: "function",
				Function: providers.FunctionCall{Name: nama, Arguments: string(bungkus)},
			})
		case kepala.Type == "custom_tool_call_output":
			buangPanggilan()
			var co struct {
				CallID string          `json:"call_id"`
				Output json.RawMessage `json:"output"`
			}
			if err := json.Unmarshal(mentah, &co); err != nil {
				return nil, tolakResponses("item custom_tool_call_output tidak sah")
			}
			if co.CallID == "" {
				return nil, tolakResponses("item custom_tool_call_output tanpa call_id")
			}
			teks, err := teksDariKeluaranTool(co.Output)
			if err != nil {
				return nil, err
			}
			hasil = append(hasil, providers.Message{
				Role: providers.RoleTool, ToolCallID: co.CallID, Content: teks,
			})
		case kepala.Type == "reasoning":
			// Diterima dan dilewati dengan sadar: isinya opaque (summary/
			// encrypted_content) dan tidak ada padanan kanoniknya.
			continue
		case kepala.Type == "item_reference":
			return nil, tolakResponses("item_reference tidak didukung: gateway tidak menyimpan item; kirim item lengkap")
		case kepala.Type == "message" || kepala.Type == "" && kepala.Role != "":
			buangPanggilan()
			m, err := uraiItemPesanResponses(mentah)
			if err != nil {
				return nil, err
			}
			hasil = append(hasil, m)
		default:
			return nil, tolakResponses("tipe item input " + kepala.Type + " tidak didukung")
		}
	}
	buangPanggilan()
	return hasil, nil
}

// uraiItemPesanResponses mengurai satu item message: content string, atau
// daftar part input_text/output_text (teks), input_image (URL), refusal.
func uraiItemPesanResponses(mentah json.RawMessage) (providers.Message, error) {
	var it struct {
		Role    string          `json:"role"`
		Content json.RawMessage `json:"content"`
	}
	if err := json.Unmarshal(mentah, &it); err != nil {
		return providers.Message{}, tolakResponses("item message tidak sah")
	}
	role := providers.Role(it.Role)
	if role == "" {
		role = providers.RoleUser
	}
	m := providers.Message{Role: role}

	var s string
	if err := json.Unmarshal(it.Content, &s); err == nil {
		m.Content = s
		return m, nil
	}
	var parts []json.RawMessage
	if err := json.Unmarshal(it.Content, &parts); err != nil {
		return providers.Message{}, tolakResponses("content item message harus string atau daftar part")
	}
	var teks strings.Builder
	for _, p := range parts {
		var pk struct {
			Type     string `json:"type"`
			Text     string `json:"text"`
			Refusal  string `json:"refusal"`
			ImageURL string `json:"image_url"`
		}
		if err := json.Unmarshal(p, &pk); err != nil {
			return providers.Message{}, tolakResponses("part content tidak sah")
		}
		switch pk.Type {
		case "input_text", "output_text", "text":
			if teks.Len() > 0 {
				teks.WriteString("\n")
			}
			teks.WriteString(pk.Text)
		case "refusal":
			if teks.Len() > 0 {
				teks.WriteString("\n")
			}
			teks.WriteString(pk.Refusal)
		case "input_image":
			if pk.ImageURL == "" {
				return providers.Message{}, tolakResponses("part input_image tanpa image_url tidak didukung (file_id tidak bisa diunduh gateway)")
			}
			if teks.Len() > 0 {
				m.Parts = append(m.Parts, providers.ContentPart{Type: providers.PartTypeText, Text: teks.String()})
				teks.Reset()
			}
			m.Parts = append(m.Parts, providers.ContentPart{
				Type: providers.PartTypeImageURL, ImageURL: &providers.ImageURL{URL: pk.ImageURL},
			})
		case "input_file":
			return providers.Message{}, tolakResponses("part input_file tidak didukung: gateway tidak mengunduh file_id")
		default:
			return providers.Message{}, tolakResponses("tipe part content " + pk.Type + " tidak didukung")
		}
	}
	if len(m.Parts) > 0 {
		if teks.Len() > 0 {
			m.Parts = append(m.Parts, providers.ContentPart{Type: providers.PartTypeText, Text: teks.String()})
		}
		return m, nil
	}
	m.Content = teks.String()
	return m, nil
}

// teksDariKeluaranTool membaca output function_call_output: string apa
// adanya, atau daftar part yang teksnya digabung (gambar pada keluaran tool
// tidak punya padanan kanonik pesan tool — ditolak eksplisit).
func teksDariKeluaranTool(raw json.RawMessage) (string, error) {
	if len(raw) == 0 {
		return "", nil
	}
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		return s, nil
	}
	var parts []json.RawMessage
	if err := json.Unmarshal(raw, &parts); err != nil {
		return "", tolakResponses("output function_call_output harus string atau daftar part teks")
	}
	var teks strings.Builder
	for _, p := range parts {
		var pk struct {
			Type string `json:"type"`
			Text string `json:"text"`
		}
		if err := json.Unmarshal(p, &pk); err != nil {
			return "", tolakResponses("part output tool tidak sah")
		}
		if pk.Type != "input_text" && pk.Type != "output_text" && pk.Type != "text" {
			return "", tolakResponses("part output tool bertipe " + pk.Type + " tidak didukung")
		}
		if teks.Len() > 0 {
			teks.WriteString("\n")
		}
		teks.WriteString(pk.Text)
	}
	return teks.String(), nil
}

// uraiToolChoiceResponses menerjemahkan tool_choice Responses ke bentuk
// chat-completions kanonik: string mode (auto/none/required) diteruskan;
// objek fungsi {type:"function", name} menjadi {type:"function",
// function:{name}}. Bentuk di luar subset itu ditolak eksplisit (B-1394).
func uraiToolChoiceResponses(raw json.RawMessage, namespaces map[string]providers.AsalToolNamespace) (json.RawMessage, error) {
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		// Bentuk string hanya sah untuk tiga nilai mode; string lain
		// berada di luar subset dan DITOLAK, bukan diteruskan mentah
		// ke bentuk kanonik (B-1394).
		switch s {
		case "auto", "none", "required":
			return raw, nil
		default:
			return nil, tolakResponses("tool_choice " + s + " tidak didukung")
		}
	}
	var o struct {
		Type      string `json:"type"`
		Name      string `json:"name"`
		Namespace string `json:"namespace"`
	}
	if err := json.Unmarshal(raw, &o); err != nil {
		return nil, tolakResponses("tool_choice tidak sah")
	}
	switch o.Type {
	case "function", "custom":
		// Pemaksaan tool tanpa nama akan menjadi pemaksaan bernama
		// kosong di bentuk kanonik — ditolak di pintu (B-1394).
		if o.Name == "" {
			return nil, tolakResponses("tool_choice " + o.Type + " wajib bernama")
		}
		// Custom di jalur kanonik adalah function bernama sama (lihat
		// penerjemahan tools), jadi pilihan paksaannya pun berbentuk
		// function di dialek chat. Pemaksaan tool anak namespace
		// (B-1266) memakai nama rataan kanoniknya — itulah nama yang
		// dikenal upstream.
		nama := o.Name
		if o.Namespace != "" && namespaces != nil {
			if _, ok := namespaces[namaRataanNamespace(o.Namespace, o.Name)]; ok {
				nama = namaRataanNamespace(o.Namespace, o.Name)
			}
		}
		out, _ := json.Marshal(map[string]any{
			"type":     "function",
			"function": map[string]any{"name": nama},
		})
		return out, nil
	case "web_search", "web_search_preview":
		// Tool-nya sendiri diabaikan (B-1266), jadi memaksanya
		// mustahil; pilihan dilipat ke "auto" — tidak mengarang
		// kemampuan pencarian yang tidak dimiliki gateway.
		return json.RawMessage(`"auto"`), nil
	case "allowed_tools":
		return nil, tolakResponses("tool_choice allowed_tools tidak didukung")
	case "auto", "none", "required":
		// Mode berbentuk objek DINORMALKAN ke string JSON kanoniknya
		// (BE-18): meneruskan objek mentah {"type":"auto"} ke dialek
		// chat membuat sebagian provider menolak seluruh permintaan
		// (400 respons tidak valid) — dan sesudah normalisasi,
		// RequiredCapabilities menilai mode ini persis seperti bentuk
		// stringnya (auto/none tidak menuntut CapTools; required
		// menuntutnya, konsisten dengan toolChoiceMemaksa).
		return json.RawMessage(strconv.Quote(o.Type)), nil
	default:
		// Tipe objek lain berada di luar subset — DITOLAK eksplisit,
		// bukan diteruskan mentah ke bentuk kanonik (B-1394).
		return nil, tolakResponses("tool_choice bertipe " + o.Type + " tidak didukung")
	}
}

// uraiFormatTeksResponses menerjemahkan text.format Responses ke
// response_format chat-completions: json_schema Responses berbentuk datar
// {type, name, schema, strict}; chat memintanya bersarang di bawah
// "json_schema".
func uraiFormatTeksResponses(raw json.RawMessage) (json.RawMessage, error) {
	var o struct {
		Type   string          `json:"type"`
		Name   string          `json:"name"`
		Schema json.RawMessage `json:"schema"`
		Strict *bool           `json:"strict"`
	}
	if err := json.Unmarshal(raw, &o); err != nil {
		return nil, tolakResponses("text.format tidak sah")
	}
	switch o.Type {
	case "text", "":
		return nil, nil // bawaan: tanpa response_format
	case "json_object":
		return json.RawMessage(`{"type":"json_object"}`), nil
	case "json_schema":
		// name dan schema adalah field WAJIB bentuk ini. Kekurangannya
		// DITOLAK di pintu — menerjemahkannya berarti gateway sendiri
		// memfabrikasi {"name":"","schema":null} yang pasti ditolak
		// upstream sebagai kegagalan provider (B-1395).
		if o.Name == "" {
			return nil, tolakResponses("text.format json_schema wajib memuat name")
		}
		if sk := bytes.TrimSpace(o.Schema); len(sk) == 0 || sk[0] != '{' {
			return nil, tolakResponses("text.format json_schema wajib memuat schema berupa objek JSON")
		}
		dalam := map[string]any{"name": o.Name, "schema": o.Schema}
		if o.Strict != nil {
			dalam["strict"] = *o.Strict
		}
		out, _ := json.Marshal(map[string]any{"type": "json_schema", "json_schema": dalam})
		return out, nil
	default:
		return nil, tolakResponses("text.format bertipe " + o.Type + " tidak didukung")
	}
}

// --- Pengodean respons ---

// itemKeluaranResponses adalah satu item pada output[] objek response.
type itemKeluaranResponses struct {
	Type string `json:"type"`
	ID   string `json:"id,omitempty"`
	Role string `json:"role,omitempty"`
	// Status adalah status item: "completed" untuk item yang tuntas.
	Status string `json:"status,omitempty"`
	// Content bertipe []any karena part-nya tidak sejenis: output_text
	// membawa text+annotations, refusal membawa field refusal (B-213) —
	// memaksakan satu struct untuk keduanya mengarang field kosong pada
	// salah satunya.
	Content []any            `json:"content,omitempty"`
	Summary []map[string]any `json:"summary,omitempty"`
	CallID  string           `json:"call_id,omitempty"`
	Name    string           `json:"name,omitempty"`
	// Namespace adalah namespace asal tool call anak namespace
	// (B-1266): pada item function_call/custom_tool_call Responses
	// asli, panggilan anak namespace diterbitkan sebagai nama anak
	// pada Name plus field ini — bentuk yang dikenali klien
	// pengirimnya (Codex).
	Namespace string `json:"namespace,omitempty"`
	// Arguments adalah argumen function_call berbentuk string JSON.
	Arguments string `json:"arguments,omitempty"`
	// Input adalah teks bebas custom_tool_call (B-153): padanan
	// Arguments untuk tool freeform, berbentuk string mentah.
	Input string `json:"input,omitempty"`
}

type partKeluaranResponses struct {
	Type        string   `json:"type"`
	Text        string   `json:"text"`
	Annotations []string `json:"annotations"`
}

// partRefusalResponses adalah part penolakan pada item message Responses:
// bentuknya persis dialeknya, {"type":"refusal","refusal":"..."}.
type partRefusalResponses struct {
	Type    string `json:"type"`
	Refusal string `json:"refusal"`
}

// partGambarResponses adalah part gambar pada item message Responses:
// {"type":"output_image","image_url":"..."} — simetris dengan
// input_image yang dibaca dekoder permukaan ini (B-332).
type partGambarResponses struct {
	Type     string `json:"type"`
	ImageURL string `json:"image_url"`
}

// objekResponses adalah bentuk jawaban /v1/responses non-streaming.
type objekResponses struct {
	ID                string                  `json:"id"`
	Object            string                  `json:"object"`
	CreatedAt         int64                   `json:"created_at"`
	Status            string                  `json:"status"`
	Model             string                  `json:"model"`
	Output            []itemKeluaranResponses `json:"output"`
	Error             any                     `json:"error"`
	IncompleteDetails any                     `json:"incomplete_details"`
	Usage             *pemakaianResponses     `json:"usage,omitempty"`
	ParallelToolCalls bool                    `json:"parallel_tool_calls"`
	// Metadata menggemakan metadata permintaan (Putaran #45):
	// spesifikasi Responses menaruhnya pada objek respons sebagai
	// label korelasi milik klien; menghilangkannya senyap memutus
	// korelasi itu. omitempty: tanpa metadata, field tidak terbit.
	Metadata map[string]string `json:"metadata,omitempty"`
}

type pemakaianResponses struct {
	InputTokens  int `json:"input_tokens"`
	OutputTokens int `json:"output_tokens"`
	TotalTokens  int `json:"total_tokens"`
}

func idAcakResponses(awalan string) string {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return awalan + hex.EncodeToString(b)
}

// kodekanResponsResponses menyusun objek response dari jawaban kanonik.
// model yang dilaporkan adalah nama model upstream yang benar-benar
// melayani (dari jawaban upstream), sejajar perilaku permukaan lain.
// custom adalah peta nama tool custom dari permintaan asal; tool yang
// terdaftar di sana wajib diterbitkan sebagai custom_tool_call, sejajar
// jalur streaming, bukan disamarkan menjadi function_call. namespaces
// adalah peta nama rataan namespace dari permintaan asal (B-1266);
// tool call yang terdaftar di sana diterbitkan kembali sebagai nama
// anak asli plus field namespace. metadata adalah metadata permintaan
// asal yang digemakan apa adanya (Putaran #45).
func kodekanResponsResponses(kanonik *providers.ChatResponse, modelDiminta string, paralel bool, custom map[string]bool, namespaces map[string]providers.AsalToolNamespace, metadata map[string]string) []byte {
	obj := objekResponses{
		Object:    "response",
		Status:    "completed",
		Model:     kanonik.Model,
		Output:    []itemKeluaranResponses{},
		CreatedAt: int64(kanonik.Created),
		Metadata:  metadata,
	}
	if obj.Model == "" {
		obj.Model = modelDiminta
	}
	if kanonik.ID != "" {
		obj.ID = "resp_" + strings.TrimPrefix(kanonik.ID, "chatcmpl-")
	} else {
		obj.ID = idAcakResponses("resp_")
	}
	if obj.CreatedAt == 0 {
		obj.CreatedAt = time.Now().Unix()
	}
	if paralel {
		obj.ParallelToolCalls = true
	}

	if len(kanonik.Choices) > 0 {
		pilihan := kanonik.Choices[0]
		msg := pilihan.Message
		if msg.ReasoningContent != "" {
			// Ringkasan dibiarkan kosong dengan sadar: isi ReasoningContent
			// adalah jejak mentah, dan melabelnya summary_text akan
			// mengarang. Kehadiran itemnya saja yang jujur dilaporkan.
			obj.Output = append(obj.Output, itemKeluaranResponses{
				Type: "reasoning", ID: idAcakResponses("rs_"), Summary: []map[string]any{},
			})
		}
		teks := msg.Content
		if teks == "" {
			var sb strings.Builder
			for _, p := range msg.Parts {
				if p.Type == providers.PartTypeText {
					sb.WriteString(p.Text)
				}
			}
			teks = sb.String()
		}
		var isiPesan []any
		if teks != "" {
			isiPesan = append(isiPesan, partKeluaranResponses{
				Type: "output_text", Text: teks, Annotations: []string{},
			})
		}
		if msg.Refusal != "" {
			// Penolakan punya bentuk part-nya sendiri di dialek ini
			// (B-213) — sejajar decoder permukaan ini yang memang sudah
			// membaca part refusal pada riwayat masuk.
			isiPesan = append(isiPesan, partRefusalResponses{
				Type: "refusal", Refusal: msg.Refusal,
			})
		}
		if msg.AudioTranscript != "" {
			// Transkrip audio adalah teks keluaran model (B-213).
			isiPesan = append(isiPesan, partKeluaranResponses{
				Type: "output_text", Text: msg.AudioTranscript, Annotations: []string{},
			})
		}
		// B-332: part gambar pada pesan kanonik kini ikut diterbitkan
		// sebagai output_image. Encoder ini dulu hanya membaca
		// PartTypeText (untuk teks cadangan) — respons model
		// penghasil gambar tiba di klien Responses sebagai jawaban
		// teks saja, atau pesan kosong bila isinya murni gambar.
		// URL/data-URI diteruskan apa adanya, sejajar perlakuan
		// permukaan lain terhadap part yang sama.
		for _, p := range msg.Parts {
			if p.Type != providers.PartTypeImageURL || p.ImageURL == nil {
				continue
			}
			isiPesan = append(isiPesan, partGambarResponses{
				Type: "output_image", ImageURL: p.ImageURL.URL,
			})
		}
		if len(isiPesan) > 0 {
			obj.Output = append(obj.Output, itemKeluaranResponses{
				Type: "message", ID: idAcakResponses("msg_"),
				Role: "assistant", Status: "completed",
				Content: isiPesan,
			})
		}
		for _, tc := range msg.ToolCalls {
			// Nama terbit: nama anak asli + namespace untuk tool call
			// anak namespace (B-1266); nama kanonik apa adanya untuk
			// tool datar biasa.
			namaTampil, namespace := tc.Function.Name, ""
			if asal, ok := namespaces[tc.Function.Name]; ok {
				namaTampil, namespace = asal.Nama, asal.Namespace
			}
			if custom[tc.Function.Name] {
				obj.Output = append(obj.Output, itemKeluaranResponses{
					Type: "custom_tool_call", ID: idAcakResponses("ctc_"),
					CallID: tc.ID, Name: namaTampil, Namespace: namespace,
					Input: uraikanInputCustomResponses(tc.Function.Arguments), Status: "completed",
				})
				continue
			}
			obj.Output = append(obj.Output, itemKeluaranResponses{
				Type: "function_call", ID: idAcakResponses("fc_"),
				CallID: tc.ID, Name: namaTampil, Namespace: namespace,
				Arguments: tc.Function.Arguments, Status: "completed",
			})
		}
		switch pilihan.FinishReason {
		case providers.FinishLength:
			obj.Status = "incomplete"
			obj.IncompleteDetails = map[string]any{"reason": "max_output_tokens"}
		case providers.FinishPauseTurn:
			// Model berhenti di tengah giliran dan mengharapkan
			// kelanjutan (kosakata Anthropic): bukan jawaban tuntas,
			// jadi "completed" akan mengarang penyelesaian.
			obj.Status = "incomplete"
			obj.IncompleteDetails = map[string]any{"reason": "pause_turn"}
		case providers.FinishContentFilter:
			// Jawaban yang dihentikan filter konten BUKAN jawaban
			// tuntas (B-173): melaporkannya "completed" — apalagi
			// dengan keluaran kosong — adalah janji palsu ke klien.
			// Permukaan Anthropic memetakan keadaan yang sama ke
			// stop_reason "refusal"; di kosakata Responses bentuk
			// jujurnya incomplete dengan alasan content_filter.
			// (Putaran #45 memeriksa ulang pemetaan ini untuk kasus
			// part refusal — kesimpulannya keputusan B-173 ini
			// dipertahankan; lihat laporan putaran.)
			obj.Status = "incomplete"
			obj.IncompleteDetails = map[string]any{"reason": "content_filter"}
		case providers.FinishStop, providers.FinishToolCalls, providers.FinishStopSequence, "":
			// Kosakata kanonik yang memang berarti tuntas di permukaan
			// ini: berhenti normal, panggilan tool selesai, berhenti
			// pada stop sequence yang diminta klien, atau upstream
			// tidak menyebut sebab sama sekali.
		default:
			// Finish reason asing di luar kosakata kanonik (B-248):
			// permukaan chat meneruskannya apa adanya, jadi di sini
			// pun ia tidak dilipat menjadi "completed" — bentuk
			// jujurnya incomplete dengan nilai aslinya sebagai alasan,
			// supaya klien bisa membedakannya dari selesai normal.
			obj.Status = "incomplete"
			obj.IncompleteDetails = map[string]any{"reason": pilihan.FinishReason}
		}
	}
	if kanonik.Usage.TotalTokens > 0 || kanonik.Usage.InputTokens > 0 || kanonik.Usage.OutputTokens > 0 {
		obj.Usage = &pemakaianResponses{
			InputTokens:  kanonik.Usage.InputTokens,
			OutputTokens: kanonik.Usage.OutputTokens,
			TotalTokens:  kanonik.Usage.TotalTokens,
		}
	}
	buf, _ := json.Marshal(obj)
	return buf
}

// responsesSekali menjalankan satu permintaan Responses non-streaming:
// meniru jalur eksekusi permukaan Anthropic (Execute + cascade tier lama +
// lantai pemakaian + penyaring + cache bercakupan permukaan sendiri),
// dengan pengodean objek response.
func (h *Handlers) responsesSekali(w http.ResponseWriter, r *http.Request, pr *persiapan, j *jejak) {
	// Response cache bercakupan permukaan "responses": entri HIT wajib
	// membawa teks (syarat ketat permukaan Anthropic) supaya penyaring bisa
	// dinilai ulang dengan kebijakan saat HIT.
	var cacheKey string
	// generasiCache: cap generasi saat kunci dihitung (B-473) — lihat
	// catatan yang sama di chatSekali (chat_sekali.go).
	var generasiCache int64
	if h.respCache != nil && h.respCache.IsEnabled() && layakCacheRespons(pr.req) {
		cacheKey = h.respCache.ComputeScopedKey(pr.req, cakupanCache(pr, permukaanResponses))
		entry, generasi, hit, err := h.respCache.GetBerCap(r.Context(), cacheKey)
		generasiCache = generasi
		if err == nil && hit && entry != nil && len(entry.Raw) > 0 && entry.Teks != "" {
			pemakaian := pemakaianCacheHIT(pr.req, entry)
			// Penanda sumber TIDAK dipasang untuk HIT — lihat
			// catatan yang sama di jalur HIT chat (chat_sekali.go).
			j.pasangPemakaian(pemakaian, "")
			// BE-05 (issue #49): penanda HIT di awal cabang — lihat
			// catatan yang sama di jalur HIT chat (chat_sekali.go).
			j.tandaiCacheHit()
			menang := kandidatCacheHIT(pr, entry)
			if menang != nil {
				j.pasangPercobaan(nil, menang)
			}
			h.guard.CatatToken(r.Context(), pr.principal, pr.targets, int64(pemakaian.TotalTokens))
			// B-327: kolom TPM provider dicatat juga pada HIT —
			// lihat catatan di jalur HIT chat (chat_sekali.go).
			h.guard.CatatTokenKolomProvider(r.Context(), menang, int64(pemakaian.TotalTokens))
			if rj := h.guard.SaringJawaban(r.Context(), entry.Teks,
				pr.model.ID, entry.ProviderID); rj != nil {
				rj.Tulis(w, r)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("X-RouteX-Cache", "HIT")
			w.WriteHeader(http.StatusOK)
			if _, err := w.Write(entry.Raw); err != nil {
				// B-459: gagal menulis jawaban HIT tetap kegagalan
				// pengiriman, bukan sukses.
				j.tandaiGagalTulis()
			}
			return
		}
	}

	out := Execute(h.guard.DenganMemoBatas(r.Context()), h.exec, pr.plan,
		func(ctx context.Context, c *upstream.RouteCandidate) (*providers.ChatResponse, error) {
			if perr := h.guard.PeriksaBatasProvider(ctx, c.ProviderID, c.ProviderName); perr != nil {
				return nil, perr
			}
			if perr := h.guard.PeriksaKolomProvider(ctx, c); perr != nil {
				return nil, perr
			}
			p, err := h.adapter(ctx, c)
			if err != nil {
				return nil, err
			}
			return p.ChatCompletion(ctx, untukKandidat(pr.req, c))
		})

	h.catatRute(r, pr, out.Attempts, out.Candidate)
	j.pasangPercobaan(out.Attempts, out.Candidate)

	// Cascade combo fallback jalur lama — sama seperti permukaan lain.
	if out.Err != nil && !pr.decision.Rule.Combo() {
		if pipeline := ekstrakComboPipeline(pr.decision.Rule); len(pipeline) > 0 {
			// W-2: Tier 1 gagal permanen — lepas tahanannya sebelum tier
			// fallback mereservasi, agar tidak self-block 402 / tahanan ganda.
			pr.lepasTahan()
			for _, tier := range pipeline {
				tOut, rj := h.cobaTierFallbackSekali(r.Context(), tier, pr, j)
				switch {
				case rj != nil:
					rj.Tulis(w, r)
					return
				case tOut != nil:
					h.catatRute(r, pr, tOut.Attempts, tOut.Candidate)
					out = tOut
				}
				if out.Err == nil {
					break
				}
			}
		}
	}

	if out.Err != nil {
		j.pasangKegagalanUpstream(out.Err)
		tulisKegagalan(w, r, out.Err)
		return
	}

	if out.Value == nil || (len(out.Value.Raw) == 0 && responsKanonikKosong(out.Value)) {
		// Adapter yang "berhasil" tanpa body mentah dan tanpa satu pun
		// konten kanonik melanggar kontrak providers.Provider (B-247,
		// diperluas B-293): permukaan chat dan embeddings menjawab
		// keadaan yang sama dengan 500. Varian choice-ada-tetapi-kosong
		// total dulu lolos karena kriteria lama hanya menghitung
		// choice; mengodekannya menjadi objek completed ber-output
		// kosong berarti mengarang sukses yang tidak pernah terjadi.
		h.logger.ErrorContext(r.Context(), "adapter mengembalikan respons kosong",
			"provider", namaProvider(out.Candidate), "model", pr.model.ModelID)
		httpx.InternalError(w, r)
		return
	}

	teks := teksJawaban(out.Value)
	pemakaian, sumber := terapkanLantaiPemakaian(pr.req, out.Value.Usage, int64(len(teks)))
	j.pasangPemakaian(pemakaian, sumber)
	h.guard.CatatToken(r.Context(), pr.principal, pr.targets, int64(pemakaian.TotalTokens))
	h.guard.CatatTokenKolomProvider(r.Context(), out.Candidate, int64(pemakaian.TotalTokens))

	if rj := h.guard.SaringJawaban(r.Context(), teks,
		pr.model.ID, out.Candidate.ProviderID); rj != nil {
		rj.Tulis(w, r)
		return
	}

	// Usage pada objek yang dikodekan memakai pemakaian FINAL (sesudah
	// lantai), bukan angka mentah upstream — klien membaca objek ini.
	disajikan := *out.Value
	disajikan.Usage = pemakaian
	paralel := pr.req.ParallelToolCalls != nil && *pr.req.ParallelToolCalls
	buf := kodekanResponsResponses(&disajikan, pr.req.Model, paralel, pr.req.CustomTools, pr.req.ToolNamespaces, pr.req.Metadata)

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-RouteX-Cache", "MISS")
	w.WriteHeader(http.StatusOK)
	if _, err := w.Write(buf); err != nil {
		// B-459: pengiriman gagal tidak tercatat sukses.
		j.tandaiGagalTulis()
	}

	if cacheKey != "" && h.respCache != nil && h.respCache.IsEnabled() {
		// B-473: penanaman membawa cap generasi dari saat kunci dihitung
		// (SetBerCap), sama seperti permukaan OpenAI.
		_, _ = h.respCache.SetBerCap(r.Context(), cacheKey, &responsecache.Entry{
			Model:      out.Candidate.UpstreamModelName,
			ProviderID: out.Candidate.ProviderID,
			Raw:        buf,
			Usage:      pemakaian,
			Teks:       teks,
			CachedAt:   time.Now(),
		}, generasiCache)
	}
}

// --- Streaming Responses (B-153) ---
//
// responsesMengalir adalah SATU-SATUNYA sintesisor streaming permukaan
// ini: ia mengonsumsi aliran chat kanonik (providers.StreamEvent) dan
// membangun peristiwa SSE Responses, persis pola anthropicChatMengalir.
// Chunk Raw berdialek chat DIBUANG di sini — dialeknya salah untuk
// permukaan ini; yang dipakai hanya field kanonik.
//
// Keputusan subset yang dinyatakan (sejajar kejujuran B-105):
//   - Item reasoning TIDAK diterbitkan sama sekali. ReasoningDelta
//     upstream adalah jejak mentah; menerbitkannya sebagai
//     reasoning_summary_text akan mengarang semantik ringkasan (kedua
//     repo referensi melakukannya dan pola itu DITOLAK). Jejaknya tetap
//     dihitung ke byte konten untuk lantai pemakaian, sama seperti
//     permukaan chat memperlakukannya.
//   - Field khusus upstream tanpa padanan kanonik (logprobs,
//     annotations) tidak diteruskan.
//   - Response cache tidak melayani maupun menyimpan streaming
//     (keputusan yang sama seperti chatMengalir).
//   - Usage dibaca sampai aliran EOF sebelum objek terminal disusun,
//     jadi usage yang tiba pada chunk penutup SESUDAH finish_reason
//     tetap masuk ke objek terminal — tidak perlu penundaan waktu
//     ala transform-stream; finalisasi pencatatan tetap tepat satu
//     kali lewat penjaga flag + defer, seperti permukaan Anthropic.

// panggilanAliranResponses adalah keadaan satu tool call yang sedang
// dirangkai dari potongan-potongan peristiwa kanonik.
type panggilanAliranResponses struct {
	indexKanonik int
	// callID dikunci sejak potongan pertama yang membawa ID dan tidak
	// pernah berganti sesudahnya; bila upstream tidak pernah memberi
	// ID, ia ditempa dari urutan alokasi mesin (call yang hilang
	// senyap karena tanpa ID adalah giliran yang rusak untuk klien
	// ketat seperti Codex).
	callID string
	// idDitempa menandai callID hasil tempaan mesin (upstream tidak
	// pernah memberi ID). Hanya callID tempaan yang boleh diadopsi
	// ID upstream yang tiba belakangan untuk index yang sama — ID
	// upstream tidak pernah menimpa ID upstream lain.
	idDitempa bool
	nama      string
	custom    bool
	// namespace/namaAsli adalah identitas asal anak namespace
	// (B-1266): nama adalah nama rataan kanonik yang dipakai internal,
	// sedangkan yang diterbitkan ke klien adalah namaAsli plus field
	// namespace. Keduanya kosong untuk tool datar biasa.
	namespace string
	namaAsli  string
	// diumumkan menandai output_item.added sudah terbit. Untuk semua
	// tool pengumuman menunggu call_id DAN nama sama-sama diketahui:
	// mengumumkan lebih dini membuat call terlanjur berbentuk salah
	// (pelajaran translator referensi untuk tool exec Codex).
	diumumkan   bool
	itemID      string
	outputIndex int
	argumen     strings.Builder
	// argumenTerkirim menghitung byte argumen yang sudah diterbitkan
	// sebagai delta (function saja; argumen custom tidak pernah
	// di-stream — lihat tutupPanggilan).
	argumenTerkirim int
	selesai         bool
}

// namaTampil adalah nama yang diterbitkan ke klien untuk panggilan
// ini: nama anak asli untuk anak namespace (B-1266), nama kanonik apa
// adanya untuk tool datar biasa.
func (p *panggilanAliranResponses) namaTampil() string {
	if p.namaAsli != "" {
		return p.namaAsli
	}
	return p.nama
}

// partAliranResponses adalah satu content part pada item message yang
// sedang terbuka.
type partAliranResponses struct {
	tipe  string // "output_text" | "refusal" | "output_image"
	index int    // content_index di dalam item
	teks  strings.Builder
	// gambar adalah image_url untuk part output_image, yang terbit
	// utuh dalam satu peristiwa (added+done tanpa delta).
	gambar  string
	selesai bool
}

// pesanAliranResponses adalah item message yang sedang terbuka.
type pesanAliranResponses struct {
	itemID      string
	outputIndex int
	parts       []*partAliranResponses
	// partDelta adalah part yang sedang menerima delta (teks/refusal);
	// part gambar tidak pernah menjadi partDelta.
	partDelta *partAliranResponses
}

func (h *Handlers) responsesMengalir(w http.ResponseWriter, r *http.Request, pr *persiapan, j *jejak) {
	out := ExecuteStream(h.guard.DenganMemoBatas(r.Context()), h.exec, pr.plan,
		func(ctx context.Context, c *upstream.RouteCandidate) (providers.Stream, error) {
			if perr := h.guard.PeriksaBatasProvider(ctx, c.ProviderID, c.ProviderName); perr != nil {
				return nil, perr
			}
			if perr := h.guard.PeriksaKolomProvider(ctx, c); perr != nil {
				return nil, perr
			}
			p, err := h.adapter(ctx, c)
			if err != nil {
				return nil, err
			}
			return p.ChatCompletionStream(ctx, untukKandidat(pr.req, c))
		})

	h.catatRute(r, pr, out.Attempts, out.Candidate)
	j.pasangPercobaan(out.Attempts, out.Candidate)

	if out.Err != nil && !pr.decision.Rule.Combo() {
		// Cascade combo jalur lama, sama seperti permukaan streaming
		// lain; aturan combo pipeline jsonb tidak memakainya.
		if pipeline := ekstrakComboPipeline(pr.decision.Rule); len(pipeline) > 0 {
			// W-2: Tier 1 gagal permanen — lepas tahanannya sebelum tier
			// fallback mereservasi, agar tidak self-block 402 / tahanan ganda.
			pr.lepasTahan()
			for _, tier := range pipeline {
				tOut, rj := h.cobaTierFallbackMengalir(r.Context(), tier, pr, j)
				switch {
				case rj != nil:
					// Sebelum SSE: penolakan kebijakan masih bisa
					// dijawab sebagai status HTTP.
					rj.Tulis(w, r)
					return
				case tOut != nil:
					h.catatRute(r, pr, tOut.Attempts, tOut.Candidate)
					out = tOut
				}
				if out.Err == nil {
					break
				}
			}
		}
	}

	if out.Err != nil {
		// Aliran belum dibuka (kegagalan terintip sebelum byte pertama):
		// failover sudah diurus ExecuteStream/cascade, dan kegagalan
		// dijawab envelope HTTP biasa.
		j.pasangKegagalanUpstream(out.Err)
		tulisKegagalan(w, r, out.Err)
		return
	}

	mulaiAliran := time.Now()
	defer func() { j.tambahHulu(time.Since(mulaiAliran)) }()
	defer func() { _ = out.Value.Close() }()

	// Titik tanpa jalan kembali: setelah ini status HTTP terkunci di 200.
	if err := httpx.PrepareSSE(w, r); err != nil {
		h.gagalSiapkanSSE(w, r, j, err)
		return
	}
	rc := http.NewResponseController(w)

	paralel := pr.req.ParallelToolCalls != nil && *pr.req.ParallelToolCalls
	modelLaporan := out.Candidate.UpstreamModelName
	if modelLaporan == "" {
		modelLaporan = pr.req.Model
	}

	var (
		seq        int
		respID     = idAcakResponses("resp_")
		dibuat     = time.Now().Unix()
		usage      providers.Usage
		finish     string
		byteKonten int64
		// keluaran menampung item yang sudah selesai, terindeks oleh
		// output_index yang dialokasikan saat item dibuka. Item yang
		// tidak pernah selesai tidak masuk objek terminal.
		keluaran     []itemKeluaranResponses
		indexBerikut int
		pesan        *pesanAliranResponses
		panggilan    []*panggilanAliranResponses
		// adaIsi menandai ada KONTEN JAWABAN yang benar-benar terbit
		// (teks, refusal, gambar, tool). Ia yang menjadi dasar gerbang
		// kekosongan — bukan byteKonten, yang juga menghitung
		// reasoning yang memang tidak diterbitkan permukaan ini:
		// aliran murni reasoning tanpa satu pun isi terbit bukan
		// jawaban, dan menutupnya completed ber-output kosong adalah
		// keberhasilan karangan.
		adaIsi bool
	)

	objekDasar := func(status string) objekResponses {
		return objekResponses{
			ID: respID, Object: "response", CreatedAt: dibuat,
			Status: status, Model: modelLaporan,
			Output: []itemKeluaranResponses{}, ParallelToolCalls: paralel,
			Metadata: pr.req.Metadata,
		}
	}

	// tandaiGagalTulis: penulisan ke klien putus = klien pergi (B-172):
	// berhenti diam, pencatatan tetap berjalan lewat defer finalisasi.
	// Ia mendelegasikan ke metode berpagar pada jejak (B-1291): kind
	// yang sudah terpasang oleh gagalDiTengah TIDAK ditimpa canceled.
	// Sebelumnya closure ini memanggil pasangKegagalanUpstream tanpa
	// syarat, sehingga aliran yang putus oleh upstream lalu gagal
	// menulis peristiwa error-nya tercatat 200/canceled — padahal
	// klien menerima response.failed dan B-1271 mensyaratkan kind
	// upstream-nya (502/stream_aborted) yang bertahan. Jalur
	// Chat/Anthropic memang sejak awal memakai metode berpagar ini.
	tandaiGagalTulis := func() {
		j.tandaiGagalTulis()
	}

	// kirim menulis satu peristiwa SSE Responses. sequence_number
	// disisipkan di sini, dari satu penghitung untuk seluruh aliran,
	// supaya monoton di SEMUA peristiwa termasuk yang disintesis saat
	// penutupan. false berarti tulisan gagal dan pemanggil harus berhenti.
	kirim := func(nama string, muat map[string]any) bool {
		muat["sequence_number"] = seq
		seq++
		buf, _ := json.Marshal(muat)
		if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", nama, buf); err != nil {
			tandaiGagalTulis()
			return false
		}
		if err := rc.Flush(); err != nil {
			tandaiGagalTulis()
			return false
		}
		return true
	}

	// finalisasiPemakaian menerapkan lantai pemakaian dari byte KONTEN
	// dan mencatatnya tepat satu kali (pola anthropicChatMengalir):
	// jalur sukses memanggilnya SEBELUM objek terminal disusun supaya
	// angka di objek terminal = angka tercatat; defer menjadi jaring
	// pengaman semua jalan keluar lain (gagal tengah, klien pergi).
	pemakaianFinal := false
	finalisasiPemakaian := func() {
		if pemakaianFinal {
			return
		}
		pemakaianFinal = true
		var sumber string
		usage, sumber = terapkanLantaiPemakaian(pr.req, usage, byteKonten)
		h.guard.CatatToken(r.Context(), pr.principal, pr.targets, int64(usage.TotalTokens))
		h.guard.CatatTokenKolomProvider(r.Context(), out.Candidate, int64(usage.TotalTokens))
		j.pasangPemakaian(usage, sumber)
	}
	defer finalisasiPemakaian()

	alokasiIndex := func() int {
		i := indexBerikut
		indexBerikut++
		for len(keluaran) <= i {
			keluaran = append(keluaran, itemKeluaranResponses{})
		}
		return i
	}

	// --- Item message & part ---

	bukaPesan := func() bool {
		pesan = &pesanAliranResponses{
			itemID:      idAcakResponses("msg_"),
			outputIndex: alokasiIndex(),
		}
		return kirim("response.output_item.added", map[string]any{
			"type": "response.output_item.added", "output_index": pesan.outputIndex,
			"item": map[string]any{
				"id": pesan.itemID, "type": "message", "role": "assistant",
				"status": "in_progress", "content": []any{},
			},
		})
	}

	// tutupPart menyelesaikan part yang sedang menerima delta:
	// peristiwa done khusus tipenya, lalu content_part.done berisi
	// part penuh.
	tutupPart := func() bool {
		p := pesan.partDelta
		if p == nil {
			return true
		}
		pesan.partDelta = nil
		p.selesai = true
		teks := p.teks.String()
		switch p.tipe {
		case "output_text":
			if !kirim("response.output_text.done", map[string]any{
				"type": "response.output_text.done", "item_id": pesan.itemID,
				"output_index": pesan.outputIndex, "content_index": p.index,
				"logprobs": []any{}, "text": teks,
			}) {
				return false
			}
		case "refusal":
			if !kirim("response.refusal.done", map[string]any{
				"type": "response.refusal.done", "item_id": pesan.itemID,
				"output_index": pesan.outputIndex, "content_index": p.index,
				"logprobs": []any{}, "refusal": teks,
			}) {
				return false
			}
		}
		return kirim("response.content_part.done", map[string]any{
			"type": "response.content_part.done", "item_id": pesan.itemID,
			"output_index": pesan.outputIndex, "content_index": p.index,
			"part": muatPartResponses(p),
		})
	}

	// pastikanPart menjamin ada part penerima delta bertipe diminta pada
	// item message (membuka item/part lebih dulu bila perlu); transisi
	// tipe menutup part yang terbuka.
	pastikanPart := func(tipe string) bool {
		if pesan == nil {
			if !bukaPesan() {
				return false
			}
		}
		if pesan.partDelta != nil && pesan.partDelta.tipe == tipe {
			return true
		}
		if !tutupPart() {
			return false
		}
		p := &partAliranResponses{tipe: tipe, index: len(pesan.parts)}
		pesan.parts = append(pesan.parts, p)
		pesan.partDelta = p
		return kirim("response.content_part.added", map[string]any{
			"type": "response.content_part.added", "item_id": pesan.itemID,
			"output_index": pesan.outputIndex, "content_index": p.index,
			"part": muatPartResponses(p),
		})
	}

	// terbitkanGambar menerbitkan satu part output_image utuh pada item
	// message: part added lalu done, tanpa delta (datanya tiba utuh
	// dalam satu peristiwa kanonik).
	terbitkanGambar := func(url string) bool {
		if pesan == nil {
			if !bukaPesan() {
				return false
			}
		}
		if !tutupPart() {
			return false
		}
		p := &partAliranResponses{tipe: "output_image", index: len(pesan.parts), gambar: url, selesai: true}
		pesan.parts = append(pesan.parts, p)
		if !kirim("response.content_part.added", map[string]any{
			"type": "response.content_part.added", "item_id": pesan.itemID,
			"output_index": pesan.outputIndex, "content_index": p.index,
			"part": muatPartResponses(p),
		}) {
			return false
		}
		return kirim("response.content_part.done", map[string]any{
			"type": "response.content_part.done", "item_id": pesan.itemID,
			"output_index": pesan.outputIndex, "content_index": p.index,
			"part": muatPartResponses(p),
		})
	}

	// tutupPesan menutup item message yang terbuka dan mencatatnya ke
	// keluaran terminal.
	tutupPesan := func() bool {
		if pesan == nil {
			return true
		}
		if !tutupPart() {
			return false
		}
		isi := make([]any, 0, len(pesan.parts))
		for _, p := range pesan.parts {
			isi = append(isi, muatPartResponses(p))
		}
		item := itemKeluaranResponses{
			Type: "message", ID: pesan.itemID, Role: "assistant",
			Status: "completed", Content: isi,
		}
		if !kirim("response.output_item.done", map[string]any{
			"type": "response.output_item.done", "output_index": pesan.outputIndex,
			"item": item,
		}) {
			return false
		}
		keluaran[pesan.outputIndex] = item
		pesan = nil
		return true
	}

	// --- Tool calls ---

	// cariPanggilan menyelesaikan satu potongan tool ke panggilan yang
	// sudah dialokasikan. Identitas dikunci pada ID (pelajaran
	// V-GW-19): potongan ber-ID dikenal hanya cocok dengan panggilan
	// ber-ID sama; potongan tanpa ID adalah lanjutan panggilan
	// terakhir untuk index kanoniknya. ID baru selalu panggilan baru.
	cariPanggilan := func(tc providers.ToolCall) *panggilanAliranResponses {
		if tc.ID != "" {
			for _, p := range panggilan {
				if p.callID == tc.ID {
					return p
				}
			}
			// ID belum dikenal: adopsi ke panggilan ber-ID tempaan
			// untuk index yang sama bila ada — potongan awal tanpa ID
			// dari adapter yang mengirim argumen lebih dulu tidak
			// boleh menjadi panggilan yatim yang argumennya hilang.
			for _, p := range panggilan {
				if p.idDitempa && p.indexKanonik == tc.Index && !p.diumumkan {
					p.callID = tc.ID
					p.idDitempa = false
					return p
				}
			}
			return nil
		}
		for i := len(panggilan) - 1; i >= 0; i-- {
			if panggilan[i].indexKanonik == tc.Index {
				return panggilan[i]
			}
		}
		return nil
	}

	// umumkanPanggilan menerbitkan output_item.added untuk satu
	// panggilan. Untuk tool function, argumen yang terakumulasi
	// sebelum pengumuman diterbitkan sebagai delta pertama tepat
	// sesudahnya (delta tidak sah sebelum added; argumen tidak boleh
	// hilang). Untuk tool custom tidak ada delta argumen sama sekali.
	umumkanPanggilan := func(p *panggilanAliranResponses) bool {
		p.diumumkan = true
		var item map[string]any
		if p.custom {
			item = map[string]any{
				"id": p.itemID, "type": "custom_tool_call", "call_id": p.callID,
				"name": p.namaTampil(), "input": "", "status": "in_progress",
			}
		} else {
			item = map[string]any{
				"id": p.itemID, "type": "function_call", "call_id": p.callID,
				"name": p.namaTampil(), "arguments": "", "status": "in_progress",
			}
		}
		if p.namespace != "" {
			item["namespace"] = p.namespace
		}
		if !kirim("response.output_item.added", map[string]any{
			"type": "response.output_item.added", "output_index": p.outputIndex, "item": item,
		}) {
			return false
		}
		if !p.custom && p.argumen.Len() > p.argumenTerkirim {
			sisa := p.argumen.String()[p.argumenTerkirim:]
			p.argumenTerkirim = p.argumen.Len()
			return kirim("response.function_call_arguments.delta", map[string]any{
				"type": "response.function_call_arguments.delta", "item_id": p.itemID,
				"output_index": p.outputIndex, "delta": sisa,
			})
		}
		return true
	}

	// tutupPanggilan menyelesaikan satu panggilan di akhir aliran.
	tutupPanggilan := func(p *panggilanAliranResponses) bool {
		if p.selesai {
			return true
		}
		p.selesai = true
		if !p.diumumkan {
			// Nama tidak pernah tiba sampai aliran berakhir: panggilan
			// tetap diumumkan apa adanya daripada digugurkan senyap.
			if !umumkanPanggilan(p) {
				return false
			}
		}
		args := p.argumen.String()
		if p.custom {
			// Argumen custom DITAHAN selama aliran (keputusan referensi
			// terverifikasi): fragmen JSON pembungkus {"input": ...}
			// tidak boleh bocor mentah ke klien. Di titik tutup ini ia
			// diurai sekali, lalu diterbitkan sebagai satu delta + done.
			masukan := uraikanInputCustomResponses(args)
			if !kirim("response.custom_tool_call_input.delta", map[string]any{
				"type": "response.custom_tool_call_input.delta", "item_id": p.itemID,
				"output_index": p.outputIndex, "delta": masukan,
			}) {
				return false
			}
			if !kirim("response.custom_tool_call_input.done", map[string]any{
				"type": "response.custom_tool_call_input.done", "item_id": p.itemID,
				"output_index": p.outputIndex, "input": masukan,
			}) {
				return false
			}
			item := itemKeluaranResponses{
				Type: "custom_tool_call", ID: p.itemID, CallID: p.callID,
				Name: p.namaTampil(), Namespace: p.namespace, Input: masukan, Status: "completed",
			}
			if !kirim("response.output_item.done", map[string]any{
				"type": "response.output_item.done", "output_index": p.outputIndex, "item": item,
			}) {
				return false
			}
			keluaran[p.outputIndex] = item
			return true
		}
		if !kirim("response.function_call_arguments.done", map[string]any{
			"type": "response.function_call_arguments.done", "item_id": p.itemID,
			"output_index": p.outputIndex, "name": p.namaTampil(), "arguments": args,
		}) {
			return false
		}
		item := itemKeluaranResponses{
			Type: "function_call", ID: p.itemID, CallID: p.callID,
			Name: p.namaTampil(), Namespace: p.namespace, Arguments: args, Status: "completed",
		}
		if !kirim("response.output_item.done", map[string]any{
			"type": "response.output_item.done", "output_index": p.outputIndex, "item": item,
		}) {
			return false
		}
		keluaran[p.outputIndex] = item
		return true
	}

	// gagalDiTengah menutup aliran sebagai kegagalan SESUDAH header
	// 200 terkirim: item yang terbuka TIDAK ditutup dengan done palsu,
	// tidak ada completed yang difabrikasi — klien menerima peristiwa
	// error lalu tepat satu terminal response.failed yang membawa ID
	// respons yang sedang berjalan, dan baris requests tercatat gagal
	// (V-GW-47). Item yang sudah selesai sebelum kegagalan tetap
	// dilaporkan pada objek failed: mereka nyata terjadi.
	gagalDiTengah := func(perr *providers.Error) {
		j.pasangKegagalanUpstream(perr)
		_, _, kode, pesanGalat := httpUntuk(perr)
		_ = kirim("error", map[string]any{
			"type": "error", "code": kode, "message": pesanGalat, "param": nil,
		})
		finalisasiPemakaian()
		obj := objekDasar("failed")
		obj.Error = map[string]any{"code": kode, "message": pesanGalat}
		obj.Output = potongKeluaranResponses(keluaran)
		if usage.TotalTokens > 0 || usage.InputTokens > 0 || usage.OutputTokens > 0 {
			obj.Usage = &pemakaianResponses{
				InputTokens: usage.InputTokens, OutputTokens: usage.OutputTokens,
				TotalTokens: usage.TotalTokens,
			}
		}
		_ = kirim("response.failed", muatObjekResponses("response.failed", obj))
	}

	// Peristiwa pembuka diterbitkan segera, sebelum peristiwa konten
	// pertama: ID respons yang sama dipakai seluruh aliran termasuk
	// objek terminal.
	{
		obj := objekDasar("in_progress")
		if !kirim("response.created", muatObjekResponses("response.created", obj)) {
			return
		}
		if !kirim("response.in_progress", muatObjekResponses("response.in_progress", obj)) {
			return
		}
	}

	// Loop baca peristiwa kanonik.
	for {
		ev, err := out.Value.Recv()
		if err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			gagalDiTengah(providers.AsError(err))
			return
		}

		if ev.Usage != nil {
			usage = *ev.Usage
		}
		if ev.FinishReason != "" {
			finish = ev.FinishReason
		}

		// Penalaran: TIDAK diterbitkan (keputusan subset di kepala
		// bagian ini). Bytenya tetap konten untuk lantai pemakaian,
		// persis perlakuan permukaan chat.
		if ev.ReasoningDelta != "" {
			byteKonten += int64(len(ev.ReasoningDelta))
		}

		// Teks jawaban: Delta adalah teks biasa; AudioTranscriptDelta
		// adalah teks keluaran juga (encoder non-streaming
		// menerbitkannya sebagai part output_text — sejajarkan).
		teksDelta := ev.Delta + ev.AudioTranscriptDelta
		if teksDelta != "" {
			byteKonten += int64(len(teksDelta))
			adaIsi = true
			if !pastikanPart("output_text") {
				return
			}
			pesan.partDelta.teks.WriteString(teksDelta)
			if !kirim("response.output_text.delta", map[string]any{
				"type": "response.output_text.delta", "item_id": pesan.itemID,
				"output_index": pesan.outputIndex, "content_index": pesan.partDelta.index,
				"logprobs": []any{}, "delta": teksDelta,
			}) {
				return
			}
			j.tandaiTTFT()
		}

		// Penolakan model adalah part-nya sendiri di dialek ini
		// (sejajar part refusal pada encoder non-streaming, B-213).
		if ev.RefusalDelta != "" {
			byteKonten += int64(len(ev.RefusalDelta))
			adaIsi = true
			if !pastikanPart("refusal") {
				return
			}
			pesan.partDelta.teks.WriteString(ev.RefusalDelta)
			if !kirim("response.refusal.delta", map[string]any{
				"type": "response.refusal.delta", "item_id": pesan.itemID,
				"output_index": pesan.outputIndex, "content_index": pesan.partDelta.index,
				"logprobs": []any{}, "delta": ev.RefusalDelta,
			}) {
				return
			}
			j.tandaiTTFT()
		}

		// Part non-teks (B-211): gambar tiba utuh dalam satu peristiwa.
		// Teks TIDAK diambil dari ev.Parts — ia sudah mengalir lewat
		// Delta dan mengambilnya dari dua tempat akan menggandakannya.
		for _, part := range ev.Parts {
			if part.Type != providers.PartTypeImageURL || part.ImageURL == nil {
				continue
			}
			adaIsi = true
			if !terbitkanGambar(part.ImageURL.URL) {
				return
			}
			j.tandaiTTFT()
		}

		// Potongan tool: teks yang sedang terbuka ditutup lebih dulu
		// bila tool pertama sesudahnya tiba — satu-satunya item yang
		// wajib tunggal adalah item message; item tool justru boleh
		// banyak yang terbuka bersamaan (tool paralel), karena delta
		// mereka dirutekan per item_id, dan menutup paksa tool yang
		// potongannya masih akan datang akan merusak argumennya.
		for _, tc := range ev.ToolCalls {
			if pesan != nil {
				if !tutupPesan() {
					return
				}
			}
			p := cariPanggilan(tc)
			if p == nil {
				adaIsi = true
				p = &panggilanAliranResponses{
					indexKanonik: tc.Index,
					outputIndex:  alokasiIndex(),
				}
				if tc.ID != "" {
					p.callID = tc.ID
				} else {
					// Tempa ID stabil dari urutan alokasi mesin.
					p.callID = fmt.Sprintf("call_%d", len(panggilan)+1)
					p.idDitempa = true
				}
				panggilan = append(panggilan, p)
			}
			// Jenis tool (dan awalan item id-nya) baru pasti sesudah
			// nama pertama tiba: di titik itulah custom-nya diputuskan
			// dari daftar deklarasi permintaan.
			if tc.Function.Name != "" && p.nama == "" {
				p.nama = tc.Function.Name
				p.custom = pr.req.CustomTools[p.nama]
				if asal, ok := pr.req.ToolNamespaces[p.nama]; ok {
					p.namespace, p.namaAsli = asal.Namespace, asal.Nama
				}
				if p.custom {
					p.itemID = idAcakResponses("ctc_")
				} else {
					p.itemID = idAcakResponses("fc_")
				}
			}
			if tc.Function.Arguments != "" {
				byteKonten += int64(len(tc.Function.Arguments))
				p.argumen.WriteString(tc.Function.Arguments)
			}
			if !p.diumumkan && p.nama != "" {
				if !umumkanPanggilan(p) {
					return
				}
			} else if p.diumumkan && !p.custom && tc.Function.Arguments != "" {
				p.argumenTerkirim = p.argumen.Len()
				if !kirim("response.function_call_arguments.delta", map[string]any{
					"type": "response.function_call_arguments.delta", "item_id": p.itemID,
					"output_index": p.outputIndex, "delta": tc.Function.Arguments,
				}) {
					return
				}
			}
			if tc.Function.Arguments != "" || tc.Function.Name != "" {
				j.tandaiTTFT()
			}
		}
	}

	// Aliran berakhir (EOF bersih). Gerbang kekosongan B-301: tidak
	// ada isi terbit sama sekali bukan jawaban — menutupnya sebagai
	// completed mengarang keberhasilan. Finish content_filter
	// dikecualikan (kekosongannya sah, sejajar B-261/B-298).
	if !adaIsi && finish != providers.FinishContentFilter {
		gagalDiTengah(&providers.Error{
			Kind:    providers.ErrKindServer,
			Message: "upstream menutup aliran tanpa menghasilkan konten",
		})
		return
	}

	// Tutup semua item yang terbuka: pesan lebih dulu (ia selalu
	// ditutup sebelum tool dibuka, jadi di sini hanya sisa akhir),
	// lalu panggilan menurut urutan alokasinya.
	if !tutupPesan() {
		return
	}
	for _, p := range panggilan {
		if !tutupPanggilan(p) {
			return
		}
	}

	// Finalisasi SEBELUM objek terminal disusun: angka di terminal
	// adalah angka tercatat.
	finalisasiPemakaian()

	// Status terminal mengikuti pemetaan finish yang sama persis
	// dengan encoder non-streaming (kodekanResponsResponses):
	// completed hanya untuk kosakata tuntas; sisanya incomplete
	// dengan alasannya.
	status, alasanBelum := statusTerminalResponses(finish)
	obj := objekDasar(status)
	if alasanBelum != "" {
		obj.IncompleteDetails = map[string]any{"reason": alasanBelum}
	}
	obj.Output = potongKeluaranResponses(keluaran)
	if usage.TotalTokens > 0 || usage.InputTokens > 0 || usage.OutputTokens > 0 {
		obj.Usage = &pemakaianResponses{
			InputTokens: usage.InputTokens, OutputTokens: usage.OutputTokens,
			TotalTokens: usage.TotalTokens,
		}
	}
	if status == "completed" {
		_ = kirim("response.completed", muatObjekResponses("response.completed", obj))
	} else {
		_ = kirim("response.incomplete", muatObjekResponses("response.incomplete", obj))
	}
}

// muatObjekResponses membungkus objek response ke dalam muatan
// peristiwa yang membawanya (created/in_progress/completed/
// incomplete/failed): protokol menaruh objek di field "response",
// bukan datar di level peristiwa — klien ketat membaca dari sana.
func muatObjekResponses(tipe string, obj objekResponses) map[string]any {
	buf, _ := json.Marshal(obj)
	return map[string]any{
		"type":     tipe,
		"response": json.RawMessage(buf),
	}
}

// muatPartResponses menyusun bentuk part pada peristiwa dan objek
// terminal dari keadaan part aliran.
func muatPartResponses(p *partAliranResponses) map[string]any {
	switch p.tipe {
	case "refusal":
		return map[string]any{"type": "refusal", "refusal": p.teks.String()}
	case "output_image":
		return map[string]any{"type": "output_image", "image_url": p.gambar}
	default:
		return map[string]any{
			"type": "output_text", "text": p.teks.String(),
			"annotations": []string{},
		}
	}
}

// potongKeluaranResponses membuang slot item yang tidak pernah selesai
// dari daftar keluaran terindeks.
func potongKeluaranResponses(keluaran []itemKeluaranResponses) []itemKeluaranResponses {
	hasil := make([]itemKeluaranResponses, 0, len(keluaran))
	for _, it := range keluaran {
		if it.Type != "" {
			hasil = append(hasil, it)
		}
	}
	if hasil == nil {
		return []itemKeluaranResponses{}
	}
	return hasil
}

// statusTerminalResponses memetakan finish reason kanonik ke status
// objek response + alasan incomplete — tabel yang sama dengan
// kodekanResponsResponses, dipakai bersama oleh jalur streaming.
func statusTerminalResponses(finish string) (status, alasan string) {
	switch finish {
	case providers.FinishLength:
		return "incomplete", "max_output_tokens"
	case providers.FinishPauseTurn:
		return "incomplete", "pause_turn"
	case providers.FinishContentFilter:
		return "incomplete", "content_filter"
	case providers.FinishStop, providers.FinishToolCalls,
		providers.FinishStopSequence, "":
		return "completed", ""
	default:
		return "incomplete", finish
	}
}

// uraikanInputCustomResponses mengurai argumen function kanonik milik
// tool custom menjadi teks bebasnya: bentuk sahnya {"input": "..."}
// (skema yang diberikan gateway sendiri ke model); JSON string polos
// dipakai apa adanya; selain itu argumen diteruskan mentah — model
// yang menulis teks bebas langsung tidak boleh kehilangan panggilannya
// hanya karena tidak mematuhi pembungkus.
func uraikanInputCustomResponses(args string) string {
	var obj struct {
		Input *string `json:"input"`
	}
	if err := json.Unmarshal([]byte(args), &obj); err == nil && obj.Input != nil {
		return *obj.Input
	}
	var s string
	if err := json.Unmarshal([]byte(args), &s); err == nil {
		return s
	}
	return args
}
