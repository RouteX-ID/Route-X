package google

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// Spek pengunci B-1267: mitigasi system-sebagai-user adalah opt-in per
// provider dan HANYA berlaku pada permukaan Antigravity.
//
//   - Mati (bawaan): bentuk permintaan byte-identik dengan perilaku lama —
//     system menjadi systemInstruction, tidak tertinggal di contents.
//   - Nyala + Antigravity: systemInstruction hilang; isi system (termasuk
//     peran developer yang digabung splitSystem) menjadi pesan user
//     terdepan, tergabung ke content user pertama bila ada.
//   - Nyala + Gemini murni: tidak berubah sama sekali — gerbangnya
//     isAntigravity(), bukan sekadar sakelar.

func providerB1267(antigravity, nyala bool) *Provider {
	if antigravity {
		return &Provider{
			name:         "antigravity-uji",
			baseURL:      AntigravityBaseURL,
			systemAsUser: nyala,
		}
	}
	return &Provider{
		name:         "google-uji",
		baseURL:      DefaultBaseURL,
		systemAsUser: nyala,
	}
}

func bangunB1267(t *testing.T, p *Provider, req *providers.ChatRequest) ([]byte, wireRequest) {
	t.Helper()
	raw, err := p.buildGenerateRequest(req)
	if err != nil {
		t.Fatalf("buildGenerateRequest: %v", err)
	}
	return raw, decodeRequest(t, raw)
}

func TestB1267MatiBentukLamaPersis(t *testing.T) {
	req := &providers.ChatRequest{
		Model: "gemini-uji",
		Messages: []providers.Message{
			{Role: providers.RoleSystem, Content: "instruksi agen rahasia"},
			{Role: providers.RoleUser, Content: "halo"},
		},
	}
	raw, body := bangunB1267(t, providerB1267(true, false), req)

	if body.SystemInstruction == nil {
		t.Fatalf("sakelar mati: systemInstruction hilang; body: %s", raw)
	}
	if got := body.SystemInstruction.Parts[0].Text; got != "instruksi agen rahasia" {
		t.Errorf("systemInstruction = %q, mau teks system", got)
	}
	if len(body.Contents) != 1 || body.Contents[0].Role != "user" ||
		len(body.Contents[0].Parts) != 1 || body.Contents[0].Parts[0].Text != "halo" {
		t.Errorf("sakelar mati: contents berubah dari bentuk lama: %+v", body.Contents)
	}

	// Byte-identik dengan provider yang tidak mengenal sakelar sama sekali.
	rawBawaan, _ := bangunB1267(t, &Provider{name: "antigravity-uji", baseURL: AntigravityBaseURL}, req)
	if string(raw) != string(rawBawaan) {
		t.Errorf("sakelar mati tidak byte-identik dengan bawaan:\n%s\nvs\n%s", raw, rawBawaan)
	}
}

func TestB1267NyalaSystemMenjadiUserTerdepan(t *testing.T) {
	req := &providers.ChatRequest{
		Model: "gemini-uji",
		Messages: []providers.Message{
			{Role: providers.RoleSystem, Content: "instruksi agen rahasia"},
			{Role: providers.RoleUser, Content: "halo"},
		},
	}
	raw, body := bangunB1267(t, providerB1267(true, true), req)

	if strings.Contains(string(raw), `"systemInstruction"`) {
		t.Fatalf("sakelar nyala: systemInstruction masih terkirim; body: %s", raw)
	}
	if len(body.Contents) != 1 {
		t.Fatalf("sakelar nyala: mau 1 content tergabung, dapat %d: %+v", len(body.Contents), body.Contents)
	}
	c := body.Contents[0]
	if c.Role != "user" || len(c.Parts) != 2 {
		t.Fatalf("sakelar nyala: content pertama bukan user 2 parts: %+v", c)
	}
	if c.Parts[0].Text != "instruksi agen rahasia" || c.Parts[1].Text != "halo" {
		t.Errorf("urutan parts salah: system harus mendahului user: %+v", c.Parts)
	}
}

func TestB1267NyalaMenggabungSystemDanDeveloper(t *testing.T) {
	req := &providers.ChatRequest{
		Model: "gemini-uji",
		Messages: []providers.Message{
			{Role: providers.RoleSystem, Content: "blok system"},
			{Role: providers.RoleDeveloper, Content: "blok developer"},
			{Role: providers.RoleUser, Content: "pertanyaan"},
		},
	}
	_, body := bangunB1267(t, providerB1267(true, true), req)

	if body.SystemInstruction != nil {
		t.Fatalf("systemInstruction tidak boleh ada: %+v", body.SystemInstruction)
	}
	if len(body.Contents) != 1 || len(body.Contents[0].Parts) != 2 {
		t.Fatalf("contents tidak tergabung seperti yang diharapkan: %+v", body.Contents)
	}
	if got := body.Contents[0].Parts[0].Text; got != "blok system\n\nblok developer" {
		t.Errorf("gabungan system+developer = %q, mau gabungan splitSystem", got)
	}
}

func TestB1267NyalaPesanPertamaModel(t *testing.T) {
	req := &providers.ChatRequest{
		Model: "gemini-uji",
		Messages: []providers.Message{
			{Role: providers.RoleSystem, Content: "instruksi"},
			{Role: providers.RoleAssistant, Content: "jawaban lama"},
			{Role: providers.RoleUser, Content: "lanjutkan"},
		},
	}
	_, body := bangunB1267(t, providerB1267(true, true), req)

	if len(body.Contents) != 3 {
		t.Fatalf("mau 3 contents (user system, model, user), dapat %+v", body.Contents)
	}
	if body.Contents[0].Role != "user" || body.Contents[0].Parts[0].Text != "instruksi" {
		t.Errorf("content pertama bukan user berisi system: %+v", body.Contents[0])
	}
	if body.Contents[1].Role != "model" || body.Contents[2].Role != "user" {
		t.Errorf("urutan peran berubah: %+v", body.Contents)
	}
}

func TestB1267NyalaGeminiMurniTidakBerubah(t *testing.T) {
	req := &providers.ChatRequest{
		Model: "gemini-uji",
		Messages: []providers.Message{
			{Role: providers.RoleSystem, Content: "instruksi agen rahasia"},
			{Role: providers.RoleUser, Content: "halo"},
		},
	}
	rawNyala, _ := bangunB1267(t, providerB1267(false, true), req)
	rawMati, _ := bangunB1267(t, providerB1267(false, false), req)
	if string(rawNyala) != string(rawMati) {
		t.Errorf("Gemini murni berubah oleh sakelar:\nnyala: %s\nmati:  %s", rawNyala, rawMati)
	}
	if !strings.Contains(string(rawNyala), `"systemInstruction"`) {
		t.Errorf("Gemini murni kehilangan systemInstruction: %s", rawNyala)
	}
}

func TestB1267NyalaTanpaPesanNonSystemTetapError(t *testing.T) {
	req := &providers.ChatRequest{
		Model: "gemini-uji",
		Messages: []providers.Message{
			{Role: providers.RoleSystem, Content: "hanya instruksi"},
		},
	}
	_, err := providerB1267(true, true).buildGenerateRequest(req)
	if err == nil {
		t.Fatal("percakapan hanya-system harus tetap ditolak seperti perilaku lama")
	}
	var target interface{ Error() string }
	_ = target
	if !strings.Contains(err.Error(), "selain system") {
		t.Errorf("error berubah dari perilaku lama: %v", err)
	}
}

// Kontrol JSON: struktur wireRequest yang dipakai spek ini memang
// menangkap field systemInstruction (bukan buta terhadap namanya).
func TestB1267KontrolWireMenangkapSystemInstruction(t *testing.T) {
	var body wireRequest
	if err := json.Unmarshal([]byte(`{"contents":[],"systemInstruction":{"role":"","parts":[{"text":"x"}]}}`), &body); err != nil {
		t.Fatal(err)
	}
	if body.SystemInstruction == nil {
		t.Fatal("wireRequest gagal menangkap systemInstruction — spek di atas tidak berarti")
	}
}
