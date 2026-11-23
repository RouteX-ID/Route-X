// Dasbor Astryx yang HIDUP (Sprint 1): data asli dari endpoint
// yang sama dengan Dasbor produksi — observability summary +
// series dan daftar permintaan terakhir — dengan penurunan
// angka yang sama dengan PerformanceMetricsRibbon produksi
// (format bersama, penjaga "belum terukur" untuk jendela
// kosong) dan grafik AreaChart recharts berwarna token aksen
// teks seperti TrafficChart produksi. Kegagalan per sumber
// dinyatakan per bagian, tidak ditutupi angka karangan.
import { useCallback, useEffect, useRef, useState } from 'react';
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
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { api } from '../api/client';
import { TabelData } from './bantuan';
import {
  formatAngka,
  formatByte,
  formatPersen,
  formatToken,
} from '../lib/formatToken';
import {
  formatDurasi,
  formatDurasiMs,
  formatTanggalWaktu,
  formatWaktu,
} from '../lib/formatWaktu';
import { formatUSD } from '../utils/money';
import type {
  ObservabilitySummary,
  Provider,
  RequestLog,
  SystemOverview,
  TimeSeriesPoint,
} from '../types';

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

function varianStatus(kode: number): 'success' | 'warning' | 'error' {
  if (kode < 300) return 'success';
  if (kode < 500) return 'warning';
  return 'error';
}

export function DasborAstryx() {
  const [ringkasan, setRingkasan] = useState<ObservabilitySummary | null>(null);
  const [seri, setSeri] = useState<TimeSeriesPoint[]>([]);
  const [permintaan, setPermintaan] = useState<RequestLog[]>([]);
  const [penyedia, setPenyedia] = useState<Provider[]>([]);
  const [sistem, setSistem] = useState<SystemOverview | null>(null);
  const [memuat, setMemuat] = useState(true);
  const [galatRingkasan, setGalatRingkasan] = useState<string | null>(null);
  const [grafikGagal, setGrafikGagal] = useState(false);
  const [logGagal, setLogGagal] = useState(false);
  const [dataTerakhir, setDataTerakhir] = useState<Date | null>(null);
  const seqRef = useRef(0);

  const muat = useCallback(async () => {
    const seq = ++seqRef.current;
    setMemuat(true);
    const [sumRes, serRes, reqRes, provRes, sisRes] = await Promise.allSettled([
      api.observability.summary('24h'),
      api.observability.series('requests', '24h'),
      api.requests.list({ limit: 6 }),
      api.providers.listAll(),
      api.system.overview(),
    ]);
    if (seq !== seqRef.current) return;
    if (
      sumRes.status === 'fulfilled' ||
      serRes.status === 'fulfilled' ||
      reqRes.status === 'fulfilled' ||
      provRes.status === 'fulfilled' ||
      sisRes.status === 'fulfilled'
    ) {
      setDataTerakhir(new Date());
    }
    if (provRes.status === 'fulfilled') {
      setPenyedia(provRes.value.items ?? provRes.value ?? []);
    }
    if (sisRes.status === 'fulfilled') {
      setSistem(sisRes.value);
    }
    if (sumRes.status === 'fulfilled') {
      setRingkasan(sumRes.value);
      setGalatRingkasan(null);
    } else {
      setGalatRingkasan(
        sumRes.reason instanceof Error
          ? sumRes.reason.message
          : String(sumRes.reason),
      );
    }
    if (serRes.status === 'fulfilled') {
      setSeri(serRes.value.points || []);
      setGrafikGagal(false);
    } else {
      setGrafikGagal(true);
    }
    if (reqRes.status === 'fulfilled') {
      setPermintaan(reqRes.value.items || []);
      setLogGagal(false);
    } else {
      setLogGagal(true);
    }
    setMemuat(false);
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  const adaPermintaan = (ringkasan?.total_requests ?? 0) > 0;

  return (
    <VStack gap={6}>
      <HStack gap={4}>
        <VStack gap={1}>
          <Heading level={1}>Dasbor</Heading>
          <Text type="supporting">
            {dataTerakhir
              ? `Data terakhir: ${formatTanggalWaktu(dataTerakhir.toISOString())} · Jendela 24 jam`
              : 'Jendela 24 jam'}
          </Text>
        </VStack>
        <Button
          label="Segarkan"
          variant="secondary"
          isLoading={memuat}
          onClick={() => void muat()}
        />
      </HStack>

      {galatRingkasan ? (
        <Banner
          status="error"
          title="Ringkasan telemetri gagal dimuat"
          description={galatRingkasan}
        />
      ) : (
        <Grid gap={4} columns={{ minWidth: 220, repeat: 'fit' }}>
          <UbinKpi
            label="Total Permintaan"
            nilai={
              memuat && !ringkasan
                ? 'Memuat…'
                : formatAngka(ringkasan?.total_requests ?? 0)
            }
            sub={
              ringkasan
                ? `${formatAngka(ringkasan.success_requests)} ok · ${
                    adaPermintaan && ringkasan.error_rate !== null
                      ? `${formatPersen(ringkasan.error_rate)} err`
                      : 'err —'
                  }`
                : '—'
            }
          />
          <UbinKpi
            label="Total Token"
            nilai={
              memuat && !ringkasan
                ? 'Memuat…'
                : formatToken(ringkasan?.total_tokens ?? 0)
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
              memuat && !ringkasan
                ? 'Memuat…'
                : formatUSD(ringkasan?.total_cost_usd ?? '0')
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
              memuat && !ringkasan
                ? 'Memuat…'
                : adaPermintaan
                  ? formatDurasiMs(ringkasan?.p95_latency_ms ?? 0)
                  : '—'
            }
            sub={adaPermintaan ? 'Persentil 95, 24 jam terakhir' : 'Belum terukur'}
          />
        </Grid>
      )}

      <Card padding={4}>
        <VStack gap={2}>
          <Heading level={2}>Lalu Lintas</Heading>
          {grafikGagal ? (
            <Text type="supporting">
              Grafik trafik gagal dimuat. Coba segarkan halaman.
            </Text>
          ) : seri.length === 0 ? (
            <Text type="supporting">
              {memuat
                ? 'Memuat grafik…'
                : 'Belum ada titik data pada jendela 24 jam ini.'}
            </Text>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={seri} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="gradienLaluLintasAstryx" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0070E0" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#0070E0" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#2A2A2A" vertical={false} opacity={0.6} />
                <XAxis
                  dataKey="timestamp"
                  stroke="#969696"
                  fontSize={11}
                  tickLine={false}
                  tickFormatter={(t: string) => formatWaktu(t)}
                />
                <YAxis stroke="#969696" fontSize={11} tickLine={false} />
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
                  dataKey="requests"
                  name="Permintaan"
                  stroke="#5BACE6"
                  strokeWidth={2}
                  fill="url(#gradienLaluLintasAstryx)"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </VStack>
      </Card>

      <Grid gap={4} columns={{ minWidth: 320, repeat: 'fit' }}>
        <Card padding={4}>
          <VStack gap={2}>
            <Heading level={2}>Penyedia</Heading>
            {penyedia.length === 0 ? (
              <Text type="supporting">
                {memuat ? 'Memuat penyedia…' : 'Belum ada penyedia terdaftar.'}
              </Text>
            ) : (
              penyedia.map((p) => (
                <HStack key={p.id} gap={2}>
                  <StatusDot
                    variant={p.enabled ? 'success' : 'neutral'}
                    label={p.enabled ? 'Aktif' : 'Nonaktif'}
                  />
                  <Text>{p.display_name || p.name}</Text>
                  <Text type="supporting">{p.kind}</Text>
                </HStack>
              ))
            )}
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={2}>
            <Heading level={2}>Sistem</Heading>
            {sistem ? (
              <VStack gap={1}>
                <Text type="supporting">
                  Uptime {formatDurasi(sistem.uptime_seconds)} · Permintaan berjalan{' '}
                  {formatAngka(sistem.in_flight_requests)}
                </Text>
                <Text type="supporting">
                  Memori proses {formatByte(sistem.process_rss_bytes)} · Go{' '}
                  {sistem.go_version} · {sistem.os_arch}
                </Text>
                <Text type="supporting">
                  Pemutus sirkuit terbuka: {formatAngka(ringkasan?.circuit_breakers_open ?? 0)}
                </Text>
              </VStack>
            ) : (
              <Text type="supporting">
                {memuat ? 'Memuat status sistem…' : 'Status sistem tidak tersedia.'}
              </Text>
            )}
          </VStack>
        </Card>
      </Grid>

      <Card padding={4}>
        <VStack gap={2}>
          <Heading level={2}>Permintaan Terakhir</Heading>
          {logGagal ? (
            <Text type="supporting">
              Log permintaan gagal dimuat. Coba segarkan halaman.
            </Text>
          ) : (
            <TabelData
              data={permintaan}
              idKey="id"
              columns={[
                {
                  key: 'created_at',
                  header: 'Waktu',
                  renderCell: (r: RequestLog) => formatTanggalWaktu(r.created_at),
                },
                {
                  key: 'requested_model',
                  header: 'Model',
                  renderCell: (r: RequestLog) =>
                    r.requested_model || r.model_id || '—',
                },
                {
                  key: 'status_code',
                  header: 'Status',
                  renderCell: (r: RequestLog) => (
                    <HStack gap={2}>
                      <StatusDot
                        variant={varianStatus(r.status_code)}
                        label={`Status ${r.status_code}`}
                      />
                      <Text>{String(r.status_code)}</Text>
                    </HStack>
                  ),
                },
                {
                  key: 'total_tokens',
                  header: 'Token',
                  renderCell: (r: RequestLog) => formatToken(r.total_tokens),
                },
                {
                  key: 'cost_usd',
                  header: 'Biaya',
                  renderCell: (r: RequestLog) =>
                    r.unpriced ? 'Belum Ada Harga' : formatUSD(r.cost_usd),
                },
              ]}
              emptyState={
                <Text type="supporting">
                  {memuat
                    ? 'Memuat permintaan…'
                    : 'Belum ada permintaan pada jendela ini.'}
                </Text>
              }
            />
          )}
        </VStack>
      </Card>
    </VStack>
  );
}
