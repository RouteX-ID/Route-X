import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RequestInspectorModal } from './RequestInspectorModal';
import type { RequestLog } from '../../types';

// Spec pengunci Putaran #57 (K-1): keadaan kosong inspector TIDAK BOLEH
// lagi menyatakan Route-X "tidak merekam" body/header — sejak B-1250
// body dan header (tersaring) memang direkam untuk request yang
// body-nya dibaca gateway. Keadaan 404 payload berarti request ditolak
// sebelum body dibaca ATAU payload sudah terhapus retensi; teks UI
// harus mengatakan itu, bukan menyangkal perekaman yang nyata-nyata
// terjadi untuk request lain. Spec ini MERAH di pohon lama (teks lama
// memuat "tidak merekam body/header") dan HIJAU sesudah pelurusan.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

const MOCK_REQUEST: RequestLog = {
  id: 'req-1',
  request_id: 'req-uuid-1',
  provider_id: 'openai-main',
  provider_name: 'OpenAI Production',
  model_id: 'gpt-4o',
  requested_model: 'gpt-4o',
  status_code: 429,
  duration_ms: 12,
  prompt_tokens: 0,
  completion_tokens: 0,
  total_tokens: 0,
  cost_usd: '0.000000',
  client_ip: '192.168.1.10',
  is_stream: false,
  created_at: '2026-09-25T10:00:00Z',
};

describe('RequestInspectorModal — kejujuran keadaan kosong payload (Putaran #57)', () => {
  it('payload 404 → penjelasan menyebut sebab sebenarnya, BUKAN "tidak merekam"', () => {
    render(
      <RequestInspectorModal
        isOpen
        onClose={() => {}}
        request={MOCK_REQUEST}
        events={[]}
        payload={null}
        payloadTidakTersimpan
        error={null}
      />,
    );

    expect(
      screen.getByText(/Payload permintaan tidak disimpan untuk permintaan ini/),
    ).toBeInTheDocument();
    expect(screen.getByText(/ditolak sebelum body dibaca/)).toBeInTheDocument();
    expect(screen.getByText(/sudah terhapus oleh retensi/)).toBeInTheDocument();
    // Klaim lama yang salah tidak boleh muncul dalam keadaan apa pun.
    expect(screen.queryByText(/tidak merekam/)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/retensi keamanan/),
    ).not.toBeInTheDocument();
  });

  it('tab Header tanpa payload → penjelasan menyebut header tersimpan bersama payload tersaring', () => {
    render(
      <RequestInspectorModal
        isOpen
        onClose={() => {}}
        request={MOCK_REQUEST}
        events={[]}
        payload={null}
        payloadTidakTersimpan
        error={null}
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: /Header HTTP/ }));

    expect(
      screen.getByText(/Header tidak disimpan untuk permintaan ini/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/header kredensial selalu disaring/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/tidak merekam/)).not.toBeInTheDocument();
  });
});
