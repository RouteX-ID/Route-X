package gateway

import (
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// TestLantaiPemakaianSemantikPembulatanB725 mengunci komposisi
// taksiran input yang dipakai lantai pemakaian pada aliran
// terputus (B-725, Fase 36; temuan W6-K1 Putaran Bersih #23).
//
// Pada uji beban W6, baris abort/cut tercatat input=11 sementara
// usage yang akan dilaporkan upstream untuk prompt yang sama
// adalah 10. Selisih itu STRUKTURAL, bukan bug hitung yang bisa
// dikalibrasi hilang: 11 = overheadPermintaan(3) +
// overheadPesan(4) + ceil(byte peran "user"=4 / 4) +
// ceil(byte konten / 4) untuk konten 9–12 byte — resep overhead
// yang diterbitkan OpenAI sendiri (4/pesan + 3/permintaan) plus
// pembulatan ke atas per komponen. Angka persis tokenizer tidak
// dapat dipulihkan pada aliran yang usage finalnya tidak pernah
// tiba, dan bias ke atas ini disengaja untuk sebuah LANTAI
// (lihat kop terapkanLantaiPemakaian). Test ini menyatakan
// komposisi itu sebagai kontrak: perubahan estimator yang
// menggeser angka-angka di bawah adalah perubahan semantik
// penagihan jalur terputus dan harus disengaja.
func TestLantaiPemakaianSemantikPembulatanB725(t *testing.T) {
	kasus := []struct {
		nama    string
		pesan   []providers.Message
		inginIn int
	}{
		{
			nama:    "satu pesan user 12 byte (bentuk W6)",
			pesan:   []providers.Message{{Role: providers.RoleUser, Content: "halo halo ha"}},
			inginIn: 11, // 3 + 4 + ceil(4/4)=1 + ceil(12/4)=3
		},
		{
			nama:    "satu pesan user 4 byte",
			pesan:   []providers.Message{{Role: providers.RoleUser, Content: "halo"}},
			inginIn: 9, // 3 + 4 + 1 + ceil(4/4)=1
		},
		{
			nama:    "satu pesan user 40 byte",
			pesan:   []providers.Message{{Role: providers.RoleUser, Content: "halo halo halo halo halo halo halo halo "}},
			inginIn: 18, // 3 + 4 + 1 + ceil(40/4)=10
		},
		{
			nama: "dua pesan pendek",
			pesan: []providers.Message{
				{Role: providers.RoleUser, Content: "halo"},
				{Role: providers.RoleAssistant, Content: "halo"},
			},
			// per pesan: 4 + ceil(4/4) + ceil(4/4) = 6; peran
			// assistant 9 byte → ceil(9/4)=3 → per pesan 4+3+1=8.
			inginIn: 3 + 6 + 8,
		},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			req := &providers.ChatRequest{Messages: k.pesan}
			if got := EstimateTokens(req).InputTokens; got != k.inginIn {
				t.Errorf("EstimateTokens = %d, ingin %d (semantik pembulatan B-725)", got, k.inginIn)
			}
			// Lantai pada aliran terputus memakai angka yang
			// sama persis — tidak ada kalibrasi terpisah.
			got, _ := terapkanLantaiPemakaian(req, providers.Usage{}, 0)
			if got.InputTokens != k.inginIn {
				t.Errorf("lantai input = %d, ingin %d", got.InputTokens, k.inginIn)
			}
			if got.TotalTokens != k.inginIn {
				t.Errorf("lantai total = %d, ingin %d", got.TotalTokens, k.inginIn)
			}
		})
	}
}
