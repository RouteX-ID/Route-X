package admin

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/observability"
	"github.com/NexGen-X/Route-X/internal/providers"
)

// listProviderModels mengembalikan daftar pemetaan model yang terhubung ke provider tertentu.
func (h *Handlers) listProviderModels(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// Isolasi BYOK: pastikan pemanggil berhak mengakses provider ini
	if _, err := h.authorizeProviderAccess(ctx, id); err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	mappings, err := h.modelRepo.ListProviderModels(ctx, upstream.ProviderModelFilter{ProviderID: id})
	if err != nil {
		mapRepoError(w, r, err, "pemetaan provider model")
		return
	}

	dtos := make([]ModelMappingDTO, 0, len(mappings))
	for _, pm := range mappings {
		dtos = append(dtos, toModelMappingDTO(pm))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[ModelMappingDTO]{
		Items: dtos,
	})
}

type addProviderModelReq struct {
	Name string `json:"name"`
}

// addProviderModel menambahkan pemetaan model secara manual ke provider yang dipilih.
func (h *Handlers) addProviderModel(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	p, err := h.authorizeProviderAccess(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	var req addProviderModelReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		httpx.BadRequest(w, r, "missing_name", "nama model wajib diisi")
		return
	}

	// Cari atau buat model kanonik terlebih dahulu. Kemampuan bawaan memakai
	// nilai yang dikenali constraint models_capabilities_known (migrasi 0004):
	// "chat"/"streaming" BUKAN kemampuan sah dan membuat Create selalu gagal.
	m, err := h.modelRepo.GetByModelID(ctx, name)
	if errors.Is(err, repo.ErrNotFound) {
		m, err = h.modelRepo.Create(ctx, upstream.CreateModelParams{
			ModelID:      name,
			DisplayName:  name,
			Capabilities: []string{upstream.CapText},
		})
		if err != nil {
			mapRepoError(w, r, err, "model")
			return
		}
	} else if err != nil {
		mapRepoError(w, r, err, "model")
		return
	}

	pm, err := h.modelRepo.AttachProvider(ctx, upstream.AttachProviderParams{
		ModelID:           m.ID,
		ProviderID:        p.ID,
		UpstreamModelName: name,
	})
	if err != nil {
		if errors.Is(err, repo.ErrConflict) {
			// Putaran #44 (C-K1): konflik adalah 409 — openapi
			// mendokumentasikan 409 untuk endpoint ini dan
			// mapRepoError memetakan ErrConflict yang sama ke 409;
			// versi lama menjawab 400, satu-satunya jalur konflik
			// yang menyimpang. Kode spesifiknya dipertahankan.
			httpx.WriteError(w, r, http.StatusConflict, httpx.ErrTypeInvalidRequest, "already_attached", "model ini sudah terhubung ke provider")
			return
		}
		mapRepoError(w, r, err, "pemetaan provider model")
		return
	}

	h.writeAudit(ctx, r, "add_provider_model", "provider_model", pm.ID, map[string]any{
		"provider_id": p.ID,
		"model_name":  name,
	})

	_ = h.respond(w, r, http.StatusCreated, toModelMappingDTO(pm))
}

type testProviderModelReq struct {
	Model string `json:"model"`
}

// testProviderModel menguji konektivitas model tertentu langsung ke provider upstream.
func (h *Handlers) testProviderModel(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	p, err := h.authorizeProviderAccess(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	var req testProviderModelReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}
	modelName := strings.TrimSpace(req.Model)
	if modelName == "" {
		httpx.BadRequest(w, r, "missing_model", "nama model untuk pengujian wajib diisi")
		return
	}

	if h.factory == nil {
		tidakTersedia(w, r, "factory_unavailable", "pabrik provider tidak tersedia")
		return
	}

	adapter, err := h.factory.ProviderFor(ctx, p)
	if err != nil {
		h.gagalHulu(w, r, "gagal menyiapkan adapter untuk uji model provider", "adapter_error",
			"Gagal menyiapkan adapter provider untuk pengujian model", err)
		return
	}

	testCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()

	start := time.Now()
	// B-1248: lantai token uji 256, bukan 1. Model varian thinking
	// menghitung token thinking DI DALAM max_tokens, jadi anggaran 1
	// token habis untuk thinking dan kandidat kembali hanya berisi
	// part thought/thoughtSignature tanpa teks — penjaga kekosongan
	// B-298 lalu menolaknya sebagai 502 walau modelnya sehat. 256
	// memberi ruang thinking singkat selesai dan teks keluar, dan
	// biayanya tetap sepele untuk panggilan diagnostik. Ditetapkan
	// eksplisit (bukan dihilangkan) supaya anggaran uji selalu
	// terbatas dan dapat diprediksi.
	maxT := 256
	chatReq := &providers.ChatRequest{
		Model:     modelName,
		MaxTokens: &maxT,
		Messages: []providers.Message{
			{Role: providers.RoleUser, Content: "ping"},
		},
	}

	resp, chatErr := adapter.ChatCompletion(testCtx, chatReq)
	duration := time.Since(start)
	latMS := int(duration.Milliseconds())

	// Jejak akuntansi diagnostik (B-191): panggilan ini MEMAKAI token
	// upstream sungguhan, jadi ia wajib tampak sebagai baris requests —
	// sebelumnya respons dibuang dan pemakaiannya tidak tercatat di mana
	// pun. Penulisannya best-effort: kegagalannya tidak boleh mengubah
	// hasil uji yang dilaporkan ke admin.
	h.catatJejakUjiModel(ctx, r, p, modelName, resp, chatErr, latMS)

	if chatErr != nil {
		_ = h.respond(w, r, http.StatusOK, TestModelResponseDTO{
			Status:    "error",
			LatencyMS: latMS,
			Error:     chatErr.Error(),
		})
		return
	}

	_ = h.respond(w, r, http.StatusOK, TestModelResponseDTO{
		Status:    "success",
		LatencyMS: latMS,
		Message:   fmt.Sprintf("Model %s berhasil merespons (%d ms)", modelName, latMS),
	})
}

// catatJejakUjiModel menulis SATU baris requests diagnostik untuk satu
// panggilan uji model (B-191).
//
// Ini pengecualian akuntansi yang SADAR dan kini TERLIHAT: uji model
// melewati jalur gateway (tanpa gerbang anggaran, tanpa pencatatan
// pemakaian anggaran), tetapi ia mengonsumsi token upstream sungguhan —
// meninggalkannya tanpa baris berarti ada pemakaian yang tidak tampak di
// halaman Requests maupun total mana pun. Barisnya ditandai lewat kolom
// endpoint yang memuat pola rute admin uji-model itu sendiri, dan
// Unpriced mengikuti semantik B-190: token terpakai di sini tidak pernah
// dihargai, jadi total > 0 berarti belum berharga — bukan gratis.
// Kegagalan menulis hanya dicatat sebagai WARN; hasil uji untuk admin
// tidak pernah diubah oleh kegagalan diagnostik.
func (h *Handlers) catatJejakUjiModel(ctx context.Context, r *http.Request, p *upstream.Provider, modelName string, resp *providers.ChatResponse, chatErr error, latMS int) {
	if h.trafficRepo == nil {
		return
	}
	endpoint := ""
	if rc := chi.RouteContext(r.Context()); rc != nil {
		endpoint = rc.RoutePattern()
	}
	rec := traffic.Record{
		RequestID:      observability.RequestIDFrom(ctx),
		Method:         http.MethodPost,
		Endpoint:       endpoint,
		RequestedModel: modelName,
		ProviderID:     &p.ID,
		ProviderName:   &p.Name,
		UpstreamModel:  &modelName,
		StatusCode:     http.StatusOK,
		LatencyMS:      latMS,
	}
	if principal, ok := auth.PrincipalFrom(ctx); ok && principal != nil {
		uid := principal.User.ID
		rec.UserID = &uid
	}
	if resp != nil {
		rec.InputTokens = max(resp.Usage.InputTokens, 0)
		rec.OutputTokens = max(resp.Usage.OutputTokens, 0)
		rec.CachedInputTokens = max(resp.Usage.CachedInputTokens, 0)
		rec.ReasoningTokens = max(resp.Usage.ReasoningTokens, 0)
		rec.TotalTokens = max(resp.Usage.TotalTokens, 0)
		if rec.TotalTokens == 0 {
			// B-352: jumlah cadangan yang sama kelasnya dengan
			// adapter — jenuh lewat TambahToken, bukan membungkus.
			rec.TotalTokens = providers.TambahToken(rec.InputTokens, rec.OutputTokens)
		}
		rec.Unpriced = rec.TotalTokens > 0
	}
	if chatErr != nil {
		rec.StatusCode = http.StatusBadGateway
		var perr *providers.Error
		if errors.As(chatErr, &perr) {
			if perr.StatusCode > 0 {
				rec.StatusCode = perr.StatusCode
			}
			if perr.Kind != "" {
				et := string(perr.Kind)
				rec.ErrorType = &et
			}
			if perr.UpstreamCode != "" {
				ec := perr.UpstreamCode
				rec.ErrorCode = &ec
			}
		}
		em := chatErr.Error()
		rec.ErrorMessage = &em
	}
	if _, _, err := h.trafficRepo.Insert(ctx, rec); err != nil {
		h.logger.WarnContext(ctx, "jejak diagnostik uji model gagal ditulis",
			"provider", p.Name, "model", modelName, "error", err)
	}
}
