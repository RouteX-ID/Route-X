package admin

// Spek pengunci B-1312/B-1313 (Putaran Bersih Logika #34, K34-07/K34-08).
//
// Pemindai dump restore (backup_sql.go) semula membatasi buffer pernyataan
// pada batasStmtPindai dengan asumsi "kepala COPY dari pg_dump selalu
// pendek". Untuk tabel lebar asumsi itu runtuh dua arah:
//
//   - B-1312: COPY ... FROM/TO PROGRAM yang kepalanya melewati batas
//     tidak pernah diperiksa — bypass kontrol keamanan B-045, karena
//     pindaiDumpSQL adalah satu-satunya gerbang isi sebelum psql.
//   - B-1313: COPY ... FROM stdin yang sah berkepala panjang tidak
//     memasang pendingCopy, sehingga data COPY-nya ditolak sebagai
//     meta-command — restore cadangan sah untuk tabel lebar gagal.
//
// Tes di sini mengunci: kepala panjang dinilai dari aliran token
// kerangka pernyataan (kata pertama COPY + urutan FROM/TO PROGRAM,
// atau FROM stdin di ekor), dan perilaku kepala pendek tidak berubah.

import (
	"errors"
	"fmt"
	"strings"
	"testing"
)

// kepalaCopyPanjangB1312 merakit kepala pernyataan COPY dengan daftar
// kolom yang total panjangnya melewati batasStmtPindai, tanpa karakter
// yang mengubah keadaan leksikal pemindai (tanpa kutip/komentar).
func kepalaCopyPanjangB1312(t *testing.T, ekor string) string {
	t.Helper()
	var sb strings.Builder
	sb.WriteString("COPY public.tabel_lebar (")
	for i := 0; sb.Len() < batasStmtPindai+512; i++ {
		fmt.Fprintf(&sb, "kolom_%04d, ", i)
	}
	s := strings.TrimSuffix(sb.String(), ", ") + ") " + ekor
	if len(s) <= batasStmtPindai {
		t.Fatalf("rakitan kepala hanya %d byte, belum melewati batas %d", len(s), batasStmtPindai)
	}
	return s
}

func TestB1312CopyProgramKepalaPanjangDitolak(t *testing.T) {
	for _, ekor := range []string{"FROM PROGRAM 'id';", "TO PROGRAM 'id';"} {
		isi := kepalaCopyPanjangB1312(t, ekor) + "\n"
		err := pindaiDumpSQL(strings.NewReader(isi))
		if !errors.Is(err, errDumpMetaCommand) {
			t.Fatalf("pindaiDumpSQL(COPY PROGRAM berkepala %d byte, %s) = %v, mau errDumpMetaCommand", len(isi), ekor, err)
		}
	}
}

func TestB1313CopyStdinKepalaPanjangDiterima(t *testing.T) {
	isi := kepalaCopyPanjangB1312(t, "FROM stdin;") + "\n" +
		"1\tdata-baris-pertama\n" +
		"2\tdata\\dengan-backslash\n" +
		"\\.\n"
	err := pindaiDumpSQL(strings.NewReader(isi))
	if err != nil {
		t.Fatalf("pindaiDumpSQL(COPY FROM stdin sah berkepala panjang) = %v, mau nil", err)
	}
}

// Kontrol dua arah: bentuk pendek dari kedua kasus berperilaku persis
// seperti sebelum perbaikan (PROGRAM ditolak, stdin diterima).
func TestB1312KontrolKepalaPendek(t *testing.T) {
	if err := pindaiDumpSQL(strings.NewReader("COPY t (a) FROM PROGRAM 'id';\n")); !errors.Is(err, errDumpMetaCommand) {
		t.Fatalf("kontrol pendek PROGRAM: err = %v, mau errDumpMetaCommand", err)
	}
	if err := pindaiDumpSQL(strings.NewReader("COPY t (a) TO PROGRAM 'id';\n")); !errors.Is(err, errDumpMetaCommand) {
		t.Fatalf("kontrol pendek TO PROGRAM: err = %v, mau errDumpMetaCommand", err)
	}
	if err := pindaiDumpSQL(strings.NewReader("COPY t (a) FROM stdin;\n1\tx\n\\.\n")); err != nil {
		t.Fatalf("kontrol pendek stdin: err = %v, mau nil", err)
	}
}

// Jaga arah sebaliknya: pernyataan panjang yang BUKAN COPY tidak boleh
// ditolak hanya karena daftar kolomnya memuat kata "program" — penilaian
// aliran token hanya berlaku untuk pernyataan yang diawali COPY.
func TestB1312PernyataanPanjangBukanCopyLolos(t *testing.T) {
	var sb strings.Builder
	sb.WriteString("INSERT INTO public.tabel_lebar (program, ")
	for i := 0; sb.Len() < batasStmtPindai+512; i++ {
		fmt.Fprintf(&sb, "kolom_%04d, ", i)
	}
	isi := strings.TrimSuffix(sb.String(), ", ") + ") VALUES (1, 2);\n"
	if err := pindaiDumpSQL(strings.NewReader(isi)); err != nil {
		t.Fatalf("pindaiDumpSQL(INSERT panjang bukan COPY) = %v, mau nil", err)
	}
}

// Jaga: COPY berkepala panjang ke berkas biasa (bukan PROGRAM, bukan
// stdin) tetap lolos — hanya dua bentuk yang menjadi urusan pemindai.
func TestB1312CopyBerkasKepalaPanjangLolos(t *testing.T) {
	isi := kepalaCopyPanjangB1312(t, "FROM '/tmp/data.csv';") + "\n"
	if err := pindaiDumpSQL(strings.NewReader(isi)); err != nil {
		t.Fatalf("pindaiDumpSQL(COPY FROM berkas berkepala panjang) = %v, mau nil", err)
	}
}
