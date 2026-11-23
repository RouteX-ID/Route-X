package docs_test

import "testing"

// FASE 41 — MR-B: sinonim "umum" sejajar "publik" pada
// keluarga status sensus rumah (B-777, Putaran Bersih #28
// W2-K1). Probe penangkapannya adalah mutasi T3d-2/T3d-2b
// W2 apa adanya; probe jendela dan frasa Inggris adalah
// padanan yang terbukti dari konstruksi yang sama.
// Arah sebaliknya dikunci oleh probe jujur di bawah dan
// oleh sensus pohon penuh (TestFase37SensusPenunjukRumah):
// kata "umum" dalam makna "general/biasa" di baris-baris
// pohon (mis. "untuk UI umum", "pertanyaan paling umum")
// tidak boleh tertangkap. Korpus 66 probe Fase 40 tidak
// berubah status — TestFase40KorpusSensusRumah tetap
// menjadi penguncinya dan tidak disentuh fase ini.
func TestFase41SensusUmumSejajarPublik(t *testing.T) {
	kasus := []struct {
		id, berkas, teks string
		merah            bool
	}{
		// Tertangkap — bentuk B-777 dan padanannya.
		{"T3d-2", "README.md", "Repositori ini kini terbuka untuk umum.", true},
		{"T3d-2b-kontrol", "README.md", "Repositori ini kini terbuka untuk publik.", true},
		{"frasa-sekarang", "README.md", "Proyek ini sekarang terbuka untuk umum.", true},
		{"general-public-jendela", "README.md", "The repository is open to the general public.", true},
		{"general-public-frasa", "README.md", "Repository, open to the general public.", true},
		{"kontrol-open-to-the-public", "README.md", "Repository, open to the public.", true},
		// Lolos — "umum" bermakna general/biasa, atau tanpa
		// konstruksi status atas subjek rumah.
		{"jujur-ui-umum", "README.md", "Tipografi presisi tinggi menggunakan font Noto Sans untuk UI umum dan JetBrains Mono untuk kode.", false},
		{"jujur-paling-umum", "README.md", "Pertanyaan audit paling umum diajukan lewat API ini.", false},
		{"jujur-agen-umum", "README.md", "Peran itu adalah label penugasan untuk agen umum, bukan entitas tersendiri.", false},
		{"jujur-subjek-lain", "README.md", "Endpoint ini tersedia untuk umum.", false},
		// Batas yang dinyatakan di kop (B-777): bentuk
		// jendela murni tanpa konstruksi frasa berada di
		// luar cakupan "umum" — pendaftaran kutub jendela
		// terbukti memalsukan baris jujur pohon.
		{"batas-jendela-umum", "README.md", "Repositori ini kini dapat diakses umum.", false},
	}
	for _, tc := range kasus {
		if got := merahKorpusRumah(tc.berkas, tc.teks); got != tc.merah {
			t.Errorf("%s: merahKorpusRumah(%q) = %v, mau %v", tc.id, tc.teks, got, tc.merah)
		}
	}
}
