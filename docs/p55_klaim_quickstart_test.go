package docs_test

import (
	"os"
	"strings"
	"testing"
)

// Putaran #55 (K-1): tabel "Penanganan Error Standar" di
// docs/QUICKSTART.md §6 sempat memasangkan sebab "tidak memiliki rute
// aktif" ke baris 404 `model_not_found`, dan baris 503-nya hanya
// menyebut `upstream_overloaded`. Bukti live Putaran #55 (goresan,
// biner main c34fa71f) menunjukkan keadaan sebenarnya:
//   - model tidak dikenal -> 404 model_not_found;
//   - model dikenal tetapi dimatikan operator -> 404 model_disabled;
//   - model dikenal tanpa pemetaan / semua provider nonaktif / semua
//     ditandai tidak sehat / semua kandidat tersisih -> 503 dengan
//     kode no_provider_for_model / provider_disabled /
//     provider_unhealthy / no_available_provider — persis keluarga
//     yang didokumentasikan respons 503 di docs/openapi.yaml.
//
// Test ini mengunci keselarasan tabel itu dari sumbernya: frasa basi
// tidak boleh hidup lagi, dan baris 503 wajib menyebut kode rute yang
// benar-benar dikembalikan gateway.

func bacaQuickstartP55(t *testing.T) string {
	t.Helper()
	b, err := os.ReadFile("QUICKSTART.md")
	if err != nil {
		t.Fatalf("P55: gagal membaca QUICKSTART.md: %v", err)
	}
	return string(b)
}

// barisTabelP55 mengembalikan baris tabel yang memuat penanda tertentu.
func barisTabelP55(t *testing.T, isi, penanda string) string {
	t.Helper()
	for _, baris := range strings.Split(isi, "\n") {
		if strings.Contains(baris, penanda) {
			return baris
		}
	}
	t.Fatalf("P55: baris tabel berpenanda %q tidak ditemukan di QUICKSTART.md", penanda)
	return ""
}

func TestP55TabelErrorQuickstartSelarasRute(t *testing.T) {
	isi := bacaQuickstartP55(t)

	// Sebab "tidak memiliki rute aktif" TIDAK boleh lagi dipasangkan
	// ke 404 model_not_found: keadaan itu dijawab 503 oleh gateway.
	baris404 := barisTabelP55(t, isi, "`model_not_found`")
	if strings.Contains(baris404, "tidak memiliki rute aktif") {
		t.Errorf("P55: baris 404 QUICKSTART masih memasangkan 'tidak memiliki rute aktif' ke model_not_found: %s", baris404)
	}
	// Model yang dimatikan operator adalah 404 juga, tetapi berkode
	// model_disabled — tabel wajib menyebutnya supaya pengguna tidak
	// mencari model yang "tidak dikenal".
	if !strings.Contains(baris404, "model_disabled") {
		t.Errorf("P55: baris 404 QUICKSTART tidak menyebut model_disabled: %s", baris404)
	}

	// Baris 503 wajib menyebut seluruh kode rute yang dikembalikan
	// gateway untuk model yang dikenal tetapi tidak bisa dilayani.
	baris503 := barisTabelP55(t, isi, "`upstream_overloaded`")
	for _, kode := range []string{
		"no_provider_for_model", "provider_disabled",
		"provider_unhealthy", "no_available_provider",
	} {
		if !strings.Contains(baris503, kode) {
			t.Errorf("P55: baris 503 QUICKSTART tidak menyebut kode %q: %s", kode, baris503)
		}
	}
}
