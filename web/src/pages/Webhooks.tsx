import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { Webhook, WebhookDelivery } from '../types';
import { EmptyState } from '../components/common/EmptyState';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Drawer } from '../components/common/Drawer';
import { Modal } from '../components/common/Modal';
import { Checkbox } from '../components/common/Checkbox';
import { GalatField } from '../components/common/GalatField';
import { Tooltip } from '../components/common/Tooltip';
import { PageHeader } from '../components/common/PageHeader';
import { Webhook as WebhookIcon, Plus, Trash2, Zap, Play, ChevronRight, Eye, EyeOff } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { QueryError } from '../components/common/QueryError';
import { PenandaDataTerakhir } from '../components/common/PenandaDataTerakhir';
import { getErrorMessage } from '../utils/error';
import { keadaanMuat } from '../lib/keadaanMuat';
import { formatTanggalWaktu } from '../lib/formatWaktu';
import { labelStatusPengiriman } from '../lib/labelStatus';
import { useDaftarkanPemeriksaKotor } from '../lib/useDaftarkanPemeriksaKotor';

export const Webhooks: React.FC = () => {
  const { toast, confirmModal } = useToast();
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  // B-984/B-985: webhook yang sedang ditoggle / diuji — tombol
  // toggle dan tombol Uji kartu itu nonaktif selama aksinya
  // berjalan, mengikuti pola penjaga per-item (togglingProviderId).
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  // B-1072 (Putaran #20 K-02): webhook yang sedang dihapus —
  // pola B-1050: ref sinkron menahan klik kedua bahkan sebelum
  // render ulang; state-nya menonaktifkan tombol Hapus kartu.
  const [deletingWebhookId, setDeletingWebhookId] = useState<string | null>(null);
  const deletingWebhookIdRef = useRef<string | null>(null);
  const [showSecret, setShowSecret] = useState(false);
  const [newWebhook, setNewWebhook] = useState({ name: '', url: '', events: [] as string[], secret: '', enabled: true });
  // B-942: galat validasi form buat webhook terhubung ke field
  // pemiliknya (GalatField pola B-812); toast dipertahankan sebagai
  // pengumuman tambahan (pola B-926).
  const [galatWebhook, setGalatWebhook] = useState<{ field: 'name' | 'url' | 'secret'; pesan: string } | null>(null);
  
  const [selectedWebhook, setSelectedWebhook] = useState<Webhook | null>(null);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [deliveriesLoading, setDeliveriesLoading] = useState(false);
  // B-415: galat muat riwayat pengiriman (keadaan persisten di
  // samping toast) untuk gerbang klaim kosong drawer.
  const [deliveriesError, setDeliveriesError] = useState<string | null>(null);

  const [selectedDeliveryId, setSelectedDeliveryId] = useState<number | null>(null);
  const [deliveryDetails, setDeliveryDetails] = useState<WebhookDelivery | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  // B-1234 (Putaran Bersih UI/UX #27): daftarkan draf form buat
  // webhook ke penjaga navigasi global selama drawer buat terbuka;
  // kotor = newWebhook berbeda dari bentuk awal kosongnya
  // (perbandingan potret JSON, pola drawer lain di repo).
  useDaftarkanPemeriksaKotor(
    isCreateOpen,
    JSON.stringify(newWebhook) !==
      JSON.stringify({ name: '', url: '', events: [], secret: '', enabled: true }),
  );

  const availableEvents = ["*","request.completed","request.failed","provider.unhealthy","provider.recovered","circuit.opened","circuit.closed","budget.threshold","budget.exceeded","ratelimit.exceeded","content.blocked","api_key.created","api_key.revoked","ban.created"];

  const loadWebhooks = async () => {
    try {
      setLoading(true);
      const res = await api.webhooks.list();
      setWebhooks(res.items || []);
      setError(null);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Gagal memuat daftar webhook.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadWebhooks();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    if (creating) return;
    // Validasi di klien mencerminkan aturan server (audit3 V-FF-14): nama
    // hanya spasi dan URL sampah dulu lolos cek falsy lalu meledak sebagai
    // error buram; secret kosong dulu diterima lalu tanda tangannya bisa
    // dipalsukan siapa pun.
    const name = newWebhook.name.trim();
    if (!name) {
      setGalatWebhook({ field: 'name', pesan: 'Nama webhook wajib diisi.' });
      toast.error('Nama webhook wajib diisi.', 'Data Webhook Tidak Lengkap');
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(newWebhook.url.trim());
    } catch {
      setGalatWebhook({ field: 'url', pesan: 'URL webhook tidak valid.' });
      toast.error('URL webhook tidak valid.', 'Data Webhook Tidak Lengkap');
      return;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      setGalatWebhook({ field: 'url', pesan: 'URL webhook harus diawali http:// atau https://.' });
      toast.error('URL webhook harus diawali http:// atau https://.', 'Data Webhook Tidak Lengkap');
      return;
    }
    if (!newWebhook.secret.trim()) {
      setGalatWebhook({
        field: 'secret',
        pesan: 'Secret wajib diisi: payload webhook selalu ditandatangani dengan secret ini.',
      });
      toast.error('Secret wajib diisi: payload webhook selalu ditandatangani dengan secret ini.', 'Data Webhook Tidak Lengkap');
      return;
    }
    setGalatWebhook(null);
    setCreating(true);
    try {
      await api.webhooks.create({
        ...newWebhook,
        name,
        url: newWebhook.url.trim(),
        // Kosong berarti berlangganan semua event — dinyatakan eksplisit
        // sebagai '*' karena server menolak daftar event kosong.
        events: newWebhook.events.length > 0 ? newWebhook.events : ['*'],
      });
      toast.success('Webhook baru berhasil didaftarkan.', 'Webhook Dibuat');
      setIsCreateOpen(false);
      setNewWebhook({ name: '', url: '', events: [], secret: '', enabled: true });
      void loadWebhooks();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Gagal mendaftarkan webhook.'));
    } finally {
      setCreating(false);
    }
  };

  const handleToggle = async (wh: Webhook) => {
    // B-984: pertahanan lapis kedua di belakang tombol kartu yang
    // nonaktif — tidak ada PUT toggle kedua atas webhook yang sama
    // selama PUT pertamanya berjalan.
    if (togglingId === wh.id) return;
    setTogglingId(wh.id);
    try {
      await api.webhooks.toggle(wh.id, !wh.enabled);
      toast.success(!wh.enabled ? 'Webhook diaktifkan.' : 'Webhook dinonaktifkan.', 'Status Webhook Diubah');
      void loadWebhooks();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Gagal mengubah status webhook.'));
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async (wh: Webhook) => {
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — hapus kedua selagi konfirmasi/
    // DELETE pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan DELETE kedua.
    if (deletingWebhookIdRef.current !== null) return;
    deletingWebhookIdRef.current = wh.id;
    setDeletingWebhookId(wh.id);
    try {
      const ok = await confirmModal({
        title: 'Hapus Webhook?',
        message: `Anda yakin ingin menghapus webhook "${wh.name}"?`,
        confirmText: 'Ya, Hapus',
        danger: true,
      });
      if (!ok) return;
      await api.webhooks.delete(wh.id);
      toast.success('Webhook berhasil dihapus.', 'Webhook Dihapus');
      void loadWebhooks();
      if (selectedWebhook?.id === wh.id) {
        setSelectedWebhook(null);
      }
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Gagal menghapus webhook.'));
    } finally {
      deletingWebhookIdRef.current = null;
      setDeletingWebhookId(null);
    }
  };

  const handleTest = async (wh: Webhook) => {
    // B-985: pengiriman uji BUKAN idempotent — pertahanan lapis
    // kedua di belakang tombol Uji yang nonaktif, agar klik ganda
    // tidak mengirim dua payload uji ke endpoint pelanggan.
    if (testingId === wh.id) return;
    setTestingId(wh.id);
    try {
      const res = await api.webhooks.test(wh.id);
      const statusCode = typeof res.status === 'number' ? res.status : res.status_code;
      const isFailed = res.status === 'failed' || (typeof statusCode === 'number' && statusCode >= 400);

      if (!isFailed) {
        toast.success(`Uji coba webhook terkirim. Status: ${res.status}, Durasi: ${res.duration_ms}ms`, 'Uji Webhook Terkirim');
      } else {
        const errorDetail = res.error ? `: ${res.error}` : '';
        toast.error(`Uji coba webhook gagal (Status: ${res.status}${errorDetail})`, 'Uji Webhook Gagal');
      }

      // Reload deliveries if currently viewing this webhook
      if (selectedWebhook?.id === wh.id) {
        loadDeliveries(wh.id);
      }
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Gagal menguji webhook.'));
    } finally {
      setTestingId(null);
    }
  };

  // Penjaga urutan riwayat & detail pengiriman (audit3 V-FF-21): versi lama
  // tanpa penjaga — respons webhook A yang terlambat menimpa daftar milik
  // webhook B yang sedang dibuka, dan sisa state webhook sebelumnya tetap
  // tampil selama pemuatan. Pola sama seperti allowedReqRef di APIKeys.
  const deliveriesReqRef = useRef(0);
  const deliveryDetailReqRef = useRef(0);

  // B-1442: kursor halaman riwayat berikutnya; tombol "Muat Lebih
  // Banyak" (pola AuditLogs) hanya tampil selama backend masih
  // menerbitkan next_cursor.
  const [deliveriesNextCursor, setDeliveriesNextCursor] = useState<string | undefined>(undefined);
  const [deliveriesLoadingMore, setDeliveriesLoadingMore] = useState(false);

  const loadDeliveries = async (id: string, cursor?: string) => {
    const reqId = ++deliveriesReqRef.current;
    if (cursor) {
      setDeliveriesLoadingMore(true);
    } else {
      setDeliveriesLoading(true);
    }
    try {
      const res = await api.webhooks.getDeliveries(id, cursor ? { cursor } : undefined);
      if (deliveriesReqRef.current !== reqId) return;
      // Halaman lanjutan DIGABUNG ke daftar yang tampil (pola
      // AuditLogs); muatan dari halaman pertama menggantikan.
      setDeliveries(prev => (cursor ? [...prev, ...(res.items || [])] : res.items || []));
      setDeliveriesNextCursor(res.next_cursor);
      setDeliveriesError(null);
    } catch (err: unknown) {
      if (deliveriesReqRef.current !== reqId) return;
      // B-415: kegagalan dicatat sebagai KEADAAN, bukan hanya
      // toast sesaat — tanpa ini drawer jatuh ke klaim "Belum ada
      // riwayat pengiriman." untuk daftar yang tidak pernah
      // terukur.
      setDeliveriesError(getErrorMessage(err, 'Gagal memuat riwayat pengiriman.'));
      toast.error(getErrorMessage(err, 'Gagal memuat riwayat pengiriman.'));
    } finally {
      if (deliveriesReqRef.current === reqId) {
        setDeliveriesLoading(false);
        setDeliveriesLoadingMore(false);
      }
    }
  };

  const openWebhookDeliveries = (wh: Webhook) => {
    setSelectedWebhook(wh);
    // Bersihkan sisa webhook sebelumnya SEBELUM memuat yang baru (V-FF-21).
    setDeliveries([]);
    setDeliveriesNextCursor(undefined);
    setDeliveriesError(null);
    setSelectedDeliveryId(null);
    setDeliveryDetails(null);
    void loadDeliveries(wh.id);
  };

  const loadDeliveryDetails = async (deliveryId: number) => {
    const reqId = ++deliveryDetailReqRef.current;
    setDetailsLoading(true);
    setSelectedDeliveryId(deliveryId);
    setDeliveryDetails(null);
    try {
      const res = await api.webhooks.getDelivery(deliveryId.toString());
      if (deliveryDetailReqRef.current !== reqId) return;
      setDeliveryDetails(res);
    } catch (err: unknown) {
      if (deliveryDetailReqRef.current !== reqId) return;
      toast.error(getErrorMessage(err, 'Gagal memuat detail pengiriman.'));
    } finally {
      if (deliveryDetailReqRef.current === reqId) {
        setDetailsLoading(false);
      }
    }
  };

  const toggleEvent = (ev: string) => {
    if (newWebhook.events.includes(ev)) {
      setNewWebhook({ ...newWebhook, events: newWebhook.events.filter(e => e !== ev) });
    } else {
      setNewWebhook({ ...newWebhook, events: [...newWebhook.events, ev] });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        description="Kelola endpoint webhook penerima notifikasi peristiwa gateway dan lihat riwayat pengirimannya."
        actions={
          // B-1673 (putaran review PR #21): pola B-1665 — saat daftar
          // kosong, CTA EmptyState "Buat Webhook Pertama" adalah
          // satu-satunya CTA primer; tombol header tampil lagi saat
          // ada isi atau muat gagal.
          webhooks.length > 0 || (!loading && error != null) ? (
            <Button variant="primary" size="sm" onClick={() => setIsCreateOpen(true)} icon={<Plus className="w-4 h-4" />}>
              Buat Webhook
            </Button>
          ) : undefined
        }
      />

      {/* B04: pola baku galat — QueryError sebaris + penanda data
          terakhir; daftar yang sudah termuat tetap tampil, bukan
          layar-penuh yang membuang konteks halaman. */}
      {error && <QueryError message={error} onRetry={loadWebhooks} />}
      {error != null && webhooks.length > 0 && <PenandaDataTerakhir />}

      {loading && webhooks.length === 0 ? (
        <div className="divide-y divide-border/60 animate-pulse" aria-hidden="true">
          {[1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3 py-4">
              <div className="space-y-2 flex-1">
                <div className="h-4 bg-bg-surface-2 rounded w-1/4" />
                <div className="h-3 bg-bg-surface-2 rounded w-1/2" />
              </div>
              <div className="h-5 w-20 bg-bg-surface-2 rounded" />
              <div className="h-8 w-28 bg-bg-surface-2 rounded" />
            </div>
          ))}
        </div>
      ) : keadaanMuat({ memuat: loading, gagal: error != null, jumlah: webhooks.length }) === 'gagal' ? (
        <p className="text-xs text-text-muted py-6 text-center">Daftar webhook belum dapat dimuat.</p>
      ) : webhooks.length === 0 ? (
        <EmptyState
          icon={<WebhookIcon className="w-5 h-5" />}
          title="Belum Ada Webhook Terkonfigurasi"
          description="Kirim event waktu-nyata (failover penyedia, pelanggaran kuota, perubahan kredensial) ke endpoint HTTP/HTTPS eksternal secara otomatis."
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsCreateOpen(true)}
              icon={<Plus className="w-4 h-4" />}
            >
              Buat Webhook Pertama
            </Button>
          }
        />
      ) : (
        <div className="divide-y divide-border/60 border-y border-border/60">
          {webhooks.map((wh) => (
            <div
              key={wh.id}
              role="button"
              tabIndex={0}
              aria-label={`Lihat riwayat pengiriman webhook ${wh.name}`}
              onClick={() => openWebhookDeliveries(wh)}
              onKeyDown={(e) => {
                // B-878: penjaga target WAJIB — Enter/Spasi pada tombol
                // bersarang (toggle, Test, Hapus) tidak boleh ikut
                // membuka riwayat baris ini.
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  openWebhookDeliveries(wh);
                }
              }}
              className="cursor-pointer group py-4 hover:bg-bg-surface-1/40 transition-colors focus:outline-none focus-visible:bg-bg-surface-1/40 focus-visible:ring-1 focus-visible:ring-accent"
            >
              <div className="flex justify-between items-start">
                <div className="min-w-0">
                  <h3 className="font-semibold text-text-primary flex items-center gap-2">
                    {wh.name}
                    {wh.enabled && <Badge variant="success">Aktif</Badge>}
                    {!wh.enabled && <Badge variant="warn">Nonaktif</Badge>}
                  </h3>
                  <p className="text-[11px] text-text-muted font-mono mt-1 break-all">{wh.url}</p>
                </div>
                <div onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => handleToggle(wh)}
                    disabled={togglingId === wh.id}
                    className="p-2 rounded-md text-text-muted hover:text-white hover:bg-bg-surface-2 transition-colors cursor-pointer min-w-[36px] min-h-[36px] flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                    title={wh.enabled ? 'Nonaktifkan webhook' : 'Aktifkan webhook'}
                    aria-label={wh.enabled ? `Nonaktifkan webhook ${wh.name}` : `Aktifkan webhook ${wh.name}`}
                  >
                    <Zap className={`w-4 h-4 ${wh.enabled ? 'text-green-400' : ''}`} aria-hidden="true" />
                  </button>
                </div>
              </div>
              
              <div className="mt-1.5">
                {wh.events.length > 0 ? (
                  <span className="flex flex-wrap gap-1.5">
                    {wh.events.map((ev) => (
                      <span
                        key={ev}
                        className="px-1.5 py-0.5 rounded-md bg-bg-surface-1 border border-border/50 font-mono text-[11px] text-text-secondary"
                      >
                        {ev}
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="text-[11px] text-text-muted">Semua Event</span>
                )}
              </div>

              <div className="mt-3 flex justify-between items-center" onClick={(e) => e.stopPropagation()}>
                <div className="text-[11px] text-text-muted flex items-center gap-2">
                  {wh.last_delivery_at ? (
                    <Tooltip content={`Waktu: ${formatTanggalWaktu(wh.last_delivery_at)}`} position="top">
                      <span className="cursor-default">
                        Terakhir: {wh.last_delivery_status ? labelStatusPengiriman(wh.last_delivery_status) : 'Belum pernah'}
                      </span>
                    </Tooltip>
                  ) : (
                    <span>
                      Terakhir: {wh.last_delivery_status ? labelStatusPengiriman(wh.last_delivery_status) : 'Belum pernah'}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={() => handleTest(wh)} isLoading={testingId === wh.id} icon={<Play className="w-3.5 h-3.5" />}>
                    Uji
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => handleDelete(wh)} isLoading={deletingWebhookId === wh.id} icon={<Trash2 className="w-3.5 h-3.5" />}>
                    Hapus
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Drawer */}
      <Drawer
        isOpen={isCreateOpen}
        onClose={() => { setIsCreateOpen(false); setGalatWebhook(null); }}
        title="Tambah Webhook"
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsCreateOpen(false)}>
              Batal
            </Button>
            <Button variant="primary" type="submit" form="create-webhook-form" disabled={creating}>
              {creating ? 'Menyimpan…' : 'Simpan Webhook'}
            </Button>
          </>
        }
      >
        <form id="create-webhook-form" noValidate onSubmit={handleCreate} className="space-y-4 text-xs">
          <div>
            <label htmlFor="wh-name" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">Nama *</label>
            <input
              id="wh-name"
              type="text"
              required
              value={newWebhook.name}
              onChange={(e) => {
                setNewWebhook({ ...newWebhook, name: e.target.value });
                if (galatWebhook?.field === 'name') setGalatWebhook(null);
              }}
              aria-invalid={galatWebhook?.field === 'name' ? true : undefined}
              aria-describedby={galatWebhook?.field === 'name' ? 'wh-name-galat' : undefined}
              className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
              placeholder="Contoh: Slack Alerts"
            />
            {galatWebhook?.field === 'name' && (
              <GalatField id="wh-name-galat" className="text-[11px] text-status-error mt-1.5">
                {galatWebhook.pesan}
              </GalatField>
            )}
          </div>
          <div>
            <label htmlFor="wh-url" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">URL Endpoint *</label>
            <input
              id="wh-url"
              type="url"
              required
              value={newWebhook.url}
              onChange={(e) => {
                setNewWebhook({ ...newWebhook, url: e.target.value });
                if (galatWebhook?.field === 'url') setGalatWebhook(null);
              }}
              aria-invalid={galatWebhook?.field === 'url' ? true : undefined}
              aria-describedby={galatWebhook?.field === 'url' ? 'wh-url-galat' : undefined}
              className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
              placeholder="https://..."
            />
            {galatWebhook?.field === 'url' && (
              <GalatField id="wh-url-galat" className="text-[11px] text-status-error mt-1.5">
                {galatWebhook.pesan}
              </GalatField>
            )}
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="wh-secret" className="text-[11px] font-medium uppercase tracking-wider text-text-muted">Secret *</label>
              <button
                type="button"
                onClick={() => setShowSecret(!showSecret)}
                aria-pressed={showSecret}
                aria-label={showSecret ? "Sembunyikan secret webhook" : "Tampilkan secret webhook"}
                className="text-[11px] text-text-muted hover:text-white flex items-center gap-1 min-h-[28px] px-1 -my-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
              >
                {showSecret ? (
                  <>
                    <EyeOff className="w-3 h-3" aria-hidden="true" />
                    <span>Sembunyikan</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3 h-3" aria-hidden="true" />
                    <span>Tampilkan</span>
                  </>
                )}
              </button>
            </div>
            <input
              id="wh-secret"
              type={showSecret ? 'text' : 'password'}
              required
              autoComplete="off"
              value={newWebhook.secret}
              onChange={(e) => {
                setNewWebhook({ ...newWebhook, secret: e.target.value });
                if (galatWebhook?.field === 'secret') setGalatWebhook(null);
              }}
              aria-invalid={galatWebhook?.field === 'secret' ? true : undefined}
              aria-describedby={galatWebhook?.field === 'secret' ? 'wh-secret-galat' : undefined}
              className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
              placeholder="X-RouteX-Signature"
            />
            {galatWebhook?.field === 'secret' && (
              <GalatField id="wh-secret-galat" className="text-[11px] text-status-error mt-1.5">
                {galatWebhook.pesan}
              </GalatField>
            )}
          </div>
          <div>
            {/* Judul grup centang, bukan <label> satu kontrol (B-831):
                span berkelas identik, preseden MR-4. */}
            <span className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">Langganan Event</span>
            <div className="space-y-2 mt-2">
              {availableEvents.map(ev => (
                <div key={ev}>
                  <Checkbox
                    checked={newWebhook.events.includes(ev)}
                    onChange={() => toggleEvent(ev)}
                    label={ev}
                  />
                </div>
              ))}
            </div>
            <p className="mt-1.5 text-text-muted">Biarkan kosong untuk berlangganan semua event.</p>
          </div>
        </form>
      </Drawer>

      {/* Deliveries Drawer */}
      <Drawer
        isOpen={selectedWebhook !== null}
        onClose={() => setSelectedWebhook(null)}
        title="Pengiriman Webhook"
        lebar="lebar"
        footer={
          <Button variant="ghost" onClick={() => setSelectedWebhook(null)}>
            Tutup
          </Button>
        }
      >
        {deliveriesLoading ? (
          <p className="text-xs text-text-muted py-6 text-center">Memuat riwayat pengiriman…</p>
        ) : (
          <div className="space-y-4">
            {/* B-452: muatan ULANG gagal saat daftar lama masih ada —
                daftar basi wajib berpenanda kesegaran, bukan tampil
                seolah terkini (pola label data-terakhir Observability). */}
            {deliveries.length > 0 && deliveriesError && (
              <p role="alert" className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3">
                Riwayat di bawah mungkin basi — muatan ulang gagal: {deliveriesError}{' '}
                {selectedWebhook && (
                  <button
                    type="button"
                    onClick={() => void loadDeliveries(selectedWebhook.id)}
                    className="underline cursor-pointer"
                  >
                    Coba Lagi
                  </button>
                )}
              </p>
            )}
            {keadaanMuat({
              memuat: deliveriesLoading,
              gagal: deliveriesError != null,
              jumlah: deliveries.length,
            }) === 'gagal' ? (
              // B-415: muatan riwayat gagal — kosong berarti belum
              // terukur, bukan "belum ada riwayat".
              <p className="text-xs text-text-muted py-6 text-center">Riwayat pengiriman belum dapat dimuat.</p>
            ) : deliveries.length === 0 ? (
              <p className="text-xs text-text-muted py-6 text-center">Belum ada riwayat pengiriman.</p>
            ) : (
              <div className="space-y-2">
                {deliveries.map(d => (
                  <div key={d.id} className="flex items-center justify-between p-3 bg-bg-surface-2 border border-border rounded-nav hover:border-accent/30 transition-colors">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge variant={d.status === 'delivered' ? 'success' : d.status === 'failed' ? 'error' : 'warn'}>{labelStatusPengiriman(d.status)}</Badge>
                        {/* W3-14: nama event sebagai tombol teks —
                            detail pengiriman tercapai keyboard. */}
                        <button
                          type="button"
                          onClick={() => loadDeliveryDetails(d.id)}
                          aria-label={`Lihat detail pengiriman ${d.event}`}
                          className="text-xs text-text-primary font-mono hover:text-accent-text hover:underline underline-offset-2 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent rounded text-left inline-flex items-center min-h-[28px] py-1"
                        >
                          {d.event}
                        </button>
                      </div>
                      <div className="text-[11px] text-text-muted mt-1">
                        {formatTanggalWaktu(d.created_at)} • Percobaan: {d.attempt_count} • HTTP {d.response_status_code || '-'}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-text-muted" />
                  </div>
                ))}
              </div>
            )}
            {/* B-1442: riwayat ke-51+ terjangkau lewat kursor backend
                (pola tombol yang sama seperti AuditLogs). */}
            {deliveriesNextCursor && selectedWebhook && (
              <div className="flex justify-center">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadDeliveries(selectedWebhook.id, deliveriesNextCursor)}
                  isLoading={deliveriesLoadingMore}
                >
                  Muat Lebih Banyak…
                </Button>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Delivery Details Modal */}
      <Modal
        isOpen={selectedDeliveryId !== null}
        onClose={() => setSelectedDeliveryId(null)}
        title="Detail Pengiriman"
        maxWidth="lg"
        footer={
          <Button variant="ghost" onClick={() => setSelectedDeliveryId(null)}>
            Tutup
          </Button>
        }
      >
        <div className="space-y-4 text-xs">
          {detailsLoading ? (
            <p className="text-center text-text-muted py-4">Memuat detail…</p>
          ) : deliveryDetails ? (
            <>
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-bg-surface-2 p-3 rounded-nav border border-border">
                  <span className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1">Status</span>
                  <Badge variant={deliveryDetails.status === 'delivered' ? 'success' : deliveryDetails.status === 'failed' ? 'error' : 'warn'}>{labelStatusPengiriman(deliveryDetails.status)}</Badge>
                </div>
                <div className="bg-bg-surface-2 p-3 rounded-nav border border-border">
                  <span className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1">Kode Respons</span>
                  <span className="text-text-primary font-mono">{deliveryDetails.response_status_code || '-'}</span>
                </div>
              </div>
              
              <div>
                <h3 className="font-semibold text-text-primary mb-2">Payload Permintaan</h3>
                <pre className="bg-bg-surface-2 border border-border p-3 rounded-nav overflow-x-auto text-[11px] text-status-info font-mono whitespace-pre-wrap break-all">
                  {deliveryDetails.payload ? JSON.stringify(deliveryDetails.payload, null, 2) : 'Tidak ada payload tersedia'}
                </pre>
              </div>
              
              <div>
                <h3 className="font-semibold text-text-primary mb-2">Respons / Galat</h3>
                {/* B-1014: warna mengikuti keadaan hasil — emerald saat
                    pengiriman berhasil (delivered), merah saat gagal,
                    netral saat masih berjalan; bukan merah statis. */}
                <pre className={`bg-bg-surface-2 border border-border p-3 rounded-nav overflow-x-auto text-[11px] font-mono whitespace-pre-wrap break-all ${deliveryDetails.status === 'delivered' ? 'text-emerald-300' : deliveryDetails.status === 'failed' || deliveryDetails.status === 'abandoned' ? 'text-red-300' : 'text-status-info'}`}>
                  {deliveryDetails.error_message || 'Berhasil'}
                </pre>
              </div>
            </>
          ) : (
            <p className="text-center text-text-muted py-4">Gagal memuat detail</p>
          )}
        </div>
      </Modal>
    </div>
  );
};
