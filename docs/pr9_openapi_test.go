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

import (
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
