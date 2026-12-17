package gateway

import (
	"context"
	"errors"
	"net/http"
	"sort"
	"strconv"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/apikey"
	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
)

// modelEntry adalah satu entri GET /v1/models dalam bentuk yang diharapkan klien OpenAI.
type modelEntry struct {
	ID      string `json:"id"`
	Object  string `json:"object"`
	Created int64  `json:"created"`
	OwnedBy string `json:"owned_by"`
}

// modelList adalah envelope daftar model, mengikuti bentuk paginasi OpenAI:
// first_id/last_id menandai tepi halaman yang dikembalikan dan has_more
// menyatakan masih ada entri sesudahnya. Keduanya nil pada daftar kosong.
type modelList struct {
	Object  string       `json:"object"`
	Data    []modelEntry `json:"data"`
	FirstID *string      `json:"first_id"`
	LastID  *string      `json:"last_id"`
	HasMore bool         `json:"has_more"`
}

// maxModelsPerPage membatasi satu halaman daftar model.
const maxModelsPerPage = 500

// maksHalamanKatalog membatasi putaran pengambilan katalog utuh di
// handler Models: 200 halaman x 500 model = 100.000 model, jauh di
// atas katalog yang masuk akal untuk gateway ini, tetapi cukup untuk
// menghentikan kursor repo yang rusak dan berputar tanpa akhir.
const maksHalamanKatalog = 200

// daftarAlias adalah kemampuan opsional ModelLister untuk menyebut alias tiap
// model. Dipenuhi *upstream.ModelRepo. Tanpa ini daftar hanya memuat nama
// kanonik — alias adalah tambahan katalog, bukan syarat daftar bisa disusun.
type daftarAlias interface {
	ListAliases(ctx context.Context, modelID string) ([]*upstream.Alias, error)
}

// Models melayani GET /v1/models.
//
// Yang didaftar adalah model yang dilayani GATEWAY INI, dari registry-nya sendiri — bukan
// hasil meneruskan /v1/models ke provider. Bedanya penting: daftar dari provider memuat
// model yang tidak punya pemetaan di sini dan tidak menyebut alias yang justru ditambahkan
// operator, sehingga klien akan meminta nama yang gagal dan tidak menemukan nama yang
// berhasil. Daftar ini juga menghormati pembatasan model pada API key pemanggil.
//
// Sejak audit3 (V-GW-34/35/37) daftar ini menepati tiga janji tambahan:
//
//   - Hanya model yang benar-benar bisa dilayani yang tampil: model tanpa satu
//     pun kandidat rute — yatim tanpa pemetaan provider — tidak lagi terdaftar
//     hanya untuk menjawab 503 saat dipakai, dan untuk key terbatas-provider,
//     model yang seluruh providernya terlarang bagi key itu ikut tersisih.
//   - Alias tampil sebagai entri sendiri, seperti yang dijanjikan dokumen:
//     alias bisa dipakai chat, jadi ia harus bisa ditemukan dari daftar.
//   - Paginasi limit/after_id OpenAI bekerja, dengan first_id/last_id/has_more
//     pada envelope. Tanpa parameter, seluruh katalog dikembalikan seperti
//     sebelumnya — klien yang sudah berjalan tidak berubah perilakunya.
func (h *Handlers) Models(w http.ResponseWriter, r *http.Request) {
	if h.lister == nil {
		// Daftar tidak bisa disusun tanpa sumbernya, dan membalas daftar KOSONG akan
		// membuat klien menyimpulkan gateway ini tidak melayani model apa pun.
		h.logger.ErrorContext(r.Context(), "GET /v1/models dipanggil tanpa ModelLister terpasang")
		httpx.InternalError(w, r)
		return
	}

	limit, afterID, ok := uraikanPaginasiModel(w, r)
	if !ok {
		return
	}

	// Seluruh katalog diambil dengan mengikuti kursor repo (B-175).
	// Satu panggilan List berhenti pada maxModelsPerPage dan kursor
	// lanjutannya dulu dibuang, sehingga katalog di atas 500 model
	// terpotong diam-diam — dan has_more pada envelope, yang dihitung
	// dari irisan yang sudah terambil, berbohong. Handler ini memang
	// membutuhkan katalog utuh: penyaringan keterlihatan, penggabungan
	// alias, dan pengurutan terjadi di ingatan, dan paginasi
	// limit/after_id klien diterapkan pada hasil gabungannya.
	aktif := true
	var models []*upstream.Model
	kursor := ""
	for halaman := 0; ; halaman++ {
		bagian, berikut, err := h.lister.List(r.Context(),
			upstream.ModelFilter{Enabled: &aktif},
			repo.Page{Limit: maxModelsPerPage, Cursor: kursor})
		if err != nil {
			h.logger.ErrorContext(r.Context(), "pengambilan daftar model gagal", "error", err)
			httpx.InternalError(w, r)
			return
		}
		models = append(models, bagian...)
		if berikut == "" {
			break
		}
		if halaman >= maksHalamanKatalog {
			h.logger.ErrorContext(r.Context(), "katalog model melewati batas halaman pengambilan",
				"batas_halaman", maksHalamanKatalog, "per_halaman", maxModelsPerPage)
			httpx.InternalError(w, r)
			return
		}
		kursor = berikut
	}

	p, _ := apikey.PrincipalFrom(r.Context())
	entri, ok := h.entriModelTerlihat(w, r, p, models)
	if !ok {
		return
	}
	entri, ok = h.tambahAliasAturan(w, r, entri)
	if !ok {
		return
	}

	// Kanonik dan alias diurutkan bersama menurut id: kursor after_id menunjuk
	// id entri, jadi urutan gabungan yang stabil adalah syarat paginasi yang
	// tidak melewatkan atau mengulang entri di antara dua halaman.
	sort.Slice(entri, func(i, j int) bool { return entri[i].ID < entri[j].ID })

	halaman, hasMore, ok := potongHalamanModel(w, r, entri, limit, afterID)
	if !ok {
		return
	}
	keluaran := modelList{Object: "list", Data: halaman, HasMore: hasMore}
	if len(halaman) > 0 {
		keluaran.FirstID = &halaman[0].ID
		keluaran.LastID = &halaman[len(halaman)-1].ID
	}

	if err := httpx.JSON(w, http.StatusOK, keluaran); err != nil {
		h.logger.DebugContext(r.Context(), "penulisan daftar model gagal", "error", err)
	}
}

// ModelDetail melayani GET /v1/models/{model} (audit3 V-GW-36).
//
// Aturan tampilnya sama persis dengan daftar: nama kanonik maupun alias
// diterima, tetapi model yang tidak akan tampil di daftar — dimatikan, yatim
// tanpa kandidat, atau terlarang bagi key pemanggil — dijawab 404
// model_not_found, bukan diterangkan. Detail yang membocorkan keberadaan
// model yang tidak boleh dipakai key adalah daftar yang berbohong lewat
// pintu lain.
func (h *Handlers) ModelDetail(w http.ResponseWriter, r *http.Request) {
	diminta := chi.URLParam(r, "model")
	tidakDitemukan := func() {
		httpx.WriteError(w, r, http.StatusNotFound, httpx.ErrTypeInvalidRequest, "model_not_found",
			"model "+kutip(diminta)+" tidak dikenal gateway ini; lihat GET /v1/models")
	}

	// Konsisten dengan jalur chat: UUID baris internal bukan nama model.
	if bentukUUID(diminta) {
		tidakDitemukan()
		return
	}
	model, err := h.models.Resolve(r.Context(), diminta)
	viaAturan := false
	if errors.Is(err, repo.ErrNotFound) && h.engine != nil {
		// RT03: nama aturan / virtual_alias yang bisa dipanggil chat
		// juga sah di detail katalog — resolusi yang sama persis
		// dengan selesaikanModel, lalu saringan keterlihatan yang
		// sama menentukan tampil atau 404.
		if targetModelID := h.engine.FindRuleTargetModelID(r.Context(), diminta); targetModelID != "" {
			model, err = h.models.Resolve(r.Context(), targetModelID)
			viaAturan = err == nil
		}
	}
	if errors.Is(err, repo.ErrNotFound) {
		tidakDitemukan()
		return
	}
	if err != nil {
		h.logger.ErrorContext(r.Context(), "resolusi model untuk detail gagal", "model", diminta, "error", err)
		httpx.InternalError(w, r)
		return
	}
	if !model.Enabled {
		tidakDitemukan()
		return
	}

	p, _ := apikey.PrincipalFrom(r.Context())
	entri, ok := h.entriModelTerlihat(w, r, p, []*upstream.Model{model})
	if !ok {
		return
	}
	for _, e := range entri {
		if viaAturan && e.ID == model.ModelID {
			e.ID = diminta
		}
		if e.ID == diminta {
			if err := httpx.JSON(w, http.StatusOK, e); err != nil {
				h.logger.DebugContext(r.Context(), "penulisan detail model gagal", "error", err)
			}
			return
		}
	}
	tidakDitemukan()
}

// tambahAliasAturan menggabungkan nama aturan routing aktif (nama
// aturan + virtual_alias) ke entri katalog (RT03 audit e175746).
// Alias aturan bersifat publik: ia bisa dipanggil chat lewat
// FindRuleTargetModelID, jadi janji katalog di atas — alias yang bisa
// dipakai harus bisa ditemukan — berlaku juga untuknya.
//
// Saringannya tidak memperluas cakupan: alias hanya tampil bila model
// targetnya SUDAH tampil sebagai entri kanonik untuk pemanggil ini
// (aktif, boleh dilihat key, bisa dilayani). Target yang dimatikan,
// yatim, atau terlarang bagi key membuat aliasnya ikut tidak tampil.
// Nama yang bertabrakan dengan entri yang sudah ada (kanonik atau
// alias model) tidak diduplikasi: resolusi chat memang mendahulukan
// nama model, jadi entri yang ada sudah mewakili nama itu.
// Deduplikasi terjadi di sini, sebelum pengurutan dan paginasi.
func (h *Handlers) tambahAliasAturan(w http.ResponseWriter, r *http.Request, entri []modelEntry) ([]modelEntry, bool) {
	if h.engine == nil {
		return entri, true
	}
	kanonik := make(map[string]modelEntry, len(entri))
	ada := make(map[string]bool, len(entri))
	for _, e := range entri {
		ada[e.ID] = true
		kanonik[e.ID] = e
	}
	for _, a := range h.engine.DaftarAliasAturan(r.Context()) {
		if ada[a.Nama] {
			continue
		}
		target, err := h.models.Resolve(r.Context(), a.TargetModelID)
		if errors.Is(err, repo.ErrNotFound) {
			continue
		}
		if err != nil {
			h.logger.ErrorContext(r.Context(), "resolusi target alias aturan gagal saat mendaftar", "alias", a.Nama, "error", err)
			httpx.InternalError(w, r)
			return nil, false
		}
		if !target.Enabled {
			continue
		}
		e, terlihat := kanonik[target.ModelID]
		if !terlihat {
			continue
		}
		e.ID = a.Nama
		entri = append(entri, e)
		ada[a.Nama] = true
	}
	return entri, true
}

// entriModelTerlihat menyusun entri katalog (kanonik + alias) untuk model yang
// lolos seluruh saringan keterlihatan bagi key pemanggil. ok=false berarti
// jawaban error sudah ditulis.
func (h *Handlers) entriModelTerlihat(w http.ResponseWriter, r *http.Request, p *apikey.Principal, models []*upstream.Model) ([]modelEntry, bool) {
	ctx := r.Context()
	var aliaser daftarAlias
	if la, ok := h.lister.(daftarAlias); ok {
		aliaser = la
	}

	entri := make([]modelEntry, 0, len(models))
	for _, m := range models {
		boleh, err := h.bolehLihatModel(ctx, p, m)
		if err != nil {
			h.logger.ErrorContext(ctx, "pemeriksaan pembatasan model gagal saat mendaftar",
				"api_key", p.Masked(), "model", m.ModelID, "error", err)
			httpx.InternalError(w, r)
			return nil, false
		}
		if !boleh {
			continue
		}
		bisa, err := h.modelBisaDilayani(ctx, p, m)
		if err != nil {
			h.logger.ErrorContext(ctx, "pemeriksaan kandidat model gagal saat mendaftar",
				"api_key", p.Masked(), "model", m.ModelID, "error", err)
			httpx.InternalError(w, r)
			return nil, false
		}
		if !bisa {
			continue
		}

		e := modelEntry{
			ID:     m.ModelID,
			Object: "model",
			// Unix detik, mengikuti bentuk OpenAI. CreatedAt kami bertipe timestamptz;
			// klien yang mengubahnya menjadi tanggal mengharapkan detik, bukan milidetik.
			Created: m.CreatedAt.Unix(),
			// OwnedBy diisi keluarga model bila ada. Tanpa itu, "routex" lebih jujur
			// daripada menebak nama vendor dari nama model — tebakan seperti itu akan salah
			// tepat pada model dari penyedia yang jarang, yaitu yang paling perlu dikenali.
			OwnedBy: pemilikModel(m),
		}
		entri = append(entri, e)

		if aliaser != nil {
			alias, err := aliaser.ListAliases(ctx, m.ID)
			if err != nil {
				h.logger.ErrorContext(ctx, "pengambilan alias model gagal saat mendaftar",
					"model", m.ModelID, "error", err)
				httpx.InternalError(w, r)
				return nil, false
			}
			for _, a := range alias {
				salinan := e
				salinan.ID = a.Alias
				entri = append(entri, salinan)
			}
		}
	}
	return entri, true
}

// modelBisaDilayani melaporkan apakah model punya setidaknya satu kandidat
// rute yang providernya boleh dipakai key pemanggil.
//
// Kandidat rute adalah sumber kebenaran yang sama dengan jalur chat: model
// tanpa pemetaan provider menghasilkan daftar kandidat kosong di sana dan
// 503 di sini bila tetap didaftarkan (audit3 V-GW-34). Penyaring kebijakan
// dinamis (anggaran, larangan penyaring konten) sengaja TIDAK diterapkan di
// sini — katalog menyatakan kemampuan struktural gateway, bukan keadaan
// anggaran sore ini.
//
// Kesehatan provider juga keadaan dinamis, dan sejak B-1258 ia TIDAK lagi
// menyaring katalog: query keterlihatan memakai IncludeUnhealthy, sehingga
// yang menentukan hanya fakta struktural (model aktif, pemetaan aktif,
// provider aktif, pembatasan key). Sebelumnya cuplikan 'unhealthy' yang
// segar menyisihkan seluruh model provider itu dari daftar — saat insiden
// B-1249 katalog menjawab 200 + daftar kosong untuk 31 model yang
// terkonfigurasi, dan klien menyimpulkan gateway tidak melayani model apa
// pun. Kesehatan tetap ditegakkan di JALUR REQUEST: kandidat() menyisihkan
// provider tak sehat dan menjawab 503 provider_unhealthy yang jujur.
//
// Kredensial adalah fakta struktural yang berbeda dari kesehatan, dan
// sejak B-1290 ia MENYARING katalog: kandidat yang providernya tidak
// punya kredensial yang dapat dipakai (factory.BisaDilayani — cermin
// keputusan kredensialTarget di jalur request) tidak akan pernah bisa
// menjawab request, jadi menawarkannya di katalog adalah kebohongan
// yang sama kelasnya dengan yang ditutup B-1258 dari arah berlawanan.
func (h *Handlers) modelBisaDilayani(ctx context.Context, p *apikey.Principal, m *upstream.Model) (bool, error) {
	if h.candidates == nil {
		return true, nil
	}
	cands, err := h.candidates.RouteCandidates(ctx, upstream.RouteQuery{
		ModelID:          m.ID,
		OwnerUserID:      p.OwnerUserID(),
		IncludeUnhealthy: true,
	})
	if err != nil {
		return false, err
	}
	for _, c := range cands {
		layak, err := h.factory.BisaDilayani(ctx, c)
		if err != nil {
			return false, err
		}
		if !layak {
			continue
		}
		if h.restrict == nil || p.ID() == "" {
			return true, nil
		}
		boleh, err := h.restrict.AllowsProvider(ctx, p.ID(), c.ProviderID)
		if err != nil {
			return false, err
		}
		if boleh {
			return true, nil
		}
	}
	return false, nil
}

// uraikanPaginasiModel membaca limit & after_id gaya OpenAI.
//
// limit yang tidak sah ditolak 400, bukan diabaikan diam-diam: paginasi yang
// rusak tanpa suara adalah bug asal butir ini (audit3 V-GW-37) — parameter
// yang dikirim klien tetapi tidak berlaku membuat klien menyimpulkan katalog
// lebih kecil dari sebenarnya.
func uraikanPaginasiModel(w http.ResponseWriter, r *http.Request) (limit int, afterID string, ok bool) {
	q := r.URL.Query()
	afterID = q.Get("after_id")
	if mentah := q.Get("limit"); mentah != "" {
		n, err := strconv.Atoi(mentah)
		if err != nil || n <= 0 {
			httpx.BadRequest(w, r, httpx.CodeInvalidRequest,
				"parameter limit harus bilangan bulat positif")
			return 0, "", false
		}
		limit = n
	}
	return limit, afterID, true
}

// potongHalamanModel menerapkan after_id & limit pada entri yang sudah
// terurut. after_id yang tidak dikenal ditolak 400: melompat dari kursor
// yang tidak ada hanya bisa berarti halaman yang salah, dan menjawab dari
// awal akan mengulang entri yang sudah diterima klien.
func potongHalamanModel(w http.ResponseWriter, r *http.Request, entri []modelEntry, limit int, afterID string) ([]modelEntry, bool, bool) {
	mulai := 0
	if afterID != "" {
		idx := -1
		for i, e := range entri {
			if e.ID == afterID {
				idx = i
				break
			}
		}
		if idx < 0 {
			httpx.BadRequest(w, r, httpx.CodeInvalidRequest,
				"parameter after_id tidak dikenal dalam katalog model")
			return nil, false, false
		}
		mulai = idx + 1
	}
	sisa := entri[mulai:]
	hasMore := false
	if limit > 0 && len(sisa) > limit {
		sisa = sisa[:limit]
		hasMore = true
	}
	if sisa == nil {
		sisa = []modelEntry{}
	}
	return sisa, hasMore, true
}

// bolehLihatModel melaporkan apakah pemanggil boleh memakai model ini.
//
// Daftar yang memuat model yang akan ditolak 403 saat dipakai adalah daftar yang menyesatkan:
// klien memilih dari daftar, jadi apa pun di dalamnya adalah janji bahwa ia bisa dipakai.
func (h *Handlers) bolehLihatModel(ctx context.Context, p *apikey.Principal, m *upstream.Model) (bool, error) {
	if h.restrict == nil || p.ID() == "" {
		return true, nil
	}
	return h.restrict.AllowsModel(ctx, p.ID(), m.ID)
}

// pemilikModel mengembalikan nilai owned_by untuk satu model.
func pemilikModel(m *upstream.Model) string {
	if m.Family != nil && *m.Family != "" {
		return *m.Family
	}
	return "routex"
}
