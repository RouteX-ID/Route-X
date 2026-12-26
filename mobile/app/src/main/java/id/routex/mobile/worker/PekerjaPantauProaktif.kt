package id.routex.mobile.worker

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.*
import id.routex.mobile.MainActivity
import id.routex.mobile.R
import id.routex.mobile.data.network.AdaptorSesiTerenkripsi
import id.routex.mobile.data.network.KlienApiRouteX
import id.routex.mobile.data.storage.PenyimpananAman
import java.util.concurrent.TimeUnit

/**
 * Pekerja pemantau proaktif latar belakang (WorkManager) bergaya Claude Duet &
 * Antigravity Mobile:
 * - Diam sepenuhnya saat gateway sehat (tanpa spam).
 * - Mengirim notifikasi teredaksi pada saluran "Perlu Perhatian" HANYA bila
 *   /readyz menurun, pemutus sirkuit terbuka, penyedia tidak sehat, atau anggaran
 *   melampaui ambang batas peringatan.
 */
class PekerjaPantauProaktif(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val penyimpanan = PenyimpananAman(applicationContext)
        val pref = penyimpanan.ambilPreferensi()
        if (!pref.pantauLatarAktif) return Result.success()

        val server = penyimpanan.ambilServerAktif() ?: return Result.success()
        val api = KlienApiRouteX(AdaptorSesiTerenkripsi(penyimpanan))

        val temuan = mutableListOf<String>()

        // 1. Cek /readyz publik
        val ready = runCatching { api.cekReadyz(server.baseUrl) }.getOrNull()
        if (ready == null || ready.status != "ok") {
            temuan.add("Gateway ${server.nama}: status ${ready?.status ?: "tidak terjangkau"}")
        }

        // 2. Cek pemutus sirkuit & anggaran bila sesi masih aktif
        val breakers = runCatching { api.ambilPemutusSirkuit(server.baseUrl) }.getOrDefault(emptyList())
        val jumlahTerbuka = breakers.count { it.state.equals("open", ignoreCase = true) }
        if (jumlahTerbuka > 0) {
            temuan.add("$jumlahTerbuka pemutus sirkuit terbuka")
        }

        val anggaran = runCatching { api.ambilDaftarAnggaran(server.baseUrl) }.getOrDefault(emptyList())
        val anggaranKritis = anggaran.count { it.enabled && it.rasioPemakaian() >= it.ambangFraksi() }
        if (anggaranKritis > 0) {
            temuan.add("$anggaranKritis anggaran mendekati/melewati batas")
        }

        val penyedia = runCatching { api.ambilDaftarPenyedia(server.baseUrl) }.getOrDefault(emptyList())
        val penyediaMati = penyedia.count { it.enabled && it.lastHealthStatus.equals("unhealthy", ignoreCase = true) }
        if (penyediaMati > 0) {
            temuan.add("$penyediaMati penyedia tidak sehat")
        }

        if (temuan.isEmpty()) {
            penyimpanan.simpanSidikAlertTerakhir("")
            return Result.success()
        }

        val sidik = "${server.id}|${temuan.joinToString(";")}"
        if (sidik != penyimpanan.ambilSidikAlertTerakhir()) {
            penyimpanan.simpanSidikAlertTerakhir(sidik)
            kirimNotifikasiPerhatian(
                judul = "Route-X · Perlu Perhatian (${server.nama})",
                isi = temuan.joinToString(" · "),
            )
        }

        return Result.success()
    }

    private fun kirimNotifikasiPerhatian(judul: String, isi: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val izin = ContextCompat.checkSelfPermission(
                applicationContext,
                Manifest.permission.POST_NOTIFICATIONS,
            )
            if (izin != PackageManager.PERMISSION_GRANTED) return
        }

        PenjadwalPantauProaktif.pastikanSaluranNotifikasi(applicationContext)

        val intentBuka = Intent(applicationContext, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            applicationContext,
            1001,
            intentBuka,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val notifikasi = NotificationCompat.Builder(applicationContext, SALURAN_PERHATIAN)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle(judul)
            .setContentText(isi)
            .setStyle(NotificationCompat.BigTextStyle().bigText(isi))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            // Privasi layar kunci (ala Antigravity Mobile): redaksi detail saat terkunci
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        NotificationManagerCompat.from(applicationContext).notify(ID_NOTIFIKASI_PERHATIAN, notifikasi)
    }

    companion object {
        const val SALURAN_PERHATIAN = "routex_perlu_perhatian"
        private const val ID_NOTIFIKASI_PERHATIAN = 4102
    }
}

object PenjadwalPantauProaktif {

    private const val NAMA_PEKERJAAN = "routex_pantau_proaktif_periodik"

    fun pastikanSaluranNotifikasi(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val saluran = NotificationChannel(
                PekerjaPantauProaktif.SALURAN_PERHATIAN,
                "Perlu Perhatian Route-X",
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = "Alert proaktif saat pemutus sirkuit terbuka, penyedia mati, atau anggaran kritis."
            }
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.createNotificationChannel(saluran)
        }
    }

    fun jadwalkan(context: Context, intervalMenit: Long) {
        pastikanSaluranNotifikasi(context)
        val intervalAman = intervalMenit.coerceAtLeast(15L)
        val syarat = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        val permintaan = PeriodicWorkRequestBuilder<PekerjaPantauProaktif>(intervalAman, TimeUnit.MINUTES)
            .setConstraints(syarat)
            .build()

        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            NAMA_PEKERJAAN,
            ExistingPeriodicWorkPolicy.UPDATE,
            permintaan,
        )
    }

    fun batalkan(context: Context) {
        WorkManager.getInstance(context).cancelUniqueWork(NAMA_PEKERJAAN)
    }
}
