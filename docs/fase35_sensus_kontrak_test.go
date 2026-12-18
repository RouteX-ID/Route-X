package docs_test

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/docs"
	"go.yaml.in/yaml/v3"
)

// Fase 35 — MR-B: B-693/B-694/B-695 (Putaran Bersih #22,
// PB22-06/07/08). Sensus Fase 33/34 menutup keluarga kontrak
// pada lingkup skema TULIS (request): nullable semua metode
// tulis, enum skema komponen, bentuk body. Putaran #22
// membuktikan tiga permukaan kontrak berada persis di luar
// lingkup itu:
//
//   - B-693 (PB22-06): arah RESPONS tak terjaga sensus mana
//     pun — field berfungsi yang dipancarkan handler dan
//     dikonsumsi web tak terdeklarasi (TrafficRowDTO.unpriced,
//     TrafficStatsDTO.unpriced_requests,
//     SyncModelsResponseDTO.stale_models; mutasi arah respons
//     PASS senyap).
//   - B-694 (PB22-07): CountTokensRequest.system hanya
//     dinyatakan string, padahal pengurai bersama /v1/messages
//     menerima dan menghitung bentuk array block teks.
//   - B-695 (PB22-08): enum hanya disensus pada
//     components.schemas — 6 parameter query himpunan-tertutup
//     yang ditegakkan 400 tak menyatakan enum (status_class,
//     sort, source, granularity, by, format backup).
//
// Berkas ini menutup ketiganya sebagai SATU sapuan penutupan
// sensus: (1) sensus respons dua arah — himpunan properti tiap
// skema respons bernama dibandingkan persis dengan himpunan
// field JSON struct DTO Go bernama sama (dipindai mekanis dari
// pohon internal/ dengan go/parser, penanaman diselesaikan);
// (2) pengunci bentuk system count-tokens; (3) sensus enum
// PARAMETER dua arah atas semua operasi.

// ---------------------------------------------------------------------------
// Dokumen & resolver respons (B-693)
// ---------------------------------------------------------------------------

type dokumen35 struct {
	Paths      map[string]map[string]yaml.Node `yaml:"paths"`
	Components struct {
		Schemas   map[string]yaml.Node `yaml:"schemas"`
		Responses map[string]yaml.Node `yaml:"responses"`
	} `yaml:"components"`
}

func muatDokumen35(t *testing.T) dokumen35 {
	t.Helper()
	var doc dokumen35
	if err := yaml.Unmarshal(docs.OpenAPIYAML, &doc); err != nil {
		t.Fatalf("mengurai OpenAPI tertanam: %v", err)
	}
	return doc
}

// kumpulkanSkema35 mengikuti $ref skema dan komposisi dari node
// skema mana pun, menambahkan skema bernama ke hasil; skema
// inline ber-properties dicatat dengan nama sintetisnya.
// Rujukan bersarang (properties/items) ikut ditelusuri supaya
// skema yang hanya muncul di dalam envelope (mis.
// TrafficRowDTO di dalam TrafficRowListEnvelope) tetap masuk
// himpunan respons.
func (d dokumen35) kumpulkanSkema35(n *yaml.Node, namaInline string, hasil *map[string]*yaml.Node) error {
	return d.kumpulkanSkema35Jaga(n, namaInline, hasil, map[string]bool{})
}

func (d dokumen35) kumpulkanSkema35Jaga(n *yaml.Node, namaInline string, hasil *map[string]*yaml.Node, jaga map[string]bool) error {
	m := nodePeta(n)
	if m == nil {
		return fmt.Errorf("node skema bukan peta")
	}
	telusuriAnak := func() error {
		for _, sub := range nodePeta(m["properties"]) {
			if err := d.kumpulkanSkema35Jaga(sub, namaInline, hasil, jaga); err != nil {
				return err
			}
		}
		if items, ok := m["items"]; ok {
			if err := d.kumpulkanSkema35Jaga(items, namaInline, hasil, jaga); err != nil {
				return err
			}
		}
		return nil
	}
	if ref, ok := m["$ref"]; ok {
		const awalan = "#/components/schemas/"
		if len(ref.Value) <= len(awalan) || ref.Value[:len(awalan)] != awalan {
			return fmt.Errorf("$ref skema tidak dikenal: %q", ref.Value)
		}
		nama := ref.Value[len(awalan):]
		target, ada := d.Components.Schemas[nama]
		if !ada {
			return fmt.Errorf("skema %q dirujuk tetapi tidak ada di components", nama)
		}
		if jaga[nama] {
			return nil
		}
		jaga[nama] = true
		if _, sudah := (*hasil)[nama]; !sudah {
			(*hasil)[nama] = &target
		}
		return d.kumpulkanSkema35Jaga(&target, namaInline, hasil, jaga)
	}
	komposisi := false
	for _, kunci := range []string{"allOf", "anyOf", "oneOf"} {
		sub, ok := m[kunci]
		if !ok {
			continue
		}
		komposisi = true
		if sub.Kind != yaml.SequenceNode {
			return fmt.Errorf("%s bukan daftar", kunci)
		}
		for _, el := range sub.Content {
			if err := d.kumpulkanSkema35Jaga(el, namaInline, hasil, jaga); err != nil {
				return err
			}
		}
	}
	if komposisi {
		return nil
	}
	if _, ok := m["properties"]; ok {
		if _, sudah := (*hasil)[namaInline]; !sudah {
			(*hasil)[namaInline] = n
		}
		return telusuriAnak()
	}
	// Skema tanpa properties (skalar/array telanjang): bukan
	// objek respons yang bisa dibandingkan dengan DTO — tetapi
	// anaknya (mis. items array) tetap ditelusuri.
	return telusuriAnak()
}

// skemaResponsBernama mengenumerasi semua skema bernama yang
// menjadi respons operasi mana pun (termasuk lewat
// $ref '#/components/responses/...').
func (d dokumen35) skemaResponsBernama(t *testing.T) map[string]*yaml.Node {
	t.Helper()
	hasil := map[string]*yaml.Node{}
	jalan := make([]string, 0, len(d.Paths))
	for p := range d.Paths {
		jalan = append(jalan, p)
	}
	sort.Strings(jalan)
	metode := []string{"get", "post", "put", "delete", "patch"}
	for _, path := range jalan {
		for _, met := range metode {
			op, ada := d.Paths[path][met]
			if !ada {
				continue
			}
			resp := nodePeta(nodePeta(&op)["responses"])
			if resp == nil {
				continue
			}
			for kode, nodeResp := range resp {
				rm := nodePeta(nodeResp)
				if rm == nil {
					continue
				}
				if ref, ok := rm["$ref"]; ok {
					const awalan = "#/components/responses/"
					if len(ref.Value) <= len(awalan) || ref.Value[:len(awalan)] != awalan {
						t.Fatalf("respons %s %s %s: $ref tidak dikenal %q", met, path, kode, ref.Value)
					}
					target, ada := d.Components.Responses[ref.Value[len(awalan):]]
					if !ada {
						t.Fatalf("respons %s %s %s: komponen respons %q tidak ada", met, path, kode, ref.Value)
					}
					rm = nodePeta(&target)
					if rm == nil {
						t.Fatalf("respons %s %s %s: komponen respons bukan peta", met, path, kode)
					}
				}
				konten := nodePeta(rm["content"])
				for _, media := range konten {
					sk := nodePeta(media)["schema"]
					if sk == nil {
						continue
					}
					namaInline := fmt.Sprintf("inline-resp:%s %s %s", met, path, kode)
					if err := d.kumpulkanSkema35(sk, namaInline, &hasil); err != nil {
						t.Fatalf("mengumpulkan skema respons %s %s %s: %v", met, path, kode, err)
					}
				}
			}
		}
	}
	return hasil
}

// propertiSkemaDalam mengumpulkan nama properti satu skema,
// mengikuti komposisi dan $ref antar-skema komponen.
func (d dokumen35) propertiSkemaDalam(n *yaml.Node, hasil map[string]bool, jaga map[string]bool) {
	m := nodePeta(n)
	if m == nil {
		return
	}
	if ref, ok := m["$ref"]; ok {
		const awalan = "#/components/schemas/"
		if len(ref.Value) > len(awalan) && ref.Value[:len(awalan)] == awalan {
			nama := ref.Value[len(awalan):]
			if jaga[nama] {
				return
			}
			jaga[nama] = true
			if target, ada := d.Components.Schemas[nama]; ada {
				d.propertiSkemaDalam(&target, hasil, jaga)
			}
		}
		return
	}
	for nama := range nodePeta(m["properties"]) {
		hasil[nama] = true
	}
	for _, kunci := range []string{"allOf", "anyOf", "oneOf"} {
		if sub, ok := m[kunci]; ok && sub.Kind == yaml.SequenceNode {
			for _, el := range sub.Content {
				d.propertiSkemaDalam(el, hasil, jaga)
			}
		}
	}
	if items, ok := m["items"]; ok {
		_ = items // properti items bukan field objek ini
	}
}

// ---------------------------------------------------------------------------
// Pindaian struct DTO Go (B-693)
// ---------------------------------------------------------------------------

type definisiStruct struct {
	fieldJSON         map[string]bool
	fieldJSONOpsional map[string]bool // bertag omitempty
	tertanam          []string
}

// pindaiStructGo memindai seluruh berkas .go non-test di
// ../internal dengan go/parser dan mengembalikan peta nama
// struct → daftar definisinya (nama yang terdefinisi lebih dari
// sekali menghasilkan lebih dari satu entri).
func pindaiStructGo(t *testing.T) map[string][]definisiStruct {
	t.Helper()
	hasil := map[string][]definisiStruct{}
	akar := filepath.Join("..", "internal")
	fset := token.NewFileSet()
	err := filepath.Walk(akar, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		if info.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		f, err := parser.ParseFile(fset, path, nil, 0)
		if err != nil {
			return fmt.Errorf("mengurai %s: %w", path, err)
		}
		for _, decl := range f.Decls {
			gd, ok := decl.(*ast.GenDecl)
			if !ok || gd.Tok != token.TYPE {
				continue
			}
			for _, spec := range gd.Specs {
				ts, ok := spec.(*ast.TypeSpec)
				if !ok {
					continue
				}
				st, ok := ts.Type.(*ast.StructType)
				if !ok {
					continue
				}
				def := definisiStruct{fieldJSON: map[string]bool{}, fieldJSONOpsional: map[string]bool{}}
				for _, fld := range st.Fields.List {
					if len(fld.Names) == 0 {
						// Field tertanam: catat nama tipe dasarnya.
						nama := namaTipeDasar(fld.Type)
						if nama != "" {
							def.tertanam = append(def.tertanam, nama)
						}
						continue
					}
					tag := ""
					if fld.Tag != nil {
						tag = reflect.StructTag(strings.Trim(fld.Tag.Value, "`")).Get("json")
					}
					if tag == "-" {
						continue
					}
					bagian := strings.Split(tag, ",")
					kunci := bagian[0]
					opsional := false
					for _, b := range bagian[1:] {
						if b == "omitempty" {
							opsional = true
						}
					}
					for _, nm := range fld.Names {
						k := kunci
						if k == "" {
							k = nm.Name
						}
						if opsional {
							def.fieldJSONOpsional[k] = true
						} else {
							def.fieldJSON[k] = true
						}
					}
				}
				hasil[ts.Name.Name] = append(hasil[ts.Name.Name], def)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatalf("memindai pohon internal/: %v", err)
	}
	return hasil
}

func namaTipeDasar(e ast.Expr) string {
	switch v := e.(type) {
	case *ast.Ident:
		return v.Name
	case *ast.StarExpr:
		return namaTipeDasar(v.X)
	case *ast.SelectorExpr:
		return v.Sel.Name
	}
	return ""
}

// fieldJSONStructJamak menyelesaikan himpunan field JSON untuk
// nama struct yang mungkin terdefinisi di beberapa paket
// (mis. StatusResponse di admin dan auth).
//
// Semantik B-705 (Fase 36, menutup titik-buta PB23-09): field
// selalu-hadir adalah GABUNGAN field non-omitempty dari SEMUA
// definisi bernama itu. Satu skema kontrak melayani semua
// operasi yang DTO-nya bernama sama dari paket mana pun, jadi
// field yang selalu dipancarkan oleh definisi mana pun wajib
// terdeklarasi — menurunkannya menjadi "opsional" hanya karena
// definisi saudara tidak memuatnya (semantik irisan lama)
// membuat mutasi nama-kembar lolos: field selalu-terpancar baru
// di admin.StatusResponse tidak wajib dinyatakan skema.
// Field opsional adalah field yang omitempty di definisi mana
// pun dan tidak selalu-hadir di definisi mana pun. Skema BOLEH
// menyatakan field opsional, tetapi tidak boleh menyatakan
// field yang tidak dipancarkan definisi mana pun.
func fieldJSONStructJamak(semua map[string][]definisiStruct, nama string) (selalu, opsional map[string]bool, err error) {
	defs := semua[nama]
	if len(defs) == 0 {
		return nil, nil, fmt.Errorf("struct %q tidak ditemukan di pohon internal/", nama)
	}
	selalu, opsional = map[string]bool{}, map[string]bool{}
	for i := range defs {
		penuh, ops, err := himpunanSatuDefinisi(semua, defs[i], map[string]bool{})
		if err != nil {
			return nil, nil, err
		}
		for f := range penuh {
			selalu[f] = true
			delete(opsional, f)
		}
		for f := range ops {
			if !selalu[f] {
				opsional[f] = true
			}
		}
	}
	return selalu, opsional, nil
}

// himpunanSatuDefinisi menyelesaikan field satu definisi struct
// (termasuk tertanam), memisahkan yang bertag omitempty.
func himpunanSatuDefinisi(semua map[string][]definisiStruct, def definisiStruct, jaga map[string]bool) (penuh, opsional map[string]bool, err error) {
	penuh, opsional = map[string]bool{}, map[string]bool{}
	for f := range def.fieldJSON {
		penuh[f] = true
	}
	for f := range def.fieldJSONOpsional {
		opsional[f] = true
	}
	for _, t := range def.tertanam {
		defs := semua[t]
		if len(defs) == 0 {
			return nil, nil, fmt.Errorf("tipe tertanam %q tidak ditemukan di pohon internal/", t)
		}
		for _, d := range defs {
			sub, subOps, err := himpunanSatuDefinisi(semua, d, jaga)
			if err != nil {
				return nil, nil, err
			}
			for f := range sub {
				penuh[f] = true
			}
			for f := range subOps {
				opsional[f] = true
			}
		}
	}
	return penuh, opsional, nil
}

// ---------------------------------------------------------------------------
// Sensus respons dua arah (B-693)
// ---------------------------------------------------------------------------

// petaSkemaResponsKeStruct: skema respons yang DTO-nya bernama
// berbeda dari skemanya (berkorespondensi nyata, bukan
// pengecualian). Diisi dari bukti pindaian; kosong berarti
// semua pasangan bernama sama.
var petaSkemaResponsKeStruct = map[string]string{
	// B-706 (Fase 36): sub-skema bersarang PrincipalResponse
	// dipancarkan dari struct identity generik.
	"PrincipalUser":    "User",
	"PrincipalSession": "Session",
	// D13: skema SimulasiRoutingDTO dipancarkan struct tak
	// terekspor simulasiRoutingDTO (internal/admin/
	// simulasi_routing.go) — korespondensi nyata, bukan
	// pengecualian; field JSON-nya dibandingkan persis.
	"SimulasiRoutingDTO": "simulasiRoutingDTO",
}

// pengecualianResponsTanpaDTO: skema respons bernama yang
// memang TIDAK punya struct DTO Go bernama (atau terpetakan) —
// responsnya dibentuk bukan dari struct DTO (mis. peta manual
// atau envelope lintas-paket). Setiap entri wajib menyebut
// alasannya; entri yang tidak lagi menjadi skema respons
// adalah basi dan menggagalkan test.
var pengecualianResponsTanpaDTO = map[string]string{
	// Kontrak wire /v1 bergaya OpenAI/Anthropic: bentuknya
	// diteruskan/diolah gateway dari payload upstream dan tipe
	// internal gateway (anthropicResponse, itemKeluaranResponses,
	// dsb.), tidak dipancarkan dari struct DTO bernama skema.
	"AnthropicErrorEnvelope":   "envelope galat wire Anthropic dibentuk helper galat gateway, bukan DTO",
	"AnthropicMessageResponse": "kontrak wire /v1/messages diteruskan dari upstream/tipe internal gateway, bukan DTO",
	"ChatCompletionResponse":   "kontrak wire /v1/chat/completions diteruskan dari upstream, bukan DTO",
	"CountTokensResponse":      "respons hitung token dibentuk handler gateway dari hasil penghitung, bukan DTO",
	"EmbeddingResponse":        "kontrak wire /v1/embeddings diteruskan dari upstream, bukan DTO",
	"ErrorEnvelope":            "envelope galat dibentuk helper respondError (peta), bukan struct DTO",
	"ModelListResponse":        "kontrak wire daftar model gateway dibentuk dari registry, bukan DTO",
	"ModelObject":              "kontrak wire objek model gateway dibentuk dari registry, bukan DTO",
	"ResponsesObject":          "kontrak wire /v1/responses dibentuk tipe internal gateway, bukan DTO",
	"ChatMessage":              "sub-skema wire pesan pada respons /v1, diteruskan dari upstream, bukan DTO",
	"UsageInfo":                "sub-skema wire usage pada respons /v1, diteruskan dari upstream, bukan DTO",
}

func TestFase35SensusResponsVsDTO(t *testing.T) {
	doc := muatDokumen35(t)
	respons := doc.skemaResponsBernama(t)
	semua := pindaiStructGo(t)

	namaSkema := make([]string, 0, len(respons))
	for nama := range respons {
		namaSkema = append(namaSkema, nama)
	}
	sort.Strings(namaSkema)

	terpakaiPengecualian := map[string]bool{}
	for _, nama := range namaSkema {
		if strings.HasPrefix(nama, "inline-resp:") {
			continue // skema inline tak bernama: di luar pasangan DTO
		}
		if alasan, ok := pengecualianResponsTanpaDTO[nama]; ok {
			if alasan == "" {
				t.Errorf("pengecualian %s tanpa alasan", nama)
			}
			terpakaiPengecualian[nama] = true
			continue
		}
		namaStruct := nama
		if lain, ok := petaSkemaResponsKeStruct[nama]; ok {
			namaStruct = lain
		}
		// Keluarga envelope daftar: skema *ListEnvelope adalah
		// instansiasi ListEnvelope[T] generik di
		// internal/admin/dto.go — bandingkan terhadap field
		// generiknya (items/next_cursor), bukan struct bernama
		// skema yang memang tidak ada.
		if _, ada := semua[namaStruct]; !ada && strings.HasSuffix(nama, "ListEnvelope") {
			namaStruct = "ListEnvelope"
		}
		fieldSelalu, fieldOpsional, err := fieldJSONStructJamak(semua, namaStruct)
		if err != nil {
			t.Errorf("skema respons %s: %v — deklarasikan field-nya terhadap DTO atau catat pengecualian sadar", nama, err)
			continue
		}
		props := map[string]bool{}
		doc.propertiSkemaDalam(respons[nama], props, map[string]bool{})
		for f := range fieldSelalu {
			if !props[f] {
				t.Errorf("skema respons %s: field DTO %q dipancarkan handler tetapi tidak terdeklarasi di OpenAPI (B-693)", nama, f)
			}
		}
		for f := range props {
			if !fieldSelalu[f] && !fieldOpsional[f] {
				t.Errorf("skema respons %s: properti %q terdeklarasi di OpenAPI tetapi tidak ada di DTO %s", nama, f, namaStruct)
			}
		}
	}
	for nama := range pengecualianResponsTanpaDTO {
		if !terpakaiPengecualian[nama] {
			t.Errorf("pengecualian respons %s basi: tidak lagi menjadi skema respons", nama)
		}
	}
}

// ---------------------------------------------------------------------------
// Pengunci system count-tokens (B-694)
// ---------------------------------------------------------------------------

func TestFase35CountTokensSystemArray(t *testing.T) {
	doc := muatDokumen35(t)
	sk, ada := doc.Components.Schemas["CountTokensRequest"]
	if !ada {
		t.Fatalf("skema CountTokensRequest hilang dari OpenAPI")
	}
	sys := nodePeta(nodePeta(&sk)["properties"])["system"]
	if sys == nil {
		t.Fatalf("CountTokensRequest.system hilang")
	}
	sysM := nodePeta(sys)
	adaArray := false
	for _, kunci := range []string{"oneOf", "anyOf"} {
		if sub, ok := sysM[kunci]; ok && sub.Kind == yaml.SequenceNode {
			for _, el := range sub.Content {
				if tm := nodePeta(el); tm != nil && tm["type"] != nil && tm["type"].Value == "array" {
					adaArray = true
				}
			}
		}
	}
	if sysM["type"] != nil && sysM["type"].Value == "array" {
		adaArray = true
	}
	if !adaArray {
		t.Errorf("CountTokensRequest.system tidak menyatakan bentuk array block teks yang diterima pengurai bersama /v1/messages (B-694)")
	}
}

// ---------------------------------------------------------------------------
// Sensus enum parameter (B-695)
// ---------------------------------------------------------------------------

// klasifikasiEnumParameter: nama parameter query → himpunan
// nilai sah menurut penegak tunggalnya (handler/repo). Setiap
// parameter ber-enum di semua operasi wajib cocok dengan
// tabel ini, dan setiap entri tabel wajib benar-benar
// terdeklarasi (tidak basi, tidak aspiratif).
var klasifikasiEnumParameter = map[string][]string{
	// requests.go: success/error/errors + kelas 2xx-5xx.
	"status_class": {"success", "error", "errors", "2xx", "3xx", "4xx", "5xx"},
	// traffic sortColumns: time/latency/tokens/cost.
	"sort": {"time", "latency", "tokens", "cost"},
	// traffic.Source (selain auto ""): requests/hourly/daily.
	"source": {"requests", "hourly", "daily"},
	// traffic.Granularity (selain auto ""): hour/day.
	"granularity": {"hour", "day"},
	// breakdown: dimension dan aliasnya by berbagi penegak.
	"dimension": {"provider", "model", "api_key"},
	"by":        {"provider", "model", "api_key"},
	// backup export: sql / sql.gz.
	"format": {"sql", "sql.gz"},
	// requests order: orderQueryAtau400 (LS-03 sapuan audit).
	"order": {"asc", "desc"},
}

func TestFase35SensusEnumParameter(t *testing.T) {
	doc := muatDokumen35(t)

	// Enumerasi semua parameter query ber-enum di semua
	// operasi (termasuk parameter tingkat path-item dan $ref
	// ke components/parameters bila ada).
	type kunciParam struct {
		jalan, metode, nama string
	}
	temuan := map[kunciParam][]string{}
	komponenParam := map[string]yaml.Node{}
	{
		var docK struct {
			Components struct {
				Parameters map[string]yaml.Node `yaml:"parameters"`
			} `yaml:"components"`
		}
		if err := yaml.Unmarshal(docs.OpenAPIYAML, &docK); err != nil {
			t.Fatalf("mengurai komponen parameter: %v", err)
		}
		komponenParam = docK.Components.Parameters
	}
	kumpul := func(jalan, metode string, nodeParams *yaml.Node) {
		if nodeParams == nil || nodeParams.Kind != yaml.SequenceNode {
			return
		}
		for _, p := range nodeParams.Content {
			pm := nodePeta(p)
			if ref, ok := pm["$ref"]; ok {
				const awalan = "#/components/parameters/"
				if len(ref.Value) > len(awalan) && ref.Value[:len(awalan)] == awalan {
					target, ada := komponenParam[ref.Value[len(awalan):]]
					if !ada {
						t.Errorf("%s %s: komponen parameter %q tidak ada", metode, jalan, ref.Value)
						continue
					}
					pm = nodePeta(&target)
				} else {
					t.Errorf("%s %s: $ref parameter tidak dikenal %q", metode, jalan, ref.Value)
					continue
				}
			}
			if pm == nil || pm["in"] == nil || pm["in"].Value != "query" {
				continue
			}
			sk := nodePeta(pm["schema"])
			e, ok := sk["enum"]
			if !ok || e.Kind != yaml.SequenceNode {
				continue
			}
			nilai := make([]string, 0, len(e.Content))
			for _, v := range e.Content {
				nilai = append(nilai, v.Value)
			}
			temuan[kunciParam{jalan, metode, pm["name"].Value}] = nilai
		}
	}
	for jalan, ops := range doc.Paths {
		var item yaml.Node
		_ = item
		for metode, op := range ops {
			opN := op
			if metode == "parameters" {
				continue
			}
			kumpul(jalan, metode, nodePeta(&opN)["parameters"])
		}
	}

	// Dua arah: setiap temuan wajib terklasifikasi dan cocok;
	// setiap klasifikasi wajib terdeklarasi di ≥1 operasi
	// dengan himpunan yang sama.
	terdeklarasi := map[string]bool{}
	for k, nilai := range temuan {
		mau, ok := klasifikasiEnumParameter[k.nama]
		if !ok {
			t.Errorf("parameter %s (%s %s) ber-enum %v tetapi belum terklasifikasi — nyatakan sumber penegaknya secara sadar", k.nama, k.metode, k.jalan, nilai)
			continue
		}
		if !himpunanSama(nilai, mau) {
			t.Errorf("parameter %s (%s %s): enum kontrak %v, seharusnya %v (sumber penegak; lihat tabel klasifikasi)", k.nama, k.metode, k.jalan, nilai, mau)
			continue
		}
		terdeklarasi[k.nama] = true
	}
	for nama := range klasifikasiEnumParameter {
		if !terdeklarasi[nama] {
			t.Errorf("parameter %s terklasifikasi tetapi tidak terdeklarasi ber-enum di operasi mana pun (B-695)", nama)
		}
	}
}
