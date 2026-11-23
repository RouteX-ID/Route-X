package gateway

// Uji pengunci B-1290: katalog GET /v1/models hanya boleh menawarkan
// model yang benar-benar bisa dilayani. Sebelum perbaikan,
// modelBisaDilayani berhenti di RouteCandidates (fakta rute) tanpa
// memeriksa kredensial: provider aktif + pemetaan aktif + NOL
// kredensial tetap menghasilkan entri katalog, padahal jalur request
// untuk provider itu selalu gagal (Active() = ErrNotFound) — probe
// integrasi PG Putaran #33: katalog=1, jalur request=0.
//
// Pemeriksaan kelayakannya adalah factory.BisaDilayani, cermin gerbang
// kredensialTarget di jalur request (termasuk mode sah tanpa
// kredensial B-103 untuk provider lokal yang tidak pernah punya baris
// kredensial). Kesehatan TIDAK ikut menyaring (B-1258 tetap berlaku).

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/security"
)

// sumberKandidatPerModel menjawab kandidat per model yang diminta,
// supaya satu katalog bisa memuat model dari provider yang berbeda.
type sumberKandidatPerModel struct {
	perModel map[string][]*upstream.RouteCandidate
}

func (s *sumberKandidatPerModel) RouteCandidates(_ context.Context, q upstream.RouteQuery) ([]*upstream.RouteCandidate, error) {
	return s.perModel[q.ModelID], nil
}

func modelKedua() *upstream.Model {
	m := modelUji()
	m.ID = "8f1f0b6e-0000-4000-8000-00000000m002"
	m.ModelID = "model-berkredensial"
	m.DisplayName = "Model Berkredensial"
	return m
}

func daftarIDKatalog(t *testing.T, s *susunan) []string {
	t.Helper()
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
	ids := make([]string, 0, len(daftar.Data))
	for _, d := range daftar.Data {
		ids = append(ids, d.ID)
	}
	return ids
}

// TestB1290ModelProviderNolKredensialAbsenDariKatalog: model yang
// satu-satunya kandidatnya provider tak-layak-kredensial absen dari
// katalog; model berkredensial pada katalog yang sama tetap tampil.
func TestB1290ModelProviderNolKredensialAbsenDariKatalog(t *testing.T) {
	s := susun(t, providerSukses(), func(s *susunan, d *HandlersDeps) {
		s.lister.models = []*upstream.Model{modelUji(), modelKedua()}
		d.Candidates = &sumberKandidatPerModel{perModel: map[string][]*upstream.RouteCandidate{
			modelUji().ID:   {kandidatRute("tanpa", "gpt-4o-mini-2024")},
			modelKedua().ID: {kandidatRute("ada", "model-berkredensial-2024")},
		}}
		s.factory.takLayak = map[string]bool{"prov-tanpa": true}
	})

	ids := daftarIDKatalog(t, s)
	for _, id := range ids {
		if id == "gpt-4o-mini" {
			t.Errorf("katalog memuat gpt-4o-mini padahal providernya nol kredensial: %v", ids)
		}
	}
	ketemu := false
	for _, id := range ids {
		if id == "model-berkredensial" {
			ketemu = true
		}
	}
	if !ketemu {
		t.Errorf("katalog kehilangan model berkredensial (kontrol regresi): %v", ids)
	}
}

// TestB1290ModelTetapTampilBilaSatuKandidatLayak: model dengan dua
// kandidat — satu tak layak, satu layak — tetap tampil; kelayakan
// adalah "setidaknya satu", bukan "semua".
func TestB1290ModelTetapTampilBilaSatuKandidatLayak(t *testing.T) {
	s := susun(t, providerSukses(), func(s *susunan, d *HandlersDeps) {
		s.lister.models = []*upstream.Model{modelUji()}
		k1 := kandidatRute("tanpa", "gpt-4o-mini-2024")
		k2 := kandidatRute("ada", "gpt-4o-mini-2024")
		d.Candidates = &sumberKandidatPerModel{perModel: map[string][]*upstream.RouteCandidate{
			modelUji().ID: {k1, k2},
		}}
		s.factory.takLayak = map[string]bool{"prov-tanpa": true}
	})

	ids := daftarIDKatalog(t, s)
	if len(ids) != 1 || ids[0] != "gpt-4o-mini" {
		t.Errorf("katalog = %v, mau tepat [gpt-4o-mini] (satu kandidat layak cukup)", ids)
	}
}

// --- Factory.BisaDilayani: cermin gerbang kredensial jalur request ----

// sumberKredensialPerProvider adalah CredentialSource tiruan per
// provider: peta kredensial aktif, dan peta keberadaan baris.
type sumberKredensialPerProvider struct {
	aktif    map[string]*upstream.ActiveCredential
	adaBaris map[string]bool
	errAktif error
}

func (s *sumberKredensialPerProvider) Active(_ context.Context, providerID string) (*upstream.ActiveCredential, error) {
	if s.errAktif != nil {
		return nil, s.errAktif
	}
	if c, ok := s.aktif[providerID]; ok {
		salinan := *c
		return &salinan, nil
	}
	return nil, repo.ErrNotFound
}

func (s *sumberKredensialPerProvider) HasCredentials(_ context.Context, providerID string) (bool, error) {
	return s.adaBaris[providerID], nil
}

func TestB1290BisaDilayaniMeniruGerbangKredensial(t *testing.T) {
	kred := &upstream.ActiveCredential{ID: "cred-1", Label: "uji", Secret: security.Secret("GANTI_rahasia-uji")}
	kasus := []struct {
		nama   string
		kind   string
		sumber *sumberKredensialPerProvider
		mau    bool
	}{
		{"kredensial aktif, jenis API biasa", providers.KindOpenAI,
			&sumberKredensialPerProvider{aktif: map[string]*upstream.ActiveCredential{"p": kred}, adaBaris: map[string]bool{"p": true}}, true},
		{"nol kredensial sama sekali, jenis API biasa (kasus B-1290)", providers.KindOpenAI,
			&sumberKredensialPerProvider{aktif: map[string]*upstream.ActiveCredential{}, adaBaris: map[string]bool{}}, false},
		{"baris ada tetapi tidak satu pun aktif, jenis API biasa", providers.KindOpenAI,
			&sumberKredensialPerProvider{aktif: map[string]*upstream.ActiveCredential{}, adaBaris: map[string]bool{"p": true}}, false},
		{"tanpa baris, jenis kompatibel-OpenAI (server lokal B-103)", providers.KindOpenAICompatible,
			&sumberKredensialPerProvider{aktif: map[string]*upstream.ActiveCredential{}, adaBaris: map[string]bool{}}, true},
		{"baris ada tetapi mati, jenis kompatibel-OpenAI (B-103 menolak)", providers.KindOpenAICompatible,
			&sumberKredensialPerProvider{aktif: map[string]*upstream.ActiveCredential{}, adaBaris: map[string]bool{"p": true}}, false},
		{"tanpa baris, jenis custom", providers.KindCustom,
			&sumberKredensialPerProvider{aktif: map[string]*upstream.ActiveCredential{}, adaBaris: map[string]bool{}}, true},
		{"kredensial aktif, jenis kompatibel-OpenAI", providers.KindOpenAICompatible,
			&sumberKredensialPerProvider{aktif: map[string]*upstream.ActiveCredential{"p": kred}, adaBaris: map[string]bool{"p": true}}, true},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			f := pabrikUji(t, k.sumber, &sumberEgress{})
			c := &upstream.RouteCandidate{ProviderID: "p", ProviderName: "p", Kind: k.kind}
			got, err := f.BisaDilayani(context.Background(), c)
			if err != nil {
				t.Fatalf("BisaDilayani: %v", err)
			}
			if got != k.mau {
				t.Errorf("BisaDilayani = %v, mau %v", got, k.mau)
			}
		})
	}

	// Galat sumber selain ErrNotFound diteruskan, bukan ditelan menjadi
	// "tidak layak": katalog yang gagal jujur lebih baik daripada model
	// yang hilang senyap karena database tidak terbaca.
	f := pabrikUji(t, &sumberKredensialPerProvider{errAktif: errors.New("database mati (uji)")}, &sumberEgress{})
	if _, err := f.BisaDilayani(context.Background(),
		&upstream.RouteCandidate{ProviderID: "p", Kind: providers.KindOpenAI}); err == nil {
		t.Error("BisaDilayani dengan sumber galat = nil error, mau diteruskan")
	}
}
