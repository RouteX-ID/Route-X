package admin

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

// TestB1515PesanConstraintMenyebutField adalah pengunci B-1515:
// tiga keluarga constraint tertinggal dari pola pesan-menunjuk-
// field mapRepoError (B-196/B-1436) dan jatuh ke pesan generik
// "nilai input melanggar batasan untuk X" — bans_subject_*,
// bans_reason_*, routing_rule_providers_weight_positive, dan
// routing_rules_pipeline_strategy_valid. Kini pesannya menyebut
// field dan nilai sahnya seperti keluarga lain.
func TestB1515PesanConstraintMenyebutField(t *testing.T) {
	kasus := []struct {
		constraint string
		resource   string
		mauField   string
	}{
		{"bans_subject_kind_valid", "ban", "subject_kind"},
		{"bans_subject_not_empty", "ban", "subject"},
		{"bans_reason_not_empty", "ban", "reason"},
		{"routing_rule_providers_weight_positive", "aturan routing", "weight"},
		{"routing_rules_pipeline_strategy_valid", "aturan routing", "pipeline"},
		// M-1 sapuan audit: constraint positif migrasi 0033.
		{"providers_rate_limit_rpm_positive", "provider", "rate_limit_rpm"},
		{"providers_rate_limit_tpm_positive", "provider", "rate_limit_tpm"},
		{"providers_max_concurrent_positive", "provider", "max_concurrent"},
		{"provider_models_max_context_window_positive", "model", "max_context_window"},
	}
	for _, k := range kasus {
		t.Run(k.constraint, func(t *testing.T) {
			err := repo.Err("uji", &pgconn.PgError{Code: "23514", ConstraintName: k.constraint})
			rec := httptest.NewRecorder()
			req := httptest.NewRequest(http.MethodPost, "/api/admin/uji", nil)
			mapRepoError(rec, req, err, k.resource)

			if rec.Code != http.StatusBadRequest {
				t.Fatalf("status = %d, mau 400", rec.Code)
			}
			var env struct {
				Error struct {
					Code    string `json:"code"`
					Message string `json:"message"`
				} `json:"error"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
				t.Fatalf("urai envelope: %v (body %s)", err, rec.Body.String())
			}
			if env.Error.Code != "constraint_violation" {
				t.Errorf("error.code = %q, mau constraint_violation", env.Error.Code)
			}
			if !strings.Contains(env.Error.Message, k.mauField) {
				t.Errorf("pesan tidak menyebut field %q: %q", k.mauField, env.Error.Message)
			}
			if strings.HasPrefix(env.Error.Message, "nilai input melanggar batasan untuk") {
				t.Errorf("pesan masih generik tanpa field: %q", env.Error.Message)
			}
		})
	}
}
