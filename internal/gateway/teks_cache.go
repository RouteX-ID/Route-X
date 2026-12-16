package gateway

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/responsecache"
	"github.com/NexGen-X/Route-X/internal/usage"
)

// teksURLGambar menyumbang rujukan satu bagian gambar ke teks yang diperiksa
// penyaring konten. URL jauh ikut utuh: ia teks yang dipilih peminta dan
// dibaca upstream. Data URI hanya ikut kepala deklarasinya — skema dan jenis
// media sampai koma pertama — karena sisanya adalah muatan biner base64 yang
// dinyatakan TIDAK ikut oleh teksPermintaan/teksJawaban: menyertakannya
// menjalankan setiap pola atas megabyte base64 pada tiap permintaan
// multimodal, dan urutan huruf acak di dalam data gambar yang sah bisa
// kebetulan membentuk pola lalu memblokir permintaan yang bersih (P58 K-1:
// sebelum ini URL data URI disumbang utuh, bertentangan dengan janji itu).
func teksURLGambar(u string) string {
	if strings.HasPrefix(u, "data:") {
		if i := strings.IndexByte(u, ','); i >= 0 {
			return u[:i]
		}
	}
	return u
}

// teksPermintaan menggabungkan seluruh teks pesan untuk diperiksa penyaring konten.
//
// Cakupannya adalah semua yang DITERUSKAN ke upstream sebagai teks bermakna:
// isi pesan, argumen tool_calls pada riwayat, URL pada bagian non-teks, dan
// definisi tools (nama, deskripsi, skema parameter). Versi lama hanya membaca
// Message.Text(), sehingga kata terlarang yang bersembunyi di argumen
// tool_call atau deskripsi tool lolos dari penyaring sepenuhnya walau payload
// yang sama persis diteruskan ke upstream (audit3 V-GW-49).
//
// Yang tetap TIDAK ikut adalah muatan biner mentah: data URI gambar dan audio
// base64 bukan teks yang bermakna bagi pola konten, dan menyertakannya berarti
// setiap aturan pola dijalankan atas megabyte base64 pada setiap permintaan
// multimodal. URL gambar ikut karena ia teks yang dipilih peminta dan dibaca
// upstream; datanya tidak.
func teksPermintaan(req *providers.ChatRequest) string {
	if req == nil {
		return ""
	}
	var b strings.Builder
	tambah := func(s string) {
		if s == "" {
			return
		}
		if b.Len() > 0 {
			b.WriteByte('\n')
		}
		b.WriteString(s)
	}

	for i := range req.Messages {
		m := &req.Messages[i]
		tambah(m.Text())
		// Argumen tool_call adalah teks JSON yang disusun model/peminta dan
		// dikirim apa adanya ke upstream; nama fungsinya ikut diperiksa.
		for _, tc := range m.ToolCalls {
			tambah(tc.Function.Name)
			tambah(tc.Function.Arguments)
		}
		// Bagian non-teks: yang bermakna bagi pola hanyalah URL-nya.
		for _, p := range m.Parts {
			if p.ImageURL != nil {
				tambah(teksURLGambar(p.ImageURL.URL))
			}
		}
	}

	// Definisi tools adalah teks yang ditulis peminta dan dibaca model;
	// deskripsi dan skema parameternya permukaan suntikan yang sama seperti
	// isi pesan.
	for _, t := range req.Tools {
		tambah(t.Function.Name)
		tambah(t.Function.Description)
		if len(t.Function.Parameters) > 0 {
			tambah(string(t.Function.Parameters))
		}
	}
	return b.String()
}

// responsKanonikKosong melaporkan apakah respons kanonik tidak memuat
// SATU PUN konten yang bisa diteruskan ke klien di choice mana pun:
// tanpa teks/bagian, tanpa tool call, tanpa penalaran, tanpa penolakan,
// tanpa transkrip audio. Signature penalaran sendirian BUKAN konten —
// ia hanya sah menemani teks penalarannya. Ini padanan gateway dari
// penjaga B-261 di adapter Anthropic, dipakai permukaan Responses &
// Messages (B-293): adapter yang "berhasil" dengan choice kosong total
// dan Raw kosong melanggar kontrak providers.Provider — permukaan
// chat menjawab keadaan yang sama dengan 500, jadi dua permukaan ini
// tidak boleh mengarang sukses 200 darinya.
func responsKanonikKosong(resp *providers.ChatResponse) bool {
	if resp == nil {
		return true
	}
	for i := range resp.Choices {
		m := &resp.Choices[i].Message
		if m.Content != "" || len(m.Parts) > 0 || len(m.ToolCalls) > 0 ||
			m.ReasoningContent != "" || m.Refusal != "" || m.AudioTranscript != "" {
			return false
		}
	}
	return true
}

// teksJawaban menggabungkan seluruh teks jawaban untuk diperiksa penyaring konten.
//
// Cakupannya mencerminkan teksPermintaan (V-GW-49): selain isi pesan,
// argumen tool_call pada jawaban ikut diperiksa — argumen itu disusun
// model dan diteruskan utuh ke klien di semua permukaan, jadi kata
// terlarang yang bersembunyi di sana tidak boleh lolos dari
// SaringJawaban hanya karena datang dari sisi jawaban. Respons
// tool-only tanpa pemeriksaan ini menghasilkan teks "" dan penyaring
// pulang lebih dulu tanpa memeriksa apa pun (B-1396).
func teksJawaban(resp *providers.ChatResponse) string {
	if resp == nil {
		return ""
	}
	var b strings.Builder
	tambah := func(s string) {
		if s == "" {
			return
		}
		if b.Len() > 0 {
			b.WriteByte('\n')
		}
		b.WriteString(s)
	}
	for i := range resp.Choices {
		m := &resp.Choices[i].Message
		tambah(m.Text())
		for _, tc := range m.ToolCalls {
			tambah(tc.Function.Name)
			tambah(tc.Function.Arguments)
		}
		for _, p := range m.Parts {
			if p.ImageURL != nil {
				tambah(teksURLGambar(p.ImageURL.URL))
			}
		}
	}
	return b.String()
}

// teksDariKontenWire mengekstrak teks dari satu field "content" bentuk wire
// OpenAI: string polos, atau array bagian yang potongan teksnya digabung.
// Bentuk lain (null, angka, bagian non-teks) menghasilkan "".
func teksDariKontenWire(konten json.RawMessage) string {
	if len(konten) == 0 {
		return ""
	}
	var tunggal string
	if err := json.Unmarshal(konten, &tunggal); err == nil {
		return tunggal
	}
	var bagian []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	}
	if err := json.Unmarshal(konten, &bagian); err != nil {
		return ""
	}
	var b strings.Builder
	for _, p := range bagian {
		if p.Type == "text" {
			b.WriteString(p.Text)
		}
	}
	return b.String()
}

// teksDariRawJawaban mengekstrak teks jawaban dari body wire yang tersimpan
// di entri cache (Entry.Raw selalu bentuk OpenAI — dialek lain diterjemahkan
// adapter ke bentuk itu, lihat ChatResponse.Raw).
//
// Dipakai jalur HIT untuk entri lama yang belum punya Entry.Teks: tanpa
// ekstraksi ini entri semacam itu melewati SaringJawaban sepenuhnya
// (audit3 V-GW-06). Ekstraksi yang gagal mengembalikan "" — dan teks kosong
// memang tidak punya apa-apa untuk disaring, sama seperti jalur MISS.
func teksDariRawJawaban(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var wire struct {
		Choices []struct {
			Message struct {
				Content json.RawMessage `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(raw, &wire); err != nil {
		return ""
	}
	var b strings.Builder
	for _, c := range wire.Choices {
		t := teksDariKontenWire(c.Message.Content)
		if t == "" {
			continue
		}
		if b.Len() > 0 {
			b.WriteByte('\n')
		}
		b.WriteString(t)
	}
	return b.String()
}

// pemakaianCacheHIT menyusun pemakaian yang dicatat untuk satu cache HIT.
//
// Entri lama bisa menyimpan TotalTokens 0; tanpa lantai ini CatatToken
// langsung return dan HIT lama menjadi gratis tanpa batas, sementara baris
// requests mencatat 0 token untuk request yang kuotanya ditagih sebesar
// taksiran (audit3 V-GW-09). Satu angka dipakai untuk KEDUA sisi — yang
// ditagih ke kuota dan yang masuk catatan — supaya keduanya tidak pernah
// bercerita berbeda. Lantainya ditaksir dari prompt peminta, konsisten
// dengan EstimateTokens yang dipakai persiapan untuk routing.
func pemakaianCacheHIT(req *providers.ChatRequest, entry *responsecache.Entry) providers.Usage {
	u := entry.Usage
	if u.TotalTokens > 0 {
		return u
	}
	est := EstimateTokens(req).InputTokens
	if est < 1 {
		est = 1
	}
	u.InputTokens = est
	u.TotalTokens = est
	return u
}

// kandidatCacheHIT menentukan kandidat yang dicatat sebagai pelayan satu
// cache HIT (audit3 V-GW-09): kandidat dari keputusan routing request INI
// yang providernya sama dengan asal entri — nama & pemetaan modelnya masih
// yang berlaku sekarang. Bila provider asal sudah tidak termasuk kandidat
// (routing berubah sejak entri disimpan), kandidat sintetis minimal disusun
// dari identitas yang tersimpan di entri, supaya baris requests tetap
// menyebut provider & model hulu asal jawaban itu. Nil bila entri tidak
// membawa ProviderID sama sekali (entri warisan sebelum V-GW-04 diperbaiki
// di jalur streaming).
func kandidatCacheHIT(pr *persiapan, entry *responsecache.Entry) *upstream.RouteCandidate {
	if entry == nil || entry.ProviderID == "" {
		return nil
	}
	// BE-20: daftar yang benar-benar dieksekusi adalah plan.Candidates
	// (hasil PlanFromRule atas kandidat tersaring), BUKAN
	// decision.Candidates mentah. Combo dan fallback tier menyusun
	// kandidatnya di plan; memindai decision saja membuat HIT dari
	// jalur itu jatuh ke kandidat sintetis yang kehilangan
	// ProviderName/ProviderModelID/RateLimitTPM.
	for _, c := range pr.plan.Candidates {
		if c != nil && c.ProviderID == entry.ProviderID {
			return c
		}
	}
	for _, c := range pr.decision.Candidates {
		if c != nil && c.ProviderID == entry.ProviderID {
			return c
		}
	}
	return &upstream.RouteCandidate{
		ProviderID:        entry.ProviderID,
		UpstreamModelName: entry.Model,
	}
}

// sidikRuteCache meng-hash keputusan routing yang berlaku untuk request
// ini: aturan terpilih (ID + strategi) dan daftar kandidat TERURUT dengan
// identitas yang menentukan jawaban (provider, pemetaan model, nama model
// hulu, jenis, base URL, prioritas, bobot).
//
// Untuk aturan combo ada dua pembeda tambahan (B-182): definisi
// pipeline-nya sendiri (strategi, attempts, daftar model berurutan) dan
// himpunan kandidat yang BENAR-BENAR melayani di plan — untuk combo,
// decision.Candidates hanyalah kandidat jangkar model yang diminta,
// sedangkan jawaban disusun dari gabungan lintas model di plan.
//
// Inilah jawaban atas keberatan historis V-GW-02/03 yang dulu menahan
// aktivasi cache (cache_policy_unsafe): jawaban fallback combo tersimpan
// di bawah kunci model yang diminta dan tetap tersaji sesudah routing
// berubah, dan tidak ada invalidasi saat provider/routing berubah. Dengan
// sidik ini di dalam kunci, setiap perubahan provider, pemetaan, aturan,
// atau urutan kandidat membuat kunci baru — entri lama yatim dan gugur
// oleh TTL. Keadaan yang berubah-ubah per detik (kesehatan, latensi,
// kegagalan beruntun) sengaja TIDAK ikut: itu bukan identitas jawaban,
// dan memasukkannya akan membuat cache tidak pernah hit.
func sidikRuteCache(pr *persiapan) string {
	if pr == nil {
		return ""
	}
	var b strings.Builder
	if pr.decision.Rule != nil {
		b.WriteString(pr.decision.Rule.ID)
		b.WriteByte('|')
		b.WriteString(string(pr.decision.Rule.Strategy))
	}
	b.WriteByte('#')
	tulisKandidat := func(c *upstream.RouteCandidate) {
		fmt.Fprintf(&b, "%s/%s/%s/%s/%s/%d/%d;", c.ProviderID, c.ProviderModelID,
			c.UpstreamModelName, c.Kind, c.BaseURL, c.Priority, c.Weight)
	}
	for _, c := range pr.decision.Candidates {
		if c == nil {
			continue
		}
		tulisKandidat(c)
	}
	if pr.decision.Rule != nil && pr.decision.Rule.Pipeline != nil {
		// Definisi pipeline adalah identitas jawaban combo (B-182):
		// mengganti model combo, membalik urutannya, atau mengubah
		// attempts/strategi pipeline harus menghasilkan kunci baru.
		// ID + Strategy aturan di atas tidak menangkap satu pun itu.
		p := pr.decision.Rule.Pipeline
		b.WriteString("#pipeline|")
		b.WriteString(string(p.Strategy))
		fmt.Fprintf(&b, "|%d|", p.Attempts)
		for _, m := range p.Models {
			b.WriteString(m)
			b.WriteByte(',')
		}
	}
	if pr.decision.Rule.Combo() {
		// Himpunan layan nyata combo adalah gabungan di plan, bukan
		// kandidat jangkar di decision (B-182). Penanda terpisah
		// menjaga himpunan ini tidak tertukar dengan daftar jangkar
		// yang bentuk serialnya sama.
		b.WriteString("#layan|")
		for _, c := range pr.plan.Candidates {
			if c == nil {
				continue
			}
			tulisKandidat(c)
		}
	}
	sum := sha256.Sum256([]byte(b.String()))
	return hex.EncodeToString(sum[:])
}

// cakupanCache menyusun konteks pemilik untuk kunci response cache.
//
// Tanpa ini dua penyewa berbagi satu entri: tenant B menerima respons milik
// tenant A, kuotanya tidak termakan, dan biayanya tercatat nol padahal
// informasinya bocor. ModelID-nya ID kanonik (models.id), bukan nama mentah
// dari klien, supaya dua alias ke model yang sama tetap berbagi entri secara
// sah — respons upstream-nya identik. Permukaan ikut membedakan entri:
// tubuh respons dialek OpenAI dan Anthropic berbeda untuk request kanonik
// yang sama.
func cakupanCache(pr *persiapan, permukaan string) responsecache.Scope {
	var s responsecache.Scope
	if pr == nil {
		return s
	}
	if pr.model != nil {
		s.ModelID = pr.model.ID
	}
	if pr.principal != nil {
		s.OwnerUserID = pr.principal.OwnerUserID()
		s.KeyID = pr.principal.ID()
	}
	s.Permukaan = permukaan
	s.SidikRute = sidikRuteCache(pr)
	return s
}

// Permukaan-permukaan yang melayani cache respons tahap awal (Batch C1).
const (
	permukaanOpenAI    = "openai"
	permukaanAnthropic = "anthropic"
)

// layakCacheRespons melaporkan apakah request ini boleh dibaca dari /
// disimpan ke response cache pada tahap awal aktivasi (Batch C1).
//
// Batas tahap awal yang konservatif: hanya request non-streaming tanpa
// tool. Tool didefinisikan klien dan semantiknya (termasuk efek samping
// baca-eksternal) tidak bisa diverifikasi gateway — bila ragu, jangan
// cache. Streaming disaring di pemanggil (hanya jalur non-streaming yang
// memanggil ini), dan di sini Stream tetap diperiksa sebagai pengaman.
func layakCacheRespons(req *providers.ChatRequest) bool {
	if req == nil || req.Stream {
		return false
	}
	if len(req.Tools) > 0 {
		return false
	}
	return true
}

// terapkanLantaiPemakaian mengisi sisi pemakaian yang TIDAK dilaporkan upstream.
//
// Upstream yang sah boleh menjawab tanpa objek usage sama sekali, dan aliran
// boleh berakhir (atau diputus klien) sebelum chunk usage final tiba. Tanpa
// lantai, permintaan seperti itu tercatat 0 token: kuotanya tidak berkurang
// dan biayanya nol, padahal prompt-nya nyata terkirim dan jawabannya nyata
// dihasilkan — kebocoran penagihan keluarga PR #202 (audit3 V-GW-10, V-AB-14).
//
// Dua sisi ditaksir dari bahan yang berbeda dengan sengaja:
//
//   - INPUT dari prompt peminta (EstimateTokens — taksiran yang sama yang
//     dipakai routing). Versi lama lantai aliran hanya menaksir output, jadi
//     token input hilang total pada aliran tanpa chunk usage.
//   - OUTPUT dari byte KONTEN yang benar-benar dihasilkan (byteKonten),
//     dibagi bytePerToken. Pemanggil WAJIB menyerahkan byte konten, bukan
//     byte aliran terbingkai: pada permukaan Anthropic framing SSE (baris
//     event:, envelope JSON) jauh lebih besar daripada kontennya, dan
//     menaksir dari byte terbingkai menggelembungkan taksiran belasan kali
//     lipat (audit3 V-AB-15).
//
// Angka yang SUDAH dilaporkan upstream tidak pernah ditimpa: lantai hanya
// mengisi sisi yang kosong.
//
// SEMANTIK PEMBULATAN LANTAI (B-725, Fase 36 — diterima & didokumentasikan):
// nilai input lantai adalah taksiran EstimateTokens apa adanya, dan
// taksiran itu MEMBULAT KE ATAS secara struktural: overhead tetap
// (3 per permintaan + 4 per pesan, resep yang diterbitkan OpenAI) plus
// pembagian ke atas per komponen membuat prompt mungil tercatat
// sedikit di atas hitungan tokenizer persis — terukur +1 pada prompt
// uji beban W6 (11 taksiran vs 10 yang akan dilaporkan upstream pada
// aliran yang selesai; Putaran Bersih #23, W6-K1). Angka persis
// upstream tidak bisa dipulihkan pada aliran terputus menurut
// konstruksinya (usage final memang tidak pernah tiba), dan arah
// bias ini DISENGAJA untuk sebuah lantai: taksiran yang terlalu
// kecil menghidupkan kembali kebocoran penagihan yang ditutup
// keluarga V-GW-10 di atas, sedangkan kelebihan ≤1–2 token hanya
// muncul pada aliran yang usage finalnya hilang. Komposisi persis
// angka ini dikunci TestLantaiPemakaianSemantikPembulatanB725 —
// mengubah estimator berarti mengubah semantik lantai, dan test itu
// adalah tempat perubahan tersebut harus dinyatakan dengan sadar.
// Nilai kedua adalah penanda sumber usage (Fase 45, P1-a), dihitung
// DI SINI sebagai satu-satunya sumber kebenaran: usage.SumberUsageLantai
// bila fungsi ini mengisi sedikitnya satu sisi (input atau output)
// yang kosong dari upstream, usage.SumberUsageUpstream bila angka
// final seluruhnya laporan upstream (lantai tidak mengubah apa
// pun). Pemanggil wajib meneruskan penanda ini ke pasangPemakaian
// bersama angka finalnya — menghitungnya ulang di titik panggil
// berarti dua tempat memutuskan hal yang sama lalu bisa berbeda.
func terapkanLantaiPemakaian(req *providers.ChatRequest, u providers.Usage, byteKonten int64) (providers.Usage, string) {
	terisiLantai := false
	if u.InputTokens <= 0 {
		if est := EstimateTokens(req).InputTokens; est > 0 {
			u.InputTokens = est
			terisiLantai = true
			// B-362: penjumlahan lantai memakai penjaga jenuh yang
			// sama dengan adapter (B-352). Total bawaan upstream
			// dekat MaxInt ditambah taksiran membungkus negatif —
			// dan total negatif membuat pencatatan kuota token
			// no-op (token <= 0 ditolak penjaga).
			u.TotalTokens = providers.TambahToken(u.TotalTokens, est)
		}
	}
	if u.OutputTokens <= 0 && byteKonten > 0 {
		keluar := int(byteKonten / bytePerToken)
		if keluar < 1 {
			keluar = 1
		}
		u.OutputTokens = keluar
		terisiLantai = true
		u.TotalTokens = providers.TambahToken(u.TotalTokens, keluar)
	}
	if terisiLantai {
		return u, usage.SumberUsageLantai
	}
	return u, usage.SumberUsageUpstream
}

// lantaiPemakaianEmbeddings menaksir pemakaian embeddings bila upstream
// tidak melaporkannya sama sekali (B-174).
//
// Adapter tertentu memang tidak mengembalikan usage untuk embeddings —
// Gemini tidak melaporkan token pada endpoint embeddings-nya — dan
// tanpa lantai, seluruh lalu lintas itu tercatat 0 token: gratis dari
// kuota token, anggaran, dan laporan biaya, dan senyap total karena
// pencatat pun keluar lebih dulu pada total nol sehingga metrik
// unpriced tidak naik. Berbeda dari lantai chat, embeddings hanya
// punya sisi masukan: yang ditaksir adalah gabungan teks masukan
// dengan bytePerToken yang sama, atau jumlah persis token array bila
// klien mengirim masukan berbentuk token. Angka yang dilaporkan
// upstream tidak pernah ditimpa; lantai hanya mengisi kekosongan.
// Nilai kedua adalah penanda sumber usage (Fase 45, P1-a) dengan
// semantik yang sama seperti terapkanLantaiPemakaian: lantai hanya
// bila taksiran di sini mengisi sisi masukan yang kosong. Melengkapi
// TotalTokens dari InputTokens yang dilaporkan upstream BUKAN
// lantai — angkanya tetap seluruhnya laporan upstream, totalnya
// turunan aritmetikanya, bukan taksiran.
func lantaiPemakaianEmbeddings(req *providers.EmbeddingsRequest, u providers.Usage) (providers.Usage, string) {
	if u.TotalTokens > 0 {
		return u, usage.SumberUsageUpstream
	}
	if u.InputTokens > 0 {
		u.TotalTokens = u.InputTokens
		return u, usage.SumberUsageUpstream
	}
	n := 0
	for _, token := range req.TokenInput {
		n += len(token)
	}
	if n == 0 {
		byteMasukan := 0
		for _, s := range req.Input {
			byteMasukan += len(s)
		}
		n = bagiKeAtas(byteMasukan, bytePerToken)
	}
	if n > 0 {
		u.InputTokens = n
		u.TotalTokens = n
		return u, usage.SumberUsageLantai
	}
	// Tidak ada yang bisa ditaksir (masukan kosong): lantai tidak
	// mengubah apa pun, jadi menurut definisi penandanya upstream —
	// angka finalnya (nol) persis yang dilaporkan upstream.
	return u, usage.SumberUsageUpstream
}
