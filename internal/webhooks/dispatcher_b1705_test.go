package webhooks

import (
	"strings"
	"testing"
)

// TestB1705SanitizeErrorMessageMenampilkanTersamarLiteral mengunci B-1705:
// penanda tersamar hasil SanitizeErrorMessage harus tampil literal
// [TERSEMBUNYI] pada URL di pesan galat/log dispatcher — bukan tersandi
// %5BTERSEMBUNYI%5D. SamarkanPathToken menyisipkan kurung siku literal ke
// path, lalu u.Redacted() (lewat u.String()) menyandikannya — cacat yang
// sama seperti B-1699 di sanitizeAuditURL sisi admin.
func TestB1705SanitizeErrorMessageMenampilkanTersamarLiteral(t *testing.T) {
	kasus := []struct {
		nama  string
		masuk string
		mau   string
	}{
		{
			"telegram",
			`Post "https://api.telegram.org/bot123456:AAEfakeTokenTelegramUntukUji1234567/sendMessage": dial tcp: connect: connection refused`,
			"https://api.telegram.org/bot[TERSEMBUNYI]/sendMessage",
		},
		{
			"discord",
			`Post "https://discord.com/api/webhooks/123456789012345678/token-rahasia-discord-uji": dial tcp: timeout`,
			"https://discord.com/api/webhooks/123456789012345678/[TERSEMBUNYI]",
		},
		{
			"slack",
			`Post "https://hooks.slack.com/services/T012AB34CD/B056EF78GH/abcdefghijklmnop": dial tcp: connection refused`,
			"https://hooks.slack.com/services/T012AB34CD/B056EF78GH/[TERSEMBUNYI]",
		},
		{
			"telegram dengan userinfo",
			`Post "https://user:GANTI_sandi@api.telegram.org/bot123456:AAEfakeTokenTelegramUntukUji1234567/sendMessage": dial tcp: connection refused`,
			"user:xxxxx@api.telegram.org/bot[TERSEMBUNYI]/sendMessage",
		},
		{
			"kurung siku asal tetap tersandi",
			`gagal https://example.com/a%5Bb%5D/c?token=GANTI_rahasia`,
			"https://example.com/a%5Bb%5D/c",
		},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			dapat := SanitizeErrorMessage(k.masuk)
			if !strings.Contains(dapat, k.mau) {
				t.Errorf("SanitizeErrorMessage(%q) = %q, mau memuat %q", k.masuk, dapat, k.mau)
			}
			if strings.Contains(dapat, "%5BTERSEMBUNYI%5D") {
				t.Errorf("SanitizeErrorMessage(%q) masih memuat penanda tersandi %%5BTERSEMBUNYI%%5D: %q", k.masuk, dapat)
			}
		})
	}
}
