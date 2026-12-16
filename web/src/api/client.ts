// Route-X API Client
import type {
  Principal,
  Provider,
  Credential,
  OAuthSession,
  KuotaSesi,
  Model,
  ModelAlias,
  ProviderModel,
  Price,
  ReferencePrice,
  EgressPool,
  EgressProbeResult,
  RoutingRule,
  RateLimit,
  Budget,
  CircuitBreakerStatus,
  APIKey,
  KeyCreatedResponse,
  BackupRestoreResponse,
  ResetDataResponse,
  ResetDataScope,
  User,
  UserDetail,
  SetupHintResponse,
  Webhook,
  WebhookConfig,
  WebhookDelivery,
  WebhookKind,
  RequestLog,
  RequestEvent,
  RequestPayload,
  ObservabilitySummary,
  TimeSeriesPoint,
  BreakdownItem,
  BackgroundJob,
  AuditLogEntry,
  Diagnostics,
  SystemOverview,
  ResponseCacheStats,
  CLIDetectedResponse,
  CLIConfigureRequest,
  CLIConfigureResponse,
  CLIExportScriptResponse,
  DomainConfig,
  DomainUpdateRequest,
  BackupStatusResponse,
} from '../types';
import { t } from '../lib/bahasa/inti';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';
import { ApiError, fetchBertenggat, getCsrfToken } from './inti';
import { fetchAllPages, request } from './request';

// Fasad: ekspor publik klien tetap dari berkas ini (B-1904 R6).
export { ApiError, setCsrfToken } from './inti';

export const api = {
  // Auth
  auth: {
    me: () => request<Principal>('/api/auth/me'),
    login: (credentials: { email: string; password: string; keep_signed_in?: boolean }) =>
      request<Principal>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(credentials),
      }),
    logout: () => request<void>('/api/auth/logout', { method: 'POST' }),
    changePassword: (data: { current_password: string; new_password: string }) =>
      request<void>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    setupHint: () => request<SetupHintResponse>('/api/auth/setup-hint'),
  },

  // Observability
  observability: {
    summary: (window = '24h') =>
      request<ObservabilitySummary>(`/api/admin/observability/summary?window=${encodeURIComponent(window)}`),
    series: (metric = 'requests', window = '24h') =>
      request<{ points: TimeSeriesPoint[] }>(
        `/api/admin/observability/series?metric=${encodeURIComponent(metric)}&window=${encodeURIComponent(window)}`
      ),
    breakdown: (by = 'provider', window = '24h') =>
      request<{ items: BreakdownItem[] }>(
        `/api/admin/observability/breakdown?by=${encodeURIComponent(by)}&window=${encodeURIComponent(window)}`
      ),
    health: () =>
      request<{ providers: { id: string; name: string; status: string; error?: string; checked_at?: string }[] }>(
        '/api/admin/observability/health'
      ),
  },

  // Requests
  requests: {
    list: (params: Record<string, string | number | boolean | undefined | null>) => {
      const q = new URLSearchParams();
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
      });
      return request<{ items: RequestLog[]; next_cursor?: string }>(`/api/admin/requests?${q.toString()}`);
    },
    events: (id: string, createdAt?: string) => {
      const q = createdAt ? `?created_at=${encodeURIComponent(createdAt)}` : '';
      return request<{ events: RequestEvent[] }>(`/api/admin/requests/${encodeURIComponent(id)}/events${q}`);
    },
    payload: (id: string, createdAt?: string) => {
      const q = createdAt ? `?created_at=${encodeURIComponent(createdAt)}` : '';
      return request<RequestPayload>(`/api/admin/requests/${encodeURIComponent(id)}/payload${q}`);
    },
  },

  // Upstreams
  providers: {
    list: (params?: { search?: string; kind?: string; enabled?: boolean; is_byok?: boolean; limit?: number; cursor?: string }) => {
      const q = new URLSearchParams();
      if (params?.search) q.set('search', params.search);
      if (params?.kind) q.set('kind', params.kind);
      if (params?.enabled !== undefined) q.set('enabled', String(params.enabled));
      if (params?.is_byok !== undefined) q.set('is_byok', String(params.is_byok));
      if (params?.limit) q.set('limit', String(params.limit));
      if (params?.cursor) q.set('cursor', params.cursor);
      const qs = q.toString();
      return request<{ items: Provider[]; next_cursor?: string }>(
        qs ? `/api/admin/upstreams/providers?${qs}` : '/api/admin/upstreams/providers'
      );
    },
    listAll: () =>
      fetchAllPages<Provider>((cursor) => api.providers.list({ limit: 200, cursor })),
    create: (data: Partial<Provider>) =>
      request<Provider>('/api/admin/upstreams/providers', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (id: string, data: Partial<Provider>) =>
      request<Provider>(`/api/admin/upstreams/providers/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    delete: (id: string) =>
      request<void>(`/api/admin/upstreams/providers/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    toggle: (id: string, enabled: boolean) =>
      request<Provider>(`/api/admin/upstreams/providers/${encodeURIComponent(id)}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      }),
    probe: (id: string) =>
      request<{ status: string; latency_ms: number; error?: string }>(
        `/api/admin/upstreams/providers/${encodeURIComponent(id)}/probe`,
        { method: 'POST' }
      ),
    syncModels: (id: string) =>
      request<{ count: number; models: string[]; stale_models: string[]; failed_count: number; message: string }>(
        `/api/admin/upstreams/providers/${encodeURIComponent(id)}/sync-models`,
        { method: 'POST' }
      ),
    models: (id: string) =>
      request<{ items: ProviderModel[] }>(`/api/admin/upstreams/providers/${encodeURIComponent(id)}/models`),
    addModel: (id: string, name: string) =>
      request<ProviderModel>(`/api/admin/upstreams/providers/${encodeURIComponent(id)}/models`, {
        method: 'POST',
        body: JSON.stringify({ name }),
      }),
    deleteModel: (id: string, mappingId: string) =>
      request<void>(`/api/admin/upstreams/providers/${encodeURIComponent(id)}/models/${encodeURIComponent(mappingId)}`, {
        method: 'DELETE',
      }),
    testModel: (id: string, model: string) =>
      request<{ status: string; latency_ms: number; message?: string; error?: string }>(
        `/api/admin/upstreams/providers/${encodeURIComponent(id)}/test-model`,
        {
          method: 'POST',
          body: JSON.stringify({ model }),
        }
      ),
    setCredentialStrategy: (id: string, strategy: 'round_robin' | 'priority') =>
      request<Provider>(`/api/admin/upstreams/providers/${encodeURIComponent(id)}/credential-strategy`, {
        method: 'POST',
        body: JSON.stringify({ strategy }),
      }),
    oauthExchange: (id: string, data: { code: string; redirect_uri?: string; egress_pool_id?: string | null }) =>
      request<{ status: string; account_email: string; account_name?: string; expires_at: string; session: OAuthSession }>(
        `/api/admin/upstreams/providers/${encodeURIComponent(id)}/oauth/exchange`,
        {
          method: 'POST',
          body: JSON.stringify(data),
        }
      ),
    listOAuthSessions: (id: string) =>
      request<{ items: OAuthSession[] }>(`/api/admin/upstreams/providers/${encodeURIComponent(id)}/oauth/sessions`),
    refreshOAuth: (id: string, sessionId?: string) =>
      request<{ status: string; refreshed_count: number }>(
        `/api/admin/upstreams/providers/${encodeURIComponent(id)}/oauth/refresh`,
        {
          method: 'POST',
          body: JSON.stringify({ session_id: sessionId }),
        }
      ),
    toggleOAuthSession: (id: string, sessionId: string, enabled: boolean) =>
      request<{ status: string; session_id: string; enabled: boolean }>(
        `/api/admin/upstreams/providers/${encodeURIComponent(id)}/oauth/sessions/${encodeURIComponent(sessionId)}/toggle`,
        {
          method: 'POST',
          body: JSON.stringify({ enabled }),
        }
      ),
    deleteOAuthSession: (id: string, sessionId: string) =>
      request<void>(
        `/api/admin/upstreams/providers/${encodeURIComponent(id)}/oauth/sessions/${encodeURIComponent(sessionId)}`,
        { method: 'DELETE' }
      ),
    // Kuota per sesi OAuth: refresh=false memakai cache backend bila ada;
    // refresh=true memaksa pengambilan segar dari upstream. Nilai boolean
    // ditulis literal sesudah "?" mengikuti pola observability/summary —
    // ekspresi kondisional yang memuat "?" di dalam ${} memutus literal
    // URL sebelum kurungnya tertutup dan gerbang yatim (B-314) tidak lagi
    // mengenali panggilan ini sebagai pemanggil endpoint-nya.
    oauthSessionQuota: (id: string, sessionId: string, refresh = false) =>
      request<KuotaSesi>(
        `/api/admin/upstreams/providers/${encodeURIComponent(id)}/oauth/sessions/${encodeURIComponent(sessionId)}/quota?refresh=${refresh}`
      ),
  },

  credentials: {
    list: (providerId: string) =>
      request<{ items: Credential[] }>(`/api/admin/upstreams/providers/${encodeURIComponent(providerId)}/credentials`),
    create: (providerId: string, data: { label: string; api_key: string; expires_at?: string; egress_pool_id?: string | null }) =>
      request<Credential>(`/api/admin/upstreams/providers/${encodeURIComponent(providerId)}/credentials`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    setEgressPool: (providerId: string, id: string, egress_pool_id: string | null) =>
      request<Credential>(
        `/api/admin/upstreams/providers/${encodeURIComponent(providerId)}/credentials/${encodeURIComponent(id)}/egress-pool`,
        {
          method: 'PUT',
          body: JSON.stringify({ egress_pool_id }),
        }
      ),
    delete: (providerId: string, id: string) =>
      request<void>(`/api/admin/upstreams/providers/${encodeURIComponent(providerId)}/credentials/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    toggle: (providerId: string, id: string, enabled: boolean) =>
      request<Credential>(`/api/admin/upstreams/providers/${encodeURIComponent(providerId)}/credentials/${encodeURIComponent(id)}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      }),
  },

  models: {
    list: (params?: { search?: string; family?: string; enabled?: boolean; limit?: number; cursor?: string }) => {
      const q = new URLSearchParams();
      if (params?.search) q.set('search', params.search);
      if (params?.family) q.set('family', params.family);
      if (params?.enabled !== undefined) q.set('enabled', String(params.enabled));
      if (params?.limit) q.set('limit', String(params.limit));
      if (params?.cursor) q.set('cursor', params.cursor);
      const qs = q.toString();
      const path = '/api/admin/upstreams/models';
      return request<{ items: Model[]; next_cursor?: string }>(qs ? `${path}?${qs}` : path);
    },
    listAll: () =>
      fetchAllPages<Model>((cursor) => api.models.list({ limit: 200, cursor })),
    addAlias: (id: string, alias: string) =>
      request<ModelAlias>(`/api/admin/upstreams/models/${encodeURIComponent(id)}/aliases`, {
        method: 'POST',
        body: JSON.stringify({ alias }),
      }),
    setPrice: (mappingId: string, data: { input_per_1m_usd: string; output_per_1m_usd: string; cached_input_per_1m_usd?: string }) =>
      request<Price>(`/api/admin/upstreams/models/mappings/${encodeURIComponent(mappingId)}/pricing`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    pricingHistory: (mappingId: string) =>
      request<{ items: Price[] }>(`/api/admin/upstreams/models/mappings/${encodeURIComponent(mappingId)}/pricing/history`),
    pricingReference: (mappingId: string) =>
      request<ReferencePrice>(`/api/admin/upstreams/models/mappings/${encodeURIComponent(mappingId)}/pricing/reference`),
    // Katalog acuan global (B-090): seluruh harga acuan bawaan yang dikenal
    // sistem, bukan katalog pasar. Dipakai untuk meninjau cakupan acuan;
    // drawer harga per pemetaan tetap memakai pricingReference di atas.
    // DIPERTAHANKAN walau belum ada pemanggil UI (keputusan B-286):
    // sisa sadar B-011 — endpoint acuan memang belum punya tampilan
    // dan metode klien ini adalah jembatan yang disiapkan untuknya.
    pricingReferenceCatalog: () =>
      request<{ items: ReferencePrice[]; note: string }>('/api/admin/upstreams/models/pricing/reference-catalog'),
  },

  egress: {
    list: () => request<{ items: EgressPool[] }>('/api/admin/upstreams/egress-pools'),
    create: (data: Partial<EgressPool> & { proxy_url: string }) =>
      request<EgressPool>('/api/admin/upstreams/egress-pools', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (id: string, data: Partial<EgressPool> & { proxy_url?: string }) =>
      request<EgressPool>(`/api/admin/upstreams/egress-pools/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    delete: (id: string) =>
      request<void>(`/api/admin/upstreams/egress-pools/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    test: (id: string) =>
      request<EgressProbeResult>(`/api/admin/upstreams/egress-pools/${encodeURIComponent(id)}/test`, { method: 'POST' }),
    provisionCloudflare: (data: {
      account_id: string;
      api_token: string;
      gateway_id?: string;
      name?: string;
      collect_logs?: boolean;
      enable_cache?: boolean;
      region?: string;
    }) =>
      request<{
        pool: EgressPool;
        provider_type: string;
        target_url: string;
        already_exist?: boolean;
      }>('/api/admin/upstreams/egress-pools/provision/cloudflare', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    provisionDeno: (data: {
      access_token: string;
      project_name?: string;
      name?: string;
      region?: string;
    }) =>
      request<{
        pool: EgressPool;
        provider_type: string;
        target_url: string;
      }>('/api/admin/upstreams/egress-pools/provision/deno', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  },

  // Gateway Policies
  routing: {
    list: (params?: { limit?: number; cursor?: string }) => {
      const q = new URLSearchParams();
      if (params?.limit) q.set('limit', String(params.limit));
      if (params?.cursor) q.set('cursor', params.cursor);
      const qs = q.toString();
      return request<{ items: RoutingRule[]; next_cursor?: string }>(
        qs ? `/api/admin/gateway/routing-rules?${qs}` : '/api/admin/gateway/routing-rules'
      );
    },
    listAll: () =>
      fetchAllPages<RoutingRule>((cursor) => api.routing.list({ limit: 200, cursor })),
    create: (data: Partial<RoutingRule>) =>
      request<RoutingRule>('/api/admin/gateway/routing-rules', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (id: string, data: Partial<RoutingRule>) =>
      request<RoutingRule>(`/api/admin/gateway/routing-rules/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    delete: (id: string) =>
      request<void>(`/api/admin/gateway/routing-rules/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    toggle: (id: string, enabled: boolean) =>
      request<RoutingRule>(`/api/admin/gateway/routing-rules/${encodeURIComponent(id)}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      }),
    setProviders: (id: string, data: { provider_ids: string[]; weights: Record<string, number> }) =>
      request<RoutingRule>(`/api/admin/gateway/routing-rules/${encodeURIComponent(id)}/providers`, {
        // Backend hanya mendaftarkan POST untuk rute ini (B-223): PUT
        // membuat tombol "Simpan Providers" selalu gagal 405.
        method: 'POST',
        body: JSON.stringify(data),
      }),
  },

  rateLimits: {
    // B-1441: backend menerbitkan ListEnvelope ber-next_cursor; tipe
    // harus membawanya supaya halaman bisa menandai daftar tidak lengkap.
    list: () => request<{ items: RateLimit[]; next_cursor?: string }>('/api/admin/gateway/rate-limits'),
    create: (data: Partial<RateLimit>) =>
      request<RateLimit>('/api/admin/gateway/rate-limits', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    delete: (id: string) =>
      request<void>(`/api/admin/gateway/rate-limits/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  },

  budgets: {
    // B-1441: sama seperti rateLimits — next_cursor backend tidak boleh
    // gugur di lapisan tipe.
    list: (params?: { limit?: number; cursor?: string }) => {
      const q = new URLSearchParams();
      if (params?.limit) q.set('limit', String(params.limit));
      if (params?.cursor) q.set('cursor', params.cursor);
      const qs = q.toString();
      return request<{ items: Budget[]; next_cursor?: string }>(
        qs ? `/api/admin/gateway/budgets?${qs}` : '/api/admin/gateway/budgets'
      );
    },
    // FE-38 (PR-F2): memuat seluruh halaman mengikuti next_cursor (pola
    // listAll kunci/model), supaya anggaran ke-51+ tidak hilang senyap
    // dari pemetaan anggaran per kunci di halaman Kunci API.
    listAll: () =>
      fetchAllPages<Budget>((cursor) => api.budgets.list({ limit: 200, cursor })),
    create: (data: Partial<Budget>) =>
      request<Budget>('/api/admin/gateway/budgets', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    delete: (id: string) =>
      request<void>(`/api/admin/gateway/budgets/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    toggle: (id: string, enabled: boolean) =>
      request<Budget>(`/api/admin/gateway/budgets/${encodeURIComponent(id)}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      }),
    reset: (id: string) =>
      request<Budget>(`/api/admin/gateway/budgets/${encodeURIComponent(id)}/reset`, { method: 'POST' }),
  },

  // Grup filters.* DIHAPUS (B-286): tidak ada UI filter konten di
  // web dan tidak ada pemanggil mana pun; endpoint backend
  // /api/admin/gateway/content-filters tetap hidup untuk pemanggil
  // API langsung. Tambahkan kembali wrapper di sini bila UI-nya
  // dibangun.
  // Grup bans.* DIHAPUS (B-286): alasan yang sama — tanpa UI dan
  // tanpa pemanggil; endpoint backend /api/admin/gateway/bans
  // tetap hidup.

  breakers: {
    list: () => request<{ items: CircuitBreakerStatus[] }>('/api/admin/gateway/circuit-breakers'),
    reset: (providerId: string, model: string) =>
      request<void>('/api/admin/gateway/circuit-breakers/reset', {
        method: 'POST',
        body: JSON.stringify({ provider_id: providerId, model }),
      }),
  },

  // Access Control
  apiKeys: {
    list: (params?: Record<string, string | number | boolean | undefined | null>) => {
      const q = new URLSearchParams();
      if (params) {
        Object.entries(params).forEach(([k, v]) => {
          if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
        });
      }
      return request<{ items: APIKey[]; next_cursor?: string }>(`/api/admin/access/api-keys?${q.toString()}`);
    },
    listAll: () =>
      fetchAllPages<APIKey>((cursor) => api.apiKeys.list({ limit: 200, cursor })),
    // B-1438: backend menjawab KeyCreatedResponse BERSARANG
    // ({key:{id,...}, masked, raw_key}) untuk pembuatan dan rotasi —
    // mengetiknya APIKey datar membuat res.id selalu undefined.
    create: (data: Partial<APIKey>) =>
      request<KeyCreatedResponse>('/api/admin/access/api-keys', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    // B-1640: ubah kunci (PUT tri-state backend: field absen =
    // biarkan, null = hapus batas/kedaluwarsa). Hanya dipakai halaman
    // Client; halaman Kunci API tidak pernah memanggilnya.
    update: (id: string, data: Record<string, unknown>) =>
      request<APIKey>(`/api/admin/access/api-keys/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    rotate: (id: string) =>
      request<KeyCreatedResponse>(`/api/admin/access/api-keys/${encodeURIComponent(id)}/rotate`, { method: 'POST' }),
    remove: (id: string) =>
      request<{ status: string }>(`/api/admin/access/api-keys/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    toggle: (id: string, enabled: boolean) =>
      request<APIKey>(`/api/admin/access/api-keys/${encodeURIComponent(id)}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      }),
    getAllowed: (id: string) =>
      request<{ model_ids: string[]; provider_ids: string[] }>(`/api/admin/access/api-keys/${encodeURIComponent(id)}/allowed`),
    setAllowed: (id: string, data: { model_ids: string[]; provider_ids: string[] }) =>
      request<APIKey>(`/api/admin/access/api-keys/${encodeURIComponent(id)}/allowed`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
  },

  users: {
    list: (params?: Record<string, string | number | boolean | undefined | null>) => {
      const q = new URLSearchParams();
      if (params) {
        Object.entries(params).forEach(([k, v]) => {
          if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
        });
      }
      return request<{ items: User[]; next_cursor?: string }>(`/api/admin/access/users?${q.toString()}`);
    },
    // B-1440: memuat seluruh halaman mengikuti next_cursor (pola yang
    // sama dengan apiKeys.listAll), supaya pengguna ke-51+ tidak hilang
    // senyap dari halaman Users.
    listAll: () =>
      fetchAllPages<User>((cursor) => api.users.list({ limit: 200, cursor })),
    get: (id: string) => request<UserDetail>(`/api/admin/access/users/${encodeURIComponent(id)}`),
    create: (data: { email: string; name: string; password?: string; must_change_password?: boolean; role?: 'admin' | 'user' }) =>
      request<User>('/api/admin/access/users', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (id: string, data: { name?: string; status?: string; role?: 'admin' | 'user' }) =>
      request<User>(`/api/admin/access/users/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    delete: (id: string) =>
      request<{ status: string }>(`/api/admin/access/users/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    forceResetPassword: (id: string, tempPassword?: string) =>
      // Backend menjawab {status:"password_reset"}; temp password diisi admin di request.
      request<{ status: string }>(`/api/admin/access/users/${encodeURIComponent(id)}/force-reset-password`, {
        method: 'POST',
        body: JSON.stringify({ temp_password: tempPassword }),
      }),
    revokeSessions: (id: string) =>
      request<{ status: string; count: number }>(
        `/api/admin/access/users/${encodeURIComponent(id)}/revoke-sessions`,
        { method: 'POST' }
      ),
    // Buka kunci login manual (audit3 B-076): backend menjawab User akhir
    // (idempoten untuk akun yang memang tidak terkunci).
    unlock: (id: string) =>
      request<User>(`/api/admin/access/users/${encodeURIComponent(id)}/unlock`, {
        method: 'POST',
      }),
  },

  // Grup sessions.* DIHAPUS (B-286): tanpa UI dan tanpa pemanggil
  // (pencabutan sesi per-pengguna hidup lewat users.revokeSessions);
  // endpoint backend /api/admin/access/sessions tetap hidup.

  // Automation
  webhooks: {
    list: () => request<{ items: Webhook[] }>('/api/admin/automation/webhooks'),
    create: (data: { name: string; kind?: WebhookKind; config?: WebhookConfig | Record<string, unknown>; bot_token?: string; url?: string; events?: string[]; secret?: string; enabled?: boolean }) =>
      request<Webhook>('/api/admin/automation/webhooks', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (id: string, data: { name?: string; url?: string; config?: WebhookConfig | Record<string, unknown>; bot_token?: string; events?: string[]; secret?: string; enabled?: boolean; max_retries?: number; timeout_ms?: number }) =>
      request<Webhook>(`/api/admin/automation/webhooks/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    testDraft: (data: { kind?: WebhookKind; config?: WebhookConfig | Record<string, unknown>; bot_token?: string; url?: string; secret?: string; timeout_ms?: number }) =>
      request<{ status: string | number; status_code?: number; duration_ms: number; error?: string }>(
        '/api/admin/automation/webhooks/test-draft',
        { method: 'POST', body: JSON.stringify(data) }
      ),
    delete: (id: string) =>
      request<void>(`/api/admin/automation/webhooks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    toggle: (id: string, enabled: boolean) =>
      request<Webhook>(`/api/admin/automation/webhooks/${encodeURIComponent(id)}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      }),
    test: (id: string) =>
      request<{ status: string | number; status_code?: number; duration_ms: number; error?: string; response?: string }>(
        `/api/admin/automation/webhooks/${encodeURIComponent(id)}/test`,
        { method: 'POST' }
      ),
    // B-1442: handler membaca limit+cursor dan menerbitkan next_cursor;
    // wrapper dulu tidak menerima parameter paginasi sama sekali,
    // sehingga riwayat ke-51+ tidak terjangkau dari UI.
    getDeliveries: (webhookId: string, params?: { limit?: number; cursor?: string }) => {
      const q = new URLSearchParams();
      if (params?.limit) q.set('limit', String(params.limit));
      if (params?.cursor) q.set('cursor', params.cursor);
      return request<{ items: WebhookDelivery[]; next_cursor?: string }>(
        `/api/admin/automation/webhooks/${encodeURIComponent(webhookId)}/deliveries?${q.toString()}`
      );
    },
    getDelivery: (deliveryId: string) =>
      request<WebhookDelivery>(`/api/admin/automation/deliveries/${encodeURIComponent(deliveryId)}`),
  },

  // System
  system: {
    settings: () => request<{ items: { key: string; value: unknown; description?: string }[] }>('/api/admin/system/settings'),
    updateSetting: (key: string, value: unknown, description?: string) => {
      let rawVal = value;
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
          try {
            rawVal = JSON.parse(trimmed);
          } catch {
            rawVal = value;
          }
        }
      }
      return request<void>(`/api/admin/system/settings/${encodeURIComponent(key)}`, {
        method: 'PUT',
        body: JSON.stringify({ value: rawVal, description }),
      });
    },
    deleteSetting: (key: string) =>
      request<void>(`/api/admin/system/settings/${encodeURIComponent(key)}`, {
        method: 'DELETE',
      }),
    jobs: () => request<{ items: BackgroundJob[] }>('/api/admin/system/jobs'),
    triggerJob: (name: string) =>
      request<{ status: string; job: string; message: string }>(`/api/admin/system/jobs/${encodeURIComponent(name)}/run`, { method: 'POST' }),
    auditLogs: (params?: Record<string, string | number | boolean | undefined | null>) => {
      const q = new URLSearchParams();
      if (params) {
        Object.entries(params).forEach(([k, v]) => {
          if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
        });
      }
      return request<{ items: AuditLogEntry[]; next_cursor?: string }>(`/api/admin/system/audit-logs?${q.toString()}`);
    },
    diagnostics: () => request<Diagnostics>('/api/admin/system/diagnostics'),
    overview: () => request<SystemOverview>('/api/admin/system/overview'),
    cacheStats: () => request<ResponseCacheStats>('/api/admin/system/cache'),
    flushCache: () =>
      request<{ deleted: number; engine_available: boolean; message: string }>(
        '/api/admin/system/cache/flush',
        { method: 'POST' },
      ),
    updateCacheSettings: (enabled: boolean, ttlSeconds: number) =>
      request<{ enabled: boolean; ttl_seconds: number; message: string }>('/api/admin/system/cache/settings', {
        method: 'POST',
        body: JSON.stringify({ enabled, ttl_seconds: ttlSeconds }),
      }),
    domain: {
      get: () => request<DomainConfig>('/api/admin/system/domain'),
      update: (data: DomainUpdateRequest) =>
        request<DomainConfig>('/api/admin/system/domain', {
          method: 'POST',
          body: JSON.stringify(data),
        }),
      delete: () =>
        request<{ status: string }>('/api/admin/system/domain', {
          method: 'DELETE',
        }),
    },
    backup: {
      status: () => request<BackupStatusResponse>('/api/admin/system/backup/status'),
      // download mengunduh dump lewat POST — sejak audit3 B-045 ekspor bukan
      // lagi GET (dump penuh wajib melewati CSRF, tautan polos tidak boleh
      // memicunya). Respons biner disimpan sebagai berkas lewat object URL;
      // respons error JSON diurai menjadi ApiError, TIDAK terunduh sebagai
      // berkas "cadangan" berisi JSON.
      download: async (format: 'sql.gz' | 'sql' = 'sql.gz'): Promise<void> => {
        const headers = new Headers();
        const csrf = getCsrfToken();
        if (csrf) {
          headers.set('X-CSRF-Token', csrf);
        }
        // Ekspor cadangan bisa lama (dump penuh), jadi tenggatnya lebih
        // longgar dari request biasa — tetapi tetap ada (V-FF-23): unduhan
        // yang macet tidak boleh menggantung tanpa batas.
        // Blob dibaca di dalam tenggat yang sama (ronde 7).
        const { blob, disposition } = await fetchBertenggat(
          `/api/admin/system/backup/export?format=${format}`,
          {
            method: 'POST',
            headers,
            credentials: 'same-origin',
          },
          120_000,
          async (res) => {
            if (!res.ok) {
              if (res.status === 401) {
                window.dispatchEvent(new CustomEvent('routex:unauthorized'));
              }
              let code = 'unknown_error';
              let message = t('umum.terjadiKesalahanSistem');
              let kunciPesan: KunciBahasa | undefined = 'umum.terjadiKesalahanSistem';
              try {
                const data: unknown = await res.json();
                const errObj = (data && typeof data === 'object' && 'error' in data && data.error && typeof data.error === 'object')
                  ? (data.error as Record<string, unknown>)
                  : undefined;
                if (typeof errObj?.code === 'string') code = errObj.code;
                if (typeof errObj?.message === 'string') {
                  message = errObj.message;
                  kunciPesan = undefined;
                }
              } catch (err) {
                if ((err as { name?: string } | null)?.name === 'AbortError') throw err;
                // Badan error bukan JSON — pertahankan pesan generik.
              }
              throw new ApiError(res.status, code, message, undefined, kunciPesan);
            }
            return {
              blob: await res.blob(),
              disposition: res.headers.get('content-disposition') || '',
            };
          },
        );
        const cocok = disposition.match(/filename="?([^";]+)"?/);
        const fileName = cocok ? cocok[1] : `routex_backup.${format}`;
        const objectUrl = URL.createObjectURL(blob);
        const tautan = document.createElement('a');
        tautan.href = objectUrl;
        tautan.download = fileName;
        document.body.appendChild(tautan);
        tautan.click();
        tautan.remove();
        URL.revokeObjectURL(objectUrl);
      },
      restore: async (file: File) => {
        const formData = new FormData();
        formData.append('file', file);
        return request<BackupRestoreResponse>('/api/admin/system/backup/restore', {
          method: 'POST',
          body: formData,
        });
      },
      // Reset Data (B-1676): server menulis cadangan pg_dump lebih
      // dulu sebelum menghapus, jadi tenggatnya dilonggarkan ke
      // 120 detik menyamai ekspor cadangan.
      resetData: (scope: ResetDataScope, confirmation: string) =>
        request<ResetDataResponse>('/api/admin/system/reset-data', {
          method: 'POST',
          body: JSON.stringify({ scope, confirmation }),
          timeoutMs: 120_000,
        }),
    },
  },

  // Integrasi CLI (Fitur 4)
  cli: {
    detected: () => request<CLIDetectedResponse>('/api/admin/cli/detected'),
    configure: (data: CLIConfigureRequest) =>
      request<CLIConfigureResponse>('/api/admin/cli/configure', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    exportScript: () => request<CLIExportScriptResponse>('/api/admin/cli/env-export'),
  },
};
