package safego

import (
	"bytes"
	"log/slog"
	"strings"
	"sync"
	"testing"
	"time"
)

type penulisAman struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (p *penulisAman) Write(b []byte) (int, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.buf.Write(b)
}

func (p *penulisAman) String() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.buf.String()
}

// TestJalankanPanicTidakMenjatuhkanProses (B-1891): panic di goroutine
// latar tertangkap dan tercatat; pekerjaan sesudahnya tetap jalan.
func TestJalankanPanicTidakMenjatuhkanProses(t *testing.T) {
	buf := &penulisAman{}
	logger := slog.New(slog.NewTextHandler(buf, nil))
	selesai := make(chan struct{})
	Jalankan(logger, "uji-panic", func() { panic("ledakan uji") })
	Jalankan(logger, "uji-normal", func() { close(selesai) })
	select {
	case <-selesai:
	case <-time.After(5 * time.Second):
		t.Fatal("goroutine normal tidak selesai")
	}
	// Beri kesempatan goroutine panic mencatat.
	deadline := time.Now().Add(5 * time.Second)
	for !strings.Contains(buf.String(), "ledakan uji") {
		if time.Now().After(deadline) {
			t.Fatalf("panic tidak tercatat: %q", buf.String())
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !strings.Contains(buf.String(), "uji-panic") {
		t.Fatalf("nama goroutine tidak tercatat: %q", buf.String())
	}
}
