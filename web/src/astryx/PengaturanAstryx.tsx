// Pengaturan versi Astryx (Sprint 1 penuh): tiga bagian yang
// sama dengan Pengaturan klasik — Domain, Cadangan, Lanjutan —
// memakai endpoint system yang sama. Nilai yang tampil selalu
// dari server; simpan/hapus diteruskan apa adanya dengan
// umpan balik jujur.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Selector } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { api, ApiError } from '../api/client';
import type { BackupStatusResponse, DomainConfig } from '../types';
import { KonfirmasiHapus, useBeritahu, TabelData } from './bantuan';

type Bagian = 'domain' | 'cadangan' | 'lanjutan';
interface ButirSetelan {
  key: string;
  value: unknown;
  description?: string;
}

function teksNilai(v: unknown): string {
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export function PengaturanAstryx() {
  const beritahu = useBeritahu();
  const [bagian, setBagian] = useState<Bagian>('domain');
  const [domain, setDomain] = useState<DomainConfig | null>(null);
  const [namaDomain, setNamaDomain] = useState('');
  const [modeDomain, setModeDomain] = useState('letsencrypt');
  const [statusCadangan, setStatusCadangan] = useState<BackupStatusResponse | null>(null);
  const [setelan, setSetelan] = useState<ButirSetelan[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [konfirmHapusDomain, setKonfirmHapusDomain] = useState(false);
  const [editSetelan, setEditSetelan] = useState<ButirSetelan | null>(null);
  const [nilaiEdit, setNilaiEdit] = useState('');
  const [hapusSetelan, setHapusSetelan] = useState<ButirSetelan | null>(null);
  const berkasRef = useRef<HTMLInputElement | null>(null);

  const muat = useCallback(async () => {
    setMemuat(true);
    const [dRes, bRes, sRes] = await Promise.allSettled([
      api.system.domain.get(),
      api.system.backup.status(),
      api.system.settings(),
    ]);
    if (dRes.status === 'fulfilled') {
      setDomain(dRes.value);
      setNamaDomain(dRes.value.domain ?? '');
      setModeDomain(dRes.value.mode === 'cloudflare' ? 'cloudflare' : 'letsencrypt');
    }
    if (bRes.status === 'fulfilled') setStatusCadangan(bRes.value);
    if (sRes.status === 'fulfilled') setSetelan(sRes.value.items || []);
    const gagal = [dRes, bRes, sRes].filter((r) => r.status === 'rejected');
    setGalat(
      gagal.length
        ? `${gagal.length} dari 3 sumber pengaturan gagal dimuat.`
        : null,
    );
    setMemuat(false);
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  const simpanDomain = async () => {
    setSibuk(true);
    try {
      const hasil = await api.system.domain.update({
        domain: namaDomain.trim(),
        mode: modeDomain as 'letsencrypt' | 'cloudflare',
      });
      setDomain(hasil);
      beritahu('Konfigurasi domain disimpan.');
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal menyimpan domain.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  const hapusDomain = async () => {
    setSibuk(true);
    try {
      await api.system.domain.delete();
      setKonfirmHapusDomain(false);
      beritahu('Konfigurasi domain dihapus.');
      void muat();
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal menghapus domain.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  const unduhCadangan = async () => {
    setSibuk(true);
    try {
      await api.system.backup.download('sql.gz');
      beritahu('Unduhan cadangan dimulai.');
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal mengunduh cadangan.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  const pulihkan = async (berkas: File) => {
    setSibuk(true);
    try {
      const hasil = await api.system.backup.restore(berkas);
      beritahu(
        hasil.peringatan
          ? `Cadangan dipulihkan dengan peringatan: ${hasil.peringatan}`
          : 'Cadangan berhasil dipulihkan.',
      );
      void muat();
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal memulihkan cadangan.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  const simpanSetelan = async () => {
    if (!editSetelan) return;
    setSibuk(true);
    try {
      // Nilai dikirim sebagai string apa adanya; backend yang
      // memvalidasi bentuknya per kunci.
      await api.system.updateSetting(editSetelan.key, nilaiEdit, editSetelan.description);
      setEditSetelan(null);
      beritahu(`Setelan ${editSetelan.key} disimpan.`);
      void muat();
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal menyimpan setelan.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  const hapusButirSetelan = async () => {
    if (!hapusSetelan) return;
    setSibuk(true);
    try {
      await api.system.deleteSetting(hapusSetelan.key);
      setHapusSetelan(null);
      beritahu(`Setelan ${hapusSetelan.key} dihapus.`);
      void muat();
    } catch (err) {
      beritahu(err instanceof ApiError ? err.message : 'Gagal menghapus setelan.', 'error');
    } finally {
      setSibuk(false);
    }
  };

  return (
    <VStack gap={6}>
      <VStack gap={1}>
        <Heading level={1}>Pengaturan</Heading>
        <Text type="supporting">
          Domain khusus, cadangan basis data, dan setelan lanjutan instance ini.
        </Text>
      </VStack>

      <Selector
        label="Bagian Pengaturan"
        options={[
          { value: 'domain', label: 'Domain' },
          { value: 'cadangan', label: 'Cadangan' },
          { value: 'lanjutan', label: 'Lanjutan' },
        ]}
        value={bagian}
        onChange={(v) => setBagian((v as Bagian) ?? 'domain')}
      />

      {galat && <Banner status="warning" title="Sebagian data gagal dimuat" description={galat} />}

      {bagian === 'domain' && (
        <Card padding={5}>
          <VStack gap={4}>
            <Heading level={2}>Domain Khusus</Heading>
            {domain && (
              <VStack gap={1}>
                <HStack gap={2}>
                  <StatusDot
                    variant={
                      domain.status === 'active'
                        ? 'success'
                        : domain.status === 'error'
                          ? 'error'
                          : domain.status === 'unconfigured'
                            ? 'neutral'
                            : 'warning'
                    }
                    label={`Status domain ${domain.status}`}
                  />
                  <Text>Status: {domain.status}</Text>
                </HStack>
                <Text type="supporting">URL publik: {domain.public_url || '—'}</Text>
                <Text type="supporting">IP server: {domain.server_ip || '—'}</Text>
                <Text type="supporting">
                  DNS cocok: {domain.dns_matched ? 'Ya' : 'Belum'}
                </Text>
                {domain.message && <Text type="supporting">{domain.message}</Text>}
              </VStack>
            )}
            <TextInput
              label="Nama Domain"
              value={namaDomain}
              onChange={setNamaDomain}
              description="Contoh: routex.id-tech.cloud"
            />
            <Selector
              label="Mode Sertifikat"
              options={[
                { value: 'letsencrypt', label: "Let's Encrypt" },
                { value: 'cloudflare', label: 'Cloudflare' },
              ]}
              value={modeDomain}
              onChange={(v) => setModeDomain(v ?? 'letsencrypt')}
            />
            <HStack gap={3}>
              <Button label="Simpan Domain" variant="primary" isLoading={sibuk} onClick={() => void simpanDomain()} />
              <Button label="Hapus Konfigurasi" variant="destructive" onClick={() => setKonfirmHapusDomain(true)} />
            </HStack>
          </VStack>
        </Card>
      )}

      {bagian === 'cadangan' && (
        <Card padding={5}>
          <VStack gap={4}>
            <Heading level={2}>Cadangan Basis Data</Heading>
            {statusCadangan ? (
              <VStack gap={1}>
                <Text>
                  Basis data {statusCadangan.database_name} · {statusCadangan.database_size} ·{' '}
                  {statusCadangan.total_tables} tabel
                </Text>
                <Text type="supporting">
                  {statusCadangan.providers_count} penyedia · {statusCadangan.models_count} model ·{' '}
                  {statusCadangan.api_keys_count} kunci API · {statusCadangan.routing_rules_count} aturan perutean
                </Text>
              </VStack>
            ) : (
              <Text type="supporting">{memuat ? 'Memuat status cadangan…' : 'Status cadangan tidak tersedia.'}</Text>
            )}
            <HStack gap={3}>
              <Button label="Unduh Cadangan (.sql.gz)" variant="primary" isLoading={sibuk} onClick={() => void unduhCadangan()} />
              <Button
                label="Pulihkan dari Berkas…"
                variant="secondary"
                onClick={() => berkasRef.current?.click()}
              />
            </HStack>
            {/* Pemilih berkas bawaan peramban untuk restore —
                lem aplikasi, bukan komponen sistem desain. */}
            <input
              ref={berkasRef}
              type="file"
              accept=".sql,.gz"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void pulihkan(f);
                e.target.value = '';
              }}
            />
            <Text type="supporting">
              Pemulihan mengganti isi basis data dari berkas cadangan; basis data
              pengaman dibuat otomatis oleh server sebelum pemulihan berjalan.
            </Text>
          </VStack>
        </Card>
      )}

      {bagian === 'lanjutan' && (
        <Card padding={5}>
          <VStack gap={4}>
            <Heading level={2}>Setelan Lanjutan</Heading>
            <TabelData
              data={setelan}
              idKey="key"
              columns={[
                { key: 'key', header: 'Kunci' },
                {
                  key: 'value',
                  header: 'Nilai',
                  renderCell: (s: ButirSetelan) => teksNilai(s.value),
                },
                {
                  key: 'description',
                  header: 'Keterangan',
                  renderCell: (s: ButirSetelan) => s.description || '—',
                },
                {
                  key: 'aksi',
                  header: 'Aksi',
                  renderCell: (s: ButirSetelan) => (
                    <HStack gap={2}>
                      <Button
                        label="Ubah"
                        variant="secondary"
                        onClick={() => {
                          setEditSetelan(s);
                          setNilaiEdit(teksNilai(s.value));
                        }}
                      />
                      <Button label="Hapus" variant="ghost" onClick={() => setHapusSetelan(s)} />
                    </HStack>
                  ),
                },
              ]}
              emptyState={
                <Text type="supporting">
                  {memuat ? 'Memuat setelan…' : 'Belum ada setelan tersimpan.'}
                </Text>
              }
            />
          </VStack>
        </Card>
      )}

      <KonfirmasiHapus
        terbuka={konfirmHapusDomain}
        judul="Hapus konfigurasi domain?"
        isi="Domain khusus akan dilepas dari instance ini dan sertifikatnya tidak lagi diperbarui. Aplikasi tetap berjalan di alamat bawaan."
        labelHapus="Hapus Domain"
        sibuk={sibuk}
        onBatal={() => setKonfirmHapusDomain(false)}
        onHapus={() => void hapusDomain()}
      />

      <Dialog
        isOpen={editSetelan !== null}
        onOpenChange={(o) => {
          if (!o) setEditSetelan(null);
        }}
        purpose="form"
        padding={6}
        width={520}
      >
        <VStack gap={4}>
          <Heading level={2}>Ubah Setelan</Heading>
          <Text type="supporting">{editSetelan?.key}</Text>
          <TextArea label="Nilai" value={nilaiEdit} onChange={setNilaiEdit} />
          <HStack gap={3}>
            <Button label="Batal" variant="secondary" onClick={() => setEditSetelan(null)} />
            <Button label="Simpan" variant="primary" isLoading={sibuk} onClick={() => void simpanSetelan()} />
          </HStack>
        </VStack>
      </Dialog>

      <KonfirmasiHapus
        terbuka={hapusSetelan !== null}
        judul={`Hapus setelan ${hapusSetelan?.key ?? ''}?`}
        isi="Setelan akan kembali ke nilai bawaan kode. Tindakan ini tidak dapat dibatalkan dari antarmuka."
        sibuk={sibuk}
        onBatal={() => setHapusSetelan(null)}
        onHapus={() => void hapusButirSetelan()}
      />
    </VStack>
  );
}
