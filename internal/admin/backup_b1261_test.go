package admin

// Test regresi B-1261: berkas cadangan RUSAK harus terjawab 400
// (kelas berkas tidak sah), bukan 500 internal_error.
//
// Bukti kampanye (drill G-1): berkas acak → 400 benar, SQL asing →
// 400 incompatible_backup benar, tetapi berkas backup TERPOTONG →
// 500 karena galat baca gzip (unexpected EOF) di spoolDumpUnggahan
// diteruskan mentah ke pemetaan InternalError. Kini galat baca dari
// sumber dibungkus errDumpKosong oleh salinDumpTerbatas dan handler
// menjawab 400 invalid_file; kegagalan tetap fail-safe (produksi
// tidak berubah sama sekali).

import (
	"bytes"
	"compress/gzip"
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// gzipUji memampatkan isi menjadi arsip gzip utuh.
func gzipUji(t *testing.T, isi []byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	gw := gzip.NewWriter(&buf)
	if _, err := gw.Write(isi); err != nil {
		t.Fatalf("menulis gzip uji: %v", err)
	}
	if err := gw.Close(); err != nil {
		t.Fatalf("menutup gzip uji: %v", err)
	}
	return buf.Bytes()
}

// TestRestoreGzipTerpotongDitolak400: arsip gzip yang dipotong di
// tengah aliran deflate wajib 400 invalid_file — bukan 500 — dan
// produksi tidak tersentuh.
func TestRestoreGzipTerpotongDitolak400(t *testing.T) {
	env := siapkanLingkunganRestore(t)
	env.tanamPenanda("ASLI")

	dump := strings.Repeat("-- baris dump pengisi\n", 200) +
		"CREATE TABLE penanda (isi text);\nINSERT INTO penanda VALUES ('BACKUP');\n"
	utuh := gzipUji(t, []byte(dump))
	terpotong := utuh[:len(utuh)*2/5]

	rec := env.panggilRestore("terpotong.sql.gz", terpotong)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, mau 400 (bukan 500). body: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "invalid_file") {
		t.Errorf("body tidak memuat kode invalid_file: %s", rec.Body.String())
	}
	if isi := env.isiPenanda(env.namaDB); len(isi) != 1 || isi[0] != "ASLI" {
		t.Errorf("produksi berubah oleh berkas terpotong: penanda = %v, mau [ASLI]", isi)
	}
}

// TestRestoreGzipChecksumRusakDitolak400: arsip yang badannya utuh
// tetapi CRC32 di trailer-nya rusak wajib 400 invalid_file juga —
// bentuk kerusakan kedua, terdeteksi di akhir aliran baca.
func TestRestoreGzipChecksumRusakDitolak400(t *testing.T) {
	env := siapkanLingkunganRestore(t)
	env.tanamPenanda("ASLI")

	rusak := gzipUji(t, []byte("CREATE TABLE penanda (isi text);\nINSERT INTO penanda VALUES ('BACKUP');\n"))
	// Trailer gzip = CRC32 (4 byte) + ISIZE (4 byte) di akhir arsip.
	rusak[len(rusak)-8] ^= 0xFF

	rec := env.panggilRestore("checksum-rusak.sql.gz", rusak)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, mau 400 (bukan 500). body: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "invalid_file") {
		t.Errorf("body tidak memuat kode invalid_file: %s", rec.Body.String())
	}
	if isi := env.isiPenanda(env.namaDB); len(isi) != 1 || isi[0] != "ASLI" {
		t.Errorf("produksi berubah oleh berkas rusak: penanda = %v, mau [ASLI]", isi)
	}
}

// TestRestoreGzipSahBerhasil: pasangan positif — arsip gzip SAH dari
// ekspor handler tetap ter-restore 200 dan mengembalikan keadaan
// backup (pengunci bahwa pemetaan 400 baru tidak menelan berkas sah).
func TestRestoreGzipSahBerhasil(t *testing.T) {
	env := siapkanLingkunganRestore(t)
	env.tanamPenanda("AWAL")

	req := httptest.NewRequest(http.MethodPost, "/api/admin/system/backup/export?format=sql.gz", nil)
	recExp := httptest.NewRecorder()
	env.handler.exportDatabaseSQL(recExp, req)
	if recExp.Code != http.StatusOK {
		t.Fatalf("ekspor gzip status = %d. body: %s", recExp.Code, recExp.Body.String())
	}
	arsip := recExp.Body.Bytes()
	if len(arsip) < 2 || arsip[0] != 0x1f || arsip[1] != 0x8b {
		t.Fatalf("hasil ekspor bukan aliran gzip")
	}

	if _, err := env.pool.Exec(context.Background(), `INSERT INTO penanda VALUES ('SESUDAH_BACKUP')`); err != nil {
		t.Fatalf("mengubah penanda: %v", err)
	}

	rec := env.panggilRestore("routex_backup.sql.gz", arsip)
	if rec.Code != http.StatusOK {
		t.Fatalf("restore gzip sah status = %d. body: %s", rec.Code, rec.Body.String())
	}
	if isi := env.isiPenanda(env.namaDB); len(isi) != 1 || isi[0] != "AWAL" {
		t.Errorf("penanda produksi = %v, mau [AWAL]", isi)
	}
}

// --- Unit salinDumpTerbatas (tanpa database) ---

// pembacaMeledak mengembalikan sebagian isi lalu galat non-EOF.
type pembacaMeledak struct {
	sisa  []byte
	galat error
}

func (p *pembacaMeledak) Read(b []byte) (int, error) {
	if len(p.sisa) == 0 {
		return 0, p.galat
	}
	n := copy(b, p.sisa)
	p.sisa = p.sisa[n:]
	return n, nil
}

// penulisMeledak selalu gagal menulis.
type penulisMeledak struct{ galat error }

func (p *penulisMeledak) Write(b []byte) (int, error) { return 0, p.galat }

// TestSalinDumpTerbatasKlasifikasiGalat: galat BACA dibungkus
// errDumpKosong (→ 400), galat TULIS diteruskan mentah (→ 500), dan
// aliran sehat tersalin utuh.
func TestSalinDumpTerbatasKlasifikasiGalat(t *testing.T) {
	errBaca := errors.New("unexpected EOF")
	src := &pembacaMeledak{sisa: []byte("sebagian isi"), galat: errBaca}
	if _, err := salinDumpTerbatas(io.Discard, src); !errors.Is(err, errDumpKosong) {
		t.Errorf("galat baca tidak dibungkus errDumpKosong: %v", err)
	}

	errTulis := errors.New("disk penuh")
	src2 := &pembacaMeledak{sisa: []byte("isi"), galat: io.EOF}
	if _, err := salinDumpTerbatas(&penulisMeledak{galat: errTulis}, src2); !errors.Is(err, errTulis) || errors.Is(err, errDumpKosong) {
		t.Errorf("galat tulis harus diteruskan mentah: %v", err)
	}

	var dst bytes.Buffer
	n, err := salinDumpTerbatas(&dst, strings.NewReader("dump sehat"))
	if err != nil || n != int64(len("dump sehat")) || dst.String() != "dump sehat" {
		t.Errorf("salinan sehat salah: n=%d err=%v isi=%q", n, err, dst.String())
	}
}
