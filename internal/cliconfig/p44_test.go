package cliconfig

import (
	"context"
	"errors"
	"strings"
	"testing"
)

// Pengunci Putaran Bersih #44 (C-K3): galat Configure terbagi dua kelas
// yang jujur — ValidationError untuk masukan yang memang salah dari
// pemanggil (handler menjawab 400 dengan pesannya) dan galat lain
// untuk kegagalan sisi server (handler menjawab 500 generik tanpa
// membocorkan teks mentahnya). Sebelum putaran ini handler
// memukul-rata SEMUA galat Configure menjadi 400 configure_failed
// berpesan err.Error() mentah — kegagalan enkripsi/DB/berkas diklaim
// sebagai kesalahan klien dan teks internal (jalur berkas, galat OS)
// terpantul ke klien. Pesan ValidationError wajib sama persis dengan
// teks fmt.Errorf lama: tes-tes manajer yang ada menguncinya.

func TestP44ConfigureValidationError(t *testing.T) {
	ctx := context.Background()
	kasus := []struct {
		nama  string
		ubah  func(p *ConfigureParams)
		pesan string
	}{
		{"tool tak dikenal", func(p *ConfigureParams) { p.ToolID = "takada" },
			"perkakas CLI dengan id 'takada' tidak didukung"},
		{"mode tak valid", func(p *ConfigureParams) { p.Mode = "ngawur" },
			"mode 'ngawur' tidak valid; pilih model_only, routing, atau combo"},
		{"target berkarakter terlarang", func(p *ConfigureParams) { p.Target = "model\njahat" },
			"target model memuat karakter terlarang"},
		{"api key berkarakter terlarang", func(p *ConfigureParams) { p.APIKey = "kunci\rjahat" },
			"API key memuat karakter terlarang"},
		{"gateway url tak sah", func(p *ConfigureParams) { p.GatewayURL = "ftp://contoh" },
			"gateway URL tidak sah atau memuat komponen terlarang"},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			m := NewManager(newMockSettingsStore(), nil, nil)
			p := ConfigureParams{
				ToolID: "claude", Mode: ModeModelOnly, Target: "model-uji",
				APIKey: "GANTI_kunci-uji-p44", GatewayURL: "http://localhost:8080/v1",
			}
			tc.ubah(&p)
			_, err := m.Configure(ctx, p, "http://localhost:8080/v1")
			if err == nil {
				t.Fatal("Configure harus gagal")
			}
			var ve *ValidationError
			if !errors.As(err, &ve) {
				t.Fatalf("galat %T (%v) bukan ValidationError — handler akan menjawabnya 500, padahal ini kesalahan masukan", err, err)
			}
			if err.Error() != tc.pesan {
				t.Errorf("pesan = %q, mau persis %q (teks lama tidak boleh berubah)", err.Error(), tc.pesan)
			}
		})
	}
}

func TestP44ConfigureGalatInfraBukanValidationError(t *testing.T) {
	// Pola B-218: Put settings gagal di akhir Configure yang sah.
	// Galatnya kegagalan infrastruktur — TIDAK boleh terklasifikasi
	// ValidationError, supaya handler menjawab 500, bukan 400.
	t.Setenv("HOME", t.TempDir())
	mgr := NewManager(&mockSettingsStorePutGagal{dasar: newMockSettingsStore()}, nil, nil)
	_, err := mgr.Configure(context.Background(), ConfigureParams{
		ToolID: "claude", Mode: ModeModelOnly, Target: "model-p44",
		GatewayURL: "http://localhost:8080/v1", APIKey: "GANTI_kunci-p44",
	}, "http://localhost:8080/v1")
	if err == nil {
		t.Fatal("Configure harus gagal bila Put settings gagal")
	}
	var ve *ValidationError
	if errors.As(err, &ve) {
		t.Fatalf("galat Put settings terklasifikasi ValidationError (%v) — handler akan mengklaimnya kesalahan klien", err)
	}
	if !strings.Contains(err.Error(), "kegagalan Put disengaja") {
		t.Errorf("galat infrastruktur berubah bentuk tak terduga: %v", err)
	}
}
