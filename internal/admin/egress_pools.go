package admin

import (
	"crypto/tls"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/security"
)

// -----------------------------------------------------------------------------
// Egress Pools Handlers
// -----------------------------------------------------------------------------

func (h *Handlers) listEgressPools(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var enabled *bool
	if en, ada, ok := boolQueryAtau400(w, r, "enabled"); !ok {
		return
	} else if ada {
		enabled = &en
	}

	items, err := h.egressRepo.List(ctx, enabled)
	if err != nil {
		mapRepoError(w, r, err, "egress pool")
		return
	}

	pools := make([]EgressPoolDTO, 0, len(items))
	for _, ep := range items {
		pools = append(pools, toEgressPoolDTO(ep))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[EgressPoolDTO]{
		Items: pools,
	})
}

func (h *Handlers) getEgressPool(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	ep, err := h.egressRepo.Get(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "egress pool")
		return
	}

	_ = h.respond(w, r, http.StatusOK, toEgressPoolDTO(ep))
}

type createEgressReq struct {
	Name string `json:"name"`
	// Description adalah pointer supaya PUT bisa membedakan "field tidak
	// dikirim" (biarkan) dari "dikirim kosong" (kosongkan) — B-116 butir 1:
	// field ini dulu diterima lalu hilang karena tidak ada kolom/DTO-nya.
	Description *string `json:"description"`
	Kind        string  `json:"kind"`
	ProxyURL    string  `json:"proxy_url"`
	Enabled     *bool   `json:"enabled"`
	Weight      *int    `json:"weight"`
	Region      *string `json:"region"`
}

func (h *Handlers) createEgressPool(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var req createEgressReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}
	// B-1514: cek kosong berjalan SEBELUM validator — urutan lama
	// membuat cabang missing_proxy_url tak pernah tercapai, karena
	// ValidateProxyURL menolak URL kosong lebih dulu sebagai
	// invalid_proxy_url (skema kosong). Kosong adalah kasus
	// tersendiri, sejajar penjaga "!= \"\"" di updateEgressPool.
	if req.ProxyURL == "" {
		httpx.BadRequest(w, r, "missing_proxy_url", "proxy_url wajib diisi")
		return
	}
	if err := security.ValidateProxyURL(req.ProxyURL, h.ssrfPolicy()); err != nil {
		httpx.BadRequest(w, r, "invalid_proxy_url", err.Error())
		return
	}

	kind := strings.TrimSpace(strings.ToLower(req.Kind))
	if kind == "" {
		kind = "http"
	}

	var actorID *string
	if p, ok := auth.PrincipalFrom(ctx); ok && p != nil {
		actorID = &p.User.ID
	}

	description := ""
	if req.Description != nil {
		description = *req.Description
	}
	ep, err := h.egressRepo.Create(ctx, upstream.CreateEgressParams{
		Name:        req.Name,
		Kind:        kind,
		Description: description,
		ProxyURL:    security.Secret(req.ProxyURL),
		Enabled:     req.Enabled,
		Weight:      req.Weight,
		Region:      req.Region,
		CreatedBy:   actorID,
	})
	if err != nil {
		mapRepoError(w, r, err, "egress pool")
		return
	}

	h.writeAudit(ctx, r, "create", "egress_pool", ep.ID, map[string]any{"name": ep.Name})

	// B-339: pool egress baru mengubah jalur hulu yang bisa
	// melayani; kosongkan cache respons seperti mutasi kredensial
	// lain (B-258).
	h.kosongkanCacheRespons(ctx)

	_ = h.respond(w, r, http.StatusCreated, toEgressPoolDTO(ep))
}

func (h *Handlers) updateEgressPool(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// B-659: region dibaca mentah dengan fieldNullable pencatat
	// kehadiran. Region adalah field nullable yang Clear-nya dieja
	// "" (lewat terjemahan di bawah), tetapi null pada penunjuk
	// polos createEgressReq melebur menjadi "tidak dikirim" dan
	// hilang senyap di balik 200 bila tercampur perubahan lain.
	var mentah struct {
		createEgressReq
		Region fieldNullable[string] `json:"region"`
	}
	if err := decodeJSON(r, &mentah); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}
	req := mentah.createEgressReq

	if req.ProxyURL != "" {
		if err := security.ValidateProxyURL(req.ProxyURL, h.ssrfPolicy()); err != nil {
			httpx.BadRequest(w, r, "invalid_proxy_url", err.Error())
			return
		}
	}

	var params upstream.UpdateEgressParams
	if req.Name != "" {
		params.Name = &req.Name
	}
	if req.Kind != "" {
		kindNorm := strings.TrimSpace(strings.ToLower(req.Kind))
		params.Kind = &kindNorm
	}
	// Description diteruskan apa adanya bila field-nya dikirim (termasuk
	// kosong = kosongkan); absen berarti biarkan (B-116 butir 1).
	params.Description = req.Description
	params.Enabled = req.Enabled
	params.Weight = req.Weight
	if mentah.Region.Disebut {
		// Satu kontrak Clear untuk region: null dan "" sama-sama
		// mengosongkan ke NULL (sebelumnya "" tersimpan sebagai
		// string kosong — representasi kedua untuk keadaan yang
		// sama — dan null hilang senyap).
		if mentah.Region.Nilai == nil || *mentah.Region.Nilai == "" {
			params.Region = upstream.Clear[string]()
		} else {
			params.Region = upstream.Set(*mentah.Region.Nilai)
		}
	}

	// B-270: mutasi dua langkah (field + URL proxy) dan auditnya berjalan
	// dalam SATU transaksi — pola updateProvider. Sebelumnya Update
	// ter-commit lebih dulu dan SetProxyURL menyusul sebagai query terpisah:
	// kegagalan langkah kedua meninggalkan mutasi pertama permanen TANPA
	// baris audit (audit hanya ditulis sesudah keduanya berhasil).
	// B-306: permintaan yang HANYA membawa proxy_url (rotasi kredensial
	// murni dari klien API langsung) tidak punya field untuk Update —
	// memanggilnya membuat repo menolak dengan ErrNoChanges dan seluruh
	// PUT gagal 500 sebelum rotasinya sempat berjalan. Update kini
	// hanya dipanggil bila memang ada perubahan field; proxy_url
	// menyusul lewat SetProxyURL seperti sebelumnya, tetap dalam
	// transaksi dan audit yang sama (B-270).
	adaPerubahanField := params.Name != nil || params.Kind != nil || params.Description != nil ||
		params.Enabled != nil || params.Weight != nil || params.Region.Set

	// B-469: nilai-sama bukan perubahan (lihat updateProvider) —
	// termasuk proxy_url: URL yang sama dengan yang tersimpan
	// (dibaca lewat jalur diagnostik repo) tidak memicu penulisan
	// ulang, audit, maupun siraman cache. Pemeriksaan ini berjalan
	// SEBELUM transaksi; yang tidak disebut apa pun tetap jatuh ke
	// ErrNoChanges di dalam transaksi seperti sebelumnya (B-306).
	if adaPerubahanField || req.ProxyURL != "" {
		ada, err := h.egressRepo.Get(ctx, id)
		if err != nil {
			mapRepoError(w, r, err, "egress pool")
			return
		}
		sama := samaBilaDisebut(params.Name, &ada.Name) &&
			samaBilaDisebut(params.Kind, &ada.Kind) &&
			samaBilaDisebut(params.Description, &ada.Description) &&
			samaBilaDisebut(params.Enabled, &ada.Enabled) &&
			samaBilaDisebut(params.Weight, &ada.Weight) &&
			optSama(params.Region.Set, params.Region.Value, ada.Region)
		if sama && req.ProxyURL != "" {
			proxyAda, err := h.egressRepo.ProxyURLDiagnostik(ctx, id)
			if err != nil {
				mapRepoError(w, r, err, "egress pool")
				return
			}
			sama = proxyAda.Reveal() == req.ProxyURL
		}
		if sama {
			mapRepoError(w, r, upstream.ErrNoChanges, "egress pool")
			return
		}
		// Putaran #53: URL pool yang BERUBAH mengubah kelas pasangan
		// yang sudah terikat pada pool ini — validasi URL baru melawan
		// base_url seluruh pemakai pool (provider + kredensial) sebelum
		// transaksi, dengan penolakan B-1304 yang sama.
		if req.ProxyURL != "" {
			proxyAda, err := h.egressRepo.ProxyURLDiagnostik(ctx, id)
			if err != nil {
				mapRepoError(w, r, err, "egress pool")
				return
			}
			if proxyAda.Reveal() != req.ProxyURL {
				if !h.validasiPasanganPoolBerubah(w, r, id, req.ProxyURL) {
					return
				}
			}
		}
	}

	var ep *upstream.EgressPool
	err := repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txRepo := h.egressRepo.WithQuerier(q)
		var err error
		if adaPerubahanField {
			ep, err = txRepo.Update(ctx, id, params)
			if err != nil {
				return err
			}
		}
		if req.ProxyURL != "" {
			ep, err = txRepo.SetProxyURL(ctx, id, security.Secret(req.ProxyURL))
			if err != nil {
				return err
			}
		}
		if ep == nil {
			// Tidak ada perubahan field dan tidak ada proxy_url: tidak
			// ada yang dikerjakan — 400 no_changes lewat mapRepoError.
			return upstream.ErrNoChanges
		}
		return h.writeAuditTx(ctx, q, r, "update", "egress_pool", ep.ID, map[string]any{"name": ep.Name})
	})
	if err != nil {
		mapRepoError(w, r, err, "egress pool")
		return
	}

	// B-339: pool yang berubah mengubah jalur hulu yang melayani;
	// kosongkan cache respons (lihat createEgressPool).
	h.kosongkanCacheRespons(ctx)

	_ = h.respond(w, r, http.StatusOK, toEgressPoolDTO(ep))
}

func (h *Handlers) deleteEgressPool(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	if err := h.egressRepo.Delete(ctx, id); err != nil {
		mapRepoError(w, r, err, "egress pool")
		return
	}

	h.writeAudit(ctx, r, "delete", "egress_pool", id, nil)

	// B-339: pool terhapus tidak lagi melayani; kosongkan cache
	// respons (lihat createEgressPool).
	h.kosongkanCacheRespons(ctx)

	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "deleted"})
}

// testEgressPool melakukan uji konektivitas riil ke jalur proxy keluar via endpoint Cloudflare trace,
// mengukur latensi jaringan riil, serta mendeteksi IP keluar publik dan negara.
func (h *Handlers) testEgressPool(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	ep, err := h.egressRepo.Get(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "egress pool")
		return
	}

	// Diagnostik sengaja memakai varian tanpa syarat aktif: menguji pool
	// yang sedang dinonaktifkan adalah sah, sedangkan ProxyURL jalur lalu
	// lintas menolak pool nonaktif (audit3 V-EO-01).
	proxySecret, err := h.egressRepo.ProxyURLDiagnostik(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "egress pool proxy_url")
		return
	}

	proxyRaw := proxySecret.Reveal()
	if proxyRaw == "" {
		httpx.WriteError(w, r, http.StatusConflict, httpx.ErrTypeInvalidRequest, "empty_proxy_url", "URL proxy kosong")
		return
	}

	parsedProxy, err := url.Parse(proxyRaw)
	if err != nil {
		// err memuat URL proxy mentah beserta kredensialnya (*url.Error);
		// klien hanya menerima pernyataan bahwa formatnya tidak valid
		// (audit3 V-EO-23).
		h.logger.WarnContext(ctx, "URL proxy tersimpan tidak bisa diurai saat probe egress", "error", err)
		httpx.BadRequest(w, r, "invalid_proxy_url", "Format URL proxy tidak valid")
		return
	}

	// Dial ke proksi (dan fallback langsung bila proxy tidak menghidangkan koneksi)
	// diperiksa terhadap kebijakan SSRF — dulu transport ini tanpa DialContext
	// berpenjaga sehingga probe tidak tervalidasi (BE-002).
	ssrfPolicy := security.DefaultSSRFPolicy()
	if h.factory != nil {
		ssrfPolicy = h.factory.SSRFPolicy()
	}
	dialer := &net.Dialer{Timeout: 7 * time.Second}

	var transport *http.Transport
	var probeURL string
	var extraHeaders map[string]string
	// probeGatewayCF menandai probe ke URL gateway Cloudflare milik pool:
	// untuknya, respons HTTP apa pun (termasuk 401/404) berarti gateway ada
	// dan terjangkau — bukan kegagalan.
	probeGatewayCF := false

	// Klasifikasi dari host hasil uraian (KlasifikasiRelay), bukan substring
	// URL mentah (audit3 V-EO-08).
	jenisRelay, _ := security.KlasifikasiRelay(proxyRaw)
	if jenisRelay == security.RelayCloudflare {
		// Cloudflare AI Gateway adalah AI reverse proxy edge, bukan forward proxy HTTP CONNECT.
		// Yang diuji adalah URL gateway MILIK pool ini (akun + gateway di
		// path): versi lama mem-probe domain trace umum yang sama untuk
		// semua pool, sehingga gateway yang tidak pernah terbuat pun tampak
		// sehat (audit3 V-EO-05).
		transport = &http.Transport{
			DialContext:       security.GuardedDialContext(ssrfPolicy, dialer),
			TLSClientConfig:   &tls.Config{InsecureSkipVerify: false, MinVersion: tls.VersionTLS12},
			DisableKeepAlives: true,
		}
		probeURL = strings.TrimRight(proxyRaw, "/")
		if parsedProxy.User != nil {
			u := *parsedProxy
			u.User = nil
			probeURL = strings.TrimRight(u.String(), "/")
		}
		probeGatewayCF = true
	} else if jenisRelay == security.RelayDeno || jenisRelay == security.RelayWorker {
		// Deno Deploy & Cloudflare Workers adalah reverse proxy relay
		// generik dengan protokol yang sama (x-target-host/x-relay-token).
		transport = &http.Transport{
			DialContext:       security.GuardedDialContext(ssrfPolicy, dialer),
			TLSClientConfig:   &tls.Config{InsecureSkipVerify: false, MinVersion: tls.VersionTLS12},
			DisableKeepAlives: true,
		}
		probeURL = "https://" + parsedProxy.Host + "/cdn-cgi/trace"
		extraHeaders = map[string]string{"x-target-host": "cloudflare.com"}
		if parsedProxy.User != nil {
			if token, ok := parsedProxy.User.Password(); ok && token != "" {
				extraHeaders["x-relay-token"] = token
			}
		}
	} else {
		transport = &http.Transport{
			Proxy:             http.ProxyURL(parsedProxy),
			DialContext:       security.GuardedDialContext(ssrfPolicy, dialer),
			TLSClientConfig:   &tls.Config{InsecureSkipVerify: false, MinVersion: tls.VersionTLS12},
			DisableKeepAlives: true,
		}
		probeURL = "https://cloudflare.com/cdn-cgi/trace"
	}

	client := &http.Client{
		Transport: transport,
		Timeout:   7 * time.Second,
	}

	start := time.Now()
	probeReq, err := http.NewRequestWithContext(ctx, http.MethodGet, probeURL, nil)
	if err != nil {
		httpx.InternalError(w, r)
		return
	}
	probeReq.Header.Set("User-Agent", "Route-X-Probe/1.0")
	for k, v := range extraHeaders {
		probeReq.Header.Set(k, v)
	}

	resp, err := client.Do(probeReq)
	duration := int(time.Since(start).Milliseconds())

	now := time.Now().UTC()
	if err != nil {
		_ = h.egressRepo.RecordHealth(ctx, id, "unhealthy", nil)
		// B-272: hasil probe mengubah state pool (RecordHealth) — catat
		// auditnya seperti testWebhookPing mencatat test_ping.
		h.writeAudit(ctx, r, "test", "egress_pool", id, map[string]any{"status": "unhealthy"})
		_ = h.respond(w, r, http.StatusOK, EgressProbeResponseDTO{
			Status:    "unhealthy",
			Success:   false,
			CheckedAt: now,
			Message:   fmt.Sprintf("Gagal terhubung melalui proxy %s: %v", ep.Name, err),
			Error:     err.Error(),
		})
		return
	}
	defer resp.Body.Close()

	if probeGatewayCF {
		// Gateway milik pool menjawab: jalurnya sehat apa pun status
		// aplikasinya (gateway tanpa kredensial memang menjawab 401/404).
		if err := h.egressRepo.RecordHealth(ctx, id, "healthy", &duration); err != nil {
			h.logger.ErrorContext(ctx, "gagal mencatat health egress (healthy)",
				slog.String("id", id), slog.String("error", err.Error()))
		}
		h.writeAudit(ctx, r, "test", "egress_pool", id, map[string]any{"status": "healthy"})
		_ = h.respond(w, r, http.StatusOK, EgressProbeResponseDTO{
			Status:     "healthy",
			Success:    true,
			LatencyMS:  &duration,
			HTTPStatus: &resp.StatusCode,
			CheckedAt:  now,
			Message:    fmt.Sprintf("Gateway Cloudflare milik pool merespons HTTP %d (Latensi: %dms)", resp.StatusCode, duration),
		})
		return
	}

	if resp.StatusCode != http.StatusOK {
		// AUDIT FIX: kegagalan pencatatan health tidak lagi senyap.
		if err := h.egressRepo.RecordHealth(ctx, id, "unhealthy", nil); err != nil {
			h.logger.ErrorContext(ctx, "gagal mencatat health egress (unhealthy)",
				slog.String("id", id), slog.String("error", err.Error()))
		}
		h.writeAudit(ctx, r, "test", "egress_pool", id, map[string]any{"status": "unhealthy"})
		_ = h.respond(w, r, http.StatusOK, EgressProbeResponseDTO{
			Status:    "unhealthy",
			Success:   false,
			CheckedAt: now,
			Message:   fmt.Sprintf("Proxy merespons dengan kode status HTTP %d", resp.StatusCode),
			Error:     fmt.Sprintf("HTTP status %d", resp.StatusCode),
		})
		return
	}

	// AUDIT FIX: error baca body probe tidak lagi diabaikan — body terpotong
	// membuat exit IP kosong dilaporkan sebagai probe sehat tanpa sinyal apa pun.
	body, readErr := io.ReadAll(io.LimitReader(resp.Body, 4096))
	if readErr != nil {
		h.logger.WarnContext(ctx, "gagal membaca body probe egress",
			slog.String("id", id), slog.String("error", readErr.Error()))
	}
	lines := strings.Split(string(body), "\n")
	var exitIP, loc, colo string
	for _, l := range lines {
		parts := strings.SplitN(l, "=", 2)
		if len(parts) == 2 {
			k := strings.TrimSpace(parts[0])
			v := strings.TrimSpace(parts[1])
			switch k {
			case "ip":
				exitIP = v
			case "loc":
				loc = v
			case "colo":
				colo = v
			}
		}
	}

	// AUDIT FIX: kegagalan pencatatan health "healthy" juga tidak boleh senyap.
	if err := h.egressRepo.RecordHealth(ctx, id, "healthy", &duration); err != nil {
		h.logger.ErrorContext(ctx, "gagal mencatat health egress (healthy)",
			slog.String("id", id), slog.String("error", err.Error()))
	}
	h.writeAudit(ctx, r, "test", "egress_pool", id, map[string]any{"status": "healthy"})

	_ = h.respond(w, r, http.StatusOK, EgressProbeResponseDTO{
		Status:     "healthy",
		Success:    true,
		LatencyMS:  &duration,
		ExitIP:     exitIP,
		Country:    loc,
		Datacenter: colo,
		CheckedAt:  now,
		Message:    fmt.Sprintf("Koneksi berhasil (Latensi: %dms, IP Keluar: %s, Negara: %s)", duration, exitIP, loc),
	})
}
