import { Send, MessagesSquare, Hash, Globe } from 'lucide-react';
import type { Webhook, WebhookConfigTelegram, WebhookDelivery, WebhookKind } from '../types';
import { labelStatusPengiriman } from './labelStatus';
import type { KunciBahasa } from './bahasa/kamus-id';

// Helper formulir webhook (B-1904 R7 tahap 1): dipindah utuh dari
// pages/Webhooks.tsx. Satu-satunya perubahan tanda tangan:
// susunConfigForm/susunPayloadForm menerima webhookDiedit eksplisit
// (sebelumnya menutup closure editingWebhook komponen).

// Preset tujuan webhook (migrasi 0032): empat jenis tujuan, masing-masing
// dengan konfigurasi khasnya. Umum = perilaku lama (endpoint milik
// sendiri + secret HMAC diketik pengguna); preset chat dirender backend
// menjadi pesan khas platform dan secret-nya dibangkitkan server.
export const LABEL_JENIS_WEBHOOK: Record<WebhookKind, KunciBahasa> = {
  generic: 'webhook.jenisUmum',
  discord: 'webhook.jenisDiscord',
  telegram: 'webhook.jenisTelegram',
  slack: 'webhook.jenisSlack',
};

// B-1696: contoh nama mengikuti jenis tujuan yang dipilih —
// placeholder lama "Contoh: Peringatan Slack" dikode keras untuk
// semua kind sehingga menyesatkan saat kind lain dipilih. Pola ini
// sejajar placeholder URL per-kind di formulir yang sama.
export const CONTOH_NAMA_WEBHOOK: Record<WebhookKind, KunciBahasa> = {
  generic: 'webhook.contohNamaUmum',
  discord: 'webhook.contohNamaDiscord',
  telegram: 'webhook.contohNamaTelegram',
  slack: 'webhook.contohNamaSlack',
};

export const OPSI_JENIS_WEBHOOK: { kind: WebhookKind; labelKunci: KunciBahasa; deskripsiKunci: KunciBahasa; Icon: typeof Globe }[] = [
  { kind: 'generic', labelKunci: 'webhook.jenisUmum', deskripsiKunci: 'webhook.deskripsiUmum', Icon: Globe },
  { kind: 'discord', labelKunci: 'webhook.jenisDiscord', deskripsiKunci: 'webhook.deskripsiDiscord', Icon: MessagesSquare },
  { kind: 'telegram', labelKunci: 'webhook.jenisTelegram', deskripsiKunci: 'webhook.deskripsiTelegram', Icon: Send },
  { kind: 'slack', labelKunci: 'webhook.jenisSlack', deskripsiKunci: 'webhook.deskripsiSlack', Icon: Hash },
];

export interface FormWebhook {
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

export const bentukAwalFormWebhook: FormWebhook = {
  name: '', kind: 'generic', url: '', events: [], secret: '', botToken: '', chatId: '', senderName: '', enabled: true,
};

export type FieldFormWebhook = 'name' | 'url' | 'secret' | 'botToken' | 'chatId' | 'senderName';

// FE-31: isi blok detail pengiriman. Pesan galat server selalu menang;
// tanpa pesan galat, teks mengikuti status — versi lama memakai
// cadangan 'Berhasil' untuk semua status, sehingga pengiriman
// pending/delivering/failed tanpa pesan tampil sebagai keberhasilan
// semu.
export const teksIsiDetailPengiriman = (
  d: WebhookDelivery,
  t: (kunci: KunciBahasa) => string,
): string => {
  if (d.error_message) return d.error_message;
  switch (d.status) {
    case 'delivered':
      return t('webhook.pengirimanBerhasil');
    case 'failed':
      return t('webhook.pengirimanGagalTanpaPesan');
    case 'abandoned':
      return t('webhook.pengirimanDitinggalkanTanpaPesan');
    case 'pending':
      return t('webhook.pengirimanMenunggu');
    case 'delivering':
      return t('webhook.pengirimanSedangDikirim');
    default:
      return labelStatusPengiriman(d.status);
  }
};

// susunConfigForm merakit config khas tujuan dari isian formulir.
const susunConfigForm = (f: FormWebhook, webhookDiedit: Webhook | null): Record<string, unknown> => {
  if (f.kind === 'discord') {
    const nama = f.senderName.trim();
    return nama ? { username: nama } : {};
  }
  if (f.kind === 'telegram') {
    const cfg: Record<string, unknown> = { chat_id: f.chatId.trim() };
    // Field telegram yang tidak punya input di formulir (topik forum
    // & notifikasi senyap — bisa diatur lewat API) dipertahankan dari
    // config tersimpan saat mengubah, bukan terhapus diam-diam.
    if (webhookDiedit && (webhookDiedit.kind ?? 'generic') === 'telegram') {
      const lama = (webhookDiedit.config ?? {}) as WebhookConfigTelegram;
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
export const susunPayloadForm = (f: FormWebhook, modeUbah: boolean, sertakanKind: boolean, webhookDiedit: Webhook | null, sertakanEvents = true) => {
  const events = f.events.length > 0 ? f.events : ['*'];
  const kepala = sertakanKind ? { kind: f.kind } : {};
  // events tidak dipakai kontrak uji draf (openapi testWebhookDraft)
  // — jangan kirim ke sana.
  const ekor = sertakanEvents ? { events } : {};
  if (f.kind === 'telegram') {
    return {
      ...kepala,
      config: susunConfigForm(f, webhookDiedit),
      ...(f.botToken.trim() ? { bot_token: f.botToken.trim() } : {}),
      ...ekor,
    };
  }
  if (f.kind === 'discord' || f.kind === 'slack') {
    return {
      ...kepala,
      // Slack tidak memiliki field config: jangan kirim sama
      // sekali agar audit tidak mencatat config_changed semu.
      ...(f.kind === 'discord' ? { config: susunConfigForm(f, webhookDiedit) } : {}),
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
export const validasiFormWebhook = (f: FormWebhook, modeUbah: boolean, untukDraf = false): { field: FieldFormWebhook; pesanKunci: KunciBahasa } | null => {
  // Uji draf tidak memakai nama (kontrak openapi testWebhookDraft):
  // jangan halangi uji hanya karena nama belum diisi.
  if (!untukDraf && !f.name.trim()) {
    return { field: 'name', pesanKunci: 'webhook.namaWajib' };
  }
  if (f.kind === 'telegram') {
    const token = f.botToken.trim();
    if (!token && !modeUbah) {
      return { field: 'botToken', pesanKunci: 'webhook.tokenBotWajib' };
    }
    if (token && !/^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(token)) {
      return { field: 'botToken', pesanKunci: 'webhook.tokenBotTidakSah' };
    }
    const chat = f.chatId.trim();
    if (!chat) {
      return { field: 'chatId', pesanKunci: 'webhook.chatIdWajib' };
    }
    if (!/^(-\d{1,20}|\d{1,20}|@[A-Za-z0-9_]{5,})$/.test(chat)) {
      return { field: 'chatId', pesanKunci: 'webhook.chatIdTidakSah' };
    }
    return null;
  }
  // URL preset write-only (temuan Neon PR #27 ronde 6 butir 2):
  // pada mode ubah, URL Discord/Slack yang kosong berarti
  // "pertahankan URL tersimpan" — lewati pemeriksaan URL (Nama
  // Pengirim Discord tetap diperiksa panjangnya).
  if (modeUbah && (f.kind === 'discord' || f.kind === 'slack') && !f.url.trim()) {
    if (f.kind === 'discord' && f.senderName.trim().length > 80) {
      return { field: 'senderName', pesanKunci: 'webhook.namaPengirimMaks' };
    }
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(f.url.trim());
  } catch {
    return { field: 'url', pesanKunci: 'webhook.urlTidakValid' };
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
      return { field: 'url', pesanKunci: 'webhook.urlDiscordTidakSah' };
    }
    if (f.senderName.trim().length > 80) {
      return { field: 'senderName', pesanKunci: 'webhook.namaPengirimMaks' };
    }
  } else if (f.kind === 'slack') {
    const pathSah = segmenUtuh && segmen.length === 4 && segmen[0] === 'services';
    if (parsed.protocol !== 'https:' || parsed.port !== '' || parsed.hostname !== 'hooks.slack.com' || !pathSah) {
      return { field: 'url', pesanKunci: 'webhook.urlSlackTidakSah' };
    }
  } else if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { field: 'url', pesanKunci: 'webhook.urlHarusHttp' };
  }
  if (f.kind === 'generic' && !modeUbah && !f.secret.trim()) {
    return {
      field: 'secret',
      pesanKunci: 'webhook.rahasiaWajib',
    };
  }
  return null;
};
