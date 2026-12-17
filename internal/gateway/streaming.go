package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/observability"
	"github.com/NexGen-X/Route-X/internal/providers"
)

// Framing SSE. Dibuat di sini, bukan di adapter — lihat catatan providers.StreamEvent.Raw.
var (
	sseAwalan  = []byte("data: ")
	ssePemisah = []byte("\n\n")
	sseSelesai = []byte("data: [DONE]\n\n")
)

// chatMengalir melayani completion streaming.
//
// Urutannya adalah keseluruhan isi fungsi ini: aliran upstream DIBUKA lebih dulu, dan
// PrepareSSE baru dipanggil setelah pembukaan itu berhasil. Kalau dibalik, penolakan
// upstream — 401, 429, model tidak ada — akan sampai ke klien sebagai 200 disusul peristiwa
// error di dalam stream, dan klien OpenAI mana pun akan menganggap itu percakapan yang
// berhenti tanpa sebab. Harganya: klien menunggu tanpa header sampai upstream menjawab,
// yang persis perilaku OpenAI sendiri.
func (h *Handlers) chatMengalir(w http.ResponseWriter, r *http.Request, pr *persiapan, j *jejak) {
	// Response cache TIDAK melayani maupun menyimpan streaming pada tahap
	// awal aktivasi (Batch C1): aliran yang berakhir tanpa [DONE] pernah
	// ter-cache sebagai jawaban lengkap (V-GW-01 laten), dan HIT streaming
	// ber-usage nol hanya menagih taksiran input (V-GW-05 laten). Sampai
	// ada penanda kelengkapan aliran yang bisa diverifikasi, jalur ini
	// selalu ke upstream.
	out := ExecuteStream(h.guard.DenganMemoBatas(r.Context()), h.exec, pr.plan,
		func(ctx context.Context, c *upstream.RouteCandidate) (providers.Stream, error) {
			if perr := h.guard.PeriksaBatasProvider(ctx, c.ProviderID, c.ProviderName); perr != nil {
				return nil, perr
			}
			if perr := h.guard.PeriksaKolomProvider(ctx, c); perr != nil {
				return nil, perr
			}
			p, err := h.adapter(ctx, c)
			if err != nil {
				return nil, err
			}
			return p.ChatCompletionStream(ctx, untukKandidat(pr.req, c))
		})

	h.catatRute(r, pr, out.Attempts, out.Candidate)
	j.pasangPercobaan(out.Attempts, out.Candidate)

	// Jika Tier 1 gagal dan aturan adalah combo routing, otomatis cascade fallback ke tier-tier berikutnya
	if out.Err != nil && !pr.decision.Rule.Combo() {
		// Cascade ini memakai tag [combo:...] di description (jalur lama). Aturan combo
		// pipeline jsonb TIDAK memakainya: kandidatnya sudah mencakup seluruh model
		// resep dalam satu loop bercadangan total, sehingga cascade di sini hanya akan
		// mencoba model-model yang sudah habis anggarannya di loop itu.
		if pipeline := ekstrakComboPipeline(pr.decision.Rule); len(pipeline) > 0 {
			// W-2: Tier 1 gagal permanen — lepas tahanannya sebelum tier
			// fallback mereservasi, agar tidak self-block 402 / tahanan ganda.
			pr.lepasTahan()
			for _, tier := range pipeline {
				tOut, rj := h.cobaTierFallbackMengalir(r.Context(), tier, pr, j)
				switch {
				case rj != nil:
					// Sebelum SSE: penolakan kebijakan masih bisa dijawab sebagai status HTTP.
					rj.Tulis(w, r)
					return
				case tOut != nil:
					h.catatRute(r, pr, tOut.Attempts, tOut.Candidate)
					out = tOut
				}
				if out.Err == nil {
					break
				}
			}
		}
	}

	if out.Err != nil {
		j.pasangKegagalanUpstream(out.Err)
		tulisKegagalan(w, r, out.Err)
		return
	}
	// Waktu hulu satu aliran adalah waktu MEMBUKA ditambah waktu membaca, dan hanya yang
	// pertama tercatat sebagai durasi percobaan. Sisanya ditambahkan lewat defer supaya ia
	// tetap terhitung ketika aliran berakhir karena klien menutup koneksi.
	mulaiAliran := time.Now()
	defer func() { j.tambahHulu(time.Since(mulaiAliran)) }()

	// Close melepas context percobaan sekaligus koneksi upstream. Tanpa ini koneksi
	// menggantung sampai tenggat permintaan, dan pada klien yang berhenti membaca lebih awal
	// — kejadian yang normal di gateway — itu berarti satu koneksi upstream tersangkut untuk
	// setiap permintaan yang dibatalkan.
	defer func() { _ = out.Value.Close() }()

	// Titik tanpa jalan kembali: setelah ini status HTTP terkunci di 200.
	if err := httpx.PrepareSSE(w, r); err != nil {
		h.gagalSiapkanSSE(w, r, j, err)
		return
	}

	rc := http.NewResponseController(w)
	var (
		terkirim int64
		// byteKonten hanya menghitung byte KONTEN (delta teks + delta
		// penalaran + argumen tool), BUKAN byte aliran terbingkai. Lantai
		// taksiran output memakan angka ini: menaksir dari terkirim — yang
		// memuat seluruh envelope JSON chat.completion.chunk per potongan —
		// menggelembungkan taksiran belasan kali lipat (B-167; kontrak
		// terapkanLantaiPemakaian memang mewajibkan byte konten, dan
		// permukaan Anthropic sudah mematuhinya sejak audit3 V-AB-15).
		byteKonten int64
		usage      providers.Usage
		// adaStruktural menandai peristiwa yang membawa konten non-byte:
		// tool call tanpa argumen dan bagian non-teks (gambar) tidak
		// menambah byteKonten tetapi jelas bukan aliran kosong (B-301).
		adaStruktural bool
		// finishTerakhir adalah finish reason terakhir yang dilaporkan
		// aliran; gerbang kekosongan B-301 mengecualikan content_filter.
		finishTerakhir string
	)
	// Pencatatan token dijalankan lewat defer, bukan hanya di jalur selesai-normal: aliran
	// bisa berakhir karena klien menutup koneksi atau upstream terputus di tengah, dan token
	// yang sudah dihasilkan sampai titik itu tetap ditagihkan provider. Melewatkannya berarti
	// klien yang selalu memutus aliran lebih awal tidak pernah memakan kuota tokennya.
	defer func() {
		// Chunk usage final belum tentu tiba saat aliran diputus: tanpa lantai,
		// CatatToken menerima TotalTokens 0 dan langsung return, sehingga token
		// yang sudah terkirim tidak memakan kuota sama sekali. Lantainya
		// menaksir DUA sisi (audit3 V-AB-14): output dari byte KONTEN yang
		// dihasilkan (byteKonten, bukan byte terbingkai — B-167), dan input
		// dari prompt peminta — versi lama hanya menaksir output, jadi token
		// input hilang total pada aliran tanpa chunk usage padahal prompt-nya
		// nyata ditagihkan upstream.
		var sumber string
		usage, sumber = terapkanLantaiPemakaian(pr.req, usage, byteKonten)
		h.guard.CatatToken(r.Context(), pr.principal, pr.targets, int64(usage.TotalTokens))
		h.guard.CatatTokenKolomProvider(r.Context(), out.Candidate, int64(usage.TotalTokens))
		// Token juga diserahkan ke pencatat lewat defer yang sama, dan alasannya sama:
		// aliran bisa berakhir karena klien menutup koneksi atau upstream terputus di
		// tengah, dan token yang sudah dihasilkan sampai titik itu tetap ditagihkan
		// provider. Tanpa ini, setiap aliran yang diputus lebih awal tercatat tanpa biaya.
		j.pasangPemakaian(usage, sumber)
	}()

	for {
		ev, err := out.Value.Recv()
		if err != nil {
			if errors.Is(err, io.EOF) {
				if byteKonten == 0 && !adaStruktural && finishTerakhir != providers.FinishContentFilter {
					// B-301: aliran berakhir tanpa menghasilkan konten
					// sama sekali. Menutupnya sebagai sukses bersih
					// mengarang keberhasilan: klien menerima 200 berisi
					// hanya [DONE], request tercatat sukses, webhook
					// request.completed terkirim — padahal tidak ada
					// jawaban. Ia kegagalan upstream, dilaporkan lewat
					// jalur kegagalan dalam aliran yang sama dengan
					// putus di tengah. Finish content_filter dikecualikan
					// (kekosongannya sah, sejajar B-261/B-298), begitu
					// pula konten struktural tanpa byte (tool call,
					// bagian non-teks).
					h.kegagalanDalamAliran(r, w, rc, &providers.Error{
						Kind:    providers.ErrKindServer,
						Message: "upstream menutup aliran tanpa menghasilkan konten",
					}, terkirim, j)
					return
				}
				h.tutupAliran(r, w, rc)
				return
			}
			// Kegagalan setelah header terkirim hanya bisa dilaporkan di dalam stream.
			h.kegagalanDalamAliran(r, w, rc, err, terkirim, j)
			return
		}
		if ev.Usage != nil {
			// Chunk penutup membawa jumlah token final. Ditimpa, bukan dijumlahkan: provider
			// mengirim total, dan menjumlahkan beberapa laporan total akan menagih berkali-kali.
			usage = *ev.Usage
		}
		if len(ev.Parts) > 0 || len(ev.ToolCalls) > 0 {
			adaStruktural = true
		}
		if ev.FinishReason != "" {
			finishTerakhir = ev.FinishReason
		}
		// Konten yang dihasilkan peristiwa ini dihitung untuk lantai
		// taksiran, SEBELUM saringan Raw di bawah: peristiwa kanonik tanpa
		// Raw (tidak diteruskan ke klien) tetap keluaran yang dihasilkan
		// upstream. Delta penalaran ikut dihitung — pada permukaan ini ia
		// diteruskan ke klien dan ditagih upstream sebagai token keluaran,
		// sama seperti permukaan Anthropic yang sejak B-324 merendernya
		// sebagai blok thinking (lihat anthropicChatMengalir di
		// anthropic_streaming.go). Potongan
		// penolakan dan transkrip audio (B-213) adalah teks keluaran yang
		// sama nyatanya, jadi ikut dihitung.
		// ByteKontenTambahan adalah byte pilihan tambahan (choices[1:])
		// pada potongan yang sama saat n>1 (audit Astra GW01): delta
		// utama hanya mewakili pilihan pertama, padahal Raw yang
		// diteruskan ke klien memuat semuanya dan upstream menagih
		// semuanya. Tanpa suku ini lantai taksiran meremehkan keluaran
		// setiap kali usage akhir tidak dilaporkan.
		byteKonten += int64(len(ev.Delta)+len(ev.ReasoningDelta)+len(ev.RefusalDelta)+len(ev.AudioTranscriptDelta)) +
			ev.ByteKontenTambahan
		for _, tc := range ev.ToolCalls {
			byteKonten += int64(len(tc.Function.Arguments))
		}
		// Peristiwa tanpa muatan tidak punya padanan yang perlu diteruskan ke klien —
		// mis. peristiwa pembuka Anthropic yang hanya membawa metadata. Diteruskan sebagai
		// "data: \n\n" ia akan diurai klien sebagai chunk kosong yang tidak sah.
		if len(ev.Raw) == 0 {
			continue
		}

		n, err := tulisPeristiwa(w, ev.Raw)
		terkirim += n
		if err != nil {
			// Klien berhenti membaca. Tidak ada yang bisa dilaporkan kepadanya, dan
			// upstream ditutup oleh defer di atas. Tetapi aliran ini TIDAK
			// selesai di mata klien, jadi ia tidak boleh tercatat sebagai
			// sukses penuh (B-172): tandai canceled — status yang terkirim
			// tetap 200, error_type-lah yang memisahkannya dari sukses di
			// dashboard, rollup, dan metrik keberhasilan.
			j.pasangKegagalanUpstream(&providers.Error{
				Kind:    providers.ErrKindCanceled,
				Message: "penulisan aliran ke klien gagal di tengah jalan",
			})
			h.logger.DebugContext(r.Context(), "penulisan peristiwa SSE gagal, klien menutup koneksi",
				"terkirim_byte", terkirim, "error", err)
			return
		}
		if err := rc.Flush(); err != nil {
			// Flush gagal = putus yang sama seperti gagal tulis (B-172).
			j.pasangKegagalanUpstream(&providers.Error{
				Kind:    providers.ErrKindCanceled,
				Message: "flush aliran ke klien gagal di tengah jalan",
			})
			h.logger.DebugContext(r.Context(), "flush SSE gagal", "error", err)
			return
		}
		// TTFT ditandai SETELAH flush berhasil, dan hanya untuk peristiwa yang benar-benar
		// membawa konten. Lihat jejak.tandaiTTFT untuk kedua alasannya.
		if adaKonten(ev) {
			j.tandaiTTFT()
		}
	}
}

// adaKonten melaporkan apakah satu peristiwa membawa keluaran model.
//
// Peristiwa pembuka aliran berdialek OpenAI hanya membawa peran, dan peristiwa penutup
// hanya membawa alasan berhenti beserta usage. Keduanya bukan token, jadi keduanya tidak
// boleh menjadi penanda "token pertama sudah sampai".
func adaKonten(ev *providers.StreamEvent) bool {
	return ev.Delta != "" || ev.ReasoningDelta != "" || len(ev.ToolCalls) > 0
}

// tulisPeristiwa menulis satu peristiwa SSE dan mengembalikan jumlah byte muatannya.
//
// Tiga penulisan terpisah, bukan satu concat: muatan chunk bisa besar, dan menyalinnya ke
// buffer baru hanya untuk menempelkan enam byte awalan berarti satu alokasi seukuran chunk
// untuk setiap potongan token yang diteruskan.
func tulisPeristiwa(w http.ResponseWriter, raw []byte) (int64, error) {
	if _, err := w.Write(sseAwalan); err != nil {
		return 0, err
	}
	n, err := w.Write(raw)
	if err != nil {
		return int64(n), err
	}
	if _, err := w.Write(ssePemisah); err != nil {
		return int64(n), err
	}
	return int64(n), nil
}

// gagalSiapkanSSE menangani kegagalan PrepareSSE di semua permukaan streaming.
//
// Dua keadaan dibedakan oleh httpx.ErrHeaderSSETerkirim (audit3 V-GW-15):
//   - Header BELUM terkirim (tenggat tidak bisa dilepas): envelope error
//     biasa masih sah dan memang itulah jawabannya.
//   - Header SUDAH terkirim (flush gagal): status 200 terkunci dan aliran
//     sudah dimulai; menulis envelope JSON di sini menempelkan JSON mentah
//     tanpa framing ke aliran SSE dan merusak parser klien. Yang dilakukan
//     hanya mencatat kegagalan di jejak — status yang terkirim dengan
//     error_type terisi, pola yang sama seperti kegagalan di tengah aliran —
//     lalu kembali supaya koneksi ditutup oleh server.
func (h *Handlers) gagalSiapkanSSE(w http.ResponseWriter, r *http.Request, j *jejak, err error) {
	h.logger.ErrorContext(r.Context(), "penyiapan SSE gagal", "error", err)
	if errors.Is(err, httpx.ErrHeaderSSETerkirim) {
		j.pasangKegagalanUpstream(&providers.Error{
			Kind:    providers.ErrKindServer,
			Message: "penyiapan aliran SSE gagal setelah header terkirim",
		})
		return
	}
	// Cabang pra-header: envelope 500 masih sah. Putaran #44 (B-K2):
	// envelope mengikuti dialek rute — fungsi ini juga melayani jalur
	// streaming Anthropic.
	// BE-09 lanjutan (temuan Neon ronde 3 PR #51): envelope Anthropic
	// tidak membawa kode mesin (kontrak B-799), jadi tanpa kode yang
	// disimpan di jejak, finalizer selesai() membaca kode kosong dan
	// ErrorType runtuh ke "gateway". Simpan dulu; selesai() hanya
	// memakai kodePenolakan bila pembacaan envelope menghasilkan kode
	// kosong, jadi jalur OpenAI tidak berubah.
	j.pasangKodeKesalahan(httpx.CodeInternalError)
	httpx.InternalErrorForPath(w, r)
}

// tutupAliran mengirim penanda penutup yang diharapkan klien OpenAI.
//
// "data: [DONE]" bukan hiasan: klien resmi OpenAI memakainya untuk membedakan aliran yang
// selesai dari koneksi yang terputus. Tanpa penanda ini, setiap completion yang normal akan
// tampak seperti kegagalan jaringan bagi klien yang memeriksanya.
func (h *Handlers) tutupAliran(r *http.Request, w http.ResponseWriter, rc *http.ResponseController) {
	if _, err := w.Write(sseSelesai); err != nil {
		h.logger.DebugContext(r.Context(), "penanda penutup SSE gagal ditulis", "error", err)
		return
	}
	if err := rc.Flush(); err != nil {
		h.logger.DebugContext(r.Context(), "flush penanda penutup gagal", "error", err)
	}
}

// kegagalanDalamAliran melaporkan kegagalan yang terjadi setelah header terkirim.
//
// Bentuknya satu peristiwa SSE bermuatan envelope error yang sama seperti jalur
// non-streaming, lalu penanda penutup. Envelope yang sama disengaja: klien yang sudah punya
// kode untuk membaca error dari body 4xx bisa memakai kode yang sama di sini, dan tidak ada
// bentuk error kedua yang harus dipelajari.
//
// Penanda penutup tetap dikirim setelahnya. Tanpa itu klien menunggu sampai timeout-nya
// sendiri untuk aliran yang jelas-jelas sudah berakhir.
func (h *Handlers) kegagalanDalamAliran(
	r *http.Request, w http.ResponseWriter, rc *http.ResponseController, err error, terkirim int64, j *jejak,
) {
	perr := jadikanProviderError("", err)
	// StreamedBytes dipasang di sini supaya jelas di log bahwa kegagalan ini TIDAK bisa
	// dialihkan — dan supaya pencatatan pemakaian di Fase 9 tahu sebagian respons sudah
	// terkirim, sehingga token yang sudah dihasilkan tetap ditagihkan.
	if perr.StreamedBytes == 0 {
		perr.StreamedBytes = terkirim
	}

	// Kategori kegagalan dicatat walaupun status yang diterima klien tetap 200: klien sudah
	// menerima sebagian jawaban, jadi 200 adalah status yang benar untuk DIKIRIM. Tetapi
	// status yang DICATAT sejak B-1271 adalah status setara kegagalan ini (502 untuk
	// stream_aborted) — lihat pasangKegagalanUpstream dan selesai() di usage.go — supaya
	// kueri forensik berbasis status tidak melewatkan aliran yang putus di tengah.
	j.pasangKegagalanUpstream(perr)

	_, errType, code, message := httpUntuk(perr)
	h.logger.WarnContext(r.Context(), "aliran terputus setelah sebagian terkirim",
		"kind", perr.Kind, "terkirim_byte", terkirim, "error", err)

	muatan, jerr := errorEventJSON(r, errType, code, message)
	if jerr != nil {
		// Tidak bisa menyusun peristiwa error pun: yang tersisa hanya menutup aliran,
		// supaya klien tidak menunggu tanpa akhir.
		h.logger.ErrorContext(r.Context(), "peristiwa error SSE gagal disusun", "error", jerr)
		h.tutupAliran(r, w, rc)
		return
	}
	if _, werr := tulisPeristiwa(w, muatan); werr != nil {
		return
	}
	h.tutupAliran(r, w, rc)
}

// errorEventJSON menyusun muatan peristiwa error dalam envelope error OpenAI.
func errorEventJSON(r *http.Request, errType, code, message string) ([]byte, error) {
	detail := httpx.ErrorDetail{Message: message, Type: errType, RequestID: requestID(r)}
	if code != "" {
		detail.Code = &code
	}
	return json.Marshal(httpx.ErrorResponse{Error: detail})
}

// requestID mengambil ID request untuk envelope error.
func requestID(r *http.Request) string {
	if r == nil {
		return ""
	}
	return observability.RequestIDFrom(r.Context())
}
