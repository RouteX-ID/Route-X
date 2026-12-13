package usage

import (
	"context"
	"log/slog"
	"sync/atomic"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
)

// storePanicSekali meledak pada panggilan pertama lalu sehat.
type storePanicSekali struct{ panggilan atomic.Int32 }

func (s *storePanicSekali) LatencyByProviderModel(context.Context, time.Duration, float64, int) (map[string]time.Duration, error) {
	if s.panggilan.Add(1) == 1 {
		panic("ledakan tick pertama")
	}
	return map[string]time.Duration{"pm-1": 42 * time.Millisecond}, nil
}

func (s *storePanicSekali) Breakdown(context.Context, traffic.Query, traffic.Dimension, int) ([]traffic.Slice, error) {
	return nil, nil
}

// TestPR5IndexRunPulihPerTickR1: panic tick pertama tidak mematikan loop;
// tick berikutnya tetap menyegarkan (R-1 PR #126).
func TestPR5IndexRunPulihPerTickR1(t *testing.T) {
	store := &storePanicSekali{}
	ix := NewIndex(store, nil, slog.New(slog.DiscardHandler), WithIndexInterval(5*time.Millisecond))
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go ix.Run(ctx)
	batas := time.Now().Add(2 * time.Second)
	for time.Now().Before(batas) {
		if d, ok := ix.LatencyP95("pm-1"); ok && d == 42*time.Millisecond {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatalf("tick sesudah panic tidak menyegarkan; panggilan=%d", store.panggilan.Load())
}
