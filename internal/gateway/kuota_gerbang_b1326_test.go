package gateway

// Spek pengunci B-1326 (Putaran Bersih #35, K35-11).
//
// sesiTerbuktiHabis menjalankan selesaikanProject — panggilan jaringan
// loadCodeAssist dengan timeout 10 detik — SEBELUM ringkasanSesi sempat
// membaca cache. Untuk sesi yang project-nya permanen kosong (keadaan
// tetap bagi akun yang project-nya tak pernah terbit), tidak ada hasil
// resolusi yang tersimpan dan tidak ada cache negatif, jadi SETIAP
// konsultasi gerbang membayar satu panggilan upstream walau ringkasan
// kuotanya sendiri segar di cache. Permukaan admin memeriksa cache
// SEBELUM resolusi project; gerbang kini mengikuti urutan yang sama:
// ringkasan segar di cache menjawab tanpa menyentuh resolusi project.

import (
	"context"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/security"
)

func TestB1326SesiTanpaProjectCacheMenghindariLoadCodeAssistBerulang(t *testing.T) {
	klien := &klienKuotaPalsu{summary: ringkasanHabisKuotaUji(), project: ""}
	cand := kandidatAntigravityUji("ag")
	meta := sesiKuotaUji("sesi-ag", cand.ProviderID, "kred-ag")
	meta.CodeAssistProject = nil // project belum pernah terselesaikan
	sesi := &sesiKuotaPalsu{perProv: map[string][]*upstream.OAuthSessionMeta{
		cand.ProviderID: {meta},
	}}
	g := NewGerbangKuota(GerbangKuotaDeps{
		Sesi:       sesi,
		Kredensial: &revealKuotaPalsu{perKred: map[string]security.Secret{"kred-ag": security.Secret(tokenKuotaUji)}},
		Klien:      klien,
		// PenyimpanProject sengaja tidak dipasang dan klien mengembalikan
		// project kosong: tidak ada yang bisa disimpan, jadi satu-satunya
		// yang boleh mencegah panggilan kedua adalah cache ringkasan.
	})
	ctx := context.Background()
	if !g.ProviderHabis(ctx, cand) {
		t.Fatalf("konsultasi pertama: ProviderHabis = false, mau true (ringkasan habis)")
	}
	if !g.ProviderHabis(ctx, cand) {
		t.Fatalf("konsultasi kedua: ProviderHabis = false, mau true (dari cache)")
	}
	if got := klien.jumlahPanggilan(); got != 1 {
		t.Errorf("AmbilKuotaSummary terpanggil %d kali, mau 1 (cache summary bekerja)", got)
	}
	klien.mu.Lock()
	projCalls := klien.panggilanProj
	klien.mu.Unlock()
	if projCalls != 1 {
		t.Errorf("LoadCodeAssistProject terpanggil %d kali dalam 2 konsultasi berurutan, mau 1: "+
			"resolusi project berjalan sebelum cache summary diperiksa", projCalls)
	}
}
