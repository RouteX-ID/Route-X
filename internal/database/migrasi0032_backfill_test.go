package database

import (
	"context"
	"io/fs"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// TestMigrasi0032BackfillKlasifikasi membuktikan klasifikasi baris
// lama oleh migrasi 0032 terhadap berkas migrasi ASLI yang tertanam:
// pola berjangkar skema+host, ekstraksi chat_id telegram dari query
// string ke config, dan URL jebakan substring yang TIDAK boleh ikut
// terklasifikasi (temuan Neon PR #27 ronde 2 butir 8).
func TestMigrasi0032BackfillKlasifikasi(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	baseDSN := testDSN(t)
	dsn, _ := newTestSchema(ctx, t, baseDSN)
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("membuka pool schema uji: %v", err)
	}
	t.Cleanup(pool.Close)

	// Tabel webhooks pra-0032 minimal: hanya kolom yang disentuh
	// migrasi ini (id, url) — kind/config ditambahkan oleh 0032.
	if _, err := pool.Exec(ctx, `create table webhooks (id uuid primary key default gen_random_uuid(), url text not null)`); err != nil {
		t.Fatalf("buat tabel pra-0032: %v", err)
	}

	kasus := []struct {
		url     string
		kindMau string
		chatMau string // "" = config tidak memuat chat_id
	}{
		{"https://discord.com/api/webhooks/111/tokendiscord", "discord", ""},
		{"https://discordapp.com/api/webhooks/222/tokenlama", "discord", ""},
		{"https://api.telegram.org/bot123:token/sendMessage?chat_id=-1001234567890", "telegram", "-1001234567890"},
		{"https://api.telegram.org/bot123:token/sendMessage?foo=1&chat_id=@kanalpublik", "telegram", "@kanalpublik"},
		{"https://api.telegram.org/bot123:token/sendMessage", "telegram", ""},
		// Ronde 3: nilai chat_id berekor cacat tidak boleh terekstrak
		// sebagian — jangkar batas akhir parameter (& / # / akhir).
		{"https://api.telegram.org/bot123:token/sendMessage?chat_id=123abc", "telegram", ""},
		{"https://api.telegram.org/bot123:token/sendMessage?chat_id=@kanal-tidak-sah", "telegram", ""},
		{"https://hooks.slack.com/services/T012AB34CD/B056EF78GH/token", "slack", ""},
		// Ronde 6: selaras ValidasiURLTujuan — query/fragment dan garis
		// miring akhir ikut terklasifikasi, port baku :443 diterima.
		{"https://discord.com/api/webhooks/111/tokendiscord?wait=true", "discord", ""},
		{"https://discord.com/api/webhooks/111/tokendiscord/", "discord", ""},
		{"https://discord.com:443/api/webhooks/444/tokenport", "discord", ""},
		{"https://hooks.slack.com:443/services/T012AB34CD/B056EF78GH/token", "slack", ""},
		{"https://api.telegram.org:443/bot123:token/sendMessage?chat_id=777", "telegram", "777"},
		// Ronde 6: sub-endpoint Discord (/slack, /github) menerima
		// format payload lain — bukan URL webhook Discord yang sah,
		// tetap generic. Segmen kurang/lebih pada Slack juga generic.
		{"https://discord.com/api/webhooks/111/tokendiscord/slack", "generic", ""},
		{"https://discord.com/api/webhooks/111/tokendiscord/github", "generic", ""},
		{"https://hooks.slack.com/services/T012AB34CD/B056EF78GH", "generic", ""},
		{"https://hooks.slack.com/services/T012AB34CD/B056EF78GH/token/ekstra", "generic", ""},
		// Ronde 5: skema/host berhuruf besar tetap terklasifikasi
		// (pencocokan atas lower(url)); nilai chat_id @username
		// mempertahankan huruf aslinya dari url mentah.
		{"HTTPS://DISCORD.COM/api/webhooks/333/tokenhuruf", "discord", ""},
		{"https://API.TELEGRAM.ORG/bot123:token/sendMessage?chat_id=@KanalPublik", "telegram", "@KanalPublik"},
		{"Https://Hooks.Slack.Com/services/T012AB34CD/B056EF78GH/token", "slack", ""},
		// Jebakan substring: pola lama LIKE '%...%' akan salah
		// mengklasifikasi kedua baris ini; pola berjangkar tidak.
		{"https://example.com/hook?next=https://discord.com/api/webhooks/1/2", "generic", ""},
		{"https://example.com/api.telegram.org/bot123:token/sendMessage", "generic", ""},
		{"https://hooks.slack.com.evil.example/services/T/B/X", "generic", ""},
		{"https://example.com/hook-biasa", "generic", ""},
	}
	for _, k := range kasus {
		if _, err := pool.Exec(ctx, `insert into webhooks (url) values ($1)`, k.url); err != nil {
			t.Fatalf("sisip %s: %v", k.url, err)
		}
	}

	// Jalankan berkas migrasi 0032 ASLI (multi-pernyataan via pgconn).
	body, err := fs.ReadFile(migrationsFS, "migrations/0032_webhook_preset.sql")
	if err != nil {
		t.Fatalf("baca migrasi 0032: %v", err)
	}
	conn, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatalf("acquire: %v", err)
	}
	if _, err := conn.Conn().PgConn().Exec(ctx, string(body)).ReadAll(); err != nil {
		t.Fatalf("jalankan migrasi 0032: %v", err)
	}
	conn.Release()

	for _, k := range kasus {
		var kind string
		var chatID *string
		err := pool.QueryRow(ctx, `
			select kind, config->>'chat_id' from webhooks where url = $1`, k.url).Scan(&kind, &chatID)
		if err != nil {
			t.Fatalf("baca hasil %s: %v", k.url, err)
		}
		if kind != k.kindMau {
			t.Errorf("url %s: kind = %q, mau %q", k.url, kind, k.kindMau)
		}
		chat := ""
		if chatID != nil {
			chat = *chatID
		}
		if chat != k.chatMau {
			t.Errorf("url %s: chat_id config = %q, mau %q", k.url, chat, k.chatMau)
		}
		if k.kindMau != "generic" && kind == "generic" {
			t.Errorf("url platform %s tidak terklasifikasi", k.url)
		}
	}
}
