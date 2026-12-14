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
import { t, tJamak, type NilaiInterpolasi } from '../lib/bahasa/inti';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public param?: string,
    // Galat yang dibuat frontend sendiri (jaringan/timeout/fallback)
    // membawa kunci kamus agar pesannya bisa dirender ulang dalam
    // bahasa aktif saat tampil, bukan membeku saat dilempar.
    // Pesan backend mentah tidak mengisi field ini.
    public kunciPesan?: KunciBahasa,
    public nilaiPesan?: NilaiInterpolasi
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function galatFrontend(
  status: number,
  code: string,
  kunci: KunciBahasa,
  nilai?: NilaiInterpolasi,
): ApiError {
  return new ApiError(status, code, t(kunci, nilai), undefined, kunci, nilai);
}

let cachedCsrfToken = '';

export function setCsrfToken(token: string) {
  if (!token) {
    cachedCsrfToken = '';
    return;
  }
  cachedCsrfToken = token;
}

// Ambil CSRF token dari cookie double-submit atau cache memori sesi halaman.
// Sengaja tidak diekspor: hanya dipakai di dalam berkas ini (knip 6.51 menandai
// ekspor yang tak terpakai di luar berkas sebagai dead code — perbaikan PR #66).
function getCsrfToken(): string {
  const hostMatch = document.cookie.match(/(?:^|;\s*)__Host-routex_csrf=([^;]+)/);
  if (hostMatch) return decodeURIComponent(hostMatch[1]);
  
  const match = document.cookie.match(/(?:^|;\s*)routex_csrf=([^;]+)/);
  if (match) return decodeURIComponent(match[1]);
  return cachedCsrfToken;
}

// ---------------------------------------------------------------------------
// Inti klien (audit3 grup 13 — B-057). Perilaku yang dulu cacat dan kini
// diperbaiki:
// - V-FF-23: tidak ada timeout — fetch yang macet (proxy diam, server
//   setengah mati) menggantung selamanya. Sekarang setiap request punya
//   tenggat (bawaan 30 detik) yang digabung dengan signal pemanggil.
// - V-FF-27: normalisasi error rusak — badan error non-JSON (mis. halaman
//   502 dari proxy) dilempar mentah sebagai pesan toast, dan kegagalan
//   parse JSON menutupi status HTTP sebenarnya. Sekarang status selalu
//   diperiksa dan error selalu berbentuk ApiError bermakna.
// - V-FF-26: pengecualian 401 membandingkan string path PERSIS, sehingga
//   '/api/auth/me?x=1' lolos dan memicu logout; perbandingan kini atas
//   pathname tanpa query string.
// - V-FF-31: 403 csrf_invalid tidak pernah dipulihkan — token basi membuat
//   SEMUA mutasi gagal sampai muat ulang manual. Sekarang token disegarkan
//   dari /api/auth/me dan request diulang tepat satu kali.
// - V-FF-32: tidak ada dedup — efek ganda/polling tumpang tindih mengirim
//   GET identik berkali-kali. GET identik yang sedang terbang kini berbagi
//   satu promise.
// - V-FF-28: fetchAllPages berhenti DIAM-DIAM di batas pengaman — kini
//   hasilnya membawa penanda `terpotong` (dan peringatan konsol), termasuk
//   bila kursor berputar.
// ---------------------------------------------------------------------------

const TIMEOUT_BAWAAN_MS = 30_000;
const METODE_MUTASI = ['POST', 'PUT', 'DELETE', 'PATCH'];

// Sengaja tidak diekspor: hanya dipakai di dalam berkas ini (lihat catatan di getCsrfToken).
interface OpsiRequest extends RequestInit {
  /** Tenggat per request dalam milidetik; bawaan 30 detik. */
  timeoutMs?: number;
}

interface SinyalGabungan {
  signal: AbortSignal;
  kenaTimeout: () => boolean;
  bersihkan: () => void;
}

// Menggabungkan tenggat internal dengan AbortSignal milik pemanggil:
// mana pun yang lebih dulu membatalkan fetch.
function buatSinyalGabungan(timeoutMs: number, sinyalPemanggil?: AbortSignal | null): SinyalGabungan {
  const controller = new AbortController();
  let timeout = false;
  const timer = setTimeout(() => {
    timeout = true;
    controller.abort();
  }, timeoutMs);
  const onBatalPemanggil = () => controller.abort();
  if (sinyalPemanggil) {
    if (sinyalPemanggil.aborted) {
      controller.abort();
    } else {
      sinyalPemanggil.addEventListener('abort', onBatalPemanggil, { once: true });
    }
  }
  return {
    signal: controller.signal,
    kenaTimeout: () => timeout,
    bersihkan: () => {
      clearTimeout(timer);
      sinyalPemanggil?.removeEventListener('abort', onBatalPemanggil);
    },
  };
}

// fetch dengan tenggat; semua kegagalan jaringan/abort dinormalisasi
// menjadi ApiError agar pemanggil menerima satu bentuk error saja.
// PR-8 ronde 7 (Blacksmith P2): tenggat tetap aktif selama badan
// respons dikonsumsi callback `proses`, bukan berhenti saat header
// tiba — badan JSON yang macet sesudah header tidak boleh
// menggantung melewati tenggat (termasuk sisa tenggat bacaan ulang).
async function fetchBertenggat<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  proses: (res: Response) => Promise<T>,
  // PR-8 ronde 9 (Neon PR8-R9-1): label pesan timeout memakai
  // durasi tenggat ASLI pemanggil, bukan sisa tenggat bacaan
  // ulang internal — sisa 400 ms tidak boleh terbaca "0 detik".
  labelTimeoutMs?: number,
): Promise<T> {
  const gabungan = buatSinyalGabungan(timeoutMs, init.signal);
  try {
    const res = await fetch(url, { ...init, signal: gabungan.signal });
    return await proses(res);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if ((err as { name?: string } | null)?.name === 'AbortError') {
      if (gabungan.kenaTimeout()) {
        throw galatFrontend(0, 'request_timeout', 'umum.permintaanMelewatiBatasWaktu', {
          detik: Math.max(1, Math.round((labelTimeoutMs ?? timeoutMs) / 1000)),
        });
      }
      throw galatFrontend(0, 'request_aborted', 'umum.permintaanDibatalkan');
    }
    // Jaringan mati/DNS gagal/CORS: fetch melempar TypeError mentah. Bungkus
    // menjadi ApiError agar seluruh pemanggil mendapat bentuk error yang sama
    // dan bisa membedakan gangguan jaringan dari respons server.
    throw galatFrontend(0, 'network_error', 'umum.tidakDapatMenghubungiServer');
  } finally {
    gabungan.bersihkan();
  }
}

function ekstrakError(data: unknown, status: number): { code: string; message: string; param?: string; kunci?: KunciBahasa; nilai?: NilaiInterpolasi } {
  const errObj = (data && typeof data === 'object' && 'error' in data && data.error && typeof data.error === 'object')
    ? (data.error as Record<string, unknown>)
    : undefined;
  const code = typeof errObj?.code === 'string' ? errObj.code : 'unknown_error';
  if (typeof errObj?.message === 'string' && errObj.message !== '') {
    return { code, message: errObj.message, param: typeof errObj?.param === 'string' ? errObj.param : undefined };
  }
  // Badan non-JSON singkat yang bukan markup boleh ditampilkan apa adanya;
  // halaman error HTML dari proxy/upstream TIDAK — dulu teks mentahnya
  // menjadi pesan toast (V-FF-27).
  if (typeof data === 'string') {
    const ringkas = data.trim();
    if (ringkas !== '' && ringkas.length <= 200 && !ringkas.startsWith('<')) {
      return { code, message: ringkas };
    }
  }
  const kunci: KunciBahasa =
    status >= 500 ? 'umum.terjadiKesalahanSistem' : 'umum.permintaanGagalStatus';
  const nilai = status >= 500 ? undefined : { status };
  return { code, message: t(kunci, nilai), kunci, nilai };
}

// Menyegarkan token CSRF dari /api/auth/me memakai fetch mentah (bukan
// request()) agar tidak rekursif dan tidak memicu penanganan 401 global.
async function segarkanCsrfToken(): Promise<boolean> {
  try {
    return await fetchBertenggat('/api/auth/me', { credentials: 'same-origin' }, 10_000, async (res) => {
      if (!res.ok) return false;
      const data: unknown = await res.json();
      if (data && typeof data === 'object' && 'csrf_token' in data) {
        const token = (data as Record<string, unknown>).csrf_token;
        if (typeof token === 'string' && token !== '') {
          setCsrfToken(token);
          return true;
        }
      }
      return false;
    });
  } catch {
    return false;
  }
}

async function lakukanRequest<T>(path: string, options: OpsiRequest, sudahUlangCsrf: boolean, labelTimeoutMs?: number): Promise<T> {
  const { timeoutMs = TIMEOUT_BAWAAN_MS, ...init } = options;
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }

  // Double-submit CSRF protection untuk metode mutasi
  const method = (init.method || 'GET').toUpperCase();
  const mutasi = METODE_MUTASI.includes(method);
  if (mutasi) {
    const csrf = getCsrfToken();
    if (csrf) {
      headers.set('X-CSRF-Token', csrf);
    }
  }

  // Badan dibaca di dalam tenggat (ronde 7): abort di tengah badan
  // adalah timeout/abort pemanggil, bukan JSON cacat.
  const { status, data, jsonCacat } = await fetchBertenggat(
    path,
    { ...init, headers, credentials: 'same-origin' },
    timeoutMs,
    async (res) => {
      if (res.status === 204) {
        return { status: res.status, data: undefined as unknown, jsonCacat: false };
      }
      let isi: unknown;
      let cacat = false;
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        try {
          isi = await res.json();
        } catch (err) {
          if ((err as { name?: string } | null)?.name === 'AbortError') throw err;
          cacat = true;
          isi = undefined;
        }
      } else {
        isi = await res.text();
      }
      return { status: res.status, data: isi, jsonCacat: cacat };
    },
    labelTimeoutMs,
  );

  if (status === 204) {
    return {} as T;
  }

  // Tangkap CSRF token jika dikembalikan di respons
  if (data && typeof data === 'object' && 'csrf_token' in data) {
    const csrfToken = (data as Record<string, unknown>).csrf_token;
    if (typeof csrfToken === 'string') {
      setCsrfToken(csrfToken);
    }
  }

  if (status < 200 || status >= 300) {
    const galat = ekstrakError(data, status);

    // Pemulihan CSRF (V-FF-31): token basi (rotasi sesi, muat ulang sebagian)
    // tidak boleh membunuh semua mutasi sampai akhir sesi. Segarkan token
    // lalu ulangi request yang sama tepat satu kali.
    if (status === 403 && galat.code === 'csrf_invalid' && mutasi && !sudahUlangCsrf) {
      if (await segarkanCsrfToken()) {
        return lakukanRequest<T>(path, options, true, labelTimeoutMs);
      }
    }

    // Penanganan 401 global: beri tahu AuthContext, kecuali untuk endpoint
    // identitas/login sendiri supaya tidak memicu loop logout. Perbandingan
    // memakai pathname — query string tidak boleh mengelabui pengecualian
    // ini (V-FF-26).
    const pathname = path.split('?')[0];
    if (status === 401 && pathname !== '/api/auth/me' && pathname !== '/api/auth/login') {
      window.dispatchEvent(new CustomEvent('routex:unauthorized'));
    }
    throw new ApiError(status, galat.code, galat.message, galat.param, galat.kunci, galat.nilai);
  }

  if (jsonCacat) {
    // Status sukses tetapi badan JSON tidak terbaca dan tidak kosong:
    // datanya tidak bisa dikarang, jadi ini tetap kesalahan — bedanya dari
    // versi lama, kesalahan pada respons ERROR kini selalu melaporkan
    // status/kode aslinya, bukan invalid_json_response (V-FF-27).
    throw galatFrontend(status, 'invalid_json_response', 'umum.responsBukanJsonValid');
  }

  return data as T;
}

// GET identik yang sedang dalam penerbangan berbagi satu promise (V-FF-32).
interface GetTerbang {
  janji: Promise<unknown>;
  generasiAwal: number;
  tenggatAkhir: number;
}
const getSedangTerbang = new Map<string, GetTerbang>();

// PR-8 ronde 5 (Blacksmith P2): dedup tidak boleh melintasi mutasi.
// GET yang mulai sebelum DELETE/PUT/POST berhasil bisa membawa data
// pra-mutasi; refresh pasca-mutasi yang memakai ulang promise itu
// (atau pemanggil lama yang menerapkan responsnya sesudah refresh
// segar) memunculkan lagi item terhapus dengan aksi tulis aktif.
//
// PR-8 ronde 6 (Blacksmith P2) membatasi mekanisme itu agar tidak
// mengunci daftar tanpa batas:
// - Invalidasi hanya untuk bacaan TERDAMPAK: scope per koleksi
//   (/api/admin/<domain>/<koleksi>/…, sketsa Blacksmith ronde 6)
//   ditambah bump lintas-koleksi eksplisit di bawah untuk mutasi
//   yang memang mengubah koleksi lain. Mutasi koleksi lain tidak
//   me-restart bacaan ini. Reset data dan restore cadangan
//   berdampak global. Rute uji dikenali persis (ronde 7): menekan
//   Uji webhook lain selama refresh daftar berjalan tidak boleh
//   me-restart bacaan; ping webhook hanya menulis audit, probe
//   penyedia/egress menulis health+latency+audit, dan uji model
//   menulis baris requests diagnostik (B-191) — bacaan yang
//   dibaca ulang persis yang terdampak tulisan itu.
// - Hanya respons SUKSES basi yang dibaca ulang. Galat/timeout
//   diteruskan apa adanya: mengulang kegagalan hanya memperpanjang
//   kunci daftar, dan galat tidak menerapkan data basi ke UI.
// - Bacaan ulang dibatasi tenggat ASLI permintaan pertama: sisa
//   waktu yang dipakai, bukan timeout segar, sehingga mutasi
//   berulang tidak dapat memperpanjang kunci melewati tenggat itu.
let generasiMutasi = 0;
let riwayatMutasi: { generasi: number; pathname: string }[] = [];
let jumlahGetTerbang = 0;

function pathnameDari(path: string): string {
  return path.split('?')[0];
}

// Scope koleksi sebuah pathname: /api/admin/<domain>/<koleksi>
// (mis. /api/admin/automation/webhooks menaungi daftar, detail,
// dan riwayat pengirimannya). Grup cli tidak punya tingkat
// koleksi (detected/configure/env-export adalah aksi sejajar),
// jadi scope-nya grup itu sendiri. Di luar admin, scope adalah
// /api/<domain> (mis. /api/auth menaungi me/login/logout).
function scopeDari(pathname: string): string {
  const segmen = pathname.split('/').filter(Boolean);
  if (segmen[0] === 'api' && segmen[1] === 'admin' && segmen[2]) {
    // Scope dibangun dari segmen, bukan literal endpoint: penjaga
    // rute Go (TestClientRouteMatching) membaca literal path admin
    // di berkas ini sebagai endpoint yang dipanggil, dan scope
    // bukan endpoint (CI go ronde 6 merah karenanya).
    if (segmen[2] === 'cli' || !segmen[3]) return `/${segmen.slice(0, 3).join('/')}`;
    return `/${segmen.slice(0, 4).join('/')}`;
  }
  return `/${segmen.slice(0, 2).join('/')}`;
}

// Scope koleksi admin dari nama domain/koleksinya (alasan bentuk
// join sama seperti scopeDari di atas).
function scopeAdmin(domain: string, koleksi?: string): string {
  return `/${['api', 'admin', domain, ...(koleksi ? [koleksi] : [])].join('/')}`;
}

// Mutasi satu koleksi yang terbukti mengubah koleksi lain:
// menghapus pengguna mencabut kunci API-nya; menghapus/menonaktifkan
// penyedia mengubah daftar model, aturan routing yang merujuknya,
// pemutus sirkuit, dan ringkasan observabilitas; alias/harga model
// tampil di daftar penyedia dan aturan; pool egress tampil pada
// kredensial penyedia. Tanpa bump ini bacaan koleksi lain yang
// tumpang tindih menyerahkan data pra-mutasi.
const BUMP_LINTAS_KOLEKSI: Record<string, string[]> = {
  [scopeAdmin('access', 'users')]: [scopeAdmin('access', 'api-keys')],
  [scopeAdmin('upstreams', 'providers')]: [
    scopeAdmin('upstreams', 'models'),
    scopeAdmin('gateway', 'routing-rules'),
    scopeAdmin('gateway', 'circuit-breakers'),
    scopeAdmin('observability'),
  ],
  [scopeAdmin('upstreams', 'models')]: [
    scopeAdmin('upstreams', 'providers'),
    scopeAdmin('gateway', 'routing-rules'),
  ],
  [scopeAdmin('upstreams', 'egress-pools')]: [scopeAdmin('upstreams', 'providers')],
};

function diBawahScope(pathname: string, scope: string): boolean {
  return pathname === scope || pathname.startsWith(`${scope}/`);
}

function mutasiMempengaruhi(mutasiPathname: string, getPathname: string): boolean {
  // Reset data dan restore cadangan mengganti seluruh isi server.
  if (
    mutasiPathname === '/api/admin/system/reset-data' ||
    mutasiPathname === '/api/admin/system/backup/restore'
  ) {
    return true;
  }
  // PR-8 ronde 7 (Blacksmith P2): rute uji dikenali dari rute
  // persisnya, bukan akhiran segmen terakhir — akhiran membebaskan
  // tulisan asli berujung sama (mis. DELETE pengaturan bernama
  // "test") dan menyembunyikan dampak probe penyedia.
  // PR-8 ronde 8 (Blacksmith P2/P3): semua rute uji di bawah
  // menulis audit (writeAudit), jadi bacaan audit-logs pra-uji
  // wajib dibaca ulang; dampak tambahannya per rute terverifikasi
  // ke handler backend-nya.
  const audit = getPathname === scopeAdmin('system', 'audit-logs');
  // Probe penyedia MENULIS health+latency (RecordHealth) + audit:
  // daftar penyedia dan health observabilitas pra-probe dibaca ulang.
  if (/^\/api\/admin\/upstreams\/providers\/[^/]+\/probe$/.test(mutasiPathname)) {
    return (
      audit ||
      getPathname === scopeAdmin('upstreams', 'providers') ||
      getPathname === scopeAdmin('observability', 'health')
    );
  }
  // Probe pool egress MENULIS health pool (RecordHealth sehat maupun
  // tidak) + audit: daftar pool pra-probe dibaca ulang agar kartu
  // tidak bertentangan dengan hasil probe.
  if (/^\/api\/admin\/upstreams\/egress-pools\/[^/]+\/test$/.test(mutasiPathname)) {
    return audit || getPathname === scopeAdmin('upstreams', 'egress-pools');
  }
  // Ping webhook (tersimpan maupun draf) mengirim langsung dan
  // hanya menulis audit test_ping/test_draft — BUKAN antrean
  // deliveries, jadi riwayat deliveries tidak dibaca ulang.
  if (/^\/api\/admin\/automation\/webhooks\/(?:[^/]+\/test|test-draft)$/.test(mutasiPathname)) {
    return audit;
  }
  // Uji model menulis SATU baris requests diagnostik
  // (catatJejakUjiModel, B-191; tanpa audit): daftar requests
  // pra-uji wajib dibaca ulang, bacaan lain tidak terdampak.
  if (/^\/api\/admin\/upstreams\/providers\/[^/]+\/test-model$/.test(mutasiPathname)) {
    return getPathname === scopeAdmin('requests');
  }
  const scope = scopeDari(mutasiPathname);
  if (diBawahScope(getPathname, scope)) return true;
  return (BUMP_LINTAS_KOLEKSI[scope] ?? []).some((lain) => diBawahScope(getPathname, lain));
}

function adaMutasiTerdampakSejak(generasiAwal: number, getPathname: string): boolean {
  return riwayatMutasi.some(
    (m) => m.generasi > generasiAwal && mutasiMempengaruhi(m.pathname, getPathname),
  );
}

async function request<T>(path: string, options: OpsiRequest = {}): Promise<T> {
  return requestInternal<T>(path, options, undefined, options.timeoutMs ?? TIMEOUT_BAWAAN_MS);
}

async function requestInternal<T>(
  path: string,
  options: OpsiRequest,
  tenggatAkhirWarisan: number | undefined,
  durasiTenggatMs: number,
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const bisaDedup = method === 'GET' && !options.body && !options.signal;
  if (!bisaDedup) {
    const hasil = await lakukanRequest<T>(path, options, false);
    if (METODE_MUTASI.includes(method)) {
      generasiMutasi += 1;
      // Tanpa GET terbang tidak ada bacaan lama yang perlu dilindungi;
      // riwayat hanya hidup selama ada bacaan yang tumpang tindih.
      if (jumlahGetTerbang > 0) {
        riwayatMutasi.push({ generasi: generasiMutasi, pathname: pathnameDari(path) });
      }
    }
    return hasil;
  }
  const timeoutMs = options.timeoutMs ?? TIMEOUT_BAWAAN_MS;
  const tenggatAkhir = tenggatAkhirWarisan ?? Date.now() + timeoutMs;
  const kunci = `${method} ${path}`;
  const ada = getSedangTerbang.get(kunci);
  if (
    ada &&
    // Promise lama hanya boleh dipakai ulang bila tidak ada mutasi
    // terdampak sejak ia mulai, dan tenggatnya tidak melewati
    // tenggat pemanggil ini (bacaan ulang tidak boleh meminjam
    // tenggat yang lebih panjang dari tenggat aslinya).
    !adaMutasiTerdampakSejak(ada.generasiAwal, pathnameDari(path)) &&
    ada.tenggatAkhir <= tenggatAkhir
  ) {
    return ada.janji as Promise<T>;
  }
  const generasiAwal = generasiMutasi;
  jumlahGetTerbang += 1;
  const janji = (async (): Promise<T> => {
    // Galat (termasuk timeout) diteruskan tanpa bacaan ulang —
    // lihat catatan ronde 6 di atas.
    const hasil = await lakukanRequest<T>(path, options, false, durasiTenggatMs);
    if (adaMutasiTerdampakSejak(generasiAwal, pathnameDari(path))) {
      const sisaMs = tenggatAkhir - Date.now();
      if (sisaMs <= 0) {
        throw galatFrontend(0, 'request_timeout', 'umum.permintaanMelewatiBatasWaktu', {
          detik: Math.round(durasiTenggatMs / 1000),
        });
      }
      return requestInternal<T>(path, { ...options, timeoutMs: sisaMs }, tenggatAkhir, durasiTenggatMs);
    }
    return hasil;
  })();
  const entri: GetTerbang = {
    janji: janji as Promise<unknown>,
    generasiAwal,
    tenggatAkhir,
  };
  // PR-8 ronde 9 (Neon PR8-R9-1): bacaan ulang internal
  // ber-tenggat sisa pendek TIDAK didaftarkan ke peta dedup —
  // ia tidak boleh menggusur entri segar pemanggil lain maupun
  // dipinjam pemanggil baru yang tenggatnya jauh lebih panjang.
  if (tenggatAkhirWarisan === undefined) {
    getSedangTerbang.set(kunci, entri);
  }
  const bersihkan = () => {
    if (getSedangTerbang.get(kunci) === entri) {
      getSedangTerbang.delete(kunci);
    }
    jumlahGetTerbang -= 1;
    if (jumlahGetTerbang === 0) {
      riwayatMutasi = [];
    }
  };
  void janji.then(bersihkan, bersihkan);
  return janji;
}

// fetchAllPages mengikuti rantai next_cursor sampai habis (audit F7):
// daftar admin di backend terpotong pada batas halaman bawaan (50), jadi
// halaman yang hanya membaca halaman pertama diam-diam menyembunyikan
// data ke-51 dan seterusnya. Batas 25 halaman x 200 baris (5.000 item)
// adalah pengaman, bukan perilaku normal untuk instalasi pribadi.
// Audit3 V-FF-28: mencapai pengaman itu tidak lagi senyap — hasil membawa
// penanda `terpotong: true` (dan peringatan konsol), termasuk bila kursor
// dari server berputar ke nilai yang sudah pernah dipakai.
export interface HasilSemuaHalaman<T> {
  items: T[];
  terpotong?: boolean;
}

async function fetchAllPages<T>(
  fetchPage: (cursor?: string) => Promise<{ items: T[]; next_cursor?: string }>
): Promise<HasilSemuaHalaman<T>> {
  const items: T[] = [];
  const kursorPernah = new Set<string>();
  let cursor: string | undefined;
  let terpotong = false;
  for (let page = 0; page < 25; page++) {
    const res = await fetchPage(cursor);
    items.push(...(res.items || []));
    if (!res.next_cursor) break;
    if (kursorPernah.has(res.next_cursor)) {
      terpotong = true;
      break;
    }
    kursorPernah.add(res.next_cursor);
    cursor = res.next_cursor;
    if (page === 24) {
      terpotong = true;
    }
  }
  if (terpotong) {
    console.warn(
      tJamak('galatKlien.daftarTerpotongSatu', 'galatKlien.daftarTerpotongLain', items.length),
    );
  }
  return { items, terpotong: terpotong || undefined };
}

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
