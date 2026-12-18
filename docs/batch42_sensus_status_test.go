package docs_test

import (
	"strings"
	"testing"

	"go.yaml.in/yaml/v3"

	"github.com/NexGen-X/Route-X/docs"
)

// Batch #42 — pengunci deklarasi lintas-potong hasil Putaran
// Bersih #41 (keluarga di luar sumbu per operasi): 405 yang bisa
// terbit di semua rute terdaftar (B-1508), 413 MaxBytes global
// pada operasi admin berbadan (B-1509), dan klaim model
// kewenangan di metadata akar (B-1513). Pemeriksaannya mekanis
// atas dokumen terurai, mengikuti pola batch41_sensus_status_test.go.

// B-1508: httpx.MethodNotAllowedHandler terpasang di router akar,
// auth, admin, dan /v1 — metode yang salah pada rute terdaftar
// mana pun menerbitkan 405 method_not_allowed, jadi SEMUA operasi
// wajib mendeklarasikannya lewat komponen bersama — rute Anthropic
// memakai varian envelope Anthropic sejak B-1902 (runtime
// MethodNotAllowedHandler memilih dialek menurut IsAnthropicPath).
func TestB1508SemuaOperasiMendeklarasikan405(t *testing.T) {
	doc := muatDokumen35(t)
	jumlah := 0
	for path, item := range doc.Paths {
		for metode := range item {
			jumlah++
			mau := "#/components/responses/405MethodNotAllowed"
			switch path {
			case "/v1/messages", "/v1/v1/messages", "/v1/messages/count_tokens", "/v1/v1/messages/count_tokens":
				mau = "#/components/responses/405MethodNotAllowedAnthropic"
			}
			if ref := refResponsOperasi(t, doc, path, metode, "405"); ref != mau {
				t.Errorf("%s %s: 405 ber-$ref %q, mau komponen %s (B-1508)", metode, path, ref, mau)
			}
		}
	}
	// 161 sejak Putaran #66: HEAD /metrics — terdaftar di kode
	// sejak lama tetapi tak didokumentasikan — kini dinyatakan
	// sebagai operasi sendiri (B-1577 K-1).
	// 162 sejak B-1676: POST /api/admin/system/reset-data.
	// 163 sejak fitur Preset Tujuan Webhook: POST
	// /api/admin/automation/webhooks/test-draft.
	// 164 sejak D13: POST
	// /api/admin/gateway/routing-rules/simulate.
	if jumlah != 164 {
		t.Errorf("jumlah operasi terurai = %d, mau 164 — cakupan B-1508 perlu ditinjau", jumlah)
	}
	komp, ada := doc.Components.Responses["405MethodNotAllowed"]
	if !ada {
		t.Fatal("komponen 405MethodNotAllowed tidak ada")
	}
	if desk := nodePeta(&komp)["description"].Value; !strings.Contains(desk, "method_not_allowed") {
		t.Errorf("deskripsi 405MethodNotAllowed tidak menyebut code method_not_allowed: %q", desk)
	}
}

// B-1509: middleware MaxBytes global menerbitkan 413
// payload_too_large sebelum handler untuk operasi admin yang
// membaca body; ambang kedua decodeJSON (1 MiB) menjawab 413
// payload_too_large yang sama sejak B-1902 (sebelumnya body
// terpotong menyamar sebagai 400 invalid_json) — keduanya dinyatakan
// komponen 413PayloadTooLargeAdmin. Himpunan sasarannya mekanis:
// tepat operasi /api/admin/* yang ber-requestBody.
func TestB1509AdminBerbodyMendeklarasikan413(t *testing.T) {
	doc := muatDokumen35(t)
	jumlah := 0
	for path, item := range doc.Paths {
		if !strings.HasPrefix(path, "/api/admin/") {
			continue
		}
		for metode, node := range item {
			berbody := nodePeta(&node)["requestBody"] != nil
			resp := responsOperasi(t, doc, path, metode)
			_, ada413 := resp["413"]
			if berbody {
				jumlah++
				if !ada413 {
					t.Errorf("%s %s: operasi berbadan tetapi 413 MaxBytes tidak terdeklarasi (B-1509)", metode, path)
					continue
				}
				if ref := refResponsOperasi(t, doc, path, metode, "413"); ref != "#/components/responses/413PayloadTooLargeAdmin" {
					t.Errorf("%s %s: 413 ber-$ref %q, mau komponen 413PayloadTooLargeAdmin (B-1509)", metode, path, ref)
				}
			} else if ada413 {
				if ref := refResponsOperasi(t, doc, path, metode, "413"); ref == "#/components/responses/413PayloadTooLargeAdmin" {
					t.Errorf("%s %s: 413PayloadTooLargeAdmin terdeklarasi padahal operasi tanpa requestBody (B-1509)", metode, path)
				}
			}
		}
	}
	// 54 sejak fitur Preset Tujuan Webhook: POST
	// /api/admin/automation/webhooks/test-draft membawa requestBody.
	// 55 sejak D13: POST routing-rules/simulate membawa
	// requestBody SimulasiRoutingRequest.
	if jumlah != 55 {
		t.Errorf("jumlah operasi admin ber-requestBody = %d, mau 55 — himpunan B-1509 perlu ditinjau", jumlah)
	}
	komp, ada := doc.Components.Responses["413PayloadTooLargeAdmin"]
	if !ada {
		t.Fatal("komponen 413PayloadTooLargeAdmin tidak ada")
	}
	desk := nodePeta(&komp)["description"].Value
	for _, wajib := range []string{"payload_too_large", "MAX_REQUEST_MIB", "decodeJSON", "1 MiB"} {
		if !strings.Contains(desk, wajib) {
			t.Errorf("deskripsi 413PayloadTooLargeAdmin tidak menyebut %q (perilaku berlapis B-1509): %q", wajib, desk)
		}
	}
}

// B-1513: info.description tidak boleh lagi mengklaim model
// admin tunggal — model yang ditegakkan kode dan dinyatakan
// deskripsi operasi /me adalah dua tingkat tanpa RBAC (B-102).
func TestB1513InfoDescriptionDuaTingkat(t *testing.T) {
	var mentah struct {
		Info struct {
			Description string `yaml:"description"`
		} `yaml:"info"`
	}
	if err := yaml.Unmarshal(docs.OpenAPIYAML, &mentah); err != nil {
		t.Fatalf("mengurai OpenAPI tertanam: %v", err)
	}
	desk := mentah.Info.Description
	if strings.Contains(desk, "model admin tunggal") {
		t.Error("info.description masih mengklaim model admin tunggal (B-1513)")
	}
	if !strings.Contains(desk, "dua tingkat") || !strings.Contains(desk, "is_admin") {
		t.Errorf("info.description tidak menyatakan model dua tingkat is_admin (B-1513): %q", desk)
	}
}
