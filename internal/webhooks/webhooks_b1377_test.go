package webhooks

// Spek pengunci B-1377 (Putaran Bersih Logika #37, K37-11): penolakan
// batas ukuran field webhook (B-1339) wajib membungkus sentinel
// ErrFieldTooLong supaya lapisan HTTP bisa menerjemahkannya ke 400 —
// sebelumnya error polos tanpa sentinel jatuh ke 500 di mapRepoError
// admin. Mencakup Create dan Update untuk nama, URL, dan secret.

import (
	"context"
	"errors"
	"strings"
	"testing"
)

func TestB1377FieldMelebihiBatasMembungkusErrFieldTooLong(t *testing.T) {
	pool, cipher := testPool(t)
	ctx := context.Background()
	r := NewRepo(pool)

	namaPanjang := strings.Repeat("n", maksNamaWebhookBytes+1)
	urlPanjang := "https://example.com/" + strings.Repeat("u", maksURLWebhookBytes)
	secretPanjang := strings.Repeat("s", maksSecretWebhookBytes+1)

	// Create: nama, URL, secret yang melebihi batas.
	if _, err := r.Create(ctx, CreateWebhookParams{
		Name: namaPanjang, URL: "https://example.com/hook",
		Events: []string{"request.completed"}, RawSecret: "whsec_b1377_rahasia",
		Cipher: cipher, Enabled: true, MaxRetries: 3, TimeoutMS: 10000,
	}); !errors.Is(err, ErrFieldTooLong) {
		t.Errorf("Create nama %d byte: err = %v, mau ErrFieldTooLong", len(namaPanjang), err)
	}
	if _, err := r.Create(ctx, CreateWebhookParams{
		Name: "b1377-url", URL: urlPanjang,
		Events: []string{"request.completed"}, RawSecret: "whsec_b1377_rahasia",
		Cipher: cipher, Enabled: true, MaxRetries: 3, TimeoutMS: 10000,
	}); !errors.Is(err, ErrFieldTooLong) {
		t.Errorf("Create URL %d byte: err = %v, mau ErrFieldTooLong", len(urlPanjang), err)
	}
	if _, err := r.Create(ctx, CreateWebhookParams{
		Name: "b1377-secret", URL: "https://example.com/hook",
		Events: []string{"request.completed"}, RawSecret: secretPanjang,
		Cipher: cipher, Enabled: true, MaxRetries: 3, TimeoutMS: 10000,
	}); !errors.Is(err, ErrFieldTooLong) {
		t.Errorf("Create secret %d byte: err = %v, mau ErrFieldTooLong", len(secretPanjang), err)
	}

	// Update: nama, URL, secret yang melebihi batas.
	wh := buatWebhookB1334(t, r, cipher, "b1377-normal", "https://example.com/hook", []string{"request.completed"})
	if _, err := r.Update(ctx, wh.ID, UpdateWebhookParams{Name: &namaPanjang}); !errors.Is(err, ErrFieldTooLong) {
		t.Errorf("Update nama %d byte: err = %v, mau ErrFieldTooLong", len(namaPanjang), err)
	}
	if _, err := r.Update(ctx, wh.ID, UpdateWebhookParams{URL: &urlPanjang}); !errors.Is(err, ErrFieldTooLong) {
		t.Errorf("Update URL %d byte: err = %v, mau ErrFieldTooLong", len(urlPanjang), err)
	}
	if _, err := r.Update(ctx, wh.ID, UpdateWebhookParams{RawSecret: secretPanjang, Cipher: cipher}); !errors.Is(err, ErrFieldTooLong) {
		t.Errorf("Update secret %d byte: err = %v, mau ErrFieldTooLong", len(secretPanjang), err)
	}

	// Kontrol: nilai tepat di batas diterima.
	namaBatas := strings.Repeat("n", maksNamaWebhookBytes)
	if _, err := r.Create(ctx, CreateWebhookParams{
		Name: namaBatas, URL: "https://example.com/hook",
		Events: []string{"request.completed"}, RawSecret: "whsec_b1377_rahasia",
		Cipher: cipher, Enabled: true, MaxRetries: 3, TimeoutMS: 10000,
	}); err != nil {
		t.Errorf("kontrol Create nama tepat %d byte: err = %v, mau nil", maksNamaWebhookBytes, err)
	}
}
