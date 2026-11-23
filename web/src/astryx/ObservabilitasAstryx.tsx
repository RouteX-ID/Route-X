// Halaman Observabilitas Astryx (Sprint 1): cermin halaman
// Observabilitas klasik di atas API yang sama —
// api.observability.summary / series / breakdown ditambah
// api.system.cacheStats dan api.system.diagnostics, semuanya
// dimuat dengan Promise.allSettled dan penjaga urutan respons.
//
// Kejujuran angka mengikuti klasik:
// - Ubin KPI memakai penurunan PerformanceMetricsRibbon
//   (formatAngka / formatToken / formatUSD / formatDurasiMs)
//   dan hanya menampilkan angka bila benar-benar terukur
//   (B-284); rasio dan latensi digerbang adanya permintaan
//   terukur (B-617) — jendela nol-trafik tampil "— / Belum
//   terukur", bukan 0 yang tampak sehat.
// - Kegagalan per sumber dinamai (B-225): halaman tetap tampil
//   dengan banner muatan parsial, dan data basi diberi cap
//   "data terakhir" (B-347).
// - Statistik cache yang gagal tampil "tidak tersedia"
//   (B-225) dan rasio kena 0/0 tampil "—" (B-616); blok
//   db_pool yang absen tampil "—" (B-615).
// - Irisan breakdown tanpa entitas berlabel eksplisit per
//   dimensi (B-1602), bukan baris tanpa nama.
import { useEffect, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { api } from '../api/client';
import { TabelData } from './bantuan';
import { formatAngka, formatPersen, formatToken } from '../lib/formatToken';
import {
  formatDurasi,
  formatDurasiMs,
  formatTanggalSingkat,
  formatTanggalWaktu,
  formatWaktuSingkat,
} from '../lib/formatWaktu';
import { formatUSD } from '../utils/money';
import { getErrorMessage } from '../utils/error';
import type {
  BreakdownItem,
  Diagnostics,
  ObservabilitySummary,
  ResponseCacheStats,
  TimeSeriesPoint,
} from '../types';

const OPSI_JENDELA = [
  { value: '1h', label: '1 Jam' },
  { value: '24h', label: '24 Jam' },
  { value: '7d', label: '7 Hari' },
  { value: '30d', label: '30 Hari' },
];

const OPSI_METRIK = [
  { value: 'requests', label: 'Permintaan' },
  { value: 'tokens', label: 'Token' },
  { value: 'latency', label: 'Latensi' },
];

const OPSI_DIMENSI = [
  { value: 'provider', label: 'Penyedia' },
  { value: 'model', label: 'Model' },
  { value: 'api_key', label: 'Kunci API' },
];

type Dimensi = 'provider' | 'model' | 'api_key';

// B-1602: label irisan tanpa entitas per dimensi.
const LABEL_IRISAN_KOSONG: Record<Dimensi, string> = {
  provider: '(Tanpa Provider)',
  model: '(Tanpa Model)',
  api_key: '(Tanpa Kunci API)',
};

const LABEL_METRIK: Record<string, string> = {
  requests: 'Permintaan',
  tokens: 'Token',
  latency: 'Latensi',
};

function UbinKpi({
  label,
  nilai,
  sub,
}: {
  label: string;
  nilai: string;
  sub: string;
}) {
  return (
    <Card padding={4}>
      <VStack gap={1}>
        <Text type="label">{label}</Text>
        <Heading level={3}>{nilai}</Heading>
        <Text type="supporting">{sub}</Text>
      </VStack>
    </Card>
  );
}

export function ObservabilitasAstryx() {
  const [jendela, setJendela] = useState('24h');
  const [metrik, setMetrik] = useState('requests');
  const [dimensi, setDimensi] = useState<Dimensi>('provider');
  const [seri, setSeri] = useState<TimeSeriesPoint[]>([]);
  const [rincian, setRincian] = useState<BreakdownItem[]>([]);
  const [ringkasan, setRingkasan] = useState<ObservabilitySummary | null>(null);
  const [diag, setDiag] = useState<Diagnostics | null>(null);
  const [cache, setCache] = useState<ResponseCacheStats | null>(null);
  const [memuat, setMemuat] = useState(true);
  const [galatTotal, setGalatTotal] = useState<string | null>(null);
  const [galatParsial, setGalatParsial] = useState<string | null>(null);
  const [galatDiagnostik, setGalatDiagnostik] = useState<string | null>(null);
  const [seriGagal, setSeriGagal] = useState(false);
  const [rincianGagal, setRincianGagal] = useState(false);
  const [dataTerakhirPada, setDataTerakhirPada] = useState<number | null>(null);

  // Penjaga urutan respons (audit F7): respons lambat dari
  // pilihan sebelumnya tidak boleh menimpa tampilan terbaru.
  const muatReqRef = useRef(0);

  const muatData = async () => {
    const reqId = ++muatReqRef.current;
    setMemuat(true);
    const [sRes, bRes, sumRes, cRes] = await Promise.allSettled([
      api.observability.series(metrik, jendela),
      api.observability.breakdown(dimensi, jendela),
      api.observability.summary(jendela),
      api.system.cacheStats(),
    ]);
    if (muatReqRef.current !== reqId) return;

    if (sRes.status === 'fulfilled') setSeri(sRes.value?.points || []);
    setSeriGagal(sRes.status === 'rejected');
    if (bRes.status === 'fulfilled') setRincian(bRes.value?.items || []);
    setRincianGagal(bRes.status === 'rejected');
    if (sumRes.status === 'fulfilled') setRingkasan(sumRes.value);
    if (cRes.status === 'fulfilled') setCache(cRes.value);
    else setCache(null);
    if (
      [sRes, bRes, sumRes, cRes].some((r) => r.status === 'fulfilled')
    ) {
      setDataTerakhirPada(Date.now());
    }

    // Kejujuran muatan parsial (B-225): keempat sumber dihitung.
    const gagal: string[] = [];
    if (sRes.status === 'rejected') gagal.push('deret waktu');
    if (bRes.status === 'rejected') gagal.push('rincian');
    if (sumRes.status === 'rejected') gagal.push('ringkasan');
    if (cRes.status === 'rejected') gagal.push('statistik cache');
    if (gagal.length === 4) {
      setGalatTotal(
        'Seluruh layanan observabilitas gagal merespons. Periksa koneksi jaringan.',
      );
      setGalatParsial(null);
    } else {
      setGalatTotal(null);
      setGalatParsial(gagal.length > 0 ? gagal.join(', ') : null);
    }

    try {
      const dRes = await api.system.diagnostics();
      if (muatReqRef.current !== reqId) return;
      setDiag(dRes);
      setGalatDiagnostik(null);
    } catch (err) {
      if (muatReqRef.current !== reqId) return;
      setDiag(null);
      setGalatDiagnostik(getErrorMessage(err, 'Diagnostik gagal dimuat.'));
    }
    if (muatReqRef.current === reqId) setMemuat(false);
  };

  useEffect(() => {
    void muatData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jendela, metrik, dimensi]);

  // Agregat cadangan dari deret waktu bila ringkasan absen
  // (pola klasik): strip KPI tidak mengarang angka dari
  // keduanya yang kosong.
  const totalPermintaanSeri = seri.reduce((acc, p) => acc + (p.requests || 0), 0);
  const totalTokenSeri = seri.reduce((acc, p) => acc + (p.tokens || 0), 0);
  const totalBiayaSeri = seri
    .reduce((acc, p) => acc + (Number(p.cost_usd) || 0), 0)
    .toFixed(4);

  const kpiTerukur = ringkasan !== null || seri.length > 0;
  const totalPermintaanTerukur = ringkasan?.total_requests ?? totalPermintaanSeri;
  const adaPermintaan = totalPermintaanTerukur > 0;
  const dataTampilAda = kpiTerukur || rincian.length > 0 || cache !== null;

  const kunciDataGrafik =
    metrik === 'latency'
      ? 'p95_latency_ms'
      : metrik === 'tokens'
        ? 'tokens'
        : 'requests';

  const formatSumbuX = (tickItem: string) => {
    if (!tickItem) return '';
    if (jendela === '1h' || jendela === '24h') return formatWaktuSingkat(tickItem);
    return formatTanggalSingkat(tickItem);
  };

  const formatSumbuY = (val: number) => {
    if (metrik === 'latency') return `${val}ms`;
    if (val >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
    if (val >= 1000) return `${(val / 1000).toFixed(0)}k`;
    return String(val);
  };

  const totalCacheReqs = (cache?.hits ?? 0) + (cache?.misses ?? 0);
  const rasioKenaCache =
    totalCacheReqs > 0 ? ((cache?.hits ?? 0) / totalCacheReqs) * 100 : null;

  return (
    <VStack gap={6}>
      <HStack gap={4}>
        <VStack gap={1}>
          <Heading level={1}>Observabilitas</Heading>
          <Text type="supporting">
            Pantau telemetri gateway: deret waktu latensi dan lalu lintas,
            komposisi trafik, serta kesehatan sistem.
          </Text>
        </VStack>
        <Selector
          label="Rentang Waktu"
          options={OPSI_JENDELA}
          value={jendela}
          onChange={(v) => setJendela(v)}
        />
        <Button
          label="Segarkan"
          variant="secondary"
          isLoading={memuat}
          onClick={() => void muatData()}
        />
      </HStack>

      {galatTotal && (
        <Banner
          status="error"
          title="Observabilitas gagal dimuat"
          description={galatTotal}
        />
      )}
      {galatParsial && (
        <Banner
          status="warning"
          title="Sebagian data gagal dimuat"
          description={`${galatParsial}. Angka yang tampil mungkin tidak lengkap.`}
        />
      )}
      {(galatTotal || galatParsial) &&
        dataTerakhirPada !== null &&
        dataTampilAda && (
          <Text type="supporting">
            Menampilkan data terakhir yang diterima{' '}
            {formatTanggalWaktu(new Date(dataTerakhirPada).toISOString())}.
            Angka di halaman ini adalah data terakhir, bukan pengukuran baru.
          </Text>
        )}

      <Grid gap={4} columns={{ minWidth: 220, repeat: 'fit' }}>
        <UbinKpi
          label="Total Permintaan"
          nilai={
            memuat && !kpiTerukur
              ? 'Memuat…'
              : kpiTerukur
                ? formatAngka(totalPermintaanTerukur)
                : '—'
          }
          sub={
            ringkasan
              ? `${formatAngka(ringkasan.success_requests)} ok · ${
                  adaPermintaan && ringkasan.error_rate !== null
                    ? `${formatPersen(ringkasan.error_rate)} err`
                    : 'err —'
                }`
              : kpiTerukur
                ? 'Dari deret waktu (ringkasan tidak tersedia)'
                : 'Belum terukur'
          }
        />
        <UbinKpi
          label="Total Token"
          nilai={
            memuat && !kpiTerukur
              ? 'Memuat…'
              : kpiTerukur
                ? formatToken(ringkasan?.total_tokens ?? totalTokenSeri)
                : '—'
          }
          sub={
            ringkasan
              ? `${formatToken(ringkasan.prompt_tokens)} masuk · ${formatToken(ringkasan.completion_tokens)} keluar`
              : '—'
          }
        />
        <UbinKpi
          label="Estimasi Biaya"
          nilai={
            memuat && !kpiTerukur
              ? 'Memuat…'
              : kpiTerukur
                ? formatUSD(ringkasan?.total_cost_usd || totalBiayaSeri)
                : '—'
          }
          sub={
            ringkasan
              ? ringkasan.unpriced_requests
                ? `${formatAngka(ringkasan.unpriced_requests)} permintaan belum berharga`
                : 'Semua permintaan berharga'
              : '—'
          }
        />
        <UbinKpi
          label="Latensi"
          nilai={
            memuat && !kpiTerukur
              ? 'Memuat…'
              : kpiTerukur && adaPermintaan
                ? formatDurasiMs(ringkasan?.p95_latency_ms ?? 0)
                : '—'
          }
          sub={
            kpiTerukur && adaPermintaan
              ? `Persentil 95 · jendela ${jendela}`
              : 'Belum terukur'
          }
        />
      </Grid>

      <Card padding={4}>
        <VStack gap={3}>
          <HStack gap={4}>
            <Heading level={2}>Deret Waktu Telemetri</Heading>
            <Selector
              label="Metrik"
              options={OPSI_METRIK}
              value={metrik}
              onChange={(v) => setMetrik(v)}
            />
          </HStack>
          {memuat && seri.length === 0 ? (
            <Text type="supporting">Memuat data telemetri…</Text>
          ) : seriGagal ? (
            <Text type="supporting">
              Data deret waktu belum dapat dimuat — seri kosong di sini bukan
              bukti tidak ada lalu lintas.
            </Text>
          ) : seri.length === 0 ? (
            <Text type="supporting">
              Tidak ada data deret waktu untuk rentang yang dipilih.
            </Text>
          ) : metrik === 'latency' && !adaPermintaan ? (
            <Text type="supporting">
              Latensi belum terukur — belum ada permintaan pada rentang ini.
            </Text>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart
                data={seri}
                margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient
                    id="gradienSeriObservabilitas"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="5%" stopColor="#0070E0" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#0070E0" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="#2A2A2A"
                  vertical={false}
                  opacity={0.6}
                />
                <XAxis
                  dataKey="timestamp"
                  stroke="#969696"
                  fontSize={11}
                  tickLine={false}
                  tickFormatter={formatSumbuX}
                />
                <YAxis
                  width={40}
                  stroke="#969696"
                  fontSize={11}
                  tickLine={false}
                  tickFormatter={formatSumbuY}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#1F1F1F',
                    border: '1px solid #2A2A2A',
                    borderRadius: 12,
                    color: '#ECECEC',
                  }}
                  labelFormatter={(t) => formatTanggalWaktu(String(t))}
                />
                <Area
                  type="monotone"
                  dataKey={kunciDataGrafik}
                  name={LABEL_METRIK[metrik] ?? metrik}
                  stroke="#5BACE6"
                  strokeWidth={2}
                  fill="url(#gradienSeriObservabilitas)"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </VStack>
      </Card>

      <Card padding={4}>
        <VStack gap={3}>
          <HStack gap={4}>
            <Heading level={2}>Komposisi Lalu Lintas</Heading>
            <Selector
              label="Rincian Menurut"
              options={OPSI_DIMENSI}
              value={dimensi}
              onChange={(v) => setDimensi(v as Dimensi)}
            />
          </HStack>
          {rincianGagal ? (
            <Text type="supporting">
              Data rincian belum dapat dimuat — daftar kosong di sini bukan
              bukti tidak ada komposisi lalu lintas.
            </Text>
          ) : (
            <TabelData
              data={rincian}
              idKey="id"
              columns={[
                {
                  key: 'name',
                  header: 'Nama',
                  renderCell: (item: BreakdownItem) =>
                    item.name || item.id || LABEL_IRISAN_KOSONG[dimensi],
                },
                {
                  key: 'requests',
                  header: 'Permintaan',
                  renderCell: (item: BreakdownItem) =>
                    formatAngka(item.requests ?? 0),
                },
                {
                  key: 'percentage',
                  header: 'Pangsa',
                  renderCell: (item: BreakdownItem) =>
                    formatPersen(item.percentage ?? 0),
                },
                {
                  key: 'tokens',
                  header: 'Token',
                  renderCell: (item: BreakdownItem) =>
                    formatToken(item.tokens ?? 0),
                },
                {
                  key: 'cost_usd',
                  header: 'Biaya',
                  renderCell: (item: BreakdownItem) => formatUSD(item.cost_usd),
                },
              ]}
              emptyState={
                <Text type="supporting">
                  {memuat
                    ? 'Memuat rincian…'
                    : 'Belum ada data rincian untuk kategori ini.'}
                </Text>
              }
            />
          )}
        </VStack>
      </Card>

      <Grid gap={4} columns={{ minWidth: 300, repeat: 'fit' }}>
        <Card padding={4}>
          <VStack gap={2}>
            <Heading level={2}>Statistik Cache Respons</Heading>
            {cache === null ? (
              <Text type="supporting">
                Statistik cache tidak tersedia — sumbernya gagal dimuat,
                bukan terbukti nol.
              </Text>
            ) : (
              <VStack gap={1}>
                <Text type="supporting">
                  Status: {cache.enabled ? 'Aktif' : 'Nonaktif'} · TTL:{' '}
                  {formatAngka(cache.ttl_seconds ?? 0)} detik
                </Text>
                <Text type="supporting">
                  Rasio kena:{' '}
                  {rasioKenaCache !== null
                    ? formatPersen(rasioKenaCache)
                    : '— (belum ada permintaan cache terukur)'}
                </Text>
                <Text type="supporting">
                  Kena: {formatAngka(cache.hits ?? 0)} · Luput:{' '}
                  {formatAngka(cache.misses ?? 0)} · Entri tersimpan:{' '}
                  {formatAngka(cache.total_entries ?? 0)}
                </Text>
              </VStack>
            )}
          </VStack>
        </Card>

        <Card padding={4}>
          <VStack gap={2}>
            <Heading level={2}>Diagnostik Gateway</Heading>
            {galatDiagnostik ? (
              <VStack gap={2}>
                <Text type="supporting">
                  Diagnostik gagal dimuat: {galatDiagnostik}
                </Text>
                <Button
                  label="Coba Lagi"
                  variant="secondary"
                  isLoading={memuat}
                  onClick={() => void muatData()}
                />
              </VStack>
            ) : diag ? (
              <VStack gap={1}>
                <Text type="supporting">
                  Versi Gateway: {diag.version || 'tidak tersedia'} · Go
                  Runtime: {diag.go_version || 'tidak tersedia'}
                </Text>
                <Text type="supporting">
                  Waktu aktif: {formatDurasi(diag.uptime_seconds)} ·
                  Goroutines: {formatAngka(diag.num_goroutine ?? 0)}
                </Text>
                <Text type="supporting">
                  Memori terpakai:{' '}
                  {diag.memory
                    ? `${formatAngka(Math.round(diag.memory.alloc_bytes / 1048576))} MB`
                    : 'tidak tersedia'}
                </Text>
                <Text type="supporting">
                  Pool PostgreSQL:{' '}
                  {diag.db_pool
                    ? `${diag.db_pool.total_conns ?? 0} / ${diag.db_pool.max_conns ?? 0} koneksi (idle ${diag.db_pool.idle_conns ?? 0} · terpakai ${diag.db_pool.acquired_conns ?? 0})`
                    : '— (blok db_pool tidak tersedia dari endpoint diagnostik)'}
                </Text>
              </VStack>
            ) : (
              <Text type="supporting">
                {memuat ? 'Memuat diagnostik…' : 'Diagnostik belum tersedia.'}
              </Text>
            )}
          </VStack>
        </Card>
      </Grid>
    </VStack>
  );
}
