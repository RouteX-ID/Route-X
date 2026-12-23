import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Webhooks } from './Webhooks';
import { ToastProvider } from '../context/ToastContext';
import type { Webhook } from '../types';

// Fitur Preset Tujuan Webhook: pemilih kartu jenis mengganti field yang
// tampil, payload buat membawa kind/config/bot_token yang benar, daftar
// menampilkan lencana jenis + tujuan tersamar, dan mode ubah mengunci
// jenis sambil mempertahankan token/secret yang tidak diisi.

const TOKEN_BOT = '123456789:AAE_abcdefghijklmnopqrstuvwxyz0123456789';

const WH_TELEGRAM: Webhook = {
  id: 'wh-tg',
  name: 'Peringatan Telegram',
  url: `https://api.telegram.org/bot${TOKEN_BOT}/sendMessage`,
  url_display: 'https://api.telegram.org/bot[TERSEMBUNYI]/sendMessage',
  kind: 'telegram',
  config: { chat_id: '-1001234567890' },
  events: ['provider.unhealthy'],
  masked_hint: 'whsec_****wxyz',
  enabled: true,
  max_retries: 3,
  timeout_ms: 5000,
  consecutive_failures: 0,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const WH_DISCORD: Webhook = {
  id: 'wh-dc',
  name: 'Kanal Discord',
  url: 'https://discord.com/api/webhooks/123456789012345678/token-rahasia',
  url_display: 'https://discord.com/api/webhooks/123456789012345678/[TERSEMBUNYI]',
  kind: 'discord',
  config: {},
  events: ['budget.exceeded'],
  masked_hint: 'whsec_****wxyz',
  enabled: true,
  max_retries: 3,
  timeout_ms: 5000,
  consecutive_failures: 0,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const WH_SLACK: Webhook = {
  id: 'wh-sl',
  name: 'Kanal Slack',
  url: 'https://hooks.slack.com/services/T012AB34CD/B056EF78GH/abcdefghijklmnop',
  url_display: 'https://hooks.slack.com/services/T012AB34CD/B056EF78GH/[TERSEMBUNYI]',
  kind: 'slack',
  config: {},
  events: ['budget.exceeded'],
  masked_hint: 'whsec_****wxyz',
  enabled: true,
  max_retries: 3,
  timeout_ms: 5000,
  consecutive_failures: 0,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const mockList = vi.fn(async () => ({ items: [] as Webhook[] }));
const mockCreate = vi.fn(async (_data: unknown) => ({}));
const mockUpdate = vi.fn(async (_id: string, _data: unknown) => ({}));
const mockTestDraft = vi.fn(async (_data: unknown) => ({ status: 'ok', status_code: 200, duration_ms: 42 }));

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      webhooks: {
        list: () => mockList(),
        getDeliveries: async () => ({ items: [] }),
        test: async () => ({ status: 'ok', duration_ms: 10 }),
        create: (data: unknown) => mockCreate(data),
        update: (id: string, data: unknown) => mockUpdate(id, data),
        testDraft: (data: unknown) => mockTestDraft(data),
        toggle: async () => ({}),
        delete: async () => ({}),
        getDelivery: async () => ({}),
      },
    },
  };
});

const renderHalaman = () =>
  render(
    <ToastProvider>
      <Webhooks />
    </ToastProvider>,
  );

describe('Webhooks — preset tujuan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [] });
    mockCreate.mockResolvedValue({});
    mockUpdate.mockResolvedValue({});
    mockTestDraft.mockResolvedValue({ status: 'ok', status_code: 200, duration_ms: 42 });
  });

  it('pemilih jenis mengganti field formulir per tujuan', async () => {
    renderHalaman();
    fireEvent.click(await screen.findByRole('button', { name: 'Buat Webhook Pertama' }));

    // Bawaan Umum: URL Endpoint + Secret tampil, field preset tidak.
    expect(await screen.findByLabelText(/^URL Endpoint/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Rahasia/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Token Bot/)).toBeNull();

    // Discord: label URL khas + Nama Pengirim + petunjuk; Secret hilang,
    // digantikan catatan secret otomatis.
    fireEvent.click(screen.getByRole('radio', { name: /Pilih tujuan Discord/ }));
    expect(await screen.findByLabelText(/URL Webhook Discord/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Nama Pengirim/)).toBeInTheDocument();
    expect(screen.getByText(/Pengaturan Server → Integrasi/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Rahasia/)).toBeNull();
    expect(screen.getByText(/dibuat otomatis oleh server/)).toBeInTheDocument();

    // Telegram: Token Bot + Chat ID + petunjuk BotFather.
    fireEvent.click(screen.getByRole('radio', { name: /Pilih tujuan Telegram/ }));
    expect(await screen.findByLabelText(/Token Bot/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Chat ID/)).toBeInTheDocument();
    expect(screen.getByText(/@BotFather/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/URL Webhook Discord/)).toBeNull();

    // Slack: URL Slack + petunjuk aplikasi.
    fireEvent.click(screen.getByRole('radio', { name: /Pilih tujuan Slack/ }));
    expect(await screen.findByLabelText(/URL Webhook Slack/)).toBeInTheDocument();
    expect(screen.getByText(/Incoming Webhooks/)).toBeInTheDocument();

    // Kembali ke Umum: Secret tampil lagi.
    fireEvent.click(screen.getByRole('radio', { name: /Pilih tujuan Umum/ }));
    expect(await screen.findByLabelText(/^Rahasia/)).toBeInTheDocument();
  });

  it('buat telegram: payload membawa kind, bot_token, config — tanpa url/secret', async () => {
    renderHalaman();
    fireEvent.click(await screen.findByRole('button', { name: 'Buat Webhook Pertama' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Pilih tujuan Telegram/ }));
    fireEvent.change(screen.getByLabelText(/^Nama/), { target: { value: 'TG Uji' } });
    fireEvent.change(screen.getByLabelText(/Token Bot/), { target: { value: TOKEN_BOT } });
    fireEvent.change(screen.getByLabelText(/Chat ID/), { target: { value: '-1001234567890' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Webhook' }));

    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    const payload = mockCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.kind).toBe('telegram');
    expect(payload.bot_token).toBe(TOKEN_BOT);
    expect(payload.config).toEqual({ chat_id: '-1001234567890' });
    expect(payload).not.toHaveProperty('url');
    expect(payload).not.toHaveProperty('secret');
    expect(payload.events).toEqual(['*']);
  });

  it('buat discord tanpa secret: payload tanpa secret; peringatan volume tampil untuk request.*', async () => {
    renderHalaman();
    fireEvent.click(await screen.findByRole('button', { name: 'Buat Webhook Pertama' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Pilih tujuan Discord/ }));

    // Event kosong = semua event → peringatan volume wajib tampil.
    expect(await screen.findByText(/bervolume tinggi/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Nama \*$/), { target: { value: 'DC Uji' } });
    fireEvent.change(screen.getByLabelText(/URL Webhook Discord/), {
      target: { value: 'https://discord.com/api/webhooks/123456789012345678/token-rahasia' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Webhook' }));

    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    const payload = mockCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.kind).toBe('discord');
    expect(payload.url).toContain('discord.com/api/webhooks');
    expect(payload).not.toHaveProperty('secret');
  });

  it('secret sisa tab Umum tidak bocor terkirim saat beralih ke Discord', async () => {
    renderHalaman();
    fireEvent.click(await screen.findByRole('button', { name: 'Buat Webhook Pertama' }));
    // Isi secret selagi masih di tab Umum, lalu beralih jenis.
    fireEvent.change(screen.getByLabelText(/^Rahasia/), { target: { value: 'whsec_sisa_dari_umum' } });
    fireEvent.click(await screen.findByRole('radio', { name: /Pilih tujuan Discord/ }));
    fireEvent.change(screen.getByLabelText(/^Nama \*$/), { target: { value: 'DC Bocor' } });
    fireEvent.change(screen.getByLabelText(/URL Webhook Discord/), {
      target: { value: 'https://discord.com/api/webhooks/123456789012345678/token-rahasia' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Webhook' }));

    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    const payload = mockCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.kind).toBe('discord');
    expect(payload).not.toHaveProperty('secret');
  });

  it('buat slack: payload tanpa config sama sekali (Slack tak punya field config)', async () => {
    renderHalaman();
    fireEvent.click(await screen.findByRole('button', { name: 'Buat Webhook Pertama' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Pilih tujuan Slack/ }));
    fireEvent.change(screen.getByLabelText(/^Nama \*$/), { target: { value: 'SL Uji' } });
    fireEvent.change(screen.getByLabelText(/URL Webhook Slack/), {
      target: { value: 'https://hooks.slack.com/services/T012AB34CD/B056EF78GH/tokenrahasia' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Webhook' }));

    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    const payload = mockCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.kind).toBe('slack');
    expect(payload).not.toHaveProperty('config');
    expect(payload).not.toHaveProperty('secret');
  });

  it('uji kirim draf memanggil testDraft dengan konfigurasi formulir', async () => {
    renderHalaman();
    fireEvent.click(await screen.findByRole('button', { name: 'Buat Webhook Pertama' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Pilih tujuan Telegram/ }));
    fireEvent.change(screen.getByLabelText(/^Nama/), { target: { value: 'TG Draf' } });
    fireEvent.change(screen.getByLabelText(/Token Bot/), { target: { value: TOKEN_BOT } });
    fireEvent.change(screen.getByLabelText(/Chat ID/), { target: { value: '@kanalpublik' } });
    fireEvent.click(screen.getByRole('button', { name: /Uji Kirim/ }));

    await waitFor(() => expect(mockTestDraft).toHaveBeenCalledTimes(1));
    const payload = mockTestDraft.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.kind).toBe('telegram');
    expect(payload.bot_token).toBe(TOKEN_BOT);
    expect(payload.config).toEqual({ chat_id: '@kanalpublik' });
    expect(payload).not.toHaveProperty('events');
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('daftar menampilkan lencana jenis dan tujuan tersamar', async () => {
    mockList.mockResolvedValue({ items: [WH_TELEGRAM, WH_DISCORD] });
    renderHalaman();
    expect(await screen.findByText('Peringatan Telegram')).toBeInTheDocument();
    expect(screen.getByText('Telegram • chat -1001234567890')).toBeInTheDocument();
    expect(screen.getByText('https://discord.com/api/webhooks/123456789012345678/[TERSEMBUNYI]')).toBeInTheDocument();
    expect(screen.queryByText(/token-rahasia/)).toBeNull();
    expect(screen.getByText('Discord')).toBeInTheDocument();
    expect(screen.getByText('Telegram', { selector: 'span' })).toBeInTheDocument();
  });

  it('ubah telegram: jenis terkunci, chat_id terisi, token kosong tidak dikirim', async () => {
    mockList.mockResolvedValue({ items: [WH_TELEGRAM] });
    renderHalaman();
    expect(await screen.findByText('Peringatan Telegram')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Detail webhook/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah' }));

    expect(await screen.findByText('Ubah Webhook')).toBeInTheDocument();
    const radioTelegram = screen.getByRole('radio', { name: /Pilih tujuan Telegram/ });
    expect(radioTelegram).toBeDisabled();
    expect(screen.getByText(/Jenis tujuan tidak bisa diubah/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Chat ID/)).toHaveValue('-1001234567890');
    expect(screen.getByLabelText(/Token Bot/)).toHaveValue('');

    fireEvent.change(screen.getByLabelText(/Chat ID/), { target: { value: '@kanalpublik' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    const [id, payload] = mockUpdate.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(id).toBe('wh-tg');
    expect(payload.config).toEqual({ chat_id: '@kanalpublik' });
    expect(payload).not.toHaveProperty('bot_token');
    // Struct update backend tidak menerima kind (decoder ketat):
    // mengirimnya membuat mode ubah selalu 400 invalid_json
    // (temuan Neon PR #27 ronde 1 butir 1).
    expect(payload).not.toHaveProperty('kind');
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('ubah discord: url kosong (write-only) tidak dikirim, placeholder rotasi tampil', async () => {
    mockList.mockResolvedValue({ items: [WH_DISCORD] });
    renderHalaman();
    expect(await screen.findByText('Kanal Discord')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Detail webhook/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah' }));

    expect(await screen.findByText('Ubah Webhook')).toBeInTheDocument();
    const inputUrl = screen.getByLabelText(/URL Webhook Discord/);
    expect(inputUrl).toHaveValue('');
    expect(inputUrl).toHaveAttribute('placeholder', 'Biarkan kosong untuk mempertahankan URL saat ini');

    fireEvent.change(screen.getByLabelText(/^Nama \*$/), { target: { value: 'Kanal Discord Baru' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    const [id, payload] = mockUpdate.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(id).toBe('wh-dc');
    // URL write-only (temuan Neon PR #27 ronde 6 butir 2): kosong =
    // pertahankan URL tersimpan, field url tidak disertakan di PUT.
    expect(payload).not.toHaveProperty('url');
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('ubah discord: url baru yang diisi ikut terkirim di PUT', async () => {
    mockList.mockResolvedValue({ items: [WH_DISCORD] });
    renderHalaman();
    expect(await screen.findByText('Kanal Discord')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Detail webhook/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah' }));
    expect(await screen.findByText('Ubah Webhook')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/URL Webhook Discord/), {
      target: { value: 'https://discord.com/api/webhooks/987654321098765432/token-baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    const [, payload] = mockUpdate.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(payload.url).toBe('https://discord.com/api/webhooks/987654321098765432/token-baru');
  });

  it('ubah slack: url kosong (write-only) tidak dikirim', async () => {
    mockList.mockResolvedValue({ items: [WH_SLACK] });
    renderHalaman();
    expect(await screen.findByText('Kanal Slack')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Detail webhook/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah' }));

    expect(await screen.findByText('Ubah Webhook')).toBeInTheDocument();
    expect(screen.getByLabelText(/URL Webhook Slack/)).toHaveValue('');

    fireEvent.change(screen.getByLabelText(/^Nama \*$/), { target: { value: 'Kanal Slack Baru' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    const [id, payload] = mockUpdate.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(id).toBe('wh-sl');
    expect(payload).not.toHaveProperty('url');
  });

  it('uji draf mode ubah: discord url kosong ditolak di klien', async () => {
    mockList.mockResolvedValue({ items: [WH_DISCORD] });
    renderHalaman();
    expect(await screen.findByText('Kanal Discord')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Detail webhook/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah' }));
    expect(await screen.findByText('Ubah Webhook')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Uji Kirim/ }));
    expect(await screen.findByText(/Uji kirim draf pada mode ubah memerlukan URL webhook/)).toBeInTheDocument();
    expect(mockTestDraft).not.toHaveBeenCalled();
  });

  it('uji draf: respons 3xx dari server tampil sebagai gagal, bukan sukses', async () => {
    mockTestDraft.mockResolvedValue({ status: 'HTTP 302', status_code: 302, duration_ms: 15 });
    renderHalaman();
    fireEvent.click(await screen.findByRole('button', { name: 'Buat Webhook Pertama' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Pilih tujuan Telegram/ }));
    fireEvent.change(screen.getByLabelText(/^Nama/), { target: { value: 'TG Alih' } });
    fireEvent.change(screen.getByLabelText(/Token Bot/), { target: { value: TOKEN_BOT } });
    fireEvent.change(screen.getByLabelText(/Chat ID/), { target: { value: '@kanalpublik' } });
    fireEvent.click(screen.getByRole('button', { name: /Uji Kirim/ }));

    expect(await screen.findByText('Uji Kirim Gagal')).toBeInTheDocument();
    expect(screen.queryByText('Uji Kirim Terkirim')).toBeNull();
  });

  it('validasi klien discord: port non-443 dan segmen kosong di tengah ditolak di klien', async () => {
    renderHalaman();
    fireEvent.click(await screen.findByRole('button', { name: 'Buat Webhook Pertama' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Pilih tujuan Discord/ }));
    fireEvent.change(screen.getByLabelText(/^Nama \*$/), { target: { value: 'DC Port' } });
    fireEvent.change(screen.getByLabelText(/URL Webhook Discord/), {
      target: { value: 'https://discord.com:8443/api/webhooks/123456789012345678/token-rahasia' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Webhook' }));
    expect(await screen.findByText(/URL harus URL webhook Discord lengkap/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/URL Webhook Discord/), {
      target: { value: 'https://discord.com/api//webhooks/123456789012345678/token-rahasia' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Webhook' }));
    expect(await screen.findByText(/URL harus URL webhook Discord lengkap/)).toBeInTheDocument();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('ubah telegram: field API-only (thread + notifikasi senyap) lestari di payload', async () => {
    const whThread: Webhook = {
      ...WH_TELEGRAM,
      id: 'wh-tg2',
      config: { chat_id: '-1001234567890', message_thread_id: 42, disable_notification: true },
    };
    mockList.mockResolvedValue({ items: [whThread] });
    renderHalaman();
    expect(await screen.findByText('Peringatan Telegram')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Detail webhook/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah' }));
    expect(await screen.findByText('Ubah Webhook')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Chat ID/), { target: { value: '-100999888777' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    const [, payload] = mockUpdate.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(payload.config).toEqual({
      chat_id: '-100999888777',
      message_thread_id: 42,
      disable_notification: true,
    });
  });

  it('uji draf mode ubah telegram: field API-only lestari, events tidak ikut terkirim', async () => {
    const whThread: Webhook = {
      ...WH_TELEGRAM,
      id: 'wh-tg2',
      config: { chat_id: '-1001234567890', message_thread_id: 42, disable_notification: true },
    };
    mockList.mockResolvedValue({ items: [whThread] });
    renderHalaman();
    expect(await screen.findByText('Peringatan Telegram')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Detail webhook/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah' }));
    expect(await screen.findByText('Ubah Webhook')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Token Bot/), { target: { value: TOKEN_BOT } });
    fireEvent.change(screen.getByLabelText(/Chat ID/), { target: { value: '-100999888777' } });
    fireEvent.click(screen.getByRole('button', { name: /Uji Kirim/ }));

    await waitFor(() => expect(mockTestDraft).toHaveBeenCalledTimes(1));
    expect(mockTestDraft).toHaveBeenCalledWith({
      kind: 'telegram',
      bot_token: TOKEN_BOT,
      config: { chat_id: '-100999888777', message_thread_id: 42, disable_notification: true },
    });
  });

  it('uji draf mode ubah: telegram token kosong dan umum secret kosong ditolak di klien', async () => {
    mockList.mockResolvedValue({ items: [WH_TELEGRAM] });
    renderHalaman();
    expect(await screen.findByText('Peringatan Telegram')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Detail webhook/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah' }));
    expect(await screen.findByText('Ubah Webhook')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Uji Kirim/ }));
    expect(await screen.findByText(/Uji kirim draf pada mode ubah memerlukan token bot/)).toBeInTheDocument();
    expect(mockTestDraft).not.toHaveBeenCalled();
  });

  it('uji draf mode ubah: umum dengan secret kosong ditolak di klien', async () => {
    const whUmum: Webhook = { ...WH_TELEGRAM, id: 'wh-gn', name: 'Umum Lama', kind: 'generic', config: {}, url: 'https://example.com/hook', url_display: 'https://example.com/hook' };
    mockList.mockResolvedValue({ items: [whUmum] });
    renderHalaman();
    expect(await screen.findByText('Umum Lama')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Detail webhook/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah' }));
    expect(await screen.findByText('Ubah Webhook')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Uji Kirim/ }));
    expect(await screen.findByText(/Uji kirim draf pada mode ubah memerlukan rahasia/)).toBeInTheDocument();
    expect(mockTestDraft).not.toHaveBeenCalled();
  });

  it('navigasi keyboard radiogroup: panah/Home/End berpindah, terkunci di mode ubah', async () => {
    renderHalaman();
    fireEvent.click(await screen.findByRole('button', { name: 'Buat Webhook Pertama' }));
    // Drawer dirender lewat portal ke document.body, bukan container RTL.
    const grup = document.querySelector('[role="radiogroup"]') as HTMLElement;
    expect(grup).not.toBeNull();
    fireEvent.keyDown(grup, { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: /Pilih tujuan Discord/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(grup, { key: 'End' });
    expect(screen.getByRole('radio', { name: /Pilih tujuan Slack/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(grup, { key: 'Home' });
    expect(screen.getByRole('radio', { name: /Pilih tujuan Umum/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('radiogroup terkunci di mode ubah: panah tidak memindahkan pilihan', async () => {
    mockList.mockResolvedValue({ items: [WH_TELEGRAM] });
    renderHalaman();
    expect(await screen.findByText('Peringatan Telegram')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Detail webhook/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah' }));
    expect(await screen.findByText('Ubah Webhook')).toBeInTheDocument();
    const grup = document.querySelector('[role="radiogroup"]') as HTMLElement;
    expect(grup).not.toBeNull();
    fireEvent.keyDown(grup, { key: 'ArrowRight' });
    fireEvent.keyDown(grup, { key: 'End' });
    expect(screen.getByRole('radio', { name: /Pilih tujuan Telegram/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: /Pilih tujuan Slack/ })).toHaveAttribute('aria-checked', 'false');
  });

  it('validasi klien telegram: token rusak dan chat_id kosong ditolak per field', async () => {
    renderHalaman();
    fireEvent.click(await screen.findByRole('button', { name: 'Buat Webhook Pertama' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Pilih tujuan Telegram/ }));
    fireEvent.change(screen.getByLabelText(/^Nama/), { target: { value: 'TG Rusak' } });
    fireEvent.change(screen.getByLabelText(/Token Bot/), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Webhook' }));

    expect(await screen.findByText(/Token bot tidak sah/)).toBeInTheDocument();
    expect(mockCreate).not.toHaveBeenCalled();
  });
});
