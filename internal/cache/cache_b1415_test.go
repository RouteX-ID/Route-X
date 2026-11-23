package cache

// Spek pengunci B-1415 (Putaran #37 K37-49): Client() adalah satu-satunya
// method *Redis tanpa pagar nil (sisa B-1303). Penerima nil harus
// mengembalikan nil, bukan panik. Adaptasi tes bukti pb37wf_test.go
// pekerja F.

import "testing"

func TestB1415ClientPenerimaNilTidakPanik(t *testing.T) {
	var r *Redis
	defer func() {
		if rec := recover(); rec != nil {
			t.Fatalf("Client() pada penerima nil PANIK: %v — method lain (Ping/Close/Stat) berpagar nil, Client tidak", rec)
		}
	}()
	if got := r.Client(); got != nil {
		t.Errorf("Client() pada penerima nil = %v, mau nil", got)
	}
}

// Kontrol positif: penerima non-nil berklien nil memang mengembalikan nil.
func TestB1415ClientKlienNilKontrol(t *testing.T) {
	r := &Redis{}
	if got := r.Client(); got != nil {
		t.Errorf("Client() pada &Redis{} = %v, mau nil", got)
	}
}
