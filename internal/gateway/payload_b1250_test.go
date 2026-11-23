package gateway

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// TestJejakMenyimpanPayloadPermintaan adalah pengunci B-1250 di sisi
// gateway: satu permintaan chat yang badannya dibaca menghasilkan payload
// tersimpan berisi body request MENTAH persis seperti dikirim klien, body
// respons persis seperti diterima klien, dan header yang sudah disaring
// (kredensial tidak boleh ada, header jinak tetap ada).
func TestJejakMenyimpanPayloadPermintaan(t *testing.T) {
	s, sink := susunDenganPencatat(t, providerSukses(), nil)

	w := panggilDenganHeader(t, s, "/chat/completions", bodyChat,
		map[string]string{
			"Content-Type":  "application/json",
			"Authorization": "Bearer GANTI_rahasia",
			"X-Api-Key":     "GANTI_kunci",
			"Cookie":        "sesi=GANTI_sesi",
			"X-Jejak-Uji":   "hadir",
		}, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200: %s", w.Code, w.Body.String())
	}

	ev := sink.satu(t)
	if ev.Payload == nil {
		t.Fatal("Payload kosong pada permintaan yang badannya dibaca — endpoint payload akan tetap 404")
	}
	p := ev.Payload
	if string(p.RequestBody) != bodyChat {
		t.Errorf("RequestBody = %s, mau body klien apa adanya %s", p.RequestBody, bodyChat)
	}
	if string(p.ResponseBody) != rawUpstream {
		t.Errorf("ResponseBody = %s, mau body yang diterima klien %s", p.ResponseBody, rawUpstream)
	}

	var reqH map[string]string
	if err := json.Unmarshal(p.RequestHeaders, &reqH); err != nil {
		t.Fatalf("RequestHeaders bukan objek JSON: %v", err)
	}
	for _, nama := range []string{"Authorization", "X-Api-Key", "Cookie"} {
		if _, ada := reqH[nama]; ada {
			t.Errorf("header kredensial %q ikut tersimpan: %s", nama, p.RequestHeaders)
		}
	}
	if strings.Contains(string(p.RequestHeaders), "GANTI_") {
		t.Errorf("nilai kredensial bocor ke RequestHeaders: %s", p.RequestHeaders)
	}
	if reqH["X-Jejak-Uji"] != "hadir" {
		t.Errorf("header jinak X-Jejak-Uji hilang dari tangkapan: %s", p.RequestHeaders)
	}

	var resH map[string]string
	if err := json.Unmarshal(p.ResponseHeaders, &resH); err != nil {
		t.Fatalf("ResponseHeaders bukan objek JSON: %v", err)
	}
	if !strings.HasPrefix(resH["Content-Type"], "application/json") {
		t.Errorf("ResponseHeaders Content-Type = %q", resH["Content-Type"])
	}
	if p.Truncated {
		t.Error("Truncated terisi pada payload kecil")
	}
	mau := len(p.RequestHeaders) + len(p.RequestBody) + len(p.ResponseHeaders) + len(p.ResponseBody)
	if p.SizeBytes != mau {
		t.Errorf("SizeBytes = %d, mau %d (jumlah byte komponen tersimpan)", p.SizeBytes, mau)
	}
}

// TestJejakPayloadAliranDisimpanSebagaiString: badan SSE bukan JSON yang sah,
// jadi bentuk simpannya string JSON berisi teks aliran apa adanya — yang
// dirender UI sebagai teks.
func TestJejakPayloadAliranDisimpanSebagaiString(t *testing.T) {
	s, sink := susunDenganPencatat(t, providerSukses(), nil)

	w := s.panggil(t, http.MethodPost, "/chat/completions",
		`{"model":"gpt-4o-mini","stream":true,"messages":[{"role":"user","content":"hai"}]}`, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200: %s", w.Code, w.Body.String())
	}

	ev := sink.satu(t)
	if ev.Payload == nil {
		t.Fatal("Payload kosong pada permintaan streaming")
	}
	var sebagaiString string
	if err := json.Unmarshal(ev.Payload.ResponseBody, &sebagaiString); err != nil {
		t.Fatalf("ResponseBody aliran bukan string JSON: %v (%s)", err, ev.Payload.ResponseBody)
	}
	if !strings.Contains(sebagaiString, "data:") || !strings.Contains(sebagaiString, "hai") {
		t.Errorf("isi aliran tersimpan tidak memuat SSE klien: %q", sebagaiString)
	}
}

// TestJejakTanpaBadanTerbacaTidakAdaPayload: permintaan yang ditolak SEBELUM
// badannya selesai dibaca/diurai tidak menghasilkan payload — tidak ada body
// yang bisa disimpan dan mengarangnya berarti berbohong ke inspector.
func TestJejakTanpaBadanTerbacaTidakAdaPayload(t *testing.T) {
	s, sink := susunDenganPencatat(t, providerSukses(), nil)

	w := panggilDenganHeader(t, s, "/chat/completions", `{"model":`,
		map[string]string{"Content-Type": "application/json"}, nil)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, mau 400 untuk JSON cacat: %s", w.Code, w.Body.String())
	}

	ev := sink.satu(t)
	if ev.Payload != nil {
		t.Errorf("Payload terisi pada permintaan yang badannya tidak pernah terurai: %+v", ev.Payload)
	}
}
