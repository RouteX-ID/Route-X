import type { RequestLog, RequestPayload } from '../../types';
import type { StatusDotVariant } from '../common/StatusDot';
import { t } from '../../lib/bahasa/inti';

export type RequestTabFilter = 'all' | 'success' | 'errors';

export interface LatencyPillStyle {
  bg: string;
  text: string;
  border: string;
  dot: string;
  label: string;
}

export const getHttpStatusDotVariant = (code: number): StatusDotVariant => {
  if (code >= 200 && code < 300) return 'healthy';
  if (code >= 400 && code < 500) return 'degraded';
  if (code >= 500) return 'unhealthy';
  return 'neutral';
};

/**
 * Mendapatkan styling latency pill (W2-16: hanya shade yang TERPETA
 * ke palet pastel Calm Console di tailwind.config — blue/yellow
 * bawaan Tailwind tidak dipetakan dan lebih jenuh dari token):
 * - <100ms: emerald terpeta (sehat)
 * - <300ms: sky terpeta (= teks aksen #5BACE6)
 * - <=500ms: amber terpeta (perhatian)
 * - >500ms: rose terpeta (masalah)
 */
export const getLatencyPillStyle = (ms: number): LatencyPillStyle => {
  if (ms < 100) {
    return {
      bg: 'bg-emerald-500/10',
      text: 'text-emerald-400',
      border: 'border-emerald-500/30',
      dot: 'bg-emerald-400',
      label: '<100ms',
    };
  }
  if (ms < 300) {
    return {
      bg: 'bg-sky-500/10',
      text: 'text-sky-400',
      border: 'border-sky-500/30',
      dot: 'bg-sky-400',
      label: '<300ms',
    };
  }
  if (ms <= 500) {
    return {
      bg: 'bg-amber-500/10',
      text: 'text-amber-400',
      border: 'border-amber-500/30',
      dot: 'bg-amber-400',
      label: '<500ms',
    };
  }
  return {
    bg: 'bg-rose-500/10',
    text: 'text-rose-400',
    border: 'border-rose-500/30',
    dot: 'bg-rose-400',
    label: '>500ms',
  };
};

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
export const getStatusClassLabel = (code: number): string => {
  if (code >= 200 && code < 300) return 'OK';
  if (code >= 400 && code < 500) return t('permintaan.kelasPeringatan');
  if (code >= 500) return t('permintaan.kelasGalat');
  return '';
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
  const promptText = extractPromptText(payload?.request_body) || 'Hello Route-X';
  // FE-09 (issue #49): model_id adalah UUID internal tabel models;
  // nama yang dikenali gateway adalah requested_model (dipakai semua
  // komponen Requests lain). Urutan lama membuat setiap cuplikan
  // cURL rusak (404 model_not_found).
  const model = req.requested_model || req.model_id || 'gpt-4o';
  // FE-09 (lanjutan): badan JSON dibungkus kutip tunggal shell —
  // kutip tunggal di dalam prompt wajib lolos sebagai '\'' supaya
  // perintahnya tetap sah saat ditempel ke terminal.
  const badan = `{\n    "model": ${JSON.stringify(model)},\n    "messages": [{"role": "user", "content": ${JSON.stringify(promptText)}}]\n  }`.replace(/'/g, `'\\''`);
  return `curl -X POST "${gwURL}" \\\n  -H "Content-Type: application/json" \\\n  -H "Authorization: Bearer ${t('permintaan.kunciApiPlaceholder')}" \\\n  -d '${badan}'`;
};
