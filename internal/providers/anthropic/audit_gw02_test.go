package anthropic

import (
	"errors"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// TestAuditGW02ArgumenNullDitolak adalah pengunci GW02/B-1962: argumen
// tool riwayat berupa string JSON "null" dulu lolos pemeriksaan objek
// karena json.Unmarshal ke map pada null menghasilkan map nil tanpa
// galat, lalu "null" diteruskan sebagai input tool_use padahal Anthropic
// menuntut objek. Bentuk non-objek lain harus gagal sebelum pengiriman;
// objek dan string kosong (kontrak lama: menjadi {}) tetap diterima.
func TestAuditGW02ArgumenNullDitolak(t *testing.T) {
	p := &Provider{name: "uji-gw02"}
	sah := []struct{ argumen, mau string }{
		{`{}`, `{}`},
		{`{"kota":"Jakarta"}`, `{"kota":"Jakarta"}`},
		{"", `{}`},
		{"   ", `{}`},
	}
	for _, k := range sah {
		tc := &providers.ToolCall{Function: providers.FunctionCall{Name: "cuaca", Arguments: k.argumen}}
		got, err := p.toolInput(tc)
		if err != nil {
			t.Errorf("toolInput(%q) galat %v, mau diterima", k.argumen, err)
			continue
		}
		if string(got) != k.mau {
			t.Errorf("toolInput(%q) = %s, mau %s", k.argumen, got, k.mau)
		}
	}
	for _, argumen := range []string{"null", " null ", `[]`, `["a"]`, `"teks"`, `123`, `true`, `{rusak`} {
		tc := &providers.ToolCall{Function: providers.FunctionCall{Name: "cuaca", Arguments: argumen}}
		got, err := p.toolInput(tc)
		if err == nil {
			t.Errorf("toolInput(%q) = %s tanpa galat, mau ditolak sebagai bukan objek", argumen, got)
			continue
		}
		var pe *providers.Error
		if !errors.As(err, &pe) || pe.Kind != providers.ErrKindInvalidRequest {
			t.Errorf("toolInput(%q) galat = %v, mau ErrKindInvalidRequest", argumen, err)
		}
	}
}
