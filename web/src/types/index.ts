// Route-X Domain Types

export interface User {
  id: string;
  email: string;
  display_name: string;
  status: 'active' | 'disabled' | 'locked';
  // Keadaan kunci brute force dari DTO backend: locked_until terisi dan
  // masih di masa depan berarti akun terkunci sementara walau statusnya
  // active (dasar tampilnya tombol Buka Kunci, audit3 B-076).
  failed_login_attempts?: number;
  locked_until?: string | null;
  must_change_password: boolean;
  // Kewenangan sungguhan dari backend (B-102): true = admin penuh.
  is_admin?: boolean;
  created_at: string;
  updated_at: string;
  last_login_at?: string;
  roles?: string[];
}

export interface Principal {
  user: User;
  session_id?: string;
  roles: string[];
  permissions: string[];
  session: {
    id: string;
    ip: string;
    user_agent: string;
    expires_at: string;
    created_at: string;
  };
  csrf_token?: string;
  must_change_password?: boolean;
}

export interface Provider {
  id: string;
  name: string;
  display_name: string;
  kind: string;
  base_url: string;
  enabled: boolean;
  priority: number;
  weight: number;
  timeout_ms: number;
  max_retries: number;
  consecutive_failures: number;
  last_health_status?: string;
  last_health_at?: string;
  // B-1841: null eksplisit — backend menulis NULL bila probe tidak
  // pernah berjalan (adapter gagal disiapkan); 0 berarti terukur.
  last_latency_ms?: number | null;
  rate_limit_rpm?: number;
  rate_limit_tpm?: number;
  max_concurrent?: number;
  egress_pool_id?: string;
  credential_strategy?: 'round_robin' | 'priority';
  // B-1267: sakelar mitigasi Antigravity — system prompt diteruskan
  // sebagai pesan user. Selalu dikirim DTO; opsional di tipe ini
  // mengikuti pola field turunan server lain di berkas ini.
  system_as_user?: boolean;
  created_at: string;
  updated_at: string;
}

export interface Credential {
  id: string;
  provider_id: string;
  label: string;
  masked_hint: string;
  enabled: boolean;
  priority?: number;
  // B-1255: penanda utama dari server, diturunkan dari logika seleksi
  // (Active()) untuk strategi 'priority' — bukan posisi daftar.
  is_primary?: boolean;
  // B-1293: jumlah kegagalan auth yang tercatat; ikut menentukan
  // urutan failover Active() (pemecah seri sesudah priority) dan
  // karenanya nomor "Cadangan #N".
  auth_failures?: number;
  weight: number;
  expires_at?: string;
  egress_pool_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface OAuthSession {
  id: string;
  provider_id: string;
  credential_id: string;
  account_email: string;
  account_name?: string;
  client_id: string;
  redirect_uri: string;
  scopes: string[];
  last_refreshed_at?: string;
  last_refresh_error?: string;
  enabled: boolean;
  expires_at?: string;
  masked_hint?: string;
  egress_pool_id?: string | null;
  created_at: string;
  updated_at: string;
}

// Kuota per sesi OAuth (fase fitur kuota provider): DTO dari
// GET /api/admin/upstreams/providers/{id}/oauth/sessions/{session_id}/quota.
// Makna jujur yang wajib dijaga pemanggil: remaining_fraction null berarti
// upstream TIDAK memberi angka — bukan 0% dan bukan 100%. Status selain
// 'ok' adalah keadaan gagal/tidak-ada-data yang dibawa sebagai pesan di
// dalam DTO (respons HTTP tetap 200), bukan bar kuota.
export interface KuotaBucket {
  bucket_id: string;
  display_name: string;
  window: string;
  remaining_fraction: number | null;
  reset_time: string;
  disabled: boolean;
}

export interface KuotaGrup {
  display_name: string;
  buckets: KuotaBucket[];
}

export type StatusKuotaSesi =
  | 'ok'
  | 'tidak_ada_data'
  | 'token_kedaluwarsa'
  | 'akses_ditolak'
  | 'egress_tidak_tersedia'
  | 'gagal';

export interface KuotaSesi {
  session_id: string;
  account_email: string;
  status: StatusKuotaSesi;
  pesan?: string;
  diambil_pada: string;
  dari_cache: boolean;
  groups: KuotaGrup[];
}

interface ModelProviderSummary {
  provider_id: string;
  provider_name: string;
  display_name: string;
  upstream_model_name: string;
}

export interface Model {
  id: string;
  model_id: string;
  display_name: string;
  family?: string;
  context_window?: number;
  max_output_tokens?: number;
  capabilities: string[];
  enabled: boolean;
  routing_priority: number;
  routing_strategy?: string;
  created_at: string;
  updated_at: string;
  providers?: ModelProviderSummary[];
}

export interface ModelAlias {
  id: string;
  alias: string;
  model_id: string;
  created_at: string;
}

export interface ProviderModel {
  id: string;
  model_id: string;
  provider_id: string;
  upstream_model_name: string;
  priority?: number;
  weight?: number;
  enabled: boolean;
  created_at: string;
}

export interface Price {
  id: string;
  provider_model_id: string;
  input_per_1m_usd: string;
  output_per_1m_usd: string;
  cached_input_per_1m_usd?: string | null;
  reasoning_per_1m_usd?: string | null;
  currency: string;
  effective_from: string;
  // effective_to null/absen berarti baris harga masih terbuka; apakah baris
  // itu yang menagih saat ini ditentukan rentang efektifnya (lihat
  // hargaEfektifSekarang di PricingDrawer), bukan kolom ini saja.
  effective_to?: string | null;
  source?: string;
  created_at: string;
  created_by?: string | null;
}

// ReferencePrice adalah tawaran harga acuan dari katalog bawaan untuk satu
// pemetaan (audit3 V-AB-12). available=false berarti katalog tidak punya
// acuan untuk model upstream itu — bukan angka nol.
export interface ReferencePrice {
  available: boolean;
  provider_kind: string;
  upstream_model: string;
  // Saat available=false backend mengirim null (bukan absen) untuk ketiga
  // harga ini — terverifikasi QA live Langkah 4.
  input_per_1m_usd?: string | null;
  output_per_1m_usd?: string | null;
  cached_input_per_1m_usd?: string | null;
  source?: string;
  fetched_on?: string;
}

export interface EgressPool {
  id: string;
  name: string;
  // Deskripsi bebas dari API (B-116): selalu string, "" bila tidak diisi.
  description: string;
  kind: string;
  masked_hint?: string;
  enabled: boolean;
  weight: number;
  region?: string;
  last_health_status?: 'healthy' | 'unhealthy' | string;
  last_health_at?: string;
  // B-1841: null eksplisit — backend menulis NULL bila probe tidak
  // pernah berjalan; 0 berarti terukur (sama seperti Provider).
  last_latency_ms?: number | null;
  created_at: string;
  updated_at?: string;
}

export interface EgressProbeResult {
  status: 'healthy' | 'unhealthy';
  success?: boolean;
  latency_ms?: number;
  exit_ip?: string;
  country?: string;
  datacenter?: string;
  http_status?: number;
  checked_at: string;
  message: string;
  error?: string;
}

interface ComboPipeline {
  // Strategi mengurutkan kandidat gabungan. Hanya 4 strategi UI yang diterima
  // constraint migrasi 0014; backend menolak nilai lain (termasuk weighted/capability
  // yang valid di enum Go tapi tidak disuguhkan UI) dengan 400.
  strategy: 'priority' | 'round_robin' | 'lowest_latency' | 'lowest_cost';
  // Anggaran TOTAL percobaan lintas seluruh model, bukan per model. attempts:3 dengan
  // tiga model hanya memicu maksimal 3 request upstream, lalu berhenti.
  attempts: number;
  // Daftar model_id terurut. Urutannya preferensi fallback — strategi priority bisa
  // menggesernya karena mengurutkan per prioritas provider (lihat komentar backend
  // ComboPipeline.Models). Maksimal 8, tanpa duplikat, tanpa elemen kosong.
  models: string[];
}

export interface RoutingRule {
  id: string;
  name: string;
  description?: string;
  priority: number;
  match_model_id?: string;
  match_api_key_id?: string;
  match_capabilities: string[];
  strategy: string;
  max_attempts: number;
  backoff_ms: number;
  failure_threshold: number;
  open_duration_ms: number;
  half_open_probes: number;
  enabled: boolean;
  created_at: string;
  updated_at: string;
  providers?: {
    provider_id: string;
    position: number;
    weight?: number;
  }[];
  // ID provider upstream yang dipetakan pada aturan (payload admin create/update)
  provider_ids?: string[];
  // Pemetaan bobot untuk load balancing multi-provider
  weights?: Record<string, number>;
  // Pipeline combo jsonb (migrasi 0014). null/undefined = Model Only (jalur lama).
  // Diisi = Combo Model: klien memanggil satu pengenal stabil, gateway menjalankan
  // resep multi-model dengan anggaran attempts di atas.
  pipeline?: ComboPipeline | null;
  // Pengenal virtual endpoint. Klien memanggil alias ini alih-alih nama model.
  // Terisi WAJIB pipeline != null (backend menolak "alias yatim" dengan 400).
  virtual_alias?: string | null;
}

// Simulasi keputusan routing (D13): cermin kontrak POST
// /api/admin/gateway/routing-rules/simulate. hipotesis selalu true —
// ini keputusan awal hipotetis atas keadaan saat dihitung, bukan
// jalur yang pernah atau akan pasti terjadi. catatan/alasan adalah
// kode stabil server; teksnya milik kamus tampilan.
export interface SimulasiRoutingMasukan {
  model_id: string;
  capabilities: string[];
  streaming: boolean;
  input_tokens: number;
  output_tokens: number;
}

interface SimulasiKandidat {
  urutan: number;
  provider_id: string;
  provider_name: string;
  upstream_model_name: string;
  prioritas: number;
  bobot_efektif: number;
  peluang_persen?: number;
  maks_konteks: number | null;
  supports_vision: boolean | null;
  supports_reasoning: boolean | null;
  latensi_ms: number | null;
  biaya_usd: string | null;
}

interface SimulasiGugur {
  provider_id: string;
  provider_name: string;
  upstream_model_name: string;
  alasan: string;
}

export interface SimulasiRoutingHasil {
  hipotesis: boolean;
  dihitung_at: string;
  model: { id: string; model_id: string; aktif: boolean };
  aturan: { id: string; name: string; strategy: string; combo: boolean } | null;
  strategi: string;
  masukan: SimulasiRoutingMasukan & { capabilities: string[] };
  kandidat: SimulasiKandidat[];
  gugur: SimulasiGugur[];
  catatan: string[];
}

export interface RateLimit {
  id: string;
  scope: string;
  scope_id: string;
  requests_per_second?: number;
  requests_per_minute?: number;
  tokens_per_minute?: number;
  daily_request_limit?: number;
  monthly_request_limit?: number;
  daily_token_limit?: number;
  monthly_token_limit?: number;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface Budget {
  id: string;
  name: string;
  description?: string;
  scope: string;
  scope_id?: string;
  period: string;
  max_spend_usd: string;
  limit_usd?: string;
  spent_usd: string;
  alert_threshold: number;
  alert_threshold_pct?: number;
  alerted_at?: string | null;
  exceeded_alerted_at?: string | null;
  action: string;
  action_on_exceed?: string;
  period_start: string;
  period_end: string;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface CircuitBreakerStatus {
  provider_id: string;
  model: string;
  state: 'closed' | 'open' | 'half_open' | 'unknown';
  failure_count: number;
  last_failure_at?: string;
  next_probe_at?: string;
}

export interface APIKey {
  id: string;
  name: string;
  masked_key: string;
  prefix?: string;
  // B-1640: field yang SUDAH dikirim KeyDTO backend tetapi belum
  // dideklarasikan di sini (owner, status, batas harian/bulanan,
  // allowlist IP, cap waktu cabut) — murni deklarasi aditif.
  owner_user_id?: string;
  last4?: string;
  status?: string;
  daily_request_limit?: number;
  monthly_request_limit?: number;
  daily_token_limit?: number;
  monthly_token_limit?: number;
  ip_allowlist?: string[];
  revoked_at?: string;
  scopes: string[];
  allowed_models: string[];
  allowed_providers: string[];
  rpm_limit?: number;
  tpm_limit?: number;
  rate_limit_rps?: number;
  rate_limit_rpm?: number;
  rate_limit_tpm?: number;
  model_ids?: string[];
  provider_ids?: string[];
  budget_limit_usd?: string;
  enabled: boolean;
  expires_at?: string;
  created_at: string;
  updated_at: string;
  last_used_at?: string;
  raw_key?: string; // Hanya saat pertama dibuat atau dirotasi
}

// KeyCreatedResponse adalah bentuk respons POST pembuatan & rotasi kunci
// API di backend (internal/admin/dto.go): kunci terbungkus di `key`,
// raw_key di tingkat atas. B-1438: wrapper klien dulu mengetiknya sebagai
// APIKey datar, sehingga res.id selalu undefined di halaman.
export interface KeyCreatedResponse {
  key: APIKey;
  masked: string;
  raw_key: string;
}

// SetupHintResponse hanya berisi petunjuk onboarding, bukan kredensial.
// Field password default sengaja tidak ada: endpoint /setup-hint adalah rute publik
// tanpa autentikasi, jadi tidak boleh mengirim kata sandi admin ke browser.
export interface SetupHintResponse {
  has_default_admin: boolean;
  default_email?: string;
  message?: string;
}

export interface UserDetail {
  user: User;
  roles: string[];
  permissions: string[];
}

export type WebhookKind = 'generic' | 'discord' | 'telegram' | 'slack';

export interface WebhookConfigDiscord {
  username?: string;
}

export interface WebhookConfigTelegram {
  chat_id: string;
  message_thread_id?: number;
  disable_notification?: boolean;
}

export type WebhookConfig = WebhookConfigDiscord | WebhookConfigTelegram | Record<string, never>;

export interface Webhook {
  id: string;
  name: string;
  url: string;
  url_display?: string;
  kind?: WebhookKind;
  config?: WebhookConfig;
  events: string[];
  masked_hint: string;
  enabled: boolean;
  max_retries: number;
  timeout_ms: number;
  consecutive_failures: number;
  last_delivery_at?: string;
  last_delivery_status?: string;
  created_at: string;
  updated_at: string;
}

export interface WebhookDelivery {
  id: number;
  webhook_id: string;
  event: string;
  payload?: unknown;
  status: string;
  attempt_count: number;
  next_attempt_at: string;
  response_status_code?: number;
  error_message?: string;
  created_at: string;
  delivered_at?: string;
}

export interface RequestLog {
  id: string;
  request_id: string;
  provider_id?: string;
  provider_name?: string;
  model_id?: string;
  requested_model?: string;
  api_key_id?: string;
  api_key_name?: string;
  // D05: endpoint sudah dikirim TrafficRowDTO backend
  // (internal/admin/dto.go) tetapi belum dideklarasikan di sini —
  // deklarasi aditif agar bukti respons pertama dapat membedakan
  // inferensi klien /v1/* dari diagnostik uji-model admin.
  endpoint?: string;
  status_code: number;
  duration_ms: number;
  ttft_ms?: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost_usd: string;
  // B-190: true berarti cost_usd "0" adalah "belum berharga", bukan
  // gratis — tampilkan label "Belum Ada Harga" (labelStatusBiaya), bukan $0.
  unpriced?: boolean;
  // Fase 45/W2-01: sumber angka token baris ini. 'lantai' berarti
  // sedikitnya satu sisi token adalah taksiran finalisasi, bukan
  // laporan upstream — wajib ditandai di layar. null/tiada berarti
  // tidak tercatat (baris warisan), BUKAN terbukti upstream.
  usage_source?: 'upstream' | 'lantai' | null;
  error_type?: string;
  error_message?: string;
  client_ip: string;
  is_stream: boolean;
  created_at: string;
}

// Kontrak mengikuti TrafficEventDTO (internal/admin/dto.go:264): field utama
// label event adalah `kind`, bukan `event_type`.
export interface RequestEvent {
  seq: number;
  kind: string;
  provider_id?: string;
  provider_name?: string;
  upstream_model?: string;
  status_code?: number;
  latency_ms?: number;
  error_kind?: string;
  error_message?: string;
  detail?: unknown;
  created_at: string;
}

// Kontrak mengikuti TrafficPayloadDTO (internal/admin/dto.go:289): bodies dikirim
// sebagai JSON mentah (json.RawMessage), bukan teks prompt/response siap pakai.
export interface RequestPayload {
  request_headers?: unknown;
  request_body?: unknown;
  response_headers?: unknown;
  response_body?: unknown;
  truncated?: boolean;
  size_bytes?: number;
}

export interface ObservabilitySummary {
  window: string;
  total_requests: number;
  success_requests: number;
  error_requests: number;
  // B-1315: null bila jendela tidak memuat permintaan apa pun
  // (API menerbitkan null, bukan 0, agar "belum terukur" terbedakan
  // dari "semua permintaan berhasil"). Pembaca memakai ?? dan
  // penjaga nol-permintaan B-617/B-284.
  error_rate: number | null;
  total_tokens: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_cost_usd: string;
  // B-190: jumlah request belum berharga dalam jendela; tidak termasuk
  // di total_cost_usd dan wajib dinyatakan di samping total biaya.
  unpriced_requests?: number;
  // B-1383: null bila jendela tidak memuat sampel latensi apa pun
  // (API menerbitkan null, bukan 0, agar "belum terukur" terbedakan
  // dari rata-rata terukur 0 ms). Pembaca memakai ?? dan penjaga
  // nol-permintaan yang sudah ada. FE-30 (PR-F5): p95 menyusul avg —
  // backend mengirim pointer nil yang sama untuk keduanya.
  avg_latency_ms: number | null;
  p95_latency_ms: number | null;
  active_providers: number;
  circuit_breakers_open: number;
}

// Kontrak mengikuti TrafficPointDTO (internal/admin/dto.go:129): biaya dikirim
// sebagai string presisi desimal, BUKAN number — harus dikonversi saat plot.
export interface TimeSeriesPoint {
  timestamp: string;
  requests: number;
  errors: number;
  tokens: number;
  cost_usd: string;
  // FE-30 (PR-F5): backend TrafficPointDTO mengirim *float64 —
  // null bila bucket tidak memuat sampel latensi (bukan 0 ms).
  p50_latency_ms: number | null;
  p95_latency_ms: number | null;
}

export interface BreakdownItem {
  id: string;
  name: string;
  requests: number;
  // FE-01 (issue #49): nama field mengikuti DTO backend
  // (TrafficSliceDTO.total_tokens); nama lama 'tokens' tidak pernah
  // dikirim server sehingga kartu klien selalu membaca undefined.
  total_tokens: number;
  cost_usd: string;
  percentage: number;
}

export interface BackgroundJob {
  name: string;
  interval: string;
  last_run_at?: string;
  // Backend menghilangkan field ini (omitempty) sebelum job pernah
  // berjalan, jadi keadaan pra-jalankan-pertama tiba sebagai undefined
  // (atau '' bila suatu saat dikirim eksplisit) — BUKAN salah satu
  // status jalan. UI menanganinya sebagai keadaan netral 'Siaga'
  // (B-594), bukan kegagalan (B-599).
  last_status?: 'ok' | 'failed' | 'running' | 'idle' | '';
  last_duration_ms?: number;
  last_error?: string;
}

export interface AuditLogEntry {
  id: number;
  occurred_at: string;
  actor_user_id?: string;
  actor_email?: string;
  actor_role?: string;
  action: string;
  resource_type: string;
  resource_id?: string;
  ip?: string;
  user_agent?: string;
  request_id?: string;
  metadata?: Record<string, unknown>;
}

interface DiagnosticsMemory {
  alloc_bytes: number;
  total_alloc_bytes: number;
  sys_bytes: number;
  num_gc: number;
}

export interface Diagnostics {
  version?: string;
  commit?: string;
  built_at?: string;
  uptime_seconds: number;
  go_version: string;
  num_goroutine: number;
  num_cpu?: number;
  memory?: DiagnosticsMemory;
  num_gc?: number;
  db_pool?: {
    total_conns: number;
    idle_conns: number;
    acquired_conns: number;
    max_conns: number;
  };
}

export interface SystemOverview {
  pid: number;
  os_arch: string;
  uptime_seconds: number;
  go_version: string;
  in_flight_requests: number;
  process_rss_bytes: number;
  host_ram_total_bytes: number;
  host_ram_used_bytes: number;
  container_ram_bytes: number;
  go_heap_bytes: number;
  go_sys_bytes: number;
  stack_inuse_bytes: number;
  num_gc: number;
  net_total_bytes: number;
  net_recv_bytes: number;
  net_sent_bytes: number;
  net_rate_mb_s: number;
  net_recv_rate_mb_s: number;
  net_sent_rate_mb_s: number;
  egress_total_routes: number;
  egress_http_count: number;
  egress_active_mode: string;
  container_cpu_cap: number;
  proxy_cpu_pct: number;
  host_cpu_pct: number;
  num_goroutine: number;
}

export interface ResponseCacheStats {
  enabled: boolean;
  ttl_seconds: number;
  hits: number;
  misses: number;
  total_entries: number;
}

export interface CLITool {
  id: string;
  name: string;
  description: string;
  category: string;
  installed: boolean;
  path?: string;
  version?: string;
  config_path?: string;
  supported_modes: string[];
  active_mode: 'model_only' | 'routing' | 'combo';
  active_target: string;
  env_vars: Record<string, string>;
  env_var_api_key?: string;
  export_snippet: string;
  updated_at?: string;
  // false bila tool secara arsitektur tidak dapat diarahkan ke
  // gateway Route-X; unsupported_reason menjelaskannya (backend yang
  // menentukan — UI hanya menampilkannya apa adanya).
  gateway_supported?: boolean;
  unsupported_reason?: string;
}

export interface CLIDetectedResponse {
  tools: CLITool[];
  total_detected: number;
  total_available: number;
  gateway_url: string;
  default_env_file: string;
}

export interface CLIConfigureRequest {
  tool_id: string;
  mode: 'model_only' | 'routing' | 'combo';
  target: string;
  api_key?: string;
  gateway_url?: string;
}

export interface CLIConfigureResponse {
  success: boolean;
  tool: CLITool;
  message: string;
  config_file?: string;
  export_snippet: string;
}

export interface CLIExportScriptResponse {
  content: string;
  file_path: string;
}

export interface DomainConfig {
  domain: string;
  // B-1630: di kabel, mode juga bisa "installer" (penanda sumber
  // status dari backend, B-116) — bukan metode SSL tersimpan.
  mode: 'letsencrypt' | 'cloudflare' | 'installer';
  status: 'unconfigured' | 'verifying' | 'active' | 'warning' | 'error';
  public_url: string;
  base_url: string;
  server_ip: string;
  resolved_ips?: string[];
  dns_matched: boolean;
  last_checked?: string;
  message?: string;
}

export interface DomainUpdateRequest {
  domain: string;
  mode: 'letsencrypt' | 'cloudflare';
}

// BackupRestoreResponse mencerminkan DTO backend (B-1444): `peringatan`
// terisi bila restore berhasil TETAPI langkah pendamping wajibnya gagal
// (B-475) — nilainya wajib menjangkau operator, bukan hilang senyap.
export interface BackupRestoreResponse {
  status: string;
  safety_database?: string;
  schema_version?: number;
  peringatan?: string;
}

// ResetData (B-1676): lingkup + respons fitur Reset Data zona bahaya.
// `peringatan` mencerminkan pola B-475 yang sama dengan restore.
export type ResetDataScope = 'operasional' | 'pabrik';

export interface ResetDataResponse {
  status: string;
  scope: ResetDataScope;
  backup_file: string;
  backup_size_bytes: number;
  counts: Record<string, number>;
  peringatan?: string;
}

export interface BackupStatusResponse {
  database_name: string;
  database_size: string;
  database_bytes: number;
  total_tables: number;
  models_count: number;
  providers_count: number;
  routing_rules_count: number;
  api_keys_count: number;
  last_server_backup?: {
    file_name: string;
    file_size_bytes: number;
    created_at: string;
  };
}

declare global {
  interface Window {
    __routexBodyLockCount?: number;
    __routexBodyLockPrevOverflow?: string;
  }
}
