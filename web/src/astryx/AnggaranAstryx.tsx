// Halaman Anggaran & Batas Laju Astryx (Sprint 1 penuh):
// cermin Budgets klasik di atas API yang sama — daftar
// anggaran (budgets.list) dengan buat/toggle/reset/hapus,
// daftar batas laju (rateLimits.list) dengan buat/hapus,
// dan label cakupan yang diturunkan dengan fungsi yang sama
// dengan klasik (getScopeDisplay). Keadaan basi/gagal dicatat
// PER SUMBER seperti klasik: kegagalan daftar anggaran tidak
// membekukan daftar batas laju dan sebaliknya; kegagalan
// sumber referensi (kunci API/model) berpenanda tersendiri.
//
// Seksi pemutus sirkuit di bawah adalah BACA-SAJA dari
// api.breakers.list — endpoint yang sama yang dipakai panel
// CircuitBreakersPanel klasik (di halaman Perutean klasik);
// halaman Budgets klasik sendiri tidak memuat panel ini.
import { useCallback, useEffect, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { api, ApiError } from '../api/client';
import { getScopeDisplay } from '../components/budgets/utils';
import { formatAngka, formatPersen } from '../lib/formatToken';
import { formatTanggal, formatTanggalWaktu } from '../lib/formatWaktu';
import { labelAksiAnggaran } from '../lib/labelStatus';
import { formatUSD, parseJumlahUsd, percentageOfDecimal } from '../utils/money';
import type {
  APIKey,
  Budget,
  CircuitBreakerStatus,
  Model,
  RateLimit,
} from '../types';
import { KonfirmasiHapus, useBeritahu, TabelData } from './bantuan';

const pesanDari = (err: unknown): string =>
  err instanceof ApiError || err instanceof Error ? err.message : String(err);

const labelPeriode = (period: string): string =>
  period === 'daily' ? 'Harian' : period === 'weekly' ? 'Mingguan' : 'Bulanan';

interface RencanaKonfirmasi {
  judul: string;
  isi: string;
  label: string;
  aksi: () => Promise<void>;
}

export function AnggaranAstryx() {
  const beritahu = useBeritahu();
  const [seksi, setSeksi] = useState<'anggaran' | 'batas'>('anggaran');
  const [anggaran, setAnggaran] = useState<Budget[]>([]);
  const [batas, setBatas] = useState<RateLimit[]>([]);
  const [kunciApi, setKunciApi] = useState<APIKey[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [pemutus, setPemutus] = useState<CircuitBreakerStatus[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [galatAnggaran, setGalatAnggaran] = useState<string | null>(null);
  const [galatBatas, setGalatBatas] = useState<string | null>(null);
  const [galatPemutus, setGalatPemutus] = useState<string | null>(null);
  const [sumberGagal, setSumberGagal] = useState<string[]>([]);
  const [sumberTerpotong, setSumberTerpotong] = useState<string[]>([]);
  const [toggleSibukId, setToggleSibukId] = useState<string | null>(null);

  // Dialog buat anggaran.
  const [buatAnggaranTerbuka, setBuatAnggaranTerbuka] = useState(false);
  const [baNama, setBaNama] = useState('');
  const [baCakupan, setBaCakupan] = useState('global');
  const [baTarget, setBaTarget] = useState('');
  const [baPeriode, setBaPeriode] = useState('monthly');
  const [baBatas, setBaBatas] = useState('');
  const [baAmbang, setBaAmbang] = useState<number | null>(80);
  const [baAksi, setBaAksi] = useState('block');
  const [membuatAnggaran, setMembuatAnggaran] = useState(false);

  // Dialog buat batas laju.
  const [buatBatasTerbuka, setBuatBatasTerbuka] = useState(false);
  const [blCakupan, setBlCakupan] = useState('api_key');
  const [blTargetKunci, setBlTargetKunci] = useState('');
  const [blTargetIp, setBlTargetIp] = useState('');
  const [blRpm, setBlRpm] = useState<number | null>(null);
  const [blTpm, setBlTpm] = useState<number | null>(null);
  const [blRps, setBlRps] = useState<number | null>(null);
  const [membuatBatas, setMembuatBatas] = useState(false);

  // Konfirmasi bersama (reset/hapus anggaran, hapus batas).
  const [konfirmasi, setKonfirmasi] = useState<RencanaKonfirmasi | null>(null);
  const [konfirmasiSibuk, setKonfirmasiSibuk] = useState(false);

  const muat = useCallback(async () => {
    setMemuat(true);
    const [bRes, lRes, kRes, mRes, cbRes] = await Promise.allSettled([
      api.budgets.list(),
      api.rateLimits.list(),
      api.apiKeys.listAll(),
      api.models.listAll(),
      api.breakers.list(),
    ]);
    if (bRes.status === 'fulfilled') {
      setAnggaran(bRes.value.items || []);
      setGalatAnggaran(null);
    } else {
      setGalatAnggaran(pesanDari(bRes.reason));
    }
    if (lRes.status === 'fulfilled') {
      setBatas(lRes.value.items || []);
      setGalatBatas(null);
    } else {
      setGalatBatas(pesanDari(lRes.reason));
    }
    if (cbRes.status === 'fulfilled') {
      setPemutus(cbRes.value.items || []);
      setGalatPemutus(null);
    } else {
      setGalatPemutus(pesanDari(cbRes.reason));
    }
    const gagal: string[] = [];
    if (kRes.status === 'fulfilled') setKunciApi(kRes.value.items || []);
    else gagal.push('kunci API');
    if (mRes.status === 'fulfilled') setModels(mRes.value.items || []);
    else gagal.push('model');
    setSumberGagal(gagal);
    // Penanda daftar tidak lengkap per sumber (pola B-1441
    // klasik): next_cursor pada daftar anggaran/batas, dan
    // penanda terpotong fetchAllPages pada referensi.
    const terpotong: string[] = [];
    if (bRes.status === 'fulfilled' && bRes.value?.next_cursor) terpotong.push('anggaran');
    if (lRes.status === 'fulfilled' && lRes.value?.next_cursor) terpotong.push('batas laju');
    if (kRes.status === 'fulfilled' && kRes.value?.terpotong) terpotong.push('kunci API');
    if (mRes.status === 'fulfilled' && mRes.value?.terpotong) terpotong.push('model');
    setSumberTerpotong(terpotong);
    setMemuat(false);
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  const jalankanKonfirmasi = async () => {
    if (!konfirmasi || konfirmasiSibuk) return;
    setKonfirmasiSibuk(true);
    try {
      await konfirmasi.aksi();
      setKonfirmasi(null);
    } finally {
      setKonfirmasiSibuk(false);
    }
  };

  // ---------- Anggaran ----------
  const bukaBuatAnggaran = () => {
    setBaNama('');
    setBaCakupan('global');
    setBaTarget('');
    setBaPeriode('monthly');
    setBaBatas('');
    setBaAmbang(80);
    setBaAksi('block');
    setBuatAnggaranTerbuka(true);
  };

  const simpanBuatAnggaran = async () => {
    if (membuatAnggaran) return;
    const nama = baNama.trim();
    if (!nama) {
      beritahu('Nama anggaran wajib diisi.', 'error');
      return;
    }
    const hasil = parseJumlahUsd(baBatas.trim());
    if (!hasil.ok) {
      beritahu(hasil.pesan, 'error');
      return;
    }
    const ambang = baAmbang ?? 0;
    if (!Number.isInteger(ambang) || ambang < 1 || ambang > 100) {
      beritahu('Ambang peringatan wajib 1-100 persen.', 'error');
      return;
    }
    if (baCakupan !== 'global' && !baTarget) {
      beritahu(
        `Pilih target ${baCakupan === 'api_key' ? 'Kunci API' : 'Model'}.`,
        'error',
      );
      return;
    }
    setMembuatAnggaran(true);
    try {
      await api.budgets.create({
        name: nama,
        scope: baCakupan,
        scope_id: baCakupan === 'global' ? undefined : baTarget,
        period: baPeriode,
        limit_usd: hasil.nilai.toFixed(2),
        alert_threshold_pct: ambang,
        action_on_exceed: baAksi,
      });
      setBuatAnggaranTerbuka(false);
      beritahu('Alokasi anggaran baru berhasil disimpan.');
      void muat();
    } catch (err) {
      beritahu('Gagal membuat anggaran: ' + pesanDari(err), 'error');
    } finally {
      setMembuatAnggaran(false);
    }
  };

  const alihkanAnggaran = async (b: Budget) => {
    if (toggleSibukId === b.id) return;
    setToggleSibukId(b.id);
    try {
      await api.budgets.toggle(b.id, !b.enabled);
      beritahu(`Anggaran "${b.name}" ${!b.enabled ? 'diaktifkan' : 'dinonaktifkan'}.`);
      void muat();
    } catch (err) {
      beritahu('Gagal mengubah status anggaran: ' + pesanDari(err), 'error');
    } finally {
      setToggleSibukId(null);
    }
  };

  const mintaResetAnggaran = (b: Budget) => {
    setKonfirmasi({
      judul: 'Setel Ulang Pemakaian Anggaran?',
      isi: `Setel ulang pemakaian anggaran "${b.name}" periode ini kembali ke nol? Tindakan ini akan membuka kembali akses jika sebelumnya terblokir.`,
      label: 'Ya, Setel Ulang',
      aksi: async () => {
        try {
          await api.budgets.reset(b.id);
          beritahu('Pemakaian anggaran periode ini berhasil disetel ulang ke nol.');
          void muat();
        } catch (err) {
          beritahu('Gagal menyetel ulang anggaran: ' + pesanDari(err), 'error');
        }
      },
    });
  };

  const mintaHapusAnggaran = (b: Budget) => {
    setKonfirmasi({
      judul: 'Hapus Alokasi Anggaran?',
      isi: `Apakah Anda yakin ingin menghapus alokasi anggaran "${b.name}"? Batas pengeluaran untuk target ini tidak akan berlaku lagi.`,
      label: 'Ya, Hapus Anggaran',
      aksi: async () => {
        try {
          await api.budgets.delete(b.id);
          beritahu('Alokasi anggaran berhasil dihapus.');
          void muat();
        } catch (err) {
          beritahu('Gagal menghapus anggaran: ' + pesanDari(err), 'error');
        }
      },
    });
  };

  // ---------- Batas laju ----------
  const bukaBuatBatas = () => {
    setBlCakupan('api_key');
    setBlTargetKunci('');
    setBlTargetIp('');
    setBlRpm(null);
    setBlTpm(null);
    setBlRps(null);
    setBuatBatasTerbuka(true);
  };

  const simpanBuatBatas = async () => {
    if (membuatBatas) return;
    const rpm = blRpm !== null && Number.isFinite(blRpm) ? blRpm : 0;
    const tpm = blTpm !== null && Number.isFinite(blTpm) ? blTpm : 0;
    const rps = blRps !== null && Number.isFinite(blRps) ? blRps : 0;
    if (rpm < 0 || tpm < 0 || rps < 0) {
      beritahu('RPM/TPM/RPS tidak boleh negatif.', 'error');
      return;
    }
    if (rpm === 0 && tpm === 0 && rps === 0) {
      beritahu('Isi minimal satu batas (RPM/TPM/RPS) lebih dari 0.', 'error');
      return;
    }
    const target =
      blCakupan === 'global'
        ? 'global'
        : blCakupan === 'ip'
          ? blTargetIp.trim()
          : blTargetKunci;
    if (!target) {
      beritahu('Pilih atau masukkan target cakupan.', 'error');
      return;
    }
    setMembuatBatas(true);
    try {
      await api.rateLimits.create({
        scope: blCakupan,
        scope_id: target,
        requests_per_minute: rpm,
        tokens_per_minute: tpm,
        requests_per_second: rps,
      });
      setBuatBatasTerbuka(false);
      beritahu('Aturan batas laju berhasil dibuat.');
      void muat();
    } catch (err) {
      beritahu('Gagal membuat batas laju: ' + pesanDari(err), 'error');
    } finally {
      setMembuatBatas(false);
    }
  };

  const mintaHapusBatas = (l: RateLimit) => {
    const labelTarget = getScopeDisplay(l.scope, l.scope_id, kunciApi, models).label;
    setKonfirmasi({
      judul: 'Hapus Aturan Batas Laju?',
      isi: `Apakah Anda yakin ingin menghapus aturan batas laju untuk ${labelTarget}? Kebijakan cadangan bawaan akan berlaku.`,
      label: 'Ya, Hapus Aturan',
      aksi: async () => {
        try {
          await api.rateLimits.delete(l.id);
          beritahu('Aturan batas laju berhasil dihapus.');
          void muat();
        } catch (err) {
          beritahu('Gagal menghapus: ' + pesanDari(err), 'error');
        }
      },
    });
  };

  const ringkasanBatasLaju = (l: RateLimit): string => {
    const bagian: string[] = [];
    if (l.requests_per_minute) bagian.push(`RPM ${formatAngka(l.requests_per_minute)}`);
    if (l.tokens_per_minute) bagian.push(`TPM ${formatAngka(l.tokens_per_minute)}`);
    if (l.requests_per_second) bagian.push(`RPS ${formatAngka(l.requests_per_second)}`);
    if (l.daily_request_limit) bagian.push(`${formatAngka(l.daily_request_limit)} req/hari`);
    if (l.monthly_request_limit) bagian.push(`${formatAngka(l.monthly_request_limit)} req/bulan`);
    if (l.daily_token_limit) bagian.push(`${formatAngka(l.daily_token_limit)} token/hari`);
    if (l.monthly_token_limit) bagian.push(`${formatAngka(l.monthly_token_limit)} token/bulan`);
    return bagian.length > 0 ? bagian.join(' · ') : 'Tanpa batas eksplisit';
  };

  const varianPemutus = (
    state: string,
  ): 'success' | 'warning' | 'error' =>
    state === 'open' ? 'error' : state === 'half_open' ? 'warning' : 'success';

  const labelPemutus = (state: string): string =>
    state === 'open'
      ? 'Terbuka (memblokir)'
      : state === 'half_open'
        ? 'Setengah Terbuka (uji coba)'
        : 'Tertutup (normal)';

  return (
    <VStack gap={6}>
      <VStack gap={1}>
        <Heading level={1}>Anggaran & Batas Laju</Heading>
        <Text type="supporting">
          {seksi === 'anggaran'
            ? 'Batas Anggaran & Kendali Biaya — plafon pengeluaran per periode untuk seluruh gateway, per kunci API, atau per model.'
            : 'Batas Laju Trafik — batas permintaan dan token per menit (RPM/TPM) untuk seluruh gateway atau per kunci API.'}
        </Text>
      </VStack>
      <HStack gap={3}>
        <Button
          label="Segarkan"
          variant="secondary"
          isLoading={memuat}
          onClick={() => void muat()}
        />
        <Button
          label="Batas Anggaran (USD)"
          variant={seksi === 'anggaran' ? 'primary' : 'secondary'}
          onClick={() => setSeksi('anggaran')}
        />
        <Button
          label="Batas Laju Trafik (RPM / TPM)"
          variant={seksi === 'batas' ? 'primary' : 'secondary'}
          onClick={() => setSeksi('batas')}
        />
        {seksi === 'anggaran' ? (
          <Button label="Alokasikan Anggaran" variant="primary" onClick={bukaBuatAnggaran} />
        ) : (
          <Button label="Tambah Batas Laju" variant="primary" onClick={bukaBuatBatas} />
        )}
      </HStack>

      {sumberGagal.length > 0 && (
        <Banner
          status="warning"
          title="Daftar referensi gagal dimuat"
          description={`Daftar referensi gagal dimuat: ${sumberGagal.join(', ')}. Label cakupan dan pilihan target pada formulir memakai data terakhir yang berhasil dimuat (atau kosong bila belum pernah termuat), bukan keadaan terukur saat ini.`}
        />
      )}
      {sumberTerpotong.length > 0 && (
        <Banner
          status="warning"
          title="Sebagian daftar tidak lengkap"
          description={`Daftar ${sumberTerpotong.join(', ')} berhenti dibaca sebelum seluruh data terbaca — jumlah yang tampil mungkin tidak lengkap.`}
        />
      )}

      {seksi === 'anggaran' && (
        <VStack gap={4}>
          {galatAnggaran && (
            <Banner
              status="error"
              title="Daftar anggaran gagal dimuat"
              description={galatAnggaran}
            />
          )}
          {memuat ? (
            <Text type="supporting">Memuat daftar anggaran…</Text>
          ) : galatAnggaran && anggaran.length === 0 ? (
            <Text type="supporting">
              Daftar anggaran belum terukur karena muatan gagal. Gunakan
              tombol Segarkan untuk mencoba lagi.
            </Text>
          ) : anggaran.length === 0 ? (
            <VStack gap={3}>
              <Text type="supporting">
                Belum ada anggaran yang dialokasikan. Tetapkan pagu
                pengeluaran inferensi USD (harian, mingguan, atau bulanan)
                untuk mencegah lonjakan biaya upstream tanpa terduga.
              </Text>
              <Button
                label="Alokasikan Anggaran"
                variant="primary"
                onClick={bukaBuatAnggaran}
              />
            </VStack>
          ) : (
            <Grid gap={4} columns={{ minWidth: 300, repeat: 'fit' }}>
              {anggaran.map((b) => {
                const batasStr = b.limit_usd || b.max_spend_usd;
                const persen = percentageOfDecimal(b.spent_usd || '0', batasStr || '0');
                return (
                  <Card key={b.id} padding={5}>
                    <VStack gap={3}>
                      <HStack gap={3}>
                        <Heading level={3}>{b.name}</Heading>
                        <Switch
                          label="Aktif"
                          value={b.enabled}
                          onChange={() => void alihkanAnggaran(b)}
                        />
                      </HStack>
                      <Text type="supporting">
                        {getScopeDisplay(b.scope, b.scope_id, kunciApi, models).label} ·{' '}
                        {labelPeriode(b.period)}
                      </Text>
                      <Text>
                        {formatUSD(b.spent_usd)} dari {formatUSD(batasStr)} terpakai (
                        {formatPersen(persen)})
                      </Text>
                      <Text type="supporting">
                        Ambang peringatan {b.alert_threshold ?? b.alert_threshold_pct ?? 80}%
                        {' · '}Saat terlampaui: {labelAksiAnggaran(b.action_on_exceed || b.action)}
                      </Text>
                      <Text type="supporting">
                        Periode berjalan: {formatTanggal(b.period_start)} –{' '}
                        {formatTanggal(b.period_end)}
                      </Text>
                      <HStack gap={2}>
                        <Button
                          label="Setel Ulang"
                          variant="secondary"
                          onClick={() => mintaResetAnggaran(b)}
                        />
                        <Button
                          label="Hapus"
                          variant="ghost"
                          onClick={() => mintaHapusAnggaran(b)}
                        />
                      </HStack>
                    </VStack>
                  </Card>
                );
              })}
            </Grid>
          )}
        </VStack>
      )}

      {seksi === 'batas' && (
        <VStack gap={4}>
          {galatBatas && (
            <Banner
              status="error"
              title="Daftar batas laju gagal dimuat"
              description={galatBatas}
            />
          )}
          {memuat ? (
            <Text type="supporting">Memuat daftar batas laju…</Text>
          ) : galatBatas && batas.length === 0 ? (
            <Text type="supporting">
              Daftar batas laju belum terukur karena muatan gagal. Gunakan
              tombol Segarkan untuk mencoba lagi.
            </Text>
          ) : batas.length === 0 ? (
            <VStack gap={3}>
              <Text type="supporting">
                Belum ada aturan batas laju. Atur batas laju permintaan per
                menit (RPM) atau token per menit (TPM) untuk melindungi
                stabilitas gateway.
              </Text>
              <Button
                label="Tambah Batas Laju"
                variant="primary"
                onClick={bukaBuatBatas}
              />
            </VStack>
          ) : (
            <Grid gap={4} columns={{ minWidth: 300, repeat: 'fit' }}>
              {batas.map((l) => (
                <Card key={l.id} padding={5}>
                  <VStack gap={3}>
                    <Heading level={3}>
                      {getScopeDisplay(l.scope, l.scope_id, kunciApi, models).label}
                    </Heading>
                    <Text>{ringkasanBatasLaju(l)}</Text>
                    <Text type="supporting">
                      {l.enabled ? 'Aturan aktif' : 'Aturan nonaktif'}
                    </Text>
                    <HStack gap={2}>
                      <Button
                        label="Hapus"
                        variant="ghost"
                        onClick={() => mintaHapusBatas(l)}
                      />
                    </HStack>
                  </VStack>
                </Card>
              ))}
            </Grid>
          )}
        </VStack>
      )}

      {/* Seksi pemutus sirkuit — baca-saja */}
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={2}>Pemutus Sirkuit</Heading>
          <Text type="supporting">
            Keadaan pemutus sirkuit per penyedia/model dari gateway
            (baca-saja). Pemutus terbuka berarti gateway sedang memblokir
            pasangan itu sesudah kegagalan beruntun.
          </Text>
        </VStack>
        {galatPemutus ? (
          <Banner
            status="error"
            title="Keadaan pemutus sirkuit gagal dimuat"
            description={galatPemutus}
          />
        ) : memuat ? (
          <Text type="supporting">Memuat keadaan pemutus sirkuit…</Text>
        ) : pemutus.length === 0 ? (
          <Text type="supporting">
            Tidak ada pemutus sirkuit yang tercatat — seluruh pasangan
            penyedia/model berkeadaan normal atau belum pernah gagal.
          </Text>
        ) : (
          <TabelData
            data={pemutus}
            idKey="provider_id"
            columns={[
              {
                key: 'provider_id',
                header: 'Penyedia',
                renderCell: (cb: CircuitBreakerStatus) => cb.provider_id,
              },
              {
                key: 'model',
                header: 'Model',
                renderCell: (cb: CircuitBreakerStatus) => cb.model || '—',
              },
              {
                key: 'state',
                header: 'Keadaan',
                renderCell: (cb: CircuitBreakerStatus) => (
                  <HStack gap={2}>
                    <StatusDot
                      variant={varianPemutus(cb.state)}
                      label={labelPemutus(cb.state)}
                    />
                    <Text>{labelPemutus(cb.state)}</Text>
                  </HStack>
                ),
              },
              {
                key: 'failure_count',
                header: 'Kegagalan Beruntun',
                renderCell: (cb: CircuitBreakerStatus) =>
                  formatAngka(cb.failure_count),
              },
              {
                key: 'next_probe_at',
                header: 'Probe Berikutnya',
                renderCell: (cb: CircuitBreakerStatus) =>
                  cb.next_probe_at ? formatTanggalWaktu(cb.next_probe_at) : '—',
              },
            ]}
            emptyState={
              <Text type="supporting">Tidak ada pemutus sirkuit tercatat.</Text>
            }
          />
        )}
      </VStack>

      {/* Dialog buat anggaran */}
      <Dialog
        isOpen={buatAnggaranTerbuka}
        onOpenChange={(o) => {
          if (!o) setBuatAnggaranTerbuka(false);
        }}
        purpose="form"
        padding={6}
      >
        <VStack gap={4}>
          <Text type="large">Alokasikan Anggaran</Text>
          <TextInput label="Nama Anggaran" value={baNama} onChange={setBaNama} />
          <Selector
            label="Cakupan"
            value={baCakupan}
            onChange={(v) => {
              setBaCakupan(v);
              setBaTarget('');
            }}
            options={[
              { value: 'global', label: 'Global Gateway' },
              { value: 'api_key', label: 'Per Kunci API' },
              { value: 'model', label: 'Per Model' },
            ]}
          />
          {baCakupan === 'api_key' && (
            <Selector
              label="Target Kunci API"
              value={baTarget}
              onChange={setBaTarget}
              hasSearch
              options={[
                { value: '', label: '-- Pilih Kunci API --' },
                ...kunciApi.map((k) => ({ value: k.id, label: k.name })),
              ]}
            />
          )}
          {baCakupan === 'model' && (
            <Selector
              label="Target Model"
              value={baTarget}
              onChange={setBaTarget}
              hasSearch
              options={[
                { value: '', label: '-- Pilih Model --' },
                ...models.map((m) => ({
                  value: m.id,
                  label: m.display_name || m.model_id,
                })),
              ]}
            />
          )}
          <Selector
            label="Periode"
            value={baPeriode}
            onChange={setBaPeriode}
            options={[
              { value: 'daily', label: 'Harian' },
              { value: 'weekly', label: 'Mingguan' },
              { value: 'monthly', label: 'Bulanan' },
            ]}
          />
          <TextInput
            label="Batas Maksimal (USD)"
            value={baBatas}
            onChange={setBaBatas}
            description="Contoh: 25.00 — wajib angka lebih dari 0."
          />
          <NumberInput
            label="Ambang peringatan (persen, 1-100)"
            value={baAmbang}
            onChange={(v) => setBaAmbang(Number.isFinite(v) ? v : null)}
          />
          <Selector
            label="Saat Batas Terlampaui"
            value={baAksi}
            onChange={setBaAksi}
            options={[
              { value: 'block', label: 'Blokir Permintaan (429)' },
              { value: 'warn', label: 'Peringatan Saja (Catat Log)' },
            ]}
          />
          <HStack gap={3}>
            <Button
              label="Batal"
              variant="secondary"
              onClick={() => setBuatAnggaranTerbuka(false)}
            />
            <Button
              label="Simpan Anggaran"
              variant="primary"
              isLoading={membuatAnggaran}
              onClick={() => void simpanBuatAnggaran()}
            />
          </HStack>
        </VStack>
      </Dialog>

      {/* Dialog buat batas laju */}
      <Dialog
        isOpen={buatBatasTerbuka}
        onOpenChange={(o) => {
          if (!o) setBuatBatasTerbuka(false);
        }}
        purpose="form"
        padding={6}
      >
        <VStack gap={4}>
          <Text type="large">Tambah Batas Laju</Text>
          <Selector
            label="Cakupan"
            value={blCakupan}
            onChange={setBlCakupan}
            options={[
              { value: 'api_key', label: 'Per Kunci API (Disarankan)' },
              { value: 'ip', label: 'Per Alamat IP Klien' },
              { value: 'global', label: 'Global Gateway' },
            ]}
          />
          {blCakupan === 'api_key' && (
            <Selector
              label="Target Kunci API"
              value={blTargetKunci}
              onChange={setBlTargetKunci}
              hasSearch
              options={[
                { value: '', label: '-- Pilih Kunci API --' },
                ...kunciApi.map((k) => ({ value: k.id, label: k.name })),
              ]}
            />
          )}
          {blCakupan === 'ip' && (
            <TextInput
              label="Alamat IP Klien"
              value={blTargetIp}
              onChange={setBlTargetIp}
              description="Alamat IPv4/IPv6 asal yang dibatasi."
            />
          )}
          <NumberInput
            label="Permintaan per menit (RPM, 0 = abaikan)"
            value={blRpm}
            onChange={(v) => setBlRpm(Number.isFinite(v) ? v : null)}
          />
          <NumberInput
            label="Token per menit (TPM, 0 = abaikan)"
            value={blTpm}
            onChange={(v) => setBlTpm(Number.isFinite(v) ? v : null)}
          />
          <NumberInput
            label="Permintaan per detik (RPS, 0 = abaikan)"
            value={blRps}
            onChange={(v) => setBlRps(Number.isFinite(v) ? v : null)}
          />
          <Text type="supporting">
            Isi minimal satu batas (RPM/TPM/RPS) lebih dari 0.
          </Text>
          <HStack gap={3}>
            <Button
              label="Batal"
              variant="secondary"
              onClick={() => setBuatBatasTerbuka(false)}
            />
            <Button
              label="Simpan Batas Laju"
              variant="primary"
              isLoading={membuatBatas}
              onClick={() => void simpanBuatBatas()}
            />
          </HStack>
        </VStack>
      </Dialog>

      {/* Konfirmasi bersama */}
      <KonfirmasiHapus
        terbuka={konfirmasi !== null}
        judul={konfirmasi?.judul ?? ''}
        isi={konfirmasi?.isi ?? ''}
        labelHapus={konfirmasi?.label ?? 'Hapus Permanen'}
        sibuk={konfirmasiSibuk}
        onBatal={() => setKonfirmasi(null)}
        onHapus={() => void jalankanKonfirmasi()}
      />
    </VStack>
  );
}
