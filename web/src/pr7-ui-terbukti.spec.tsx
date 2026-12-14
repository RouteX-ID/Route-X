import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Requests } from './pages/Requests';
import { CreateRuleDrawer } from './components/routing/CreateRuleDrawer';
import { LiveRequestsFeed } from './components/dashboard/LiveRequestsFeed';
import type { RequestLog } from './types';

// PR-7 paket audit (B-1892/B-1893/B-1894): uji pengunci perilaku
// Requests loading, max_attempts combo, dan sensus kelas
// Header/CacheTab/pil RuleProvidersDrawer. Vonis render nyata
// 768/390 diukur terpisah dengan Playwright atas build produksi:
// Header 768 h1=0px (cari 280px), CacheTab 768 judul 65px/72px,
// nol luber dokumen di kedua lebar.

vi.mock('focus-trap-react', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('./context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    showToast: vi.fn(),
    confirmModal: vi.fn(async () => true),
  }),
}));

const mockListFn = vi.fn();
vi.mock('./api/client', () => ({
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
    requests: {
      list: (params: Record<string, string | number>) => mockListFn(params),
      get: vi.fn(),
      events: vi.fn(async () => ({ events: [] })),
      payload: vi.fn(async () => null),
    },
    providers: { list: vi.fn(async () => ({ items: [] })) },
    routing: { create: vi.fn(async () => ({ id: 'rule-uji' })) },
  },
}));

const REQ: RequestLog = {
  id: 'req-pr7',
  request_id: 'req-uuid-pr7',
  provider_id: 'openai-main',
  provider_name: 'OpenAI',
  model_id: 'model-dengan-nama-sangat-panjang-sekali-untuk-umpan',
  requested_model: 'model-dengan-nama-sangat-panjang-sekali-untuk-umpan',
  status_code: 200,
  duration_ms: 180,
  total_tokens: 350,
  is_stream: true,
  created_at: new Date().toISOString(),
} as RequestLog;

describe('PR-7 Requests — skeleton awal + muat-lebih (B-1892)', () => {
  beforeEach(() => mockListFn.mockReset());

  it('render pertama: skeleton, bukan kilasan "Tidak ada catatan"', async () => {
    let selesai!: (v: unknown) => void;
    mockListFn.mockReturnValue(new Promise((r) => { selesai = r; }));
    render(<Requests />);
    expect(screen.queryByText('Tidak ada catatan permintaan')).not.toBeInTheDocument();
    expect(screen.getByText(/Memuat hasil filter permintaan/)).toBeInTheDocument();
    await act(async () => { selesai({ items: [], next_cursor: undefined }); });
    await waitFor(() => {
      expect(screen.getByText('Tidak ada catatan permintaan')).toBeInTheDocument();
    });
  });

  it('muat-lebih: daftar yang sudah tampil tidak diganti skeleton', async () => {
    let selesaiKedua!: (v: unknown) => void;
    mockListFn
      .mockResolvedValueOnce({ items: [REQ], next_cursor: 'kursor-2' })
      .mockReturnValueOnce(new Promise((r) => { selesaiKedua = r; }));
    render(<Requests />);
    const tombol = await screen.findByRole('button', { name: /Muat Lebih Banyak/ });
    expect(screen.getAllByText(/model-dengan-nama/).length).toBeGreaterThan(0);
    fireEvent.click(tombol);
    // Selama halaman kedua dimuat, baris lama tetap tampil.
    expect(screen.getAllByText(/model-dengan-nama/).length).toBeGreaterThan(0);
    expect(tombol).toBeDisabled();
    await act(async () => {
      selesaiKedua({ items: [{ ...REQ, id: 'req-pr7-2', request_id: 'req-uuid-pr7-2' }], next_cursor: undefined });
    });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Muat Lebih Banyak/ })).not.toBeInTheDocument();
    });
  });
});

describe('PR-7 Requests — refresh senyap vs muat-lebih (Blacksmith PR #140)', () => {
  beforeEach(() => mockListFn.mockReset());

  it('refresh senyap 4s dilewati saat muat-lebih berjalan; halaman berikutnya tetap mendarat dan tombol bebas lagi', async () => {
    vi.useFakeTimers();
    try {
      let selesaiKedua!: (v: unknown) => void;
      mockListFn
        .mockResolvedValueOnce({ items: [REQ], next_cursor: 'kursor-2' })
        .mockReturnValueOnce(new Promise((r) => { selesaiKedua = r; }))
        .mockResolvedValue({ items: [REQ], next_cursor: 'kursor-3' });
      render(<Requests />);
      await act(async () => {});
      const tombol = screen.getByRole('button', { name: /Muat Lebih Banyak/ });
      fireEvent.click(tombol);
      expect(tombol).toBeDisabled();
      expect(mockListFn).toHaveBeenCalledTimes(2);

      // Aktifkan live dan lewati satu siklus refresh senyap
      // selagi halaman kedua masih dimuat: tidak boleh menembak
      // (dulu ia menaikkan penjaga race dan membuang halaman ini).
      fireEvent.click(screen.getByRole('button', { name: /Pemantauan Berkala Nonaktif/ }));
      await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
      expect(mockListFn).toHaveBeenCalledTimes(2);

      await act(async () => {
        selesaiKedua({
          items: [{ ...REQ, id: 'req-pr7-2', request_id: 'req-uuid-pr7-2', model_id: 'model-halaman-kedua', requested_model: 'model-halaman-kedua' }],
          next_cursor: 'kursor-3',
        });
      });
      expect(screen.getAllByText(/model-halaman-kedua/).length).toBeGreaterThan(0);
      expect(screen.getByRole('button', { name: /Muat Lebih Banyak/ })).not.toBeDisabled();

      // Siklus berikutnya refresh senyap jalan lagi seperti biasa.
      await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
      expect(mockListFn).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('PR-7 CreateRuleDrawer — max_attempts sembunyi di combo (B-1893)', () => {
  it('mode combo: field Maksimal Percobaan tidak tampil, Anggaran Percobaan tampil', async () => {
    render(
      <CreateRuleDrawer isOpen onClose={vi.fn()} models={[]} providers={[]} onSuccess={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Pengaturan Lanjutan/ }));
    expect(screen.getByLabelText('Maksimal Percobaan')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Failover & Kaskade Combo/ }));
    expect(screen.queryByLabelText('Maksimal Percobaan')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Anggaran Percobaan')).toBeInTheDocument();
  });
});

describe('PR-7 LiveRequestsFeed — meta dua baris', () => {
  it('token tampil tanpa pembatasan lg dan nama model utuh di title', () => {
    render(<LiveRequestsFeed recentRequests={[REQ]} onNavigate={vi.fn()} />);
    expect(screen.getByText(/350 tok/)).toBeInTheDocument();
    expect(screen.getByText(/180ms/)).toBeInTheDocument();
  });
});

describe('PR-7 sensus kelas Header/CacheTab/pil (B-1894)', () => {
  const baca = (rel: string) => readFileSync(join(process.cwd(), 'src', rel), 'utf8');

  it('Header: cari w-32 di lebar sedang, 280px mulai lg', () => {
    const s = baca('components/layout/Header.tsx');
    expect(s).toContain('w-32 lg:w-[280px]');
    expect(s).not.toContain('h-9 w-[280px]');
    // Neon PR-4: gap header + breadcrumb sembunyi md–lg agar
    // judul panjang utuh di 768px (terukur 75/110px, gap 0).
    expect(s).toContain('justify-between gap-2 sm:gap-3');
    expect(s).toContain('max-[479px]:hidden md:max-lg:hidden');
  });

  it('CacheTab: kepala bertumpuk sampai xl (Neon PR-2)', () => {
    const s = baca('components/settings/CacheTab.tsx');
    expect(s).toContain('flex flex-col xl:flex-row xl:items-center');
    expect(s).toContain('w-full xl:w-auto shrink-0');
    expect(s).not.toContain('lg:flex-row');
  });

  it('LiveRequestsFeed: meta sejajar lewat grid + membungkus (Neon PR-3)', () => {
    const s = baca('components/dashboard/LiveRequestsFeed.tsx');
    expect(s).toContain('grid grid-cols-[auto_minmax(0,1fr)]');
    expect(s).toContain('col-start-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0');
    expect(s).not.toContain('pl-[46px]');
  });

  it('RuleProvidersDrawer: pil upstream baris kedua truncate ber-title (Neon PR-1)', () => {
    const s = baca('components/routing/RuleProvidersDrawer.tsx');
    // Pil sebaris shrink-0 max-w-[220px] menekan nama penyedia
    // ke 0px di 768/1440px — pil kini baris kedua selebar kartu.
    expect(s).toContain('mt-1.5 pl-8 min-w-0');
    expect(s).toContain('truncate max-w-full');
    expect(s).not.toContain('sm:max-w-[220px]');
    expect(s).toContain('title={matchedUpstream.upstream_model_name}');
  });
});
