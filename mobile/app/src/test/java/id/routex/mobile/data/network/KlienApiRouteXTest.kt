package id.routex.mobile.data.network

import id.routex.mobile.data.storage.CookieTersimpan
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * Penyimpan sesi di memori khusus untuk pengujian unit lapisan jaringan.
 */
private class PenyimpanSesiMemori : PenyimpanSesiJaringan {
    private val cookies = mutableMapOf<String, List<CookieTersimpan>>()
    private val csrfMap = mutableMapOf<String, String>()

    override fun ambilCookie(host: String): List<CookieTersimpan> = cookies[host].orEmpty()
    override fun simpanCookie(host: String, daftar: List<CookieTersimpan>) {
        cookies[host] = daftar
    }

    override fun ambilCsrf(host: String): String? = csrfMap[host]
    override fun simpanCsrf(host: String, token: String?) {
        if (token == null) csrfMap.remove(host) else csrfMap[host] = token
    }

    override fun bersihkanHost(host: String) {
        cookies.remove(host)
        csrfMap.remove(host)
    }
}

/**
 * Uji wire-protocol KlienApiRouteX memakai MockWebServer:
 * memastikan cookie sesi, double-submit X-CSRF-Token, header Origin, serta
 * dekode DTO (termasuk field nullable & KeyCreatedResponse bersarang) bekerja presisi.
 */
class KlienApiRouteXTest {

    private lateinit var server: MockWebServer
    private lateinit var sesiMemori: PenyimpanSesiMemori
    private lateinit var klien: KlienApiRouteX
    private lateinit var baseUrl: String

    @Before
    fun siapkan() {
        server = MockWebServer()
        server.start()
        sesiMemori = PenyimpanSesiMemori()
        klien = KlienApiRouteX(sesiMemori)
        baseUrl = server.url("/").toString().trimEnd('/')
    }

    @After
    fun bersihkan() {
        server.shutdown()
    }

    @Test
    fun loginMenyimpanCookieDanMutasiMengirimCsrfSertaOrigin() = runBlocking {
        // 1. Respons login menerbitkan cookie sesi + CSRF dan csrf_token di body
        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .addHeader("Set-Cookie", "routex_session=GANTI_SESI_UJI; Path=/; HttpOnly")
                .addHeader("Set-Cookie", "routex_csrf=GANTI_CSRF_UJI; Path=/")
                .setBody(
                    """
                    {
                      "user": {"id":"u1","email":"admin@routex.local","display_name":"Admin","status":"active","must_change_password":false,"is_admin":true,"created_at":"2026-12-01T00:00:00Z","updated_at":"2026-12-01T00:00:00Z"},
                      "roles": ["admin"],
                      "permissions": ["*"],
                      "session": {"id":"s1","ip":"127.0.0.1","user_agent":"RouteX-Android","expires_at":"2027-01-01T00:00:00Z","created_at":"2026-12-01T00:00:00Z"},
                      "csrf_token": "GANTI_CSRF_UJI",
                      "must_change_password": false
                    }
                    """.trimIndent(),
                ),
        )

        // 2. Respons mutasi reset pemutus sirkuit
        server.enqueue(MockResponse().setResponseCode(200).setBody("{}"))

        val principal = klien.masuk(baseUrl, "admin@routex.local", "GANTI_SANDI_UJI", true)
        assertEquals("admin@routex.local", principal.user.email)

        klien.resetPemutusSirkuit(baseUrl, "prov-1", "claude-sonnet")

        server.takeRequest() // Lewati request login
        val reqMutasi = server.takeRequest()

        assertEquals("POST", reqMutasi.method)
        assertEquals("/api/admin/gateway/circuit-breakers/reset", reqMutasi.path)
        assertEquals("GANTI_CSRF_UJI", reqMutasi.getHeader("X-CSRF-Token"))
        assertEquals(baseUrl, reqMutasi.getHeader("Origin"))
        val headerCookie = reqMutasi.getHeader("Cookie").orEmpty()
        assertTrue(headerCookie.contains("routex_session=GANTI_SESI_UJI"))
        assertTrue(headerCookie.contains("routex_csrf=GANTI_CSRF_UJI"))
    }

    @Test
    fun ringkasanObservabilitasDenganFieldNullableTeruraiBersih() = runBlocking {
        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody(
                    """
                    {
                      "window": "24h",
                      "total_requests": 0,
                      "success_requests": 0,
                      "error_requests": 0,
                      "error_rate": null,
                      "total_tokens": 0,
                      "prompt_tokens": 0,
                      "completion_tokens": 0,
                      "total_cost_usd": "0",
                      "avg_latency_ms": null,
                      "p95_latency_ms": null,
                      "active_providers": 2,
                      "circuit_breakers_open": 0
                    }
                    """.trimIndent(),
                ),
        )

        val ringkasan = klien.ambilRingkasan(baseUrl, "24h")
        assertEquals(0L, ringkasan.totalRequests)
        assertNull(ringkasan.errorRate)
        assertNull(ringkasan.p95LatencyMs)
        assertEquals(2, ringkasan.activeProviders)
    }

    @Test
    fun buatKunciApiMenguraiKeyCreatedResponseBersarang() = runBlocking {
        server.enqueue(
            MockResponse()
                .setResponseCode(201)
                .setBody(
                    """
                    {
                      "key": {
                        "id": "key-42",
                        "name": "Klien Seluler",
                        "masked_key": "rx_****abcd",
                        "scopes": [],
                        "enabled": true,
                        "created_at": "2026-12-25T00:00:00Z"
                      },
                      "masked": "rx_****abcd",
                      "raw_key": "GANTI_KUNCI_MENTAH_UJI"
                    }
                    """.trimIndent(),
                ),
        )

        val dibuat = klien.buatKunciApi(baseUrl, "Klien Seluler", 60, null)
        assertEquals("key-42", dibuat.key.id)
        assertEquals("GANTI_KUNCI_MENTAH_UJI", dibuat.rawKey)
    }
}
