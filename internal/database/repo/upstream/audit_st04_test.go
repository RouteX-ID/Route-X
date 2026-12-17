package upstream

import "testing"

// ST04 (B-1967): pembulatan per komponen adalah KEBIJAKAN akuntansi yang
// dipertahankan, bukan bug aritmetika. Contoh audit dikunci di sini
// sebagai pembanding lintas mesin biaya, penyimpanan, dan ekspor: harga
// input/output 0.005 USD per sejuta token, 1 token masuk + 3 keluar.
// Hasil eksak per komponen 0,5 dan 1,5 satuan 10^-8 USD dibulatkan
// setengah ke atas menjadi 1 dan 2; total tersimpan 3 — bukan 2 seperti
// pembulatan total eksak sekali — supaya rincian selalu menjumlah tepat
// ke totalnya.
func TestST04PembulatanPerKomponenDikunci(t *testing.T) {
	harga := priceOf("0.005", "0.005", nil, nil)
	rincian, err := harga.Cost(TokenUsage{Input: 1, Output: 3})
	if err != nil {
		t.Fatalf("Cost: %v", err)
	}
	if rincian.Input.Units() != 1 || rincian.Output.Units() != 2 {
		t.Errorf("komponen input/output = %d/%d satuan, mau 1/2",
			rincian.Input.Units(), rincian.Output.Units())
	}
	jumlahKomponen := rincian.Input + rincian.CachedInput + rincian.CacheCreation +
		rincian.Output + rincian.Reasoning
	if rincian.Total != jumlahKomponen {
		t.Errorf("total %d satuan != jumlah komponen %d satuan",
			rincian.Total.Units(), jumlahKomponen.Units())
	}
	if rincian.Total.Units() != 3 || rincian.Total.Decimal() != "0.00000003" {
		t.Errorf("total = %d satuan (%s), mau 3 (0.00000003)",
			rincian.Total.Units(), rincian.Total.Decimal())
	}
}
