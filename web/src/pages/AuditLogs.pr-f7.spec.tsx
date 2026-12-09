import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AuditLogs } from './AuditLogs';
import { ToastProvider } from '../context/ToastContext';
import type { AuditLogEntry } from '../types';

// FE-35 (PR-F7): "Muat Lebih Banyak" mencampur filter draf dengan
// cursor lama. loadEntries membaca state input teks (draf yang belum
// diterapkan) untuk semua pemanggilan, sehingga mengklik Muat Lebih
// Banyak sesudah mengetik filter baru — tanpa Terapkan — menempelkan
// hasil filter draf ke daftar milik filter lama. Kini loadEntries
// hanya membaca filterTerapan, yang dibekukan saat Terapkan/Enter.

const buatEntri = (id: number, email: string): AuditLogEntry => ({
  id,
  occurred_at: '2026-11-04T01:15:00Z',
  actor_user_id: '0d6f2f3a-1111-4222-8333-444455556666',
  actor_email: email,
  actor_role: 'Admin',
  action: 'provider.create',
  resource_type: 'provider',
  resource_id: 'prov-' + id,
  ip: '127.0.0.1',
  user_agent: 'Mozilla/5.0',
  request_id: 'req-' + id,
  metadata: { name: 'openai-main' },
});

const ENTRI_AWAL = buatEntri(1, 'satu@routex.local');
const ENTRI_TERAPAN = buatEntri(2, 'dua@routex.local');
const ENTRI_LANJUTAN = buatEntri(3, 'tiga@routex.local');

const mockAuditLogs = vi.fn(
  async (_params?: Record<string, string | number | boolean | undefined | null>) => ({
    items: [] as AuditLogEntry[],
    next_cursor: undefined as string | undefined,
  }),
);

vi.mock('../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec).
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
    </ToastProvider>,
  );

describe('FE-35 — Muat Lebih Banyak mengikuti filter terapan, bukan draf', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('draf yang diubah tanpa Terapkan tidak bocor ke muatan lanjutan bercursor', async () => {
    mockAuditLogs
      .mockResolvedValueOnce({ items: [ENTRI_AWAL], next_cursor: 'kursor-2' })
      .mockResolvedValueOnce({ items: [ENTRI_TERAPAN], next_cursor: 'kursor-3' })
      .mockResolvedValueOnce({ items: [ENTRI_LANJUTAN], next_cursor: undefined });

    renderHalaman();
    expect((await screen.findAllByText(/satu@routex\.local/)).length).toBeGreaterThan(0);

    // Terapkan filter aksi provider.create.
    fireEvent.change(screen.getByPlaceholderText('Contoh: provider.create'), {
      target: { value: 'provider.create' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Terapkan Filter/ }));
    await waitFor(() => {
      expect(mockAuditLogs).toHaveBeenLastCalledWith({
        limit: '25',
        window: '24h',
        action: 'provider.create',
      });
    });
    expect((await screen.findAllByText(/dua@routex\.local/)).length).toBeGreaterThan(0);

    // Ubah draf TANPA menerapkan — muatan lanjutan tidak boleh ikut.
    fireEvent.change(screen.getByPlaceholderText('Contoh: provider.create'), {
      target: { value: 'user.delete' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Muat Lebih Banyak/ }));

    await waitFor(() => expect(mockAuditLogs).toHaveBeenCalledTimes(3));
    expect(mockAuditLogs).toHaveBeenLastCalledWith({
      limit: '25',
      window: '24h',
      action: 'provider.create',
      cursor: 'kursor-3',
    });
    expect((await screen.findAllByText(/tiga@routex\.local/)).length).toBeGreaterThan(0);
  });

  it('terapan baru GAGAL dimuat: Muat Lebih Banyak tetap memakai konteks halaman tampil (filter + cursor lama)', async () => {
    mockAuditLogs
      .mockResolvedValueOnce({ items: [ENTRI_AWAL], next_cursor: 'kursor-2' })
      .mockRejectedValueOnce(new Error('jaringan putus'))
      .mockResolvedValueOnce({ items: [ENTRI_LANJUTAN], next_cursor: undefined });

    renderHalaman();
    expect((await screen.findAllByText(/satu@routex\.local/)).length).toBeGreaterThan(0);

    // Terapkan filter baru — muatannya gagal; daftar + cursor lama
    // tetap tampil di balik pesan galat.
    fireEvent.change(screen.getByPlaceholderText('Contoh: provider.create'), {
      target: { value: 'user.delete' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Terapkan Filter/ }));
    await waitFor(() => expect(mockAuditLogs).toHaveBeenCalledTimes(2));
    expect(mockAuditLogs).toHaveBeenLastCalledWith({
      limit: '25',
      window: '24h',
      action: 'user.delete',
    });

    // Muat Lebih Banyak dari daftar lama: wajib cursor lama + TANPA
    // filter baru yang gagal itu (konteks halaman tampil), bukan
    // filterTerapan yang sudah berganti.
    fireEvent.click(screen.getByRole('button', { name: /Muat Lebih Banyak/ }));
    await waitFor(() => expect(mockAuditLogs).toHaveBeenCalledTimes(3));
    expect(mockAuditLogs).toHaveBeenLastCalledWith({
      limit: '25',
      window: '24h',
      cursor: 'kursor-2',
    });
    expect((await screen.findAllByText(/tiga@routex\.local/)).length).toBeGreaterThan(0);
  });
});
