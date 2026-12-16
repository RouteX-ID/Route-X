package gateway

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/NexGen-X/Route-X/internal/apikey"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/providers"
)

type anthropicBlock struct {
	Type      string                     `json:"type"`
	Text      string                     `json:"text,omitempty"`
	Thinking  string                     `json:"thinking,omitempty"`
	Signature providers.SignatureToleran `json:"signature,omitempty"`
	Source    *anthropicImage            `json:"source,omitempty"`
	ID        string                     `json:"id,omitempty"`
	Name      string                     `json:"name,omitempty"`
	Input     json.RawMessage            `json:"input,omitempty"`
	ToolUseID string                     `json:"tool_use_id,omitempty"`
	Content   json.RawMessage            `json:"content,omitempty"`
	// IsError hanya bermakna pada block tool_result.
	IsError bool `json:"is_error,omitempty"`
}

// anthropicImage adalah sumber block image maupun document. Keduanya berbagi
// bentuk: base64 (media_type + data), url, teks polos (data, hanya document),
// atau daftar block (content, hanya document).
type anthropicImage struct {
	Type      string           `json:"type"`
	MediaType string           `json:"media_type,omitempty"`
	Data      string           `json:"data,omitempty"`
	URL       string           `json:"url,omitempty"`
	Content   []anthropicBlock `json:"content,omitempty"`
}

type anthropicMsg struct {
	Role    string          `json:"role"`
	Content json.RawMessage `json:"content"`
}

type anthropicTool struct {
	Name        string          `json:"name"`
	Description string          `json:"description,omitempty"`
	InputSchema json.RawMessage `json:"input_schema"`
}

type anthropicRequest struct {
	Model     string          `json:"model"`
	Messages  []anthropicMsg  `json:"messages"`
	System    json.RawMessage `json:"system,omitempty"`
	MaxTokens *int            `json:"max_tokens"`
	Stream    bool            `json:"stream,omitempty"`
	// Temperature, TopP, dan TopK adalah parameter sampling. Ketiganya wajib
	// terbawa ke bentuk kanonik: menguraikannya lalu membuangnya berarti
	// permintaan dijalankan dengan parameter yang BUKAN parameter pengirimnya
	// (audit3 V-GW-17).
	Temperature   *float64           `json:"temperature,omitempty"`
	TopP          *float64           `json:"top_p,omitempty"`
	TopK          *int               `json:"top_k,omitempty"`
	StopSequences []string           `json:"stop_sequences,omitempty"`
	Tools         []anthropicTool    `json:"tools,omitempty"`
	ToolChoice    json.RawMessage    `json:"tool_choice,omitempty"`
	Thinking      *anthropicThinking `json:"thinking,omitempty"`
	Metadata      *anthropicMetadata `json:"metadata,omitempty"`
}

// anthropicThinking adalah parameter extended thinking pada body /v1/messages.
//
// Sub-field selain type/budget_tokens (mis. "display" dari klien modern)
// TIDAK dibuang saat decode (B-137): UnmarshalJSON mempertahankannya mentah
// di Extra agar adapter Anthropic dapat meneruskannya setia ke upstream
// Anthropic. Untuk upstream non-Anthropic seluruh thinking memang dibuang
// secara terdokumentasi (B-096) — Extra mengikuti nasib yang sama.
type anthropicThinking struct {
	Type         string                     `json:"type"`
	BudgetTokens int                        `json:"budget_tokens,omitempty"`
	Extra        map[string]json.RawMessage `json:"-"`
}

// UnmarshalJSON mengurai type/budget_tokens dan menyimpan sub-field lain
// apa adanya di Extra.
func (t *anthropicThinking) UnmarshalJSON(data []byte) error {
	type alias anthropicThinking
	var a alias
	if err := json.Unmarshal(data, &a); err != nil {
		return err
	}
	var mentah map[string]json.RawMessage
	if err := json.Unmarshal(data, &mentah); err != nil {
		return err
	}
	delete(mentah, "type")
	delete(mentah, "budget_tokens")
	*t = anthropicThinking(a)
	if len(mentah) > 0 {
		t.Extra = mentah
	}
	return nil
}

// anthropicMetadata adalah block metadata pada body /v1/messages.
type anthropicMetadata struct {
	UserID string `json:"user_id,omitempty"`
}

// Penulis envelope Anthropic tinggal di httpx sejak B-1519
// (httpx.WriteAnthropicError), supaya middleware apikey — yang tidak
// boleh mengimpor gateway — memakai bentuk kawat yang persis sama.
// Fungsi-fungsi di bawah ini hanya pembungkus tipis ke penulis bersama
// itu; bentuk envelope Anthropic tidak boleh punya salinan kedua.

func writeAnthropicError(w http.ResponseWriter, status int, errType string, message string) {
	httpx.WriteAnthropicError(w, status, errType, message)
}

// writeAnthropicErrorBerkode menulis error ber-envelope Anthropic yang juga
// membawa kode mesin gateway, untuk penolakan yang dibedakan pemanggil
// secara programatik (mis. dokumen PDF tanpa kandidat Anthropic).
func writeAnthropicErrorBerkode(w http.ResponseWriter, status int, errType, code, message string) {
	httpx.WriteAnthropicErrorBerkode(w, status, errType, code, message)
}

// pasangRetryAfterAnthropic memasang header Retry-After dengan aturan yang
// PERSIS sama seperti penulis kegagalan permukaan OpenAI (tulisKegagalan di
// errors_http.go, B-799): header hanya terpasang bila jeda diketahui
// (jeda > 0) DAN statusnya memang berarti "coba lagi nanti" (429/503).
// Jeda yang tidak diketahui gateway tidak pernah dikarang menjadi header,
// dan nilai diformat retryAfterHeader yang sama supaya semantik detiknya
// identik antarpermukaan.
func pasangRetryAfterAnthropic(w http.ResponseWriter, status int, jeda time.Duration) {
	if jeda > 0 && (status == http.StatusTooManyRequests || status == http.StatusServiceUnavailable) {
		w.Header().Set("Retry-After", retryAfterHeader(jeda))
	}
}

// writeAnthropicErrorBerjeda adalah writeAnthropicError yang juga memasang
// Retry-After dari jeda yang SUDAH dihitung jalur gateway — RetryAfter pada
// galat akhir eksekusi (kunci kuota P1-d, 429 upstream). Envelope-nya sama
// persis dengan writeAnthropicError; yang bertambah hanya headernya.
// Hanya boleh dipanggil sebelum satu byte pun respons terkirim.
func writeAnthropicErrorBerjeda(w http.ResponseWriter, status int, errType, message string, jeda time.Duration) {
	pasangRetryAfterAnthropic(w, status, jeda)
	writeAnthropicError(w, status, errType, message)
}

// writeAnthropicErrorBerkodeBerjeda adalah gabungan keduanya: envelope
// Anthropic berkode mesin dengan header Retry-After beraturan B-799.
// Dipakai titik akhir eksekusi (pra-aliran) supaya kegagalan upstream
// di permukaan ini membawa kode yang sama dengan yang ditulis
// tulisKegagalan di permukaan OpenAI (Putaran #44, D-K4) — sebelumnya
// kode itu dibuang dan semua kegagalan hulu runtuh ke type saja.
func writeAnthropicErrorBerkodeBerjeda(w http.ResponseWriter, status int, errType, code, message string, jeda time.Duration) {
	pasangRetryAfterAnthropic(w, status, jeda)
	writeAnthropicErrorBerkode(w, status, errType, code, message)
}

// tulisPenolakanAnthropic menulis satu Rejection ber-envelope Anthropic
// dengan kontrak header yang sama seperti Rejection.Tulis di permukaan
// OpenAI: header tambahan penolakan (Headers, mis. X-RateLimit-*) diteruskan
// dan Retry-After dipasang bila penolakannya membawanya. Sebelum B-799
// titik-titik Rejection di permukaan ini menulis status/type/pesan saja,
// jadi jeda penolakan batas laju (429) hilang khusus di permukaan ini.
// Bentuk envelope tidak berubah: kode mesin Rejection tetap tidak ditulis,
// sama seperti perilaku titik-titik ini sebelumnya.
//
// Putaran #44 (B-K5): TYPE tidak lagi diteruskan mentah dari Rejection
// (kosakata bersama guard), melainkan dipetakan ulang lewat
// tipeErrorAnthropic(status, code) — pemeta yang sama dengan tahap
// persiapan. Sebelumnya penolakan yang sama ber-type berbeda menurut
// fasenya: anggaran 402 terbit api_error dari tier fallback tetapi
// billing_error dari persiapan; ukuran 413 terbit invalid_request_error
// dari penyaring jawaban tetapi request_too_large dari persiapan.
func tulisPenolakanAnthropic(w http.ResponseWriter, j *jejak, rj *Rejection) {
	// BE-09 (issue #49): envelope Anthropic tidak membawa kode mesin,
	// jadi kode penolakan disimpan di jejak agar pencatatan selesai()
	// setara dengan permukaan OpenAI.
	if j != nil {
		j.pasangKodeKesalahan(rj.Code)
	}
	if rj.Headers != nil {
		rj.Headers(w)
	}
	if rj.RetryAfter > 0 {
		w.Header().Set("Retry-After", retryAfterHeader(rj.RetryAfter))
	}
	writeAnthropicError(w, rj.Status, tipeErrorAnthropic(rj.Status, rj.Code), rj.Message)
}

func randomMsgID() string {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return "msg_" + hex.EncodeToString(b)
}

// partGambarAnthropic mengubah satu block image Anthropic menjadi bagian
// gambar kanonik: sumber URL dipakai apa adanya, sumber base64 dibungkus
// menjadi data URL (media_type kosong dianggap image/jpeg, mengikuti
// bawaan permukaan ini). ok=false bila block tidak membawa sumber yang
// bisa dipakai.
func partGambarAnthropic(b anthropicBlock) (providers.ContentPart, bool) {
	if b.Source == nil {
		return providers.ContentPart{}, false
	}
	url := b.Source.URL
	if url == "" && b.Source.Data != "" {
		mediaType := b.Source.MediaType
		if mediaType == "" {
			mediaType = "image/jpeg"
		}
		url = "data:" + mediaType + ";base64," + b.Source.Data
	}
	if url == "" {
		return providers.ContentPart{}, false
	}
	return providers.ContentPart{
		Type:     providers.PartTypeImageURL,
		ImageURL: &providers.ImageURL{URL: url},
	}, true
}

// uraikanHasilTool mengurai content satu block tool_result menjadi bentuk
// kanonik pesan tool. Hasil teks saja dikembalikan sebagai string
// (perilaku historis). Bila daftar block memuat gambar, gambarnya dipanen
// menjadi Parts multimodal dalam urutan block-nya — membuangnya senyap
// membuat model menjawab tentang gambar yang tidak pernah ia terima,
// padahal arah keluar kedua adapter meneruskan gambar hasil tool
// (B-429; B-1308 menutup arah decode-nya). Block selain teks/gambar
// tetap diabaikan, sama seperti sebelum B-1308. Gambar yang sumbernya
// tidak bisa dipakai adalah ERROR, bukan block yang dilewati: membuangnya
// senyap adalah kehilangan data di decode yang sama (B-1390).
func uraikanHasilTool(raw json.RawMessage) (string, []providers.ContentPart, error) {
	if len(raw) == 0 {
		return "", nil, nil
	}
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		return s, nil, nil
	}
	var blocks []anthropicBlock
	if err := json.Unmarshal(raw, &blocks); err != nil {
		return string(raw), nil, nil
	}
	var teks []string
	var parts []providers.ContentPart
	adaGambar := false
	for _, b := range blocks {
		switch b.Type {
		case "text":
			if b.Text != "" {
				teks = append(teks, b.Text)
				parts = append(parts, providers.ContentPart{Type: providers.PartTypeText, Text: b.Text})
			}
		case "image":
			part, ok := partGambarAnthropic(b)
			if !ok {
				return "", nil, fmt.Errorf("block image di dalam tool_result tanpa sumber yang bisa dipakai tidak bisa diterjemahkan")
			}
			parts = append(parts, part)
			adaGambar = true
		}
	}
	if !adaGambar {
		return strings.Join(teks, "\n"), nil, nil
	}
	return "", parts, nil
}

// mengandungDokumenPDF melaporkan apakah permintaan kanonik ini memuat
// satu pun bagian dokumen biner (PDF base64).
func mengandungDokumenPDF(req *providers.ChatRequest) bool {
	if req == nil {
		return false
	}
	for i := range req.Messages {
		for _, p := range req.Messages[i].Parts {
			if p.Type == providers.PartTypeDocument && p.Document != nil {
				return true
			}
		}
	}
	return false
}

// kandidatAnthropicSaja menyaring kandidat ke provider berkind Anthropic
// saja, mempertahankan urutan routing aslinya.
func kandidatAnthropicSaja(cands []*upstream.RouteCandidate) []*upstream.RouteCandidate {
	out := make([]*upstream.RouteCandidate, 0, len(cands))
	for _, c := range cands {
		if c.Kind == providers.KindAnthropic {
			out = append(out, c)
		}
	}
	return out
}

// AnthropicMessages melayani POST /v1/messages untuk Anthropic Messages API (Claude Code, dll).
func (h *Handlers) AnthropicMessages(w http.ResponseWriter, r *http.Request) {
	h.pasangMemoBatas(r)
	j, w := h.mulaiJejak(w, r)
	var prTahan *persiapan // W-4, lihat ChatCompletions
	defer func() { prTahan.lepasTahan() }()
	defer j.selesai(r.Context())

	// Penolakan pra-upstream mengembalikan kuota Limit() (audit3 V-AB-17).
	jaga := h.jagaKuotaPraUpstream(r)
	defer jaga.tutup()

	// Persiapan berjalan di atas penangkap: penolakannya ditulis ulang
	// ber-envelope Anthropic, bukan OpenAI (audit3 V-GW-29).
	tangkap := penangkapBaru()
	body, ok := h.bacaBody(tangkap, r)
	if !ok {
		teruskanSebagaiErrorAnthropic(w, j, tangkap)
		return
	}

	req, err := DecodeAnthropicMessagesRequest(body)
	if err != nil {
		// Penolakan decode tetap mencatat stream yang diminta (B-1268).
		j.pasangStream(streamDimintaDariBody(body))
		// BE-09 lanjutan (temuan Neon ronde 1 PR #51): kode ikut
		// disimpan di jejak, sejajar jalur OpenAI (siapkanChat
		// mengirim CodeInvalidRequest untuk kegagalan yang sama).
		j.pasangKodeKesalahan(httpx.CodeInvalidRequest)
		writeAnthropicError(w, http.StatusBadRequest, httpx.ErrTypeInvalidRequest, err.Error())
		return
	}

	pr, ok := h.siapkanChatParsed(tangkap, r, req, body, j)
	if !ok {
		teruskanSebagaiErrorAnthropic(w, j, tangkap)
		return
	}
	prTahan = pr // W-4

	// Dokumen PDF hanya bisa diteruskan utuh oleh upstream Anthropic; dialek
	// lain tidak punya padanannya di gateway ini. Kandidat dibatasi ke
	// Anthropic SEBELUM eksekusi — bukan sesudah pemenang diketahui — supaya
	// PDF tidak pernah terkirim ke upstream yang akan membuangnya, dan
	// penolakannya terjadi sebelum satu byte pun menyentuh jaringan
	// (Batch C2). Penyaringan yang sama berlaku di jalur fallback tier
	// (siapkanTierFallback).
	if mengandungDokumenPDF(pr.req) {
		anthropic := kandidatAnthropicSaja(pr.plan.Candidates)
		if len(anthropic) == 0 {
			writeAnthropicErrorBerkode(w, http.StatusBadRequest, httpx.ErrTypeInvalidRequest,
				"unsupported_document_upstream",
				"dokumen PDF hanya bisa dilayani provider Anthropic, dan tidak ada kandidat Anthropic yang tersedia untuk model ini")
			return
		}
		pr.plan.Candidates = anthropic
	}
	jaga.lolos()

	if pr.req.Stream {
		h.anthropicChatMengalir(w, r, pr, j)
		return
	}
	h.anthropicChatSekali(w, r, pr, j)
}

// AnthropicCountTokens melayani POST /v1/messages/count_tokens.
//
// Endpoint ini bagian dari kontrak Messages API — klien resmi (Claude Code)
// memanggilnya untuk menaksir konteks sebelum mengirim. Sebelumnya rute ini
// tidak terdaftar sama sekali dan menjawab 404 (audit3 V-GW-29). Penghitungnya
// EstimateTokens yang sama dengan yang dipakai persiapan routing: sebuah
// TAKSIRAN, sama seperti yang dijanjikan nama endpoint-nya, dan model yang
// tidak dikenal tetap ditolak — menghitung token untuk model hantu hanya
// mengarang angka.
//
// Dua koreksi B-170: rutenya tinggal di luar grup pembatas laju (lihat
// Routes — ia tidak menyentuh upstream, jadi tidak boleh membakar kuota
// laju key), dan izin model pada key diperiksa seperti jalur chat.
func (h *Handlers) AnthropicCountTokens(w http.ResponseWriter, r *http.Request) {
	tangkap := penangkapBaru()
	body, ok := h.bacaBody(tangkap, r)
	if !ok {
		teruskanSebagaiErrorAnthropic(w, nil, tangkap)
		return
	}
	req, err := decodeAnthropicMessagesRequest(body, false)
	if err != nil {
		writeAnthropicError(w, http.StatusBadRequest, httpx.ErrTypeInvalidRequest, err.Error())
		return
	}
	model, ok := h.selesaikanModel(tangkap, r, req.Model)
	if !ok {
		teruskanSebagaiErrorAnthropic(w, nil, tangkap)
		return
	}
	// Izin model diperiksa persis seperti jalur chat (B-170): endpoint ini
	// luput sebelumnya karena dianggap remeh, sehingga key yang dibatasi
	// model tetap bisa memastikan model terlarangnya ada beserta taksiran
	// tokennya. Penolakan ditulis ke penangkap supaya envelope-nya tetap
	// Anthropic, sama seperti penolakan resolusi di atas.
	p, _ := apikey.PrincipalFrom(r.Context())
	if !h.izinModel(tangkap, r, p, model) {
		teruskanSebagaiErrorAnthropic(w, nil, tangkap)
		return
	}
	w.Header().Set("anthropic-version", "2023-06-01")
	_ = httpx.JSON(w, http.StatusOK, map[string]any{
		"input_tokens": EstimateTokens(req).InputTokens,
	})
}
