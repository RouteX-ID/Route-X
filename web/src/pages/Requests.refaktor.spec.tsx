import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { Requests } from './Requests';
import type { RequestLog } from '../types';
import { bacaSumber as baca } from '../test/mock-bersama';
import { ID_REGION_HASIL_PERMINTAAN } from '../components/requests/RequestFilterBar';

// Refaktor UI/UX Des 2026 — pengunci struktur BARU halaman Permintaan
// (WP2 "tabel data"). Audit sebelum refaktor mengukur baris tabel
// 63–64px, chip ">500ms" merah di hampir setiap baris, sakelar segarkan
// otomatis berbentuk pil status, tiga lapis bilah filter, dan inspektor
// berupa Modal tengah. Spec ini mengunci keadaan sesudahnya:
//   1. baris tabel PADAT (kelas sel padat, satu baris teks, kolom angka
//      rata kanan + tabular) dengan kolom latensi berlabel "Latensi";
//   2. tanpa chip ambang latensi — latensi teks polos "180 ms";
//   3. SATU baris perkakas: segmen status (aria-pressed, deep link
//      ?tab=errors lewat initialTab), pencarian, filter, Toggle
//      segarkan otomatis berlabel terlihat, Segarkan;
//   4. inspektor = Drawer (role="dialog", panel samping) dibuka dari
//      baris; isinya memuat bidang yang dulu hanya ada di baris;
//   5. "Muat Lebih Banyak…" berelipsis tunggal, di dalam panel hasil.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

const REQ_LAMBAT: RequestLog = {
  id: 'req-1',
  request_id: 'req-uuid-1',
  provider_id: 'openai-main',
  provider_name: 'OpenAI Production',
  model_id: 'gpt-4o',
  requested_model: 'gpt-4o',
  status_code: 200,
  // Sengaja > 500 ms: dulu memicu chip merah ">500ms".
  duration_ms: 812,
  ttft_ms: 95,
  prompt_tokens: 150,
  completion_tokens: 200,
  total_tokens: 350,
  cost_usd: '0.000700',
  client_ip: '192.168.1.10',
  is_stream: true,
  api_key_name: 'Kunci Produksi',
  created_at: '2026-09-25T10:00:00Z',
};

const REQ_GALAT: RequestLog = {
  ...REQ_LAMBAT,
  id: 'req-2',
  request_id: 'req-uuid-2',
  status_code: 502,
  duration_ms: 1500,
  is_stream: false,
  error_message: 'upstream gagal',
};

const mockListFn = vi.fn();
vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    ApiError: ApiErrorMock,
    api: {
      requests: {
        list: (params: Record<string, string | number>) => mockListFn(params),
        get: vi.fn(),
        events: vi.fn(async () => ({ events: [] })),
        payload: vi.fn(async () => ({ request_body: null, response_body: null })),
      },
      providers: { list: vi.fn(async () => ({ items: [] })), listAll: vi.fn(async () => ({ items: [] })) },
    },
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  mockListFn.mockResolvedValue({ items: [REQ_LAMBAT, REQ_GALAT], next_cursor: 'kursor-2' });
});

describe('Refaktor Des 2026 — tabel Permintaan padat', () => {
  it('baris memakai sel padat satu baris; kepala kolom latensi persis "Latensi", angka rata kanan', async () => {
    render(<Requests />);
    const baris = await screen.findByTestId('request-row-req-uuid-1');
    const sel = Array.from(baris.querySelectorAll('td'));
    expect(sel.length).toBeGreaterThanOrEqual(8);
    for (const td of sel) {
      expect(td.className).toContain('py-1.5');
      expect(td.className).not.toContain('py-3');
    }
    // Tinjauan CodeRabbit PR #281: HANYA sel aksi (terakhir) yang
    // padding vertikalnya dipangkas di pointer halus desktop
    // (py-1.5 6px+6px + tombol min 28px = baris ≥40px > sasaran
    // padat 34px); sel lain dan pointer kasar tetap py-1.5.
    expect(sel[sel.length - 1].className).toContain('sm:pointer-fine:py-0.5');
    for (const td of sel.slice(0, -1)) {
      expect(td.className).not.toContain('pointer-fine:py-0.5');
    }
    const kepalaLatensi = screen.getByRole('columnheader', { name: 'Latensi' });
    expect(kepalaLatensi.className).toContain('text-right');
    // Sel latensi: teks polos redup, angka tabular, satuan berspasi.
    const selLatensi = within(baris).getByText('812 ms');
    expect(selLatensi.className).toContain('tabular-nums');
    expect(selLatensi.className).toContain('text-right');
    expect(selLatensi.className).not.toMatch(/rose|emerald|amber|sky/);
  });

  it('tanpa chip ambang latensi (">500ms"/"<300ms") di baris, kartu, maupun sumber', async () => {
    render(<Requests />);
    await screen.findByTestId('request-row-req-uuid-1');
    expect(document.body.textContent).not.toMatch(/[<>]\d{3}ms/);
    expect(baca('components/requests/utils.ts')).not.toContain('export const getLatencyPillStyle');
    expect(baca('components/requests/RequestTableRow.tsx')).not.toContain('latencyStyle');
    expect(baca('components/requests/RequestCardMobile.tsx')).not.toContain('latencyStyle');
  });

  it('warna hanya untuk status: kode 502 rose, kode 200 netral', async () => {
    render(<Requests />);
    const barisGalat = await screen.findByTestId('request-row-req-uuid-2');
    expect(within(barisGalat).getByText('502').className).toContain('text-rose-400');
    const barisOk = screen.getByTestId('request-row-req-uuid-1');
    expect(within(barisOk).getByText('200').className).toContain('text-text-secondary');
  });
});

describe('Refaktor Des 2026 — satu baris perkakas', () => {
  it('segmen status, pencarian, filter, Toggle berlabel, dan Segarkan berada di SATU kepala panel hasil', async () => {
    render(<Requests />);
    await screen.findByTestId('request-row-req-uuid-1');
    const grup = screen.getByRole('group', { name: 'Filter status permintaan' });
    const sakelar = screen.getByRole('switch', { name: 'Segarkan otomatis' });
    const cari = screen.getByPlaceholderText('Cari permintaan…');
    const segarkan = screen.getByRole('button', { name: /Segarkan$/ });
    const baris = grup.parentElement!;
    for (const el of [sakelar, cari, segarkan]) expect(baris.contains(el)).toBe(true);
    // Segmen baku (kelasTrekSegmen) — bukan tombol berbingkai bergaya kartu.
    expect(grup.className).toContain('bg-bg-surface-2/50');
    // Label sakelar TERLIHAT dan tetap — bukan pil status berganti teks.
    expect(screen.getByText('Segarkan otomatis')).toBeVisible();
    expect(screen.queryByText(/Pemantauan Berkala/)).toBeNull();
    // Kepala panel ada di panel yang sama dengan region hasil.
    const panel = document.getElementById(ID_REGION_HASIL_PERMINTAAN)!.parentElement!;
    expect(panel.className).toContain('bg-bg-surface-1/40');
    expect(panel.contains(grup)).toBe(true);
  });

  it('?tab=errors (initialTab) tetap memilih segmen Galat dan mengirim status_class=error', async () => {
    render(<Requests initialTab="errors" />);
    await waitFor(() => expect(mockListFn).toHaveBeenCalled());
    expect(mockListFn.mock.calls[0][0]).toMatchObject({ status_class: 'error' });
    expect(screen.getByRole('button', { name: 'Filter Galat' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('Muat Lebih Banyak berelipsis tunggal "…", bukan tiga titik', async () => {
    render(<Requests />);
    expect(await screen.findByRole('button', { name: 'Muat Lebih Banyak…' })).toBeInTheDocument();
    expect(screen.queryByText('Muat Lebih Banyak...')).toBeNull();
  });
});

describe('Refaktor Des 2026 — inspektor adalah Drawer', () => {
  it('klik baris membuka drawer samping role="dialog" berisi rincian lengkap', async () => {
    render(<Requests />);
    fireEvent.click(await screen.findByTestId('request-row-req-uuid-1'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByText('Detail Permintaan & Linimasa Peristiwa')).toBeInTheDocument();
    // Panel samping Drawer (lebar), bukan kotak Modal tengah.
    expect(dialog.innerHTML).toContain('animate-slide-in-right');
    expect(dialog.innerHTML).toContain('w-[560px]');
    // Bidang yang dulu hanya ada di baris/kartu kini di drawer.
    expect(within(dialog).getByText('192.168.1.10')).toBeInTheDocument();
    expect(within(dialog).getByText('95 ms')).toBeInTheDocument();
    expect(within(dialog).getByText('Stream (SSE)')).toBeInTheDocument();
    expect(within(dialog).getByText('Kunci Produksi')).toBeInTheDocument();
    // Tanpa pil ambang latensi di drawer.
    expect(dialog.textContent).not.toMatch(/[<>]\d{3}ms/);
  });

  it('sumber: inspektor merender Drawer, bukan Modal', () => {
    const src = baca('components/requests/RequestInspectorModal.tsx');
    expect(src).toContain("import { Drawer } from '../common/Drawer'");
    expect(src).not.toContain("from '../common/Modal'");
    expect(src).toContain('lebar="lebar"');
  });
});
