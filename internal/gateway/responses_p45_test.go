package gateway

// Uji pengunci Putaran Bersih #45 (permukaan Responses API):
//
//   - K-1/K-2: store:true dan background:true sebelumnya DITERIMA dan
//     diabaikan senyap (200 sinkron, tanpa pengakuan apa pun), padahal
//     gateway tidak menyimpan respons dan tidak menjalankan respons
//     latar — persis jenis kebohongan senyap yang dilarang aturan
//     rumah. previous_response_id sudah ditolak eksplisit untuk
//     alasan yang sama, dan embeddings menolak stream:true dengan
//     400 alih-alih mengabaikannya. Kini keduanya ditolak eksplisit;
//     nilai false/absen tetap dilayani.
//   - K-4: metadata permintaan sebelumnya hilang tanpa jejak dari
//     objek respons, padahal spesifikasi Responses menggemakannya
//     (metadata adalah label korelasi milik klien). Kini metadata
//     divalidasi batas resmi (16 pasang, kunci ≤64, nilai ≤512) dan
//     digemakan di objek respons non-streaming maupun streaming.
//
// Status refusal (incomplete/content_filter mengikuti B-173) SENGAJA
// tidak diubah putaran ini: keputusan itu terkunci tes B-213 dan
// bukti eksternal soal status refusal di Responses API saling
// bertentangan — dicatat sebagai temuan untuk keputusan induk.

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

func provJawabanP45(resp *providers.ChatResponse) *providerTiruan {
	return &providerTiruan{
		nama: "utama", kind: providers.KindOpenAI,
		chat: func(_ context.Context, _ *providers.ChatRequest) (*providers.ChatResponse, error) {
			return resp, nil
		},
	}
}

func jawabanTeksP45() *providers.ChatResponse {
	return &providers.ChatResponse{
		ID: "chatcmpl-p45", Model: "gpt-4o-mini", Created: 1700000000,
		Choices: []providers.Choice{{Index: 0,
			Message:      providers.Message{Role: "assistant", Content: "halo"},
			FinishReason: providers.FinishStop}},
		Usage: providers.Usage{InputTokens: 4, OutputTokens: 2, TotalTokens: 6},
	}
}

func panggilResponsesP45(t *testing.T, prov *providerTiruan, body string) (int, map[string]any) {
	t.Helper()
	s, _ := susunDenganPencatat(t, prov, nil)
	w := s.panggil(t, http.MethodPost, "/responses", body, ctxDenganKey("k-1", "u-1"))
	var muat map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &muat); err != nil {
		t.Fatalf("respons bukan JSON: %v (%s)", err, w.Body.String())
	}
	return w.Code, muat
}

func TestP45StoreTrueDitolakEksplisit(t *testing.T) {
	code, muat := panggilResponsesP45(t, provJawabanP45(jawabanTeksP45()),
		`{"model":"gpt-4o-mini","input":"hai","store":true}`)
	if code != http.StatusBadRequest {
		t.Fatalf("store:true: status = %d, mau 400 (penolakan eksplisit, bukan abaikan senyap): %v", code, muat)
	}
	errObj, _ := muat["error"].(map[string]any)
	if !strings.Contains(fmt.Sprint(errObj["message"]), "store") {
		t.Fatalf("pesan penolakan store tidak menyebut field-nya: %v", errObj)
	}

	// Kontrol: store:false dan tanpa store tetap dilayani.
	for _, body := range []string{
		`{"model":"gpt-4o-mini","input":"hai","store":false}`,
		`{"model":"gpt-4o-mini","input":"hai"}`,
	} {
		code, _ := panggilResponsesP45(t, provJawabanP45(jawabanTeksP45()), body)
		if code != http.StatusOK {
			t.Fatalf("kontrol %s: status = %d, mau 200", body, code)
		}
	}
}

func TestP45BackgroundTrueDitolakEksplisit(t *testing.T) {
	code, muat := panggilResponsesP45(t, provJawabanP45(jawabanTeksP45()),
		`{"model":"gpt-4o-mini","input":"hai","background":true}`)
	if code != http.StatusBadRequest {
		t.Fatalf("background:true: status = %d, mau 400 (gateway tidak menjalankan respons latar): %v", code, muat)
	}
	errObj, _ := muat["error"].(map[string]any)
	if !strings.Contains(fmt.Sprint(errObj["message"]), "background") {
		t.Fatalf("pesan penolakan background tidak menyebut field-nya: %v", errObj)
	}

	code, _ = panggilResponsesP45(t, provJawabanP45(jawabanTeksP45()),
		`{"model":"gpt-4o-mini","input":"hai","background":false}`)
	if code != http.StatusOK {
		t.Fatalf("kontrol background:false: status = %d, mau 200", code)
	}
}

func TestP45MetadataDigemakanObjekRespons(t *testing.T) {
	code, muat := panggilResponsesP45(t, provJawabanP45(jawabanTeksP45()),
		`{"model":"gpt-4o-mini","input":"hai","metadata":{"sesi":"abc-123","tim":"biru"}}`)
	if code != http.StatusOK {
		t.Fatalf("status = %d, mau 200: %v", code, muat)
	}
	md, _ := muat["metadata"].(map[string]any)
	if md["sesi"] != "abc-123" || md["tim"] != "biru" || len(md) != 2 {
		t.Fatalf("metadata objek respons = %v, mau persis metadata permintaan", muat["metadata"])
	}

	// Kontrol: tanpa metadata, field tidak mengarang nilai.
	_, muat2 := panggilResponsesP45(t, provJawabanP45(jawabanTeksP45()),
		`{"model":"gpt-4o-mini","input":"hai"}`)
	if _, ada := muat2["metadata"]; ada {
		t.Fatalf("metadata muncul tanpa diminta: %v", muat2["metadata"])
	}
}

func TestP45MetadataDigemakanStreaming(t *testing.T) {
	prov := penyediaAliran([]*providers.StreamEvent{
		peristiwa("ha"),
		{FinishReason: providers.FinishStop, Usage: &providers.Usage{InputTokens: 3, OutputTokens: 1, TotalTokens: 4}},
	}, nil)
	_, ps := panggilResponsesStream(t, prov,
		`{"model":"gpt-4o-mini","input":"hai","stream":true,"metadata":{"sesi":"xyz"}}`)
	obj := objekTerminal(t, ps)
	md, _ := obj["metadata"].(map[string]any)
	if md["sesi"] != "xyz" {
		t.Fatalf("metadata objek terminal streaming = %v, mau {sesi: xyz}", obj["metadata"])
	}
}

func TestP45MetadataMelanggarBatasDitolak(t *testing.T) {
	pasangan := make([]string, 0, 17)
	for i := 0; i < 17; i++ {
		pasangan = append(pasangan, fmt.Sprintf(`"k%d":"v"`, i))
	}
	code, _ := panggilResponsesP45(t, provJawabanP45(jawabanTeksP45()),
		`{"model":"gpt-4o-mini","input":"hai","metadata":{`+strings.Join(pasangan, ",")+`}}`)
	if code != http.StatusBadRequest {
		t.Fatalf("metadata 17 pasang: status = %d, mau 400 (batas resmi 16)", code)
	}

	code, _ = panggilResponsesP45(t, provJawabanP45(jawabanTeksP45()),
		`{"model":"gpt-4o-mini","input":"hai","metadata":{"k":"`+strings.Repeat("v", 513)+`"}}`)
	if code != http.StatusBadRequest {
		t.Fatalf("metadata nilai 513 char: status = %d, mau 400 (batas resmi 512)", code)
	}
}
