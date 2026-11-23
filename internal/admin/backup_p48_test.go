package admin

// Test Putaran Bersih #48: kelengkapan dump pada jalur restore.
//
// Bukti live yang dikunci di sini: dump pg_dump yang terpotong RAPI di
// batas pernyataan (berakhir tepat sesudah blok COPY schema_migrations,
// tanpa penanda selesai) diterima pohon lama sebagai restore BERHASIL
// (HTTP 200) dan database hasil restore kehilangan seluruh data
// tabel-tabel sesudah titik potong — termasuk tabel users yang kosong.
// Pemindai isi tidak menangkapnya (tidak ada konstruksi tak berujung),
// psql tidak menangkapnya (semua pernyataan yang tersisa sah), dan
// pemeriksaan ledger tidak menangkapnya (schema_migrations berada di
// tengah urutan COPY). Satu-satunya penanda kelengkapan di format dump
// adalah baris penutup pg_dump; jalur restore kini mensyaratkannya.

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPeriksaPenandaSelesaiDump(t *testing.T) {
	tulis := func(t *testing.T, isi string) string {
		t.Helper()
		path := filepath.Join(t.TempDir(), "dump.sql")
		if err := os.WriteFile(path, []byte(isi), 0o600); err != nil {
			t.Fatalf("menulis dump uji: %v", err)
		}
		return path
	}

	utuh := "-- PostgreSQL database dump\n" +
		"CREATE TABLE public.t (a text);\n" +
		"COPY public.t (a) FROM stdin;\n1\n\\.\n" +
		"--\n-- PostgreSQL database dump complete\n--\n" +
		"\\unrestrict KunciAcak123456\n"

	t.Run("dump utuh dengan penanda dan unrestrict", func(t *testing.T) {
		if err := periksaPenandaSelesaiDump(tulis(t, utuh)); err != nil {
			t.Fatalf("periksaPenandaSelesaiDump = %v, mau nil", err)
		}
	})

	t.Run("dump utuh CRLF", func(t *testing.T) {
		isi := strings.ReplaceAll(utuh, "\n", "\r\n")
		if err := periksaPenandaSelesaiDump(tulis(t, isi)); err != nil {
			t.Fatalf("periksaPenandaSelesaiDump = %v, mau nil", err)
		}
	})

	t.Run("terpotong rapi di batas pernyataan", func(t *testing.T) {
		isi := "-- PostgreSQL database dump\n" +
			"CREATE TABLE public.t (a text);\n" +
			"COPY public.t (a) FROM stdin;\n1\n\\.\n"
		err := periksaPenandaSelesaiDump(tulis(t, isi))
		if !errors.Is(err, errDumpTerpotong) {
			t.Fatalf("periksaPenandaSelesaiDump = %v, mau errDumpTerpotong", err)
		}
	})

	t.Run("penanda hanya di awal berkas besar", func(t *testing.T) {
		// Penanda yang muncul jauh dari ekor tidak membuktikan utuh:
		// di sini ia diikuti bantalan komentar yang mendorongnya keluar
		// jendela ekor.
		isi := "-- PostgreSQL database dump complete\n" +
			"-- " + strings.Repeat("x", jendelaEkorDump) + "\n" +
			"CREATE TABLE public.t (a text);\n"
		err := periksaPenandaSelesaiDump(tulis(t, isi))
		if !errors.Is(err, errDumpTerpotong) {
			t.Fatalf("periksaPenandaSelesaiDump = %v, mau errDumpTerpotong", err)
		}
	})

	t.Run("berkas kosong", func(t *testing.T) {
		err := periksaPenandaSelesaiDump(tulis(t, ""))
		if !errors.Is(err, errDumpTerpotong) {
			t.Fatalf("periksaPenandaSelesaiDump = %v, mau errDumpTerpotong", err)
		}
	})
}

// TestRestoreDumpTerpotongRapiDitolak adalah pengunci integrasi bukti
// live Putaran #48: dump ekspor sungguhan yang dipotong rapi tepat
// sesudah blok COPY schema_migrations (persis konstruksi bukti live)
// wajib ditolak 400 invalid_file dengan produksi utuh. Pada pohon
// sebelum perbaikan, restore yang sama menjawab 200 dan mengosongkan
// tabel users/sessions/webhooks di database hasil restore.
func TestRestoreDumpTerpotongRapiDitolak(t *testing.T) {
	env := siapkanLingkunganRestore(t)
	env.tanamPenanda("ASLI")

	// Ambil dump utuh lewat jalur ekspor produk.
	req := httptest.NewRequest(http.MethodPost, "/api/admin/system/backup/export?format=sql", nil)
	recExp := httptest.NewRecorder()
	env.handler.exportDatabaseSQL(recExp, req)
	if recExp.Code != http.StatusOK {
		t.Fatalf("ekspor status = %d. body: %s", recExp.Code, recExp.Body.String())
	}
	dump := recExp.Body.String()
	if !strings.Contains(dump, barisPenandaSelesaiDump) {
		t.Fatalf("dump ekspor tidak memuat penanda selesai — premis test gugur")
	}

	// Potong rapi: akhiri tepat sesudah blok COPY schema_migrations.
	idx := strings.Index(dump, "COPY public.schema_migrations ")
	if idx < 0 {
		t.Fatalf("COPY schema_migrations tidak ditemukan di dump ekspor")
	}
	penutup := strings.Index(dump[idx:], "\n\\.\n")
	if penutup < 0 {
		t.Fatalf("penutup blok COPY schema_migrations tidak ditemukan")
	}
	potong := dump[:idx+penutup+len("\n\\.\n")]
	if strings.Contains(potong, barisPenandaSelesaiDump) {
		t.Fatalf("dump terpotong masih memuat penanda selesai — konstruksi test salah")
	}

	rec := env.panggilRestore("terpotong-rapi.sql", []byte(potong))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, mau 400. body: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "invalid_file") {
		t.Errorf("body tidak memuat kode invalid_file: %s", rec.Body.String())
	}
	if isi := env.isiPenanda(env.namaDB); len(isi) != 1 || isi[0] != "ASLI" {
		t.Errorf("penanda produksi berubah: %v", isi)
	}
}
