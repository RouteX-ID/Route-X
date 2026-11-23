package gateway

// Uji pengunci B-1258: katalog GET /v1/models berasal dari model yang
// TERKONFIGURASI, bukan dari kesehatan sesaat provider. Provider yang
// cuplikan kesehatannya 'unhealthy' tidak boleh mengosongkan katalog
// diam-diam (insiden B-1249: 200 + daftar kosong untuk 31 model);
// kesehatan ditegakkan di jalur request sebagai 503 provider_unhealthy.
//
// sumberKandidatKesehatan (dari uji B-120) meniru persis keadaan itu:
// query kandidat biasa kosong, query dengan IncludeUnhealthy berisi.

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

func susunProviderTakSehat(t *testing.T) *susunan {
	t.Helper()
	return susun(t, providerSukses(), func(s *susunan, d *HandlersDeps) {
		s.lister.models = []*upstream.Model{modelUji()}
		d.Candidates = &sumberKandidatKesehatan{
			semua: []*upstream.RouteCandidate{kandidatRute("utama", "gpt-4o-mini-2024")},
		}
	})
}

func TestB1258KatalogTetapMemuatModelSaatProviderTakSehat(t *testing.T) {
	s := susunProviderTakSehat(t)

	w := s.panggil(t, http.MethodGet, "/models", "", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200 (body: %s)", w.Code, w.Body.String())
	}
	var daftar struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &daftar); err != nil {
		t.Fatalf("body bukan daftar model: %v", err)
	}
	if len(daftar.Data) != 1 || daftar.Data[0].ID != "gpt-4o-mini" {
		t.Errorf("katalog = %+v, mau tepat [gpt-4o-mini] walau provider tak sehat", daftar.Data)
	}
}

func TestB1258GenerateKeProviderTakSehatTetapGagalJujur(t *testing.T) {
	s := susunProviderTakSehat(t)

	w := s.panggil(t, http.MethodPost, "/chat/completions", bodyChatMinimal, nil)
	if w.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, mau 503 (body: %s)", w.Code, w.Body.String())
	}
	if got := kodeGalat(galat(t, w)); got != "provider_unhealthy" {
		t.Errorf("code = %q, mau provider_unhealthy — katalog yang jujur tidak berarti permintaan ikut diloloskan", got)
	}
}
