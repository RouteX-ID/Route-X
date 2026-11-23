package cliconfig

// b1592_test.go — pengunci B-1592 (keputusan Arpay 20 Nov 2026,
// mengikuti konvensi B-1547): penolakan berkas khusus pada jalur
// artefak Configure berjenis *ValidationError, supaya handler admin
// menjawabnya 400 dengan pesan asli (berkas + sebabnya), bukan 500
// generik yang sebabnya hanya ada di log server. Pesan setiap situs
// TIDAK berubah — yang berubah hanya jenis galatnya. Perilaku
// penolakan/rollback-nya sendiri sudah terbukti benar (Putaran #77)
// dan tidak berubah. Sebelum B-1592 situs-situs ini mengembalikan
// fmt.Errorf polos / sentinel polos, jadi errors.As ke
// *ValidationError gagal (MERAH); sesudahnya lolos (HIJAU).

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func wajibValidationErrorB1592(t *testing.T, err error, potonganPesan string) {
	t.Helper()
	if err == nil {
		t.Fatalf("galat nil, mau *ValidationError berpesan %q", potonganPesan)
	}
	var ve *ValidationError
	if !errors.As(err, &ve) {
		t.Fatalf("galat berjenis %T, mau *ValidationError (pesan: %v)", err, err)
	}
	if !strings.Contains(ve.Error(), potonganPesan) {
		t.Errorf("pesan ValidationError = %q, mau memuat %q", ve.Error(), potonganPesan)
	}
}

// Kasus utama Putaran #77: FIFO di ~/.routex/cli-env.sh — Configure
// menolak lewat langkah baca syncGlobalEnvScript (jalur sentinel
// bacaReguler); konversi jenis terjadi di cabang penerusnya.
func TestB1592FIFOCliEnvValidationError(t *testing.T) {
	home := t.TempDir()
	buatFIFO(t, filepath.Join(home, ".routex", "cli-env.sh"))
	mgr, def := manajerDanDef(t, "opencode")

	err := harusSelesai(t, "syncGlobalEnvScript atas FIFO cli-env.sh", func() error {
		return mgr.syncGlobalEnvScript(home, def, map[string]string{"OPENCODE_API_KEY": "GANTI_kunci"})
	})
	wajibValidationErrorB1592(t, err, "berkas khusus tidak dibaca")
	if err != nil && !strings.Contains(err.Error(), "cli-env.sh") {
		t.Errorf("pesan tidak menyebut berkasnya: %v", err)
	}
}

// Jalur sentinel kedua: FIFO di ~/.bashrc, diteruskan closure
// pasangHook di dalam syncGlobalEnvScript.
func TestB1592FIFOBashrcValidationError(t *testing.T) {
	home := t.TempDir()
	buatFIFO(t, filepath.Join(home, ".bashrc"))
	mgr, def := manajerDanDef(t, "opencode")

	err := harusSelesai(t, "syncGlobalEnvScript atas FIFO .bashrc", func() error {
		return mgr.syncGlobalEnvScript(home, def, map[string]string{"OPENCODE_API_KEY": "GANTI_kunci"})
	})
	wajibValidationErrorB1592(t, err, "berkas khusus tidak dibaca")
}

// Direktori menggantikan berkas konfigurasi JSON (kasus opencode.json
// Putaran #77): situs muatKonfigJSON.
func TestB1592DirektoriMuatanJSONValidationError(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "opencode.json")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("membuat direktori uji: %v", err)
	}
	_, err := muatKonfigJSON(dir, false)
	wajibValidationErrorB1592(t, err, "bukan berkas reguler")
}

// Situs tulis: tulisAtomik atas FIFO yang sudah ada.
func TestB1592TulisAtomikFIFOValidationError(t *testing.T) {
	jalur := filepath.Join(t.TempDir(), "cli-env.sh")
	buatFIFO(t, jalur)
	err := tulisAtomik(jalur, []byte("isi"), 0o600)
	wajibValidationErrorB1592(t, err, "menolak menimpa berkas khusus")
}

// Situs baca teks: bacaTeksKonfig atas direktori.
func TestB1592BacaTeksKonfigDirektoriValidationError(t *testing.T) {
	_, err := bacaTeksKonfig(t.TempDir())
	wajibValidationErrorB1592(t, err, "tidak membaca berkas khusus")
}

// Penjaga cakupan ketat: galat yang BUKAN penolakan berkas khusus
// tidak ikut naik kelas — .routex berupa berkas biasa menggagalkan
// MkdirAll dan galatnya tetap kelas generik (500 di handler).
func TestB1592PenjagaBukanValidationError(t *testing.T) {
	home := t.TempDir()
	if err := os.WriteFile(filepath.Join(home, ".routex"), []byte("penghuni"), 0o600); err != nil {
		t.Fatalf("menulis berkas penghuni: %v", err)
	}
	mgr, def := manajerDanDef(t, "opencode")
	err := mgr.syncGlobalEnvScript(home, def, map[string]string{"OPENCODE_API_KEY": "GANTI_kunci"})
	if err == nil {
		t.Fatal("syncGlobalEnvScript melaporkan sukses atas .routex berupa berkas")
	}
	var ve *ValidationError
	if errors.As(err, &ve) {
		t.Fatalf("galat MkdirAll ikut naik kelas menjadi *ValidationError: %v", err)
	}
}
