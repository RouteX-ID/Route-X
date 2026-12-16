// Route-X API Client — fasad (B-1904 R6). Implementasi hidup di
// inti.ts (transport), request.ts (dedupe/scope/request), dan berkas
// grup penyedia.ts/kelola.ts/sistem.ts; konsumen tetap mengimpor dari
// berkas ini dan bentuk `api` tidak berubah.
import { grupAuth, grupObservability, grupRequests, grupSystem, grupCli } from './sistem';
import { grupProviders, grupCredentials, grupModels, grupEgress } from './penyedia';
import { grupRouting, grupRateLimits, grupBudgets, grupBreakers, grupApiKeys, grupUsers, grupWebhooks } from './kelola';

export { ApiError, setCsrfToken } from './inti';

export const api = {
  // Auth
  auth: grupAuth,

  // Observability
  observability: grupObservability,

  // Requests
  requests: grupRequests,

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
  system: grupSystem,

  // Integrasi CLI (Fitur 4)
  cli: grupCli,
};
