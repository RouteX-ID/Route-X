package admin

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// FASE 29 B-632 — PUT null eksplisit mengosongkan field nullable Opt.
//
// Pra-fix: request memakai *int/*string polos sehingga JSON null dan
// kunci-absen melebur menjadi nil yang sama; PUT {"rate_limit_rpm": null}
// atas provider bernilai 100 dijawab 400 no_changes dan GET tetap 100.
// Kini null eksplisit → Clear (sejajar egress_pool_id "" → Clear dan
// pola fieldTeks/B-398), kunci absen → biarkan, dan PUT null atas field
// yang memang sudah null → tetap 400 no_changes.

func TestFase29B632ProviderNullMengosongkanRateLimit(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	res, body := client.do(http.MethodPost, "/api/admin/upstreams/providers", map[string]any{
		"name":           "prov-b632",
		"kind":           "openai",
		"base_url":       "https://api.openai.com/v1",
		"rate_limit_rpm": 100,
		"rate_limit_tpm": 200,
		"max_concurrent": 5,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat provider status = %d, mau 201 (body: %s)", res.StatusCode, body)
	}
	var dibuat struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(body, &dibuat)

	baca := func() (rpm, tpm, conc *int) {
		t.Helper()
		resGet, bodyGet := client.do(http.MethodGet, "/api/admin/upstreams/providers/"+dibuat.ID, nil, false)
		if resGet.StatusCode != http.StatusOK {
			t.Fatalf("GET provider status = %d", resGet.StatusCode)
		}
		var got struct {
			RateLimitRPM  *int `json:"rate_limit_rpm"`
			RateLimitTPM  *int `json:"rate_limit_tpm"`
			MaxConcurrent *int `json:"max_concurrent"`
		}
		_ = json.Unmarshal(bodyGet, &got)
		return got.RateLimitRPM, got.RateLimitTPM, got.MaxConcurrent
	}
	if rpm, _, _ := baca(); rpm == nil || *rpm != 100 {
		t.Fatalf("rate_limit_rpm awal = %v, mau 100", rpm)
	}

	// (a) null eksplisit → 200 + GET null.
	res, body = client.do(http.MethodPut, "/api/admin/upstreams/providers/"+dibuat.ID, map[string]any{
		"rate_limit_rpm": nil,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT rate_limit_rpm null status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if rpm, _, _ := baca(); rpm != nil {
		t.Errorf("rate_limit_rpm sesudah PUT null = %d, mau null", *rpm)
	}

	// (b) kunci absen → nilai lain utuh (tpm/conc tidak tersentuh).
	if _, tpm, conc := baca(); tpm == nil || *tpm != 200 || conc == nil || *conc != 5 {
		t.Errorf("field tak-disebut berubah: tpm=%v conc=%v, mau 200/5", tpm, conc)
	}

	// (c) benar-benar tanpa perubahan (null atas field yang sudah null)
	// → tetap 400 no_changes.
	res, body = client.do(http.MethodPut, "/api/admin/upstreams/providers/"+dibuat.ID, map[string]any{
		"rate_limit_rpm": nil,
	}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("PUT null atas null status = %d, mau 400 (body: %s)", res.StatusCode, body)
	}
	if !strings.Contains(string(body), "no_changes") {
		t.Errorf("PUT null atas null body = %s, mau memuat no_changes", body)
	}

	// (d) dua null sekaligus → 200 + keduanya null.
	res, body = client.do(http.MethodPut, "/api/admin/upstreams/providers/"+dibuat.ID, map[string]any{
		"rate_limit_tpm": nil,
		"max_concurrent": nil,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT tpm+conc null status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if _, tpm, conc := baca(); tpm != nil || conc != nil {
		t.Errorf("sesudah PUT null ganda: tpm=%v conc=%v, mau null/null", tpm, conc)
	}
}

func TestFase29B632ProviderEgressPoolNullMengosongkan(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	ep := buatPoolUjiB270(t, env)

	res, body := client.do(http.MethodPost, "/api/admin/upstreams/providers", map[string]any{
		"name":           "prov-b632-egress",
		"kind":           "openai",
		"base_url":       "https://api.openai.com/v1",
		"egress_pool_id": ep.ID,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat provider status = %d, mau 201 (body: %s)", res.StatusCode, body)
	}
	var dibuat struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(body, &dibuat)

	baca := func() *string {
		t.Helper()
		resGet, bodyGet := client.do(http.MethodGet, "/api/admin/upstreams/providers/"+dibuat.ID, nil, false)
		if resGet.StatusCode != http.StatusOK {
			t.Fatalf("GET provider status = %d", resGet.StatusCode)
		}
		var got struct {
			EgressPoolID *string `json:"egress_pool_id"`
		}
		_ = json.Unmarshal(bodyGet, &got)
		return got.EgressPoolID
	}
	if got := baca(); got == nil || *got != ep.ID {
		t.Fatalf("egress_pool_id awal = %v, mau %s", got, ep.ID)
	}

	// null eksplisit → 200 + GET null (sebelumnya: null melebur
	// dengan absen → 400 no_changes).
	res, body = client.do(http.MethodPut, "/api/admin/upstreams/providers/"+dibuat.ID, map[string]any{
		"egress_pool_id": nil,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT egress_pool_id null status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if got := baca(); got != nil {
		t.Errorf("egress_pool_id sesudah PUT null = %q, mau null", *got)
	}
}

func TestFase29B632ModelNullMengosongkanFieldOpt(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	res, body := client.do(http.MethodPost, "/api/admin/upstreams/models", map[string]any{
		"model_id":          "model-b632",
		"display_name":      "Model B632",
		"family":            "w3fam",
		"context_window":    8000,
		"max_output_tokens": 4000,
		"routing_strategy":  "lowest_cost",
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat model status = %d, mau 201 (body: %s)", res.StatusCode, body)
	}
	var dibuat struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(body, &dibuat)

	baca := func() (family *string, ctxWin, maxOut *int, strat *string) {
		t.Helper()
		resGet, bodyGet := client.do(http.MethodGet, "/api/admin/upstreams/models/"+dibuat.ID, nil, false)
		if resGet.StatusCode != http.StatusOK {
			t.Fatalf("GET model status = %d", resGet.StatusCode)
		}
		var got struct {
			Model struct {
				Family          *string `json:"family"`
				ContextWindow   *int    `json:"context_window"`
				MaxOutputTokens *int    `json:"max_output_tokens"`
				RoutingStrategy *string `json:"routing_strategy"`
			} `json:"model"`
		}
		_ = json.Unmarshal(bodyGet, &got)
		return got.Model.Family, got.Model.ContextWindow, got.Model.MaxOutputTokens, got.Model.RoutingStrategy
	}
	if fam, cw, _, _ := baca(); fam == nil || *fam != "w3fam" || cw == nil || *cw != 8000 {
		t.Fatalf("model awal: family=%v context_window=%v, mau w3fam/8000", fam, cw)
	}

	// (a) null eksplisit atas family + context_window → 200 + GET null.
	res, body = client.do(http.MethodPut, "/api/admin/upstreams/models/"+dibuat.ID, map[string]any{
		"family":         nil,
		"context_window": nil,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT family+context_window null status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	fam, cw, maxOut, strat := baca()
	if fam != nil || cw != nil {
		t.Errorf("sesudah PUT null: family=%v context_window=%v, mau null/null", fam, cw)
	}
	// (b) kunci absen → nilai lain utuh.
	if maxOut == nil || *maxOut != 4000 || strat == nil || *strat != "lowest_cost" {
		t.Errorf("field tak-disebut berubah: max_output_tokens=%v routing_strategy=%v, mau 4000/lowest_cost", maxOut, strat)
	}

	// (c) null atas field yang sudah null → tetap 400 no_changes.
	res, body = client.do(http.MethodPut, "/api/admin/upstreams/models/"+dibuat.ID, map[string]any{
		"family": nil,
	}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("PUT null atas null status = %d, mau 400 (body: %s)", res.StatusCode, body)
	}
	if !strings.Contains(string(body), "no_changes") {
		t.Errorf("PUT null atas null body = %s, mau memuat no_changes", body)
	}

	// (d) null atas dua field Opt tersisa → 200 + keduanya null.
	res, body = client.do(http.MethodPut, "/api/admin/upstreams/models/"+dibuat.ID, map[string]any{
		"max_output_tokens": nil,
		"routing_strategy":  nil,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT max_output_tokens+routing_strategy null status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	_, _, maxOut, strat = baca()
	if maxOut != nil || strat != nil {
		t.Errorf("sesudah PUT null ganda: max_output_tokens=%v routing_strategy=%v, mau null/null", maxOut, strat)
	}
}
