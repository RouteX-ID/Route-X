package gateway

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/router"
)

// Uji pengunci RT03 (audit Astra e175746): alias aturan routing yang
// bisa dipanggil chat (nama aturan / virtual_alias) harus muncul di
// katalog GET /v1/models dan detailnya, selama model targetnya memang
// terlihat dan bisa dilayani bagi pemanggil. Sebelum perbaikan katalog
// hanya memuat alias model_aliases, sehingga klien berbasis daftar
// melewatkan rute yang bekerja bila diketik manual.

func susunRT03(t *testing.T, rules []*upstream.RoutingRule, models ...*upstream.Model) *susunan {
	t.Helper()
	peta := map[string]*upstream.Model{}
	for _, m := range models {
		peta[m.ModelID] = m
		peta[m.ID] = m
	}
	engine := router.NewEngine(&sumberAturanTiruan{rules: rules}, nil, loggerSenyap())
	return susun(t, providerSukses(), func(su *susunan, d *HandlersDeps) {
		d.Models = &petaModel{models: peta}
		d.Lister = &pendaftarModel{models: models}
		d.Engine = engine
	})
}

func aturanRT03(nama, alias, targetID string) *upstream.RoutingRule {
	r := &upstream.RoutingRule{
		ID: "r-" + nama, Name: nama, Strategy: "priority",
		MaxAttempts: 1, Enabled: true, MatchModelID: ptrString(targetID),
	}
	if alias != "" {
		r.VirtualAlias = ptrString(alias)
	}
	return r
}

func idKatalogRT03(t *testing.T, s *susunan, jalur string) []string {
	t.Helper()
	w := s.panggil(t, http.MethodGet, jalur, "", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("GET %s status = %d, mau 200: %s", jalur, w.Code, w.Body.String())
	}
	var daftar modelList
	if err := json.Unmarshal(w.Body.Bytes(), &daftar); err != nil {
		t.Fatalf("body bukan daftar model: %v", err)
	}
	ids := make([]string, 0, len(daftar.Data))
	for _, e := range daftar.Data {
		ids = append(ids, e.ID)
	}
	return ids
}

func TestRT03AliasAturanMunculDiKatalogDanDetail(t *testing.T) {
	m := modelUji()
	s := susunRT03(t, []*upstream.RoutingRule{
		aturanRT03("cerdas-murah", "hemat", m.ID),
	}, m)

	ids := idKatalogRT03(t, s, "/models")
	mau := map[string]bool{"gpt-4o-mini": true, "cerdas-murah": true, "hemat": true}
	if len(ids) != len(mau) {
		t.Fatalf("RT03: katalog = %v, mau tepat kanonik + nama aturan + virtual_alias", ids)
	}
	for _, id := range ids {
		if !mau[id] {
			t.Errorf("RT03: entri tak terduga %q di katalog %v", id, ids)
		}
	}

	// Paginasi sesudah penggabungan: limit=2 halaman pertama terurut,
	// has_more jujur.
	ids = idKatalogRT03(t, s, "/models?limit=2")
	if len(ids) != 2 || ids[0] != "cerdas-murah" || ids[1] != "gpt-4o-mini" {
		t.Errorf("RT03: halaman limit=2 = %v, mau [cerdas-murah gpt-4o-mini]", ids)
	}

	for _, nama := range []string{"cerdas-murah", "hemat"} {
		w := s.panggil(t, http.MethodGet, "/models/"+nama, "", nil)
		if w.Code != http.StatusOK {
			t.Fatalf("RT03: GET /models/%s status = %d, mau 200: %s", nama, w.Code, w.Body.String())
		}
		var e modelEntry
		if err := json.Unmarshal(w.Body.Bytes(), &e); err != nil {
			t.Fatalf("detail bukan entri model: %v", err)
		}
		if e.ID != nama {
			t.Errorf("RT03: detail id = %q, mau %q", e.ID, nama)
		}
	}
}

func TestRT03AliasTargetTakTerlihatTidakMuncul(t *testing.T) {
	m := modelUji()
	// Target aturan menunjuk model yang tidak ada di katalog (mis.
	// dimatikan / tanpa kandidat): alias tidak boleh memperluas
	// cakupan model yang dapat dilihat.
	s := susunRT03(t, []*upstream.RoutingRule{
		aturanRT03("ke-hantu", "", "id-model-hantu"),
		aturanRT03("gpt-4o-mini", "", m.ID), // tabrakan nama kanonik: satu entri saja
	}, m)

	ids := idKatalogRT03(t, s, "/models")
	if len(ids) != 1 || ids[0] != "gpt-4o-mini" {
		t.Errorf("RT03: katalog = %v, mau tepat [gpt-4o-mini] tanpa alias target tak terlihat / duplikat", ids)
	}
	w := s.panggil(t, http.MethodGet, "/models/ke-hantu", "", nil)
	if w.Code != http.StatusNotFound {
		t.Errorf("RT03: detail alias target tak terlihat status = %d, mau 404", w.Code)
	}
}
