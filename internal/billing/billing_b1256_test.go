package billing

// Uji pengunci B-1256: pengumuman anggaran tidak boleh lagi bergantung pada
// adanya permintaan berikutnya. SapuPengumuman menilai keadaan dari sumber
// dan mengumumkan pelampauan yang belum diberitahukan — tanpa satu pun
// Check/Tahan dipanggil sebelumnya (keadaan gateway sepi sesudah
// pelampauan, persis skenario Tahap 2 S5).

import (
	"context"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
)

func TestB1256SapuMengumumkanPelampauanTanpaRequestLanjutan(t *testing.T) {
	// Skenario S5: anggaran global batas $0.005 beraksi warn, pemakaian
	// tercatat $0.025 (5x batas) dari pencatatan usage — dan sesudah itu
	// TIDAK ada permintaan lagi.
	meledak := anggaran("global-meledak", policy.ScopeGlobal, "", "0.005", "0.025", func(b *policy.Budget) {
		b.ActionOnExceed = policy.ActionWarn
	})
	src := &sumber{budgets: []*policy.Budget{meledak}, tandaiOK: true}
	queue := &antreanWebhookUji{}
	e := NewEnforcer(src, nil, WithWebhookEnqueuer(queue))

	if n := e.SapuPengumuman(context.Background()); n != 1 {
		t.Fatalf("SapuPengumuman = %d, mau 1 anggaran diumumkan", n)
	}

	queue.mu.Lock()
	events := append([]string(nil), queue.events...)
	queue.mu.Unlock()
	adaExceeded := false
	for _, ev := range events {
		if ev == "budget.exceeded" {
			adaExceeded = true
		}
	}
	if !adaExceeded {
		t.Errorf("event webhook = %v, mau memuat budget.exceeded", events)
	}
	// Penanda terlampaui tercatat di sumber (padanan alerted_at terisi).
	ketemu := false
	for _, id := range src.penandaan() {
		if id == "global-meledak:exceeded" {
			ketemu = true
		}
	}
	if !ketemu {
		t.Errorf("penandaan sumber = %v, mau memuat global-meledak:exceeded", src.penandaan())
	}

	// Sapuan kedua atas keadaan yang sudah diberitahukan (penanda terisi di
	// baris sumber, seperti yang ditulis repo) tidak mengumumkan ulang.
	now := time.Now()
	meledak.AlertedAt = &now
	meledak.ExceededAlertedAt = &now
	if n := e.SapuPengumuman(context.Background()); n != 0 {
		t.Errorf("sapuan kedua = %d, mau 0 (sudah diberitahukan)", n)
	}
}

func TestB1256SapuDiamUntukAnggaranDiBawahAmbang(t *testing.T) {
	src := &sumber{budgets: []*policy.Budget{
		anggaran("global-aman", policy.ScopeGlobal, "", "100", "10", nil),
	}, tandaiOK: true}
	queue := &antreanWebhookUji{}
	e := NewEnforcer(src, nil, WithWebhookEnqueuer(queue))

	if n := e.SapuPengumuman(context.Background()); n != 0 {
		t.Errorf("SapuPengumuman = %d, mau 0 untuk anggaran di bawah ambang", n)
	}
	queue.mu.Lock()
	defer queue.mu.Unlock()
	if len(queue.events) != 0 {
		t.Errorf("event webhook = %v, mau kosong", queue.events)
	}
}
