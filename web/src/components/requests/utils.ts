import type { RequestLog, RequestPayload } from '../../types';
import type { StatusDotVariant } from '../common/StatusDot';
import { t } from '../../lib/bahasa/inti';

export type RequestTabFilter = 'all' | 'success' | 'errors';

// Varian titik dari kode HTTP saja — dipakai getRequestDotVariant.
const getHttpStatusDotVariant = (code: number): StatusDotVariant => {
  if (code >= 200 && code < 300) return 'healthy';
  if (code >= 400 && code < 500) return 'degraded';
  if (code >= 500) return 'unhealthy';
  return 'neutral';
};

// Refaktor UI/UX Des 2026: titik status BARIS permintaan. Kode HTTP
// saja tidak jujur untuk stream yang terputus — backend menjawab 200
// lalu mencatat error_type, dan tab Galat (status_class=error, BE-17)
// memang menghitungnya sebagai galat. Dulu baris seperti itu tampil
// hijau di daftar padahal muncul di tab Galat. Kini error_type di
// bawah 400 memberi titik galat; kode 4xx/5xx tetap dari kodenya.
export const getRequestDotVariant = (req: Pick<RequestLog, 'status_code' | 'error_type'>): StatusDotVariant => {
  if (req.error_type && req.status_code < 400) return 'unhealthy';
  return getHttpStatusDotVariant(req.status_code);
};

// Refaktor UI/UX Des 2026: pil latensi berwarna (getLatencyPillStyle:
// <100ms hijau … >500ms merah) DIHAPUS. Ambang 500ms itu karangan —
// hampir setiap inferensi LLM melewatinya, sehingga hampir setiap baris
// membawa chip merah ">500ms" dan merah kehilangan maknanya sebagai
// status. Latensi kini teks polos redup ("812 ms", formatDurasiMs);
// warna hanya untuk status nyata (kode galat, error_type).
//
// Warna teks kode status di baris padat: 2xx/3xx netral (titik status
// di sampingnya sudah membawa "sehat"), 4xx amber, 5xx rose — angka
// berwarna hanya bila memang ada masalah yang perlu dilihat.
export const getHttpStatusTextClass = (code: number): string => {
  if (code >= 500) return 'text-rose-400';
  if (code >= 400) return 'text-amber-400';
  return 'text-text-secondary';
};

// Refaktor UI/UX Des 2026: ID permintaan di baris padat diringkas di
// TENGAH (8 karakter awal … 4 akhir), bukan dipotong CSS di ujung.
// ID bisa berasal dari klien (X-Request-Id, sampai 128 karakter) dan
// ID klien sering berbagi awalan ("app-sesi-001", "app-sesi-002") —
// potongan ujung menyembunyikan bagian pembedanya. Nilai PENUH tetap
// di title, di aria-label baris, dan di drawer detail. ID pendek
// (≤ 16 karakter) tampil utuh.
export const ringkasIdPermintaan = (id: string): string =>
  id.length <= 16 ? id : `${id.slice(0, 8)}…${id.slice(-4)}`;

/**
 * Styling status HTTP berkode warna
 */
export const getHttpStatusColor = (code: number): { text: string; bg: string; border: string } => {
  if (code >= 200 && code < 300) {
    return { text: 'text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/30' };
  }
  if (code >= 300 && code < 400) {
    return { text: 'text-status-info', bg: 'bg-status-info/10', border: 'border-status-info/30' };
  }
  if (code >= 400 && code < 500) {
    return { text: 'text-amber-400', bg: 'bg-amber-500/10', border: 'border-amber-500/30' };
  }
  if (code >= 500) {
    return { text: 'text-rose-400', bg: 'bg-rose-500/10', border: 'border-rose-500/30' };
  }
  return { text: 'text-text-secondary', bg: 'bg-bg-surface-2', border: 'border-border' };
};

/**
 * `request_body`/`response_body` dikirim backend sebagai JSON mentah (json.RawMessage).
 * Render aman: prettify bila berupa object, tampilkan apa adanya bila string,
 * dan placeholder bila kosong.
 */
export const formatRawPayload = (raw: unknown): string => {
  if (raw === null || raw === undefined) return t('permintaan.payloadKosong');
  if (typeof raw === 'string') return raw.trim() || t('permintaan.payloadKosong');
  try {
    return JSON.stringify(raw, null, 2);
  } catch {
    return String(raw);
  }
};

/**
 * Ambil teks prompt pertama dari body request OpenAI-style untuk perintah cURL.
 * Struktur OpenAI: { "messages": [{ "role": "user", "content": "..." }] }.
 */
const extractPromptText = (body: unknown): string => {
  if (!body || typeof body !== 'object') return '';
  const messages = (body as { messages?: unknown }).messages;
  if (!Array.isArray(messages)) return '';
  for (const msg of messages) {
    if (!msg || typeof msg !== 'object') continue;
    const content = (msg as { content?: unknown }).content;
    if (typeof content === 'string' && content.trim()) return content;
  }
  return '';
};


// P-03: kata kelas status SAJA (tanpa angka) — pendamping badge kode
// di inspektur, agar angka tidak tampil dua kali dalam satu sel.
// Kelas di luar peta (1xx/3xx) tidak punya kata kelas: string kosong.
// (Pengganti getStatusBadgeLabel lama yang memuat angka + kelas —
// terhapus di batch ini karena pemakai tunggalnya beralih ke sini
// dan gerbang deadcode CI menolak ekspor yatim.)
// Tinjauan CodeRabbit PR #281: kata kelas diturunkan dari varian titik
// yang SAMA (getRequestDotVariant), bukan dari kode HTTP saja —
// stream 200 ber-error_type bertitik unhealthy tetapi dulu berlabel
// "OK" di samping badge 200. Badge angka tetap menampilkan kode HTTP
// apa adanya; yang berubah hanya kata kelasnya (kini "GALAT").
export const getRequestStatusLabel = (
  req: Pick<RequestLog, 'status_code' | 'error_type'>,
): string => {
  switch (getRequestDotVariant(req)) {
    case 'healthy':
      return 'OK';
    case 'degraded':
      return t('permintaan.kelasPeringatan');
    case 'unhealthy':
      return t('permintaan.kelasGalat');
    default:
      return '';
  }
};

export const generateCurlCommand = (
  req: RequestLog,
  payload?: RequestPayload | null,
  baseUrl?: string
): string => {
  const host =
    baseUrl ||
    (typeof window !== 'undefined'
      ? `${window.location.protocol}//${window.location.host}`
      : 'http://localhost:8080');
  const gwURL = `${host}/v1/chat/completions`;
  // Butir 5: prompt yang tidak tercatat adalah placeholder
  // eksplisit, bukan prompt karangan yang tampak nyata.
  const promptText = extractPromptText(payload?.request_body) || t('permintaan.promptPlaceholder');
  // FE-09 (issue #49): model_id adalah UUID internal tabel models;
  // nama yang dikenali gateway adalah requested_model (dipakai semua
  // komponen Requests lain). Urutan lama membuat setiap cuplikan
  // cURL rusak (404 model_not_found).
  const model = req.requested_model || req.model_id || t('permintaan.modelPlaceholder');
  // FE-09 (lanjutan): badan JSON dibungkus kutip tunggal shell —
  // kutip tunggal di dalam prompt wajib lolos sebagai '\'' supaya
  // perintahnya tetap sah saat ditempel ke terminal.
  const badan = `{\n    "model": ${JSON.stringify(model)},\n    "messages": [{"role": "user", "content": ${JSON.stringify(promptText)}}]\n  }`.replace(/'/g, `'\\''`);
  return `curl -X POST "${gwURL}" \\\n  -H "Content-Type: application/json" \\\n  -H "Authorization: Bearer ${t('permintaan.kunciApiPlaceholder')}" \\\n  -d '${badan}'`;
};
