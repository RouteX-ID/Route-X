// Halaman Perutean & Failover Astryx (Sprint 1 penuh): cermin
// RoutingRules klasik di atas API yang sama — daftar aturan
// perutean (api.routing), buat/edit aturan dengan pola model
// + rantai penyedia target + kebijakan failover per aturan
// (strategi, percobaan, backoff, ambang circuit breaker),
// toggle aktif, hapus berkonfirmasi, dan panel circuit
// breaker (api.breakers) dengan pulihkan berkonfirmasi.
//
// Batas jujur permukaan ini:
// - Mode combo (pipeline multi-model + alias virtual) dari
//   klasik TIDAK dibangun ulang di sini; aturan combo yang
//   sudah ada tetap tampil, dan dialog editnya hanya mengubah
//   field dasar — pipeline dan aliasnya tidak pernah ditimpa.
// - Klasik tidak punya "rantai failover global": failover
//   diatur per aturan, dan keadaan lintas penyedia tampil
//   sebagai panel circuit breaker di bawah. Itulah yang
//   dicerminkan di sini.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog } from '@astryxdesign/core/Dialog';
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
import { LABEL_STRATEGI } from '../lib/rulePipeline';
import { formatTanggalWaktu } from '../lib/formatWaktu';
import { bangunDeskripsiAutoModelOnly } from '../components/routing/types';
import type {
  CircuitBreakerStatus,
  Model,
  Provider,
  RoutingRule,
} from '../types';
import { KonfirmasiHapus, useBeritahu, TabelData } from './bantuan';

const PILIHAN_STRATEGI = [
  { value: 'priority', label: LABEL_STRATEGI.priority.label },
  { value: 'round_robin', label: LABEL_STRATEGI.round_robin.label },
  { value: 'lowest_latency', label: LABEL_STRATEGI.lowest_latency.label },
  { value: 'lowest_cost', label: LABEL_STRATEGI.lowest_cost.label },
];

function pesanGalat(err: unknown, cadangan: string): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return cadangan;
}

function labelStrategi(kode: string): string {
  const entri = (LABEL_STRATEGI as Record<string, { label: string } | undefined>)[
    kode
  ];
  // Strategi di luar peta label tampil dengan nama mentahnya,
  // apa adanya (pola klasik B-1517) — bukan label karangan.
  return entri ? entri.label : kode;
}

// Deskripsi aturan membawa tag mode warisan ([model_only] /
// [combo:...]) yang disembunyikan klasik dari operator.
function deskripsiBersih(deskripsi?: string): string {
  if (!deskripsi) return '';
  return deskripsi
    .replace(/\[combo:alias=[^\]]+\]\s*/g, '')
    .replace(/\[combo:pipeline=\[[\s\S]*?\}\]\s*/g, '')
    .replace(/\[combo:tier2=[^\]]+\]\s*/g, '')
    .replace(/^\[(model_only|routing)\]\s*/, '')
    .trim();
}

function labelKeadaanBreaker(
  state: CircuitBreakerStatus['state'],
): { teks: string; varian: 'success' | 'warning' | 'error' } {
  if (state === 'open') return { teks: 'Terbuka', varian: 'error' };
  if (state === 'half_open') return { teks: 'Setengah Terbuka', varian: 'warning' };
  return { teks: 'Tertutup', varian: 'success' };
}

export function PeruteanAstryx() {
  const beritahu = useBeritahu();
  const [aturan, setAturan] = useState<RoutingRule[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [breakers, setBreakers] = useState<CircuitBreakerStatus[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [memuatBreaker, setMemuatBreaker] = useState(false);
  const [galatAturan, setGalatAturan] = useState<string | null>(null);
  const [galatModels, setGalatModels] = useState<string | null>(null);
  const [galatProviders, setGalatProviders] = useState<string | null>(null);
  const [galatBreaker, setGalatBreaker] = useState<string | null>(null);
  const [sumberTerpotong, setSumberTerpotong] = useState<string[]>([]);

  const [mengalihkanId, setMengalihkanId] = useState<string | null>(null);
  const [targetHapus, setTargetHapus] = useState<RoutingRule | null>(null);
  const [menghapus, setMenghapus] = useState(false);
  const hapusBerjalanRef = useRef(false);
  const [targetReset, setTargetReset] = useState<CircuitBreakerStatus | null>(null);
  const [mereset, setMereset] = useState(false);
  const resetBerjalanRef = useRef(false);

  // Dialog buat & edit aturan.
  const [formTerbuka, setFormTerbuka] = useState(false);
  const [editAturan, setEditAturan] = useState<RoutingRule | null>(null);
  const [menyimpan, setMenyimpan] = useState(false);
  const [nama, setNama] = useState('');
  const [deskripsi, setDeskripsi] = useState('');
  const [modelId, setModelId] = useState('');
  const [strategi, setStrategi] = useState('priority');
  const [prioritas, setPrioritas] = useState<number | null>(100);
  const [maksPercobaan, setMaksPercobaan] = useState<number | null>(3);
  const [backoffMs, setBackoffMs] = useState<number | null>(200);
  const [ambangGagal, setAmbangGagal] = useState<number | null>(5);
  const [durasiBukaMs, setDurasiBukaMs] = useState<number | null>(30000);
  const [probeSetengah, setProbeSetengah] = useState<number | null>(2);
  const [rantai, setRantai] = useState<string[]>([]);
  const [galatForm, setGalatForm] = useState<string | null>(null);

  const muat = useCallback(async () => {
    setMemuat(true);
    const [resAturan, resModels, resProv] = await Promise.allSettled([
      api.routing.listAll(),
      api.models.listAll(),
      api.providers.listAll(),
    ]);
    if (resAturan.status === 'fulfilled') {
      setAturan(resAturan.value?.items || []);
      setGalatAturan(null);
    } else {
      setGalatAturan(pesanGalat(resAturan.reason, 'Gagal memuat aturan perutean.'));
    }
    if (resModels.status === 'fulfilled') {
      setModels(resModels.value?.items || []);
      setGalatModels(null);
    } else {
      setGalatModels(pesanGalat(resModels.reason, 'Gagal memuat daftar model.'));
    }
    if (resProv.status === 'fulfilled') {
      const pItems = Array.isArray(resProv.value)
        ? resProv.value
        : resProv.value?.items;
      setProviders(pItems || []);
      setGalatProviders(null);
    } else {
      setGalatProviders(pesanGalat(resProv.reason, 'Gagal memuat daftar penyedia.'));
    }
    // Daftar yang terpotong batas halaman tidak boleh tampil
    // seolah lengkap (pola klasik V-FF-28).
    const terpotong: string[] = [];
    if (resAturan.status === 'fulfilled' && resAturan.value?.terpotong)
      terpotong.push('aturan routing');
    if (resModels.status === 'fulfilled' && resModels.value?.terpotong)
      terpotong.push('model');
    if (
      resProv.status === 'fulfilled' &&
      !Array.isArray(resProv.value) &&
      resProv.value?.terpotong
    )
      terpotong.push('provider');
    setSumberTerpotong(terpotong);
    setMemuat(false);
  }, []);

  const muatBreaker = useCallback(async () => {
    setMemuatBreaker(true);
    try {
      const res = await api.breakers.list();
      setBreakers(res.items || []);
      setGalatBreaker(null);
    } catch (err) {
      setGalatBreaker(pesanGalat(err, 'Gagal memuat status circuit breaker.'));
    } finally {
      setMemuatBreaker(false);
    }
  }, []);

  useEffect(() => {
    void muat();
    void muatBreaker();
  }, [muat, muatBreaker]);

  // Keadaan basi per sumber (pola klasik B-674/B-691): muat
  // ulang gagal saat data lama masih tampil — nama pada kartu
  // memakai data terakhir, dan aksi tulis atas aturan basi
  // dibekukan.
  const aturanBasi = galatAturan !== null && aturan.length > 0;
  const sumberGagalBagian: string[] = [];
  if (galatModels) sumberGagalBagian.push(`model (${galatModels})`);
  if (galatProviders) sumberGagalBagian.push(`provider (${galatProviders})`);
  const sumberGagal =
    sumberGagalBagian.length > 0 ? sumberGagalBagian.join('; ') : null;

  const namaProvider = (id: string) => {
    const p = providers.find((x) => x.id === id);
    return p ? p.display_name || p.name : id;
  };
  const namaModel = (r: RoutingRule) => {
    if (!r.match_model_id) return 'Semua Model';
    const m = models.find(
      (x) => x.id === r.match_model_id || x.model_id === r.match_model_id,
    );
    return m ? `${m.display_name} (${m.model_id})` : r.match_model_id;
  };
  const rantaiAturan = (r: RoutingRule): string[] => {
    if (r.providers && r.providers.length > 0) {
      return [...r.providers]
        .sort((a, b) => a.position - b.position)
        .map((p) => p.provider_id);
    }
    return r.provider_ids || [];
  };

  const bukaBuat = () => {
    setEditAturan(null);
    setNama('');
    setDeskripsi('');
    setModelId('');
    setStrategi('priority');
    setPrioritas(100);
    setMaksPercobaan(3);
    setBackoffMs(200);
    setAmbangGagal(5);
    setDurasiBukaMs(30000);
    setProbeSetengah(2);
    setRantai([]);
    setGalatForm(null);
    setFormTerbuka(true);
  };

  const bukaEdit = (r: RoutingRule) => {
    if (aturanBasi) return;
    setEditAturan(r);
    setNama(r.name);
    setDeskripsi(deskripsiBersih(r.description));
    setModelId(r.match_model_id || '');
    setStrategi(r.strategy || 'priority');
    setPrioritas(r.priority);
    setMaksPercobaan(r.max_attempts);
    setBackoffMs(r.backoff_ms);
    setAmbangGagal(r.failure_threshold);
    setDurasiBukaMs(r.open_duration_ms);
    setProbeSetengah(r.half_open_probes);
    setRantai(rantaiAturan(r));
    setGalatForm(null);
    setFormTerbuka(true);
  };

  const alihkanRantai = (providerId: string, tercentang: boolean) => {
    setRantai((d) =>
      tercentang ? [...d, providerId] : d.filter((id) => id !== providerId),
    );
  };

  const geserRantai = (indeks: number, arah: -1 | 1) => {
    setRantai((d) => {
      const tujuan = indeks + arah;
      if (tujuan < 0 || tujuan >= d.length) return d;
      const salin = [...d];
      const [pindah] = salin.splice(indeks, 1);
      salin.splice(tujuan, 0, pindah);
      return salin;
    });
  };

  const simpan = async () => {
    if (menyimpan) return;
    // Penjaga simpan klasik B-490: membuat/mengubah aturan
    // dari pemilih yang belum terukur dilarang.
    if (sumberGagal) {
      setGalatForm(
        `Belum dapat menyimpan: daftar ${sumberGagal} gagal dimuat — pilihan di formulir belum terukur. Muat ulang halaman lebih dulu.`,
      );
      return;
    }
    const adalahCombo = editAturan?.pipeline != null;
    if (!adalahCombo && !modelId) {
      setGalatForm(
        'Pilih model target dulu — tanpa model, aturan menjadi catch-all semua model.',
      );
      return;
    }
    // Cermin penolakan server V-FF-11: provider dalam rantai
    // wajib memetakan model target aturan.
    const modelTarget = models.find((m) => m.id === modelId);
    if (modelTarget?.providers && rantai.length > 0) {
      const tanpaPemetaan = rantai.filter(
        (pid) => !modelTarget.providers!.some((mp) => mp.provider_id === pid),
      );
      if (tanpaPemetaan.length > 0) {
        setGalatForm(
          `Provider berikut tidak memetakan model ${modelTarget.model_id}: ${tanpaPemetaan
            .map(namaProvider)
            .join(', ')}. Lepas dari rantai atau petakan dulu modelnya di halaman Penyedia.`,
        );
        return;
      }
    }
    setGalatForm(null);
    setMenyimpan(true);
    try {
      const dasar: Partial<RoutingRule> = {
        priority: prioritas ?? 100,
        max_attempts: maksPercobaan ?? 3,
        backoff_ms: backoffMs ?? 200,
        failure_threshold: ambangGagal ?? 5,
        open_duration_ms: durasiBukaMs ?? 30000,
        half_open_probes: probeSetengah ?? 2,
      };
      if (editAturan) {
        const payload: Partial<RoutingRule> = {
          ...dasar,
          name: nama.trim() || editAturan.name,
          description: adalahCombo
            ? deskripsi.trim()
            : deskripsi.trim()
              ? `[model_only] ${deskripsi.trim()}`
              : editAturan.description,
        };
        // Aturan combo: strategi + model + pipeline adalah
        // satu kesatuan resep — dialog ini tidak menimpanya.
        if (!adalahCombo) {
          payload.strategy = strategi;
          payload.match_model_id = modelId;
        }
        await api.routing.update(editAturan.id, payload);
        // Rantai penyedia hanya ditulis ulang bila berubah
        // (api.routing.setProviders, pola drawer klasik),
        // dengan bobot lama dipertahankan apa adanya.
        const rantaiLama = rantaiAturan(editAturan);
        if (JSON.stringify(rantaiLama) !== JSON.stringify(rantai)) {
          const bobot: Record<string, number> = {};
          for (const pid of rantai) {
            const lama = editAturan.providers?.find((p) => p.provider_id === pid);
            bobot[pid] = lama?.weight ?? editAturan.weights?.[pid] ?? 100;
          }
          await api.routing.setProviders(editAturan.id, {
            provider_ids: rantai,
            weights: bobot,
          });
        }
        beritahu('Aturan perutean berhasil diperbarui.');
      } else {
        const modelTerpilih = models.find((m) => m.id === modelId);
        const namaModelTarget = modelTerpilih?.model_id || modelId;
        const penyediaPertama = rantai[0]
          ? providers.find((p) => p.id === rantai[0])
          : undefined;
        await api.routing.create({
          ...dasar,
          name:
            nama.trim() ||
            `direct-${namaModelTarget.replace(/[^a-zA-Z0-9_-]/g, '-')}`,
          strategy: strategi,
          match_model_id: modelId,
          provider_ids: rantai.length > 0 ? rantai : undefined,
          pipeline: null,
          virtual_alias: '',
          description: deskripsi.trim()
            ? `[model_only] ${deskripsi.trim()}`
            : `[model_only] ${bangunDeskripsiAutoModelOnly(
                namaModelTarget,
                penyediaPertama?.name,
              )}`,
        });
        beritahu('Aturan perutean berhasil diterapkan.');
      }
      setFormTerbuka(false);
      void muat();
    } catch (err) {
      beritahu(pesanGalat(err, 'Gagal menyimpan aturan perutean.'), 'error');
    } finally {
      setMenyimpan(false);
    }
  };

  const alihkanAktif = async (r: RoutingRule, aktif: boolean) => {
    if (aturanBasi || mengalihkanId === r.id) return;
    setMengalihkanId(r.id);
    try {
      await api.routing.toggle(r.id, aktif);
      beritahu(`Aturan ${aktif ? 'diaktifkan' : 'dinonaktifkan'}.`);
      void muat();
    } catch (err) {
      beritahu(pesanGalat(err, 'Gagal mengubah status aturan.'), 'error');
    } finally {
      setMengalihkanId(null);
    }
  };

  const jalankanHapus = async () => {
    if (!targetHapus || hapusBerjalanRef.current) return;
    hapusBerjalanRef.current = true;
    setMenghapus(true);
    try {
      await api.routing.delete(targetHapus.id);
      beritahu('Aturan perutean berhasil dihapus.');
      setTargetHapus(null);
      void muat();
    } catch (err) {
      beritahu(pesanGalat(err, 'Gagal menghapus aturan perutean.'), 'error');
    } finally {
      hapusBerjalanRef.current = false;
      setMenghapus(false);
    }
  };

  const jalankanReset = async () => {
    if (!targetReset || resetBerjalanRef.current) return;
    resetBerjalanRef.current = true;
    setMereset(true);
    try {
      await api.breakers.reset(targetReset.provider_id, targetReset.model || '');
      beritahu('Circuit breaker berhasil disetel ulang.');
      setTargetReset(null);
      void muatBreaker();
    } catch (err) {
      beritahu(pesanGalat(err, 'Gagal menyetel ulang circuit breaker.'), 'error');
    } finally {
      resetBerjalanRef.current = false;
      setMereset(false);
    }
  };

  const breakerAbnormal = breakers.filter((b) => b.state !== 'closed').length;
  const adalahComboForm = editAturan?.pipeline != null;

  return (
    <VStack gap={6}>
      <HStack gap={4}>
        <VStack gap={1}>
          <Heading level={1}>Perutean &amp; Failover</Heading>
          <Text type="supporting">
            Atur aturan pemilihan penyedia per model dan pantau circuit
            breaker yang memutus rute saat penyedia gagal.
          </Text>
        </VStack>
        <Button label="Tambah Aturan" variant="primary" onClick={bukaBuat} />
      </HStack>

      {galatAturan && (
        <Banner
          status="error"
          title={
            aturanBasi
              ? 'Muat ulang gagal — daftar di bawah adalah data terakhir'
              : 'Daftar aturan gagal dimuat'
          }
          description={galatAturan}
        />
      )}
      {sumberGagal && (
        <Banner
          status="warning"
          title="Sebagian daftar gagal dimuat"
          description={`Daftar gagal dimuat: ${sumberGagal} — nama terkait memakai data terakhir yang berhasil dimuat atau belum terukur, bukan keadaan saat ini. Simpan aturan dinonaktifkan sampai daftar termuat.`}
        />
      )}
      {sumberTerpotong.length > 0 && (
        <Banner
          status="warning"
          title="Daftar tidak lengkap"
          description={`Daftar berikut terpotong batas halaman: ${sumberTerpotong.join(', ')}.`}
        />
      )}

      {memuat && aturan.length === 0 ? (
        <Text type="supporting">Memuat aturan perutean…</Text>
      ) : galatAturan && aturan.length === 0 ? (
        <Text type="supporting">
          Aturan perutean belum dapat dimuat. Gunakan tombol Segarkan di
          bagian circuit breaker atau muat ulang halaman.
        </Text>
      ) : (
        <TabelData
          data={aturan}
          idKey="id"
          columns={[
            {
              key: 'name',
              header: 'Nama',
              renderCell: (r: RoutingRule) => r.name,
            },
            {
              key: 'match_model_id',
              header: 'Model',
              renderCell: (r: RoutingRule) => namaModel(r),
            },
            {
              key: 'strategy',
              header: 'Strategi',
              renderCell: (r: RoutingRule) =>
                r.pipeline != null
                  ? `Failover & Kaskade Combo · ${labelStrategi(r.strategy)}`
                  : labelStrategi(r.strategy),
            },
            {
              key: 'priority',
              header: 'Prioritas',
              renderCell: (r: RoutingRule) => String(r.priority),
            },
            {
              key: 'providers',
              header: 'Rantai Penyedia',
              renderCell: (r: RoutingRule) => {
                const ids = rantaiAturan(r);
                return ids.length > 0
                  ? ids.map(namaProvider).join(' → ')
                  : 'Bawaan (semua penyedia model)';
              },
            },
            {
              key: 'enabled',
              header: 'Aktif',
              renderCell: (r: RoutingRule) => (
                <Switch
                  label={`Aktifkan aturan ${r.name}`}
                  value={r.enabled}
                  onChange={(aktif) => void alihkanAktif(r, aktif)}
                />
              ),
            },
            {
              key: 'aksi',
              header: 'Aksi',
              renderCell: (r: RoutingRule) => (
                <HStack gap={2}>
                  <Button
                    label="Edit"
                    variant="secondary"
                    onClick={() => bukaEdit(r)}
                  />
                  <Button
                    label="Hapus"
                    variant="ghost"
                    onClick={() => {
                      if (!aturanBasi) setTargetHapus(r);
                    }}
                  />
                </HStack>
              ),
            },
          ]}
          emptyState={
            <Text type="supporting">
              Belum ada aturan perutean aktif. Konfigurasikan aturan
              pertama: terusan langsung 1:1 atau failover multi-provider
              otomatis.
            </Text>
          }
        />
      )}

      {/* Panel circuit breaker — kebijakan failover lintas
          penyedia yang hidup dari API yang sama seperti klasik. */}
      <VStack gap={3}>
        <HStack gap={4}>
          <VStack gap={1}>
            <Heading level={2}>Circuit Breaker</Heading>
            <Text type="supporting">
              {breakers.length === 0
                ? 'Belum ada data pemutus sirkuit.'
                : breakerAbnormal === 0
                  ? 'Seluruh sirkuit provider normal (tertutup).'
                  : `${breakerAbnormal} sirkuit sedang tidak normal.`}
            </Text>
          </VStack>
          <Button
            label="Segarkan"
            variant="secondary"
            isLoading={memuatBreaker}
            onClick={() => void muatBreaker()}
          />
        </HStack>
        {galatBreaker && (
          <Banner
            status="error"
            title="Status circuit breaker gagal dimuat"
            description={galatBreaker}
          />
        )}
        {memuatBreaker && breakers.length === 0 ? (
          <Text type="supporting">Memuat status circuit breaker…</Text>
        ) : galatBreaker && breakers.length === 0 ? (
          <Text type="supporting">Status circuit breaker belum dapat dimuat.</Text>
        ) : (
          <TabelData
            data={breakers}
            idKey="provider_id"
            columns={[
              {
                key: 'provider_id',
                header: 'Penyedia',
                renderCell: (b: CircuitBreakerStatus) => namaProvider(b.provider_id),
              },
              {
                key: 'model',
                header: 'Model',
                renderCell: (b: CircuitBreakerStatus) => b.model || 'Semua model',
              },
              {
                key: 'state',
                header: 'Keadaan',
                renderCell: (b: CircuitBreakerStatus) => {
                  const l = labelKeadaanBreaker(b.state);
                  return (
                    <HStack gap={2}>
                      <StatusDot variant={l.varian} label={l.teks} />
                      <Text>{l.teks}</Text>
                    </HStack>
                  );
                },
              },
              {
                key: 'failure_count',
                header: 'Kegagalan',
                renderCell: (b: CircuitBreakerStatus) => String(b.failure_count),
              },
              {
                key: 'last_failure_at',
                header: 'Kegagalan Terakhir',
                renderCell: (b: CircuitBreakerStatus) =>
                  b.last_failure_at ? formatTanggalWaktu(b.last_failure_at) : '-',
              },
              {
                key: 'aksi',
                header: 'Aksi',
                renderCell: (b: CircuitBreakerStatus) =>
                  b.state !== 'closed' ? (
                    <Button
                      label="Pulihkan Sirkuit"
                      variant="secondary"
                      onClick={() => setTargetReset(b)}
                    />
                  ) : (
                    <Text type="supporting">—</Text>
                  ),
              },
            ]}
            emptyState={
              <Text type="supporting">
                Belum ada pemutus sirkuit tercatat untuk penyedia mana pun.
              </Text>
            }
          />
        )}
      </VStack>

      {/* Dialog buat / edit aturan */}
      <Dialog
        isOpen={formTerbuka}
        onOpenChange={(o) => {
          if (!o) setFormTerbuka(false);
        }}
        purpose="form"
        padding={6}
      >
        <VStack gap={4}>
          <Heading level={2}>
            {editAturan ? 'Edit Aturan Perutean' : 'Buat Aturan Perutean'}
          </Heading>
          {adalahComboForm && (
            <Banner
              status="info"
              title="Aturan combo (failover & kaskade)"
              description="Resep pipeline multi-model dan alias virtual aturan ini tidak diubah oleh dialog ini — hanya nama, deskripsi, prioritas, kebijakan coba lagi/breaker, dan rantai penyedia. Ubah resep combo lewat tampilan klasik."
            />
          )}
          {galatForm && (
            <Banner status="error" title="Data aturan tidak lengkap" description={galatForm} />
          )}
          <TextInput
            label="Nama Aturan"
            value={nama}
            onChange={setNama}
            description="Kosongkan untuk nama otomatis berdasarkan model."
          />
          <TextInput
            label="Deskripsi (Opsional)"
            value={deskripsi}
            onChange={setDeskripsi}
            description="Catatan tujuan aturan."
          />
          <Selector
            label="Pola Model (Target Model)"
            options={models.map((m) => ({
              value: m.id,
              label: `${m.display_name} (${m.model_id})`,
            }))}
            value={modelId}
            onChange={setModelId}
            hasSearch
          />
          <Selector
            label="Strategi Failover"
            options={PILIHAN_STRATEGI}
            value={strategi}
            onChange={setStrategi}
          />
          <NumberInput
            label="Prioritas Evaluasi"
            value={prioritas}
            onChange={setPrioritas}
          />
          <NumberInput
            label="Maksimal Percobaan"
            value={maksPercobaan}
            onChange={setMaksPercobaan}
          />
          <NumberInput
            label="Jeda Backoff (ms)"
            value={backoffMs}
            onChange={setBackoffMs}
          />
          <NumberInput
            label="Ambang Circuit Breaker (kegagalan)"
            value={ambangGagal}
            onChange={setAmbangGagal}
          />
          <NumberInput
            label="Durasi Buka Circuit Breaker (ms)"
            value={durasiBukaMs}
            onChange={setDurasiBukaMs}
          />
          <NumberInput
            label="Probe Setengah Terbuka"
            value={probeSetengah}
            onChange={setProbeSetengah}
          />
          <VStack gap={2}>
            <Text type="label">Rantai Penyedia Target</Text>
            <Text type="supporting">
              Centang penyedia yang melayani aturan ini; urutan di bawah
              adalah urutan failover. Kosong berarti bawaan — semua
              penyedia model target.
            </Text>
            {providers.map((p) => (
              <CheckboxInput
                key={p.id}
                label={`${p.display_name || p.name} (${p.kind})`}
                value={rantai.includes(p.id)}
                onChange={(tercentang) => alihkanRantai(p.id, tercentang)}
              />
            ))}
            {rantai.map((pid, i) => (
              <HStack key={pid} gap={2}>
                <Text>
                  {i + 1}. {namaProvider(pid)}
                </Text>
                <Button
                  label="Naik"
                  variant="ghost"
                  onClick={() => geserRantai(i, -1)}
                />
                <Button
                  label="Turun"
                  variant="ghost"
                  onClick={() => geserRantai(i, 1)}
                />
              </HStack>
            ))}
          </VStack>
          <HStack gap={3}>
            <Button
              label="Batal"
              variant="secondary"
              onClick={() => setFormTerbuka(false)}
            />
            <Button
              label={editAturan ? 'Simpan Perubahan' : 'Simpan Aturan'}
              variant="primary"
              isLoading={menyimpan}
              onClick={() => void simpan()}
            />
          </HStack>
        </VStack>
      </Dialog>

      <KonfirmasiHapus
        terbuka={targetHapus !== null}
        judul="Hapus Aturan Routing?"
        isi={
          targetHapus
            ? `Apakah Anda yakin ingin menghapus aturan perutean "${targetHapus.name}"? Jalur cadangan akan disesuaikan secara dinamis.`
            : ''
        }
        sibuk={menghapus}
        onBatal={() => setTargetHapus(null)}
        onHapus={() => void jalankanHapus()}
      />

      <KonfirmasiHapus
        terbuka={targetReset !== null}
        judul="Setel Ulang Circuit Breaker"
        isi={
          targetReset
            ? `Setel ulang circuit breaker${targetReset.model ? ` untuk model ${targetReset.model}` : ''} pada provider ${namaProvider(targetReset.provider_id)}? Breaker yang sedang terbuka akan langsung ditutup dan trafik diteruskan kembali ke provider tersebut.`
            : ''
        }
        labelHapus="Ya, Setel Ulang Breaker"
        sibuk={mereset}
        onBatal={() => setTargetReset(null)}
        onHapus={() => void jalankanReset()}
      />
    </VStack>
  );
}
