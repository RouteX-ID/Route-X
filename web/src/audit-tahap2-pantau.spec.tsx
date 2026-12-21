// Audit mandiri tahap 2 (Pantau) — spec pengunci perbaikan butir
// 1, 5, 6, 7, 13, 14: ikatan dimensi rincian, gerbang cURL/header,
// token pointer kasar Button + override, semantik baris/kartu/tab,
// dan kejujuran angka biaya.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Button } from './components/common/Button';
import { RequestTableRow } from './components/requests/RequestTableRow';
import { RequestCardMobile } from './components/requests/RequestCardMobile';
import { RequestInspectorDrawer } from './components/requests/RequestInspectorModal';
import { Observability } from './pages/Observability';
import { ToastProvider } from './context/ToastContext';
import type { RequestLog } from './types';

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('./test/mock-bersama');
  return { default: Passthrough };
});

const seriesMock = vi.fn();
const breakdownMock = vi.fn();
const summaryMock = vi.fn();
const cacheMock = vi.fn();
vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      observability: {
        series: (...a: unknown[]) => seriesMock(...a),
        breakdown: (...a: unknown[]) => breakdownMock(...a),
        summary: (...a: unknown[]) => summaryMock(...a),
      },
      system: { cacheStats: () => cacheMock() },
    },
  };
});

const REQ: RequestLog = {
  id: 'req-1',
  request_id: 'req-uuid-1',
  provider_id: 'openai-main',
  provider_name: 'OpenAI Production',
  model_id: 'gpt-4o',
  requested_model: 'gpt-4o',
  status_code: 200,
  duration_ms: 180,
  prompt_tokens: 150,
  completion_tokens: 200,
  total_tokens: 350,
  cost_usd: '0.000700',
  client_ip: '192.168.1.10',
  is_stream: false,
  created_at: '2026-09-25T10:00:00Z',
} as RequestLog;

describe('butir 7: Button pointer kasar + override efektif', () => {
  it('size sm/md pengecilan hanya sm:pointer-fine:', () => {
    const { rerender } = render(<Button size="sm">Kecil</Button>);
    expect(screen.getByRole('button', { name: 'Kecil' }).className).toContain(
      'min-h-[44px] sm:pointer-fine:min-h-[30px]',
    );
    rerender(<Button size="md">Sedang</Button>);
    expect(screen.getByRole('button', { name: 'Sedang' }).className).toContain(
      'min-h-[44px] sm:pointer-fine:min-h-[38px]',
    );
  });

  it('override sm:pointer-fine:min-h-[36px] (Requests) menang atas bawaan sm', () => {
    render(
      <Button size="sm" className="sm:pointer-fine:min-h-[36px]">
        Segarkan
      </Button>,
    );
    const kelas = screen.getByRole('button', { name: 'Segarkan' }).className;
    expect(kelas).toContain('sm:pointer-fine:min-h-[36px]');
    expect(kelas).not.toContain('sm:pointer-fine:min-h-[30px]');
    expect(kelas).toContain('min-h-[44px]');
  });
});

describe('butir 13: baris/kartu permintaan semantik', () => {
  it('tr tanpa role/tabIndex; aksi detail tombol asli', () => {
    const onInspect = vi.fn();
    render(
      <table>
        <tbody>
          <RequestTableRow request={REQ} onInspect={onInspect} />
        </tbody>
      </table>,
    );
    const baris = screen.getByTestId('request-row-req-uuid-1');
    expect(baris.getAttribute('role')).toBeNull();
    expect(baris.getAttribute('tabindex')).toBeNull();
    expect(baris.getAttribute('aria-label')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Lihat detail permintaan req-uuid-1, status 200/ }));
    expect(onInspect).toHaveBeenCalledTimes(1);
  });

  it('kartu ponsel tombol asli berlabel ringkasan nilai', () => {
    const onInspect = vi.fn();
    render(<RequestCardMobile request={REQ} onInspect={onInspect} />);
    const kartu = screen.getByRole('button', {
      name: /Buka detail permintaan req-uuid-1, model gpt-4o, status 200, durasi 180 ms, token 350/,
    });
    expect(kartu.tagName).toBe('BUTTON');
    fireEvent.click(kartu);
    expect(onInspect).toHaveBeenCalledTimes(1);
  });
});

describe('butir 5/6/13: inspektor cURL, header, tablist APG', () => {
  const renderDrawer = (props: Partial<React.ComponentProps<typeof RequestInspectorDrawer>> = {}) =>
    render(
      <ToastProvider>
        <RequestInspectorDrawer
          isOpen
          onClose={() => {}}
          request={REQ}
          events={[]}
          payload={null}
          error={null}
          {...props}
        />
      </ToastProvider>,
    );

  it('payload absen: tab cURL tidak tersedia + tombol salin nonaktif, tanpa cURL karangan', () => {
    renderDrawer({ payloadTidakTersimpan: true });
    fireEvent.click(screen.getByRole('tab', { name: /Cuplikan cURL/ }));
    expect(screen.getByText(/Cuplikan cURL belum tersedia/)).toBeInTheDocument();
    expect(screen.queryByText(/Hello Route-X/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Salin sebagai cURL/ })).toBeDisabled();
  });

  it('header: payload gagal dimuat = belum terukur, bukan klaim tidak disimpan', () => {
    renderDrawer({ error: 'Sebagian data inspector gagal dimuat — payload: boom' });
    fireEvent.click(screen.getByRole('tab', { name: /Header HTTP/ }));
    expect(screen.getByText(/Header belum terukur/)).toBeInTheDocument();
    expect(screen.queryByText(/Header tidak disimpan untuk permintaan ini/)).not.toBeInTheDocument();
  });

  it('header: 404 sah = klaim tidak disimpan tetap tampil', () => {
    renderDrawer({ payloadTidakTersimpan: true });
    fireEvent.click(screen.getByRole('tab', { name: /Header HTTP/ }));
    expect(screen.getByText(/Header tidak disimpan untuk permintaan ini/)).toBeInTheDocument();
  });

  it('tablist APG: roving tabindex + ArrowRight/Home/End', () => {
    renderDrawer({ payload: { request_body: { messages: [{ role: 'user', content: 'halo' }] } } as never });
    const tabPayload = screen.getByRole('tab', { name: /Payload JSON/ });
    const tabHeader = screen.getByRole('tab', { name: /Header HTTP/ });
    const tabCurl = screen.getByRole('tab', { name: /Cuplikan cURL/ });
    expect(tabPayload.getAttribute('tabindex')).toBe('0');
    expect(tabHeader.getAttribute('tabindex')).toBe('-1');
    fireEvent.keyDown(tabPayload, { key: 'ArrowRight' });
    expect(tabHeader.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabHeader);
    fireEvent.keyDown(tabHeader, { key: 'End' });
    expect(tabCurl.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tabCurl, { key: 'Home' });
    expect(tabPayload.getAttribute('aria-selected')).toBe('true');
  });
});

describe('butir 1/14: Observabilitas dimensi rincian + biaya jujur', () => {
  beforeEach(() => {
    seriesMock.mockReset().mockResolvedValue({
      points: [{ timestamp: '2026-11-06T00:00:00Z', requests: 10, errors: 0, tokens: 100, cost_usd: '0.00004' }],
    });
    breakdownMock.mockReset().mockImplementation(async (dim: string) => ({
      items: [{ id: dim, name: `irisan-${dim}`, requests: 10, percentage: 100 }],
    }));
    summaryMock.mockReset().mockResolvedValue({
      total_requests: 10,
      error_requests: 0,
      error_rate: 0,
      total_tokens: 100,
      total_cost_usd: '0.00004',
      unpriced_requests: 0,
    });
    cacheMock.mockReset().mockResolvedValue({ enabled: true, total_entries: 5, hits: 3, misses: 1 });
  });

  it('ganti dimensi: rincian dimensi lama tidak tampil berlabel baru selagi fetch berjalan', async () => {
    render(<Observability />);
    expect(await screen.findByText('irisan-provider')).toBeInTheDocument();
    // Fetch dimensi model menggantung — rincian provider harus hilang.
    breakdownMock.mockImplementation(() => new Promise(() => {}));
    fireEvent.click(screen.getByRole('button', { name: 'Model' }));
    expect(screen.queryByText('irisan-provider')).not.toBeInTheDocument();
  });

  it('total biaya $0,00004 tampil 6 digit, bukan $0', async () => {
    render(<Observability />);
    expect(await screen.findByText(/Estimasi: \$0\.00004/)).toBeInTheDocument();
  });

  it("summary berbiaya '0' tidak jatuh ke angka deret", async () => {
    summaryMock.mockResolvedValue({
      total_requests: 10,
      error_requests: 0,
      error_rate: 0,
      total_tokens: 100,
      total_cost_usd: '0',
      unpriced_requests: 0,
    });
    render(<Observability />);
    expect(await screen.findByText(/Estimasi: \$0$/)).toBeInTheDocument();
    expect(screen.queryByText(/Estimasi: \$0\.00004/)).not.toBeInTheDocument();
  });
});
