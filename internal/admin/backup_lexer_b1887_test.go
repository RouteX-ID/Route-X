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
	}
	for _, d := range sah {
		if err := pindaiDumpSQL(strings.NewReader(d)); err != nil {
			t.Fatalf("dump sah harus lolos: %q err=%v", d, err)
		}
	}
}
