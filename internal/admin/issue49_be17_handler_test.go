package admin

// Uji pengunci BE-17 ronde 3 PR #54 (issue #49): pemetaan status_class
// di handler listRequests — bukan hanya di repo. Tab Sukses mengirim
// status_class=success; status_code persis menang atas kelas dan
// membersihkan OnlySuccess, sehingga status_class=success&status_code=500
// tetap mengembalikan baris 500 (bukan daftar kosong diam-diam).

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
)

func TestBE17HandlerStatusClassSuccessDanPrioritasStatusCode(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	repoTraffic := traffic.New(env.pool)

	seed := func(requestID string, status int, errorType *string) {
		if _, _, err := repoTraffic.Insert(ctx, traffic.Record{
			RequestID: requestID, Method: "POST", Endpoint: "/v1/chat/completions",
			RequestedModel: "gpt-5", StatusCode: status, ErrorType: errorType,
		}); err != nil {
			t.Fatalf("Insert %s: %v", requestID, err)
		}
	}
	galatStream := "stream_terputus"
	seed("req-be17-bersih", 200, nil)
	seed("req-be17-terputus", 200, &galatStream)
	seed("req-be17-lima-ratus", 500, nil)

	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)
	// Query dibangun dengan url.Values (temuan Codex atas PR ini):
	// Format(RFC3339) di zona waktu timur UTC memuat offset "+08:00"
	// dan "+" mentah di query string terbaca sebagai spasi oleh
	// net/url, sehingga rentangAtau400 menolak tanggalnya dan uji
	// gagal SEBELUM memeriksa status_class — hanya lolos di TZ=UTC.
	q := url.Values{}
	q.Set("from", time.Now().Add(-time.Hour).Format(time.RFC3339))
	q.Set("to", time.Now().Add(time.Hour).Format(time.RFC3339))
	q.Set("limit", "25")
	rentang := q.Encode()

	daftar := func(query string) map[string]bool {
		res, raw := client.do(http.MethodGet, "/api/admin/requests?"+rentang+"&"+query, nil, true)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("GET requests?%s = %d, mau 200 (body: %s)", query, res.StatusCode, raw)
		}
		var envelope struct {
			Items []struct {
				RequestID string `json:"request_id"`
			} `json:"items"`
		}
		if err := json.Unmarshal(raw, &envelope); err != nil {
			t.Fatalf("urai jawaban %s: %v (body: %s)", query, err, raw)
		}
		ada := map[string]bool{}
		for _, it := range envelope.Items {
			ada[it.RequestID] = true
		}
		return ada
	}

	// status_class=success: hanya 200 bersih.
	sukses := daftar("status_class=success")
	if !sukses["req-be17-bersih"] || sukses["req-be17-terputus"] || sukses["req-be17-lima-ratus"] {
		t.Errorf("status_class=success = %v, mau hanya req-be17-bersih", sukses)
	}
	// status_code persis menang dan membersihkan OnlySuccess.
	limaRatus := daftar("status_class=success&status_code=500")
	if !limaRatus["req-be17-lima-ratus"] || len(limaRatus) != 1 {
		t.Errorf("status_class=success&status_code=500 = %v, mau hanya req-be17-lima-ratus", limaRatus)
	}
	// Kontrol: status_class=error memuat 200 terputus + 500, bukan 200 bersih.
	galat := daftar("status_class=error")
	if !galat["req-be17-terputus"] || !galat["req-be17-lima-ratus"] || galat["req-be17-bersih"] {
		t.Errorf("status_class=error = %v, mau req-be17-terputus + req-be17-lima-ratus saja", galat)
	}
}
