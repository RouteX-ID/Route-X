package id.routex.mobile.data.network

import id.routex.mobile.data.model.*
import id.routex.mobile.data.storage.CookieTersimpan
import id.routex.mobile.data.storage.PenyimpananAman
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

/**
 * Pengecualian terstruktur untuk respons non-2xx dari backend Route-X.
 */
class GalatApi(
    val statusHttp: Int,
    val kode: String,
    override val message: String,
    val retryAfterDetik: Long? = null,
) : Exception(message)

/**
 * Antarmuka penyimpan sesi abstrak agar lapisan jaringan mudah diuji secara unit
 * tanpa bergantung pada Android Keystore di JVM host.
 */
interface PenyimpanSesiJaringan {
    fun ambilCookie(host: String): List<CookieTersimpan>
    fun simpanCookie(host: String, daftar: List<CookieTersimpan>)
    fun ambilCsrf(host: String): String?
    fun simpanCsrf(host: String, token: String?)
    fun bersihkanHost(host: String)
}

/**
 * Adaptor [PenyimpananAman] ke [PenyimpanSesiJaringan].
 */
class AdaptorSesiTerenkripsi(
    private val penyimpanan: PenyimpananAman,
) : PenyimpanSesiJaringan {
    override fun ambilCookie(host: String): List<CookieTersimpan> =
        penyimpanan.ambilCookieUntukHost(host)

    override fun simpanCookie(host: String, daftar: List<CookieTersimpan>) =
        penyimpanan.simpanCookieUntukHost(host, daftar)

    override fun ambilCsrf(host: String): String? =
        penyimpanan.ambilTokenCsrf(host)

    override fun simpanCsrf(host: String, token: String?) =
        penyimpanan.simpanTokenCsrf(host, token)

    override fun bersihkanHost(host: String) =
        penyimpanan.hapusSesiUntukHost(host)
}

/**
 * CookieJar persisten per host yang mengenali cookie sesi & CSRF Route-X
 * (baik varian biasa `routex_session`/`routex_csrf` maupun berprefiks `__Host-`).
 */
class JarCookieRouteX(
    private val sesi: PenyimpanSesiJaringan,
) : CookieJar {

    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        if (cookies.isEmpty()) return
        val host = url.host
        val peta = sesi.ambilCookie(host).associateBy { it.name }.toMutableMap()
        val sekarang = System.currentTimeMillis()

        for (ck in cookies) {
            if (ck.expiresAt <= sekarang || ck.value.isEmpty()) {
                peta.remove(ck.name)
                if (apakahCookieCsrf(ck.name)) {
                    sesi.simpanCsrf(host, null)
                }
            } else {
                peta[ck.name] = CookieTersimpan(
                    name = ck.name,
                    value = ck.value,
                    domain = ck.domain,
                    path = ck.path,
                    expiresAt = ck.expiresAt,
                    secure = ck.secure,
                    httpOnly = ck.httpOnly,
                    hostOnly = ck.hostOnly,
                )
                if (apakahCookieCsrf(ck.name)) {
                    sesi.simpanCsrf(host, ck.value)
                }
            }
        }
        sesi.simpanCookie(host, peta.values.toList())
    }

    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        val host = url.host
        val tersimpan = sesi.ambilCookie(host)
        return tersimpan.mapNotNull { c ->
            // Cookie bertanda secure tidak boleh dikirim lewat HTTP polos
            if (c.secure && !url.isHttps) return@mapNotNull null
            runCatching {
                Cookie.Builder()
                    .name(c.name)
                    .value(c.value)
                    .expiresAt(c.expiresAt)
                    .path(c.path)
                    .apply {
                        if (c.hostOnly) hostOnlyDomain(c.domain) else domain(c.domain)
                        if (c.secure) secure()
                        if (c.httpOnly) httpOnly()
                    }
                    .build()
            }.getOrNull()
        }
    }

    companion object {
        fun apakahCookieCsrf(nama: String): Boolean =
            nama == "routex_csrf" || nama == "__Host-routex_csrf"
    }
}

/**
 * Interceptor keamanan Route-X yang menyertakan header `Origin` sesuai host
 * target serta `X-CSRF-Token` pada setiap metode pengubah state (POST/PUT/PATCH/DELETE),
 * memenuhi pemeriksaan double-submit + Origin/Host di `internal/auth/csrf.go`.
 */
class InterceptorKeamananRouteX(
    private val sesi: PenyimpanSesiJaringan,
) : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val reqAsli = chain.request()
        val url = reqAsli.url
        val builder = reqAsli.newBuilder()
            .header("Accept", "application/json")
            .header("User-Agent", "RouteX-Android/1.0.0")

        if (apakahMetodeMutasi(reqAsli.method)) {
            val origin = hitungOrigin(url)
            builder.header("Origin", origin)

            val csrf = cariTokenCsrf(url.host)
            if (!csrf.isNullOrBlank()) {
                builder.header("X-CSRF-Token", csrf)
            }
        }

        return chain.proceed(builder.build())
    }

    private fun cariTokenCsrf(host: String): String? {
        val dariCookie = sesi.ambilCookie(host)
            .firstOrNull { JarCookieRouteX.apakahCookieCsrf(it.name) }
            ?.value
        return dariCookie?.takeIf { it.isNotBlank() } ?: sesi.ambilCsrf(host)
    }

    companion object {
        private val METODE_AMAN = setOf("GET", "HEAD", "OPTIONS", "TRACE")

        fun apakahMetodeMutasi(method: String): Boolean =
            method.uppercase() !in METODE_AMAN

        fun hitungOrigin(url: HttpUrl): String {
            val portBawaan = (url.isHttps && url.port == 443) || (!url.isHttps && url.port == 80)
            return if (portBawaan) {
                "${url.scheme}://${url.host}"
            } else {
                "${url.scheme}://${url.host}:${url.port}"
            }
        }
    }
}

/**
 * Klien HTTP utama untuk seluruh permukaan API admin, autentikasi, dan probe
 * kesehatan gateway Route-X.
 */
class KlienApiRouteX(
    private val sesi: PenyimpanSesiJaringan,
    private val padaSesiKedaluwarsa: () -> Unit = {},
) {
    val json: Json = Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
        isLenient = true
    }

    private val mediaJson = "application/json; charset=utf-8".toMediaType()

    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .cookieJar(JarCookieRouteX(sesi))
        .addInterceptor(InterceptorKeamananRouteX(sesi))
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .build()

    // --- Probe Kesehatan Publik (/healthz & /readyz) -------------------------

    suspend fun cekHealthz(baseUrl: String): ResponsHealthz =
        kirim(baseUrl, "GET", "/healthz")

    suspend fun cekReadyz(baseUrl: String): ResponsReadyz = withContext(Dispatchers.IO) {
        val urlLengkap = rakitUrl(baseUrl, "/readyz")
        val req = Request.Builder().url(urlLengkap).get().build()
        httpClient.newCall(req).execute().use { res ->
            val isi = res.body?.string().orEmpty()
            if (isi.isNotBlank()) {
                runCatching { json.decodeFromString<ResponsReadyz>(isi) }.getOrNull()
                    ?.let { return@withContext it }
            }
            if (!res.isSuccessful) {
                return@withContext ResponsReadyz(status = "down")
            }
            ResponsReadyz(status = "ok")
        }
    }

    // --- Autentikasi (/api/auth/*) -------------------------------------------

    suspend fun ambilPetunjukSetup(baseUrl: String): PetunjukSetupDto =
        kirim(baseUrl, "GET", "/api/auth/setup-hint")

    suspend fun masuk(
        baseUrl: String,
        email: String,
        password: String,
        keepSignedIn: Boolean = true,
    ): PrincipalDto {
        val hasil: PrincipalDto = kirim(
            baseUrl = baseUrl,
            method = "POST",
            path = "/api/auth/login",
            bodyJson = json.encodeToString(PermintaanMasuk(email.trim(), password, keepSignedIn)),
        )
        val host = baseUrl.toHttpUrlOrNull()?.host
        if (host != null && !hasil.csrfToken.isNullOrBlank()) {
            sesi.simpanCsrf(host, hasil.csrfToken)
        }
        return hasil
    }

    suspend fun ambilPrincipal(baseUrl: String): PrincipalDto {
        val hasil: PrincipalDto = kirim(baseUrl, "GET", "/api/auth/me")
        val host = baseUrl.toHttpUrlOrNull()?.host
        if (host != null && !hasil.csrfToken.isNullOrBlank()) {
            sesi.simpanCsrf(host, hasil.csrfToken)
        }
        return hasil
    }

    suspend fun keluar(baseUrl: String) {
        try {
            kirimTanpaHasil(baseUrl, "POST", "/api/auth/logout")
        } finally {
            baseUrl.toHttpUrlOrNull()?.host?.let { sesi.bersihkanHost(it) }
        }
    }

    suspend fun gantiKataSandi(baseUrl: String, sandiSaatIni: String, sandiBaru: String) {
        kirimTanpaHasil(
            baseUrl = baseUrl,
            method = "POST",
            path = "/api/auth/change-password",
            bodyJson = json.encodeToString(PermintaanGantiSandi(sandiSaatIni, sandiBaru)),
        )
    }

    // --- Observabilitas (/api/admin/observability/*) -------------------------

    suspend fun ambilRingkasan(baseUrl: String, window: String = "24h"): RingkasanObservabilitasDto =
        kirim(baseUrl, "GET", "/api/admin/observability/summary?window=${encode(window)}")

    suspend fun ambilDeretWaktu(
        baseUrl: String,
        metric: String = "requests",
        window: String = "24h",
    ): List<TitikDeretWaktuDto> =
        kirim<AmplopDeretWaktuDto>(
            baseUrl,
            "GET",
            "/api/admin/observability/series?metric=${encode(metric)}&window=${encode(window)}",
        ).points

    suspend fun ambilPecahan(
        baseUrl: String,
        by: String = "provider",
        window: String = "24h",
    ): List<ItemPecahanDto> =
        kirim<AmplopPecahanDto>(
            baseUrl,
            "GET",
            "/api/admin/observability/breakdown?by=${encode(by)}&window=${encode(window)}",
        ).items

    suspend fun ambilKesehatanPenyedia(baseUrl: String): List<StatusKesehatanPenyediaDto> =
        kirim<AmplopKesehatanPenyediaDto>(baseUrl, "GET", "/api/admin/observability/health").providers

    // --- Permintaan & Inspektor (/api/admin/requests/*) ----------------------

    suspend fun ambilDaftarPermintaan(
        baseUrl: String,
        limit: Int = 50,
        status: String? = null,
        search: String? = null,
        providerId: String? = null,
        cursor: String? = null,
    ): AmplopPermintaanDto {
        val params = buildList {
            add("limit=$limit")
            if (!status.isNullOrBlank()) add("status=${encode(status)}")
            if (!search.isNullOrBlank()) add("search=${encode(search)}")
            if (!providerId.isNullOrBlank()) add("provider_id=${encode(providerId)}")
            if (!cursor.isNullOrBlank()) add("cursor=${encode(cursor)}")
        }.joinToString("&")
        return kirim(baseUrl, "GET", "/api/admin/requests?$params")
    }

    suspend fun ambilKejadianPermintaan(
        baseUrl: String,
        requestId: String,
        createdAt: String? = null,
    ): List<KejadianPermintaanDto> {
        val qs = createdAt?.takeIf { it.isNotBlank() }?.let { "?created_at=${encode(it)}" }.orEmpty()
        return kirim<AmplopKejadianDto>(
            baseUrl,
            "GET",
            "/api/admin/requests/${encode(requestId)}/events$qs",
        ).events
    }

    suspend fun ambilMuatanPermintaan(
        baseUrl: String,
        requestId: String,
        createdAt: String? = null,
    ): MuatanPermintaanDto {
        val qs = createdAt?.takeIf { it.isNotBlank() }?.let { "?created_at=${encode(it)}" }.orEmpty()
        return kirim(baseUrl, "GET", "/api/admin/requests/${encode(requestId)}/payload$qs")
    }

    // --- Penyedia & Pemutus Sirkuit ------------------------------------------

    suspend fun ambilDaftarPenyedia(baseUrl: String): List<PenyediaDto> =
        kirim<AmplopPenyediaDto>(baseUrl, "GET", "/api/admin/upstreams/providers?limit=200").items

    suspend fun ubahStatusPenyedia(baseUrl: String, id: String, enabled: Boolean): PenyediaDto =
        kirim(
            baseUrl,
            "POST",
            "/api/admin/upstreams/providers/${encode(id)}/toggle",
            bodyJson = buildJsonObject { put("enabled", JsonPrimitive(enabled)) }.toString(),
        )

    suspend fun probePenyedia(baseUrl: String, id: String): HasilProbePenyediaDto =
        kirim(baseUrl, "POST", "/api/admin/upstreams/providers/${encode(id)}/probe", bodyJson = "{}")

    suspend fun sinkronModelPenyedia(baseUrl: String, id: String): HasilSinkronModelDto =
        kirim(baseUrl, "POST", "/api/admin/upstreams/providers/${encode(id)}/sync-models", bodyJson = "{}")

    suspend fun ambilPemutusSirkuit(baseUrl: String): List<PemutusSirkuitDto> =
        kirim<AmplopPemutusSirkuitDto>(baseUrl, "GET", "/api/admin/gateway/circuit-breakers").items

    suspend fun resetPemutusSirkuit(baseUrl: String, providerId: String, model: String) {
        kirimTanpaHasil(
            baseUrl,
            "POST",
            "/api/admin/gateway/circuit-breakers/reset",
            bodyJson = buildJsonObject {
                put("provider_id", JsonPrimitive(providerId))
                put("model", JsonPrimitive(model))
            }.toString(),
        )
    }

    // --- Anggaran (/api/admin/gateway/budgets/*) -----------------------------

    suspend fun ambilDaftarAnggaran(baseUrl: String): List<AnggaranDto> =
        kirim<AmplopAnggaranDto>(baseUrl, "GET", "/api/admin/gateway/budgets?limit=200").items

    suspend fun ubahStatusAnggaran(baseUrl: String, id: String, enabled: Boolean): AnggaranDto =
        kirim(
            baseUrl,
            "POST",
            "/api/admin/gateway/budgets/${encode(id)}/toggle",
            bodyJson = buildJsonObject { put("enabled", JsonPrimitive(enabled)) }.toString(),
        )

    suspend fun resetAnggaran(baseUrl: String, id: String): AnggaranDto =
        kirim(baseUrl, "POST", "/api/admin/gateway/budgets/${encode(id)}/reset", bodyJson = "{}")

    // --- Kunci API (/api/admin/access/api-keys/*) ----------------------------

    suspend fun ambilDaftarKunciApi(baseUrl: String): List<KunciApiDto> =
        kirim<AmplopKunciApiDto>(baseUrl, "GET", "/api/admin/access/api-keys?limit=200").items

    suspend fun buatKunciApi(
        baseUrl: String,
        nama: String,
        rpmLimit: Int? = null,
        tpmLimit: Int? = null,
    ): ResponsKunciDibuatDto =
        kirim(
            baseUrl,
            "POST",
            "/api/admin/access/api-keys",
            bodyJson = json.encodeToString(PermintaanBuatKunciApi(nama.trim(), rpmLimit, tpmLimit)),
        )

    suspend fun ubahStatusKunciApi(baseUrl: String, id: String, enabled: Boolean): KunciApiDto =
        kirim(
            baseUrl,
            "POST",
            "/api/admin/access/api-keys/${encode(id)}/toggle",
            bodyJson = buildJsonObject { put("enabled", JsonPrimitive(enabled)) }.toString(),
        )

    suspend fun rotasiKunciApi(baseUrl: String, id: String): ResponsKunciDibuatDto =
        kirim(baseUrl, "POST", "/api/admin/access/api-keys/${encode(id)}/rotate", bodyJson = "{}")

    suspend fun hapusKunciApi(baseUrl: String, id: String) {
        kirimTanpaHasil(baseUrl, "DELETE", "/api/admin/access/api-keys/${encode(id)}")
    }

    // --- Sistem, Cache, & Audit Log (/api/admin/system/*) --------------------

    suspend fun ambilIkhtisarSistem(baseUrl: String): IkhtisarSistemDto =
        kirim(baseUrl, "GET", "/api/admin/system/overview")

    suspend fun ambilStatistikCache(baseUrl: String): StatistikCacheDto =
        kirim(baseUrl, "GET", "/api/admin/system/cache")

    suspend fun bersihkanCache(baseUrl: String): HasilBersihCacheDto =
        kirim(baseUrl, "POST", "/api/admin/system/cache/flush", bodyJson = "{}")

    suspend fun ambilLogAudit(baseUrl: String, limit: Int = 60): List<EntriLogAuditDto> =
        kirim<AmplopLogAuditDto>(baseUrl, "GET", "/api/admin/system/audit-logs?limit=$limit").items

    // --- Mesin Permintaan Inti -----------------------------------------------

    private suspend inline fun <reified T> kirim(
        baseUrl: String,
        method: String,
        path: String,
        bodyJson: String? = null,
    ): T = withContext(Dispatchers.IO) {
        val teks = eksekusiMentah(baseUrl, method, path, bodyJson)
        if (teks.isBlank()) {
            json.decodeFromString("{}")
        } else {
            json.decodeFromString(teks)
        }
    }

    private suspend fun kirimTanpaHasil(
        baseUrl: String,
        method: String,
        path: String,
        bodyJson: String? = null,
    ) = withContext(Dispatchers.IO) {
        eksekusiMentah(baseUrl, method, path, bodyJson)
        Unit
    }

    private fun eksekusiMentah(
        baseUrl: String,
        method: String,
        path: String,
        bodyJson: String?,
    ): String {
        val urlLengkap = rakitUrl(baseUrl, path)
        val body = when {
            bodyJson != null -> bodyJson.toRequestBody(mediaJson)
            InterceptorKeamananRouteX.apakahMetodeMutasi(method) && method != "DELETE" ->
                "".toRequestBody(mediaJson)
            else -> null
        }

        val req = Request.Builder()
            .url(urlLengkap)
            .method(method, body)
            .build()

        val response = try {
            httpClient.newCall(req).execute()
        } catch (e: IOException) {
            throw GalatApi(
                statusHttp = 0,
                kode = "network_error",
                message = e.message ?: "Gagal terhubung ke server Route-X",
            )
        }

        response.use { res ->
            val isi = res.body?.string().orEmpty()
            if (res.isSuccessful) {
                return isi
            }

            if (res.statusHttpUnauthorized() && !path.startsWith("/api/auth/login")) {
                padaSesiKedaluwarsa()
            }

            val amplop = runCatching { json.decodeFromString<AmplopGalatDto>(isi) }.getOrNull()
            val kode = amplop?.error?.code ?: "http_${res.code}"
            val pesan = amplop?.error?.message ?: when (res.code) {
                401 -> "Sesi berakhir atau kredensial tidak valid"
                403 -> "Akses ditolak atau token CSRF perlu disegarkan"
                404 -> "Endpoint tidak ditemukan pada server ini"
                429 -> "Terlalu banyak percobaan; silakan tunggu sebentar"
                else -> "Server mengembalikan galat HTTP ${res.code}"
            }
            val retryAfter = res.header("Retry-After")?.toLongOrNull()
            throw GalatApi(res.code, kode, pesan, retryAfter)
        }
    }

    private fun Response.statusHttpUnauthorized(): Boolean = code == 401

    private fun rakitUrl(baseUrl: String, path: String): String {
        val dasar = FormatMetrik.normalisasiBaseUrl(baseUrl)
        if (dasar.isEmpty()) {
            throw GalatApi(0, "invalid_url", "Alamat server Route-X belum diisi")
        }
        val pathRapi = if (path.startsWith("/")) path else "/$path"
        return "$dasar$pathRapi"
    }

    private fun encode(nilai: String): String = URLEncoder.encode(nilai, "UTF-8")
}
