package admin

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
)

// P58 K-3: umpan balik anggaran waktu penyaring konten harus sampai ke
// DTO admin. eval_timeout_count adalah satu-satunya sinyal operator
// bahwa satu pola terlalu mahal (catatan paket contentfilter dan migrasi
// 0008); sebelum perbaikan ia hanya hidup di database — query
// TimingOutFilters tidak punya pemanggil dan DTO tidak memuatnya — jadi
// tidak ada permukaan produk tempat operator bisa melihatnya.

func TestP58DTOFilterMemuatUmpanBalikTimeout(t *testing.T) {
	kapan := time.Date(2026, 11, 20, 1, 2, 3, 0, time.UTC)
	f := &policy.ContentFilter{
		ID: "11111111-1111-1111-1111-111111111111", Name: "pola mahal",
		Kind: policy.FilterBlockedPattern, Priority: 100,
		AppliesTo: policy.AppliesToRequest, Action: policy.ActionBlock,
		Pattern: "(a+)+b", PatternType: policy.PatternRegex, MaxEvalMS: 5,
		Enabled: true, EvalTimeoutCount: 3, LastTimeoutAt: &kapan,
	}

	dto := toContentFilterDTO(f)
	if dto.EvalTimeoutCount != 3 {
		t.Errorf("EvalTimeoutCount DTO = %d, mau 3", dto.EvalTimeoutCount)
	}
	if dto.LastTimeoutAt == nil || !dto.LastTimeoutAt.Equal(kapan) {
		t.Errorf("LastTimeoutAt DTO = %v, mau %v", dto.LastTimeoutAt, kapan)
	}

	mentah, err := json.Marshal(dto)
	if err != nil {
		t.Fatalf("marshal DTO: %v", err)
	}
	if !strings.Contains(string(mentah), `"eval_timeout_count":3`) {
		t.Errorf("JSON DTO tidak memuat eval_timeout_count: %s", mentah)
	}
	if !strings.Contains(string(mentah), `"last_timeout_at":"2026-11-20T01:02:03Z"`) {
		t.Errorf("JSON DTO tidak memuat last_timeout_at: %s", mentah)
	}
}
