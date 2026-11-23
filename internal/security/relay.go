package security

import (
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
)

// Klasifikasi URL egress menjadi jenis relay reverse-proxy.
//
// Egress pool ada dua keluarga yang perilakunya berlawanan: forward proxy
// (HTTP CONNECT / SOCKS — gateway tetap menghubungi base URL provider lewat
// proxy) dan relay reverse proxy (Cloudflare AI Gateway, Deno Deploy, dan
// Cloudflare Workers — base URL provider DITIMPA ke URL relay). Menentukan
// keluarga dari string mentah URL adalah bug yang terbukti live (audit3
// V-EO-08): proxy biasa yang URL-nya mengandung ".deno.dev" di path atau
// userinfo salah dikenali sebagai relay dan lalu lintasnya dibelokkan total.
// Karena itu klasifikasi di sini selalu bekerja pada HOST hasil uraian URL,
// tidak pernah pada substring mentah.
const (
	// RelayTidakAda berarti URL bukan relay yang dikenal (forward proxy biasa
	// atau bukan URL proxy sama sekali).
	RelayTidakAda = ""
	// RelayCloudflare berarti host adalah gateway.ai.cloudflare.com.
	RelayCloudflare = "cloudflare"
	// RelayDeno berarti host adalah subdomain *.deno.dev.
	RelayDeno = "deno"
	// RelayWorker berarti host adalah workers.dev atau subdomain
	// *.workers.dev (Cloudflare Workers yang menjalankan template relay
	// generik Route-X). Berbeda dari RelayCloudflare: itu AI Gateway milik
	// Cloudflare dengan pemetaan vendor tetap, sedangkan Worker adalah
	// relay generik yang meneruskan ke host tujuan mana pun.
	RelayWorker = "worker"
)

// KlasifikasiRelay mengembalikan jenis relay dari URL proxy mentah beserta
// hasil uraiannya. URL yang tidak terurai atau host-nya tidak dikenal
// menghasilkan RelayTidakAda.
func KlasifikasiRelay(raw string) (string, *url.URL) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u == nil {
		return RelayTidakAda, nil
	}
	// Klasifikasi relay hanya berlaku untuk skema https (B-1399): host
	// relay adalah host publik, dan menerima skema http berarti hop
	// pertama — yang membawa token relay dan kredensial provider —
	// berjalan plaintext. Pool http pada host relay diperlakukan
	// sebagai bukan relay, sama seperti proxy biasa.
	if !strings.EqualFold(u.Scheme, "https") {
		return RelayTidakAda, u
	}
	// Titik Unicode U+3002/U+FF0E/U+FF61 dinormalisasi menjadi titik
	// ASCII sebelum pencocokan sufiks (B-1398), menyamai perlakuan
	// B-1328 di ssrf.go: pemroses URL/IDNA menganggap ketiganya titik,
	// jadi ejaan itu adalah host yang sama dan tidak boleh menyamar
	// sebagai forward proxy biasa.
	host := strings.NewReplacer("。", ".", "．", ".", "｡", ".").
		Replace(strings.ToLower(strings.TrimSuffix(u.Hostname(), ".")))
	switch {
	case host == "gateway.ai.cloudflare.com":
		return RelayCloudflare, u
	case host == "deno.dev" || strings.HasSuffix(host, ".deno.dev"):
		return RelayDeno, u
	case host == "workers.dev" || strings.HasSuffix(host, ".workers.dev"):
		return RelayWorker, u
	default:
		return RelayTidakAda, u
	}
}

// RelayRoundTripper meneruskan request lewat relay reverse proxy generik
// (Deno & Worker) pada tingkat http.RoundTripper. Ini padanan tingkat-klien
// dari penimpaan base URL yang dilakukan factory untuk adapter provider:
// request TIDAK berjalan lewat proxy CONNECT — ia dikirim langsung ke host
// relay dengan URL tujuan yang ditulis ulang ke skema/host relay, host
// tujuan asli dinyatakan lewat header x-target-host, dan token relay (bila
// pool menyimpannya) lewat x-relay-token. Sisi relay kemudian meneruskan
// ke tujuan dengan path/query apa adanya (semantik template relay di
// internal/provision).
//
// Konsumennya adalah klien berbasis http.Client yang endpoint-nya tidak
// lewat factory — jalur OAuth/kuota Google (B-1249): memasang URL relay
// sebagai http.ProxyURL membuat Go mencoba CONNECT ke host relay dan
// seluruh refresh token gagal begitu pool relay dipasang ke sesi OAuth.
type RelayRoundTripper struct {
	// Dasar adalah transport yang benar-benar menghubungi host relay
	// (langsung, tanpa proxy).
	Dasar http.RoundTripper
	// Skema dan Host adalah alamat relay dari URL pool.
	Skema string
	Host  string
	// Token adalah token relay dari password userinfo URL pool. Kosong
	// hanya sah untuk keluarga yang mentoleransinya (Deno).
	Token string
}

// PeriksaTujuanRelay menolak tujuan yang tidak bisa dihormati protokol
// relay generik (B-1287). Kedua templat relay (Deno & Worker) selalu
// meneruskan ke https port 443 pada hostname tujuan: nilai x-target-host
// hanya membawa hostname, lalu templat memasang `url.protocol = "https:"`
// dan `url.port = "443"` secara paksa. Membawa port lewat header pun
// tidak menolong — baris port templat menimpanya, dan relay yang sudah
// terpasang di luar sana menjalankan templat lama. Jadi untuk tujuan
// berport non-standar atau berskema non-https, satu-satunya perilaku
// jujur adalah MENOLAK dengan pesan jelas (fail-closed, selaras
// penolakan Worker tanpa token): meneruskannya senyap berarti request
// — beserta kredensial yang dibawanya — mendarat di layanan lain pada
// host yang sama, atau gagal dengan galat yang menyesatkan diagnosis.
func PeriksaTujuanRelay(u *url.URL) error {
	if u == nil || u.Hostname() == "" {
		return errors.New("tujuan relay kosong atau tidak sah")
	}
	if u.Scheme != "https" {
		return fmt.Errorf("tujuan %q berskema %q tidak bisa lewat pool relay generik: "+
			"templat relay selalu meneruskan lewat https port 443 — lepas pool relay dari "+
			"provider ini atau ubah base URL-nya menjadi https", u.Host, u.Scheme)
	}
	if port := u.Port(); port != "" && port != "443" {
		return fmt.Errorf("tujuan %q berport %s tidak bisa lewat pool relay generik: "+
			"templat relay selalu meneruskan ke port 443 — lepas pool relay dari provider "+
			"ini atau layani provider pada port 443", u.Host, port)
	}
	return nil
}

// RoundTrip mengkloning request (request asli tidak diubah), memasang
// header kendali relay, menulis ulang alamatnya ke relay, dan meneruskan
// ke transport dasar.
func (rt *RelayRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	// B-1287: tujuan yang tidak bisa dihormati templat relay ditolak di
	// sini, sebelum kredensial apa pun meninggalkan proses menuju relay.
	if err := PeriksaTujuanRelay(req.URL); err != nil {
		return nil, err
	}
	klon := req.Clone(req.Context())
	// Clone berbagi penunjuk URL dengan request asli — salin sebelum
	// menulis ulang agar URL pemanggil tidak ikut berubah.
	u := *req.URL
	klon.URL = &u
	klon.Header.Set("x-target-host", req.URL.Hostname())
	if rt.Token != "" {
		klon.Header.Set("x-relay-token", rt.Token)
	}
	klon.URL.Scheme = rt.Skema
	klon.URL.Host = rt.Host
	klon.Host = ""
	return rt.Dasar.RoundTrip(klon)
}

// NewRelayRoundTripper menyusun RelayRoundTripper dari jenis relay hasil
// KlasifikasiRelay beserta URL pool-nya. Aturan token menyamai factory
// persis: Worker MENOLAK pool tanpa token (fail-closed — pesan galat yang
// sama), Deno meneruskan token bila ada dan mentoleransi ketiadaannya
// (perilaku historis). Jenis selain dua keluarga relay generik ditolak:
// RelayCloudflare adalah AI Gateway berpeta vendor tetap, bukan relay
// generik, dan RelayTidakAda bukan relay sama sekali.
func NewRelayRoundTripper(jenis string, urlRelay *url.URL, dasar http.RoundTripper) (http.RoundTripper, error) {
	if urlRelay == nil {
		return nil, errors.New("URL relay kosong")
	}
	token := ""
	if urlRelay.User != nil {
		if t, ok := urlRelay.User.Password(); ok {
			token = t
		}
	}
	switch jenis {
	case RelayWorker:
		if token == "" {
			return nil, errors.New("pool relay tidak menyimpan token (password userinfo URL pool kosong)")
		}
	case RelayDeno:
		// Token diteruskan bila pool menyimpannya; ketiadaannya
		// ditoleransi seperti perilaku selama ini.
	default:
		return nil, fmt.Errorf("jenis %q bukan relay generik", jenis)
	}
	if dasar == nil {
		dasar = http.DefaultTransport
	}
	return &RelayRoundTripper{
		Dasar: dasar,
		Skema: urlRelay.Scheme,
		Host:  urlRelay.Host,
		Token: token,
	}, nil
}
