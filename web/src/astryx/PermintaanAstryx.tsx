// Halaman Permintaan Astryx (Sprint 1): cermin halaman
// Permintaan klasik di atas API yang sama persis —
// api.requests.list dengan parameter filter kanonis klasik
// (status_class untuk tab kelas status, search, provider_id
// berisi ID provider operator nyata dari api.providers.list,
// status_code, time_range; "Semua Waktu" mengirim from epoch
// eksplisit agar backend tidak diam-diam memakai bawaan 24
// jamnya), paginasi kursor "Muat Lebih Banyak", dan polling
// langsung yang MENGGABUNG halaman segar ke daftar tampil
// (bukan mengganti). Detail satu permintaan dibuka lewat
// Dialog berisi peristiwa (api.requests.events) dan muatan
// (api.requests.payload) yang dimuat dengan Promise.allSettled:
// kegagalan satu bagian dilaporkan, bukan ditelan menjadi
// klaim kosong — dan payload 404 adalah keadaan sah (muatan
// tidak tersimpan), dibedakan dari galat muat.
import { useEffect, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Selector } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { api, ApiError } from '../api/client';
import { TabelData } from './bantuan';
import { formatToken } from '../lib/formatToken';
import { formatDurasiMs, formatTanggalWaktu } from '../lib/formatWaktu';
import { formatUSD } from '../utils/money';
import { getErrorMessage } from '../utils/error';
import type { RequestEvent, RequestLog, RequestPayload } from '../types';

// Awal rentang "Semua Waktu": from eksplisit, pola klasik
// (audit3 V-FJ-03).
const AWAL_SEMUA_WAKTU = '1970-01-01T00:00:00Z';

const OPSI_KELAS_STATUS = [
  { value: 'semua', label: 'Semua' },
  { value: 'berhasil', label: 'Berhasil (2xx)' },
  { value: 'galat', label: 'Galat (4xx/5xx)' },
];

// Opsi kode status persis RequestFilterBar klasik.
const OPSI_STATUS = [
  { value: '', label: 'Semua Status' },
  { value: '200', label: '200 OK' },
  { value: '400', label: '400 Permintaan Buruk' },
  { value: '401', label: '401 Tanpa Izin' },
  { value: '429', label: '429 Terlalu Banyak Permintaan' },
  { value: '500', label: '500 Galat Server' },
  { value: '502', label: '502 Gateway Buruk' },
  { value: '504', label: '504 Batas Waktu' },
];

// Rentang waktu persis RequestFilterBar klasik.
const OPSI_RENTANG = [
  { value: '', label: 'Semua Waktu' },
  { value: '15m', label: '15 Menit Terakhir' },
  { value: '1h', label: '1 Jam Terakhir' },
  { value: '24h', label: '24 Jam Terakhir' },
  { value: '7d', label: '7 Hari Terakhir' },
];

function varianStatus(kode: number): 'success' | 'warning' | 'error' {
  if (kode < 300) return 'success';
  if (kode < 500) return 'warning';
  return 'error';
}

function teksJson(nilai: unknown): string {
  if (nilai === undefined || nilai === null) return '—';
  if (typeof nilai === 'string') return nilai;
  try {
    return JSON.stringify(nilai, null, 2);
  } catch {
    return String(nilai);
  }
}

export function PermintaanAstryx() {
  const [daftar, setDaftar] = useState<RequestLog[]>([]);
  const [kursorBerikut, setKursorBerikut] = useState<string | undefined>();
  const [kelasStatus, setKelasStatus] = useState('semua');
  const [cari, setCari] = useState('');
  const [idPenyedia, setIdPenyedia] = useState('');
  const [kodeStatus, setKodeStatus] = useState('');
  const [rentang, setRentang] = useState('');
  const [penyedia, setPenyedia] = useState<Array<{ id: string; name: string }>>([]);
  const [galatPenyedia, setGalatPenyedia] = useState<string | null>(null);
  const [memuat, setMemuat] = useState(true);
  const [galatDaftar, setGalatDaftar] = useState<string | null>(null);
  const [polling, setPolling] = useState(false);

  // Keadaan Dialog detail.
  const [terpilih, setTerpilih] = useState<RequestLog | null>(null);
  const [peristiwa, setPeristiwa] = useState<RequestEvent[]>([]);
  const [muatan, setMuatan] = useState<RequestPayload | null>(null);
  const [muatanTidakTersimpan, setMuatanTidakTersimpan] = useState(false);
  const [peristiwaGagal, setPeristiwaGagal] = useState(false);
  const [galatDetail, setGalatDetail] = useState<string | null>(null);
  const [memuatDetail, setMemuatDetail] = useState(false);

  // Penjaga race daftar & detail: respons basi diabaikan.
  const daftarReqRef = useRef(0);
  const detailReqRef = useRef(0);

  const muatDaftar = async (kursor?: string, senyap = false) => {
    const reqId = ++daftarReqRef.current;
    if (!senyap) setMemuat(true);
    try {
      const params: Record<string, string | number> = { limit: 25 };
      if (kursor) params.cursor = kursor;
      if (kelasStatus === 'galat') params.status_class = 'error';
      if (kelasStatus === 'berhasil') params.status_class = '2xx';
      if (cari) params.search = cari;
      if (idPenyedia) params.provider_id = idPenyedia;
      if (kodeStatus) params.status_code = kodeStatus;
      if (rentang) {
        params.time_range = rentang;
      } else {
        params.from = AWAL_SEMUA_WAKTU;
      }

      const res = await api.requests.list(params);
      if (daftarReqRef.current !== reqId) return;
      if (senyap) {
        // Polling langsung: gabung halaman segar di depan, kursor
        // lama dipertahankan (pola klasik V-FJ-14).
        const segar = res.items || [];
        setDaftar((prev) => {
          const kunci = (x: RequestLog) => x.id || x.request_id;
          const kunciSegar = new Set(segar.map(kunci));
          return [...segar, ...prev.filter((x) => !kunciSegar.has(kunci(x)))];
        });
      } else if (kursor) {
        setDaftar((prev) => [...prev, ...(res.items || [])]);
        setKursorBerikut(res.next_cursor);
      } else {
        setDaftar(res.items || []);
        setKursorBerikut(res.next_cursor);
      }
      setGalatDaftar(null);
    } catch (err) {
      if (daftarReqRef.current !== reqId) return;
      setGalatDaftar(getErrorMessage(err, 'Gagal memuat daftar permintaan.'));
    } finally {
      if (daftarReqRef.current === reqId && !senyap) setMemuat(false);
    }
  };

  // Daftar provider operator untuk Selector filter (sekali).
  useEffect(() => {
    let aktif = true;
    api.providers
      .list({ limit: 100 })
      .then((res) => {
        if (!aktif) return;
        setPenyedia((res.items || []).map((p) => ({ id: p.id, name: p.name })));
        setGalatPenyedia(null);
      })
      .catch((err: unknown) => {
        // Kegagalan ditandai (B-454): Selector tinggal "Semua
        // Penyedia", bukan daftar karangan.
        if (aktif) setGalatPenyedia(getErrorMessage(err));
      });
    return () => {
      aktif = false;
    };
  }, []);

  // Muat ulang dari halaman pertama setiap kali filter berubah.
  useEffect(() => {
    void muatDaftar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kelasStatus, idPenyedia, kodeStatus, rentang]);

  // Debounce pencarian 400ms, pola klasik.
  const cariPertamaRef = useRef(true);
  useEffect(() => {
    if (cariPertamaRef.current) {
      cariPertamaRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void muatDaftar();
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cari]);

  // Polling langsung tiap 4 detik saat tab terlihat (pola klasik).
  useEffect(() => {
    if (!polling) return;
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') void muatDaftar(undefined, true);
    }, 4000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [polling, kelasStatus, cari, idPenyedia, kodeStatus, rentang]);

  const bukaDetail = async (req: RequestLog) => {
    const reqId = ++detailReqRef.current;
    setTerpilih(req);
    setPeristiwa([]);
    setMuatan(null);
    setMuatanTidakTersimpan(false);
    setPeristiwaGagal(false);
    setGalatDetail(null);
    setMemuatDetail(true);
    const targetId = req.id || req.request_id;
    const [evRes, muRes] = await Promise.allSettled([
      api.requests.events(targetId, req.created_at),
      api.requests.payload(targetId, req.created_at),
    ]);
    if (detailReqRef.current !== reqId) return;
    const gagal: string[] = [];
    if (evRes.status === 'fulfilled') {
      setPeristiwa(evRes.value.events || []);
      setPeristiwaGagal(false);
    } else {
      setPeristiwa([]);
      setPeristiwaGagal(true);
      gagal.push('peristiwa: ' + getErrorMessage(evRes.reason));
    }
    if (muRes.status === 'fulfilled') {
      setMuatan(muRes.value);
    } else if (muRes.reason instanceof ApiError && muRes.reason.status === 404) {
      // 404 payload = muatan memang tidak tersimpan (permintaan
      // ditolak sebelum badan dibaca, atau retensi lebih pendek)
      // — keadaan sah, bukan galat (B-078).
      setMuatan(null);
      setMuatanTidakTersimpan(true);
    } else {
      setMuatan(null);
      gagal.push('muatan: ' + getErrorMessage(muRes.reason));
    }
    if (gagal.length > 0) {
      setGalatDetail('Sebagian data detail gagal dimuat — ' + gagal.join('; '));
    }
    setMemuatDetail(false);
  };

  const resetFilter = () => {
    setKelasStatus('semua');
    setCari('');
    setIdPenyedia('');
    setKodeStatus('');
    setRentang('');
  };

  return (
    <VStack gap={6}>
      <HStack gap={4}>
        <VStack gap={1}>
          <Heading level={1}>Permintaan</Heading>
          <Text type="supporting">
            Telusuri riwayat permintaan yang melewati gateway beserta status,
            model, dan latensinya.
          </Text>
        </VStack>
        <Switch
          label="Polling Langsung"
          value={polling}
          onChange={(v) => setPolling(v)}
        />
        <Button
          label="Segarkan"
          variant="secondary"
          isLoading={memuat}
          onClick={() => void muatDaftar()}
        />
      </HStack>

      <Card padding={4}>
        <VStack gap={3}>
          <HStack gap={3}>
            <Selector
              label="Kelas Status"
              options={OPSI_KELAS_STATUS}
              value={kelasStatus}
              onChange={(v) => setKelasStatus(v)}
            />
            <Selector
              label="Penyedia"
              options={[
                { value: '', label: 'Semua Penyedia' },
                ...penyedia.map((p) => ({ value: p.id, label: p.name })),
              ]}
              value={idPenyedia}
              onChange={(v) => setIdPenyedia(v)}
              hasSearch
            />
            <Selector
              label="Kode Status"
              options={OPSI_STATUS}
              value={kodeStatus}
              onChange={(v) => setKodeStatus(v)}
            />
            <Selector
              label="Rentang Waktu"
              options={OPSI_RENTANG}
              value={rentang}
              onChange={(v) => setRentang(v)}
            />
          </HStack>
          <TextInput
            label="Cari Model"
            value={cari}
            onChange={(v) => setCari(v)}
            description="Kata kunci model atau ID permintaan; diterapkan sesudah 400 ms berhenti mengetik."
          />
          {galatPenyedia && (
            <Text type="supporting">
              Daftar penyedia untuk filter gagal dimuat: {galatPenyedia}. Filter
              penyedia tinggal pada Semua Penyedia.
            </Text>
          )}
          <HStack gap={3}>
            <Button label="Atur Ulang Filter" variant="ghost" onClick={resetFilter} />
            <Text type="supporting">
              {memuat
                ? 'Memuat hasil filter…'
                : `${daftar.length} permintaan ditampilkan.`}
            </Text>
          </HStack>
        </VStack>
      </Card>

      {galatDaftar && (
        <Banner
          status="error"
          title="Daftar permintaan gagal dimuat"
          description={galatDaftar}
        />
      )}
      {galatDaftar && daftar.length > 0 && (
        <Text type="supporting">
          Daftar di bawah adalah data terakhir yang berhasil diterima, bukan
          pengukuran baru.
        </Text>
      )}

      <Card padding={4}>
        <VStack gap={3}>
          {galatDaftar && daftar.length === 0 ? (
            <Text type="supporting">
              Catatan permintaan belum dapat dimuat karena muatan gagal.
              Periksa pesan galat di atas lalu coba segarkan.
            </Text>
          ) : (
            <TabelData
              data={daftar}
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
                  key: 'provider_name',
                  header: 'Penyedia',
                  renderCell: (r: RequestLog) => r.provider_name || '—',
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
                  renderCell: (r: RequestLog) => (
                    <VStack gap={0}>
                      <Text>{formatToken(r.total_tokens)}</Text>
                      {r.usage_source === 'lantai' && (
                        <Text type="supporting">sebagian taksiran</Text>
                      )}
                    </VStack>
                  ),
                },
                {
                  key: 'cost_usd',
                  header: 'Biaya',
                  renderCell: (r: RequestLog) =>
                    r.unpriced ? 'Belum Ada Harga' : formatUSD(r.cost_usd),
                },
                {
                  key: 'duration_ms',
                  header: 'Durasi',
                  renderCell: (r: RequestLog) => (
                    <VStack gap={0}>
                      <Text>{formatDurasiMs(r.duration_ms)}</Text>
                      {r.ttft_ms !== undefined && (
                        <Text type="supporting">
                          TTFT {formatDurasiMs(r.ttft_ms)}
                        </Text>
                      )}
                    </VStack>
                  ),
                },
                {
                  key: 'aksi',
                  header: 'Aksi',
                  renderCell: (r: RequestLog) => (
                    <Button
                      label="Detail"
                      variant="ghost"
                      onClick={() => void bukaDetail(r)}
                    />
                  ),
                },
              ]}
              emptyState={
                <Text type="supporting">
                  {memuat
                    ? 'Memuat permintaan…'
                    : 'Tidak ada catatan permintaan yang cocok dengan kriteria filter atau kata kunci pencarian.'}
                </Text>
              }
            />
          )}
          {kursorBerikut && (
            <Button
              label="Muat Lebih Banyak…"
              variant="secondary"
              isLoading={memuat}
              onClick={() => void muatDaftar(kursorBerikut)}
            />
          )}
        </VStack>
      </Card>

      <Dialog
        isOpen={terpilih !== null}
        onOpenChange={(o) => {
          if (!o) setTerpilih(null);
        }}
        purpose="form"
        padding={6}
      >
        {terpilih && (
          <VStack gap={4}>
            <Heading level={2}>Detail Permintaan</Heading>
            <VStack gap={1}>
              <Text type="supporting">
                ID: {terpilih.request_id} · {formatTanggalWaktu(terpilih.created_at)}
              </Text>
              <Text type="supporting">
                Model: {terpilih.requested_model || terpilih.model_id || '—'} ·
                Penyedia: {terpilih.provider_name || '—'} · Status:{' '}
                {terpilih.status_code} · Durasi:{' '}
                {formatDurasiMs(terpilih.duration_ms)} · Token:{' '}
                {formatToken(terpilih.total_tokens)} · Biaya:{' '}
                {terpilih.unpriced ? 'Belum Ada Harga' : formatUSD(terpilih.cost_usd)}
              </Text>
              {terpilih.error_message && (
                <Text type="supporting">Galat: {terpilih.error_message}</Text>
              )}
            </VStack>

            {galatDetail && (
              <Banner
                status="warning"
                title="Muatan detail tidak lengkap"
                description={galatDetail}
              />
            )}

            <Heading level={3}>Peristiwa</Heading>
            {peristiwaGagal ? (
              <Text type="supporting">
                Peristiwa permintaan ini gagal dimuat — daftar kosong di sini
                bukan bukti tidak ada peristiwa.
              </Text>
            ) : (
              <TabelData
                data={peristiwa}
                idKey="seq"
                columns={[
                  {
                    key: 'created_at',
                    header: 'Waktu',
                    renderCell: (e: RequestEvent) =>
                      formatTanggalWaktu(e.created_at),
                  },
                  { key: 'kind', header: 'Peristiwa' },
                  {
                    key: 'provider_name',
                    header: 'Penyedia',
                    renderCell: (e: RequestEvent) => e.provider_name || '—',
                  },
                  {
                    key: 'status_code',
                    header: 'Status',
                    renderCell: (e: RequestEvent) =>
                      e.status_code !== undefined ? String(e.status_code) : '—',
                  },
                  {
                    key: 'latency_ms',
                    header: 'Latensi',
                    renderCell: (e: RequestEvent) =>
                      e.latency_ms !== undefined
                        ? formatDurasiMs(e.latency_ms)
                        : '—',
                  },
                  {
                    key: 'error_message',
                    header: 'Keterangan',
                    renderCell: (e: RequestEvent) =>
                      e.error_message || e.error_kind || '—',
                  },
                ]}
                emptyState={
                  <Text type="supporting">
                    {memuatDetail
                      ? 'Memuat peristiwa…'
                      : 'Tidak ada peristiwa tercatat untuk permintaan ini.'}
                  </Text>
                }
              />
            )}

            <Heading level={3}>Muatan</Heading>
            {memuatDetail ? (
              <Text type="supporting">Memuat muatan…</Text>
            ) : muatanTidakTersimpan ? (
              <Text type="supporting">
                Muatan permintaan ini tidak tersimpan — permintaan ditolak
                sebelum badannya dibaca, atau muatannya sudah terhapus oleh
                retensi yang lebih pendek daripada retensi log.
              </Text>
            ) : muatan ? (
              <VStack gap={2}>
                {muatan.truncated && (
                  <Text type="supporting">
                    Muatan terpotong saat dicatat
                    {muatan.size_bytes !== undefined
                      ? ` (ukuran asli ${muatan.size_bytes} byte)`
                      : ''}
                    .
                  </Text>
                )}
                <Text type="label">Header Permintaan</Text>
                <Text type="supporting">{teksJson(muatan.request_headers)}</Text>
                <Text type="label">Badan Permintaan</Text>
                <Text type="supporting">{teksJson(muatan.request_body)}</Text>
                <Text type="label">Header Respons</Text>
                <Text type="supporting">{teksJson(muatan.response_headers)}</Text>
                <Text type="label">Badan Respons</Text>
                <Text type="supporting">{teksJson(muatan.response_body)}</Text>
              </VStack>
            ) : (
              <Text type="supporting">
                Muatan tidak tersedia untuk permintaan ini.
              </Text>
            )}

            <HStack gap={3}>
              <Button
                label="Muat Ulang Detail"
                variant="secondary"
                isLoading={memuatDetail}
                onClick={() => void bukaDetail(terpilih)}
              />
              <Button
                label="Tutup"
                variant="ghost"
                onClick={() => setTerpilih(null)}
              />
            </HStack>
          </VStack>
        )}
      </Dialog>
    </VStack>
  );
}
