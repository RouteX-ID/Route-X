package oauth

// Spek pengunci B-1325 (Putaran Bersih #35, K35-10).
//
// ParseKuotaSummary hanya beralih ke bentuk sarang quotaSummary.groups
// bila groups root == nil. Body sah yang memuat "groups": [] secara
// eksplisit di root — array kosong non-nil sesudah unmarshal — menelan
// quotaSummary.groups yang terisi: hasilnya ringkasan kosong, permukaan
// admin menjawab tidak_ada_data (ter-cache 180 detik), dan gerbang kuota
// menilai akun belum terbukti habis (fail-open ke hulu 429).

import "testing"

func TestB1325GroupsRootKosongTidakMenelanGroupsSarang(t *testing.T) {
	body := []byte(`{"groups":[],"quotaSummary":{"groups":[{"displayName":"Gemini","buckets":[{"bucketId":"b1","displayName":"Harian","window":"1d","remainingFraction":0.25}]}]}}`)
	s, err := ParseKuotaSummary(body)
	if err != nil {
		t.Fatalf("ParseKuotaSummary: %v", err)
	}
	if len(s.Grup) != 1 {
		t.Fatalf("Grup = %d, mau 1 — groups root [] menelan quotaSummary.groups yang terisi", len(s.Grup))
	}
	if s.Grup[0].Nama != "Gemini" || len(s.Grup[0].Bucket) != 1 {
		t.Errorf("Grup[0] = %+v, mau grup Gemini dengan 1 bucket", s.Grup[0])
	}
}

func TestB1325KontrolBentukLainTidakBerubah(t *testing.T) {
	// Root terisi tetap menang atas sarang (kontrak lama).
	s, err := ParseKuotaSummary([]byte(`{"groups":[{"displayName":"Root"}],"quotaSummary":{"groups":[{"displayName":"Sarang"}]}}`))
	if err != nil {
		t.Fatalf("ParseKuotaSummary root terisi: %v", err)
	}
	if len(s.Grup) != 1 || s.Grup[0].Nama != "Root" {
		t.Errorf("Grup = %+v, mau grup Root saja", s.Grup)
	}

	// Root absen + sarang terisi: bentuk lama yang sudah benar.
	s, err = ParseKuotaSummary([]byte(`{"quotaSummary":{"groups":[{"displayName":"Sarang"}]}}`))
	if err != nil {
		t.Fatalf("ParseKuotaSummary root absen: %v", err)
	}
	if len(s.Grup) != 1 || s.Grup[0].Nama != "Sarang" {
		t.Errorf("Grup = %+v, mau grup Sarang saja", s.Grup)
	}

	// Kedua bentuk kosong: ringkasan kosong, bukan error.
	s, err = ParseKuotaSummary([]byte(`{"groups":[],"quotaSummary":{"groups":[]}}`))
	if err != nil {
		t.Fatalf("ParseKuotaSummary dua-duanya kosong: %v", err)
	}
	if len(s.Grup) != 0 {
		t.Errorf("Grup = %+v, mau kosong", s.Grup)
	}
}
