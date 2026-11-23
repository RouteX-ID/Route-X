package gateway

import (
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// P58 K-1: muatan base64 data URI TIDAK ikut teks yang diperiksa penyaring
// konten — janji tertulis di teksPermintaan/teksJawaban ("data URI gambar
// ... bukan teks yang bermakna bagi pola konten ... datanya tidak [ikut]").
// Sebelum perbaikan, URL data URI disumbang utuh sehingga pola bisa
// terpicu oleh urutan huruf acak di dalam data gambar yang sah, dan setiap
// aturan berjalan atas megabyte base64. Kepala deklarasinya tetap ikut
// (ia teks yang dipilih peminta, setara URL), dan URL jauh tetap utuh.

func TestP58TeksPermintaanDataURITidakIkut(t *testing.T) {
	req := &providers.ChatRequest{
		Messages: []providers.Message{
			{
				Role: providers.RoleUser,
				Parts: []providers.ContentPart{
					{Type: providers.PartTypeText, Text: "lihat gambar ini"},
					{Type: "image_url", ImageURL: &providers.ImageURL{
						URL: "data:image/png;base64,AAAATANDA58DATAAAA",
					}},
					{Type: "image_url", ImageURL: &providers.ImageURL{
						URL: "https://contoh.invalid/TANDA58URL.png",
					}},
				},
			},
		},
	}

	teks := teksPermintaan(req)
	if strings.Contains(teks, "TANDA58DATA") {
		t.Errorf("teksPermintaan memuat muatan base64 data URI — janji pengecualiannya dilanggar\nteks: %s", teks)
	}
	if !strings.Contains(teks, "data:image/png;base64") {
		t.Errorf("teksPermintaan tidak memuat kepala deklarasi data URI\nteks: %s", teks)
	}
	if !strings.Contains(teks, "TANDA58URL") {
		t.Errorf("teksPermintaan tidak lagi memuat URL gambar jauh\nteks: %s", teks)
	}
}

func TestP58TeksJawabanDataURITidakIkut(t *testing.T) {
	resp := &providers.ChatResponse{
		Choices: []providers.Choice{
			{
				Message: providers.Message{
					Role: providers.RoleAssistant,
					Parts: []providers.ContentPart{
						{Type: "image_url", ImageURL: &providers.ImageURL{
							URL: "data:image/png;base64,AAAATANDA58DATAAAA",
						}},
					},
				},
			},
		},
	}

	teks := teksJawaban(resp)
	if strings.Contains(teks, "TANDA58DATA") {
		t.Errorf("teksJawaban memuat muatan base64 data URI — janji pengecualiannya dilanggar\nteks: %s", teks)
	}
	if !strings.Contains(teks, "data:image/png;base64") {
		t.Errorf("teksJawaban tidak memuat kepala deklarasi data URI\nteks: %s", teks)
	}
}

func TestP58TeksURLGambar(t *testing.T) {
	if got := teksURLGambar("https://contoh.invalid/a.png"); got != "https://contoh.invalid/a.png" {
		t.Errorf("URL jauh berubah: %q", got)
	}
	if got := teksURLGambar("data:image/png;base64,QUJD"); got != "data:image/png;base64" {
		t.Errorf("kepala data URI salah: %q", got)
	}
	if got := teksURLGambar("data:,halo"); got != "data:" {
		t.Errorf("data URI tanpa jenis media salah: %q", got)
	}
}
