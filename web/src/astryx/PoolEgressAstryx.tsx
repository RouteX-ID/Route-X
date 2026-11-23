// Halaman Pool Egress Astryx (Sprint 1 penuh): cermin Egress
// klasik di atas API yang sama — daftar pool proxy keluar
// beserta URL tersamar, protokol, wilayah, dan kesehatan
// terakhirnya; buat, edit, uji ping, dan hapus berkonfirmasi.
//
// Semantik pool mengikuti klasik: SATU pool = SATU jalur
// bernama dengan satu URL proxy. Field `weight` pada tipe
// EgressPool mati di API (tidak memengaruhi perutean), jadi
// tidak ditampilkan dan tidak diedit di sini.
//
// Catatan kontrak: client.ts tidak punya toggle khusus
// egress — klasik mengubah `enabled` lewat api.egress.update
// (drawer edit), jadi sakelar aktif di sini memakai update
// yang sama. Penyediaan otomatis relay cloud (Cloudflare/
// Deno) dari klasik TIDAK disalin: di luar cakupan permukaan
// ini dan butuh kredensial pihak ketiga per operasi.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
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
import { formatTanggalWaktu } from '../lib/formatWaktu';
import { labelStatusEgress } from '../lib/labelStatus';
import type { EgressPool } from '../types';
import { KonfirmasiHapus, useBeritahu, TabelData } from './bantuan';

const PILIHAN_PROTOKOL = [
  { value: 'socks5', label: 'SOCKS5 Proxy' },
  { value: 'http', label: 'HTTP Proxy' },
  { value: 'https', label: 'HTTPS Proxy' },
];

function pesanGalat(err: unknown, cadangan: string): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return cadangan;
}

export function PoolEgressAstryx() {
  const beritahu = useBeritahu();
  const [pools, setPools] = useState<EgressPool[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState<string | null>(null);

  const [mengujiId, setMengujiId] = useState<string | null>(null);
  const [mengalihkanId, setMengalihkanId] = useState<string | null>(null);
  const [targetHapus, setTargetHapus] = useState<EgressPool | null>(null);
  const [menghapus, setMenghapus] = useState(false);
  const hapusBerjalanRef = useRef(false);

  // Dialog buat & edit berbagi bentuk form; `editPool` null
  // berarti mode buat.
  const [formTerbuka, setFormTerbuka] = useState(false);
  const [editPool, setEditPool] = useState<EgressPool | null>(null);
  const [menyimpan, setMenyimpan] = useState(false);
  const [nama, setNama] = useState('');
  const [deskripsi, setDeskripsi] = useState('');
  const [jenis, setJenis] = useState('socks5');
  const [proxyUrl, setProxyUrl] = useState('');
  const [wilayah, setWilayah] = useState('auto');
  const [galatForm, setGalatForm] = useState<string | null>(null);

  const muat = useCallback(async () => {
    setMemuat(true);
    try {
      const res = await api.egress.list();
      setPools(res.items || []);
      setGalat(null);
    } catch (err) {
      setGalat(pesanGalat(err, 'Gagal memuat daftar pool egress.'));
    } finally {
      setMemuat(false);
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  // B-691 (pola klasik): muat ulang gagal saat daftar lama
  // masih tampil berarti datanya basi — aksi tulis atas
  // barisnya dibekukan sampai muatan segar berhasil.
  const sumberBasi = galat !== null && pools.length > 0;

  const bukaBuat = () => {
    setEditPool(null);
    setNama('');
    setDeskripsi('');
    setJenis('socks5');
    setProxyUrl('');
    setWilayah('auto');
    setGalatForm(null);
    setFormTerbuka(true);
  };

  const bukaEdit = (pool: EgressPool) => {
    if (sumberBasi) return;
    setEditPool(pool);
    setNama(pool.name);
    setDeskripsi(pool.description || '');
    setJenis(pool.kind || 'socks5');
    // URL proxy tidak pernah dikembalikan API (hanya petunjuk
    // tersamar); kosong di sini berarti "tidak diubah".
    setProxyUrl('');
    setWilayah(pool.region || 'auto');
    setGalatForm(null);
    setFormTerbuka(true);
  };

  const simpan = async () => {
    if (menyimpan) return;
    // Validasi klien klasik B-1019: nama wajib; URL proxy
    // wajib saat buat, opsional saat edit (kosong = tetap).
    if (!nama.trim()) {
      setGalatForm('Nama pool wajib diisi.');
      return;
    }
    if (!editPool && !proxyUrl.trim()) {
      setGalatForm('Proxy URL wajib diisi.');
      return;
    }
    setGalatForm(null);
    setMenyimpan(true);
    try {
      if (editPool) {
        const payload: Partial<EgressPool> & { proxy_url?: string } = {
          name: nama.trim(),
          description: deskripsi,
          kind: jenis,
          region: wilayah,
        };
        if (proxyUrl.trim()) payload.proxy_url = proxyUrl.trim();
        await api.egress.update(editPool.id, payload);
        beritahu('Egress proxy pool berhasil diperbarui.');
      } else {
        await api.egress.create({
          name: nama.trim(),
          description: deskripsi,
          kind: jenis,
          region: wilayah,
          proxy_url: proxyUrl.trim(),
        });
        beritahu('Egress proxy pool baru berhasil ditambahkan.');
      }
      setFormTerbuka(false);
      void muat();
    } catch (err) {
      beritahu(
        pesanGalat(
          err,
          editPool
            ? 'Gagal memperbarui egress pool.'
            : 'Gagal membuat egress pool.',
        ),
        'error',
      );
    } finally {
      setMenyimpan(false);
    }
  };

  const alihkanAktif = async (pool: EgressPool, aktif: boolean) => {
    if (sumberBasi || mengalihkanId === pool.id) return;
    setMengalihkanId(pool.id);
    try {
      await api.egress.update(pool.id, { enabled: aktif });
      beritahu(
        aktif
          ? `Pool "${pool.name}" diaktifkan.`
          : `Pool "${pool.name}" dinonaktifkan.`,
      );
      void muat();
    } catch (err) {
      beritahu(pesanGalat(err, 'Gagal mengubah status pool egress.'), 'error');
    } finally {
      setMengalihkanId(null);
    }
  };

  const ujiPing = async (pool: EgressPool) => {
    // Penjaga per baris (pola klasik B-1027): tidak ada uji
    // kedua atas pool yang sama selama uji pertama berjalan.
    if (mengujiId === pool.id) return;
    setMengujiId(pool.id);
    try {
      const res = await api.egress.test(pool.id);
      const sehat =
        (res.status === 'healthy' || res.success === true) &&
        typeof res.latency_ms === 'number';
      if (sehat) {
        const rincian = [
          `Latensi ${res.latency_ms} ms`,
          res.exit_ip ? `IP keluar ${res.exit_ip}` : null,
          res.country ? `Negara ${res.country}` : null,
          res.datacenter ? `Pusat data ${res.datacenter}` : null,
        ]
          .filter(Boolean)
          .join(' · ');
        beritahu(`Uji ping "${pool.name}" sehat. ${rincian}`);
      } else {
        beritahu(
          res.message ||
            res.error ||
            'Proxy tidak merespons atau rute koneksi terputus.',
          'error',
        );
      }
      void muat();
    } catch (err) {
      beritahu(pesanGalat(err, 'Uji koneksi egress gagal.'), 'error');
    } finally {
      setMengujiId(null);
    }
  };

  const jalankanHapus = async () => {
    if (!targetHapus || hapusBerjalanRef.current) return;
    hapusBerjalanRef.current = true;
    setMenghapus(true);
    try {
      await api.egress.delete(targetHapus.id);
      beritahu(`Egress pool "${targetHapus.name}" berhasil dihapus.`);
      setTargetHapus(null);
      void muat();
    } catch (err) {
      beritahu(pesanGalat(err, 'Gagal menghapus egress pool.'), 'error');
    } finally {
      hapusBerjalanRef.current = false;
      setMenghapus(false);
    }
  };

  return (
    <VStack gap={6}>
      <HStack gap={4}>
        <VStack gap={1}>
          <Heading level={1}>Pool Egress</Heading>
          <Text type="supporting">
            Kelola pool proxy keluar untuk koneksi gateway ke penyedia.
            Satu pool adalah satu jalur bernama dengan satu URL proxy.
          </Text>
        </VStack>
        <HStack gap={2}>
          <Button
            label="Segarkan"
            variant="secondary"
            isLoading={memuat}
            onClick={() => void muat()}
          />
          <Button label="Tambah Pool" variant="primary" onClick={bukaBuat} />
        </HStack>
      </HStack>

      {galat && (
        <Banner
          status="error"
          title={
            sumberBasi
              ? 'Muat ulang gagal — daftar di bawah adalah data terakhir'
              : 'Daftar pool egress gagal dimuat'
          }
          description={galat}
        />
      )}

      {memuat && pools.length === 0 ? (
        <Text type="supporting">Memuat daftar pool egress…</Text>
      ) : galat && pools.length === 0 ? (
        <Text type="supporting">
          Pool egress belum dapat dimuat. Gunakan tombol Segarkan untuk
          mencoba lagi.
        </Text>
      ) : (
        <TabelData
          data={pools}
          idKey="id"
          columns={[
            {
              key: 'name',
              header: 'Nama',
              renderCell: (p: EgressPool) => p.name || 'tanpa nama',
            },
            {
              key: 'kind',
              header: 'Protokol · Wilayah',
              renderCell: (p: EgressPool) =>
                `${(p.kind || 'proksi').toUpperCase()} · ${p.region || 'Global'}`,
            },
            {
              key: 'masked_hint',
              header: 'URL Proxy',
              renderCell: (p: EgressPool) => p.masked_hint || '[Terenkripsi]',
            },
            {
              key: 'last_health_status',
              header: 'Kesehatan Terakhir',
              renderCell: (p: EgressPool) =>
                p.last_health_status === 'healthy' ? (
                  <HStack gap={2}>
                    <StatusDot variant="success" label="Sehat" />
                    <Text>
                      Sehat
                      {p.last_latency_ms != null && p.last_latency_ms > 0
                        ? ` (${p.last_latency_ms} ms)`
                        : ''}
                    </Text>
                  </HStack>
                ) : p.last_health_status === 'unhealthy' ? (
                  <HStack gap={2}>
                    <StatusDot variant="error" label="Tidak sehat" />
                    <Text>Tidak sehat</Text>
                  </HStack>
                ) : (
                  <Text type="supporting">Belum pernah diuji</Text>
                ),
            },
            {
              key: 'last_health_at',
              header: 'Terakhir Dicek',
              renderCell: (p: EgressPool) =>
                p.last_health_at ? formatTanggalWaktu(p.last_health_at) : '-',
            },
            {
              key: 'enabled',
              header: 'Aktif',
              renderCell: (p: EgressPool) => (
                <Switch
                  label={`Aktifkan pool ${p.name}`}
                  value={p.enabled}
                  onChange={(aktif) => void alihkanAktif(p, aktif)}
                />
              ),
            },
            {
              key: 'aksi',
              header: 'Aksi',
              renderCell: (p: EgressPool) => (
                <HStack gap={2}>
                  <Button
                    label="Uji Ping"
                    variant="secondary"
                    isLoading={mengujiId === p.id}
                    onClick={() => void ujiPing(p)}
                  />
                  <Button
                    label="Edit"
                    variant="secondary"
                    onClick={() => bukaEdit(p)}
                  />
                  <Button
                    label="Hapus"
                    variant="ghost"
                    onClick={() => {
                      if (!sumberBasi) setTargetHapus(p);
                    }}
                  />
                </HStack>
              ),
            },
          ]}
          emptyState={
            <Text type="supporting">
              Belum ada egress proxy pool. Tambahkan proxy keluar untuk
              menyembunyikan IP gateway atau melewati pemblokiran wilayah
              AI.
            </Text>
          }
        />
      )}

      {pools.length > 0 && (
        <Text type="supporting">
          Status aktif: {pools.filter((p) => p.enabled).length} dari{' '}
          {pools.length} pool {labelStatusEgress('active').toLowerCase()}.
        </Text>
      )}

      {/* Dialog buat / edit pool */}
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
            {editPool ? 'Edit Egress Pool' : 'Tambah Egress Proxy Pool'}
          </Heading>
          {galatForm && (
            <Banner status="error" title="Data egress tidak lengkap" description={galatForm} />
          )}
          <TextInput
            label="Nama Pool"
            value={nama}
            onChange={setNama}
            description="Contoh: residential-sg-1 atau my-proxy"
          />
          <TextInput
            label="Deskripsi"
            value={deskripsi}
            onChange={setDeskripsi}
            description="Catatan bebas untuk pool ini (opsional)"
          />
          <Selector
            label="Protokol Proxy"
            options={PILIHAN_PROTOKOL}
            value={jenis}
            onChange={setJenis}
          />
          <TextInput
            label={editPool ? 'Proxy URL Lengkap (kosongkan bila tidak diubah)' : 'Proxy URL Lengkap'}
            type="password"
            value={proxyUrl}
            onChange={setProxyUrl}
            description={
              editPool
                ? `Saat ini: ${editPool.masked_hint || '[Terenkripsi]'}`
                : 'Contoh: socks5://user:pass@host:1080'
            }
          />
          <TextInput
            label="Wilayah (Region)"
            value={wilayah}
            onChange={setWilayah}
            description="auto / ap-southeast-1"
          />
          <HStack gap={3}>
            <Button
              label="Batal"
              variant="secondary"
              onClick={() => setFormTerbuka(false)}
            />
            <Button
              label={editPool ? 'Simpan Perubahan' : 'Simpan Egress Pool'}
              variant="primary"
              isLoading={menyimpan}
              onClick={() => void simpan()}
            />
          </HStack>
        </VStack>
      </Dialog>

      <KonfirmasiHapus
        terbuka={targetHapus !== null}
        judul="Hapus Egress Pool?"
        isi={
          targetHapus
            ? `Hapus egress pool "${targetHapus.name}"? Upstream provider terkait akan beralih ke koneksi langsung secara otomatis.`
            : ''
        }
        sibuk={menghapus}
        onBatal={() => setTargetHapus(null)}
        onHapus={() => void jalankanHapus()}
      />
    </VStack>
  );
}
