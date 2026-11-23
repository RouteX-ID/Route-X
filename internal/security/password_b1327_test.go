package security

// Spek pengunci B-1327 + B-1331 (Putaran Bersih #35, K35-12 + K35-16).
//
// B-1327: decodeHash adalah satu-satunya gerbang parse sebelum VerifyPassword
// meneruskan parameter hash tersimpan apa adanya ke argon2.IDKey. Tanpa batas
// atas, satu hash tertanam (mis. lewat berkas cadangan yang dipulihkan — berkas
// itu tidak boleh dipercaya hanya karena pengunggahnya admin) bisa memerintahkan
// alokasi memori ±1 TB atau miliaran iterasi pada setiap percobaan login akun
// itu: DoS proses gateway utuh. Tes sengaja memanggil decodeHash, bukan
// VerifyPassword, agar parameter raksasa tidak benar-benar dieksekusi.
//
// B-1331: weakerThanDefault memeriksa Memory/Iterations/KeyLength/SaltLength
// tetapi melewatkan Parallelism, sehingga hash berparalelisme di bawah default
// tak pernah ditandai NeedsRehash dan rehash transparan tak pernah menaikkannya.

import (
	"strings"
	"testing"
)

func TestB1327DecodeHashMenolakParameterRaksasa(t *testing.T) {
	const salt = "c2FsdHNhbHRzYWx0c2E"                 // "saltsaltsaltsa" (16 byte)
	const hash = "aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGE" // 32 byte
	tests := []struct {
		name    string
		encoded string
	}{
		{"memori ±1 TB", "$argon2id$v=19$m=999999999,t=3,p=2$" + salt + "$" + hash},
		{"memori 16 GiB", "$argon2id$v=19$m=16777216,t=3,p=2$" + salt + "$" + hash},
		{"iterasi 2 miliar", "$argon2id$v=19$m=65536,t=2147483647,p=2$" + salt + "$" + hash},
		{"paralelisme 255", "$argon2id$v=19$m=65536,t=3,p=255$" + salt + "$" + hash},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if _, _, _, err := decodeHash(tc.encoded); err == nil {
				t.Errorf("decodeHash(%q) diterima tanpa error — parameter argon2 tanpa batas atas lolos ke VerifyPassword", tc.encoded)
			}
		})
	}
}

func TestB1327DecodeHashMenolakSaltDanKunciRaksasa(t *testing.T) {
	// Salt/kunci hasil decode menjadi SaltLength/KeyLength dan ikut menentukan
	// pekerjaan argon2; string tersimpan raksasa tidak boleh lolos hanya karena
	// m/t/p-nya waras.
	raksasa := strings.Repeat("QUFB", 1024) // 3072 byte sesudah decode
	encoded := "$argon2id$v=19$m=65536,t=3,p=2$" + raksasa + "$" + raksasa
	if _, _, _, err := decodeHash(encoded); err == nil {
		t.Errorf("decodeHash menerima salt/kunci raksasa tanpa error")
	}
}

func TestB1327HashSahTetapDiterima(t *testing.T) {
	// Hash default harus lolos gerbang dan terverifikasi seperti biasa.
	encoded, err := HashPassword("kata-sandi-yang-kuat-123")
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	res, err := VerifyPassword("kata-sandi-yang-kuat-123", encoded)
	if err != nil {
		t.Fatalf("VerifyPassword atas hash default: %v", err)
	}
	if !res.Match {
		t.Error("Match = false untuk password yang benar atas hash default")
	}
	if res.NeedsRehash {
		t.Error("NeedsRehash = true untuk hash berparameter default, mau false")
	}

	// Hash yang lebih kuat dari default (biaya masa depan yang masih waras)
	// juga harus lolos gerbang parse — batas atas tidak boleh menolaknya.
	kuat := DefaultArgon2Params
	kuat.Memory = 128 * 1024
	kuat.Iterations = 4
	kuat.Parallelism = 4
	encodedKuat, err := HashPasswordWith("kata-sandi-yang-kuat-123", kuat)
	if err != nil {
		t.Fatalf("HashPasswordWith kuat: %v", err)
	}
	if _, _, _, err := decodeHash(encodedKuat); err != nil {
		t.Errorf("decodeHash menolak hash sah di atas default: %v", err)
	}
}

func TestB1331ParalelismeDiBawahDefaultPerluRehash(t *testing.T) {
	lemah := DefaultArgon2Params
	lemah.Parallelism = 1
	if !weakerThanDefault(lemah) {
		t.Errorf("weakerThanDefault(parallelisme 1, lain-lain default) = false, mau true")
	}

	// Lewat API publik: hash sungguhan berparalelisme 1 (sumbu lain default)
	// harus menghasilkan NeedsRehash=true sesudah verifikasi berhasil.
	hash, err := HashPasswordWith("kata-sandi-yang-kuat-123", lemah)
	if err != nil {
		t.Fatalf("HashPasswordWith: %v", err)
	}
	res, err := VerifyPassword("kata-sandi-yang-kuat-123", hash)
	if err != nil {
		t.Fatalf("VerifyPassword: %v", err)
	}
	if !res.Match {
		t.Fatal("Match = false untuk password yang benar")
	}
	if !res.NeedsRehash {
		t.Error("NeedsRehash = false untuk hash berparalelisme di bawah default, mau true")
	}
}
