package admin

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

// TestPR5ErrorDitelanMaterialB1899 mengunci perbaikan B-1899: error
// cakupan kunci dan kegagalan salin ekspor tidak boleh ditelan lagi.
func TestPR5ErrorDitelanMaterialB1899(t *testing.T) {
	access, err := os.ReadFile("access.go")
	if err != nil {
		t.Fatal(err)
	}
	for _, terlarang := range []string{
		"GetAllowedMap(ctx, keyIDs)\n\tkeysDTO", // pola lama tanpa cek error
		", _ := h.keyRepo.GetAllowed",
		", _ = h.keyRepo.GetAllowed",
	} {
		if strings.Contains(string(access), terlarang) {
			t.Errorf("access.go masih menelan error cakupan: %q", terlarang)
		}
	}
	backup, err := os.ReadFile("backup.go")
	if err != nil {
		t.Fatal(err)
	}
	for _, terlarang := range []string{
		"_, _ = io.Copy(w, tmp)",
		"_, _ = io.Copy(gw, tmp)",
		"_ = gw.Close()",
		"_ = h.pool.QueryRow(ctx, `SELECT count(*)",
	} {
		if strings.Contains(string(backup), terlarang) {
			t.Errorf("backup.go masih menelan error material: %q", terlarang)
		}
	}
	if !strings.Contains(string(backup), `"export_failed"`) {
		t.Error("backup.go tidak mencatat audit export_failed untuk ekspor terpotong")
	}
	// R-3: substring WithoutCancel tidak dikunci di sini (juga cocok
	// jalur restore lama) — perilaku dikunci uji integrasi di bawah.
	// Mutasi kunci + baca cakupan wajib satu transaksi (update/toggle/rotate).
	if n := strings.Count(string(access), "keyDetailResponseRepo(ctx, txRepo"); n != 2 {
		t.Errorf("keyDetailResponseRepo dalam tx %d kali, mau 2 (update+toggle)", n)
	}
	if !strings.Contains(string(access), "txRepo.Rotate(ctx, id, actorID)") {
		t.Error("rotasi tidak berjalan di transaksi handler")
	}
	if strings.Contains(string(access), "RotateWithPool") {
		t.Error("RotateWithPool masih dipakai — cakupan rotasi di luar transaksi")
	}
}

// penulisPutus membatalkan context request lalu gagal menulis — persis
// klien yang memutus koneksi di tengah unduhan ekspor.
type penulisPutus struct {
	header http.Header
	batal  context.CancelFunc
}

func (p *penulisPutus) Header() http.Header {
	if p.header == nil {
		p.header = http.Header{}
	}
	return p.header
}
func (p *penulisPutus) WriteHeader(int) {}
func (p *penulisPutus) Write([]byte) (int, error) {
	p.batal()
	return 0, errors.New("koneksi klien putus")
}

// TestPR5EksporTerpotongAuditExportFailedR3: ekspor yang terpotong
// sesudah ctx batal tetap mencatat audit export_failed (bukan export).
func TestPR5EksporTerpotongAuditExportFailedR3(t *testing.T) {
	env := setupTestEnv(t)
	ctx, batal := context.WithCancel(context.Background())
	defer batal()
	req := httptest.NewRequest(http.MethodPost, "/api/admin/backup/export?format=sql", nil).WithContext(ctx)
	env.handlers.exportDatabaseSQL(&penulisPutus{batal: batal}, req)
	var gagal, sukses int
	if err := env.pool.QueryRow(context.Background(),
		`select count(*) filter (where action='export_failed'),
		        count(*) filter (where action='export')
		   from audit_logs where resource_type='database_backup'`).Scan(&gagal, &sukses); err != nil {
		t.Fatal(err)
	}
	if gagal != 1 || sukses != 0 {
		t.Fatalf("audit export_failed=%d export=%d, mau 1/0", gagal, sukses)
	}
}
