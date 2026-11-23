// Penyedia versi Astryx (Sprint 1 penuh): daftar penyedia
// sebagai kartu per entitas (pola yang disetujui pemilik:
// panel per entitas untuk kartu mandiri) dengan sakelar aktif,
// uji jangkauan (probe), dialog model (daftar + sinkron +
// uji + hapus pemetaan), dialog kredensial (daftar + tambah +
// toggle + pool egress + hapus), dialog sesi OAuth (daftar +
// tukar kode + segarkan + toggle + hapus), edit dasar, buat
// penyedia dari preset KNOWN_PROVIDERS yang sama dengan
// klasik, dan hapus permanen berkonfirmasi. Semua lewat
// api.providers / api.credentials / api.egress yang sama.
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
import { KNOWN_PROVIDERS } from '../components/providers/ProviderIcons';
import type {
  Credential,
  EgressPool,
  OAuthSession,
  Provider,
  ProviderModel,
} from '../types';
import { KonfirmasiHapus, useBeritahu, TabelData } from './bantuan';

type DialogAktif =
  | { jenis: 'model'; p: Provider }
  | { jenis: 'kredensial'; p: Provider }
  | { jenis: 'oauth'; p: Provider }
  | { jenis: 'edit'; p: Provider }
  | null;

export function PenyediaAstryx() {
  const beritahu = useBeritahu();
  const [penyedia, setPenyedia] = useState<Provider[]>([]);
  const [pool, setPool] = useState<EgressPool[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogAktif>(null);
  const [hapus, setHapus] = useState<Provider | null>(null);
  const [sibuk, setSibuk] = useState(false);

  // Buat penyedia
  const [buat, setBuat] = useState(false);
  const [preset, setPreset] = useState<string | null>(null);
  const [nama, setNama] = useState('');
  const [namaTampil, setNamaTampil] = useState('');
  const [jenis, setJenis] = useState('openai_compatible');
  const [urlDasar, setUrlDasar] = useState('');
  const [prioritas, setPrioritas] = useState<number | null>(null);

  // Isi dialog
  const [modelList, setModelList] = useState<ProviderModel[]>([]);
  const [kredList, setKredList] = useState<Credential[]>([]);
  const [sesiList, setSesiList] = useState<OAuthSession[]>([]);
  const [isiMemuat, setIsiMemuat] = useState(false);
  const [labelKred, setLabelKred] = useState('');
  const [kunciKred, setKunciKred] = useState('');
  const [poolKred, setPoolKred] = useState<string | null>(null);
  const [kodeOAuth, setKodeOAuth] = useState('');
  const [editNamaTampil, setEditNamaTampil] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editPrioritas, setEditPrioritas] = useState<number | null>(null);

  const muat = useCallback(async () => {
    setMemuat(true);
    const [pRes, eRes] = await Promise.allSettled([
      api.providers.listAll(),
      api.egress.list(),
    ]);
    if (pRes.status === 'fulfilled') {
      setPenyedia(pRes.value.items ?? pRes.value ?? []);
      setGalat(null);
    } else {
      setGalat(pRes.reason instanceof ApiError ? pRes.reason.message : 'Gagal memuat penyedia.');
    }
    if (eRes.status === 'fulfilled') setPool(eRes.value.items ?? eRes.value ?? []);
    setMemuat(false);
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  const alihkan = async (p: Provider, aktif: boolean) => {
    try {
      await api.providers.toggle(p.id, aktif);
      setPenyedia((d) => d.map((x) => (x.id === p.id ? { ...x, enabled: aktif } : x)));
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal mengubah status penyedia.', 'error');
    }
  };

  const uji = async (p: Provider) => {
    try {
      const hasil = await api.providers.probe(p.id);
      beritahu(`Uji ${p.display_name || p.name}: ${JSON.stringify(hasil).slice(0, 160)}`);
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Uji penyedia gagal.', 'error');
    }
  };

  const bukaDialog = async (d: Exclude<DialogAktif, null>) => {
    setDialog(d);
    setIsiMemuat(true);
    try {
      if (d.jenis === 'model') {
        const hasil = await api.providers.models(d.p.id);
        setModelList(hasil.items ?? hasil ?? []);
      } else if (d.jenis === 'kredensial') {
        const hasil = await api.credentials.list(d.p.id);
        setKredList(hasil.items ?? []);
      } else if (d.jenis === 'oauth') {
        const hasil = await api.providers.listOAuthSessions(d.p.id);
        setSesiList(hasil.items ?? []);
      } else if (d.jenis === 'edit') {
        setEditNamaTampil(d.p.display_name ?? '');
        setEditUrl(d.p.base_url ?? '');
        setEditPrioritas(d.p.priority ?? null);
      }
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal memuat isi dialog.', 'error');
    } finally {
      setIsiMemuat(false);
    }
  };

  const sinkronModel = async (p: Provider) => {
    setSibuk(true);
    try {
      await api.providers.syncModels(p.id);
      beritahu('Sinkronisasi model dijalankan.');
      const hasil = await api.providers.models(p.id);
      setModelList(hasil.items ?? hasil ?? []);
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Sinkronisasi gagal.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  const tambahKredensial = async (p: Provider) => {
    if (!labelKred.trim() || !kunciKred.trim()) {
      beritahu('Label dan kunci API wajib diisi.', 'error');
      return;
    }
    setSibuk(true);
    try {
      await api.credentials.create(p.id, {
        label: labelKred.trim(),
        api_key: kunciKred.trim(),
        egress_pool_id: poolKred,
      });
      setLabelKred('');
      setKunciKred('');
      setPoolKred(null);
      beritahu('Kredensial ditambahkan.');
      const hasil = await api.credentials.list(p.id);
      setKredList(hasil.items ?? []);
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal menambah kredensial.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  const tukarKode = async (p: Provider) => {
    if (!kodeOAuth.trim()) {
      beritahu('Kode otorisasi wajib diisi.', 'error');
      return;
    }
    setSibuk(true);
    try {
      await api.providers.oauthExchange(p.id, { code: kodeOAuth.trim() });
      setKodeOAuth('');
      beritahu('Kode ditukar; sesi OAuth dibuat.');
      const hasil = await api.providers.listOAuthSessions(p.id);
      setSesiList(hasil.items ?? []);
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Penukaran kode gagal.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  const simpanEdit = async (p: Provider) => {
    setSibuk(true);
    try {
      await api.providers.update(p.id, {
        display_name: editNamaTampil,
        base_url: editUrl,
        priority: editPrioritas ?? undefined,
      } as Partial<Provider>);
      setDialog(null);
      beritahu('Penyedia diperbarui.');
      void muat();
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal memperbarui penyedia.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  const buatPenyedia = async () => {
    if (!nama.trim()) {
      beritahu('Nama penyedia wajib diisi.', 'error');
      return;
    }
    setSibuk(true);
    try {
      await api.providers.create({
        name: nama.trim(),
        display_name: namaTampil.trim() || nama.trim(),
        kind: jenis,
        base_url: urlDasar.trim(),
        priority: prioritas ?? undefined,
        enabled: true,
      } as Partial<Provider>);
      setBuat(false);
      setNama('');
      setNamaTampil('');
      setUrlDasar('');
      beritahu('Penyedia dibuat.');
      void muat();
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal membuat penyedia.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  const hapusPenyedia = async () => {
    if (!hapus) return;
    setSibuk(true);
    try {
      await api.providers.delete(hapus.id);
      setHapus(null);
      beritahu('Penyedia dihapus.');
      void muat();
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal menghapus penyedia.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  const aktif = penyedia.filter((p) => p.enabled).length;

  return (
    <VStack gap={6}>
      <HStack gap={4}>
        <VStack gap={1}>
          <Heading level={1}>Penyedia</Heading>
          <Text type="supporting">
            {memuat
              ? 'Memuat penyedia…'
              : `${penyedia.length} penyedia terdaftar · ${aktif} aktif`}
          </Text>
        </VStack>
        <Button label="Tambah Penyedia" variant="primary" onClick={() => setBuat(true)} />
        <Button label="Segarkan" variant="secondary" isLoading={memuat} onClick={() => void muat()} />
      </HStack>

      {galat && <Banner status="error" title="Gagal memuat penyedia" description={galat} />}

      <Grid gap={4} columns={{ minWidth: 320, repeat: 'fit' }}>
        {penyedia.map((p) => (
          <Card key={p.id} padding={4}>
            <VStack gap={2}>
              <HStack gap={2}>
                <StatusDot
                  variant={p.enabled ? 'success' : 'neutral'}
                  label={p.enabled ? 'Aktif' : 'Nonaktif'}
                />
                <Heading level={3}>{p.display_name || p.name}</Heading>
              </HStack>
              <Text type="supporting">
                {p.kind} · prioritas {p.priority} · {p.base_url || '—'}
              </Text>
              <Switch
                label="Penyedia aktif"
                value={p.enabled}
                onChange={(v) => void alihkan(p, v)}
              />
              <HStack gap={2}>
                <Button label="Model" variant="secondary" onClick={() => void bukaDialog({ jenis: 'model', p })} />
                <Button label="Kredensial" variant="secondary" onClick={() => void bukaDialog({ jenis: 'kredensial', p })} />
                <Button label="OAuth" variant="secondary" onClick={() => void bukaDialog({ jenis: 'oauth', p })} />
              </HStack>
              <HStack gap={2}>
                <Button label="Uji" variant="ghost" onClick={() => void uji(p)} />
                <Button label="Ubah" variant="ghost" onClick={() => void bukaDialog({ jenis: 'edit', p })} />
                <Button label="Hapus" variant="ghost" onClick={() => setHapus(p)} />
              </HStack>
            </VStack>
          </Card>
        ))}
      </Grid>
      {!memuat && penyedia.length === 0 && !galat && (
        <Text type="supporting">Belum ada penyedia. Tambahkan lewat tombol Tambah Penyedia.</Text>
      )}

      {/* Dialog Model */}
      <Dialog
        isOpen={dialog?.jenis === 'model'}
        onOpenChange={(o) => {
          if (!o) setDialog(null);
        }}
        padding={6}
        width={720}
      >
        <VStack gap={4}>
          <Heading level={2}>Model — {dialog?.jenis === 'model' ? dialog.p.display_name || dialog.p.name : ''}</Heading>
          {dialog?.jenis === 'model' && (
            <Button label="Sinkronkan dari Upstream" variant="secondary" isLoading={sibuk} onClick={() => void sinkronModel(dialog.p)} />
          )}
          <TabelData
            data={modelList}
            idKey="id"
            columns={[
              { key: 'model_id', header: 'Model', renderCell: (m: ProviderModel) => m.model_id || '—' },
              { key: 'upstream_model_name', header: 'Upstream', renderCell: (m: ProviderModel) => m.upstream_model_name || '—' },
              {
                key: 'aksi',
                header: 'Aksi',
                renderCell: (m: ProviderModel) => (
                  <HStack gap={2}>
                    <Button
                      label="Uji"
                      variant="ghost"
                      onClick={() => {
                        if (dialog?.jenis === 'model') {
                          api.providers
                            .testModel(dialog.p.id, m.model_id || '')
                            .then(() => beritahu('Uji model berhasil.'))
                            .catch((err) =>
                              beritahu(err instanceof ApiError ? err.message : 'Uji model gagal.', 'error'),
                            );
                        }
                      }}
                    />
                    <Button
                      label="Hapus"
                      variant="ghost"
                      onClick={() => {
                        if (dialog?.jenis === 'model') {
                          api.providers
                            .deleteModel(dialog.p.id, m.id)
                            .then(() => {
                              beritahu('Pemetaan model dihapus.');
                              setModelList((d) => d.filter((x) => x.id !== m.id));
                            })
                            .catch((err) =>
                              beritahu(err instanceof ApiError ? err.message : 'Gagal menghapus model.', 'error'),
                            );
                        }
                      }}
                    />
                  </HStack>
                ),
              },
            ]}
            emptyState={<Text type="supporting">{isiMemuat ? 'Memuat model…' : 'Belum ada model terpetakan.'}</Text>}
          />
        </VStack>
      </Dialog>

      {/* Dialog Kredensial */}
      <Dialog
        isOpen={dialog?.jenis === 'kredensial'}
        onOpenChange={(o) => {
          if (!o) setDialog(null);
        }}
        padding={6}
        width={720}
      >
        <VStack gap={4}>
          <Heading level={2}>Kredensial — {dialog?.jenis === 'kredensial' ? dialog.p.display_name || dialog.p.name : ''}</Heading>
          <TabelData
            data={kredList}
            idKey="id"
            columns={[
              { key: 'label', header: 'Label' },
              { key: 'masked_hint', header: 'Petunjuk', renderCell: (c: Credential) => c.masked_hint || '—' },
              {
                key: 'enabled',
                header: 'Aktif',
                renderCell: (c: Credential) => (
                  <Switch
                    label={`Aktifkan ${c.label}`}
                    isLabelHidden
                    value={c.enabled}
                    onChange={(v) => {
                      if (dialog?.jenis === 'kredensial') {
                        api.credentials
                          .toggle(dialog.p.id, c.id, v)
                          .then(() => setKredList((d) => d.map((x) => (x.id === c.id ? { ...x, enabled: v } : x))))
                          .catch((err) => beritahu(err instanceof ApiError ? err.message : 'Gagal mengubah kredensial.', 'error'));
                      }
                    }}
                  />
                ),
              },
              {
                key: 'aksi',
                header: 'Aksi',
                renderCell: (c: Credential) => (
                  <Button
                    label="Hapus"
                    variant="ghost"
                    onClick={() => {
                      if (dialog?.jenis === 'kredensial') {
                        api.credentials
                          .delete(dialog.p.id, c.id)
                          .then(() => {
                            beritahu('Kredensial dihapus.');
                            setKredList((d) => d.filter((x) => x.id !== c.id));
                          })
                          .catch((err) => beritahu(err instanceof ApiError ? err.message : 'Gagal menghapus kredensial.', 'error'));
                      }
                    }}
                  />
                ),
              },
            ]}
            emptyState={<Text type="supporting">{isiMemuat ? 'Memuat kredensial…' : 'Belum ada kredensial.'}</Text>}
          />
          <Heading level={3}>Tambah Kredensial</Heading>
          <TextInput label="Label" value={labelKred} onChange={setLabelKred} />
          <TextInput label="Kunci API" type="password" value={kunciKred} onChange={setKunciKred} />
          <Selector
            label="Pool Egress"
            options={pool.map((x) => ({ value: x.id, label: x.name }))}
            value={poolKred}
            onChange={setPoolKred}
            hasClear
          />
          {dialog?.jenis === 'kredensial' && (
            <Button label="Tambah Kredensial" variant="primary" isLoading={sibuk} onClick={() => void tambahKredensial(dialog.p)} />
          )}
        </VStack>
      </Dialog>

      {/* Dialog OAuth */}
      <Dialog
        isOpen={dialog?.jenis === 'oauth'}
        onOpenChange={(o) => {
          if (!o) setDialog(null);
        }}
        padding={6}
        width={720}
      >
        <VStack gap={4}>
          <Heading level={2}>Sesi OAuth — {dialog?.jenis === 'oauth' ? dialog.p.display_name || dialog.p.name : ''}</Heading>
          <TabelData
            data={sesiList}
            idKey="id"
            columns={[
              { key: 'account_email', header: 'Akun', renderCell: (s: OAuthSession) => s.account_name || s.account_email || s.id },
              { key: 'enabled', header: 'Status', renderCell: (s: OAuthSession) => (s.enabled ? 'Aktif' : 'Nonaktif') },
              {
                key: 'aksi',
                header: 'Aksi',
                renderCell: (s: OAuthSession) => (
                  <HStack gap={2}>
                    <Button
                      label="Segarkan Token"
                      variant="ghost"
                      onClick={() => {
                        if (dialog?.jenis === 'oauth') {
                          api.providers
                            .refreshOAuth(dialog.p.id, s.id)
                            .then(() => beritahu('Token disegarkan.'))
                            .catch((err) => beritahu(err instanceof ApiError ? err.message : 'Gagal menyegarkan token.', 'error'));
                        }
                      }}
                    />
                    <Button
                      label="Hapus"
                      variant="ghost"
                      onClick={() => {
                        if (dialog?.jenis === 'oauth') {
                          api.providers
                            .deleteOAuthSession(dialog.p.id, s.id)
                            .then(() => {
                              beritahu('Sesi OAuth dihapus.');
                              setSesiList((d) => d.filter((x) => x.id !== s.id));
                            })
                            .catch((err) => beritahu(err instanceof ApiError ? err.message : 'Gagal menghapus sesi.', 'error'));
                        }
                      }}
                    />
                  </HStack>
                ),
              },
            ]}
            emptyState={<Text type="supporting">{isiMemuat ? 'Memuat sesi…' : 'Belum ada sesi OAuth.'}</Text>}
          />
          <Heading level={3}>Tukar Kode Otorisasi</Heading>
          <TextInput label="Kode Otorisasi" value={kodeOAuth} onChange={setKodeOAuth} description="Kode dari alur otorisasi penyedia (mis. Google) untuk akun yang akan ditautkan." />
          {dialog?.jenis === 'oauth' && (
            <Button label="Tukar Kode" variant="primary" isLoading={sibuk} onClick={() => void tukarKode(dialog.p)} />
          )}
        </VStack>
      </Dialog>

      {/* Dialog Edit */}
      <Dialog
        isOpen={dialog?.jenis === 'edit'}
        onOpenChange={(o) => {
          if (!o) setDialog(null);
        }}
        purpose="form"
        padding={6}
        width={520}
      >
        <VStack gap={4}>
          <Heading level={2}>Ubah Penyedia</Heading>
          <TextInput label="Nama Tampilan" value={editNamaTampil} onChange={setEditNamaTampil} />
          <TextInput label="URL Dasar" value={editUrl} onChange={setEditUrl} />
          <NumberInput label="Prioritas" value={editPrioritas} onChange={setEditPrioritas} />
          <HStack gap={3}>
            <Button label="Batal" variant="secondary" onClick={() => setDialog(null)} />
            {dialog?.jenis === 'edit' && (
              <Button label="Simpan" variant="primary" isLoading={sibuk} onClick={() => void simpanEdit(dialog.p)} />
            )}
          </HStack>
        </VStack>
      </Dialog>

      {/* Dialog Buat */}
      <Dialog
        isOpen={buat}
        onOpenChange={(o) => {
          if (!o) setBuat(false);
        }}
        purpose="form"
        padding={6}
        width={560}
      >
        <VStack gap={4}>
          <Heading level={2}>Tambah Penyedia</Heading>
          <Selector
            label="Preset"
            options={KNOWN_PROVIDERS.map((x) => ({ value: x.name, label: x.name }))}
            value={preset}
            onChange={(v) => {
              setPreset(v);
              const terpilih = KNOWN_PROVIDERS.find((x) => x.name === v);
              if (terpilih) {
                setNama(terpilih.name);
                setNamaTampil(terpilih.displayName);
                setJenis(terpilih.kind);
                setUrlDasar(terpilih.baseUrl ?? '');
              }
            }}
            hasClear
            hasSearch
          />
          <TextInput label="Nama" value={nama} onChange={setNama} />
          <TextInput label="Nama Tampilan" value={namaTampil} onChange={setNamaTampil} />
          <Selector
            label="Jenis"
            options={[
              { value: 'openai', label: 'OpenAI' },
              { value: 'anthropic', label: 'Anthropic' },
              { value: 'google', label: 'Google' },
              { value: 'openai_compatible', label: 'Kompatibel OpenAI' },
              { value: 'custom', label: 'Kustom' },
            ]}
            value={jenis}
            onChange={(v) => setJenis(v ?? 'openai_compatible')}
          />
          <TextInput label="URL Dasar" value={urlDasar} onChange={setUrlDasar} />
          <NumberInput label="Prioritas" value={prioritas} onChange={setPrioritas} />
          <HStack gap={3}>
            <Button label="Batal" variant="secondary" onClick={() => setBuat(false)} />
            <Button label="Buat Penyedia" variant="primary" isLoading={sibuk} onClick={() => void buatPenyedia()} />
          </HStack>
        </VStack>
      </Dialog>

      <KonfirmasiHapus
        terbuka={hapus !== null}
        judul={`Hapus penyedia ${hapus?.display_name || hapus?.name || ''}?`}
        isi="Penyedia beserta kredensial dan pemetaan modelnya dihapus permanen. Lalu lintas yang sedang berjalan tidak terpengaruh, tetapi perutean berikutnya tidak lagi memakai penyedia ini."
        labelHapus="Hapus Penyedia"
        sibuk={sibuk}
        onBatal={() => setHapus(null)}
        onHapus={() => void hapusPenyedia()}
      />
    </VStack>
  );
}
