package auth

import "testing"

// Pengunci Batch Polesan Q-B / Q-09: pesan galat autentikasi yang
// tampil ke pengguna memakai kosakata "kata sandi" (bukan
// "password") dan berawalan huruf kapital, sejajar seluruh UI.
// Nilai-nilai ini tampil apa adanya di banner Masuk & Ganti Kata
// Sandi, jadi teksnya adalah kontrak tampilan.
func TestPesanGalatAuthKataSandi(t *testing.T) {
	kasus := []struct {
		nama string
		got  string
		want string
	}{
		{"MessageLoginFailed", MessageLoginFailed, "Email atau kata sandi salah"},
		{"MessageLoginRateLimited", MessageLoginRateLimited, "Percobaan login terlalu sering, coba lagi beberapa saat lagi"},
		{"ErrWrongPassword", ErrWrongPassword.Error(), "Kata sandi saat ini tidak cocok"},
		{"ErrWeakPassword", ErrWeakPassword.Error(), "Kata sandi baru tidak memenuhi kebijakan"},
		{"ErrPasswordUnchanged", ErrPasswordUnchanged.Error(), "Kata sandi baru sama dengan kata sandi saat ini"},
		{"ErrPasswordChangeThrottled", ErrPasswordChangeThrottled.Error(), "Percobaan ganti kata sandi dibatasi sementara"},
		{"MessagePasswordChangeRequired", MessagePasswordChangeRequired, "Kata sandi wajib diganti sebelum memakai fitur lain"},
		{"MessagePasswordChangeThrottled", MessagePasswordChangeThrottled, "Terlalu banyak percobaan ganti kata sandi yang gagal, coba lagi beberapa saat lagi"},
	}
	for _, k := range kasus {
		if k.got != k.want {
			t.Errorf("%s = %q, mau %q", k.nama, k.got, k.want)
		}
	}
}
