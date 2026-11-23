package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/security"
)

// ---------------------------------------------------------------------------
// B-1255 — penanda "Utama" diturunkan dari seleksi priority, bukan indeks
// ---------------------------------------------------------------------------
//
// Temuan T2-F03: API daftar kredensial terurut terbaru-dulu sementara web
// menandai indeks 0 sebagai "Utama" — label menunjuk kredensial yang
// paling baru dibuat, bukan yang dipilih seleksi priority. Uji ini
// menyusun keadaan persis itu: kredensial cadangan dibuat PALING AKHIR
// (jadi tampil pertama di daftar) tetapi prioritasnya lebih rendah;
// penanda is_primary wajib menunjuk kredensial yang benar-benar dipilih
// Active(). Provider round_robin tidak boleh menandai siapa pun.

func TestPenandaUtamaDariSeleksiB1255(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	providerRepo := upstream.NewProviderRepo(env.pool)
	credentialRepo, err := upstream.NewCredentialRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewCredentialRepo: %v", err)
	}

	buatKredensial := func(providerID, label string, prioritas int) *upstream.CredentialMeta {
		t.Helper()
		cred, err := credentialRepo.Create(ctx, upstream.CreateCredentialParams{
			ProviderID: providerID, Label: label,
			Secret:   security.Secret("GANTI_kunci_uji_b1255_" + label),
			Priority: &prioritas,
		})
		if err != nil {
			t.Fatalf("buat kredensial %s: %v", label, err)
		}
		return cred
	}

	daftar := func(providerID string) []CredentialMetaDTO {
		t.Helper()
		res, body := c.do(http.MethodGet, "/api/admin/upstreams/providers/"+providerID+"/credentials", nil, false)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("GET daftar kredensial: status %d, body %s", res.StatusCode, body)
		}
		var envDaftar struct {
			Items []CredentialMetaDTO `json:"items"`
		}
		if err := json.Unmarshal(body, &envDaftar); err != nil {
			t.Fatalf("urai daftar kredensial: %v", err)
		}
		return envDaftar.Items
	}

	// --- Provider priority: cadangan dibuat terakhir, prioritas lebih rendah.
	prov, err := providerRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-b1255-priority", DisplayName: "Provider B-1255 Priority", Kind: "openai", BaseURL: "https://api.openai.com",
	})
	if err != nil {
		t.Fatalf("buat provider priority: %v", err)
	}
	utama := buatKredensial(prov.ID, "utama-b1255", 1)
	cadangan := buatKredensial(prov.ID, "cadangan-b1255", 2)
	// Tegaskan urutan waktu: utama jelas lebih lama dari cadangan, jadi
	// daftar terbaru-dulu pasti menempatkan cadangan di posisi pertama —
	// keadaan yang dulu membuat penanda indeks menunjuk yang salah.
	if _, err := env.pool.Exec(ctx, `
		update provider_credentials set created_at = now() - interval '1 hour' where id = $1`, utama.ID); err != nil {
		t.Fatalf("geser created_at utama: %v", err)
	}
	res, body := c.do(http.MethodPost, "/api/admin/upstreams/providers/"+prov.ID+"/credential-strategy",
		map[string]any{"strategy": "priority"}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("set strategi priority: status %d, body %s", res.StatusCode, body)
	}

	items := daftar(prov.ID)
	if len(items) != 2 {
		t.Fatalf("daftar priority = %d item, mau 2", len(items))
	}
	if items[0].ID != cadangan.ID {
		t.Fatalf("prasyarat uji gugur: daftar terbaru-dulu harus menempatkan cadangan (%s) pertama, dapat %s",
			cadangan.ID, items[0].ID)
	}
	jumlahUtama := 0
	for _, it := range items {
		if it.IsPrimary {
			jumlahUtama++
			if it.ID != utama.ID {
				t.Errorf("is_primary menunjuk %s (%s), mau kredensial utama %s", it.ID, it.Label, utama.ID)
			}
		}
	}
	if jumlahUtama != 1 {
		t.Errorf("jumlah is_primary pada provider priority = %d, mau tepat 1", jumlahUtama)
	}

	// --- Provider round_robin (bawaan): tidak ada "utama" yang menetap.
	provRR, err := providerRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-b1255-rr", DisplayName: "Provider B-1255 RR", Kind: "openai", BaseURL: "https://api.openai.com",
	})
	if err != nil {
		t.Fatalf("buat provider round_robin: %v", err)
	}
	buatKredensial(provRR.ID, "rr-satu-b1255", 1)
	buatKredensial(provRR.ID, "rr-dua-b1255", 2)
	for _, it := range daftar(provRR.ID) {
		if it.IsPrimary {
			t.Errorf("provider round_robin menandai %s sebagai utama; strategi rotasi tidak punya utama yang menetap", it.Label)
		}
	}
}
