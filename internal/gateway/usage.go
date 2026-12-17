// Berkas ini menghubungkan jalur permintaan /v1 dengan pencatat pemakaian: mengumpulkan
// fakta satu permintaan sambil permintaan itu berjalan, lalu menyerahkannya satu kali di
// akhir.
//
// # Kenapa fakta dikumpulkan di satu objek, bukan dicatat di setiap titik keluar
//
// Handler di paket ini punya belasan titik keluar — body cacat, model tak dikenal, batas
// laju, anggaran, penyaring konten, semua kandidat gagal, aliran terputus di tengah — dan
// setiap titik itu berarti satu permintaan yang harus muncul di log. Memanggil pencatat di
// setiap titik berarti satu titik yang lupa memanggilnya adalah satu jenis kegagalan yang
// TIDAK PERNAH muncul di dashboard, dan tidak ada yang menyadarinya karena yang hilang
// adalah baris yang seharusnya ada.
//
// Karena itu pencatatannya lewat defer di satu tempat per handler, dan status HTTP-nya
// tidak dikumpulkan dari titik-titik itu melainkan dibaca dari respons yang BENAR-BENAR
// tertulis. Titik keluar baru ikut tercatat tanpa harus diingat.
//
// # Kenapa envelope error dibaca ulang dari respons
//
// Kode dan pesan error yang dicatat adalah kode dan pesan yang DITERIMA KLIEN, dibaca dari
// body yang tertulis. Dua sebabnya: penyelidikan keluhan selalu dimulai dari kode yang
// dilihat pengguna, dan envelope itu sudah pasti bersih karena ia memang dikirim keluar.
// Menyusun ulang klasifikasi di sisi pencatat berarti dua tempat memutuskan hal yang sama
// lalu bisa berbeda.
package gateway

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"github.com/NexGen-X/Route-X/internal/apikey"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/observability"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/router"
	"github.com/NexGen-X/Route-X/internal/usage"
	"github.com/NexGen-X/Route-X/internal/webhooks"
)

// UsageSink menerima catatan hasil satu permintaan. Dipenuhi *usage.Recorder.
//
// Antarmuka, bukan tipe konkret, karena handler harus bisa diuji tanpa database — dan
// karena satu-satunya hal yang dibutuhkan paket ini dari pencatat adalah "terima ini".
type UsageSink interface {
	Record(ctx context.Context, ev usage.Event)
}

// maxTangkapBadan membatasi jumlah byte badan error yang ditahan untuk dibaca ulang.
//
// Envelope error kami paling panjang beberapa ratus byte; batas ini longgar dan ada supaya
// respons error yang tidak terduga besar tidak ikut disalin ke memori pada setiap
// kegagalan.
const maxTangkapBadan = 4 << 10

// pencatatRespons membaca status dan envelope error dari respons yang benar-benar tertulis.
//
// Membungkus, bukan menebak: status yang dilaporkan handler dan status yang benar-benar
// terkirim bisa berbeda, dan yang harus masuk log adalah yang kedua.
type pencatatRespons struct {
	http.ResponseWriter

	status  int
	bytes   int64
	ditulis bool

	tangkap bool
	badan   []byte

	// muatan adalah tangkapan badan respons untuk penyimpanan payload
	// (B-1250): byte yang benar-benar tertulis ke klien, dibatasi
	// traffic.MaxPayloadBytes. Terpisah dari tangkapan envelope di atas —
	// envelope dibaca untuk klasifikasi error pada log, muatan disimpan
	// untuk inspector Requests. muatanTerpotong menandai badan yang lebih
	// besar daripada batas tangkap.
	muatan          []byte
	muatanTerpotong bool
}

// WriteHeader mencatat status pertama yang dikirim.
func (p *pencatatRespons) WriteHeader(status int) {
	// Respons informasional boleh dikirim berulang dan bukan penutup header.
	if status >= 100 && status < 200 {
		p.ResponseWriter.WriteHeader(status)
		return
	}
	if p.ditulis {
		return
	}
	p.status, p.ditulis = status, true
	// Badan untuk ENVELOPE hanya ditangkap untuk kegagalan berbentuk JSON, yaitu
	// envelope error kami sendiri: klasifikasi error pada log tidak butuh jawaban
	// model, dan menyalinnya di jalur ini hanya demi envelope adalah biaya tanpa
	// guna. Tangkapan payload untuk inspector (muatan, di Write) adalah fitur
	// terpisah dengan batas dan retensinya sendiri (B-1250).
	p.tangkap = status >= 400 && strings.HasPrefix(p.Header().Get("Content-Type"), "application/json")
	p.ResponseWriter.WriteHeader(status)
}

// Write meneruskan penulisan sambil menghitung byte dan menangkap envelope error.
func (p *pencatatRespons) Write(b []byte) (int, error) {
	if !p.ditulis {
		// net/http mengirim 200 sendiri bila handler menulis body tanpa WriteHeader.
		p.status, p.ditulis = http.StatusOK, true
	}
	if p.tangkap && len(p.badan) < maxTangkapBadan {
		p.badan = append(p.badan, b[:min(len(b), maxTangkapBadan-len(p.badan))]...)
	}
	// Tangkapan payload (B-1250): salin sampai batas simpan, tandai bila lebih.
	if sisa := traffic.MaxPayloadBytes - len(p.muatan); sisa > 0 {
		p.muatan = append(p.muatan, b[:min(len(b), sisa)]...)
		if len(b) > sisa {
			p.muatanTerpotong = true
		}
	} else if len(b) > 0 {
		p.muatanTerpotong = true
	}
	n, err := p.ResponseWriter.Write(b)
	p.bytes += int64(n)
	return n, err
}

// Unwrap membuat http.ResponseController menemukan Flush, SetReadDeadline, dan
// SetWriteDeadline di writer di bawah.
//
// WAJIB ada: tanpa ini httpx.PrepareSSE tidak bisa melepas tenggat baca dan tulis, dan
// setiap respons streaming mati pada detik READ_TIMEOUT.
func (p *pencatatRespons) Unwrap() http.ResponseWriter { return p.ResponseWriter }

// envelope membaca kode dan pesan dari badan error yang tertangkap.
func (p *pencatatRespons) envelope() (kode, pesan string) {
	if len(p.badan) == 0 {
		return "", ""
	}
	var out httpx.ErrorResponse
	if err := json.Unmarshal(p.badan, &out); err != nil {
		// Badan terpotong batas penangkapan, atau bukan envelope kami. Tidak ada yang bisa
		// dibaca, dan itu bukan alasan menggagalkan pencatatan.
		return "", ""
	}
	if out.Error.Code != nil {
		kode = *out.Error.Code
	}
	return kode, out.Error.Message
}

// tipeKesalahan memetakan kode envelope menjadi kategori kegagalan yang STABIL.
//
// Kategori inilah yang diagregasi rollup dan dashboard, jadi ejaannya bagian dari kontrak
// data — bukan teks yang bisa diperbaiki sewaktu-waktu. Kode envelope dipakai sebagai kunci
// karena kode itu sendiri sudah stabil (klien mencocokkannya), sementara pesannya tidak.
//
// Kegagalan upstream TIDAK lewat peta ini: kategorinya diambil langsung dari
// providers.Error.Kind, karena satu kode envelope seperti "upstream_error" mewakili
// beberapa kategori sekaligus (network, server, stream_aborted) dan memetakannya balik
// akan kehilangan justru perbedaan yang dipakai untuk mengukur tingkat timeout.
var tipeKesalahan = map[string]string{
	CodeContentFilter:  "content_filter",
	CodePayloadTooBig:  "payload_too_large",
	CodeBudgetExceeded: "budget",
	// Penolakan estimasi anggaran (B-1251) satu kategori dengan anggaran habis:
	// yang berbeda sebab blokirnya, bukan keluarganya.
	CodeBudgetEstimateExceeds: "budget",
	CodeRateLimited:           "rate_limit",

	"model_not_found":          "model_not_found",
	"model_disabled":           "model_disabled",
	"model_not_allowed":        "permission",
	"provider_not_allowed":     "permission",
	"embeddings_not_supported": "invalid_request",
	"no_provider_for_model":    "no_provider",
	"provider_disabled":        "no_provider",
	"streaming_not_supported":  "invalid_request",
	"tools_not_supported":      "invalid_request",
	"context_length_exceeded":  "invalid_request",

	httpx.CodeInvalidRequest:   "invalid_request",
	httpx.CodeInvalidAPIKey:    "auth",
	httpx.CodeNotFound:         "not_found",
	httpx.CodeMethodNotAllowed: "invalid_request",
	httpx.CodeInternalError:    "internal",
}

// tipeKesalahanLain adalah kategori untuk kegagalan yang kodenya belum ada di peta.
//
// Bukan string kosong: kolom error_type yang NULL pada baris berstatus 4xx atau 5xx tidak
// bisa dibedakan dari baris yang berhasil, dan "gateway" setidaknya menyatakan bahwa
// penolakannya datang dari sini, bukan dari upstream. Status di baris yang sama yang
// menjelaskan sisanya.
const tipeKesalahanLain = "gateway"

// peristiwaKebijakan memetakan kode envelope ke jenis peristiwa timeline.
//
// Hanya penolakan kebijakan yang punya padanan di request_events. Penolakan lain sudah
// sepenuhnya terjelaskan oleh baris requests-nya sendiri, dan menambahkan peristiwa timeline
// untuknya hanya menggandakan informasi yang sama.
var peristiwaKebijakan = map[string]string{
	CodeContentFilter:  traffic.EventContentBlocked,
	CodeBudgetExceeded: traffic.EventBudgetExceeded,
	// Sebab blokir yang berbeda, peristiwa timeline yang sama: dari sisi
	// riwayat permintaan keduanya adalah penolakan anggaran (B-1251).
	CodeBudgetEstimateExceeds: traffic.EventBudgetExceeded,
	CodeRateLimited:           traffic.EventRateLimited,
}

// jejak mengumpulkan fakta satu permintaan /v1 sambil permintaan itu berjalan.
//
// Diisi bertahap karena faktanya memang baru ada bertahap: model setelah alias
// diselesaikan, provider setelah rute dipilih, token setelah jawaban selesai. Yang TIDAK
// dikumpulkan bertahap adalah status HTTP — itu dibaca dari respons yang benar-benar
// tertulis, sehingga titik keluar yang baru tidak perlu diingat.
type jejak struct {
	sink UsageSink
	// webhooks adalah produser event request.completed/request.failed;
	// nil berarti event siklus permintaan tidak diproduksi.
	webhooks webhooks.EnqueueSink
	logger   *slog.Logger
	w        *pencatatRespons

	mulai    time.Time
	method   string
	endpoint string
	ip       netip.Addr
	ua       string

	requested string
	modelID   string
	modelName string
	stream    bool

	// badanMinta adalah body request mentah yang benar-benar dibaca handler,
	// dipasang lewat pasangBadan untuk payload tersimpan (B-1250). Nil berarti
	// body tidak pernah dibaca (permintaan ditolak sebelumnya) dan permintaan
	// ini tidak menghasilkan baris payload — endpoint payload menjawab 404
	// dan UI menampilkannya sebagai "tidak disimpan", keadaan yang jujur.
	badanMinta []byte
	// headerMinta adalah header request yang SUDAH disaring lewat
	// traffic.SaringHeader sejak jejak dibuat (syarat DATA-004).
	headerMinta json.RawMessage

	principal *apikey.Principal
	targets   []policy.Target

	strategi string
	rule     *routingRingkas
	kandidat []*upstream.RouteCandidate

	attempts []Attempt
	menang   *upstream.RouteCandidate

	// cacheHit menandai request terjawab dari response cache (B-116
	// butir 7): selesai() menambahkannya sebagai peristiwa timeline
	// cache_hit karena tidak ada percobaan upstream yang bisa dicatat.
	cacheHit bool

	// finishAsing menyimpan finish reason upstream yang berada di luar
	// kosakata kanonik dan terpaksa dilipat permukaan Anthropic menjadi
	// end_turn (B-248): selesai() mencatatnya sebagai peristiwa timeline
	// finish_reason_unknown supaya sebab berhenti yang sebenarnya tidak
	// hilang hanya karena kosakata klien tertutup.
	finishAsing string

	// finishHilang menandai upstream yang tidak menyebut finish reason
	// sama sekali (GW03/B-1963): permukaan Anthropic melaporkannya
	// sebagai stop_reason null, dan selesai() mencatatnya sebagai
	// peristiwa timeline finish_reason_unknown yang sama.
	finishHilang bool

	pemakaian providers.Usage
	// sumberUsage adalah penanda sumber usage (usage.SumberUsage*,
	// Fase 45 P1-a) yang dipasang bersama pemakaian oleh
	// pasangPemakaian. Kosong berarti TIDAK dipasang: baris
	// requests-nya NULL — keadaan jujur untuk permintaan yang tidak
	// pernah melewati finalisasi pemakaian (gagal sebelum eksekusi)
	// dan untuk cache HIT, yang angka entrinya tidak menyimpan
	// sumber asalnya sehingga mengklaim upstream/lantai untuk HIT
	// berarti mengarang provenance.
	sumberUsage string
	ttft        time.Duration
	hulu        time.Duration

	// kind adalah kategori kegagalan yang sudah diketahui pasti, yaitu kegagalan upstream
	// yang klasifikasinya datang dari providers.Error. Kosong berarti kategorinya
	// disimpulkan dari envelope error yang tertulis.
	kind string

	// kindStatus dan kindKode adalah status dan kode HTTP yang setara
	// dengan kind menurut pemetaan httpUntuk (B-1271). Dipakai selesai()
	// untuk mencatat kegagalan tengah-aliran — yang header 200-nya sudah
	// terkirim — dengan status yang menandai kegagalan.
	kindStatus int
	kindKode   string

	// kodePenolakan adalah kode mesin penolakan yang envelope-nya
	// sengaja tidak membawa kode di kawat (permukaan Anthropic, BE-09
	// issue #49). Dipasang penulis penolakan lewat pasangKodeKesalahan
	// dan dipakai selesai() hanya bila pembacaan envelope tidak
	// menghasilkan kode.
	kodePenolakan string
}

// routingRingkas adalah bagian aturan routing yang ikut dicatat.
type routingRingkas struct {
	id   string
	name string
}

// mulaiJejak membuat jejak baru dan writer yang mencatat responsnya.
//
// Pemanggil WAJIB memakai writer yang dikembalikan, bukan writer aslinya: writer itulah
// yang tahu status dan envelope apa yang benar-benar terkirim.
//
// Waktu mulainya diambil di sini, yaitu saat handler dijalankan — beberapa mikrodetik
// setelah server menerima permintaan. Selisih itu tidak diukur karena middleware log yang
// memegang waktu masuk tidak membaginya, dan mikrodetik tidak mengubah satu pun angka pada
// skala latensi panggilan model.
func (h *Handlers) mulaiJejak(w http.ResponseWriter, r *http.Request) (*jejak, http.ResponseWriter) {
	pw := &pencatatRespons{ResponseWriter: w}
	ip, _ := httpx.ClientIPFrom(r.Context())
	j := &jejak{
		sink:     h.usage,
		webhooks: h.webhooks,
		logger:   h.logger,
		w:        pw,
		mulai:    time.Now(),
		method:   r.Method,
		endpoint: r.URL.Path,
		ip:       ip,
		ua:       r.UserAgent(),
		// Header ditangkap + disaring di sini, sebelum handler berjalan:
		// bentuk simpannya harus sudah bebas kredensial sejak awal (DATA-004).
		headerMinta: traffic.SaringHeader(r.Header),
	}
	return j, pw
}

// pasangBadan mencatat body request mentah untuk payload tersimpan (B-1250).
//
// Dipanggil handler tepat sesudah bacaBody berhasil: yang disimpan adalah byte
// yang benar-benar dibaca gateway dari klien, bukan susunan ulang dari struct
// hasil urai — inspector harus menunjukkan apa yang sesungguhnya dikirim.
func (j *jejak) pasangBadan(body []byte) {
	j.badanMinta = body
}

// pasangDiminta mencatat nama model yang dikirim klien.
//
// Dipasang sebelum resolusi, supaya permintaan ke model yang tidak dikenal pun tercatat
// dengan nama yang diminta — dan justru baris itulah yang dicari orang ketika kliennya
// menerima 404.
func (j *jejak) pasangDiminta(nama string) {
	if j != nil {
		j.requested = nama
	}
}

// pasangStream mencatat nilai stream yang DIMINTA klien, seawal yang
// diketahui (B-1268).
//
// Sebelumnya j.stream hanya dipasang pasangKeputusan di akhir persiapan,
// sehingga setiap penolakan sebelum titik itu — validasi body, model tak
// dikenal, izin, kebijakan, kandidat — tercatat stream=f walau klien
// mengirim stream=true. Bukti kampanye H26: penolakan validasi Responses
// atas request stream=true tercatat stream=f, dan kueri forensik
// berbasis stream melewatkannya. Nilai yang dicatat selalu yang diminta
// klien, bukan yang akhirnya dilayani.
func (j *jejak) pasangStream(stream bool) {
	if j != nil {
		j.stream = stream
	}
}

// streamDimintaDariBody membaca field "stream" dari body mentah tanpa
// menerjemahkan seluruh permintaan (B-1268). Dipakai saat penguraian
// penuh gagal validasi — ketiga permukaan (chat, messages, responses)
// menamai field-nya sama — supaya penolakan itu tetap mencatat stream
// yang diminta klien. Body yang bukan JSON sah menghasilkan false:
// tidak ada nilai yang bisa diklaim dari body yang rusak.
func streamDimintaDariBody(body []byte) bool {
	var kerangka struct {
		Stream bool `json:"stream"`
	}
	if err := json.Unmarshal(body, &kerangka); err != nil {
		return false
	}
	return kerangka.Stream
}

// pasangModel mencatat model kanonik hasil resolusi.
func (j *jejak) pasangModel(m *upstream.Model) {
	if j == nil || m == nil {
		return
	}
	j.modelID, j.modelName = m.ID, m.ModelID
}

// pasangKebijakan mencatat pemilik kuota dan cakupan kebijakannya.
//
// targets-nya harus daftar yang SAMA dengan yang dipakai menggerbangi permintaan, karena
// daftar itu juga yang menentukan anggaran mana yang pemakaiannya dinaikkan. Daftar yang
// disusun dua kali adalah daftar yang bisa berbeda.
func (j *jejak) pasangKebijakan(p *apikey.Principal, targets []policy.Target) {
	if j == nil {
		return
	}
	j.principal, j.targets = p, targets
}

// pasangKeputusan mencatat hasil routing: strategi, aturan, dan kandidat berurut.
//
// Strategi bawaan dicatat eksplisit ketika tidak ada aturan yang cocok, bukan dibiarkan
// kosong. Kolom yang kosong akan dibaca sebagai "tidak ada strategi", padahal permintaan
// itu memang dirutekan — dengan strategi prioritas — dan itu jawaban yang dicari operator
// saat bertanya kenapa permintaannya tidak mengikuti aturan yang baru ia buat.
func (j *jejak) pasangKeputusan(d routerDecision, stream bool) {
	if j == nil {
		return
	}
	j.strategi, j.kandidat, j.stream = string(router.StrategyPriority), d.Candidates, stream
	if d.Rule != nil {
		if d.Rule.Strategy.Valid() {
			j.strategi = string(d.Rule.Strategy)
		}
		// Aturan combo: urutan gabungan yang benar-benar dicoba diatur
		// strategi PIPELINE (OrderCandidates menerima Rule.Pipeline.Strategy),
		// sedangkan strategi aturan hanya berperan memilih kandidat jangkar.
		// Mencatat strategi aturan untuk combo membuat baris requests
		// menyatakan strategi yang tidak mengatur permintaan itu (B-185).
		if d.Rule.Combo() && d.Rule.Pipeline.Strategy.Valid() {
			j.strategi = string(d.Rule.Pipeline.Strategy)
		}
		j.rule = &routingRingkas{id: d.Rule.ID, name: d.Rule.Name}
	}
}

// routerDecision adalah alias supaya tanda tangan di atas tetap terbaca sebaris.
type routerDecision = router.Decision

// pasangPercobaan mencatat jejak percobaan dan kandidat yang menang.
func (j *jejak) pasangPercobaan(att []Attempt, menang *upstream.RouteCandidate) {
	if j == nil {
		return
	}
	j.attempts, j.menang = att, menang
	j.hulu = 0
	for _, a := range att {
		// Kandidat yang dilewati tidak pernah dihubungi, jadi ia tidak menghabiskan waktu
		// hulu sama sekali — memasukkan durasinya akan menghitung waktu yang tidak ada.
		if a.SkipReason == "" {
			j.hulu += a.Duration
		}
	}
}

// tambahPercobaan menambahkan jejak percobaan susulan (fallback tier2) tanpa
// menghapus jejak tier1.
//
// Menimpa di sini berarti timeline request_events hanya berisi tier2 sementara
// log catatRute mencatat tier1 — dua sumber yang tidak bisa dipertemukan saat
// operator menyelidiki kegagalan. Kandidat pemenang diperbarui bila ada, dan
// waktu hulu diakumulasi dengan aturan yang sama seperti pasangPercobaan.
func (j *jejak) tambahPercobaan(att []Attempt, menang *upstream.RouteCandidate) {
	if j == nil {
		return
	}
	j.attempts = append(j.attempts, att...)
	if menang != nil {
		j.menang = menang
	}
	for _, a := range att {
		if a.SkipReason == "" {
			j.hulu += a.Duration
		}
	}
}

// tambahHulu menambah waktu yang dihabiskan menunggu upstream di luar percobaan.
//
// Diperlukan untuk streaming: durasi percobaan hanya mencakup PEMBUKAAN aliran, sementara
// sisa waktu upstream dihabiskan membaca potongan. Tanpa penambahan ini, waktu hulu satu
// respons streaming tercatat beberapa milidetik untuk aliran yang berjalan setengah menit.
func (j *jejak) tambahHulu(d time.Duration) {
	if j != nil && d > 0 {
		j.hulu += d
	}
}

// pasangPemakaian mencatat token final satu permintaan beserta
// penanda sumbernya (Fase 45, P1-a).
//
// sumber WAJIB hasil penghitungan di titik penerapan lantai
// (terapkanLantaiPemakaian / lantaiPemakaianEmbeddings mengembalikan
// penandanya bersama angka final), atau usage.SumberUsageUpstream
// eksplisit bila angka datang langsung dari upstream tanpa lantai.
// Sumber kosong berarti penanda sengaja TIDAK dipasang (kolom
// requests.usage_source NULL): itu pilihan pemanggil cache HIT —
// request-nya tidak menghubungi upstream dan entrinya tidak
// menyimpan sumber angka asalnya.
func (j *jejak) pasangPemakaian(u providers.Usage, sumber string) {
	if j != nil {
		j.pemakaian = u
		j.sumberUsage = sumber
	}
}

// tandaiTTFT mencatat waktu potongan konten pertama diteruskan ke klien.
//
// Diukur DI SINI, bukan di adapter, dan bukan pada potongan pertama apa pun. Dua alasannya
// terpisah:
//
//   - Di lapisan ini, karena yang diukur adalah waktu sampai pengguna melihat sesuatu, dan
//     itu baru terjadi setelah byte-nya benar-benar melewati penulisan dan flush. Potongan
//     yang sudah diterima adapter tetapi tertahan di buffer belum dilihat siapa pun.
//   - Pada potongan KONTEN, karena aliran berdialek OpenAI dibuka dengan potongan yang
//     hanya membawa peran ("delta": {"role": "assistant"}). Potongan itu datang sebelum
//     token pertama dihasilkan, dan memakainya akan melaporkan TTFT yang jauh lebih cepat
//     daripada yang dialami pengguna — persis arah kesalahan yang paling menyenangkan untuk
//     dilihat dan paling menyesatkan untuk dipercaya.
//
// Hanya pemanggilan PERTAMA yang berlaku.
func (j *jejak) tandaiTTFT() {
	if j != nil && j.ttft == 0 {
		j.ttft = time.Since(j.mulai)
	}
}

// pasangKegagalanUpstream mencatat kategori kegagalan dari klasifikasi upstream.
//
// Kategori dari sini menang atas kategori yang disimpulkan dari envelope: satu kode
// envelope seperti "upstream_error" mewakili beberapa kategori sekaligus, dan yang dipakai
// mengukur tingkat timeout adalah kategori aslinya.
//
// Selain kategorinya, status dan kode HTTP yang setara menurut httpUntuk
// ikut disimpan (B-1271): bila kegagalan ini terjadi di tengah aliran
// yang header 200-nya sudah terkirim, selesai() mencatat status setara
// itu supaya barisnya tetap tertandai sebagai kegagalan. Fungsi ini
// hanya dipanggil pada kegagalan terminal (sesudah executor
// menyelesaikan retry/failover, atau aliran yang memang sudah tidak
// bisa dialihkan), jadi kind yang terpasang tidak pernah menggambarkan
// percobaan yang kemudian berhasil.
func (j *jejak) pasangKegagalanUpstream(e *providers.Error) {
	if j == nil || e == nil || e.Kind == "" {
		return
	}
	j.kind = string(e.Kind)
	j.kindStatus, _, j.kindKode, _ = httpUntuk(e)
}

// selesai menyerahkan catatan permintaan ini ke pencatat pemakaian.
//
// Dipanggil lewat defer, sekali per permintaan, apa pun jalan keluarnya. Tidak pernah
// mengembalikan error dan tidak pernah memblokir: pada titik ini jawaban sudah terkirim,
// dan tidak ada yang bisa diperbaiki dengan menggagalkan apa pun.
// bentukSimpanPayload mengubah byte mentah menjadi bentuk yang diterima kolom
// jsonb: JSON yang sah disimpan apa adanya; non-JSON (mis. aliran SSE)
// disimpan sebagai string JSON, yang dirender UI apa adanya. Pemotongan
// mengikuti traffic.MaxPayloadBytes dan dilaporkan lewat nilai kedua.
func bentukSimpanPayload(b []byte) (json.RawMessage, bool) {
	terpotong := false
	if len(b) > traffic.MaxPayloadBytes {
		b = b[:traffic.MaxPayloadBytes]
		terpotong = true
	}
	if len(b) == 0 {
		return nil, terpotong
	}
	if json.Valid(b) {
		return json.RawMessage(b), terpotong
	}
	s, err := json.Marshal(string(b))
	if err != nil {
		return nil, terpotong
	}
	return json.RawMessage(s), terpotong
}

// bangunPayload menyusun payload tersimpan dari tangkapan jejak (B-1250).
//
// Hanya dipanggil bila body request benar-benar dibaca (badanMinta terpasang).
// Header respons dibaca dari writer jejak pada saat selesai — header yang
// benar-benar terkirim ke klien — dan disaring lewat filter yang sama.
func (j *jejak) bangunPayload() *traffic.Payload {
	reqBody, reqPotong := bentukSimpanPayload(j.badanMinta)
	resBody, resPotong := bentukSimpanPayload(j.w.muatan)
	p := &traffic.Payload{
		RequestHeaders:  j.headerMinta,
		RequestBody:     reqBody,
		ResponseHeaders: traffic.SaringHeader(j.w.Header()),
		ResponseBody:    resBody,
		Truncated:       reqPotong || resPotong || j.w.muatanTerpotong,
	}
	p.SizeBytes = len(p.RequestHeaders) + len(p.RequestBody) +
		len(p.ResponseHeaders) + len(p.ResponseBody)
	return p
}

func (j *jejak) selesai(ctx context.Context) {
	if j == nil || j.sink == nil {
		return
	}

	// Panic yang sedang mengurai tumpukan harus terlihat di sini (audit3
	// V-GW-48): defer inilah satu-satunya titik yang pasti berjalan pada
	// jalur itu, dan middleware Recover — yang menjawab 500 ke klien —
	// menulis ke writer DI LUAR pencatat respons jejak, jadi tanpa
	// pemeriksaan ini panic terbaca sebagai "tidak satu byte pun tertulis"
	// dan tercatat 499 canceled, berlawanan dengan yang diterima klien.
	// Panic diteruskan lagi sesudah mencatat: memulihkannya di sini akan
	// mencuri tugas Recover dan mengubah perilaku koneksi.
	panik := recover()
	if panik != nil {
		defer func() { panic(panik) }()
	}

	status := j.w.status
	kode, pesan := j.w.envelope()
	switch {
	case panik != nil && !j.w.ditulis:
		// Recover akan menulis 500; catatan harus mengatakan hal yang sama.
		status = http.StatusInternalServerError
		kode, pesan = httpx.CodeInternalError, ""
	case panik != nil:
		// Panic di tengah respons yang sudah mulai terkirim: status yang
		// terkirim tidak berubah, tetapi kegagalannya internal, bukan sukses.
		kode, pesan = httpx.CodeInternalError, ""
	case !j.w.ditulis:
		// Tidak satu byte pun tertulis. Satu-satunya cara ini terjadi adalah klien menutup
		// koneksi sebelum jawaban dimulai; 499 dari konvensi nginx menyatakan itu tanpa
		// menaikkan tingkat kesalahan gateway atas hal yang bukan kesalahannya.
		status = statusClientClosed
	}

	// B-1271: aliran yang terputus di tengah sudah mengirim header 200,
	// tetapi permintaannya GAGAL — status yang dicatat harus
	// mengatakannya. Sebelumnya baris ini tercatat 200 + error_type,
	// sehingga kueri forensik berbasis status (status >= 400, apalagi
	// >= 500) melewatkannya dan tingkat kegagalan tampak lebih rendah
	// dari kenyataan. Yang dicatat adalah status setara kegagalannya
	// menurut httpUntuk — pemetaan yang sama dengan yang diterima
	// klien pada jalur non-stream (stream_aborted -> 502
	// upstream_error, persis yang dicatat biner lama di permukaan
	// Responses). error_type tetap kind terinci lewat tipeKesalahan.
	// Pembatalan oleh klien dikecualikan: itu bukan kegagalan, dan
	// jalur tak-tertulisnya sudah tercatat 499 di atas.
	//
	// Penimpaan ini HANYA untuk catatan (ev di bawah). Payload webhook
	// tetap membawa status yang benar-benar terkirim (kontrak B-246),
	// jadi statusTerkirim disimpan sebelum ditimpa.
	// BE-09 (issue #49): envelope Anthropic memang tidak membawa kode
	// mesin (kontrak dialek yang terkunci uji B-799), jadi pembacaan
	// envelope di atas selalu kosong untuk penolakan /v1/messages dan
	// error_type-nya runtuh ke kategori umum + event kebijakan hilang.
	// Kode yang disimpan penulis penolakan di jejak mengisi kekosongan
	// itu — kawat tidak berubah, catatan menjadi setara permukaan lain.
	if kode == "" {
		kode = j.kodePenolakan
	}

	statusTerkirim := status
	if status < 400 && j.kindStatus >= 400 && j.kind != string(providers.ErrKindCanceled) {
		status = j.kindStatus
		if kode == "" {
			kode = j.kindKode
		}
	}

	ev := usage.Event{
		RequestID: observability.RequestIDFrom(ctx),
		Method:    j.method,
		Endpoint:  j.endpoint,

		APIKeyID:   j.principal.ID(),
		APIKeyName: namaKey(j.principal),
		UserID:     j.principal.OwnerUserID(),

		RequestedModel: j.requested,
		ModelID:        j.modelID,
		ModelName:      j.modelName,

		StatusCode:   status,
		ErrorType:    j.tipeKesalahan(status, kode),
		ErrorCode:    kode,
		ErrorMessage: pesan,

		Stream: j.stream,

		// Penanda HIT diteruskan eksplisit (B-188): pencatat memaksa biaya
		// nol untuk event ini walau kandidat pemenang terpasang.
		CacheHit: j.cacheHit,

		InputTokens:                j.pemakaian.InputTokens,
		CachedInputTokens:          j.pemakaian.CachedInputTokens,
		CacheCreationInputTokens:   j.pemakaian.CacheCreationInputTokens,
		CacheCreation1hInputTokens: j.pemakaian.CacheCreation1hInputTokens,
		CacheCreation5mInputTokens: j.pemakaian.CacheCreation5mInputTokens,
		OutputTokens:               j.pemakaian.OutputTokens,
		ReasoningTokens:            j.pemakaian.ReasoningTokens,
		TotalTokens:                j.pemakaian.TotalTokens,
		UsageSource:                j.sumberUsage,

		// Saat permintaan selesai: penagihan menagih harga yang berlaku pada
		// saat ini, bukan harga saat pencatat memproses antrean (audit3 V-AB-09).
		TerjadiPada: time.Now(),

		Latency:         time.Since(j.mulai),
		TTFT:            j.ttft,
		UpstreamLatency: j.hulu,

		RoutingStrategy: j.strategi,
		Routing:         j.routing(),
		Attempts:        percobaanPemakaian(j.attempts),
		Notes:           j.catatan(kode, pesan),
		Targets:         j.targets,

		ClientIP:  j.ip,
		UserAgent: j.ua,
	}
	ev.RetryCount, ev.FailoverCount = hitungUlangDanAlih(j.attempts)

	// Payload tersimpan (B-1250): hanya untuk permintaan yang badannya
	// benar-benar dibaca — permintaan yang ditolak sebelum itu tidak punya
	// body untuk disimpan, dan mengarangnya berarti berbohong ke inspector.
	if j.badanMinta != nil {
		ev.Payload = j.bangunPayload()
	}

	if j.menang != nil {
		ev.ProviderID = j.menang.ProviderID
		ev.ProviderName = j.menang.ProviderName
		ev.ProviderModelID = j.menang.ProviderModelID
		ev.UpstreamModel = j.menang.UpstreamModelName
	} else if att := percobaanTerakhirYangDicoba(j.attempts); att != nil {
		// Tidak ada pemenang karena semua percobaan gagal: atribusikan baris ke
		// percobaan terakhir yang benar-benar menghubungi upstream (turunan
		// B-161). Tanpa ini baris kegagalan — mis. 400 validasi skema — tercatat
		// dengan provider/model KOSONG padahal percobaannya jelas milik provider
		// mana, dan operator kehilangan jejak atribusi dari dashboard. Rincian
		// per-percobaan tetap tersedia utuh pada ev.Attempts.
		ev.ProviderID = att.ProviderID
		ev.ProviderName = att.ProviderName
		ev.ProviderModelID = att.ProviderModelID
		ev.UpstreamModel = att.UpstreamModel
	}

	j.sink.Record(ctx, ev)

	// Produser event request.completed / request.failed (audit3 V-WH-08):
	// kedua event ini sebelumnya boleh dilanggani tetapi tidak punya produser
	// sama sekali — 39 request sukses dan banyak yang gagal pada verifikasi
	// live menghasilkan nol delivery. Konteks dilepas dari pembatalan klien:
	// notifikasi tidak boleh mati hanya karena klien menutup koneksi lebih
	// dulu (justru request yang terputus termasuk yang perlu dilaporkan).
	if j.webhooks != nil {
		// Kegagalan mid-stream TERKIRIM berstatus 200 dengan ErrorType
		// terisi (B-172): status terkirim saja tidak cukup untuk memilih
		// event, karena konsumen webhook akan menerima "completed" untuk
		// aliran yang tidak pernah diterima klien utuh (B-246). Sinyal
		// yang sama yang dipakai agregasi — ErrorType tidak kosong
		// berarti gagal — menentukan event di sini. Payload membawa
		// status TERKIRIM (statusTerkirim), bukan status tercatat
		// B-1271: kontrak payload adalah apa yang dialami klien.
		gagal := statusTerkirim >= 400 || ev.ErrorType != ""
		event := "request.completed"
		if gagal {
			event = "request.failed"
		}
		payload := map[string]any{
			"event":        event,
			"request_id":   ev.RequestID,
			"endpoint":     j.endpoint,
			"method":       j.method,
			"model":        j.modelName,
			"requested":    j.requested,
			"status_code":  statusTerkirim,
			"stream":       j.stream,
			"total_tokens": ev.TotalTokens,
			"duration_ms":  ev.Latency.Milliseconds(),
			"timestamp":    time.Now().UTC().Format(time.RFC3339),
		}
		if gagal {
			if kode != "" {
				payload["error_code"] = kode
			}
			if ev.ErrorType != "" {
				payload["error_type"] = ev.ErrorType
			}
		}
		if _, err := j.webhooks.Enqueue(context.WithoutCancel(ctx), event, payload); err != nil {
			j.logger.WarnContext(ctx, "gagal memasukkan event permintaan ke antrean webhook",
				"event", event, "error", err)
		}
	}
}

// tipeKesalahan menentukan kategori kegagalan yang dicatat.
//
// Urutannya: klasifikasi upstream bila ada, lalu peta kode envelope, lalu kategori umum.
// Permintaan yang berhasil TIDAK punya kategori — kecuali satu keadaan: aliran yang
// terputus setelah sebagian terkirim. Klien menerima 200 pada aliran itu (header sudah
// terkirim dan tidak bisa ditarik), tetapi status yang DICATAT adalah status setara
// kegagalannya (B-1271, lihat selesai()), dan kategorinya di sini mempertahankan kind
// terincinya — keduanya bersama menjadikan kegagalan itu bisa dihitung, lewat status
// maupun lewat "error_type is not null".
func (j *jejak) tipeKesalahan(status int, kode string) string {
	if j.kind != "" {
		return j.kind
	}
	if status < 400 {
		return ""
	}
	if t, ok := tipeKesalahan[kode]; ok {
		return t
	}
	if status == statusClientClosed {
		return string(providers.ErrKindCanceled)
	}
	return tipeKesalahanLain
}

// routing menyusun ringkasan keputusan routing untuk kolom routing_decision.
func (j *jejak) routing() usage.Routing {
	rt := usage.Routing{Strategy: j.strategi}
	if j.rule != nil {
		rt.RuleID, rt.RuleName = j.rule.id, j.rule.name
	}
	if len(j.kandidat) == 0 {
		return rt
	}
	rt.Candidates = make([]usage.RoutingCandidate, 0, len(j.kandidat))
	for i, c := range j.kandidat {
		rt.Candidates = append(rt.Candidates, usage.RoutingCandidate{
			Position:        i + 1,
			ProviderID:      c.ProviderID,
			ProviderName:    c.ProviderName,
			ProviderModelID: c.ProviderModelID,
			UpstreamModel:   c.UpstreamModelName,
			Priority:        c.Priority,
			Weight:          c.Weight,
			Chosen:          j.menang != nil && c.ProviderModelID == j.menang.ProviderModelID,
		})
	}
	return rt
}

// tandaiCacheHit menandai jejak ini terjawab dari response cache.
func (j *jejak) tandaiCacheHit() {
	if j != nil {
		j.cacheHit = true
	}
}

// tandaiGagalTulis mencatat bahwa penulisan jawaban akhir ke klien
// GAGAL (B-459): koneksi putus tepat pada Write terakhir permukaan
// non-streaming. Status yang terkirim tetap 200 (header sudah
// terkirim sebelum body gagal ditulis) tetapi kategorinya menjadi
// canceled — pola yang sama dengan kegagalan mid-stream B-172 —
// sehingga peristiwa pemakaian ber-ErrorType dan webhook siklusnya
// request.failed, bukan request.completed. Sebelumnya ketujuh
// permukaan non-streaming menelan error Write ini, jadi pengiriman
// yang gagal tercatat sebagai sukses penuh. Kategori upstream yang
// sudah terpasang tidak ditimpa: penanda ini hanya mengisi yang
// kosong.
func (j *jejak) tandaiGagalTulis() {
	if j != nil && j.kind == "" {
		j.kind = string(providers.ErrKindCanceled)
	}
}

// pasangKodeKesalahan menyimpan kode mesin penolakan yang tidak ikut
// tertulis di envelope respons (permukaan Anthropic) supaya selesai()
// mencatat error_code yang sama dengan permukaan OpenAI (BE-09).
func (j *jejak) pasangKodeKesalahan(kode string) {
	if j != nil && kode != "" {
		j.kodePenolakan = kode
	}
}

// pasangFinishAsing mencatat finish reason di luar kosakata kanonik
// yang dilipat menjadi end_turn di permukaan Anthropic (B-248). Nilai
// kosong bukan keasingan — itu finishHilang (GW03/B-1963), dicatat
// lewat pasangFinishHilang.
func (j *jejak) pasangFinishAsing(fr string) {
	if j != nil && fr != "" {
		j.finishAsing = fr
	}
}

// pasangFinishHilang mencatat upstream yang tidak menyebut finish
// reason sama sekali (GW03/B-1963), supaya stop_reason null yang
// dilaporkan ke klien Anthropic punya asal yang terlihat operator.
func (j *jejak) pasangFinishHilang() {
	if j != nil {
		j.finishHilang = true
	}
}

// catatan menyusun peristiwa timeline yang bukan percobaan upstream.
func (j *jejak) catatan(kode, pesan string) []usage.Note {
	var notes []usage.Note
	if j.cacheHit {
		notes = append(notes, usage.Note{
			Kind:    traffic.EventCacheHit,
			Message: "respons dilayani dari response cache (cache HIT); tidak ada panggilan upstream untuk request ini",
		})
	}
	if j.finishAsing != "" {
		notes = append(notes, usage.Note{
			Kind:    traffic.EventFinishReasonUnknown,
			Message: "upstream berhenti dengan finish reason di luar kosakata kanonik: " + j.finishAsing + "; permukaan Anthropic melaporkannya sebagai end_turn",
		})
	}
	if j.finishHilang {
		notes = append(notes, usage.Note{
			Kind:    traffic.EventFinishReasonUnknown,
			Message: "upstream tidak menyebut finish reason; permukaan Anthropic melaporkannya sebagai stop_reason null",
		})
	}
	if kind, ok := peristiwaKebijakan[kode]; ok {
		notes = append(notes, usage.Note{Kind: kind, Message: pesan})
	}
	return notes
}

// percobaanPemakaian menerjemahkan jejak percobaan ke bentuk yang dipakai pencatat.
//
// Penerjemahan, bukan pemakaian tipe yang sama, supaya paket usage tidak perlu bergantung
// pada paket ini — arah ketergantungannya sebaliknya.
func percobaanPemakaian(att []Attempt) []usage.Attempt {
	if len(att) == 0 {
		return nil
	}
	out := make([]usage.Attempt, 0, len(att))
	for _, a := range att {
		u := usage.Attempt{
			ProviderID:    a.ProviderID,
			ProviderName:  a.ProviderName,
			UpstreamModel: a.UpstreamModel,
			Nth:           a.Nth,
			Duration:      a.Duration,
			BreakerState:  string(a.BreakerState),
			SkipReason:    a.SkipReason,
		}
		if a.Err != nil {
			u.ErrorKind = string(a.Err.Kind)
			// Message dari providers.Error SUDAH disaring — itu kontrak tipe itu — jadi ia
			// aman masuk database dan aman dibaca operator.
			u.ErrorMessage = a.Err.Message
			u.StatusCode = a.Err.StatusCode
		}
		out = append(out, u)
	}
	return out
}

// percobaanTerakhirYangDicoba mengembalikan percobaan terakhir yang benar-benar
// menghubungi upstream — bukan yang dilewati pemutus arus atau batas konkurensi
// (SkipReason terisi, upstream tidak pernah dihubungi). Dipakai untuk atribusi baris
// permintaan yang gagal total; nil bila tidak ada percobaan nyata sama sekali
// (mis. resolusi model gagal sebelum routing), dan pada keadaan itu baris memang
// tidak punya provider untuk diatribusikan.
func percobaanTerakhirYangDicoba(att []Attempt) *Attempt {
	for i := len(att) - 1; i >= 0; i-- {
		if att[i].SkipReason == "" && att[i].ProviderID != "" {
			return &att[i]
		}
	}
	return nil
}

// hitungUlangDanAlih menghitung jumlah percobaan ulang dan perpindahan kandidat.
//
// Pembedanya ProviderModelID, bukan ProviderID: pemetaan model-provider adalah satuan yang
// benar-benar dicoba, dan itulah yang berpindah saat failover.
//
// Kandidat yang DILEWATI ikut dihitung sebagai perpindahan. Itu disengaja: pemutus arus
// yang terbuka membuat permintaan pindah ke provider berikutnya, dan bagi pembaca dashboard
// itu perpindahan yang sama nyatanya dengan perpindahan karena kegagalan.
func hitungUlangDanAlih(att []Attempt) (ulang, alih int) {
	var sebelum string
	for i, a := range att {
		switch {
		case i == 0:
		case a.ProviderModelID != sebelum:
			alih++
		default:
			ulang++
		}
		sebelum = a.ProviderModelID
	}
	return ulang, alih
}

// namaKey mengambil nama API key untuk cuplikan di log request.
//
// Nama, bukan nilai key: keys.Key tidak pernah memuat nilainya, dan yang berguna di
// dashboard adalah nama yang diberi operator.
func namaKey(p *apikey.Principal) string {
	if p == nil || p.Key == nil {
		return ""
	}
	return p.Key.Name
}
