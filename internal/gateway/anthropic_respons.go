package gateway

import (
	"bytes"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/NexGen-X/Route-X/internal/providers"
)

type anthropicResponseContentBlock struct {
	Type      string          `json:"type"`
	Text      string          `json:"text,omitempty"`
	Thinking  string          `json:"thinking,omitempty"`
	Signature string          `json:"signature,omitempty"`
	Source    *anthropicImage `json:"source,omitempty"`
	ID        string          `json:"id,omitempty"`
	Name      string          `json:"name,omitempty"`
	Input     json.RawMessage `json:"input,omitempty"`
}

// usageAnthropicDariKanonik mengubah usage kanonik menjadi bentuk spec
// Anthropic.
//
// Bentuk kanonik bersarang gaya OpenAI: InputTokens MEMUAT token cache, dan
// CachedInputTokens/CacheCreationInputTokens adalah bagiannya. Spec Anthropic
// sebaliknya: input_tokens adalah token input segar SAJA, dan token cache
// dilaporkan pada fieldnya sendiri. Menyalin InputTokens apa adanya membuat
// klien yang patuh spec menghitung token cache dua kali, dan tidak melaporkan
// cache_creation sama sekali mengubur angka yang benar-benar ditagih
// (audit3 V-GW-26).
func usageAnthropicDariKanonik(u providers.Usage) anthropicUsage {
	masuk := u.InputTokens - u.CachedInputTokens - u.CacheCreationInputTokens
	if masuk < 0 {
		masuk = 0
	}
	out := anthropicUsage{
		InputTokens:              masuk,
		OutputTokens:             u.OutputTokens,
		CacheCreationInputTokens: u.CacheCreationInputTokens,
		CacheReadInputTokens:     u.CachedInputTokens,
	}
	// Rincian TTL tulis cache diteruskan bila kanonik membawanya, persis
	// bentuk objek cache_creation pada spec Anthropic; tanpa rincian field
	// ini hilang (omitempty), bukan objek bernol yang menyiratkan upstream
	// melaporkannya.
	if u.CacheCreation1hInputTokens > 0 || u.CacheCreation5mInputTokens > 0 {
		out.CacheCreation = &anthropicCacheCreation{
			Ephemeral1hInputTokens: u.CacheCreation1hInputTokens,
			Ephemeral5mInputTokens: u.CacheCreation5mInputTokens,
		}
	}
	return out
}

// blokGambarDariPart mengubah satu bagian gambar kanonik menjadi block image
// Anthropic, membongkar data URI kembali ke sumber base64-nya.
func blokGambarDariPart(part providers.ContentPart) (anthropicResponseContentBlock, bool) {
	if part.ImageURL == nil || part.ImageURL.URL == "" {
		return anthropicResponseContentBlock{}, false
	}
	url := part.ImageURL.URL
	if strings.HasPrefix(url, "data:") {
		meta, data, ditemukan := strings.Cut(url[len("data:"):], ",")
		if ditemukan && strings.HasSuffix(meta, ";base64") {
			mediaType := strings.TrimSuffix(meta, ";base64")
			if i := strings.IndexByte(mediaType, ';'); i >= 0 {
				mediaType = mediaType[:i]
			}
			return anthropicResponseContentBlock{
				Type:   "image",
				Source: &anthropicImage{Type: "base64", MediaType: mediaType, Data: data},
			}, true
		}
	}
	return anthropicResponseContentBlock{
		Type:   "image",
		Source: &anthropicImage{Type: "url", URL: url},
	}, true
}

// blokDokumenDariPart menerjemahkan satu part dokumen kanonik menjadi
// block document Messages (B-1432). Document kanonik hanya membawa
// sumber base64 (PDF), jadi block-nya selalu bersumber base64 dengan
// media_type dan data apa adanya — bentuk yang sama dengan yang
// diteruskan adapter Anthropic pada arah respons (B-1404). Part tanpa
// Document atau dengan Data kosong tidak dirender, sejajar
// blokGambarDariPart dan penjaga adapter yang sama.
func blokDokumenDariPart(part providers.ContentPart) (anthropicResponseContentBlock, bool) {
	if part.Document == nil || part.Document.Data == "" {
		return anthropicResponseContentBlock{}, false
	}
	return anthropicResponseContentBlock{
		Type:   "document",
		Source: &anthropicImage{Type: "base64", MediaType: part.Document.MediaType, Data: part.Document.Data},
	}, true
}

// inputToolAnthropic menyiapkan field input block tool_use dari Arguments
// kanonik. Anthropic menuntut objek JSON, sedangkan Arguments upstream bisa
// kosong, hanya spasi, terpotong di batas token, atau bukan objek sama
// sekali. Bentuk yang tidak sah diganti objek kosong (B-1896): respons
// upstream sudah dihasilkan dan pemakaiannya sudah dicatat sebelum titik
// ini, jadi membiarkan json.RawMessage rusak mencapai encoder mengubah
// jawaban yang sudah tertagih menjadi 500 tanpa isi. Objek yang sah
// diteruskan apa adanya agar angka dan urutan kuncinya tidak berubah.
func inputToolAnthropic(argumen string) (json.RawMessage, bool) {
	rapi := strings.TrimSpace(argumen)
	if rapi == "" {
		return json.RawMessage("{}"), true
	}
	var objek map[string]json.RawMessage
	if err := json.Unmarshal([]byte(rapi), &objek); err != nil || objek == nil {
		return json.RawMessage("{}"), false
	}
	return json.RawMessage(rapi), true
}

type anthropicResponse struct {
	ID           string                          `json:"id"`
	Type         string                          `json:"type"`
	Role         string                          `json:"role"`
	Model        string                          `json:"model"`
	Content      []anthropicResponseContentBlock `json:"content"`
	StopReason   *string                         `json:"stop_reason"`
	StopSequence *string                         `json:"stop_sequence"`
	Usage        anthropicUsage                  `json:"usage"`
}

type anthropicUsage struct {
	InputTokens              int `json:"input_tokens"`
	OutputTokens             int `json:"output_tokens"`
	CacheCreationInputTokens int `json:"cache_creation_input_tokens"`
	CacheReadInputTokens     int `json:"cache_read_input_tokens"`
	// CacheCreation adalah rincian TTL token tulis cache; hanya hadir bila
	// upstream melaporkannya (lihat usageAnthropicDariKanonik).
	CacheCreation *anthropicCacheCreation `json:"cache_creation,omitempty"`
}

// anthropicCacheCreation adalah objek cache_creation pada usage spec
// Anthropic: pecahan token tulis cache menurut TTL-nya.
type anthropicCacheCreation struct {
	Ephemeral1hInputTokens int `json:"ephemeral_1h_input_tokens"`
	Ephemeral5mInputTokens int `json:"ephemeral_5m_input_tokens"`
}

// penangkapRespons menahan seluruh keluaran HTTP selama tahap persiapan
// permukaan Anthropic.
//
// Tahap persiapan memakai jalur bersama permukaan OpenAI (bacaBody,
// siapkanChatParsed), dan jalur itu menjawab setiap penolakan ber-envelope
// OpenAI. Klien Anthropic tidak bisa membaca envelope itu — bentuk error
// adalah bagian dari kontrak permukaan ini (audit3 V-GW-29). Menulis ulang
// seluruh jalur persiapan hanya untuk bentuk error akan menggandakan logika
// yang paling rawan menyimpang, jadi keluaran persiapan DITAHAN di sini lalu
// ditulis ulang sebagai envelope Anthropic oleh teruskanSebagaiErrorAnthropic.
// Persiapan yang berhasil tidak menulis satu byte pun, jadi penangkapan ini
// tidak mengubah jalur sukses sama sekali.
type penangkapRespons struct {
	header http.Header
	status int
	isi    bytes.Buffer
}

func penangkapBaru() *penangkapRespons {
	return &penangkapRespons{header: make(http.Header)}
}

func (p *penangkapRespons) Header() http.Header { return p.header }

func (p *penangkapRespons) WriteHeader(status int) {
	if p.status == 0 {
		p.status = status
	}
}

func (p *penangkapRespons) Write(b []byte) (int, error) {
	if p.status == 0 {
		p.status = http.StatusOK
	}
	return p.isi.Write(b)
}

// tipeErrorAnthropic memetakan status HTTP (dan kode internal bila dikenal) ke
// tipe error dalam kosakata Anthropic.
func tipeErrorAnthropic(status int, kode string) string {
	switch {
	case status == http.StatusBadRequest:
		return "invalid_request_error"
	case status == http.StatusRequestEntityTooLarge:
		return "request_too_large"
	case status == http.StatusUnsupportedMediaType:
		// 415 di permukaan ini selalu disebabkan klien: Content-Type bukan
		// application/json atau Content-Encoding selain gzip/identity,
		// ditolak pra-semantik oleh bacaBody — jadi kelasnya klien, bukan
		// api_error kelas server (B-1507).
		return "invalid_request_error"
	case status == http.StatusUnauthorized:
		return "authentication_error"
	case status == http.StatusPaymentRequired:
		return "billing_error"
	case status == http.StatusForbidden:
		return "permission_error"
	case status == http.StatusNotFound:
		return "not_found_error"
	case status == http.StatusTooManyRequests:
		return "rate_limit_error"
	case status == http.StatusServiceUnavailable && kode == "upstream_overloaded":
		return "overloaded_error"
	default:
		return "api_error"
	}
}

// tipeErrorAnthropicUntukUpstream memetakan kegagalan upstream ke tipe error
// Anthropic, untuk peristiwa error di tengah aliran maupun jawaban persiapan.
//
// Putaran #44 (D-K1): pemetaan kini DITURUNKAN dari status + kode yang
// diputuskan httpUntuk, lewat pemeta yang sama dengan tahap persiapan
// (tipeErrorAnthropic) — bukan lagi dari kind secara mandiri. Pemetaan
// kind lama memasangkan status 502 dengan authentication_error /
// permission_error / billing_error untuk kegagalan auth/izin/kuota
// OPERATOR: type itu menyalahkan kredensial atau tagihan KLIEN,
// bertentangan dengan statusnya (502, kegagalan hulu) dan dengan
// pesannya sendiri ("ini bukan soal API key Anda"). Kini satu
// kegagalan punya satu type yang konsisten dengan statusnya di
// seluruh permukaan: 429→rate_limit_error, 503+upstream_overloaded→
// overloaded_error, 404→not_found_error, 400→invalid_request_error,
// dan seluruh 502/504→api_error.
func tipeErrorAnthropicUntukUpstream(e *providers.Error) string {
	status, _, kode, _ := httpUntuk(e)
	return tipeErrorAnthropic(status, kode)
}

// teruskanSebagaiErrorAnthropic menulis ulang respons error yang tertangkap
// selama persiapan (ber-envelope OpenAI) sebagai envelope Anthropic
// {"type":"error","error":{...}}, dengan status dan pesan yang sama.
func teruskanSebagaiErrorAnthropic(w http.ResponseWriter, j *jejak, p *penangkapRespons) {
	status := p.status
	if status == 0 {
		status = http.StatusInternalServerError
	}
	// Header yang bermakna bagi klien diteruskan apa adanya — Retry-After dan
	// X-RateLimit-* adalah bagian dari kontrak penolakannya. Content-Type dan
	// Content-Length tidak: envelope baru menyusunnya sendiri.
	for k, vs := range p.header {
		if strings.EqualFold(k, "Content-Type") || strings.EqualFold(k, "Content-Length") {
			continue
		}
		for _, v := range vs {
			w.Header().Add(k, v)
		}
	}

	pesan, kode := "", ""
	var env struct {
		Error struct {
			Message string  `json:"message"`
			Code    *string `json:"code"`
		} `json:"error"`
	}
	if err := json.Unmarshal(p.isi.Bytes(), &env); err == nil {
		pesan = env.Error.Message
		if env.Error.Code != nil {
			kode = *env.Error.Code
		}
	}
	if pesan == "" {
		pesan = "terjadi kesalahan pada tahap persiapan permintaan"
	}
	// BE-09 (issue #49): kode dari tubuh tertangkap disimpan di jejak —
	// envelope Anthropic yang ditulis ulang di sini tidak membawanya,
	// jadi tanpa ini pencatatan kehilangan error_code seperti pada
	// tulisPenolakanAnthropic.
	if j != nil {
		j.pasangKodeKesalahan(kode)
	}
	writeAnthropicError(w, status, tipeErrorAnthropic(status, kode), pesan)
}
