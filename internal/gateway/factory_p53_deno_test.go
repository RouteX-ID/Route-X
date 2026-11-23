package gateway

// Uji pengunci Putaran #53 (K-3): kegagalan menyusun target relay Deno
// wajib membawa SEBAB penolakannya (port/skema tujuan + jalan keluar),
// persis seperti jalur Worker. Sebelum perbaikan, cabang Deno di
// buatTarget membuang galat PeriksaTujuanRelay dan menggantinya dengan
// pesan generik "base URL provider ... tidak sah untuk relay Deno" —
// operator yang membaca log tidak tahu apa yang salah dan bagaimana
// memperbaikinya, sementara kegagalan yang sama lewat Worker tampil
// lengkap. Dibuktikan di tingkat buatTarget (tempat pesan itu dibuang),
// bukan hanya di targetRelayDeno yang memang sudah membawa sebabnya
// (B-1287).

import (
	"context"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/security"
)

func TestP53BuatTargetDenoMembawaSebabPenolakan(t *testing.T) {
	f := pabrikUji(t, kredensialUji(), nil)
	cred := &upstream.ActiveCredential{ID: "cred-p53", Secret: security.Secret("GANTI_kunci_uji_p53")}
	target := ProviderTarget{
		ID:        "8f1f0b6e-0000-4000-8000-000000000053",
		Name:      "provider-p53",
		Kind:      providers.KindOpenAICompatible,
		BaseURL:   "https://api.contoh.internal:8443/v1",
		TimeoutMS: 3000,
	}

	_, err := f.buatTarget(context.Background(), target, cred,
		security.Secret("https://relay:tok3n-uji@proj-abc.deno.dev"), "")
	if err == nil {
		t.Fatal("buatTarget lewat relay Deno untuk tujuan :8443 = nil, mau penolakan B-1287")
	}
	if !strings.Contains(err.Error(), "8443") || !strings.Contains(err.Error(), "443") {
		t.Errorf("pesan kegagalan Deno = %q, mau menyebut port tujuan dan port yang disyaratkan", err.Error())
	}

	// Paritas: jalur Worker atas keadaan yang sama memang sudah lengkap
	// — kontrol ini memastikan asimetrinya yang tertutup, bukan dua-duanya
	// generik.
	_, err = f.buatTarget(context.Background(), target, cred,
		security.Secret("https://relay:tok3n-uji@routex-relay.akun.workers.dev"), "")
	if err == nil || !strings.Contains(err.Error(), "8443") {
		t.Errorf("pesan kegagalan Worker = %v, mau menyebut 8443", err)
	}
}
