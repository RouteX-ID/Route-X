package webhooks

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

const payloadPenyediaSakit = `{"event":"provider.unhealthy","timestamp":"2026-11-27T01:02:03Z","provider_id":"abc","provider_name":"amd-token-lab","status":"unhealthy","error_kind":"http_5xx","error_message":"hulu membalas 502 <b>buruk</b> & gagal"}`

func TestRenderDiscordEmbedKaya(t *testing.T) {
	wh := &Webhook{
		Kind:   KindDiscord,
		URL:    "https://discord.com/api/webhooks/123456789012345678/token-rahasia",
		Config: json.RawMessage(`{"username":"Route-X Uji"}`),
	}
	urlTujuan, body, err := RenderTujuan(wh, "provider.unhealthy", json.RawMessage(payloadPenyediaSakit))
	if err != nil {
		t.Fatalf("RenderTujuan: %v", err)
	}
	if !strings.HasSuffix(urlTujuan, "?wait=true") {
		t.Errorf("URL discord harus membawa wait=true, dapat %q", urlTujuan)
	}
	var pesan map[string]any
	if err := json.Unmarshal(body, &pesan); err != nil {
		t.Fatalf("body bukan JSON: %v", err)
	}
	if pesan["username"] != "Route-X Uji" {
		t.Errorf("username penimpa tidak diteruskan: %v", pesan["username"])
	}
	content, _ := pesan["content"].(string)
	if !strings.Contains(content, "🔴") || !strings.Contains(content, "Penyedia Tidak Sehat") {
		t.Errorf("content harus memuat emoji tingkat + judul Indonesia, dapat %q", content)
	}
	mentions, _ := pesan["allowed_mentions"].(map[string]any)
	if parse, _ := mentions["parse"].([]any); len(parse) != 0 {
		t.Errorf("allowed_mentions.parse harus kosong agar payload tak bisa me-mention semua orang")
	}
	embeds, _ := pesan["embeds"].([]any)
	if len(embeds) != 1 {
		t.Fatalf("harus tepat satu embed, dapat %d", len(embeds))
	}
	embed := embeds[0].(map[string]any)
	if embed["color"] != float64(15158332) {
		t.Errorf("warna embed tingkat gagal harus 15158332, dapat %v", embed["color"])
	}
	if embed["timestamp"] != "2026-11-27T01:02:03Z" {
		t.Errorf("timestamp embed harus dari payload, dapat %v", embed["timestamp"])
	}
	footer := embed["footer"].(map[string]any)
	if footer["text"] != "Route-X • provider.unhealthy" {
		t.Errorf("footer salah: %v", footer["text"])
	}
	fields := embed["fields"].([]any)
	adaPenyedia := false
	for _, f := range fields {
		fm := f.(map[string]any)
		if fm["name"] == "Penyedia" && fm["value"] == "amd-token-lab" {
			adaPenyedia = true
		}
	}
	if !adaPenyedia {
		t.Errorf("field Penyedia tidak ditemukan di embed: %v", fields)
	}
	// Body ter-render BUKAN dump payload mentah.
	if strings.Contains(string(body), "```json") {
		t.Errorf("body discord tidak boleh lagi berupa dump JSON mentah")
	}
}

func TestRenderDiscordMenegakkanBatasPlatform(t *testing.T) {
	// Payload raksasa: banyak field + nilai sangat panjang.
	var sb strings.Builder
	sb.WriteString(`{"event":"request.failed","timestamp":"2026-11-27T01:02:03Z"`)
	for i := 0; i < 40; i++ {
		// Kunci WAJIB unik per iterasi: kunci identik melebur menjadi
		// satu field saat payload diurai ke map, dan uji batas 25
		// field/6000 rune menjadi hampa (temuan Neon PR #27 ronde 1).
		fmt.Fprintf(&sb, `,"bidang%02d":"%s"`, i, strings.Repeat("panjang-", 300))
	}
	sb.WriteString(`}`)
	wh := &Webhook{Kind: KindDiscord, URL: "https://discord.com/api/webhooks/1/t", Config: json.RawMessage(`{}`)}
	_, body, err := RenderTujuan(wh, "request.failed", json.RawMessage(sb.String()))
	if err != nil {
		t.Fatalf("RenderTujuan: %v", err)
	}
	var pesan map[string]any
	if err := json.Unmarshal(body, &pesan); err != nil {
		t.Fatalf("body bukan JSON: %v", err)
	}
	if c := len([]rune(pesan["content"].(string))); c > 2000 {
		t.Errorf("content %d rune > batas 2000", c)
	}
	embed := pesan["embeds"].([]any)[0].(map[string]any)
	total := len([]rune(embed["title"].(string))) + len([]rune(embed["description"].(string))) +
		len([]rune(embed["footer"].(map[string]any)["text"].(string)))
	fields := embed["fields"].([]any)
	if len(fields) > 25 {
		t.Errorf("fields %d > batas 25", len(fields))
	}
	for _, f := range fields {
		fm := f.(map[string]any)
		n, v := len([]rune(fm["name"].(string))), len([]rune(fm["value"].(string)))
		if n > 256 || v > 1024 {
			t.Errorf("field melewati batas name/value: %d/%d", n, v)
		}
		total += n + v
	}
	if total > 6000 {
		t.Errorf("total teks embed %d > batas 6000", total)
	}
	// Payload membawa 40 field unik bernilai ±2400 rune: sesudah
	// pemotongan value ke 1024, 25 field saja sudah ±25.000 rune —
	// jadi jalur pemangkasan total 6000 WAJIB terpicu dan membuang
	// sebagian besar field. len == 25 di sini berarti jalur itu mati.
	if len(fields) == 0 || len(fields) >= 25 {
		t.Errorf("fields = %d; jalur pemangkasan total 6000 tidak terpicu sebagaimana mestinya", len(fields))
	}
}

func TestRenderTelegramChatIDDanEscapeHTML(t *testing.T) {
	wh := &Webhook{
		Kind:   KindTelegram,
		URL:    SusunURLTelegram("123456789:AAE_abcdefghijklmnopqrstuvwxyz0123456789"),
		Config: json.RawMessage(`{"chat_id":"-1001234567890"}`),
	}
	urlTujuan, body, err := RenderTujuan(wh, "provider.unhealthy", json.RawMessage(payloadPenyediaSakit))
	if err != nil {
		t.Fatalf("RenderTujuan: %v", err)
	}
	if urlTujuan != wh.URL {
		t.Errorf("URL telegram tidak boleh berubah, dapat %q", urlTujuan)
	}
	var pesan map[string]any
	if err := json.Unmarshal(body, &pesan); err != nil {
		t.Fatalf("body bukan JSON: %v", err)
	}
	// chat_id numerik WAJIB JSON number, bukan string.
	if pesan["chat_id"] != float64(-1001234567890) {
		t.Errorf("chat_id harus angka -1001234567890, dapat %v (%T)", pesan["chat_id"], pesan["chat_id"])
	}
	if pesan["parse_mode"] != "HTML" {
		t.Errorf("parse_mode dikunci HTML, dapat %v", pesan["parse_mode"])
	}
	teks := pesan["text"].(string)
	if !strings.Contains(teks, "<b>🔴 Route-X — Penyedia Tidak Sehat</b>") {
		t.Errorf("teks harus diawali judul tebal HTML, dapat %q", teks)
	}
	// Nilai dinamis berbahaya WAJIB ter-escape: payload memuat <b> & mentah.
	if strings.Contains(teks, "<b>buruk</b> & gagal") {
		t.Errorf("nilai payload tidak ter-escape HTML: %q", teks)
	}
	if !strings.Contains(teks, "&lt;b&gt;buruk&lt;/b&gt; &amp; gagal") {
		t.Errorf("nilai payload harus muncul ter-escape: %q", teks)
	}
}

func TestRenderTelegramUsernameDanBatasTeks(t *testing.T) {
	wh := &Webhook{
		Kind:   KindTelegram,
		URL:    SusunURLTelegram("123456789:AAE_abcdefghijklmnopqrstuvwxyz0123456789"),
		Config: json.RawMessage(`{"chat_id":"@kanalpublik","message_thread_id":42,"disable_notification":true}`),
	}
	payload := `{"event":"request.failed","timestamp":"2026-11-27T01:02:03Z","error_message":"` + strings.Repeat("galat panjang ", 500) + `"}`
	_, body, err := RenderTujuan(wh, "request.failed", json.RawMessage(payload))
	if err != nil {
		t.Fatalf("RenderTujuan: %v", err)
	}
	var pesan map[string]any
	if err := json.Unmarshal(body, &pesan); err != nil {
		t.Fatalf("body bukan JSON: %v", err)
	}
	if pesan["chat_id"] != "@kanalpublik" {
		t.Errorf("chat_id @username harus string, dapat %v", pesan["chat_id"])
	}
	if pesan["message_thread_id"] != float64(42) || pesan["disable_notification"] != true {
		t.Errorf("opsi thread/disable_notification tidak diteruskan: %v", pesan)
	}
	if n := len([]rune(pesan["text"].(string))); n > 4096 {
		t.Errorf("teks %d rune > batas 4096", n)
	}
}

func TestRenderSlackBlocksDanFallback(t *testing.T) {
	wh := &Webhook{Kind: KindSlack, URL: "https://hooks.slack.com/services/T000/B000/xxxx", Config: json.RawMessage(`{}`)}
	_, body, err := RenderTujuan(wh, "provider.unhealthy", json.RawMessage(payloadPenyediaSakit))
	if err != nil {
		t.Fatalf("RenderTujuan: %v", err)
	}
	var pesan map[string]any
	if err := json.Unmarshal(body, &pesan); err != nil {
		t.Fatalf("body bukan JSON: %v", err)
	}
	teks, _ := pesan["text"].(string)
	if !strings.Contains(teks, "Penyedia Tidak Sehat") || !strings.Contains(teks, "amd-token-lab") {
		t.Errorf("text fallback harus memuat judul + ringkasan, dapat %q", teks)
	}
	blocks := pesan["blocks"].([]any)
	if len(blocks) != 3 {
		t.Fatalf("blocks harus header+section+context, dapat %d", len(blocks))
	}
	if blocks[0].(map[string]any)["type"] != "header" || blocks[2].(map[string]any)["type"] != "context" {
		t.Errorf("urutan blocks salah: %v", blocks)
	}
	section := blocks[1].(map[string]any)
	fields := section["fields"].([]any)
	if len(fields) == 0 || len(fields) > 10 {
		t.Errorf("fields section harus 1..10, dapat %d", len(fields))
	}
	// Nilai dinamis ter-escape untuk mrkdwn Slack.
	if strings.Contains(string(body), "<b>buruk</b> & gagal") {
		t.Errorf("nilai payload tidak ter-escape di body slack")
	}
}

func TestRenderGenericPassthrough(t *testing.T) {
	payload := json.RawMessage(`{"event":"budget.exceeded","timestamp":"2026-11-27T01:02:03Z","x":1}`)
	wh := &Webhook{Kind: KindGeneric, URL: "https://example.com/hooks"}
	urlTujuan, body, err := RenderTujuan(wh, "budget.exceeded", payload)
	if err != nil {
		t.Fatalf("RenderTujuan: %v", err)
	}
	if urlTujuan != wh.URL || string(body) != string(payload) {
		t.Errorf("generic harus passthrough persis, dapat %q / %s", urlTujuan, body)
	}
}

func TestRingkasanEventFieldTakDikenalTerurut(t *testing.T) {
	judul, tingkat, baris, ts := RingkasanEvent("event.baru", json.RawMessage(`{"event":"event.baru","timestamp":"2026-01-01T00:00:00Z","zeta":"1","alpha":"2"}`))
	if judul != "event.baru" || tingkat != TingkatInfo || ts != "2026-01-01T00:00:00Z" {
		t.Errorf("ringkasan event tak dikenal salah: %q %v %q", judul, tingkat, ts)
	}
	if len(baris) != 2 || baris[0].Label != "alpha" || baris[1].Label != "zeta" {
		t.Errorf("field tak dikenal harus terurut nama: %v", baris)
	}
}

func TestValidasiTujuanPreset(t *testing.T) {
	kasusURL := []struct {
		nama string
		kind string
		url  string
		sah  bool
	}{
		{"discord resmi", KindDiscord, "https://discord.com/api/webhooks/123/abc", true},
		{"discord legacy", KindDiscord, "https://discordapp.com/api/webhooks/123/abc", true},
		{"discord host asing", KindDiscord, "https://example.com/api/webhooks/123/abc", false},
		{"discord tanpa token", KindDiscord, "https://discord.com/api/webhooks/123", false},
		{"discord http ditolak", KindDiscord, "http://discord.com/api/webhooks/123/abc", false},
		// Ronde 3: segmen harus tepat empat & host dinormalkan
		// sejajar frontend (sub-endpoint /slack menerima format lain).
		{"discord sub-endpoint slack", KindDiscord, "https://discord.com/api/webhooks/123/abc/slack", false},
		{"discord sub-endpoint github", KindDiscord, "https://discord.com/api/webhooks/123/abc/github", false},
		{"discord host huruf besar", KindDiscord, "https://DISCORD.COM/api/webhooks/123/abc", true},
		{"discord port baku 443", KindDiscord, "https://discord.com:443/api/webhooks/123/abc", true},
		{"discord port asing", KindDiscord, "https://discord.com:8443/api/webhooks/123/abc", false},
		{"slack resmi", KindSlack, "https://hooks.slack.com/services/T1/B1/xyz", true},
		{"slack host asing", KindSlack, "https://example.com/services/T1/B1/xyz", false},
		{"slack segmen ekstra", KindSlack, "https://hooks.slack.com/services/T1/B1/xyz/extra", false},
	}
	for _, k := range kasusURL {
		t.Run(k.nama, func(t *testing.T) {
			err := ValidasiURLTujuan(k.kind, k.url)
			if (err == nil) != k.sah {
				t.Errorf("ValidasiURLTujuan(%s, %q) err=%v, mau sah=%v", k.kind, k.url, err, k.sah)
			}
		})
	}
	if !TokenBotTelegramSah("123456789:AAE_abcdefghijklmnopqrstuvwxyz0123456789") {
		t.Errorf("token bot bentuk BotFather harus sah")
	}
	if TokenBotTelegramSah("123:abc") || TokenBotTelegramSah("bukan-token") || TokenBotTelegramSah("") {
		t.Errorf("token bot rusak/kosong harus ditolak")
	}
	// Config: telegram tanpa chat_id ditolak; generic dengan config ditolak.
	if _, err := ValidasiConfigTujuan(KindTelegram, json.RawMessage(`{}`)); err == nil {
		t.Errorf("telegram tanpa chat_id harus ditolak")
	}
	if _, err := ValidasiConfigTujuan(KindTelegram, json.RawMessage(`{"chat_id":"ruang-acak"}`)); err == nil {
		t.Errorf("chat_id berbentuk bebas harus ditolak")
	}
	if _, err := ValidasiConfigTujuan(KindGeneric, json.RawMessage(`{"chat_id":"1"}`)); err == nil {
		t.Errorf("config untuk generic harus ditolak")
	}
	if _, err := ValidasiConfigTujuan(KindDiscord, json.RawMessage(`{"asing":1}`)); err == nil {
		t.Errorf("field config tak dikenal harus ditolak")
	}
}

// Temuan Neon PR #27 ronde 2 butir 3: pemotongan field Slack juga
// aman-entitas, name field Discord kosong diberi fallback, dan judul
// telegram sangat panjang tidak meninggalkan tag <b> tak tertutup.
func TestRenderRonde2TepiPlatform(t *testing.T) {
	// Slack: nilai panjang penuh karakter ter-escape di sekitar batas
	// 2000 rune tidak boleh berakhir dengan fragmen entitas patah.
	whS := &Webhook{Kind: KindSlack, URL: "https://hooks.slack.com/services/T1/B1/x", Config: json.RawMessage(`{}`)}
	payloadS := `{"event":"provider.unhealthy","error_message":"` + strings.Repeat("<>&", 3000) + `"}`
	_, bodyS, err := RenderTujuan(whS, "provider.unhealthy", json.RawMessage(payloadS))
	if err != nil {
		t.Fatalf("RenderTujuan slack: %v", err)
	}
	var pesanS map[string]any
	if err := json.Unmarshal(bodyS, &pesanS); err != nil {
		t.Fatalf("body slack bukan JSON: %v", err)
	}
	for _, b := range pesanS["blocks"].([]any) {
		bm := b.(map[string]any)
		if bm["type"] != "section" {
			continue
		}
		for _, f := range bm["fields"].([]any) {
			teks := f.(map[string]any)["text"].(string)
			isi := strings.TrimSuffix(teks, "…")
			if i := strings.LastIndex(isi, "&"); i >= 0 && !strings.Contains(isi[i:], ";") {
				t.Errorf("field slack berakhir dengan fragmen entitas patah: …%q", isi[max(0, len(isi)-12):])
			}
		}
	}

	// Discord: label kosong -> name "—".
	whD := &Webhook{Kind: KindDiscord, URL: "https://discord.com/api/webhooks/1/t", Config: json.RawMessage(`{}`)}
	_, bodyD, err := RenderTujuan(whD, "provider.unhealthy", json.RawMessage(`{"event":"provider.unhealthy","provider_name":"x","status":""}`))
	if err != nil {
		t.Fatalf("RenderTujuan discord: %v", err)
	}
	var pesanD map[string]any
	if err := json.Unmarshal(bodyD, &pesanD); err != nil {
		t.Fatalf("body discord bukan JSON: %v", err)
	}
	for _, f := range pesanD["embeds"].([]any)[0].(map[string]any)["fields"].([]any) {
		if n := f.(map[string]any)["name"].(string); strings.TrimSpace(n) == "" {
			t.Errorf("field discord ber-name kosong lolos render")
		}
	}

	// Telegram: event tak dikenal dengan nama sangat panjang — teks
	// akhir tetap <= 4096 dan tag <b> pembuka punya penutupnya.
	whT := &Webhook{Kind: KindTelegram, URL: "https://api.telegram.org/bot1:x/sendMessage", Config: json.RawMessage(`{"chat_id":"42"}`)}
	eventPanjang := "asing." + strings.Repeat("x", 5000)
	_, bodyT, err := RenderTujuan(whT, eventPanjang, json.RawMessage(`{"event":"`+eventPanjang+`"}`))
	if err != nil {
		t.Fatalf("RenderTujuan telegram: %v", err)
	}
	var pesanT map[string]any
	if err := json.Unmarshal(bodyT, &pesanT); err != nil {
		t.Fatalf("body telegram bukan JSON: %v", err)
	}
	teks := pesanT["text"].(string)
	if len([]rune(teks)) > 4096 {
		t.Errorf("teks telegram %d rune > 4096", len([]rune(teks)))
	}
	if !strings.Contains(teks, "</b>") {
		t.Errorf("teks telegram kehilangan tag </b> penutup: %.80q…", teks)
	}
}

// Temuan Neon PR #27 ronde 1 butir 7: nilai field kosong ditolak
// Discord (400) dan pemotongan teks telegram tidak boleh mematahkan
// entitas HTML.
func TestRenderDiscordNilaiKosongDanTelegramEntitasAman(t *testing.T) {
	whD := &Webhook{Kind: KindDiscord, URL: "https://discord.com/api/webhooks/1/t", Config: json.RawMessage(`{}`)}
	_, body, err := RenderTujuan(whD, "provider.unhealthy", json.RawMessage(`{"event":"provider.unhealthy","provider_name":"","status":"unhealthy"}`))
	if err != nil {
		t.Fatalf("RenderTujuan discord: %v", err)
	}
	var pesan map[string]any
	if err := json.Unmarshal(body, &pesan); err != nil {
		t.Fatalf("body discord bukan JSON: %v", err)
	}
	for _, f := range pesan["embeds"].([]any)[0].(map[string]any)["fields"].([]any) {
		if v := f.(map[string]any)["value"].(string); strings.TrimSpace(v) == "" {
			t.Errorf("field discord bervalue kosong lolos render: %q", v)
		}
	}

	// Nilai dinamis sangat panjang yang penuh karakter ter-escape:
	// teks akhir tidak boleh berakhir dengan fragmen entitas patah.
	whT := &Webhook{Kind: KindTelegram, URL: "https://api.telegram.org/bot1:x/sendMessage", Config: json.RawMessage(`{"chat_id":"42"}`)}
	payload := `{"event":"provider.unhealthy","error_message":"` + strings.Repeat("<>&", 3000) + `"}`
	_, bodyT, err := RenderTujuan(whT, "provider.unhealthy", json.RawMessage(payload))
	if err != nil {
		t.Fatalf("RenderTujuan telegram: %v", err)
	}
	var pesanT map[string]any
	if err := json.Unmarshal(bodyT, &pesanT); err != nil {
		t.Fatalf("body telegram bukan JSON: %v", err)
	}
	teks := pesanT["text"].(string)
	if len([]rune(teks)) > 4096 {
		t.Errorf("teks telegram %d rune > 4096", len([]rune(teks)))
	}
	isi := strings.TrimSuffix(teks, "…")
	if i := strings.LastIndex(isi, "&"); i >= 0 && !strings.Contains(isi[i:], ";") {
		t.Errorf("teks telegram berakhir dengan fragmen entitas patah: …%q", isi[max(0, len(isi)-12):])
	}
}
