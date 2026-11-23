package gateway

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/security"
)

// TestFactoryRelayWorkerMenyusunTarget membuktikan protokol relay Worker
// menyamai relay Deno (base = host relay + path asal, x-target-host,
// x-relay-token dari password userinfo) dengan SATU perbedaan yang
// disengaja: token WAJIB. Pool Worker tanpa token adalah open relay
// berbekal kerahasiaan URL (pola 9router yang ditolak studi referensi),
// jadi konstruksi targetnya gagal — bukan berjalan tanpa autentikasi.
func TestFactoryRelayWorkerMenyusunTarget(t *testing.T) {
	relay, err := url.Parse("https://relay:tok3n-uji@routex-relay.akun.workers.dev")
	if err != nil {
		t.Fatalf("parse relay: %v", err)
	}

	// Host Code Assist — host yang sama yang DITOLAK gerbang AI Gateway —
	// sah lewat relay generik, dengan path asal kosong dipertahankan.
	base, header, err := targetRelayWorker("https://daily-cloudcode-pa.googleapis.com", relay)
	if err != nil {
		t.Fatalf("targetRelayWorker: %v", err)
	}
	if base != "https://routex-relay.akun.workers.dev" {
		t.Errorf("base = %q, ingin host worker tanpa tambahan path", base)
	}
	if header["x-target-host"] != "daily-cloudcode-pa.googleapis.com" {
		t.Errorf("x-target-host = %q, ingin daily-cloudcode-pa.googleapis.com", header["x-target-host"])
	}
	if header["x-relay-token"] != "tok3n-uji" {
		t.Errorf("x-relay-token = %q, ingin tok3n-uji", header["x-relay-token"])
	}

	// Path base asal ikut terbawa, seperti pada Deno.
	base, _, err = targetRelayWorker("https://api.anthropic.com/v1", relay)
	if err != nil {
		t.Fatalf("targetRelayWorker path: %v", err)
	}
	if base != "https://routex-relay.akun.workers.dev/v1" {
		t.Errorf("base = %q, ingin host worker + /v1", base)
	}

	// Tiga bentuk "tanpa token" semuanya ditolak: tanpa userinfo, userinfo
	// tanpa password, dan password kosong.
	for _, mentah := range []string{
		"https://akun.workers.dev",
		"https://relay@akun.workers.dev",
		"https://relay:@akun.workers.dev",
	} {
		tanpa, _ := url.Parse(mentah)
		if _, _, err := targetRelayWorker("https://api.openai.com/v1", tanpa); err == nil ||
			!strings.Contains(err.Error(), "token") {
			t.Errorf("targetRelayWorker(%s) err = %v, ingin penolakan token kosong", mentah, err)
		}
	}

	// Regresi: toleransi lama relay Deno terhadap pool tanpa token TIDAK
	// berubah — yang diperketat hanya keluarga Worker.
	relayDenoPolos, _ := url.Parse("https://proj-abc.deno.dev")
	if _, _, err := targetRelayDeno("https://api.openai.com/v1", relayDenoPolos); err != nil {
		t.Errorf("targetRelayDeno tanpa token kini ditolak (%v), ingin tetap ditoleransi", err)
	}
}

// TestFactoryRelayWorkerJalurPabrik membuktikan keluarga Worker di seluruh
// jalur pabrik: konstruksi untuk host yang ditolak AI Gateway kini bisa,
// pool tanpa token gagal-tertutup, dan kegagalan mengambil URL pool juga
// gagal-tertutup (tidak ada konstruksi diam-diam tanpa egress).
func TestFactoryRelayWorkerJalurPabrik(t *testing.T) {
	pool := "8f1f0b6e-0000-4000-8000-00000000w001"

	// Antigravity (Google, host Code Assist) lewat pool Worker ber-token:
	// adapter terbangun — pertanyaan uji B-1247 kini bisa mencapai jaringan.
	eg := &sumberEgress{url: security.Secret("https://relay:tok3n-uji@routex-relay.akun.workers.dev")}
	f := pabrikUji(t, kredensialUji(), eg)
	c := kandidatUji(providers.KindGoogle, "https://daily-cloudcode-pa.googleapis.com")
	c.EgressPoolID = &pool
	if _, err := f.Provider(context.Background(), c); err != nil {
		t.Fatalf("Provider Google Code Assist via Worker: %v", err)
	}

	// Pool Worker yang sama TANPA token: konstruksi ditolak menyebut
	// token. Sebagai forward proxy (perilaku sebelum keluarga ini ada)
	// URL ini akan diterima — penolakan inilah fail-closed-nya.
	egPolos := &sumberEgress{url: security.Secret("https://routex-relay.akun.workers.dev")}
	fPolos := pabrikUji(t, kredensialUji(), egPolos)
	cPolos := kandidatUji(providers.KindGoogle, "https://daily-cloudcode-pa.googleapis.com")
	cPolos.EgressPoolID = &pool
	if _, err := fPolos.Provider(context.Background(), cPolos); err == nil ||
		!strings.Contains(err.Error(), "token") {
		t.Fatalf("Provider via Worker tanpa token: err = %v, ingin penolakan token", err)
	}

	// Regresi gerbang lama utuh: host Code Assist lewat pool AI Gateway
	// tetap ditolak eksplisit — keluarga Worker tidak melonggarkannya.
	egCF := &sumberEgress{url: security.Secret("https://gateway.ai.cloudflare.com/v1/akun/gw")}
	fCF := pabrikUji(t, kredensialUji(), egCF)
	cCF := kandidatUji(providers.KindGoogle, "https://daily-cloudcode-pa.googleapis.com")
	cCF.EgressPoolID = &pool
	if _, err := fCF.Provider(context.Background(), cCF); err == nil ||
		!strings.Contains(err.Error(), "tidak bisa melayani") {
		t.Fatalf("Provider Code Assist via AI Gateway: err = %v, ingin penolakan eksplisit", err)
	}

	// Bukti konstruksi benar-benar menimpa base ke relay (bukan forward
	// proxy): target localhost akan DITOLAK PeriksaHostTujuan bila URL
	// pool diperlakukan sebagai forward proxy (lihat
	// TestFactoryNamaPrivatDiBalikProxy); lewat relay, base hasil adalah
	// host worker sehingga konstruksi lolos.
	//
	// Bentuk tujuannya https port standar sejak B-1287: fixture lama
	// http://localhost:19321 persis kombinasi yang kini ditolak
	// PeriksaTujuanRelay (templat relay memaksa https:443, jadi tujuan
	// semacam itu tidak bisa dihormati) — yang diuji di sini adalah
	// diskriminasi rewrite-vs-proxy pada HOST-nya, dan localhost tetap
	// menjadi pembeda itu dalam bentuk https.
	cLokal := kandidatUji(providers.KindOpenAI, "https://localhost/v1")
	cLokal.EgressPoolID = &pool
	if _, err := f.Provider(context.Background(), cLokal); err != nil {
		t.Fatalf("Provider localhost via relay Worker: %v", err)
	}

	// Fail-closed resolusi pool: sumber egress gagal → Provider gagal,
	// tidak ada adapter tanpa egress yang diam-diam dibangun.
	egRusak := &sumberEgress{err: errors.New("pool tidak ditemukan")}
	fRusak := pabrikUji(t, kredensialUji(), egRusak)
	cRusak := kandidatUji(providers.KindGoogle, "https://daily-cloudcode-pa.googleapis.com")
	cRusak.EgressPoolID = &pool
	if _, err := fRusak.Provider(context.Background(), cRusak); err == nil {
		t.Fatal("Provider dengan sumber egress gagal tetap terbangun, ingin gagal-tertutup")
	}
}
