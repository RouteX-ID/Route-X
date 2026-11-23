package admin

// Spek pengunci B-1332 (Putaran Bersih #35, K35-17).
//
// Repo identity.AuditFilter mendukung ResourceID dan Audit.List
// menyaringnya, tetapi handler listAuditLogs tidak pernah membaca
// parameter query resource_id — pola yang sama yang ditutup B-139
// untuk actor_user_id di handler yang sama. Filter per resource tak
// terjangkau lewat API: parameter diabaikan diam-diam dan seluruh
// catatan dalam jendela dikembalikan seolah filter tidak diminta.

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
)

func TestB1332AuditLogsFilterResourceID(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)

	audit := identity.NewAudit(env.pool)
	tulis := func(resourceID string, n int) {
		t.Helper()
		for i := 0; i < n; i++ {
			err := audit.Write(context.Background(), identity.Event{
				Actor:        identity.ActorOf(env.viewerUser, "User"),
				Action:       identity.ActionProviderUpdate,
				ResourceType: identity.ResourceProvider,
				ResourceID:   resourceID,
			})
			if err != nil {
				t.Fatalf("tulis audit %s: %v", resourceID, err)
			}
		}
	}
	tulis("openai", 2)
	tulis("anthropic", 1)

	res, body := client.do(http.MethodGet,
		"/api/admin/system/audit-logs?window=24h&actor_user_id="+env.viewerUser.ID+"&resource_id=openai", nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status %d, mau 200", res.StatusCode)
	}
	var envlp ListEnvelope[AuditEntryDTO]
	if err := json.Unmarshal(body, &envlp); err != nil {
		t.Fatalf("urai envelope: %v", err)
	}
	if len(envlp.Items) != 2 {
		t.Fatalf("filter resource_id=openai mengembalikan %d catatan, mau 2 (parameter diabaikan handler)", len(envlp.Items))
	}
	for _, it := range envlp.Items {
		if it.ResourceID != "openai" {
			t.Errorf("catatan resource %q lolos filter resource_id=openai", it.ResourceID)
		}
	}
}
