package gateway

import (
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// B-1432: permukaan Messages gateway (/v1/messages) harus merender
// PartTypeDocument dari Parts kanonik menjadi block document Messages.
// Dokumen kini diteruskan adapter Anthropic secara kanonik pada respons
// (B-1404 non-streaming, B-1430 streaming), tetapi penerjemah permukaan
// ini hanya mengenal text dan image — dokumen berhenti di bentuk kanonik
// dan tidak pernah sampai ke klien Messages.
//
// Aturan render mengikuti pola keluarga yang sama (blokGambarDariPart dan
// adapter B-1404): dokumen berkode base64 menjadi block document dengan
// source {type: "base64", media_type, data}; part tanpa Document atau
// dengan Data kosong dilewati.

const dataPDFB1432 = "JVBERi0xLjQK" // "%PDF-1.4\n" dalam base64

func partDokumenB1432() providers.ContentPart {
	return providers.ContentPart{
		Type:     providers.PartTypeDocument,
		Document: &providers.Document{MediaType: "application/pdf", Data: dataPDFB1432},
	}
}

func TestB1432NonStreamDocumentDirender(t *testing.T) {
	resp := panggilMessagesSekali(t, &providers.ChatResponse{
		ID: "msg_uji",
		Choices: []providers.Choice{{
			Message: providers.Message{
				Role: providers.RoleAssistant,
				Parts: []providers.ContentPart{
					{Type: providers.PartTypeText, Text: "ini dokumennya"},
					partDokumenB1432(),
				},
			},
			FinishReason: providers.FinishStop,
		}},
		Usage: providers.Usage{InputTokens: 3, OutputTokens: 5, TotalTokens: 8},
	})

	konten, ok := resp["content"].([]any)
	if !ok || len(konten) != 2 {
		t.Fatalf("content = %v, mau 2 block (text + document)", resp["content"])
	}
	teks, _ := konten[0].(map[string]any)
	if teks["type"] != "text" || teks["text"] != "ini dokumennya" {
		t.Errorf("block[0] = %v, mau text %q", teks, "ini dokumennya")
	}
	dok, _ := konten[1].(map[string]any)
	if dok["type"] != "document" {
		t.Fatalf("block[1] = %v, mau block document (B-1432)", dok)
	}
	sumber, ok := dok["source"].(map[string]any)
	if !ok {
		t.Fatalf("block document tanpa source: %v", dok)
	}
	if sumber["type"] != "base64" || sumber["media_type"] != "application/pdf" || sumber["data"] != dataPDFB1432 {
		t.Errorf("source block document = %v, mau base64 application/pdf %s", sumber, dataPDFB1432)
	}
}

// Kontrol: part document tanpa isi (Document nil atau Data kosong)
// dilewati — konsisten dengan pola keluarga (blokGambarDariPart dan
// adapter B-1404), bukan dirender sebagai block kosong.
func TestB1432NonStreamDocumentKosongDilewati(t *testing.T) {
	resp := panggilMessagesSekali(t, &providers.ChatResponse{
		ID: "msg_uji",
		Choices: []providers.Choice{{
			Message: providers.Message{
				Role: providers.RoleAssistant,
				Parts: []providers.ContentPart{
					{Type: providers.PartTypeText, Text: "teks saja"},
					{Type: providers.PartTypeDocument},
					{Type: providers.PartTypeDocument, Document: &providers.Document{MediaType: "application/pdf"}},
				},
			},
			FinishReason: providers.FinishStop,
		}},
		Usage: providers.Usage{InputTokens: 3, OutputTokens: 5, TotalTokens: 8},
	})

	konten, ok := resp["content"].([]any)
	if !ok || len(konten) != 1 {
		t.Fatalf("content = %v, mau tepat 1 block text (document kosong dilewati)", resp["content"])
	}
	teks, _ := konten[0].(map[string]any)
	if teks["type"] != "text" || teks["text"] != "teks saja" {
		t.Errorf("block[0] = %v, mau text %q", teks, "teks saja")
	}
}

func TestB1432StreamDocumentDirender(t *testing.T) {
	aliran := &aliranTiruan{ev: []*providers.StreamEvent{
		{Delta: "Ini dokumennya:"},
		{Parts: []providers.ContentPart{
			{Type: providers.PartTypeText, Text: "Ini dokumennya:"},
			partDokumenB1432(),
		}},
		{
			FinishReason: providers.FinishStop,
			Usage:        &providers.Usage{InputTokens: 5, OutputTokens: 7, TotalTokens: 12},
		},
	}}
	ps := panggilStreamMessages(t, aliran)

	mau := []string{
		"message_start",
		"content_block_start", "content_block_delta", "content_block_stop",
		"content_block_start", "content_block_stop",
		"message_delta", "message_stop",
	}
	if got := namaPeristiwa(ps); !samaIrisan(got, mau) {
		t.Fatalf("urutan peristiwa salah:\ndapat %v\nmau   %v", got, mau)
	}

	// Blok pertama text di index 0, blok kedua document di index 1.
	if i := indexBlok(t, ps, "content_block_start", 0); contentBlock(t, ps[i])["type"] != "text" {
		t.Errorf("blok pertama bukan text: %s", ps[i].muat)
	}
	i := indexBlok(t, ps, "content_block_start", 1)
	cb := contentBlock(t, ps[i])
	if cb["type"] != "document" {
		t.Fatalf("blok kedua bukan document: %s (B-1432)", ps[i].muat)
	}
	sumber, ok := cb["source"].(map[string]any)
	if !ok {
		t.Fatalf("blok document tanpa source: %s", ps[i].muat)
	}
	if sumber["type"] != "base64" || sumber["media_type"] != "application/pdf" || sumber["data"] != dataPDFB1432 {
		t.Errorf("source blok document = %v, mau base64 application/pdf %s", sumber, dataPDFB1432)
	}

	// Teks tidak boleh ganda: tepat satu text_delta dari peristiwa pertama;
	// salinan teks di dalam Parts tidak dirender ulang (pola B-211).
	jumlahDelta := 0
	for _, p := range ps {
		if p.nama == "content_block_delta" {
			jumlahDelta++
		}
	}
	if jumlahDelta != 1 {
		t.Errorf("jumlah content_block_delta = %d, mau 1 (teks tidak digandakan)", jumlahDelta)
	}
}
