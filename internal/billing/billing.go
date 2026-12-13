// Package billing menegakkan anggaran biaya: menolak permintaan baru ketika pemakaian satu
// cakupan sudah melewati batas uang yang ditetapkan operator.
//
// Perhitungan biayanya sendiri BUKAN milik paket ini di Fase 8. Yang menaikkan angka
// pemakaian adalah pencatat usage di Fase 9, lewat policy.Repo.AddSpend. Sampai itu ada,
// penegakan di sini bekerja atas kolom budgets.spent_usd yang masih nol, sehingga
// akibatnya nyata hanya untuk anggaran yang diisi dari luar. Itu disebutkan supaya tidak
// ada yang menyangka anggaran sudah menahan biaya sebelum pencatatannya terpasang.
//
// # Kenapa keterlambatan beberapa detik diterima
//
// Anggaran dibaca dari salinan ber-TTL, sama seperti batas laju dan aturan routing, dengan
// alasan yang sama: tanpa pub/sub, satu instance tidak bisa membatalkan cache instance lain.
// Akibatnya pemakaian bisa melewati batas sebesar lalu lintas selama satu TTL. Itu memang
// sifat anggaran biaya di sistem terdistribusi — angka pemakaiannya sendiri sudah dihitung
// setelah permintaan selesai, jadi batas yang benar-benar tepat tidak pernah bisa dijanjikan
// tanpa mengunci setiap permintaan pada satu penghitung pusat.
//
// # Anggaran adalah gerbang, bukan urutan
//
// Berbeda dari batas laju yang punya jendela dan waktu pulih, anggaran yang habis tidak
// pulih sampai periodenya berganti. Karena itu penolakannya BUKAN 429: klien yang mengulang
// tidak akan pernah berhasil sebelum periode baru dimulai, dan mengirim Retry-After yang
// menunjuk ke pergantian bulan hanya membuat pustaka klien tidur berhari-hari.
package billing

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

// defaultTTL adalah umur salinan anggaran di memori.
const defaultTTL = 5 * time.Second

// HoldTTLBawaan adalah umur bawaan satu tahanan reservasi anggaran
// (lihat Tahan).
//
// Tahanan adalah jembatan antara pemeriksaan pra-permintaan dan pencatatan
// pasca-bayar: ia harus hidup lebih lama dari permintaan terlama yang sah,
// tetapi cukup pendek supaya tahanan yang bocor — permintaan yang lolos
// gerbang lalu mati sebelum tercatat — tidak menahan anggaran selamanya.
//
// Batas permintaan terlama yang sah saat ini adalah anggaran waktu TOTAL
// rencana non-streaming di internal/gateway (batasTotalRencana, 5 menit);
// streaming totalnya tidak dibatasi angka itu (yang dijaga tenggat diam
// per jeda). Dua menit — nilai lama — GUGUR sebelum batas rencana itu
// tercapai: tahanan permintaan lambat hilang di tengah jalan, spent-nya
// belum mendarat, dan pemeriksaan berikutnya tidak melihatnya sama sekali,
// sehingga pagu terlampaui oleh permintaan paralel (B-189). Sepuluh menit
// adalah dua kali batas rencana: cukup longgar untuk permintaan terlama
// yang sah plus margin, dan kebocoran tahanan tetap berumur terbatas.
// Relasi "TTL tahanan > batas total rencana" dikunci oleh test di paket
// gateway (TestBatasRencanaDiBawahTTLTahanB189): menaikkan batas rencana
// melewati angka ini tanpa menaikkan TTL menghidupkan lagi B-189.
const HoldTTLBawaan = 10 * time.Minute

// Source memasok anggaran aktif dan menandai peringatan. Dipenuhi *policy.Repo.
//
// Pasangan Unmark* adalah separuh kontrak B-1286: penanda adalah klaim
// tepat-satu-kali untuk menerbitkan webhook, jadi pengumum yang gagal
// menerbitkan SESUDAH mengklaim wajib membatalkan klaimnya — kalau tidak,
// kegagalan sesaat menjadi kehilangan permanen.
type Source interface {
	ActiveBudgets(ctx context.Context) ([]*policy.Budget, error)
	MarkAlerted(ctx context.Context, id string) (bool, error)
	MarkThresholdAlerted(ctx context.Context, id string) (bool, error)
	MarkExceededAlerted(ctx context.Context, id string) (bool, error)
	UnmarkThresholdAlerted(ctx context.Context, id string) (bool, error)
	UnmarkExceededAlerted(ctx context.Context, id string) (bool, error)
}

// Verdict adalah hasil pemeriksaan anggaran satu permintaan.
type Verdict struct {
	// Blocked true berarti permintaan harus ditolak.
	Blocked bool
	// Budget adalah anggaran yang memblokir. nil bila tidak ada yang memblokir.
	Budget *policy.Budget
	// Estimasi adalah estimasi biaya permintaan yang sedang diperiksa, diisi
	// Tahan dari jumlah reservasinya; Check membiarkannya nol. Penyusun pesan
	// penolakan memakainya untuk membedakan sebab blokir (B-1251): anggaran
	// yang SpentUSD-nya sudah mencapai batas berarti SUNGGUH habis, sedangkan
	// blokir dari Tahan dengan SpentUSD masih di bawah batas berarti estimasi
	// permintaan inilah (ditambah tahanan aktif) yang akan melampauinya —
	// dua keadaan yang tidak boleh dilaporkan dengan kalimat yang sama.
	Estimasi upstream.USD
	// Alerts memuat anggaran yang baru melewati ambang peringatannya dan belum pernah
	// diberitahukan. Terisi baik saat diblokir maupun tidak: ambang peringatan justru
	// gunanya untuk memberi tahu SEBELUM anggaran habis.
	Alerts []*policy.Budget
}

// WebhookEnqueuer adalah antarmuka untuk memasukkan event notifikasi ke antrean webhook.
type WebhookEnqueuer interface {
	Enqueue(ctx context.Context, event string, payload any) (int, error)
}

// tahanan adalah satu reservasi anggaran: estimasi biaya satu permintaan yang
// sudah lolos gerbang tetapi belum tercatat sebagai spent.
type tahanan struct {
	// id menyatukan entri satu reservasi di semua anggaran yang berlaku,
	// supaya pelepasnya menghapus tepat entri itu — bukan tahanan
	// permintaan lain yang kebetulan sama jumlahnya (B-1888).
	id     uint64
	jumlah upstream.USD
	sampai time.Time
}

// Enforcer menyimpan salinan anggaran dan menjawab apakah permintaan boleh jalan.
//
// Aman dipakai bersamaan oleh banyak goroutine.
type Enforcer struct {
	source   Source
	enqueuer WebhookEnqueuer
	logger   *slog.Logger
	ttl      time.Duration
	ttlTahan time.Duration
	now      func() time.Time

	mu     sync.RWMutex
	dimuat time.Time
	// global adalah anggaran bercakupan global.
	global []*policy.Budget
	// perCakupan diindeks per [scope][scope_id].
	perCakupan map[string]map[string][]*policy.Budget
	// tahan adalah reservasi per anggaran (kunci: budget ID) dari permintaan
	// yang sedang berjalan. Dijaga mutex yang sama dengan salinan, karena
	// keputusan "boleh jalan + tahan" harus atomik terhadap keputusan
	// bersamaan lain — itulah seluruh gunanya (lihat Tahan).
	tahan map[string][]tahanan
	// seqTahan memberi id unik tiap reservasi (dijaga mu).
	seqTahan uint64
	// pemuatan menyatukan pemuatan ulang yang bersamaan menjadi satu query:
	// tanpa ini, salinan yang kedaluwarsa di bawah beban menghasilkan satu
	// query ActiveBudgets per permintaan yang datang dalam jendela pemuatan —
	// persis saat database paling tidak butuh tambahan beban.
	pemuatan sync.Mutex
	// gagalMuat adalah waktu kegagalan pemuatan terakhir (dijaga mu), dasar
	// cache negatif di muat: sesudah gagal, percobaan berikutnya menunggu
	// jedaGagalMuat alih-alih mengantre di mutex yang sama pada SETIAP
	// request (audit3 V-LN-11).
	gagalMuat time.Time
}

// Option adalah penyetel opsional penegak anggaran.
type Option func(*Enforcer)

// WithWebhookEnqueuer memasang antrean webhook untuk notifikasi budget.threshold dan budget.exceeded.
func WithWebhookEnqueuer(enqueuer WebhookEnqueuer) Option {
	return func(e *Enforcer) {
		e.enqueuer = enqueuer
	}
}

// WithTTL mengubah umur salinan anggaran. Nilai <= 0 diabaikan.
// Seam pengujian yang disengaja (triage B-005): produksi memakai nilai bawaan; opsi ini ada agar test dapat menyetel perilaku secara deterministik.
func WithTTL(d time.Duration) Option {
	return func(e *Enforcer) {
		if d > 0 {
			e.ttl = d
		}
	}
}

// WithClock mengganti sumber waktu, untuk test kedaluwarsa salinan.
// Seam pengujian yang disengaja (triage B-005): produksi memakai nilai bawaan; opsi ini ada agar test dapat menyetel perilaku secara deterministik.
func WithClock(now func() time.Time) Option {
	return func(e *Enforcer) {
		if now != nil {
			e.now = now
		}
	}
}

// WithHoldTTL mengubah umur tahanan reservasi anggaran. Nilai <= 0 diabaikan.
// Seam pengujian yang disengaja (triage B-005): produksi memakai nilai bawaan; opsi ini ada agar test dapat menyetel perilaku secara deterministik.
func WithHoldTTL(d time.Duration) Option {
	return func(e *Enforcer) {
		if d > 0 {
			e.ttlTahan = d
		}
	}
}

// NewEnforcer membuat penegak anggaran.
//
// source nil sah dan berarti tidak ada anggaran yang ditegakkan — keadaan yang benar untuk
// pemasangan yang belum membuat satu pun anggaran.
func NewEnforcer(source Source, logger *slog.Logger, opts ...Option) *Enforcer {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	e := &Enforcer{source: source, logger: logger, ttl: defaultTTL, ttlTahan: HoldTTLBawaan, now: time.Now}
	for _, o := range opts {
		if o != nil {
			o(e)
		}
	}
	return e
}

// Invalidate memaksa pembacaan ulang pada pemakaian berikutnya.
//
// Ia juga membersihkan seluruh tahanan reservasi (B-1888): Invalidate
// adalah tindakan operator eksplisit (mutasi anggaran dari admin), dan
// hold hantu dari permintaan yang sudah mati tidak boleh terus
// mengunci anggaran sesudah operator campur tangan. Pelepas lama yang
// dipanggil sesudahnya no-op aman — id-nya tidak ditemukan lagi.
func (e *Enforcer) Invalidate() {
	e.invalidate(true)
}

// invalidateSalinan hanya membatalkan salinan anggaran, TANPA menyentuh
// tahanan: jalur internal Announce/SapuPengumuman memakainya, karena
// pengumuman ambang bukan tindakan operator atas reservasi —
// membersihkan tahanan di sana akan membebaskan reservasi permintaan
// yang sedang berjalan tepat sesudah ia dipasang.
func (e *Enforcer) invalidateSalinan() {
	e.invalidate(false)
}

func (e *Enforcer) invalidate(bersihkanTahan bool) {
	e.mu.Lock()
	if bersihkanTahan {
		e.tahan = nil
	}
	e.dimuat = time.Time{}
	// Cache negatif ikut dibersihkan (BE-21): Invalidate adalah tindakan
	// operator yang eksplisit, sedangkan cache negatif hanya menahan
	// percobaan ulang otomatis — tanpa ini, mutasi admin dan sapuan
	// pengumuman anggaran yang terjadi sesaat sesudah kegagalan muat
	// diabaikan sampai jedaGagalMuat habis.
	e.gagalMuat = time.Time{}
	e.mu.Unlock()
}

// Check memeriksa seluruh anggaran yang berlaku bagi target-target ini.
//
// Yang dilaporkan sebagai pemblokir adalah anggaran dengan SISA PALING SEDIKIT di antara
// yang memblokir, bukan yang pertama ditemukan. Alasannya bisa ditindaklanjuti: kalau
// anggaran bulanan global dan anggaran harian satu key sama-sama habis, yang perlu diketahui
// pelanggan adalah yang paling mengikat, karena melonggarkan yang lain tidak menolong.
func (e *Enforcer) Check(ctx context.Context, targets []policy.Target) Verdict {
	// Target terduplikasi dideduplikasi lebih dulu (B-1416), persis
	// seperti Tahan (B-1289): tanpa ini target identik ganda menilai
	// anggaran yang sama dua kali dan menggandakan entri Alerts.
	targets = dedupeTarget(targets)
	e.muat(ctx)

	e.mu.RLock()
	defer e.mu.RUnlock()

	var v Verdict
	var sisaPemblokir upstream.USD
	sekarang := e.now()
	periksa := func(b *policy.Budget) {
		if b.ShouldAlertThreshold() || b.ShouldAlertExceeded() {
			v.Alerts = append(v.Alerts, b)
		}
		// Sisa menghitung tahanan aktif (B-1888): Check yang mengabaikan
		// reservasi permintaan berjalan meloloskan permintaan berikutnya
		// melewati pagu yang sama yang Tahan jaga.
		sisa := b.LimitUSD - b.SpentUSD - e.totalTahanTerkunci(b.ID, sekarang)
		if !b.Enabled || b.ActionOnExceed != policy.ActionBlock || sisa > 0 {
			return
		}
		if v.Budget == nil || sisa < sisaPemblokir {
			v.Blocked, v.Budget = true, b
			sisaPemblokir = sisa
		}
	}

	for _, b := range e.global {
		periksa(b)
	}
	for _, t := range targets {
		if t.Scope == policy.ScopeGlobal || t.ID == "" {
			continue
		}
		for _, b := range e.perCakupan[t.Scope][t.ID] {
			periksa(b)
		}
	}
	return v
}

// CheckTarget memeriksa HANYA anggaran bercakupan persis target ini,
// tanpa anggaran global dan tanpa cakupan lain (BE-19).
//
// Dipakai penyaringan kandidat (Guard.ProviderAnggaranHabis /
// AnggaranModelHabis): pertanyaan di sana adalah "apakah anggaran
// provider/model INI habis", bukan "apakah permintaan ini boleh lewat".
// Memakai Check di sana mewarisi blokir global — anggaran global yang
// habis menyisihkan SETIAP kandidat dan permintaan gagal 503
// no_provider_for_model, padahal penolakan yang benar (402 dari
// PeriksaAnggaran di gerbang utama) tidak pernah tercapai dan log
// menyalahkan anggaran provider yang tidak bersalah.
func (e *Enforcer) CheckTarget(ctx context.Context, target policy.Target) Verdict {
	e.muat(ctx)

	e.mu.RLock()
	defer e.mu.RUnlock()

	var v Verdict
	if target.Scope == policy.ScopeGlobal || target.ID == "" {
		return v
	}
	var sisaPemblokir upstream.USD
	sekarang := e.now()
	for _, b := range e.perCakupan[target.Scope][target.ID] {
		if b.ShouldAlertThreshold() || b.ShouldAlertExceeded() {
			v.Alerts = append(v.Alerts, b)
		}
		// Sama seperti Check: tahanan aktif ikut mengurangi sisa
		// (B-1888), tanpa mewarisi anggaran global (BE-19).
		sisa := b.LimitUSD - b.SpentUSD - e.totalTahanTerkunci(b.ID, sekarang)
		if !b.Enabled || b.ActionOnExceed != policy.ActionBlock || sisa > 0 {
			continue
		}
		if v.Budget == nil || sisa < sisaPemblokir {
			v.Blocked, v.Budget = true, b
			sisaPemblokir = sisa
		}
	}
	return v
}

// Tahan memeriksa anggaran DAN menahan estimasi biaya permintaan ini dalam
// satu langkah atomik.
//
// Check saja tidak cukup untuk lalu lintas bersamaan (audit3 V-AB-16):
// pemeriksaan bersifat pra-permintaan atas spent yang dicatat pasca-bayar,
// jadi sepuluh permintaan paralel membaca sisa yang sama, semuanya lolos, dan
// pagu terlampaui sebesar konkurensinya (terbukti 6,3×). Tahan menutup celah
// itu dengan RESERVASI: permintaan yang lolos mengunci estimasi biayanya pada
// setiap anggaran blokir yang berlaku, dan pemeriksaan berikutnya menghitung
// spent + tahanan aktif sebagai pemakaian. Keputusan dan pemasangan tahanan
// berjalan di bawah satu kunci tulis — memeriksa lalu menahan dalam dua
// langkah terpisah akan membuka kembali celah yang sama.
//
// Nilai kembalian kedua adalah PELEPAS reservasi (B-1888): pemanggil
// wajib memanggilnya di akhir permintaan, sesudah pencatatan usage
// mendarat. Tanpa pelepas, spent yang sudah tercatat dan tahanannya
// terhitung dua kali sampai TTL gugur — phantom lockout sampai 10
// menit pada anggaran kecil. Pelepas selalu non-nil (no-op bila tidak
// ada tahanan terpasang), aman dipanggil berulang, dan hanya menghapus
// entri ber-id reservasinya sendiri. TTL tetap jaring pengaman
// kebocoran untuk permintaan yang mati sebelum pelepas terpanggil.
//
// dedupeTarget membuang target yang (Scope, ID)-nya identik dengan
// entri sebelumnya — kemunculan pertama menang (B-1289).
func dedupeTarget(targets []policy.Target) []policy.Target {
	if len(targets) < 2 {
		return targets
	}
	terlihat := make(map[policy.Target]struct{}, len(targets))
	out := make([]policy.Target, 0, len(targets))
	for _, t := range targets {
		if _, ada := terlihat[t]; ada {
			continue
		}
		terlihat[t] = struct{}{}
		out = append(out, t)
	}
	return out
}

// jumlah <= 0 berarti pemanggil tidak punya estimasi (mis. pemetaan belum
// dihargai — yang memang menagih nol): jawabannya persis Check, tanpa tahanan.
func (e *Enforcer) Tahan(ctx context.Context, targets []policy.Target, jumlah upstream.USD) (Verdict, func()) {
	return e.tahanInternal(ctx, targets, jumlah, true)
}

// TahanTarget adalah Tahan untuk SATU cakupan persis, tanpa anggaran
// global — pasangan CheckTarget (BE-19) untuk penyaringan kandidat
// provider (B-1888): reservasi utama permintaan sudah menahan cakupan
// global, menahannya lagi per provider akan menghitung estimasi yang
// sama berkali-kali pada pagu global.
func (e *Enforcer) TahanTarget(ctx context.Context, target policy.Target, jumlah upstream.USD) (Verdict, func()) {
	if jumlah <= 0 {
		return e.CheckTarget(ctx, target), func() {}
	}
	return e.tahanInternal(ctx, []policy.Target{target}, jumlah, false)
}

func (e *Enforcer) tahanInternal(ctx context.Context, targets []policy.Target, jumlah upstream.USD, sertakanGlobal bool) (Verdict, func()) {
	// Target terduplikasi dideduplikasi lebih dulu (B-1289): entri
	// yang sama dua kali menjalankan periksa dua kali atas anggaran
	// yang sama — tahanan terpasang ganda dan Alerts berduplikat.
	// Pemanggil produksi saat ini selalu unik, tetapi Enforcer tidak
	// boleh bergantung pada kedisiplinan pemanggil untuk kebenaran
	// hitungannya. Deduplikasi di pintu masuk ini juga menutup jalur
	// delegasi Check di bawah.
	targets = dedupeTarget(targets)
	if jumlah <= 0 {
		return e.Check(ctx, targets), func() {}
	}
	e.muat(ctx)

	e.mu.Lock()
	defer e.mu.Unlock()

	sekarang := e.now()
	e.sapuTahanTerkunci(sekarang)

	var (
		v             Verdict
		sisaPemblokir upstream.USD
		berlaku       []*policy.Budget
	)
	v.Estimasi = jumlah
	periksa := func(b *policy.Budget) {
		berlaku = append(berlaku, b)
		if b.ShouldAlertThreshold() || b.ShouldAlertExceeded() {
			v.Alerts = append(v.Alerts, b)
		}
		if !b.Enabled || b.ActionOnExceed != policy.ActionBlock {
			return
		}
		sisa := b.LimitUSD - b.SpentUSD - e.totalTahanTerkunci(b.ID, sekarang)
		if sisa < jumlah && (v.Budget == nil || sisa < sisaPemblokir) {
			v.Blocked, v.Budget = true, b
			sisaPemblokir = sisa
		}
	}
	if sertakanGlobal {
		for _, b := range e.global {
			periksa(b)
		}
	}
	for _, t := range targets {
		if t.Scope == policy.ScopeGlobal || t.ID == "" {
			continue
		}
		for _, b := range e.perCakupan[t.Scope][t.ID] {
			periksa(b)
		}
	}
	if v.Blocked {
		return v, func() {}
	}

	e.seqTahan++
	id := e.seqTahan
	t := tahanan{id: id, jumlah: jumlah, sampai: sekarang.Add(e.ttlTahan)}
	var terpasang []string
	for _, b := range berlaku {
		if !b.Enabled || b.ActionOnExceed != policy.ActionBlock {
			continue
		}
		if e.tahan == nil {
			e.tahan = make(map[string][]tahanan)
		}
		e.tahan[b.ID] = append(e.tahan[b.ID], t)
		terpasang = append(terpasang, b.ID)
	}
	var sekali sync.Once
	pelepas := func() {
		sekali.Do(func() {
			e.mu.Lock()
			defer e.mu.Unlock()
			for _, budgetID := range terpasang {
				daftar := e.tahan[budgetID]
				sisa := daftar[:0]
				for _, x := range daftar {
					if x.id != id {
						sisa = append(sisa, x)
					}
				}
				if len(sisa) == 0 {
					delete(e.tahan, budgetID)
				} else {
					e.tahan[budgetID] = sisa
				}
			}
		})
	}
	return v, pelepas
}

// sapuTahanTerkunci membuang tahanan yang sudah kedaluwarsa. Pemanggil WAJIB
// memegang e.mu (tulis).
func (e *Enforcer) sapuTahanTerkunci(sekarang time.Time) {
	for id, daftar := range e.tahan {
		hidup := daftar[:0]
		for _, t := range daftar {
			if t.sampai.After(sekarang) {
				hidup = append(hidup, t)
			}
		}
		if len(hidup) == 0 {
			delete(e.tahan, id)
		} else {
			e.tahan[id] = hidup
		}
	}
}

// totalTahanTerkunci menjumlahkan tahanan yang masih hidup untuk satu
// anggaran. Pemanggil WAJIB memegang e.mu dan sudah menyapu.
func (e *Enforcer) totalTahanTerkunci(id string, sekarang time.Time) upstream.USD {
	var total upstream.USD
	for _, t := range e.tahan[id] {
		if t.sampai.After(sekarang) {
			total += t.jumlah
		}
	}
	return total
}

// Announce menandai anggaran yang melewati ambang atau batas sebagai sudah diberitahukan,
// mencatat peringatan ke log, serta memproduksi webhook event budget.threshold dan budget.exceeded.
//
// Penandaan terpisah di database (alerted_at untuk ambang, exceeded_alerted_at untuk batas)
// memastikan event budget.exceeded tetap terkirim saat anggaran habis, walaupun peringatan
// budget.threshold telah terkirim sebelumnya saat menyentuh 80%.
//
// Kegagalannya tidak boleh menggagalkan permintaan. Dan kegagalan enqueue
// sesaat tidak boleh lagi menghilangkan notifikasi selamanya (B-1286):
// penanda yang sudah diklaim dibatalkan lewat batalkanKlaim, sehingga
// kesempatan berikutnya menerbitkan ulang.
//
// Nilai kembalinya adalah jumlah anggaran yang pengumumannya BENAR-BENAR
// diterbitkan panggilan ini (B-1288): anggaran yang kalah balapan
// penandaan dari instance lain, atau yang enqueue-nya gagal dan
// klaimnya dibatalkan, tidak ikut terhitung — angka ini dicatat
// pemanggil sebagai "diterbitkan", jadi ia tidak boleh melebihkan
// kenyataan.
func (e *Enforcer) Announce(ctx context.Context, budgets []*policy.Budget) int {
	if e == nil || e.source == nil {
		return 0
	}
	terbit := 0
	for _, b := range budgets {
		diumumkan := false
		// 1. Periksa dan kirim peringatan ambang batas (budget.threshold)
		if b.ShouldAlertThreshold() {
			diumumkan = e.umumkanAmbang(ctx, b)
		} else if b.ShouldAlertExceeded() && b.AlertedAt == nil && b.AlertThresholdPct > 0 {
			// Ambang TERLOMPAT (B-107): satu request bisa membawa spent dari
			// bawah ambang langsung melewati batas (biaya per request lebih
			// besar daripada lebar jendela ambang), sehingga pada setiap
			// pemeriksaan ShouldAlertThreshold sudah false — ia mensyaratkan
			// spent BELUM terlampaui. Tanpa cabang ini peringatan ambangnya
			// hilang permanen: alerted_at tidak pernah terisi dan anggaran
			// warn tampak tidak pernah memperingatkan sama sekali, padahal
			// ambangnya jelas terlewati. Ambang yang terlewati tetap
			// diumumkan — terlambat, bersamaan dengan pengumuman
			// terlampauinya, tetapi tepat satu kali seperti rancangannya.
			diumumkan = e.umumkanAmbang(ctx, b)
		}

		// 2. Periksa dan kirim peringatan batas anggaran terlampaui (budget.exceeded)
		if b.ShouldAlertExceeded() {
			pertama, err := e.source.MarkExceededAlerted(ctx, b.ID)
			if err != nil {
				e.logger.WarnContext(ctx, "penandaan peringatan batas terlampaui anggaran gagal",
					"anggaran", b.Name, "error", err)
			} else if pertama {
				e.logger.WarnContext(ctx, "anggaran terlampaui",
					"anggaran", b.Name,
					"cakupan", b.Scope,
					"periode", b.Period,
					"terpakai_usd", b.SpentUSD.String(),
					"batas_usd", b.LimitUSD.String(),
					"tindakan", b.ActionOnExceed)

				if e.enqueuer != nil {
					payload := map[string]any{
						"budget_id":   b.ID,
						"budget_name": b.Name,
						"scope":       b.Scope,
						"scope_id":    b.ScopeID,
						"spent_usd":   b.SpentUSD.Decimal(),
						"limit_usd":   b.LimitUSD.Decimal(),
						"timestamp":   time.Now().UTC().Format(time.RFC3339),
						"event":       "budget.exceeded",
						"action":      b.ActionOnExceed,
					}
					if _, err := e.enqueuer.Enqueue(ctx, "budget.exceeded", payload); err != nil {
						e.logger.WarnContext(ctx, "gagal memasukkan notifikasi budget.exceeded ke antrean webhook",
							"anggaran", b.Name, "error", err)
						e.batalkanKlaim(ctx, b, e.source.UnmarkExceededAlerted)
					} else {
						diumumkan = true
					}
				} else {
					// Tanpa enqueuer, baris log peringatan di atas adalah
					// pengumumannya — klaim yang menang berarti terbit.
					diumumkan = true
				}
			}
		}
		if diumumkan {
			terbit++
		}
	}
	// Salinan di memori dibatalkan agar pembacaan berikutnya memuat status alerted_at
	// dan exceeded_alerted_at terbaru dari database.
	e.invalidateSalinan()
	return terbit
}

// SapuPengumuman mengumumkan semua anggaran aktif yang sudah melewati ambang
// atau batasnya tetapi belum diberitahukan, dan mengembalikan jumlah
// anggaran yang pengumumannya benar-benar diterbitkan sapuan ini (B-1288 —
// bukan jumlah yang sekadar dinilai; pekerja pencatat mencatat angka ini
// sebagai "diterbitkan").
//
// Inilah penutup celah B-1256: sebelum ini satu-satunya pemanggil Announce
// adalah pra-cek permintaan pada Guard, jadi pelampauan yang terjadi pada
// permintaan TERAKHIR sebelum gateway sepi tidak pernah diumumkan — tidak
// ada permintaan berikutnya yang memicunya, alerted_at kekal NULL dan
// webhook budget.* tidak pernah terkirim. Sapuan ini dimuat ulang paksa dari
// sumber (bukan dari salinan TTL), menilai SEMUA anggaran aktif lintas
// cakupan, dan menyerahkan sisanya ke Announce yang penandaannya bersyarat
// — memanggilnya berulang atau bersamaan dengan pengumuman dari Guard aman.
//
// Dipanggil berkala oleh worker.BudgetAnnounceJob; kegagalan memuat dicatat
// muat sebagai cache negatif dan sapuan berikutnya mencoba lagi.
func (e *Enforcer) SapuPengumuman(ctx context.Context) int {
	if e == nil || e.source == nil {
		return 0
	}
	e.invalidateSalinan()
	e.muat(ctx)

	e.mu.RLock()
	var perlu []*policy.Budget
	kumpulkan := func(b *policy.Budget) {
		if b.ShouldAlertThreshold() || b.ShouldAlertExceeded() {
			perlu = append(perlu, b)
		}
	}
	for _, b := range e.global {
		kumpulkan(b)
	}
	for _, per := range e.perCakupan {
		for _, daftar := range per {
			for _, b := range daftar {
				kumpulkan(b)
			}
		}
	}
	e.mu.RUnlock()

	if len(perlu) == 0 {
		return 0
	}
	return e.Announce(ctx, perlu)
}

// umumkanAmbang menandai dan mengumumkan SATU peringatan ambang anggaran:
// penanda alerted_at di database, baris log peringatan, dan event webhook
// budget.threshold. Penandaan bersyarat di repo (hanya yang pertama yang
// menandai yang mengumumkan), jadi memanggilnya berulang aman. Nilai
// kembalinya melaporkan apakah pengumuman benar-benar diterbitkan:
// klaim penandaan menang DAN (tidak ada enqueuer, atau enqueue berhasil);
// enqueue yang gagal membatalkan klaim (B-1286) dan berarti belum terbit.
func (e *Enforcer) umumkanAmbang(ctx context.Context, b *policy.Budget) bool {
	pertama, err := e.source.MarkThresholdAlerted(ctx, b.ID)
	if err != nil {
		e.logger.WarnContext(ctx, "penandaan peringatan ambang anggaran gagal",
			"anggaran", b.Name, "error", err)
		return false
	}
	if !pertama {
		return false
	}
	e.logger.WarnContext(ctx, "anggaran melewati ambang peringatan",
		"anggaran", b.Name,
		"cakupan", b.Scope,
		"periode", b.Period,
		"ambang_persen", b.AlertThresholdPct,
		"terpakai_usd", b.SpentUSD.String(),
		"batas_usd", b.LimitUSD.String())

	if e.enqueuer != nil {
		payload := map[string]any{
			"budget_id":     b.ID,
			"budget_name":   b.Name,
			"scope":         b.Scope,
			"scope_id":      b.ScopeID,
			"spent_usd":     b.SpentUSD.Decimal(),
			"limit_usd":     b.LimitUSD.Decimal(),
			"timestamp":     time.Now().UTC().Format(time.RFC3339),
			"event":         "budget.threshold",
			"threshold_pct": b.AlertThresholdPct,
		}
		if _, err := e.enqueuer.Enqueue(ctx, "budget.threshold", payload); err != nil {
			e.logger.WarnContext(ctx, "gagal memasukkan notifikasi budget.threshold ke antrean webhook",
				"anggaran", b.Name, "error", err)
			e.batalkanKlaim(ctx, b, e.source.UnmarkThresholdAlerted)
			return false
		}
	}
	return true
}

// batalkanKlaim membatalkan penanda peringatan yang baru saja diklaim
// pengumum ini tetapi webhook-nya gagal masuk antrean (B-1286). Penanda
// adalah klaim tepat-satu-kali: mempertahankannya sesudah penerbitan
// gagal berarti pengumuman hilang permanen — ShouldAlert* tidak pernah
// benar lagi dan sapuan B-1256 tidak punya apa pun untuk diterbitkan
// ulang. Membatalkannya menyerahkan penerbitan ke kesempatan berikutnya
// (sapuan berkala atau pemeriksaan Guard), dengan risiko sebaliknya yang
// jauh lebih kecil: satu webhook ganda hanya bila proses mati di antara
// enqueue yang sebenarnya berhasil dan pembatalan ini — dan enqueue yang
// menjawab galat memang tidak menjanjikan apa pun.
//
// Kegagalan pembatalan dicatat sebagai peringatan tersendiri: itulah satu
// keadaan di mana pengumuman tetap bisa hilang, dan operator harus bisa
// melihatnya di log, bukan menebaknya.
func (e *Enforcer) batalkanKlaim(ctx context.Context, b *policy.Budget, batal func(context.Context, string) (bool, error)) {
	if _, err := batal(ctx, b.ID); err != nil {
		e.logger.WarnContext(ctx, "pembatalan penanda peringatan anggaran gagal; pengumuman berisiko hilang permanen",
			"anggaran", b.Name, "error", err)
	}
}

// Remaining mengembalikan sisa anggaran paling sedikit di antara yang berlaku, dan apakah
// ada anggaran yang berlaku sama sekali.
//
// Status (triage B-005): saat ini TIDAK dipanggil jalur produksi — dashboard
// menghitung sisa per anggaran dari baris repo (policy.Budget.Remaining),
// bukan dari salinan memori Enforcer. Method ini dipertahankan sebagai API
// baca yang teruji atas salinan yang sama dengan yang dipakai penegakan
// (Check/Tahan), untuk pemanggil yang membutuhkan sisa gabungan tanpa query
// baru; klaim lama bahwa ia dipakai pencatat usage dan dashboard sudah
// tidak benar dan dihapus.
func (e *Enforcer) Remaining(ctx context.Context, targets []policy.Target) (upstream.USD, bool) {
	e.muat(ctx)

	e.mu.RLock()
	defer e.mu.RUnlock()

	var (
		sisa upstream.USD
		ada  bool
	)
	catat := func(b *policy.Budget) {
		r := b.Remaining()
		if !ada || r < sisa {
			sisa, ada = r, true
		}
	}
	for _, b := range e.global {
		catat(b)
	}
	for _, t := range targets {
		if t.Scope == policy.ScopeGlobal || t.ID == "" {
			continue
		}
		for _, b := range e.perCakupan[t.Scope][t.ID] {
			catat(b)
		}
	}
	return sisa, ada
}

// tenggatMuatKebijakan membatasi satu query pemuatan ulang kebijakan, dan
// jedaGagalMuat adalah umur cache negatif sesudah kegagalan (audit3 V-LN-11).
const (
	tenggatMuatKebijakan = 5 * time.Second
	jedaGagalMuat        = 5 * time.Second
)

// muat memuat ulang salinan bila sudah kedaluwarsa.
//
// Kegagalan pembacaan mempertahankan salinan lama. Dua perbaikan atas pola
// lama (audit3 V-LN-11): (1) querynya memakai context LEPAS dari pemanggil
// pertama dengan tenggat sendiri — dulu ctx request pemanggil pertama
// dipakai di bawah mutex global, jadi disconnect satu pemuat membatalkan
// pemuatan bagi semua yang mengantre, dan query yang macet menyeret seluruh
// request gateway; (2) kegagalan dicatat sebagai cache negatif berumur
// jedaGagalMuat — dulu waktu muat sengaja tidak diperbarui sehingga SETIAP
// request berikutnya mengantre di mutex dan mengulang query yang sama ke
// database yang sedang sakit. Jedanya pendek supaya pemulihan tetap cepat.
func (e *Enforcer) muat(ctx context.Context) {
	if e.source == nil {
		return
	}

	e.mu.RLock()
	segar := !e.dimuat.IsZero() && e.now().Sub(e.dimuat) < e.ttl
	e.mu.RUnlock()
	if segar {
		return
	}

	// Hanya satu goroutine memuat ulang; yang lain menunggu lalu memakai
	// hasilnya, dengan pemeriksaan ulang karena pemuat pertama mungkin sudah
	// menyegarkan salinan selagi yang lain antre.
	e.pemuatan.Lock()
	defer e.pemuatan.Unlock()

	e.mu.RLock()
	segar = !e.dimuat.IsZero() && e.now().Sub(e.dimuat) < e.ttl
	baruGagal := !e.gagalMuat.IsZero() && e.now().Sub(e.gagalMuat) < jedaGagalMuat
	e.mu.RUnlock()
	if segar || baruGagal {
		return
	}

	qctx, batal := context.WithTimeout(context.WithoutCancel(ctx), tenggatMuatKebijakan)
	defer batal()
	rows, err := e.source.ActiveBudgets(qctx)
	if err != nil {
		e.mu.Lock()
		e.gagalMuat = e.now()
		e.mu.Unlock()
		e.logger.WarnContext(ctx, "anggaran gagal dibaca, memakai salinan sebelumnya", "error", err)
		return
	}

	var global []*policy.Budget
	perCakupan := make(map[string]map[string][]*policy.Budget)
	for _, b := range rows {
		if b.Scope == policy.ScopeGlobal {
			global = append(global, b)
			continue
		}
		per, ok := perCakupan[b.Scope]
		if !ok {
			per = make(map[string][]*policy.Budget)
			perCakupan[b.Scope] = per
		}
		per[b.ScopeID] = append(per[b.ScopeID], b)
	}

	e.mu.Lock()
	e.global, e.perCakupan, e.dimuat = global, perCakupan, e.now()
	e.gagalMuat = time.Time{}
	e.mu.Unlock()
}
