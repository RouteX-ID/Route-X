package id.routex.mobile.data.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

// --- Profil Server & Preferensi Lokal ----------------------------------------

/**
 * Profil satu instance gateway Route-X yang tersimpan secara terenkripsi.
 * Mendukung pola multi-server ala Server Switcher.
 */
@Serializable
data class ProfilServer(
    val id: String,
    val nama: String,
    val baseUrl: String,
    val emailTerakhir: String = "",
    val dibuatPadaEpochMs: Long = System.currentTimeMillis(),
)

@Serializable
enum class ModeTema {
    GELAP,
    TERANG,
    SISTEM,
}

@Serializable
enum class BahasaAplikasi {
    ID,
    EN,
}

@Serializable
data class PreferensiPengguna(
    val bahasa: BahasaAplikasi = BahasaAplikasi.ID,
    val tema: ModeTema = ModeTema.GELAP,
    val kunciBiometrikAktif: Boolean = false,
    val pantauLatarAktif: Boolean = true,
    val intervalPantauMenit: Long = 15L,
    val penyediaDisematkan: Set<String> = emptySet(),
    val anggaranDisematkan: Set<String> = emptySet(),
)

// --- Probe Kesehatan Publik (/healthz & /readyz) -----------------------------

@Serializable
data class ResponsHealthz(
    val status: String = "unknown",
)

@Serializable
data class ResponsReadyz(
    val status: String = "unknown",
    val checks: Map<String, String> = emptyMap(),
)

// --- Autentikasi (/api/auth/*) -----------------------------------------------

@Serializable
data class PermintaanMasuk(
    val email: String,
    val password: String,
    @SerialName("keep_signed_in")
    val keepSignedIn: Boolean = true,
)

@Serializable
data class PermintaanGantiSandi(
    @SerialName("current_password")
    val currentPassword: String,
    @SerialName("new_password")
    val newPassword: String,
)

@Serializable
data class PetunjukSetupDto(
    @SerialName("has_default_admin")
    val hasDefaultAdmin: Boolean = false,
    @SerialName("default_email")
    val defaultEmail: String? = null,
    val message: String? = null,
)

@Serializable
data class PenggunaDto(
    val id: String = "",
    val email: String = "",
    @SerialName("display_name")
    val displayName: String = "",
    val status: String = "active",
    @SerialName("must_change_password")
    val mustChangePassword: Boolean = false,
    @SerialName("is_admin")
    val isAdmin: Boolean? = null,
    @SerialName("created_at")
    val createdAt: String = "",
    @SerialName("updated_at")
    val updatedAt: String = "",
    @SerialName("last_login_at")
    val lastLoginAt: String? = null,
)

@Serializable
data class SesiDto(
    val id: String = "",
    val ip: String = "",
    @SerialName("user_agent")
    val userAgent: String = "",
    @SerialName("expires_at")
    val expiresAt: String = "",
    @SerialName("created_at")
    val createdAt: String = "",
)

@Serializable
data class PrincipalDto(
    val user: PenggunaDto = PenggunaDto(),
    val roles: List<String> = emptyList(),
    val permissions: List<String> = emptyList(),
    val session: SesiDto = SesiDto(),
    @SerialName("csrf_token")
    val csrfToken: String? = null,
    @SerialName("must_change_password")
    val mustChangePassword: Boolean? = null,
)

// --- Observabilitas (/api/admin/observability/*) -----------------------------

@Serializable
data class RingkasanObservabilitasDto(
    val window: String = "24h",
    @SerialName("total_requests")
    val totalRequests: Long = 0L,
    @SerialName("success_requests")
    val successRequests: Long = 0L,
    @SerialName("error_requests")
    val errorRequests: Long = 0L,
    // Nullable mengikuti kontrak B-1315: null berarti belum ada sampel permintaan.
    @SerialName("error_rate")
    val errorRate: Double? = null,
    @SerialName("total_tokens")
    val totalTokens: Long = 0L,
    @SerialName("prompt_tokens")
    val promptTokens: Long = 0L,
    @SerialName("completion_tokens")
    val completionTokens: Long = 0L,
    @SerialName("total_cost_usd")
    val totalCostUsd: String = "0",
    @SerialName("unpriced_requests")
    val unpricedRequests: Long? = null,
    // Nullable mengikuti kontrak B-1383 / FE-30: null berarti belum terukur.
    @SerialName("avg_latency_ms")
    val avgLatencyMs: Double? = null,
    @SerialName("p95_latency_ms")
    val p95LatencyMs: Double? = null,
    @SerialName("active_providers")
    val activeProviders: Int = 0,
    @SerialName("circuit_breakers_open")
    val circuitBreakersOpen: Int = 0,
)

@Serializable
data class TitikDeretWaktuDto(
    val timestamp: String = "",
    val requests: Long = 0L,
    val errors: Long = 0L,
    val tokens: Long = 0L,
    @SerialName("cost_usd")
    val costUsd: String = "0",
    @SerialName("p50_latency_ms")
    val p50LatencyMs: Double? = null,
    @SerialName("p95_latency_ms")
    val p95LatencyMs: Double? = null,
)

@Serializable
data class AmplopDeretWaktuDto(
    val points: List<TitikDeretWaktuDto> = emptyList(),
)

@Serializable
data class ItemPecahanDto(
    val id: String = "",
    val name: String = "",
    val requests: Long = 0L,
    @SerialName("total_tokens")
    val totalTokens: Long = 0L,
    @SerialName("cost_usd")
    val costUsd: String = "0",
    val percentage: Double = 0.0,
)

@Serializable
data class AmplopPecahanDto(
    val items: List<ItemPecahanDto> = emptyList(),
)

@Serializable
data class StatusKesehatanPenyediaDto(
    val id: String = "",
    val name: String = "",
    val status: String = "unknown",
    val error: String? = null,
    @SerialName("checked_at")
    val checkedAt: String? = null,
)

@Serializable
data class AmplopKesehatanPenyediaDto(
    val providers: List<StatusKesehatanPenyediaDto> = emptyList(),
)

// --- Log Permintaan & Inspektor (/api/admin/requests/*) ----------------------

@Serializable
data class LogPermintaanDto(
    val id: String = "",
    @SerialName("request_id")
    val requestId: String = "",
    @SerialName("provider_id")
    val providerId: String? = null,
    @SerialName("provider_name")
    val providerName: String? = null,
    @SerialName("model_id")
    val modelId: String? = null,
    @SerialName("requested_model")
    val requestedModel: String? = null,
    @SerialName("api_key_id")
    val apiKeyId: String? = null,
    @SerialName("api_key_name")
    val apiKeyName: String? = null,
    val endpoint: String? = null,
    @SerialName("status_code")
    val statusCode: Int = 0,
    @SerialName("duration_ms")
    val durationMs: Long = 0L,
    @SerialName("ttft_ms")
    val ttftMs: Long? = null,
    @SerialName("prompt_tokens")
    val promptTokens: Long = 0L,
    @SerialName("completion_tokens")
    val completionTokens: Long = 0L,
    @SerialName("total_tokens")
    val totalTokens: Long = 0L,
    @SerialName("cost_usd")
    val costUsd: String = "0",
    // B-190: true berarti belum ada harga, bukan $0 gratis.
    val unpriced: Boolean? = null,
    // Fase 45: 'lantai' berarti taksiran finalisasi, bukan laporan upstream.
    @SerialName("usage_source")
    val usageSource: String? = null,
    @SerialName("error_type")
    val errorType: String? = null,
    @SerialName("error_message")
    val errorMessage: String? = null,
    @SerialName("client_ip")
    val clientIp: String = "",
    @SerialName("is_stream")
    val isStream: Boolean = false,
    @SerialName("created_at")
    val createdAt: String = "",
)

@Serializable
data class AmplopPermintaanDto(
    val items: List<LogPermintaanDto> = emptyList(),
    @SerialName("next_cursor")
    val nextCursor: String? = null,
)

@Serializable
data class KejadianPermintaanDto(
    val seq: Int = 0,
    val kind: String = "",
    @SerialName("provider_id")
    val providerId: String? = null,
    @SerialName("provider_name")
    val providerName: String? = null,
    @SerialName("upstream_model")
    val upstreamModel: String? = null,
    @SerialName("status_code")
    val statusCode: Int? = null,
    @SerialName("latency_ms")
    val latencyMs: Long? = null,
    @SerialName("error_kind")
    val errorKind: String? = null,
    @SerialName("error_message")
    val errorMessage: String? = null,
    val detail: JsonElement? = null,
    @SerialName("created_at")
    val createdAt: String = "",
)

@Serializable
data class AmplopKejadianDto(
    val events: List<KejadianPermintaanDto> = emptyList(),
)

@Serializable
data class MuatanPermintaanDto(
    @SerialName("request_headers")
    val requestHeaders: JsonElement? = null,
    @SerialName("request_body")
    val requestBody: JsonElement? = null,
    @SerialName("response_headers")
    val responseHeaders: JsonElement? = null,
    @SerialName("response_body")
    val responseBody: JsonElement? = null,
    val truncated: Boolean? = null,
    @SerialName("size_bytes")
    val sizeBytes: Long? = null,
)

// --- Penyedia & Pemutus Sirkuit ----------------------------------------------

@Serializable
data class PenyediaDto(
    val id: String = "",
    val name: String = "",
    @SerialName("display_name")
    val displayName: String = "",
    val kind: String = "",
    @SerialName("base_url")
    val baseUrl: String = "",
    val enabled: Boolean = false,
    val priority: Int = 0,
    val weight: Int = 0,
    @SerialName("timeout_ms")
    val timeoutMs: Long = 0L,
    @SerialName("max_retries")
    val maxRetries: Int = 0,
    @SerialName("consecutive_failures")
    val consecutiveFailures: Int = 0,
    @SerialName("last_health_status")
    val lastHealthStatus: String? = null,
    @SerialName("last_health_at")
    val lastHealthAt: String? = null,
    // B-1841: null berarti probe belum pernah berjalan; 0 berarti terukur 0 ms.
    @SerialName("last_latency_ms")
    val lastLatencyMs: Long? = null,
    @SerialName("credential_strategy")
    val credentialStrategy: String? = null,
    @SerialName("created_at")
    val createdAt: String = "",
    @SerialName("updated_at")
    val updatedAt: String = "",
)

@Serializable
data class AmplopPenyediaDto(
    val items: List<PenyediaDto> = emptyList(),
    @SerialName("next_cursor")
    val nextCursor: String? = null,
)

@Serializable
data class HasilProbePenyediaDto(
    val status: String = "",
    @SerialName("latency_ms")
    val latencyMs: Long = 0L,
    val error: String? = null,
)

@Serializable
data class HasilSinkronModelDto(
    val count: Int = 0,
    val models: List<String> = emptyList(),
    @SerialName("stale_models")
    val staleModels: List<String> = emptyList(),
    @SerialName("failed_count")
    val failedCount: Int = 0,
    val message: String = "",
)

@Serializable
data class PemutusSirkuitDto(
    @SerialName("provider_id")
    val providerId: String = "",
    val model: String = "",
    val state: String = "unknown",
    @SerialName("failure_count")
    val failureCount: Int = 0,
    @SerialName("last_failure_at")
    val lastFailureAt: String? = null,
    @SerialName("next_probe_at")
    val nextProbeAt: String? = null,
)

@Serializable
data class AmplopPemutusSirkuitDto(
    val items: List<PemutusSirkuitDto> = emptyList(),
)

// --- Anggaran & Kunci API ----------------------------------------------------

@Serializable
data class AnggaranDto(
    val id: String = "",
    val name: String = "",
    val description: String? = null,
    val scope: String = "global",
    @SerialName("scope_id")
    val scopeId: String? = null,
    val period: String = "monthly",
    @SerialName("max_spend_usd")
    val maxSpendUsd: String = "0",
    @SerialName("limit_usd")
    val limitUsd: String? = null,
    @SerialName("spent_usd")
    val spentUsd: String = "0",
    @SerialName("alert_threshold")
    val alertThreshold: Double = 0.8,
    @SerialName("alert_threshold_pct")
    val alertThresholdPct: Double? = null,
    val action: String = "alert",
    @SerialName("action_on_exceed")
    val actionOnExceed: String? = null,
    @SerialName("period_start")
    val periodStart: String = "",
    @SerialName("period_end")
    val periodEnd: String = "",
    val enabled: Boolean = true,
) {
    /** Mengambil batas efektif dalam string desimal USD. */
    fun batasEfektifUsd(): String = limitUsd?.takeIf { it.isNotBlank() } ?: maxSpendUsd

    /** Menghitung rasio pemakaian (0.0 .. >1.0) secara aman. */
    fun rasioPemakaian(): Double {
        val batas = batasEfektifUsd().toDoubleOrNull() ?: return 0.0
        if (batas <= 0.0) return 0.0
        val terpakai = spentUsd.toDoubleOrNull() ?: 0.0
        return (terpakai / batas).coerceAtLeast(0.0)
    }

    /** Menghitung ambang batas peringatan dalam fraksi (0.0 .. 1.0). */
    fun ambangFraksi(): Double {
        val pct = alertThresholdPct
        if (pct != null && pct > 1.0) return (pct / 100.0).coerceIn(0.0, 1.0)
        if (alertThreshold > 1.0) return (alertThreshold / 100.0).coerceIn(0.0, 1.0)
        return alertThreshold.coerceIn(0.0, 1.0)
    }
}

@Serializable
data class AmplopAnggaranDto(
    val items: List<AnggaranDto> = emptyList(),
    @SerialName("next_cursor")
    val nextCursor: String? = null,
)

@Serializable
data class KunciApiDto(
    val id: String = "",
    val name: String = "",
    @SerialName("masked_key")
    val maskedKey: String = "",
    val prefix: String? = null,
    val last4: String? = null,
    val status: String? = null,
    val scopes: List<String> = emptyList(),
    @SerialName("rpm_limit")
    val rpmLimit: Int? = null,
    @SerialName("tpm_limit")
    val tpmLimit: Int? = null,
    @SerialName("budget_limit_usd")
    val budgetLimitUsd: String? = null,
    val enabled: Boolean = true,
    @SerialName("expires_at")
    val expiresAt: String? = null,
    @SerialName("created_at")
    val createdAt: String = "",
    @SerialName("last_used_at")
    val lastUsedAt: String? = null,
)

@Serializable
data class AmplopKunciApiDto(
    val items: List<KunciApiDto> = emptyList(),
    @SerialName("next_cursor")
    val nextCursor: String? = null,
)

@Serializable
data class PermintaanBuatKunciApi(
    val name: String,
    @SerialName("rpm_limit")
    val rpmLimit: Int? = null,
    @SerialName("tpm_limit")
    val tpmLimit: Int? = null,
)

/**
 * Mengikuti kontrak B-1438: backend menjawab objek bersarang { key, masked, raw_key }.
 */
@Serializable
data class ResponsKunciDibuatDto(
    val key: KunciApiDto,
    val masked: String = "",
    @SerialName("raw_key")
    val rawKey: String = "",
)

// --- Sistem, Cache, & Audit Log ----------------------------------------------

@Serializable
data class IkhtisarSistemDto(
    val pid: Int = 0,
    @SerialName("os_arch")
    val osArch: String = "",
    @SerialName("uptime_seconds")
    val uptimeSeconds: Long = 0L,
    @SerialName("go_version")
    val goVersion: String = "",
    @SerialName("in_flight_requests")
    val inFlightRequests: Int = 0,
    @SerialName("process_rss_bytes")
    val processRssBytes: Long = 0L,
    @SerialName("host_ram_total_bytes")
    val hostRamTotalBytes: Long = 0L,
    @SerialName("host_ram_used_bytes")
    val hostRamUsedBytes: Long = 0L,
    @SerialName("go_heap_bytes")
    val goHeapBytes: Long = 0L,
    @SerialName("proxy_cpu_pct")
    val proxyCpuPct: Double = 0.0,
    @SerialName("host_cpu_pct")
    val hostCpuPct: Double = 0.0,
    @SerialName("num_goroutine")
    val numGoroutine: Int = 0,
    @SerialName("egress_active_mode")
    val egressActiveMode: String = "",
)

@Serializable
data class StatistikCacheDto(
    val enabled: Boolean = false,
    @SerialName("ttl_seconds")
    val ttlSeconds: Long = 0L,
    val hits: Long = 0L,
    val misses: Long = 0L,
    @SerialName("total_entries")
    val totalEntries: Long = 0L,
)

@Serializable
data class HasilBersihCacheDto(
    val deleted: Long = 0L,
    @SerialName("engine_available")
    val engineAvailable: Boolean = false,
    val message: String = "",
)

@Serializable
data class EntriLogAuditDto(
    val id: Long = 0L,
    @SerialName("occurred_at")
    val occurredAt: String = "",
    @SerialName("actor_email")
    val actorEmail: String? = null,
    val action: String = "",
    @SerialName("resource_type")
    val resourceType: String = "",
    @SerialName("resource_id")
    val resourceId: String? = null,
    val ip: String? = null,
    @SerialName("request_id")
    val requestId: String? = null,
    val metadata: JsonObject? = null,
)

@Serializable
data class AmplopLogAuditDto(
    val items: List<EntriLogAuditDto> = emptyList(),
    @SerialName("next_cursor")
    val nextCursor: String? = null,
)

// --- Amplop Galat API Standar Route-X ----------------------------------------

@Serializable
data class DetailGalatDto(
    val type: String? = null,
    val code: String? = null,
    val message: String? = null,
)

@Serializable
data class AmplopGalatDto(
    val error: DetailGalatDto? = null,
)
