// Route-X API Client — grup penyedia/kredensial/model/egress (B-1904 R6 tahap 3, pindah utuh dari
// client.ts; dedent 2 spasi seragam). Dirakit fasad client.ts;
// konsumen luar tetap mengimpor dari './client'.
import type {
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
} from '../types';
import { fetchAllPages, request } from './request';

export const grupProviders = {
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
    fetchAllPages<Provider>((cursor) => grupProviders.list({ limit: 200, cursor })),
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
  models: (id: string, signal?: AbortSignal) =>
    request<{ items: ProviderModel[] }>(`/api/admin/upstreams/providers/${encodeURIComponent(id)}/models`, { signal }),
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
  // Kuota per sesi OAuth: refresh=false memakai cache backend bila ada
  // (cache kosong / hasil gagal tak tersimpan tetap memanggil upstream,
  // review 6454452066); refresh=true memaksa pengambilan segar. Nilai boolean
  // ditulis literal sesudah "?" mengikuti pola observability/summary —
  // ekspresi kondisional yang memuat "?" di dalam ${} memutus literal
  // URL sebelum kurungnya tertutup dan gerbang yatim (B-314) tidak lagi
  // mengenali panggilan ini sebagai pemanggil endpoint-nya.
  // Review 6452445830: signal identitas per muat dari pemanggil
  // — GET ber-signal melewati dedup request.ts, sehingga muat
  // kuota epoch baru tidak meminjam promise GET identik epoch
  // lama (galat pra-reload tidak muncul lagi lewat dedup).
  // Signal itu tidak pernah diabort pemanggil; penyelesaian
  // tetap dinilai cek generasi+epoch di CredentialsTab.
  oauthSessionQuota: (id: string, sessionId: string, refresh = false, signal?: AbortSignal) =>
    request<KuotaSesi>(
      `/api/admin/upstreams/providers/${encodeURIComponent(id)}/oauth/sessions/${encodeURIComponent(sessionId)}/quota?refresh=${refresh}`,
      { signal }
    ),
};

export const grupCredentials = {
  // Sapuan review 6467147286: signal opsional untuk bacaan
  // assignment yang menjadi prasyarat kesegaran cek konflik
  // pilihan egress tertunda — GET ber-signal melewati dedup
  // request.ts, jadi bacaan itu tidak meminjam promise daftar
  // yang mulai berjalan sebelum konsol lain mengubah
  // assignment. Signal tidak pernah diabort pemanggil; tanpa
  // signal perilaku dedup lama tetap untuk bacaan tampilan.
  list: (providerId: string, signal?: AbortSignal) =>
    request<{ items: Credential[] }>(`/api/admin/upstreams/providers/${encodeURIComponent(providerId)}/credentials`, { signal }),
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
};

export const grupModels = {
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
    fetchAllPages<Model>((cursor) => grupModels.list({ limit: 200, cursor })),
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
  pricingHistory: (mappingId: string, signal?: AbortSignal) =>
    request<{ items: Price[] }>(`/api/admin/upstreams/models/mappings/${encodeURIComponent(mappingId)}/pricing/history`, { signal }),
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
};

export const grupEgress = {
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
};
