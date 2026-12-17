package gateway

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// TestGW01LantaiStreamDuaPilihanSatuPotongan membuktikan temuan audit
// Astra GW01 di permukaan chat: tanpa usage akhir, lantai taksiran
// keluaran menghitung byte pilihan tambahan (ByteKontenTambahan)
// bersama delta utama — 40+400 byte menjadi 110 token, sama seperti
// isi yang sama tiba sebagai dua potongan terpisah. Raw tetap sampai
// ke klien apa adanya, dan usage resmi positif tetap menang atas
// lantai.
func TestGW01LantaiStreamDuaPilihanSatuPotongan(t *testing.T) {
	utama := strings.Repeat("a", 40)
	tambahan := strings.Repeat("b", 400)
	rawGabungan := `{"id":"c1","object":"chat.completion.chunk","choices":[` +
		`{"index":0,"delta":{"content":"` + utama + `"}},` +
		`{"index":1,"delta":{"content":"` + tambahan + `"}}]}`

	jalankan := func(t *testing.T, evs []*providers.StreamEvent) (string, int) {
		t.Helper()
		prov := &providerTiruan{
			nama: "utama", kind: providers.KindOpenAI,
			alir: func(_ context.Context, _ *providers.ChatRequest) (providers.Stream, error) {
				return &aliranTiruan{ev: evs}, nil
			},
		}
		s, sink := susunDenganPencatat(t, prov, nil)
		w := s.panggil(t, http.MethodPost, "/chat/completions",
			`{"model":"gpt-4o-mini","stream":true,"n":2,"messages":[{"role":"user","content":"hai"}]}`,
			ctxDenganKey("k-1", "u-1"))
		if w.Code != http.StatusOK {
			t.Fatalf("status = %d, mau 200: %s", w.Code, w.Body.String())
		}
		return w.Body.String(), sink.satu(t).OutputTokens
	}

	// Satu potongan dua pilihan, tanpa usage akhir: lantai dari 440 byte.
	body, keluar := jalankan(t, []*providers.StreamEvent{
		{Delta: utama, ByteKontenTambahan: 400, Raw: []byte(rawGabungan)},
		{FinishReason: providers.FinishStop},
	})
	if keluar != 110 {
		t.Errorf("output tercatat = %d, mau 110 (440 byte konten / 4)", keluar)
	}
	if !strings.Contains(body, rawGabungan) {
		t.Errorf("Raw gabungan tidak sampai utuh ke klien:\n%s", body)
	}

	// Isi sama sebagai dua potongan terpisah: angka yang sama.
	_, keluar = jalankan(t, []*providers.StreamEvent{
		peristiwa(utama),
		peristiwa(tambahan),
		{FinishReason: providers.FinishStop},
	})
	if keluar != 110 {
		t.Errorf("output dua potongan = %d, mau 110, sama dengan satu potongan", keluar)
	}

	// Usage akhir resmi positif menang: lantai tidak menimpa laporan
	// upstream walau byte tambahan besar.
	_, keluar = jalankan(t, []*providers.StreamEvent{
		{Delta: utama, ByteKontenTambahan: 400, Raw: []byte(rawGabungan)},
		{FinishReason: providers.FinishStop,
			Usage: &providers.Usage{InputTokens: 3, OutputTokens: 7, TotalTokens: 10}},
	})
	if keluar != 7 {
		t.Errorf("output dengan usage resmi = %d, mau 7 (laporan upstream)", keluar)
	}
}
