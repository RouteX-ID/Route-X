package rotation_test

// Uji pengunci Batch 2 Putaran #33 — Unit E (rotasi):
//
//   - B-1296: tabel integrations memuat credential_ciphertext +
//     encryption_key_id dengan pola enkripsi yang sama dengan tabel
//     lain (migrasi 0008, indeks per key id disiapkan untuk rotasi),
//     tetapi Rotator tidak memasukkannya ke daftar tabel — Execute
//     melaporkan sukses penuh sementara barisnya tertinggal pada
//     kunci lama dan klaim CLI "seluruh data terenkripsi diperbarui"
//     menjadi tidak benar. Tabel ini kini masuk cakupan rotasi
//     dengan konvensi AAD per baris proyek (CredentialAAD(id)),
//     persis preseden provider_oauth_sessions (V-EO-13).
//   - B-1302: baris settings cli:config:* yang SUDAH memakai kunci
//     baru dilewati rotateSettingsInTx tanpa dihitung sebagai
//     SudahBaru, sehingga laporan rotasi untuk settings.encrypted
//     selalu mengklaim 0 baris sudah-baru. Baris itu kini terhitung.

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"testing"

	"github.com/NexGen-X/Route-X/internal/security"
	"github.com/NexGen-X/Route-X/internal/security/rotation"
)

func kunciB1296(t *testing.T, b byte) (string, *security.Cipher) {
	t.Helper()
	mentah := bytes.Repeat([]byte{b}, 32)
	c, err := security.NewCipher(mentah)
	if err != nil {
		t.Fatalf("NewCipher: %v", err)
	}
	return base64.StdEncoding.EncodeToString(mentah), c
}

func TestB1296RotasiMencakupIntegrations(t *testing.T) {
	ctx := context.Background()
	pool := newTestPool(ctx, t)
	lamaB64, cipherLama := kunciB1296(t, 0x11)
	baruB64, cipherBaru := kunciB1296(t, 0x22)

	var id string
	if err := pool.QueryRow(ctx, `
		insert into integrations (kind, name) values ('cloudflare', 'b1296') returning id::text`).Scan(&id); err != nil {
		t.Fatalf("insert integrations: %v", err)
	}
	ct, err := cipherLama.Encrypt([]byte("token-integrasi-rahasia"), security.CredentialAAD(id))
	if err != nil {
		t.Fatalf("Encrypt: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		update integrations set credential_ciphertext = $1, encryption_key_id = $2, masked_hint = 'cf_****1234' where id = $3`,
		ct, cipherLama.KeyID(), id); err != nil {
		t.Fatalf("update integrations: %v", err)
	}

	rot, err := rotation.NewRotator(rotation.Config{DB: pool, OldKey: lamaB64, NewKey: baruB64})
	if err != nil {
		t.Fatalf("NewRotator: %v", err)
	}
	res, err := rot.Execute(ctx)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}

	// Tabel integrations kini muncul di laporan hasil.
	ketemu := false
	for _, tb := range res.Tables {
		if tb.TableName == "integrations" {
			ketemu = true
			if tb.Rotated != 1 {
				t.Errorf("integrations Rotated = %d, mau 1", tb.Rotated)
			}
		}
	}
	if !ketemu {
		t.Fatalf("tabel integrations tidak ada di hasil rotasi: %+v", res.Tables)
	}

	// Barisnya benar-benar berpindah ke kunci baru dan terdekripsi.
	var keyID, ctSesudah string
	if err := pool.QueryRow(ctx, `select encryption_key_id, credential_ciphertext from integrations where id = $1`, id).Scan(&keyID, &ctSesudah); err != nil {
		t.Fatalf("baca ulang integrations: %v", err)
	}
	if keyID != cipherBaru.KeyID() {
		t.Fatalf("integrations masih berkunci %q, bukan kunci baru %q", keyID, cipherBaru.KeyID())
	}
	plain, err := cipherBaru.Decrypt(ctSesudah, security.CredentialAAD(id))
	if err != nil {
		t.Fatalf("ciphertext integrations tidak terdekripsi kunci baru: %v", err)
	}
	if string(plain) != "token-integrasi-rahasia" {
		t.Errorf("plaintext = %q, mau token-integrasi-rahasia", plain)
	}
}

func TestB1302SettingsSudahBaruTerhitung(t *testing.T) {
	ctx := context.Background()
	pool := newTestPool(ctx, t)
	lamaB64, _ := kunciB1296(t, 0x33)
	baruB64, cipherBaru := kunciB1296(t, 0x44)

	ct, err := cipherBaru.Encrypt([]byte("GANTI_kunci_sudah_baru"), security.CLIToolAAD("codex"))
	if err != nil {
		t.Fatalf("Encrypt: %v", err)
	}
	nilai, _ := json.Marshal(map[string]string{"api_key_enc": ct})
	if _, err := pool.Exec(ctx, `
		insert into settings (key, value) values ('cli:config:codex', $1)`, nilai); err != nil {
		t.Fatalf("insert settings: %v", err)
	}

	rot, err := rotation.NewRotator(rotation.Config{DB: pool, OldKey: lamaB64, NewKey: baruB64})
	if err != nil {
		t.Fatalf("NewRotator: %v", err)
	}
	res, err := rot.Execute(ctx)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	for _, tb := range res.Tables {
		if tb.TableName == "settings.encrypted" {
			if tb.SudahBaru != 1 {
				t.Errorf("settings.encrypted SudahBaru = %d, mau 1 (satu baris memang sudah berkunci baru)", tb.SudahBaru)
			}
			return
		}
	}
	t.Fatalf("tabel settings.encrypted tidak ada di hasil: %+v", res.Tables)
}
