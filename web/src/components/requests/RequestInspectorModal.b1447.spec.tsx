import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RequestInspectorModal } from './RequestInspectorModal';
import type { RequestLog, RequestEvent } from '../../types';

// Spec pengunci B-1447 (Batch Keputusan): timeline kini sungguh
// memuat kind attempt_started / retry_scheduled / failover dari
// pencatat. Ketiganya berlatency NULL — inspector wajib merendernya
// dengan label yang layak dan TANPA mengarang "0 ms"; kind yang
// tidak dikenal tetap dirender aman sebagai teks mentah.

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
  status_code: 200,
  duration_ms: 200,
  prompt_tokens: 150,
  completion_tokens: 200,
  total_tokens: 350,
  cost_usd: '0.000700',
  client_ip: '192.168.1.10',
  is_stream: false,
  created_at: '2026-09-25T10:00:00Z',
};

// Urutan persis skenario pengunci B-1447 sisi Go: retry pada kandidat
// yang sama, lalu failover ke provider lain yang berhasil — ditambah
// satu kind tak dikenal di ekor. Event tanpa latency_ms mensimulasikan
// latency NULL dari DTO.
const MOCK_EVENTS: RequestEvent[] = [
  { seq: 1, kind: 'attempt_started', provider_id: 'prov-a', created_at: '2026-09-25T10:00:01Z' },
  { seq: 2, kind: 'attempt_failed', provider_id: 'prov-a', latency_ms: 120, created_at: '2026-09-25T10:00:02Z' },
  { seq: 3, kind: 'retry_scheduled', provider_id: 'prov-a', created_at: '2026-09-25T10:00:03Z' },
  { seq: 4, kind: 'attempt_started', provider_id: 'prov-a', created_at: '2026-09-25T10:00:04Z' },
  { seq: 5, kind: 'failover', provider_id: 'prov-b', created_at: '2026-09-25T10:00:05Z' },
  { seq: 6, kind: 'attempt_started', provider_id: 'prov-b', created_at: '2026-09-25T10:00:06Z' },
  { seq: 7, kind: 'attempt_succeeded', provider_id: 'prov-b', latency_ms: 80, created_at: '2026-09-25T10:00:07Z' },
  { seq: 8, kind: 'kind_dari_masa_depan', provider_id: 'prov-b', created_at: '2026-09-25T10:00:08Z' },
];

function renderModal() {
  return render(
    <RequestInspectorModal
      isOpen
      onClose={() => {}}
      request={MOCK_REQUEST}
      events={MOCK_EVENTS}
      payload={null}
      error={null}
    />,
  );
}

describe('RequestInspectorModal — kind timeline B-1447', () => {
  it('kind baru dirender dengan label manusia yang layak', () => {
    renderModal();

    expect(screen.getAllByText('Percobaan dimulai').length).toBe(3);
    expect(screen.getByText('Percobaan gagal')).toBeInTheDocument();
    expect(screen.getByText('Pengulangan dijadwalkan')).toBeInTheDocument();
    expect(screen.getByText('Beralih provider (failover)')).toBeInTheDocument();
    expect(screen.getByText('Percobaan berhasil')).toBeInTheDocument();
  });

  it('event berlatency NULL tampil "-", bukan "0 ms" karangan', () => {
    renderModal();

    // Enam baris timeline tanpa latensi: 3× attempt_started,
    // retry_scheduled, failover, kind tak dikenal = 6 penanda "-"
    // pada kolom latensi (provider semua terisi, jadi "-" di sini
    // hanya bisa milik latensi).
    expect(screen.getAllByText('-').length).toBe(6);
    expect(screen.queryByText('0 ms')).not.toBeInTheDocument();
    // Event yang memang berlatensi tetap menampilkan angkanya.
    expect(screen.getByText('120 ms')).toBeInTheDocument();
    expect(screen.getByText('80 ms')).toBeInTheDocument();
  });

  it('kind tak dikenal tetap dirender aman sebagai teks mentah', () => {
    renderModal();

    expect(screen.getByText('kind_dari_masa_depan')).toBeInTheDocument();
  });
});
