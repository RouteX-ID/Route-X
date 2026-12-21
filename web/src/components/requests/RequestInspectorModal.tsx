import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Terminal, Code2, ShieldCheck, Info } from 'lucide-react';
import { Drawer } from '../common/Drawer';
import { StatusDot } from '../common/StatusDot';
import { Button } from '../common/Button';
import { QueryError } from '../common/QueryError';
import { kelasTrekSegmen, kelasSegmen } from '../common/kelasSegmen';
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
  getRequestStatusLabel,
  getRequestDotVariant,
  getHttpStatusColor,
} from './utils';
import { pesanGalatMentah } from '../../utils/error';

// Refaktor UI/UX Des 2026 — inspektor permintaan kini DRAWER samping
// (lebar), bukan Modal tengah. Detail satu entri daftar adalah detail,
// dan detail di konsol ini tinggal di drawer: daftar tetap terlihat di
// kiri sehingga operator dapat membandingkan baris yang sedang dibuka
// dengan tetangganya, dan polanya sama dengan Log Audit/Pengguna/
// Webhook. Seluruh isi lama dipertahankan (galat, metrik, ID/waktu/
// model/penyedia penuh, jejak latensi, linimasa, tab Payload/Header/
// cURL beserta semantik tab B-895). Bidang yang dulu HANYA ada di baris
// tabel (TTFT, IP klien, mode stream) kini ikut di daftar rincian agar
// drawer menjadi permukaan baca penuh dan kartu ponsel boleh tenang.
// Nama berkas (RequestInspectorModal.tsx) dipertahankan sebagai nama
// historis — puluhan spec sapuan bahasa/gaya membaca sumber berkas ini
// lewat path-nya; komponennya kini RequestInspectorDrawer, dengan alias
// RequestInspectorModal di bawah untuk impor lama.
export interface RequestInspectorDrawerProps {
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

// W2-14: waterfall memakai SATU warna untuk semua segmen — palet
// bergilir lama (cyan/amber/emerald menurut indeks) menyiratkan
// kategori warna yang tidak ada maknanya. Segmen dibedakan oleh
// pemisah border yang sudah ada, bukan hue. Refaktor UI/UX Des 2026:
// warnanya kini NETRAL (teks sekunder), bukan aksen — batang ini data,
// bukan status maupun aksi; aksen dicadangkan untuk tombol utama.
const WATERFALL_COLOR = 'bg-text-secondary/70';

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

// Refaktor UI/UX Des 2026: titik linimasa membawa STATUS peristiwa —
// satu-satunya tempat warna di linimasa. Dulu setiap titik beraksen
// biru sama rata, sehingga percobaan gagal dan failover tidak menonjol
// dari "percobaan dimulai". Kind tak dikenal tetap netral.
const KIND_GAGAL = new Set(['attempt_failed', 'circuit_open', 'content_blocked', 'budget_exceeded', 'rate_limited']);
const KIND_PERINGATAN = new Set(['retry_scheduled', 'failover', 'attempt_skipped', 'finish_reason_unknown']);
const KIND_SUKSES = new Set(['attempt_succeeded', 'cache_hit']);

function warnaTitikEvent(kind: string): string {
  if (KIND_GAGAL.has(kind)) return 'bg-rose-400';
  if (KIND_PERINGATAN.has(kind)) return 'bg-amber-400';
  if (KIND_SUKSES.has(kind)) return 'bg-emerald-400';
  return 'bg-text-muted';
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
    // sekunder/muted. Ungu/sky/emerald/amber/rose tidak dipakai lagi di
    // sini. Refaktor UI/UX Des 2026: kunci tidak lagi beraksen — kunci
    // dibedakan oleh ketebalan (primer tebal) dari nilai string
    // (sekunder), bukan hue informasional.
    if (token.startsWith('"') && token.endsWith(':')) {
      parts.push(
        <span key={match.index} className="text-text-primary font-semibold">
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

// Kelas bersama baris rincian (dt/dd) dan judul seksi drawer.
const KELAS_DT = 'text-xs font-medium text-text-muted';
const KELAS_JUDUL_SEKSI = 'text-xs font-semibold text-text-secondary mb-2';

type TabInspector = 'payload' | 'headers' | 'curl';

export const RequestInspectorDrawer: React.FC<RequestInspectorDrawerProps> = ({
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
  const [activeInspectorTab, setActiveInspectorTab] = useState<TabInspector>('payload');
  const curlTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Butir 12/15: indikator tersalin direset saat request berganti;
  // hasil janji salin diabaikan bila request sudah berganti atau
  // komponen unmount (tanpa setState/toast sesudahnya).
  const requestIdRef = useRef<string | null>(null);
  const terpasangRef = useRef(true);
  const idRequestSemasa = request ? request.id || request.request_id : null;
  useEffect(() => {
    requestIdRef.current = idRequestSemasa;
    setIsCurlCopied(false);
  }, [idRequestSemasa]);
  useEffect(() => {
    terpasangRef.current = true;
    return () => {
      terpasangRef.current = false;
      if (curlTimerRef.current) {
        clearTimeout(curlTimerRef.current);
        curlTimerRef.current = null;
      }
    };
  }, []);

  if (!request) return null;

  // Butir 5: cURL hanya disusun/disalin dari payload nyata yang
  // sudah tiba — selama memuat atau payload absen, salin nonaktif.
  const curlTersedia = !memuat && payload != null;
  const handleCopyAsCurl = async () => {
    if (!curlTersedia) return;
    const idDisalin = idRequestSemasa;
    const curlCmd = generateCurlCommand(request, payload);
    try {
      await copyTextToClipboard(curlCmd);
      if (!terpasangRef.current || requestIdRef.current !== idDisalin) return;
      setIsCurlCopied(true);
      toast.success(t('permintaan.curlDisalinToast'), t('permintaan.disalin'));
      if (curlTimerRef.current) clearTimeout(curlTimerRef.current);
      curlTimerRef.current = setTimeout(() => {
        curlTimerRef.current = null;
        setIsCurlCopied(false);
      }, 2000);
    } catch (err: unknown) {
      if (!terpasangRef.current || requestIdRef.current !== idDisalin) return;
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

  // B-895: pola tab penuh preseden B-873 (Budgets) — tab ber-id +
  // aria-controls, panel ber-role="tabpanel" + aria-labelledby
  // timbal-balik (inspector-tab-* ↔ inspector-panel-*). Refaktor UI/UX
  // Des 2026: tampil sebagai kontrol segmen baku — keadaan terpilih
  // permukaan netral, bukan blok aksen.
  const TAB: Array<{ id: TabInspector; ikon: React.ReactNode; label: string }> = [
    { id: 'payload', ikon: <Code2 className="w-3.5 h-3.5" aria-hidden="true" />, label: 'Payload JSON' },
    { id: 'headers', ikon: <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />, label: 'Header HTTP' },
    { id: 'curl', ikon: <Terminal className="w-3.5 h-3.5" aria-hidden="true" />, label: t('permintaan.cuplikanCurl') },
  ];

  const namaPenyedia = request.provider_name || request.provider_id || '-';

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={t('permintaan.inspectorJudul')}
      lebar="lebar"
      fokusAwalPadaTutup
      // Kepala drawer meringkas entri yang sedang dibuka — status +
      // model + waktu — agar operator tahu baris mana yang ia baca
      // tanpa menggulir ke daftar rincian.
      subtitle={
        <span className="font-mono">
          {labelModel(request.requested_model || request.model_id)} · {formatTanggal(request.created_at)}, {formatWaktu(request.created_at)}
        </span>
      }
      footer={
        <div className="flex items-center justify-between w-full">
          <Button
            size="sm"
            variant="secondary"
            disabled={!curlTersedia}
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
            mendahului grid metrik, bukan sesudah ID/waktu/model. */}
        {request.error_message && (
          <div className="p-3 rounded-inner bg-status-error/10 border border-status-error/20 text-status-error text-xs">
            <div className="font-semibold mb-1">{t('permintaan.pesanKesalahan')}</div>
            <div className="font-mono break-words">{request.error_message}</div>
          </div>
        )}

        {/* Metrik ringkas — satu strip tanpa kartu bertumpuk. */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3">
          <div>
            <span className={KELAS_DT}>{t('permintaan.statusHttp')}</span>
            <div className="mt-1 flex items-center gap-1.5">
              {/* P-03: badge di bawah memuat angkanya; titik hanya
                  membawa kata kelas (PERINGATAN/OK/GALAT) — angka tidak
                  tampil dua kali dalam sel Status HTTP. Kata kelas dari
                  logika status permintaan yang sama dengan titiknya
                  (tinjauan CodeRabbit PR #281): stream 200 ber-error_type
                  berlabel GALAT, badge tetap 200. */}
              <StatusDot
                status={getRequestDotVariant(request)}
                label={getRequestStatusLabel(request)}
              />
              <span className={`text-xs font-mono font-bold px-1.5 py-0.5 rounded border ${statusColor.bg} ${statusColor.text} ${statusColor.border}`}>
                {request.status_code}
              </span>
            </div>
          </div>
          <div>
            <span className={KELAS_DT}>{t('permintaan.totalDurasi')}</span>
            {/* Refaktor UI/UX Des 2026: pil ambang latensi berwarna
                dibuang (lihat utils.ts) — durasi adalah angka, bukan
                status. */}
            <div className="mt-1 font-mono font-bold text-text-primary tabular-nums">
              {formatDurasiMs(request.duration_ms)}
            </div>
          </div>
          <div>
            <span className={KELAS_DT}>{t('umum.totalToken')}</span>
            <div className="mt-1 font-mono font-bold text-text-primary tabular-nums">
              {request.total_tokens != null ? `${formatAngka(request.total_tokens)} tok` : '-'}
            </div>
            {/* W2-01: inspektor adalah tempat detail — sumber token
                dinyatakan eksplisit. null = tidak tercatat, jadi TANPA
                baris sumber (jangan mengarang label upstream untuk
                baris warisan). */}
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
          <div>
            <span className={KELAS_DT}>{t('permintaan.biayaUsd')}</span>
            <div className="mt-1 font-mono font-bold text-text-primary tabular-nums">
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

        {/* Rincian — daftar dt/dd dua kolom. B-963: ID permintaan PENUH
            (break-all, UUID utuh di lebar berapa pun). S-01: Waktu PENUH
            bertanggal + berdetik (formatTanggal + formatWaktu, formatter
            yang sama dengan Log Audit). B-1063: Model & Penyedia PENUH —
            dua pengenal yang terpotong di daftar. Refaktor UI/UX Des
            2026: TTFT, mode, IP klien, kunci API, dan endpoint ikut di
            sini (dulu hanya di baris/kartu, atau tidak tampil sama
            sekali); nilai yang tidak tercatat tampil "—". */}
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-xs">
          <div className="sm:col-span-2">
            <dt className={KELAS_DT}>{t('permintaan.idPermintaan')}</dt>
            <dd className="mt-1 font-mono text-text-primary break-all">{request.request_id}</dd>
          </div>
          <div>
            <dt className={KELAS_DT}>{t('permintaan.waktu')}</dt>
            <dd className="mt-1 font-mono text-text-primary tabular-nums">
              {formatTanggal(request.created_at)}, {formatWaktu(request.created_at)}
            </dd>
          </div>
          <div>
            <dt className={KELAS_DT}>{t('permintaan.mode')}</dt>
            <dd className="mt-1 font-mono text-text-primary">
              {request.is_stream ? t('permintaan.modeStream') : t('permintaan.modeUnary')}
            </dd>
          </div>
          <div>
            <dt className={KELAS_DT}>{t('permintaan.model')}</dt>
            <dd className="mt-1 font-mono text-text-primary break-all">
              {labelModel(request.requested_model || request.model_id)}
            </dd>
          </div>
          <div>
            <dt className={KELAS_DT}>{t('permintaan.penyedia')}</dt>
            <dd className="mt-1 font-mono text-text-primary break-all">{namaPenyedia}</dd>
          </div>
          <div>
            <dt className={KELAS_DT}>TTFT</dt>
            <dd className="mt-1 font-mono text-text-primary tabular-nums">
              {request.ttft_ms != null ? formatDurasiMs(request.ttft_ms) : '—'}
            </dd>
          </div>
          <div>
            <dt className={KELAS_DT}>{t('permintaan.kolomKlien')}</dt>
            <dd className="mt-1 font-mono text-text-primary break-all">{request.client_ip || '—'}</dd>
          </div>
          {request.api_key_name && (
            <div>
              <dt className={KELAS_DT}>{t('permintaan.kunciApi')}</dt>
              <dd className="mt-1 font-mono text-text-primary break-all">{request.api_key_name}</dd>
            </div>
          )}
          {request.endpoint && (
            <div>
              <dt className={KELAS_DT}>{t('permintaan.endpoint')}</dt>
              <dd className="mt-1 font-mono text-text-primary break-all">{request.endpoint}</dd>
            </div>
          )}
          {request.error_type && (
            <div>
              <dt className={KELAS_DT}>{t('permintaan.jenisGalat')}</dt>
              <dd className="mt-1 font-mono text-status-error break-all">{request.error_type}</dd>
            </div>
          )}
        </dl>

        {/* Jejak latensi (waterfall) — B-865: judul seksi di dalam
            drawer (judul dialog h2) = h3. */}
        <section className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <h3 className="font-semibold text-text-secondary">{t('permintaan.jejakLatensi')}</h3>
            <span className="font-mono text-text-primary font-bold tabular-nums">{formatDurasiMs(request.duration_ms)}</span>
          </div>
          <div className="w-full h-2.5 bg-bg-base rounded-full overflow-hidden flex border border-border/50" aria-busy={memuat}>
            {memuat || (eventsGagal && events.length === 0) ? (
              // Butir 14: events memuat/gagal — batang penuh seolah
              // rincian lengkap adalah klaim palsu; trek kosong.
              <div style={{ width: '0%' }} className={WATERFALL_COLOR} />
            ) : events.length > 0 ? (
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
                className={`${WATERFALL_COLOR} rounded-full`}
                title={t('permintaan.totalDurasiNilai', { durasi: formatDurasiMs(request.duration_ms) })}
              />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-label text-text-muted pt-0.5">
            {memuat ? (
              <span>{t('permintaan.memuat')}</span>
            ) : eventsGagal && events.length === 0 ? (
              <span>{t('permintaan.riwayatEventGagal')}</span>
            ) : events.length > 0 ? (
              events.map((ev, idx) => (
                <span key={idx} className="flex items-center gap-1 font-mono">
                  <span className={`w-2 h-2 rounded-full ${WATERFALL_COLOR}`} aria-hidden="true" />
                  {ev.provider_id || ev.kind}: {teksLatensiEvent(ev.latency_ms)}
                </span>
              ))
            ) : (
              <span className="flex items-center gap-1 font-mono">
                <span className={`w-2 h-2 rounded-full ${WATERFALL_COLOR}`} aria-hidden="true" />
                {/* Tanpa rincian event, batang ini adalah total durasi
                    request — bukan "upstream roundtrip": latensi upstream
                    murni tidak tersedia di baris daftar (audit3 V-FJ-06). */}
                {t('permintaan.totalDurasiNilai', { durasi: formatDurasiMs(request.duration_ms) })}
              </span>
            )}
          </div>
        </section>

        {/* Linimasa Peristiwa (Failover & Percobaan) — Refaktor UI/UX
            Des 2026: baris berpemisah (bukan kotak berbingkai per
            peristiwa di dalam drawer); titik berwarna status peristiwa. */}
        <section>
          <h3 className={KELAS_JUDUL_SEKSI}>{t('permintaan.linimasa')}</h3>
          {memuat ? (
            // B-612: fetch dalam penerbangan — belum ada data terukur,
            // jadi klaim kosong/gagal belum boleh tampil.
            <p className="text-xs text-text-muted">{t('permintaan.memuat')}</p>
          ) : events.length === 0 ? (
            eventsGagal ? (
              <p className="text-xs text-text-muted">{t('permintaan.riwayatEventGagal')}</p>
            ) : (
              <p className="text-xs text-text-muted">{t('permintaan.tidakAdaEvent')}</p>
            )
          ) : (
            <ol className="divide-y divide-border/50 border-y border-border/50">
              {events.map((ev, idx) => (
                <li key={idx} className="py-1.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${warnaTitikEvent(ev.kind)}`} aria-hidden="true" />
                    <span className="font-medium text-text-primary">{labelKindEvent(ev.kind)}</span>
                    <span className="text-text-muted font-mono truncate">{ev.provider_id || '-'}</span>
                  </div>
                  <span className="font-mono text-text-secondary tabular-nums shrink-0">{teksLatensiEvent(ev.latency_ms)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>

        {/* Payload JSON / Header HTTP / cURL — tab penuh B-895. */}
        <section className="pt-4 border-t border-border/60">
          <div className={`${kelasTrekSegmen} w-fit mb-3 overflow-x-auto scrollbar-none`} role="tablist" aria-label={t('permintaan.tabKontenAria')}>
            {TAB.map((tab, idx) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`inspector-tab-${tab.id}`}
                aria-controls={`inspector-panel-${tab.id}`}
                aria-selected={activeInspectorTab === tab.id}
                tabIndex={activeInspectorTab === tab.id ? 0 : -1}
                onClick={() => setActiveInspectorTab(tab.id)}
                onKeyDown={(e) => {
                  // Butir 13 pola APG: roving tabindex + panah/Home/End.
                  const tujuan =
                    e.key === 'ArrowRight' ? TAB[(idx + 1) % TAB.length]
                    : e.key === 'ArrowLeft' ? TAB[(idx - 1 + TAB.length) % TAB.length]
                    : e.key === 'Home' ? TAB[0]
                    : e.key === 'End' ? TAB[TAB.length - 1]
                    : null;
                  if (tujuan) {
                    e.preventDefault();
                    setActiveInspectorTab(tujuan.id);
                    document.getElementById(`inspector-tab-${tujuan.id}`)?.focus();
                  }
                }}
                className={`${kelasSegmen(activeInspectorTab === tab.id, 'min-h-[44px] sm:pointer-fine:min-h-[30px]')} gap-1.5`}
              >
                {tab.ikon}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          {/* Konten Tab Headers — W2-02: header ASLI dari payload bila
              tersimpan; keadaan netral sejajar pola B-078 tab Payload
              bila tidak ada. Tidak ada header karangan. */}
          {activeInspectorTab === 'headers' && (
            <div role="tabpanel" id="inspector-panel-headers" aria-labelledby="inspector-tab-headers" className="space-y-4 text-xs">
              {memuat ? (
                <p className="text-xs text-text-muted">{t('permintaan.memuat')}</p>
              ) : !reqHeadersAda && !resHeadersAda ? (
                <div className="flex items-start gap-2.5 text-xs text-text-secondary">
                  <Info className="w-4 h-4 text-text-muted shrink-0 mt-px" aria-hidden="true" />
                  {/* Butir 6: klaim definitif "tidak disimpan" hanya
                      untuk 404 sah / payload tiba tanpa header;
                      payload gagal dimuat = belum terukur. */}
                  <p>{payloadTidakTersimpan || payload != null ? t('permintaan.headerTidakDisimpan') : t('permintaan.headerBelumTerukur')}</p>
                </div>
              ) : (
                <>
                  <div>
                    <span className="text-text-muted font-semibold block mb-1.5">{t('permintaan.headerPermintaan')}</span>
                    {reqHeadersAda ? (
                      <pre className="p-3 bg-bg-base rounded-inner border border-border/60 font-mono text-label overflow-x-auto max-h-48 whitespace-pre-wrap text-text-primary">
                        {reqHeadersFormatted}
                      </pre>
                    ) : (
                      <p className="text-xs text-text-muted">{t('permintaan.headerPermintaanTidakDisimpan')}</p>
                    )}
                  </div>
                  <div>
                    <span className="text-text-muted font-semibold block mb-1.5">{t('permintaan.headerRespons')}</span>
                    {resHeadersAda ? (
                      <pre className="p-3 bg-bg-base rounded-inner border border-border/60 font-mono text-label overflow-x-auto max-h-48 whitespace-pre-wrap text-text-primary">
                        {resHeadersFormatted}
                      </pre>
                    ) : (
                      <p className="text-xs text-text-muted">{t('permintaan.headerResponsTidakDisimpan')}</p>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Konten Tab cURL — tombol salin tunggal ada di kaki drawer
              (B-1672: tanpa aksi ganda setara di dalam tab). */}
          {activeInspectorTab === 'curl' && (
            <div role="tabpanel" id="inspector-panel-curl" aria-labelledby="inspector-tab-curl" className="space-y-2 text-xs">
              <span className="text-text-muted font-semibold block">{t('permintaan.perintahCurl')}</span>
              {memuat ? (
                <p className="text-xs text-text-muted">{t('permintaan.memuat')}</p>
              ) : payload == null ? (
                // Butir 5: sejajar gerbang Payload/Header — tanpa
                // payload tidak ada cURL karangan yang ditampilkan.
                <div className="flex items-start gap-2.5 text-xs text-text-secondary">
                  <Info className="w-4 h-4 text-text-muted shrink-0 mt-px" aria-hidden="true" />
                  <p>{t('permintaan.curlBelumTersedia')}</p>
                </div>
              ) : (
                <>
                  {payload.truncated && (
                    <div className="text-label text-amber-500">
                      {payload.size_bytes != null
                        ? t('permintaan.payloadTerpotong', { ukuran: payload.size_bytes })
                        : t('permintaan.payloadTerpotongTanpaUkuran')}
                    </div>
                  )}
                  <pre className="p-3 bg-bg-base rounded-inner border border-border/60 font-mono text-label overflow-x-auto max-h-56 whitespace-pre-wrap text-text-primary">
                    {generateCurlCommand(request, payload)}
                  </pre>
                </>
              )}
            </div>
          )}

          {/* Konten Tab Payload JSON (selalu dirender, disembunyikan
              bila tab lain aktif — kompatibilitas uji & state gulir). */}
          <div role="tabpanel" id="inspector-panel-payload" aria-labelledby="inspector-tab-payload" className={activeInspectorTab === 'payload' ? 'block' : 'hidden'}>
            <h3 className={KELAS_JUDUL_SEKSI}>{t('permintaan.muatanJudul')}</h3>
            {memuat ? (
              // B-612: fetch dalam penerbangan — payload belum terukur,
              // jadi klaim "tidak disimpan" belum boleh tampil.
              <p className="text-xs text-text-muted">{t('permintaan.memuat')}</p>
            ) : payload ? (
              <div className="space-y-3 text-xs">
                {payload.truncated && (
                  <div className="text-label text-amber-500">
                    {payload.size_bytes != null
                      ? t('permintaan.payloadTerpotong', { ukuran: payload.size_bytes })
                      : t('permintaan.payloadTerpotongTanpaUkuran')}
                  </div>
                )}
                <div>
                  <span className="text-text-muted block mb-1 font-medium">{t('permintaan.bodyPermintaan')}</span>
                  <pre className="p-3 bg-bg-base rounded-inner border border-border/60 font-mono text-label overflow-x-auto max-h-48 whitespace-pre-wrap text-text-primary">
                    {highlightJson(requestFormatted)}
                  </pre>
                </div>
                <div>
                  <span className="text-text-muted block mb-1 font-medium">{t('permintaan.bodyRespons')}</span>
                  <pre className="p-3 bg-bg-base rounded-inner border border-border/60 font-mono text-label overflow-x-auto max-h-48 whitespace-pre-wrap text-text-primary">
                    {highlightJson(responseFormatted)}
                  </pre>
                </div>
              </div>
            ) : payloadTidakTersimpan ? (
              // Keadaan sah, disajikan netral (bukan gaya error): body
              // memang direkam (B-1250) untuk request yang body-nya dibaca
              // gateway — request ini tidak punya payload karena ditolak
              // sebelum titik itu, atau payloadnya sudah terhapus retensi
              // yang lebih pendek dari retensi log. (Diluruskan Putaran #57.)
              <div className="flex items-start gap-2.5 text-xs text-text-secondary">
                <Info className="w-4 h-4 text-text-muted shrink-0 mt-px" aria-hidden="true" />
                <p>{t('permintaan.payloadTidakDisimpan')}</p>
              </div>
            ) : (
              <p className="text-xs text-text-muted italic">{t('permintaan.payloadTidakTersedia')}</p>
            )}
          </div>
        </section>
      </div>
    </Drawer>
  );
};

// Nama kompatibilitas (Refaktor UI/UX Des 2026): impor & spec historis
// memakai nama lama; perilakunya kini drawer (role="dialog" Drawer).
// Pembungkus tipis, bukan alias nilai — ekspor ganda nilai yang sama
// ditolak gerbang deadcode (knip "duplicate exports").
export const RequestInspectorModal: React.FC<RequestInspectorDrawerProps> = (props) => (
  <RequestInspectorDrawer {...props} />
);
