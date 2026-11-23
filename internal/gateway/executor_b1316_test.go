package gateway

// Spek pengunci Unit 5 Batch #35 — lima butir executor dari Putaran
// Bersih #35 (K35-01 s/d K35-05):
//
//   - B-1316: aliran yang dikembalikan bersamaan dengan error saat
//     membuka tidak pernah ditutup — denganTenggatPembukaan membuangnya
//     di cabang err != nil tanpa Close, jadi koneksi/goroutine upstream
//     bocor setiap kali adapter menyimpang seperti itu.
//   - B-1317: streamTerikat hanya melepas context pembukaan lewat
//     Close; konsumen yang membaca sampai Recv terminal (EOF/error)
//     lalu pergi tanpa Close membiarkan context hidup sampai context
//     permintaan mati — asimetris dengan aliranPemegangSlot yang
//     melepas slotnya pada titik yang sama persis.
//   - B-1318: aliranPenjagaDiam mengecualikan io.EOF dari terjemahan
//     timeout sesudah tembak() — adapter yang menerjemahkan penutupan
//     paksa menjadi EOF membuat aliran yang dibunuh karena membisu
//     tercatat sebagai penyelesaian sukses.
//   - B-1319: koreksiTenggat (dan cabang error denganTenggatPembukaan)
//     memutasi *providers.Error milik adapter secara in-place; adapter
//     yang memakai ulang satu objek error berubah permanen.
//   - B-1320: gerbang akhir denganTenggatPembukaan memakai str == nil,
//     bukan hasilNil seperti klaim komentarnya — aliran typed-nil yang
//     mencapai lapisan ini lolos sebagai sukses terbungkus.

import (
	"context"
	"errors"
	"io"
	"sync"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/providers"
)

// aliranAntrianB1316 adalah providers.Stream berhingga yang mencatat
// apakah Close pernah dipanggil.
type aliranAntrianB1316 struct {
	mu      sync.Mutex
	evs     []*providers.StreamEvent
	ditutup bool
}

func (s *aliranAntrianB1316) Recv() (*providers.StreamEvent, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.evs) == 0 {
		return nil, io.EOF
	}
	ev := s.evs[0]
	s.evs = s.evs[1:]
	return ev, nil
}

func (s *aliranAntrianB1316) Close() error {
	s.mu.Lock()
	s.ditutup = true
	s.mu.Unlock()
	return nil
}

func (s *aliranAntrianB1316) sudahDitutup() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.ditutup
}

func TestB1316StreamDikembalikanBersamaErrorDitutup(t *testing.T) {
	g := penjaga()
	e, _ := executorUji(g)

	mentah := &aliranAntrianB1316{evs: []*providers.StreamEvent{{Delta: "x", Raw: []byte("{}")}}}
	out := ExecuteStream(context.Background(), e, rencana("m", 1, 0, kandidat("a")),
		func(context.Context, *upstream.RouteCandidate) (providers.Stream, error) {
			// Adapter nakal: mengembalikan aliran DAN error sekaligus.
			return mentah, errors.New("ledakan generik saat membuka")
		})

	if out.Err == nil {
		t.Fatal("Err = nil, mau kegagalan membuka")
	}
	if !mentah.sudahDitutup() {
		t.Errorf("aliran yang dikembalikan bersama error tidak pernah ditutup — koneksi/goroutine upstream bocor")
	}
}

func TestB1317ContextAliranDilepasSaatRecvTerminal(t *testing.T) {
	g := penjaga()
	e, _ := executorUji(g)

	var ctxBuka context.Context
	out := ExecuteStream(context.Background(), e, rencana("m", 1, 0, kandidat("a")),
		func(cctx context.Context, _ *upstream.RouteCandidate) (providers.Stream, error) {
			ctxBuka = cctx
			return &aliranAntrianB1316{evs: []*providers.StreamEvent{
				{Delta: "satu", Raw: []byte("{}")},
				{Delta: "dua", Raw: []byte("{}")},
			}}, nil
		})
	if out.Err != nil {
		t.Fatalf("Err = %v", out.Err)
	}
	// Baca sampai terminal EOF, TANPA Close — pola konsumen yang
	// berhenti pada EOF.
	for {
		_, err := out.Value.Recv()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			t.Fatalf("Recv = %v", err)
		}
	}
	if ctxBuka.Err() == nil {
		t.Errorf("context pembukaan masih hidup sesudah aliran berakhir (EOF) tanpa Close — bocor sampai context permintaan mati")
	}
}

// aliranBlokirEOFB1318 menggantung di Recv sampai Close dipanggil, lalu
// mengembalikan io.EOF — meniru adapter yang menerjemahkan penutupan
// paksa aliran di bawahnya menjadi EOF bersih.
type aliranBlokirEOFB1318 struct {
	lepas  chan struct{}
	sekali sync.Once
}

func (s *aliranBlokirEOFB1318) Recv() (*providers.StreamEvent, error) {
	<-s.lepas
	return nil, io.EOF
}

func (s *aliranBlokirEOFB1318) Close() error {
	s.sekali.Do(func() { close(s.lepas) })
	return nil
}

func TestB1318PenjagaDiamEOFKarenaDitutupPaksaAdalahTimeout(t *testing.T) {
	dasar := &aliranBlokirEOFB1318{lepas: make(chan struct{})}
	dijaga := &aliranPenjagaDiam{Stream: dasar, batas: 30 * time.Millisecond}
	dijaga.mulai()

	_, err := dijaga.Recv()
	if err == nil {
		t.Fatal("Recv = nil error, mau timeout penjaga diam")
	}
	if errors.Is(err, io.EOF) {
		t.Fatalf("Recv = EOF bersih padahal aliran dibunuh penjaga diam — kematian upstream tercatat sebagai penyelesaian sukses; mau ErrKindTimeout")
	}
	perr := providers.AsError(err)
	if perr == nil || perr.Kind != providers.ErrKindTimeout {
		t.Fatalf("Recv error = %v, mau *providers.Error berkind timeout", err)
	}
}

func TestB1319KoreksiTenggatTidakMemutasiErrorAdapter(t *testing.T) {
	g := penjaga()
	e, _ := executorUji(g)

	// Satu objek error yang sama dikembalikan adapter pada setiap
	// percobaan (pola error bersama/sentinel di sisi adapter).
	bersama := &providers.Error{Kind: providers.ErrKindCanceled, Provider: "a", Message: "dibatalkan"}

	lambat := kandidat("a", func(c *upstream.RouteCandidate) { c.TimeoutMS = 20 })
	out := Execute(context.Background(), e, rencana("m", 1, 0, lambat),
		func(ctx context.Context, _ *upstream.RouteCandidate) (string, error) {
			<-ctx.Done() // tenggat percobaan habis
			return "", bersama
		})

	if out.Err == nil || out.Err.Kind != providers.ErrKindTimeout {
		t.Fatalf("out.Err = %v, mau timeout (koreksi tenggat pada HASIL tetap diharapkan)", out.Err)
	}
	if bersama.Kind != providers.ErrKindCanceled {
		t.Errorf("objek error milik adapter berubah permanen: Kind = %q, mau tetap %q — executor memutasi error yang bukan miliknya", bersama.Kind, providers.ErrKindCanceled)
	}
	if bersama.Message != "dibatalkan" {
		t.Errorf("pesan error milik adapter berubah permanen: %q, mau tetap %q", bersama.Message, "dibatalkan")
	}
}

// aliranTypedNilB1320 adalah aliran yang method-nya sadar penerima nil,
// supaya Recv pada typed-nil yang lolos terbaca sebagai perilaku, bukan
// panic proses test.
type aliranTypedNilB1320 struct{}

func (s *aliranTypedNilB1320) Recv() (*providers.StreamEvent, error) {
	if s == nil {
		return nil, errors.New("recv pada penerima nil")
	}
	return nil, io.EOF
}

func (s *aliranTypedNilB1320) Close() error { return nil }

func TestB1320DenganTenggatPembukaanMenolakTypedNil(t *testing.T) {
	var typedNil *aliranTypedNilB1320
	buka := denganTenggatPembukaan(func(context.Context, *upstream.RouteCandidate) (providers.Stream, error) {
		return typedNil, nil // typed-nil di dalam antarmuka
	})
	str, perr := buka(context.Background(), kandidat("a"))
	if perr == nil {
		if str != nil {
			_ = str.Close()
		}
		t.Fatalf("pelaksana mengembalikan sukses untuk aliran typed-nil (str=%T) — gerbang akhir memakai == nil, bukan hasilNil", str)
	}
}
