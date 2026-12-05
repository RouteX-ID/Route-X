package apikey

// Uji pengunci BE-24 (issue #49, sisi limiter): kegagalan Redis pada
// op "record" (pencatatan token pasca-respons) tidak boleh menaikkan
// metrik fail-open dan tidak boleh menghasilkan penolakan fail-closed
// — tidak ada keputusan gerbang pada jalur pencatatan, dan "penolakan"
// yang tercatat di sana tidak pernah dialami klien mana pun.

import (
	"context"
	"testing"
)

func TestBE24RecordTidakTerkenaFailClosed(t *testing.T) {
	env := newLimiterEnv(t, WithFailClosed(true))
	env.mr.Close() // Redis mati

	d := env.limiter.RecordTokensScopes(context.Background(), []ScopeTokenLimits{{
		Scope:  ScopeGlobal,
		Limits: TokenLimits{TPM: 1000},
	}}, 10)
	if !d.Allowed {
		t.Errorf("RecordTokensScopes saat Redis mati = %+v, mau diloloskan (BE-24)", d)
	}
	if got := counterValue(t, env.metrics.Registry(), "routex_rate_limit_failopen_total",
		map[string]string{"op": "record"}); got != 0 {
		t.Errorf("metrik failopen op=record = %v, mau 0 (BE-24)", got)
	}

	// Kontrol: jalur periksa sungguhan tetap fail-closed dan tercatat.
	d = env.limiter.Allow(context.Background(), testKeyID, Limits{RPS: 1}, testIP)
	if d.Allowed {
		t.Error("Allow saat Redis mati dalam mode fail-closed harus menolak")
	}
	if got := counterValue(t, env.metrics.Registry(), "routex_rate_limit_failopen_total",
		map[string]string{"op": "enforce"}); got != 1 {
		t.Errorf("metrik failopen op=enforce = %v, mau 1", got)
	}
}
