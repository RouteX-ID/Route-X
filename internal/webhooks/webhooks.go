package webhooks

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/security"
)

// Daftar status pengiriman webhook.
const (
	StatusPending    = "pending"
	StatusDelivering = "delivering"
	StatusDelivered  = "delivered"
	StatusFailed     = "failed"
	StatusAbandoned  = "abandoned"
)

// Webhook merepresentasikan satu konfigurasi endpoint webhook di database.
type Webhook struct {
	ID                  string
	Name                string
	URL                 string
	Kind                string
	Config              json.RawMessage
	Events              []string
	SecretCiphertext    string
	EncryptionKeyID     string
	MaskedHint          string
	Enabled             bool
	MaxRetries          int
	TimeoutMS           int
	LastDeliveryAt      *time.Time
	LastDeliveryStatus  *string
	ConsecutiveFailures int
	CreatedAt           time.Time
	UpdatedAt           time.Time
	CreatedBy           *string
}

// Delivery merepresentasikan satu rekaman antrean dan riwayat pengiriman webhook.
type Delivery struct {
	ID           int64
	WebhookID    string
	Event        string
	Payload      json.RawMessage
	Status       string
	AttemptCount int
	// ReadFailureCount adalah hitungan kegagalan berurutan membaca induk
	// webhook (WH01/B-1924), terpisah dari AttemptCount upaya HTTP.
	ReadFailureCount   int
	NextAttemptAt      time.Time
	LockedAt           *time.Time
	LockedBy           *string
	ResponseStatusCode *int
	ErrorMessage       *string
	CreatedAt          time.Time
	DeliveredAt        *time.Time
}

// ErrStaleClaim dikembalikan finalisasi/perpanjangan yang identitas
// klaimnya sudah tidak memegang baris (WH02/B-1925): sewa klaim lama
// dipulihkan dan baris diklaim ulang, jadi hasil terlambatnya tidak boleh
// menimpa klaim baru maupun penghitung induk.
var ErrStaleClaim = errors.New("klaim pengiriman webhook sudah kedaluwarsa")

// ClaimToken adalah identitas unik klaim yang memegang delivery ini
// (locked_by hasil ClaimDue: "<workerID>:<uuid per baris>"). Kosong bila
// delivery tidak sedang diklaim; finalisasi dengan token kosong selalu
// ditolak sebagai klaim basi (fail-closed).
func (d *Delivery) ClaimToken() string {
	if d == nil || d.LockedBy == nil {
		return ""
	}
	return *d.LockedBy
}

// Kolom untuk scan tabel webhooks.
const webhookColumns = `id::text, name, url, kind, config, events,
	secret_ciphertext, encryption_key_id, masked_hint, enabled,
	max_retries, timeout_ms, last_delivery_at, last_delivery_status,
	consecutive_failures, created_at, updated_at, created_by::text`

// scanWebhook membaca baris tunggal webhooks ke struct Webhook.
func scanWebhook(s interface{ Scan(...any) error }) (*Webhook, error) {
	var (
		w         Webhook
		createdBy *string
	)
	err := s.Scan(
		&w.ID, &w.Name, &w.URL, &w.Kind, &w.Config, &w.Events,
		&w.SecretCiphertext, &w.EncryptionKeyID, &w.MaskedHint, &w.Enabled,
		&w.MaxRetries, &w.TimeoutMS, &w.LastDeliveryAt, &w.LastDeliveryStatus,
		&w.ConsecutiveFailures, &w.CreatedAt, &w.UpdatedAt, &createdBy,
	)
	if err != nil {
		return nil, err
	}
	w.CreatedBy = createdBy
	return &w, nil
}

// Kolom untuk scan tabel webhook_deliveries.
const deliveryColumns = `id, webhook_id::text, event, payload, status, attempt_count,
	read_failure_count, next_attempt_at, locked_at, locked_by, response_status_code,
	error_message, created_at, delivered_at`

const deliveryPrefixedColumns = `d.id, d.webhook_id::text, d.event, d.payload, d.status, d.attempt_count,
	d.read_failure_count, d.next_attempt_at, d.locked_at, d.locked_by,
	d.response_status_code, d.error_message, d.created_at, d.delivered_at`

// scanDelivery membaca baris tunggal webhook_deliveries ke struct Delivery.

func scanDelivery(s interface{ Scan(...any) error }) (*Delivery, error) {
	var d Delivery
	err := s.Scan(
		&d.ID, &d.WebhookID, &d.Event, &d.Payload, &d.Status, &d.AttemptCount,
		&d.ReadFailureCount, &d.NextAttemptAt, &d.LockedAt, &d.LockedBy,
		&d.ResponseStatusCode, &d.ErrorMessage, &d.CreatedAt, &d.DeliveredAt,
	)
	if err != nil {
		return nil, err
	}
	return &d, nil
}

// EnqueueSink adalah antarmuka untuk memasukkan event ke antrean webhook.
type EnqueueSink interface {
	Enqueue(ctx context.Context, event string, payload any) (int, error)
}

// KnownEvents adalah katalog event yang boleh dilanggani webhook. Daftar ini
// ErrNoChanges dikembalikan Update yang tidak diberi satu pun
// field untuk diubah (B-354(ii)): kontrak yang sama seperti repo
// upstream/keys/policy, dipetakan handler admin ke 400 no_changes.
// Update sebelumnya menjawab params kosong dengan baris yang sudah
// ada (200 idempoten).
var ErrNoChanges = errors.New("tidak ada perubahan yang diminta")

// ErrInvalidCursor dikembalikan ListDeliveries saat cursor paginasi tidak
// bisa dibaca sebagai pengenal delivery (B-1334): cursor rusak tidak boleh
// ditelan diam-diam menjadi halaman pertama — kontrak yang sama dengan
// ErrInvalidCursor di repo traffic dan identity.
var ErrInvalidCursor = errors.New("cursor paginasi tidak valid")

// ErrFieldTooLong dikembalikan Create/Update saat field teks webhook
// melebihi batas ukurannya (B-1377, batas ditegakkan B-1339): kesalahan
// pemanggil yang wajib diterjemahkan lapisan HTTP ke 400 — sebelumnya
// penolakan batas ini berupa error polos tanpa sentinel sehingga
// mapRepoError di admin menjatuhkannya ke 500.
var ErrFieldTooLong = errors.New("field webhook melebihi batas ukuran")

// WAJIB sama dengan constraint webhooks_events_known di migrasi 0008 — dan
// setiap event di sini WAJIB punya produser nyata di kode (audit3 V-WH-08:
// tujuh event sempat boleh dilanggani tetapi tidak pernah diproduksi, jadi
// langganannya mati senyap). Menambah event baru berarti: tambah di sini,
// tambah migrasi, dan pasang produsernya.
var KnownEvents = []string{
	"*",
	"request.completed", "request.failed",
	"provider.unhealthy", "provider.recovered",
	"circuit.opened", "circuit.closed",
	"budget.threshold", "budget.exceeded",
	"ratelimit.exceeded", "content.blocked",
	"api_key.created", "api_key.revoked", "ban.created",
}

// ValidEvent melaporkan apakah nama event ada di katalog langganan.
func ValidEvent(event string) bool {
	for _, e := range KnownEvents {
		if e == event {
			return true
		}
	}
	return false
}

// Jenis tujuan webhook (migrasi 0032). Kind menyatakan tujuan secara
// eksplisit menggantikan tebakan substring URL di dispatcher: renderer
// payload (render.go) membaca kolom ini, bukan URL.
const (
	KindGeneric  = "generic"
	KindDiscord  = "discord"
	KindTelegram = "telegram"
	KindSlack    = "slack"
)

// ValidKind melaporkan apakah jenis tujuan dikenal. WAJIB sama dengan
// constraint webhooks_kind_valid di migrasi 0032.
func ValidKind(kind string) bool {
	switch kind {
	case KindGeneric, KindDiscord, KindTelegram, KindSlack:
		return true
	}
	return false
}

// ConfigDiscord adalah konfigurasi non-rahasia tujuan Discord: penimpa
// nama pengirim opsional (kosong = identitas bawaan webhook Discord).
type ConfigDiscord struct {
	Username string `json:"username,omitempty"`
}

// ConfigTelegram adalah konfigurasi non-rahasia tujuan Telegram.
// Mode format TIDAK disimpan: format dikunci HTML (keputusan fitur —
// MarkdownV2 mewajibkan escape 18 aksara khusus dan satu aksara lolos
// menolak seluruh pesan), renderer selalu memakai HTML.
type ConfigTelegram struct {
	ChatID              string `json:"chat_id"`
	MessageThreadID     int    `json:"message_thread_id,omitempty"`
	DisableNotification bool   `json:"disable_notification,omitempty"`
}

var (
	// Token bot Telegram: id numerik + rahasia dari @BotFather.
	polaTokenBotTelegram = regexp.MustCompile(`^\d{5,}:[A-Za-z0-9_-]{30,}$`)
	// Chat ID Telegram: bilangan (grup/kanal privat negatif -100…) atau
	// @username kanal publik.
	polaChatIDTelegram = regexp.MustCompile(`^(-\d{1,20}|\d{1,20}|@[A-Za-z0-9_]{5,})$`)
)

// SusunURLTelegram menyusun URL Bot API dari token bot. Token hidup di
// path URL yang tersimpan — sama seperti URL bertoken yang ditempel
// pengguna hari ini — dan tersamarkan di audit/log/tampilan oleh
// SamarkanPathToken.
func SusunURLTelegram(token string) string {
	return "https://api.telegram.org/bot" + token + "/sendMessage"
}

// TokenBotTelegramSah melaporkan apakah teks berbentuk token bot
// Telegram (<id numerik>:<rahasia> dari @BotFather). Dipakai handler
// admin untuk 400 per field sebelum repo menjadi penjaga terakhir.
func TokenBotTelegramSah(token string) bool {
	return polaTokenBotTelegram.MatchString(strings.TrimSpace(token))
}

// uraiConfigKetat mengurai config jsonb ke struct khas tujuan dengan
// penolakan field tak dikenal: config adalah kontrak, bukan kantong bebas.
func uraiConfigKetat[T any](mentah json.RawMessage) (*T, error) {
	var cfg T
	if len(mentah) == 0 {
		return &cfg, nil
	}
	dec := json.NewDecoder(strings.NewReader(string(mentah)))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&cfg); err != nil {
		return nil, err
	}
	return &cfg, nil
}

// configKosong melaporkan apakah config mentah adalah objek kosong/absen.
func configKosong(mentah json.RawMessage) bool {
	s := strings.TrimSpace(string(mentah))
	return s == "" || s == "{}" || s == "null"
}

// ValidasiConfigTujuan memeriksa config untuk satu kind dan mengembalikan
// bentuk kanoniknya (JSON hasil marshal struct khas). Dipakai Create dan
// Update sebagai penjaga terakhir; handler memetakannya ke 400 per field.
func ValidasiConfigTujuan(kind string, mentah json.RawMessage) (json.RawMessage, error) {
	switch kind {
	case KindDiscord:
		cfg, err := uraiConfigKetat[ConfigDiscord](mentah)
		if err != nil {
			return nil, fmt.Errorf("config discord tidak sah: %w", err)
		}
		cfg.Username = strings.TrimSpace(cfg.Username)
		if utf8.RuneCountInString(cfg.Username) > 80 {
			return nil, fmt.Errorf("config discord: username pengirim melebihi batas 80 karakter Discord")
		}
		return json.Marshal(cfg)
	case KindTelegram:
		cfg, err := uraiConfigKetat[ConfigTelegram](mentah)
		if err != nil {
			return nil, fmt.Errorf("config telegram tidak sah: %w", err)
		}
		cfg.ChatID = strings.TrimSpace(cfg.ChatID)
		if cfg.ChatID == "" {
			return nil, fmt.Errorf("config telegram: chat_id wajib diisi")
		}
		if !polaChatIDTelegram.MatchString(cfg.ChatID) {
			return nil, fmt.Errorf("config telegram: chat_id harus ID numerik (grup/kanal boleh negatif) atau @username kanal publik")
		}
		if cfg.MessageThreadID < 0 {
			return nil, fmt.Errorf("config telegram: message_thread_id tidak boleh negatif")
		}
		return json.Marshal(cfg)
	case KindGeneric, KindSlack:
		// Generic tidak memakai config; Slack v1 tidak punya field tambahan
		// (kanal terikat di URL incoming webhook).
		if !configKosong(mentah) {
			return nil, fmt.Errorf("config untuk tujuan %s harus kosong", kind)
		}
		return json.RawMessage("{}"), nil
	}
	return nil, fmt.Errorf("jenis tujuan %q tidak dikenal", kind)
}

// ValidasiURLTujuan memeriksa URL untuk kind yang URL-nya diketik
// pengguna (discord/slack). Telegram tidak lewat sini (URL disusun dari
// token) dan generic memakai aturan ValidateBaseURL yang sudah ada.
func ValidasiURLTujuan(kind, rawURL string) error {
	u, err := url.Parse(rawURL)
	if err != nil || u.Scheme != "https" {
		return fmt.Errorf("url tujuan %s harus URL https yang sah", kind)
	}
	// Host dinormalkan seperti new URL() di frontend: huruf kecil
	// tanpa port baku. Segmen path harus TEPAT empat — sub-endpoint
	// ekstra Discord (/slack, /github) menerima format payload lain
	// yang tidak pernah dikirim perender.
	if p := u.Port(); p != "" && p != "443" {
		return fmt.Errorf("url tujuan %s tidak boleh memakai port selain 443", kind)
	}
	segs := strings.Split(strings.Trim(u.Path, "/"), "/")
	switch kind {
	case KindDiscord:
		if h := strings.ToLower(u.Hostname()); h != "discord.com" && h != "discordapp.com" {
			return fmt.Errorf("url discord harus dari host discord.com (atau discordapp.com lama)")
		}
		if len(segs) != 4 || segs[0] != "api" || segs[1] != "webhooks" || segs[2] == "" || segs[3] == "" {
			return fmt.Errorf("url discord harus berbentuk https://discord.com/api/webhooks/{id}/{token}")
		}
	case KindSlack:
		if strings.ToLower(u.Hostname()) != "hooks.slack.com" {
			return fmt.Errorf("url slack harus dari host hooks.slack.com")
		}
		if len(segs) != 4 || segs[0] != "services" || segs[1] == "" || segs[2] == "" || segs[3] == "" {
			return fmt.Errorf("url slack harus berbentuk https://hooks.slack.com/services/{...}/{...}/{...}")
		}
	}
	return nil
}

// bangkitkanSecretPreset membuat secret HMAC acak 32 byte (heksadesimal)
// untuk tujuan preset: platform chat tidak memakai secret Route-X, tetapi
// invariant V-WH-04 (secret tidak pernah kosong) dipertahankan dan header
// tanda tangan tetap konsisten — jadi server yang membangkitkannya,
// bukan pengguna yang dibebani field tak bermakna bagi mereka.
func bangkitkanSecretPreset() (string, error) {
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", fmt.Errorf("membangkitkan secret preset: %w", err)
	}
	return hex.EncodeToString(b[:]), nil
}

// Repo menyediakan operasi basis data untuk webhook dan antrean pengirimannya.

type Repo struct {
	q repo.Querier
}

// NewRepo membuat instance baru Repo webhook.
func NewRepo(q repo.Querier) *Repo {
	return &Repo{q: q}
}

// dalamTransaksi menjalankan fn di dalam satu transaksi bila memungkinkan.
//
// Repo hanya memegang repo.Querier, yang di produksi berupa *pgxpool.Pool (lihat
// pemakaian NewRepo(db.Pool)). Bila q memang pool, transaksi lewat repo.InTx
// supaya kedua UPDATE commit/rollback atomik. Bila q sudah berupa transaksi
// (mis. pemanggil memegang pgx.Tx), transaksi bersarang tidak didukung pgx
// sehingga fn dijalankan langsung di atas q yang sama.
func (r *Repo) dalamTransaksi(ctx context.Context, fn func(repo.Querier) error) error {
	if pool, ok := r.q.(*pgxpool.Pool); ok && pool != nil {
		return repo.InTx(ctx, pool, fn)
	}
	return fn(r.q)
}

// CreateWebhookParams memuat parameter pembuatan webhook baru.
type CreateWebhookParams struct {
	ID         string // Opsional, bila kosong dihasilkan PostgreSQL
	Name       string
	Kind       string          // Kosong = generic (perilaku sebelum migrasi 0032)
	Config     json.RawMessage // Konfigurasi non-rahasia khas tujuan; divalidasi per kind
	BotToken   string          // Khusus telegram: token bot; URL disusun backend dari token ini
	URL        string
	Events     []string
	RawSecret  string // Plaintext rahasia yang akan dienkripsi
	Cipher     *security.Cipher
	Enabled    bool
	MaxRetries int
	TimeoutMS  int
	CreatedBy  string
	SSRFPolicy security.SSRFPolicy
}

// Batas ukuran field teks webhook (B-1339, pola B-1321): tanpa batas ini
// URL/secret raksasa tersimpan utuh lalu dimuat List pada setiap pembacaan
// dan dicoba-dial dispatcher pada setiap delivery. Ambangnya mengikuti
// keluarga yang sudah ada di codebase: 1024 byte untuk field teks pendek
// (nama — sejajar potongan field teks audit B-1321) dan 64 KiB untuk nilai
// besar (URL dan secret — sejajar batas nilai settings B-1323).
const (
	maksNamaWebhookBytes   = 1024
	maksURLWebhookBytes    = 64 * 1024
	maksSecretWebhookBytes = 64 * 1024
)

// dedupeEvents membuang elemen duplikat sambil mempertahankan urutan
// kemunculan pertama (B-1337, pola B-1301 pada scopes kunci API: elemen
// yang divalidasi dikenal satu per satu tetap wajib disimpan unik).
func dedupeEvents(events []string) []string {
	seen := make(map[string]bool, len(events))
	out := make([]string, 0, len(events))
	for _, ev := range events {
		if seen[ev] {
			continue
		}
		seen[ev] = true
		out = append(out, ev)
	}
	return out
}

// Create menyimpan webhook baru ke database dengan secret terenkripsi AES-256-GCM.
func (r *Repo) Create(ctx context.Context, p CreateWebhookParams) (*Webhook, error) {
	const op = "membuat webhook"
	if p.Cipher == nil {
		return nil, fmt.Errorf("%s: cipher enkripsi wajib ada", op)
	}
	if strings.TrimSpace(p.Name) == "" {
		return nil, fmt.Errorf("%s: nama webhook tidak boleh kosong", op)
	}
	// B-1338: nama yang diperiksa terpangkas juga disimpan terpangkas —
	// memeriksa TrimSpace tetapi menyimpan mentah membuat keunikan nama
	// berlaku atas teks yang berbeda dari yang divalidasi (asimetri B-1322).
	p.Name = strings.TrimSpace(p.Name)
	if len(p.Name) > maksNamaWebhookBytes {
		return nil, fmt.Errorf("%s: %w: nama webhook melebihi batas %d byte", op, ErrFieldTooLong, maksNamaWebhookBytes)
	}
	// Tujuan preset (migrasi 0032): kind menentukan bagaimana URL diperoleh
	// dan config divalidasi. Telegram tidak menerima URL dari pemanggil —
	// URL-nya disusun dari token bot supaya chat_id dan token tidak pernah
	// tercecer sebagai URL tempelan tangan yang setengah benar.
	if p.Kind == "" {
		p.Kind = KindGeneric
	}
	if !ValidKind(p.Kind) {
		return nil, fmt.Errorf("%s: jenis tujuan %q tidak dikenal", op, p.Kind)
	}
	configKanonik, err := ValidasiConfigTujuan(p.Kind, p.Config)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", op, err)
	}
	p.Config = configKanonik
	if p.Kind == KindTelegram {
		token := strings.TrimSpace(p.BotToken)
		if !polaTokenBotTelegram.MatchString(token) {
			return nil, fmt.Errorf("%s: token bot telegram tidak sah (bentuknya <id numerik>:<rahasia> dari @BotFather)", op)
		}
		p.URL = SusunURLTelegram(token)
	} else {
		if p.BotToken != "" {
			return nil, fmt.Errorf("%s: token bot hanya berlaku untuk tujuan telegram", op)
		}
		if p.Kind == KindDiscord || p.Kind == KindSlack {
			if err := ValidasiURLTujuan(p.Kind, p.URL); err != nil {
				return nil, fmt.Errorf("%s: %w", op, err)
			}
		}
	}
	if strings.TrimSpace(p.URL) == "" {
		return nil, fmt.Errorf("%s: URL webhook tidak boleh kosong", op)
	}
	if len(p.URL) > maksURLWebhookBytes {
		return nil, fmt.Errorf("%s: %w: URL webhook melebihi batas %d byte", op, ErrFieldTooLong, maksURLWebhookBytes)
	}
	if err := security.ValidateBaseURL(p.URL, p.SSRFPolicy); err != nil {
		return nil, fmt.Errorf("%s: URL webhook ditolak kebijakan keamanan: %w", op, err)
	}
	if len(p.Events) == 0 {
		return nil, fmt.Errorf("%s: minimal satu event harus dilanggani", op)
	}
	for _, ev := range p.Events {
		if !ValidEvent(ev) {
			return nil, fmt.Errorf("%s: event %q tidak dikenal", op, ev)
		}
	}
	p.Events = dedupeEvents(p.Events)
	if strings.TrimSpace(p.RawSecret) == "" {
		// Secret adalah satu-satunya cara penerima memastikan payload benar
		// dari gateway ini (lihat komentar migrasi 0008); secret kosong berarti
		// tanda tangan HMAC berkunci kosong yang bisa dipalsukan siapa pun
		// (audit3 V-WH-04). Untuk tujuan preset platform chat tidak memakai
		// secret ini, jadi server membangkitkannya — invariantnya utuh,
		// penggunanya tidak dibebani field yang tak bermakna bagi mereka.
		if p.Kind == KindGeneric {
			return nil, fmt.Errorf("%s: secret webhook tidak boleh kosong", op)
		}
		terbangkit, err := bangkitkanSecretPreset()
		if err != nil {
			return nil, fmt.Errorf("%s: %w", op, err)
		}
		p.RawSecret = terbangkit
	}
	if len(p.RawSecret) > maksSecretWebhookBytes {
		return nil, fmt.Errorf("%s: %w: secret webhook melebihi batas %d byte", op, ErrFieldTooLong, maksSecretWebhookBytes)
	}
	if p.TimeoutMS <= 0 {
		p.TimeoutMS = 10000
	}
	if p.TimeoutMS < 1000 || p.TimeoutMS > 120000 {
		return nil, fmt.Errorf("%s: timeout_ms harus antara 1000 dan 120000", op)
	}
	if p.MaxRetries < 0 || p.MaxRetries > 20 {
		return nil, fmt.Errorf("%s: max_retries harus antara 0 dan 20", op)
	}

	// Buat ID baru jika belum disediakan agar AAD bisa langsung diikat ke ID ini.
	id := p.ID
	if id == "" {
		generated, err := newID()
		if err != nil {
			return nil, fmt.Errorf("%s: %w", op, err)
		}
		id = generated
	}

	// AAD wajib terikat ke ID webhook sesuai aturan keamanan fase 10.
	aad := security.WebhookAAD(id)
	ciphertext, err := p.Cipher.Encrypt([]byte(p.RawSecret), aad)
	if err != nil {
		return nil, fmt.Errorf("%s: mengenkripsi secret: %w", op, err)
	}
	hint := MaskSecret(p.RawSecret)

	var createdBy any
	if p.CreatedBy != "" {
		createdBy = p.CreatedBy
	}

	row := r.q.QueryRow(ctx, `
		insert into webhooks (
			id, name, url, kind, config, events, secret_ciphertext,
			encryption_key_id, masked_hint, enabled, max_retries, timeout_ms, created_by
		) values (
			$1::uuid, $2, $3, $4, $5, $6, $7,
			$8, $9, $10, $11, $12, $13::uuid
		)
		returning `+webhookColumns,
		id, p.Name, p.URL, p.Kind, []byte(p.Config), p.Events, ciphertext,
		p.Cipher.KeyID(), hint, p.Enabled, p.MaxRetries, p.TimeoutMS, createdBy,
	)

	w, err := scanWebhook(row)
	if err != nil {
		return nil, repo.Err(op, err)
	}
	return w, nil
}

// Get mengambil webhook berdasarkan ID.
func (r *Repo) Get(ctx context.Context, id string) (*Webhook, error) {
	const op = "mengambil webhook"
	row := r.q.QueryRow(ctx, `select `+webhookColumns+` from webhooks where id = $1::uuid`, id)
	w, err := scanWebhook(row)
	if err != nil {
		return nil, repo.Err(op, err)
	}
	return w, nil
}

// List mengambil seluruh webhook terdaftar.
func (r *Repo) List(ctx context.Context) ([]*Webhook, error) {
	const op = "mendaftar seluruh webhook"
	rows, err := r.q.Query(ctx, `select `+webhookColumns+` from webhooks order by created_at desc`)
	if err != nil {
		return nil, repo.Err(op, err)
	}
	defer rows.Close()

	var out []*Webhook
	for rows.Next() {
		w, err := scanWebhook(rows)
		if err != nil {
			return nil, repo.Err(op, err)
		}
		out = append(out, w)
	}
	if err := rows.Err(); err != nil {
		return nil, repo.Err(op, err)
	}
	return out, nil
}

// Enqueue mencari semua webhook aktif yang berlangganan event ini dan memasukkannya ke antrean.
//
// Nilai sensitif di payload harus sudah disaring sebelum memanggil fungsi ini.
func (r *Repo) Enqueue(ctx context.Context, event string, payload any) (int, error) {
	const op = "memasukkan event ke antrean webhook"

	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return 0, fmt.Errorf("%s: marshal payload: %w", op, err)
	}

	// Temukan webhook aktif yang berlangganan event ini atau langganan wildcard '*'.
	// Indeks GIN webhooks_events_idx melayani pencarian array ini.
	rows, err := r.q.Query(ctx, `
		select id
		from webhooks
		where enabled and (events @> array[$1]::text[] or events @> array['*']::text[])`,
		event,
	)
	if err != nil {
		return 0, repo.Err(op, err)
	}
	defer rows.Close()

	var webhookIDs []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return 0, repo.Err(op, err)
		}
		webhookIDs = append(webhookIDs, id)
	}
	if err := rows.Err(); err != nil {
		return 0, repo.Err(op, err)
	}

	if len(webhookIDs) == 0 {
		return 0, nil
	}

	// Masukkan setiap target pengiriman ke antrean webhook_deliveries.
	inserted := 0
	for _, wid := range webhookIDs {
		_, err := r.q.Exec(ctx, `
			insert into webhook_deliveries (webhook_id, event, payload, status, next_attempt_at)
			values ($1::uuid, $2, $3, 'pending', now())`,
			wid, event, payloadBytes,
		)
		if err != nil {
			return inserted, repo.Err(op, err)
		}
		inserted++
	}

	return inserted, nil
}

// ClaimDue mengambil baris antrean yang siap diproses dengan query FOR UPDATE SKIP LOCKED.
//
// Status baris langsung diubah menjadi 'delivering' dan sewa (locked_at, locked_by) dicatat.
// Ini menjamin beberapa worker tidak mengambil baris yang sama tanpa saling memblokir.
func (r *Repo) ClaimDue(ctx context.Context, workerID string, limit int) ([]*Delivery, error) {
	const op = "mengambil antrean webhook siap kirim"
	if limit <= 0 {
		limit = 50
	}

	// Query pengambilan sesuai spesifikasi migrasi 0008:
	// CTE for update skip locked diurutkan berdasarkan next_attempt_at.
	// locked_by diisi identitas unik PER KLAIM ("<workerID>:<uuid>"),
	// bukan hanya identitas proses (WH02/B-1925): proses yang sama yang
	// mengklaim ulang baris sesudah pemulihan sewa mendapat token baru,
	// sehingga hasil terlambat klaim lamanya bisa dibedakan dan ditolak.
	rows, err := r.q.Query(ctx, `
		with claimed as (
			select id
			from webhook_deliveries
			where status in ('pending', 'failed') and next_attempt_at <= now()
			order by next_attempt_at
			limit $1
			for update skip locked
		)
		update webhook_deliveries d
		set status = 'delivering',
		    locked_at = now(),
		    locked_by = $2 || ':' || gen_random_uuid()::text
		from claimed
		where d.id = claimed.id
		returning `+deliveryPrefixedColumns,
		limit, workerID,
	)

	if err != nil {
		return nil, repo.Err(op, err)
	}
	defer rows.Close()

	var out []*Delivery
	for rows.Next() {
		d, err := scanDelivery(rows)
		if err != nil {
			return nil, repo.Err(op, err)
		}
		out = append(out, d)
	}
	if err := rows.Err(); err != nil {
		return nil, repo.Err(op, err)
	}
	return out, nil
}

// RecoverStuck memulihkan pengiriman yang tertinggal di status 'delivering' akibat worker mati.
//
// Mengembalikan jumlah baris yang berhasil dipulihkan ke status 'pending'.
func (r *Repo) RecoverStuck(ctx context.Context, stuckDuration time.Duration) (int64, error) {
	const op = "memulihkan pengiriman webhook tersangkut"
	if stuckDuration <= 0 {
		stuckDuration = 5 * time.Minute
	}

	// Sesuai query migrasi 0008, locked_at dan locked_by wajib di-null-kan saat status keluar dari delivering
	// untuk mematuhi check constraint webhook_deliveries_lease_consistent.
	tag, err := r.q.Exec(ctx, `
		update webhook_deliveries
		set status = 'pending', locked_at = null, locked_by = null
		where status = 'delivering' and locked_at < now() - ($1 * interval '1 millisecond')`,
		stuckDuration.Milliseconds(),
	)
	if err != nil {
		return 0, repo.Err(op, err)
	}
	return tag.RowsAffected(), nil
}

// RecordSuccess menandai pengiriman berhasil (HTTP 2xx) dan mereset kegagalan berurutan webhook.
//
// Kedua UPDATE dibungkus satu transaksi (lihat dalamTransaksi): delivery dan
// induk webhook harus berubah bersama, kalau tidak delivery bisa 'delivered'
// sementara penghitung induk tidak pernah direset. Di dalam transaksi induk
// ditulis dulu supaya bila commit gagal, baris yang paling terlihat operator
// tidak tertinggal dalam keadaan setengah jadi.
//
// attemptCount adalah jumlah percobaan yang SUDAH dilakukan termasuk yang
// berhasil ini (P46): attempt_count di riwayat berarti "percobaan ke-berapa
// yang menentukan hasil akhir" di semua jalan keluar — RecordFailure dan
// RecordAbandoned sudah menyimpan semantik itu; jalan sukses dulu tidak
// menghitung percobaan penentunya sendiri, sehingga pengiriman yang berhasil
// pada percobaan pertama tercatat 0 dan yang berhasil sesudah retry kurang
// satu dari kenyataan.
// claim adalah identitas unik klaim pemegang baris (Delivery.ClaimToken);
// finalisasi hanya berlaku bila baris masih 'delivering' milik klaim itu,
// dan nol baris terdampak membatalkan seluruh transaksi termasuk induk
// (WH02/B-1925).
func (r *Repo) RecordSuccess(ctx context.Context, deliveryID int64, webhookID string, claim string, statusCode int, attemptCount int) error {
	const op = "mencatat keberhasilan pengiriman webhook"

	return r.dalamTransaksi(ctx, func(q repo.Querier) error {
		// 1. Perbarui tabel induk webhook dulu: reset consecutive_failures ke nol.
		if _, err := q.Exec(ctx, `
			update webhooks
			set last_delivery_at = now(),
			    last_delivery_status = 'delivered',
			    consecutive_failures = 0,
			    updated_at = now()
			where id = $1::uuid`,
			webhookID,
		); err != nil {
			return repo.Err(op, err)
		}

		// 2. Perbarui riwayat delivery. Sesuai constraint webhook_deliveries_delivered_consistent,
		// delivered_at wajib diisi bila status='delivered'. locked_at wajib null bila status != 'delivering'.
		// Predikat status+locked_by memastikan hanya klaim pemegang baris
		// yang bisa menutupnya; klaim basi mengenai nol baris dan seluruh
		// transaksi (termasuk reset penghitung induk di atas) dibatalkan.
		tag, err := q.Exec(ctx, `
			update webhook_deliveries
			set status = 'delivered',
			    locked_at = null,
			    locked_by = null,
			    delivered_at = now(),
			    response_status_code = $2,
			    attempt_count = $3,
			    read_failure_count = 0,
			    error_message = null
			where id = $1 and status = 'delivering' and locked_by = $4`,
			deliveryID, statusCode, attemptCount, claim,
		)
		if err != nil {
			return repo.Err(op, err)
		}
		if tag.RowsAffected() != 1 {
			return ErrStaleClaim
		}

		return nil
	})
}

// RecordFailure menandai pengiriman gagal, menjadwalkan percobaan berikutnya atau membiarkannya abandoned.
//
// Aturan 6: consecutive_failures dinaikkan, tetapi worker TIDAK BOLEH menonaktifkan endpoint otomatis.
func (r *Repo) RecordFailure(
	ctx context.Context,
	deliveryID int64,
	webhookID string,
	claim string,
	attemptCount int,
	maxRetries int,
	nextAttempt time.Time,
	statusCode *int,
	sanitizedErrMsg string,
) error {
	const op = "mencatat kegagalan pengiriman webhook"

	status := StatusFailed
	// Sesuai definisi skema, max_retries adalah percobaan ulang SETELAH percobaan pertama,
	// sehingga total percobaan adalah 1 + max_retries. Status beralih ke abandoned jika
	// attemptCount sudah melampaui maxRetries.
	if attemptCount > maxRetries {
		status = StatusAbandoned
	}

	// B-1335: kedua UPDATE dibungkus satu transaksi, simetris dengan
	// RecordSuccess — tanpa transaksi, kegagalan langkah kedua meninggalkan
	// delivery sudah 'failed' sementara penghitung induk tidak berubah, dan
	// daftar webhook menyangkal kegagalan yang tercatat di riwayatnya
	// sendiri. Urutan induk-dulu meniru RecordSuccess.
	return r.dalamTransaksi(ctx, func(q repo.Querier) error {
		// 1. Perbarui tabel webhooks: consecutive_failures dinaikkan.
		if _, err := q.Exec(ctx, `
			update webhooks
			set last_delivery_at = now(),
			    last_delivery_status = $2,
			    consecutive_failures = consecutive_failures + 1,
			    updated_at = now()
			where id = $1::uuid`,
			webhookID, status,
		); err != nil {
			return repo.Err(op, err)
		}

		// 2. Perbarui tabel deliveries: sewa dilepas (locked_at = null).
		// Predikat status+locked_by sama seperti RecordSuccess (WH02):
		// klaim basi mengenai nol baris, transaksi termasuk kenaikan
		// penghitung induk dibatalkan.
		tag, err := q.Exec(ctx, `
			update webhook_deliveries
			set status = $2,
			    locked_at = null,
			    locked_by = null,
			    attempt_count = $3,
			    read_failure_count = 0,
			    next_attempt_at = $4,
			    response_status_code = $5,
			    error_message = nullif($6, '')
			where id = $1 and status = 'delivering' and locked_by = $7`,
			deliveryID, status, attemptCount, nextAttempt, statusCode, sanitizedErrMsg, claim,
		)
		if err != nil {
			return repo.Err(op, err)
		}
		if tag.RowsAffected() != 1 {
			return ErrStaleClaim
		}

		return nil
	})
}

// RecordAbandoned menandai pengiriman ditinggalkan permanen TANPA jadwal ulang.
//
// Dipakai jalur terminal dispatcher (webhook dinonaktifkan, secret tak
// terdekripsi, URL ditolak SSRF, induk hilang): keadaan yang tidak akan pulih
// dengan mencoba lagi. Versi lama jalur ini memanggil RecordFailure dengan
// attemptCount == maxRetries dan next_attempt_at = now(), padahal aturan
// abandoned di RecordFailure memakai pembanding ketat — delivery berputar
// ±1×/detik selamanya dan tidak pernah teretensi (audit3 V-WH-01).
func (r *Repo) RecordAbandoned(
	ctx context.Context,
	deliveryID int64,
	webhookID string,
	claim string,
	attemptCount int,
	sanitizedErrMsg string,
) error {
	const op = "meninggalkan pengiriman webhook permanen"

	// B-1335: satu transaksi seperti RecordFailure/RecordSuccess, induk
	// ditulis dulu. Induk mungkin sudah tidak ada (kasus webhook terhapus);
	// UPDATE yang mengenai nol baris bukan kesalahan di sini.
	return r.dalamTransaksi(ctx, func(q repo.Querier) error {
		if _, err := q.Exec(ctx, `
			update webhooks
			set last_delivery_at = now(),
			    last_delivery_status = $2,
			    consecutive_failures = consecutive_failures + 1,
			    updated_at = now()
			where id = $1::uuid`,
			webhookID, StatusAbandoned,
		); err != nil {
			return repo.Err(op, err)
		}

		// Predikat status+locked_by sama seperti RecordSuccess (WH02):
		// klaim basi mengenai nol baris, transaksi termasuk kenaikan
		// penghitung induk dibatalkan.
		tag, err := q.Exec(ctx, `
			update webhook_deliveries
			set status = $2,
			    locked_at = null,
			    locked_by = null,
			    attempt_count = $3,
			    error_message = nullif($4, '')
			where id = $1 and status = 'delivering' and locked_by = $5`,
			deliveryID, StatusAbandoned, attemptCount, sanitizedErrMsg, claim,
		)
		if err != nil {
			return repo.Err(op, err)
		}
		if tag.RowsAffected() != 1 {
			return ErrStaleClaim
		}

		return nil
	})
}

// ReleaseAfterReadFailure melepaskan klaim sesudah dispatcher gagal
// membaca induk webhook dengan galat operasional (bukan ErrNotFound) dan
// menjadwalkan ulang pengiriman (WH01/B-1924).
//
// attempt_count TIDAK diubah — gagal membaca bukan upaya HTTP — sedangkan
// read_failure_count naik satu sebagai hitungan terpisah. Bila hitungan
// baru mencapai maxReadFailures, baris ditinggalkan permanen supaya
// kegagalan baca yang ternyata permanen tidak mengulang tanpa batas;
// selain itu baris kembali 'pending' pada nextAttempt. Penghitung induk
// tidak disentuh: belum ada pengiriman yang terjadi. Pelepasan bersyarat
// pada identitas klaim (WH02); klaim basi mengembalikan ErrStaleClaim dan
// tidak mengubah baris. Mengembalikan hitungan gagal baca yang baru.
func (r *Repo) ReleaseAfterReadFailure(
	ctx context.Context,
	deliveryID int64,
	claim string,
	maxReadFailures int,
	nextAttempt time.Time,
	sanitizedErrMsg string,
) (int, error) {
	const op = "menjadwalkan ulang pengiriman webhook sesudah gagal membaca induk"
	if maxReadFailures <= 0 {
		maxReadFailures = 1
	}
	var count int
	err := r.q.QueryRow(ctx, `
		update webhook_deliveries
		set status = case when read_failure_count + 1 >= $3 then 'abandoned' else 'pending' end,
		    locked_at = null,
		    locked_by = null,
		    read_failure_count = read_failure_count + 1,
		    next_attempt_at = $4,
		    error_message = nullif($5, '')
		where id = $1 and status = 'delivering' and locked_by = $2
		returning read_failure_count`,
		deliveryID, claim, maxReadFailures, nextAttempt, sanitizedErrMsg,
	).Scan(&count)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, ErrStaleClaim
		}
		return 0, repo.Err(op, err)
	}
	return count, nil
}

// RenewLeases memperbarui stempel sewa (locked_at) baris 'delivering' milik
// klaim-klaim yang diberikan.
//
// ClaimDue mencap sewa seluruh batch di awal, sedangkan dispatch berjalan
// sesudahnya — tanpa pembaruan ini, item ekor batch yang masih antre di
// memori bisa melewati ambang stuck dan dipulihkan (lalu dikirim ganda) oleh
// instance lain (audit3 V-WH-12). Worker memanggil ini berkala selama batch
// berjalan. Predikatnya pasangan (id, identitas klaim) per baris
// (WH02/B-1925), bukan identitas proses: perpanjangan dari klaim lama yang
// sewanya sudah dipulihkan tidak memperbarui sewa klaim baru, termasuk bila
// proses yang sama yang mengklaim ulang.
func (r *Repo) RenewLeases(ctx context.Context, deliveries []*Delivery) error {
	const op = "memperbarui sewa pengiriman webhook"
	ids := make([]int64, 0, len(deliveries))
	claims := make([]string, 0, len(deliveries))
	for _, d := range deliveries {
		if token := d.ClaimToken(); token != "" {
			ids = append(ids, d.ID)
			claims = append(claims, token)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	_, err := r.q.Exec(ctx, `
		update webhook_deliveries
		set locked_at = now()
		where status = 'delivering'
		  and (id, locked_by) in (select * from unnest($1::bigint[], $2::text[]))`,
		ids, claims,
	)
	if err != nil {
		return repo.Err(op, err)
	}
	return nil
}

// DeleteRetention membersihkan riwayat pengiriman delivered dan abandoned secara ber-batch.
//
// Memanfaatkan indeks partial webhook_deliveries_created_idx untuk efisiensi.
func (r *Repo) DeleteRetention(ctx context.Context, cutoff time.Time, batchSize int) (int64, error) {
	const op = "membersihkan retensi webhook deliveries"
	if batchSize <= 0 {
		batchSize = 500
	}

	tag, err := r.q.Exec(ctx, `
		with to_delete as (
			select id
			from webhook_deliveries
			where status in ('delivered', 'abandoned') and created_at < $1
			limit $2
		)
		delete from webhook_deliveries
		where id in (select id from to_delete)`,
		cutoff, batchSize,
	)
	if err != nil {
		return 0, repo.Err(op, err)
	}
	return tag.RowsAffected(), nil
}

// GetDelivery mengambil satu rekaman delivery untuk keperluan verifikasi/test.
func (r *Repo) GetDelivery(ctx context.Context, id int64) (*Delivery, error) {
	const op = "mengambil delivery webhook"
	row := r.q.QueryRow(ctx, `select `+deliveryColumns+` from webhook_deliveries where id = $1`, id)
	d, err := scanDelivery(row)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, repo.ErrNotFound
		}
		return nil, repo.Err(op, err)
	}
	return d, nil
}

// UpdateWebhookParams berisi opsi pembaruan webhook.
type UpdateWebhookParams struct {
	Name       *string
	URL        *string
	Events     []string
	Enabled    *bool
	MaxRetries *int
	TimeoutMS  *int
	// Config, bila disebut, mengganti konfigurasi non-rahasia tujuan
	// (migrasi 0032) sesudah divalidasi terhadap kind webhook yang
	// tersimpan. Kind sendiri TIDAK bisa diubah lewat Update: mengganti
	// jenis tujuan berarti mengganti makna URL-nya, jadi jalurnya adalah
	// hapus + buat ulang.
	Config *json.RawMessage
	// BotToken, bila non-kosong, mengganti token bot tujuan telegram dan
	// URL webhook disusun ulang darinya (simetris Create).
	BotToken string
	// RawSecret, bila non-kosong, merotasi secret webhook (B-199):
	// dienkripsi dengan AAD terikat ID webhook persis seperti saat
	// Create, dan masked_hint diperbarui mengikutinya. Kosong berarti
	// secret TIDAK diubah — secret tidak pernah bisa dikosongkan.
	RawSecret  string
	Cipher     *security.Cipher
	SSRFPolicy security.SSRFPolicy
}

// Update memperbarui konfigurasi webhook.
func (r *Repo) Update(ctx context.Context, id string, p UpdateWebhookParams) (*Webhook, error) {
	const op = "memperbarui webhook"
	var (
		setClauses []string
		args       []any
	)
	args = append(args, id)

	if p.Name != nil {
		// B-1338: simpan terpangkas seperti Create; nama kosong sesudah
		// dipangkas ditolak dengan aturan yang sama.
		name := strings.TrimSpace(*p.Name)
		if name == "" {
			return nil, fmt.Errorf("%s: nama webhook tidak boleh kosong", op)
		}
		if len(name) > maksNamaWebhookBytes {
			return nil, fmt.Errorf("%s: %w: nama webhook melebihi batas %d byte", op, ErrFieldTooLong, maksNamaWebhookBytes)
		}
		args = append(args, name)
		setClauses = append(setClauses, fmt.Sprintf("name = $%d", len(args)))
	}
	// Baris tersimpan dibaca sekali bila ada field yang validasinya
	// bergantung pada kind (URL untuk discord/slack, config, token bot) —
	// kind tidak bisa berubah, jadi kontrak tujuannya tetap yang lama.
	var ada *Webhook
	if p.URL != nil || p.Config != nil || p.BotToken != "" {
		var err error
		ada, err = r.Get(ctx, id)
		if err != nil {
			return nil, err
		}
	}
	if p.URL != nil {
		if len(*p.URL) > maksURLWebhookBytes {
			return nil, fmt.Errorf("%s: %w: URL webhook melebihi batas %d byte", op, ErrFieldTooLong, maksURLWebhookBytes)
		}
		if ada.Kind == KindTelegram {
			return nil, fmt.Errorf("%s: URL tujuan telegram disusun dari token bot; kirim token bot untuk mengubahnya", op)
		}
		if ada.Kind == KindDiscord || ada.Kind == KindSlack {
			if err := ValidasiURLTujuan(ada.Kind, *p.URL); err != nil {
				return nil, fmt.Errorf("%s: %w", op, err)
			}
		}
		if err := security.ValidateBaseURL(*p.URL, p.SSRFPolicy); err != nil {
			return nil, fmt.Errorf("%s: URL webhook ditolak kebijakan keamanan: %w", op, err)
		}
		args = append(args, *p.URL)
		setClauses = append(setClauses, fmt.Sprintf("url = $%d", len(args)))
	}
	if p.Config != nil || p.BotToken != "" {
		if p.BotToken != "" {
			if ada.Kind != KindTelegram {
				return nil, fmt.Errorf("%s: token bot hanya berlaku untuk tujuan telegram", op)
			}
			if p.URL != nil {
				return nil, fmt.Errorf("%s: URL tujuan telegram disusun dari token bot; jangan kirim keduanya", op)
			}
			token := strings.TrimSpace(p.BotToken)
			if !polaTokenBotTelegram.MatchString(token) {
				return nil, fmt.Errorf("%s: token bot telegram tidak sah (bentuknya <id numerik>:<rahasia> dari @BotFather)", op)
			}
			urlBaru := SusunURLTelegram(token)
			if err := security.ValidateBaseURL(urlBaru, p.SSRFPolicy); err != nil {
				return nil, fmt.Errorf("%s: URL webhook ditolak kebijakan keamanan: %w", op, err)
			}
			args = append(args, urlBaru)
			setClauses = append(setClauses, fmt.Sprintf("url = $%d", len(args)))
		}
		if p.Config != nil {
			kanonik, err := ValidasiConfigTujuan(ada.Kind, *p.Config)
			if err != nil {
				return nil, fmt.Errorf("%s: %w", op, err)
			}
			args = append(args, []byte(kanonik))
			setClauses = append(setClauses, fmt.Sprintf("config = $%d", len(args)))
		}
	}
	if p.Events != nil {
		if len(p.Events) == 0 {
			return nil, fmt.Errorf("%s: minimal satu event harus dilanggani", op)
		}
		for _, ev := range p.Events {
			if !ValidEvent(ev) {
				return nil, fmt.Errorf("%s: event %q tidak dikenal", op, ev)
			}
		}
		args = append(args, dedupeEvents(p.Events))
		setClauses = append(setClauses, fmt.Sprintf("events = $%d", len(args)))
	}
	if p.Enabled != nil {
		args = append(args, *p.Enabled)
		setClauses = append(setClauses, fmt.Sprintf("enabled = $%d", len(args)))
	}
	if p.MaxRetries != nil {
		if *p.MaxRetries < 0 || *p.MaxRetries > 20 {
			return nil, fmt.Errorf("%s: max_retries harus antara 0 dan 20", op)
		}
		args = append(args, *p.MaxRetries)
		setClauses = append(setClauses, fmt.Sprintf("max_retries = $%d", len(args)))
	}
	if p.TimeoutMS != nil {
		if *p.TimeoutMS < 1000 || *p.TimeoutMS > 120000 {
			return nil, fmt.Errorf("%s: timeout_ms harus antara 1000 dan 120000", op)
		}
		args = append(args, *p.TimeoutMS)
		setClauses = append(setClauses, fmt.Sprintf("timeout_ms = $%d", len(args)))
	}
	if p.RawSecret != "" {
		// B-1336: penjaga yang sama dengan Create (V-WH-04) — secret
		// spasi-saja adalah secret kosong secara kriptografis dan tidak
		// boleh lolos sebagai rotasi sah hanya karena != "".
		if strings.TrimSpace(p.RawSecret) == "" {
			return nil, fmt.Errorf("%s: secret webhook tidak boleh kosong", op)
		}
		if len(p.RawSecret) > maksSecretWebhookBytes {
			return nil, fmt.Errorf("%s: %w: secret webhook melebihi batas %d byte", op, ErrFieldTooLong, maksSecretWebhookBytes)
		}
		if p.Cipher == nil {
			return nil, fmt.Errorf("%s: cipher enkripsi wajib ada untuk merotasi secret", op)
		}
		ciphertext, err := p.Cipher.Encrypt([]byte(p.RawSecret), security.WebhookAAD(id))
		if err != nil {
			return nil, fmt.Errorf("%s: mengenkripsi secret: %w", op, err)
		}
		args = append(args, ciphertext)
		setClauses = append(setClauses, fmt.Sprintf("secret_ciphertext = $%d", len(args)))
		args = append(args, p.Cipher.KeyID())
		setClauses = append(setClauses, fmt.Sprintf("encryption_key_id = $%d", len(args)))
		args = append(args, MaskSecret(p.RawSecret))
		setClauses = append(setClauses, fmt.Sprintf("masked_hint = $%d", len(args)))
	}

	if len(setClauses) == 0 {
		// B-354(ii): kontrak no_changes yang seragam — bukan lagi
		// 200 idempoten (lihat ErrNoChanges di atas).
		return nil, fmt.Errorf("%s: %w", op, ErrNoChanges)
	}

	setClauses = append(setClauses, "updated_at = now()")
	query := fmt.Sprintf(`update webhooks set %s where id = $1::uuid returning %s`,
		strings.Join(setClauses, ", "), webhookColumns)

	row := r.q.QueryRow(ctx, query, args...)
	w, err := scanWebhook(row)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, repo.ErrNotFound
		}
		return nil, repo.Err(op, err)
	}
	return w, nil
}

// SetEnabled mengaktifkan atau menonaktifkan endpoint webhook.
func (r *Repo) SetEnabled(ctx context.Context, id string, enabled bool) (*Webhook, error) {
	return r.Update(ctx, id, UpdateWebhookParams{Enabled: &enabled})
}

// Delete menghapus konfigurasi webhook — TANPA menghapus riwayat
// delivery-nya (B-115): sejak migrasi 0021 webhook_deliveries.webhook_id
// tidak lagi ber-foreign key, jadi baris delivery bertahan sebagai
// riwayat berkunci pengenal snapshot webhook ini (kebijakan yang sama
// dengan requests.api_key_id). Baris yang masih antre ditandai abandoned
// oleh dispatcher saat diambil ("webhook induk tidak ditemukan"), dan
// sisanya dibersihkan retensi menurut umur seperti biasa.
func (r *Repo) Delete(ctx context.Context, id string) error {
	const op = "menghapus webhook"
	tag, err := r.q.Exec(ctx, `delete from webhooks where id = $1::uuid`, id)
	if err != nil {
		return repo.Err(op, err)
	}
	if tag.RowsAffected() == 0 {
		return repo.ErrNotFound
	}
	return nil
}

// ListDeliveries mengambil riwayat pengiriman per webhook dengan keyset pagination berurutan id desc.
func (r *Repo) ListDeliveries(ctx context.Context, webhookID string, page repo.Page) ([]*Delivery, string, error) {
	const op = "mendaftar delivery webhook"
	limit := page.Normalize()

	var (
		query strings.Builder
		args  []any
	)
	args = append(args, webhookID)
	query.WriteString(`select ` + deliveryColumns + ` from webhook_deliveries where webhook_id = $1::uuid `)

	if page.Cursor != "" {
		// B-1334: cursor diurai ketat sebagai satu bilangan utuh. Versi
		// lama mengabaikan kegagalan Sscanf (dan menerima parsial seperti
		// "2xyz" sebagai 2) sehingga cursor rusak diam-diam menghasilkan
		// halaman pertama — klien bisa berputar selamanya tanpa tahu
		// paginasinya patah.
		cursorID, err := strconv.ParseInt(page.Cursor, 10, 64)
		if err != nil || cursorID <= 0 {
			return nil, "", fmt.Errorf("%s: %w: %q", op, ErrInvalidCursor, page.Cursor)
		}
		args = append(args, cursorID)
		query.WriteString(fmt.Sprintf(`and id < $%d `, len(args)))
	}

	args = append(args, limit+1)
	query.WriteString(fmt.Sprintf(`order by id desc limit $%d`, len(args)))

	rows, err := r.q.Query(ctx, query.String(), args...)
	if err != nil {
		return nil, "", repo.Err(op, err)
	}
	defer rows.Close()

	var items []*Delivery
	for rows.Next() {
		d, err := scanDelivery(rows)
		if err != nil {
			return nil, "", repo.Err(op, err)
		}
		items = append(items, d)
	}
	if err := rows.Err(); err != nil {
		return nil, "", repo.Err(op, err)
	}

	var next string
	if len(items) > limit {
		items = items[:limit]
		next = fmt.Sprintf("%d", items[limit-1].ID)
	}

	return items, next, nil
}

// newID menghasilkan UUID v4 acak untuk pengenal entitas sebelum disimpan.
func newID() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", fmt.Errorf("membuat pengenal acak: %w", err)
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16]), nil
}
