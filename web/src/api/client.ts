// Route-X API Client
import type {
  Principal,
  BackupRestoreResponse,
  ResetDataResponse,
  ResetDataScope,
  SetupHintResponse,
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
import { request } from './request';
import { grupProviders, grupCredentials, grupModels, grupEgress } from './penyedia';
import { grupRouting, grupRateLimits, grupBudgets, grupBreakers, grupApiKeys, grupUsers, grupWebhooks } from './kelola';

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
  providers: grupProviders,
  credentials: grupCredentials,
  models: grupModels,
  egress: grupEgress,

  // Gateway Policies
  routing: grupRouting,
  rateLimits: grupRateLimits,
  budgets: grupBudgets,
  breakers: grupBreakers,

  // Access Control
  apiKeys: grupApiKeys,
  users: grupUsers,

  // Automation
  webhooks: grupWebhooks,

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
