package admin

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

// Putaran #60 (K-2): TTL response cache 0 detik dulu LOLOS validasi
// API (rentang 0–86400) tetapi tidak pernah berlaku di mana pun:
//   - engine mengabaikan ttl <= 0 (SetSettings hanya menerapkan
//     ttl > 0), jadi TTL efektif tidak berubah;
//   - handler tetap menjawab 200 melaporkan ttl_seconds: 0 seolah
//     nilai itu tersimpan dan berlaku;
//   - baris persisten benar-benar menjadi 0, dan pemulihan boot
//     atasnya jatuh ke DefaultTTL (1 jam) — bukan 0, bukan nilai
//     runtime sebelumnya.
//
// Bukti live Putaran #60 (goresan, biner main 4e692dd9): POST
// ttl_seconds=0 sesudah TTL 600 -> respons 200 ttl_seconds: 0,
// stats efektif tetap 600, baris DB 0, sesudah restart TTL 3600.
// UI tidak pernah mengirim 0 (rentang sahnya 1–1440 menit), jadi
// penolakan di API menyelaraskan tiga lapis tanpa mengubah alur UI.

func TestP60UpdateCacheSettingsMenolakTTLNol(t *testing.T) {
	mesin := mesinCacheUntukAdmin(t)
	h := NewHandlers(Config{ResponseCache: mesin})

	// Pasang keadaan awal yang sah lebih dulu.
	w := panggilUpdateCache(t, h, `{"enabled":true,"ttl_seconds":600}`)
	if w.Code != http.StatusOK {
		t.Fatalf("persiapan TTL 600: status = %d, mau 200: %s", w.Code, w.Body.String())
	}

	// TTL 0 eksplisit harus ditolak 400 invalid_ttl — di pohon lama
	// ia menjawab 200 dan melaporkan ttl_seconds: 0.
	w = panggilUpdateCache(t, h, `{"enabled":true,"ttl_seconds":0}`)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("TTL 0: status = %d, mau 400: %s", w.Code, w.Body.String())
	}
	if !strings.Contains(w.Body.String(), "invalid_ttl") {
		t.Errorf("TTL 0: body tidak memuat kode invalid_ttl: %s", w.Body.String())
	}
	if !strings.Contains(w.Body.String(), "1–86400") {
		t.Errorf("TTL 0: pesan tidak menyebut rentang 1–86400: %s", w.Body.String())
	}

	// Keadaan engine tidak berubah oleh penolakan.
	if mesin.TTL() != 600*time.Second {
		t.Errorf("TTL engine = %v, mau tetap 600 detik sesudah penolakan", mesin.TTL())
	}
	if !mesin.IsEnabled() {
		t.Error("engine nonaktif padahal penolakan tidak boleh mengubah keadaan")
	}

	// Tepi bawah yang sah tetap diterima.
	w = panggilUpdateCache(t, h, `{"enabled":true,"ttl_seconds":1}`)
	if w.Code != http.StatusOK {
		t.Fatalf("TTL 1: status = %d, mau 200: %s", w.Code, w.Body.String())
	}
	if mesin.TTL() != time.Second {
		t.Errorf("TTL engine = %v, mau 1 detik", mesin.TTL())
	}
}
