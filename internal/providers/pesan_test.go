package providers

import (
	"strings"
	"testing"
)

// B-1546: helper pesan kanonis kontrak Error — kode mesin tersanitasi,
// pesan generik per kind, dan penempelan kode. Adapter OpenAI mematuhi
// kontrak ini lebih dulu dengan salinan privat; helper bersama di sini
// dipakai adapter Anthropic dan Google supaya bentuknya tidak menyimpang.

func TestSanitizeCodeB1546(t *testing.T) {
	kasus := map[string]string{
		"":                          "",
		"invalid_request_error":     "invalid_request_error",
		"  rate_limit_error  ":      "rate_limit_error",
		"kode\ndengan\nbaris\nbaru": "kodedenganbarisbaru",
		"kode\x7fkontrol":           "kodekontrol",
	}
	for masukan, mau := range kasus {
		if got := SanitizeCode(masukan); got != mau {
			t.Errorf("SanitizeCode(%q) = %q, mau %q", masukan, got, mau)
		}
	}
	if got := SanitizeCode(strings.Repeat("a", 100)); len([]rune(got)) != maxUpstreamCodeRunes {
		t.Errorf("kode panjang dipotong ke %d rune, mau %d", len([]rune(got)), maxUpstreamCodeRunes)
	}
}

func TestDescribeKindDanWithCodeB1546(t *testing.T) {
	if got := DescribeKind(ErrKindAuth, 401); got != "kredensial upstream ditolak (status 401)" {
		t.Errorf("DescribeKind(auth, 401) = %q", got)
	}
	if got := DescribeKind(ErrKindRateLimit, 429); got != "permintaan dibatasi laju oleh provider (status 429)" {
		t.Errorf("DescribeKind(rate_limit, 429) = %q", got)
	}
	if got := DescribeKind(ErrKindUnknown, 0); got != "respons tidak terduga dari provider (status 0)" {
		t.Errorf("DescribeKind(unknown, 0) = %q", got)
	}
	if got := WithCode("pesan", ""); got != "pesan" {
		t.Errorf("WithCode tanpa kode = %q, mau pesan utuh", got)
	}
	if got := WithCode("pesan", "overloaded_error"); got != "pesan (kode upstream: overloaded_error)" {
		t.Errorf("WithCode = %q", got)
	}
	// Tidak satu pun keluaran DescribeKind boleh memuat teks bebas: semua
	// kind menghasilkan kalimat buatan gateway yang tertutup.
	for _, kind := range []ErrorKind{
		ErrKindTimeout, ErrKindNetwork, ErrKindRateLimit, ErrKindQuota, ErrKindAuth,
		ErrKindPermission, ErrKindInvalidRequest, ErrKindModelNotFound,
		ErrKindContentFilter, ErrKindOverloaded, ErrKindServer, ErrKindStreamAborted,
		ErrKindCanceled, ErrKindUnknown,
	} {
		if got := DescribeKind(kind, 500); got == "" {
			t.Errorf("DescribeKind(%q, 500) kosong", kind)
		}
	}
}
