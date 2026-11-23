package admin

// Spek pengunci B-1368 s/d B-1373 (Putaran Bersih Logika #37,
// K37-02 s/d K37-07).
//
//   - B-1368: pemindai dump (backup_sql.go) hanya menilai pernyataan saat
//     ';' — COPY ... PROGRAM terakhir tanpa titik-koma di EOF lolos.
//     Pernyataan terakhir di EOF wajib dinilai dengan penilaian yang sama.
//   - B-1369: komentar SQL adalah pemisah token yang sah, tetapi pemindai
//     menelannya tanpa mencatat pemisah — FROM/**/PROGRAM dan
//     FROM--x\nPROGRAM menyatu menjadi FROMPROGRAM dan tak terdeteksi,
//     di jalur pendek maupun panjang (> batasStmtPindai).
//   - B-1370: jalur pendek menerapkan pola COPY...PROGRAM ke pernyataan
//     apa pun tanpa memeriksa kata pertama — CREATE TABLE berkolom
//     copy/program ditolak keliru. Jalur panjang sudah memeriksa kata
//     pertama COPY; jalur pendek kini disamakan.
//   - B-1371/B-1372/B-1373: cursor rusak pada GET /access/users,
//     GET /access/api-keys, dan GET /automation/webhooks/{id}/deliveries
//     dijawab 500, bukan 400 — sentinel ErrInvalidCursor milik identity,
//     keys, dan webhooks tidak dikenal mapRepoError (perbaikan terpusat
//     di mapRepoError, kode invalid_parameter mengikuti terjemahan lokal
//     listAuditLogs untuk kesalahan pemanggil dari repo identity).

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"testing"
)

// ---------------------------------------------------------------------------
// B-1368 — COPY ... PROGRAM tanpa titik-koma di EOF
// ---------------------------------------------------------------------------

func TestB1368CopyProgramTanpaTitikKomaEOF(t *testing.T) {
	// Kontrol: bentuk yang sama DENGAN titik-koma ditolak.
	if err := pindaiDumpSQL(strings.NewReader("COPY public.t FROM PROGRAM 'id';\n")); !errors.Is(err, errDumpMetaCommand) {
		t.Fatalf("kontrol titik-koma: err = %v, mau errDumpMetaCommand", err)
	}
	// Kontrol: pernyataan sah tanpa titik-koma di EOF diterima.
	if err := pindaiDumpSQL(strings.NewReader("SELECT 1\n")); err != nil {
		t.Fatalf("kontrol SELECT tanpa titik-koma: err = %v, mau nil", err)
	}
	// Tanpa titik-koma, dengan newline penutup.
	if err := pindaiDumpSQL(strings.NewReader("COPY public.t FROM PROGRAM 'id'\n")); !errors.Is(err, errDumpMetaCommand) {
		t.Errorf("COPY FROM PROGRAM tanpa ';' (newline): err = %v, mau errDumpMetaCommand", err)
	}
	// Tanpa titik-koma dan tanpa newline sama sekali.
	if err := pindaiDumpSQL(strings.NewReader("COPY public.t TO PROGRAM 'id'")); !errors.Is(err, errDumpMetaCommand) {
		t.Errorf("COPY TO PROGRAM tanpa ';' (EOF telanjang): err = %v, mau errDumpMetaCommand", err)
	}
	// Bentuk query: COPY (SELECT ...) TO PROGRAM tanpa ';'.
	if err := pindaiDumpSQL(strings.NewReader("COPY (SELECT 1) TO PROGRAM 'id'\n")); !errors.Is(err, errDumpMetaCommand) {
		t.Errorf("COPY (query) TO PROGRAM tanpa ';': err = %v, mau errDumpMetaCommand", err)
	}
}

// ---------------------------------------------------------------------------
// B-1369 — komentar sebagai pemisah token
// ---------------------------------------------------------------------------

func TestB1369CopyProgramKomentarTanpaSpasi(t *testing.T) {
	// Kontrol: komentar DIKELILINGI spasi ditolak dengan benar.
	if err := pindaiDumpSQL(strings.NewReader("COPY public.t FROM /*x*/ PROGRAM 'id';\n")); !errors.Is(err, errDumpMetaCommand) {
		t.Fatalf("kontrol komentar berspasi: err = %v, mau errDumpMetaCommand", err)
	}
	// Komentar blok tanpa spasi.
	if err := pindaiDumpSQL(strings.NewReader("COPY public.t FROM/**/PROGRAM 'id';\n")); !errors.Is(err, errDumpMetaCommand) {
		t.Errorf("FROM/**/PROGRAM: err = %v, mau errDumpMetaCommand", err)
	}
	// Komentar baris tanpa spasi (newline penutup komentar adalah pemisah).
	if err := pindaiDumpSQL(strings.NewReader("COPY public.t FROM--x\nPROGRAM 'id';\n")); !errors.Is(err, errDumpMetaCommand) {
		t.Errorf("FROM--komentar\\nPROGRAM: err = %v, mau errDumpMetaCommand", err)
	}
	// Jalur panjang (> batasStmtPindai, penilaian token): kepala COPY
	// lebar + FROM/**/PROGRAM di ekornya.
	kepala := "COPY public.t (" + strings.Repeat("kolom_panjang_xxxxx, ", 600) + "kolom_terakhir) "
	if err := pindaiDumpSQL(strings.NewReader(kepala + "FROM/**/PROGRAM 'id';\n")); !errors.Is(err, errDumpMetaCommand) {
		t.Errorf("kepala panjang FROM/**/PROGRAM: err = %v, mau errDumpMetaCommand", err)
	}
	// Kontrol jalur panjang: kepala COPY lebar FROM stdin yang sah
	// tetap diterima utuh (gerbang B-1313 tidak boleh patah).
	sah := kepala + "FROM stdin;\n1\t2\n\\.\n"
	if err := pindaiDumpSQL(strings.NewReader(sah)); err != nil {
		t.Errorf("kontrol kepala panjang FROM stdin: err = %v, mau nil", err)
	}
	// Kontrol: dump sah berkomentar biasa tetap diterima.
	sahKomentar := "-- PostgreSQL database dump\n" +
		"-- Data for Name: t; Type: TABLE DATA\n" +
		"CREATE TABLE public.t (a text); /* tabel uji */\n" +
		"INSERT INTO public.t VALUES ('x'); -- sisipan\n"
	if err := pindaiDumpSQL(strings.NewReader(sahKomentar)); err != nil {
		t.Errorf("kontrol dump sah berkomentar: err = %v, mau nil", err)
	}
}

// ---------------------------------------------------------------------------
// B-1370 — CREATE TABLE berkolom copy/program bukan COPY PROGRAM
// ---------------------------------------------------------------------------

func TestB1370CreateTableKolomCopyProgram(t *testing.T) {
	// Kontrol: CREATE TABLE biasa diterima.
	if err := pindaiDumpSQL(strings.NewReader("CREATE TABLE public.t (nama text, nilai int);\n")); err != nil {
		t.Fatalf("kontrol CREATE TABLE biasa: err = %v, mau nil", err)
	}
	// Kolom bernama copy & program bukan pernyataan COPY.
	if err := pindaiDumpSQL(strings.NewReader("CREATE TABLE public.t (copy text, program text);\n")); err != nil {
		t.Errorf("CREATE TABLE (copy, program): err = %v, mau nil (bukan COPY PROGRAM)", err)
	}
	// Kontrol arah sebaliknya: COPY PROGRAM pendek tetap ditolak.
	if err := pindaiDumpSQL(strings.NewReader("COPY public.t FROM PROGRAM 'id';\n")); !errors.Is(err, errDumpMetaCommand) {
		t.Errorf("kontrol COPY PROGRAM pendek: err = %v, mau errDumpMetaCommand", err)
	}
}

// ---------------------------------------------------------------------------
// B-1371 — cursor rusak GET /access/users → 400
// ---------------------------------------------------------------------------

func TestB1371ListUsersCursorRusak(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)

	// Kontrol: tanpa cursor → 200.
	res, _ := client.do(http.MethodGet, "/api/admin/access/users", nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("kontrol daftar pengguna: status %d, mau 200", res.StatusCode)
	}
	// Cursor rusak adalah kesalahan pemanggil → 400.
	res, body := client.do(http.MethodGet, "/api/admin/access/users?cursor=rusak-total-bukan-kursor", nil, false)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("cursor pengguna rusak: status %d, mau 400 (body %s)", res.StatusCode, body)
	}
}

// ---------------------------------------------------------------------------
// B-1372 — cursor rusak GET /access/api-keys → 400
// ---------------------------------------------------------------------------

func TestB1372ListAPIKeysCursorRusak(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)

	// Kontrol: tanpa cursor → 200.
	res, _ := client.do(http.MethodGet, "/api/admin/access/api-keys", nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("kontrol daftar kunci: status %d, mau 200", res.StatusCode)
	}
	// Cursor sampah total → 400, bukan 500.
	res, body := client.do(http.MethodGet, "/api/admin/access/api-keys?cursor=rusak-total", nil, false)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("cursor kunci rusak total: status %d, mau 400 (body %s)", res.StatusCode, body)
	}
	// Cursor sebagian (ada pemisah, waktu tidak terbaca) → sama-sama 400.
	res, body = client.do(http.MethodGet, "/api/admin/access/api-keys?cursor=bukan-waktu%7Cabc", nil, false)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("cursor kunci sebagian: status %d, mau 400 (body %s)", res.StatusCode, body)
	}
}

// ---------------------------------------------------------------------------
// B-1373 — cursor rusak GET /automation/webhooks/{id}/deliveries → 400
// ---------------------------------------------------------------------------

func buatWebhookUjiB1373(t *testing.T, client *adminClient) string {
	t.Helper()
	res, body := client.do(http.MethodPost, "/api/admin/automation/webhooks", map[string]any{
		"name":   "webhook-b1373",
		"url":    "https://example.com/hooks",
		"events": []string{"api_key.created"},
		"secret": "rahasia-uji-b1373",
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat webhook uji: status %d (body %s)", res.StatusCode, body)
	}
	var dto struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(body, &dto); err != nil || dto.ID == "" {
		t.Fatalf("urai webhook uji: err=%v body=%s", err, body)
	}
	return dto.ID
}

func TestB1373ListDeliveriesCursorRusak(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)
	id := buatWebhookUjiB1373(t, client)

	// Kontrol: tanpa cursor → 200.
	res, _ := client.do(http.MethodGet, "/api/admin/automation/webhooks/"+id+"/deliveries", nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("kontrol daftar delivery: status %d, mau 200", res.StatusCode)
	}
	// Cursor rusak → 400 (repo sudah ketat sejak B-1334; sentinelnya
	// wajib diterjemahkan mapRepoError).
	res, body := client.do(http.MethodGet, "/api/admin/automation/webhooks/"+id+"/deliveries?cursor=abc", nil, false)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("cursor delivery rusak: status %d, mau 400 (body %s)", res.StatusCode, body)
	}
}
