package gateway

// Spek pengunci B-1558: penegakan cakupan kunci API pada rantai
// permukaan /v1 yang PERSIS seperti produksi (buildGatewaySurface di
// cmd/ai-gateway): Authenticate → GerbangScope → Routes, dipasang di
// bawah prefiks /v1. Bukti Putaran #49 yang dikunci di sini: sebelum
// batch ini, kunci [models:read] — bahkan kunci ber-scope kosong —
// melayani seluruh dialek gateway sama seperti kunci [inference];
// sesudahnya, [models:read] hanya lolos di katalog model, scope
// kosong ditolak di mana-mana, dan [inference] tidak berubah sama
// sekali (tanpa regresi).

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/apikey"
	"github.com/NexGen-X/Route-X/internal/database/repo/keys"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
)

// repoKunciPalsu memetakan nilai kunci mentah ke baris kuncinya,
// meniru kontrak keys.Repo.Authenticate tanpa database.
type repoKunciPalsu struct {
	peta map[string]*keys.Key
}

func (f *repoKunciPalsu) Authenticate(_ context.Context, raw string, _ netip.Addr) (*keys.Key, error) {
	if k, ok := f.peta[raw]; ok {
		return k, nil
	}
	return nil, &keys.Rejection{Reason: keys.ReasonNotFound}
}

func (f *repoKunciPalsu) TouchUsage(_ context.Context, _ string, _ netip.Addr) error {
	return nil
}

const (
	mentahModelsRead = "uji-b1558-models-read"
	mentahKosong     = "uji-b1558-kosong"
	mentahInference  = "uji-b1558-inference"
)

func kunciB1558(id string, scopes ...string) *keys.Key {
	return &keys.Key{
		ID: id, Name: "kunci uji b1558", Prefix: "sk_live_", Last4: "1558",
		OwnerUserID: "u-b1558", Status: keys.StatusActive, Scopes: scopes,
	}
}

// rantaiB1558 merakit permukaan /v1 seperti produksi: autentikasi
// kunci asli (repo palsu), lalu gerbang cakupan, lalu Routes.
func rantaiB1558(t *testing.T) http.Handler {
	t.Helper()
	s := susun(t, providerSukses(), func(s *susunan, _ *HandlersDeps) {
		s.lister.models = []*upstream.Model{modelUji()}
	})
	repo := &repoKunciPalsu{peta: map[string]*keys.Key{
		mentahModelsRead: kunciB1558("k-models", keys.ScopeModelsRead),
		mentahKosong:     kunciB1558("k-kosong"),
		mentahInference:  kunciB1558("k-infer", keys.ScopeInference),
	}}
	authn := apikey.NewAuthenticator(repo, nil, loggerSenyap())

	dalam := chi.NewRouter()
	dalam.Use(authn.Authenticate())
	dalam.Use(GerbangScope())
	dalam.Mount("/", s.h.Routes())

	induk := chi.NewRouter()
	induk.Mount("/v1", dalam)
	return induk
}

func panggilB1558(t *testing.T, h http.Handler, metode, jalur, body, mentah string) *httptest.ResponseRecorder {
	t.Helper()
	var pembaca *strings.Reader
	if body != "" {
		pembaca = strings.NewReader(body)
	} else {
		pembaca = strings.NewReader("")
	}
	r := httptest.NewRequest(metode, jalur, pembaca)
	if mentah != "" {
		r.Header.Set("Authorization", "Bearer "+mentah)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

const bodyMessagesB1558 = `{"model":"gpt-4o-mini","max_tokens":16,"messages":[{"role":"user","content":"halo"}]}`

// ruteInferensiB1558 adalah seluruh permukaan inferensi berkunci:
// [metode, jalur, body].
var ruteInferensiB1558 = []struct {
	jalur string
	body  string
}{
	{"/v1/chat/completions", bodyChatMinimal},
	{"/v1/responses", bodyChatMinimal},
	{"/v1/messages", bodyMessagesB1558},
	{"/v1/embeddings", `{"model":"gpt-4o-mini","input":"a"}`},
	{"/v1/messages/count_tokens", bodyMessagesB1558},
}

func TestB1558ModelsReadDitolakDiInferensi(t *testing.T) {
	h := rantaiB1558(t)
	for _, rute := range ruteInferensiB1558 {
		t.Run(rute.jalur, func(t *testing.T) {
			w := panggilB1558(t, h, http.MethodPost, rute.jalur, rute.body, mentahModelsRead)
			if w.Code != http.StatusForbidden {
				t.Fatalf("status = %d, mau 403 (body: %s)", w.Code, w.Body.String())
			}
		})
	}
}

func TestB1558ModelsRead403SadarDialek(t *testing.T) {
	h := rantaiB1558(t)

	// Dialek OpenAI: envelope httpx dengan kode insufficient_permission.
	w := panggilB1558(t, h, http.MethodPost, "/v1/chat/completions", bodyChatMinimal, mentahModelsRead)
	var env httpx.ErrorResponse
	if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
		t.Fatalf("body chat bukan JSON: %v (%s)", err, w.Body.String())
	}
	if env.Error.Code == nil || *env.Error.Code != httpx.CodeInsufficientPermission {
		t.Errorf("chat: error.code = %v, mau %q", env.Error.Code, httpx.CodeInsufficientPermission)
	}
	if !strings.Contains(env.Error.Message, keys.ScopeInference) {
		t.Errorf("chat: error.message %q tidak menyebut cakupan %q", env.Error.Message, keys.ScopeInference)
	}

	// Dialek Anthropic: {"type":"error","error":{"type":"permission_error"}}.
	w = panggilB1558(t, h, http.MethodPost, "/v1/messages", bodyMessagesB1558, mentahModelsRead)
	var envA struct {
		Type  string `json:"type"`
		Error struct {
			Type    string `json:"type"`
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &envA); err != nil {
		t.Fatalf("body messages bukan JSON: %v (%s)", err, w.Body.String())
	}
	if envA.Type != "error" || envA.Error.Type != "permission_error" {
		t.Errorf("messages: type=%q error.type=%q, mau error/permission_error", envA.Type, envA.Error.Type)
	}
	if !strings.Contains(envA.Error.Message, keys.ScopeInference) {
		t.Errorf("messages: error.message %q tidak menyebut cakupan %q", envA.Error.Message, keys.ScopeInference)
	}
}

func TestB1558ModelsReadLolosDiKatalog(t *testing.T) {
	h := rantaiB1558(t)
	w := panggilB1558(t, h, http.MethodGet, "/v1/models", "", mentahModelsRead)
	if w.Code != http.StatusOK {
		t.Fatalf("GET /v1/models status = %d, mau 200 (body: %s)", w.Code, w.Body.String())
	}
	w = panggilB1558(t, h, http.MethodGet, "/v1/models/gpt-4o-mini", "", mentahModelsRead)
	if w.Code == http.StatusForbidden || w.Code == http.StatusUnauthorized {
		t.Fatalf("GET /v1/models/{model} status = %d, mau lolos gerbang (body: %s)", w.Code, w.Body.String())
	}
}

func TestB1558ScopeKosongDitolakDiSemuaRute(t *testing.T) {
	h := rantaiB1558(t)
	for _, rute := range ruteInferensiB1558 {
		t.Run(rute.jalur, func(t *testing.T) {
			w := panggilB1558(t, h, http.MethodPost, rute.jalur, rute.body, mentahKosong)
			if w.Code != http.StatusForbidden {
				t.Fatalf("status = %d, mau 403 (body: %s)", w.Code, w.Body.String())
			}
		})
	}
	w := panggilB1558(t, h, http.MethodGet, "/v1/models", "", mentahKosong)
	if w.Code != http.StatusForbidden {
		t.Fatalf("GET /v1/models status = %d, mau 403 (body: %s)", w.Code, w.Body.String())
	}
}

func TestB1558InferenceTanpaRegresi(t *testing.T) {
	h := rantaiB1558(t)

	w := panggilB1558(t, h, http.MethodPost, "/v1/chat/completions", bodyChatMinimal, mentahInference)
	if w.Code != http.StatusOK {
		t.Fatalf("chat status = %d, mau 200 (body: %s)", w.Code, w.Body.String())
	}
	w = panggilB1558(t, h, http.MethodGet, "/v1/models", "", mentahInference)
	if w.Code != http.StatusOK {
		t.Fatalf("GET /v1/models status = %d, mau 200 (body: %s)", w.Code, w.Body.String())
	}
	// Rute inferensi lain cukup dibuktikan lolos gerbang: bukan 401/403.
	for _, rute := range ruteInferensiB1558[1:] {
		t.Run(rute.jalur, func(t *testing.T) {
			w := panggilB1558(t, h, http.MethodPost, rute.jalur, rute.body, mentahInference)
			if w.Code == http.StatusForbidden || w.Code == http.StatusUnauthorized {
				t.Fatalf("status = %d, mau lolos gerbang (body: %s)", w.Code, w.Body.String())
			}
		})
	}
}

func TestB1558TanpaKunciTetap401(t *testing.T) {
	h := rantaiB1558(t)
	w := panggilB1558(t, h, http.MethodPost, "/v1/chat/completions", bodyChatMinimal, "")
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, mau 401 (body: %s)", w.Code, w.Body.String())
	}
	w = panggilB1558(t, h, http.MethodPost, "/v1/chat/completions", bodyChatMinimal, "kunci-sampah")
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("kunci sampah: status = %d, mau 401 (body: %s)", w.Code, w.Body.String())
	}
}
