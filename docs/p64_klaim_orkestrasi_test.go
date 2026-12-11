package docs_test

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// Putaran #64 (B-1573): sensus dua berkas aturan pengikat tersisa
// (multi_aspect_verification.md + multi_agent_orchestration.md)
// membuktikan keduanya akurat, tetapi menemukan istilah PR-Only era
// GitHub masih hidup di lapisan prompt orkestrasi — padahal aturan
// pengikat (routex-dev §6 + AGENTS.md repo) menyatakan MR-Only
// GitLab sejak 8 Nov 2026 dan alur PR adalah historis. Sapuan
// 11 Des 2026 membalik penguncian ini: rumah proyek kembali ke
// GitHub RouteX-ID/Route-X, kebijakan berganti nama PR-Only, dan
// istilah MR-Only era GitLab yang kini terlarang di lapisan prompt.
// Test ini mengunci penyeragaman istilahnya, sekaligus dua fakta struktural
// yang dibuktikan sensus yang sama: katalog §2 berisi tepat 25
// peran, dan ketujuh master prompt yang dinamai matriks framework
// benar-benar ada sebagai berkas.

func bacaBerkasP64(t *testing.T, jalur string) string {
	t.Helper()
	b, err := os.ReadFile(jalur)
	if err != nil {
		t.Fatalf("P64: gagal membaca %s: %v", jalur, err)
	}
	return string(b)
}

func TestP64PromptBebasIstilahMR(t *testing.T) {
	terlarang := []string{"MR-Only", "MR-only", "MR resmi", "menggabungkan MR"}
	for _, nama := range []string{"MASTER_PROMPT_FRAMEWORK.md", "orchestrator_master_prompt.md"} {
		isi := bacaBerkasP64(t, "../.agents/prompts/"+nama)
		for _, frasa := range terlarang {
			if strings.Contains(isi, frasa) {
				t.Errorf("P64 B-1573: %s masih memuat istilah era GitLab %q (era proyek kini PR-Only GitHub RouteX-ID/Route-X)", nama, frasa)
			}
		}
	}
}

func TestP64OrchestratorMemuatPROnly(t *testing.T) {
	isi := bacaBerkasP64(t, "../.agents/prompts/orchestrator_master_prompt.md")
	if !strings.Contains(isi, "PR-Only") {
		t.Error("P64 B-1573: orchestrator_master_prompt.md tidak memuat istilah `PR-Only`")
	}
}

func TestP64KatalogTepat25Peran(t *testing.T) {
	isi := bacaBerkasP64(t, "../.agents/rules/multi_agent_orchestration.md")
	awal := strings.Index(isi, "## 2.")
	if awal < 0 {
		t.Fatal("P64: tajuk §2 katalog peran tidak ditemukan")
	}
	s2 := isi[awal:]
	if akhir := strings.Index(s2[1:], "\n## 3."); akhir >= 0 {
		s2 = s2[:akhir+1]
	}
	barisPeran := 0
	for _, baris := range strings.Split(s2, "\n") {
		// Baris peran: "| `<id-peran>` | ..." — tajuk ("| ID Peran")
		// dan pemisah ("| :---") tidak diawali backtick.
		if strings.HasPrefix(baris, "| `") {
			barisPeran++
		}
	}
	if barisPeran != 25 {
		t.Errorf("P64: katalog §2 memuat %d baris peran, want tepat 25", barisPeran)
	}
}

var polaNamaPromptP64 = regexp.MustCompile(`[a-z_]+_master_prompt\.md`)

func TestP64TujuhMasterPromptAda(t *testing.T) {
	isi := bacaBerkasP64(t, "../.agents/prompts/MASTER_PROMPT_FRAMEWORK.md")
	awal := strings.Index(isi, "## 3. Matriks Katalog Master Prompt")
	if awal < 0 {
		t.Fatal("P64: seksi matriks master prompt tidak ditemukan di MASTER_PROMPT_FRAMEWORK.md")
	}
	matriks := isi[awal:]
	if akhir := strings.Index(matriks[1:], "\n## "); akhir >= 0 {
		matriks = matriks[:akhir+1]
	}
	unik := map[string]bool{}
	for _, nama := range polaNamaPromptP64.FindAllString(matriks, -1) {
		unik[nama] = true
	}
	if len(unik) != 7 {
		t.Errorf("P64: matriks framework menamai %d master prompt unik, want tepat 7", len(unik))
	}
	for nama := range unik {
		if _, err := os.Stat("../.agents/prompts/" + nama); err != nil {
			t.Errorf("P64: master prompt %s yang dinamai matriks tidak ada di .agents/prompts/: %v", nama, err)
		}
	}
}
