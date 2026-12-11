package providers

import (
	"bufio"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/security"
)

// TestNewHTTPClientKlasifikasiRelay mengunci B-1263: NewHTTPClient adalah
// titik konstruksi yang menerima URL pool mentah dari jalur non-factory
// (sinkronisasi model admin), dan URL relay TIDAK BOLEH lagi dipasang
// sebagai forward proxy — relay generik dibungkus RelayRoundTripper,
// Cloudflare AI Gateway ditolak jelas, dan proxy polos tidak berubah.
func TestNewHTTPClientKlasifikasiRelay(t *testing.T) {
	baru := func(proxy string) (*http.Client, error) {
		return NewHTTPClient(ClientConfig{
			BaseURL:  "https://daily-cloudcode-pa.googleapis.com",
			ProxyURL: security.Secret(proxy),
		}, false)
	}

	t.Run("worker bertoken menjadi RelayRoundTripper", func(t *testing.T) {
		c, err := baru("https://relay:tok3n-uji@routex-relay.akun.workers.dev")
		if err != nil {
			t.Fatalf("NewHTTPClient: %v", err)
		}
		rt, ok := c.Transport.(*security.RelayRoundTripper)
		if !ok {
			t.Fatalf("Transport = %T, ingin *security.RelayRoundTripper", c.Transport)
		}
		if rt.Host != "routex-relay.akun.workers.dev" || rt.Skema != "https" {
			t.Errorf("relay = %s://%s, ingin https://routex-relay.akun.workers.dev", rt.Skema, rt.Host)
		}
		if rt.Token != "tok3n-uji" {
			t.Errorf("Token relay tidak terbawa dari userinfo pool")
		}
		dasar, ok := rt.Dasar.(*http.Transport)
		if !ok {
			t.Fatalf("Dasar = %T, ingin *http.Transport", rt.Dasar)
		}
		if dasar.Proxy != nil {
			t.Error("transport dasar relay tidak boleh ber-Proxy (CONNECT ke relay adalah akar B-1263)")
		}
	})

	t.Run("worker tanpa token fail-closed", func(t *testing.T) {
		for _, mentah := range []string{
			"https://routex-relay.akun.workers.dev",
			"https://relay@routex-relay.akun.workers.dev",
			"https://relay:@routex-relay.akun.workers.dev",
		} {
			_, err := baru(mentah)
			if err == nil || !strings.Contains(err.Error(), "pool relay tidak menyimpan token") {
				t.Errorf("pool %q: err = %v, ingin galat fail-closed factory", mentah, err)
			}
		}
	})

	t.Run("deno ditoleransi tanpa token dan membawa token bila ada", func(t *testing.T) {
		c, err := baru("https://relay-ku.deno.dev")
		if err != nil {
			t.Fatalf("deno tanpa token: %v", err)
		}
		rt, ok := c.Transport.(*security.RelayRoundTripper)
		if !ok || rt.Token != "" {
			t.Fatalf("deno tanpa token: Transport = %T (token %q)", c.Transport, rt.Token)
		}
		c2, err := baru("https://relay:tok3n@relay-ku.deno.dev")
		if err != nil {
			t.Fatalf("deno bertoken: %v", err)
		}
		if rt2, ok := c2.Transport.(*security.RelayRoundTripper); !ok || rt2.Token != "tok3n" {
			t.Errorf("deno bertoken: Transport = %T, ingin RelayRoundTripper bertoken", c2.Transport)
		}
	})

	t.Run("cloudflare ai gateway ditolak jelas", func(t *testing.T) {
		_, err := baru("https://gateway.ai.cloudflare.com/v1/akun/gateway")
		if err == nil || !strings.Contains(err.Error(), "Cloudflare AI Gateway") {
			t.Errorf("err = %v, ingin penolakan jelas Cloudflare AI Gateway", err)
		}
	})

	t.Run("proxy polos tidak berubah", func(t *testing.T) {
		for _, mentah := range []string{
			"http://127.0.0.1:8080",
			"https://proxy.internal:8443",
			"socks5://proxy.internal:1080",
		} {
			c, err := baru(mentah)
			if err != nil {
				t.Fatalf("proxy %q: %v", mentah, err)
			}
			tr, ok := c.Transport.(*http.Transport)
			if !ok {
				t.Fatalf("proxy %q: Transport = %T, ingin *http.Transport", mentah, c.Transport)
			}
			if tr.Proxy == nil {
				t.Errorf("proxy %q: Proxy tidak terpasang", mentah)
				continue
			}
			u, err := tr.Proxy(&http.Request{URL: &url.URL{Scheme: "https", Host: "tujuan.internal"}})
			if err != nil || u == nil || u.String() != mentah {
				t.Errorf("proxy %q: fungsi Proxy mengembalikan %v (err %v)", mentah, u, err)
			}
		}
	})

	t.Run("tanpa proxy tidak berubah", func(t *testing.T) {
		c, err := NewHTTPClient(ClientConfig{BaseURL: "https://api.example.com"}, false)
		if err != nil {
			t.Fatalf("NewHTTPClient: %v", err)
		}
		tr, ok := c.Transport.(*http.Transport)
		if !ok || tr.Proxy != nil {
			t.Errorf("Transport = %T (Proxy terpasang: %v), ingin *http.Transport tanpa Proxy", c.Transport, tr.Proxy != nil)
		}
	})

	t.Run("substring deno.dev di path BUKAN relay", func(t *testing.T) {
		// audit3 V-EO-08: klasifikasi dari HOST hasil uraian, bukan
		// substring mentah — proxy polos ber-path .deno.dev tetap proxy.
		c, err := baru("http://proxy.internal:8080/.deno.dev")
		if err != nil {
			t.Fatalf("NewHTTPClient: %v", err)
		}
		if _, ok := c.Transport.(*http.Transport); !ok {
			t.Errorf("Transport = %T, ingin *http.Transport (bukan relay)", c.Transport)
		}
	})
}

// TestDiscoveryLewatKlienProviderRelay adalah diskriminator localhost
// B-1263: klien yang dibangun NewHTTPClient dengan pool Worker harus
// mengantarkan request berbentuk discovery fetchAvailableModels UTUH ke
// target lewat fixture relay generik — bukan mencoba CONNECT ke relay.
// Transport dasar RelayRoundTripper diganti transport pengalih-dial uji
// (substitusi lapisan DNS/TLS yang sama seperti diskriminator !200);
// konstruksi klien, klasifikasi, dan penulisan ulang relay adalah kode
// produksi.
func TestDiscoveryLewatKlienProviderRelay(t *testing.T) {
	// Target perekam berperan sebagai host Code Assist.
	var mu sync.Mutex
	var terima struct {
		method, path, query, otorisasi, ua, body string
		targetHostSampai                         string
	}
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		mu.Lock()
		terima.method = r.Method
		terima.path = r.URL.Path
		terima.query = r.URL.RawQuery
		terima.otorisasi = r.Header.Get("Authorization")
		terima.ua = r.Header.Get("User-Agent")
		terima.body = string(b)
		terima.targetHostSampai = r.Header.Get("x-target-host")
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"models":[{"name":"model/diskriminator"}]}`))
	}))
	defer target.Close()
	targetURL, _ := url.Parse(target.URL)

	// Fixture relay generik: semantik template relay Route-X — token
	// salah → 401, tanpa x-target-host → 400, header kendali dibuang
	// sebelum diteruskan ke host tujuan.
	relay := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("x-relay-token") != "tok3n-diskriminator" {
			http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
			return
		}
		hostTujuan := r.Header.Get("x-target-host")
		if hostTujuan == "" {
			http.Error(w, `{"error":"x-target-host wajib ada"}`, http.StatusBadRequest)
			return
		}
		if hostTujuan != "daily-cloudcode-pa.googleapis.com" {
			http.Error(w, "host tujuan tak dikenal fixture", http.StatusBadGateway)
			return
		}
		klon := r.Clone(r.Context())
		klon.URL.Scheme = targetURL.Scheme
		klon.URL.Host = targetURL.Host
		klon.Host = ""
		klon.Header.Del("x-target-host")
		klon.Header.Del("x-relay-token")
		resp, err := http.DefaultTransport.RoundTrip(klon)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadGateway)
			return
		}
		defer resp.Body.Close()
		w.Header().Set("Content-Type", resp.Header.Get("Content-Type"))
		w.WriteHeader(resp.StatusCode)
		_, _ = io.Copy(w, resp.Body)
	}))
	defer relay.Close()
	relayURL, _ := url.Parse(relay.URL)

	buatKlien := func(t *testing.T, poolURL string) *http.Client {
		t.Helper()
		c, err := NewHTTPClient(ClientConfig{
			BaseURL:  "https://daily-cloudcode-pa.googleapis.com",
			ProxyURL: security.Secret(poolURL),
		}, false)
		if err != nil {
			t.Fatalf("NewHTTPClient(%q): %v", poolURL, err)
		}
		rt, ok := c.Transport.(*security.RelayRoundTripper)
		if !ok {
			t.Fatalf("Transport = %T, ingin *security.RelayRoundTripper", c.Transport)
		}
		// Pool uji memakai skema https dengan fixture relay TLS lokal
		// (B-1399: klasifikasi relay hanya menerima skema https). Dial
		// apa pun dialihkan ke fixture relay; sertifikat fixture
		// self-signed diterima hanya di transport dasar uji ini.
		rt.Dasar = &http.Transport{
			TLSClientConfig: &tls.Config{InsecureSkipVerify: true}, //nolint:gosec // fixture uji lokal
			DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
				var d net.Dialer
				return d.DialContext(ctx, "tcp", relayURL.Host)
			},
		}
		return c
	}

	pool := "https://relay:tok3n-diskriminator@klon.workers.dev"
	klien := buatKlien(t, pool)
	req, err := http.NewRequest(http.MethodPost,
		"https://daily-cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels",
		strings.NewReader(`{"project":"projek-diskriminator"}`))
	if err != nil {
		t.Fatalf("NewRequest: %v", err)
	}
	req.Header.Set("Authorization", "Bearer ya29.token-uji")
	req.Header.Set("User-Agent", AntigravityHubUserAgent)
	req.Header.Set("Content-Type", "application/json")

	resp, err := klien.Do(req)
	if err != nil {
		t.Fatalf("discovery lewat relay: %v", err)
	}
	defer resp.Body.Close()
	isi, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d (body %s), ingin 200 dari target", resp.StatusCode, isi)
	}
	if !strings.Contains(string(isi), "model/diskriminator") {
		t.Errorf("body respons = %s, ingin katalog dari target perekam", isi)
	}

	mu.Lock()
	defer mu.Unlock()
	if terima.method != http.MethodPost || terima.path != "/v1internal:fetchAvailableModels" {
		t.Errorf("target menerima %s %s, ingin POST /v1internal:fetchAvailableModels", terima.method, terima.path)
	}
	if terima.body != `{"project":"projek-diskriminator"}` {
		t.Errorf("body di target = %q, ingin utuh", terima.body)
	}
	if terima.otorisasi != "Bearer ya29.token-uji" || terima.ua != AntigravityHubUserAgent {
		t.Errorf("header di target: Authorization=%q UA=%q, ingin utuh", terima.otorisasi, terima.ua)
	}
	if terima.targetHostSampai != "" {
		t.Errorf("x-target-host bocor ke target: %q (template relay membuangnya)", terima.targetHostSampai)
	}

	// Token salah pada pool: relay menolak 401 — jalur relay fail-closed
	// di kawat, bukan jatuh ke koneksi langsung.
	klienSalah := buatKlien(t, "https://relay:tok3n-salah@klon.workers.dev")
	req2, _ := http.NewRequest(http.MethodPost,
		"https://daily-cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels",
		strings.NewReader(`{}`))
	resp2, err := klienSalah.Do(req2)
	if err != nil {
		t.Fatalf("discovery token salah: %v", err)
	}
	defer resp2.Body.Close()
	if resp2.StatusCode != http.StatusUnauthorized {
		t.Errorf("token salah: status = %d, ingin 401 dari relay", resp2.StatusCode)
	}
}

// --- Pengunci mekanisme B-1263 -------------------------------------------
//
// bingkaiSettingsUji adalah connection preface server HTTP/2 (bingkai
// SETTINGS) — byte yang sama bentuknya dengan yang tercatat di journal
// produksi 15 Nov 2026.
var bingkaiSettingsUji = []byte{
	0x00, 0x00, 0x12, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00,
	0x00, 0x03, 0x00, 0x00, 0x01, 0x00,
	0x00, 0x04, 0x00, 0x01, 0x00, 0x00,
	0x00, 0x05, 0x00, 0xff, 0xff, 0xff,
}

// bingkaiWindowUpdateUji adalah bingkai WINDOW_UPDATE (kenaikan 10) yang
// mengikuti SETTINGS pada preface edge sungguhan (journal produksi juga
// memuat bingkai lanjutan sesudah SETTINGS). Byte terakhirnya (0x0a)
// menutup "baris" yang dibaca parser respons HTTP/1.1 klien, sehingga
// kegagalan malformed terjadi deterministik, bukan menunggu batas waktu.
var bingkaiWindowUpdateUji = []byte{
	0x00, 0x00, 0x04, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00,
	0x00, 0x00, 0x00, 0x0a,
}

func sertifikatUji(t *testing.T) tls.Certificate {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatalf("GenerateKey: %v", err)
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(1),
		Subject:      pkix.Name{CommonName: "edge-uji-b1263"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature | x509.KeyUsageKeyEncipherment,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		IPAddresses:  []net.IP{net.ParseIP("127.0.0.1")},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatalf("CreateCertificate: %v", err)
	}
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key}
}

// TestMekanismePrefaceHTTP2PadaProxyHTTPS menjaga mekanisme akar
// B-1263: transport bergaya lama (URL "proxy" HTTPS + ForceAttemptHTTP2,
// seperti NewHTTPClient sebelum perbaikan) pada Go <=1.27.4 membaca
// preface SETTINGS server h2 sebagai respons CONNECT HTTP/1.1 dan gagal
// "malformed HTTP response" — persis journal produksi. Go 1.27.5
// (perbaikan CVE-2026-97053, proxy HTTPS) mengubah perilaku itu:
// ForceAttemptHTTP2 tidak lagi menawarkan ALPN h2 ke proxy, sehingga
// CONNECT dijawab HTTP/1.1 400 ("Bad Request", pola B-1249) sama seperti
// tanpa ForceAttemptHTTP2. Kedua varian tetap gagal — URL relay tidak
// pernah boleh mencapai http.ProxyURL pada transport ini, dan
// klasifikasi relay di NewHTTPClient tidak boleh dilepas. Bila
// "malformed HTTP response" muncul lagi, perilaku hulu berubah dan
// asumsi ini wajib ditinjau ulang.
func TestMekanismePrefaceHTTP2PadaProxyHTTPS(t *testing.T) {
	cfg := &tls.Config{
		Certificates: []tls.Certificate{sertifikatUji(t)},
		NextProtos:   []string{"h2", "http/1.1"},
	}
	ln, err := tls.Listen("tcp", "127.0.0.1:0", cfg)
	if err != nil {
		t.Fatalf("Listen: %v", err)
	}
	defer ln.Close()
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func(conn *tls.Conn) {
				defer conn.Close()
				_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
				if err := conn.Handshake(); err != nil {
					return
				}
				if conn.ConnectionState().NegotiatedProtocol == "h2" {
					// Preface server lebih dulu (RFC 7540 §3.3).
					_, _ = conn.Write(bingkaiSettingsUji)
					_, _ = conn.Write(bingkaiWindowUpdateUji)
					_, _ = io.Copy(io.Discard, conn)
					return
				}
				br := bufio.NewReader(conn)
				line, _ := br.ReadString('\n')
				if strings.HasPrefix(line, "CONNECT ") {
					_, _ = io.WriteString(conn, "HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n")
				}
				_, _ = io.Copy(io.Discard, conn)
			}(c.(*tls.Conn))
		}
	}()

	proxyURL := &url.URL{Scheme: "https", Host: ln.Addr().String()}
	target := "https://daily-cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels"
	transportGaya := func(forceH2 bool) *http.Transport {
		d := &net.Dialer{Timeout: 10 * time.Second}
		return &http.Transport{
			DialContext:       d.DialContext,
			ForceAttemptHTTP2: forceH2,
			TLSClientConfig: &tls.Config{
				MinVersion:         tls.VersionTLS12,
				InsecureSkipVerify: true, // fixture localhost self-signed
			},
			Proxy: http.ProxyURL(proxyURL),
		}
	}

	klienH2 := &http.Client{Transport: transportGaya(true), Timeout: 5 * time.Second}
	_, err = klienH2.Post(target, "application/json", strings.NewReader(`{}`))
	if err == nil || !strings.Contains(err.Error(), "Bad Request") {
		t.Errorf("ForceAttemptHTTP2=true: err = %v, ingin 'Bad Request' (Go 1.27.5: ALPN h2 tidak ditawarkan ke proxy HTTPS, CONNECT dijawab HTTP/1.1 400)", err)
	}

	klienPolos := &http.Client{Transport: transportGaya(false), Timeout: 5 * time.Second}
	_, err = klienPolos.Post(target, "application/json", strings.NewReader(`{}`))
	if err == nil || !strings.Contains(err.Error(), "Bad Request") {
		t.Errorf("ForceAttemptHTTP2=false: err = %v, ingin 'Bad Request' (CONNECT dijawab HTTP/1.1 400)", err)
	}
}
