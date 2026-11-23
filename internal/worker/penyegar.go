package worker

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/oauth"
)

// ambangPenyegarOnDemand adalah sisa masa berlaku maksimum yang memicu
// refresh on-demand dari jalur request — sama dengan ambang worker berkala.
const ambangPenyegarOnDemand = 30 * time.Minute

// Jeda dan batas tunggu kunci refresh untuk jalur request (Putaran #52
// K-2). Variabel paket, bukan konstanta, supaya test bisa mengecilkannya.
var (
	jedaTungguKunciRefreshOAuth  = 150 * time.Millisecond
	batasTungguKunciRefreshOAuth = 20 * time.Second
)

// kunciRefreshOAuth mengambil LockOAuthRefresh untuk jalur request.
//
// Percobaan pertama persis perilaku lama: kunci bebas langsung dipakai.
// Bedanya bila kunci sedang dipegang refresh lain (worker berkala, refresh
// manual admin, atau request tetangga): versi lama menyerah seketika dan
// request yang memicu penyegar ini gugur walau refresh pemenang selesai
// sepersekian detik kemudian — terbukti live pada Putaran #52 (burst 24
// request paralel saat token kedaluwarsa: tepat 1 refresh berjalan, 23
// request sisanya gagal). Jalur request kini MENUNGGU terbatas sampai
// kunci bebas, lalu menilai ulang keadaan kredensial lewat alur biasa
// (sesi yang baru disegarkan pemenang dilewati penjaga ambang, jadi tidak
// ada refresh ganda). Batas tunggu atau konteks yang mati mengembalikan
// perilaku lama persis: menyerah tanpa error.
func (p *PenyegarOAuth) kunciRefreshOAuth(ctx context.Context) (func(), bool, error) {
	unlock, ok, err := TryAdvisoryLock(ctx, p.pool, LockOAuthRefresh)
	if err != nil || ok {
		return unlock, ok, err
	}
	tenggat := time.NewTimer(batasTungguKunciRefreshOAuth)
	defer tenggat.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil, false, nil
		case <-tenggat.C:
			return nil, false, nil
		case <-time.After(jedaTungguKunciRefreshOAuth):
		}
		unlock, ok, err = TryAdvisoryLock(ctx, p.pool, LockOAuthRefresh)
		if err != nil || ok {
			return unlock, ok, err
		}
	}
}

// catatGagalMuatSesi mencatat kegagalan memuat sesi aktif (mis. dekripsi
// refresh token gagal) ke status refresh sesi, supaya keadaannya jujur
// terlihat di UI — kewajiban yang sama dengan yang dipenuhi jalur
// pemindaian worker berkala (audit3 V-EO-13). Putaran #52 K-1: jalur
// on-demand dan refresh manual sebelumnya hanya menulis log, sehingga
// sesi yang refresh token-nya tak terbaca tampil sehat tanpa catatan.
func (p *PenyegarOAuth) catatGagalMuatSesi(ctx context.Context, sessionID string, err error) {
	errStr := err.Error()
	if uerr := p.oauthRepo.UpdateRefreshStatus(ctx, sessionID, &errStr); uerr != nil {
		p.logger.WarnContext(ctx, "gagal mencatat status refresh sesi oauth",
			"session_id", sessionID, "error", uerr)
	}
}

// PenyegarOAuth menyediakan refresh token OAuth ON-DEMAND untuk jalur
// request (gateway.Factory).
//
// Dulu tidak ada refresh sama sekali di jalur request: kredensial yang
// kedaluwarsa disingkirkan CredentialRepo.Active secara permanen dan request
// gagal 502 sampai worker berkala (yang mungkin juga gagal) memulihkannya
// (audit3 V-EO-15). Penyegar ini dipanggil factory tepat saat Active tidak
// menemukan kredensial yang bisa dipakai untuk sebuah provider.
type PenyegarOAuth struct {
	pool      *pgxpool.Pool
	oauthRepo *upstream.OAuthRepo
	deps      OAuthRefreshDeps
	client    *oauth.GoogleOAuthClient
	logger    *slog.Logger
	// sesudahBackfillProject (B-438) dipanggil sesudah backfill
	// project Code Assist BERHASIL disimpan oleh
	// ResolveCodeAssistProject: project adalah konteks layan sesi
	// yang tidak masuk kunci response cache, jadi pemilik proses
	// memasang siraman cache respons di sini.
	sesudahBackfillProject func(ctx context.Context)
}

// SetSesudahBackfillProject memasang callback yang dipanggil setiap
// kali ResolveCodeAssistProject berhasil menyimpan project hasil
// backfill malas pada sesi (B-438).
func (p *PenyegarOAuth) SetSesudahBackfillProject(fn func(ctx context.Context)) {
	p.sesudahBackfillProject = fn
}

// SetSesudahNonaktif memasang callback penonaktifan sesi pada deps
// refresh bersama (B-365) — jalur admin yang memakai PenyegarOAuth
// memakainya untuk mencatat bahwa sebuah sesi dinonaktifkan selama
// refresh, supaya siraman cache respons tidak terlewat pada cabang
// kegagalan total.
func (p *PenyegarOAuth) SetSesudahNonaktif(fn func(ctx context.Context)) {
	p.deps.SesudahNonaktif = fn
}

// NewPenyegarOAuth membuat PenyegarOAuth dari dependensi yang sama dengan
// worker refresh berkala.
func NewPenyegarOAuth(
	pool *pgxpool.Pool,
	oauthRepo *upstream.OAuthRepo,
	egressRepo *upstream.EgressRepo,
	oauthClient *oauth.GoogleOAuthClient,
	logger *slog.Logger,
) *PenyegarOAuth {
	if logger == nil {
		logger = slog.Default()
	}
	if oauthClient == nil {
		oauthClient = oauth.NewGoogleOAuthClient(nil)
	}
	return &PenyegarOAuth{
		pool:      pool,
		oauthRepo: oauthRepo,
		deps: OAuthRefreshDeps{
			OAuth:  oauthRepo,
			Egress: egressRepo,
			Client: oauthClient,
			Logger: logger,
		},
		client: oauthClient,
		logger: logger,
	}
}

// RefreshProvider me-refresh seluruh sesi aktif provider ini yang
// kredensialnya sudah kedaluwarsa atau hampir kedaluwarsa.
//
// Kunci advisory yang sama dengan worker berkala dan refresh manual admin
// (LockOAuthRefresh) menjaga ketiganya tidak pernah me-refresh sesi yang
// sama bersamaan (audit3 V-EO-19). Bila kunci sedang dipegang pihak lain,
// panggilan ini menunggu terbatas (lihat kunciRefreshOAuth, Putaran #52
// K-2); bila kunci tak kunjung bebas, ia menyerah tanpa error — pemanggil
// boleh mencoba membaca kredensial lagi.
func (p *PenyegarOAuth) RefreshProvider(ctx context.Context, providerID string) error {
	unlock, ok, err := p.kunciRefreshOAuth(ctx)
	if err != nil {
		return err
	}
	if !ok {
		return nil
	}
	defer unlock()

	metas, err := p.oauthRepo.ListSessionsByProviderID(ctx, providerID)
	if err != nil {
		return err
	}

	ambang := time.Now().Add(ambangPenyegarOnDemand)
	for _, m := range metas {
		if !m.Enabled {
			continue
		}
		// Hanya sesi yang kredensialnya tidak bisa dipakai (atau sebentar
		// lagi tidak bisa) yang direfresh — sesi sehat tidak disentuh.
		if m.ExpiresAt != nil && m.ExpiresAt.After(ambang) {
			continue
		}
		sess, err := p.oauthRepo.GetActiveSession(ctx, m.ID)
		if err != nil {
			// Putaran #52 K-1: kegagalan memuat (mis. dekripsi) wajib
			// tercatat di status sesi, bukan hanya di log.
			p.catatGagalMuatSesi(ctx, m.ID, err)
			p.logger.WarnContext(ctx, "gagal memuat sesi oauth untuk refresh on-demand",
				"session_id", m.ID, "provider_id", providerID, "error", err)
			continue
		}
		if err := RefreshSesiOAuth(ctx, p.deps, sess); err != nil {
			p.logger.WarnContext(ctx, "refresh oauth on-demand gagal",
				"session_id", m.ID, "provider_id", providerID, "error", err)
			continue
		}
		p.logger.InfoContext(ctx, "refresh oauth on-demand berhasil",
			"session_id", m.ID, "provider_id", providerID)
	}
	return nil
}

// RefreshKredensial memaksa refresh sesi OAuth yang terikat pada satu
// kredensial, TANPA memandang masa berlakunya (B-210).
//
// Inilah potongan yang hilang dari lingkaran penolakan auth: RefreshProvider
// berbasis ambang kedaluwarsa, jadi access token yang dicabut penyedia jauh
// sebelum kedaluwarsa lokalnya tidak akan pernah direfresh olehnya — token
// mati itu dipilih lagi dan lagi sampai jam lokalnya habis. Pemanggilnya
// adalah Factory lewat WithOAuthCredentialRefresher, tepat sesudah upstream
// menolak kredensial itu dengan kesalahan auth.
//
// Kredensial tanpa sesi OAuth (API key biasa), sesi nonaktif, atau sesi
// milik provider lain adalah no-op tanpa error: ketiganya memang tidak
// punya apa pun untuk direfresh. Kunci advisory yang sama dengan refresh
// lain menjaga tidak ada dua refresh berjalan bersamaan; bila kunci sedang
// dipegang, panggilan ini menunggu terbatas seperti RefreshProvider
// (Putaran #52 K-2), lalu menyerah tanpa error bila tak kunjung bebas.
func (p *PenyegarOAuth) RefreshKredensial(ctx context.Context, providerID, credentialID string) error {
	unlock, ok, err := p.kunciRefreshOAuth(ctx)
	if err != nil {
		return err
	}
	if !ok {
		return nil
	}
	defer unlock()

	meta, err := p.oauthRepo.GetSessionByCredentialID(ctx, credentialID)
	if err != nil {
		if errors.Is(err, repo.ErrNotFound) {
			return nil
		}
		return err
	}
	if !meta.Enabled || meta.ProviderID != providerID {
		return nil
	}
	sess, err := p.oauthRepo.GetActiveSession(ctx, meta.ID)
	if err != nil {
		// Putaran #52 K-1: catat juga di sini — jalur paksa B-210 yang
		// gagal memuat sesi tak boleh meninggalkan status sesi basi.
		p.catatGagalMuatSesi(ctx, meta.ID, err)
		return err
	}
	return RefreshSesiOAuth(ctx, p.deps, sess)
}
