package anthropic

// Spek pengunci B-1430 (Batch TEMUAN #37).
// Ditulis sebagai tes bukti atas temuan pembacaan kode TEMUAN-37-03:
// blockStart aliran Anthropic punya case blockImage (B-341) tetapi
// tidak blockDocument — saudara jalur streaming dari B-1404 yang
// menutup jalur non-streaming.

import (
	"context"
	"io"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// B-1430: block document pada content_block_start harus menjadi part
// dokumen kanonik (sumber base64 diteruskan apa adanya), persis aturan
// jalur non-streaming di toCanonicalResponse (B-1404). Sumber tanpa
// data tidak mengarang part.
func TestB1430BlockDocumentStreamingSampaiKanonik(t *testing.T) {
	p, _ := newServer(t, sseHandler(
		"event: message_start\ndata: {\"type\":\"message_start\",\"message\":{\"id\":\"msg_1430\",\"model\":\"claude-sonnet-4-5-20250929\",\"usage\":{\"input_tokens\":10,\"output_tokens\":1}}}\n\n",
		"event: content_block_start\ndata: {\"type\":\"content_block_start\",\"index\":0,\"content_block\":{\"type\":\"document\",\"source\":{\"type\":\"base64\",\"media_type\":\"application/pdf\",\"data\":\"aGVsbG8=\"}}}\n\n",
		"event: content_block_stop\ndata: {\"type\":\"content_block_stop\",\"index\":0}\n\n",
		"event: content_block_start\ndata: {\"type\":\"content_block_start\",\"index\":1,\"content_block\":{\"type\":\"document\",\"source\":{\"type\":\"url\",\"url\":\"https://contoh.invalid/dok.pdf\"}}}\n\n",
		"event: content_block_stop\ndata: {\"type\":\"content_block_stop\",\"index\":1}\n\n",
		"event: message_delta\ndata: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"end_turn\"},\"usage\":{\"output_tokens\":5}}\n\n",
		"event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n",
	))
	st, err := p.ChatCompletionStream(context.Background(), simpleRequest())
	if err != nil {
		t.Fatalf("ChatCompletionStream: %v", err)
	}
	defer st.Close()
	var docs []providers.Document
	for {
		ev, err := st.Recv()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatalf("Recv: %v", err)
		}
		for _, part := range ev.Parts {
			if part.Type == providers.PartTypeDocument && part.Document != nil {
				docs = append(docs, *part.Document)
			}
		}
	}
	// Hanya dokumen base64 yang menjadi part; dokumen bersumber url
	// tidak punya padanan di Document kanonik (B-1404) dan dilewati.
	if len(docs) != 1 {
		t.Fatalf("part dokumen kanonik = %+v, mau tepat 1 — block document streaming terbuang", docs)
	}
	if docs[0].MediaType != "application/pdf" || docs[0].Data != "aGVsbG8=" {
		t.Errorf("dokumen = %+v, mau {MediaType: application/pdf, Data: aGVsbG8=}", docs[0])
	}
}
