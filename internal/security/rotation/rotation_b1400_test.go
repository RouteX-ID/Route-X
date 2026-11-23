package rotation_test

// Spek pengunci B-1400 (K37-34): baris integrations TANPA kredensial (credential_ciphertext
// dan encryption_key_id sama-sama NULL — bentuk sah menurut constraint
// migrasi 0008: ketiganya NULL bersama atau terisi bersama) tidak boleh
// membatalkan seluruh rotasi. Audit sebaran key id di rotateTableInTx
// memperlakukan NULL sebagai kunci asing.

import (
	"bytes"
	"context"
	"encoding/base64"
	"testing"

	"github.com/NexGen-X/Route-X/internal/security/rotation"
)

func TestB1400RotasiIntegrationsTanpaKredensial(t *testing.T) {
	ctx := context.Background()
	pool := newTestPool(ctx, t)
	lamaB64 := base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{0x55}, 32))
	baruB64 := base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{0x66}, 32))

	if _, err := pool.Exec(ctx, `
		insert into integrations (kind, name) values ('cloudflare', 'pb37wd-tanpa-kredensial')`); err != nil {
		t.Fatalf("insert integrations tanpa kredensial: %v", err)
	}

	rot, err := rotation.NewRotator(rotation.Config{DB: pool, OldKey: lamaB64, NewKey: baruB64})
	if err != nil {
		t.Fatalf("NewRotator: %v", err)
	}
	res, err := rot.Execute(ctx)
	if err != nil {
		t.Fatalf("Execute dengan integrations NULL = %v, mau nil (baris tanpa ciphertext bukan kunci asing)", err)
	}
	ketemu := false
	for _, tb := range res.Tables {
		if tb.TableName == "integrations" {
			ketemu = true
			if tb.Rotated != 0 || tb.SudahBaru != 0 {
				t.Errorf("integrations Rotated=%d SudahBaru=%d, mau 0/0", tb.Rotated, tb.SudahBaru)
			}
		}
	}
	if !ketemu {
		t.Fatalf("tabel integrations tidak ada di hasil: %+v", res.Tables)
	}
}
