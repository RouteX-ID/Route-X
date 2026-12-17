package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/responsecache"
)

func (h *Handlers) anthropicChatSekali(w http.ResponseWriter, r *http.Request, pr *persiapan, j *jejak) {
	// Response cache tahap awal (Batch C1) juga melayani permukaan
	// Anthropic non-streaming, dengan kunci berpermukaan "anthropic":
	// tubuh yang disimpan adalah tubuh dialek Anthropic yang disusun
	// handler ini, bukan Raw upstream dialek OpenAI. Syarat HIT lebih
	// ketat daripada permukaan OpenAI — entri wajib membawa Teks, karena
	// pengekstrak teks dari Raw hanya memahami dialek OpenAI; entri tanpa
	// teks diperlakukan sebagai MISS, bukan disajikan tanpa penyaring.
	var cacheKey string
	// generasiCache: cap generasi saat kunci dihitung (B-473) — lihat
	// catatan yang sama di chatSekali (chat_sekali.go).
	var generasiCache int64
	if h.respCache != nil && h.respCache.IsEnabled() && layakCacheRespons(pr.req) {
		cacheKey = h.respCache.ComputeScopedKey(pr.req, cakupanCache(pr, permukaanAnthropic))
		entry, generasi, hit, err := h.respCache.GetBerCap(r.Context(), cacheKey)
		generasiCache = generasi
		if err == nil && hit && entry != nil && len(entry.Raw) > 0 && entry.Teks != "" {
			pemakaian := pemakaianCacheHIT(pr.req, entry)
			// Penanda sumber TIDAK dipasang untuk HIT — lihat
			// catatan yang sama di jalur HIT chat (chat_sekali.go).
			j.pasangPemakaian(pemakaian, "")
			// BE-05 (issue #49): penanda HIT di awal cabang — lihat
			// catatan yang sama di jalur HIT chat (chat_sekali.go).
			j.tandaiCacheHit()
			menang := kandidatCacheHIT(pr, entry)
			if menang != nil {
				j.pasangPercobaan(nil, menang)
			}
			h.guard.CatatToken(r.Context(), pr.principal, pr.targets, int64(pemakaian.TotalTokens))
			// B-327: kolom TPM provider dicatat juga pada HIT —
			// lihat catatan di jalur HIT chat (chat_sekali.go).
			h.guard.CatatTokenKolomProvider(r.Context(), menang, int64(pemakaian.TotalTokens))
			if rj := h.guard.SaringJawaban(r.Context(), entry.Teks,
				pr.model.ID, entry.ProviderID); rj != nil {
				tulisPenolakanAnthropic(w, j, rj)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("anthropic-version", "2023-06-01")
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("X-RouteX-Cache", "HIT")
			w.WriteHeader(http.StatusOK)
			if _, err := w.Write(entry.Raw); err != nil {
				// B-459: gagal menulis jawaban HIT tetap kegagalan
				// pengiriman, bukan sukses.
				j.tandaiGagalTulis()
			}
			return
		}
	}

	out := Execute(h.guard.DenganMemoBatas(r.Context()), h.exec, pr.plan,
		func(ctx context.Context, c *upstream.RouteCandidate) (*providers.ChatResponse, error) {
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
			return p.ChatCompletion(ctx, untukKandidat(pr.req, c))
		})

	h.catatRute(r, pr, out.Attempts, out.Candidate)
	j.pasangPercobaan(out.Attempts, out.Candidate)

	// Cascade combo fallback bila Tier 1 gagal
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
				tOut, rj := h.cobaTierFallbackSekali(r.Context(), tier, pr, j)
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
		// Status + pesan + KODE dari httpUntuk, TYPE diturunkan dari
		// status+kode lewat pemeta Anthropic (B-169, diselaraskan
		// Putaran #44 D-K1/D-K4): satu kegagalan punya satu type yang
		// konsisten dengan statusnya di permukaan ini, fase apa pun ia
		// gagalnya, dan kode mesinnya kini ikut tertulis seperti di
		// permukaan OpenAI.
		// B-799: jeda yang dibawa galat akhir (kunci kuota P1-d maupun
		// RetryAfter 429 upstream) ikut dipasang sebagai header, sama
		// seperti tulisKegagalan di permukaan OpenAI — sebelumnya titik
		// ini membuangnya dan klien Anthropic tidak pernah menerima
		// Retry-After dari jalur eksekusi.
		// Putaran #44 (B-K7): 499 ditulis header saja tanpa body,
		// persis tulisKegagalan — kliennya sudah pergi.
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

	if out.Value == nil || (len(out.Value.Raw) == 0 && responsKanonikKosong(out.Value)) {
		// Adapter yang "berhasil" tanpa body mentah dan tanpa satu pun
		// konten kanonik melanggar kontrak providers.Provider (B-247,
		// diperluas B-293): permukaan chat dan embeddings menjawab
		// keadaan yang sama dengan 500. Varian choice-ada-tetapi-kosong
		// total dulu lolos karena kriteria lama hanya menghitung
		// choice; menyusun pesan end_turn berisi satu block teks
		// kosong dari ketiadaan berarti mengarang sukses yang tidak
		// pernah terjadi.
		h.logger.ErrorContext(r.Context(), "adapter mengembalikan respons kosong",
			"provider", namaProvider(out.Candidate), "model", pr.model.ModelID)
		j.pasangKodeKesalahan(httpx.CodeInternalError)
		writeAnthropicError(w, http.StatusInternalServerError, "api_error",
			"upstream mengembalikan respons kosong")
		return
	}

	// Lantai pemakaian yang sama seperti permukaan OpenAI (audit3 V-GW-10):
	// respons tanpa usage tetap memakan kuota dan tertagih.
	pemakaian, sumber := terapkanLantaiPemakaian(pr.req, out.Value.Usage, int64(len(teksJawaban(out.Value))))
	j.pasangPemakaian(pemakaian, sumber)
	h.guard.CatatToken(r.Context(), pr.principal, pr.targets, int64(pemakaian.TotalTokens))
	h.guard.CatatTokenKolomProvider(r.Context(), out.Candidate, int64(pemakaian.TotalTokens))

	if rj := h.guard.SaringJawaban(r.Context(), teksJawaban(out.Value),
		pr.model.ID, out.Candidate.ProviderID); rj != nil {
		tulisPenolakanAnthropic(w, j, rj)
		return
	}

	msgID := out.Value.ID
	if msgID == "" {
		msgID = randomMsgID()
	} else if !strings.HasPrefix(msgID, "msg_") {
		msgID = "msg_" + strings.TrimPrefix(msgID, "chatcmpl-")
	}

	var contentBlocks []anthropicResponseContentBlock
	// GW03/B-1963: kosong berarti upstream tidak menyebut alasan
	// akhir; ia dilaporkan stop_reason null, bukan end_turn karangan.
	var stopReason string
	var stopSequence *string

	if len(out.Value.Choices) > 0 {
		choice := out.Value.Choices[0]
		// Block thinking mendahului isi lain, sesuai susunan Anthropic. Ia
		// hanya diterbitkan bila upstream benar-benar mengembalikan jejak
		// penalaran — sebelumnya jejak itu dibuang dan klien tidak pernah
		// melihat block thinking pada jalur non-streaming (audit3 V-GW-21).
		if choice.Message.ReasoningContent != "" {
			contentBlocks = append(contentBlocks, anthropicResponseContentBlock{
				Type:      "thinking",
				Thinking:  choice.Message.ReasoningContent,
				Signature: choice.Message.ReasoningSignature,
			})
		}
		// Isi berbentuk Parts — jawaban upstream yang content-nya array bagian
		// — diterjemahkan block demi block. Membaca Message.Content saja
		// menghasilkan block teks KOSONG untuk jawaban seperti itu, karena
		// bentuk Parts memang meninggalkan Content kosong (audit3 V-GW-20).
		if len(choice.Message.Parts) > 0 {
			for _, part := range choice.Message.Parts {
				switch part.Type {
				case providers.PartTypeText:
					if part.Text != "" {
						contentBlocks = append(contentBlocks, anthropicResponseContentBlock{
							Type: "text",
							Text: part.Text,
						})
					}
				case providers.PartTypeImageURL:
					if blok, ok := blokGambarDariPart(part); ok {
						contentBlocks = append(contentBlocks, blok)
					}
				case providers.PartTypeDocument:
					if blok, ok := blokDokumenDariPart(part); ok {
						contentBlocks = append(contentBlocks, blok)
					}
				}
			}
		} else if choice.Message.Content != "" {
			contentBlocks = append(contentBlocks, anthropicResponseContentBlock{
				Type: "text",
				Text: choice.Message.Content,
			})
		}
		// Teks penolakan model (B-213): di permukaan ini penolakan tampil
		// sebagai block teks berisi penjelasan penolakannya, dengan
		// stop_reason "refusal" dari pemetaan FinishContentFilter di
		// bawah — bentuk yang sama dengan penolakan asli Claude. Tanpa
		// block ini klien menerima stop_reason refusal tanpa isi apa pun.
		if choice.Message.Refusal != "" {
			contentBlocks = append(contentBlocks, anthropicResponseContentBlock{
				Type: "text",
				Text: choice.Message.Refusal,
			})
		}
		// Transkrip audio (B-213): permukaan ini tidak punya keluaran
		// audio; transkrip adalah teks keluaran model dan dirender
		// sebagai block teks agar isinya tidak hilang di terjemahan.
		if choice.Message.AudioTranscript != "" {
			contentBlocks = append(contentBlocks, anthropicResponseContentBlock{
				Type: "text",
				Text: choice.Message.AudioTranscript,
			})
		}
		for _, tc := range choice.Message.ToolCalls {
			inputRaw, sah := inputToolAnthropic(tc.Function.Arguments)
			if !sah {
				// Isi argumen tidak dicatat: ia bisa memuat data
				// klien. Nama tool dan panjangnya cukup untuk
				// menelusuri upstream yang menghasilkan bentuk ini.
				h.logger.WarnContext(r.Context(),
					"argumen tool upstream bukan objek JSON sah; input diganti objek kosong",
					"tool", tc.Function.Name, "byte_argumen", len(tc.Function.Arguments))
			}
			contentBlocks = append(contentBlocks, anthropicResponseContentBlock{
				Type:  "tool_use",
				ID:    tc.ID,
				Name:  tc.Function.Name,
				Input: inputRaw,
			})
		}
		// stop_reason dipetakan setia: stop_sequence dan pause_turn adalah
		// alasan berhenti yang berbeda dari end_turn bagi klien Anthropic, dan
		// melipatkannya mengarang sebab berhenti yang tidak terjadi. Nilai
		// stop_sequence-nya sendiri ikut dikirim (audit3 V-GW-28).
		switch choice.FinishReason {
		case providers.FinishStop:
			stopReason = "end_turn"
		case providers.FinishToolCalls:
			stopReason = "tool_use"
		case providers.FinishLength:
			stopReason = "max_tokens"
		case providers.FinishStopSequence:
			stopReason = "stop_sequence"
			if choice.StopSequence != "" {
				ss := choice.StopSequence
				stopSequence = &ss
			}
		case providers.FinishPauseTurn:
			stopReason = "pause_turn"
		case providers.FinishContentFilter:
			stopReason = "refusal"
		case "":
			// GW03/B-1963: upstream tidak menyebut alasan akhir.
			// stopReason tetap kosong dan keluar sebagai null di
			// bawah; asalnya dicatat di jejak.
			j.pasangFinishHilang()
		default:
			stopReason = "end_turn"
			// Finish reason di luar kosakata kanonik (B-248):
			// kosakata stop_reason Anthropic tertutup, jadi nilai
			// asing tidak punya padanan jujur selain end_turn —
			// tetapi pelipatannya dicatat di jejak supaya operator
			// bisa melihat sebab berhenti yang sebenarnya.
			j.pasangFinishAsing(choice.FinishReason)
		}
	}
	var stopReasonPtr *string
	if stopReason != "" {
		stopReasonPtr = &stopReason
	}

	if len(contentBlocks) == 0 {
		contentBlocks = append(contentBlocks, anthropicResponseContentBlock{
			Type: "text",
			Text: "",
		})
	}

	resp := anthropicResponse{
		ID:           msgID,
		Type:         "message",
		Role:         "assistant",
		Model:        pr.model.ModelID,
		Content:      contentBlocks,
		StopReason:   stopReasonPtr,
		StopSequence: stopSequence,
		// Angka yang dilaporkan ke klien adalah angka yang SAMA dengan yang
		// dicatat dan ditagih (pemakaian sesudah lantai), dalam bentuk spec
		// Anthropic — bukan usage mentah upstream (audit3 V-GW-26).
		Usage: usageAnthropicDariKanonik(pemakaian),
	}

	// Tubuh disusun ke buffer lebih dulu: byte yang sama persis yang
	// dikirim ke klien inilah yang disimpan ke cache (Batch C1), bukan
	// hasil susun ulang kedua yang bisa berbeda (ID pesan acak).
	var buf bytes.Buffer
	if err := json.NewEncoder(&buf).Encode(resp); err != nil {
		h.logger.ErrorContext(r.Context(), "gagal menyusun respons Anthropic", "error", err)
		j.pasangKodeKesalahan(httpx.CodeInternalError)
		// Putaran #44 (B-K3): envelope Anthropic, bukan InternalError
		// OpenAI telanjang di dalam handler Anthropic.
		writeAnthropicError(w, http.StatusInternalServerError, "api_error",
			"terjadi kesalahan internal, coba lagi nanti")
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("anthropic-version", "2023-06-01")
	w.Header().Set("Cache-Control", "no-store")
	if cacheKey != "" {
		// Header hanya tampil bila cache benar-benar dilibatkan pada
		// request ini — sama seperti permukaan OpenAI.
		w.Header().Set("X-RouteX-Cache", "MISS")
	}
	w.WriteHeader(http.StatusOK)
	if _, err := w.Write(buf.Bytes()); err != nil {
		// B-459: pengiriman gagal tidak tercatat sukses.
		j.tandaiGagalTulis()
	}

	if cacheKey != "" && h.respCache != nil && h.respCache.IsEnabled() {
		// Hanya respons sukses yang mencapai titik ini: kegagalan upstream
		// dan penolakan penyaring sudah return lebih dulu, jadi tidak ada
		// error maupun jawaban tersaring yang ter-cache. Teks ikut disimpan
		// supaya jalur HIT bisa menegakkan penyaring dengan kebijakan
		// SAAT HIT.
		//
		// B-473: penanaman membawa cap generasi dari saat kunci dihitung
		// (SetBerCap), sama seperti permukaan OpenAI.
		_, _ = h.respCache.SetBerCap(r.Context(), cacheKey, &responsecache.Entry{
			Model:      out.Candidate.UpstreamModelName,
			ProviderID: out.Candidate.ProviderID,
			Raw:        buf.Bytes(),
			Usage:      pemakaian,
			Teks:       teksJawaban(out.Value),
			CachedAt:   time.Now(),
		}, generasiCache)
	}
}
