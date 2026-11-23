package docs_test

import (
	"testing"
)

// FASE 37 — MR-B (B-737): `revoked_sessions` dipancarkan
// change-password dari auth.StatusResponse (omitempty) tetapi
// tidak terdeklarasi di skema StatusResponse openapi.yaml.
//
// Soal kunci sensus: semantik sensus yang ada (B-693/B-705)
// SENGAJA permisif terhadap field omitempty — skema WAJIB
// menyatakan field selalu-hadir (gabungan non-omitempty semua
// definisi nama-kembar) dan DILARANG menyatakan field yang tak
// dipancarkan definisi mana pun, tetapi field opsional BOLEH
// dinyatakan, tidak wajib. Mengetatkannya menjadi "semua
// omitempty wajib terdeklarasi" akan mengubah semantik global
// itu dan memaksa deklarasi bagi seluruh field omitempty di
// semua DTO respons — ledakan cakupan di luar butir ini, dan
// sebagian field omitempty adalah pancaran bersyarat yang
// keputusan dokumentasinya per-field. Jadi yang dipasang di
// sini adalah pengunci PER-FIELD untuk lubang B-737 yang
// terbukti, dua arah, memakai mesin sensus yang sama:
// (1) skema StatusResponse menyatakan revoked_sessions sebagai
// properti integer OPSIONAL (tidak masuk required);
// (2) himpunan opsional struct StatusResponse hasil pindaian
// mekanis benar-benar memuat revoked_sessions — deklarasi tak
// boleh menjanjikan field yang tak lagi dipancarkan DTO.
func TestB737RevokedSessionsTerDeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	skema, ada := doc.Components.Schemas["StatusResponse"]
	if !ada {
		t.Fatal("skema StatusResponse tidak ditemukan di openapi.yaml")
	}
	m := nodePeta(&skema)
	props := nodePeta(m["properties"])
	prop, ada := props["revoked_sessions"]
	if !ada {
		t.Fatal("B-737: revoked_sessions tidak terdeklarasi di skema StatusResponse padahal dipancarkan change-password")
	}
	if tipe := nodePeta(prop)["type"]; tipe == nil || tipe.Value != "integer" {
		t.Errorf("B-737: revoked_sessions harus bertipe integer di skema StatusResponse")
	}
	for _, r := range m["required"].Content {
		if r.Value == "revoked_sessions" {
			t.Errorf("B-737: revoked_sessions tidak boleh masuk required StatusResponse (field omitempty — aksi status lain tidak memancarkannya)")
		}
	}

	_, opsional, err := fieldJSONStructJamak(pindaiStructGo(t), "StatusResponse")
	if err != nil {
		t.Fatalf("menyelesaikan field StatusResponse: %v", err)
	}
	if !opsional["revoked_sessions"] {
		t.Errorf("B-737: revoked_sessions tidak lagi field omitempty di definisi StatusResponse mana pun — deklarasi skema kehilangan dasar DTO-nya")
	}
}
