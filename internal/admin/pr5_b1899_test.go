package admin

import (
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
}
