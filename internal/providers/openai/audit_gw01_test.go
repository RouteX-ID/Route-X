package openai

import (
	"strings"
	"testing"
)

// TestGW01ChunkDuaPilihanByteTambahan membuktikan temuan audit Astra
// GW01: satu potongan SSE berisi dua choices (n=2) hanya mengurai
// choices[0] sebagai delta utama, tetapi byte konten pilihan tambahan
// harus tetap terhitung untuk akuntansi — terpisah dari delta utama,
// tanpa mengubah Raw yang diteruskan ke klien.
func TestGW01ChunkDuaPilihanByteTambahan(t *testing.T) {
	utama := strings.Repeat("a", 40)
	tambahan := strings.Repeat("b", 400)
	chunk := `{"id":"chatcmpl-1","object":"chat.completion.chunk","choices":[` +
		`{"index":0,"delta":{"content":"` + utama + `"},"finish_reason":null},` +
		`{"index":1,"delta":{"content":"` + tambahan + `"},"finish_reason":null}]}`

	ev, err := parseChunk([]byte(chunk))
	if err != nil {
		t.Fatalf("parseChunk: %v", err)
	}
	if ev.Delta != utama {
		t.Errorf("Delta = %d byte, mau delta utama utuh 40 byte", len(ev.Delta))
	}
	if ev.ByteKontenTambahan != 400 {
		t.Errorf("ByteKontenTambahan = %d, mau 400 (byte pilihan kedua)", ev.ByteKontenTambahan)
	}
	if string(ev.Raw) != chunk {
		t.Errorf("Raw berubah dari muatan upstream:\n%s", ev.Raw)
	}

	// Konsistensi: isi yang sama sebagai dua potongan satu pilihan
	// harus menghasilkan jumlah byte konten yang sama (440).
	total := int64(len(ev.Delta)) + ev.ByteKontenTambahan
	var terpisah int64
	for _, isi := range []string{utama, tambahan} {
		satu := `{"id":"chatcmpl-1","object":"chat.completion.chunk","choices":[` +
			`{"index":0,"delta":{"content":"` + isi + `"},"finish_reason":null}]}`
		evSatu, err := parseChunk([]byte(satu))
		if err != nil {
			t.Fatalf("parseChunk satu pilihan: %v", err)
		}
		if evSatu.ByteKontenTambahan != 0 {
			t.Errorf("satu pilihan: ByteKontenTambahan = %d, mau 0", evSatu.ByteKontenTambahan)
		}
		terpisah += int64(len(evSatu.Delta)) + evSatu.ByteKontenTambahan
	}
	if total != 440 || terpisah != total {
		t.Errorf("total byte gabungan = %d, terpisah = %d, mau keduanya 440", total, terpisah)
	}
}

// TestGW01PilihanTambahanSemuaJenisKonten: byte tambahan mencakup
// jenis konten yang sama dengan yang dihitung gateway dari pilihan
// utama — teks, penalaran, penolakan, transkrip audio, dan fragmen
// argumen tool — bukan hanya content.
func TestGW01PilihanTambahanSemuaJenisKonten(t *testing.T) {
	chunk := `{"id":"chatcmpl-1","object":"chat.completion.chunk","choices":[` +
		`{"index":0,"delta":{"content":"utama"},"finish_reason":null},` +
		`{"index":1,"delta":{"content":"12345","reasoning_content":"1234567",` +
		`"refusal":"123","audio":{"transcript":"1234"},` +
		`"tool_calls":[{"index":0,"function":{"arguments":"12345678901"}}]},` +
		`"finish_reason":null},` +
		`{"index":2,"delta":{"content":"12","reasoning":"123456"},` +
		`"finish_reason":"stop"}]}`

	ev, err := parseChunk([]byte(chunk))
	if err != nil {
		t.Fatalf("parseChunk: %v", err)
	}
	// Pilihan 1: 5+7+3+4+11 = 30; pilihan 2: 2+6 = 8.
	if ev.ByteKontenTambahan != 38 {
		t.Errorf("ByteKontenTambahan = %d, mau 38", ev.ByteKontenTambahan)
	}
	if ev.Delta != "utama" || len(ev.ToolCalls) != 0 {
		t.Errorf("delta utama tercemar pilihan tambahan: Delta=%q ToolCalls=%v", ev.Delta, ev.ToolCalls)
	}
	if string(ev.Raw) != chunk {
		t.Errorf("Raw berubah dari muatan upstream:\n%s", ev.Raw)
	}
}
