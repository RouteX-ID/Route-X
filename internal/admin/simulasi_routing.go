package admin

import (
	"math"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/router"
)

// Simulasi keputusan routing (D13): POST /gateway/routing-rules/simulate
//
// Menjelaskan keputusan AWAL mesin routing untuk masukan hipotetis
// terbatas — model, kapabilitas yang dituntut, streaming, perkiraan
// token — tanpa menjalankan inferensi, tanpa menulis apa pun, dan
// tanpa menggeser keadaan routing live (router.Engine.Simulate).
// Kandidat diambil dengan query yang sama persis dengan jalur
// permintaan (provider bersama yang aktif dan tidak tercatat tak
// sehat segar), aturan dipilih FirstMatch yang sama, saringan dan
// strategi yang sama. Mesinnya tidak digandakan di UI maupun di sini.
//
// Yang sengaja TIDAK disimulasikan, dan dinyatakan sebagai kode
// catatan di respons supaya UI melabelinya jujur:
//   - pembatasan kunci API (model/provider/aturan khusus kunci),
//     penyaring konten, batas laju, anggaran, gerbang token — semua
//     itu milik satu permintaan nyata berkunci, bukan keputusan awal
//     atas konfigurasi;
//   - provider BYOK milik pengguna tertentu (kandidat bersama saja);
//   - resep combo pipeline multi-model dan bypass tier-nya — aturan
//     combo dilaporkan apa adanya tanpa daftar kandidat, karena
//     urutan gabungan lintas modelnya bukan keputusan model jangkar;
//   - pemutus arus, kesehatan egress, gerbang kuota executor, dan
//     failover yang bergantung pada respons nyata upstream.
//
// Auth sama dengan endpoint baca routing lain: sesi + CSRF global
// admin dan izin PermRoutingRead. POST dipakai karena masukannya
// terstruktur, bukan karena ada mutasi — tidak ada audit log, sama
// seperti endpoint baca lain.

// batasTokenSimulasi membatasi perkiraan token masukan simulasi.
// Jendela konteks terbesar yang masuk akal saat ini ~2 juta; batas
// 4 juta memberi ruang menguji kandidat kekecilan tanpa menerima
// angka liar yang tidak punya arti konfigurasi.
const batasTokenSimulasi = 4_000_000

// kapabilitasSimulasi adalah kapabilitas permukaan chat yang boleh
// dituntut masukan simulasi, di luar text yang selalu ikut (sama
// seperti gateway.RequiredCapabilities). Embeddings permukaan lain
// dan tidak diterima di sini.
var kapabilitasSimulasi = []string{upstream.CapVision, upstream.CapTools, upstream.CapReasoning}

type simulasiRoutingReq struct {
	// ModelID adalah nama kanonik/alias/UUID model seperti yang
	// dikirim klien; diresolusi ModelRepo.Resolve yang sama dengan
	// jalur permintaan.
	ModelID      string   `json:"model_id"`
	Capabilities []string `json:"capabilities"`
	Streaming    bool     `json:"streaming"`
	InputTokens  int      `json:"input_tokens"`
	OutputTokens int      `json:"output_tokens"`
}

// Kode catatan simulasi: batas kejujuran hasil, diterjemahkan UI.
const (
	catatanTanpaKunciKebijakan = "tanpa_kunci_dan_kebijakan"
	catatanKandidatBersama     = "kandidat_bersama_saja"
	catatanTanpaExecutor       = "tanpa_breaker_dan_failover"
	catatanComboTidakSimulasi  = "combo_tidak_disimulasikan"
	catatanWeightedSampel      = "weighted_satu_sampel"
	catatanRoundRobinIntip     = "round_robin_intipan_berikutnya"
	catatanBiayaBasisSatuan    = "biaya_basis_satuan"
	catatanModelNonaktif       = "model_nonaktif"
)

type simulasiModelDTO struct {
	ID      string `json:"id"`
	ModelID string `json:"model_id"`
	Aktif   bool   `json:"aktif"`
}

type simulasiAturanDTO struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Strategy string `json:"strategy"`
	Combo    bool   `json:"combo"`
}

type simulasiMasukanDTO struct {
	Capabilities []string `json:"capabilities"`
	Streaming    bool     `json:"streaming"`
	InputTokens  int      `json:"input_tokens"`
	OutputTokens int      `json:"output_tokens"`
}

type simulasiKandidatDTO struct {
	Urutan            int    `json:"urutan"`
	ProviderID        string `json:"provider_id"`
	ProviderName      string `json:"provider_name"`
	UpstreamModelName string `json:"upstream_model_name"`
	Prioritas         int    `json:"prioritas"`
	BobotEfektif      int    `json:"bobot_efektif"`
	// PeluangPersen hanya terisi pada strategi weighted: peluang
	// posisi pertama sebanding bobot efektif. Urutan tampilannya
	// sendiri satu sampel undian (catatanWeightedSampel).
	PeluangPersen  *float64 `json:"peluang_persen,omitempty"`
	MaksKonteks    *int     `json:"maks_konteks"`
	SupportsVision *bool    `json:"supports_vision"`
	SupportsReason *bool    `json:"supports_reasoning"`
	LatensiMS      *int64   `json:"latensi_ms"`
	BiayaUSD       *string  `json:"biaya_usd"`
}

type simulasiGugurDTO struct {
	ProviderID        string `json:"provider_id"`
	ProviderName      string `json:"provider_name"`
	UpstreamModelName string `json:"upstream_model_name"`
	Alasan            string `json:"alasan"`
}

type simulasiRoutingDTO struct {
	// Hipotesis selalu true: penanda kontrak bahwa ini keputusan
	// awal hipotetis atas keadaan saat simulasi berjalan, bukan
	// jalur yang pernah atau akan pasti terjadi.
	Hipotesis  bool                  `json:"hipotesis"`
	DihitungAt time.Time             `json:"dihitung_at"`
	Model      simulasiModelDTO      `json:"model"`
	Aturan     *simulasiAturanDTO    `json:"aturan"`
	Strategi   string                `json:"strategi"`
	Masukan    simulasiMasukanDTO    `json:"masukan"`
	Kandidat   []simulasiKandidatDTO `json:"kandidat"`
	Gugur      []simulasiGugurDTO    `json:"gugur"`
	Catatan    []string              `json:"catatan"`
}

func (simulasiRoutingDTO) adalahDTO() {}

func (h *Handlers) simulateRouting(w http.ResponseWriter, r *http.Request) {
	var req simulasiRoutingReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	// Validasi masukan lebih dulu, sebelum dependensi disentuh:
	// masukan rusak adalah 400 apa pun keadaan instalasinya.
	modelDiminta := strings.TrimSpace(req.ModelID)
	if modelDiminta == "" || len(modelDiminta) > 200 {
		httpx.BadRequest(w, r, "invalid_parameter", "model_id wajib diisi (nama kanonik, alias, atau UUID model, maksimal 200 karakter)")
		return
	}
	caps := []string{upstream.CapText}
	for _, c := range req.Capabilities {
		if !slices.Contains(kapabilitasSimulasi, c) {
			httpx.BadRequest(w, r, "invalid_parameter",
				"capabilities hanya boleh memuat vision, tools, dan/atau reasoning (text selalu ikut; embeddings permukaan lain)")
			return
		}
		if !slices.Contains(caps, c) {
			caps = append(caps, c)
		}
	}
	if req.InputTokens < 0 || req.InputTokens > batasTokenSimulasi ||
		req.OutputTokens < 0 || req.OutputTokens > batasTokenSimulasi {
		httpx.BadRequest(w, r, "invalid_parameter", "input_tokens dan output_tokens harus antara 0 dan 4000000")
		return
	}

	if h.engine == nil || h.modelRepo == nil || h.providerRepo == nil {
		tidakTersedia(w, r, "simulasi_tidak_tersedia", "mesin routing simulasi tidak terpasang pada instalasi ini")
		return
	}

	ctx := r.Context()
	model, err := h.modelRepo.Resolve(ctx, modelDiminta)
	if err != nil {
		mapRepoError(w, r, err, "model")
		return
	}
	if model == nil {
		httpx.NotFound(w, r, "model tidak ditemukan")
		return
	}

	// Query kandidat yang sama dengan jalur permintaan: provider
	// bersama aktif, snapshot tak sehat segar disisihkan. Tanpa
	// OwnerUserID berarti BYOK tidak ikut (catatanKandidatBersama).
	cands, err := h.providerRepo.RouteCandidates(ctx, upstream.RouteQuery{ModelID: model.ID})
	if err != nil {
		mapRepoError(w, r, err, "kandidat rute")
		return
	}

	rreq := router.Request{
		ModelID:      model.ID,
		ModelName:    model.ModelID,
		Capabilities: caps,
		Streaming:    req.Streaming,
		Tokens:       router.TokenEstimate{InputTokens: req.InputTokens, OutputTokens: req.OutputTokens},
	}
	hasil, err := h.engine.Simulate(ctx, rreq, cands)
	if err != nil {
		// Aturan tidak terbaca: mengaku gagal, bukan menampilkan
		// "tidak ada aturan" yang belum terbukti (lihat
		// Engine.Simulate).
		h.gagalInternal(w, r, "simulasi routing: aturan tidak bisa dibaca", err)
		return
	}

	dto := simulasiRoutingDTO{
		Hipotesis:  true,
		DihitungAt: time.Now().UTC(),
		Model:      simulasiModelDTO{ID: model.ID, ModelID: model.ModelID, Aktif: model.Enabled},
		Strategi:   string(hasil.Strategy),
		Masukan: simulasiMasukanDTO{
			Capabilities: caps, Streaming: req.Streaming,
			InputTokens: req.InputTokens, OutputTokens: req.OutputTokens,
		},
		Kandidat: []simulasiKandidatDTO{},
		Gugur:    []simulasiGugurDTO{},
		Catatan: []string{
			catatanTanpaKunciKebijakan,
			catatanKandidatBersama,
			catatanTanpaExecutor,
		},
	}
	if !model.Enabled {
		dto.Catatan = append(dto.Catatan, catatanModelNonaktif)
	}

	combo := hasil.Rule.Combo()
	if hasil.Rule != nil {
		dto.Aturan = &simulasiAturanDTO{
			ID: hasil.Rule.ID, Name: hasil.Rule.Name,
			Strategy: string(hasil.Rule.Strategy), Combo: combo,
		}
	}
	if combo {
		// Urutan gabungan lintas model resep bukan keputusan model
		// jangkar; menampilkan daftar jangkarnya saja akan berbohong
		// soal urutan percobaan. Aturannya tetap dilaporkan.
		dto.Catatan = append(dto.Catatan, catatanComboTidakSimulasi)
		_ = h.respond(w, r, http.StatusOK, dto)
		return
	}

	switch hasil.Strategy {
	case router.StrategyWeighted:
		dto.Catatan = append(dto.Catatan, catatanWeightedSampel)
	case router.StrategyRoundRobin:
		dto.Catatan = append(dto.Catatan, catatanRoundRobinIntip)
	case router.StrategyLowestCost:
		if req.InputTokens == 0 && req.OutputTokens == 0 {
			dto.Catatan = append(dto.Catatan, catatanBiayaBasisSatuan)
		}
	}

	totalBobot := 0
	for _, ks := range hasil.Kandidat {
		if ks.Lolos {
			totalBobot += ks.BobotEfektif
		}
	}
	for _, ks := range hasil.Kandidat {
		c := ks.Candidate
		if !ks.Lolos {
			dto.Gugur = append(dto.Gugur, simulasiGugurDTO{
				ProviderID: c.ProviderID, ProviderName: c.ProviderName,
				UpstreamModelName: c.UpstreamModelName, Alasan: string(ks.Alasan),
			})
			continue
		}
		baris := simulasiKandidatDTO{
			Urutan: ks.Urutan, ProviderID: c.ProviderID, ProviderName: c.ProviderName,
			UpstreamModelName: c.UpstreamModelName, Prioritas: c.Priority,
			BobotEfektif: ks.BobotEfektif, MaksKonteks: c.MaxContextWindow,
			SupportsVision: c.SupportsVision, SupportsReason: c.SupportsReasoning,
		}
		if hasil.Strategy == router.StrategyWeighted && totalBobot > 0 {
			peluang := math.Round(float64(ks.BobotEfektif)/float64(totalBobot)*1000) / 10
			baris.PeluangPersen = &peluang
		}
		if ks.LatensiTerukur {
			ms := ks.Latensi.Milliseconds()
			baris.LatensiMS = &ms
		}
		if ks.BiayaTerukur {
			biaya := ks.Biaya.Decimal()
			baris.BiayaUSD = &biaya
		}
		dto.Kandidat = append(dto.Kandidat, baris)
	}

	_ = h.respond(w, r, http.StatusOK, dto)
}
