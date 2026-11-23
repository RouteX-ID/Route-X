package observability

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"testing"
)

// logJSON menjalankan satu panggilan log dan mengembalikan hasilnya sebagai map.
func logJSON(t *testing.T, level slog.Level, fn func(*slog.Logger)) map[string]any {
	t.Helper()
	var buf bytes.Buffer
	fn(NewLogger(&buf, LoggerOptions{Level: level}))

	if buf.Len() == 0 {
		return nil
	}
	var out map[string]any
	if err := json.Unmarshal(buf.Bytes(), &out); err != nil {
		t.Fatalf("keluaran bukan JSON yang sah: %v\n%s", err, buf.String())
	}
	return out
}

func TestRedactsSensitiveKeys(t *testing.T) {
	keys := []string{
		"authorization", "Authorization", "AUTHORIZATION",
		"proxy-authorization", "cookie", "set-cookie",
		"x-api-key", "x-goog-api-key", "api-key", "api_key", "apikey",
		"password", "passwd", "secret", "session_secret", "session_token",
		"encryption_key", "api_key_pepper", "credential", "credentials",
		"private_key", "access_token", "refresh_token", "auth_token",
		"csrf_token", "bearer", "database_url", "redis_url", "dsn",
		"connection_string",
	}
	for _, key := range keys {
		t.Run(key, func(t *testing.T) {
			out := logJSON(t, slog.LevelInfo, func(l *slog.Logger) {
				l.Info("uji", key, "nilai-sangat-rahasia")
			})
			if got := out[key]; got != RedactedValue {
				t.Errorf("kunci %q = %v, mau %q", key, got, RedactedValue)
			}
		})
	}
}

// Ini perilaku khas produk ini: hitungan token adalah metrik inti dan HARUS terlihat.
// Pencocokan substring pada "token" akan merusaknya, jadi dijaga dengan test.
func TestDoesNotRedactTokenCounts(t *testing.T) {
	visible := map[string]any{
		"input_tokens":  float64(1200),
		"output_tokens": float64(340),
		"total_tokens":  float64(1540),
		"tokens":        float64(1540),
		"token_count":   float64(1540),
		"model":         "gpt-5",
		"provider":      "openai",
		"cost_usd":      0.0123,
		"latency_ms":    float64(842),
		"ttft_ms":       float64(210),
		"status":        float64(200),
	}

	out := logJSON(t, slog.LevelInfo, func(l *slog.Logger) {
		attrs := make([]any, 0, len(visible)*2)
		for k, v := range visible {
			attrs = append(attrs, k, v)
		}
		l.Info("request selesai", attrs...)
	})

	for k, want := range visible {
		if got := out[k]; got != want {
			t.Errorf("kunci %q = %v (%T), mau %v (%T) — metrik ini tidak boleh disamarkan", k, got, got, want, want)
		}
	}
}

func TestRedactsInsideGroup(t *testing.T) {
	out := logJSON(t, slog.LevelInfo, func(l *slog.Logger) {
		l.Info("upstream",
			slog.Group("provider",
				slog.String("name", "openai"),
				slog.String("api_key", "sk-rahasia-sekali"),
				slog.Group("nested",
					slog.String("password", "juga-rahasia"),
					slog.Int("total_tokens", 42),
				),
			),
		)
	})

	raw, _ := json.Marshal(out)
	if bytes.Contains(raw, []byte("rahasia")) {
		t.Fatalf("rahasia bocor dari dalam grup: %s", raw)
	}

	provider, ok := out["provider"].(map[string]any)
	if !ok {
		t.Fatalf("grup provider hilang: %v", out)
	}
	if provider["api_key"] != RedactedValue {
		t.Errorf("api_key dalam grup tidak disamarkan: %v", provider["api_key"])
	}
	if provider["name"] != "openai" {
		t.Errorf("nilai non-sensitif dalam grup ikut hilang: %v", provider["name"])
	}

	nested, ok := provider["nested"].(map[string]any)
	if !ok {
		t.Fatalf("grup bersarang hilang: %v", provider)
	}
	if nested["password"] != RedactedValue {
		t.Errorf("password bersarang tidak disamarkan: %v", nested["password"])
	}
	if nested["total_tokens"] != float64(42) {
		t.Errorf("total_tokens bersarang ikut disamarkan: %v", nested["total_tokens"])
	}
}

func TestLevelFiltering(t *testing.T) {
	if out := logJSON(t, slog.LevelWarn, func(l *slog.Logger) { l.Info("tidak boleh muncul") }); out != nil {
		t.Errorf("log Info lolos padahal level Warn: %v", out)
	}
	if out := logJSON(t, slog.LevelWarn, func(l *slog.Logger) { l.Warn("harus muncul") }); out == nil {
		t.Error("log Warn tidak muncul padahal level Warn")
	}
}

func TestPrettyOutputIsText(t *testing.T) {
	var buf bytes.Buffer
	NewLogger(&buf, LoggerOptions{Level: slog.LevelInfo, Pretty: true}).
		Info("halo", "api_key", "sk-rahasia")

	got := buf.String()
	if strings.HasPrefix(strings.TrimSpace(got), "{") {
		t.Errorf("Pretty seharusnya teks, bukan JSON: %s", got)
	}
	if strings.Contains(got, "sk-rahasia") {
		t.Errorf("mode Pretty membocorkan rahasia: %s", got)
	}
	if !strings.Contains(got, RedactedValue) {
		t.Errorf("mode Pretty tidak menyamarkan: %s", got)
	}
}

func TestAddSource(t *testing.T) {
	out := logJSON(t, slog.LevelInfo, func(l *slog.Logger) { l.Info("dengan sumber") })
	if _, ok := out["source"]; ok {
		t.Error("source muncul padahal AddSource=false")
	}

	var buf bytes.Buffer
	NewLogger(&buf, LoggerOptions{Level: slog.LevelInfo, AddSource: true}).Info("dengan sumber")
	if !strings.Contains(buf.String(), "logger_test.go") {
		t.Errorf("AddSource=true tidak menyertakan file pemanggil: %s", buf.String())
	}
}

func TestIsSensitiveKey(t *testing.T) {
	tests := []struct {
		key  string
		want bool
	}{
		{"authorization", true},
		{"AUTHORIZATION", true},
		{"Api_Key", true},
		{"total_tokens", false},
		{"input_tokens", false},
		{"model", false},
		{"", false},
		{"token", false}, // sengaja: hitungan token harus terlihat
	}
	for _, tc := range tests {
		if got := IsSensitiveKey(tc.key); got != tc.want {
			t.Errorf("IsSensitiveKey(%q) = %v, mau %v", tc.key, got, tc.want)
		}
	}
}

func TestLoggerContext(t *testing.T) {
	ctx := context.Background()

	// Tanpa logger di context, harus jatuh ke default yang tetap bisa dipakai.
	if LoggerFrom(ctx) == nil {
		t.Fatal("LoggerFrom mengembalikan nil untuk context kosong")
	}

	var buf bytes.Buffer
	logger := NewLogger(&buf, LoggerOptions{Level: slog.LevelInfo}).With("request_id", "req_123")
	ctx = WithLogger(ctx, logger)

	LoggerFrom(ctx).Info("dari context")
	if !strings.Contains(buf.String(), "req_123") {
		t.Errorf("logger dari context kehilangan atribut: %s", buf.String())
	}
}

func TestRequestIDContext(t *testing.T) {
	ctx := context.Background()
	if got := RequestIDFrom(ctx); got != "" {
		t.Errorf("RequestIDFrom context kosong = %q, mau string kosong", got)
	}

	ctx = WithRequestID(ctx, "req_abc")
	if got := RequestIDFrom(ctx); got != "req_abc" {
		t.Errorf("RequestIDFrom = %q, mau %q", got, "req_abc")
	}
}

// Logger harus aman dipakai bersamaan dari banyak goroutine, karena setiap request
// HTTP memakai turunan logger yang sama.
func TestLoggerConcurrentUse(t *testing.T) {
	var buf bytes.Buffer
	logger := NewLogger(&buf, LoggerOptions{Level: slog.LevelInfo})

	done := make(chan struct{})
	for i := 0; i < 20; i++ {
		go func(n int) {
			defer func() { done <- struct{}{} }()
			logger.Info("paralel", "n", n, "api_key", "sk-rahasia")
		}(i)
	}
	for i := 0; i < 20; i++ {
		<-done
	}
	if strings.Contains(buf.String(), "sk-rahasia") {
		t.Error("rahasia bocor pada penulisan paralel")
	}
}

// --- B-1294: kunci produk sendiri wajib tersamarkan ScrubLogText ------------

// kunciProdukUji merakit kunci berbentuk produk sendiri (awalan
// sk_<lingkungan>_ + badan 43 karakter, sama seperti security.GenerateAPIKey)
// dari potongan-potongan, supaya berkas ini tidak memuat literal kunci utuh:
// penjaga TestSecretLeakLint menolak literal semacam itu dan konvensi repo
// menuntut penanda GANTI_ untuk contoh rahasia.
func kunciProdukUji(lingkungan string) string {
	return "sk_" + lingkungan + "_" + "GANTI" + strings.Repeat("z", 38)
}

func TestScrubLogTextProductKeys(t *testing.T) {
	live := kunciProdukUji("live")
	testKey := kunciProdukUji("test")

	kasus := []struct {
		nama string
		in   string
	}{
		{"live di tengah kalimat", "upstream menolak kredensial " + live + " dari klien"},
		{"test di tengah kalimat", "kunci " + testKey + ", sudah kedaluwarsa"},
		{"live di akhir kalimat", "percobaan memakai " + live + "."},
		{"varian lingkungan sekeluarga", "token cadangan " + kunciProdukUji("staging") + " ikut tercatat"},
		{"sesudah Bearer", "Authorization: Bearer " + live},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			bersih := ScrubLogText(tc.in)
			if strings.Contains(bersih, "GANTI") {
				t.Errorf("kunci produk lolos utuh: in=%q out=%q", tc.in, bersih)
			}
			if !strings.Contains(bersih, RedactedValue) {
				t.Errorf("kunci produk tidak diganti penanda redaksi: in=%q out=%q", tc.in, bersih)
			}
		})
	}
}

// Pagar anti-mutilasi: kata dan pengenal wajar yang kebetulan mengandung
// potongan mirip kunci produk TIDAK boleh ikut tersamarkan — log harus tetap
// terbaca. "disk_live_cadangan" adalah kontrol terberat: potongan dalamnya
// persis berbentuk kunci, hanya pagar batas kata (\b) yang melindunginya.
func TestScrubLogTextTidakMenyamarkanKataMirip(t *testing.T) {
	utuh := []string{
		"catatan sk_testimoni masuk antrean peninjauan",
		"mode disk_live_cadangan dan skema_live_uji aktif",
		"request selesai untuk model gpt-5 dalam 842 ms",
		"total_tokens bertambah menjadi 1540",
	}
	for _, in := range utuh {
		if bersih := ScrubLogText(in); bersih != in {
			t.Errorf("teks wajar ikut tersamarkan: in=%q out=%q", in, bersih)
		}
	}
}

// Jalur logger nyata (keluaran JSON): kunci produk di pesan bebas, di atribut
// string, dan di dalam nilai error — ketiganya harus tersamarkan dan struktur
// log tetap sah.
func TestLoggerScrubsProductKeysEverywhere(t *testing.T) {
	live := kunciProdukUji("live")
	testKey := kunciProdukUji("test")

	var buf bytes.Buffer
	logger := NewLogger(&buf, LoggerOptions{Level: slog.LevelInfo})
	logger.Error("gagal memakai kunci "+testKey,
		slog.String("detail", "upstream menolak "+live),
		slog.Any("err", errors.New("dial: kredensial "+live+" ditolak")),
	)

	raw := buf.String()
	var out map[string]any
	if err := json.Unmarshal(buf.Bytes(), &out); err != nil {
		t.Fatalf("keluaran bukan JSON yang sah: %v\n%s", err, raw)
	}
	if strings.Contains(raw, "GANTI") {
		t.Errorf("kunci produk bocor ke keluaran logger: %s", raw)
	}
	if msg, _ := out["msg"].(string); !strings.Contains(msg, RedactedValue) {
		t.Errorf("pesan log tidak tersamarkan: %v", out["msg"])
	}
	if detail, _ := out["detail"].(string); !strings.Contains(detail, RedactedValue) {
		t.Errorf("atribut tidak tersamarkan: %v", out["detail"])
	}
}

// Jalur slice (B-1305): teks bebas yang dicatat sebagai []string/[]any —
// jejak percobaan routing ("percobaan"), daftar anggota yang dilewati,
// nama penyaring — tiba di redactAttr sebagai KindAny non-error, yang dulu
// tidak ditelusuri, sehingga string berbentuk kunci produk di dalamnya
// lolos UTUH ke keluaran log (terbukti live pada saksi deploy Putaran #33).
// Tes ini mengunci penelusuran slice (termasuk bersarang dan di dalam grup)
// sekaligus pagar anti-mutilasinya: elemen wajar dan elemen non-string
// tidak boleh berubah bentuk.
func TestLoggerScrubsProductKeysInSliceAttrs(t *testing.T) {
	live := kunciProdukUji("live")
	testKey := kunciProdukUji("test")

	var buf bytes.Buffer
	logger := NewLogger(&buf, LoggerOptions{Level: slog.LevelInfo})
	logger.Info("permintaan dirutekan dengan lebih dari satu percobaan",
		slog.Any("percobaan", []string{"provider-a: berhasil", "upstream menolak " + live}),
		"anggota_dilewati", []any{"model-x", "kunci " + testKey + " ikut tercatat", 42, []string{"bersarang " + live}},
		slog.Group("grup", slog.Any("daftar", []string{"membawa " + testKey})),
		slog.Any("wajar", []string{"catatan sk_testimoni masuk antrean", "mode disk_live_cadangan aktif"}),
	)

	raw := buf.String()
	var out map[string]any
	if err := json.Unmarshal(buf.Bytes(), &out); err != nil {
		t.Fatalf("keluaran bukan JSON yang sah: %v\n%s", err, raw)
	}
	if strings.Contains(raw, "GANTI") {
		t.Errorf("kunci produk bocor lewat atribut slice: %s", raw)
	}

	percobaan, ok := out["percobaan"].([]any)
	if !ok || len(percobaan) != 2 {
		t.Fatalf("atribut percobaan berubah bentuk: %v", out["percobaan"])
	}
	if percobaan[0] != "provider-a: berhasil" {
		t.Errorf("elemen slice wajar berubah: %v", percobaan[0])
	}
	if s, _ := percobaan[1].(string); !strings.Contains(s, RedactedValue) {
		t.Errorf("elemen []string tidak tersamarkan: %v", percobaan[1])
	}

	anggota, ok := out["anggota_dilewati"].([]any)
	if !ok || len(anggota) != 4 {
		t.Fatalf("atribut anggota_dilewati berubah bentuk: %v", out["anggota_dilewati"])
	}
	if anggota[0] != "model-x" {
		t.Errorf("elemen []any wajar berubah: %v", anggota[0])
	}
	if s, _ := anggota[1].(string); !strings.Contains(s, RedactedValue) {
		t.Errorf("elemen string []any tidak tersamarkan: %v", anggota[1])
	}
	if anggota[2] != float64(42) {
		t.Errorf("elemen non-string []any berubah: %v", anggota[2])
	}
	bersarang, ok := anggota[3].([]any)
	if !ok || len(bersarang) != 1 {
		t.Fatalf("slice bersarang berubah bentuk: %v", anggota[3])
	}
	if s, _ := bersarang[0].(string); !strings.Contains(s, RedactedValue) {
		t.Errorf("elemen slice bersarang tidak tersamarkan: %v", bersarang[0])
	}

	grup, ok := out["grup"].(map[string]any)
	if !ok {
		t.Fatalf("atribut grup hilang: %v", out)
	}
	daftar, ok := grup["daftar"].([]any)
	if !ok || len(daftar) != 1 {
		t.Fatalf("slice di dalam grup berubah bentuk: %v", grup)
	}
	if s, _ := daftar[0].(string); !strings.Contains(s, RedactedValue) {
		t.Errorf("elemen slice di dalam grup tidak tersamarkan: %v", daftar[0])
	}

	wajar, ok := out["wajar"].([]any)
	if !ok || len(wajar) != 2 {
		t.Fatalf("atribut wajar berubah bentuk: %v", out["wajar"])
	}
	if wajar[0] != "catatan sk_testimoni masuk antrean" || wajar[1] != "mode disk_live_cadangan aktif" {
		t.Errorf("elemen slice wajar ikut tersamarkan (mutilasi): %v", wajar)
	}
}
