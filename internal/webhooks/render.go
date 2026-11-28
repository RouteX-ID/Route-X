package webhooks

import (
	"encoding/json"
	"fmt"
	"net/url"
	"sort"
	"strconv"
	"strings"
)

// Render per tujuan (migrasi 0032): satu fungsi bersama menyusun URL
// tujuan akhir + body final dari payload event internal berdasarkan
// kind webhook. Menggantikan dua blok penebak substring URL di Dispatch
// dan Ping yang mengirim dump JSON mentah ke Discord/Telegram dan tidak
// menangani Slack sama sekali. Body hasil render inilah yang
// ditandatangani dan dikirim (kontrak V-WH-06 tidak berubah); payload
// internal yang tersimpan di webhook_deliveries tidak pernah diubah.

// Tingkat adalah tingkat keparahan ringkasan event: menentukan emoji
// penanda dan warna embed Discord.
type Tingkat int

const (
	TingkatInfo Tingkat = iota
	TingkatSukses
	TingkatPerhatian
	TingkatGagal
)

// Emoji penanda per tingkat.
func (t Tingkat) Emoji() string {
	switch t {
	case TingkatGagal:
		return "🔴"
	case TingkatPerhatian:
		return "🟠"
	case TingkatSukses:
		return "🟢"
	}
	return "🔔"
}

// Warna embed Discord (desimal) per tingkat.
func (t Tingkat) WarnaDiscord() int {
	switch t {
	case TingkatGagal:
		return 15158332
	case TingkatPerhatian:
		return 15105570
	}
	return 3066993
}

// judulEvent adalah judul berbahasa Indonesia per event. Event di luar
// tabel memakai nama eventnya apa adanya.
var judulEvent = map[string]string{
	"request.completed":  "Permintaan Selesai",
	"request.failed":     "Permintaan Gagal",
	"provider.unhealthy": "Penyedia Tidak Sehat",
	"provider.recovered": "Penyedia Pulih",
	"circuit.opened":     "Pemutus Sirkuit Terbuka",
	"circuit.closed":     "Pemutus Sirkuit Tertutup",
	"budget.threshold":   "Ambang Anggaran Tercapai",
	"budget.exceeded":    "Anggaran Terlampaui",
	"ratelimit.exceeded": "Batas Laju Terlampaui",
	"content.blocked":    "Konten Diblokir",
	"api_key.created":    "Kunci API Dibuat",
	"api_key.revoked":    "Kunci API Dicabut",
	"ban.created":        "Pemblokiran Dibuat",
	"ping.test":          "Uji Koneksi Webhook",
}

// tingkatEvent memetakan event ke tingkat keparahannya.
func tingkatEvent(event string) Tingkat {
	switch event {
	case "request.failed", "provider.unhealthy", "circuit.opened",
		"budget.exceeded", "content.blocked", "ban.created":
		return TingkatGagal
	case "budget.threshold", "ratelimit.exceeded":
		return TingkatPerhatian
	case "request.completed", "provider.recovered", "circuit.closed":
		return TingkatSukses
	}
	return TingkatInfo
}

// Pasangan adalah satu baris kunci–nilai ringkasan event.
type Pasangan struct {
	Label string
	Nilai string
}

// labelField adalah label Indonesia untuk field payload yang dikenal,
// sekaligus urutan tampilnya di ringkasan. Field di luar peta ini tetap
// ditampilkan (sesudah yang dikenal, terurut nama) dengan label nama
// field apa adanya — ringkasan tidak membuang informasi event.
var labelField = []struct {
	Kunci string
	Label string
}{
	{"provider_name", "Penyedia"},
	{"model", "Model"},
	{"requested", "Model Diminta"},
	{"status", "Status"},
	{"status_code", "Kode Status"},
	{"total_tokens", "Token"},
	{"duration_ms", "Durasi (ms)"},
	{"endpoint", "Endpoint"},
	{"method", "Metode"},
	{"error_message", "Galat"},
	{"error_kind", "Kategori Galat"},
	{"error_code", "Kode Galat"},
	{"error_type", "Tipe Galat"},
	{"name", "Nama"},
	{"key_prefix", "Awalan Kunci"},
	{"message", "Pesan"},
	{"stream", "Streaming"},
}

// RingkasanEvent merangkum payload event internal menjadi judul,
// tingkat, dan baris kunci–nilai yang stabil untuk dirender per tujuan.
func RingkasanEvent(event string, payload json.RawMessage) (judul string, tingkat Tingkat, baris []Pasangan, timestamp string) {
	judul, ok := judulEvent[event]
	if !ok {
		judul = event
	}
	tingkat = tingkatEvent(event)

	var datar map[string]any
	if err := json.Unmarshal(payload, &datar); err != nil || datar == nil {
		return judul, tingkat, nil, ""
	}
	if ts, ok := datar["timestamp"].(string); ok {
		timestamp = ts
	}

	terpakai := map[string]bool{"event": true, "timestamp": true}
	for _, lf := range labelField {
		v, ada := datar[lf.Kunci]
		if !ada {
			continue
		}
		terpakai[lf.Kunci] = true
		baris = append(baris, Pasangan{Label: lf.Label, Nilai: formatNilaiPayload(v)})
	}
	// Field tak dikenal: tampil sesudahnya, terurut nama agar deterministik.
	var sisa []string
	for k := range datar {
		if !terpakai[k] {
			sisa = append(sisa, k)
		}
	}
	sort.Strings(sisa)
	for _, k := range sisa {
		baris = append(baris, Pasangan{Label: k, Nilai: formatNilaiPayload(datar[k])})
	}
	return judul, tingkat, baris, timestamp
}

// formatNilaiPayload merender satu nilai JSON sebagai teks ringkas.
func formatNilaiPayload(v any) string {
	switch n := v.(type) {
	case string:
		return n
	case float64:
		if n == float64(int64(n)) {
			return strconv.FormatInt(int64(n), 10)
		}
		return strconv.FormatFloat(n, 'f', -1, 64)
	case bool:
		if n {
			return "ya"
		}
		return "tidak"
	case nil:
		return "—"
	default:
		b, err := json.Marshal(v)
		if err != nil {
			return fmt.Sprintf("%v", v)
		}
		return string(b)
	}
}

// potongRune memotong teks pada batas rune dengan elipsis.
func potongRune(s string, maks int) string {
	if maks <= 0 {
		return ""
	}
	r := []rune(s)
	if len(r) <= maks {
		return s
	}
	if maks <= 1 {
		return string(r[:maks])
	}
	return string(r[:maks-1]) + "…"
}

// potongTeksEntitas memotong teks ter-escape (HTML Telegram / mrkdwn
// Slack) pada batas rune TANPA mematahkan entitas: pemotongan sesudah
// escape bisa berhenti di tengah &lt;/&amp; dan parser platform
// menolak fragmen itu (HTTP 400 can't parse entities). Fragmen
// entitas menggantung di ekor dibuang sebelum elipsis ditambahkan.
func potongTeksEntitas(s string, maks int) string {
	potong := potongRune(s, maks)
	if potong == s {
		return s
	}
	isi := strings.TrimSuffix(potong, "…")
	if i := strings.LastIndex(isi, "&"); i >= 0 && !strings.Contains(isi[i:], ";") {
		isi = isi[:i]
	}
	return isi + "…"
}

// escapeHTMLTelegram meng-escape teks dinamis untuk parse_mode HTML
// Telegram: hanya &, <, > yang wajib di-escape di luar entitas.
func escapeHTMLTelegram(s string) string {
	r := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;")
	return r.Replace(s)
}

// escapeSlackMrkdwn meng-escape teks dinamis untuk mrkdwn Slack.
func escapeSlackMrkdwn(s string) string {
	r := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;")
	return r.Replace(s)
}

// RenderTujuan menyusun URL tujuan akhir dan body final dari payload
// event internal, berdasarkan kind webhook.
func RenderTujuan(wh *Webhook, event string, payload json.RawMessage) (string, []byte, error) {
	if wh == nil {
		return "", nil, fmt.Errorf("webhook kosong")
	}
	switch wh.Kind {
	case KindDiscord:
		return renderDiscord(wh, event, payload)
	case KindTelegram:
		return renderTelegram(wh, event, payload)
	case KindSlack:
		return renderSlack(wh, event, payload)
	default:
		// generic (dan baris lama tanpa kind): payload apa adanya,
		// perilaku persis sebelum migrasi 0032.
		return wh.URL, payload, nil
	}
}

// renderDiscord menyusun satu pesan embed kaya berwarna per tingkat.
// Batas Discord ditegakkan di sini: content 2000, fields 25 (name 256 /
// value 1024), description 4096, total teks embed 6000 karakter.
func renderDiscord(wh *Webhook, event string, payload json.RawMessage) (string, []byte, error) {
	judul, tingkat, baris, ts := RingkasanEvent(event, payload)
	cfg, err := uraiConfigKetat[ConfigDiscord](wh.Config)
	if err != nil {
		return "", nil, fmt.Errorf("config discord tersimpan tidak sah: %w", err)
	}

	type field struct {
		Name   string `json:"name"`
		Value  string `json:"value"`
		Inline bool   `json:"inline"`
	}
	fields := make([]field, 0, len(baris))
	for _, b := range baris {
		if len(fields) >= 25 {
			break
		}
		nilai := potongRune(b.Nilai, 1024)
		if strings.TrimSpace(nilai) == "" {
			// Discord menolak value kosong dengan HTTP 400.
			nilai = "—"
		}
		nama := potongRune(b.Label, 256)
		if strings.TrimSpace(nama) == "" {
			// Discord juga menolak name kosong dengan HTTP 400.
			nama = "—"
		}
		fields = append(fields, field{
			Name:   nama,
			Value:  nilai,
			Inline: true,
		})
	}

	// Description: ringkasan satu-dua baris dari baris teratas.
	var ringkas []string
	for i, b := range baris {
		if i >= 2 {
			break
		}
		ringkas = append(ringkas, b.Label+": "+b.Nilai)
	}
	deskripsi := potongRune(strings.Join(ringkas, " • "), 4096)

	// Judul & footer dipotong ke batas platformnya DULU, baru total
	// dihitung dari nilai yang benar-benar terkirim.
	judul = potongRune(judul, 256)
	footer := potongRune("Route-X • "+event, 2048)
	// Total teks embed (judul + description + footer + semua field)
	// tidak boleh melewati 6000: korbankan field ekor lebih dulu, lalu
	// description.
	total := len([]rune(judul)) + len([]rune(deskripsi)) + len([]rune(footer))
	for _, f := range fields {
		total += len([]rune(f.Name)) + len([]rune(f.Value))
	}
	for total > 6000 && len(fields) > 0 {
		ekor := fields[len(fields)-1]
		total -= len([]rune(ekor.Name)) + len([]rune(ekor.Value))
		fields = fields[:len(fields)-1]
	}
	if total > 6000 {
		deskripsi = potongRune(deskripsi, len([]rune(deskripsi))-(total-6000))
	}

	embed := map[string]any{
		"title":       judul,
		"description": deskripsi,
		"color":       tingkat.WarnaDiscord(),
		"footer":      map[string]string{"text": footer},
	}
	if len(fields) > 0 {
		embed["fields"] = fields
	}
	if ts != "" {
		embed["timestamp"] = ts
	}
	pesan := map[string]any{
		"content": potongRune(tingkat.Emoji()+" Route-X — "+judul, 2000),
		"embeds":  []any{embed},
		// Isi payload tidak boleh bisa me-mention @everyone/@here di
		// kanal pengguna.
		"allowed_mentions": map[string]any{"parse": []string{}},
	}
	if cfg.Username != "" {
		pesan["username"] = cfg.Username
	}
	body, err := json.Marshal(pesan)
	if err != nil {
		return "", nil, err
	}
	// wait=true: kegagalan validasi pesan terlaporkan sebagai status
	// HTTP, bukan hilang senyap sebagai 204. Dipasang lewat url.Parse
	// supaya tidak terduplikasi dan tidak masuk ke fragmen.
	u, err := url.Parse(wh.URL)
	if err != nil {
		return "", nil, fmt.Errorf("url discord tersimpan tidak sah: %w", err)
	}
	q := u.Query()
	q.Set("wait", "true")
	u.RawQuery = q.Encode()
	return u.String(), body, nil
}

// renderTelegram menyusun body sendMessage dengan format HTML terkunci.
// Batas Telegram: text 1–4096 karakter sesudah parsing entitas.
func renderTelegram(wh *Webhook, event string, payload json.RawMessage) (string, []byte, error) {
	judul, tingkat, baris, _ := RingkasanEvent(event, payload)
	cfg, err := uraiConfigKetat[ConfigTelegram](wh.Config)
	if err != nil {
		return "", nil, fmt.Errorf("config telegram tersimpan tidak sah: %w", err)
	}
	if strings.TrimSpace(cfg.ChatID) == "" {
		return "", nil, fmt.Errorf("config telegram tersimpan tanpa chat_id")
	}

	var sb strings.Builder
	// Judul dipotong SEBELUM dibungkus tag: judul sangat panjang yang
	// terpotong sesudah pembungkusan akan meninggalkan <b> tanpa
	// penutup dan parser HTML Telegram menolaknya (400).
	sb.WriteString("<b>" + tingkat.Emoji() + " Route-X — " + escapeHTMLTelegram(potongRune(judul, 256)) + "</b>")
	for _, b := range baris {
		sb.WriteString("\n" + escapeHTMLTelegram(b.Label) + ": " + escapeHTMLTelegram(b.Nilai))
	}
	teks := potongTeksEntitas(sb.String(), 4096)

	pesan := map[string]any{
		"text":       teks,
		"parse_mode": "HTML",
	}
	// chat_id bilangan dikirim sebagai JSON number; @username sebagai string.
	if id, err := strconv.ParseInt(cfg.ChatID, 10, 64); err == nil {
		pesan["chat_id"] = id
	} else {
		pesan["chat_id"] = cfg.ChatID
	}
	if cfg.MessageThreadID > 0 {
		pesan["message_thread_id"] = cfg.MessageThreadID
	}
	if cfg.DisableNotification {
		pesan["disable_notification"] = true
	}
	body, err := json.Marshal(pesan)
	if err != nil {
		return "", nil, err
	}
	// URL baris lama bisa masih memuat ?chat_id= dari era query string
	// (migrasi 0032 mengekstraknya ke config): buang dari URL kirim
	// supaya config.chat_id menjadi satu-satunya sumber kebenaran dan
	// tidak bertabrakan dengan chat_id usang di query.
	urlTujuan := wh.URL
	if u, err := url.Parse(wh.URL); err == nil && u.Query().Has("chat_id") {
		q := u.Query()
		q.Del("chat_id")
		u.RawQuery = q.Encode()
		urlTujuan = u.String()
	}
	return urlTujuan, body, nil
}

// renderSlack menyusun pesan incoming webhook: text polos sebagai
// fallback notifikasi + blocks Block Kit. Batas Slack: teks section
// ±3000 karakter, field section maks 10.
func renderSlack(wh *Webhook, event string, payload json.RawMessage) (string, []byte, error) {
	judul, tingkat, baris, ts := RingkasanEvent(event, payload)

	var ringkas []string
	for _, b := range baris {
		ringkas = append(ringkas, b.Label+": "+b.Nilai)
	}
	judulPenuh := tingkat.Emoji() + " Route-X — " + judul
	teksFallback := judulPenuh
	if len(ringkas) > 0 {
		teksFallback += ": " + strings.Join(ringkas, " • ")
	}

	type teksObj struct {
		Type string `json:"type"`
		Text string `json:"text"`
	}
	blocks := []any{
		map[string]any{
			"type": "header",
			"text": teksObj{Type: "plain_text", Text: potongRune(judulPenuh, 150)},
		},
	}
	if len(baris) > 0 {
		fields := make([]teksObj, 0, len(baris))
		for _, b := range baris {
			if len(fields) >= 10 {
				break
			}
			fields = append(fields, teksObj{
				Type: "mrkdwn",
				Text: potongTeksEntitas("*"+escapeSlackMrkdwn(b.Label)+":*\n"+escapeSlackMrkdwn(b.Nilai), 2000),
			})
		}
		blocks = append(blocks, map[string]any{"type": "section", "fields": fields})
	}
	konteks := "Route-X • " + escapeSlackMrkdwn(event)
	if ts != "" {
		konteks += " • " + escapeSlackMrkdwn(ts)
	}
	blocks = append(blocks, map[string]any{
		"type":     "context",
		"elements": []teksObj{{Type: "mrkdwn", Text: potongTeksEntitas(konteks, 3000)}},
	})

	body, err := json.Marshal(map[string]any{
		"text":   potongRune(teksFallback, 3000),
		"blocks": blocks,
	})
	if err != nil {
		return "", nil, err
	}
	return wh.URL, body, nil
}
