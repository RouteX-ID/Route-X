import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RequestTableRow } from './RequestTableRow';
import { RequestCardMobile } from './RequestCardMobile';
import { RequestInspectorModal } from './RequestInspectorModal';
import { LiveRequestsFeed } from '../dashboard/LiveRequestsFeed';
import type { RequestLog, RequestPayload } from '../../types';

// Spec pengunci W2-01 (Tahap Redesain): penanda sumber usage.
// Tiga keadaan di semua permukaan yang diubah:
// - 'lantai'  → penanda teks redup "lantai" SELALU terlihat
//   (angka taksiran tidak boleh tampil sebagai angka pasti);
// - 'upstream' → polos di tabel/kartu/feed; eksplisit
//   "Sumber: upstream" hanya di inspektor (tempat detail);
// - null (tidak tercatat) → polos di mana pun — null BUKAN
//   terbukti upstream, jadi tidak ada label yang dikarang.
// Sekaligus W2-02: tab Headers merender header ASLI dari payload
// dan keadaan netral bila tidak tersimpan — header karangan lama
// (host api.routex.internal dsb.) tidak boleh muncul lagi.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

const buatRequest = (overrides: Partial<RequestLog>): RequestLog => ({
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
  total_tokens: 86400,
  cost_usd: '0.000700',
  client_ip: '192.168.1.10',
  is_stream: false,
  created_at: '2026-09-25T10:00:00Z',
  ...overrides,
});

const noop = () => {};

function renderTabel(req: RequestLog) {
  return render(
    <table>
      <tbody>
        <RequestTableRow request={req} onInspect={noop} />
      </tbody>
    </table>,
  );
}

describe('W2-01 usage_source — tabel desktop', () => {
  it("lantai → penanda 'lantai' tampil di samping angka token berformat grup", () => {
    renderTabel(buatRequest({ usage_source: 'lantai' }));
    expect(screen.getByText('lantai')).toBeInTheDocument();
    // Refaktor UI/UX Des 2026: kolom Token berkepala sendiri, jadi sel
    // tabel padat memuat angka tanpa akhiran " tok"; penanda lantai
    // tetap sebaris di sel yang sama.
    const penanda = screen.getByText('lantai');
    expect(penanda.closest('td')?.textContent).toBe('86.400lantai');
  });

  it('upstream → polos tanpa penanda', () => {
    renderTabel(buatRequest({ usage_source: 'upstream' }));
    expect(screen.queryByText('lantai')).not.toBeInTheDocument();
  });

  it('null (tidak tercatat) → polos tanpa penanda', () => {
    renderTabel(buatRequest({ usage_source: null }));
    expect(screen.queryByText('lantai')).not.toBeInTheDocument();
  });
});

describe('W2-01 usage_source — kartu mobile', () => {
  it("lantai → penanda tampil; token memakai format grup yang sama dengan tabel (W2-12)", () => {
    render(<RequestCardMobile request={buatRequest({ usage_source: 'lantai' })} onInspect={noop} />);
    expect(screen.getByText('lantai')).toBeInTheDocument();
    expect(screen.getByText(/86\.400 tok/)).toBeInTheDocument();
  });

  it('upstream → polos tanpa penanda', () => {
    render(<RequestCardMobile request={buatRequest({ usage_source: 'upstream' })} onInspect={noop} />);
    expect(screen.queryByText('lantai')).not.toBeInTheDocument();
  });

  it('null → polos tanpa penanda', () => {
    render(<RequestCardMobile request={buatRequest({ usage_source: null })} onInspect={noop} />);
    expect(screen.queryByText('lantai')).not.toBeInTheDocument();
  });
});

describe('W2-01 usage_source — LiveRequestsFeed Dashboard', () => {
  it("lantai → penanda tampil; upstream/null polos; token absen tampil '—' bukan 0 (W2-12)", () => {
    const { rerender } = render(
      <LiveRequestsFeed
        recentRequests={[buatRequest({ usage_source: 'lantai' })]}
        onNavigate={noop}
      />,
    );
    expect(screen.getByText('lantai')).toBeInTheDocument();
    expect(screen.getByText(/86\.400 tok/)).toBeInTheDocument();

    rerender(
      <LiveRequestsFeed
        recentRequests={[buatRequest({ usage_source: 'upstream' })]}
        onNavigate={noop}
      />,
    );
    expect(screen.queryByText('lantai')).not.toBeInTheDocument();

    const tanpaToken: RequestLog = {
      ...buatRequest({ usage_source: null }),
      total_tokens: null as unknown as number,
    };
    rerender(<LiveRequestsFeed recentRequests={[tanpaToken]} onNavigate={noop} />);
    expect(screen.queryByText('lantai')).not.toBeInTheDocument();
    expect(screen.queryByText(/0 tok/)).not.toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});

describe('W2-01 usage_source — inspektor', () => {
  function renderInspektor(req: RequestLog, payload: RequestPayload | null = null) {
    return render(
      <RequestInspectorModal
        isOpen
        onClose={noop}
        request={req}
        events={[]}
        payload={payload}
        error={null}
      />,
    );
  }

  it("lantai → sub-teks eksplisit 'Sumber: lantai — sebagian taksiran'", () => {
    renderInspektor(buatRequest({ usage_source: 'lantai' }));
    expect(screen.getByText('Sumber: lantai — sebagian taksiran')).toBeInTheDocument();
  });

  it("upstream → sub-teks eksplisit 'Sumber: upstream' (inspektor saja)", () => {
    renderInspektor(buatRequest({ usage_source: 'upstream' }));
    expect(screen.getByText('Sumber: upstream')).toBeInTheDocument();
  });

  it('null → TANPA baris sumber (tidak mengarang label upstream)', () => {
    renderInspektor(buatRequest({ usage_source: null }));
    expect(screen.queryByText(/Sumber:/)).not.toBeInTheDocument();
  });
});

describe('W2-02 tab Headers inspektor — header asli, bukan karangan', () => {
  function renderInspektor(payload: RequestPayload | null, payloadTidakTersimpan = false) {
    return render(
      <RequestInspectorModal
        isOpen
        onClose={noop}
        request={buatRequest({})}
        events={[]}
        payload={payload}
        payloadTidakTersimpan={payloadTidakTersimpan}
        error={null}
      />,
    );
  }

  it('header tersimpan dirender apa adanya (objek → JSON terformat, string → apa adanya)', () => {
    renderInspektor({
      request_headers: { 'x-header-asli': 'nilai-asli' },
      response_headers: 'x-respons-asli: ok',
    });
    fireEvent.click(screen.getByRole('tab', { name: /Header HTTP/ }));

    expect(screen.getByText(/"x-header-asli": "nilai-asli"/)).toBeInTheDocument();
    expect(screen.getByText(/x-respons-asli: ok/)).toBeInTheDocument();
    // Karangan lama tidak boleh muncul dalam keadaan apa pun.
    expect(screen.queryByText(/api\.routex\.internal/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Route-X-Gateway-Client/)).not.toBeInTheDocument();
    expect(screen.queryByText(/rx_live_/)).not.toBeInTheDocument();
  });

  it('header tidak tersimpan → keadaan netral "Header tidak disimpan", bukan karangan', () => {
    // Butir 6: klaim definitif hanya untuk 404 sah.
    renderInspektor(null, true);
    fireEvent.click(screen.getByRole('tab', { name: /Header HTTP/ }));

    expect(screen.getByText(/Header tidak disimpan/)).toBeInTheDocument();
    expect(screen.queryByText(/api\.routex\.internal/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Gateway Inbound/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Gateway Outbound/)).not.toBeInTheDocument();
  });

  it('hanya header permintaan tersimpan → blok respons menyatakan tidak disimpan', () => {
    renderInspektor({ request_headers: { 'x-satu': '1' } });
    fireEvent.click(screen.getByRole('tab', { name: /Header HTTP/ }));

    expect(screen.getByText(/"x-satu": "1"/)).toBeInTheDocument();
    expect(
      screen.getByText('Header respons tidak disimpan untuk permintaan ini.'),
    ).toBeInTheDocument();
  });
});
