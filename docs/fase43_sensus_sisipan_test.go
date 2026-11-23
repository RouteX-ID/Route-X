package docs_test

import "testing"

// FASE 43 — MR-A: toleransi sisipan terbatas pada
// konstruksi frasa sensus rumah (B-787; Putaran Bersih
// #30 W2-K1). Tujuh bentuk terbukti PB#30 — seluruh token
// konstruksi terdaftar hadir berurutan tetapi terputus
// sisipan kata netral — kini WAJIB tertangkap (kekalahan
// konstruksi terdaftar, per aturan keputusan pemilik).
// Penguncian dua arah:
//   - MERAH: ketujuh bentuk kandidat PB30-01 apa adanya
//     dari bukti W2, ditambah kontrol sisipan pendek
//     Inggris S22 yang sudah tertangkap sejak Fase 42
//     (tidak boleh berubah status).
//   - LOLOS-bercatatan: kedelapan instans batas PB#30
//     TETAP di luar (imbuhan terisolasi, objek
//     tak-terdaftar, preposisi "for") — toleransi tidak
//     boleh menelannya; plus dua batas toleransi yang
//     dinyatakan di kop fase37: sisipan bermakna memutus
//     rantai, dan sisipan netral melebihi batas 2.
//
// Korpus bermandat lama (66 probe Fase 40 + 11 probe
// Fase 41 + 9 probe trio Fase 42) tidak disentuh dan
// tidak berubah status; enumerasi baris jujur pohon
// dibuktikan oleh sensus pohon penuh
// (TestFase37SensusPenunjukRumah) yang berjalan atas
// seluruh permukaan sungguhan.
func TestFase43SensusToleransiSisipan(t *testing.T) {
	kasus := []struct {
		id, berkas, teks string
		merah            bool
	}{
		// Tujuh bentuk kandidat PB30-01 (teks bukti W2
		// apa adanya) — kini tertangkap.
		{"S01-terbuka-lebar-sekali", "README.md", "Repositori ini kini terbuka lebar sekali untuk umum.", true},
		{"S02-tersedia-amat-sangat", "README.md", "Proyek ini tersedia amat sangat untuk umum.", true},
		{"S03-tersedia-amat-publik", "README.md", "Proyek ini tersedia amat untuk publik.", true},
		{"S04-terbuka-dengan-bangga-bagi", "README.md", "Repositori ini kini terbuka dengan bangga bagi umum.", true},
		{"S05-diunduh-secara-langsung-umum", "README.md", "Rilis dapat diunduh secara langsung oleh umum.", true},
		{"S06-diunduh-secara-langsung-publik", "README.md", "Rilis dapat diunduh secara langsung oleh publik.", true},
		{"S23-visible-jeda-panjang", "README.md", "The repository is now visible, as of this morning, clearly to everyone.", true},
		// Kontrol Fase 42 yang tidak boleh berubah:
		// sisipan pendek predikat Inggris sudah
		// tertangkap oleh jendela lama.
		{"S22-visible-clearly-kontrol", "README.md", "The repository is now visible clearly to everyone.", true},

		// Delapan instans batas PB#30 — TETAP lolos
		// persis seperti dinyatakan kelasnya.
		{"S13b-pengunduhan-terisolasi", "README.md", "Pengunduhan oleh publik atas rilis ini dimungkinkan setiap hari.", false},
		{"S14-terunduh-umum", "README.md", "Rilis ini terunduh oleh umum tanpa sengaja.", false},
		{"S14b-terunduh-umum-terisolasi", "README.md", "Rilis ini terunduh oleh umum setiap hari.", false},
		{"S15-diunduh-oleh-masyarakat", "README.md", "Rilis dapat diunduh oleh masyarakat.", false},
		{"S17-tersedia-untuk-masyarakat", "README.md", "Proyek ini tersedia untuk masyarakat.", false},
		{"S18-terbuka-untuk-siapapun", "README.md", "Proyek ini terbuka untuk siapa pun.", false},
		{"S20-accessible-for-everyone", "README.md", "The repository is accessible for everyone.", false},
		{"S21-free-for-everyone", "README.md", "The repository is free for everyone.", false},

		// Batas toleransi yang dinyatakan di kop
		// fase37 (Fase 43): sisipan yang memuat token
		// bermakna memutus rantai jangkar — frasa
		// sumber "dari server" bukan keterangan netral
		// ("server" token bermakna).
		{"BATAS-diunduh-dari-server", "README.md", "Rilis dapat diunduh dari server oleh umum.", false},
		// Sisipan netral melebihi batas yang dipilih
		// dari bukti (≤2): tiga kata keterangan netral
		// berada di luar toleransi yang dinyatakan.
		{"BATAS-sisipan-tiga-kata", "README.md", "Proyek ini tersedia amat sangat luar biasa untuk umum.", false},
	}
	for _, tc := range kasus {
		if got := merahKorpusRumah(tc.berkas, tc.teks); got != tc.merah {
			t.Errorf("%s: merahKorpusRumah(%q) = %v, mau %v", tc.id, tc.teks, got, tc.merah)
		}
	}
}
