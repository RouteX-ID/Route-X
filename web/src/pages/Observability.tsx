import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { TimeSeriesPoint, BreakdownItem, ObservabilitySummary, ResponseCacheStats } from '../types';
import { Button } from '../components/common/Button';
import { PageHeader } from '../components/common/PageHeader';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  type TooltipContentProps,
} from 'recharts';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { QueryError } from '../components/common/QueryError';
import { keadaanMuat } from '../lib/keadaanMuat';
import { RUTE } from '../lib/navigasi';
import {
  formatTanggalSingkat,
  formatTanggalWaktu,
  formatWaktuSingkat,
  labelRentangWaktu,
} from '../lib/formatWaktu';
import { formatUSD } from '../utils/money';
import { formatToken, formatAngka, formatPersen, formatDesimal } from '../lib/formatToken';
import { bucketSecondsFromSeries } from '../utils/series';
import { localeAktif, t as terjemah, tJamak as terjemahJamak } from '../lib/bahasa/inti';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';
import { pesanGalatMentah } from '../utils/error';
import { KpiStrip, KpiCell } from '../components/common/KpiStrip';
import { kelasTrekSegmen, kelasSegmen } from '../components/common/kelasSegmen';

// W4-B09: animasi bagan Recharts berjalan lewat JavaScript, bukan
// CSS — blok prefers-reduced-motion di index.css tidak
// menjangkaunya. Hook lokal ini mematikannya lewat isAnimationActive
// bila operator meminta gerak dikurangi.
function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = React.useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );
  React.useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    onChange();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);
  return reduced;
}

// B-1628 (W13-01): tooltip grafik Observabilitas kini BERKARTU dengan
// gaya persis CustomDarkTooltip TrafficChart Dasbor (latar
// bg-surface-1/95 = rgba(31,31,31,0.95), radius rounded-md 6px, isi
// tanggal/waktu + nilai + nama metrik) — sebelumnya tooltip bawaan
// Recharts tampil sebagai teks aksen telanjang tanpa kartu. Komponen
// Dasbor tidak dipakai langsung karena peta nama/formatnya khusus
// dataKey Dasbor; di sini format nilai per metrik Obs dipertahankan
// (biaya $, latensi ms, error_rate %, throughput permintaan/dtk).
type TooltipKartuObsProps = Partial<
  Pick<TooltipContentProps<number, string>, 'active' | 'payload' | 'label'>
> & {
  metrikObs?: string;
  warnaObs?: string;
};

function formatNilaiTooltipObs(metrik: string, value: unknown): [string, string] {
  // Ronde 1 Neon PR #72 (3): nilai null (bucket tanpa sampel latensi)
  // bukan 0 — Number(null) bernilai 0 dan akan mencetak "0,0 ms".
  if (value === null || value === undefined) return ['—', labelMetrikGrafik(metrik)];
  const num = Number(value);
  if (!Number.isFinite(num)) return [String(value ?? ''), labelMetrikGrafik(metrik)];
  if (metrik === 'cost') return [formatUSD(num, 6), terjemah('observabilitas.biayaUsd')]; // butir 14: 4 digit membuat $0,00004 tampil $0
  if (metrik === 'latency') return [`${formatDesimal(num, 1)} ms`, terjemah('umum.latensi')];
  if (metrik === 'tokens') return [`${formatAngka(num)}`, terjemah('umum.totalToken')];
  // B-1673: desimal id-ID (koma) lewat formatDesimal/formatPersen —
  // toFixed(2) lama mencetak "0.00"/"71.56%" bertitik di halaman
  // yang sama dengan angka berkoma ("15,7k", "67,1%").
  if (metrik === 'throughput') return [terjemah('observabilitas.permintaanPerDetik', { nilai: formatDesimal(num, 2) }), terjemah('observabilitas.lajuPermintaan')];
  if (metrik === 'error_rate') return [`${formatPersen(num, 2)}`, terjemah('observabilitas.tingkatKesalahan')];
  return [terjemahJamak('observabilitas.permintaanSatu', 'observabilitas.permintaanLain', num, { jumlah: formatAngka(num) }), terjemah('umum.permintaan')];
}

export const TooltipKartuObs: React.FC<TooltipKartuObsProps> = ({
  active,
  payload,
  label,
  metrikObs,
  warnaObs,
}) => {
  // Langganan bahasa agar label tooltip ikut saklar seketika.
  useBahasa();
  if (active && payload && payload.length) {
    const item = payload[0];
    const [nilai, namaMetrik] = formatNilaiTooltipObs(metrikObs ?? 'requests', item.value);
    const teksLabel =
      typeof label === 'string' || typeof label === 'number' ? String(label) : '';
    return (
      <div className="bg-bg-surface-1/95 backdrop-blur-md border border-border rounded-md px-3 py-2 shadow-lg text-xs font-mono space-y-1">
        <p className="text-label text-text-muted">
          {teksLabel ? formatTanggalWaktu(teksLabel) : ''}
        </p>
        <div className="flex items-center gap-2">
          <span
            className="w-1.5 h-1.5 rounded-full bg-accent-hover"
            style={warnaObs ? { backgroundColor: warnaObs } : undefined}
            aria-hidden="true"
          />
          <span className="text-text-primary font-semibold tabular-nums">{nilai}</span>
          <span className="text-text-secondary text-label capitalize">{namaMetrik}</span>
        </div>
      </div>
    );
  }
  return null;
};

const LABEL_METRIK_GRAFIK: Record<string, KunciBahasa> = {
  requests: 'umum.permintaan',
  throughput: 'observabilitas.lajuPermintaan',
  tokens: 'umum.token',
  error_rate: 'observabilitas.tingkatKesalahan',
  cost: 'observabilitas.biayaUsd',
  latency: 'umum.latensi',
};

const labelMetrikGrafik = (metrik: string): string => {
  const kunci = LABEL_METRIK_GRAFIK[metrik];
  return kunci ? terjemah(kunci) : metrik;
};

// B-991 (Putaran #17): label kanonis Bahasa Indonesia tombol dimensi
// breakdown — kunci mentah API ('provider'/'model'/'api_key') tidak
// boleh tampil sebagai teks tombol.
const LABEL_BREAKDOWN: Record<'provider' | 'model' | 'api_key', KunciBahasa> = {
  provider: 'observabilitas.dimensiPenyedia',
  model: 'observabilitas.dimensiModel',
  api_key: 'observabilitas.dimensiKunciApi',
};

// B-1602: bucket breakdown tanpa entitas (id dan nama kosong dari API —
// request yang ditolak sebelum dimensi itu terpilih) wajib berlabel
// eksplisit per dimensi; baris tanpa nama menyembunyikan pangsa lalu
// lintas dari operator.
const LABEL_IRISAN_KOSONG: Record<'provider' | 'model' | 'api_key', KunciBahasa> = {
  provider: 'observabilitas.tanpaPenyedia',
  model: 'observabilitas.tanpaModel',
  api_key: 'observabilitas.tanpaKunciApi',
};

interface ObservabilityProps {
  // B-1208/L-06 (Putaran #25): navigasi App.navigate (berpenjaga).
  // Refaktor UI/UX Des 2026: dipakai satu tautan senyap ke Kesehatan
  // Sistem; tanpa prop (render mandiri di spec) tautan tidak dirender.
  onNavigate?: (path: string) => void;
}

export const Observability: React.FC<ObservabilityProps> = ({ onNavigate }) => {
  const { t, tJamak } = useBahasa();
  const [windowTime, setWindowTime] = useState('24h');
  const [metric, setMetric] = useState('requests');
  const [series, setSeries] = useState<TimeSeriesPoint[]>([]);
  const [breakdowns, setBreakdowns] = useState<BreakdownItem[]>([]);
  // Ronde 1 Neon PR #72 (2): pola yang sama dengan summaryWindow —
  // deret & rincian juga terikat jendelanya; tanpa ini, kegagalan ganda
  // (summary + series) sesudah pindah rentang tetap memakai deret lama
  // sebagai fallback lalu membaginya dengan windowSeconds baru.
  const [seriesWindow, setSeriesWindow] = useState<string | null>(null);
  const [seriesMetric, setSeriesMetric] = useState<string | null>(null);
  const [breakdownsWindow, setBreakdownsWindow] = useState<string | null>(null);
  // Audit mandiri tahap 2 butir 1: rincian terikat PASANGAN
  // (jendela, dimensi) — ganti dimensi tidak menampilkan rincian
  // dimensi lama berlabel dimensi baru.
  const [breakdownsDimensi, setBreakdownsDimensi] = useState<string | null>(null);
  const [breakdownBy, setBreakdownBy] = useState<'provider' | 'model' | 'api_key'>('provider');
  const [summary, setSummary] = useState<ObservabilitySummary | null>(null);
  // FE-36 (PR-F5): summary wajib terikat jendelanya — tanpa ikatan ini,
  // fetch summary jendela baru yang gagal meninggalkan summary jendela
  // lama, dan angka turunannya (KPI laju dkk.) mencampur total lama
  // dengan windowSeconds baru.
  const [summaryWindow, setSummaryWindow] = useState<string | null>(null);
  const [cacheStats, setCacheStats] = useState<ResponseCacheStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | { kunci: KunciBahasa } | null>(null);
  // Peringatan muatan parsial (B-225): sebagian sumber gagal tetapi
  // halaman tetap tampil — kegagalannya harus terlihat, bukan diam.
  const [partialError, setPartialError] = useState<KunciBahasa[] | null>(null);
  // Bendera gagal PER SUMBER untuk gerbang klaim kosong grafik dan
  // rincian (B-397): sumber yang gagal pada muatan pertama tidak
  // boleh tampil sebagai "tidak ada data" yang definitif. Ditulis
  // loadData dari status settled tiap sumber.
  const [seriGagal, setSeriGagal] = useState(false);
  const [rincianGagal, setRincianGagal] = useState(false);
  // B-321: kapan data yang sedang tampil terakhir benar-benar diterima.
  // Muat ulang yang gagal total mempertahankan angka lama — bannernya
  // wajib menyebut angka itu data terakhir, bukan pengukuran segar.
  const [dataTerakhirPada, setDataTerakhirPada] = useState<number | null>(null);

  // P-01: sumbu memakai formatter terpusat id-ID 24 jam (lib/formatWaktu).
  const formatXAxis = (tickItem: string) => {
    if (!tickItem) return '';
    if (windowTime === '1h' || windowTime === '24h') {
      return formatWaktuSingkat(tickItem);
    }
    return formatTanggalSingkat(tickItem);
  };

  const formatYAxis = (val: number) => {
    if (metric === 'cost') return formatUSD(val, Number.isInteger(val) ? 0 : 4);
    if (metric === 'latency') return `${formatDesimal(val, Number.isInteger(val) ? 0 : 1)} ms`;
    if (metric === 'error_rate') return `${formatDesimal(val, Number.isInteger(val) ? 0 : 2)}%`;
    if (metric === 'throughput') return t('observabilitas.sumbuPerDetik', { nilai: formatDesimal(val, Number.isInteger(val) ? 0 : 2) });
    if (val >= 1000000) return `${formatDesimal(val / 1000000, 1)}M`;
    if (val >= 1000) return `${(val / 1000).toFixed(0)}k`;
    return formatDesimal(val, Number.isInteger(val) ? 0 : 1);
  };

  // Format nilai + label tooltip kini hidup di TooltipKartuObs
  // (tingkat modul, B-1628) dengan logika yang sama persis.

  // Penjaga urutan respons (audit F7): tanpa ini, respons lambat dari
  // pilihan metrik/jendela SEBELUMNYA bisa tiba sesudah respons pilihan
  // terbaru dan menimpa tampilannya — grafik tidak lagi cocok dengan
  // kontrol yang sedang dipilih operator.
  const loadReqRef = React.useRef(0);
  // Butir 15: penjaga unmount — hasil fetch tidak menulis state
  // sesudah halaman ditinggalkan.
  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadData = async () => {
    const reqId = ++loadReqRef.current;
    const jendelaDiminta = windowTime;
    const dimensiDiminta = breakdownBy;
    const metricQuery = (metric === 'throughput' || metric === 'error_rate') ? 'requests' : metric;
    setIsLoading(true);
    try {
      const [sRes, bRes, sumRes, cRes] = await Promise.allSettled([
        api.observability.series(metricQuery, windowTime),
        api.observability.breakdown(breakdownBy, windowTime),
        api.observability.summary(windowTime),
        api.system.cacheStats(),
      ]);

      if (!mountedRef.current || loadReqRef.current !== reqId) return;
      // Butir 17 (konsisten Dasbor): fulfilled bernilai null adalah
      // kegagalan kontrak, bukan data kosong yang sah.
      const sOk = sRes.status === 'fulfilled' && sRes.value != null;
      const bOk = bRes.status === 'fulfilled' && bRes.value != null;
      const sumOk = sumRes.status === 'fulfilled' && sumRes.value != null;
      const cOk = cRes.status === 'fulfilled' && cRes.value != null;
      if (sOk && sRes.status === 'fulfilled') {
        setSeries(sRes.value.points || []);
        setSeriesWindow(jendelaDiminta);
        setSeriesMetric(metricQuery);
      }
      setSeriGagal(!sOk);
      if (bOk && bRes.status === 'fulfilled') {
        setBreakdowns(bRes.value.items || []);
        setBreakdownsWindow(jendelaDiminta);
        setBreakdownsDimensi(dimensiDiminta);
      }
      setRincianGagal(!bOk);
      if (sumOk && sumRes.status === 'fulfilled') {
        setSummary(sumRes.value);
        setSummaryWindow(jendelaDiminta);
      }
      if (cOk && cRes.status === 'fulfilled') setCacheStats(cRes.value);
      // Butir 4: cap waktu hanya maju bila sumber yang angkanya
      // tampil berhasil dan tidak ada sumber gagal yang datanya
      // sedang tampil.
      // Tinjauan CodeRabbit PR #281: keberhasilan breakdown ikut
      // menginisialisasi cap — muat pertama yang HANYA rincian-nya
      // berhasil dulu meninggalkan dataTerakhirPada null, sehingga
      // refresh gagal berikutnya menyembunyikan umur rincian yang
      // tampil. Pemeriksaan adaGagalTampil dipertahankan: data lama
      // dari sumber gagal tidak pernah diberi cap baru.
      const adaGagalTampil =
        (!sumOk && summary !== null && summaryWindow === jendelaDiminta) ||
        (!sOk && series.length > 0 && seriesWindow === jendelaDiminta) ||
        (!bOk && breakdowns.length > 0 && breakdownsWindow === jendelaDiminta && breakdownsDimensi === dimensiDiminta) ||
        (!cOk && cacheStats !== null);
      if ((sumOk || sOk || bOk) && !adaGagalTampil) {
        setDataTerakhirPada(Date.now());
      }

      // Kejujuran muatan parsial (B-225): KEEMPAT sumber dihitung —
      // versi lama hanya memeriksa tiga sumber pertama (kegagalan
      // statistik cache tidak pernah terlihat) dan kegagalan sebagian
      // pun lolos diam-diam seolah muatan sukses penuh.
      const gagal: KunciBahasa[] = [];
      if (!sOk) gagal.push('observabilitas.sumberDeret');
      if (!bOk) gagal.push('observabilitas.sumberRincian');
      if (!sumOk) gagal.push('observabilitas.sumberRingkasan');
      if (!cOk) {
        gagal.push('observabilitas.sumberStatistikCache');
        setCacheStats(null);
      }
      if (gagal.length === 4) {
        setLoadError({ kunci: 'observabilitas.semuaLayananGagal' });
        setPartialError(null);
      } else {
        setLoadError(null);
        setPartialError(gagal.length > 0 ? gagal : null);
      }
    } catch (err: unknown) {
      if (mountedRef.current && loadReqRef.current === reqId) {
        setLoadError(pesanGalatMentah(err));
      }
    } finally {
      if (mountedRef.current && loadReqRef.current === reqId) {
        setIsLoading(false);
      }
    }
  };

  const metricQueryAktif = (metric === 'throughput' || metric === 'error_rate') ? 'requests' : metric;
  const seriesAktif = seriesWindow === windowTime && seriesMetric === metricQueryAktif ? series : [];
  const breakdownsAktif =
    breakdownsWindow === windowTime && breakdownsDimensi === breakdownBy ? breakdowns : [];
  const totalRequestsFromSeries = seriesAktif.reduce((acc, p) => acc + (p.requests || 0), 0);
  const totalCostFromSeries = seriesAktif.reduce((acc, p) => acc + (Number(p.cost_usd) || 0), 0).toFixed(6);
  const totalTokensFromSeries = seriesAktif.reduce((acc, p) => acc + (p.tokens || 0), 0);
  // FE-36 (PR-F5): summary hanya berlaku bagi jendela tempat ia
  // dimuat. Sesudah berganti rentang, summary lama diperlakukan tidak
  // ada sampai fetch jendela baru berhasil — seluruh pembaca di bawah
  // memakai summaryAktif, bukan summary mentah, supaya total satu
  // jendela tidak pernah dibagi/dilabeli sebagai jendela lain.
  const summaryAktif = summary !== null && summaryWindow === windowTime ? summary : null;
  const errorRate = summaryAktif?.error_rate ?? (totalRequestsFromSeries > 0 ? (seriesAktif.reduce((acc, p) => acc + (p.errors || 0), 0) / totalRequestsFromSeries) * 100 : 0);

  // B-284: strip KPI hanya boleh menampilkan angka yang benar-benar
  // terukur. Saat SEMUA sumber gagal — atau muatan pertama belum
  // menghasilkan apa pun — summary masih null dan series kosong;
  // versi lama menurunkan angka-angka di strip dari keduanya
  // sehingga tampil "0.00%" berbadge hijau "Nominal" tepat di bawah
  // banner "Seluruh layanan observabilitas gagal". Cabang tak
  // terukur menampilkan "—" seperti sel cache B-225 di strip yang
  // sama.
  const kpiTerukur = summaryAktif !== null || seriesAktif.length > 0;

  // B-617: rasio/latensi hanya bermakna bila ADA permintaan
  // terukur — summary nol-trafik (`total_requests: 0`) bukan bukti
  // "0.00% Nominal". Total diambil dari summary bila ada, kalau
  // tidak dari deret waktu (pola yang sama dengan `errorRate`).
  const totalRequestsTerukur = summaryAktif?.total_requests ?? totalRequestsFromSeries;
  const adaPermintaanTerukur = totalRequestsTerukur > 0;

  // B-347: gerbang label "data terakhir" TIDAK sama dengan gerbang
  // strip KPI di atas. Angka basi bisa hidup di rincian atau cache
  // walau ringkasan+seri kosong/gagal — muat awal parsial yang hanya
  // rincian+cache-nya berhasil, disusul muat ulang gagal total,
  // meninggalkan rincian basi TANPA label karena kpiTerukur false.
  // Labelnya menempel pada ADA data tampil apa pun.
  const dataTampilAda = kpiTerukur || breakdownsAktif.length > 0 || cacheStats !== null;

  // Perhitungan Laju Permintaan rata-rata (req/s). Penyebutnya rentang jendela
  // nominal — kini jujur karena backend menghormati parameter window
  // (audit3 V-FJ-01); sebelumnya backend selalu menjawab 24 jam.
  const windowSeconds = windowTime === '1h' ? 3600 : windowTime === '24h' ? 86400 : windowTime === '7d' ? 604800 : 2592000;
  const avgThroughputRps = (summaryAktif?.total_requests ?? totalRequestsFromSeries) / windowSeconds;

  // Cache Hit calculations
  const totalCacheReqs = (cacheStats?.hits ?? 0) + (cacheStats?.misses ?? 0);
  const cacheHitRatio = totalCacheReqs > 0 ? formatDesimal(((cacheStats?.hits ?? 0) / totalCacheReqs) * 100, 1) : '0,0';

  // Laju Permintaan per titik memakai lebar bucket dari granularitas
  // rentang yang diminta (FE-10): 1 hari untuk jendela 7d/30d, 1 jam
  // untuk sisanya — bukan jarak timestamp series (seri sparse) dan
  // bukan konstanta per-jendela yang membengkakkan angka sampai 60x
  // (audit3 V-FJ-12).
  const bucketSec = bucketSecondsFromSeries(seriesAktif, windowTime);

  // Data series yang diperkaya untuk Recharts (mendukung laju permintaan & error rate dinamis)
  const chartData = seriesAktif.map((p) => {
    const reqs = p.requests || 0;
    const errs = p.errors || 0;
    return {
      ...p,
      cost_usd: Number(p.cost_usd ?? 0),
      throughput: Number((reqs / bucketSec).toFixed(3)),
      // Butir 14: bucket tanpa permintaan error_rate-nya null
      // (tampil — / celah grafik), bukan 0 seolah terukur.
      error_rate: reqs > 0 ? Number(((errs / reqs) * 100).toFixed(2)) : null,
    };
  });

  const reducedMotion = usePrefersReducedMotion();

  // Kunci data + warna seri grafik (W2-07): semua metrik NETRAL
  // memakai teks aksen #5BACE6 — termasuk biaya (hijau adalah warna
  // status sehat, bukan seri netral); hanya error_rate memakai
  // pastel status-error terpeta #F26D6D.
  const kunciDataGrafik =
    metric === 'cost'
      ? 'cost_usd'
      : metric === 'latency'
        ? 'p95_latency_ms'
        : metric === 'throughput'
          ? 'throughput'
          : metric === 'error_rate'
            ? 'error_rate'
            : metric;
  const warnaSeriGrafik = metric === 'error_rate' ? '#F26D6D' : '#5BACE6';

  // W2-09: alternatif teks grafik dari data yang sudah terhitung.
  // Ronde 1 Neon PR #72 (3): saring null SEBELUM Number — Number(null)
  // bernilai 0 dan lolos isFinite, sehingga bucket tanpa sampel latensi
  // dilaporkan "nilai terakhir 0, puncak 0".
  const nilaiGrafik = chartData
    .map((p) => (p as unknown as Record<string, unknown>)[kunciDataGrafik])
    .filter((v) => v != null)
    .map((v) => Number(v))
    .filter((n) => Number.isFinite(n));
  // D11: nilai terakhir/puncak bersatuan per metrik lewat formatter
  // tooltip yang sudah ada (latensi ms, biaya $, error_rate %,
  // throughput permintaan/dtk) — bukan formatAngka mentah tanpa satuan.
  const labelGrafikObs = t('umum.labelGrafik', {
    metrik: labelMetrikGrafik(metric),
    rentang: labelRentangWaktu(windowTime),
    terakhir:
      nilaiGrafik.length > 0
        ? formatNilaiTooltipObs(metric, nilaiGrafik[nilaiGrafik.length - 1])[0]
        : '—',
    puncak:
      nilaiGrafik.length > 0
        ? formatNilaiTooltipObs(metric, Math.max(...nilaiGrafik))[0]
        : '—',
  });
  // D11: ringkasan yang sama tampil sebagai teks terlihat hanya saat
  // grafiknya sendiri tampil (bukan saat memuat/gagal/kosong/belum
  // terukur — keadaan itu sudah berpenanda sendiri).
  const grafikObsTampil =
    seriesAktif.length > 0 &&
    keadaanMuat({ memuat: isLoading, gagal: seriGagal, jumlah: seriesAktif.length }) !==
      'gagal' &&
    !((metric === 'latency' || metric === 'error_rate') && !adaPermintaanTerukur);

  useEffect(() => {
    void loadData();
  }, [windowTime, metric, breakdownBy]);

  return (
    <div className="space-y-6">
      <PageHeader
        description={t('observabilitas.deskripsi')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className={kelasTrekSegmen} role="group" aria-label={t('observabilitas.pilihanRentangAria')}>
              {['1h', '24h', '7d', '30d'].map((w) => (
                <button
                  key={w}
                  type="button"
                  aria-pressed={windowTime === w}
                  aria-label={t('umum.rentangWaktuAria', { rentang: labelRentangWaktu(w) })}
                  onClick={() => setWindowTime(w)}
                  className={kelasSegmen(windowTime === w, 'min-h-[44px] sm:pointer-fine:min-h-[30px]')}
                >
                  {labelRentangWaktu(w)}
                </button>
              ))}
            </div>
            <Button
              variant="secondary"
              size="md"
              onClick={() => void loadData()}
              isLoading={isLoading}
              aria-label={t('observabilitas.segarkanAria')}
              icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              {t('umum.segarkan')}
            </Button>
          </div>
        }
      />

      {loadError && <QueryError message={typeof loadError === 'string' ? loadError : t(loadError.kunci)} onRetry={() => void loadData()} />}

      {/* B-397: label cap waktu juga wajib tampil pada kegagalan
          PARSIAL (partialError) — data basi dari sumber yang selamat
          sama menyesatkannya dengan data basi muat-ulang-gagal-total
          bila tampil tanpa cap. Gerbangnya tetap B-347: cap hanya
          menempel bila memang ada data tampil dari muatan berhasil
          sebelumnya (dataTerakhirPada terisi). */}
      {(loadError || partialError) && dataTerakhirPada !== null && dataTampilAda && (
        <p role="status" className="text-xs text-text-muted">
          {t('observabilitas.dataTerakhirDiterima', {
            waktu: new Date(dataTerakhirPada).toLocaleString(localeAktif(), {
              dateStyle: 'medium',
              timeStyle: 'medium',
            }),
          })}
        </p>
      )}

      {partialError && (
        <div
          role="status"
          aria-live="polite"
          className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-xl p-3 flex items-center gap-2"
        >
          <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
          <span>{t('observabilitas.sebagianGagal', { sumber: partialError.map((k) => t(k)).join(', ') })}</span>
        </div>
      )}

      {/* 4 KPI Analitik Utama — strip Calm Console: SATU panel samar
          berpemisah garis rambut (KpiStrip), identik dengan strip Dasbor;
          bukan empat kartu bertumpuk. */}
      {/* Tinjauan CodeRabbit PR #281: tanpa redaman opacity-60 saat
          menyegarkan (kontras text-text-muted jatuh ke ±2,93:1);
          keadaan sibuk = aria-busy + spinner tombol Segarkan kepala
          halaman (pola B-1064). Berlaku sama untuk seksi deret dan
          komposisi di bawah. */}
      <KpiStrip aria-busy={isLoading && kpiTerukur}>
        <KpiCell>
          <span className="text-label font-medium uppercase tracking-wider text-text-muted block">
            {t('observabilitas.kpiLajuJumlah', { rentang: labelRentangWaktu(windowTime) })}
          </span>
          {kpiTerukur ? (
            <>
              <div className="mt-1.5 text-2xl sm:text-[28px] leading-none font-semibold text-text-primary tabular-nums tracking-tight">
                {formatAngka(summaryAktif?.total_requests ?? totalRequestsFromSeries)}
              </div>
              <div className="mt-2 text-label text-text-muted font-mono tabular-nums">
                {t('observabilitas.rataRataPermintaan', { nilai: formatDesimal(avgThroughputRps, 2) })}
              </div>
            </>
          ) : (
            <>
              <div className="mt-1.5 text-2xl sm:text-[28px] leading-none font-semibold text-text-muted tabular-nums tracking-tight">
                —
              </div>
              <div className="mt-2 text-label text-text-muted font-mono tabular-nums">
                {t('observabilitas.belumAdaDataTerukur')}
              </div>
            </>
          )}
        </KpiCell>

        <KpiCell>
          <span className="text-label font-medium uppercase tracking-wider text-text-muted block">
            {t('observabilitas.tingkatKesalahan')}
          </span>
          {/* B-617: sel error-rate digerbang `total_requests > 0` —
              summary nol-trafik menampilkan "—" netral, bukan "0.00%"
              emerald + lencana "Nominal" dari nol pengukuran. */}
          {kpiTerukur && adaPermintaanTerukur ? (
            <>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <span className={`text-2xl sm:text-[28px] leading-none font-semibold tabular-nums tracking-tight ${errorRate > 5 ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {formatPersen(errorRate, 2)}
                </span>
                <span className={`text-label px-1.5 py-0.5 rounded border ${
                  errorRate > 5 ? 'bg-rose-500/10 text-rose-400 border-rose-500/30' : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                }`}>
                  {errorRate > 5 ? t('umum.statusTerdegradasi') : t('observabilitas.nominal')}
                </span>
              </div>
              <div className="mt-2 text-label text-text-muted font-mono tabular-nums">
                {t('observabilitas.gagalJumlah', { jumlah: summaryAktif?.error_requests ?? seriesAktif.reduce((acc, p) => acc + (p.errors || 0), 0) })}
              </div>
            </>
          ) : (
            <>
              <div className="mt-1.5 text-2xl sm:text-[28px] leading-none font-semibold text-text-muted tabular-nums tracking-tight">
                —
              </div>
              <div className="mt-2 text-label text-text-muted font-mono tabular-nums">
                {kpiTerukur ? t('observabilitas.belumAdaPermintaanTerukur') : t('observabilitas.belumAdaDataTerukur')}
              </div>
            </>
          )}
        </KpiCell>

        <KpiCell>
          <span className="text-label font-medium uppercase tracking-wider text-text-muted block">
            {t('observabilitas.konsumsiTokenBiaya')}
          </span>
          {kpiTerukur ? (
            <>
              <div className="mt-1.5 text-2xl sm:text-[28px] leading-none font-semibold text-text-primary tabular-nums tracking-tight">
                {formatToken(summaryAktif?.total_tokens ?? totalTokensFromSeries)}
              </div>
              <div className="mt-2 text-label text-text-muted font-mono tabular-nums">
                {/* Butir 14: summary berbiaya '0' adalah fakta —
                    jangan jatuh ke angka deret (??, bukan ||);
                    6 digit agar biaya kecil tidak tampil $0. */}
                {t('observabilitas.estimasiBiayaNilai', { biaya: formatUSD(summaryAktif?.total_cost_usd ?? totalCostFromSeries, 6) })}
                {summaryAktif === null ? (
                  <span className="text-amber-400">
                    {' '}{t('observabilitas.belumBertarifTidakDiketahui')}
                  </span>
                ) : (summaryAktif.unpriced_requests ?? 0) > 0 && (
                  <span className="text-amber-400">
                    {' '}{tJamak('observabilitas.belumBertarifRinciSatu', 'observabilitas.belumBertarifRinciLain', summaryAktif.unpriced_requests ?? 0)}
                  </span>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="mt-1.5 text-2xl sm:text-[28px] leading-none font-semibold text-text-muted tabular-nums tracking-tight">
                —
              </div>
              <div className="mt-2 text-label text-text-muted font-mono tabular-nums">
                {t('observabilitas.belumAdaDataTerukur')}
              </div>
            </>
          )}
        </KpiCell>

        <KpiCell>
          <span className="text-label font-medium uppercase tracking-wider text-text-muted block">
            {t('observabilitas.rasioKenaCache')}
          </span>
          <div className="mt-1.5 flex items-center gap-2">
            {/* Statistik cache yang GAGAL dimuat tampil "tidak tersedia"
                (B-225), bukan 0,0% hijau dengan 0 hits / 0 entri karangan.
                Rasio terukur dari data nyata tetap ditampilkan apa
                adanya; warna emerald hanya bila benar-benar ada
                permintaan cache yang terukur. */}
            {cacheStats === null ? (
              <span className="text-2xl sm:text-[28px] leading-none font-semibold tabular-nums tracking-tight text-text-muted">
                —
              </span>
            ) : (
              <span
                className={`text-2xl sm:text-[28px] leading-none font-semibold tabular-nums tracking-tight ${
                  // B-616: samakan dengan CacheTab (B-453) — rasio
                  // "0.0%" hanya bermakna bila ADA permintaan cache;
                  // 0/0 tampil "—" netral, bukan "0.0%".
                  totalCacheReqs > 0 ? 'text-emerald-400' : 'text-text-muted'
                }`}
              >
                {totalCacheReqs > 0 ? `${cacheHitRatio}%` : '—'}
              </span>
            )}
            {/* Lencana "< 2ms" lama adalah konstanta statis tanpa data latensi
                cache apa pun di baliknya — dihapus (audit3 V-FJ-05). */}
          </div>
          <div className="mt-2 text-label text-text-muted font-mono tabular-nums">
            {cacheStats === null
              ? t('observabilitas.statistikCacheTidakTersedia')
              : t('observabilitas.kenaEntri', { kena: cacheStats.hits ?? 0, entri: cacheStats.total_entries ?? 0 })}
          </div>
        </KpiCell>
      </KpiStrip>

      {/* Metric Selector & Main Time Series Chart */}
      <section aria-label={t('observabilitas.deretJudul')} aria-busy={isLoading && seriesAktif.length > 0} className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          {/* B-865: judul seksi halaman = h2 (sebelumnya h3 melompat dari h1). */}
          <h2 className="text-sm font-medium text-text-primary tracking-tight">{t('observabilitas.deretJudul')}</h2>
          {/* Refaktor UI/UX Des 2026: pemilih metrik memakai kontrol
              segmen bersama (kelasTrekSegmen/kelasSegmen) seperti
              pemilih rentang — garis bawah aksen lama mewarnai pilihan
              informasional, padahal aksen hanya untuk aksi. Trek
              menggulir mendatar di ponsel alih-alih membungkus. */}
          <div className={`${kelasTrekSegmen} overflow-x-auto`} role="group" aria-label={t('observabilitas.pilihanMetrikAria')}>
            {(
              [
                { key: 'requests', labelKunci: 'umum.permintaan' },
                { key: 'throughput', labelKunci: 'observabilitas.lajuPermintaan' },
                { key: 'tokens', labelKunci: 'umum.token' },
                { key: 'error_rate', labelKunci: 'observabilitas.tingkatKesalahan' },
                { key: 'cost', labelKunci: 'observabilitas.biayaUsd' },
                { key: 'latency', labelKunci: 'umum.latensi' },
              ] as const
            ).map((m) => (
              <button
                key={m.key}
                type="button"
                aria-pressed={metric === m.key}
                aria-label={t('observabilitas.metrikAria', { label: t(m.labelKunci) })}
                onClick={() => setMetric(m.key)}
                className={kelasSegmen(metric === m.key, 'min-h-[44px] sm:pointer-fine:min-h-[30px] min-w-[44px] sm:min-w-0')}
              >
                {t(m.labelKunci)}
              </button>
            ))}
          </div>
        </div>
        {/* B-1628 (W13-01): wadah grafik menyamai mekanisme
            TrafficChart Dasbor — h-52 sm:h-64 + pt-1 sm:pt-2 —
            agar tinggi plot sama di semua lebar (164px @390,
            208px @≥sm); sebelumnya h-72 pt-4 tetap 288px. */}
        <div className="h-52 sm:h-64 w-full pt-1 sm:pt-2">
          {isLoading && seriesAktif.length === 0 ? (
            <div className="h-full flex items-center justify-center">
              <div className="animate-pulse flex flex-col items-center gap-2.5 text-text-muted text-xs">
                <RefreshCw className="w-5 h-5 animate-spin text-text-muted" aria-hidden="true" />
                <span>{t('observabilitas.memuatTelemetri')}</span>
              </div>
            </div>
          ) : keadaanMuat({ memuat: isLoading, gagal: seriGagal, jumlah: seriesAktif.length }) === 'gagal' ? (
            // B-397: sumber deret waktu gagal — seri kosong berarti
            // belum terukur, bukan "tidak ada data".
            <div className="h-full flex items-center justify-center text-xs text-text-muted">
              {t('observabilitas.deretBelumDimuat')}
            </div>
          ) : seriesAktif.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-text-muted">
              {t('observabilitas.tidakAdaDeret')}
            </div>
          ) : (metric === 'latency' || metric === 'error_rate') && !adaPermintaanTerukur ? (
            // B-617: P95/error-rate atas NOL permintaan — garis datar
            // 0 bukan pengukuran (sama dengan sel KPI di atas), jadi
            // grafik diganti penanda netral, bukan garis nol.
            <div className="h-full flex items-center justify-center text-xs text-text-muted">
              {metric === 'latency'
                ? t('umum.latensiBelumTerukur')
                : t('observabilitas.tingkatGalatBelumTerukur')}
            </div>
          ) : (
            <div role="img" aria-label={labelGrafikObs} className="h-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2A2A2A" />
                {/* W2-08: teks sumbu token muted #969696 (lulus AA);
                    #737373 lama gagal untuk teks kecil. */}
                <XAxis
                  dataKey="timestamp"
                  stroke="#969696"
                  fontSize={11}
                  tickLine={false}
                  tickFormatter={formatXAxis}
                />
                {/* B-1628 (W13-01): width={40} menyamai pita sumbu-y
                    Dasbor 40px (sebelumnya bawaan 60 + margin kiri
                    membuat pita 65px dan plot ponsel lebih sempit). */}
                <YAxis
                  width={40}
                  stroke="#969696"
                  fontSize={11}
                  tickLine={false}
                  tickFormatter={formatYAxis}
                  allowDecimals={metric !== 'requests' && metric !== 'tokens'}
                />
                <Tooltip
                  content={<TooltipKartuObs metrikObs={metric} warnaObs={warnaSeriGrafik} />}
                />
                <Area
                  type="monotone"
                  dataKey={kunciDataGrafik}
                  stroke={warnaSeriGrafik}
                  fill={warnaSeriGrafik}
                  fillOpacity={0.15}
                  strokeWidth={2}
                  isAnimationActive={!reducedMotion}
                />
              </AreaChart>
            </ResponsiveContainer>
            </div>
          )}
        </div>
        {grafikObsTampil && (
          <p className="mt-2 text-label text-text-muted font-mono tabular-nums">
            {labelGrafikObs}
          </p>
        )}
      </section>

      {/* Komposisi lalu lintas — Refaktor UI/UX Des 2026: kartu "Server
          Aktif & Pool Koneksi" di sebelahnya pindah ke Kesehatan Sistem
          (panel Runtime), jadi seksi ini selebar halaman dan barisnya
          dua kolom di desktop agar tidak menjadi batang sepanjang layar. */}
      <section aria-label={t('observabilitas.komposisiJudul')} aria-busy={isLoading && breakdownsAktif.length > 0} className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          {/* B-865: judul seksi halaman = h2. */}
          <h2 className="text-sm font-medium text-text-primary tracking-tight">{t('observabilitas.komposisiJudul')}</h2>
          <div className={kelasTrekSegmen} role="group" aria-label={t('observabilitas.pilihanDimensiAria')}>
            {(['provider', 'model', 'api_key'] as const).map((b) => (
              <button
                key={b}
                type="button"
                aria-pressed={breakdownBy === b}
                onClick={() => setBreakdownBy(b)}
                className={kelasSegmen(breakdownBy === b, 'min-h-[44px] sm:pointer-fine:min-h-[30px] min-w-[44px] sm:min-w-0')}
              >
                {t(LABEL_BREAKDOWN[b])}
              </button>
            ))}
          </div>
        </div>
        <div className="pt-4 grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-3">
          {isLoading && breakdownsAktif.length === 0 ? (
            <div className="space-y-3 py-2 animate-pulse lg:col-span-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="space-y-1.5">
                  <div className="flex justify-between">
                    <div className="h-3.5 bg-bg-surface-2 rounded w-24" />
                    <div className="h-3.5 bg-bg-surface-2 rounded w-16" />
                  </div>
                  <div className="w-full h-2 bg-bg-surface-2 rounded-full" />
                </div>
              ))}
            </div>
          ) : keadaanMuat({ memuat: isLoading, gagal: rincianGagal, jumlah: breakdownsAktif.length }) === 'gagal' ? (
            // B-397: sumber rincian gagal — kosong berarti belum
            // terukur, bukan "belum ada data".
            <p className="text-xs text-text-muted py-6 text-center lg:col-span-2">{t('observabilitas.rincianBelumDimuat')}</p>
          ) : breakdownsAktif.length === 0 ? (
            <p className="text-xs text-text-muted py-6 text-center lg:col-span-2">{t('observabilitas.belumAdaRincian')}</p>
          ) : (
            breakdownsAktif.map((item) => {
              const labelIrisan = item.name || item.id || t(LABEL_IRISAN_KOSONG[breakdownBy]);
              return (
              <div key={item.id} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-text-primary">{labelIrisan}</span>
                  <span className="font-mono text-text-secondary">
                    {tJamak('observabilitas.permintaanPersenSatu', 'observabilitas.permintaanPersenLain', item.requests ?? 0, { jumlah: formatAngka(item.requests ?? 0), persen: formatPersen(item.percentage ?? 0) })}
                  </span>
                </div>
                {/* W2-17: semantik progressbar pada batang
                    komposisi — nilai yang sama tersedia sebagai
                    teks di baris di atas batang ini. */}
                <div
                  role="progressbar"
                  aria-label={t('observabilitas.pangsaAria', { label: labelIrisan })}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(Math.min(100, Math.max(0, item.percentage ?? 0)))}
                  className="w-full h-[5px] bg-bg-surface-2 rounded-full overflow-hidden"
                >
                  <div
                    className="h-full bg-accent transition-all duration-500 rounded-full"
                    style={{ width: `${(item.percentage ?? 0) > 0 ? Math.min(100, Math.max(2, item.percentage ?? 0)) : 0}%` }}
                  />
                </div>
              </div>
              );
            })
          )}
        </div>
      </section>

      {/* Refaktor UI/UX Des 2026: daftar periksa, pemutus sirkuit,
          pekerja latar, runtime, dan Uji Latensi pindah ke halaman
          Kesehatan Sistem. Satu tautan senyap menunjukkan jalan bagi
          operator yang mencarinya di sini. */}
      {onNavigate && (
        <button
          type="button"
          onClick={() => onNavigate(RUTE.kesehatan)}
          className="inline-flex items-center gap-1 min-h-[44px] sm:pointer-fine:min-h-[28px] text-xs text-text-secondary hover:text-text-primary hover:underline cursor-pointer rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
        >
          {t('observabilitas.tautanKesehatan')}
          <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
