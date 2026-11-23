// Halaman Client versi Astryx (Sprint 1 penuh): cermin B-1640 —
// pengelolaan per klien di luar server. Daftar kunci tergrup
// per pemilik dengan kartu per entitas (status, cakupan, batas,
// pemakaian 24 jam), wizard "Hubungkan Perangkat Baru" yang
// membuat kunci khusus perangkat lalu menyusun paket setup
// dari getToolCompleteSnippet yang sama dengan klasik, edit
// lewat PUT tri-state + setAllowed, dan cabut permanen.
// Peringatan B-1639 tetap: kunci klien MENINGGALKAN server.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { api, ApiError } from '../api/client';
import { getToolCompleteSnippet } from '../components/cli/types';
import { formatTanggal } from '../lib/formatWaktu';
import { formatToken } from '../lib/formatToken';
import { copyTextToClipboard } from '../utils/clipboard';
import type { APIKey, BreakdownItem, CLITool, Model, User } from '../types';
import { KonfirmasiHapus, useBeritahu } from './bantuan';

function statusKunci(k: APIKey): { label: string; varian: 'success' | 'warning' | 'error' | 'neutral' } {
  if (k.status === 'revoked' || k.revoked_at) return { label: 'Dicabut', varian: 'error' };
  if (k.expires_at && new Date(k.expires_at).getTime() < Date.now())
    return { label: 'Kedaluwarsa', varian: 'warning' };
  if (k.status && k.status !== 'active') return { label: 'Nonaktif', varian: 'neutral' };
  return { label: 'Aktif', varian: 'success' };
}

function ringkasanBatas(k: APIKey): string {
  const bagian: string[] = [];
  if (k.rate_limit_rpm) bagian.push(`${k.rate_limit_rpm} req/menit`);
  if (k.daily_request_limit) bagian.push(`${k.daily_request_limit} req/hari`);
  if (k.monthly_request_limit) bagian.push(`${k.monthly_request_limit} req/bulan`);
  if (k.daily_token_limit) bagian.push(`${formatToken(k.daily_token_limit)} token/hari`);
  if (k.monthly_token_limit) bagian.push(`${formatToken(k.monthly_token_limit)} token/bulan`);
  return bagian.length ? bagian.join(' · ') : 'Tanpa batas tambahan';
}

export function ClientAstryx() {
  const beritahu = useBeritahu();
  const [kunci, setKunci] = useState<APIKey[]>([]);
  const [pengguna, setPengguna] = useState<User[]>([]);
  const [pemakaian, setPemakaian] = useState<Map<string, BreakdownItem>>(new Map());
  const [pemakaianGagal, setPemakaianGagal] = useState(false);
  const [memuat, setMemuat] = useState(true);
  const [sumberGagal, setSumberGagal] = useState<string[]>([]);

  // Wizard perangkat baru
  const [wizard, setWizard] = useState(false);
  const [namaPerangkat, setNamaPerangkat] = useState('');
  const [pemilikId, setPemilikId] = useState<string | null>(null);
  const [alat, setAlat] = useState<CLITool[]>([]);
  const [alatId, setAlatId] = useState<string | null>(null);
  const [model, setModel] = useState<Model[]>([]);
  const [modelId, setModelId] = useState<string | null>(null);
  const [urlGateway, setUrlGateway] = useState('');
  const [paket, setPaket] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);

  // Edit + cabut
  const [edit, setEdit] = useState<APIKey | null>(null);
  const [editNama, setEditNama] = useState('');
  const [editAktif, setEditAktif] = useState(true);
  const [editRpm, setEditRpm] = useState<number | null>(null);
  const [cabut, setCabut] = useState<APIKey | null>(null);

  const muat = useCallback(async () => {
    setMemuat(true);
    const [kRes, uRes, pRes, dRes, mRes] = await Promise.allSettled([
      api.apiKeys.listAll(),
      api.users.listAll(),
      api.observability.breakdown('api_key', '24h'),
      api.cli.detected(),
      api.models.listAll(),
    ]);
    const gagal: string[] = [];
    if (kRes.status === 'fulfilled') setKunci(kRes.value.items ?? kRes.value ?? []);
    else gagal.push('daftar kunci');
    if (uRes.status === 'fulfilled') setPengguna(uRes.value.items ?? uRes.value ?? []);
    else gagal.push('daftar pengguna');
    if (pRes.status === 'fulfilled') {
      const peta = new Map<string, BreakdownItem>();
      for (const item of pRes.value.items ?? []) peta.set(item.id, item);
      setPemakaian(peta);
      setPemakaianGagal(false);
    } else {
      setPemakaianGagal(true);
    }
    if (dRes.status === 'fulfilled') {
      setAlat(dRes.value.tools ?? []);
      setUrlGateway(dRes.value.gateway_url ?? '');
    }
    if (mRes.status === 'fulfilled') setModel(mRes.value.items ?? mRes.value ?? []);
    setSumberGagal(gagal);
    setMemuat(false);
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  const grup = useMemo(() => {
    const petaPengguna = new Map(pengguna.map((u) => [u.id, u]));
    const perPemilik = new Map<string, APIKey[]>();
    for (const k of kunci) {
      const id = k.owner_user_id && petaPengguna.has(k.owner_user_id) ? k.owner_user_id : '';
      const arr = perPemilik.get(id) ?? [];
      arr.push(k);
      perPemilik.set(id, arr);
    }
    const hasil = [...perPemilik.entries()].map(([id, daftar]) => ({
      id,
      label: id
        ? `${petaPengguna.get(id)?.display_name || petaPengguna.get(id)?.email} (${petaPengguna.get(id)?.email})`
        : 'Tanpa Pemilik',
      daftar,
    }));
    hasil.sort((a, b) => {
      if (a.id === '') return 1;
      if (b.id === '') return -1;
      return a.label.localeCompare(b.label);
    });
    return hasil;
  }, [kunci, pengguna]);

  const buatPerangkat = async () => {
    if (!namaPerangkat.trim()) {
      beritahu('Nama perangkat wajib diisi.', 'error');
      return;
    }
    setSibuk(true);
    try {
      const hasil = await api.apiKeys.create({
        name: namaPerangkat.trim(),
        owner_user_id: pemilikId || undefined,
        scopes: ['inference'],
      } as Partial<APIKey>);
      const mentah = (hasil as unknown as { raw_key?: string }).raw_key ?? '';
      const toolDipilih = alat.find((t) => t.id === alatId);
      const modelDipilih = model.find((m) => m.id === modelId);
      if (toolDipilih && mentah) {
        setPaket(
          getToolCompleteSnippet(
            toolDipilih,
            { mode: 'model_only', target: modelDipilih?.id ?? '', apiKey: mentah },
            model,
            mentah,
            urlGateway || window.location.origin,
          ),
        );
      } else if (mentah) {
        setPaket(
          `# Kunci API perangkat (simpan sekarang — tidak ditampilkan lagi):\n${mentah}`,
        );
      }
      setWizard(false);
      beritahu('Kunci perangkat dibuat.');
      void muat();
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal membuat kunci perangkat.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  const simpanEdit = async () => {
    if (!edit) return;
    setSibuk(true);
    try {
      const ubahan: Record<string, unknown> = {};
      if (editNama.trim() && editNama.trim() !== edit.name) ubahan.name = editNama.trim();
      if ((editRpm ?? undefined) !== (edit.rate_limit_rpm ?? undefined))
        ubahan.rate_limit_rpm = editRpm;
      // Status aktif TIDAK bisa lewat update (handler backend tidak
      // punya field status — temuan integrasi Sprint 1); sakelar
      // berjalan lewat endpoint toggle khusus, sama seperti klasik.
      const aktifAwal = edit.enabled !== false && (edit.status ?? 'active') === 'active';
      if (Object.keys(ubahan).length > 0) {
        await api.apiKeys.update(edit.id, ubahan as Partial<APIKey>);
      }
      if (editAktif !== aktifAwal) {
        await api.apiKeys.toggle(edit.id, editAktif);
      }
      if (Object.keys(ubahan).length === 0 && editAktif === aktifAwal) {
        beritahu('Tidak ada perubahan untuk disimpan.');
        setEdit(null);
        return;
      }
      setEdit(null);
      beritahu('Kunci diperbarui.');
      void muat();
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal memperbarui kunci.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  const cabutKunci = async () => {
    if (!cabut) return;
    setSibuk(true);
    try {
      await api.apiKeys.remove(cabut.id);
      setCabut(null);
      beritahu('Kunci dicabut permanen.');
      void muat();
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal mencabut kunci.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  return (
    <VStack gap={6}>
      <HStack gap={4}>
        <VStack gap={1}>
          <Heading level={1}>Client</Heading>
          <Text type="supporting">
            Hubungkan laptop atau PC di luar server ke gateway ini dengan kunci
            khusus perangkat.
          </Text>
        </VStack>
        <Button label="Hubungkan Perangkat Baru" variant="primary" onClick={() => setWizard(true)} />
        <Button label="Segarkan" variant="secondary" isLoading={memuat} onClick={() => void muat()} />
      </HStack>

      <Banner
        status="warning"
        title="Kunci klien meninggalkan server"
        description="Kunci yang dibuat di halaman ini dipakai di perangkat di luar server. Perlakukan seperti kata sandi: jangan dibagikan, dan cabut segera bila perangkat hilang atau berpindah tangan."
      />
      {sumberGagal.length > 0 && (
        <Banner
          status="error"
          title="Sebagian data gagal dimuat"
          description={`Sumber gagal: ${sumberGagal.join(', ')}${pemakaianGagal ? ', pemakaian' : ''}.`}
        />
      )}

      {grup.map((g) => (
        <VStack key={g.id || 'tanpa'} gap={3}>
          <Heading level={2}>{g.label}</Heading>
          {g.daftar.map((k) => {
            const st = statusKunci(k);
            const pakai = pemakaian.get(k.id);
            return (
              <Card key={k.id} padding={4}>
                <VStack gap={2}>
                  <HStack gap={2}>
                    <StatusDot variant={st.varian} label={st.label} />
                    <Heading level={3}>{k.name}</Heading>
                    <Text type="supporting">····{k.last4 ?? ''}</Text>
                  </HStack>
                  <Text type="supporting">
                    Cakupan: {(k.scopes ?? []).join(', ') || '—'} · Model diizinkan:{' '}
                    {k.allowed_models?.length ? `${k.allowed_models.length} model` : 'semua'} ·
                    Penyedia diizinkan:{' '}
                    {k.allowed_providers?.length ? `${k.allowed_providers.length} penyedia` : 'semua'}
                  </Text>
                  <Text type="supporting">Batas: {ringkasanBatas(k)}</Text>
                  <Text type="supporting">
                    {k.ip_allowlist?.length
                      ? `IP diizinkan: ${k.ip_allowlist.join(', ')} · `
                      : ''}
                    {k.expires_at ? `Kedaluwarsa: ${formatTanggal(k.expires_at)} · ` : ''}
                    Terakhir dipakai: {k.last_used_at ? formatTanggal(k.last_used_at) : 'belum pernah'}
                  </Text>
                  {!pemakaianGagal && (
                    <Text type="supporting">
                      Pemakaian 24 jam terakhir:{' '}
                      {pakai
                        ? `${pakai.requests} permintaan · ${formatToken(pakai.tokens)} token`
                        : 'tidak ada pemakaian'}
                    </Text>
                  )}
                  <HStack gap={2}>
                    <Button
                      label="Ubah"
                      variant="secondary"
                      onClick={() => {
                        setEdit(k);
                        setEditNama(k.name);
                        setEditAktif((k.status ?? 'active') === 'active');
                        setEditRpm(k.rate_limit_rpm ?? null);
                      }}
                    />
                    <Button label="Cabut" variant="ghost" onClick={() => setCabut(k)} />
                  </HStack>
                </VStack>
              </Card>
            );
          })}
        </VStack>
      ))}
      {!memuat && kunci.length === 0 && (
        <Text type="supporting">Belum ada kunci klien. Buat lewat tombol Hubungkan Perangkat Baru.</Text>
      )}

      <Dialog
        isOpen={wizard}
        onOpenChange={(o) => {
          if (!o) setWizard(false);
        }}
        purpose="form"
        padding={6}
        width={560}
      >
        <VStack gap={4}>
          <Heading level={2}>Hubungkan Perangkat Baru</Heading>
          <TextInput label="Nama Perangkat" value={namaPerangkat} onChange={setNamaPerangkat} description="Mis. Laptop kerja, PC rumah." />
          <Selector
            label="Pemilik"
            options={pengguna.map((u) => ({ value: u.id, label: `${u.display_name || u.email} (${u.email})` }))}
            value={pemilikId}
            onChange={setPemilikId}
            hasClear
          />
          <Selector
            label="Alat di Perangkat"
            options={alat.map((t) => ({ value: t.id, label: t.name }))}
            value={alatId}
            onChange={setAlatId}
            hasClear
            hasSearch
          />
          <Selector
            label="Model Awal"
            options={model.map((m) => ({ value: m.id, label: m.id }))}
            value={modelId}
            onChange={setModelId}
            hasClear
            hasSearch
          />
          <Text type="supporting">
            Kunci baru ber-scope inference. Paket setup berisi kunci mentah —
            tampil sekali, simpan di perangkat tujuan.
          </Text>
          <HStack gap={3}>
            <Button label="Batal" variant="secondary" onClick={() => setWizard(false)} />
            <Button label="Buat Kunci Perangkat" variant="primary" isLoading={sibuk} onClick={() => void buatPerangkat()} />
          </HStack>
        </VStack>
      </Dialog>

      <Dialog
        isOpen={paket !== null}
        onOpenChange={(o) => {
          if (!o) setPaket(null);
        }}
        purpose="required"
        padding={6}
        width={640}
      >
        <VStack gap={4}>
          <Heading level={2}>Paket Setup Perangkat</Heading>
          <Text>
            Jalankan paket ini di perangkat tujuan. Kunci mentah di dalamnya
            tidak akan ditampilkan lagi.
          </Text>
          <TextArea label="Paket Setup" value={paket ?? ''} onChange={() => {}} />
          <HStack gap={3}>
            <Button label="Tutup" variant="secondary" onClick={() => setPaket(null)} />
            <Button
              label="Salin Paket"
              variant="primary"
              onClick={() => {
                if (paket) {
                  copyTextToClipboard(paket)
                    .then(() => beritahu('Paket setup disalin.'))
                    .catch(() => beritahu('Gagal menyalin paket.', 'error'));
                }
              }}
            />
          </HStack>
        </VStack>
      </Dialog>

      <Dialog
        isOpen={edit !== null}
        onOpenChange={(o) => {
          if (!o) setEdit(null);
        }}
        purpose="form"
        padding={6}
        width={520}
      >
        <VStack gap={4}>
          <Heading level={2}>Ubah Kunci</Heading>
          <TextInput label="Nama" value={editNama} onChange={setEditNama} />
          <CheckboxInput label="Kunci aktif" value={editAktif} onChange={setEditAktif} />
          <NumberInput label="Batas permintaan per menit" value={editRpm} onChange={setEditRpm} />
          <Text type="supporting">
            Cakupan model/penyedia diatur dari halaman Kunci API.
          </Text>
          <HStack gap={3}>
            <Button label="Batal" variant="secondary" onClick={() => setEdit(null)} />
            <Button label="Simpan" variant="primary" isLoading={sibuk} onClick={() => void simpanEdit()} />
          </HStack>
        </VStack>
      </Dialog>

      <KonfirmasiHapus
        terbuka={cabut !== null}
        judul={`Cabut kunci ${cabut?.name ?? ''}?`}
        isi="Kunci dihapus permanen dari basis data dan perangkat yang memakainya langsung kehilangan akses. Tindakan ini tidak dapat dibatalkan."
        labelHapus="Cabut Permanen"
        sibuk={sibuk}
        onBatal={() => setCabut(null)}
        onHapus={() => void cabutKunci()}
      />
    </VStack>
  );
}
