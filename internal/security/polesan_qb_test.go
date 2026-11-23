package security

import "testing"

// Pengunci Batch Polesan Q-B / Q-09: pesan kebijakan kata sandi dari
// paket security diteruskan apa adanya ke pengguna oleh
// auth.PasswordRuleMessage, jadi kosakatanya mengikuti UI:
// "kata sandi", berawalan huruf kapital.
func TestPesanKebijakanKataSandi(t *testing.T) {
	kasus := []struct {
		nama string
		got  string
		want string
	}{
		{"ErrPasswordTooShort", ErrPasswordTooShort.Error(), "Kata sandi minimal 12 karakter"},
		{"ErrPasswordTooLong", ErrPasswordTooLong.Error(), "Kata sandi maksimal 1024 karakter"},
		{"ErrPasswordCommon", ErrPasswordCommon.Error(), "Kata sandi terlalu umum dan mudah ditebak"},
		{"ErrPasswordNoVariety", ErrPasswordNoVariety.Error(), "Kata sandi harus memuat minimal dua jenis karakter berbeda (huruf, angka, atau simbol)"},
	}
	for _, k := range kasus {
		if k.got != k.want {
			t.Errorf("%s = %q, mau %q", k.nama, k.got, k.want)
		}
	}
}
