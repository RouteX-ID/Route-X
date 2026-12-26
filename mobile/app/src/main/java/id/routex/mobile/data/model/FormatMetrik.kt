package id.routex.mobile.data.model

import java.math.BigDecimal
import java.math.RoundingMode
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Utilitas pemformatan angka, biaya presisi 8-desimal, latensi, ukuran memori,
 * dan stempel waktu agar konsisten dengan Calm Console Route-X.
 */
object FormatMetrik {

    private val formatJamMenit = DateTimeFormatter.ofPattern("HH:mm:ss", Locale.US)
    private val formatTanggalSingkat = DateTimeFormatter.ofPattern("dd MMM HH:mm", Locale.US)

    /**
     * Memformat biaya USD presisi tinggi dari string desimal backend tanpa float.
     * Menjaga kontrak B-190: bila [unpriced] bernilai true, tampilkan label jujur
     * bukan "$0.00".
     */
    fun formatBiayaUsd(
        nilaiString: String?,
        unpriced: Boolean? = null,
        labelBelumBerharga: String = "Belum Ada Harga",
        presisiPenuh: Boolean = false,
    ): String {
        if (unpriced == true) return labelBelumBerharga
        val angka = nilaiString?.trim()?.takeIf { it.isNotEmpty() }?.let {
            runCatching { BigDecimal(it) }.getOrNull()
        } ?: BigDecimal.ZERO

        if (presisiPenuh) {
            val rapi = angka.setScale(8, RoundingMode.HALF_UP).stripTrailingZeros()
            val skalaMinimal = if (rapi.scale() < 4) rapi.setScale(4, RoundingMode.HALF_UP) else rapi
            return "$" + skalaMinimal.toPlainString()
        }

        return when {
            angka.compareTo(BigDecimal.ZERO) == 0 -> "$0.00"
            angka.abs() < BigDecimal("0.0001") -> "$" + angka.setScale(6, RoundingMode.HALF_UP).toPlainString()
            angka.abs() < BigDecimal("0.01") -> "$" + angka.setScale(4, RoundingMode.HALF_UP).toPlainString()
            else -> "$" + angka.setScale(2, RoundingMode.HALF_UP).toPlainString()
        }
    }

    /**
     * Memformat angka besar (permintaan/token) menjadi bentuk ringkas (1.2K, 3.4M).
     */
    fun formatAngkaRingkas(nilai: Long): String {
        return when {
            nilai >= 1_000_000_000L -> String.format(Locale.US, "%.2fB", nilai / 1_000_000_000.0)
            nilai >= 1_000_000L -> String.format(Locale.US, "%.2fM", nilai / 1_000_000.0)
            nilai >= 10_000L -> String.format(Locale.US, "%.1fK", nilai / 1_000.0)
            nilai >= 1_000L -> String.format(Locale.US, "%,d", nilai)
            else -> nilai.toString()
        }
    }

    /**
     * Memformat latensi ms mengikuti kontrak B-1383 / B-1841:
     * null berarti "belum terukur" ("—"), bukan "0 ms".
     */
    fun formatLatensiMs(nilaiMs: Double?): String {
        if (nilaiMs == null) return "—"
        return if (nilaiMs >= 1000.0) {
            String.format(Locale.US, "%.2f s", nilaiMs / 1000.0)
        } else {
            String.format(Locale.US, "%.0f ms", nilaiMs)
        }
    }

    fun formatLatensiMs(nilaiMs: Long?): String = formatLatensiMs(nilaiMs?.toDouble())

    /**
     * Memformat persentase galat mengikuti kontrak B-1315:
     * null berarti belum ada sampel permintaan ("—").
     */
    fun formatPersenGalat(errorRate: Double?): String {
        if (errorRate == null) return "—"
        val persen = if (errorRate <= 1.0 && errorRate > 0.0) errorRate * 100.0 else errorRate
        return String.format(Locale.US, "%.2f%%", persen)
    }

    /**
     * Memformat ukuran byte menjadi MB/GB yang mudah dibaca.
     */
    fun formatByte(bytes: Long): String {
        if (bytes <= 0L) return "0 B"
        val mb = bytes / (1024.0 * 1024.0)
        return if (mb >= 1024.0) {
            String.format(Locale.US, "%.2f GB", mb / 1024.0)
        } else if (mb >= 1.0) {
            String.format(Locale.US, "%.1f MB", mb)
        } else {
            String.format(Locale.US, "%.0f KB", bytes / 1024.0)
        }
    }

    /**
     * Memformat uptime detik menjadi format ringkas (mis. "3h 14j 22m").
     */
    fun formatUptime(detik: Long, bahasa: BahasaAplikasi = BahasaAplikasi.ID): String {
        if (detik <= 0L) return "0s"
        val hari = detik / 86_400
        val jam = (detik % 86_400) / 3_600
        val menit = (detik % 3_600) / 60
        return if (bahasa == BahasaAplikasi.ID) {
            buildList {
                if (hari > 0) add("${hari}h")
                if (jam > 0 || hari > 0) add("${jam}j")
                add("${menit}m")
            }.joinToString(" ")
        } else {
            buildList {
                if (hari > 0) add("${hari}d")
                if (jam > 0 || hari > 0) add("${jam}h")
                add("${menit}m")
            }.joinToString(" ")
        }
    }

    /**
     * Memformat stempel waktu RFC3339 menjadi jam lokal singkat atau waktu relatif.
     */
    fun formatWaktuRingkas(isoString: String?, bahasa: BahasaAplikasi = BahasaAplikasi.ID): String {
        if (isoString.isNullOrBlank()) return "—"
        val instant = runCatching { Instant.parse(isoString) }.getOrNull() ?: return isoString
        val selisih = Duration.between(instant, Instant.now())
        val detik = selisih.seconds
        return when {
            detik < 0 -> formatJamMenit.format(instant.atZone(ZoneId.systemDefault()))
            detik < 60 -> if (bahasa == BahasaAplikasi.ID) "${detik}d lalu" else "${detik}s ago"
            detik < 3600 -> if (bahasa == BahasaAplikasi.ID) "${detik / 60}m lalu" else "${detik / 60}m ago"
            detik < 86_400 -> formatJamMenit.format(instant.atZone(ZoneId.systemDefault()))
            else -> formatTanggalSingkat.format(instant.atZone(ZoneId.systemDefault()))
        }
    }

    /**
     * Menormalisasi URL server yang dimasukkan pengguna: membuang spasi & garis miring akhir,
     * serta memastikan skema http/https tersedia.
     */
    fun normalisasiBaseUrl(mentah: String): String {
        val rapi = mentah.trim().trimEnd('/')
        if (rapi.isEmpty()) return ""
        return if (rapi.startsWith("http://", ignoreCase = true) ||
            rapi.startsWith("https://", ignoreCase = true)
        ) {
            rapi
        } else {
            "https://$rapi"
        }
    }
}
