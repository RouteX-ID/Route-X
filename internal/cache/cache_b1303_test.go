package cache

// Uji pengunci B-1303: Stat, RunScript, dan LoadScript wajib
// berpagar nil seperti Ping dan Close (audit3 V-LN-01). Sebelum
// perbaikan ketiganya panik pada penerima nil maupun penerima
// berklien nil — asimetris dengan Ping/Close yang sudah berpagar.

import (
	"context"
	"testing"

	"github.com/redis/go-redis/v9"
)

func TestB1303PagarNilStatRunScriptLoadScript(t *testing.T) {
	ctx := context.Background()
	skrip := redis.NewScript("return 1")

	var nilRedis *Redis
	if got := nilRedis.Stat(); got != (PoolStats{}) {
		t.Errorf("Stat pada penerima nil = %+v, mau PoolStats kosong", got)
	}
	if _, err := nilRedis.RunScript(ctx, skrip, nil); err == nil {
		t.Error("RunScript pada penerima nil tidak mengembalikan error")
	}
	if err := nilRedis.LoadScript(ctx, skrip); err == nil {
		t.Error("LoadScript pada penerima nil tidak mengembalikan error")
	}

	tanpaKlien := &Redis{}
	if got := tanpaKlien.Stat(); got != (PoolStats{}) {
		t.Errorf("Stat pada klien nil = %+v, mau PoolStats kosong", got)
	}
	if _, err := tanpaKlien.RunScript(ctx, skrip, nil); err == nil {
		t.Error("RunScript pada klien nil tidak mengembalikan error")
	}
	if err := tanpaKlien.LoadScript(ctx, skrip); err == nil {
		t.Error("LoadScript pada klien nil tidak mengembalikan error")
	}
}
