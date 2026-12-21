import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RequestInspectorModal } from './RequestInspectorModal';
import type { RequestLog } from '../../types';

// Spec pengunci B-612: selama events/payload MASIH dimuat (prop
// `memuat`), timeline + tab payload menampilkan "Memuat…", BUKAN
// klaim kosong definitif ("Tidak ada rekaman event sekunder." /
// "Payload tidak tersedia untuk request ini.") dan BUKAN
// penanda gagal — keduanya hanya sah sesudah fetch selesai.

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
  duration_ms: 180,
  prompt_tokens: 150,
  completion_tokens: 200,
  total_tokens: 350,
  cost_usd: '0.000700',
  client_ip: '192.168.1.10',
  is_stream: false,
  created_at: '2026-09-25T10:00:00Z',
};

const KLAIM_KOSONG_TIMELINE = 'Tidak ada rekaman event sekunder.';
const KLAIM_KOSONG_PAYLOAD = 'Payload tidak tersedia untuk permintaan ini.';
const PENANDA_GAGAL = 'Riwayat event belum dapat dimuat.';

function renderModal(props: { memuat?: boolean; eventsGagal?: boolean }) {
  return render(
    <RequestInspectorModal
      isOpen
      onClose={() => {}}
      request={MOCK_REQUEST}
      events={[]}
      payload={null}
      eventsGagal={props.eventsGagal ?? false}
      memuat={props.memuat ?? false}
      error={null}
    />,
  );
}

describe('RequestInspectorModal — status muat inspector (B-612)', () => {
  it('memuat=true → timeline + tab payload menampilkan "Memuat…", klaim kosong TIDAK tampil', () => {
    renderModal({ memuat: true });

    // Tiga permukaan: legenda waterfall + timeline + tab Payload (butir 14).
    const memuat = screen.getAllByText('Memuat…');
    expect(memuat.length).toBe(3);
    expect(screen.queryByText(KLAIM_KOSONG_TIMELINE)).not.toBeInTheDocument();
    expect(screen.queryByText(KLAIM_KOSONG_PAYLOAD)).not.toBeInTheDocument();
    expect(screen.queryByText(PENANDA_GAGAL)).not.toBeInTheDocument();
  });

  it('memuat=true mengalahkan penanda gagal — fetch belum selesai, jadi gagal belum boleh diklaim', () => {
    renderModal({ memuat: true, eventsGagal: true });

    expect(screen.getAllByText('Memuat…').length).toBe(3);
    expect(screen.queryByText(PENANDA_GAGAL)).not.toBeInTheDocument();
  });

  it('kontrol: memuat=false + events=[] → klaim kosong tampil, "Memuat…" TIDAK tampil', () => {
    renderModal({ memuat: false });

    expect(screen.getByText(KLAIM_KOSONG_TIMELINE)).toBeInTheDocument();
    expect(screen.getByText(KLAIM_KOSONG_PAYLOAD)).toBeInTheDocument();
    expect(screen.queryByText('Memuat…')).not.toBeInTheDocument();
  });
});

// D10 (studi zip kedua): inspektor mendahulukan apa yang gagal — blok
// pesan kesalahan tampil sebelum grid metrik (Status HTTP), bukan
// sesudah ID/waktu/model/waterfall.
describe('RequestInspectorModal — pesan kesalahan pertama (D10)', () => {
  it('urutan DOM: pesan kesalahan mendahului "Status HTTP"', () => {
    render(
      <RequestInspectorModal
        isOpen
        onClose={() => {}}
        request={{ ...MOCK_REQUEST, status_code: 502, error_message: 'upstream menolak: kuota habis' }}
        events={[]}
        payload={null}
        eventsGagal={false}
        memuat={false}
        error={null}
      />,
    );
    const pesan = screen.getByText('upstream menolak: kuota habis');
    const statusHttp = screen.getByText('Status HTTP');
    expect(
      pesan.compareDocumentPosition(statusHttp) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('tanpa error_message: blok pesan kesalahan tidak dirender', () => {
    renderModal({});
    expect(screen.queryByText('Pesan Kesalahan:')).not.toBeInTheDocument();
    expect(screen.getByText('Status HTTP')).toBeInTheDocument();
  });
});
