package docs_test

// pr9_openapi_test.go — pengunci PR-9 paket audit (B-1902):
// lima drift OpenAPI yang terbukti audit Neon 13 Des 2026 tidak
// boleh kembali:
//  1. parameter sslmode hantu di export/restore backup,
//  2. parameter limit absen di 4 operasi daftar,
//  3. respons 405/500 operasi Anthropic merujuk skema OpenAI,
//  4. 400 hilang di GET upstreams/models, 413 hilang di
//     login/change-password,
//  5. BanListEnvelope.next_cursor fiktif (tidak pernah terbit).
//
// Ronde perbaikan Neon #145/Blacksmith PR #144 (PR-9-01/PR-9-04):
// penjaga mekanis, bukan daftar statis — setiap operasi berparameter
// query yang handler-nya validasi (limit/boolean/created_at/rentang
// from-to lewat *QueryAtau400/rentangAtau400) wajib mendeklarasikan
// respons 400, dan seluruh respons 4xx/5xx operasi Anthropic wajib
// varian Anthropic.
//
// LS-04 sapuan audit: pemindaian diperluas ke AST Go — handler
// yang memanggil *QueryAtau400/rentangAtau400 wajib parameternya
// benar-benar tertulis di operasi OpenAPI rutenya (pemeriksaan
// lama hanya melihat sisi OpenAPI, jadi handler baru tanpa entri
// parameter di spec lolos).

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"go.yaml.in/yaml/v3"

	"github.com/NexGen-X/Route-X/docs"
)

type pr9Operasi struct {
	Parameters []struct {
		Name string `yaml:"name"`
		In   string `yaml:"in"`
	} `yaml:"parameters"`
	Responses map[string]struct {
		Ref string `yaml:"$ref"`
	} `yaml:"responses"`
}

func pr9Muat(t *testing.T) (map[string]map[string]pr9Operasi, map[string]map[string]yaml.Node) {
	t.Helper()
	var doc struct {
		Paths      map[string]map[string]pr9Operasi `yaml:"paths"`
		Components struct {
			Schemas map[string]struct {
				Properties map[string]yaml.Node `yaml:"properties"`
			} `yaml:"schemas"`
		} `yaml:"components"`
	}
	if err := yaml.Unmarshal(docs.OpenAPIYAML, &doc); err != nil {
		t.Fatalf("PR9: mengurai OpenAPI: %v", err)
	}
	skema := map[string]map[string]yaml.Node{}
	for nama, s := range doc.Components.Schemas {
		skema[nama] = s.Properties
	}
	return doc.Paths, skema
}

func pr9PunyaParam(op pr9Operasi, nama string) bool {
	for _, p := range op.Parameters {
		if p.Name == nama {
			return true
		}
	}
	return false
}

func TestPR9OpenAPITanpaDrift(t *testing.T) {
	paths, skema := pr9Muat(t)

	// 1. sslmode hantu tidak ada di operasi mana pun.
	for jalur, item := range paths {
		for metode, op := range item {
			if pr9PunyaParam(op, "sslmode") {
				t.Errorf("PR9: %s %s masih mendeklarasikan sslmode hantu", metode, jalur)
			}
		}
	}

	// 2. limit hadir di 4 operasi daftar yang handler-nya membacanya.
	for _, jalur := range []string{
		"/api/admin/access/users",
		"/api/admin/gateway/rate-limits",
		"/api/admin/gateway/bans",
		"/api/admin/gateway/content-filters",
	} {
		op, ada := paths[jalur]["get"]
		if !ada {
			t.Fatalf("PR9: GET %s hilang", jalur)
		}
		if !pr9PunyaParam(op, "limit") {
			t.Errorf("PR9: GET %s tidak mendeklarasikan limit padahal handler membacanya", jalur)
		}
		if _, ada := op.Responses["400"]; !ada {
			t.Errorf("PR9: GET %s tidak mendeklarasikan 400 untuk limit rusak", jalur)
		}
	}

	// 3. 405/500 operasi Anthropic memakai envelope Anthropic.
	for _, jalur := range []string{
		"/v1/messages", "/v1/v1/messages",
		"/v1/messages/count_tokens", "/v1/v1/messages/count_tokens",
	} {
		op, ada := paths[jalur]["post"]
		if !ada {
			t.Fatalf("PR9: POST %s hilang", jalur)
		}
		for status, resp := range op.Responses {
			if len(status) == 3 && (status[0] == '4' || status[0] == '5') &&
				!strings.HasSuffix(resp.Ref, "Anthropic") {
				t.Errorf("PR9: POST %s respons %s merujuk %q, mau varian Anthropic", jalur, status, resp.Ref)
			}
		}
		for _, status := range []string{"405", "500"} {
			if _, ada := op.Responses[status]; !ada {
				t.Errorf("PR9: POST %s tidak mendeklarasikan %s", jalur, status)
			}
		}
	}

	// 4. 400 models + 413 login/change-password.
	if _, ada := paths["/api/admin/upstreams/models"]["get"].Responses["400"]; !ada {
		t.Errorf("PR9: GET /api/admin/upstreams/models tidak mendeklarasikan 400")
	}
	for _, jalur := range []string{"/api/auth/login", "/api/auth/change-password"} {
		if _, ada := paths[jalur]["post"].Responses["413"]; !ada {
			t.Errorf("PR9: POST %s tidak mendeklarasikan 413", jalur)
		}
	}

	// 5. BanListEnvelope tanpa next_cursor fiktif.
	if _, ada := skema["BanListEnvelope"]["next_cursor"]; ada {
		t.Errorf("PR9: BanListEnvelope masih memuat next_cursor yang tidak pernah terbit")
	}

	// 6. Mekanis (PR-9-01): operasi berparameter query tervalidasi
	// handler (*QueryAtau400 / rentangAtau400) wajib deklarasi 400.
	// Nama parameter di bawah adalah persis yang divalidasi helper
	// itu; operasi baru yang memakainya tanpa 400 langsung merah.
	tervalidasi := map[string]bool{
		"limit": true, "enabled": true, "is_byok": true,
		"only_errors": true, "refresh": true, "created_at": true,
		"from": true, "to": true,
	}
	for jalur, item := range paths {
		for metode, op := range item {
			for _, param := range op.Parameters {
				if param.In == "query" && tervalidasi[param.Name] {
					if _, ada := op.Responses["400"]; !ada {
						t.Errorf("PR9: %s %s berparameter query tervalidasi %q tetapi tidak mendeklarasikan 400",
							strings.ToUpper(metode), jalur, param.Name)
					}
					break
				}
			}
		}
	}
}

// --- LS-04: pemindai AST handler *QueryAtau400 ↔ OpenAPI ---

type pr9Rute struct {
	metode  string
	jalur   string
	handler string
}

// pr9LiteralString mengambil nilai literal string AST.
func pr9LiteralString(e ast.Expr) (string, bool) {
	lit, ok := e.(*ast.BasicLit)
	if !ok || lit.Kind != token.STRING {
		return "", false
	}
	v, err := strconv.Unquote(lit.Value)
	return v, err == nil
}

// pr9AkarIdent menelusuri rantai selector/call sampai ident akar
// (mis. r.With(...).Get -> "r").
func pr9AkarIdent(e ast.Expr) string {
	for {
		switch x := e.(type) {
		case *ast.Ident:
			return x.Name
		case *ast.SelectorExpr:
			e = x.X
		case *ast.CallExpr:
			e = x.Fun
		default:
			return ""
		}
	}
}

func pr9GabungJalur(prefiks, pola string) string {
	if pola == "/" {
		return prefiks
	}
	return prefiks + pola
}

// pr9NormalJalur menyamakan nama parameter jalur ({id} vs
// {mapping_id}) agar rute kode cocok dengan jalur OpenAPI.
func pr9NormalJalur(jalur string) string {
	var b strings.Builder
	for i := 0; i < len(jalur); i++ {
		if jalur[i] == '{' {
			b.WriteString("{}")
			for i < len(jalur) && jalur[i] != '}' {
				i++
			}
			continue
		}
		b.WriteByte(jalur[i])
	}
	return b.String()
}

// TestPR9OpenAPIParameterQueryHandlerAST memindai AST
// internal/admin: (1) handler yang memanggil helper validasi
// query, (2) pendaftaran rute chi handler itu, lalu mewajibkan
// setiap parameter tervalidasi tertulis (in: query) di operasi
// OpenAPI rute tersebut beserta respons 400.
func TestPR9OpenAPIParameterQueryHandlerAST(t *testing.T) {
	paths, _ := pr9Muat(t)

	dir := filepath.Join("..", "internal", "admin")
	entri, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("LS-04: membaca %s: %v", dir, err)
	}
	fset := token.NewFileSet()
	fungsi := map[string]*ast.FuncDecl{}
	for _, e := range entri {
		nama := e.Name()
		if e.IsDir() || !strings.HasSuffix(nama, ".go") || strings.HasSuffix(nama, "_test.go") {
			continue
		}
		f, err := parser.ParseFile(fset, filepath.Join(dir, nama), nil, 0)
		if err != nil {
			t.Fatalf("LS-04: mengurai %s: %v", nama, err)
		}
		for _, decl := range f.Decls {
			if fn, ok := decl.(*ast.FuncDecl); ok && fn.Body != nil {
				fungsi[fn.Name.Name] = fn
			}
		}
	}
	if len(fungsi) == 0 {
		t.Fatal("LS-04: tidak ada fungsi admin terurai — pemindai hampa")
	}

	// (1) Handler -> parameter query tervalidasi.
	paramHandler := map[string]map[string]bool{}
	for nama, fn := range fungsi {
		bebas := fn.Recv == nil
		ast.Inspect(fn.Body, func(n ast.Node) bool {
			call, ok := n.(*ast.CallExpr)
			if !ok {
				return true
			}
			ident, ok := call.Fun.(*ast.Ident)
			if !ok {
				return true
			}
			helper := ident.Name
			if helper != "rentangAtau400" && !strings.HasSuffix(helper, "QueryAtau400") {
				return true
			}
			if bebas {
				t.Errorf("LS-04: %s (bukan method handler) memanggil %s; pemindai tidak bisa memetakannya ke rute, panggil helper langsung dari handler", nama, helper)
				return true
			}
			var params []string
			switch helper {
			case "limitQueryAtau400":
				params = []string{"limit"}
			case "createdAtQueryAtau400":
				params = []string{"created_at"}
			case "orderQueryAtau400":
				params = []string{"order"}
			case "rentangAtau400":
				params = []string{"from", "to"}
			default:
				// Helper generik berargumen literal nama parameter
				// (pola boolQueryAtau400(w, r, "enabled")).
				for _, arg := range call.Args {
					if v, ok := pr9LiteralString(arg); ok {
						params = append(params, v)
					}
				}
				if len(params) == 0 {
					t.Errorf("LS-04: helper %s di %s tidak dikenal pemindai dan tanpa literal parameter — tambahkan pemetaannya di pr9_openapi_test.go", helper, nama)
					return true
				}
			}
			if paramHandler[nama] == nil {
				paramHandler[nama] = map[string]bool{}
			}
			for _, p := range params {
				paramHandler[nama][p] = true
			}
			return true
		})
	}

	// (2) Pendaftaran rute chi: Routes() -> *Routes -> Route(...)
	// bersarang, prefiks /api/admin (mount di buildRouter).
	var rute []pr9Rute
	metodeChi := map[string]bool{
		"Get": true, "Post": true, "Put": true, "Delete": true,
		"Patch": true, "Head": true,
	}
	var jalan func(body *ast.BlockStmt, prefiks, varRouter string, kedalaman int)
	jalan = func(body *ast.BlockStmt, prefiks, varRouter string, kedalaman int) {
		if body == nil || kedalaman > 8 {
			return
		}
		ast.Inspect(body, func(n ast.Node) bool {
			call, ok := n.(*ast.CallExpr)
			if !ok {
				return true
			}
			sel, ok := call.Fun.(*ast.SelectorExpr)
			if !ok || pr9AkarIdent(sel.X) != varRouter || len(call.Args) < 2 {
				return true
			}
			pola, ok := pr9LiteralString(call.Args[0])
			if !ok {
				return true
			}
			switch {
			case sel.Sel.Name == "Route":
				switch sub := call.Args[1].(type) {
				case *ast.FuncLit:
					varSub := varRouter
					if sub.Type.Params != nil && len(sub.Type.Params.List) > 0 &&
						len(sub.Type.Params.List[0].Names) > 0 {
						varSub = sub.Type.Params.List[0].Names[0].Name
					}
					jalan(sub.Body, pr9GabungJalur(prefiks, pola), varSub, kedalaman+1)
				case *ast.SelectorExpr:
					if fn, ada := fungsi[sub.Sel.Name]; ada {
						varSub := "r"
						if fn.Type.Params != nil && len(fn.Type.Params.List) > 0 &&
							len(fn.Type.Params.List[0].Names) > 0 {
							varSub = fn.Type.Params.List[0].Names[0].Name
						}
						jalan(fn.Body, pr9GabungJalur(prefiks, pola), varSub, kedalaman+1)
					} else {
						t.Errorf("LS-04: fungsi rute %s tidak ditemukan di AST admin", sub.Sel.Name)
					}
				}
				return false
			case metodeChi[sel.Sel.Name]:
				if hsel, ok := call.Args[1].(*ast.SelectorExpr); ok {
					rute = append(rute, pr9Rute{
						metode:  strings.ToLower(sel.Sel.Name),
						jalur:   pr9GabungJalur(prefiks, pola),
						handler: hsel.Sel.Name,
					})
				}
				return false
			}
			return true
		})
	}
	routesFn, ada := fungsi["Routes"]
	if !ada {
		t.Fatal("LS-04: fungsi Routes admin tidak ditemukan")
	}
	jalan(routesFn.Body, "/api/admin", "r", 0)

	// Anti-hampa: pemindai yang diam-diam tidak menemukan apa pun
	// tidak boleh hijau.
	if len(rute) < 130 {
		t.Fatalf("LS-04: hanya %d rute admin terurai, mau >= 130 — ekstraksi rute basi", len(rute))
	}
	pasangan := 0
	for _, params := range paramHandler {
		pasangan += len(params)
	}
	if len(paramHandler) < 20 || pasangan < 28 {
		t.Fatalf("LS-04: handler tervalidasi %d (%d pasangan parameter), mau >= 20 handler / >= 28 pasangan — pemindai hampa", len(paramHandler), pasangan)
	}

	// (3) Setiap parameter handler wajib ada di OpenAPI rutenya.
	ruteHandler := map[string][]pr9Rute{}
	for _, r := range rute {
		ruteHandler[r.handler] = append(ruteHandler[r.handler], r)
	}
	operasi := map[string]pr9Operasi{}
	for jalur, item := range paths {
		for metode, op := range item {
			operasi[metode+" "+pr9NormalJalur(jalur)] = op
		}
	}
	for handler, params := range paramHandler {
		rutes := ruteHandler[handler]
		if len(rutes) == 0 {
			t.Errorf("LS-04: handler %s memvalidasi query %v tetapi tidak terdaftar di rute mana pun", handler, params)
			continue
		}
		for _, r := range rutes {
			op, ada := operasi[r.metode+" "+pr9NormalJalur(r.jalur)]
			if !ada {
				t.Errorf("LS-04: rute %s %s (handler %s) tidak ada di OpenAPI", strings.ToUpper(r.metode), r.jalur, handler)
				continue
			}
			for param := range params {
				ditemukan := false
				for _, p := range op.Parameters {
					if p.Name == param && p.In == "query" {
						ditemukan = true
					}
				}
				if !ditemukan {
					t.Errorf("LS-04: handler %s memvalidasi ?%s= tetapi %s %s tidak mendeklarasikan parameter query %q di OpenAPI",
						handler, param, strings.ToUpper(r.metode), r.jalur, param)
				}
			}
			if _, ada := op.Responses["400"]; !ada {
				t.Errorf("LS-04: %s %s (handler %s) memvalidasi query tetapi tidak mendeklarasikan respons 400",
					strings.ToUpper(r.metode), r.jalur, handler)
			}
		}
	}
}
