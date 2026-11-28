import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AuditLogs } from './AuditLogs';
import { ToastProvider } from '../context/ToastContext';
import type { AuditLogEntry } from '../types';

// Spec halaman Log Audit (B-108): halaman mengonsumsi klien
// `api.system.auditLogs` yang sudah ada, dengan filter yang persis
// didukung handler backend (window/from, action, resource_type,
// actor_user_id sejak B-139, cursor).

const ENTRI: AuditLogEntry = {
  id: 42,
  occurred_at: '2026-11-04T01:15:00Z',
  actor_user_id: '0d6f2f3a-1111-4222-8333-444455556666',
  actor_email: 'admin@routex.local',
  actor_role: 'Admin',
  action: 'provider.create',
  resource_type: 'provider',
  resource_id: 'prov-1',
  ip: '127.0.0.1',
  user_agent: 'Mozilla/5.0',
  request_id: 'req-abc',
  metadata: { name: 'openai-main' },
};

const mockAuditLogs = vi.fn(
  async (_params?: Record<string, string | number | boolean | undefined | null>) => ({
    items: [ENTRI] as AuditLogEntry[],
    next_cursor: undefined as string | undefined,
  })
);

vi.mock('../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  api: {
    system: {
      auditLogs: (params?: Record<string, string | number | boolean | undefined | null>) =>
        mockAuditLogs(params),
    },
  },
}));

const renderHalaman = () =>
  render(
    <ToastProvider>
      <AuditLogs />
    </ToastProvider>
  );

describe('AuditLogs (B-108)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuditLogs.mockResolvedValue({ items: [ENTRI], next_cursor: undefined });
  });

  it('memuat dan menampilkan catatan dengan jendela bawaan 24h', async () => {
    renderHalaman();
    // Tabel desktop + daftar kartu mobile sama-sama dirender di
    // jsdom (yang membedakan hanya kelas responsif), jadi teks
    // catatan tampil dua kali.
    expect((await screen.findAllByText('provider.create')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/admin@routex\.local/).length).toBeGreaterThan(0);
    expect(mockAuditLogs).toHaveBeenCalledWith({ limit: '25', window: '24h' });
  });

  it('keadaan kosong tampil jujur sebagai belum ada catatan', async () => {
    mockAuditLogs.mockResolvedValue({ items: [], next_cursor: undefined });
    renderHalaman();
    expect(await screen.findByText('Belum ada catatan audit')).toBeInTheDocument();
  });

  it('kegagalan muat tampil sebagai error dengan tombol coba lagi, bukan daftar kosong', async () => {
    mockAuditLogs.mockRejectedValue(new Error('server audit tidak terjangkau'));
    renderHalaman();
    expect(await screen.findByText('Data gagal dimuat')).toBeInTheDocument();
    expect(screen.getByText(/server audit tidak terjangkau/)).toBeInTheDocument();
    expect(screen.queryByText('Belum ada catatan audit')).toBeNull();
  });

  it('filter aksi & jenis sumber daya dikirim sebagai parameter API yang didukung', async () => {
    renderHalaman();
    expect((await screen.findAllByText('provider.create')).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByPlaceholderText('Contoh: provider.create'), {
      target: { value: 'api_key.rotate' },
    });
    fireEvent.change(screen.getByPlaceholderText('Contoh: provider'), {
      target: { value: 'api_key' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Terapkan Filter/ }));

    await waitFor(() => {
      expect(mockAuditLogs).toHaveBeenLastCalledWith({
        limit: '25',
        window: '24h',
        action: 'api_key.rotate',
        resource_type: 'api_key',
      });
    });
  });

  it('filter aktor dikirim sebagai actor_user_id yang didukung handler (B-139)', async () => {
    renderHalaman();
    expect((await screen.findAllByText('provider.create')).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByPlaceholderText('UUID pengguna'), {
      target: { value: '0d6f2f3a-1111-4222-8333-444455556666' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Terapkan Filter/ }));

    await waitFor(() => {
      expect(mockAuditLogs).toHaveBeenLastCalledWith({
        limit: '25',
        window: '24h',
        actor_user_id: '0d6f2f3a-1111-4222-8333-444455556666',
      });
    });
  });

  it('pilihan Semua Waktu mengirim from eksplisit, bukan membiarkan bawaan backend', async () => {
    renderHalaman();
    expect((await screen.findAllByText('provider.create')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Semua Waktu' }));
    await waitFor(() => {
      expect(mockAuditLogs).toHaveBeenLastCalledWith({ limit: '25', from: '1970-01-01T00:00:00Z' });
    });
  });

  it('klik tombol aksi di sel membuka drawer detail berisi metadata catatan', async () => {
    renderHalaman();
    const tombol = await screen.findAllByRole('button', {
      name: 'Lihat detail catatan audit provider.create',
    });
    fireEvent.click(tombol[0]);
    expect(await screen.findByText('Detail Catatan Audit')).toBeInTheDocument();
    expect(screen.getByText(/"name": "openai-main"/)).toBeInTheDocument();
    expect(screen.getByText('req-abc')).toBeInTheDocument();
  });

  it('muat ulang gagal: daftar lama tetap tampil dengan penanda data terakhir (B04)', async () => {
    renderHalaman();
    expect((await screen.findAllByText('provider.create')).length).toBeGreaterThan(0);
    mockAuditLogs.mockRejectedValueOnce(new Error('jaringan putus sesaat'));
    fireEvent.click(screen.getByRole('button', { name: /Segarkan/ }));
    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
    expect(screen.getAllByText('provider.create').length).toBeGreaterThan(0);
    expect(screen.queryByText('Belum ada catatan audit')).toBeNull();
  });

  it('kursor berikutnya memuat halaman lanjutan dan menggabungkannya', async () => {
    const entri2: AuditLogEntry = { ...ENTRI, id: 41, action: 'auth.login' };
    mockAuditLogs
      .mockResolvedValueOnce({ items: [ENTRI], next_cursor: 'kursor-2' })
      .mockResolvedValueOnce({ items: [entri2], next_cursor: undefined });
    renderHalaman();
    expect((await screen.findAllByText('provider.create')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Muat Lebih Banyak…' }));
    expect((await screen.findAllByText('auth.login')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('provider.create').length).toBeGreaterThan(0);
    expect(mockAuditLogs).toHaveBeenLastCalledWith({ limit: '25', window: '24h', cursor: 'kursor-2' });
  });
});

// B-1006 (Putaran Bersih UI/UX #17, Lane 5 K-06): hasil filter log
// audit wajib mengumumkan jumlah hasil lewat pengumum sr-only
// role="status" + aria-live="polite" (pola B-970 di Requests).
describe('AuditLogs — pengumum live hasil filter (B-1006)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuditLogs.mockResolvedValue({ items: [ENTRI], next_cursor: undefined });
  });

  it('pengumum menyebut jumlah catatan tampil', async () => {
    renderHalaman();
    const pengumum = await screen.findByText('1 catatan audit ditampilkan.');
    expect(pengumum).toHaveAttribute('role', 'status');
    expect(pengumum).toHaveAttribute('aria-live', 'polite');
    expect(pengumum).toHaveClass('sr-only');
  });

  it('filter yang mengosongkan daftar diumumkan sebagai 0 catatan', async () => {
    mockAuditLogs.mockResolvedValue({ items: [], next_cursor: undefined });
    renderHalaman();
    expect(await screen.findByText('0 catatan audit ditampilkan.')).toBeInTheDocument();
  });
});
