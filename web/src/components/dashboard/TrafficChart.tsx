import React from 'react';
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
import { BarChart3, Activity } from 'lucide-react';
import type { TimeSeriesPoint } from '../../types';
import { keadaanMuat } from '../../lib/keadaanMuat';
import { formatAngka } from '../../lib/formatToken';
import {
  formatTanggalSingkat,
  formatTanggalWaktu,
  formatWaktuSingkat,
  labelRentangWaktu,
} from '../../lib/formatWaktu';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { kelasSegmen } from '../common/kelasSegmen';

export interface TrafficChartProps {
  series: TimeSeriesPoint[];
  metricType: 'requests' | 'latency' | 'tokens';
  setMetricType: (m: 'requests' | 'latency' | 'tokens') => void;
  timeWindow: '1h' | '6h' | '24h' | '7d';
  setTimeWindow: (w: '1h' | '6h' | '24h' | '7d') => void;
  // B-376: selama muatan pertama berjalan, seri kosong belum
  // berarti "belum ada sampel" — tampilkan keadaan memuat, bukan
  // klaim definitif.
  memuat?: boolean;
  // Butir 10: refetch latar — grafik lama tetap tampil berpenanda
  // sibuk ringan, bukan diganti keadaan memuat.
  menyegarkan?: boolean;
  // B-395: muatan sumber seri ini GAGAL — seri kosong berarti
  // "belum terukur", bukan "belum ada sampel". Digerbang bersama
  // lewat keadaanMuat (patokan bersama Fase 18).
  gagal?: boolean;
}

interface MemoizedChartInnerProps {
  series: TimeSeriesPoint[];
  metricType: 'requests' | 'latency' | 'tokens';
  timeWindow: '1h' | '6h' | '24h' | '7d';
  animasiAktif: boolean;
}

// W4-B09: animasi bagan Recharts berjalan lewat JavaScript, BUKAN
// CSS — blok @media (prefers-reduced-motion) di index.css tidak
// menjangkaunya. Hook lokal ini membaca preferensi gerak operator
// dan mematikannya lewat prop isAnimationActive Recharts.
export function usePrefersReducedMotion(): boolean {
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

// Sumbu dan tooltip menampilkan waktu LOKAL operator, bukan string RFC3339
// UTC mentah dari API (audit3 V-FJ-07) — pola yang sama dengan halaman
// Observabilitas. P-01: formatnya kini dari formatter terpusat id-ID
// 24 jam (lib/formatWaktu); sebelumnya locale bawaan peramban (en-US).
export function formatWaktuSumbu(tickItem: string, timeWindow: string): string {
  if (!tickItem) return '';
  return timeWindow === '7d'
    ? formatTanggalSingkat(tickItem)
    : formatWaktuSingkat(tickItem);
}

export function formatLabelTooltip(label: string): string {
  if (!label) return '';
  return formatTanggalWaktu(label);
}

// Recharts 3 (B-094): tipe props konten tooltip kustom kini
// `TooltipContentProps` (pengganti `TooltipProps` dari 2.x) — membawa
// `payload` dan `label` yang dulu menempel di TooltipProps. Field-nya
// wajib di tipe itu, jadi komponen ini mengambil subset yang dipakai
// sebagai Partial agar elemen polos tetap lolos tipe.
type CustomDarkTooltipProps = Partial<
  Pick<TooltipContentProps<number, string>, 'active' | 'payload' | 'label'>
>;

const CustomDarkTooltip: React.FC<CustomDarkTooltipProps> = ({ active, payload, label }) => {
  const { t } = useBahasa();
  if (active && payload && payload.length) {
    const item = payload[0];
    // Label metrik latensi terbaca persis "Latensi"; satuan ikut nilai
    // ("812 ms"), bukan nama metrik ("Latensi (ms)").
    const satuan = String(item.dataKey) === 'p95_latency_ms' ? ' ms' : '';
    const val = typeof item.value === 'number' ? `${formatAngka(item.value)}${satuan}` : item.value;
    // B-962: nama metrik tooltip dari peta label Indonesia; dataKey
    // yang tidak dikenal tampil apa adanya (mentah), bukan dikarang.
    const LABEL_METRIK_TOOLTIP: Record<string, string> = {
      requests: t('umum.permintaan'),
      tokens: t('umum.token'),
      p95_latency_ms: t('umum.latensi'),
    };
    const metricName = LABEL_METRIK_TOOLTIP[String(item.dataKey)] ?? String(item.dataKey);

    return (
      <div className="bg-bg-surface-1/95 backdrop-blur-md border border-border rounded-md px-3 py-2 shadow-lg text-xs font-mono space-y-1">
        <p className="text-label text-text-muted">{formatLabelTooltip(String(label ?? ''))}</p>
        <div className="flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-accent-hover" aria-hidden="true" />
          <span className="text-text-primary font-semibold tabular-nums">{val}</span>
          <span className="text-text-secondary text-label capitalize">{metricName}</span>
        </div>
      </div>
    );
  }
  return null;
};

const MemoizedChartInner = React.memo<MemoizedChartInnerProps>(({ series, metricType, timeWindow, animasiAktif }) => (
  <ResponsiveContainer width="100%" height="100%">
    <AreaChart data={series} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
      <defs>
        {/* SOTA Electric Indigo Area Gradient */}
        <linearGradient id="museBlueTrafficGradient" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0070E0" stopOpacity={0.20} />
          <stop offset="100%" stopColor="#0070E0" stopOpacity={0.0} />
        </linearGradient>
      </defs>
      <CartesianGrid strokeDasharray="3 3" stroke="#2A2A2A" vertical={false} opacity={0.6} />
      {/* W2-08: teks sumbu memakai token muted #969696 yang lulus
          WCAG AA — #737373 lama hanya 3.0-3.7:1 dan gagal. */}
      <XAxis dataKey="timestamp" stroke="#969696" fontSize={11} tickLine={false} tickFormatter={(t: string) => formatWaktuSumbu(t, timeWindow)} />
      <YAxis stroke="#969696" fontSize={11} tickLine={false} />
      <Tooltip content={<CustomDarkTooltip />} />
      <Area
        type="monotone"
        dataKey={metricType === 'latency' ? 'p95_latency_ms' : metricType}
        stroke="#5BACE6"
        fillOpacity={1}
        fill="url(#museBlueTrafficGradient)"
        strokeWidth={1.8}
        isAnimationActive={animasiAktif}
      />
    </AreaChart>
  </ResponsiveContainer>
));

MemoizedChartInner.displayName = 'MemoizedChartInner';

export const TrafficChart: React.FC<TrafficChartProps> = ({
  series,
  metricType,
  setMetricType,
  timeWindow,
  setTimeWindow,
  memuat = false,
  menyegarkan = false,
  gagal = false,
}) => {
  const { t } = useBahasa();
  const keadaan = keadaanMuat({ memuat, gagal, jumlah: series.length });
  // B-617: P95 atas NOL permintaan bukan pengukuran — deret dengan
  // bucket nol-trafik diganti penanda netral, bukan garis datar 0.
  // (Hitungan requests/tokens 0 adalah fakta, jadi hanya metrik
  // latensi yang digerbang.)
  const totalRequests = series.reduce((acc, p) => acc + (p.requests || 0), 0);
  const latensiBelumTerukur = metricType === 'latency' && totalRequests === 0;
  const reducedMotion = usePrefersReducedMotion();
  // W2-09: alternatif teks grafik — metrik + rentang + nilai
  // terakhir + puncak, semuanya dari deret yang sudah terhitung.
  const namaMetrik =
    metricType === 'latency' ? t('umum.latensi') : metricType === 'tokens' ? t('umum.token') : t('umum.permintaan');
  // Ronde 1 Neon PR #72 (3): bucket tanpa sampel latensi bernilai null —
  // jangan dipaksa 0 untuk nilai terakhir/puncak pada label grafik.
  const nilaiSeri = series.map((p) =>
    metricType === 'latency' ? p.p95_latency_ms : metricType === 'tokens' ? p.tokens || 0 : p.requests || 0,
  );
  const nilaiTerukur = nilaiSeri.filter((n): n is number => n != null);
  const nilaiTerakhir = nilaiTerukur.length > 0 ? nilaiTerukur[nilaiTerukur.length - 1] : null;
  const nilaiPuncak = nilaiTerukur.length > 0 ? Math.max(...nilaiTerukur) : null;
  const labelGrafik = t('umum.labelGrafik', {
    metrik: namaMetrik,
    rentang: labelRentangWaktu(timeWindow),
    terakhir: nilaiTerakhir != null ? formatAngka(nilaiTerakhir) : '—',
    puncak: nilaiPuncak != null ? formatAngka(nilaiPuncak) : '—',
  });
  return (
    // Tinjauan CodeRabbit PR #281: tanpa redaman opacity-60 saat
    // menyegarkan (kontras text-text-muted jatuh ke ±2,93:1); keadaan
    // sibuk = aria-busy + spinner tombol Segarkan hero (pola B-1064).
    <div aria-busy={menyegarkan && series.length > 0} className="@container lg:col-span-2 h-full bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5 flex flex-col">
      {/* R-01 (Polesan #3): titik tumpuk judul↔kontrol diperluas ke
          lebar menengah — pada 640–1024px (tablet 834px terukur)
          baris sejajar membuat grup segmen terdorong keluar kartu
          ("24h" right 840 > jendela 834, "7d" tak terjangkau);
          kontrol kini pindah ke bawah judul sampai lg (1024px). */}
      <div className="flex flex-col @[745px]:flex-row @[745px]:items-center justify-between gap-3 mb-3 sm:mb-4">
        <div className="flex items-center gap-2">
          {/* Refaktor UI/UX Des 2026: ikon judul netral — aksen hanya
              untuk aksi (Calm Console), bukan ikon informasional. */}
          <BarChart3 className="w-4 h-4 text-text-muted flex-shrink-0" aria-hidden="true" />
          <h3 className="text-sm font-medium text-text-primary tracking-tight truncate">
            {t('dasbor.judulVolume')}
          </h3>
        </div>

        {/* P-02: di bawah titik putus tujuh segmen tidak muat sebaris
            dan segmen terakhir terpotong diam-diam — metrik dan rentang
            menjadi dua baris berjarak 8px; di atasnya tampil sebaris
            (satu pil, satu pembagi). B-1666 (putaran 2-5 agy, terukur
            di stack goresan): label rentang Bahasa Indonesia ("24 Jam",
            "7 Hari") memperlebar grup ke ±465px. Titik putus berbasis
            VIEWPORT terbukti rapuh (meluap pada 480-768px, pada 768px
            saat sidebar terbuka, dan pada 1024-1048px saat grid lg
            menyusutkan kartu) — keduanya kini CONTAINER QUERY atas
            lebar kartu aktual: grup sebaris pada lebar kartu >=510px,
            baris header sebaris pada lebar kartu >=745px. */}
        {/* Butir 13: DUA grup berlabel masing-masing — satu grup
            "pilih metrik" lama ikut membungkus pemilih rentang. */}
        <div
          className="flex flex-col items-start gap-1 @[510px]:flex-row @[510px]:items-center max-w-full bg-bg-surface-2/50 p-0.5 rounded-md border border-border/60 text-xs"
        >
          {/* Metric switcher */}
          <div className="flex items-center gap-1" role="group" aria-label={t('dasbor.grupMetrikAria')}>
            {(['requests', 'tokens', 'latency'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMetricType(m)}
                aria-pressed={metricType === m}
                className={kelasSegmen(metricType === m, 'min-h-[44px] sm:pointer-fine:min-h-[30px]')}
              >
                {m === 'requests' ? t('umum.permintaan') : m === 'tokens' ? t('umum.token') : t('umum.latensi')}
              </button>
            ))}
          </div>
          <span
            aria-hidden="true"
            className="hidden @[510px]:block w-px self-stretch my-1 mx-1 bg-border-hover/60"
          />
          {/* Window switcher */}
          <div className="flex items-center gap-1" role="group" aria-label={t('dasbor.grupRentangAria')}>
            {(['1h', '6h', '24h', '7d'] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setTimeWindow(w)}
                aria-pressed={timeWindow === w}
                aria-label={t('umum.rentangWaktuAria', { rentang: labelRentangWaktu(w) })}
                className={kelasSegmen(timeWindow === w, 'min-h-[44px] sm:pointer-fine:min-h-[30px]')}
              >
                {labelRentangWaktu(w)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Audit UI/UX Des 2026: wadah grafik TUMBUH mengisi tinggi panel
          (grow) saat panel diregangkan grid ke tinggi Umpan Langsung —
          dulu justify-between menaruh grafik di dasar panel dan
          menyisakan ±145px ruang kosong di bawah toolbar. Tinggi dasar
          h-52/h-64 tetap sebagai basis (paritas B-1628). */}
      <div className="grow h-52 sm:h-64 w-full pt-1 sm:pt-2">
        {keadaan !== 'ada' || latensiBelumTerukur ? (
          <div className="h-full flex flex-col items-center justify-center text-xs text-text-muted space-y-2">
            <Activity className="w-5 h-5 text-text-muted" aria-hidden="true" />
            <span>
              {keadaan === 'memuat'
                ? t('dasbor.memuatSampel')
                : keadaan === 'gagal'
                  ? t('dasbor.sampelBelumDimuat')
                  : latensiBelumTerukur
                    ? t('umum.latensiBelumTerukur')
                    : t('dasbor.belumAdaSampel', { rentang: labelRentangWaktu(timeWindow) })}
            </span>
          </div>
        ) : (
          <div role="img" aria-label={labelGrafik} className="h-full">
            <MemoizedChartInner
              series={series}
              metricType={metricType}
              timeWindow={timeWindow}
              animasiAktif={!reducedMotion}
            />
          </div>
        )}
      </div>
    </div>
  );
};
