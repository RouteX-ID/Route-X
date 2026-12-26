package id.routex.mobile.security

import android.content.Context
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity

/**
 * Gerbang autentikasi biometrik & kunci layar perangkat untuk membuka aplikasi
 * serta menyetujui aksi sensitif (cabut kunci API, reset pemutus sirkuit,
 * bersihkan cache, reset anggaran) mengikuti pola Antigravity & Claude Duet.
 */
object GerbangBiometrik {

    private const val PENGESAH_DIIZINKAN =
        BiometricManager.Authenticators.BIOMETRIC_STRONG or
            BiometricManager.Authenticators.BIOMETRIC_WEAK or
            BiometricManager.Authenticators.DEVICE_CREDENTIAL

    fun apakahTersedia(context: Context): Boolean {
        val manager = BiometricManager.from(context)
        return manager.canAuthenticate(PENGESAH_DIIZINKAN) == BiometricManager.BIOMETRIC_SUCCESS
    }

    fun mintaVerifikasi(
        activity: FragmentActivity,
        judul: String,
        subjudul: String,
        padaBerhasil: () -> Unit,
        padaGagal: (String) -> Unit = {},
    ) {
        if (!apakahTersedia(activity)) {
            // Bila perangkat tidak menyetel biometrik/PIN, lanjutkan tanpa memblokir permanen
            padaBerhasil()
            return
        }

        val executor = ContextCompat.getMainExecutor(activity)
        val prompt = BiometricPrompt(
            activity,
            executor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    super.onAuthenticationSucceeded(result)
                    padaBerhasil()
                }

                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    super.onAuthenticationError(errorCode, errString)
                    padaGagal(errString.toString())
                }

                override fun onAuthenticationFailed() {
                    super.onAuthenticationFailed()
                }
            },
        )

        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle(judul)
            .setSubtitle(subjudul)
            .setAllowedAuthenticators(PENGESAH_DIIZINKAN)
            .build()

        prompt.authenticate(info)
    }
}
