package id.routex.mobile.data.model

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Uji unit utilitas FormatMetrik untuk memastikan kepatuhan penuh terhadap
 * kontrak jujur Route-X (B-190, B-1315, B-1383, B-1841).
 */
class FormatMetrikTest {

    @Test
    fun biayaBelumBerhargaTidakPernahDitampilkanSebagaiNol() {
        assertEquals(
            "Belum Ada Harga",
            FormatMetrik.formatBiayaUsd("0", unpriced = true),
        )
        assertEquals(
            "Unpriced",
            FormatMetrik.formatBiayaUsd("0.00000000", unpriced = true, labelBelumBerharga = "Unpriced"),
        )
    }

    @Test
    fun biayaPresisiDelapanDesimalTetapUtuhTanpaFloat() {
        assertEquals(
            "$0.00000003",
            FormatMetrik.formatBiayaUsd("0.00000003", presisiPenuh = true),
        )
        assertEquals(
            "$12.35",
            FormatMetrik.formatBiayaUsd("12.34567890", presisiPenuh = false),
        )
    }

    @Test
    fun latensiNullDibedakanDariNolMs() {
        assertEquals("—", FormatMetrik.formatLatensiMs(null as Double?))
        assertEquals("—", FormatMetrik.formatLatensiMs(null as Long?))
        assertEquals("0 ms", FormatMetrik.formatLatensiMs(0L))
        assertEquals("1.45 s", FormatMetrik.formatLatensiMs(1450L))
    }

    @Test
    fun tingkatGalatNullMenjadiTandaStrip() {
        assertEquals("—", FormatMetrik.formatPersenGalat(null))
        assertEquals("2.50%", FormatMetrik.formatPersenGalat(0.025))
    }

    @Test
    fun normalisasiUrlMenambahkanHttpsDanMembuangGarisMiringAkhir() {
        assertEquals("https://gw.routex.id", FormatMetrik.normalisasiBaseUrl("gw.routex.id/"))
        assertEquals("http://10.0.2.2:8080", FormatMetrik.normalisasiBaseUrl(" http://10.0.2.2:8080/// "))
    }

    @Test
    fun rasioAnggaranDanAmbangDihitungBenar() {
        val anggaran = AnggaranDto(
            id = "b1",
            name = "Bulanan",
            maxSpendUsd = "100.00",
            spentUsd = "85.00",
            alertThreshold = 0.8,
        )
        assertEquals(0.85, anggaran.rasioPemakaian(), 0.0001)
        assertEquals(0.80, anggaran.ambangFraksi(), 0.0001)
    }
}
