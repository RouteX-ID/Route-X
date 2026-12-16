package admin

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"strings"

	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/router"
)

type createRoutingRuleReq struct {
	Name              string          `json:"name"`
	Description       string          `json:"description"`
	Strategy          string          `json:"strategy"`
	Priority          int             `json:"priority"`
	MatchModelID      *string         `json:"match_model_id"`
	MatchAPIKeyID     *string         `json:"match_api_key_id"`
	MatchCapabilities []string        `json:"match_capabilities"`
	MaxAttempts       *int            `json:"max_attempts"`
	BackoffMS         *int            `json:"backoff_ms"`
	FailureThreshold  *int            `json:"failure_threshold"`
	OpenDurationMS    *int            `json:"open_duration_ms"`
	HalfOpenProbes    *int            `json:"half_open_probes"`
	Enabled           *bool           `json:"enabled"`
	ProviderIDs       []string        `json:"provider_ids"`
	Weights           map[string]int  `json:"weights"`
	Pipeline          json.RawMessage `json:"pipeline"`
	VirtualAlias      *string         `json:"virtual_alias"`
}

func cleanUUID(s *string) *string {
	if s == nil || strings.TrimSpace(*s) == "" {
		return nil
	}
	trimmed := strings.TrimSpace(*s)
	return &trimmed
}

// galatProviderTanpaModel menandai penolakan audit3 V-FF-11: provider yang
// diikat ke aturan tidak memetakan model target aturan itu, sehingga
// kandidatnya tidak akan pernah bisa melayani model tersebut. Dulu ketiga
// jalur tulis aturan (buat, ubah, pasang provider) menerima ikatan mati
// ini tanpa bunyi; kini ditolak 400 dengan nama providernya disebut.
type galatProviderTanpaModel struct {
	Nama []string
}

func (e *galatProviderTanpaModel) Error() string {
	return fmt.Sprintf(
		"provider berikut tidak memetakan model target aturan ini: %s — petakan dulu modelnya ke provider tersebut, atau lepaskan provider itu dari aturan",
		strings.Join(e.Nama, ", "),
	)
}

// tulisGalatProviderModel menulis respons 400 bila err adalah penolakan
// V-FF-11 dan mengembalikan true; false berarti err lain, tangani seperti
// biasa.
func tulisGalatProviderModel(w http.ResponseWriter, r *http.Request, err error) bool {
	var g *galatProviderTanpaModel
	if errors.As(err, &g) {
		httpx.BadRequest(w, r, "provider_tidak_memetakan_model", g.Error())
		return true
	}
	return false
}

// periksaIkatanProvider memeriksa daftar provider terhadap model target
// aturan dan mengembalikan galatProviderTanpaModel bila ada yang tidak
// memetakan model itu.
func periksaIkatanProvider(ctx context.Context, repoRouting *upstream.RoutingRepo, modelID string, providerIDs []string) error {
	tanpa, err := repoRouting.ProviderTanpaPemetaanModel(ctx, modelID, providerIDs)
	if err != nil {
		return err
	}
	if len(tanpa) > 0 {
		return &galatProviderTanpaModel{Nama: tanpa}
	}
	return nil
}

// galatValidasiAturan adalah penolakan validasi jalur tulis aturan routing
// dengan kode galat yang stabil untuk klien. Dipakai keluarga pemeriksaan
// B-179/B-180/B-183/B-184: konfigurasi yang lolos simpan tetapi tidak akan
// pernah berlaku sebagaimana tampilannya harus ditolak di sini, bukan
// ditemukan operator dari perilaku produksi.
type galatValidasiAturan struct {
	Kode  string
	Pesan string
}

func (e *galatValidasiAturan) Error() string { return e.Pesan }

// tulisGalatValidasiAturan menulis respons 400 bila err adalah penolakan
// galatValidasiAturan dan mengembalikan true; false berarti err lain,
// tangani seperti biasa.
func tulisGalatValidasiAturan(w http.ResponseWriter, r *http.Request, err error) bool {
	var g *galatValidasiAturan
	if errors.As(err, &g) {
		httpx.BadRequest(w, r, g.Kode, g.Error())
		return true
	}
	return false
}

// periksaAnggotaPipeline memvalidasi anggota resep combo terhadap katalog
// model (B-179, B-180). Resolusi memakai ModelRepo.Resolve yang sama dengan
// jalur runtime kandidatCombo, supaya "dikenal" di sini berarti persis
// "dikenal" saat resep dijalankan:
//
//   - Anggota yang tidak bisa diresolusi ditolak (B-179): runtime hanya
//     melewatinya dengan log Warn, sehingga resep menyusut diam-diam dan
//     gabungan kosong jatuh ke kandidat model jangkar — endpoint combo
//     yang tampak sah tetapi tidak pernah menjalankan resepnya.
//   - Sesudah resolusi harus tersisa minimal dua model BERBEDA (B-180):
//     dua nama/alias/UUID yang menunjuk model kanonik yang sama
//     menyusutkan resep menjadi satu model, dan Rule.Combo() menuntut
//     lebih dari satu anggota — resep seperti itu tidak pernah masuk
//     jalur combo sama sekali.
func (h *Handlers) periksaAnggotaPipeline(ctx context.Context, pipeline []byte) error {
	if len(pipeline) == 0 || h.modelRepo == nil {
		return nil
	}
	dto, err := router.ParseComboPipelineDTO(pipeline)
	if err != nil {
		return err
	}
	terlihat := make(map[string]string, len(dto.Models))
	for _, nama := range dto.Models {
		m, err := h.modelRepo.Resolve(ctx, nama)
		if err != nil {
			if errors.Is(err, repo.ErrNotFound) {
				return &galatValidasiAturan{
					Kode:  "pipeline_model_tidak_dikenal",
					Pesan: fmt.Sprintf("model %q dalam pipeline tidak dikenal: sinkronkan atau petakan dulu modelnya ke katalog, atau keluarkan dari resep — anggota yang tidak dikenal hanya dilewati saat runtime dan resep menyusut diam-diam", nama),
				}
			}
			return err
		}
		if m == nil {
			return &galatValidasiAturan{
				Kode:  "pipeline_model_tidak_dikenal",
				Pesan: fmt.Sprintf("model %q dalam pipeline tidak dikenal: sinkronkan atau petakan dulu modelnya ke katalog, atau keluarkan dari resep — anggota yang tidak dikenal hanya dilewati saat runtime dan resep menyusut diam-diam", nama),
			}
		}
		if namaLain, ganda := terlihat[m.ID]; ganda {
			return &galatValidasiAturan{
				Kode:  "pipeline_model_berulang",
				Pesan: fmt.Sprintf("model %q dan %q dalam pipeline menunjuk model yang sama (%s) sesudah resolusi: resep combo butuh model yang benar-benar berbeda", namaLain, nama, m.ModelID),
			}
		}
		terlihat[m.ID] = nama
	}
	if len(terlihat) < 2 {
		return &galatValidasiAturan{
			Kode:  "pipeline_model_berulang",
			Pesan: fmt.Sprintf("pipeline combo butuh minimal 2 model berbeda sesudah resolusi, dapat %d: resep satu model tidak pernah masuk jalur combo", len(terlihat)),
		}
	}
	return nil
}

// tolakKapabilitasMustahil menolak kombinasi match_capabilities yang tidak
// akan pernah cocok dengan permukaan mana pun (B-183). Permukaan chat
// (chat/completions, messages, responses) meminta subset dari
// {text, vision, tools, reasoning}; permukaan embeddings meminta tepat
// {embeddings}. Aturan yang mensyaratkan embeddings BERSAMA kapabilitas
// lain menuntut satu permintaan meminta keduanya sekaligus — tidak pernah
// terjadi — sehingga aturan itu mati sejak disimpan.
func tolakKapabilitasMustahil(caps []string) *galatValidasiAturan {
	punya := make(map[string]bool, len(caps))
	for _, c := range caps {
		punya[c] = true
	}
	if punya["embeddings"] && len(punya) > 1 {
		return &galatValidasiAturan{
			Kode:  "kapabilitas_tidak_mungkin",
			Pesan: "match_capabilities tidak boleh menggabungkan embeddings dengan kapabilitas lain: permukaan embeddings hanya meminta {embeddings} dan permukaan chat tidak pernah meminta embeddings, jadi aturan ini tidak akan pernah cocok",
		}
	}
	return nil
}

// tolakIkatanProviderCombo menolak ikatan provider pada aturan ber-pipeline
// (B-184). Semantik yang dipilih: ikatan provider (Rule.Providers) hanya
// berlaku di jalur non-combo untuk model target; mesin SENGAJA tidak
// menerapkannya pada resep combo (lihat komentar Engine.OrderCandidates —
// pembatasan model target tidak bermakna untuk kandidat model lain dalam
// resep). Menyimpan ikatan yang tidak akan pernah diterapkan menyesatkan
// operator, jadi jalur tulis menolaknya; operator combo membatasi lewat
// anggota resep, bukan ikatan provider.
func tolakIkatanProviderCombo(pipeline []byte, providerIDs []string) *galatValidasiAturan {
	if len(pipeline) > 0 && len(providerIDs) > 0 {
		return &galatValidasiAturan{
			Kode:  "provider_tidak_berlaku_untuk_combo",
			Pesan: "aturan dengan pipeline combo tidak memakai ikatan provider: mesin mengabaikan ikatan provider pada resep combo, jadi ikatan tidak disimpan agar tidak menyesatkan — kosongkan daftar provider atau hapus pipeline",
		}
	}
	return nil
}

// literalNullJSON adalah representasi JSON null mentah, dipakai membandingkan field
// pipeline mentah supaya "null eksplisit" bisa dibedakan dari "tidak disebut".
var literalNullJSON = []byte("null")

// permintaanPipeline mengubah field pipeline dari body permintaan menjadi jsonb siap
// simpan beserta mode perubahannya.
//
// Pipeline adalah satu-satunya field di permintaan ini yang harus membedakan TIGA
// keadaan: tidak disebut (biarkan resep yang sekarang), null eksplisit (hapus resep,
// kembali ke jalur lama), dan objek (pasang resep). Pointer biasa hanya bisa
// membedakan dua keadaan, sehingga update tidak bisa menghapus resep combo — dan itulah
// jebakan yang membuat alias lama tak pernah bisa dilepas dari aturannya.
//
// Mengembalikan (diatur, data): diatur=false berarti biarkan; diatur=true dengan data nil
// berarti hapus; diatur=true dengan data terisi berarti pasang.
func permintaanPipeline(raw json.RawMessage) (diatur bool, data []byte, err error) {
	if len(raw) == 0 {
		return false, nil, nil
	}
	if bytes.Equal(bytes.TrimSpace(raw), literalNullJSON) {
		return true, nil, nil
	}
	p, err := router.ParseComboPipelineDTO(raw)
	if err != nil {
		return false, nil, err
	}
	// Disimpan ulang dalam bentuk kanonik: field asing yang tidak dikenal constraint
	// maupun mesin dibuang, supaya jsonb di database hanya berisi apa yang dipakai.
	out, mErr := json.Marshal(p)
	if mErr != nil {
		return false, nil, mErr
	}
	return true, out, nil
}

// aliasPermintaan menormalkan field virtual_alias dari body permintaan.
//
// Mengembalikan (diatur, nilai): diatur=false berarti field tidak disebut, biarkan; nilai
// kosong berarti hapus alias (whitespace dianggap kosong karena alias adalah pengenal
// publik, bukan teks bebas).
func aliasPermintaan(v *string) (diatur bool, nilai string) {
	if v == nil {
		return false, ""
	}
	return true, strings.TrimSpace(*v)
}

// pastikanAliasBebas memastikan alias belum diduduki aturan lain.
//
// Pemeriksaan ini memberi pesan 409 yang menjelaskan aturan mana yang memakainya, sebelum
// partial unique index routing_rules_virtual_alias_idx menolaknya sebagai pelanggaran
// constraint generik. Unique index tetap menjadi pengaman terakhir untuk dua permintaan
// yang berlomba — pemeriksaan ini tidak memakai kunci baris, dan itupun sudah cukup
// karena operator admin adalah tunggal.
func (h *Handlers) pastikanAliasBebas(ctx context.Context, alias, idSekarang string) error {
	if alias == "" {
		return nil
	}
	pemilik, err := h.routingRepo.FindByAlias(ctx, alias)
	if errors.Is(err, repo.ErrNotFound) {
		return nil
	}
	if err != nil {
		// Bukan kegagalan keunikan: jangan blokir penyimpanan hanya karena pemeriksaan
		// tambahan ini tidak bisa dibaca. Unique index menangkalu ganda yang sebenarnya.
		return nil
	}
	if pemilik.ID == idSekarang {
		return nil
	}
	return fmt.Errorf("alias virtual %q sudah dipakai aturan %q", alias, pemilik.Name)
}

// tolakAliasYatim menolak alias yang disertai tanpa resep pipeline combo.
//
// Tanpa pipeline, aturan tidak punya apapun untuk di-failover-kan ke model lain, dan
// aliasnya hanya menjebak klien yang memanggilnya: permintaan akan cocok dengan aturan
// yang kondisi pencocokannya tidak pernah diminta siapa pun. Dulu alias yatim seperti ini
// tertinggal diam-diam karena pendaftarannya adalah panggilan API terpisah yang
// kegagalannya hanya dicatat sebagai peringatan.
func tolakAliasYatim(alias string, pipeline []byte) error {
	if alias == "" || len(pipeline) > 0 {
		return nil
	}
	return fmt.Errorf("virtual_alias %q wajib disertai pipeline combo; kirim pipeline atau kosongkan virtual_alias", alias)
}

// tolakAliasTanpaModel menolak alias yang disertai pipeline tetapi
// tanpa match_model_id (B-165).
//
// Resolusi nama di permukaan chat (engine.FindRuleTargetModelID)
// hanya mengembalikan target bila aturan memiliki MatchModelID —
// alias + pipeline saja tidak pernah cukup, terbukti live: combo
// tanpa model target menjawab 404 model_not_found untuk setiap
// panggilan, dan 404 resolusi itu bahkan tidak tercatat di tabel
// requests. Menolaknya di jalur tulis menyelaraskan validasi simpan
// dengan kenyataan resolusi: operator menerima 400 yang menyebut
// syaratnya, bukan endpoint virtual mati yang tampak sah.
func tolakAliasTanpaModel(alias, matchModelID string) error {
	if alias == "" || strings.TrimSpace(matchModelID) != "" {
		return nil
	}
	return fmt.Errorf("virtual_alias %q wajib disertai match_model_id; alias combo harus menunjuk model target (jangkar resolusi) atau kosongkan virtual_alias", alias)
}

// paramsRoutingMenyebut melaporkan apakah params menyebut SATU PUN
// field (kehadiran, bukan nilai) — pasangan kehadiran dari
// perubahanRoutingNilaiSama untuk keputusan B-501: params kosong
// total bukan no-op yang dilewatkan, melainkan ErrNoChanges yang
// diteruskan sebagai 400 (kontrak B-401/B-434).
func paramsRoutingMenyebut(p upstream.UpdateRoutingRuleParams) bool {
	return p.Name != nil || p.Description.Set || p.Priority != nil ||
		p.MatchModelID.Set || p.MatchAPIKeyID.Set || p.MatchCapabilities != nil ||
		p.Strategy != nil || p.MaxAttempts != nil || p.BackoffMS != nil ||
		p.FailureThreshold != nil || p.OpenDurationMS != nil || p.HalfOpenProbes != nil ||
		p.Enabled != nil || p.Pipeline.Set || p.VirtualAlias.Set
}

// perubahanRoutingNilaiSama melaporkan apakah SETIAP field yang
// disebut params sama nilainya dengan keadaan tersimpan (B-468).
// Field yang tidak disebut selalu "sama" (semantik pembaruan
// parsial). Pipeline dibandingkan sebagai byte, tetapi kedua
// sisinya sudah kanonis: permintaanPipeline menyusun ulang JSON
// masukan secara kanonis (diurai lalu di-marshal ulang) dan nilai
// tersimpan ditulis dari bentuk kanonis yang sama, jadi perbedaan
// urutan kunci terbaca "sama"; byte yang berbeda berarti isi JSON
// memang berbeda.
func perubahanRoutingNilaiSama(tersimpan *upstream.RoutingRule, p upstream.UpdateRoutingRuleParams) bool {
	if tersimpan == nil {
		return false
	}
	if !samaBilaDisebut(p.Name, &tersimpan.Name) ||
		!samaBilaDisebut(p.Priority, &tersimpan.Priority) ||
		!samaBilaDisebut(p.Strategy, &tersimpan.Strategy) ||
		!samaBilaDisebut(p.MaxAttempts, &tersimpan.MaxAttempts) ||
		!samaBilaDisebut(p.BackoffMS, &tersimpan.BackoffMS) ||
		!samaBilaDisebut(p.FailureThreshold, &tersimpan.FailureThreshold) ||
		!samaBilaDisebut(p.OpenDurationMS, &tersimpan.OpenDurationMS) ||
		!samaBilaDisebut(p.HalfOpenProbes, &tersimpan.HalfOpenProbes) ||
		!samaBilaDisebut(p.Enabled, &tersimpan.Enabled) {
		return false
	}
	// Field Opt: tidak Set = biarkan; Set dengan Value nil = Clear
	// (sama hanya bila tersimpan memang sudah kosong); Set dengan
	// nilai = nilai itu harus sama dengan yang tersimpan. optSama
	// menampung ketiganya lewat ptrSama.
	if !optSama(p.Description.Set, p.Description.Value, tersimpan.Description) ||
		!optSamaUUID(p.MatchModelID.Set, p.MatchModelID.Value, tersimpan.MatchModelID) ||
		!optSamaUUID(p.MatchAPIKeyID.Set, p.MatchAPIKeyID.Value, tersimpan.MatchAPIKeyID) ||
		!optSama(p.VirtualAlias.Set, p.VirtualAlias.Value, tersimpan.VirtualAlias) {
		return false
	}
	// B-502: match_capabilities ber-semantik himpunan di runtime,
	// jadi perbandingannya pun himpunan — urutan berbeda dengan isi
	// sama BUKAN perubahan.
	if p.MatchCapabilities != nil && !himpunanStringSama(tersimpan.MatchCapabilities, p.MatchCapabilities) {
		return false
	}
	if p.Pipeline.Set {
		var nilaiBaru []byte
		if p.Pipeline.Value != nil {
			nilaiBaru = *p.Pipeline.Value
		}
		if !bytes.Equal(tersimpan.Pipeline, nilaiBaru) {
			return false
		}
	}
	return true
}

// ptrSama membandingkan dua penunjuk nilai: dua-duanya nil, atau
// dua-duanya menunjuk nilai yang sama (B-469).
func ptrSama[T comparable](a, b *T) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

// samaBilaDisebut adalah perbandingan nilai-sama untuk field
// pembaruan parsial (B-469): field yang TIDAK disebut (penunjuk
// nil) selalu "sama"; field yang disebut harus sama nilainya
// dengan yang tersimpan.
func samaBilaDisebut[T comparable](diminta, tersimpan *T) bool {
	return diminta == nil || ptrSama(diminta, tersimpan)
}

// ptrSamaUUID adalah ptrSama untuk field UUID tunggal (B-499):
// kolom uuid Postgres selalu menyimpan ejaan kanonik huruf kecil,
// jadi ejaan kapital dari UUID yang sama adalah NILAI yang sama —
// perbandingan teks mentah membacanya "berubah" dan memicu audit,
// tulisan, bahkan siraman cache untuk no-op representasi. B-467
// menutup kaki himpunan/ikatan; varian ini menutup kaki field
// tunggalnya.
func ptrSamaUUID(a, b *string) bool {
	if a == nil || b == nil {
		return a == b
	}
	return strings.EqualFold(*a, *b)
}

// optSamaUUID adalah optSama untuk field Opt berisi UUID (B-499):
// tidak Set selalu "sama"; Clear (Value nil) sama hanya bila
// tersimpan juga kosong; Set-nilai dibandingkan tak peka huruf.
func optSamaUUID(disebut bool, nilai, tersimpan *string) bool {
	return !disebut || ptrSamaUUID(nilai, tersimpan)
}

// samaBilaDisebutUUID adalah samaBilaDisebut untuk field UUID
// tunggal berpola "string kosong berarti kosongkan" (B-499): field
// tak disebut selalu "sama"; "" (Clear) sama hanya bila tersimpan
// memang kosong; UUID disebut dibandingkan tak peka huruf.
func samaBilaDisebutUUID(diminta, tersimpan *string) bool {
	if diminta == nil {
		return true
	}
	if *diminta == "" {
		return tersimpan == nil || *tersimpan == ""
	}
	return tersimpan != nil && strings.EqualFold(*diminta, *tersimpan)
}

// himpunanStringSama membandingkan dua daftar string sebagai
// HIMPUNAN (B-502): urutan dan duplikat tidak bermakna. Semantik
// runtime daftar seperti match_capabilities memang himpunan
// (aturan cocok bila seluruh syarat termuat di permintaan), jadi
// perbandingan terurut membaca no-op representasi sebagai
// perubahan.
func himpunanStringSama(a, b []string) bool {
	sa := make(map[string]struct{}, len(a))
	for _, s := range a {
		sa[s] = struct{}{}
	}
	sb := make(map[string]struct{}, len(b))
	for _, s := range b {
		sb[s] = struct{}{}
	}
	if len(sa) != len(sb) {
		return false
	}
	for s := range sa {
		if _, ok := sb[s]; !ok {
			return false
		}
	}
	return true
}

// optSama adalah samaBilaDisebut untuk field berbalut Opt[repo]:
// Opt yang tidak Set selalu "sama"; yang Set dibandingkan nilainya.
func optSama[T comparable](disebut bool, nilai, tersimpan *T) bool {
	return !disebut || ptrSama(nilai, tersimpan)
}

// jsonSamaSemantik membandingkan dua dokumen JSON secara semantik
// (B-469): urutan kunci objek & format angka yang setara tidak
// dianggap perbedaan. Dokumen yang tidak terurai tidak pernah
// "sama" kecuali byte-nya identik — arah aman.
//
// B-495: penguraian memakai json.Decoder UseNumber dan angka
// dibandingkan sebagai nilai rasional EKSAK (math/big.Rat), bukan
// float64. Versi float64 membaca 9007199254740993 dan ...992 sebagai
// nilai yang sama (keduanya runtuh ke float64 yang sama), sehingga
// perubahan nyata pada integer besar di setting/metadata dinyatakan
// "tidak berubah" dan tidak pernah tertulis — kelas B-478 yang
// masuk kembali lewat helper ini. Format yang setara secara nilai
// (1.50 vs 1.5, 1e2 vs 100) tetap "sama" karena Rat menormalkan
// keduanya ke nilai rasional yang sama.
func jsonSamaSemantik(a, b []byte) bool {
	if bytes.Equal(a, b) {
		return true
	}
	va, okA := uraiJSONEksak(a)
	vb, okB := uraiJSONEksak(b)
	return okA && okB && nilaiJSONSama(va, vb)
}

// uraiJSONEksak mengurai SATU dokumen JSON dengan angka sebagai
// json.Number (UseNumber); data susulan sesudah dokumen pertama
// membuat penguraian gagal, sejajar json.Unmarshal.
func uraiJSONEksak(doc []byte) (any, bool) {
	dec := json.NewDecoder(bytes.NewReader(doc))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		return nil, false
	}
	if dec.More() {
		return nil, false
	}
	return v, true
}

// nilaiJSONSama membandingkan dua nilai hasil uraiJSONEksak secara
// rekursif: objek per kunci (urutan tak bermakna), larik per urutan,
// skalar per nilai, angka per nilai rasional eksak.
func nilaiJSONSama(a, b any) bool {
	switch av := a.(type) {
	case nil:
		return b == nil
	case bool:
		bv, ok := b.(bool)
		return ok && av == bv
	case string:
		bv, ok := b.(string)
		return ok && av == bv
	case json.Number:
		bv, ok := b.(json.Number)
		return ok && angkaJSONSama(av, bv)
	case []any:
		bv, ok := b.([]any)
		if !ok || len(av) != len(bv) {
			return false
		}
		for i := range av {
			if !nilaiJSONSama(av[i], bv[i]) {
				return false
			}
		}
		return true
	case map[string]any:
		bv, ok := b.(map[string]any)
		if !ok || len(av) != len(bv) {
			return false
		}
		for k, va := range av {
			vb, ada := bv[k]
			if !ada || !nilaiJSONSama(va, vb) {
				return false
			}
		}
		return true
	}
	return false
}

// angkaJSONSama membandingkan dua literal angka JSON menurut NILAI
// rasionalnya yang eksak: 9007199254740993 != 9007199254740992,
// tetapi 1.50 == 1.5 dan 1e2 == 100.
func angkaJSONSama(a, b json.Number) bool {
	if a == b {
		return true
	}
	ra, okA := new(big.Rat).SetString(a.String())
	rb, okB := new(big.Rat).SetString(b.String())
	return okA && okB && ra.Cmp(rb) == 0
}

// ikatanProviderIdentik melaporkan apakah daftar provider yang
// diminta PERSIS sama dengan ikatan yang tersimpan (B-434):
// urutan sama (urutan adalah posisi fallback yang disimpan
// SetProviders) dan bobot sama per provider (absen di peta bobot
// permintaan berarti bobot NULL, sama seperti absen di sisi
// tersimpan).
//
// B-467: perbandingannya TIDAK peka huruf. UUID yang tersimpan
// selalu huruf kecil (keluaran Postgres), tetapi klien boleh
// mengirim ejaan huruf besar untuk UUID yang sama — versi lama
// membandingkannya sebagai teks mentah, jadi ikatan yang secara
// semantik identik terbaca "berubah": audit update naik dan,
// lebih buruk, SetProviders yang menyusul mencocokkan bobot
// dengan kunci teks mentah itu juga (lihat SetProviders).
func ikatanProviderIdentik(tersimpan []upstream.RuleProvider, diminta []string, bobot map[string]int) bool {
	if len(tersimpan) != len(diminta) {
		return false
	}
	bobotNorm := make(map[string]int, len(bobot))
	for k, v := range bobot {
		bobotNorm[strings.ToLower(k)] = v
	}
	for i, rp := range tersimpan {
		if !strings.EqualFold(rp.ProviderID, diminta[i]) {
			return false
		}
		b, ada := bobotNorm[strings.ToLower(diminta[i])]
		switch {
		case ada && rp.Weight == nil:
			return false
		case !ada && rp.Weight != nil:
			return false
		case ada && rp.Weight != nil && *rp.Weight != b:
			return false
		}
	}
	return true
}
