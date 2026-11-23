// Halaman Webhook Astryx (Sprint 1 penuh): cermin Webhooks
// klasik di atas API yang sama — daftar webhook (URL,
// peristiwa, status aktif), buat webhook dengan langganan
// peristiwa per centang, toggle aktif, uji kirim, hapus
// berkonfirmasi, dan riwayat pengiriman beserta detailnya.
//
// Catatan kontrak: client.ts TIDAK menyediakan
// api.webhooks.update dan halaman klasik pun tidak punya
// edit webhook — jadi permukaan ini memang tanpa edit,
// bukan kekurangan salinan. Secret WAJIB diisi mengikuti
// validasi klasik (payload selalu ditandatangani secret).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { api, ApiError } from '../api/client';
import { formatTanggalWaktu } from '../lib/formatWaktu';
import { labelStatusPengiriman } from '../lib/labelStatus';
import type { Webhook, WebhookDelivery } from '../types';
import { KonfirmasiHapus, useBeritahu, TabelData } from './bantuan';

// Daftar peristiwa yang sama persis dengan halaman klasik.
const PERISTIWA_TERSEDIA = [
  '*',
  'request.completed',
  'request.failed',
  'provider.unhealthy',
  'provider.recovered',
  'circuit.opened',
  'circuit.closed',
  'budget.threshold',
  'budget.exceeded',
  'ratelimit.exceeded',
  'content.blocked',
  'api_key.created',
  'api_key.revoked',
  'ban.created',
];

function pesanGalat(err: unknown, cadangan: string): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return cadangan;
}

function varianPengiriman(
  status: string,
): 'success' | 'warning' | 'error' | 'neutral' {
  if (status === 'delivered') return 'success';
  if (status === 'failed' || status === 'abandoned') return 'error';
  if (status === 'pending' || status === 'delivering') return 'warning';
  return 'neutral';
}

export function WebhookAstryx() {
  const beritahu = useBeritahu();
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState<string | null>(null);

  // Keadaan aksi per baris (penjaga klik ganda, pola klasik).
  const [idSibuk, setIdSibuk] = useState<string | null>(null);
  const [mengujiId, setMengujiId] = useState<string | null>(null);
  const [targetHapus, setTargetHapus] = useState<Webhook | null>(null);
  const [menghapus, setMenghapus] = useState(false);
  const hapusBerjalanRef = useRef(false);

  // Dialog buat webhook.
  const [buatTerbuka, setBuatTerbuka] = useState(false);
  const [menyimpan, setMenyimpan] = useState(false);
  const [nama, setNama] = useState('');
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [peristiwa, setPeristiwa] = useState<string[]>([]);
  const [galatForm, setGalatForm] = useState<string | null>(null);

  // Dialog riwayat pengiriman.
  const [pilihan, setPilihan] = useState<Webhook | null>(null);
  const [pengiriman, setPengiriman] = useState<WebhookDelivery[]>([]);
  const [memuatPengiriman, setMemuatPengiriman] = useState(false);
  const [galatPengiriman, setGalatPengiriman] = useState<string | null>(null);
  const [kursorBerikut, setKursorBerikut] = useState<string | undefined>(undefined);
  const [memuatLanjutan, setMemuatLanjutan] = useState(false);
  const pengirimanReqRef = useRef(0);

  // Dialog detail pengiriman.
  const [detail, setDetail] = useState<WebhookDelivery | null>(null);
  const [memuatDetail, setMemuatDetail] = useState(false);

  const muat = useCallback(async () => {
    setMemuat(true);
    try {
      const res = await api.webhooks.list();
      setWebhooks(res.items || []);
      setGalat(null);
    } catch (err) {
      setGalat(pesanGalat(err, 'Gagal memuat daftar webhook.'));
    } finally {
      setMemuat(false);
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  const alihkanPeristiwa = (ev: string, tercentang: boolean) => {
    setPeristiwa((d) =>
      tercentang ? [...d, ev] : d.filter((e) => e !== ev),
    );
  };

  const bukaBuat = () => {
    setNama('');
    setUrl('');
    setSecret('');
    setPeristiwa([]);
    setGalatForm(null);
    setBuatTerbuka(true);
  };

  const simpanBuat = async () => {
    if (menyimpan) return;
    // Validasi klien mencerminkan aturan server, sama seperti
    // halaman klasik: nama wajib, URL http/https sah, secret
    // wajib (payload selalu ditandatangani).
    const namaRapi = nama.trim();
    if (!namaRapi) {
      setGalatForm('Nama webhook wajib diisi.');
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(url.trim());
    } catch {
      setGalatForm('URL webhook tidak valid.');
      return;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      setGalatForm('URL webhook harus diawali http:// atau https://.');
      return;
    }
    if (!secret.trim()) {
      setGalatForm(
        'Secret wajib diisi: payload webhook selalu ditandatangani dengan secret ini.',
      );
      return;
    }
    setGalatForm(null);
    setMenyimpan(true);
    try {
      await api.webhooks.create({
        name: namaRapi,
        url: url.trim(),
        secret: secret.trim(),
        // Kosong berarti berlangganan semua event — dinyatakan
        // eksplisit sebagai '*' karena server menolak daftar
        // event kosong (pola klasik).
        events: peristiwa.length > 0 ? peristiwa : ['*'],
        enabled: true,
      });
      beritahu('Webhook baru berhasil didaftarkan.');
      setBuatTerbuka(false);
      void muat();
    } catch (err) {
      beritahu(pesanGalat(err, 'Gagal mendaftarkan webhook.'), 'error');
    } finally {
      setMenyimpan(false);
    }
  };

  const alihkanAktif = async (wh: Webhook, aktif: boolean) => {
    if (idSibuk === wh.id) return;
    setIdSibuk(wh.id);
    try {
      await api.webhooks.toggle(wh.id, aktif);
      beritahu(aktif ? 'Webhook diaktifkan.' : 'Webhook dinonaktifkan.');
      void muat();
    } catch (err) {
      beritahu(pesanGalat(err, 'Gagal mengubah status webhook.'), 'error');
    } finally {
      setIdSibuk(null);
    }
  };

  const ujiKirim = async (wh: Webhook) => {
    // Uji kirim BUKAN idempotent — penjaga per baris menahan
    // klik ganda agar tidak ada dua payload uji terkirim.
    if (mengujiId === wh.id) return;
    setMengujiId(wh.id);
    try {
      const res = await api.webhooks.test(wh.id);
      const kode = typeof res.status === 'number' ? res.status : res.status_code;
      const gagal =
        res.status === 'failed' || (typeof kode === 'number' && kode >= 400);
      if (!gagal) {
        beritahu(
          `Uji coba webhook terkirim. Status: ${res.status}, Durasi: ${res.duration_ms}ms`,
        );
      } else {
        beritahu(
          `Uji coba webhook gagal (Status: ${res.status}${res.error ? `: ${res.error}` : ''})`,
          'error',
        );
      }
      if (pilihan?.id === wh.id) {
        void muatPengiriman(wh.id);
      }
    } catch (err) {
      beritahu(pesanGalat(err, 'Gagal menguji webhook.'), 'error');
    } finally {
      setMengujiId(null);
    }
  };

  const jalankanHapus = async () => {
    if (!targetHapus || hapusBerjalanRef.current) return;
    hapusBerjalanRef.current = true;
    setMenghapus(true);
    try {
      await api.webhooks.delete(targetHapus.id);
      beritahu('Webhook berhasil dihapus.');
      if (pilihan?.id === targetHapus.id) setPilihan(null);
      setTargetHapus(null);
      void muat();
    } catch (err) {
      beritahu(pesanGalat(err, 'Gagal menghapus webhook.'), 'error');
    } finally {
      hapusBerjalanRef.current = false;
      setMenghapus(false);
    }
  };

  const muatPengiriman = async (id: string, kursor?: string) => {
    const reqId = ++pengirimanReqRef.current;
    if (kursor) setMemuatLanjutan(true);
    else setMemuatPengiriman(true);
    try {
      const res = await api.webhooks.getDeliveries(
        id,
        kursor ? { cursor: kursor } : undefined,
      );
      if (pengirimanReqRef.current !== reqId) return;
      setPengiriman((lama) =>
        kursor ? [...lama, ...(res.items || [])] : res.items || [],
      );
      setKursorBerikut(res.next_cursor);
      setGalatPengiriman(null);
    } catch (err) {
      if (pengirimanReqRef.current !== reqId) return;
      // Kegagalan dicatat sebagai KEADAAN (pola klasik B-415):
      // daftar kosong sesudah galat berarti belum terukur,
      // bukan "belum ada riwayat".
      setGalatPengiriman(pesanGalat(err, 'Gagal memuat riwayat pengiriman.'));
    } finally {
      if (pengirimanReqRef.current === reqId) {
        setMemuatPengiriman(false);
        setMemuatLanjutan(false);
      }
    }
  };

  const bukaRiwayat = (wh: Webhook) => {
    setPilihan(wh);
    setPengiriman([]);
    setKursorBerikut(undefined);
    setGalatPengiriman(null);
    setDetail(null);
    void muatPengiriman(wh.id);
  };

  const bukaDetail = async (pengirimanId: number) => {
    setMemuatDetail(true);
    setDetail(null);
    try {
      const res = await api.webhooks.getDelivery(String(pengirimanId));
      setDetail(res);
    } catch (err) {
      beritahu(pesanGalat(err, 'Gagal memuat detail pengiriman.'), 'error');
    } finally {
      setMemuatDetail(false);
    }
  };

  return (
    <VStack gap={6}>
      <HStack gap={4}>
        <VStack gap={1}>
          <Heading level={1}>Webhook</Heading>
          <Text type="supporting">
            Kelola endpoint webhook penerima notifikasi peristiwa gateway
            dan lihat riwayat pengirimannya.
          </Text>
        </VStack>
        <Button label="Buat Webhook" variant="primary" onClick={bukaBuat} />
      </HStack>

      {galat && (
        <Banner
          status="error"
          title="Daftar webhook gagal dimuat"
          description={galat}
        />
      )}

      {memuat && webhooks.length === 0 ? (
        <Text type="supporting">Memuat daftar webhook…</Text>
      ) : galat && webhooks.length === 0 ? (
        <Text type="supporting">Daftar webhook belum dapat dimuat.</Text>
      ) : (
        <TabelData
          data={webhooks}
          idKey="id"
          columns={[
            {
              key: 'name',
              header: 'Nama',
              renderCell: (wh: Webhook) => wh.name,
            },
            {
              key: 'url',
              header: 'URL',
              renderCell: (wh: Webhook) => wh.url,
            },
            {
              key: 'events',
              header: 'Peristiwa',
              renderCell: (wh: Webhook) =>
                wh.events.length > 0 ? wh.events.join(', ') : 'Semua Event',
            },
            {
              key: 'enabled',
              header: 'Aktif',
              renderCell: (wh: Webhook) => (
                <Switch
                  label={`Aktifkan webhook ${wh.name}`}
                  value={wh.enabled}
                  onChange={(aktif) => void alihkanAktif(wh, aktif)}
                />
              ),
            },
            {
              key: 'last_delivery_at',
              header: 'Pengiriman Terakhir',
              renderCell: (wh: Webhook) =>
                wh.last_delivery_at
                  ? `${labelStatusPengiriman(wh.last_delivery_status)} · ${formatTanggalWaktu(wh.last_delivery_at)}`
                  : 'Belum pernah',
            },
            {
              key: 'aksi',
              header: 'Aksi',
              renderCell: (wh: Webhook) => (
                <HStack gap={2}>
                  <Button
                    label="Uji"
                    variant="secondary"
                    isLoading={mengujiId === wh.id}
                    onClick={() => void ujiKirim(wh)}
                  />
                  <Button
                    label="Riwayat"
                    variant="secondary"
                    onClick={() => bukaRiwayat(wh)}
                  />
                  <Button
                    label="Hapus"
                    variant="ghost"
                    onClick={() => setTargetHapus(wh)}
                  />
                </HStack>
              ),
            },
          ]}
          emptyState={
            <Text type="supporting">
              Belum ada webhook terkonfigurasi. Buat webhook pertama untuk
              mengirim event waktu-nyata ke endpoint HTTP/HTTPS eksternal
              secara otomatis.
            </Text>
          }
        />
      )}

      {/* Dialog buat webhook */}
      <Dialog
        isOpen={buatTerbuka}
        onOpenChange={(o) => {
          if (!o) setBuatTerbuka(false);
        }}
        purpose="form"
        padding={6}
      >
        <VStack gap={4}>
          <Heading level={2}>Tambah Webhook</Heading>
          {galatForm && (
            <Banner status="error" title="Data webhook tidak lengkap" description={galatForm} />
          )}
          <TextInput
            label="Nama"
            value={nama}
            onChange={setNama}
            description="Contoh: Slack Alerts"
          />
          <TextInput
            label="URL Endpoint"
            type="url"
            value={url}
            onChange={setUrl}
            description="https://…"
          />
          <TextInput
            label="Secret"
            type="password"
            value={secret}
            onChange={setSecret}
            description="Wajib: payload webhook selalu ditandatangani dengan secret ini."
          />
          <VStack gap={2}>
            <Text type="label">Langganan Event</Text>
            {PERISTIWA_TERSEDIA.map((ev) => (
              <CheckboxInput
                key={ev}
                label={ev}
                value={peristiwa.includes(ev)}
                onChange={(tercentang) => alihkanPeristiwa(ev, tercentang)}
              />
            ))}
            <Text type="supporting">
              Biarkan kosong untuk berlangganan semua event.
            </Text>
          </VStack>
          <HStack gap={3}>
            <Button
              label="Batal"
              variant="secondary"
              onClick={() => setBuatTerbuka(false)}
            />
            <Button
              label="Simpan Webhook"
              variant="primary"
              isLoading={menyimpan}
              onClick={() => void simpanBuat()}
            />
          </HStack>
        </VStack>
      </Dialog>

      {/* Dialog riwayat pengiriman */}
      <Dialog
        isOpen={pilihan !== null}
        onOpenChange={(o) => {
          if (!o) setPilihan(null);
        }}
        purpose="form"
        padding={6}
      >
        <VStack gap={4}>
          <Heading level={2}>
            {pilihan ? `Pengiriman Webhook — ${pilihan.name}` : 'Pengiriman Webhook'}
          </Heading>
          {galatPengiriman && pengiriman.length > 0 && (
            <Banner
              status="warning"
              title="Riwayat di bawah mungkin basi"
              description={`Muat ulang gagal: ${galatPengiriman}`}
            />
          )}
          {memuatPengiriman ? (
            <Text type="supporting">Memuat riwayat pengiriman…</Text>
          ) : galatPengiriman && pengiriman.length === 0 ? (
            <Text type="supporting">Riwayat pengiriman belum dapat dimuat.</Text>
          ) : (
            <TabelData
              data={pengiriman}
              idKey="id"
              columns={[
                {
                  key: 'status',
                  header: 'Status',
                  renderCell: (d: WebhookDelivery) => (
                    <HStack gap={2}>
                      <StatusDot
                        variant={varianPengiriman(d.status)}
                        label={labelStatusPengiriman(d.status)}
                      />
                      <Text>{labelStatusPengiriman(d.status)}</Text>
                    </HStack>
                  ),
                },
                {
                  key: 'event',
                  header: 'Peristiwa',
                  renderCell: (d: WebhookDelivery) => d.event,
                },
                {
                  key: 'created_at',
                  header: 'Waktu',
                  renderCell: (d: WebhookDelivery) =>
                    formatTanggalWaktu(d.created_at),
                },
                {
                  key: 'attempt_count',
                  header: 'Percobaan',
                  renderCell: (d: WebhookDelivery) => String(d.attempt_count),
                },
                {
                  key: 'response_status_code',
                  header: 'HTTP',
                  renderCell: (d: WebhookDelivery) =>
                    d.response_status_code ? String(d.response_status_code) : '-',
                },
                {
                  key: 'aksi',
                  header: 'Aksi',
                  renderCell: (d: WebhookDelivery) => (
                    <Button
                      label="Detail"
                      variant="secondary"
                      onClick={() => void bukaDetail(d.id)}
                    />
                  ),
                },
              ]}
              emptyState={
                <Text type="supporting">Belum ada riwayat pengiriman.</Text>
              }
            />
          )}
          {kursorBerikut && pilihan && (
            <Button
              label="Muat Lebih Banyak…"
              variant="secondary"
              isLoading={memuatLanjutan}
              onClick={() => void muatPengiriman(pilihan.id, kursorBerikut)}
            />
          )}
          <Button
            label="Tutup"
            variant="secondary"
            onClick={() => setPilihan(null)}
          />
        </VStack>
      </Dialog>

      {/* Dialog detail pengiriman */}
      <Dialog
        isOpen={memuatDetail || detail !== null}
        onOpenChange={(o) => {
          if (!o) {
            setDetail(null);
            setMemuatDetail(false);
          }
        }}
        purpose="form"
        padding={6}
      >
        <VStack gap={4}>
          <Heading level={2}>Detail Pengiriman</Heading>
          {memuatDetail ? (
            <Text type="supporting">Memuat detail…</Text>
          ) : detail ? (
            <VStack gap={3}>
              <HStack gap={3}>
                <StatusDot
                  variant={varianPengiriman(detail.status)}
                  label={labelStatusPengiriman(detail.status)}
                />
                <Text>{labelStatusPengiriman(detail.status)}</Text>
                <Text type="supporting">
                  Kode Respons: {detail.response_status_code || '-'}
                </Text>
              </HStack>
              <Text type="label">Payload Permintaan</Text>
              <Text>
                {detail.payload
                  ? JSON.stringify(detail.payload, null, 2)
                  : 'Tidak ada payload tersedia'}
              </Text>
              <Text type="label">Respons / Galat</Text>
              <Text>{detail.error_message || 'Berhasil'}</Text>
            </VStack>
          ) : (
            <Text type="supporting">Gagal memuat detail.</Text>
          )}
          <Button
            label="Tutup"
            variant="secondary"
            onClick={() => {
              setDetail(null);
              setMemuatDetail(false);
            }}
          />
        </VStack>
      </Dialog>

      <KonfirmasiHapus
        terbuka={targetHapus !== null}
        judul="Hapus Webhook?"
        isi={
          targetHapus
            ? `Anda yakin ingin menghapus webhook "${targetHapus.name}"? Penghapusan bersifat permanen.`
            : ''
        }
        sibuk={menghapus}
        onBatal={() => setTargetHapus(null)}
        onHapus={() => void jalankanHapus()}
      />
    </VStack>
  );
}
