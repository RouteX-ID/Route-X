package gateway

// Uji pengunci AR01/B-1949 (audit Astra): tahap persiapan kandidat —
// PeriksaBatasProvider, PeriksaKolomProvider, lalu pembuatan adapter —
// dulu disalin literal di setiap permukaan protokol (Chat, Messages,
// Responses, streaming keduanya, tier combo, embeddings), sehingga
// perubahan urutan kebijakan harus disalin ke sepuluh tempat. Kini
// urutan itu hidup di satu fungsi siapkanAdapterKandidat; pemanggilan
// ChatCompletion/ChatCompletionStream/Embeddings serta context dan
// model khusus tier tetap terpisah di tiap permukaan.

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/ratelimit"
)

// TestAR01PersiapanKandidatSatuTempat mengunci struktur hasil
// ekstraksi: kedua pemeriksaan batas hanya dipanggil dari satu
// tempat (fungsi persiapan), fungsi itu dipakai kesepuluh titik
// eksekusi kandidat, dan pemanggilan upstream per mode tidak ikut
// dilebur.
func TestAR01PersiapanKandidatSatuTempat(t *testing.T) {
	entri, err := os.ReadDir(".")
	if err != nil {
		t.Fatalf("ReadDir: %v", err)
	}
	var batas, kolom, siapkan, chat, alir, embed int
	var berkasSiapkan string
	for _, e := range entri {
		nama := e.Name()
		if e.IsDir() || !strings.HasSuffix(nama, ".go") ||
			strings.HasSuffix(nama, "_test.go") || nama == "guard.go" {
			continue
		}
		isi, err := os.ReadFile(nama)
		if err != nil {
			t.Fatalf("ReadFile %s: %v", nama, err)
		}
		s := string(isi)
		batas += strings.Count(s, ".PeriksaBatasProvider(")
		kolom += strings.Count(s, ".PeriksaKolomProvider(")
		if n := strings.Count(s, "h.siapkanAdapterKandidat("); n > 0 {
			siapkan += n
			if strings.Contains(s, "func (h *Handlers) siapkanAdapterKandidat(") {
				berkasSiapkan = nama
				// Urutan tetap di dalam fungsi persiapan: batas
				// kebijakan, kolom provider, baru adapter.
				iBatas := strings.Index(s, ".PeriksaBatasProvider(")
				iKolom := strings.Index(s, ".PeriksaKolomProvider(")
				iAdapter := strings.Index(s[iKolom:], "h.adapter(")
				if iBatas < 0 || iKolom < 0 || iBatas > iKolom || iAdapter < 0 {
					t.Errorf("%s: urutan persiapan bukan batas -> kolom -> adapter", nama)
				}
			}
		}
		chat += strings.Count(s, "p.ChatCompletion(")
		alir += strings.Count(s, "p.ChatCompletionStream(")
		embed += strings.Count(s, "prov.Embeddings(ctx,")
	}
	if batas != 1 || kolom != 1 {
		t.Errorf("panggilan PeriksaBatasProvider=%d PeriksaKolomProvider=%d di luar guard.go, mau masing-masing 1 (satu fungsi persiapan)", batas, kolom)
	}
	// 10 titik eksekusi: chat, messages, responses, streaming
	// chat/messages/responses, tier combo ketiganya, embeddings dan
	// tier embeddings.
	if siapkan != 10 {
		t.Errorf("h.siapkanAdapterKandidat dipanggil %d kali, mau 10", siapkan)
	}
	if berkasSiapkan == "" {
		t.Error("definisi siapkanAdapterKandidat tidak ditemukan")
	}
	// Pemanggilan upstream tetap terpisah per mode/permukaan.
	if chat != 4 || alir != 4 || embed != 2 {
		t.Errorf("panggilan upstream ChatCompletion=%d ChatCompletionStream=%d Embeddings=%d, mau 4/4/2", chat, alir, embed)
	}
}

// TestAR01UrutanPersiapanKandidat membuktikan urutan panggilan
// persiapan sama seperti salinan lama di tiap permukaan: cek batas
// kebijakan dulu, cek kolom provider kedua, adapter terakhir —
// kegagalan di satu tahap tidak menjalankan tahap sesudahnya dan
// tidak membakar kuota tahap berikutnya.
func TestAR01UrutanPersiapanKandidat(t *testing.T) {
	ctx := context.Background()
	kand := func() *upstream.RouteCandidate {
		return &upstream.RouteCandidate{
			ProviderID: "prov-ar01", ProviderName: "AR01",
			RateLimitRPM: pointerG(1),
		}
	}

	t.Run("cek pertama gagal: kolom dan adapter tidak disentuh", func(t *testing.T) {
		src := &sumberKebijakan{limits: []*policy.RateLimit{{
			Scope: policy.ScopeProvider, ScopeID: "prov-ar01",
			RequestsPerMinute: pointerG(1), Enabled: true,
		}}}
		g := NewGuard(GuardDeps{
			Rates:   ratelimit.NewEngine(src, loggerSenyap()),
			Limiter: limiterUji(t), Logger: loggerSenyap(),
		})
		// Habiskan satu-satunya slot kebijakan provider.
		if err := g.PeriksaBatasProvider(g.DenganMemoBatas(ctx), "prov-ar01", "AR01"); err != nil {
			t.Fatalf("pemeriksaan pertama menolak: %+v", err)
		}
		factory := &pabrikTiruan{bawaan: &providerTiruan{nama: "AR01"}}
		h := &Handlers{guard: g, factory: factory, logger: loggerSenyap()}
		p, err := h.siapkanAdapterKandidat(g.DenganMemoBatas(ctx), kand())
		if p != nil || providers.AsError(err) == nil ||
			providers.AsError(err).Kind != providers.ErrKindRateLimit {
			t.Fatalf("hasil = %v, %v; mau nil + rate limit kebijakan", p, err)
		}
		if n := len(factory.urutan()); n != 0 {
			t.Errorf("adapter dibuat %d kali sesudah cek pertama gagal, mau 0", n)
		}
		// Slot kolom provider (RPM=1) wajib masih utuh.
		if err := g.PeriksaKolomProvider(g.DenganMemoBatas(ctx), kand()); err != nil {
			t.Errorf("kuota kolom ikut terbakar oleh kegagalan cek pertama: %+v", err)
		}
	})

	t.Run("cek kedua gagal: adapter tidak disentuh", func(t *testing.T) {
		g := NewGuard(GuardDeps{Limiter: limiterUji(t), Logger: loggerSenyap()})
		// Habiskan satu-satunya slot kolom provider.
		if err := g.PeriksaKolomProvider(g.DenganMemoBatas(ctx), kand()); err != nil {
			t.Fatalf("pemeriksaan kolom pertama menolak: %+v", err)
		}
		factory := &pabrikTiruan{bawaan: &providerTiruan{nama: "AR01"}}
		h := &Handlers{guard: g, factory: factory, logger: loggerSenyap()}
		p, err := h.siapkanAdapterKandidat(g.DenganMemoBatas(ctx), kand())
		if p != nil || providers.AsError(err) == nil ||
			providers.AsError(err).Kind != providers.ErrKindRateLimit {
			t.Fatalf("hasil = %v, %v; mau nil + rate limit kolom", p, err)
		}
		if n := len(factory.urutan()); n != 0 {
			t.Errorf("adapter dibuat %d kali sesudah cek kedua gagal, mau 0", n)
		}
	})

	t.Run("adapter gagal: galat terklasifikasi auth", func(t *testing.T) {
		factory := &pabrikTiruan{err: errors.New("kredensial tidak ada")}
		h := &Handlers{factory: factory, logger: loggerSenyap()}
		p, err := h.siapkanAdapterKandidat(ctx, kand())
		if p != nil || providers.AsError(err) == nil ||
			providers.AsError(err).Kind != providers.ErrKindAuth {
			t.Fatalf("hasil = %v, %v; mau nil + auth", p, err)
		}
		if u := factory.urutan(); len(u) != 1 || u[0] != "AR01" {
			t.Errorf("urutan pembuatan adapter = %v, mau [AR01]", u)
		}
	})

	t.Run("sukses: adapter kandidat diserahkan", func(t *testing.T) {
		prov := &providerTiruan{nama: "AR01"}
		factory := &pabrikTiruan{bawaan: prov}
		h := &Handlers{factory: factory, logger: loggerSenyap()}
		p, err := h.siapkanAdapterKandidat(ctx, kand())
		if err != nil || p != providers.Provider(prov) {
			t.Fatalf("hasil = %v, %v; mau provider tiruan tanpa galat", p, err)
		}
		if u := factory.urutan(); len(u) != 1 || u[0] != "AR01" {
			t.Errorf("urutan pembuatan adapter = %v, mau [AR01]", u)
		}
	})
}
