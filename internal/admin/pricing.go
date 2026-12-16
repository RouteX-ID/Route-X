package admin

import (
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/database/seed"
	"github.com/NexGen-X/Route-X/internal/httpx"
)

// -----------------------------------------------------------------------------
// Pricing Handlers
// -----------------------------------------------------------------------------

type setPriceReq struct {
	InputPer1MUSD  string `json:"input_per_1m_usd"`
	OutputPer1MUSD string `json:"output_per_1m_usd"`
	// CachedInputPer1MUSD OPSIONAL: tidak diisi (atau string kosong) berarti
	// harga cache-read mengikuti harga input — semantik nil pada repo. Versi
	// lama mewajibkannya, sehingga keadaan "ikuti input" tidak bisa dinyatakan
	// sama sekali, dan "0" yang diketik operator tersimpan sebagai harga
	// eksplisit nol yang membuat seluruh cache-read tertagih $0 (audit3 V-AB-13).
	// Nilai "0" yang DIISI tetap dihormati sebagai nol eksplisit.
	CachedInputPer1MUSD *string `json:"cached_input_per_1m_usd"`
}

func (h *Handlers) setPricing(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	mappingID := chi.URLParam(r, "mapping_id")

	var req setPriceReq
	if err := decodeJSON(r, &req); err != nil {
		tolakDecodeJSON(w, r, err)
		return
	}

	inUSD, err := upstream.ParseUSD(req.InputPer1MUSD)
	if err != nil {
		httpx.BadRequest(w, r, "invalid_price", "input_per_1m_usd tidak valid: "+err.Error())
		return
	}
	outUSD, err := upstream.ParseUSD(req.OutputPer1MUSD)
	if err != nil {
		httpx.BadRequest(w, r, "invalid_price", "output_per_1m_usd tidak valid: "+err.Error())
		return
	}
	var cachedUSD *upstream.USD
	if req.CachedInputPer1MUSD != nil && strings.TrimSpace(*req.CachedInputPer1MUSD) != "" {
		v, err := upstream.ParseUSD(*req.CachedInputPer1MUSD)
		if err != nil {
			httpx.BadRequest(w, r, "invalid_price", "cached_input_per_1m_usd tidak valid: "+err.Error())
			return
		}
		cachedUSD = &v
	}

	// B-498: permukaan ke-22 keluarga nilai-sama B-469 yang lolos
	// dari enumerasi 21 permukaan — endpoint set harga ini tidak
	// membandingkan apa pun, jadi POST harga yang PERSIS sama
	// dengan yang berlaku tetap menutup baris riwayat lama, membuka
	// baris identik baru, menginvalidasi cache harga, dan menulis
	// audit "set_pricing". Kini dibandingkan dulu dengan harga
	// berlaku (PricingRepo.Current): identik → 200 diam dengan
	// keadaan tersimpan, tanpa baris/audit/invalidasi — gaya
	// endpoint set keluarga ini. Perbandingan memuat Reasoning:
	// Set di bawah selalu menulis reasoning NULL, jadi harga
	// berlaku yang reasoning-nya terisi BUKAN no-op untuk
	// permintaan ini.
	//
	// B-519 (sapuan mekanis SEMUA field yang ditulis Set terhadap
	// yang dibandingkan gerbang ini): Input ✓, Output ✓,
	// CachedInput ✓, Reasoning ✓ (keempatnya di atas); Currency
	// dan Source kini ikut dibandingkan — Set menulis keduanya
	// dari nilai bawaan (DefaultCurrency/DefaultPriceSource)
	// karena permintaan tidak menerimanya, jadi baris berlaku
	// yang currency/source-nya menyimpang dari bawaan BUKAN
	// no-op: POST identik harus menulis baris koreksi, bukan
	// ditelan. Dua field Set yang lain sengaja di luar
	// perbandingan nilai: EffectiveFrom bersifat temporal (yang
	// akan ditulis adalah now(); interaksinya adalah konflik
	// B-520 di bawah, bukan kesamaan nilai) dan CreatedBy adalah
	// metadata kepengarangan baris (harga yang keadaannya
	// identik tidak bergantung pada siapa penulisnya).
	//
	// B-520: penilaian konflik MENDAHULUI jalan pintas no-op.
	// Baris terbuka ber-effective_from masa depan membuat Set
	// pasti ErrConflict; tanpa pemeriksaan ini, POST yang
	// identik dengan harga yang sedang berlaku lolos 200 dari
	// gerbang di atas dan konfliknya tertelan diam-diam.
	pricingRepo := upstream.NewPricingRepo(h.pool)
	if cur, err := pricingRepo.Current(ctx, mappingID); err == nil {
		adaDepan, errDepan := pricingRepo.AdaHargaMasaDepanTerbuka(ctx, mappingID)
		if errDepan != nil {
			mapRepoError(w, r, errDepan, "harga model")
			return
		}
		if !adaDepan && cur.Input == inUSD && cur.Output == outUSD &&
			ptrSama(cur.CachedInput, cachedUSD) && cur.Reasoning == nil &&
			cur.Currency == upstream.DefaultCurrency && cur.Source == upstream.DefaultPriceSource {
			_ = h.respond(w, r, http.StatusOK, toPriceDTO(cur))
			return
		}
	} else if !errors.Is(err, repo.ErrNotFound) {
		mapRepoError(w, r, err, "harga model")
		return
	}

	var price *upstream.Price
	txErr := repo.InTx(ctx, h.pool, func(q repo.Querier) error {
		txRepo := upstream.NewPricingRepo(q)
		p, err := txRepo.Set(ctx, upstream.SetPriceParams{
			ProviderModelID: mappingID,
			Input:           inUSD,
			Output:          outUSD,
			CachedInput:     cachedUSD,
		})
		if err != nil {
			return err
		}
		price = p
		return nil
	})

	if txErr != nil {
		mapRepoError(w, r, txErr, "harga model")
		return
	}

	// Cuplikan harga di memori dibatalkan supaya harga baru menagih seketika di
	// instance ini, bukan sampai 30 detik kemudian (audit3 V-AB-09; Pricer.
	// Invalidate sebelumnya tidak punya satu pun pemanggil).
	if h.priceCache != nil {
		h.priceCache.Invalidate()
	}

	auditData := map[string]any{"input": inUSD.String(), "output": outUSD.String()}
	if cachedUSD != nil {
		auditData["cached"] = cachedUSD.String()
	}
	h.writeAudit(ctx, r, "set_pricing", "provider_model", mappingID, auditData)
	_ = h.respond(w, r, http.StatusCreated, toPriceDTO(price))
}

// getPricingReference menawarkan harga acuan resmi untuk satu pemetaan.
//
// Harga acuan katalog seed (seed.ReferencePriceFor) sebelumnya yatim: tidak
// ada satu pun pemanggil produksi, jadi operator yang memasang harga tidak
// pernah ditawari angka resmi beserta asalnya dan harus mengetik dari ingatan
// (audit3 V-AB-12). Endpoint ini hanya MENAWARKAN — memasangnya tetap
// keputusan operator lewat setPricing, karena harga acuan bisa berubah dan
// menanamnya otomatis adalah persis kesalahan yang dihindari katalog itu.
func (h *Handlers) getPricingReference(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	mappingID := chi.URLParam(r, "mapping_id")

	pm, err := h.modelRepo.GetProviderModel(ctx, mappingID)
	if err != nil {
		mapRepoError(w, r, err, "pemetaan provider model")
		return
	}
	prov, err := h.providerRepo.Get(ctx, pm.ProviderID)
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	dto := ReferencePriceDTO{ProviderKind: prov.Kind, UpstreamModel: pm.UpstreamModelName}
	if ref := seed.ReferencePriceFor(prov.Kind, pm.UpstreamModelName); ref != nil {
		dto = dtoReferencePrice(ref)
	}
	_ = h.respond(w, r, http.StatusOK, dto)
}

// dtoReferencePrice mengubah satu entri katalog seed menjadi DTO berstatus
// tersedia. Satu jalur konversi untuk endpoint per-pemetaan maupun katalog
// global, supaya angka dan asal yang ditampilkan tidak bisa berbeda.
func dtoReferencePrice(ref *seed.ReferencePrice) ReferencePriceDTO {
	dto := ReferencePriceDTO{
		Available:     true,
		ProviderKind:  ref.ProviderKind,
		UpstreamModel: ref.UpstreamModelName,
		Source:        ref.Source,
		FetchedOn:     ref.FetchedOn,
	}
	input := ref.Input.Decimal()
	output := ref.Output.Decimal()
	dto.InputPer1MUSD = &input
	dto.OutputPer1MUSD = &output
	if ref.CachedInput != nil {
		cached := ref.CachedInput.Decimal()
		dto.CachedInputPer1MUSD = &cached
	}
	return dto
}

// listReferencePriceCatalog mengembalikan SELURUH katalog harga acuan
// bawaan yang dikenal sistem (B-090).
//
// Sumbernya satu-satunya seed.ReferencePrices — himpunan kecil yang asal
// angkanya tercatat. Endpoint ini TIDAK mengarang katalog pasar: field
// note pada respons menyatakan cakupannya apa adanya, dan model yang tidak
// punya entri di sini tetap "harga belum diatur" di dashboard.
func (h *Handlers) listReferencePriceCatalog(w http.ResponseWriter, r *http.Request) {
	prices := seed.ReferencePrices()
	items := make([]ReferencePriceDTO, 0, len(prices))
	for i := range prices {
		items = append(items, dtoReferencePrice(&prices[i]))
	}
	_ = h.respond(w, r, http.StatusOK, ReferencePriceCatalogDTO{
		Items: items,
		Note:  "Daftar ini adalah seluruh harga acuan bawaan yang dikenal sistem (katalog seed), bukan katalog harga pasar yang lengkap. Model tanpa entri di sini tidak punya acuan yang bisa dipertanggungjawabkan dan harganya diisi operator sendiri.",
	})
}

func (h *Handlers) listPricingHistory(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	mappingID := chi.URLParam(r, "mapping_id")

	// LS-03: ?limit= dibaca tervalidasi seperti daftar lain
	// (limitQueryAtau400); sebelumnya diabaikan diam-diam.
	limit, ok := limitQueryAtau400(w, r)
	if !ok {
		return
	}

	page := repo.Page{
		Limit:  limit,
		Cursor: r.URL.Query().Get("cursor"),
	}

	items, next, err := h.pricingRepo.History(ctx, mappingID, page)
	if err != nil {
		mapRepoError(w, r, err, "riwayat harga")
		return
	}

	prices := make([]PriceDTO, 0, len(items))
	for _, p := range items {
		prices = append(prices, toPriceDTO(p))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[PriceDTO]{
		Items:      prices,
		NextCursor: next,
	})
}
