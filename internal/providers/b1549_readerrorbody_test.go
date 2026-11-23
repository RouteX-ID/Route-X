package providers

import (
	"strconv"
	"strings"
	"testing"
)

// B-1549: ReadErrorBody mendahulukan field "code" numerik Google atas enum
// "status", sehingga kode yang tersimpan untuk galat Google adalah "429"
// — angka yang tidak membawa informasi apa pun melampaui status HTTP-nya —
// alih-alih "RESOURCE_EXHAUSTED" yang informatif. Jalur lain adapter Google
// yang sama (checkBlocked untuk galat di body-200 dan jalur streaming)
// sudah menyimpan enumnya; jalur HTTP ini tertinggal.
//
// Aturan yang dikunci di sini: kode yang berupa ANGKA JSON menyerah pada
// enum status bila enum itu ada (angka adalah cadangan bila enum absen);
// kode STRING tidak pernah menyerah — ia bisa menjadi sinyal klasifikasi
// spesifik ("insufficient_quota") yang tidak boleh dikalahkan enum generik.

func TestB1549ReadErrorBodyEnumGoogleDidahulukan(t *testing.T) {
	tests := []struct {
		name string
		body string
		want string
	}{
		{"Google 429 lengkap",
			`{"error":{"code":429,"message":"kuota habis","status":"RESOURCE_EXHAUSTED"}}`,
			"RESOURCE_EXHAUSTED"},
		{"Google 400 lengkap",
			`{"error":{"code":400,"message":"permintaan cacat","status":"INVALID_ARGUMENT"}}`,
			"INVALID_ARGUMENT"},
		{"Google 403 lengkap",
			`{"error":{"code":403,"message":"key ditolak","status":"PERMISSION_DENIED"}}`,
			"PERMISSION_DENIED"},
		{"Google numerik tanpa status tetap angka",
			`{"error":{"code":429,"message":"kuota habis"}}`,
			"429"},
		{"Google status saja",
			`{"error":{"message":"kuota habis","status":"RESOURCE_EXHAUSTED"}}`,
			"RESOURCE_EXHAUSTED"},
		{"kode string spesifik tidak menyerah pada status",
			`{"error":{"code":"insufficient_quota","message":"saldo habis","status":"FAILED_PRECONDITION"}}`,
			"insufficient_quota"},
		{"bentuk OpenAI tidak berubah",
			`{"error":{"message":"terlalu banyak","code":"rate_limit_exceeded","type":"rate_limit_error"}}`,
			"rate_limit_exceeded"},
		{"bentuk Anthropic tidak berubah",
			`{"type":"error","error":{"type":"authentication_error","message":"kunci salah"}}`,
			"authentication_error"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			code, _ := ReadErrorBody(strings.NewReader(tc.body))
			if code != tc.want {
				t.Errorf("kode = %q, mau %q", code, tc.want)
			}
		})
	}
}

// Klasifikasi untuk bentuk Google harus murni digerakkan status HTTP:
// baik "429" maupun "RESOURCE_EXHAUSTED" tidak ada di tabel kode spesifik
// Classify, jadi mengganti representasi kode tidak boleh mengubah kind
// untuk status berapa pun. Inilah bukti keamanan regresi silang B-1549.
func TestB1549KlasifikasiGoogleTetapDariStatus(t *testing.T) {
	for _, status := range []int{400, 401, 402, 403, 404, 408, 413, 429, 500, 503, 529} {
		body := `{"error":{"code":` + strconv.Itoa(status) + `,"message":"x","status":"RESOURCE_EXHAUSTED"}}`
		code, _ := ReadErrorBody(strings.NewReader(body))
		if code != "RESOURCE_EXHAUSTED" {
			t.Fatalf("status %d: kode = %q, mau RESOURCE_EXHAUSTED", status, code)
		}
		if got, mau := Classify(status, code), Classify(status, ""); got != mau {
			t.Errorf("status %d: Classify dengan kode enum = %q, mau %q (murni status)", status, got, mau)
		}
	}
	// Sinyal kuota dari kode string spesifik tetap menjangkau Classify:
	// enum generik tidak boleh menutupinya.
	code, _ := ReadErrorBody(strings.NewReader(
		`{"error":{"code":"insufficient_quota","message":"saldo habis","status":"FAILED_PRECONDITION"}}`))
	if got := Classify(400, code); got != ErrKindQuota {
		t.Errorf("Classify(400, %q) = %q, mau quota", code, got)
	}
}
