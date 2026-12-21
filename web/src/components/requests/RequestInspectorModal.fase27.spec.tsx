import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RequestInspectorModal } from './RequestInspectorModal';
import type { RequestLog } from '../../types';

// Spec pengunci B-593: bila events GAGAL dimuat, timeline TIDAK BOLEH
// mengklaim "Tidak ada rekaman event sekunder." — klaim kosong itu hanya
// sah bila events memang kosong secara sah. Penanda gagal khusus events
// (`eventsGagal`) membedakan kegagalan events dari kegagalan payload:
// bila HANYA payload gagal sementara events kosong secara sah, klaim
// kosong tetap benar dan harus tampil.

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

const KLAIM_KOSONG = 'Tidak ada rekaman event sekunder.';
const PENANDA_GAGAL = 'Riwayat event belum dapat dimuat.';

function renderModal(props: {
  eventsGagal?: boolean;
  error?: string | null;
}) {
  return render(
    <RequestInspectorModal
      isOpen
      onClose={() => {}}
      request={MOCK_REQUEST}
      events={[]}
      payload={null}
      eventsGagal={props.eventsGagal}
      error={props.error ?? null}
    />,
  );
}

describe('RequestInspectorModal — klaim kosong timeline saat events gagal (B-593)', () => {
  it('events=[] + events GAGAL → penanda belum-terukur tampil, klaim kosong TIDAK tampil', () => {
    renderModal({
      eventsGagal: true,
      error: 'Sebagian data inspector gagal dimuat — events: boom',
    });
    // Butir 14: penanda yang sama kini juga legenda waterfall.
    expect(screen.getAllByText(PENANDA_GAGAL).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(KLAIM_KOSONG)).not.toBeInTheDocument();
  });

  it('kontrol: events=[] + tanpa galat → klaim kosong tampil (benar)', () => {
    renderModal({ eventsGagal: false });
    expect(screen.getByText(KLAIM_KOSONG)).toBeInTheDocument();
    expect(screen.queryByText(PENANDA_GAGAL)).not.toBeInTheDocument();
  });

  it('kontrol: HANYA payload gagal (events kosong secara sah) → klaim kosong tetap tampil', () => {
    renderModal({
      eventsGagal: false,
      error: 'Sebagian data inspector gagal dimuat — payload: boom',
    });
    expect(screen.getByText(KLAIM_KOSONG)).toBeInTheDocument();
    expect(screen.queryByText(PENANDA_GAGAL)).not.toBeInTheDocument();
  });
});

describe('RequestInspectorModal — pola tab penuh sub-tab inspector (B-895)', () => {
  // Mengikuti preseden B-873 (Budgets): tab ber-id + aria-controls, panel
  // ber-role="tabpanel" + aria-labelledby timbal-balik. Panel headers/cURL
  // hanya dirender saat tabnya aktif (seperti Budgets), jadi rujukan
  // diperiksa pada keadaan aktif masing-masing tab.
  const PASANGAN = [
    { nama: /Payload JSON/, idTab: 'inspector-tab-payload', idPanel: 'inspector-panel-payload' },
    { nama: /Header HTTP/, idTab: 'inspector-tab-headers', idPanel: 'inspector-panel-headers' },
    { nama: /Cuplikan cURL/, idTab: 'inspector-tab-curl', idPanel: 'inspector-panel-curl' },
  ] as const;

  it('ketiga tab punya id + aria-controls dan panel aktif dirujuk dua arah secara sah', () => {
    renderModal({ eventsGagal: false });

    for (const { nama, idTab, idPanel } of PASANGAN) {
      const tab = screen.getByRole('tab', { name: nama });
      expect(tab).toHaveAttribute('id', idTab);
      expect(tab).toHaveAttribute('aria-controls', idPanel);
    }

    // Tab awal (payload): panelnya benar-benar ada dan berlabel balik.
    const panelAwal = document.getElementById('inspector-panel-payload');
    expect(panelAwal).not.toBeNull();
    expect(panelAwal).toHaveAttribute('role', 'tabpanel');
    expect(panelAwal).toHaveAttribute('aria-labelledby', 'inspector-tab-payload');
  });

  it('pasangan rujukan mengikuti tab aktif sesudah klik', () => {
    renderModal({ eventsGagal: false });

    for (const { nama, idTab, idPanel } of PASANGAN) {
      const tab = screen.getByRole('tab', { name: nama });
      fireEvent.click(tab);
      expect(tab).toHaveAttribute('aria-selected', 'true');
      const panel = document.getElementById(idPanel);
      expect(panel).not.toBeNull();
      expect(panel).toHaveAttribute('role', 'tabpanel');
      expect(panel).toHaveAttribute('aria-labelledby', idTab);
      expect(tab.getAttribute('aria-controls')).toBe(panel?.id);
    }
  });
});
