package gateway

import (
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// Spek pengunci B-1267 di lapisan factory: keadaan sakelar system_as_user
// ikut kunci cache adapter (pola project B-231). Tanpa ini, adapter yang
// terlanjur terbangun dengan keadaan lama akan terus melayani sesudah
// sakelar dibalik operator, dan mitigasinya tidak pernah benar-benar
// menyala/mati sampai proses dimulai ulang.
func TestFactoryB1267KunciBerbedaUntukSystemAsUserBerbeda(t *testing.T) {
	target := ProviderTarget{
		ID:        "8f1f0b6e-0000-4000-8000-0000000000bb",
		Name:      "antigravity-uji",
		Kind:      providers.KindGoogle,
		BaseURL:   "https://cloudcode-pa.googleapis.com",
		TimeoutMS: 3000,
	}
	mati := kunciAdapterTarget(target, nil, "", "")
	target.SystemAsUser = true
	nyala := kunciAdapterTarget(target, nil, "", "")
	nyalaLagi := kunciAdapterTarget(target, nil, "", "")

	if mati == nyala {
		t.Fatalf("kunci adapter sama untuk sakelar mati dan nyala: %s", mati)
	}
	if nyala != nyalaLagi {
		t.Fatalf("kunci tidak deterministik untuk keadaan sakelar yang sama: %s vs %s", nyala, nyalaLagi)
	}
}
