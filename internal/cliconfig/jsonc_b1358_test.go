package cliconfig

// Spek pengunci Batch #36 Unit 6 (B-1358, B-1359, B-1360, B-1363):
//
//   - B-1358/B-1359: hapusKunciJSONC mencari koma sesudah nilai hanya
//     melompati spasi/tab. Komentar di antara nilai dan koma, atau koma
//     di awal baris berikutnya, membuat koma tidak ditemukan dan entri
//     pertama yang dihapus menyisakan koma yatim di depan entri
//     berikutnya — teks JSONC tidak sah.
//   - B-1360: tetapkanKunciJSONC hanya mengganti kemunculan PERTAMA
//     kunci duplikat, padahal semantik pengurai adalah last-wins — nilai
//     efektif tidak berubah walau suntingan dinyatakan berhasil.
//   - B-1363: hapusKunciJSONC hanya membuang kemunculan pertama, jadi
//     kunci duplikat yang "berhasil dihapus" tetap hidup sebagai
//     kemunculan terakhir yang berlaku.

import (
	"strings"
	"testing"
)

// B-1358: komentar di antara nilai dan koma tidak boleh menyisakan koma yatim.
func TestHapusKunciEntriPertamaBerkomentarSebelumKoma(t *testing.T) {
	s := "{\n  \"apiKey\": \"lama\" /* kunci lama */, \"baseURL\": \"https://gw.test\"\n}\n"
	akar, err := akarObjekJSONC(s)
	if err != nil {
		t.Fatalf("akar: %v", err)
	}
	hasil, err := hapusKunciJSONC(s, akar, "apiKey")
	if err != nil {
		t.Fatalf("hapusKunciJSONC: %v", err)
	}
	if strings.Contains(hasil, "apiKey") {
		t.Fatalf("apiKey masih ada pada hasil:\n%s", hasil)
	}
	cfg, err := uraiPetaJSON(uraiJSONCToleran([]byte(hasil)))
	if err != nil {
		t.Fatalf("hasil hapus tidak terurai sebagai JSONC: %v\n--- hasil ---\n%s", err, hasil)
	}
	if cfg["baseURL"] != "https://gw.test" {
		t.Fatalf("baseURL berubah/hilang: %v", cfg)
	}
}

// B-1359: koma di awal baris berikutnya tetap koma pemisah yang dibuang.
func TestHapusKunciKomaDiBarisBerikutnya(t *testing.T) {
	s := "{\n  \"apiKey\": \"lama\"\n  , \"baseURL\": \"https://gw.test\"\n}\n"
	akar, err := akarObjekJSONC(s)
	if err != nil {
		t.Fatalf("akar: %v", err)
	}
	hasil, err := hapusKunciJSONC(s, akar, "apiKey")
	if err != nil {
		t.Fatalf("hapusKunciJSONC: %v", err)
	}
	cfg, err := uraiPetaJSON(uraiJSONCToleran([]byte(hasil)))
	if err != nil {
		t.Fatalf("hasil hapus tidak terurai sebagai JSONC: %v\n--- hasil ---\n%s", err, hasil)
	}
	if _, ada := cfg["apiKey"]; ada {
		t.Fatalf("apiKey masih ada pada hasil:\n%s", hasil)
	}
	if cfg["baseURL"] != "https://gw.test" {
		t.Fatalf("baseURL berubah/hilang: %v", cfg)
	}
}

// B-1360: menetapkan kunci duplikat mengubah nilai efektif (last-wins).
func TestTetapkanKunciDuplikatMengubahNilaiEfektif(t *testing.T) {
	s := "{\n  // model aktif\n  \"model\": \"routex/lama-a\",\n  \"model\": \"routex/lama-b\"\n}\n"
	akar, err := akarObjekJSONC(s)
	if err != nil {
		t.Fatalf("akar: %v", err)
	}
	hasil, err := tetapkanKunciJSONC(s, akar, "model", `"routex/baru"`)
	if err != nil {
		t.Fatalf("tetapkanKunciJSONC: %v", err)
	}
	cfg, err := uraiPetaJSON(uraiJSONCToleran([]byte(hasil)))
	if err != nil {
		t.Fatalf("hasil tidak terurai: %v\n%s", err, hasil)
	}
	if cfg["model"] != "routex/baru" {
		t.Fatalf("nilai efektif model = %v, mau \"routex/baru\" — kemunculan duplikat terakhir menimpa hasil sunting:\n%s", cfg["model"], hasil)
	}
}

// B-1363: menghapus kunci duplikat membuang semua kemunculannya.
func TestHapusKunciDuplikatMembuangSemuaKemunculan(t *testing.T) {
	s := "{\n  \"apiKey\": \"lama-a\",\n  \"apiKey\": \"lama-b\",\n  \"baseURL\": \"https://gw.test\"\n}\n"
	akar, err := akarObjekJSONC(s)
	if err != nil {
		t.Fatalf("akar: %v", err)
	}
	hasil, err := hapusKunciJSONC(s, akar, "apiKey")
	if err != nil {
		t.Fatalf("hapusKunciJSONC: %v", err)
	}
	cfg, err := uraiPetaJSON(uraiJSONCToleran([]byte(hasil)))
	if err != nil {
		t.Fatalf("hasil tidak terurai: %v\n%s", err, hasil)
	}
	if _, ada := cfg["apiKey"]; ada {
		t.Fatalf("apiKey masih efektif (%v) sesudah hapusKunciJSONC menyatakan berhasil — kemunculan duplikat tertinggal:\n%s", cfg["apiKey"], hasil)
	}
	if cfg["baseURL"] != "https://gw.test" {
		t.Fatalf("baseURL berubah/hilang: %v", cfg)
	}
}
