package policy

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

// RateLimit adalah satu baris rate_limits: batas untuk satu cakupan.
//
// Seluruh batas bertipe pointer karena NULL punya arti sendiri di skema ini — "tidak
// dibatasi pada cakupan ini". Nol BUKAN berarti "tidak boleh satu pun permintaan":
// penegak (ratelimit.dariBaris) membaca nol sama seperti NULL, yaitu "tidak
// ditegakkan pada cakupan ini", dan batas "tolak semuanya" tidak bisa dinyatakan
// lewat tabel ini. Karena itu lapis tulis menolak nilai hadir <= 0 (B-1446) —
// baris sah hanya membawa NULL atau nilai positif, dan perbedaan NULL dari
// nilai positif itu harus dipertahankan sampai ke pemakainya.
type RateLimit struct {
	ID      string
	Scope   string
	ScopeID string

	RequestsPerSecond   *int
	RequestsPerMinute   *int
	TokensPerMinute     *int
	DailyRequestLimit   *int64
	MonthlyRequestLimit *int64
	DailyTokenLimit     *int64
	MonthlyTokenLimit   *int64

	Enabled   bool
	CreatedAt time.Time
	UpdatedAt time.Time
}

const rateLimitColumns = `id::text, scope, coalesce(scope_id, ''),
	requests_per_second, requests_per_minute, tokens_per_minute,
	daily_request_limit, monthly_request_limit, daily_token_limit, monthly_token_limit,
	enabled, created_at, updated_at`

// scanRateLimit membaca satu baris rate_limits sesuai rateLimitColumns.
func scanRateLimit(s interface{ Scan(...any) error }) (*RateLimit, error) {
	var l RateLimit
	err := s.Scan(&l.ID, &l.Scope, &l.ScopeID,
		&l.RequestsPerSecond, &l.RequestsPerMinute, &l.TokensPerMinute,
		&l.DailyRequestLimit, &l.MonthlyRequestLimit, &l.DailyTokenLimit, &l.MonthlyTokenLimit,
		&l.Enabled, &l.CreatedAt, &l.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return &l, nil
}

// ActiveRateLimits mengembalikan SELURUH batas laju yang aktif.
//
// Seluruhnya, bukan yang cocok dengan satu permintaan: pemanggil mencocokkannya di memori
// dari salinan ber-TTL. Lihat catatan paket untuk alasannya.
//
// Urutannya menempatkan cakupan global lebih dulu, lalu per cakupan menurut waktu
// pembuatan. Urutan yang tetap membuat penggabungan batas menghasilkan hasil yang sama
// setiap kali — dua baris pada cakupan yang sama untuk entitas yang sama memang tidak
// dilarang skema, dan tanpa urutan yang tetap batas mana yang menang akan berpindah-pindah
// antar instance.
func (r *Repo) ActiveRateLimits(ctx context.Context) ([]*RateLimit, error) {
	const op = "mengambil batas laju aktif"

	rows, err := r.q.Query(ctx, `
		select `+rateLimitColumns+`
		from rate_limits
		where enabled
		order by (scope <> 'global'), scope, created_at, id`)
	if err != nil {
		return nil, repo.Err(op, err)
	}
	defer rows.Close()

	var out []*RateLimit
	for rows.Next() {
		l, err := scanRateLimit(rows)
		if err != nil {
			return nil, repo.Err(op, err)
		}
		out = append(out, l)
	}
	if err := rows.Err(); err != nil {
		return nil, repo.Err(op, err)
	}
	return out, nil
}

// CreateRateLimitParams adalah masukan pembuatan batas laju.
type CreateRateLimitParams struct {
	Scope   string
	ScopeID string

	RequestsPerSecond   *int
	RequestsPerMinute   *int
	TokensPerMinute     *int
	DailyRequestLimit   *int64
	MonthlyRequestLimit *int64
	DailyTokenLimit     *int64
	MonthlyTokenLimit   *int64

	CreatedBy string
}

// CreateRateLimit menyimpan satu batas laju baru.
//
// Semantik slot (B-610, BATAS SAH — tanpa perubahan perilaku):
// satu baris per scope (indeks unik rate_limits_scope_key /
// rate_limits_global_key); baris NONAKTIF tetap menempati
// slotnya sampai dihapus — membuat ulang scope yang sama
// menjawab 409. Itu disengaja: menghapus baris nonaktif
// beserta nilainya secara diam-diam (cermin B-587 yang
// ditolak) bertentangan dengan maksud SetRateLimitEnabled
// (nonaktif = jeda dengan nilai lama utuh, untuk dilepas
// lalu dipasang lagi). Pemulihan: hapus baris lama dulu.
//
// Bentuk masukan lain tidak divalidasi di sini: constraint rate_limits_scope_valid,
// rate_limits_scope_id_presence, dan rate_limits_at_least_one sudah menegakkannya di
// database, dan menyalin aturan yang sama ke Go berarti dua tempat yang bisa berbeda
// pendapat. Yang dikembalikan adalah repo.ErrConstraint dengan nama constraint-nya, yang
// cukup bagi lapisan HTTP untuk menyusun pesan.
//
// Pengecualian B-1446: nilai batas yang HADIR wajib positif, dan itu
// divalidasi di sini sebagai lapis kedua (handler menolak negatif lebih
// dulu; CHECK rate_limits_limits_positive di migrasi 0029 lapis
// ketiga). Alasannya: penegak (internal/ratelimit.dariBaris) membaca
// nilai <= 0 sebagai "dimensi tidak ditegakkan", sementara
// rate_limits_at_least_one hanya memeriksa kenon-nulan — jadi baris
// yang satu-satunya batasnya -5 atau 0 akan tersimpan "aktif",
// menempati slot unik cakupannya, tetapi tidak menegakkan apa pun.
// Tanpa-batas dinyatakan dengan NULL (Clear), bukan dengan 0.
// cekBatasInt/cekBatasInt64 menegakkan B-1446 di lapisan repo: nilai
// batas yang hadir (non-NULL) wajib > 0. NULL (tanpa batas pada
// dimensi itu) tetap sah dan tidak diperiksa.
func cekBatasInt(op, nama string, v *int) error {
	if v != nil && *v <= 0 {
		return fmt.Errorf("%s: %w: batas %s harus bilangan positif", op, repo.ErrInvalidParameter, nama)
	}
	return nil
}

// nilaiOpt mengembalikan nilai yang akan ditulis sebuah Opt, atau nil
// bila Opt itu berarti biarkan/Clear (keduanya bukan nilai hadir).
func nilaiOpt[T any](o Opt[T]) *T {
	if !o.Set {
		return nil
	}
	return o.Value
}

func cekBatasInt64(op, nama string, v *int64) error {
	if v != nil && *v <= 0 {
		return fmt.Errorf("%s: %w: batas %s harus bilangan positif", op, repo.ErrInvalidParameter, nama)
	}
	return nil
}

func (r *Repo) CreateRateLimit(ctx context.Context, p CreateRateLimitParams) (*RateLimit, error) {
	const op = "membuat batas laju"

	for _, cek := range []func() error{
		func() error { return cekBatasInt(op, "requests_per_second", p.RequestsPerSecond) },
		func() error { return cekBatasInt(op, "requests_per_minute", p.RequestsPerMinute) },
		func() error { return cekBatasInt(op, "tokens_per_minute", p.TokensPerMinute) },
		func() error { return cekBatasInt64(op, "daily_request_limit", p.DailyRequestLimit) },
		func() error { return cekBatasInt64(op, "monthly_request_limit", p.MonthlyRequestLimit) },
		func() error { return cekBatasInt64(op, "daily_token_limit", p.DailyTokenLimit) },
		func() error { return cekBatasInt64(op, "monthly_token_limit", p.MonthlyTokenLimit) },
	} {
		if err := cek(); err != nil {
			return nil, err
		}
	}

	var createdBy any
	if p.CreatedBy != "" {
		if !idOK(p.CreatedBy) {
			return nil, fmt.Errorf("%s: %w: created_by bukan UUID", op, repo.ErrInvalidReference)
		}
		createdBy = p.CreatedBy
	}

	scopeIDKanonik, err := kanonikkanScopeID(p.Scope, p.ScopeID)
	if err != nil {
		return nil, repo.Err(op, err)
	}

	row := r.q.QueryRow(ctx, `
		insert into rate_limits (scope, scope_id, requests_per_second, requests_per_minute,
			tokens_per_minute, daily_request_limit, monthly_request_limit,
			daily_token_limit, monthly_token_limit, created_by)
		values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		returning `+rateLimitColumns,
		p.Scope, nullIfEmpty(scopeIDKanonik),
		p.RequestsPerSecond, p.RequestsPerMinute, p.TokensPerMinute,
		p.DailyRequestLimit, p.MonthlyRequestLimit, p.DailyTokenLimit, p.MonthlyTokenLimit,
		createdBy)

	l, err := scanRateLimit(row)
	if err != nil {
		return nil, repo.Err(op, err)
	}
	return l, nil
}

// SetRateLimitEnabled menyalakan atau mematikan satu batas laju.
//
// Dimatikan, bukan dihapus, adalah tindakan yang lebih sering dibutuhkan operator: batas
// yang ternyata terlalu ketat perlu dilepas dulu lalu dipasang lagi setelah angkanya
// diperbaiki, dan menghapusnya menghilangkan nilai lamanya.
func (r *Repo) SetRateLimitEnabled(ctx context.Context, id string, enabled bool) (*RateLimit, error) {
	const op = "mengubah status batas laju"
	if !idOK(id) {
		return nil, fmt.Errorf("%s: %w", op, repo.ErrNotFound)
	}

	row := r.q.QueryRow(ctx, `
		update rate_limits set enabled = $2, updated_at = now()
		where id = $1
		returning `+rateLimitColumns, id, enabled)

	l, err := scanRateLimit(row)
	if err != nil {
		return nil, repo.Err(op, err)
	}
	return l, nil
}

// DeleteRateLimit menghapus satu batas laju.
func (r *Repo) DeleteRateLimit(ctx context.Context, id string) error {
	const op = "menghapus batas laju"
	if !idOK(id) {
		return fmt.Errorf("%s: %w", op, repo.ErrNotFound)
	}

	tag, err := r.q.Exec(ctx, `delete from rate_limits where id = $1`, id)
	if err != nil {
		return repo.Err(op, err)
	}
	if tag.RowsAffected() == 0 {
		return fmt.Errorf("%s: %w", op, repo.ErrNotFound)
	}
	return nil
}

// GetRateLimit mengambil satu baris rate_limits berdasarkan id.
func (r *Repo) GetRateLimit(ctx context.Context, id string) (*RateLimit, error) {
	const op = "mengambil batas laju"
	if !idOK(id) {
		return nil, fmt.Errorf("%s: %w", op, repo.ErrNotFound)
	}

	row := r.q.QueryRow(ctx, `select `+rateLimitColumns+` from rate_limits where id = $1`, id)
	l, err := scanRateLimit(row)
	if err != nil {
		return nil, repo.Err(op, err)
	}
	return l, nil
}

// Opt adalah nilai opsional tiga keadaan untuk field yang kolomnya
// boleh NULL (B-645, sejajar keys.Opt dan upstream.Opt): Opt kosong
// berarti biarkan, Set(v) berarti ubah menjadi v, dan Clear berarti
// kosongkan (NULL = tanpa batas pada dimensi itu). Pointer biasa
// tidak bisa membedakan "tidak disebut" dari "kosongkan" — sebelum
// B-645 repo ini tidak punya mekanisme Clear sama sekali, sehingga
// null eksplisit dari handler melebur menjadi "biarkan" dan niat
// mengosongkan limit hilang senyap.
type Opt[T any] struct {
	Set   bool
	Value *T
}

// Set menandai sebuah field untuk diubah ke nilai v.
func Set[T any](v T) Opt[T] { return Opt[T]{Set: true, Value: &v} }

// Clear menandai sebuah field untuk dikosongkan (NULL).
func Clear[T any]() Opt[T] { return Opt[T]{Set: true} }

// UpdateRateLimitParams berisi opsi pembaruan batas laju.
type UpdateRateLimitParams struct {
	RequestsPerSecond   Opt[int]
	RequestsPerMinute   Opt[int]
	TokensPerMinute     Opt[int]
	DailyRequestLimit   Opt[int64]
	MonthlyRequestLimit Opt[int64]
	DailyTokenLimit     Opt[int64]
	MonthlyTokenLimit   Opt[int64]
	Enabled             *bool
}

// UpdateRateLimit memperbarui nilai pembatasan laju.
func (r *Repo) UpdateRateLimit(ctx context.Context, id string, p UpdateRateLimitParams) (*RateLimit, error) {
	const op = "memperbarui batas laju"
	if !idOK(id) {
		return nil, fmt.Errorf("%s: %w", op, repo.ErrNotFound)
	}

	// B-1446 (lapis repo): nilai Set yang hadir wajib positif; Clear
	// (Value nil) adalah pengosongan yang sah dan tidak diperiksa.
	for _, cek := range []func() error{
		func() error { return cekBatasInt(op, "requests_per_second", nilaiOpt(p.RequestsPerSecond)) },
		func() error { return cekBatasInt(op, "requests_per_minute", nilaiOpt(p.RequestsPerMinute)) },
		func() error { return cekBatasInt(op, "tokens_per_minute", nilaiOpt(p.TokensPerMinute)) },
		func() error { return cekBatasInt64(op, "daily_request_limit", nilaiOpt(p.DailyRequestLimit)) },
		func() error { return cekBatasInt64(op, "monthly_request_limit", nilaiOpt(p.MonthlyRequestLimit)) },
		func() error { return cekBatasInt64(op, "daily_token_limit", nilaiOpt(p.DailyTokenLimit)) },
		func() error { return cekBatasInt64(op, "monthly_token_limit", nilaiOpt(p.MonthlyTokenLimit)) },
	} {
		if err := cek(); err != nil {
			return nil, err
		}
	}

	var (
		setClauses []string
		args       []any
	)
	args = append(args, id)

	// B-645: tiap field limit tiga keadaan — tak disebut (biarkan),
	// Set (tulis nilai), Clear (tulis NULL).
	setOpt := func(kolom string, o Opt[int]) {
		if !o.Set {
			return
		}
		if o.Value == nil {
			setClauses = append(setClauses, kolom+" = NULL")
			return
		}
		args = append(args, *o.Value)
		setClauses = append(setClauses, fmt.Sprintf("%s = $%d", kolom, len(args)))
	}
	setOpt64 := func(kolom string, o Opt[int64]) {
		if !o.Set {
			return
		}
		if o.Value == nil {
			setClauses = append(setClauses, kolom+" = NULL")
			return
		}
		args = append(args, *o.Value)
		setClauses = append(setClauses, fmt.Sprintf("%s = $%d", kolom, len(args)))
	}
	setOpt("requests_per_second", p.RequestsPerSecond)
	setOpt("requests_per_minute", p.RequestsPerMinute)
	setOpt("tokens_per_minute", p.TokensPerMinute)
	setOpt64("daily_request_limit", p.DailyRequestLimit)
	setOpt64("monthly_request_limit", p.MonthlyRequestLimit)
	setOpt64("daily_token_limit", p.DailyTokenLimit)
	setOpt64("monthly_token_limit", p.MonthlyTokenLimit)
	if p.Enabled != nil {
		args = append(args, *p.Enabled)
		setClauses = append(setClauses, fmt.Sprintf("enabled = $%d", len(args)))
	}

	if len(setClauses) == 0 {
		// B-354(ii): kontrak no_changes yang seragam (lihat
		// ErrNoChanges di policy.go) — bukan lagi 200 idempoten.
		return nil, fmt.Errorf("%s: %w", op, ErrNoChanges)
	}

	setClauses = append(setClauses, "updated_at = now()")
	query := fmt.Sprintf(`update rate_limits set %s where id = $1 returning %s`,
		strings.Join(setClauses, ", "), rateLimitColumns)

	row := r.q.QueryRow(ctx, query, args...)
	l, err := scanRateLimit(row)
	if err != nil {
		return nil, repo.Err(op, err)
	}
	return l, nil
}

// ListRateLimits mengambil daftar seluruh aturan rate_limits dengan keyset pagination.
func (r *Repo) ListRateLimits(ctx context.Context, page repo.Page) ([]*RateLimit, string, error) {
	const op = "mendaftar batas laju"
	limit := page.Normalize()

	var (
		query strings.Builder
		args  []any
	)
	query.WriteString(`select ` + rateLimitColumns + ` from rate_limits `)

	if page.Cursor != "" {
		ts, id, err := decodeCursor(op, page.Cursor)
		if err != nil {
			return nil, "", err
		}
		args = append(args, ts, id)
		query.WriteString(`where (created_at, id) < ($1, $2) `)
	}

	args = append(args, limit+1)
	query.WriteString(fmt.Sprintf(`order by created_at desc, id desc limit $%d`, len(args)))

	rows, err := r.q.Query(ctx, query.String(), args...)
	if err != nil {
		return nil, "", repo.Err(op, err)
	}
	defer rows.Close()

	var items []*RateLimit
	for rows.Next() {
		l, err := scanRateLimit(rows)
		if err != nil {
			return nil, "", repo.Err(op, err)
		}
		items = append(items, l)
	}
	if err := rows.Err(); err != nil {
		return nil, "", repo.Err(op, err)
	}

	var next string
	if len(items) > limit {
		items = items[:limit]
		last := items[limit-1]
		next = encodeCursor(last.CreatedAt, last.ID)
	}

	return items, next, nil
}
