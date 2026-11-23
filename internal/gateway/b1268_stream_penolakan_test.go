package gateway

import (
	"net/http"
	"testing"
)

// ---------------------------------------------------------------------------
// B-1268 — penolakan awal mencatat stream yang DIMINTA klien
// ---------------------------------------------------------------------------
//
// Temuan kampanye H26 (Codex): request Responses stream=true yang gugur
// di validasi tercatat stream=f di baris requests, karena j.stream hanya
// dipasang pasangKeputusan di akhir persiapan. Uji ini mengunci tiga
// permukaan penolakan: validasi Responses (sebelum persiapan sama
// sekali), penolakan di dalam persiapan (model tak dikenal), dan
// kontrol negatif tanpa stream — nilai yang sampai ke pencatat adalah
// nilai yang ditulis ke kolom stream baris requests (internal/usage
// record.go memetakan Event.Stream apa adanya).

func TestB1268PenolakanResponsesStreamTercatat(t *testing.T) {
	s, sink := susunDenganPencatat(t, providerSukses(), nil)
	body := `{"model":"gpt-4o-mini","input":"halo","stream":true,` +
		`"tools":[{"type":"tipe_asing_xyz","name":"alat"}]}`
	w := s.panggil(t, http.MethodPost, "/responses", body, nil)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, mau 400 penolakan validasi (body: %s)", w.Code, w.Body.String())
	}
	ev := sink.satu(t)
	if !ev.Stream {
		t.Error("penolakan validasi atas request stream=true tercatat stream=f; kueri forensik berbasis stream akan melewatkannya")
	}
	if ev.StatusCode != http.StatusBadRequest {
		t.Errorf("status tercatat = %d, mau 400", ev.StatusCode)
	}
}

func TestB1268PenolakanModelStreamTercatat(t *testing.T) {
	s, sink := susunDenganPencatat(t, providerSukses(), nil)
	// Model berbentuk UUID ditolak selesaikanModel di dalam persiapan,
	// sebelum pasangKeputusan sempat berjalan.
	body := `{"model":"123e4567-e89b-12d3-a456-426614174000","stream":true,` +
		`"messages":[{"role":"user","content":"hai"}]}`
	w := s.panggil(t, http.MethodPost, "/chat/completions", body, nil)
	if w.Code != http.StatusNotFound {
		t.Fatalf("status = %d, mau 404 model tak dikenal (body: %s)", w.Code, w.Body.String())
	}
	if ev := sink.satu(t); !ev.Stream {
		t.Error("penolakan model atas request stream=true tercatat stream=f")
	}
}

func TestB1268PenolakanTanpaStreamTetapFalse(t *testing.T) {
	s, sink := susunDenganPencatat(t, providerSukses(), nil)
	body := `{"model":"gpt-4o-mini","input":"halo",` +
		`"tools":[{"type":"tipe_asing_xyz","name":"alat"}]}`
	w := s.panggil(t, http.MethodPost, "/responses", body, nil)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, mau 400 (body: %s)", w.Code, w.Body.String())
	}
	if ev := sink.satu(t); ev.Stream {
		t.Error("request tanpa stream tercatat stream=t; penanda tidak boleh asal menyala")
	}
}

func TestB1268StreamSuksesTetapTercatat(t *testing.T) {
	s, sink := susunDenganPencatat(t, providerSukses(), nil)
	body := `{"model":"gpt-4o-mini","stream":true,` +
		`"messages":[{"role":"user","content":"hai"}]}`
	w := s.panggil(t, http.MethodPost, "/chat/completions", body, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, mau 200 (body: %s)", w.Code, w.Body.String())
	}
	if ev := sink.satu(t); !ev.Stream {
		t.Error("stream sukses tercatat stream=f; jalur normal berubah")
	}
}
