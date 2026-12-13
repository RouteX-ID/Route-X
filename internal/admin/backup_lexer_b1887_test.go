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
