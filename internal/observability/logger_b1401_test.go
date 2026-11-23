package observability

import (
	"bytes"
	"log/slog"
	"strings"
	"testing"
)

func loggerB1401(buf *bytes.Buffer) *slog.Logger {
	return NewLogger(buf, LoggerOptions{Level: slog.LevelDebug})
}

// Spek pengunci B-1401/B-1402 (K37-35/K37-36) — probe 1: atribut []any yang elemennya PETA berisi kredensial.
// samarkanSliceLog hanya menangani string/error/slice bersarang —
// elemen map lolos tanpa ScrubLogText.
func TestB1401LoggerSliceElemenPeta(t *testing.T) {
	var buf bytes.Buffer
	loggerB1401(&buf).Info("uji", "daftar", []any{
		map[string]string{"keterangan": "token=GANTI_rahasia_peta_123"},
	})
	if strings.Contains(buf.String(), "GANTI_rahasia_peta_123") {
		t.Errorf("elemen peta di dalam []any bocor ke log: %s", buf.String())
	}
}

// Spek pengunci B-1401/B-1402 (K37-35/K37-36) — probe 2: atribut [][]string (slice bersarang bertipe selain []any).
func TestB1401LoggerSliceBersarangBertipe(t *testing.T) {
	var buf bytes.Buffer
	loggerB1401(&buf).Info("uji", "daftar", [][]string{
		{"token=GANTI_rahasia_sarang_456"},
	})
	if strings.Contains(buf.String(), "GANTI_rahasia_sarang_456") {
		t.Errorf("[][]string bocor ke log tanpa scrub: %s", buf.String())
	}
}

// Spek pengunci B-1401/B-1402 (K37-35/K37-36) — probe 3: atribut map langsung di bawah kunci tak sensitif.
func TestB1401LoggerPetaLangsung(t *testing.T) {
	var buf bytes.Buffer
	loggerB1401(&buf).Info("uji", "payload", map[string]string{
		"api_key": "GANTI_rahasia_langsung_789",
	})
	if strings.Contains(buf.String(), "GANTI_rahasia_langsung_789") {
		t.Errorf("map langsung bocor ke log: %s", buf.String())
	}
}

// Spek pengunci B-1401/B-1402 (K37-35/K37-36) — probe 5: ScrubLogText membuang userinfo+query dari URL di
// teks bebas, tetapi fragmen (#...) dipertahankan samarkanURLLog.
func TestB1402ScrubFragmenURL(t *testing.T) {
	out := ScrubLogText("gagal https://hooks.example.com/jalur#GANTI_rahasia_fragmen_333")
	if strings.Contains(out, "GANTI_rahasia_fragmen_333") {
		t.Errorf("fragmen URL bocor dari ScrubLogText: %q", out)
	}
}

// Spek pengunci B-1401/B-1402 (K37-35/K37-36) — probe 4: atribut []byte berisi kredensial.
func TestB1401LoggerBytes(t *testing.T) {
	var buf bytes.Buffer
	loggerB1401(&buf).Info("uji", "mentah", []byte("token=GANTI_rahasia_bytes_222"))
	if strings.Contains(buf.String(), "GANTI_rahasia_bytes_222") {
		t.Errorf("[]byte bocor ke log: %s", buf.String())
	}
}

// Kontrol positif: jalur yang sudah diperbaiki B-1305 tetap bekerja.
func TestB1401LoggerKontrolB1305(t *testing.T) {
	var buf bytes.Buffer
	loggerB1401(&buf).Info("uji", "daftar", []string{"token=GANTI_rahasia_kontrol_000"})
	if strings.Contains(buf.String(), "GANTI_rahasia_kontrol_000") {
		t.Errorf("kontrol []string B-1305 rusak: %s", buf.String())
	}
	var buf2 bytes.Buffer
	loggerB1401(&buf2).Info("uji", "daftar", []any{[]string{"token=GANTI_rahasia_kontrol_111"}})
	if strings.Contains(buf2.String(), "GANTI_rahasia_kontrol_111") {
		t.Errorf("kontrol []any{[]string} rusak: %s", buf2.String())
	}
}
