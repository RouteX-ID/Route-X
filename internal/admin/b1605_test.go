package admin_test

// Spek pengunci B-1605: ServerBackupInfo membawa byte mentah
// (file_size_bytes) supaya UI memformat sendiri ke id-ID lewat
// formatByte. String ukuran yang diformat server di backup.go
// ("%.1f KB" — desimal titik en-US, tampil "273.5 KB" di UI) dicabut:
// satu-satunya konsumen produksinya adalah BackupTab, yang kini
// membaca byte mentahnya.

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/admin"
)

func TestB1605ServerBackupInfoMembawaByteMentah(t *testing.T) {
	info := admin.ServerBackupInfo{
		FileName:      "routex_backup_20261121_000000.sql.gz",
		FileSizeBytes: 280064,
		CreatedAt:     time.Date(2026, 11, 21, 0, 0, 0, 0, time.UTC),
	}
	raw, err := json.Marshal(info)
	if err != nil {
		t.Fatalf("marshal ServerBackupInfo: %v", err)
	}
	if !strings.Contains(string(raw), `"file_size_bytes":280064`) {
		t.Errorf("JSON %s tidak membawa file_size_bytes mentah", raw)
	}
	if strings.Contains(string(raw), `"file_size":`) {
		t.Errorf("JSON %s masih membawa file_size string terformat server", raw)
	}
}

// TestB1605DatabaseSizeDipertahankan mengunci keputusan F-QA-2 pada
// batch ini: database_size (pg_size_pretty) DIPERTAHANKAN karena masih
// berkonsumen — cabang fallback BackupTab saat database_bytes kosong,
// kontrak OpenAPI, dan admin_test — sementara file_size dicabut karena
// konsumen produksinya berpindah ke byte mentah. Pencabutan
// database_size adalah perubahan kontrak terpisah, bukan sisa Q-04.
func TestB1605DatabaseSizeDipertahankan(t *testing.T) {
	dto := admin.BackupStatusDTO{
		DatabaseName:  "routex",
		DatabaseSize:  "14 MB",
		DatabaseBytes: 14680064,
	}
	raw, err := json.Marshal(dto)
	if err != nil {
		t.Fatalf("marshal BackupStatusDTO: %v", err)
	}
	if !strings.Contains(string(raw), `"database_size":"14 MB"`) {
		t.Errorf("JSON %s kehilangan database_size yang diputuskan dipertahankan", raw)
	}
	if !strings.Contains(string(raw), `"database_bytes":14680064`) {
		t.Errorf("JSON %s kehilangan database_bytes", raw)
	}
}
