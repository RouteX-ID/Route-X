package providers

import (
	"fmt"
	"strings"
)

// Berkas ini memuat pembangun pesan kanonis untuk Error, dipakai bersama oleh
// adapter yang menerjemahkan respons gagal upstream. Kontraknya dinyatakan di
// errors.go: Message SUDAH disaring dan aman masuk log, database, maupun
// respons ke klien — detail mentah dari provider tidak disimpan di sana.
//
// Adapter OpenAI adalah yang pertama mematuhinya (pesan upstream dibuang,
// yang dibawa hanya klasifikasi + kode mesin). B-1546 menyelaraskan adapter
// Anthropic dan Google ke pola yang sama lewat helper di sini, supaya bentuk
// pesan yang menetap tidak lagi bergantung pada adapter mana yang gagal.

// maxUpstreamCodeRunes membatasi panjang kode error upstream yang disimpan.
const maxUpstreamCodeRunes = 64

// SanitizeCode merapikan kode error upstream sebelum ikut ke pesan, log, dan
// label metrik.
//
// Nilainya datang dari pihak ketiga: panjangnya tidak terbatas dan bisa
// memuat baris baru yang memecah satu baris log menjadi dua. Dilakukan
// SEBELUM Classify agar kode yang hanya kotor karena spasi tetap
// terklasifikasi benar.
func SanitizeCode(code string) string {
	code = strings.TrimSpace(code)
	if code == "" {
		return ""
	}
	code = strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return -1
		}
		return r
	}, code)

	if r := []rune(code); len(r) > maxUpstreamCodeRunes {
		code = string(r[:maxUpstreamCodeRunes])
	}
	return code
}

// DescribeKind menghasilkan pesan yang aman untuk satu kategori kegagalan:
// keterangan buatan gateway dari jenis + status, tanpa satu kata pun dari
// teks bebas upstream.
func DescribeKind(kind ErrorKind, status int) string {
	switch kind {
	case ErrKindAuth:
		return fmt.Sprintf("kredensial upstream ditolak (status %d)", status)
	case ErrKindPermission:
		return fmt.Sprintf("kredensial tidak berhak atas model atau fitur ini (status %d)", status)
	case ErrKindModelNotFound:
		return fmt.Sprintf("model tidak tersedia di provider ini (status %d)", status)
	case ErrKindRateLimit:
		return fmt.Sprintf("permintaan dibatasi laju oleh provider (status %d)", status)
	case ErrKindQuota:
		return fmt.Sprintf("kuota atau saldo provider habis (status %d)", status)
	case ErrKindContentFilter:
		return fmt.Sprintf("permintaan ditolak kebijakan konten provider (status %d)", status)
	case ErrKindInvalidRequest:
		return fmt.Sprintf("provider menolak bentuk permintaan (status %d)", status)
	case ErrKindOverloaded:
		return fmt.Sprintf("provider sedang penuh (status %d)", status)
	case ErrKindServer:
		return fmt.Sprintf("provider mengembalikan galat internal (status %d)", status)
	case ErrKindTimeout:
		return fmt.Sprintf("provider melaporkan batas waktu terlampaui (status %d)", status)
	default:
		return fmt.Sprintf("respons tidak terduga dari provider (status %d)", status)
	}
}

// WithCode menempelkan kode upstream ke pesan bila ada. Kode yang ditempel
// diasumsikan sudah lewat SanitizeCode (dan penyamaran kredensial adapter
// pemiliknya, bila berlaku).
func WithCode(message, code string) string {
	if code == "" {
		return message
	}
	return message + " (kode upstream: " + code + ")"
}
