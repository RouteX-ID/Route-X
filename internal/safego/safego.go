// Package safego menjalankan goroutine latar dengan pemulihan panic
// (B-1891 paket audit): panic di goroutine anak tidak bisa ditangkap
// induk/supervisor — tanpa recover di goroutine itu sendiri, satu panic
// membunuh seluruh proses gateway.
package safego

import (
	"fmt"
	"log/slog"
	"runtime/debug"
)

// Jalankan menjalankan fn di goroutine baru; panic ditangkap dan dicatat,
// tidak menjatuhkan proses. logger boleh nil.
func Jalankan(logger *slog.Logger, nama string, fn func()) {
	go func() {
		defer Pulihkan(logger, nama)
		fn()
	}()
}

// Pulihkan adalah defer pemulihan untuk goroutine yang sudah ada:
// defer safego.Pulihkan(logger, "nama").
func Pulihkan(logger *slog.Logger, nama string) {
	if r := recover(); r != nil {
		if logger == nil {
			logger = slog.Default()
		}
		logger.Error("panic tertangkap pada goroutine latar; hanya pekerjaan ini yang hilang",
			"goroutine", nama,
			"panic", fmt.Sprint(r),
			"stack", string(debug.Stack()))
	}
}
