package google

// Spek pengunci Batch #36 Unit 3 (B-1345, B-1346, B-1347), diadaptasi dari
// tes kandidat Putaran Bersih Logika #36 (K36-12, K36-13, K36-14).
// Tes-tes B-134x MERAH by assertion di pohon pra-perbaikan; tes kontrol
// bentuk string harus tetap hijau.

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

type peristiwaB1345 struct {
	finish string
	usage  *providers.Usage
	raw    string
}

func drainB1345(t *testing.T, st providers.Stream) ([]peristiwaB1345, error) {
	t.Helper()
	var out []peristiwaB1345
	for {
		ev, err := st.Recv()
		if err != nil {
			return out, err
		}
		out = append(out, peristiwaB1345{finish: ev.FinishReason, usage: ev.Usage, raw: string(ev.Raw)})
	}
}

// B-1345: finish_reason "tool_calls" tidak boleh terbit pada potongan yang
// BUKAN penutup aliran. Urutan peristiwa di bawah adalah urutan normal
// Gemini: peristiwa functionCall, lalu peristiwa teks, lalu STOP penutup.
func TestB1345GoogleStreamFinishToolCallsTidakPrematur(t *testing.T) {
	p, _ := newServer(t, sseHandler(
		`data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"cuaca","args":{"kota":"Solo"}}}]},"index":0}]}`+"\n\n",
		`data: {"candidates":[{"content":{"role":"model","parts":[{"text":"sebentar"}]},"index":0}]}`+"\n\n",
		`data: {"candidates":[{"content":{"role":"model","parts":[]},"finishReason":"STOP","index":0}],"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":5,"totalTokenCount":15}}`+"\n\n",
	))
	st, err := p.ChatCompletionStream(context.Background(), simpleRequest())
	if err != nil {
		t.Fatalf("ChatCompletionStream() error: %v", err)
	}
	defer st.Close()

	evs, derr := drainB1345(t, st)
	if !errors.Is(derr, io.EOF) {
		t.Fatalf("error akhir = %v, mau io.EOF", derr)
	}
	if len(evs) != 3 {
		t.Fatalf("jumlah peristiwa = %d, mau 3: %v", len(evs), evs)
	}
	// Dua potongan pertama BUKAN penutup: finish kanoniknya harus kosong
	// dan finish_reason pada Raw-nya harus null.
	for i := 0; i < 2; i++ {
		if evs[i].finish != "" {
			t.Errorf("peristiwa[%d].FinishReason kanonik = %q, mau kosong (belum penutup); raw=%s", i, evs[i].finish, evs[i].raw)
		}
		var chunk struct {
			Choices []struct {
				FinishReason *string `json:"finish_reason"`
			} `json:"choices"`
		}
		if err := json.Unmarshal([]byte(evs[i].raw), &chunk); err != nil {
			t.Fatalf("raw[%d] bukan JSON: %v", i, err)
		}
		if len(chunk.Choices) == 1 && chunk.Choices[0].FinishReason != nil {
			t.Errorf("peristiwa[%d] raw finish_reason = %q, mau null (belum penutup); raw=%s", i, *chunk.Choices[0].FinishReason, evs[i].raw)
		}
	}
	if evs[2].finish != providers.FinishToolCalls {
		t.Errorf("peristiwa penutup FinishReason = %q, mau tool_calls", evs[2].finish)
	}
}

// B-1346: usageMetadata yang tiba pada peristiwa usage-saja SESUDAH
// peristiwa finish (dengan angka kumulatif yang diperbarui) tidak boleh
// hilang hanya karena usage versi sebelumnya sudah terkirim bersama
// peristiwa finish.
func TestB1346GoogleStreamUsageTrailingSesudahFinishTidakHilang(t *testing.T) {
	p, _ := newServer(t, sseHandler(
		`data: {"candidates":[{"content":{"role":"model","parts":[{"text":"hai"}]},"finishReason":"STOP","index":0}],"usageMetadata":{"promptTokenCount":4,"candidatesTokenCount":2,"totalTokenCount":6}}`+"\n\n",
		`data: {"usageMetadata":{"promptTokenCount":4,"candidatesTokenCount":5,"totalTokenCount":10}}`+"\n\n",
	))
	st, err := p.ChatCompletionStream(context.Background(), simpleRequest())
	if err != nil {
		t.Fatalf("ChatCompletionStream() error: %v", err)
	}
	defer st.Close()

	evs, derr := drainB1345(t, st)
	if !errors.Is(derr, io.EOF) {
		t.Fatalf("error akhir = %v, mau io.EOF", derr)
	}
	var lastUsage *providers.Usage
	adaTotal10 := false
	for _, e := range evs {
		if e.usage != nil {
			lastUsage = e.usage
			if e.usage.TotalTokens == 10 {
				adaTotal10 = true
			}
		}
	}
	if !adaTotal10 {
		t.Errorf("tidak ada peristiwa usage bertotal 10 (usage final upstream); peristiwa=%v", evs)
	}
	if lastUsage == nil || lastUsage.TotalTokens != 10 || lastUsage.OutputTokens != 5 {
		t.Errorf("usage terakhir yang diterima konsumen = %+v, mau total=10 output=5", lastUsage)
	}
}

// B-1347: tool_choice berbentuk OBJEK mode (bentuk yang diteruskan apa
// adanya oleh permukaan Responses dan dibaca codec Chat apa adanya) tidak
// boleh dibuang toolConfigFor — adapter Anthropic menerjemahkan semua
// bentuk objek ini.
func TestB1347GoogleToolChoiceObjekMode(t *testing.T) {
	kasus := []struct {
		raw         string
		antigravity bool
		modeMau     string
	}{
		{`{"type":"none"}`, false, "NONE"},
		{`{"type":"none"}`, true, "NONE"},
		{`{"type":"required"}`, false, "ANY"},
		{`{"type":"required"}`, true, "VALIDATED"},
		{`{"type":"any"}`, false, "ANY"},
		{`{"type":"auto"}`, false, "AUTO"},
	}
	for _, k := range kasus {
		got := toolConfigFor(json.RawMessage(k.raw), k.antigravity)
		if got == nil || got.FunctionCallingConfig == nil {
			t.Errorf("toolConfigFor(%s, antigravity=%v) = nil, mau mode %s", k.raw, k.antigravity, k.modeMau)
			continue
		}
		if got.FunctionCallingConfig.Mode != k.modeMau {
			t.Errorf("toolConfigFor(%s, antigravity=%v).Mode = %q, mau %q", k.raw, k.antigravity, got.FunctionCallingConfig.Mode, k.modeMau)
		}
	}
}

// Kontrol (harus tetap hijau): bentuk string tool_choice tidak berubah.
func TestB1347GoogleToolChoiceStringKontrol(t *testing.T) {
	if got := toolConfigFor(json.RawMessage(`"none"`), false); got == nil || got.FunctionCallingConfig.Mode != "NONE" {
		t.Errorf("toolConfigFor(\"none\") = %+v, mau mode NONE", got)
	}
	if got := toolConfigFor(json.RawMessage(`"required"`), false); got == nil || got.FunctionCallingConfig.Mode != "ANY" {
		t.Errorf("toolConfigFor(\"required\") = %+v, mau mode ANY", got)
	}
}
