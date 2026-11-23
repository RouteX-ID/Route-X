package google

// Spek pengunci B-1307 (Putaran Bersih Logika #34, K34-02).
//
// toolConfigFor semula hanya membaca nama dari bentuk bersarang
// {"type":"function","function":{"name":…}}. Bentuk nama datar
// {"type":"function","name":…} — bentuk asli permukaan Responses dan
// yang dibaca penerjemah Anthropic sebagai cadangan (obj.Name) —
// menghasilkan toolConfig nil: pemaksaan tool hilang senyap tanpa
// error, tanpa log, di kedua permukaan (ANY maupun VALIDATED).

import (
	"encoding/json"
	"testing"
)

func periksaToolConfigNama(t *testing.T, raw string, antigravity bool, modeMau, namaMau string) {
	t.Helper()
	got := toolConfigFor(json.RawMessage(raw), antigravity)
	if got == nil || got.FunctionCallingConfig == nil {
		t.Fatalf("toolConfigFor(%s, antigravity=%v) = nil, mau mode %s + allowed [%s]", raw, antigravity, modeMau, namaMau)
	}
	if got.FunctionCallingConfig.Mode != modeMau {
		t.Errorf("mode = %q, mau %q", got.FunctionCallingConfig.Mode, modeMau)
	}
	allowed := got.FunctionCallingConfig.AllowedFunctionNames
	if len(allowed) != 1 || allowed[0] != namaMau {
		t.Errorf("allowed = %v, mau [%s]", allowed, namaMau)
	}
}

func TestB1307ToolConfigNamaDatar(t *testing.T) {
	// Permukaan Gemini murni: mode pemaksa ANY.
	periksaToolConfigNama(t, `{"type":"function","name":"cuaca"}`, false, "ANY", "cuaca")
	// Permukaan Antigravity: mode pemaksa VALIDATED (keputusan B-1270).
	periksaToolConfigNama(t, `{"type":"function","name":"cuaca"}`, true, "VALIDATED", "cuaca")
}

// Jaga: bentuk bersarang historis dan bentuk string tidak berubah.
func TestB1307ToolConfigBentukLamaTetap(t *testing.T) {
	periksaToolConfigNama(t, `{"type":"function","function":{"name":"cuaca"}}`, false, "ANY", "cuaca")
	periksaToolConfigNama(t, `{"type":"function","function":{"name":"cuaca"}}`, true, "VALIDATED", "cuaca")
	if got := toolConfigFor(json.RawMessage(`"auto"`), false); got == nil || got.FunctionCallingConfig.Mode != "AUTO" {
		t.Fatalf("toolConfigFor(\"auto\") berubah: %+v", got)
	}
	// Bentuk objek tanpa nama di kedua tingkat tetap tidak memaksa apa pun.
	if got := toolConfigFor(json.RawMessage(`{"type":"function"}`), false); got != nil {
		t.Fatalf("toolConfigFor(tanpa nama) = %+v, mau nil", got)
	}
	// Tipe selain function tetap nil.
	if got := toolConfigFor(json.RawMessage(`{"type":"other","name":"cuaca"}`), false); got != nil {
		t.Fatalf("toolConfigFor(type other) = %+v, mau nil", got)
	}
}
