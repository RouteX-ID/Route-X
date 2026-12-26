package id.routex.mobile

import android.app.Application
import id.routex.mobile.worker.PenjadwalPantauProaktif

/**
 * Kelas Application Route-X Mobile: mendaftarkan saluran notifikasi proaktif
 * sejak aplikasi dimulai.
 */
class AplikasiRouteX : Application() {
    override fun onCreate() {
        super.onCreate()
        PenjadwalPantauProaktif.pastikanSaluranNotifikasi(this)
    }
}
