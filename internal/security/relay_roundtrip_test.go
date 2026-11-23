package security

import (
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

// transportPenangkap adalah RoundTripper dasar palsu yang mencatat request
// terakhir yang diterimanya — membuktikan penulisan ulang relay tanpa
// jaringan sama sekali.
type transportPenangkap struct {
	terakhir *http.Request
}

func (tp *transportPenangkap) RoundTrip(req *http.Request) (*http.Response, error) {
	tp.terakhir = req
	return &http.Response{
		StatusCode: http.StatusOK,
		Header:     make(http.Header),
		Body:       io.NopCloser(strings.NewReader("{}")),
		Request:    req,
	}, nil
}

func urai(t *testing.T, raw string) *url.URL {
	t.Helper()
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatalf("url.Parse(%q): %v", raw, err)
	}
	return u
}

// TestNewRelayRoundTripperMatriks mengunci aturan konstruksi per keluarga:
// Worker wajib token (fail-closed, tiga bentuk tanpa token), Deno toleran
// seperti perilaku historis, dan jenis non-relay generik ditolak.
func TestNewRelayRoundTripperMatriks(t *testing.T) {
	dasar := &transportPenangkap{}

	// Worker + token: lolos, token tercatat dari password userinfo.
	rt, err := NewRelayRoundTripper(RelayWorker, urai(t, "https://relay:tok3n-uji@akun.workers.dev"), dasar)
	if err != nil {
		t.Fatalf("Worker+token: err = %v, ingin nil", err)
	}
	rrt, ok := rt.(*RelayRoundTripper)
	if !ok {
		t.Fatalf("Worker+token: tipe = %T, ingin *RelayRoundTripper", rt)
	}
	if rrt.Token != "tok3n-uji" || rrt.Host != "akun.workers.dev" || rrt.Skema != "https" {
		t.Errorf("Worker+token: isi = %+v, ingin token/host/skema dari URL pool", rrt)
	}

	// Worker tanpa token — tiga bentuk, semuanya ditolak menyebut token.
	for _, raw := range []string{
		"https://akun.workers.dev",
		"https://relay@akun.workers.dev",
		"https://relay:@akun.workers.dev",
	} {
		if _, err := NewRelayRoundTripper(RelayWorker, urai(t, raw), dasar); err == nil ||
			!strings.Contains(err.Error(), "token") {
			t.Errorf("Worker tanpa token (%s): err = %v, ingin penolakan token kosong", raw, err)
		}
	}

	// Deno tanpa token: ditoleransi (perilaku historis pool manual).
	if _, err := NewRelayRoundTripper(RelayDeno, urai(t, "https://proyek.deno.dev"), dasar); err != nil {
		t.Errorf("Deno tanpa token: err = %v, ingin nil (toleransi historis)", err)
	}
	// Deno + token: lolos dan token diteruskan.
	rt, err = NewRelayRoundTripper(RelayDeno, urai(t, "https://relay:tok3n-uji@proyek.deno.dev"), dasar)
	if err != nil {
		t.Fatalf("Deno+token: err = %v, ingin nil", err)
	}
	if rt.(*RelayRoundTripper).Token != "tok3n-uji" {
		t.Errorf("Deno+token: token tidak diteruskan dari userinfo")
	}

	// Jenis non-relay generik ditolak: Cloudflare adalah AI Gateway
	// berpeta tetap, RelayTidakAda bukan relay.
	for _, jenis := range []string{RelayCloudflare, RelayTidakAda, "asing"} {
		if _, err := NewRelayRoundTripper(jenis, urai(t, "https://akun.workers.dev"), dasar); err == nil {
			t.Errorf("jenis %q: err = nil, ingin penolakan", jenis)
		}
	}

	// URL kosong ditolak.
	if _, err := NewRelayRoundTripper(RelayWorker, nil, dasar); err == nil {
		t.Errorf("URL nil: err = nil, ingin penolakan")
	}
}

// TestRelayRoundTripperMenulisUlangRequest membuktikan semantik inti relay:
// alamat ditulis ulang ke relay, x-target-host = hostname tujuan asli,
// path/query/body utuh, dan request asli TIDAK berubah (Clone berbagi
// penunjuk URL — penulisan ulang tidak boleh bocor ke pemanggil).
//
// Tujuan uji berbentuk https seperti produksi (endpoint OAuth Google
// memang https); penulisan ulang ke alamat relay-lah yang membuat
// fixture lokal tanpa TLS tetap bisa dipakai. Bentuk http pernah
// dipakai di sini sebagai jalan pintas simulasi dan dicabut bersama
// B-1287: tujuan non-https kini ditolak RoundTripper sebelum diteruskan.
func TestRelayRoundTripperMenulisUlangRequest(t *testing.T) {
	dasar := &transportPenangkap{}
	rt, err := NewRelayRoundTripper(RelayWorker, urai(t, "https://relay:tok3n-uji@akun.workers.dev"), dasar)
	if err != nil {
		t.Fatalf("konstruksi: %v", err)
	}

	req, err := http.NewRequest(http.MethodPost,
		"https://oauth2.googleapis.com/token?prompt=consent",
		strings.NewReader("grant_type=refresh_token"))
	if err != nil {
		t.Fatalf("NewRequest: %v", err)
	}
	resp, err := rt.RoundTrip(req)
	if err != nil {
		t.Fatalf("RoundTrip: %v", err)
	}
	resp.Body.Close()

	tertangkap := dasar.terakhir
	if tertangkap == nil {
		t.Fatal("transport dasar tidak menerima request")
	}
	if tertangkap.URL.Scheme != "https" || tertangkap.URL.Host != "akun.workers.dev" {
		t.Errorf("alamat tertulis ulang = %s://%s, ingin https://akun.workers.dev",
			tertangkap.URL.Scheme, tertangkap.URL.Host)
	}
	if tertangkap.URL.Path != "/token" || tertangkap.URL.RawQuery != "prompt=consent" {
		t.Errorf("path/query = %s?%s, ingin /token?prompt=consent",
			tertangkap.URL.Path, tertangkap.URL.RawQuery)
	}
	if got := tertangkap.Header.Get("x-target-host"); got != "oauth2.googleapis.com" {
		t.Errorf("x-target-host = %q, ingin oauth2.googleapis.com", got)
	}
	if got := tertangkap.Header.Get("x-relay-token"); got != "tok3n-uji" {
		t.Errorf("x-relay-token = %q, ingin token pool", got)
	}
	// Request asli tidak boleh ikut tertulis ulang.
	if req.URL.Host != "oauth2.googleapis.com" || req.Header.Get("x-target-host") != "" {
		t.Errorf("request asli berubah: URL=%s x-target-host=%q", req.URL, req.Header.Get("x-target-host"))
	}
}

// TestRelayRoundTripperDiskriminatorLokal adalah pembeda ujung-ke-ujung di
// localhost, meniru pola diskriminator !199: sebuah fixture relay yang
// meniru semantik template Worker (token salah → 401, tanpa x-target-host
// → 400, header kendali dibuang sebelum diteruskan) dan server target
// perekam. POST berbentuk refresh ke oauth2.googleapis.com hanya bisa tiba
// di target lewat semantik relay — sebagai forward proxy, host
// akun.workers.dev bukan proxy dan request tidak akan pernah sampai.
func TestRelayRoundTripperDiskriminatorLokal(t *testing.T) {
	type rekaman struct {
		path      string
		body      string
		adaToken  bool
		adaTarget bool
	}
	var rekamanTarget []rekaman
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		rekamanTarget = append(rekamanTarget, rekaman{
			path:      r.URL.Path,
			body:      string(body),
			adaToken:  r.Header.Get("x-relay-token") != "",
			adaTarget: r.Header.Get("x-target-host") != "",
		})
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"access_token":"akses-uji","expires_in":3600}`)
	}))
	defer target.Close()
	targetURL, _ := url.Parse(target.URL)

	// Fixture relay: hanya meneruskan bila kendalinya sah, ke target uji
	// untuk host tujuan yang dinyatakan x-target-host.
	relay := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("x-relay-token") != "tok3n-uji" {
			http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
			return
		}
		if r.Header.Get("x-target-host") == "" {
			http.Error(w, `{"error":"x-target-host wajib ada"}`, http.StatusBadRequest)
			return
		}
		body, _ := io.ReadAll(r.Body)
		fwd, err := http.NewRequest(r.Method, targetURL.String()+r.URL.RequestURI(),
			strings.NewReader(string(body)))
		if err != nil {
			http.Error(w, "relay rusak", http.StatusInternalServerError)
			return
		}
		for k, vs := range r.Header {
			lk := strings.ToLower(k)
			if lk == "x-relay-token" || lk == "x-target-host" || lk == "host" {
				continue // header kendali dibuang, seperti template
			}
			for _, v := range vs {
				fwd.Header.Add(k, v)
			}
		}
		resp, err := http.DefaultClient.Do(fwd)
		if err != nil {
			http.Error(w, "relay gagal", http.StatusBadGateway)
			return
		}
		defer resp.Body.Close()
		w.WriteHeader(resp.StatusCode)
		io.Copy(w, resp.Body)
	}))
	defer relay.Close()
	relayURL, _ := url.Parse(relay.URL)

	// Transport dasar yang mengarahkan dial host *.workers.dev ke fixture
	// lokal — satu-satunya penyesuaian lingkungan uji; sisanya persis
	// konstruksi produksi.
	dialer := &net.Dialer{}
	dasar := &http.Transport{
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			if strings.HasSuffix(addr, ".workers.dev:80") {
				addr = relayURL.Host
			}
			return dialer.DialContext(ctx, network, addr)
		},
	}
	rt, err := NewRelayRoundTripper(RelayWorker,
		urai(t, "http://relay:tok3n-uji@akun.workers.dev"), dasar)
	if err != nil {
		t.Fatalf("konstruksi: %v", err)
	}
	client := &http.Client{Transport: rt}

	// POST berbentuk refresh token OAuth.
	resp, err := client.Post("https://oauth2.googleapis.com/token",
		"application/x-www-form-urlencoded",
		strings.NewReader("grant_type=refresh_token&refresh_token=refresh-uji&client_id=klien-uji"))
	if err != nil {
		t.Fatalf("POST lewat relay: %v", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK || !strings.Contains(string(body), "akses-uji") {
		t.Fatalf("respons = %d %s, ingin 200 berisi access_token target", resp.StatusCode, body)
	}

	if len(rekamanTarget) != 1 {
		t.Fatalf("target menerima %d request, ingin tepat 1", len(rekamanTarget))
	}
	r0 := rekamanTarget[0]
	if r0.path != "/token" {
		t.Errorf("path di target = %q, ingin /token", r0.path)
	}
	if !strings.Contains(r0.body, "grant_type=refresh_token") ||
		!strings.Contains(r0.body, "refresh_token=refresh-uji") {
		t.Errorf("body di target = %q, ingin form refresh utuh", r0.body)
	}
	if r0.adaToken || r0.adaTarget {
		t.Errorf("header kendali bocor ke target (token=%v target=%v), ingin keduanya dibuang relay",
			r0.adaToken, r0.adaTarget)
	}

	// Negatif: token salah ditolak relay (401) dan target tidak bertambah.
	rtSalah, err := NewRelayRoundTripper(RelayWorker,
		urai(t, "http://relay:tok3n-salah@akun.workers.dev"), dasar)
	if err != nil {
		t.Fatalf("konstruksi token salah: %v", err)
	}
	resp2, err := (&http.Client{Transport: rtSalah}).Post("https://oauth2.googleapis.com/token",
		"application/x-www-form-urlencoded", strings.NewReader("grant_type=refresh_token"))
	if err != nil {
		t.Fatalf("POST token salah: %v", err)
	}
	resp2.Body.Close()
	if resp2.StatusCode != http.StatusUnauthorized {
		t.Errorf("token salah: status = %d, ingin 401 dari relay", resp2.StatusCode)
	}
	if len(rekamanTarget) != 1 {
		t.Errorf("target menerima %d request sesudah token salah, ingin tetap 1", len(rekamanTarget))
	}
}
