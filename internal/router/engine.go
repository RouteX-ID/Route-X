package router

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

// defaultRuleTTL adalah masa berlaku cache aturan routing.
//
// Aturan routing dibaca SETIAP permintaan inference dan berubah beberapa kali sehari, jadi
// membacanya dari Postgres per permintaan adalah query yang hampir selalu mengembalikan
// jawaban yang sama.
//
// Yang dipakai TTL pendek, bukan pembatalan-saat-tulis, dan itu keputusan yang sadar:
// gateway ini berjalan multi-instance, dan perubahan aturan di satu instance tidak bisa
// membatalkan cache instance lain tanpa saluran pub/sub tersendiri. TTL pendek memberi
// batas atas keterlambatan yang bisa dijelaskan ke operator dalam satu kalimat — "aturan
// baru berlaku dalam beberapa detik" — tanpa satu pun bagian yang bisa gagal diam-diam.
// Kalau nanti keterlambatan itu terasa, tempat memperbaikinya adalah pub/sub Redis di
// Fase 11, bukan TTL yang diperpanjang.
const defaultRuleTTL = 5 * time.Second

// RuleSource memasok aturan routing yang aktif.
//
// Dipenuhi *upstream.RoutingRepo. Antarmuka supaya Engine bisa diuji tanpa Postgres.
type RuleSource interface {
	// ActiveRules mengembalikan aturan aktif terurut (priority, created_at).
	ActiveRules(ctx context.Context) ([]*upstream.RoutingRule, error)
}

// Engine menjawab satu pertanyaan: untuk permintaan ini, provider mana saja yang dicoba
// dan dalam urutan apa.
//
// Aman dipakai bersamaan oleh banyak goroutine.
type Engine struct {
	source RuleSource
	sel    *Selector
	logger *slog.Logger
	ttl    time.Duration

	// sekarang dipisah supaya test bisa memajukan waktu tanpa menunggu.
	sekarang func() time.Time

	mu      sync.RWMutex
	cache   []*Rule
	segarDi time.Time
	// gagalMuat adalah waktu kegagalan pemuatan terakhir (dijaga mu),
	// dasar cache negatif di aturan: sesudah gagal, percobaan berikutnya
	// menunggu jedaGagalMuat alih-alih mengulang query pada SETIAP
	// Route (pola V-LN-11, B-1295).
	gagalMuat time.Time
	// generasi naik setiap Invalidate (RT02): pemuatan yang membaca
	// potret sebelum invalidasi tidak boleh menerbitkan hasilnya
	// sesudahnya — tanpa penanda ini hasil lama mengisi kembali cache
	// dan memasang TTL baru, mengalahkan invalidasi operator.
	generasi uint64
	// muat menyatukan pemuatan ulang yang bersamaan menjadi satu query, sehingga cache
	// yang kedaluwarsa di bawah beban tidak menghasilkan satu query per permintaan.
	muat sync.Mutex
}

// EngineOption menyetel Engine.
type EngineOption func(*Engine)

// WithRuleTTL mengubah masa berlaku cache aturan.
// Seam pengujian yang disengaja (triage B-005): produksi memakai nilai bawaan; opsi ini ada agar test dapat menyetel perilaku secara deterministik.
func WithRuleTTL(d time.Duration) EngineOption {
	return func(e *Engine) {
		if d > 0 {
			e.ttl = d
		}
	}
}

// WithClock mengganti sumber waktu Engine. Ada untuk test.
// Seam pengujian yang disengaja (triage B-005): produksi memakai nilai bawaan; opsi ini ada agar test dapat menyetel perilaku secara deterministik.
func WithClock(f func() time.Time) EngineOption {
	return func(e *Engine) {
		if f != nil {
			e.sekarang = f
		}
	}
}

// NewEngine membuat Engine.
//
// source boleh nil, yang berarti tanpa aturan sama sekali: seluruh permintaan memakai
// StrategyPriority atas semua kandidat. Itu perilaku yang benar untuk pemasangan baru yang
// belum punya satu pun aturan, dan membuat jalur permintaan tidak bergantung pada tabel
// yang mungkin masih kosong.
func NewEngine(source RuleSource, sel *Selector, logger *slog.Logger, opts ...EngineOption) *Engine {
	if sel == nil {
		sel = NewSelector()
	}
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	e := &Engine{source: source, sel: sel, logger: logger, ttl: defaultRuleTTL, sekarang: time.Now}
	for _, o := range opts {
		o(e)
	}
	return e
}

// Decision adalah hasil routing satu permintaan.
type Decision struct {
	// Rule adalah aturan yang cocok, nil bila tidak ada — dan nil di sini BUKAN kegagalan:
	// artinya permintaan dirutekan dengan strategi bawaan.
	Rule *Rule
	// Candidates sudah terurut dan sudah disaring. Kosong berarti tidak ada provider yang
	// bisa melayani permintaan ini.
	Candidates []*upstream.RouteCandidate
}

// Route memilih aturan lalu menyusun urutan kandidat.
//
// cands adalah keluaran upstream.ProviderRepo.RouteCandidates untuk model yang diminta.
// Route TIDAK mengambilnya sendiri: pengambilan itu butuh model_id hasil resolusi alias dan
// pemilik BYOK, dua hal yang sudah dipegang pemanggil, dan memindahkannya ke sini berarti
// Engine harus ikut memegang repository model — dependensi yang cuma dipakai untuk
// meneruskan parameter.
//
// Kegagalan membaca aturan TIDAK menggagalkan permintaan: ia dicatat, dan permintaan
// dirutekan dengan strategi bawaan. Alternatifnya membuat satu tabel konfigurasi yang tidak
// terbaca mematikan seluruh lalu lintas inference, padahal daftar kandidat sudah ada di
// tangan dan urutan bawaan adalah urutan yang benar-benar bisa dipakai.
func (e *Engine) Route(ctx context.Context, req Request, cands []*upstream.RouteCandidate) Decision {
	rules, err := e.aturan(ctx)
	if err != nil {
		e.logger.ErrorContext(ctx, "aturan routing tidak bisa dibaca, memakai strategi bawaan",
			"model", req.ModelName, "error", err)
	}
	rule := FirstMatch(rules, req)
	return Decision{Rule: rule, Candidates: e.sel.Order(req, rule, cands)}
}

// OrderCandidates menyusun urutan kandidat menurut strategi yang dibawa resep combo
// pipeline, tanpa mengikatnya pada satu model.
//
// Bukan Order biasa karena kandidat combo berasal dari BEBERAPA model sekaligus, dan
// strateginya milik resep (pipeline.strategy), bukan aturannya. Strategi aturan tidak
// dipakai karena pada combo pipeline ia mengatur urutan dalam satu model, sedangkan resep
// mengatur urutan lintas model — keduanya adalah pertanyaan yang berbeda, dan resep yang
// menang untuk pertanyaan yang ini.
//
// Aturan tiruan dipakai sebagai pembawa strategi karena Selector membaca strategi dari
// Rule; menjadikan strategi parameter Order berarti membongkar antarmukanya hanya untuk
// satu pemanggil. ID aturan asli dibawa ikut supaya rotasi round_robin tetap terpisah per
// aturan — tanpa itu, dua combo rule untuk model pertama yang sama akan saling
// menggeser titik awal satu sama lain.
//
// Izin provider dari aturan TIDAK diterapkan di sini: rule.Providers membatasi pada
// provider tertentu untuk model pertama, yang tidak punya arti untuk kandidat model lain
// dalam resep. Penyaringan kewenangan API key dan penyaring konten sudah dilakukan
// pemanggil sebelum kandidat sampai di sini.
func (e *Engine) OrderCandidates(req Request, ruleID string, strategy Strategy, cands []*upstream.RouteCandidate) []*upstream.RouteCandidate {
	return e.sel.Order(req, &Rule{ID: ruleID, Strategy: strategy}, cands)
}

// tenggatMuatAturan membatasi satu query pemuatan ulang aturan, dan
// jedaGagalMuat adalah umur cache negatif sesudah kegagalan (pola
// V-LN-11 audit3, sama seperti internal/billing dan internal/ratelimit).
const (
	tenggatMuatAturan = 5 * time.Second
	jedaGagalMuat     = 5 * time.Second
)

// aturan mengembalikan aturan aktif dari cache, memuat ulang bila sudah kedaluwarsa.
//
// Bila pemuatan ulang gagal, aturan LAMA tetap dipakai dan errornya dikembalikan untuk
// dicatat. Membuang cache saat sumbernya sedang tidak bisa dibaca berarti gangguan
// sementara pada database mengubah cara seluruh lalu lintas dirutekan — perubahan perilaku
// yang jauh lebih besar akibatnya daripada aturan yang berumur beberapa detik lebih tua.
//
// Dua perbaikan pola V-LN-11 (B-1295, menutup K33-16): (1) query pemuatan
// memakai context LEPAS dari pemanggil dengan tenggat sendiri — dulu ctx
// request pemanggil dipakai di bawah mutex pemuatan, jadi disconnect satu
// pemuat membatalkan pemuatan bagi yang mengantre; (2) kegagalan dicatat
// sebagai cache negatif berumur jedaGagalMuat — di dalam jendelanya,
// aturan mengembalikan cache lama TANPA mengulang query dan tanpa
// mengulang galatnya (Route mencatat galat aturan sebagai ERROR, jadi
// mengulanginya per request adalah amplifikasi log di atas amplifikasi
// query ke database yang sedang sakit).
func (e *Engine) aturan(ctx context.Context) ([]*Rule, error) {
	if e.source == nil {
		return nil, nil
	}

	e.mu.RLock()
	cache, segarDi := e.cache, e.segarDi
	e.mu.RUnlock()
	if e.sekarang().Before(segarDi) {
		return cache, nil
	}

	// Hanya satu goroutine memuat ulang; yang lain menunggu lalu memakai hasilnya. Tanpa
	// ini, cache yang kedaluwarsa di bawah beban menghasilkan satu query per permintaan
	// yang datang dalam jendela pemuatan — persis saat database paling tidak butuh
	// tambahan beban.
	e.muat.Lock()
	defer e.muat.Unlock()

	e.mu.RLock()
	cache, segarDi = e.cache, e.segarDi
	gagalMuat := e.gagalMuat
	e.mu.RUnlock()
	if e.sekarang().Before(segarDi) {
		return cache, nil
	}
	if !gagalMuat.IsZero() && e.sekarang().Sub(gagalMuat) < jedaGagalMuat {
		return cache, nil
	}

	// RT02: catat generasi sebelum membaca sumber; hasil (sukses
	// maupun gagal) hanya diterbitkan bila generasi tidak berubah
	// selama pemuatan. Bila Invalidate menyela, potret yang terbaca
	// bisa mendahului mutasi admin — buang dan muat ulang, terbatas
	// maksPercobaanMuat kali supaya invalidasi beruntun tidak
	// mengunci pemuatan selamanya. Sesudah batas, hasil terakhir
	// dikembalikan TANPA diterbitkan ke cache: permintaan berikutnya
	// memuat ulang dan melihat keadaan terbaru.
	const maksPercobaanMuat = 3
	for percobaan := 0; ; percobaan++ {
		e.mu.RLock()
		gen := e.generasi
		e.mu.RUnlock()

		qctx, batal := context.WithTimeout(context.WithoutCancel(ctx), tenggatMuatAturan)
		rows, err := e.source.ActiveRules(qctx)
		batal()
		if err != nil {
			e.mu.Lock()
			if e.generasi == gen {
				e.gagalMuat = e.sekarang()
				e.mu.Unlock()
				return cache, err
			}
			e.mu.Unlock()
			if percobaan+1 >= maksPercobaanMuat {
				return cache, err
			}
			continue
		}

		baru := make([]*Rule, 0, len(rows))
		for _, row := range rows {
			r, err := RuleFromRow(row)
			if err != nil {
				// Satu baris aturan yang cacat tidak boleh mematikan routing seluruhnya.
				// Dicatat sebagai ERROR, bukan diam: baris seperti ini hanya bisa muncul kalau
				// check constraint dan kode ini tidak lagi sepakat, dan itu perlu diperbaiki
				// manusia — tetapi memperbaikinya tidak boleh menuntut gateway berhenti dulu.
				e.logger.ErrorContext(ctx, "aturan routing dilewati karena tidak bisa dibaca",
					"aturan", row.Name, "error", err)
				continue
			}
			baru = append(baru, r)
		}

		e.mu.Lock()
		if e.generasi != gen {
			e.mu.Unlock()
			if percobaan+1 >= maksPercobaanMuat {
				return baru, nil
			}
			continue
		}
		e.cache, e.segarDi = baru, e.sekarang().Add(e.ttl)
		e.gagalMuat = time.Time{}
		e.mu.Unlock()
		return baru, nil
	}
}

// Invalidate memaksa aturan dimuat ulang pada pemanggilan berikutnya.
//
// Dipakai API admin di Fase 11 setelah mengubah aturan, supaya operator yang baru menyimpan
// perubahan langsung melihat akibatnya pada instance yang ia hubungi — instance lain
// menyusul saat TTL-nya lewat.
//
// Cache negatif ikut dibersihkan: Invalidate adalah tindakan operator
// yang eksplisit, sedangkan cache negatif (B-1295) hanya menahan
// percobaan ulang OTOMATIS — janji "langsung melihat akibatnya" di atas
// tidak boleh dikalahkan jeda gagal yang baru saja terjadi.
func (e *Engine) Invalidate() {
	e.mu.Lock()
	e.segarDi = time.Time{}
	e.gagalMuat = time.Time{}
	// RT02: pemuatan yang sedang berjalan membaca potret sebelum
	// invalidasi ini; menaikkan generasi melarangnya menerbitkan
	// hasil lama ke cache sesudah invalidasi.
	e.generasi++
	e.mu.Unlock()
}

// FindRuleTargetModelID mencari target ModelID dari aturan routing bila nama yang diminta
// cocok dengan nama aturan aktif atau aliasnya (kolom virtual_alias, atau tag
// [combo:alias=...] di description untuk aturan produksi yang belum dikonversi).
func (e *Engine) FindRuleTargetModelID(ctx context.Context, requested string) string {
	if e == nil || requested == "" {
		return ""
	}
	rules, err := e.aturan(ctx)
	if err != nil || len(rules) == 0 {
		return ""
	}
	for _, r := range rules {
		alias := r.Alias()
		if (r.Name == requested || (alias != "" && alias == requested)) && r.MatchModelID != "" {
			return r.MatchModelID
		}
	}
	return ""
}

// AliasAturan adalah satu nama publik aturan routing (nama aturan atau
// virtual_alias) beserta model targetnya — nama yang sama persis dengan
// yang diterima FindRuleTargetModelID pada jalur chat.
type AliasAturan struct {
	Nama          string
	TargetModelID string
}

// DaftarAliasAturan mendaftar seluruh nama aturan aktif yang bisa
// dipanggil klien sebagai model (RT03 audit e175746): aturan aktif
// dengan MatchModelID terisi, memakai nama aturan dan aliasnya.
// Urutan mengikuti urutan aturan aktif dan nama pertama yang menang —
// cermin persis resolusi FindRuleTargetModelID, supaya katalog tidak
// menjanjikan target berbeda dari yang akan dilayani chat. Aturan
// nonaktif tidak pernah ada di sini karena sumbernya ActiveRules.
func (e *Engine) DaftarAliasAturan(ctx context.Context) []AliasAturan {
	if e == nil {
		return nil
	}
	rules, err := e.aturan(ctx)
	if err != nil || len(rules) == 0 {
		return nil
	}
	terlihat := map[string]bool{}
	var keluar []AliasAturan
	for _, r := range rules {
		if r.MatchModelID == "" {
			continue
		}
		for _, nama := range []string{r.Name, r.Alias()} {
			if nama == "" || terlihat[nama] {
				continue
			}
			terlihat[nama] = true
			keluar = append(keluar, AliasAturan{Nama: nama, TargetModelID: r.MatchModelID})
		}
	}
	return keluar
}
