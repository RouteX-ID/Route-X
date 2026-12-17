package worker

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/webhooks"
)

// antrePalsu meniru ClaimDue asli: menghormati limit, baris yang diklaim
// keluar dari antrean pending (terkunci), sisanya tetap belum terklaim.
type antrePalsu struct {
	mu       sync.Mutex
	sisa     []*webhooks.Delivery
	terklaim []int64
	batas    []int
}

func (a *antrePalsu) ClaimDue(ctx context.Context, _ string, limit int) ([]*webhooks.Delivery, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	a.batas = append(a.batas, limit)
	n := min(limit, len(a.sisa))
	out := append([]*webhooks.Delivery(nil), a.sisa[:n]...)
	a.sisa = a.sisa[n:]
	for _, d := range out {
		a.terklaim = append(a.terklaim, d.ID)
	}
	return out, nil
}

func (a *antrePalsu) RecoverStuck(_ context.Context, _ time.Duration) (int64, error) {
	return 0, nil
}

func (a *antrePalsu) RenewLeases(_ context.Context, _ []*webhooks.Delivery) error { return nil }

func (a *antrePalsu) jumlahTerklaim() int {
	a.mu.Lock()
	defer a.mu.Unlock()
	return len(a.terklaim)
}

func (a *antrePalsu) jumlahSisa() int {
	a.mu.Lock()
	defer a.mu.Unlock()
	return len(a.sisa)
}

type kirimFunc func(ctx context.Context, d *webhooks.Delivery) error

func (f kirimFunc) Dispatch(ctx context.Context, d *webhooks.Delivery) error { return f(ctx, d) }

// pencatatSelesai menghitung delivery yang benar-benar mulai/selesai dikirim.
type pencatatSelesai struct {
	mu      sync.Mutex
	mulai   map[int64]bool
	selesai map[int64]bool
}

func (p *pencatatSelesai) tandaiMulai(id int64) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.mulai == nil {
		p.mulai = map[int64]bool{}
	}
	p.mulai[id] = true
}

func (p *pencatatSelesai) tandaiSelesai(id int64) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.selesai == nil {
		p.selesai = map[int64]bool{}
	}
	p.selesai[id] = true
}

func (p *pencatatSelesai) jumlahMulai() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return len(p.mulai)
}

func (p *pencatatSelesai) jumlahSelesai() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return len(p.selesai)
}

// pengirimTidur meniru endpoint yang menjawab sesudah tidur, atau batal
// bersama context putaran.
func pengirimTidur(tidur time.Duration, catat *pencatatSelesai) kirimFunc {
	return func(ctx context.Context, d *webhooks.Delivery) error {
		catat.tandaiMulai(d.ID)
		t := time.NewTimer(tidur)
		defer t.Stop()
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-t.C:
		}
		catat.tandaiSelesai(d.ID)
		return nil
	}
}

// TestWH03BatalTidakMenyisakanKlaimBelumMulai (B-1926): pembatalan di tengah
// gelombang pertama tidak boleh menyisakan item yang sudah terklaim tetapi
// belum mulai — item ekor harus tetap pending untuk putaran berikutnya,
// bukan terkunci delivering sampai pemulihan sewa.
func TestWH03BatalTidakMenyisakanKlaimBelumMulai(t *testing.T) {
	antre := &antrePalsu{sisa: batchUji(25)}
	catat := &pencatatSelesai{}
	mulai := make(chan struct{}, 25)
	kirim := kirimFunc(func(ctx context.Context, d *webhooks.Delivery) error {
		catat.tandaiMulai(d.ID)
		mulai <- struct{}{}
		<-ctx.Done()
		return ctx.Err()
	})
	w := pekerjaUji(antre, kirim)

	ctx, batal := context.WithCancel(context.Background())
	selesaiRun := make(chan error, 1)
	go func() { selesaiRun <- w.Run(ctx) }()

	// Tunggu slot paralel (5) terisi, lalu batalkan putaran.
	for i := 0; i < 5; i++ {
		select {
		case <-mulai:
		case <-time.After(5 * time.Second):
			t.Fatalf("hanya %d pengiriman mulai", i)
		}
	}
	batal()
	select {
	case err := <-selesaiRun:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("Run sesudah batal = %v, mau context.Canceled", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("Run tidak kembali sesudah pembatalan")
	}

	if antre.jumlahTerklaim() != catat.jumlahMulai() {
		t.Fatalf("terklaim %d tetapi baru mulai %d — %d item terkunci belum mulai (WH03)",
			antre.jumlahTerklaim(), catat.jumlahMulai(),
			antre.jumlahTerklaim()-catat.jumlahMulai())
	}
	if antre.jumlahSisa() != 20 {
		t.Fatalf("sisa pending = %d, mau 20 belum terklaim", antre.jumlahSisa())
	}
}

// TestWH03GelombangBerhentiSebelumTenggat (B-1926): skala 25×90 di bawah
// tenggat putaran 300 (padanan 25×90 detik vs tenggat supervisor 300 detik).
// Putaran harus berhenti mengklaim gelombang baru yang tidak muat sebelum
// tenggat (plus cadangan pencatatan), kembali tanpa galat, dan putaran
// berikutnya menyelesaikan sisanya — bukan mengklaim 25 lalu dibatalkan
// tenggat dengan ekor terkunci.
func TestWH03GelombangBerhentiSebelumTenggat(t *testing.T) {
	antre := &antrePalsu{sisa: batchUji(25)}
	catat := &pencatatSelesai{}
	w := pekerjaUji(antre, pengirimTidur(90*time.Millisecond, catat))
	// Skala uji: timeout kirim maksimum 90ms + cadangan catat 10ms,
	// padanan 120 detik + cadangan pada tenggat 300 detik.
	w.maksTimeoutKirim = 90 * time.Millisecond
	w.cadanganCatat = 10 * time.Millisecond

	ctx, batal := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer batal()
	if err := w.Run(ctx); err != nil {
		t.Fatalf("Run pertama = %v, mau nil (berhenti sebelum tenggat, bukan dibatalkan tenggat)", err)
	}
	if antre.jumlahTerklaim() == 0 || antre.jumlahTerklaim() >= 25 {
		t.Fatalf("terklaim putaran pertama = %d, mau sebagian dari 25", antre.jumlahTerklaim())
	}
	if antre.jumlahTerklaim() != catat.jumlahSelesai() {
		t.Fatalf("terklaim %d selesai %d — ada klaim belum selesai/terkunci",
			antre.jumlahTerklaim(), catat.jumlahSelesai())
	}
	if antre.jumlahSisa() == 0 {
		t.Fatal("tidak ada sisa untuk putaran berikutnya; gelombang terakhir dipaksakan")
	}

	// Putaran berikutnya (tenggat segar, seperti tick supervisor berikut)
	// menyelesaikan seluruh sisa.
	ctx2, batal2 := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer batal2()
	if err := w.Run(ctx2); err != nil {
		t.Fatalf("Run kedua = %v, mau nil", err)
	}
	if catat.jumlahSelesai() != 25 || antre.jumlahSisa() != 0 {
		t.Fatalf("selesai total %d sisa %d, mau 25/0", catat.jumlahSelesai(), antre.jumlahSisa())
	}
}

// TestWH03BatchCepatTetapLancar (B-1926): 25×10 di bawah tenggat 300 tetap
// tuntas dalam satu putaran.
func TestWH03BatchCepatTetapLancar(t *testing.T) {
	antre := &antrePalsu{sisa: batchUji(25)}
	catat := &pencatatSelesai{}
	w := pekerjaUji(antre, pengirimTidur(10*time.Millisecond, catat))
	w.maksTimeoutKirim = 90 * time.Millisecond
	w.cadanganCatat = 10 * time.Millisecond

	ctx, batal := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer batal()
	if err := w.Run(ctx); err != nil {
		t.Fatalf("Run = %v, mau nil", err)
	}
	if catat.jumlahSelesai() != 25 {
		t.Fatalf("selesai %d, mau 25 dalam satu putaran", catat.jumlahSelesai())
	}
}

// TestWH04GalatMencatatSampaiKeSupervisor (B-1927): satu kegagalan mencatat
// hasil di antara sukses lain harus membuat Run gagal (supervisor mencatat
// failed), semua item tetap diproses, dan HTTP gagal yang berhasil dicatat
// untuk retry (Dispatch mengembalikan nil) tidak disamakan galat DB.
func TestWH04GalatMencatatSampaiKeSupervisor(t *testing.T) {
	errDB := errors.New("basis data tidak terjangkau (uji)")
	antre := &antrePalsu{sisa: batchUji(5)}
	catat := &pencatatSelesai{}
	kirim := kirimFunc(func(_ context.Context, d *webhooks.Delivery) error {
		catat.tandaiMulai(d.ID)
		catat.tandaiSelesai(d.ID)
		if d.ID == 3 {
			// HTTP selesai, RecordSuccess gagal menyimpan.
			return fmt.Errorf("%w: %w", webhooks.ErrGagalMencatatHasil, errDB)
		}
		// ID lain: sukses, atau HTTP 500 yang RecordFailure-nya tersimpan
		// untuk retry — keduanya Dispatch nil.
		return nil
	})
	w := pekerjaUji(antre, kirim)

	err := w.Run(context.Background())
	if err == nil {
		t.Fatal("Run = nil padahal satu hasil gagal dicatat (WH04: supervisor akan mencatat ok)")
	}
	if !errors.Is(err, webhooks.ErrGagalMencatatHasil) || !errors.Is(err, errDB) {
		t.Fatalf("Run = %v, mau membungkus ErrGagalMencatatHasil dan sebab DB", err)
	}
	if catat.jumlahSelesai() != 5 {
		t.Fatalf("diproses %d, mau semua 5 tetap diproses", catat.jumlahSelesai())
	}
}

// TestWH03SlotBebasDiisiTanpaMenungguItemLambat: satu endpoint lambat tidak
// menahan delivery sehat berikutnya — slot yang bebas langsung diisi klaim
// baru, bukan menunggu seluruh gelombang selesai.
func TestWH03SlotBebasDiisiTanpaMenungguItemLambat(t *testing.T) {
	antre := &antrePalsu{sisa: batchUji(25)}
	catat := &pencatatSelesai{}
	kirim := kirimFunc(func(ctx context.Context, d *webhooks.Delivery) error {
		tidur := 10 * time.Millisecond
		if d.ID == 1 {
			tidur = 400 * time.Millisecond
		}
		return pengirimTidur(tidur, catat)(ctx, d)
	})
	w := pekerjaUji(antre, kirim)

	mulai := time.Now()
	if err := w.Run(context.Background()); err != nil {
		t.Fatalf("Run = %v, mau nil", err)
	}
	durasi := time.Since(mulai)
	if catat.jumlahSelesai() != 25 {
		t.Fatalf("selesai %d, mau 25", catat.jumlahSelesai())
	}
	// Isi-ulang slot: 24 item cepat tuntas di 4 slot bebas (±60ms) selagi
	// item lambat berjalan; total ≈400ms. Barrier gelombang akan memakan
	// 400ms gelombang pertama + 4 gelombang cepat ≈440ms.
	if durasi > 430*time.Millisecond {
		t.Fatalf("25 item campuran selesai dalam %v — slot bebas menunggu item lambat", durasi)
	}
}
