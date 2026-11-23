package google

import (
	"bytes"
	"context"
	"log/slog"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// tangkapLogDefault mengganti logger slog bawaan dengan penangkap teks
// selama test berjalan, lalu memulihkannya. Log bentuk B-1248 ditulis
// lewat slog.Default() (pola fallback logger repo), jadi inilah jalur
// penangkapannya.
func tangkapLogDefault(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	lama := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&buf, nil)))
	t.Cleanup(func() { slog.SetDefault(lama) })
	return &buf
}

// TestB1248ThoughtSignatureSajaDitolakDanBentukTercatat adalah pengunci
// B-1248 sisi penerjemah: kandidat MAX_TOKENS yang hanya memuat part
// thoughtSignature tanpa teks (keadaan model thinking yang anggaran
// tokennya habis di dalam thinking) tetap ditolak JUJUR oleh penjaga
// kekosongan B-298 untuk jalur umum — signature bukan konten — DAN
// penolakannya kini meninggalkan log WARN berisi bentuk ringkas
// respons (finishReason, jenis part, usage) TANPA isi signature/teks.
func TestB1248ThoughtSignatureSajaDitolakDanBentukTercatat(t *testing.T) {
	const sigRahasia = "TANDATANGAN-PALSU-B1248-JANGAN-TERCATAT"
	body := `{"candidates":[{"index":0,"content":{"role":"model","parts":[{"thoughtSignature":"` + sigRahasia + `"}]},"finishReason":"MAX_TOKENS"}],"usageMetadata":{"promptTokenCount":11,"candidatesTokenCount":1,"thoughtsTokenCount":1,"totalTokenCount":12}}`
	buf := tangkapLogDefault(t)
	p, _ := newServer(t, jsonHandler(http.StatusOK, body))
	_, err := p.ChatCompletion(context.Background(), simpleRequest())
	if err == nil {
		t.Fatalf("ChatCompletion berhasil untuk kandidat thoughtSignature-saja — penjaga B-298 longgar")
	}
	if e := providers.AsError(err); e == nil || e.Kind != providers.ErrKindServer {
		t.Fatalf("error = %v, mau *providers.Error berkelas server", err)
	}
	if !strings.Contains(err.Error(), "tidak memuat konten yang bisa diterjemahkan") {
		t.Fatalf("pesan error = %q, mau pesan penjaga B-298", err.Error())
	}
	log := buf.String()
	for _, mau := range []string{"MAX_TOKENS", "thoughtSignature", "thoughts=1", "prompt=11"} {
		if !strings.Contains(log, mau) {
			t.Errorf("log bentuk tidak memuat %q; log: %s", mau, log)
		}
	}
	if strings.Contains(log, sigRahasia) {
		t.Errorf("log bentuk membocorkan isi thoughtSignature; log: %s", log)
	}
}

// TestB1248TanpaKandidatBentukTercatat mengunci titik penolakan kedua
// B-1248: respons tanpa kandidat tetap gagal dengan pesan kandidat,
// dan bentuk ringkasnya (kandidat=0 beserta usage) tercatat di log.
func TestB1248TanpaKandidatBentukTercatat(t *testing.T) {
	body := `{"candidates":[],"usageMetadata":{"promptTokenCount":5,"candidatesTokenCount":0,"thoughtsTokenCount":0,"totalTokenCount":5}}`
	buf := tangkapLogDefault(t)
	p, _ := newServer(t, jsonHandler(http.StatusOK, body))
	_, err := p.ChatCompletion(context.Background(), simpleRequest())
	if err == nil {
		t.Fatalf("ChatCompletion berhasil untuk respons tanpa kandidat")
	}
	if !strings.Contains(err.Error(), "tidak memuat kandidat jawaban") {
		t.Fatalf("pesan error = %q, mau pesan tanpa-kandidat", err.Error())
	}
	log := buf.String()
	if !strings.Contains(log, "kandidat=0") {
		t.Errorf("log bentuk tidak memuat jumlah kandidat 0; log: %s", log)
	}
	if !strings.Contains(log, "prompt=5") {
		t.Errorf("log bentuk tidak memuat usage prompt=5; log: %s", log)
	}
}

// TestB1248ThoughtBerteksBesertaTeksLolos adalah kontrol B-1248:
// kandidat yang thought-nya MEMBAWA teks (ringkasan penalaran) beserta
// part teks jawaban tetap lolos persis seperti sebelumnya — perbaikan
// diagnosabilitas tidak mengubah semantik penerimaan.
func TestB1248ThoughtBerteksBesertaTeksLolos(t *testing.T) {
	body := `{"candidates":[{"index":0,"content":{"role":"model","parts":[{"thought":true,"text":"memikirkan jawaban","thoughtSignature":"c2ln"},{"text":"pong"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":4,"candidatesTokenCount":3,"thoughtsTokenCount":2,"totalTokenCount":7}}`
	p, _ := newServer(t, jsonHandler(http.StatusOK, body))
	resp, err := p.ChatCompletion(context.Background(), simpleRequest())
	if err != nil {
		t.Fatalf("ChatCompletion gagal untuk kandidat thought berteks: %v", err)
	}
	if len(resp.Choices) != 1 {
		t.Fatalf("choices = %d, mau 1", len(resp.Choices))
	}
	msg := resp.Choices[0].Message
	if msg.ReasoningContent != "memikirkan jawaban" {
		t.Errorf("ReasoningContent = %q, mau ringkasan thought", msg.ReasoningContent)
	}
	if msg.Content != "pong" {
		t.Errorf("Content = %q, mau %q", msg.Content, "pong")
	}
}
