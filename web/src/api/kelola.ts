// Route-X API Client — grup routing/rate-limit/budget/breaker/kunci/pengguna/webhook (B-1904 R6 tahap 4, pindah utuh dari
// client.ts; dedent 2 spasi seragam). Dirakit fasad client.ts;
// konsumen luar tetap mengimpor dari './client'.
import type {
  RoutingRule,
  SimulasiRoutingHasil,
  SimulasiRoutingMasukan,
  RateLimit,
  Budget,
  CircuitBreakerStatus,
  APIKey,
  KeyCreatedResponse,
  User,
  UserDetail,
  Webhook,
  WebhookConfig,
  WebhookDelivery,
  WebhookKind,
} from '../types';
import { fetchAllPages, request } from './request';

// Gateway Policies
export const grupRouting = {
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
    fetchAllPages<RoutingRule>((cursor) => grupRouting.list({ limit: 200, cursor })),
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
  // Simulasi keputusan awal (D13): baca-saja di server (tanpa
  // inferensi, tanpa mutasi); mesin routing tidak digandakan di UI,
  // panel hanya menampilkan penjelasan server apa adanya.
  simulate: (data: SimulasiRoutingMasukan) =>
    request<SimulasiRoutingHasil>('/api/admin/gateway/routing-rules/simulate', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};

export const grupRateLimits = {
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
};

export const grupBudgets = {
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
    fetchAllPages<Budget>((cursor) => grupBudgets.list({ limit: 200, cursor })),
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
};

// Grup filters.* DIHAPUS (B-286): tidak ada UI filter konten di
// web dan tidak ada pemanggil mana pun; endpoint backend
// /api/admin/gateway/content-filters tetap hidup untuk pemanggil
// API langsung. Tambahkan kembali wrapper di sini bila UI-nya
// dibangun.
// Grup bans.* DIHAPUS (B-286): alasan yang sama — tanpa UI dan
// tanpa pemanggil; endpoint backend /api/admin/gateway/bans
// tetap hidup.

export const grupBreakers = {
  list: () => request<{ items: CircuitBreakerStatus[] }>('/api/admin/gateway/circuit-breakers'),
  reset: (providerId: string, model: string) =>
    request<void>('/api/admin/gateway/circuit-breakers/reset', {
      method: 'POST',
      body: JSON.stringify({ provider_id: providerId, model }),
    }),
};

// Access Control
export const grupApiKeys = {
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
    fetchAllPages<APIKey>((cursor) => grupApiKeys.list({ limit: 200, cursor })),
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
};

export const grupUsers = {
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
    fetchAllPages<User>((cursor) => grupUsers.list({ limit: 200, cursor })),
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
};

// Grup sessions.* DIHAPUS (B-286): tanpa UI dan tanpa pemanggil
// (pencabutan sesi per-pengguna hidup lewat users.revokeSessions);
// endpoint backend /api/admin/access/sessions tetap hidup.

// Automation
export const grupWebhooks = {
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
};
