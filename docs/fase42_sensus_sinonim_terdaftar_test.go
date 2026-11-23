package docs_test

import "testing"

// FASE 42 — MR-D: pendaftaran konstruksi sinonim
// terbukti (B-782, B-783, B-784; Putaran Bersih #29 W2)
// — keputusan pemilik 10 Nov 2026: DIPERBAIKI DAFTAR
// dulu, lalu kelasnya ditutup dengan dokumentasi di
// kop fase37_sensus_rumah_test.go. Pendaftaran mengikuti
// preseden B-777 persis: konstruksi FRASA (urutan token),
// BUKAN kutub jendela — "umum" tetap tidak didaftarkan
// pada jendela keadaan ≤5. Penguncian dua arah:
//   - MERAH: seluruh bentuk terbukti W2 (P2/P3/P4/P25,
//     P7/P8, P17/P18 — teks apa adanya dari bukti) kini
//     tertangkap, ditambah "tersedia untuk publik" yang
//     probe Fase 42 buktikan lolos sebelum pendaftaran
//     (pasangan sejajar B-777; tiga varian "publik" lain
//     sudah tertangkap jendela publik+keadaan).
//   - LOLOS: batas jendela-murni B-777 tetap di luar
//     cakupan persis seperti kopnya — bentuk sisipan
//     "oleh" (P5 W2, verifikasi batas §2e) TIDAK ikut
//     tertangkap oleh pendaftaran ini.
//
// Korpus bermandat lama (66 probe Fase 40 + 11 probe
// Fase 41) tidak disentuh dan tidak berubah status;
// enumerasi baris jujur pohon dibuktikan oleh sensus
// pohon penuh (TestFase37SensusPenunjukRumah) yang
// berjalan atas seluruh permukaan sungguhan.
func TestFase42SensusSinonimTerdaftar(t *testing.T) {
	kasus := []struct {
		id, berkas, teks string
		merah            bool
	}{
		// B-782 — varian frasa status Indonesia
		// (teks bukti W2-K1 apa adanya).
		{"P2-terbuka-lebar", "README.md", "Repositori ini kini terbuka lebar untuk umum.", true},
		{"P3-terbuka-bagi", "README.md", "Repositori ini kini terbuka bagi umum.", true},
		{"P4-telah-dibuka", "README.md", "Repositori ini telah dibuka untuk umum.", true},
		{"P25-tersedia-umum", "README.md", "Proyek ini tersedia untuk umum.", true},
		{"F42-tersedia-publik", "README.md", "Proyek ini tersedia untuk publik.", true},
		// B-783 — objek "everyone" Inggris (W2-K2).
		{"P7-visible-everyone", "README.md", "The repository is now visible to everyone.", true},
		{"P8-accessible-everyone", "README.md", "The repository is now accessible to everyone.", true},
		// B-784 — konstruksi pasif keluarga unduh
		// (W2-K3; P18 adalah kontrol "publik" W2).
		{"P17-diunduh-oleh-umum", "README.md", "Rilis dapat diunduh oleh umum.", true},
		{"P18-diunduh-oleh-publik", "README.md", "Rilis dapat diunduh oleh publik.", true},
		// Batas B-777 yang TETAP dinyatakan: bentuk
		// jendela-murni (termasuk sisipan "oleh", P5
		// W2) berada di luar cakupan pendaftaran
		// frasa ini.
		{"P5-batas-diakses-oleh-umum", "README.md", "Repositori ini kini dapat diakses oleh umum.", false},
	}
	for _, tc := range kasus {
		if got := merahKorpusRumah(tc.berkas, tc.teks); got != tc.merah {
			t.Errorf("%s: merahKorpusRumah(%q) = %v, mau %v", tc.id, tc.teks, got, tc.merah)
		}
	}
}
