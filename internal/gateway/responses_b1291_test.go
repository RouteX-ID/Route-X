package gateway

// Uji pengunci B-1291: pada permukaan Responses, kegagalan menulis
// peristiwa "error" di dalam gagalDiTengah TIDAK boleh menimpa kind
// kegagalan upstream yang sudah terpasang. Sebelum perbaikan,
// tandaiGagalTulis lokal di responses.go memanggil
// pasangKegagalanUpstream(ErrKindCanceled) tanpa syarat — aliran yang
// putus oleh upstream (stream_aborted) DAN tulisannya gagal tercatat
// 200/canceled, padahal klien menerima response.failed dan B-1271
// mensyaratkan 502/stream_aborted. Jalur Chat/Anthropic bersih karena
// memakai metode jejak.tandaiGagalTulis yang berpagar kind kosong;
// permukaan ini kini memakai pagar yang sama.

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// penulisGagalPadaPeristiwaError menulis normal KECUALI tulisan yang
// memuat peristiwa SSE "event: error" — mensimulasikan klien yang
// soketnya putus tepat saat gateway menerbitkan peristiwa error
// penutup aliran di dalam gagalDiTengah.
type penulisGagalPadaPeristiwaError struct {
	header http.Header
	code   int
	isi    strings.Builder
}

func (p *penulisGagalPadaPeristiwaError) Header() http.Header {
	if p.header == nil {
		p.header = make(http.Header)
	}
	return p.header
}
func (p *penulisGagalPadaPeristiwaError) WriteHeader(code int) {
	if p.code == 0 {
		p.code = code
	}
}
func (p *penulisGagalPadaPeristiwaError) Write(b []byte) (int, error) {
	if strings.Contains(string(b), "event: error") {
		return 0, errors.New("klien putus saat peristiwa error ditulis")
	}
	if p.code == 0 {
		p.code = http.StatusOK
	}
	return p.isi.Write(b)
}
func (p *penulisGagalPadaPeristiwaError) Flush() {}

func TestB1291ResponsesGagalTulisTidakMenimpaKegagalanUpstream(t *testing.T) {
	prov := penyediaAliran([]*providers.StreamEvent{
		peristiwa("ha"),
	}, &providers.Error{Kind: providers.ErrKindStreamAborted, Provider: "utama", Message: "aliran terputus"})
	s, sink := susunDenganPencatat(t, prov, nil)

	r := httptest.NewRequest(http.MethodPost, "/responses", strings.NewReader(bodyResponsesStream))
	r = r.WithContext(ctxDenganKey("k-1", "u-1"))
	w := &penulisGagalPadaPeristiwaError{}
	s.h.Routes().ServeHTTP(w, r)

	ev := sink.satu(t)
	if ev.StatusCode != http.StatusBadGateway || ev.ErrorType != string(providers.ErrKindStreamAborted) {
		t.Errorf("tercatat %d/%q, mau 502/stream_aborted — kegagalan upstream tidak boleh tertelan penanda canceled dari gagal tulis",
			ev.StatusCode, ev.ErrorType)
	}
}

// Kontrol B-1291: gagal tulis TANPA kegagalan upstream sebelumnya
// (klien pergi di tengah aliran sehat) tetap tercatat canceled —
// pagar kind-kosong tidak menelan penanda putus-klien yang sah.
func TestB1291KontrolGagalTulisMurniTetapCanceled(t *testing.T) {
	prov := penyediaAliran([]*providers.StreamEvent{
		peristiwa("ha"),
		peristiwa("lo"),
		{FinishReason: providers.FinishStop, Usage: &providers.Usage{InputTokens: 5, OutputTokens: 2, TotalTokens: 7}},
	}, nil)
	s, sink := susunDenganPencatat(t, prov, nil)

	r := httptest.NewRequest(http.MethodPost, "/responses", strings.NewReader(bodyResponsesStream))
	r = r.WithContext(ctxDenganKey("k-1", "u-1"))
	w := &penulisGagalSelektif{target: "response.output_text.delta"}
	s.h.Routes().ServeHTTP(w, r)

	ev := sink.satu(t)
	if ev.ErrorType != string(providers.ErrKindCanceled) {
		t.Errorf("error_type = %q, mau canceled untuk klien yang pergi di tengah aliran sehat", ev.ErrorType)
	}
}

// penulisGagalSelektif gagal menulis hanya tulisan yang memuat
// potongan target — mensimulasikan klien putus pada peristiwa konten.
type penulisGagalSelektif struct {
	header http.Header
	code   int
	target string
	isi    strings.Builder
}

func (p *penulisGagalSelektif) Header() http.Header {
	if p.header == nil {
		p.header = make(http.Header)
	}
	return p.header
}
func (p *penulisGagalSelektif) WriteHeader(code int) {
	if p.code == 0 {
		p.code = code
	}
}
func (p *penulisGagalSelektif) Write(b []byte) (int, error) {
	if strings.Contains(string(b), p.target) {
		return 0, errors.New("klien putus di tengah aliran")
	}
	if p.code == 0 {
		p.code = http.StatusOK
	}
	return p.isi.Write(b)
}
func (p *penulisGagalSelektif) Flush() {}
