package anthropic

import (
	"encoding/json"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// Spek pengunci B-1403 (K37-37): truncate() byte-based memotong user_id metadata di
// tengah rune UTF-8. 255 huruf ASCII + satu rune 3-byte (€) = byte
// ke-256 jatuh di tengah rune.
func TestB1403TruncateUserIDUTF8(t *testing.T) {
	p := &Provider{name: "anthropic-uji", maxTokens: 4096}
	user := strings.Repeat("a", 255) + "€" + strings.Repeat("b", 20)
	req := &providers.ChatRequest{
		Model:    "claude-uji",
		User:     user,
		Messages: []providers.Message{{Role: providers.RoleUser, Content: "halo"}},
	}
	raw, err := p.buildMessagesRequest(req, false)
	if err != nil {
		t.Fatalf("buildMessagesRequest: %v", err)
	}
	var body struct {
		Metadata struct {
			UserID string `json:"user_id"`
		} `json:"metadata"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if !utf8.ValidString(body.Metadata.UserID) {
		t.Errorf("user_id hasil truncate bukan UTF-8 sah: %q", body.Metadata.UserID)
	}
	if strings.ContainsRune(body.Metadata.UserID, '\uFFFD') {
		t.Errorf("user_id memuat U+FFFD hasil potongan di tengah rune: %q", body.Metadata.UserID)
	}
}

// Spek pengunci B-1404 (K37-38): block document pada RESPONS Anthropic dibuang
// penerjemah (switch toCanonicalResponse tidak punya case document).
func TestB1404ResponsDocumentHilang(t *testing.T) {
	p := &Provider{name: "anthropic-uji"}
	resp := p.toCanonicalResponse(&messagesResponse{
		ID:         "msg_uji",
		Model:      "claude-uji",
		StopReason: "end_turn",
		Content: []block{
			{Type: blockText, Text: "berikut laporannya"},
			{Type: blockDocument, Source: &imageSource{Type: "base64", MediaType: "application/pdf", Data: "QUJD"}},
		},
	})
	msg := resp.Choices[0].Message
	adaDokumen := false
	for _, part := range msg.Parts {
		if part.Type == providers.PartTypeDocument {
			adaDokumen = true
		}
	}
	if !adaDokumen {
		t.Errorf("block document respons hilang: parts=%+v content=%q", msg.Parts, msg.Content)
	}
}

// Kontrol positif: teks + gambar respons tetap utuh (B-299).
func TestB1403AnthropicKontrol(t *testing.T) {
	p := &Provider{name: "anthropic-uji"}
	resp := p.toCanonicalResponse(&messagesResponse{
		ID:         "msg_uji",
		Model:      "claude-uji",
		StopReason: "end_turn",
		Content: []block{
			{Type: blockText, Text: "halo"},
			{Type: blockImage, Source: &imageSource{Type: "url", URL: "https://contoh.invalid/a.png"}},
		},
	})
	msg := resp.Choices[0].Message
	if msg.Content != "halo" || len(msg.Parts) != 2 {
		t.Errorf("kontrol B-299 rusak: content=%q parts=%+v", msg.Content, msg.Parts)
	}
}
