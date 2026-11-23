package docs_test

// b1547_openapi_test.go — pengunci Batch B-1547 untuk kontrak
// OpenAPI: operasi yang kini menerbitkan 409 konflik-keadaan
// wajib mendeklarasikan respons 409, dan deskripsinya menyebut
// kode mesin kelas itu. Sebelum B-1547 operasi-operasi ini
// hanya mendeklarasikan 400 untuk kelas galat tersebut.

import (
	"strings"
	"testing"
)

// Deklarasi 409 wajib ada pada operasi yang situs
// konflik-keadaannya berubah dari 400 menjadi 409.
func TestB1547Konflik409Terdeklarasi(t *testing.T) {
	doc := muatDokumen35(t)
	wajibStatus(t, doc, map[string][]string{
		"/api/admin/access/users/{id}":                      {"put", "delete"},
		"/api/admin/automation/webhooks/{id}/test":          {"post"},
		"/api/admin/upstreams/egress-pools/{id}/test":       {"post"},
		"/api/admin/system/backup/restore":                  {"post"},
		"/api/admin/system/settings/{key}":                  {"put", "delete"},
		"/api/admin/upstreams/providers/{id}/oauth/refresh": {"post"},
	}, "409")
}

// Deskripsi 409 menyebut kode mesin kelas konflik-keadaan
// yang diterbitkan operasi itu.
func TestB1547Deskripsi409MenyebutKode(t *testing.T) {
	doc := muatDokumen35(t)
	for _, kasus := range [][4]string{
		{"/api/admin/automation/webhooks/{id}/test", "post", "409", "webhook_disabled"},
		{"/api/admin/system/settings/{key}", "put", "409", "reserved_setting"},
		{"/api/admin/system/settings/{key}", "delete", "409", "reserved_setting"},
		{"/api/admin/upstreams/providers/{id}/oauth/refresh", "post", "409", "session_disabled"},
		{"/api/admin/access/users/{id}", "put", "409", "self_demote_forbidden"},
		{"/api/admin/access/users/{id}", "delete", "409", "self_delete_forbidden"},
		{"/api/admin/upstreams/egress-pools/{id}/test", "post", "409", "empty_proxy_url"},
		{"/api/admin/system/backup/restore", "post", "409", "restore_not_supported"},
	} {
		desk := deskripsiResponsOperasi(t, doc, kasus[0], kasus[1], kasus[2])
		if !strings.Contains(desk, kasus[3]) {
			t.Errorf("deskripsi %s %s %s tidak menyebut %s: %q", kasus[2], kasus[1], kasus[0], kasus[3], desk)
		}
	}
}
