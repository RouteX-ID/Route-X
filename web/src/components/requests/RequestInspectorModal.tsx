import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Terminal, Code2, Network, ShieldCheck, Layers, Info } from 'lucide-react';
import { Modal } from '../common/Modal';
import { StatusDot } from '../common/StatusDot';
import { Button } from '../components/../common/Button';
import { QueryError } from '../common/QueryError';
import { useToast } from '../../context/ToastContext';
import { copyTextToClipboard } from '../../utils/clipboard';
import { formatUSD } from '../../utils/money';
import { labelStatusBiaya, labelModel } from '../../lib/labelStatus';
import { formatTanggal, formatWaktu, formatDurasiMs } from '../../lib/formatWaktu';
import { formatAngka, formatPersen } from '../../lib/formatToken';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { t as terjemah } from '../../lib/bahasa/inti';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import type { RequestLog, RequestEvent, RequestPayload } from '../../types';
import {
  formatRawPayload,
  generateCurlCommand,
  getStatusClassLabel,
  getHttpStatusDotVariant,
  getHttpStatusColor,
  getLatencyPillStyle,
} from './utils';
import { pesanGalatMentah } from '../../utils/error';

export interface RequestInspectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  request: RequestLog | null;
  events: RequestEvent[];
  payload: RequestPayload | null;
  // Benar bila endpoint payload menjawab 404: request ini tidak punya
  // payload tersimpan — body-nya tidak tertangkap (request ditolak
  // sebelum body dibaca) atau payloadnya sudah terhapus retensi —
  // bukan kegagalan muat; tab Payload lalu menampilkan penjelasan
  // netral, bukan banner error (B-078, diluruskan Putaran #57).
  payloadTidakTersimpan?: boolean;
  // B-593: events GAGAL dimuat (bukan kosong secara sah). Timeline lalu
  // menampilkan penanda belum-terukur, bukan klaim "Tidak ada rekaman
  // event sekunder." — klaim itu hanya sah bila events memang kosong.
  // Sengaja terpisah dari `error` gabungan: bila HANYA payload yang
  // gagal sementara events kosong secara sah, klaim kosong tetap benar.
  eventsGagal?: boolean;
  // B-612: events/payload MASIH dimuat (fetch dalam penerbangan).
  // Timeline + tab payload menampilkan "Memuat…", bukan klaim kosong
  // definitif — klaim kosong hanya sah sesudah fetch selesai.
  memuat?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

// W2-14: waterfall memakai SATU warna aksen untuk semua segmen —
// palet bergilir lama (cyan/amber/emerald menurut indeks) menyiratkan
// kategori warna yang tidak ada maknanya. Segmen dibedakan oleh
// pemisah border yang sudah ada, bukan hue.
const WATERFALL_COLOR = 'bg-accent';

// B-1447: label manusia untuk kind timeline yang diterbitkan
// pencatat. Kind di luar peta ini (warisan atau masa depan) dirender
// apa adanya sebagai teks mentah — inspector tidak boleh crash atau
// menyembunyikan kind yang belum dikenalnya.
// PR-I4: peta kind -> kunci kamus; kind tak dikenal tampil mentah.
const LABEL_KIND_EVENT: Record<string, KunciBahasa> = {
  attempt_started: 'permintaan.eventPercobaanDimulai',
  attempt_succeeded: 'permintaan.eventPercobaanBerhasil',
  attempt_failed: 'permintaan.eventPercobaanGagal',
  retry_scheduled: 'permintaan.eventPengulangan',
  failover: 'permintaan.eventFailover',
  circuit_open: 'permintaan.eventSirkuitTerbuka',
  rate_limited: 'permintaan.eventBatasLaju',
  budget_exceeded: 'permintaan.eventAnggaran',
  content_blocked: 'permintaan.eventKontenDiblokir',
  cache_hit: 'permintaan.eventCache',
  finish_reason_unknown: 'permintaan.eventAlasanSelesai',
  attempt_skipped: 'permintaan.eventPercobaanDilewati',
};

function labelKindEvent(kind: string): string {
  const kunci = LABEL_KIND_EVENT[kind];
  return kunci ? terjemah(kunci) : kind;
}

// B-1447: event penyela dan pembuka (attempt_started, retry_scheduled,
// failover, dan event Notes) berlatency NULL — mereka bukan pekerjaan
// yang terukur durasinya. Menampilkannya sebagai "0 ms" adalah klaim
// palsu; tanpa latensi ditampilkan "-".
function teksLatensiEvent(latencyMs: number | null | undefined): string {
  // T-02: latensi event skala besar ikut formatDurasiMs pusat —
  // di bawah 60 detik bentuknya tetap "123 ms" seperti sebelumnya.
  return latencyMs != null ? formatDurasiMs(latencyMs) : '-';
}

/**
 * Syntax highlighter JSON ringan & berkinerja tinggi tanpa dependensi eksternal.
 * Memberi warna khusus untuk key, string, number, boolean, null.
 */
function highlightJson(jsonStr: string): React.ReactNode {
  if (!jsonStr) return null;
  const regex = /("(?:\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(?:\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|[{}[\],:])/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(jsonStr)) !== null) {
    if (match.index > lastIndex) {
      parts.push(jsonStr.substring(lastIndex, match.index));
    }
    const token = match[0];
    // W2-14: pewarnaan dibatasi palet terkunci — teks primer/
    // sekunder/muted, aksen hanya untuk kunci. Ungu/sky/emerald/
    // amber/rose di luar kunci tidak dipakai lagi di sini.
    if (token.startsWith('"') && token.endsWith(':')) {
      parts.push(
        <span key={match.index} className="text-accent-text font-semibold">
          {token}
        </span>
      );
    } else if (token.startsWith('"')) {
      parts.push(
        <span key={match.index} className="text-text-secondary">
          {token}
        </span>
      );
    } else if (token === 'true' || token === 'false') {
      parts.push(
        <span key={match.index} className="text-text-primary font-bold">
          {token}
        </span>
      );
    } else if (token === 'null') {
      parts.push(
        <span key={match.index} className="text-text-muted italic">
          {token}
        </span>
      );
    } else if (/^-?\d/.test(token)) {
      parts.push(
        <span key={match.index} className="text-text-primary font-mono">
          {token}
        </span>
      );
    } else {
      parts.push(
        <span key={match.index} className="text-text-muted">
          {token}
        </span>
      );
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < jsonStr.length) {
    parts.push(jsonStr.substring(lastIndex));
  }
  return parts;
}

export const RequestInspectorModal: React.FC<RequestInspectorModalProps> = ({
  isOpen,
  onClose,
  request,
  events,
  payload,
  payloadTidakTersimpan = false,
  eventsGagal = false,
  memuat = false,
  error,
  onRetry,
}) => {
  const { toast } = useToast();
  const { t } = useBahasa();
  const [isCurlCopied, setIsCurlCopied] = useState(false);
  const [activeInspectorTab, setActiveInspectorTab] = useState<'payload' | 'headers' | 'curl'>('payload');
  const curlTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (curlTimerRef.current) {
        clearTimeout(curlTimerRef.current);
        curlTimerRef.current = null;
      }
    };
  }, []);

  if (!request) return null;

  const handleCopyAsCurl = async () => {
    const curlCmd = generateCurlCommand(request, payload);
    try {
      await copyTextToClipboard(curlCmd);
      setIsCurlCopied(true);
      toast.success(t('permintaan.curlDisalinToast'), t('permintaan.disalin'));
      if (curlTimerRef.current) clearTimeout(curlTimerRef.current);
      curlTimerRef.current = setTimeout(() => {
        curlTimerRef.current = null;
        setIsCurlCopied(false);
      }, 2000);
    } catch (err: unknown) {
      const msg = pesanGalatMentah(err);
      toast.error(t('permintaan.gagalSalinCurl', { pesan: msg }));
    }
  };

  const totalEventLatency =
    events.reduce((sum, ev) => sum + (ev.latency_ms || 0), 0) || 1;

  // Skala waterfall adalah TOTAL DURASI request, bukan jumlah latensi
  // event: penskalaan lama membuat segmen selalu memenuhi 100% batang
  // walau event hanya mencakup sebagian durasi, dan sisanya (overhead
  // gateway) hilang dari gambar (audit3 V-FJ-06). Bila duration_ms tidak
  // tersedia, jumlah event adalah satu-satunya penyebut yang ada.
  const skalaWaterfall =
    request.duration_ms > 0 ? request.duration_ms : totalEventLatency;

  const latencyStyle = getLatencyPillStyle(request.duration_ms);
  const statusColor = getHttpStatusColor(request.status_code);

  const requestFormatted = formatRawPayload(payload?.request_body);
  const responseFormatted = formatRawPayload(payload?.response_body);

  // W2-02: tab Headers merender header ASLI dari payload bila ada.
  // Konstruksi header sintetis lama (host/authorization/user-agent
  // karangan yang tampil seolah header nyata) DIHAPUS — header yang
  // tidak tersimpan ditampilkan sebagai keadaan netral, bukan
  // rekaan. Format aman sama seperti body: objek → JSON terformat,
  // string → apa adanya (formatRawPayload).
  const reqHeadersAda = payload?.request_headers != null;
  const resHeadersAda = payload?.response_headers != null;
  const reqHeadersFormatted = reqHeadersAda
    ? formatRawPayload(payload?.request_headers)
    : null;
  const resHeadersFormatted = resHeadersAda
    ? formatRawPayload(payload?.response_headers)
    : null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('permintaan.inspectorJudul')}
      maxWidth="2xl"
      sheetOnMobile
      footer={
        <div className="flex items-center justify-between w-full">
          <Button
            size="sm"
            variant={isCurlCopied ? 'primary' : 'secondary'}
            onClick={handleCopyAsCurl}
            title={isCurlCopied ? t('permintaan.tersalinSeru') : t('permintaan.salinCurlJudul')}
            aria-label={isCurlCopied ? t('permintaan.tersalin') : t('permintaan.salinCurlAria')}
            icon={
              isCurlCopied ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )
            }
          >
            {isCurlCopied ? t('permintaan.curlTersalin') : t('permintaan.salinCurl')}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            {t('umum.tutup')}
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {error && <QueryError message={error} onRetry={onRetry} />}

        {/* D10: apa yang gagal dibaca pertama — blok pesan kesalahan
            yang sama persis (tanpa teks/kelas baru) mendahului grid
            metrik, bukan sesudah ID/waktu/model/waterfall. */}
        {request.error_message && (
          <div className="p-4 rounded-inner bg-status-error/10 border border-status-error/20 text-status-error text-xs">
            <div className="font-semibold mb-1">{t('permintaan.pesanKesalahan')}</div>
            <div className="font-mono">{request.error_message}</div>
          </div>
        )}

        {/* Quick Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="py-1">
            <span className="text-xs font-medium text-text-muted">{t('permintaan.statusHttp')}</span>
            <div className="mt-1 flex items-center gap-1.5">
              {/* P-03: badge di bawah memuat angkanya; titik hanya
                  membawa kata kelas (PERINGATAN/OK/GALAT) — angka tidak lagi
                  tampil dua kali dalam sel Status HTTP. */}
              <StatusDot
                status={getHttpStatusDotVariant(request.status_code)}
                label={getStatusClassLabel(request.status_code)}
              />
              <span className={`text-xs font-mono font-bold px-1.5 py-0.5 rounded border ${statusColor.bg} ${statusColor.text} ${statusColor.border}`}>
                {request.status_code}
              </span>
            </div>
          </div>
          <div className="py-1">
            <span className="text-xs font-medium text-text-muted">{t('permintaan.totalDurasi')}</span>
            <div className="mt-1 flex items-center gap-1.5">
              <span className="font-mono font-bold text-text-primary">{formatDurasiMs(request.duration_ms)}</span>
              <span className={`text-label font-mono px-1.5 py-0.5 rounded-chip border ${latencyStyle.bg} ${latencyStyle.text} ${latencyStyle.border}`}>
                {latencyStyle.label}
              </span>
            </div>
          </div>
          <div className="py-1">
            <span className="text-xs font-medium text-text-muted">{t('umum.totalToken')}</span>
            <div className="mt-1 font-mono font-bold text-text-primary">
              {request.total_tokens != null ? `${formatAngka(request.total_tokens)} tok` : '-'}
            </div>
            {/* W2-01: inspektor adalah tempat detail — sumber token
                dinyatakan eksplisit. null = tidak tercatat, jadi
                TANPA baris sumber (jangan mengarang label upstream
                untuk baris warisan). */}
            {request.usage_source === 'lantai' && (
              <div className="mt-0.5 text-label font-mono text-text-muted">
                {t('permintaan.sumberLantai')}
              </div>
            )}
            {request.usage_source === 'upstream' && (
              <div className="mt-0.5 text-label font-mono text-text-muted">
                {t('permintaan.sumberUpstream')}
              </div>
            )}
          </div>
          <div className="py-1">
            <span className="text-xs font-medium text-text-muted">{t('permintaan.biayaUsd')}</span>
            <div className="mt-1 font-mono font-bold text-text-primary">
              {request.unpriced ? (
                <span className="text-amber-400" title={t('permintaan.belumAdaHargaJudul')}>
                  {labelStatusBiaya('UNPRICED')}
                </span>
              ) : (
                formatUSD(request.cost_usd, 6)
              )}
            </div>
          </div>
        </div>

        {/* B-963: ID permintaan PENUH sebagai baris detail — pengenal
            diagnostik utama ini sebelumnya tidak dirender inspector
            sama sekali (di baris/kartu ia terpotong), sehingga tidak
            ada permukaan untuk membacanya utuh. break-all memastikan
            UUID tampil lengkap di lebar berapa pun. */}
        <div className="py-1">
          <span className="text-xs font-medium text-text-muted">{t('permintaan.idPermintaan')}</span>
          <div className="mt-1 font-mono text-xs text-text-primary break-all">
            {request.request_id}
          </div>
        </div>

        {/* S-01: bidang Waktu PENUH (tanggal + jam berdetik) —
            sebelum ini modal detail tidak memuat satu pun penanda
            kapan permintaan terjadi, padahal baris tabel hanya
            menampilkan jam. Komposisi formatTanggal + formatWaktu
            adalah formatter terpusat yang sama dengan Log Audit,
            ditambah detik: "14 Nov 2026, 08.15.00". */}
        <div className="py-1">
          <span className="text-xs font-medium text-text-muted">{t('permintaan.waktu')}</span>
          <div className="mt-1 font-mono text-xs text-text-primary">
            {formatTanggal(request.created_at)}, {formatWaktu(request.created_at)}
          </div>
        </div>

        {/* B-1063: Model & Provider PENUH sebagai baris detail —
            dua pengenal diagnostik ini terpotong di kartu mobile,
            baris tabel, dan LiveRequestsFeed, dan sebelumnya tidak
            dirender inspektor sama sekali, jadi tidak ada permukaan
            untuk membacanya utuh (pola baris detail B-963). */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="py-1">
            <span className="text-xs font-medium text-text-muted">{t('permintaan.model')}</span>
            <div className="mt-1 font-mono text-xs text-text-primary break-all">
              {labelModel(request.requested_model || request.model_id)}
            </div>
          </div>
          <div className="py-1">
            <span className="text-xs font-medium text-text-muted">{t('permintaan.penyedia')}</span>
            <div className="mt-1 font-mono text-xs text-text-primary break-all">
              {request.provider_name || request.provider_id || '-'}
            </div>
          </div>
        </div>

        {/* Latency Waterfall Bar */}
        <div className="py-1 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-text-secondary flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
              <span>{t('permintaan.jejakLatensi')}</span>
            </span>
            <span className="font-mono text-text-primary font-bold">{formatDurasiMs(request.duration_ms)}</span>
          </div>
          <div className="w-full h-3 bg-bg-base rounded-full overflow-hidden flex border border-border/50">
            {events.length > 0 ? (
              events.map((ev, idx) => {
                // Lebar persis sebanding durasi total, tanpa jepit minimum
                // yang menggelembungkan segmen kecil; minWidth 2px hanya
                // agar segmen sangat kecil tetap terlihat, bukan klaim
                // proporsi.
                const pct = ((ev.latency_ms || 0) / skalaWaterfall) * 100;
                return (
                  <div
                    key={idx}
                    style={{ width: `${pct}%`, minWidth: pct > 0 ? 2 : 0 }}
                    title={t('permintaan.segmenLatensiJudul', { sumber: ev.provider_id || ev.kind, latensi: teksLatensiEvent(ev.latency_ms), persen: formatPersen(pct, 1) })}
                    className={`${WATERFALL_COLOR} hover:opacity-80 transition-all border-r border-black/30 first:rounded-l-full last:rounded-r-full`}
                  />
                );
              })
            ) : (
              <div
                style={{ width: '100%' }}
                className="bg-accent rounded-full"
                title={t('permintaan.totalDurasiNilai', { durasi: formatDurasiMs(request.duration_ms) })}
              />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-label text-text-muted pt-0.5">
            {events.length > 0 ? (
              events.map((ev, idx) => (
                <span key={idx} className="flex items-center gap-1 font-mono">
                  <span
                    className={`w-2 h-2 rounded-full ${WATERFALL_COLOR}`}
                    aria-hidden="true"
                  />
                  {ev.provider_id || ev.kind}: {teksLatensiEvent(ev.latency_ms)}
                </span>
              ))
            ) : (
              <span className="flex items-center gap-1 font-mono">
                <span className="w-2 h-2 rounded-full bg-accent" aria-hidden="true" />
                {/* Tanpa rincian event, batang ini adalah total durasi
                    request — bukan "upstream roundtrip": latensi upstream
                    murni tidak tersedia di baris daftar (audit3 V-FJ-06). */}
                {t('permintaan.totalDurasiNilai', { durasi: formatDurasiMs(request.duration_ms) })}
              </span>
            )}
          </div>
        </div>

        {/* Linimasa Peristiwa (Failover & Percobaan) */}
        <div>
          {/* B-865: judul seksi di dalam Modal (judul dialog h2) = h3. */}
          <h3 className="text-xs font-semibold text-text-secondary mb-3 flex items-center gap-1.5">
            <Network className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
            <span>{t('permintaan.linimasa')}</span>
          </h3>
          <div className="space-y-2">
            {memuat ? (
              // B-612: fetch dalam penerbangan — belum ada data
              // terukur, jadi klaim kosong/gagal belum boleh tampil.
              <p className="text-xs text-text-muted">{t('permintaan.memuat')}</p>
            ) : events.length === 0 ? (
              eventsGagal ? (
                <p className="text-xs text-text-muted">
                  {t('permintaan.riwayatEventGagal')}
                </p>
              ) : (
                <p className="text-xs text-text-muted">{t('permintaan.tidakAdaEvent')}</p>
              )
            ) : (
              events.map((ev, idx) => (
                <div
                  key={idx}
                  className="p-3 bg-bg-surface-2/40 border border-border rounded-inner flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-2 h-2 rounded-full bg-accent" aria-hidden="true" />
                    <div>
                      <span className="font-semibold text-text-primary">{labelKindEvent(ev.kind)}</span>
                      <span className="text-text-muted ml-2 font-mono">
                        {ev.provider_id || '-'}
                      </span>
                    </div>
                  </div>
                  <span className="font-mono text-text-secondary">{teksLatensiEvent(ev.latency_ms)}</span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Sub-tab Switcher: Payload JSON, Headers, atau cURL.
            B-895: pola tab penuh preseden B-873 (Budgets) — tab ber-id +
            aria-controls, panel ber-role="tabpanel" + aria-labelledby
            timbal-balik (inspector-tab-* ↔ inspector-panel-*). */}
        <div className="pt-2 border-t border-border/60">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1 bg-bg-surface-2 p-1 rounded-inner border border-border" role="tablist" aria-label={t('permintaan.tabKontenAria')}>
              <button
                type="button"
                role="tab"
                id="inspector-tab-payload"
                aria-controls="inspector-panel-payload"
                aria-selected={activeInspectorTab === 'payload'}
                onClick={() => setActiveInspectorTab('payload')}
                className={`min-h-[44px] sm:min-h-[30px] px-3 py-1 rounded-inner text-xs font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                  activeInspectorTab === 'payload'
                    ? 'bg-accent/20 text-accent-text border border-accent/40 shadow-sm'
                    : 'text-text-secondary hover:text-white'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Payload JSON</span>
              </button>
              <button
                type="button"
                role="tab"
                id="inspector-tab-headers"
                aria-controls="inspector-panel-headers"
                aria-selected={activeInspectorTab === 'headers'}
                onClick={() => setActiveInspectorTab('headers')}
                className={`min-h-[44px] sm:min-h-[30px] px-3 py-1 rounded-inner text-xs font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                  activeInspectorTab === 'headers'
                    ? 'bg-accent/20 text-accent-text border border-accent/40 shadow-sm'
                    : 'text-text-secondary hover:text-white'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Header HTTP</span>
              </button>
              <button
                type="button"
                role="tab"
                id="inspector-tab-curl"
                aria-controls="inspector-panel-curl"
                aria-selected={activeInspectorTab === 'curl'}
                onClick={() => setActiveInspectorTab('curl')}
                className={`min-h-[44px] sm:min-h-[30px] px-3 py-1 rounded-inner text-xs font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                  activeInspectorTab === 'curl'
                    ? 'bg-accent/20 text-accent-text border border-accent/40 shadow-sm'
                    : 'text-text-secondary hover:text-white'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('permintaan.cuplikanCurl')}</span>
              </button>
            </div>
          </div>

          {/* Konten Tab Headers — W2-02: header ASLI dari payload
              bila tersimpan; keadaan netral sejajar pola B-078 tab
              Payload bila tidak ada. Tidak ada header karangan. */}
          {activeInspectorTab === 'headers' && (
            <div role="tabpanel" id="inspector-panel-headers" aria-labelledby="inspector-tab-headers" className="space-y-4 text-xs">
              {memuat ? (
                <p className="text-xs text-text-muted">{t('permintaan.memuat')}</p>
              ) : !reqHeadersAda && !resHeadersAda ? (
                <div className="flex items-start gap-2.5 p-4 rounded-inner bg-bg-surface-2/40 border border-border text-xs text-text-secondary">
                  <Info className="w-4 h-4 text-text-muted shrink-0 mt-px" aria-hidden="true" />
                  <p>{t('permintaan.headerTidakDisimpan')}</p>
                </div>
              ) : (
                <>
                  <div>
                    <span className="text-text-muted font-semibold block mb-1.5">{t('permintaan.headerPermintaan')}</span>
                    {reqHeadersAda ? (
                      <pre className="p-4 bg-bg-surface-1 rounded-inner border border-border/80 font-mono text-label overflow-x-auto max-h-48 whitespace-pre-wrap text-text-primary">
                        {reqHeadersFormatted}
                      </pre>
                    ) : (
                      <p className="text-xs text-text-muted">
                        {t('permintaan.headerPermintaanTidakDisimpan')}
                      </p>
                    )}
                  </div>
                  <div>
                    <span className="text-text-muted font-semibold block mb-1.5">{t('permintaan.headerRespons')}</span>
                    {resHeadersAda ? (
                      <pre className="p-4 bg-bg-surface-1 rounded-inner border border-border/80 font-mono text-label overflow-x-auto max-h-48 whitespace-pre-wrap text-text-primary">
                        {resHeadersFormatted}
                      </pre>
                    ) : (
                      <p className="text-xs text-text-muted">
                        {t('permintaan.headerResponsTidakDisimpan')}
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Konten Tab cURL */}
          {activeInspectorTab === 'curl' && (
            <div role="tabpanel" id="inspector-panel-curl" aria-labelledby="inspector-tab-curl" className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-text-muted font-semibold">{t('permintaan.perintahCurl')}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleCopyAsCurl}
                  icon={isCurlCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  {isCurlCopied ? t('permintaan.curlTersalin') : t('permintaan.salinCurl')}
                </Button>
              </div>
              <pre className="p-4 bg-bg-surface-1 rounded-inner border border-border/80 font-mono text-label overflow-x-auto max-h-56 whitespace-pre-wrap text-emerald-300">
                {generateCurlCommand(request, payload)}
              </pre>
            </div>
          )}

          {/* Konten Tab Payload JSON (Selalu dirender atau aktif untuk kompatibilitas uji) */}
          <div role="tabpanel" id="inspector-panel-payload" aria-labelledby="inspector-tab-payload" className={activeInspectorTab === 'payload' ? 'block' : 'hidden'}>
            {/* B-865: judul seksi di dalam Modal (judul dialog h2) = h3. */}
            <h3 className="text-xs font-semibold text-text-secondary mb-2">
              {t('permintaan.muatanJudul')}
            </h3>
            {memuat ? (
              // B-612: fetch dalam penerbangan — payload belum
              // terukur, jadi klaim "tidak disimpan" belum boleh tampil.
              <p className="text-xs text-text-muted">{t('permintaan.memuat')}</p>
            ) : payload ? (
              <div className="space-y-3 text-xs">
                {payload.truncated && (
                  <div className="text-label text-amber-500">
                    {t('permintaan.payloadTerpotong', { ukuran: payload.size_bytes ?? 0 })}
                  </div>
                )}
                <div>
                  <span className="text-text-muted block mb-1 font-medium">{t('permintaan.bodyPermintaan')}</span>
                  <pre className="p-4 bg-bg-surface-1 rounded-inner border border-border/80 font-mono text-label overflow-x-auto max-h-48 whitespace-pre-wrap text-text-primary">
                    {highlightJson(requestFormatted)}
                  </pre>
                </div>
                <div>
                  <span className="text-text-muted block mb-1 font-medium">{t('permintaan.bodyRespons')}</span>
                  <pre className="p-4 bg-bg-surface-1 rounded-inner border border-border/80 font-mono text-label overflow-x-auto max-h-48 whitespace-pre-wrap text-text-primary">
                    {highlightJson(responseFormatted)}
                  </pre>
                </div>
              </div>
            ) : payloadTidakTersimpan ? (
              // Keadaan sah, disajikan netral (bukan gaya error): body
              // memang direkam (B-1250) untuk request yang body-nya
              // dibaca gateway — request ini tidak punya payload karena
              // ditolak sebelum titik itu, atau payloadnya sudah
              // terhapus retensi yang lebih pendek dari retensi log.
              // (Teks era B-078 yang menyatakan Route-X tidak merekam
              // body sudah tidak benar sejak B-1250 tersambung;
              // diluruskan Putaran #57.)
              <div className="flex items-start gap-2.5 p-4 rounded-inner bg-bg-surface-2/40 border border-border text-xs text-text-secondary">
                <Info className="w-4 h-4 text-text-muted shrink-0 mt-px" aria-hidden="true" />
                <p>{t('permintaan.payloadTidakDisimpan')}</p>
              </div>
            ) : (
              <p className="text-xs text-text-muted italic">
                {t('permintaan.payloadTidakTersedia')}
              </p>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};
