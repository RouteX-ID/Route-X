package admin

import (
	"errors"
	"strings"
	"testing"
)

// B-1887: string E'...' dengan escape backslash tidak boleh mendesinkron
// pemindai dari psql.
func TestPindaiDumpStringEscapeB1887(t *testing.T) {
	jahat := []string{
		"INSERT INTO t VALUES (E'\\''); COPY public.t FROM PROGRAM 'id';\n",
		"INSERT INTO t VALUES (E'\\\\'); COPY public.t FROM PROGRAM 'id';\n",
		"INSERT INTO t VALUES (e'\\'x'); COPY public.t TO PROGRAM 'id';\n",
		// Pra-eksis B-1887 (review Neon #112): bytePrev basi sesudah
		// newline/komentar membuat E'...' masuk string biasa.
		"SELECT CASE WHEN true THEN/*c*/E'\\''; COPY public.t FROM PROGRAM 'id'; --'\n",
		"SELECT CASE WHEN true THEN\nE'\\''; COPY public.t FROM PROGRAM 'id'; --'\n",
		"SELECT CASE WHEN true THEN--x\nE'\\''; COPY public.t FROM PROGRAM 'id'; --'\n",
	}
	for _, d := range jahat {
		if err := pindaiDumpSQL(strings.NewReader(d)); !errors.Is(err, errDumpMetaCommand) {
			t.Fatalf("dump jahat harus ditolak: %q err=%v", d, err)
		}
	}
	sah := []string{
		"INSERT INTO t VALUES (E'baris\\nbaru');\nSELECT 1;\n",
		"INSERT INTO t VALUES (E'it''s');\nSELECT 1;\n",
		"INSERT INTO t VALUES ('biasa');\nSELECT 1;\n",
	}
	for _, d := range sah {
		if err := pindaiDumpSQL(strings.NewReader(d)); err != nil {
			t.Fatalf("dump sah harus lolos: %q err=%v", d, err)
		}
	}
}

// B-1905: SET standard_conforming_strings mati ditolak; on lolos;
// kemunculan di dalam string/komentar tidak memicu.
func TestPindaiDumpSCSOffB1905(t *testing.T) {
	ditolak := []string{
		"SET standard_conforming_strings = off;\nSELECT 1;\n",
		"set standard_conforming_strings = 'off';\n",
		"SET LOCAL standard_conforming_strings TO false;\n",
		"SET /*x*/ standard_conforming_strings=0;\n",
		"SET standard_conforming_strings = OFF",
		"SET standard_conforming_strings = no;\n",
		"SELECT pg_catalog.set_config('standard_conforming_strings', 'off', false);\n",
		"SET" + strings.Repeat(" ", 9000) + "standard_conforming_strings = off;\n",
		// W-2 review Neon PR #110: 4 vektor bypass.
		"SET standard_conforming_strings = E'off';\n",
		"SELECT set_config('standard_conforming_strings', E'off', false);\n",
		"SET standard_conforming_strings = f;\n",
		"SET standard_conforming_strings = 'n';\n",
		"SET standard_conforming_strings = of;\n",
		"SET standard_conforming_strings = fa;\n",
		"SELECT pg_catalog.set_config('standard_conforming_strings', 'f', false);\n",
		"SELECT 1,2,3,4,5,6,7,8,9,10,11, pg_catalog.set_config('standard_conforming_strings', 'off', false);\n",
		"SELECT pg_catalog.set_config($$standard_conforming_strings$$, $$off$$, false);\n",
		"SELECT set_config('standard_conforming_strings', E'\\off', false);\n",
		"RESET standard_conforming_strings;\n",
		"SET standard_conforming_strings = DEFAULT;\n",
		"SELECT set_config('standard_conforming_' || 'strings', 'off', false);\n",
		"SELECT \"set_config\"('standard_conforming_strings', 'off', false);\n",
		// W-2b review Neon #112: escape E'...' argumen pertama +
		// identifier U&"...".
		"SELECT pg_catalog.set_config(E'\\x73tandard_conforming_strings', 'off', false);\n",
		"SELECT pg_catalog.set_config(E'\\163tandard_conforming_strings', 'off', false);\n",
		"SELECT pg_catalog.set_config(E'\\u0073tandard_conforming_strings', 'off', false);\n",
		"SET U&\"standard_conforming_strings\" = off;\n",
		"SET U&\"\\0073tandard_conforming_strings\" = off;\n",
		"SELECT pg_catalog.U&\"\\0073et_config\"('standard_conforming_strings', 'off', false);\n",
		"RESET U&\"standard_conforming_strings\";\n",
		"SET LOCAL U&\"standard_conforming_strings\" = off;\n",
		// W-2c review Neon #113: klausa UESCAPE sesudah U&"...".
		"SELECT pg_catalog.U&\"#0073et_config\" UESCAPE '#' ('standard_conforming_strings', 'off', false);\n",
		"SELECT pg_catalog.U&\"set_config\" UESCAPE '!' ('standard_conforming_strings', 'off', false);\n",
		"SELECT pg_catalog.u&\"!0073et_config\" uescape '!' ('standard_conforming_strings', 'off', false);\n",
		"SET U&\"#0073tandard_conforming_strings\" UESCAPE '#' = off;\n",
		"SELECT U&\"set_config\" UESCAPE '!' ('standard_conforming_strings', 'off', false);\n",
		// W-2d review Neon #114: UESCAPE huruf kecil 'g'..'z' sah dan
		// case-sensitive; ToUpper lama membuatnya lolos semua jalur.
		"SELECT pg_catalog.U&\"z0073et_config\" UESCAPE 'z' ('standard_conforming_strings', 'off', false);\n",
		"SET U&\"z0073tandard_conforming_strings\" UESCAPE 'z' = off;\n",
		"SET LOCAL U&\"x0073tandard_conforming_strings\" UESCAPE 'x' TO 'off';\n",
		"RESET U&\"z0073tandard_conforming_strings\" UESCAPE 'z';\n",
		"SELECT pg_catalog.U&\"z0073et_config\" UESCAPE $$z$$ ('standard_conforming_strings', 'off', false);\n",
		"SELECT pg_catalog.U&\"z0073et_config\" UESCAPE E'\\z' ('standard_conforming_strings', 'off', false);\n",
		// Isi U&"..." >64 byte: fallback fail-closed tetap menolak.
		"SELECT pg_catalog.U&\"#+000073#+000065#+000074#+00005f#+000063#+00006f#+00006e#+000066#+000069#+000067\" UESCAPE '#' ('standard_conforming_strings', 'off', false);\n",
		// FP-3: U&"..." berurutan tidak boleh saling menimpa token.
		"SELECT set_config(U&\"a\" || U&\"b\", 'off', false);\n",
		// Komentar blok bersarang (Neon #113/#114): */ pertama hanya
		// menutup sarang dalam; COPY PROGRAM sesudah */ kedua nyata.
		"/* /* */ ' */ ; COPY public.t FROM PROGRAM 'id'; --'\n",
	}
	for _, d := range ditolak {
		if err := pindaiDumpSQL(strings.NewReader(d)); !errors.Is(err, errDumpMetaCommand) {
			t.Fatalf("SCS mati harus ditolak: %q err=%v", d, err)
		}
	}
	sah := []string{
		"SET standard_conforming_strings = on;\nSELECT 1;\n",
		"SET standard_conforming_strings = 'on';\n",
		"INSERT INTO t VALUES ('SET standard_conforming_strings = off');\n",
		"-- SET standard_conforming_strings = off\nSELECT 1;\n",
		"/* SET standard_conforming_strings = off */ SELECT 1;\n",
		"UPDATE t SET standard_conforming_strings = 'off';\n",
		"SELECT pg_catalog.set_config('search_path', '', false);\n",
		// W-2: false positive INSERT + nilai hidup eksplisit lolos.
		"INSERT INTO t VALUES ('set_config', 'standard_conforming_strings', 'off');\n",
		"SET standard_conforming_strings = E'on';\n",
		"SELECT set_config('standard_conforming_strings', 'on', false);\n",
		"SELECT set_config($$standard_conforming_strings$$, $$on$$, false);\n",
		// W-2b: nilai hidup + U&"..." bukan pemanggilan tidak false positive.
		"SET U&\"standard_conforming_strings\" = on;\n",
		"CREATE TABLE U&\"tabel\" (id int);\n",
		"SELECT U&\"kolom\" FROM t;\n",
		// FP-1 review Neon #113: U&"..." >= 2 kolom/argumen lolos.
		"CREATE TABLE U&\"tabel\" (id int, nama text);\n",
		"INSERT INTO U&\"tabel\" (id, nama) VALUES (1, 'a');\n",
		"COPY U&\"tabel\" (id, nama) FROM stdin;\n1\ta\n\\.\n",
		"CREATE INDEX idx ON U&\"tabel\" (id, nama);\n",
		"SELECT U&\"my_func\"(1, 2);\n",
		"SET U&\"search_path\" = 'public';\n",
		"CREATE TABLE U&\"tabel\" UESCAPE '!' (id int, nama text);\n",
		"SELECT U&\"set_config\" UESCAPE '!' ('standard_conforming_strings', 'on', false);\n",
		"SELECT set_config('standard_conforming_strings', E'on', false);\n",
		// FP-2 review Neon #114: huruf besar pasangan escape kecil di
		// dalam identifier sah bukan awal urutan escape.
		"CREATE TABLE U&\"TabelZ\" UESCAPE 'z' (id int, nama text);\n",
		"SELECT U&\"FuncG\" UESCAPE 'g' (1, 2);\n",
		// FP-3: uescape sebagai nama kolom sesudah . / + bukan klausa.
		"SELECT U&\"tabel\".uescape FROM U&\"tabel\";\n",
		"SELECT U&\"kolom\" + uescape FROM t;\n",
		"SELECT U&\"kolom\" U&\"alias\" FROM t;\n",
		// Komentar blok bersarang sah: isi sarang tetap komentar.
		"/* /* dalam */ masih komentar */ SELECT 1;\n",
		"SELECT /* /* x */ y */ 1;\n",
	}
	for _, d := range sah {
		if err := pindaiDumpSQL(strings.NewReader(d)); err != nil {
			t.Fatalf("dump sah harus lolos: %q err=%v", d, err)
		}
	}
}
