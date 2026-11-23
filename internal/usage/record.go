package usage

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/observability"
	"github.com/NexGen-X/Route-X/internal/providers"
)

// Rentang status yang bisa disimpan kolom requests.status_code, dijaga constraint
// requests_status_range.
//
// Ada di satu tempat karena dipakai dua kali: sekali untuk menjepit nilainya, sekali untuk
// memutuskan apakah penjepitan itu perlu dilaporkan. Kalau angkanya ditulis dua kali, salah
// satu bisa berubah sendiri dan penjepitan berjalan tanpa ada yang tahu.
const (
	statusMin = 100
	statusMax = 599
)

// statusTerpakai menjepit status ke rentang yang bisa disimpan.
//
// Status di luar rentang hanya bisa berarti ada jalur keluar di gateway yang lupa
// melaporkan statusnya. Dijepit menjadi 500, bukan dibiarkan menggagalkan penyisipan:
// satu baris log yang statusnya salah masih jauh lebih berguna daripada tidak ada baris
// sama sekali — dan pemanggil melaporkannya ke log supaya jalur yang lupa itu bisa dicari.
func statusTerpakai(status int) int {
	if status < statusMin || status > statusMax {
		return 500
	}
	return status
}

// tokenUsage mengubah token bentuk kanonik menjadi bentuk penagihan.
//
// Lewat providers.Usage supaya penjepitan dan pemisahan bagian bersarang hanya ada satu
// salinannya, di TokensFor.
func (ev *Event) tokenUsage() upstream.TokenUsage {
	return TokensFor(providers.Usage{
		InputTokens:                ev.InputTokens,
		CachedInputTokens:          ev.CachedInputTokens,
		CacheCreationInputTokens:   ev.CacheCreationInputTokens,
		CacheCreation1hInputTokens: ev.CacheCreation1hInputTokens,
		CacheCreation5mInputTokens: ev.CacheCreation5mInputTokens,
		OutputTokens:               ev.OutputTokens,
		ReasoningTokens:            ev.ReasoningTokens,
		TotalTokens:                ev.TotalTokens,
	})
}

// record menerjemahkan Event menjadi baris log request.
//
// Field pointer di traffic.Record berarti "tidak diketahui", jadi string kosong menjadi
// NULL — bukan string kosong. Bedanya nyata di dashboard: provider NULL berarti permintaan
// ditolak sebelum satu pun provider terpilih, sementara provider bernama "" adalah baris
// yang tidak bisa dijelaskan.
func (ev *Event) record(biaya upstream.USD, belumBerharga bool) traffic.Record {
	rec := traffic.Record{
		RequestID: ev.RequestID,

		APIKeyID:   nilKosong(ev.APIKeyID),
		APIKeyName: nilKosong(ev.APIKeyName),
		UserID:     nilKosong(ev.UserID),

		Method:         ev.Method,
		Endpoint:       ev.Endpoint,
		RequestedModel: ev.RequestedModel,

		ModelID:       nilKosong(ev.ModelID),
		ModelName:     nilKosong(ev.ModelName),
		ProviderID:    nilKosong(ev.ProviderID),
		ProviderName:  nilKosong(ev.ProviderName),
		UpstreamModel: nilKosong(ev.UpstreamModel),

		StatusCode:   statusTerpakai(ev.StatusCode),
		ErrorType:    nilKosong(ev.ErrorType),
		ErrorCode:    nilKosong(ev.ErrorCode),
		ErrorMessage: nilKosong(ev.ErrorMessage),

		Stream: ev.Stream,

		InputTokens:       max(ev.InputTokens, 0),
		OutputTokens:      max(ev.OutputTokens, 0),
		CachedInputTokens: max(ev.CachedInputTokens, 0),
		ReasoningTokens:   max(ev.ReasoningTokens, 0),
		TotalTokens:       max(ev.TotalTokens, 0),

		// Penanda sumber usage diteruskan hanya bila nilainya salah
		// satu dari dua domain sah; nilai lain menjadi NULL, bukan
		// menggagalkan INSERT oleh CHECK constraint — satu baris log
		// tanpa penanda masih jauh lebih berguna daripada tidak ada
		// baris sama sekali (pola yang sama dengan statusTerpakai).
		UsageSource: nilSumberUsage(ev.UsageSource),

		CostUSD: max(biaya.Units(), 0),
		// Penanda belum berharga (B-190) diteruskan apa adanya dari
		// perhitungan biaya: TRUE berarti cost 0 di atas adalah "tidak
		// ternilai", dan dasbor wajib menampilkannya sebagai UNPRICED.
		Unpriced: belumBerharga,

		LatencyMS:         milidetik(ev.Latency),
		RetryCount:        max(ev.RetryCount, 0),
		FailoverCount:     max(ev.FailoverCount, 0),
		RoutingStrategy:   nilKosong(ev.RoutingStrategy),
		RoutingDecision:   ev.Routing.json(),
		UserAgent:         nilKosong(ev.UserAgent),
		UpstreamLatencyMS: nilNol(milidetik(ev.UpstreamLatency)),
	}

	// TTFT hanya bermakna kalau potongan konten pertama benar-benar terkirim. Nol dicatat
	// sebagai NULL, bukan nol milidetik: "tidak ada token yang pernah sampai" dan "token
	// pertama sampai seketika" adalah dua hal yang berbeda, dan hanya yang kedua boleh ikut
	// menurunkan p95 TTFT.
	if ev.TTFT > 0 {
		rec.TTFTMS = nilNol(milidetik(ev.TTFT))
	}
	if ev.ClientIP.IsValid() {
		ip := ev.ClientIP
		rec.ClientIP = &ip
	}
	return rec
}

// timeline menyusun baris request_events dari jejak percobaan dan catatan kebijakan.
//
// Seq berjalan satu untuk seluruh timeline, bukan per jenis: inspector menampilkannya
// sebagai satu urutan kejadian, dan dua penomoran yang berjalan sendiri-sendiri tidak bisa
// digabung lagi menjadi urutan yang benar.
//
// Setiap percobaan yang sungguh menghubungi upstream didahului attempt_started
// (B-1447), dan perpindahan antar-percobaan yang berurutan menyela sebagai
// retry_scheduled / failover (kindTransisi). Notes TIDAK bisa menyela urutan
// percobaan — ia selalu sesudah seluruh percobaan — jadi kind penyela itu
// dibangun di dalam loop ini, bukan lewat Notes.
func (ev *Event) timeline() []traffic.Event {
	if len(ev.Attempts) == 0 && len(ev.Notes) == 0 {
		return nil
	}
	out := make([]traffic.Event, 0, len(ev.Attempts)+len(ev.Notes))
	seq := 0

	for i, a := range ev.Attempts {
		// Penyela antar-percobaan (B-1447): terbit SEBELUM event milik
		// percobaan tujuan, membawa provider/model tujuan — pola yang
		// sama dengan event failover pada tes repo traffic.
		if i > 0 {
			if kind := kindTransisi(ev.Attempts[i-1], a); kind != "" {
				seq++
				out = append(out, traffic.Event{
					Seq:           seq,
					Kind:          kind,
					ProviderID:    nilKosong(a.ProviderID),
					ProviderName:  nilKosong(a.ProviderName),
					UpstreamModel: nilKosong(a.UpstreamModel),
					Detail:        detailPercobaan(a),
				})
			}
		}

		// attempt_started (B-1447) hanya untuk percobaan yang sungguh
		// menghubungi upstream: percobaan lewatan (SkipReason terisi)
		// tidak pernah menghubungi siapa pun, jadi menerbitkannya
		// untuk lewatan adalah klaim palsu. Ia mendahului event hasil
		// percobaan itu dan membawa provider/model yang sama, tanpa
		// status/latensi — keduanya belum ada saat percobaan dimulai.
		if a.SkipReason == "" {
			seq++
			out = append(out, traffic.Event{
				Seq:           seq,
				Kind:          traffic.EventAttemptStarted,
				ProviderID:    nilKosong(a.ProviderID),
				ProviderName:  nilKosong(a.ProviderName),
				UpstreamModel: nilKosong(a.UpstreamModel),
				Detail:        detailPercobaan(a),
			})
		}

		seq++
		e := traffic.Event{
			Seq:           seq,
			ProviderID:    nilKosong(a.ProviderID),
			ProviderName:  nilKosong(a.ProviderName),
			UpstreamModel: nilKosong(a.UpstreamModel),
			StatusCode:    nilNol(a.StatusCode),
			Detail:        detailPercobaan(a),
		}
		switch {
		case a.SkipReason != "":
			// Jenis lewatan mengikuti sebabnya (kindLewatan): hanya pemutus
			// arus sungguhan yang tercatat circuit_open. Sebelum B-1324
			// semua lewatan dilabeli circuit_open, sehingga inspector
			// menampilkan breaker terbuka untuk provider yang breaker-nya
			// tidak pernah terbuka — dan ErrorKind lewatan ikut terbuang.
			e.Kind = kindLewatan(a)
			e.ErrorMessage = nilKosong(a.SkipReason)
			e.ErrorKind = nilKosong(errKindLewatan(a))
		case a.ErrorKind != "":
			e.Kind = traffic.EventAttemptFailed
			e.ErrorKind = nilKosong(a.ErrorKind)
			e.ErrorMessage = nilKosong(a.ErrorMessage)
			e.LatencyMS = nilNol(milidetik(a.Duration))
		default:
			e.Kind = traffic.EventAttemptSucceeded
			e.LatencyMS = nilNol(milidetik(a.Duration))
		}
		out = append(out, e)
	}

	for _, n := range ev.Notes {
		if n.Kind == "" {
			continue
		}
		seq++
		out = append(out, traffic.Event{
			Seq:          seq,
			Kind:         n.Kind,
			ErrorMessage: nilKosong(n.Message),
			Detail:       json.RawMessage("{}"),
		})
	}
	return out
}

// detailPercobaan menyimpan hal-hal yang tidak punya kolom sendiri di request_events.
//
// Nomor percobaan dan state pemutus arus keduanya diperlukan untuk membaca timeline —
// "percobaan kedua pada provider yang sama" dan "percobaan pertama pada provider
// berikutnya" terlihat identik tanpa keduanya — tetapi tidak cukup sering ditanyakan untuk
// pantas mendapat kolom di tabel yang ditulis pada setiap request.
func detailPercobaan(a Attempt) json.RawMessage {
	d := map[string]any{"attempt": a.Nth}
	if a.BreakerState != "" {
		d["breaker"] = a.BreakerState
	}
	b, err := json.Marshal(d)
	if err != nil {
		return json.RawMessage("{}")
	}
	return b
}

// json menyusun isi kolom routing_decision.
//
// Mengembalikan nil bila tidak ada apa pun yang bisa dijelaskan, sehingga kolomnya memakai
// nilai default '{}' alih-alih menyimpan objek berisi field kosong.
func (rt Routing) json() json.RawMessage {
	if rt.Strategy == "" && rt.RuleID == "" && len(rt.Candidates) == 0 {
		return nil
	}
	b, err := json.Marshal(rt)
	if err != nil {
		return nil
	}
	return b
}

// catatMetrik mencatat metrik satu permintaan.
//
// Label provider dan model berasal dari registry yang dikurasi operator, jadi jumlahnya
// terbatas. RequestedModel milik Event TIDAK BOLEH masuk ke sini: nilainya datang dari
// klien, dan satu klien yang mengirim nama model acak pada setiap permintaan akan
// menghasilkan satu time series baru setiap kali.
func (r *Recorder) catatMetrik(ev Event) {
	m := r.metrics
	if m == nil {
		return
	}

	m.RequestsTotal.WithLabelValues(ev.ProviderName, ev.ModelName,
		observability.StatusLabel(statusTerpakai(ev.StatusCode)), strconv.FormatBool(ev.Stream)).Inc()

	// Durasi, TTFT, dan token hanya dicatat untuk permintaan yang benar-benar sampai ke
	// provider. Permintaan yang ditolak penyaring konten selesai dalam mikrodetik, dan
	// memasukkannya ke histogram yang sama akan menarik seluruh persentil latensi upstream
	// ke bawah — angka yang lalu tidak menggambarkan apa pun.
	if ev.ProviderName != "" {
		m.RequestDuration.WithLabelValues(ev.ProviderName, ev.ModelName).Observe(ev.Latency.Seconds())
		if ev.TTFT > 0 {
			m.TimeToFirstByte.WithLabelValues(ev.ProviderName, ev.ModelName).Observe(ev.TTFT.Seconds())
		}
		// Hanya input dan output, mengikuti label "direction" pada metriknya. Token cache
		// dan token penalaran adalah BAGIAN dari keduanya, jadi menambahkannya sebagai arah
		// tersendiri membuat penjumlahan seluruh arah menghitungnya dua kali.
		if ev.InputTokens > 0 {
			m.TokensTotal.WithLabelValues(ev.ProviderName, ev.ModelName, "input").Add(float64(ev.InputTokens))
		}
		if ev.OutputTokens > 0 {
			m.TokensTotal.WithLabelValues(ev.ProviderName, ev.ModelName, "output").Add(float64(ev.OutputTokens))
		}
	}

	for i, a := range ev.Attempts {
		if a.ErrorKind != "" {
			m.UpstreamFailures.WithLabelValues(a.ProviderName, a.ErrorKind).Inc()
		}
		if i == 0 {
			continue
		}
		sebelum := ev.Attempts[i-1]
		switch {
		case sebelum.ProviderID != a.ProviderID:
			m.FailoversTotal.WithLabelValues(sebelum.ProviderName, a.ProviderName, alasan(sebelum)).Inc()
		case a.Nth > sebelum.Nth && sebelum.ErrorKind != string(providers.ErrKindAuth):
			// Pengecualian yang sama dengan kindTransisi (B-1520):
			// kelanjutan sesudah kegagalan auth hanya bisa lahir dari
			// eksekusi-ulang P1-e, yang BUKAN retry — menghitungnya
			// menggelembungkan angka retry routing yang sebenarnya.
			m.RetriesTotal.WithLabelValues(a.ProviderName, alasan(sebelum)).Inc()
		}
	}
}

// alasan mengembalikan sebab satu percobaan berlanjut, sebagai label metrik yang stabil.
//
// Pengenal Inggris yang tetap, bukan SkipReason apa adanya: SkipReason adalah kalimat untuk
// manusia dan bisa diperbaiki kapan saja, sementara label metrik yang berubah memutus
// seluruh grafik yang memakainya.
func alasan(a Attempt) string {
	switch {
	case a.SkipReason != "":
		// Label lewatan mengikuti sebabnya, sama seperti kind timeline
		// (B-1324): sebelum ini semua lewatan berlabel "circuit_open",
		// termasuk lewatan kuota dan slot yang tidak ada urusannya dengan
		// pemutus arus.
		switch kindLewatan(a) {
		case traffic.EventCircuitOpen:
			return "circuit_open"
		case traffic.EventRateLimited:
			return "rate_limit"
		default:
			return "skipped"
		}
	case a.ErrorKind != "":
		return a.ErrorKind
	default:
		return "none"
	}
}

// kindTransisi menurunkan jenis event penyela antara dua percobaan
// berurutan (B-1447), mengikuti preseden derivasi catatMetrik di berkas
// yang sama: ProviderID berbeda berarti failover; Nth naik pada kandidat
// yang sama berarti retry terjadwal.
//
// Satu pengecualian wajib: kegagalan auth. Eksekusi-ulang P1-e di
// executor (layakEksekusiUlangAuth) melanjutkan kandidat yang sama
// dengan Nth berikutnya sesudah penolakan auth yang refresh
// kredensialnya berhasil — dan ia secara eksplisit BUKAN retry:
// ErrKindAuth memang tidak Retryable(), jadi kelanjutan satu kandidat
// sesudah kegagalan auth hanya bisa lahir dari jalur P1-e itu.
// Melabelinya retry_scheduled akan mengarang penjadwalan ulang yang
// tidak pernah terjadi, jadi pasangan itu tidak menerbitkan penyela
// apa pun (attempt_started percobaan lanjutannya tetap terbit).
func kindTransisi(sebelum, a Attempt) string {
	switch {
	case sebelum.ProviderID != a.ProviderID:
		return traffic.EventFailover
	case a.Nth > sebelum.Nth && sebelum.ErrorKind != string(providers.ErrKindAuth):
		return traffic.EventRetryScheduled
	default:
		return ""
	}
}

// skipReasonPemutusArus adalah SkipReason yang ditulis executor saat kandidat
// dilewati karena pemutus arusnya terbuka (internal/gateway/executor.go).
// Paket usage tidak bisa mengimpor gateway (gateway yang mengimpor usage),
// jadi kalimatnya disalin di sini; ia kalimat untuk manusia yang stabil dan
// kesesuaiannya dikunci tes B-1324 dari kedua sisi sebab.
const skipReasonPemutusArus = "pemutus arus terbuka"

// kindLewatan memetakan satu percobaan lewatan ke jenis event timeline yang
// jujur tentang sebabnya.
//
// Pemutus arus adalah satu-satunya lewatan circuit_open. Lewatan yang
// sebabnya batas laju — kunci kuota per (akun, model), gerbang kuota
// Antigravity yang terbukti habis, slot konkurensi provider penuh — adalah
// rate_limited: dua yang pertama menyebut "kuota" di kalimat alasannya dan
// dua di antaranya membawa ErrorKind rate_limit dari executor. Sisanya
// (hari ini: model kandidat sudah ditolak invalid_request pada permintaan
// yang sama) adalah attempt_skipped — dilewati tanpa pernah dihubungi,
// bukan gagal dan bukan breaker.
func kindLewatan(a Attempt) string {
	switch {
	case a.SkipReason == skipReasonPemutusArus:
		return traffic.EventCircuitOpen
	case a.ErrorKind == "rate_limit" || strings.Contains(a.SkipReason, "kuota"):
		return traffic.EventRateLimited
	default:
		return traffic.EventAttemptSkipped
	}
}

// errKindLewatan adalah ErrorKind yang dicatat untuk satu percobaan lewatan:
// yang dibawa percobaannya sendiri bila ada (tidak boleh terbuang), dan
// untuk lewatan batas laju yang tidak membawanya — gerbang kuota Antigravity
// — diisi "rate_limit" dari jenisnya supaya baris timeline tetap
// mendeskripsikan dirinya sendiri.
func errKindLewatan(a Attempt) string {
	if a.ErrorKind != "" {
		return a.ErrorKind
	}
	if kindLewatan(a) == traffic.EventRateLimited {
		return "rate_limit"
	}
	return ""
}

// nilSumberUsage mengubah penanda sumber usage menjadi pointer kolom:
// hanya dua nilai domain sah yang diteruskan, sisanya (termasuk
// kosong = tidak dipasang) menjadi nil alias NULL di requests.
func nilSumberUsage(s string) *string {
	switch s {
	case SumberUsageUpstream, SumberUsageLantai:
		return &s
	default:
		return nil
	}
}

// nilKosong mengubah string kosong menjadi nil.
func nilKosong(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// nilNol mengubah nol menjadi nil.
func nilNol(n int) *int {
	if n == 0 {
		return nil
	}
	return &n
}

// milidetik membulatkan durasi ke milidetik terdekat, tidak pernah negatif.
//
// Dibulatkan, bukan dipangkas: permintaan 0,6 ms yang tercatat 0 ms membuat seluruh
// permintaan cepat menghilang dari histogram latensi, dan slot pertama histogram menjadi
// tempat sampah yang tidak bisa dibaca.
func milidetik(d time.Duration) int {
	if d <= 0 {
		return 0
	}
	ms := (d + time.Millisecond/2) / time.Millisecond
	return max(int(ms), 0)
}
