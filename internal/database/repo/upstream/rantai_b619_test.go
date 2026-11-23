package upstream

import (
	"context"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/security"
)

// TestB619RantaiSenyapKomposisiEksekusiDB — B-619: rantai komposisi
// (registry dari literal elided + repo telanjang + mutasi pelapor +
// drain) DIEKSEKUSI terhadap DB hidup, bukan hanya dihitung penjaga.
//
// Skenario mengikuti B-474 (pemenang bergeser lewat UpdateSecret),
// tetapi mutasinya berjalan lewat rantai yang penjaga nyatakan
// senyap di base: registry dibangun dari literal ELIDED irisan
// (`[]penilaianPergeseranTertunda{{…}}[0]`, B-622) dan repo
// dibangun dari literal TELANJANG (`CredentialRepo{…}`, B-621)
// dengan `tertunda` menunjuk registry itu. Yang dibuktikan:
//
//   - UpdateSecret lewat rantai BERHASIL dan mutasinya mendarat di
//     DB (Reveal mengembalikan rahasia baru).
//   - Penilaian pergeserannya DITUNDA, bukan dilaporkan langsung:
//     callback repo TIDAK dipanggil sesudah UpdateSecret, tetapi
//     registry mencatat pasangan (sebelum=A, dalamTx=B).
//   - Drain sesudah commit (`reg.jalankan`) MELAPORKAN pergeseran
//     itu lewat callback drain.
//
// KEJUJURAN CAKUPAN: bentuk ber-spasi-titik (`repo. UpdateSecret(`,
// `reg. jalankan(`) TIDAK dieksekusi di sini — gofmt akan menghapus
// spasi itu, jadi sintaksnya tidak bisa dipertahankan di berkas
// test. Yang dieksekusi adalah rantai yang sama dengan sintaks
// normal (parser Go memperlakukan keduanya identik — spasi
// sesudah titik tidak mengubah pohon urai), SEMENTARA probe
// penjaga TestProbePenjagaB619RantaiSenyapKomposisi membuktikan
// bentuk ber-spasi-titiknya TERTANGKAP penjaga. Bersama-sama
// keduanya menutup B-619: rantai itu kerja (test ini) dan
// terlihat (probe penjaga).
func TestB619RantaiSenyapKomposisiEksekusiDB(t *testing.T) {
	if testing.Short() {
		t.Skip("butuh PostgreSQL")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()

	pool := newTestPool(ctx, t)
	cipher := testCipher(t, 0x19)
	normal, err := NewCredentialRepo(pool, cipher)
	if err != nil {
		t.Fatalf("NewCredentialRepo: %v", err)
	}
	provider := seedProvider(ctx, t, pool, "provider-b619")
	admin := seedUser(ctx, t, pool)
	kedaluwarsa := time.Now().Add(30 * 24 * time.Hour)

	buat := func(label, rahasia string) *CredentialMeta {
		t.Helper()
		meta, err := normal.Create(ctx, CreateCredentialParams{
			ProviderID: provider.ID,
			Label:      label,
			Secret:     security.Secret(rahasia), ExpiresAt: &kedaluwarsa,
			CreatedBy: &admin,
		})
		if err != nil {
			t.Fatalf("Create %s: %v", label, err)
		}
		return meta
	}
	credA := buat("a-b619", "sk-b619-aa01")
	credB := buat("b-b619", "sk-b619-bb02")

	// Rantai B-619: registry dari literal elided (irisan), repo
	// dari literal telanjang — keduanya bentuk yang penjaga
	// nyatakan tak terlihat di base. Pointer ke elemen irisan
	// dipakai (bukan salinan `[0]`) supaya `go vet` tidak menegur
	// penyalinan sync.Mutex di dalam struct registry.
	regs := []penilaianPergeseranTertunda{{perProvider: map[string]*penilaianPergeseran{}, qKomit: pool}}
	reg := &regs[0]
	rantai := CredentialRepo{q: pool, cipher: cipher, tertunda: reg}

	// Callback repo dipasang untuk membuktikan jalur tertunda TIDAK
	// memanggilnya langsung (penilaian ditunda ke drain).
	var laporanRepo []string
	rantai.SetSesudahPemenangBergeser(func(_ context.Context, providerID string) {
		laporanRepo = append(laporanRepo, providerID)
	})

	pemenang := func() string {
		t.Helper()
		aktif, err := normal.Active(ctx, provider.ID)
		if err != nil {
			t.Fatalf("Active: %v", err)
		}
		return aktif.ID
	}
	if got := pemenang(); got != credA.ID {
		t.Fatalf("pemenang awal = %s, mau A (%s)", got, credA.ID)
	}

	// Susun pergeseran seperti B-474: MarkUsed(A) membuat B menang,
	// MarkAuthFailure(B) mengembalikan A — lalu UpdateSecret(B)
	// lewat rantai mengembalikan B (reset auth_failures + NULL
	// last_used_at lebih dulu).
	if err := normal.MarkUsed(ctx, credA.ID); err != nil {
		t.Fatalf("MarkUsed A: %v", err)
	}
	if got := pemenang(); got != credB.ID {
		t.Fatalf("pemenang sesudah MarkUsed(A) = %s, mau B (%s)", got, credB.ID)
	}
	if _, err := normal.MarkAuthFailure(ctx, credB.ID); err != nil {
		t.Fatalf("MarkAuthFailure B: %v", err)
	}
	if got := pemenang(); got != credA.ID {
		t.Fatalf("pemenang sesudah MarkAuthFailure(B) = %s, mau A (%s)", got, credA.ID)
	}

	// Mutasi pelapor lewat rantai B-619.
	if err := rantai.UpdateSecret(ctx, credB.ID,
		security.Secret("sk-b619-bb03"), &kedaluwarsa); err != nil {
		t.Fatalf("UpdateSecret lewat rantai B-619: %v", err)
	}
	if got := pemenang(); got != credB.ID {
		t.Fatalf("pemenang sesudah UpdateSecret(B) lewat rantai = %s, mau B (%s)", got, credB.ID)
	}

	// Mutasi mendarat di DB.
	terbuka, err := normal.Reveal(ctx, credB.ID)
	if err != nil {
		t.Fatalf("Reveal B: %v", err)
	}
	if terbuka != security.Secret("sk-b619-bb03") {
		t.Fatalf("Reveal B = %q, mau rahasia baru", terbuka)
	}

	// Penilaian DITUNDA: callback repo tidak dipanggil, tetapi
	// registry mencatat pasangan (sebelum=A, dalamTx=B).
	if len(laporanRepo) != 0 {
		t.Fatalf("callback repo dipanggil %d kali sesudah UpdateSecret lewat rantai, mau 0 (penilaian wajib ditunda)", len(laporanRepo))
	}
	tertunda, ada := reg.perProvider[provider.ID]
	if !ada {
		t.Fatalf("registry elided tidak mencatat penilaian untuk provider %s sesudah UpdateSecret lewat rantai", provider.ID)
	}
	if tertunda.sebelum != credA.ID || tertunda.dalamTx != credB.ID {
		t.Fatalf("penilaian tertunda = (sebelum=%s, dalamTx=%s), mau (A=%s, B=%s)", tertunda.sebelum, tertunda.dalamTx, credA.ID, credB.ID)
	}

	// Drain sesudah commit: laporan pergeseran terbit lewat
	// callback drain.
	var laporanDrain []string
	bacaPemenang := func(ctx context.Context, providerID string) string {
		aktif, err := normal.Active(ctx, providerID)
		if err != nil || aktif == nil {
			return ""
		}
		return aktif.ID
	}
	reg.jalankan(ctx, bacaPemenang, func(_ context.Context, providerID string) {
		laporanDrain = append(laporanDrain, providerID)
	})
	if len(laporanDrain) != 1 || laporanDrain[0] != provider.ID {
		t.Fatalf("laporan drain = %v, mau [%s]", laporanDrain, provider.ID)
	}
}
