package openai

// Spek pengunci Batch #36 Unit 3 (B-1348, B-1349), diadaptasi dari tes
// kandidat Putaran Bersih Logika #36 (K36-15, K36-16). Keduanya MERAH by
// assertion di pohon pra-perbaikan.

import (
	"context"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// B-1348: vektor embedding yang hadir tetapi KOSONG harus ditolak seperti
// field embedding yang hilang sama sekali — bentuk eksplisit [] dan ""
// (base64 dari nol byte) tidak boleh lolos sebagai vektor berdimensi nol
// yang sukses.
func TestB1348EmbeddingsVektorKosongEksplisitDitolak(t *testing.T) {
	kasus := []struct{ nama, body string }{
		{"array kosong", `{"model":"m","data":[{"index":0,"embedding":[]}]}`},
		{"base64 kosong", `{"model":"m","data":[{"index":0,"embedding":""}]}`},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			u := newUpstream(t, jsonHandler(200, k.body))
			p := testProvider(t, u.url(), nil)
			resp, err := p.Embeddings(context.Background(), &providers.EmbeddingsRequest{Model: "m", Input: []string{"a"}})
			if err == nil {
				t.Fatalf("Embeddings(%s) sukses dengan vektor kosong (len=%d), mau error server", k.nama, len(resp.Data[0].Vector))
			}
			if e := providers.AsError(err); e == nil || e.Kind != providers.ErrKindServer {
				t.Errorf("error = %v, mau *providers.Error ber-kind server", err)
			}
		})
	}
}

// B-1349: perbaikan index hilang (provider yang tidak mengisi index)
// tidak boleh menimpa index EKSPLISIT 0 yang tiba di posisi array > 0.
// Batch terbalik di bawah memasangkan vektor [1] ke index 0 dan [2] ke
// index 1 secara eksplisit.
func TestB1349EmbeddingsIndexEksplisitNolTidakDitimpa(t *testing.T) {
	u := newUpstream(t, jsonHandler(200,
		`{"model":"m","data":[{"index":1,"embedding":[2]},{"index":0,"embedding":[1]}]}`))
	p := testProvider(t, u.url(), nil)

	resp, err := p.Embeddings(context.Background(), &providers.EmbeddingsRequest{Model: "m", Input: []string{"a", "b"}})
	if err != nil {
		t.Fatalf("Embeddings: %v", err)
	}
	if len(resp.Data) != 2 {
		t.Fatalf("jumlah vektor = %d, mau 2", len(resp.Data))
	}
	if resp.Data[1].Index != 0 {
		t.Errorf("Data[1].Index = %d, mau 0 (index eksplisit upstream); vektornya %v", resp.Data[1].Index, resp.Data[1].Vector)
	}
	// Pasangan menurut index: index 0 harus vektor [1], index 1 vektor [2].
	menurutIndex := map[int][]float32{}
	for _, d := range resp.Data {
		menurutIndex[d.Index] = d.Vector
	}
	if v := menurutIndex[0]; len(v) != 1 || v[0] != 1 {
		t.Errorf("vektor untuk index 0 = %v, mau [1]", v)
	}
	if v := menurutIndex[1]; len(v) != 1 || v[0] != 2 {
		t.Errorf("vektor untuk index 1 = %v, mau [2]", v)
	}
}
