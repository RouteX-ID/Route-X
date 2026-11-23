package policy

// B-1446 (Putaran Bersih Logika #38, K38-14): sensus silang migrasi 0005 <-> repo policy.
//
// Perilaku benar yang ditegaskan: nilai batas laju <= 0 harus DITOLAK di
// titik tulis, sejajar tabel saudara di migrasi yang sama:
//   - api_keys_limits_positive (0005): semua kolom batas api_keys > 0;
//   - budgets_limit_positive (0005): limit_usd > 0;
//   - handler admin api key menjawab batas <= 0 dengan 400 invalid_limit.
//
// Alasannya bukan kosmetik: pembaca penegak (internal/ratelimit.dariBaris ->
// apikey.Limits) memperlakukan nilai <= 0 sebagai "tidak ditegakkan", dan
// constraint rate_limits_at_least_one hanya memeriksa kenon-nulan kolom.
// Jadi baris yang satu-satunya batasnya -5 atau 0 LOLOS constraint,
// menempati slot unik (scope, scope_id), tampil sebagai batas yang aktif,
// tetapi tidak menegakkan apa pun.
//
// B-1457 (Putaran #39, K39-07): setiap tes juga menegaskan
// errors.Is(err, repo.ErrInvalidParameter) — penolakan harus datang dari
// validasi lapis repo sendiri, bukan sekadar tertahan CHECK migrasi 0029
// di DB (yang errornya berjenis lain).

import (
	"errors"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

func intPtrB1446(v int) *int { return &v }

func TestB1446RateLimitNegatifHarusDitolak(t *testing.T) {
	ctx, r := newRepo(t)

	_, err := r.CreateRateLimit(ctx, CreateRateLimitParams{
		Scope:             ScopeGlobal,
		RequestsPerMinute: intPtrB1446(-5),
	})
	if err == nil {
		t.Fatalf("CreateRateLimit dengan requests_per_minute=-5 diterima; " +
			"nilai <= 0 tidak pernah ditegakkan pembaca (diperlakukan sebagai tanpa batas) " +
			"tetapi lolos rate_limits_at_least_one dan menempati slot unik global")
	}
	// B-1457: jenis errornya wajib ErrInvalidParameter dari lapis repo
	// sendiri — err != nil saja tertahan juga oleh CHECK migrasi 0029
	// walau validasi repo dimatikan.
	if !errors.Is(err, repo.ErrInvalidParameter) {
		t.Errorf("CreateRateLimit requests_per_minute=-5: err = %v, mau repo.ErrInvalidParameter", err)
	}
}

func TestB1446RateLimitNolHarusDitolak(t *testing.T) {
	ctx, r := newRepo(t)

	_, err := r.CreateRateLimit(ctx, CreateRateLimitParams{
		Scope:             ScopeGlobal,
		RequestsPerMinute: intPtrB1446(0),
	})
	if err == nil {
		t.Fatalf("CreateRateLimit dengan requests_per_minute=0 diterima; " +
			"nol diperlakukan pembaca sebagai tanpa batas, tetapi constraint " +
			"rate_limits_at_least_one menganggapnya batas yang terisi")
	}
	if !errors.Is(err, repo.ErrInvalidParameter) {
		t.Errorf("CreateRateLimit requests_per_minute=0: err = %v, mau repo.ErrInvalidParameter", err)
	}
}

func TestB1446RateLimitUpdateNegatifHarusDitolak(t *testing.T) {
	ctx, r := newRepo(t)

	l, err := r.CreateRateLimit(ctx, CreateRateLimitParams{
		Scope:             ScopeGlobal,
		RequestsPerMinute: intPtrB1446(60),
	})
	if err != nil {
		t.Fatalf("membuat batas laju sah: %v", err)
	}

	_, err = r.UpdateRateLimit(ctx, l.ID, UpdateRateLimitParams{
		RequestsPerMinute: Set(-1),
	})
	if err == nil {
		t.Fatalf("UpdateRateLimit ke requests_per_minute=-1 diterima; " +
			"batas yang semula menegakkan 60/menit berubah menjadi baris tanpa penegakan apa pun")
	}
	if !errors.Is(err, repo.ErrInvalidParameter) {
		t.Errorf("UpdateRateLimit requests_per_minute=-1: err = %v, mau repo.ErrInvalidParameter", err)
	}
}
