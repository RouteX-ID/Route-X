package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/providers"
)

// jedaPingSSE adalah jarak minimum antar-penulisan ke klien sebelum
// keepalive "event: ping" dikirim selagi ada konten tertahan di antrian
// (W-2 PR #121): fase antrian panjang tidak boleh membuat koneksi hening
// melampaui idle timeout reverse proxy/CDN. Variabel (bukan konstanta)
// supaya uji bisa memendekkannya tanpa menunggu belasan detik.
var jedaPingSSE = 15 * time.Second

// alatAliran adalah catatan satu tool pada aliran Anthropic: index kanonik
// yang dilaporkan adapter, ID dan nama tool-nya, index block keluaran tempat
// potongannya ditulis, dan buffer argumennya. Argumen tool AKTIF (block-nya
// sedang terbuka) mengalir langsung potong demi potong seperti SSE Anthropic
// asli (W-2 PR #121): menahannya sampai EOF mematikan live tool input dan
// membuka risiko idle timeout, padahal partial_json adalah string biasa yang
// tidak pernah memicu 500 marshal — argumen rusak/terpotong max_tokens
// diteruskan apa adanya, persis perilaku native Anthropic. Hanya argumen
// tool SAUDARA yang ditampung di buffer dan dikirim sebagai satu
// input_json_delta tervalidasi inputToolAnthropic di akhir aliran (P3),
// karena block-nya memang belum dipancarkan. sudahDibuka false berarti tool saudara
// yang tiba selagi block tool_use lain masih terbuka (urutan interleaved
// A→B→A, B-1896): block-nya belum dipancarkan sama sekali — memecahnya
// menjadi dua block ber-ID sama dengan partial_json terpotong melanggar
// kontrak SSE Anthropic (SDK mengurai JSON tiap block pada
// content_block_stop-nya sendiri).
type alatAliran struct {
	indexKanonik int
	id           string
	nama         string
	indexBlok    int
	sudahDibuka  bool
	buffer       string
}

// itemTertahan adalah satu potongan konten yang tiba selagi block tool_use
// masih terbuka: tool saudara, teks, thinking, atau block gambar/dokumen.
// Konten itu TIDAK menutup block tool yang terbuka — argumen tool yang tiba
// sesudahnya (upstream menggabungkan teks dan tool_calls dalam satu chunk)
// harus tetap masuk ke block-nya, bukan hilang senyap di buffer tool yang
// sudah ditutup (Blacksmith P2 PR #121). Item ditahan berurutan kedatangan
// dan dikirim sebagai block utuh di akhir aliran, sesudah block tool aktif
// ditutup. Harga: konten sesudah tool pertama tidak lagi mengalir token
// demi token; kebenaran urutan dan kelengkapan argumen menang.
type itemTertahan struct {
	jenis     string // "tool", "text", "thinking", "blok"
	posAlat   int    // posisi di alatDibuka, untuk jenis "tool"
	teks      string
	thinking  string
	signature string
	blok      anthropicResponseContentBlock
}

func (h *Handlers) anthropicChatMengalir(w http.ResponseWriter, r *http.Request, pr *persiapan, j *jejak) {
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
					tulisPenolakanAnthropic(w, j, rj)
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
		perr := providers.AsError(out.Err)
		status, _, kode, msg := httpUntuk(perr)
		// Type diturunkan dari status+kode lewat pemeta Anthropic dan
		// kode mesin ikut tertulis — lihat catatan B-169/Putaran #44
		// di jalur non-streaming (anthropicChatSekali, anthropic_chat.go).
		// B-799: jeda galat akhir ikut dipasang seperti pasangan
		// non-streamingnya — titik ini masih pra-aliran (PrepareSSE
		// belum dipanggil), jadi header masih bisa ditulis.
		// Putaran #44 (B-K7): 499 header saja, tanpa body.
		if status == statusClientClosed {
			w.WriteHeader(status)
			return
		}
		var jeda time.Duration
		if perr != nil {
			jeda = perr.RetryAfter
		}
		writeAnthropicErrorBerkodeBerjeda(w, status, tipeErrorAnthropic(status, kode), kode, msg, jeda)
		return
	}

	mulaiAliran := time.Now()
	defer func() { j.tambahHulu(time.Since(mulaiAliran)) }()
	defer func() { _ = out.Value.Close() }()

	w.Header().Set("anthropic-version", "2023-06-01")
	if err := httpx.PrepareSSE(w, r); err != nil {
		h.gagalSiapkanSSE(w, r, j, err)
		return
	}

	rc := http.NewResponseController(w)
	var (
		terkirim int64
		// byteKonten hanya menghitung byte KONTEN (teks delta + argumen tool),
		// BUKAN byte aliran terbingkai. Lantai taksiran output memakai angka ini:
		// menaksir dari terkirim (yang memuat baris event:, envelope JSON, dan
		// peristiwa buka/tutup blok) menggelembungkan taksiran belasan kali
		// lipat dari token konten sebenarnya (audit3 V-AB-15).
		byteKonten int64
		usage      providers.Usage
		msgID      = randomMsgID()
		modelName  = pr.model.ModelID
		// GW03/B-1963: kosong berarti upstream belum/tidak menyebut
		// alasan akhir. Ia TIDAK dimulai sebagai end_turn — berakhirnya
		// aliran bukan bukti akhir normal; bila sampai penutup tetap
		// kosong, message_delta melaporkan stop_reason null.
		stopReason string

		// Mesin blok konten Anthropic. Anthropic menyusun pesan sebagai urutan
		// content_block_start -> content_block_delta* -> content_block_stop, dan
		// tiap blok punya index sendiri di dalam pesan. Bentuk kanonik gateway
		// sebaliknya memisahkan text dari tool_calls, jadi state blok harus
		// dijaga di sini: blok dibuka secara malas saat potongan pertama benar-benar
		// tiba, bukan di awal, supaya pesan tanpa teks tidak mengirim blok hampa.
		indexBlokSekarang int    // index blok yang sedang terbuka
		tipeBlokSekarang  string // "text" atau "tool_use"; kosong berarti belum ada blok
		blokTerbuka       bool
		blokBerikutnya    int // index untuk content_block berikutnya
		stopSeq           string

		// Identitas tool TIDAK bisa bertumpu pada index kanonik saja. Adapter
		// yang upstreamnya tidak mengirim index menomori potongan menurut
		// posisinya di dalam chunk, jadi tool kedua yang tiba pada chunk-nya
		// sendiri juga ber-index 0 — deltanya lalu menempel ke block tool
		// pertama yang sudah ditutup dan tool itu sendiri tidak pernah menjadi
		// block (audit3 V-GW-19). Yang stabil adalah ID: potongan ber-ID baru
		// selalu tool baru, dan potongan tanpa ID adalah lanjutan tool terakhir
		// yang dibuka untuk index tersebut.
		alatDibuka []alatAliran
		// antrianTertahan menampung konten yang tiba selagi block tool_use
		// terbuka, berurutan kedatangan (Blacksmith P2 PR #121).
		antrianTertahan []itemTertahan
		// terakhirKirim adalah cap waktu penulisan SSE terakhir ke klien,
		// untuk keepalive ping selagi antrian tertahan (W-2 PR #121).
		terakhirKirim = time.Now()
	)

	// cariAlat menyelesaikan satu potongan tool ke posisi catatannya di
	// alatDibuka. false berarti potongan ini membuka tool yang belum dikenal.
	cariAlat := func(tc providers.ToolCall) (int, bool) {
		if tc.ID != "" {
			for i, a := range alatDibuka {
				if a.id == tc.ID {
					return i, true
				}
			}
			return 0, false
		}
		for i := len(alatDibuka) - 1; i >= 0; i-- {
			if alatDibuka[i].indexKanonik == tc.Index {
				return i, true
			}
		}
		return 0, false
	}

	// tandaiGagalTulis menandai jejak canceled saat penulisan ke klien
	// putus di tengah aliran (B-172): aliran yang tidak pernah diterima
	// utuh klien tidak boleh tercatat sebagai sukses penuh — status
	// tetap 200, error_type canceled yang memisahkannya.
	tandaiGagalTulis := func() {
		j.pasangKegagalanUpstream(&providers.Error{
			Kind:    providers.ErrKindCanceled,
			Message: "penulisan aliran ke klien gagal di tengah jalan",
		})
	}

	// kirimEvent menulis satu peristiwa SSE beserta framingnya lalu memflush klien.
	// Menulis SSE tanpa flush segera menumpuk chunk di buffer proxy dan mematikan
	// tujuan streaming itu sendiri. Kegagalan tulisan dianggap aliran sudah putus:
	// false memberitahu pemanggil untuk berhenti memproses.
	kirimEvent := func(nama string, muat []byte) bool {
		n, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", nama, muat)
		if err != nil {
			tandaiGagalTulis()
			return false
		}
		terkirim += int64(n)
		if err := rc.Flush(); err != nil {
			tandaiGagalTulis()
			return false
		}
		terakhirKirim = time.Now()
		return true
	}

	// pingJikaPerlu mengirim keepalive SSE standar Anthropic bila ada
	// konten tertahan di antrian dan kawat sudah hening >= jedaPingSSE
	// (W-2 PR #121). Dipanggil sesudah tiap peristiwa upstream diproses —
	// tanpa goroutine tambahan, jadi bebas data race; fase antrian yang
	// peristiwanya terus tiba (tool saudara/teks panjang) tetap terlindungi
	// dari idle timeout proxy/CDN. false berarti penulisan ke klien putus.
	pingJikaPerlu := func() bool {
		if len(antrianTertahan) == 0 || time.Since(terakhirKirim) < jedaPingSSE {
			return true
		}
		return kirimEvent("ping", []byte(`{"type":"ping"}`))
	}

	// tutupBlok menutup content_block yang masih terbuka. Hanya ada satu blok
	// terbuka dalam satu waktu, persis seperti aliran Anthropic yang sesungguhnya.
	tutupBlok := func() {
		if !blokTerbuka {
			return
		}
		muat, _ := json.Marshal(map[string]any{
			"type":  "content_block_stop",
			"index": indexBlokSekarang,
		})
		kirimEvent("content_block_stop", muat)
		blokTerbuka = false
		tipeBlokSekarang = ""
	}

	// kirimArgumenAlat mengirim buffer argumen satu tool SAUDARA tertahan
	// sebagai satu input_json_delta sesudah validasi inputToolAnthropic —
	// perlakuan yang sama persis dengan jalur non-streaming: argumen bukan
	// objek JSON sah menjadi {} dan dicatat peringatan (nama tool + panjang
	// saja, isinya bisa memuat data klien), argumen kosong tanpa delta
	// (input {} dari block_start sudah benar), objek sah diteruskan
	// ter-trim. Tool aktif tidak lewat sini: argumennya sudah mengalir
	// langsung (W-2 PR #121), jadi buffer-nya selalu kosong.
	// false berarti penulisan ke klien putus.
	kirimArgumenAlat := func(pos, idx int) bool {
		buffer := alatDibuka[pos].buffer
		alatDibuka[pos].buffer = ""
		if strings.TrimSpace(buffer) == "" {
			return true
		}
		inputRaw, sah := inputToolAnthropic(buffer)
		if !sah {
			h.logger.WarnContext(r.Context(),
				"argumen tool upstream bukan objek JSON sah; input diganti objek kosong",
				"tool", alatDibuka[pos].nama, "byte_argumen", len(buffer))
		}
		deltaPayload, _ := json.Marshal(map[string]any{
			"type":  "content_block_delta",
			"index": idx,
			"delta": map[string]any{
				"type":         "input_json_delta",
				"partial_json": string(inputRaw),
			},
		})
		return kirimEvent("content_block_delta", deltaPayload)
	}

	// tahanTeks dan tahanThinking menampung konten non-tool yang tiba
	// selagi block tool_use terbuka (Blacksmith P2 PR #121), menggabungkan
	// potongan berurutan sejenis menjadi satu item.
	tahanTeks := func(teks string) {
		if n := len(antrianTertahan); n > 0 && antrianTertahan[n-1].jenis == "text" {
			antrianTertahan[n-1].teks += teks
			return
		}
		antrianTertahan = append(antrianTertahan, itemTertahan{jenis: "text", teks: teks})
	}
	tahanThinking := func(thinking, signature string) {
		if n := len(antrianTertahan); n > 0 && antrianTertahan[n-1].jenis == "thinking" &&
			antrianTertahan[n-1].signature == "" {
			antrianTertahan[n-1].thinking += thinking
			antrianTertahan[n-1].signature = signature
			return
		}
		antrianTertahan = append(antrianTertahan, itemTertahan{
			jenis: "thinking", thinking: thinking, signature: signature,
		})
	}

	// buangBufferAlat menuntaskan aliran tool di akhir: block tool aktif
	// yang masih terbuka ditutup (argumennya sudah mengalir langsung,
	// W-2 PR #121), kemudian tiap item tertahan (tool saudara B-1896, teks,
	// thinking, gambar/dokumen yang tiba selagi block tool terbuka)
	// dikirim sebagai SATU block utuh berurutan kedatangan. Tool tanpa
	// argumen tetap dipancarkan (start+stop tanpa delta) supaya tidak
	// hilang. false berarti penulisan ke klien putus.
	buangBufferAlat := func() bool {
		if blokTerbuka && tipeBlokSekarang == "tool_use" {
			for i := range alatDibuka {
				if alatDibuka[i].sudahDibuka && alatDibuka[i].indexBlok == indexBlokSekarang {
					if !kirimArgumenAlat(i, indexBlokSekarang) {
						return false
					}
					break
				}
			}
			j.tandaiTTFT()
			tutupBlok()
		}
		for _, item := range antrianTertahan {
			tutupBlok()
			idx := blokBerikutnya
			blokBerikutnya++
			var startBlock map[string]any
			switch item.jenis {
			case "tool":
				alatDibuka[item.posAlat].indexBlok = idx
				alatDibuka[item.posAlat].sudahDibuka = true
				startBlock = map[string]any{
					"type":  "tool_use",
					"id":    alatDibuka[item.posAlat].id,
					"name":  alatDibuka[item.posAlat].nama,
					"input": map[string]any{},
				}
			case "text":
				startBlock = map[string]any{"type": "text", "text": ""}
			case "thinking":
				startBlock = map[string]any{"type": "thinking", "thinking": ""}
			default: // "blok": gambar/dokumen utuh
				muatBlok, _ := json.Marshal(item.blok)
				_ = json.Unmarshal(muatBlok, &startBlock)
			}
			startPayload, _ := json.Marshal(map[string]any{
				"type":          "content_block_start",
				"index":         idx,
				"content_block": startBlock,
			})
			if !kirimEvent("content_block_start", startPayload) {
				return false
			}
			blokTerbuka = true
			tipeBlokSekarang = item.jenis
			indexBlokSekarang = idx
			kirimDelta := func(delta map[string]any) bool {
				deltaPayload, _ := json.Marshal(map[string]any{
					"type":  "content_block_delta",
					"index": idx,
					"delta": delta,
				})
				return kirimEvent("content_block_delta", deltaPayload)
			}
			switch item.jenis {
			case "tool":
				if !kirimArgumenAlat(item.posAlat, idx) {
					return false
				}
			case "text":
				if item.teks != "" && !kirimDelta(map[string]any{
					"type": "text_delta", "text": item.teks,
				}) {
					return false
				}
			case "thinking":
				if item.thinking != "" && !kirimDelta(map[string]any{
					"type": "thinking_delta", "thinking": item.thinking,
				}) {
					return false
				}
				if item.signature != "" && !kirimDelta(map[string]any{
					"type": "signature_delta", "signature": item.signature,
				}) {
					return false
				}
			}
			j.tandaiTTFT()
			tutupBlok()
		}
		antrianTertahan = nil
		// Jaring pengaman P2: tidak boleh ada buffer argumen yang tersisa
		// tak terkirim tanpa jejak.
		for i := range alatDibuka {
			if alatDibuka[i].buffer != "" {
				h.logger.WarnContext(r.Context(),
					"buffer argumen tool tertinggal tak terkirim di akhir aliran",
					"tool", alatDibuka[i].nama, "byte_argumen", len(alatDibuka[i].buffer))
				alatDibuka[i].buffer = ""
			}
		}
		return true
	}
	// finalisasiPemakaian menerapkan lantai pemakaian dan mencatatnya, tepat
	// satu kali. Jalur sukses memanggilnya SEBELUM message_delta disusun —
	// supaya angka yang dikoreksi itulah yang sampai ke klien, bukan estimasi
	// message_start yang tidak pernah diperbaiki (audit3 V-GW-27) — dan defer
	// di bawahnya adalah jaring pengaman untuk semua jalan keluar lain
	// (aliran terputus, klien pergi), yang tetap harus tercatat.
	pemakaianFinal := false
	finalisasiPemakaian := func() {
		if pemakaianFinal {
			return
		}
		pemakaianFinal = true
		// Lantai dua sisi dari byte KONTEN (audit3 V-AB-14, V-AB-15): input
		// dari prompt, output dari konten yang benar-benar dihasilkan —
		// bukan dari byte aliran terbingkai.
		var sumber string
		usage, sumber = terapkanLantaiPemakaian(pr.req, usage, byteKonten)
		h.guard.CatatToken(r.Context(), pr.principal, pr.targets, int64(usage.TotalTokens))
		h.guard.CatatTokenKolomProvider(r.Context(), out.Candidate, int64(usage.TotalTokens))
		j.pasangPemakaian(usage, sumber)
	}
	defer finalisasiPemakaian()

	// 1. Kirim event message_start
	startPayload, _ := json.Marshal(map[string]any{
		"type": "message_start",
		"message": map[string]any{
			"id":            msgID,
			"type":          "message",
			"role":          "assistant",
			"model":         modelName,
			"content":       []any{},
			"stop_reason":   nil,
			"stop_sequence": nil,
			"usage": map[string]any{
				"input_tokens": EstimateTokens(pr.req).InputTokens,
				// B-330: nol, bukan 1. Belum ada satu token output pun
				// saat message_start ditulis; angka 1 di sini adalah
				// sisa penanda lama (komentar pendampingnya bahkan
				// menyebut 16) dan dibaca klien sebagai usage awal.
				// Angka sebenarnya tiba di message_delta penutup.
				"output_tokens": 0,
			},
		},
	})
	if _, err := fmt.Fprintf(w, "event: message_start\ndata: %s\n\n", startPayload); err != nil {
		// Putus sebelum aliran sempat mulai pun putus (B-172): tanpa
		// tanda ini request tercatat sukses penuh walau klien tidak
		// menerima satu byte pun.
		tandaiGagalTulis()
		return
	}
	_ = rc.Flush()

	// 2. content block dibuka secara malas di dalam loop baca, bukan di sini: jenis
	// blok pertama dan jumlahnya baru diketahui saat potongan tiba. Membuka blok
	// text di sini membuat pesan tool-only mengirim blok text hampa di index 0.

	// Baca stream peristiwa
	for {
		ev, err := out.Value.Recv()
		if err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			// Kegagalan di tengah aliran DUA kali salah sebelum perbaikan ini:
			// ia tidak pernah ditandai sebagai kegagalan upstream, jadi request
			// tercatat sukses penuh (audit3 V-GW-47), dan peristiwa error-nya
			// selalu api_error generik berapa pun sebab aslinya (audit3
			// V-EM-08). Keduanya diperbaiki di sini: jejak ditandai gagal, dan
			// tipe + pesan error dipetakan dari kegagalan aslinya.
			perr := providers.AsError(err)
			j.pasangKegagalanUpstream(perr)
			_, _, _, pesanGalat := httpUntuk(perr)
			errPayload, _ := json.Marshal(map[string]any{
				"type": "error",
				"error": map[string]any{
					"type":    tipeErrorAnthropicUntukUpstream(perr),
					"message": pesanGalat,
				},
			})
			_, _ = fmt.Fprintf(w, "event: error\ndata: %s\n\n", errPayload)
			_ = rc.Flush()
			return
		}

		if ev.Usage != nil {
			usage = *ev.Usage
		}
		if ev.StopSequence != "" {
			stopSeq = ev.StopSequence
		}
		if ev.FinishReason != "" {
			switch ev.FinishReason {
			case providers.FinishStop:
				stopReason = "end_turn"
			case providers.FinishToolCalls:
				stopReason = "tool_use"
			case providers.FinishLength:
				stopReason = "max_tokens"
			case providers.FinishStopSequence:
				stopReason = "stop_sequence"
			case providers.FinishPauseTurn:
				stopReason = "pause_turn"
			case providers.FinishContentFilter:
				stopReason = "refusal"
			default:
				// Finish reason asing (B-248): dilipat ke end_turn
				// seperti jalur non-streaming, dan dicatat di jejak
				// supaya sebab berhenti sebenarnya tetap terlihat.
				stopReason = "end_turn"
				j.pasangFinishAsing(ev.FinishReason)
			}
		}

		// Blok thinking (B-324, menutup juga B-336): penalaran kini
		// DIRENDER, tidak lagi dilewati. Keputusan lama ("sengaja
		// tidak dirender") digantikan butir ini dengan dasar:
		//
		//   - Perender NON-streaming pada handler yang sama sudah
		//     menerbitkan blok thinking + signature untuk semua
		//     provider (renderKontenAnthropic): kehati-hatian
		//     "signature hanya sah untuk penerbitnya" di sana sudah
		//     diterima, dan ketidaksimetrisan streaming/non-streaming
		//     itulah anomali yang sebenarnya.
		//   - Kontrak multi-giliran Anthropic MEWAJIBKAN blok
		//     thinking dikembalikan utuh beserta signature-nya;
		//     dekoder permintaan permukaan ini menangkapnya
		//     (pembangunPesan). Tanpa render di sini, giliran
		//     lanjutan lewat klien Anthropic mana pun kehilangan
		//     blok itu secara struktural.
		//
		// Konsekuensi untuk B-336: byte penalaran kini sampai ke
		// klien dan mengisi byteKonten, dan blok yang terbit sendiri
		// menggerakkan blokBerikutnya — jadi gerbang respons-kosong
		// B-301 tidak lagi menelan aliran sehat yang isinya murni
		// penalaran.
		if ev.ReasoningDelta != "" || ev.ReasoningSignature != "" {
			if tipeBlokSekarang == "tool_use" && blokTerbuka {
				// Thinking tidak menutup block tool yang terbuka: argumen
				// tool yang tiba sesudahnya harus tetap masuk (P2).
				byteKonten += int64(len(ev.ReasoningDelta))
				tahanThinking(ev.ReasoningDelta, ev.ReasoningSignature)
			} else if tipeBlokSekarang != "thinking" {
				tutupBlok()
				indexBlokSekarang = blokBerikutnya
				blokBerikutnya++
				blockStartPayload, _ := json.Marshal(map[string]any{
					"type":  "content_block_start",
					"index": indexBlokSekarang,
					"content_block": map[string]any{
						"type":     "thinking",
						"thinking": "",
					},
				})
				if !kirimEvent("content_block_start", blockStartPayload) {
					return
				}
				blokTerbuka = true
				tipeBlokSekarang = "thinking"
			}
			if ev.ReasoningDelta != "" && tipeBlokSekarang != "tool_use" {
				byteKonten += int64(len(ev.ReasoningDelta))
				deltaPayload, _ := json.Marshal(map[string]any{
					"type":  "content_block_delta",
					"index": indexBlokSekarang,
					"delta": map[string]any{
						"type":     "thinking_delta",
						"thinking": ev.ReasoningDelta,
					},
				})
				if !kirimEvent("content_block_delta", deltaPayload) {
					return
				}
				j.tandaiTTFT()
			}
			if ev.ReasoningSignature != "" && tipeBlokSekarang != "tool_use" {
				deltaPayload, _ := json.Marshal(map[string]any{
					"type":  "content_block_delta",
					"index": indexBlokSekarang,
					"delta": map[string]any{
						"type":      "signature_delta",
						"signature": ev.ReasoningSignature,
					},
				})
				if !kirimEvent("content_block_delta", deltaPayload) {
					return
				}
			}
		}

		// Potongan teks: buka blok text bila belum ada blok text yang terbuka.
		// Transisi tool -> text TIDAK menutup blok tool (P2): teks ditahan.
		//
		// Sesudah teks, alur TIDAK melompat ke peristiwa berikutnya: satu
		// peristiwa kanonik bisa memuat teks DAN tool_calls sekaligus (chunk
		// gabungan dari upstream berdialek OpenAI), dan melompat akan membuang
		// tool_calls-nya — klien lalu menerima stop_reason "tool_use" untuk
		// tool yang tidak pernah muncul sebagai block (audit3 V-GW-18).
		//
		// Teks peristiwa di sini adalah gabungan Delta dengan potongan
		// penolakan dan transkrip audio (B-213): keduanya teks keluaran di
		// permukaan ini — penolakan Claude memang tiba sebagai block teks
		// dengan stop_reason refusal (dari pemetaan FinishContentFilter di
		// atas), dan transkrip adalah satu-satunya bentuk teks keluaran
		// audio.
		deltaTeks := ev.Delta + ev.RefusalDelta + ev.AudioTranscriptDelta
		if deltaTeks != "" && tipeBlokSekarang == "tool_use" && blokTerbuka {
			// Teks tidak menutup block tool yang terbuka: argumen tool yang
			// tiba sesudah teks ini harus tetap masuk ke block-nya, bukan
			// hilang senyap (Blacksmith P2 PR #121). Teks ditahan dan
			// dikirim sesudah block tool di akhir aliran.
			byteKonten += int64(len(deltaTeks))
			tahanTeks(deltaTeks)
		} else if deltaTeks != "" {
			byteKonten += int64(len(deltaTeks))
			if tipeBlokSekarang != "text" {
				tutupBlok()
				indexBlokSekarang = blokBerikutnya
				blokBerikutnya++
				blockStartPayload, _ := json.Marshal(map[string]any{
					"type":  "content_block_start",
					"index": indexBlokSekarang,
					"content_block": map[string]any{
						"type": "text",
						"text": "",
					},
				})
				if !kirimEvent("content_block_start", blockStartPayload) {
					return
				}
				blokTerbuka = true
				tipeBlokSekarang = "text"
			}
			deltaPayload, _ := json.Marshal(map[string]any{
				"type":  "content_block_delta",
				"index": indexBlokSekarang,
				"delta": map[string]any{
					"type": "text_delta",
					"text": deltaTeks,
				},
			})
			if !kirimEvent("content_block_delta", deltaPayload) {
				return
			}
			j.tandaiTTFT()
		}

		// Part non-teks (B-211): gambar hasil generasi upstream tiba utuh
		// dalam satu peristiwa, jadi ia menjadi blok image lengkap
		// (start+stop, tanpa delta) di index berikutnya. Dokumen kanonik
		// diperlakukan sama (B-1432): ia menjadi blok document lengkap,
		// padanan streaming dari render non-streaming-nya. Teks TIDAK
		// diambil dari ev.Parts — teks yang sama sudah mengalir lewat
		// ev.Delta dan mengambilnya dari dua tempat akan menggandakannya.
		// Part audio dilewati: protokol Anthropic tidak punya blok
		// keluaran audio, dan part-nya tetap sampai ke permukaan OpenAI
		// lewat Raw adapter. Byte gambar/dokumen sengaja tidak masuk
		// byteKonten: lantai pemakaian menaksir token dari byte TEKS, dan
		// data base64 akan menggelembungkannya jauh dari kenyataan.
		for _, part := range ev.Parts {
			var blok anthropicResponseContentBlock
			var ok bool
			switch part.Type {
			case providers.PartTypeImageURL:
				blok, ok = blokGambarDariPart(part)
			case providers.PartTypeDocument:
				blok, ok = blokDokumenDariPart(part)
			default:
				continue
			}
			if !ok {
				continue
			}
			if tipeBlokSekarang == "tool_use" && blokTerbuka {
				// Gambar/dokumen tidak menutup block tool yang terbuka (P2).
				antrianTertahan = append(antrianTertahan, itemTertahan{jenis: "blok", blok: blok})
				continue
			}
			tutupBlok()
			idx := blokBerikutnya
			blokBerikutnya++
			startPayload, _ := json.Marshal(map[string]any{
				"type":          "content_block_start",
				"index":         idx,
				"content_block": blok,
			})
			if !kirimEvent("content_block_start", startPayload) {
				return
			}
			stopPayload, _ := json.Marshal(map[string]any{
				"type":  "content_block_stop",
				"index": idx,
			})
			if !kirimEvent("content_block_stop", stopPayload) {
				return
			}
			j.tandaiTTFT()
		}

		// Potongan tool_calls. Adapter mengirim content_block_start tool_use sebagai
		// satu peristiwa (membawa id dan nama, tanpa argumen), lalu setiap potongan
		// argumen sebagai input_json_delta terpisah. Keduanya disusun ulang ke blok
		// tool_use yang sama — diselesaikan lewat cariAlat, bukan index mentah,
		// supaya tool yang index kanoniknya bertabrakan tetap menjadi block
		// sendiri-sendiri (audit3 V-GW-19).
		for _, tc := range ev.ToolCalls {
			pos, dikenal := cariAlat(tc)
			if !dikenal && blokTerbuka && tipeBlokSekarang == "tool_use" {
				// Tool saudara tiba selagi block tool_use lain masih terbuka
				// (paralel interleaved, B-1896): JANGAN tutup block aktif —
				// argumen lanjutan tool aktif masih akan tiba dan harus
				// mengalir ke block-nya sendiri sampai utuh. Tool saudara
				// ditahan (sudahDibuka false) dan seluruh argumennya
				// ditampung buffer untuk dikirim sebagai satu block utuh
				// di akhir aliran (buangBufferAlat). Harga: tool paralel
				// kedua dan seterusnya tidak lagi mengalir token demi token.
				alatDibuka = append(alatDibuka, alatAliran{
					indexKanonik: tc.Index, id: tc.ID, nama: tc.Function.Name, indexBlok: -1,
				})
				pos = len(alatDibuka) - 1
				antrianTertahan = append(antrianTertahan, itemTertahan{jenis: "tool", posAlat: pos})
			} else if !dikenal {
				// Tool baru: tutup blok yang sedang terbuka (text/thinking)
				// sebelum membuka blok tool_use di index berikutnya.
				tutupBlok()
				idx := blokBerikutnya
				blokBerikutnya++
				alatDibuka = append(alatDibuka, alatAliran{
					indexKanonik: tc.Index, id: tc.ID, nama: tc.Function.Name, indexBlok: idx,
					sudahDibuka: true,
				})
				indexBlokSekarang = idx
				blockStartPayload, _ := json.Marshal(map[string]any{
					"type":  "content_block_start",
					"index": idx,
					"content_block": map[string]any{
						"type":  "tool_use",
						"id":    tc.ID,
						"name":  tc.Function.Name,
						"input": map[string]any{},
					},
				})
				if !kirimEvent("content_block_start", blockStartPayload) {
					return
				}
				blokTerbuka = true
				tipeBlokSekarang = "tool_use"
				j.tandaiTTFT()
			} else {
				// Nama bisa baru tiba pada potongan lanjutan; lengkapi
				// catatan supaya block tool yang ditahan tetap beridentitas
				// sama saat dibuang di akhir aliran.
				if alatDibuka[pos].nama == "" {
					alatDibuka[pos].nama = tc.Function.Name
				}
			}
			if tc.Function.Arguments != "" {
				byteKonten += int64(len(tc.Function.Arguments))
				if alatDibuka[pos].sudahDibuka && blokTerbuka &&
					tipeBlokSekarang == "tool_use" &&
					alatDibuka[pos].indexBlok == indexBlokSekarang {
					// Tool aktif: argumen mengalir LANGSUNG sebagai
					// input_json_delta per potongan, seperti SSE Anthropic
					// asli (W-2 PR #121). Penahanan antrianTertahan saja
					// sudah menjaga block ini tetap terbuka sehingga
					// argumen telat sesudah teks/thinking/gambar/tool
					// saudara tetap masuk ke sini (P2). Validasi P3 tidak
					// ditegakkan pada tool aktif — potongan yang sudah
					// mengalir tidak bisa ditarik, dan partial_json rusak
					// atau terpotong max_tokens memang diteruskan native
					// Anthropic apa adanya.
					deltaPayload, _ := json.Marshal(map[string]any{
						"type":  "content_block_delta",
						"index": indexBlokSekarang,
						"delta": map[string]any{
							"type":         "input_json_delta",
							"partial_json": tc.Function.Arguments,
						},
					})
					if !kirimEvent("content_block_delta", deltaPayload) {
						return
					}
				} else {
					// Tool saudara tertahan: argumen ditampung buffer dan
					// dikirim sebagai satu input_json_delta tervalidasi
					// oleh buangBufferAlat (P3 dipertahankan penuh).
					alatDibuka[pos].buffer += tc.Function.Arguments
				}
			}
		}

		// Keepalive fase antrian tertahan (W-2 PR #121).
		if !pingJikaPerlu() {
			return
		}
	}

	// Argumen tool aktif + seluruh item tertahan dikirim sebagai block utuh
	// sebelum gerbang respons-kosong dan message_delta penutup.
	if !buangBufferAlat() {
		return
	}

	// B-301: aliran berakhir TANPA konten sama sekali — tidak ada byte
	// konten dan tidak ada blok yang pernah dibuka. Menutupnya dengan
	// message_delta end_turn mengarang keberhasilan (dan dulu disertai
	// output_tokens karangan, lihat di bawah). Ia kegagalan upstream:
	// jejak ditandai gagal dan klien menerima peristiwa error Anthropic,
	// persis bentuk kegagalan di tengah aliran. stop_reason refusal
	// (filter konten) dikecualikan — kekosongannya sah, sejajar
	// pengecualian B-261/B-298. Pencatatan pemakaian tetap berjalan
	// lewat defer finalisasiPemakaian.
	if byteKonten == 0 && blokBerikutnya == 0 && stopReason != "refusal" {
		perr := &providers.Error{
			Kind:    providers.ErrKindServer,
			Message: "upstream menutup aliran tanpa menghasilkan konten",
		}
		j.pasangKegagalanUpstream(perr)
		_, _, _, pesanGalat := httpUntuk(perr)
		errPayload, _ := json.Marshal(map[string]any{
			"type": "error",
			"error": map[string]any{
				"type":    tipeErrorAnthropicUntukUpstream(perr),
				"message": pesanGalat,
			},
		})
		_, _ = fmt.Fprintf(w, "event: error\ndata: %s\n\n", errPayload)
		_ = rc.Flush()
		return
	}

	// 3. Tutup content block yang masih terbuka saat aliran berakhir.
	tutupBlok()

	// 4. Kirim message_delta. Pemakaian difinalisasi DULU: message_delta
	// adalah tempat koreksi usage pada protokol Anthropic, dan di sinilah
	// input_tokens asli upstream menggantikan estimasi lokal yang dibawa
	// message_start (audit3 V-GW-27) — dalam bentuk spec, tanpa hitung ganda
	// token cache (audit3 V-GW-26). Lantai di dalam finalisasi juga menaksir
	// output dari byte KONTEN, bukan byte terbingkai (audit3 V-AB-15).
	finalisasiPemakaian()
	// B-301: TIDAK ada lagi klem output_tokens ke minimum 1 di sini.
	// Klem lama mengarang satu token keluaran untuk aliran yang
	// upstreamnya melaporkan 0 — angka karangan di permukaan yang
	// mengaku jujur. Lantai di finalisasiPemakaian sudah menaksir
	// output dari byte konten bila ada konten; aliran tanpa konten
	// tidak mencapai titik ini sebagai sukses (gerbang B-301 di atas),
	// jadi 0 yang tersisa adalah 0 yang jujur.
	outputTokens := usage.OutputTokens
	usageKlien := usageAnthropicDariKanonik(usage)
	var stopSeqNilai any
	if stopSeq != "" {
		stopSeqNilai = stopSeq
	}
	// GW03/B-1963: alasan akhir yang tidak pernah disebut upstream
	// dilaporkan null — bentuk dialek Anthropic untuk stop_reason
	// yang belum diketahui — bukan end_turn karangan, dan asalnya
	// dicatat di jejak.
	var stopReasonNilai any
	if stopReason != "" {
		stopReasonNilai = stopReason
	} else {
		j.pasangFinishHilang()
	}
	usageDelta := map[string]any{
		"input_tokens":                usageKlien.InputTokens,
		"output_tokens":               outputTokens,
		"cache_creation_input_tokens": usageKlien.CacheCreationInputTokens,
		"cache_read_input_tokens":     usageKlien.CacheReadInputTokens,
	}
	if usageKlien.CacheCreation != nil {
		usageDelta["cache_creation"] = map[string]any{
			"ephemeral_1h_input_tokens": usageKlien.CacheCreation.Ephemeral1hInputTokens,
			"ephemeral_5m_input_tokens": usageKlien.CacheCreation.Ephemeral5mInputTokens,
		}
	}
	msgDeltaPayload, _ := json.Marshal(map[string]any{
		"type": "message_delta",
		"delta": map[string]any{
			"stop_reason":   stopReasonNilai,
			"stop_sequence": stopSeqNilai,
		},
		"usage": usageDelta,
	})
	_, _ = fmt.Fprintf(w, "event: message_delta\ndata: %s\n\n", msgDeltaPayload)
	_ = rc.Flush()

	// 5. Kirim message_stop
	_, _ = fmt.Fprintf(w, "event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n")
	_ = rc.Flush()
}
