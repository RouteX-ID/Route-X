package provision

import (
	"strings"
	"testing"
)

// Pengunci higiene relay Deno (Fase 36, MR-E; temuan W7 Putaran
// Bersih #23). Template adalah string yang di-deploy apa adanya
// ke Deno Deploy — regresi di dalamnya tidak tertangkap uji
// perilaku Go, jadi sifat-sifat W7 ditegaskan tekstual di sini
// (harness gema W7 tetap menjadi bukti perilakunya).

func TestTemplateRelayHigieneFase36(t *testing.T) {
	s := DenoProxyScriptTemplate

	// B-726: daftar header hop-by-hop standar dibuang, termasuk
	// header yang dinamai nilai Connection.
	for _, frag := range []string{
		`"connection"`, `"keep-alive"`, `"proxy-connection"`,
		`"proxy-authorization"`, `"proxy-authenticate"`,
		`"te"`, `"trailer"`, `"upgrade"`,
		`newHeaders.delete(nama)`,
		`req.headers.get("connection")`,
	} {
		if !strings.Contains(s, frag) {
			t.Errorf("template relay tidak memuat fragmen hop-by-hop %q (B-726)", frag)
		}
	}

	// B-727: body 502 pesan umum; String(err) tidak boleh lagi
	// menjadi body respons; rincian hanya ke console.error.
	if strings.Contains(s, "String(err)") {
		t.Error("template relay masih membocorkan String(err) ke body 502 (B-727)")
	}
	if !strings.Contains(s, `"relay upstream error"`) {
		t.Error("body 502 umum relay tidak ditemukan (B-727)")
	}
	if !strings.Contains(s, "console.error") {
		t.Error("rincian galat relay tidak dicatat ke log relay (B-727)")
	}

	// B-728: perbandingan token konstan-waktu, bukan !== mentah.
	if !strings.Contains(s, "tokenSama") {
		t.Error("fungsi perbandingan token konstan-waktu tidak ditemukan (B-728)")
	}
	if strings.Contains(s, `!== relayToken`) {
		t.Error("template relay masih membandingkan token dengan !== (B-728)")
	}
}
