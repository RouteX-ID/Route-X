package identity

// Spek pengunci Batch #36 Unit 7 (B-1361): Audit.Write menormalisasi
// field teks dengan TrimSpace DAN truncate ke maksFieldTeksAudit, tetapi
// Audit.List hanya meniru TrimSpace-nya (asimetri sisa B-1322). Filter
// yang membawa nilai ASLI pra-potong yang sama persis dengan yang
// diserahkan ke Write tidak pernah menemukan catatan yang tersimpan
// terpotong — permukaan audit menjawab "tidak ada kejadian" untuk
// kejadian yang ada.

import (
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

func TestAuditListFilterMelewatiBatasTulisTetapMenemukan(t *testing.T) {
	ctx, db := newTestDB(t)
	audit := NewAudit(db.Pool)

	aksiAsli := strings.Repeat("x", 1500) // melewati maksFieldTeksAudit=1024
	if err := audit.Write(ctx, Event{
		Action:       aksiAsli,
		ResourceType: ResourceSetting,
		ResourceID:   "b1361",
	}); err != nil {
		t.Fatalf("Write: %v", err)
	}

	// Kontrol: filter dengan nilai SESUDAH pemotongan menemukan catatan.
	kontrol, err := audit.List(ctx, AuditFilter{
		Action:       strings.Repeat("x", maksFieldTeksAudit),
		ResourceType: ResourceSetting,
	}, repo.Page{Limit: 10})
	if err != nil {
		t.Fatalf("List kontrol: %v", err)
	}
	if len(kontrol.Entries) != 1 {
		t.Fatalf("kontrol: List dengan nilai terpotong menemukan %d catatan, mau 1", len(kontrol.Entries))
	}

	// Filter dengan nilai asli yang diserahkan ke Write wajib menemukan
	// catatan yang sama.
	hal, err := audit.List(ctx, AuditFilter{
		Action:       aksiAsli,
		ResourceType: ResourceSetting,
	}, repo.Page{Limit: 10})
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(hal.Entries) != 1 {
		t.Fatalf("List dengan nilai asli pra-potong menemukan %d catatan, mau 1 — filter tidak dinormalisasi truncate seperti Write (B-1361)", len(hal.Entries))
	}
}
