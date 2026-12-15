import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RequestTableRow } from './RequestTableRow';
import { RequestCardMobile } from './RequestCardMobile';
import { RequestInspectorModal } from './RequestInspectorModal';
import type { RequestLog } from '../../types';

// B-963: nilai diagnostik kunci (request_id, client_ip) terpotong
// (truncate + max-w) di baris tabel & kartu mobile TANPA jalur baca
// penuh di permukaan mana pun — inspector bahkan tidak merender
// request_id sama sekali. Pola B-890: elemen terpotong membawa
// title berisi nilai penuh; inspector menampilkan baris request_id
// penuh mengikuti pola baris detail metriknya.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

const ID_PENUH = '3f8a1c2e-9b4d-4e7a-a5c1-0123456789ab';
const IP_PENUH = '2001:0db8:85a3:0000:0000:8a2e:0370:7334';

const MOCK_REQUEST: RequestLog = {
  id: 'req-1',
  request_id: ID_PENUH,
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
  client_ip: IP_PENUH,
  is_stream: false,
  created_at: '2026-09-25T10:00:00Z',
};

describe('baca penuh nilai diagnostik (B-963)', () => {
  it('RequestTableRow: request_id & client_ip terpotong membawa title nilai penuh', () => {
    render(
      <table>
        <tbody>
          <RequestTableRow request={MOCK_REQUEST} onInspect={vi.fn()} />
        </tbody>
      </table>,
    );
    const elId = screen.getByText(ID_PENUH);
    expect(elId).toHaveAttribute('title', ID_PENUH);
    const elIp = screen.getByText(IP_PENUH);
    expect(elIp).toHaveAttribute('title', IP_PENUH);
  });

  it('RequestCardMobile: client_ip & request_id terpotong membawa title nilai penuh', () => {
    render(<RequestCardMobile request={MOCK_REQUEST} onInspect={vi.fn()} />);
    const elIp = screen.getByText(IP_PENUH);
    expect(elIp).toHaveAttribute('title', IP_PENUH);
    const elId = screen.getByText(`ID: ${ID_PENUH}`);
    expect(elId).toHaveAttribute('title', ID_PENUH);
  });

  it('RequestInspectorModal: request_id tampil PENUH sebagai baris detail', () => {
    render(
      <RequestInspectorModal
        isOpen
        onClose={vi.fn()}
        request={MOCK_REQUEST}
        events={[]}
        payload={null}
      />,
    );
    // Teks persis nilai penuh (bukan terpotong): baris detail
    // inspector adalah permukaan baca penuh untuk pengenal ini.
    expect(screen.getByText(ID_PENUH)).toBeInTheDocument();
    expect(screen.getByText('ID Permintaan')).toBeInTheDocument();
  });
});
