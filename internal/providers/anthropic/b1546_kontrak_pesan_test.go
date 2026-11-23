package anthropic

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// B-1546: adapter Anthropic menyelaraskan ke kontrak providers/errors.go —
// pesan bebas upstream TIDAK lagi disimpan di providers.Error.Message.
// Message berakhir di log operator, requests.error_message, dan respons
// klien (gateway menyalinnya verbatim), sedangkan pesan upstream bisa
// memuat kembali potongan prompt pengguna. Yang menetap hanya klasifikasi
// + pesan generik per kind + kode mesin tersanitasi; teks upstream tetap
// dibaca lokal untuk sinyal klasifikasi (saldo habis, dsb.).

// penandaMentahB1546 adalah teks khas yang hanya boleh hidup di body
// upstream contoh — kemunculannya di Message/Error() berarti kebocoran.
const penandaMentahB1546 = "PENANDA-MENTAH-B1546"

func assertKontrakPesanB1546(t *testing.T, e *providers.Error, mauKind providers.ErrorKind, mauPesan, mauKode string) {
	t.Helper()
	if e == nil {
		t.Fatal("mau *providers.Error")
	}
	if e.Kind != mauKind {
		t.Errorf("Kind = %q, mau %q", e.Kind, mauKind)
	}
	if e.Message != mauPesan {
		t.Errorf("Message = %q, mau bentuk kontrak %q", e.Message, mauPesan)
	}
	if e.UpstreamCode != mauKode {
		t.Errorf("UpstreamCode = %q, mau %q", e.UpstreamCode, mauKode)
	}
	for _, permukaan := range []string{e.Message, e.Error()} {
		if strings.Contains(permukaan, penandaMentahB1546) || strings.Contains(permukaan, "ISI-PROMPT-RAHASIA") {
			t.Errorf("teks upstream mentah bocor ke permukaan yang menetap: %q", permukaan)
		}
	}
}

func TestB1546PesanUpstreamTidakDisimpanJalurStatus(t *testing.T) {
	body := `{"error":{"type":"rate_limit_error","message":"` + penandaMentahB1546 +
		`: rate limit reached untuk prompt 'ISI-PROMPT-RAHASIA pengguna' yang sangat panjang dan rinci"}}`
	p, _ := newServer(t, jsonHandler(http.StatusTooManyRequests, body))
	_, err := p.ChatCompletion(context.Background(), simpleRequest())
	assertKontrakPesanB1546(t, providers.AsError(err), providers.ErrKindRateLimit,
		"permintaan dibatasi laju oleh provider (status 429) (kode upstream: rate_limit_error)",
		"rate_limit_error")
}

func TestB1546PesanUpstreamTidakDisimpanJalurBody200(t *testing.T) {
	body := `{"type":"error","error":{"type":"overloaded_error","message":"` + penandaMentahB1546 +
		`: server sibuk memproses 'ISI-PROMPT-RAHASIA pengguna'"}}`
	p, _ := newServer(t, jsonHandler(http.StatusOK, body))
	_, err := p.ChatCompletion(context.Background(), simpleRequest())
	assertKontrakPesanB1546(t, providers.AsError(err), providers.ErrKindOverloaded,
		"upstream melaporkan galat pada respons berstatus 200 (kode upstream: overloaded_error)",
		"overloaded_error")
}

// Klasifikasi yang bergantung pada teks pesan harus tetap bekerja walau
// teksnya tidak lagi disimpan: saldo habis Anthropic tiba sebagai
// invalid_request_error 400 dan wajib menjadi kuota (failoverable).
func TestB1546KlasifikasiSaldoTetapBekerjaTanpaMenyimpanPesan(t *testing.T) {
	body := `{"error":{"type":"invalid_request_error","message":"Your credit balance is too low. ` +
		penandaMentahB1546 + ` ISI-PROMPT-RAHASIA"}}`
	p, _ := newServer(t, jsonHandler(http.StatusBadRequest, body))
	_, err := p.ChatCompletion(context.Background(), simpleRequest())
	e := providers.AsError(err)
	assertKontrakPesanB1546(t, e, providers.ErrKindQuota,
		"kuota atau saldo provider habis (status 400) (kode upstream: invalid_request_error)",
		"invalid_request_error")
	if !e.Failoverable() {
		t.Error("kegagalan kuota harus tetap failoverable")
	}
}

// Kode upstream adalah satu-satunya teks pihak ketiga yang masih disimpan;
// ia wajib tersanitasi: karakter kontrol dibuang (satu baris log tidak
// boleh dipecah dari jauh) dan panjangnya dibatasi.
func TestB1546KodeUpstreamKotorDisanitasi(t *testing.T) {
	kodeKotor := "invalid_request_error\n" + penandaMentahB1546 + "-BARIS-KEDUA-" + strings.Repeat("x", 200)
	mentah, errMarshal := json.Marshal(map[string]any{
		"error": map[string]any{"type": kodeKotor, "message": "biasa"},
	})
	if errMarshal != nil {
		t.Fatalf("marshal fixture: %v", errMarshal)
	}
	p, _ := newServer(t, jsonHandler(http.StatusBadRequest, string(mentah)))
	_, err := p.ChatCompletion(context.Background(), simpleRequest())
	e := providers.AsError(err)
	if e == nil {
		t.Fatal("mau *providers.Error")
	}
	if strings.ContainsAny(e.UpstreamCode, "\r\n") || strings.ContainsAny(e.Message, "\r\n") {
		t.Errorf("karakter kontrol lolos ke kode/pesan: %q / %q", e.UpstreamCode, e.Message)
	}
	if n := len([]rune(e.UpstreamCode)); n > 64 {
		t.Errorf("UpstreamCode %d rune, mau <= 64: %q", n, e.UpstreamCode)
	}
	if !strings.HasPrefix(e.UpstreamCode, "invalid_request_error") {
		t.Errorf("UpstreamCode = %q, mau diawali jenis aslinya", e.UpstreamCode)
	}
}
