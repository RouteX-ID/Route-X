package oauth

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/NexGen-X/Route-X/internal/security"
)

// DefaultKuotaSummaryEndpoint adalah endpoint retrieveUserQuotaSummary
// pada host harian yang sama dengan loadCodeAssist/fetchAvailableModels.
//
// Kontrak panggilan ini TERVERIFIKASI dari kode 9router — satu-satunya
// pemanggil endpoint ini yang dikenal (open-sse/services/usage/
// antigravity-weekly.js): POST dengan body {"project": "<id>"} (field
// project absen bila kosong), header Authorization Bearer, User-Agent
// hub Antigravity, X-Client-Name, dan X-Client-Version, timeout 10
// detik. Parser di berkas ini SENGAJA tidak meniru normalisasi 9router
// (pemetaan regex famili grup, total 1000 karangan, bucket disabled
// dibuang/diubah 0): Route-X meneruskan bentuk upstream APA ADANYA —
// lihat aturan kejujuran pada ParseKuotaSummary.
const DefaultKuotaSummaryEndpoint = "https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary"

// Sidik jari klien panggilan kuota, mengikuti kontrak terverifikasi di
// atas: User-Agent sama persis dengan providers.AntigravityHubUserAgent
// (antigravity/hub/2.24.0 darwin/arm64 — di 9router dirujuk sebagai
// ANTIGRAVITY_IDE_USER_AGENT) dan versi klien "2.24.0" sama dengan
// ANTIGRAVITY_IDE_VERSION 9router. Keduanya snapshot bukti; perbarui
// hanya dari bukti baru, bukan tebakan.
const (
	kuotaUserAgent      = "antigravity/hub/2.24.0 darwin/arm64"
	kuotaClientName     = "antigravity"
	kuotaClientVersion  = "2.24.0"
	kuotaTimeoutPanggil = 10 * time.Second
)

// WithKuotaSummaryEndpoint mengeset custom endpoint
// retrieveUserQuotaSummary (berguna untuk pengujian unit dengan mock
// server).
func (c *GoogleOAuthClient) WithKuotaSummaryEndpoint(endpoint string) *GoogleOAuthClient {
	c.kuotaSummaryEndpoint = endpoint
	return c
}

// KuotaBucket adalah satu bucket kuota upstream apa adanya.
type KuotaBucket struct {
	BucketID    string
	DisplayName string
	Window      string
	// RemainingFraction adalah sisa fraksi kuota menurut upstream.
	// Nil berarti upstream tidak memberi angka (field absen atau bukan
	// angka) — TIDAK DIKETAHUI, bukan 0 dan bukan 1.
	RemainingFraction *float64
	ResetTime         string
	// Disabled diteruskan apa adanya dari upstream: bucket nonaktif
	// tidak dibuang dan fraksinya tidak dipaksa 0.
	Disabled bool
}

// KuotaGrup adalah satu grup kuota upstream apa adanya.
type KuotaGrup struct {
	Nama   string
	Bucket []KuotaBucket
}

// KuotaSummary adalah hasil uraian retrieveUserQuotaSummary.
type KuotaSummary struct {
	Grup []KuotaGrup
}

// KuotaHTTPError adalah penolakan HTTP dari endpoint kuota. Pesan
// SUDAH disaring dari access token yang dikirim (saringKredensial)
// sebelum disimpan di sini, jadi error ini aman dicatat pemanggil.
type KuotaHTTPError struct {
	Status int
	Pesan  string
}

// Error mengembalikan ringkasan error kuota yang aman log.
func (e *KuotaHTTPError) Error() string {
	return fmt.Sprintf("server kuota menolak permintaan: status %d: %s", e.Status, e.Pesan)
}

type kuotaBucketMentah struct {
	BucketID          string          `json:"bucketId"`
	DisplayName       string          `json:"displayName"`
	Window            string          `json:"window"`
	RemainingFraction json.RawMessage `json:"remainingFraction"`
	ResetTime         string          `json:"resetTime"`
	Disabled          bool            `json:"disabled"`
}

type kuotaGrupMentah struct {
	DisplayName string              `json:"displayName"`
	Buckets     []kuotaBucketMentah `json:"buckets"`
}

// ParseKuotaSummary mengurai body respons retrieveUserQuotaSummary.
//
// Aturan JUJUR (kontrak berkas ini):
//   - groups dibaca dari root ATAU dari quotaSummary.groups, mengikuti
//     kedua bentuk yang upstream kembalikan;
//   - nama grup, nama/ID/jendela/reset bucket diteruskan APA ADANYA —
//     TIDAK ada pemetaan regex famili, TIDAK ada whitelist bucket,
//     TIDAK ada total/used karangan (9router mengarang total 1000 dan
//     memetakan grup ke kunci tetap; Route-X tidak);
//   - remainingFraction yang absen atau bukan angka menjadi nil
//     (tidak diketahui), BUKAN 0 atau 1; angka 0 yang benar-benar
//     dikirim upstream tetap 0 non-nil;
//   - bucket disabled diteruskan apa adanya (tidak dibuang, fraksinya
//     tidak dipaksa 0 — 9router melakukan keduanya, Route-X tidak);
//   - grup/bucket asing yang tidak dikenal tetap lolos;
//   - JSON rusak menghasilkan error; body sah tanpa groups
//     menghasilkan ringkasan kosong, bukan error.
func ParseKuotaSummary(body []byte) (*KuotaSummary, error) {
	var mentah struct {
		Groups       []kuotaGrupMentah `json:"groups"`
		QuotaSummary *struct {
			Groups []kuotaGrupMentah `json:"groups"`
		} `json:"quotaSummary"`
	}
	if err := json.Unmarshal(body, &mentah); err != nil {
		return nil, fmt.Errorf("uraian json respons kuota: %w", err)
	}

	grupMentah := mentah.Groups
	// B-1325: array kosong EKSPLISIT di root ("groups": []) tidak boleh
	// menelan bentuk sarang yang terisi — pemeriksaan == nil lama lolos
	// tepat pada bentuk itu, karena unmarshal membedakan "absen" (nil)
	// dari "hadir tetapi kosong" (slice non-nil berlen 0). Root yang
	// terisi tetap menang; yang kosong menyerahkan ke sarang.
	if len(grupMentah) == 0 && mentah.QuotaSummary != nil && len(mentah.QuotaSummary.Groups) > 0 {
		grupMentah = mentah.QuotaSummary.Groups
	}

	hasil := &KuotaSummary{Grup: make([]KuotaGrup, 0, len(grupMentah))}
	for _, g := range grupMentah {
		grup := KuotaGrup{
			Nama:   g.DisplayName,
			Bucket: make([]KuotaBucket, 0, len(g.Buckets)),
		}
		for _, b := range g.Buckets {
			bucket := KuotaBucket{
				BucketID:    b.BucketID,
				DisplayName: b.DisplayName,
				Window:      b.Window,
				ResetTime:   b.ResetTime,
				Disabled:    b.Disabled,
			}
			if raw := bytes.TrimSpace(b.RemainingFraction); len(raw) > 0 && string(raw) != "null" {
				var f float64
				if err := json.Unmarshal(raw, &f); err == nil {
					nilai := f
					bucket.RemainingFraction = &nilai
				}
				// Bukan angka (string/objek/dll.) berarti upstream
				// tidak memberi angka yang bisa dipertanggungjawabkan:
				// biarkan nil (tidak diketahui).
			}
			grup.Bucket = append(grup.Bucket, bucket)
		}
		hasil.Grup = append(hasil.Grup, grup)
	}
	return hasil, nil
}

// AmbilKuotaSummary memanggil retrieveUserQuotaSummary dengan access
// token sesi dan mengembalikan ringkasannya apa adanya.
//
// project boleh kosong — field-nya lalu absen dari body, persis
// kontrak upstream. proxyURL adalah egress sesi: panggilan berjalan
// lewat klien ber-proxy yang sama dengan panggilan v1internal lain.
// Penolakan HTTP dikembalikan sebagai *KuotaHTTPError berpesan
// tersaring; kegagalan jaringan/timeout/uraian sebagai error biasa.
func (c *GoogleOAuthClient) AmbilKuotaSummary(ctx context.Context, accessToken string, project string, proxyURL security.Secret) (*KuotaSummary, error) {
	if strings.TrimSpace(accessToken) == "" {
		return nil, errors.New("access token kosong untuk retrieveUserQuotaSummary")
	}

	endpoint := c.kuotaSummaryEndpoint
	if endpoint == "" {
		endpoint = DefaultKuotaSummaryEndpoint
	}

	// Body hanya memuat project bila ada: struct ber-omitempty
	// menjaga field-nya absen (bukan string kosong) saat project
	// belum terselesaikan — bentuk yang kontrak upstream kenal.
	body, err := json.Marshal(struct {
		Project string `json:"project,omitempty"`
	}{Project: project})
	if err != nil {
		return nil, fmt.Errorf("menyusun request kuota: %w", err)
	}

	ctx, cancel := context.WithTimeout(ctx, kuotaTimeoutPanggil)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("membuat request kuota: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+accessToken)
	req.Header.Set("User-Agent", kuotaUserAgent)
	req.Header.Set("X-Client-Name", kuotaClientName)
	req.Header.Set("X-Client-Version", kuotaClientVersion)

	client, err := c.httpClientForProxy(proxyURL)
	if err != nil {
		return nil, err
	}
	if client != c.httpClient {
		defer client.CloseIdleConnections()
	}

	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("menghubungi server kuota google: %w", err)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxTokenResponseBytes))
	if err != nil {
		return nil, fmt.Errorf("membaca respons kuota: %w", err)
	}

	if resp.StatusCode >= 400 {
		// Sama seperti loadCodeAssist: hanya field error.message
		// upstream yang diambil (body mentah tidak diteruskan), lalu
		// disaring dari access token yang sedang dikirim sebelum
		// menyusun error (B-268).
		var errBody struct {
			Error struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		_ = json.Unmarshal(raw, &errBody)
		msg := strings.TrimSpace(errBody.Error.Message)
		if msg == "" {
			msg = fmt.Sprintf("http status %d", resp.StatusCode)
		}
		msg = saringKredensial(msg, accessToken)
		return nil, &KuotaHTTPError{Status: resp.StatusCode, Pesan: msg}
	}

	return ParseKuotaSummary(raw)
}
