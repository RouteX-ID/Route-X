// Route-X API Client — inti transport (B-1904 R6 tahap 1, pindah utuh
// dari client.ts). Konsumen luar tetap mengimpor dari './client'
// (fasad re-ekspor); berkas ini hanya untuk lapis api sendiri.
import { t, type NilaiInterpolasi } from '../lib/bahasa/inti';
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

export function galatFrontend(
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
// Diekspor untuk grup system di client.ts (unduh cadangan memakai token
// yang sama); konsumen luar tetap lewat fasad client.ts.
export function getCsrfToken(): string {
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

export const TIMEOUT_BAWAAN_MS = 30_000;
export const METODE_MUTASI = ['POST', 'PUT', 'DELETE', 'PATCH'];

// Diekspor untuk request.ts (lapis dedupe/request di atas inti).
export interface OpsiRequest extends RequestInit {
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
export async function fetchBertenggat<T>(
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

export async function lakukanRequest<T>(path: string, options: OpsiRequest, sudahUlangCsrf: boolean, labelTimeoutMs?: number): Promise<T> {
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
