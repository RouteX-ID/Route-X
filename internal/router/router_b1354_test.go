package router

// Spek pengunci Batch #36 Unit 4 (B-1354, B-1355):
//
//   - B-1354: pra-pilih nama di FirstMatch membiarkan aturan berprioritas
//     rendah yang NAMANYA kebetulan sama dengan model yang diminta — tanpa
//     syarat model apa pun — membajak lalu lintas dari aturan bersyarat
//     model yang tepat. V-BR-10 menutup jalur nama yang syarat modelnya
//     menunjuk model LAIN; jalur nama tanpa syarat sama sekali lolos.
//   - B-1355: parseComboPipeline menerima strategi asing dan attempts di
//     luar 1–20, dan resep liar itu menjadi combo AKTIF (Combo() true):
//     strategi asing diam-diam jatuh ke urutan prioritas di Selector, dan
//     attempts liar menjadi anggaran percobaan tak terkendali.

import (
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

// B-1354: nama aturan tanpa syarat model tidak boleh mengalahkan aturan
// bersyarat model yang cocok.
func TestFirstMatchNamaTanpaSyaratModelTidakMembajak(t *testing.T) {
	tepat := &Rule{Name: "aturan-tepat", Priority: 1, MatchModelID: "m10"}
	pembajak := &Rule{Name: "m10", Priority: 99}
	got := FirstMatch([]*Rule{tepat, pembajak}, Request{ModelID: "m10", ModelName: "m10"})
	if got != tepat {
		t.Fatalf("FirstMatch = %v, mau aturan tepat bersyarat model (B-1354)", got)
	}
}

// B-1354 kontrol: aturan yang dipanggil dengan nama dan memang satu-satunya
// yang cocok tetap terpilih (jalur nama tidak dimatikan, hanya bajakannya).
func TestFirstMatchNamaTetapMemilihBilaSendiri(t *testing.T) {
	sasaran := &Rule{Name: "m10", Priority: 99}
	got := FirstMatch([]*Rule{sasaran}, Request{ModelID: "m10", ModelName: "m10"})
	if got != sasaran {
		t.Fatalf("FirstMatch = %v, mau aturan bernama m10", got)
	}
}

// B-1355: resep combo liar tidak boleh menjadi combo aktif.
func TestRuleFromRowPipelineLiarBukanCombo(t *testing.T) {
	for _, raw := range []string{
		`{"strategy":"strategi_ngawur","attempts":3,"models":["a","b"]}`,
		`{"strategy":"priority","attempts":999,"models":["a","b"]}`,
	} {
		got, err := RuleFromRow(&upstream.RoutingRule{
			ID: "rx", Name: "combo liar", Strategy: string(StrategyPriority),
			Pipeline: []byte(raw),
		})
		if err != nil {
			t.Fatalf("RuleFromRow(%s): %v", raw, err)
		}
		if got.Combo() {
			t.Errorf("Combo() true untuk resep liar %s (B-1355)", raw)
		}
	}
}

// B-1355 kontrol: resep sah tetap combo aktif.
func TestRuleFromRowPipelineSahTetapCombo(t *testing.T) {
	got, err := RuleFromRow(&upstream.RoutingRule{
		ID: "rs", Name: "combo sah", Strategy: string(StrategyPriority),
		Pipeline: []byte(`{"strategy":"round_robin","attempts":3,"models":["a","b"]}`),
	})
	if err != nil {
		t.Fatalf("RuleFromRow: %v", err)
	}
	if !got.Combo() {
		t.Error("Combo() false untuk resep sah")
	}
}
