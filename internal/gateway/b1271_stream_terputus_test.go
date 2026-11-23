package gateway

import (
	"net/http"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// ---------------------------------------------------------------------------
// B-1271 — stream terputus di tengah tercatat dengan status kegagalan
// ---------------------------------------------------------------------------
//
// Sesudah !201 (penyatuan jalur streaming), stream Responses yang putus
// di tengah tercatat 200/stream_aborted — di biner lama jalur ini
// mencatat 502/upstream_error. Kueri forensik berbasis status >= 500
// (atau >= 400) melewatkan baris-baris itu. Keputusan induk: pencatatan
// mempertahankan status yang menandai kegagalan — status setara dari
// pemetaan httpUntuk (stream_aborted -> 502 upstream_error) — sementara
// error_type tetap kind terinci. Status yang DITERIMA klien tidak
// berubah: header 200 memang sudah terkirim.

func TestB1271ResponsesStreamTerputusTercatat502(t *testing.T) {
	prov := penyediaAliran([]*providers.StreamEvent{
		peristiwa("ha"),
	}, &providers.Error{Kind: providers.ErrKindStreamAborted, Provider: "utama", Message: "aliran terputus"})
	s, sink := susunDenganPencatat(t, prov, nil)

	w := s.panggil(t, http.MethodPost, "/responses", bodyResponsesStream, ctxDenganKey("k-1", "u-1"))
	if w.Code != http.StatusOK {
		t.Fatalf("status terkirim = %d, mau 200 (header sudah terkunci)", w.Code)
	}
	ev := sink.satu(t)
	if ev.StatusCode != http.StatusBadGateway {
		t.Errorf("status tercatat = %d, mau 502 supaya kueri forensik berbasis status menemukannya", ev.StatusCode)
	}
	if ev.ErrorType != string(providers.ErrKindStreamAborted) {
		t.Errorf("error_type = %q, mau stream_aborted (kind terinci dipertahankan)", ev.ErrorType)
	}
	if ev.ErrorCode != "upstream_error" {
		t.Errorf("error_code = %q, mau upstream_error (kode setara httpUntuk)", ev.ErrorCode)
	}
}

func TestB1271ResponsesStreamSuksesTetap200(t *testing.T) {
	prov := penyediaAliran([]*providers.StreamEvent{
		peristiwa("ha"),
		peristiwa("lo"),
		{FinishReason: providers.FinishStop, Usage: &providers.Usage{InputTokens: 5, OutputTokens: 2, TotalTokens: 7}},
	}, nil)
	s, sink := susunDenganPencatat(t, prov, nil)

	w := s.panggil(t, http.MethodPost, "/responses", bodyResponsesStream, ctxDenganKey("k-1", "u-1"))
	if w.Code != http.StatusOK {
		t.Fatalf("status terkirim = %d, mau 200 (body: %s)", w.Code, w.Body.String())
	}
	ev := sink.satu(t)
	if ev.StatusCode != http.StatusOK {
		t.Errorf("status tercatat = %d, mau 200 untuk stream sukses", ev.StatusCode)
	}
	if ev.ErrorType != "" || ev.ErrorCode != "" {
		t.Errorf("stream sukses tercatat berkategori gagal: %q / %q", ev.ErrorType, ev.ErrorCode)
	}
}
