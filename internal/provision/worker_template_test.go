package provision

import (
	"strings"
	"testing"
)

// TestTemplateRelayWorkerPengunci menegaskan tekstual sifat-sifat template
// Worker yang tidak tertangkap uji perilaku Go (template adalah string yang
// dipasang apa adanya ke Cloudflare Workers), menyamai pengunci template
// Deno di fase36_relay_test.go: token wajib & fail-closed, host tujuan
// wajib, higiene hop-by-hop (B-726), 502 umum (B-727), dan perbandingan
// token konstan-waktu (B-728).
func TestTemplateRelayWorkerPengunci(t *testing.T) {
	s := WorkerRelayScriptTemplate

	// Token dibaca dari secret Worker dan WAJIB ada: tanpa secret, semua
	// request ditolak 503 (fail-closed) — bukan diteruskan tanpa periksa.
	for _, frag := range []string{
		`env.ROUTEX_RELAY_TOKEN`,
		`relay token belum dikonfigurasi`,
		`responsGalat(503`,
		`responsGalat(401`,
	} {
		if !strings.Contains(s, frag) {
			t.Errorf("template Worker tidak memuat fragmen fail-closed/token %q", frag)
		}
	}

	// B-728: perbandingan token konstan-waktu, bukan !== mentah.
	if !strings.Contains(s, "tokenSama") {
		t.Error("fungsi perbandingan token konstan-waktu tidak ditemukan (B-728)")
	}
	if strings.Contains(s, `!== relayToken`) {
		t.Error("template Worker masih membandingkan token dengan !== (B-728)")
	}

	// Host tujuan wajib dari header; tidak ada tebakan bawaan ala
	// api.openai.com (audit3 V-EO-02).
	if !strings.Contains(s, `req.headers.get("x-target-host")`) {
		t.Error("template Worker tidak membaca x-target-host")
	}
	if !strings.Contains(s, `x-target-host wajib ada`) {
		t.Error("template Worker tidak menolak request tanpa x-target-host")
	}

	// Header kendali dibuang sebelum diteruskan ke upstream.
	for _, frag := range []string{
		`newHeaders.delete("x-target-host")`,
		`newHeaders.delete("x-relay-token")`,
		`newHeaders.delete("host")`,
	} {
		if !strings.Contains(s, frag) {
			t.Errorf("template Worker tidak membuang header kendali %q", frag)
		}
	}

	// B-726: daftar header hop-by-hop standar dibuang, termasuk header
	// yang dinamai nilai Connection.
	for _, frag := range []string{
		`"connection"`, `"keep-alive"`, `"proxy-connection"`,
		`"proxy-authorization"`, `"proxy-authenticate"`,
		`"te"`, `"trailer"`, `"upgrade"`,
		`newHeaders.delete(nama)`,
		`req.headers.get("connection")`,
	} {
		if !strings.Contains(s, frag) {
			t.Errorf("template Worker tidak memuat fragmen hop-by-hop %q (B-726)", frag)
		}
	}

	// B-727: body 502 pesan umum; rincian galat hanya ke log Worker.
	if strings.Contains(s, "String(err)") {
		t.Error("template Worker membocorkan String(err) ke body 502 (B-727)")
	}
	if !strings.Contains(s, `"relay upstream error"`) {
		t.Error("body 502 umum Worker tidak ditemukan (B-727)")
	}
	if !strings.Contains(s, "console.error") {
		t.Error("rincian galat Worker tidak dicatat ke log (B-727)")
	}
}
