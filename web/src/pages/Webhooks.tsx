import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { Webhook, WebhookConfigDiscord, WebhookConfigTelegram, WebhookDelivery, WebhookKind } from '../types';
import { EmptyState } from '../components/common/EmptyState';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Drawer } from '../components/common/Drawer';
import { Modal } from '../components/common/Modal';
import { Checkbox } from '../components/common/Checkbox';
import { GalatField } from '../components/common/GalatField';
import { Tooltip } from '../components/common/Tooltip';
import { PageHeader } from '../components/common/PageHeader';
import { Webhook as WebhookIcon, Plus, Trash2, Zap, Play, Eye, EyeOff, Pencil, Send, MessagesSquare, Hash, Globe } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { QueryError } from '../components/common/QueryError';
import { PenandaDataTerakhir } from '../components/common/PenandaDataTerakhir';
import { getErrorMessage } from '../utils/error';
import { keadaanMuat } from '../lib/keadaanMuat';
import { formatTanggalWaktu } from '../lib/formatWaktu';
import { labelStatusPengiriman } from '../lib/labelStatus';
import { useDaftarkanPemeriksaKotor } from '../lib/useDaftarkanPemeriksaKotor';
import { usePenjagaPerubahan } from '../lib/usePenjagaPerubahan';

// Preset tujuan webhook (migrasi 0032): empat jenis tujuan, masing-masing
// dengan konfigurasi khasnya. Umum = perilaku lama (endpoint milik
// sendiri + secret HMAC diketik pengguna); preset chat dirender backend
// menjadi pesan khas platform dan secret-nya dibangkitkan server.
const LABEL_JENIS_WEBHOOK: Record<WebhookKind, string> = {
  generic: 'Umum',
  discord: 'Discord',
  telegram: 'Telegram',
  slack: 'Slack',
};

// B-1696: contoh nama mengikuti jenis tujuan yang dipilih —
// placeholder lama "Contoh: Peringatan Slack" dikode keras untuk
// semua kind sehingga menyesatkan saat kind lain dipilih. Pola ini
// sejajar placeholder URL per-kind di formulir yang sama.
const CONTOH_NAMA_WEBHOOK: Record<WebhookKind, string> = {
  generic: 'Contoh: Peringatan Umum',
  discord: 'Contoh: Peringatan Discord',
  telegram: 'Contoh: Peringatan Telegram',
  slack: 'Contoh: Peringatan Slack',
};

const OPSI_JENIS_WEBHOOK: { kind: WebhookKind; label: string; deskripsi: string; Icon: typeof Globe }[] = [
  { kind: 'generic', label: 'Umum', deskripsi: 'Endpoint HTTP/HTTPS milik sendiri; payload JSON ditandatangani HMAC.', Icon: Globe },
  { kind: 'discord', label: 'Discord', deskripsi: 'Kirim peringatan ke kanal Discord lewat URL webhook.', Icon: MessagesSquare },
  { kind: 'telegram', label: 'Telegram', deskripsi: 'Kirim peringatan ke chat, grup, atau kanal Telegram lewat bot.', Icon: Send },
  { kind: 'slack', label: 'Slack', deskripsi: 'Kirim peringatan ke kanal Slack lewat URL webhook masuk.', Icon: Hash },
];

interface FormWebhook {
  name: string;
  kind: WebhookKind;
  url: string;
  events: string[];
  secret: string;
  botToken: string;
  chatId: string;
  senderName: string;
  enabled: boolean;
}

const bentukAwalFormWebhook: FormWebhook = {
  name: '', kind: 'generic', url: '', events: [], secret: '', botToken: '', chatId: '', senderName: '', enabled: true,
};

type FieldFormWebhook = 'name' | 'url' | 'secret' | 'botToken' | 'chatId' | 'senderName';

// FE-31: isi blok detail pengiriman. Pesan galat server selalu menang;
// tanpa pesan galat, teks mengikuti status — versi lama memakai
// cadangan 'Berhasil' untuk semua status, sehingga pengiriman
// pending/delivering/failed tanpa pesan tampil sebagai keberhasilan
// semu.
const teksIsiDetailPengiriman = (d: WebhookDelivery): string => {
  if (d.error_message) return d.error_message;
  switch (d.status) {
    case 'delivered':
      return 'Berhasil';
    case 'failed':
      return 'Gagal — server tidak menyertakan pesan galat.';
    case 'abandoned':
      return 'Ditinggalkan — server tidak menyertakan pesan galat.';
    case 'pending':
      return 'Menunggu pengiriman.';
    case 'delivering':
      return 'Sedang dikirim.';
    default:
      return labelStatusPengiriman(d.status);
  }
};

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
  const [showBotToken, setShowBotToken] = useState(false);
  // Satu formulir untuk buat + ubah (keputusan fitur preset): mode ubah
  // ditandai editingWebhook; jenis tujuan terkunci pada mode ubah.
  const [newWebhook, setNewWebhook] = useState<FormWebhook>(bentukAwalFormWebhook);
  const [editingWebhook, setEditingWebhook] = useState<Webhook | null>(null);
  const [testingDraft, setTestingDraft] = useState(false);
  // B-942: galat validasi form buat webhook terhubung ke field
  // pemiliknya (GalatField pola B-812); toast dipertahankan sebagai
  // pengumuman tambahan (pola B-926).
  const [galatWebhook, setGalatWebhook] = useState<{ field: FieldFormWebhook; pesan: string } | null>(null);
  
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
  // kotor = form berbeda dari potret saat drawer dibuka (kosong untuk
  // buat, terisi dari webhook untuk ubah — perbandingan potret JSON,
  // pola drawer lain di repo).
  const potretAwalFormRef = useRef<string>(JSON.stringify(bentukAwalFormWebhook));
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
      setError(getErrorMessage(err, 'Gagal memuat daftar webhook.'));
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
    setEditingWebhook(null);
    setNewWebhook(bentukAwalFormWebhook);
    potretAwalFormRef.current = JSON.stringify(bentukAwalFormWebhook);
    setGalatWebhook(null);
    setShowSecret(false);
    setShowBotToken(false);
    setIsCreateOpen(true);
  };

  const openEdit = (wh: Webhook) => {
    if (aksiTerkunci) return;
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

  // susunConfigForm merakit config khas tujuan dari isian formulir.
  const susunConfigForm = (f: FormWebhook): Record<string, unknown> => {
    if (f.kind === 'discord') {
      const nama = f.senderName.trim();
      return nama ? { username: nama } : {};
    }
    if (f.kind === 'telegram') {
      const cfg: Record<string, unknown> = { chat_id: f.chatId.trim() };
      // Field telegram yang tidak punya input di formulir (topik forum
      // & notifikasi senyap — bisa diatur lewat API) dipertahankan dari
      // config tersimpan saat mengubah, bukan terhapus diam-diam.
      if (editingWebhook && (editingWebhook.kind ?? 'generic') === 'telegram') {
        const lama = (editingWebhook.config ?? {}) as WebhookConfigTelegram;
        if (lama.message_thread_id) cfg.message_thread_id = lama.message_thread_id;
        if (lama.disable_notification) cfg.disable_notification = true;
      }
      return cfg;
    }
    return {};
  };

  // susunPayloadForm merakit badan permintaan buat/ubah/uji-draf dari
  // formulir. Pada mode ubah, secret dan token bot hanya dikirim bila
  // diisi (kosong = tidak diubah); URL telegram tidak pernah dikirim
  // (disusun backend dari token). sertakanKind=false WAJIB untuk PUT:
  // struct update backend tidak menerima field kind (decoder ketat
  // menolaknya sebagai invalid_json) — kind hanya untuk buat & draf.
  const susunPayloadForm = (f: FormWebhook, modeUbah: boolean, sertakanKind: boolean, sertakanEvents = true) => {
    const events = f.events.length > 0 ? f.events : ['*'];
    const kepala = sertakanKind ? { kind: f.kind } : {};
    // events tidak dipakai kontrak uji draf (openapi testWebhookDraft)
    // — jangan kirim ke sana.
    const ekor = sertakanEvents ? { events } : {};
    if (f.kind === 'telegram') {
      return {
        ...kepala,
        config: susunConfigForm(f),
        ...(f.botToken.trim() ? { bot_token: f.botToken.trim() } : {}),
        ...ekor,
      };
    }
    if (f.kind === 'discord' || f.kind === 'slack') {
      return {
        ...kepala,
        // Slack tidak memiliki field config: jangan kirim sama
        // sekali agar audit tidak mencatat config_changed semu.
        ...(f.kind === 'discord' ? { config: susunConfigForm(f) } : {}),
        // URL preset write-only: pada mode ubah, URL yang kosong
        // berarti "pertahankan URL tersimpan" — jangan sertakan
        // field-nya (temuan Neon PR #27 ronde 6 butir 2).
        ...(modeUbah && !f.url.trim() ? {} : { url: f.url.trim() }),
        // Tujuan preset TIDAK membawa secret dari formulir (tidak
        // ada inputnya — server membangkitkan): secret sisa dari tab
        // Umum tidak boleh bocor terkirim diam-diam.
        ...ekor,
      };
    }
    return {
      ...kepala,
      url: f.url.trim(),
      ...(f.secret.trim() || !modeUbah ? { secret: f.secret.trim() } : {}),
      ...ekor,
    };
  };

  // validasiFormWebhook mencerminkan aturan server per jenis tujuan
  // (audit3 V-FF-14): galat menyebut field pemiliknya, bukan error buram.
  const validasiFormWebhook = (f: FormWebhook, modeUbah: boolean, untukDraf = false): { field: FieldFormWebhook; pesan: string } | null => {
    // Uji draf tidak memakai nama (kontrak openapi testWebhookDraft):
    // jangan halangi uji hanya karena nama belum diisi.
    if (!untukDraf && !f.name.trim()) {
      return { field: 'name', pesan: 'Nama webhook wajib diisi.' };
    }
    if (f.kind === 'telegram') {
      const token = f.botToken.trim();
      if (!token && !modeUbah) {
        return { field: 'botToken', pesan: 'Token bot wajib diisi: buat bot lewat @BotFather untuk mendapatkannya.' };
      }
      if (token && !/^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(token)) {
        return { field: 'botToken', pesan: 'Token bot tidak sah; bentuknya <id numerik>:<rahasia> dari @BotFather.' };
      }
      const chat = f.chatId.trim();
      if (!chat) {
        return { field: 'chatId', pesan: 'Chat ID wajib diisi.' };
      }
      if (!/^(-\d{1,20}|\d{1,20}|@[A-Za-z0-9_]{5,})$/.test(chat)) {
        return { field: 'chatId', pesan: 'Chat ID harus ID numerik (grup/kanal boleh negatif) atau @username kanal publik.' };
      }
      return null;
    }
    // URL preset write-only (temuan Neon PR #27 ronde 6 butir 2):
    // pada mode ubah, URL Discord/Slack yang kosong berarti
    // "pertahankan URL tersimpan" — lewati pemeriksaan URL (Nama
    // Pengirim Discord tetap diperiksa panjangnya).
    if (modeUbah && (f.kind === 'discord' || f.kind === 'slack') && !f.url.trim()) {
      if (f.kind === 'discord' && f.senderName.trim().length > 80) {
        return { field: 'senderName', pesan: 'Nama pengirim Discord maksimal 80 karakter.' };
      }
      return null;
    }
    let parsed: URL;
    try {
      parsed = new URL(f.url.trim());
    } catch {
      return { field: 'url', pesan: 'URL webhook tidak valid.' };
    }
    // Segmen path diperiksa lengkap (bukan hanya awalan) sejajar
    // validasi server: URL setengah seperti /api/webhooks/123 tanpa
    // token harus tertolak di klien, bukan 400 dari server.
    // Segmen path diperiksa TANPA membuang segmen kosong di tengah
    // dan port harus bawaan — sejajar persis ValidasiURLTujuan di
    // server: /api//webhooks/... dan :8443 tertolak di sini, bukan
    // 400 dari server. (new URL menormalkan :443 pada https menjadi
    // port kosong, jadi :443 tetap diterima seperti di server.)
    const pathTrim = parsed.pathname.replace(/^\/+|\/+$/g, '');
    const segmen = pathTrim ? pathTrim.split('/') : [];
    const segmenUtuh = segmen.every((s) => s !== '');
    if (f.kind === 'discord') {
      const hostSah = parsed.hostname === 'discord.com' || parsed.hostname === 'discordapp.com';
      const pathSah = segmenUtuh && segmen.length === 4 && segmen[0] === 'api' && segmen[1] === 'webhooks';
      if (parsed.protocol !== 'https:' || parsed.port !== '' || !hostSah || !pathSah) {
        return { field: 'url', pesan: 'URL harus URL webhook Discord lengkap: https://discord.com/api/webhooks/<id>/<token>' };
      }
      if (f.senderName.trim().length > 80) {
        return { field: 'senderName', pesan: 'Nama pengirim Discord maksimal 80 karakter.' };
      }
    } else if (f.kind === 'slack') {
      const pathSah = segmenUtuh && segmen.length === 4 && segmen[0] === 'services';
      if (parsed.protocol !== 'https:' || parsed.port !== '' || parsed.hostname !== 'hooks.slack.com' || !pathSah) {
        return { field: 'url', pesan: 'URL harus URL webhook masuk Slack lengkap: https://hooks.slack.com/services/<...>/<...>/<...>' };
      }
    } else if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { field: 'url', pesan: 'URL webhook harus diawali http:// atau https://.' };
    }
    if (f.kind === 'generic' && !modeUbah && !f.secret.trim()) {
      return {
        field: 'secret',
        pesan: 'Rahasia wajib diisi: payload webhook selalu ditandatangani dengan rahasia ini.',
      };
    }
    return null;
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    if (creating) return;
    const modeUbah = editingWebhook !== null;
    const galat = validasiFormWebhook(newWebhook, modeUbah);
    if (galat) {
      setGalatWebhook(galat);
      toast.error(galat.pesan, 'Data Webhook Tidak Lengkap');
      return;
    }
    setGalatWebhook(null);
    setCreating(true);
    try {
      const payload = susunPayloadForm(newWebhook, modeUbah, !modeUbah);
      if (modeUbah && editingWebhook) {
        await api.webhooks.update(editingWebhook.id, { name: newWebhook.name.trim(), ...payload });
        toast.success('Perubahan webhook berhasil disimpan.', 'Webhook Diubah');
      } else {
        await api.webhooks.create({ name: newWebhook.name.trim(), enabled: newWebhook.enabled, ...payload });
        toast.success('Webhook baru berhasil didaftarkan.', 'Webhook Dibuat');
      }
      setIsCreateOpen(false);
      setEditingWebhook(null);
      setNewWebhook(bentukAwalFormWebhook);
      void loadWebhooks();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, modeUbah ? 'Gagal menyimpan perubahan webhook.' : 'Gagal mendaftarkan webhook.'));
    } finally {
      setCreating(false);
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
      toast.error(galat.pesan, 'Data Webhook Tidak Lengkap');
      return;
    }
    // Draf bersifat tanpa keadaan: kredensial tersimpan tidak bisa
    // dirujuk (token/secret tidak pernah dibaca balik). Pada mode ubah,
    // uji draf telegram/generic dengan kredensial kosong pasti ditolak
    // backend — sampaikan di klien dengan jelas dan arahkan ke tombol
    // Uji pada kartu tersimpan.
    if (editingWebhook && newWebhook.kind === 'telegram' && !newWebhook.botToken.trim()) {
      const pesan = 'Uji kirim draf pada mode ubah memerlukan token bot diisi di formulir. Untuk menguji tujuan yang tersimpan, pakai tombol Uji pada kartu webhook.';
      setGalatWebhook({ field: 'botToken', pesan });
      toast.error(pesan, 'Uji Kirim Draf');
      return;
    }
    if (editingWebhook && newWebhook.kind === 'generic' && !newWebhook.secret.trim()) {
      const pesan = 'Uji kirim draf pada mode ubah memerlukan rahasia diisi di formulir. Untuk menguji tujuan yang tersimpan, pakai tombol Uji pada kartu webhook.';
      setGalatWebhook({ field: 'secret', pesan });
      toast.error(pesan, 'Uji Kirim Draf');
      return;
    }
    // Sejajar telegram/generic di atas: URL preset write-only tidak
    // bisa dirujuk dari tersimpan — uji draf mode ubah butuh URL
    // diisi di formulir (temuan Neon PR #27 ronde 6 butir 2).
    if (editingWebhook && (newWebhook.kind === 'discord' || newWebhook.kind === 'slack') && !newWebhook.url.trim()) {
      const pesan = 'Uji kirim draf pada mode ubah memerlukan URL webhook diisi di formulir. Untuk menguji tujuan yang tersimpan, pakai tombol Uji pada kartu webhook.';
      setGalatWebhook({ field: 'url', pesan });
      toast.error(pesan, 'Uji Kirim Draf');
      return;
    }
    setTestingDraft(true);
    try {
      const payload = susunPayloadForm(newWebhook, editingWebhook !== null, true, false);
      const res = await api.webhooks.testDraft(payload);
      const statusCode = typeof res.status === 'number' ? res.status : res.status_code;
      const gagal =
        res.status === 'failed' ||
        (typeof statusCode === 'number' && (statusCode < 200 || statusCode >= 300)) ||
        (typeof res.status === 'string' && res.status.startsWith('HTTP '));
      if (!gagal) {
        toast.success(`Uji kirim draf terkirim. Status: ${res.status}, Durasi: ${res.duration_ms}ms`, 'Uji Kirim Terkirim');
      } else {
        const detail = res.error ? `: ${res.error}` : '';
        toast.error(`Uji kirim draf gagal (Status: ${res.status}${detail})`, 'Uji Kirim Gagal');
      }
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Gagal menguji kirim draf webhook.'));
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
      toast.success(!wh.enabled ? 'Webhook diaktifkan.' : 'Webhook dinonaktifkan.', 'Status Webhook Diubah');
      void loadWebhooks();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Gagal mengubah status webhook.'));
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
      const isFailed =
        res.status === 'failed' ||
        (typeof statusCode === 'number' && (statusCode < 200 || statusCode >= 300)) ||
        (typeof res.status === 'string' && res.status.startsWith('HTTP '));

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

  // URL preset write-only (temuan Neon PR #27 ronde 6 butir 2):
  // pada mode ubah, URL Discord/Slack tidak dibaca balik dari server
  // — input boleh kosong dan kosong berarti "pertahankan URL tersimpan".
  const urlBolehKosong =
    editingWebhook !== null && (newWebhook.kind === 'discord' || newWebhook.kind === 'slack');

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
            <Button variant="primary" size="sm" onClick={openCreate} icon={<Plus className="w-4 h-4" />}>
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
        <div className="space-y-4 animate-pulse" aria-hidden="true">
          {[1, 2, 3].map((i) => (
            <div key={i} className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5 flex items-center gap-3">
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
          description="Kirim event waktu-nyata (failover penyedia, pelanggaran kuota, perubahan kredensial) ke tujuan preset Discord, Telegram, atau Slack — atau ke endpoint HTTP/HTTPS kustom — secara otomatis."
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={openCreate}
              icon={<Plus className="w-4 h-4" />}
            >
              Buat Webhook Pertama
            </Button>
          }
        />
      ) : (
        // B-1701 (aturan B-1631): kartu entitas mandiri = panel samar
        // PER ENTITAS meniru ProviderCard — bukan lagi daftar datar
        // berpembagi (divide-y/border-y).
        <div className="space-y-4">
          {webhooks.map((wh) => (
            // B-1901: kartu BUKAN role=button — tombol bersarang di
            // dalamnya (toggle/Ubah/Uji/Hapus) membuat nested-
            // interactive. Riwayat dibuka tombol eksplisit di bawah.
            <div
              key={wh.id}
              className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5 group hover:bg-bg-surface-1/60 transition-colors"
            >
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0">
                  <h3 className="font-semibold text-text-primary flex flex-wrap items-center gap-2">
                    {wh.name}
                    {wh.enabled && <Badge variant="success">Aktif</Badge>}
                    {!wh.enabled && <Badge variant="warn">Nonaktif</Badge>}
                    <Badge variant="neutral">{LABEL_JENIS_WEBHOOK[wh.kind ?? 'generic']}</Badge>
                  </h3>
                  <p className="text-[11px] text-text-muted font-mono mt-1 break-all">
                    {(wh.kind ?? 'generic') === 'telegram'
                      ? (((wh.config ?? {}) as WebhookConfigTelegram).chat_id
                        ? `Telegram • chat ${((wh.config ?? {}) as WebhookConfigTelegram).chat_id}`
                        : 'Telegram • chat_id belum diatur')
                      : (wh.url_display ?? wh.url)}
                  </p>
                </div>
                <div className="shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggle(wh)}
                    disabled={aksiTerkunci || togglingId === wh.id}
                    className="p-2 rounded-md text-text-muted hover:text-white hover:bg-bg-surface-2 transition-colors cursor-pointer min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                    title={wh.enabled ? 'Nonaktifkan webhook' : 'Aktifkan webhook'}
                    // PR-8 ronde 2 (Blacksmith P3): label stabil +
                    // aria-pressed (PR8-5 Neon) — label aksi yang
                    // berubah konflik dengan semantik toggle.
                    aria-label={`Webhook ${wh.name}`}
                    aria-pressed={wh.enabled}
                  >
                    <Zap className={`w-4 h-4 ${wh.enabled ? 'text-green-400' : ''}`} aria-hidden="true" />
                  </button>
                </div>
              </div>
              
              <div className="mt-1.5">
                {wh.events.length > 0 ? (
                  <span className="flex flex-wrap gap-1.5">
                    {/* B-1700: `*` berarti semua event — tampilkan HANYA chip `*`,
                        sembunyikan chip event individual yang redundan. */}
                    {(wh.events.includes('*') ? ['*'] : wh.events).map((ev) => (
                      <span
                        key={ev}
                        className="px-1.5 py-0.5 rounded-md bg-bg-surface-1 border border-border/50 font-mono text-[11px] text-text-secondary"
                      >
                        {ev}
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="text-[11px] text-text-muted">Semua Peristiwa</span>
                )}
              </div>

              <div className="mt-3 flex flex-wrap justify-between items-center gap-2">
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
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openWebhookDeliveries(wh)}
                    aria-label={`Riwayat pengiriman webhook ${wh.name}`}
                  >
                    Riwayat
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => openEdit(wh)} disabled={aksiTerkunci} icon={<Pencil className="w-3.5 h-3.5" />}>
                    Ubah
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => handleTest(wh)} isLoading={testingId === wh.id} icon={<Play className="w-3.5 h-3.5" />}>
                    Uji
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => handleDelete(wh)} disabled={aksiTerkunci || deletingWebhookId === wh.id} isLoading={deletingWebhookId === wh.id} icon={<Trash2 className="w-3.5 h-3.5" />}>
                    Hapus
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create/Edit Drawer */}
      <Drawer
        isOpen={isCreateOpen}
        onClose={() => void mintaTutupDrawerForm(tutupDrawerForm)}
        title={editingWebhook ? 'Ubah Webhook' : 'Tambah Webhook'}
        footer={
          <>
            <Button variant="ghost" onClick={() => void mintaTutupDrawerForm(tutupDrawerForm)}>
              Batal
            </Button>
            <Button variant="primary" type="submit" form="create-webhook-form" disabled={creating}>
              {creating ? 'Menyimpan…' : editingWebhook ? 'Simpan Perubahan' : 'Simpan Webhook'}
            </Button>
          </>
        }
      >
        <form id="create-webhook-form" noValidate onSubmit={handleCreate} className="space-y-4 text-xs">
          <div>
            <span className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">Jenis Tujuan</span>
            <div
              className="grid grid-cols-2 gap-2"
              role="radiogroup"
              aria-label="Jenis tujuan webhook"
              onKeyDown={(e) => {
                // Pola WAI-ARIA radiogroup: panah berpindah pilihan
                // (dengan tabIndex keliling — hanya yang terpilih
                // masuk urutan tab), Home/End ke ujung.
                if (editingWebhook !== null) return;
                const arah = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1
                  : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0;
                let idx = OPSI_JENIS_WEBHOOK.findIndex((o) => o.kind === newWebhook.kind);
                if (e.key === 'Home') idx = 0;
                else if (e.key === 'End') idx = OPSI_JENIS_WEBHOOK.length - 1;
                else if (arah !== 0) idx = (idx + arah + OPSI_JENIS_WEBHOOK.length) % OPSI_JENIS_WEBHOOK.length;
                else return;
                e.preventDefault();
                const tujuan = OPSI_JENIS_WEBHOOK[idx];
                setNewWebhook({ ...newWebhook, kind: tujuan.kind });
                setGalatWebhook(null);
                document.getElementById(`wh-jenis-${tujuan.kind}`)?.focus();
              }}
            >
              {OPSI_JENIS_WEBHOOK.map(({ kind, label, deskripsi, Icon }) => {
                const terpilih = newWebhook.kind === kind;
                const terkunci = editingWebhook !== null;
                return (
                  <button
                    key={kind}
                    id={`wh-jenis-${kind}`}
                    type="button"
                    role="radio"
                    aria-checked={terpilih}
                    aria-label={`Pilih tujuan ${label}`}
                    tabIndex={terpilih ? 0 : -1}
                    disabled={terkunci}
                    onClick={() => { setNewWebhook({ ...newWebhook, kind }); setGalatWebhook(null); }}
                    className={`p-3 sm:p-5 rounded-card border text-left transition-all min-h-[44px] ${
                      terkunci ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                    } ${
                      terpilih
                        ? 'bg-accent/15 border-accent text-text-primary shadow-sm ring-1 ring-accent'
                        : 'bg-bg-surface-1/40 border-border/70 text-text-muted hover:border-accent/50 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 font-medium text-xs">
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      {label}
                    </span>
                    <span className="block mt-1 text-[11px] leading-snug text-text-muted">{deskripsi}</span>
                  </button>
                );
              })}
            </div>
            {editingWebhook !== null && (
              <p className="mt-1.5 text-text-muted">Jenis tujuan tidak bisa diubah; hapus webhook ini dan buat ulang untuk mengganti jenisnya.</p>
            )}
          </div>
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
              className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav min-h-[44px] sm:min-h-[38px] text-text-primary focus:outline-none focus:border-accent"
              placeholder={CONTOH_NAMA_WEBHOOK[newWebhook.kind]}
            />
            {galatWebhook?.field === 'name' && (
              <GalatField id="wh-name-galat" className="text-[11px] text-status-error mt-1.5">
                {galatWebhook.pesan}
              </GalatField>
            )}
          </div>
          {newWebhook.kind === 'telegram' ? (
            <>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="wh-bot-token" className="text-[11px] font-medium uppercase tracking-wider text-text-muted">Token Bot{editingWebhook ? '' : ' *'}</label>
                  <button
                    type="button"
                    onClick={() => setShowBotToken(!showBotToken)}
                    aria-pressed={showBotToken}
                    aria-label={showBotToken ? 'Sembunyikan token bot' : 'Tampilkan token bot'}
                    className="text-[11px] text-text-muted hover:text-white flex items-center gap-1 min-h-[44px] sm:min-h-[28px] px-1 -my-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                  >
                    {showBotToken ? (
                      <><EyeOff className="w-3 h-3" aria-hidden="true" /><span>Sembunyikan</span></>
                    ) : (
                      <><Eye className="w-3 h-3" aria-hidden="true" /><span>Tampilkan</span></>
                    )}
                  </button>
                </div>
                <input
                  id="wh-bot-token"
                  type={showBotToken ? 'text' : 'password'}
                  required={!editingWebhook}
                  autoComplete="off"
                  value={newWebhook.botToken}
                  onChange={(e) => {
                    setNewWebhook({ ...newWebhook, botToken: e.target.value });
                    if (galatWebhook?.field === 'botToken') setGalatWebhook(null);
                  }}
                  aria-invalid={galatWebhook?.field === 'botToken' ? true : undefined}
                  aria-describedby={galatWebhook?.field === 'botToken' ? 'wh-bot-token-galat' : undefined}
                  className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav min-h-[44px] sm:min-h-[38px] text-text-primary font-mono focus:outline-none focus:border-accent"
                  placeholder={editingWebhook ? 'Biarkan kosong untuk mempertahankan token saat ini' : '123456789:AA…'}
                />
                {galatWebhook?.field === 'botToken' && (
                  <GalatField id="wh-bot-token-galat" className="text-[11px] text-status-error mt-1.5">
                    {galatWebhook.pesan}
                  </GalatField>
                )}
              </div>
              <div>
                <label htmlFor="wh-chat-id" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">Chat ID *</label>
                <input
                  id="wh-chat-id"
                  type="text"
                  required
                  autoComplete="off"
                  value={newWebhook.chatId}
                  onChange={(e) => {
                    setNewWebhook({ ...newWebhook, chatId: e.target.value });
                    if (galatWebhook?.field === 'chatId') setGalatWebhook(null);
                  }}
                  aria-invalid={galatWebhook?.field === 'chatId' ? true : undefined}
                  aria-describedby={galatWebhook?.field === 'chatId' ? 'wh-chat-id-galat' : undefined}
                  className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav min-h-[44px] sm:min-h-[38px] text-text-primary font-mono focus:outline-none focus:border-accent"
                  placeholder="-1001234567890 atau @namakanal"
                />
                {galatWebhook?.field === 'chatId' && (
                  <GalatField id="wh-chat-id-galat" className="text-[11px] text-status-error mt-1.5">
                    {galatWebhook.pesan}
                  </GalatField>
                )}
              </div>
              <div className="p-3 sm:p-5 rounded-card border border-border bg-bg-surface-1/40 text-[11px] text-text-secondary space-y-1">
                <p className="font-medium text-text-primary">Cara mendapatkan token &amp; Chat ID:</p>
                <p>1. Kirim pesan ke @BotFather → kirim /newbot → salin token botnya ke kolom Token Bot.</p>
                <p>2. Tambahkan bot ke grup/kanal (jadikan admin untuk kanal) dan kirim satu pesan di sana. Penerima perorangan wajib menekan "Start" pada bot lebih dulu.</p>
                <p>3. Buka api.telegram.org/bot&lt;token&gt;/getUpdates dan baca chat.id dari pesan itu — atau pakai @username untuk kanal publik.</p>
              </div>
            </>
          ) : (
            <div>
              <label htmlFor="wh-url" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">
                {newWebhook.kind === 'discord' ? 'URL Webhook Discord' : newWebhook.kind === 'slack' ? 'URL Webhook Slack' : 'URL Endpoint'}{urlBolehKosong ? '' : ' *'}
              </label>
              <input
                id="wh-url"
                type="url"
                required={!urlBolehKosong}
                value={newWebhook.url}
                onChange={(e) => {
                  setNewWebhook({ ...newWebhook, url: e.target.value });
                  if (galatWebhook?.field === 'url') setGalatWebhook(null);
                }}
                aria-invalid={galatWebhook?.field === 'url' ? true : undefined}
                aria-describedby={galatWebhook?.field === 'url' ? 'wh-url-galat' : undefined}
                className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav min-h-[44px] sm:min-h-[38px] text-text-primary font-mono focus:outline-none focus:border-accent"
                placeholder={urlBolehKosong ? 'Biarkan kosong untuk mempertahankan URL saat ini' : newWebhook.kind === 'discord' ? 'https://discord.com/api/webhooks/…' : newWebhook.kind === 'slack' ? 'https://hooks.slack.com/services/…' : 'https://...'}
              />
              {galatWebhook?.field === 'url' && (
                <GalatField id="wh-url-galat" className="text-[11px] text-status-error mt-1.5">
                  {galatWebhook.pesan}
                </GalatField>
              )}
              {newWebhook.kind === 'discord' && (
                <div className="mt-3 space-y-3">
                  <div>
                    <label htmlFor="wh-sender" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">Nama Pengirim (opsional)</label>
                    <input
                      id="wh-sender"
                      type="text"
                      autoComplete="off"
                      maxLength={80}
                      value={newWebhook.senderName}
                      onChange={(e) => {
                        setNewWebhook({ ...newWebhook, senderName: e.target.value });
                        if (galatWebhook?.field === 'senderName') setGalatWebhook(null);
                      }}
                      aria-invalid={galatWebhook?.field === 'senderName' ? true : undefined}
                      aria-describedby={galatWebhook?.field === 'senderName' ? 'wh-sender-galat' : undefined}
                      className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav min-h-[44px] sm:min-h-[38px] text-text-primary focus:outline-none focus:border-accent"
                      placeholder="Route-X"
                    />
                    {galatWebhook?.field === 'senderName' && (
                      <GalatField id="wh-sender-galat" className="text-[11px] text-status-error mt-1.5">{galatWebhook.pesan}</GalatField>
                    )}
                  </div>
                  <div className="p-3 sm:p-5 rounded-card border border-border bg-bg-surface-1/40 text-[11px] text-text-secondary">
                    <p className="font-medium text-text-primary">Cara mendapatkan URL:</p>
                    <p className="mt-1">Di Discord: buka Pengaturan Server → Integrasi → Webhook → Webhook Baru → Salin URL Webhook, lalu tempel di sini.</p>
                  </div>
                </div>
              )}
              {newWebhook.kind === 'slack' && (
                <div className="mt-3 p-3 sm:p-5 rounded-card border border-border bg-bg-surface-1/40 text-[11px] text-text-secondary">
                  <p className="font-medium text-text-primary">Cara mendapatkan URL:</p>
                  <p className="mt-1">Di api.slack.com/apps: buat aplikasi → "Incoming Webhooks" → aktifkan → "Add New Webhook to Workspace" → pilih kanal → salin URL-nya ke sini. Kanal terikat pada URL ini.</p>
                </div>
              )}
            </div>
          )}
          {newWebhook.kind === 'generic' ? (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="wh-secret" className="text-[11px] font-medium uppercase tracking-wider text-text-muted">{editingWebhook ? 'Rahasia (kosongkan bila tidak dirotasi)' : 'Rahasia *'}</label>
              <button
                type="button"
                onClick={() => setShowSecret(!showSecret)}
                aria-pressed={showSecret}
                aria-label={showSecret ? "Sembunyikan rahasia webhook" : "Tampilkan rahasia webhook"}
                className="text-[11px] text-text-muted hover:text-white flex items-center gap-1 min-h-[44px] sm:min-h-[28px] px-1 -my-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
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
              required={!editingWebhook}
              autoComplete="off"
              value={newWebhook.secret}
              onChange={(e) => {
                setNewWebhook({ ...newWebhook, secret: e.target.value });
                if (galatWebhook?.field === 'secret') setGalatWebhook(null);
              }}
              aria-invalid={galatWebhook?.field === 'secret' ? true : undefined}
              aria-describedby={galatWebhook?.field === 'secret' ? 'wh-secret-galat' : undefined}
              className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav min-h-[44px] sm:min-h-[38px] text-text-primary font-mono focus:outline-none focus:border-accent"
              // B-1697: contoh nilai secret itu sendiri (awalan whsec_
              // pola server, lih. MaskSecret di
              // internal/webhooks/dispatcher.go) — bukan nama header.
              // Konvensi GANTI_...: penanda pola, bukan nilai siap pakai
              // (disposisi Neon ronde 2 PR #29).
              placeholder="whsec_GANTI_RAHASIA_ANDA"
            />
            {galatWebhook?.field === 'secret' && (
              <GalatField id="wh-secret-galat" className="text-[11px] text-status-error mt-1.5">
                {galatWebhook.pesan}
              </GalatField>
            )}
          </div>
          ) : (
            <p className="text-[11px] text-text-muted p-3 sm:p-5 rounded-card border border-border bg-bg-surface-1/40">
              Rahasia tanda tangan dibuat otomatis oleh server untuk tujuan preset — platform chat tidak memakainya, tetapi tanda tangan Route-X tetap konsisten.
            </p>
          )}
          <div>
            {/* Judul grup centang, bukan <label> satu kontrol (B-831):
                span berkelas identik, preseden MR-4. */}
            <span className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">Langganan Peristiwa</span>
            <div className="space-y-2 mt-2">
              {availableEvents.map(ev => (
                <div key={ev}>
                  {/* B-1694: label event "*" hanya 33px di ponsel —
                      min-w 44px di ponsel agar target sentuhnya
                      selebar kontrol lain; desktop kembali ke lebar
                      isi. Perbaikan di sini (bukan Checkbox.tsx)
                      agar komponen bersama tidak berubah. */}
                  <Checkbox
                    checked={newWebhook.events.includes(ev)}
                    onChange={() => toggleEvent(ev)}
                    label={ev}
                    className="min-w-[44px] sm:min-w-0"
                  />
                </div>
              ))}
            </div>
            <p className="mt-1.5 text-text-muted">Biarkan kosong untuk berlangganan semua peristiwa.</p>
          </div>
          {newWebhook.kind !== 'generic' &&
            (newWebhook.events.length === 0 ||
              newWebhook.events.includes('*') ||
              newWebhook.events.includes('request.completed') ||
              newWebhook.events.includes('request.failed')) && (
              <p role="note" className="text-[11px] text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-card p-3 sm:p-5">
                Peristiwa permintaan (request.completed / request.failed / semua peristiwa) bervolume tinggi dan bisa membanjiri kanal chat serta memicu batas laju platform. Untuk tujuan chat, peristiwa peringatan — penyedia, anggaran, pemutus sirkuit — adalah pilihan yang disarankan.
              </p>
            )}
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              type="button"
              className="shrink-0 whitespace-nowrap"
              onClick={() => void handleTestDraft()}
              isLoading={testingDraft}
              icon={<Send className="w-3.5 h-3.5" />}
            >
              Uji Kirim
            </Button>
            <span className="text-[11px] text-text-muted">Kirim pesan uji dari isian formulir ini sebelum disimpan.</span>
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
                    className="underline cursor-pointer inline-flex items-center min-h-[44px] sm:min-h-[28px] px-1"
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
              <div className="py-6 text-center space-y-2">
                <p className="text-xs text-text-muted">Riwayat pengiriman belum dapat dimuat.</p>
                {selectedWebhook && (
                  <Button variant="secondary" size="sm" onClick={() => void loadDeliveries(selectedWebhook.id)}>
                    Coba Lagi
                  </Button>
                )}
              </div>
            ) : deliveries.length === 0 ? (
              <p className="text-xs text-text-muted py-6 text-center">Belum ada riwayat pengiriman.</p>
            ) : (
              <div className="space-y-2">
                {deliveries.map(d => (
                  <div key={d.id} className="flex items-center justify-between p-3 bg-bg-surface-2 border border-border rounded-nav">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge variant={d.status === 'delivered' ? 'success' : d.status === 'failed' || d.status === 'abandoned' ? 'error' : 'warn'}>{labelStatusPengiriman(d.status)}</Badge>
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
                  <Badge variant={deliveryDetails.status === 'delivered' ? 'success' : deliveryDetails.status === 'failed' || deliveryDetails.status === 'abandoned' ? 'error' : 'warn'}>{labelStatusPengiriman(deliveryDetails.status)}</Badge>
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
                  {teksIsiDetailPengiriman(deliveryDetails)}
                </pre>
              </div>
            </>
          ) : (
            <div className="py-4 text-center space-y-2">
              <p className="text-text-muted">Gagal memuat detail</p>
              {selectedDeliveryId !== null && (
                <Button variant="secondary" size="sm" onClick={() => loadDeliveryDetails(selectedDeliveryId)}>
                  Coba Lagi
                </Button>
              )}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
