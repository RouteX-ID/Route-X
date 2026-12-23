import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { Webhook, WebhookConfigDiscord, WebhookConfigTelegram, WebhookDelivery } from '../types';
import { EmptyState } from '../components/common/EmptyState';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Toggle } from '../components/common/Toggle';
import { KpiStrip } from '../components/common/KpiStrip';
import { SelKpi } from '../components/common/SelKpi';
import { kelasPanelDaftar } from '../components/common/kelasDaftar';
import { PageHeader } from '../components/common/PageHeader';
import { DrawerFormWebhook } from '../components/webhooks/DrawerFormWebhook';
import { Webhook as WebhookIcon, Plus, RefreshCw, Trash2, Play, Pencil } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { QueryError } from '../components/common/QueryError';
import { PenandaDataTerakhir } from '../components/common/PenandaDataTerakhir';
import { getErrorMessage } from '../utils/error';
import { keadaanMuat } from '../lib/keadaanMuat';
import { formatTanggalWaktu } from '../lib/formatWaktu';
import { labelStatusPengiriman } from '../lib/labelStatus';
import {
  LABEL_JENIS_WEBHOOK,
  bentukAwalFormWebhook,
  susunPayloadForm,
  validasiFormWebhook,
} from '../lib/webhookForm';
import type { FormWebhook, FieldFormWebhook } from '../lib/webhookForm';
import { useDaftarkanPemeriksaKotor } from '../lib/useDaftarkanPemeriksaKotor';
import { usePenjagaPerubahan } from '../lib/usePenjagaPerubahan';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import { DrawerPengiriman } from '../components/webhooks/DrawerPengiriman';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';

export const Webhooks: React.FC = () => {
  const { t, tJamak } = useBahasa();
  const { toast, confirmModal } = useToast();
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ galat: unknown } | null>(null);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [idSedangDisimpan, setIdSedangDisimpan] = useState<string | null>(null);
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
  const [showBotToken, setShowBotToken] = useState(false);
  // Satu formulir untuk buat + ubah (keputusan fitur preset): mode ubah
  // ditandai editingWebhook; jenis tujuan terkunci pada mode ubah.
  const [newWebhook, setNewWebhook] = useState<FormWebhook>(bentukAwalFormWebhook);
  const [editingWebhook, setEditingWebhook] = useState<Webhook | null>(null);
  const [testingDraft, setTestingDraft] = useState(false);
  // B-942: galat validasi form buat webhook terhubung ke field
  // pemiliknya (GalatField pola B-812); toast dipertahankan sebagai
  // pengumuman tambahan (pola B-926).
  const [galatWebhook, setGalatWebhook] = useState<{ field: FieldFormWebhook; pesanKunci: KunciBahasa } | null>(null);
  
  const [selectedWebhook, setSelectedWebhook] = useState<Webhook | null>(null);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [deliveriesLoading, setDeliveriesLoading] = useState(false);
  // B-415: galat muat riwayat pengiriman (keadaan persisten di
  // samping toast) untuk gerbang klaim kosong drawer.
  const [deliveriesError, setDeliveriesError] = useState<{ galat: unknown } | null>(null);

  const [selectedDeliveryId, setSelectedDeliveryId] = useState<number | null>(null);
  const [deliveryDetails, setDeliveryDetails] = useState<WebhookDelivery | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  // B-1234 (Putaran Bersih UI/UX #27): daftarkan draf form buat
  // webhook ke penjaga navigasi global selama drawer buat terbuka;
  // kotor = form berbeda dari potret saat drawer dibuka (kosong untuk
  // buat, terisi dari webhook untuk ubah — perbandingan potret JSON,
  // pola drawer lain di repo).
  const potretAwalFormRef = useRef<string>(JSON.stringify(bentukAwalFormWebhook));
  // B-1914: respons simpan hanya boleh mereset sesi formulir yang memulainya.
  const versiForm = useRef(0);
  useDaftarkanPemeriksaKotor(
    isCreateOpen,
    JSON.stringify(newWebhook) !== potretAwalFormRef.current,
  );

  const availableEvents = ["*","request.completed","request.failed","provider.unhealthy","provider.recovered","circuit.opened","circuit.closed","budget.threshold","budget.exceeded","ratelimit.exceeded","content.blocked","api_key.created","api_key.revoked","ban.created"];

  // PR-8 ronde 5 (Blacksmith P2): generasi muat daftar — hanya
  // muatan TERBARU yang boleh diterapkan. GET yang mulai
  // sebelum DELETE (mis. refresh toggle webhook lain selagi
  // hapus tertunda) dan selesai sesudah refresh pasca-hapus
  // tidak boleh memunculkan lagi webhook terhapus.
  const generasiMuatRef = useRef(0);
  const loadWebhooks = async () => {
    const generasi = ++generasiMuatRef.current;
    try {
      setLoading(true);
      const res = await api.webhooks.list();
      if (generasi !== generasiMuatRef.current) return;
      setWebhooks(res.items || []);
      setError(null);
    } catch (err: unknown) {
      if (generasi !== generasiMuatRef.current) return;
      setError({ galat: err });
    } finally {
      if (generasi === generasiMuatRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    void loadWebhooks();
  }, []);

  // Satu penutup bersama untuk onClose drawer dan tombol Batal footer:
  // keduanya mereset keadaan formulir yang sama (galat + mode ubah).
  const tutupDrawerForm = () => {
    setIsCreateOpen(false);
    setGalatWebhook(null);
    setEditingWebhook(null);
  };
  // B-1901: tutup lokal drawer form berpenjaga draf kotor (pola
  // Users detail) — sebelumnya Batal/klik luar membuang draf
  // tanpa konfirmasi; penjaga navigasi global saja tidak cukup.
  const mintaTutupDrawerForm = usePenjagaPerubahan(
    confirmModal,
    JSON.stringify(newWebhook) !== potretAwalFormRef.current,
  );

  // PR-8 ronde 3 (sensus pola Users/Egress): selama refresh
  // sesudah mutasi berjalan atau daftar basi tampil, membuka
  // Ubah dari baris lama menyalin formulir pra-simpan dan
  // simpan berikutnya (payload utuh) membatalkan simpan
  // pertama; toggle atas enabled lama juga membatalkan toggle
  // pertama. Keduanya terkunci sampai muat ulang selesai.
  // Ronde 4 (PR8-R4-1 Neon): Hapus ikut terkunci — sesudah
  // DELETE pertama selesai kunci per-item lepas sementara
  // refresh tertunda, sehingga klik kedua atas kartu basi
  // yang sama menerbitkan DELETE kedua.
  // Ronde 5: selama DELETE tertunda aksi kartu lain (toggle
  // webhook lain) ikut terkunci agar refresh-nya tidak mulai
  // di tengah hapus; generasi muat + epoch mutasi klien tetap
  // menjadi lapis berikutnya untuk GET yang sudah terlanjur jalan.
  const aksiTerkunci = loading || deletingWebhookId !== null || (error != null && webhooks.length > 0);

  const openCreate = () => {
    versiForm.current += 1;
    setEditingWebhook(null);
    setNewWebhook(bentukAwalFormWebhook);
    potretAwalFormRef.current = JSON.stringify(bentukAwalFormWebhook);
    setGalatWebhook(null);
    setShowSecret(false);
    setShowBotToken(false);
    setIsCreateOpen(true);
  };

  const openEdit = (wh: Webhook) => {
    if (aksiTerkunci || idSedangDisimpan === wh.id) return;
    versiForm.current += 1;
    const kind = wh.kind ?? 'generic';
    const cfg = (wh.config ?? {}) as Record<string, unknown>;
    const terisi: FormWebhook = {
      name: wh.name,
      kind,
      // Secret/token/URL preset tidak pernah dibaca balik dari
      // server: kosong berarti "tidak diubah" pada mode ubah
      // (URL Discord/Slack write-only, temuan Neon PR #27 ronde 6
      // butir 2 — hanya generic yang mengisi ulang URL mentahnya).
      url: kind === 'generic' ? wh.url : '',
      events: wh.events,
      // Secret/token tidak pernah dibaca balik dari server: kosong
      // berarti "tidak diubah" pada mode ubah.
      secret: '',
      botToken: '',
      chatId: typeof cfg.chat_id === 'string' ? cfg.chat_id : '',
      senderName: kind === 'discord' ? ((wh.config ?? {}) as WebhookConfigDiscord).username ?? '' : '',
      enabled: wh.enabled,
    };
    setEditingWebhook(wh);
    setNewWebhook(terisi);
    potretAwalFormRef.current = JSON.stringify(terisi);
    setGalatWebhook(null);
    setShowSecret(false);
    setShowBotToken(false);
    setIsCreateOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    if (creating) return;
    const modeUbah = editingWebhook !== null;
    const galat = validasiFormWebhook(newWebhook, modeUbah);
    if (galat) {
      setGalatWebhook(galat);
      toast.error(t(galat.pesanKunci), t('webhook.dataTidakLengkapJudul'));
      return;
    }
    setGalatWebhook(null);
    const versiSimpan = versiForm.current;
    setCreating(true);
    try {
      const payload = susunPayloadForm(newWebhook, modeUbah, !modeUbah, editingWebhook);
      if (modeUbah && editingWebhook) {
        setIdSedangDisimpan(editingWebhook.id);
        await api.webhooks.update(editingWebhook.id, { name: newWebhook.name.trim(), ...payload });
        toast.success(t('webhook.perubahanDisimpan'), t('webhook.diubahJudul'));
      } else {
        await api.webhooks.create({ name: newWebhook.name.trim(), enabled: newWebhook.enabled, ...payload });
        toast.success(t('webhook.baruDidaftarkan'), t('webhook.dibuatJudul'));
      }
      if (versiForm.current === versiSimpan) {
        setIsCreateOpen(false);
        setEditingWebhook(null);
        setNewWebhook(bentukAwalFormWebhook);
      }
      void loadWebhooks();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, modeUbah ? t('webhook.gagalMenyimpanPerubahan') : t('webhook.gagalMendaftarkan')));
    } finally {
      setCreating(false);
      setIdSedangDisimpan(null);
    }
  };

  // Uji kirim dari draf formulir (belum tersimpan): membuktikan tujuan
  // benar sebelum webhook dibuat/diubah. Penjaga klik ganda meniru
  // handleTest — pengiriman uji bukan idempotent.
  const handleTestDraft = async () => {
    if (testingDraft) return;
    const galat = validasiFormWebhook(newWebhook, editingWebhook !== null, true);
    if (galat) {
      setGalatWebhook(galat);
      toast.error(t(galat.pesanKunci), t('webhook.dataTidakLengkapJudul'));
      return;
    }
    // Draf bersifat tanpa keadaan: kredensial tersimpan tidak bisa
    // dirujuk (token/secret tidak pernah dibaca balik). Pada mode ubah,
    // uji draf telegram/generic dengan kredensial kosong pasti ditolak
    // backend — sampaikan di klien dengan jelas dan arahkan ke tombol
    // Uji pada kartu tersimpan.
    if (editingWebhook && newWebhook.kind === 'telegram' && !newWebhook.botToken.trim()) {
      setGalatWebhook({ field: 'botToken', pesanKunci: 'webhook.ujiDrafButuhToken' });
      toast.error(t('webhook.ujiDrafButuhToken'), t('webhook.ujiKirimDrafJudul'));
      return;
    }
    if (editingWebhook && newWebhook.kind === 'generic' && !newWebhook.secret.trim()) {
      setGalatWebhook({ field: 'secret', pesanKunci: 'webhook.ujiDrafButuhRahasia' });
      toast.error(t('webhook.ujiDrafButuhRahasia'), t('webhook.ujiKirimDrafJudul'));
      return;
    }
    // Sejajar telegram/generic di atas: URL preset write-only tidak
    // bisa dirujuk dari tersimpan — uji draf mode ubah butuh URL
    // diisi di formulir (temuan Neon PR #27 ronde 6 butir 2).
    if (editingWebhook && (newWebhook.kind === 'discord' || newWebhook.kind === 'slack') && !newWebhook.url.trim()) {
      setGalatWebhook({ field: 'url', pesanKunci: 'webhook.ujiDrafButuhUrl' });
      toast.error(t('webhook.ujiDrafButuhUrl'), t('webhook.ujiKirimDrafJudul'));
      return;
    }
    setTestingDraft(true);
    try {
      const payload = susunPayloadForm(newWebhook, editingWebhook !== null, true, editingWebhook, false);
      const res = await api.webhooks.testDraft(payload);
      const statusCode = typeof res.status === 'number' ? res.status : res.status_code;
      const gagal =
        res.status === 'failed' ||
        (typeof statusCode === 'number' && (statusCode < 200 || statusCode >= 300)) ||
        (typeof res.status === 'string' && res.status.startsWith('HTTP '));
      if (!gagal) {
        toast.success(t('webhook.ujiDrafTerkirim', { status: String(res.status), durasi: res.duration_ms }), t('webhook.ujiKirimTerkirimJudul'));
      } else {
        const detail = res.error ? t('webhook.rincianGalat', { pesan: res.error }) : '';
        toast.error(t('webhook.ujiDrafGagal', { status: String(res.status), detail }), t('webhook.ujiKirimGagalJudul'));
      }
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, t('webhook.gagalUjiDraf')));
    } finally {
      setTestingDraft(false);
    }
  };

  const handleToggle = async (wh: Webhook) => {
    // B-984: pertahanan lapis kedua di belakang tombol kartu yang
    // nonaktif — tidak ada PUT toggle kedua atas webhook yang sama
    // selama PUT pertamanya berjalan.
    if (aksiTerkunci) return;
    if (togglingId === wh.id) return;
    setTogglingId(wh.id);
    try {
      await api.webhooks.toggle(wh.id, !wh.enabled);
      toast.success(!wh.enabled ? t('webhook.diaktifkan') : t('webhook.dinonaktifkan'), t('webhook.statusDiubahJudul'));
      void loadWebhooks();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, t('webhook.gagalMengubahStatus')));
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async (wh: Webhook) => {
    // PR8-R4-1: hapus atas kartu basi/refresh tertunda ditolak
    // di lapis handler, sama seperti Ubah/toggle di atas.
    if (aksiTerkunci) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — hapus kedua selagi konfirmasi/
    // DELETE pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan DELETE kedua.
    if (deletingWebhookIdRef.current !== null) return;
    deletingWebhookIdRef.current = wh.id;
    setDeletingWebhookId(wh.id);
    try {
      const ok = await confirmModal({
        title: t('webhook.hapusJudul'),
        message: t('webhook.hapusPesan', { nama: wh.name }),
        confirmText: t('webhook.yaHapus'),
        danger: true,
      });
      if (!ok) return;
      await api.webhooks.delete(wh.id);
      toast.success(t('webhook.berhasilDihapus'), t('webhook.dihapusJudul'));
      void loadWebhooks();
      if (selectedWebhook?.id === wh.id) {
        setSelectedWebhook(null);
      }
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, t('webhook.gagalMenghapus')));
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
      const isFailed =
        res.status === 'failed' ||
        (typeof statusCode === 'number' && (statusCode < 200 || statusCode >= 300)) ||
        (typeof res.status === 'string' && res.status.startsWith('HTTP '));

      if (!isFailed) {
        toast.success(t('webhook.ujiTerkirim', { status: String(res.status), durasi: res.duration_ms }), t('webhook.ujiTerkirimJudul'));
      } else {
        const errorDetail = res.error ? t('webhook.rincianGalat', { pesan: res.error }) : '';
        toast.error(t('webhook.ujiGagal', { status: String(res.status), detail: errorDetail }), t('webhook.ujiGagalJudul'));
      }

      // Reload deliveries if currently viewing this webhook
      if (selectedWebhook?.id === wh.id) {
        loadDeliveries(wh.id);
      }
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, t('webhook.gagalMenguji')));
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
      setDeliveriesError({ galat: err });
      toast.error(getErrorMessage(err, t('webhook.gagalMemuatRiwayat')));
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
      toast.error(getErrorMessage(err, t('webhook.gagalMemuatDetail')));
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

  // URL preset write-only (temuan Neon PR #27 ronde 6 butir 2):
  // pada mode ubah, URL Discord/Slack tidak dibaca balik dari server
  // — input boleh kosong dan kosong berarti "pertahankan URL tersimpan".
  const urlBolehKosong =
    editingWebhook !== null && (newWebhook.kind === 'discord' || newWebhook.kind === 'slack');

  // Objek terbaru dari daftar: selectedWebhook adalah potret saat drawer
  // dibuka, sedangkan sakelar/ubah menyegarkan daftarnya.
  const webhookTerbuka = selectedWebhook
    ? webhooks.find((w) => w.id === selectedWebhook.id) ?? selectedWebhook
    : null;

  // Strip KPI hanya memakai daftar yang sudah tiba dan tidak galat;
  // selain itu "—".
  const terukur = webhooks.length > 0 && error == null;
  const terakhirGagal = webhooks.filter(
    (w) => w.last_delivery_status === 'failed' || w.last_delivery_status === 'abandoned',
  ).length;

  const teksTujuan = (wh: Webhook) => {
    if ((wh.kind ?? 'generic') !== 'telegram') return wh.url_display ?? wh.url;
    const chatId = ((wh.config ?? {}) as WebhookConfigTelegram).chat_id;
    return chatId
      ? t('webhook.telegramChat', { chatId: String(chatId) })
      : t('webhook.telegramChatBelumDiatur');
  };
  const teksJumlahPeristiwa = (wh: Webhook) =>
    wh.events.length === 0 || wh.events.includes('*')
      ? t('webhook.semuaPeristiwa')
      : tJamak('webhook.peristiwaSatu', 'webhook.peristiwaLain', wh.events.length);

  return (
    <div className="space-y-6">
      <PageHeader
        description={t('webhook.deskripsi')}
        actions={
          // B-1673 (putaran review PR #21): pola B-1665 — saat daftar
          // kosong, CTA EmptyState "Buat Webhook Pertama" adalah
          // satu-satunya CTA primer; tombol header tampil lagi saat
          // ada isi atau muat gagal.
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadWebhooks()}
              isLoading={loading}
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              className="max-sm:flex-1 justify-center"
            >
              {t('umum.segarkan')}
            </Button>
            {webhooks.length > 0 || (!loading && error != null) ? (
              <Button variant="primary" size="sm" onClick={openCreate} icon={<Plus className="w-4 h-4" />} className="max-sm:flex-1 justify-center">
                {t('webhook.buat')}
              </Button>
            ) : null}
          </>
        }
      />

      {(webhooks.length > 0 || loading || error != null) && (
        <KpiStrip data-testid="ringkasan-webhook" aria-busy={loading || undefined}>
          <SelKpi label={t('webhook.kpiTotal')} nilai={terukur ? webhooks.length : null} />
          <SelKpi label={t('webhook.kpiAktif')} nilai={terukur ? webhooks.filter((w) => w.enabled).length : null} />
          <SelKpi
            label={t('webhook.kpiTerakhirGagal')}
            nilai={terukur ? terakhirGagal : null}
            nada={terakhirGagal > 0 ? 'galat' : 'netral'}
          />
          <SelKpi
            label={t('webhook.kpiBelumMengirim')}
            nilai={terukur ? webhooks.filter((w) => !w.last_delivery_status).length : null}
          />
        </KpiStrip>
      )}

      {/* B04: pola baku galat — QueryError sebaris + penanda data
          terakhir; daftar yang sudah termuat tetap tampil, bukan
          layar-penuh yang membuang konteks halaman. */}
      {error && <QueryError message={getErrorMessage(error.galat, t('webhook.gagalMemuatDaftar'))} onRetry={loadWebhooks} />}
      {error != null && webhooks.length > 0 && <PenandaDataTerakhir />}

      {loading && webhooks.length === 0 ? (
        <div className={`${kelasPanelDaftar} animate-pulse`} aria-hidden="true">
          {[1, 2, 3].map((i) => (
            <div key={i} className="p-3 sm:px-5 sm:py-4 flex items-center gap-3">
              <div className="space-y-2 flex-1">
                <div className="h-4 bg-bg-surface-2 rounded w-1/4" />
                <div className="h-3 bg-bg-surface-2 rounded w-1/2" />
              </div>
              <div className="h-7 w-12 bg-bg-surface-2 rounded-full" />
              <div className="h-8 w-16 bg-bg-surface-2 rounded" />
            </div>
          ))}
        </div>
      ) : keadaanMuat({ memuat: loading, gagal: error != null, jumlah: webhooks.length }) === 'gagal' ? (
        <p className="text-xs text-text-muted py-6 text-center">{t('webhook.daftarBelumDimuat')}</p>
      ) : webhooks.length === 0 ? (
        <EmptyState
          icon={<WebhookIcon className="w-5 h-5" />}
          title={t('webhook.belumAdaJudul')}
          description={t('webhook.belumAdaDeskripsi')}
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={openCreate}
              icon={<Plus className="w-4 h-4" />}
            >
              {t('webhook.buatPertama')}
            </Button>
          }
        />
      ) : (
        // Tahap 5 refaktor UI/UX: SATU panel berisi baris (dulu satu kartu
        // per webhook). Baris memuat identitas, status terakhir, sakelar,
        // dan pintu ke drawer; Ubah/Uji/Hapus serta riwayat ada di drawer.
        <ul className={kelasPanelDaftar} data-testid="daftar-webhook">
          {webhooks.map((wh) => (
            <li
              key={wh.id}
              data-testid={`webhook-${wh.id}`}
              className="p-3 sm:px-5 sm:py-4 grid gap-x-6 gap-y-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] lg:items-center"
            >
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-text-primary leading-tight flex flex-wrap items-center gap-2">
                  <span className="break-words min-w-0">{wh.name}</span>
                  {wh.enabled && <Badge variant="success">{t('umum.statusAktif')}</Badge>}
                  {!wh.enabled && <Badge variant="neutral">{t('umum.statusNonaktif')}</Badge>}
                </h3>
                <p className="mt-1 text-label text-text-muted font-mono break-all sm:truncate">{teksTujuan(wh)}</p>
              </div>

              <div className="min-w-0 text-label">
                <p className="text-text-secondary">
                  <span>{t(LABEL_JENIS_WEBHOOK[wh.kind ?? 'generic'])}</span> · <span>{teksJumlahPeristiwa(wh)}</span>
                </p>
                <p
                  className={`mt-1 ${
                    wh.last_delivery_status === 'failed' || wh.last_delivery_status === 'abandoned'
                      ? 'text-rose-400'
                      : 'text-text-muted'
                  }`}
                >
                  {t('webhook.terakhir', { status: wh.last_delivery_status ? labelStatusPengiriman(wh.last_delivery_status) : t('webhook.belumPernah') })}
                  {wh.last_delivery_at ? ` · ${formatTanggalWaktu(wh.last_delivery_at)}` : ''}
                </p>
              </div>

              <div className="flex items-center justify-between lg:justify-end gap-3">
                {/* Label stabil (PR8-5 Neon): keadaan dibaca dari
                    aria-checked, bukan dari nama aksi yang berubah. */}
                <Toggle
                  checked={wh.enabled}
                  onToggle={() => handleToggle(wh)}
                  disabled={aksiTerkunci || togglingId === wh.id}
                  ariaLabel={t('webhook.namaAria', { nama: wh.name })}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => openWebhookDeliveries(wh)}
                  aria-label={t('webhook.bukaDetailAria', { nama: wh.name })}
                >
                  {t('umum.detail')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <DrawerFormWebhook
        isCreateOpen={isCreateOpen}
        editingWebhook={editingWebhook}
        creating={creating}
        testingDraft={testingDraft}
        newWebhook={newWebhook}
        setNewWebhook={setNewWebhook}
        galatWebhook={galatWebhook}
        setGalatWebhook={setGalatWebhook}
        showSecret={showSecret}
        setShowSecret={setShowSecret}
        showBotToken={showBotToken}
        setShowBotToken={setShowBotToken}
        availableEvents={availableEvents}
        urlBolehKosong={urlBolehKosong}
        onTutup={() => void mintaTutupDrawerForm(tutupDrawerForm)}
        handleCreate={handleCreate}
        handleTestDraft={handleTestDraft}
        toggleEvent={toggleEvent}
      />

      <DrawerPengiriman
        selectedWebhook={webhookTerbuka}
        setSelectedWebhook={setSelectedWebhook}
        tujuan={webhookTerbuka ? teksTujuan(webhookTerbuka) : ''}
        aksi={
          webhookTerbuka && (
            <>
              {/* Ubah menutup drawer ini lebih dulu: formulirnya drawer
                  sendiri, bukan lapisan kedua di atas riwayat. */}
              <Button
                variant="secondary"
                onClick={() => {
                  if (aksiTerkunci || idSedangDisimpan === webhookTerbuka.id) return;
                  setSelectedWebhook(null);
                  openEdit(webhookTerbuka);
                }}
                disabled={aksiTerkunci || idSedangDisimpan === webhookTerbuka.id}
                icon={<Pencil className="w-3.5 h-3.5" />}
              >
                {t('webhook.ubah')}
              </Button>
              <Button variant="secondary" onClick={() => handleTest(webhookTerbuka)} isLoading={testingId === webhookTerbuka.id} icon={<Play className="w-3.5 h-3.5" />}>
                {t('webhook.uji')}
              </Button>
              <Button
                variant="danger"
                onClick={() => handleDelete(webhookTerbuka)}
                disabled={aksiTerkunci || deletingWebhookId === webhookTerbuka.id}
                isLoading={deletingWebhookId === webhookTerbuka.id}
                icon={<Trash2 className="w-3.5 h-3.5" />}
                className="ml-auto"
              >
                {t('webhook.hapus')}
              </Button>
            </>
          )
        }
        deliveries={deliveries}
        deliveriesLoading={deliveriesLoading}
        deliveriesError={deliveriesError}
        deliveriesNextCursor={deliveriesNextCursor}
        deliveriesLoadingMore={deliveriesLoadingMore}
        loadDeliveries={loadDeliveries}
        selectedDeliveryId={selectedDeliveryId}
        setSelectedDeliveryId={setSelectedDeliveryId}
        deliveryDetails={deliveryDetails}
        detailsLoading={detailsLoading}
        loadDeliveryDetails={loadDeliveryDetails}
      />
    </div>
  );
};
