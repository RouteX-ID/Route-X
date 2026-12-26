package id.routex.mobile.data.storage

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import id.routex.mobile.data.model.PreferensiPengguna
import id.routex.mobile.data.model.ProfilServer
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

/**
 * Representasi cookie tersimpan yang aman diserialisasikan ke Android Keystore.
 */
@Serializable
data class CookieTersimpan(
    val name: String,
    val value: String,
    val domain: String,
    val path: String = "/",
    val expiresAt: Long,
    val secure: Boolean = false,
    val httpOnly: Boolean = false,
    val hostOnly: Boolean = true,
)

/**
 * Penyimpanan lokal terenkripsi berbasis Android Keystore (AES-256-GCM).
 * Menyimpan daftar profil server Route-X, cookie sesi/CSRF per host,
 * dan preferensi pengguna tanpa pernah menulis rahasia dalam teks polos.
 */
class PenyimpananAman(context: Context) {

    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    private val prefs: SharedPreferences = buatSharedPrefsTerenkripsi(context.applicationContext)

    private fun buatSharedPrefsTerenkripsi(appContext: Context): SharedPreferences {
        return try {
            val masterKey = MasterKey.Builder(appContext)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                appContext,
                NAMA_BERKAS_PREFS,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
            )
        } catch (_: Exception) {
            // Cadangan bila keystore perangkat mengalami reset setelah reinstall
            appContext.deleteSharedPreferences(NAMA_BERKAS_PREFS)
            val masterKey = MasterKey.Builder(appContext)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                appContext,
                NAMA_BERKAS_PREFS,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
            )
        }
    }

    // --- Manajemen Profil Server (Multi-Server) ------------------------------

    fun ambilDaftarServer(): List<ProfilServer> {
        val raw = prefs.getString(KUNCI_SERVER_LIST, null) ?: return emptyList()
        return runCatching { json.decodeFromString<List<ProfilServer>>(raw) }.getOrDefault(emptyList())
    }

    fun simpanDaftarServer(daftar: List<ProfilServer>) {
        prefs.edit().putString(KUNCI_SERVER_LIST, json.encodeToString(daftar)).apply()
    }

    fun ambilServerAktifId(): String? = prefs.getString(KUNCI_SERVER_AKTIF, null)

    fun simpanServerAktifId(id: String?) {
        prefs.edit().apply {
            if (id == null) remove(KUNCI_SERVER_AKTIF) else putString(KUNCI_SERVER_AKTIF, id)
        }.apply()
    }

    fun ambilServerAktif(): ProfilServer? {
        val daftar = ambilDaftarServer()
        val idAktif = ambilServerAktifId()
        return daftar.firstOrNull { it.id == idAktif } ?: daftar.firstOrNull()
    }

    // --- Cookie Sesi & Token CSRF per Host -----------------------------------

    fun ambilCookieUntukHost(host: String): List<CookieTersimpan> {
        val raw = prefs.getString("$PREFIKS_COOKIE$host", null) ?: return emptyList()
        val sekarang = System.currentTimeMillis()
        return runCatching { json.decodeFromString<List<CookieTersimpan>>(raw) }
            .getOrDefault(emptyList())
            .filter { it.expiresAt > sekarang && it.value.isNotEmpty() }
    }

    fun simpanCookieUntukHost(host: String, cookies: List<CookieTersimpan>) {
        prefs.edit().putString("$PREFIKS_COOKIE$host", json.encodeToString(cookies)).apply()
    }

    fun hapusSesiUntukHost(host: String) {
        prefs.edit()
            .remove("$PREFIKS_COOKIE$host")
            .remove("$PREFIKS_CSRF$host")
            .apply()
    }

    fun ambilTokenCsrf(host: String): String? = prefs.getString("$PREFIKS_CSRF$host", null)

    fun simpanTokenCsrf(host: String, token: String?) {
        prefs.edit().apply {
            if (token.isNullOrBlank()) remove("$PREFIKS_CSRF$host")
            else putString("$PREFIKS_CSRF$host", token)
        }.apply()
    }

    // --- Preferensi Pengguna (Bahasa, Tema, Biometrik, Pin, Alert) -----------

    fun ambilPreferensi(): PreferensiPengguna {
        val raw = prefs.getString(KUNCI_PREFERENSI, null) ?: return PreferensiPengguna()
        return runCatching { json.decodeFromString<PreferensiPengguna>(raw) }
            .getOrDefault(PreferensiPengguna())
    }

    fun simpanPreferensi(preferensi: PreferensiPengguna) {
        prefs.edit().putString(KUNCI_PREFERENSI, json.encodeToString(preferensi)).apply()
    }

    // --- Sidik Jari Alert Terakhir (agar WorkManager tidak spam) -------------

    fun ambilSidikAlertTerakhir(): String? = prefs.getString(KUNCI_SIDIK_ALERT, null)

    fun simpanSidikAlertTerakhir(sidik: String) {
        prefs.edit().putString(KUNCI_SIDIK_ALERT, sidik).apply()
    }

    companion object {
        private const val NAMA_BERKAS_PREFS = "routex_secure_vault"
        private const val KUNCI_SERVER_LIST = "server_list_v1"
        private const val KUNCI_SERVER_AKTIF = "server_aktif_id"
        private const val KUNCI_PREFERENSI = "preferensi_pengguna_v1"
        private const val KUNCI_SIDIK_ALERT = "sidik_alert_terakhir"
        private const val PREFIKS_COOKIE = "cookies_host_"
        private const val PREFIKS_CSRF = "csrf_host_"
    }
}
