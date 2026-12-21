import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RequestTableRow } from './components/requests/RequestTableRow';
import { RequestCardMobile } from './components/requests/RequestCardMobile';
import { RequestInspectorModal } from './components/requests/RequestInspectorModal';
import { TrafficChart } from './components/dashboard/TrafficChart';
import { CLIEnvBanner } from './components/cli/CLIEnvBanner';
import type { RequestLog, TimeSeriesPoint } from './types';

// Spec pengunci Batch Polesan A (Putaran Polesan UI/UX #1, kandidat
// P-01..P-05). Setiap asersi menegaskan perilaku LAMA hilang:
// merah di pohon pra-polesan, hijau sesudahnya.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('./test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

const PERMINTAAN_404: RequestLog = {
  id: 'req-1',
  request_id: 'req-tanpa-kode',
  provider_id: 'penyedia-uji',
  provider_name: 'Penyedia Uji',
  model_id: 'model-uji',
  requested_model: 'model-uji',
  status_code: 404,
  duration_ms: 180,
  prompt_tokens: 150,
  completion_tokens: 200,
  total_tokens: 350,
  cost_usd: '0.000700',
  client_ip: '192.168.1.10',
  is_stream: false,
  created_at: '2026-09-25T10:00:00Z',
};

const hitungKode = (teks: string | null): number =>
  (teks?.match(/404/g) ?? []).length;

describe('P-03: kode status tampil SATU kali di daftar Permintaan', () => {
  it('baris desktop: titik + badge saja, tanpa teks kode polos pendamping', () => {
    const { container } = render(
      <table>
        <tbody>
          <RequestTableRow request={PERMINTAAN_404} onInspect={() => {}} />
        </tbody>
      </table>,
    );
    expect(hitungKode(container.textContent)).toBe(1);
  });

  it('kartu ponsel: titik + badge saja, tanpa teks kode polos pendamping', () => {
    const { container } = render(
      <RequestCardMobile request={PERMINTAAN_404} onInspect={() => {}} />,
    );
    expect(hitungKode(container.textContent)).toBe(1);
  });

  it('inspektur: badge + kata kelas WARN, tanpa angka polos terpisah', () => {
    const { container } = render(
      <RequestInspectorModal
        isOpen
        onClose={() => {}}
        request={PERMINTAAN_404}
        events={[]}
        payload={null}
        error={null}
      />,
    );
    // Bentuk lama "404 WARN" (angka + kelas dalam satu label titik)
    // tidak boleh ada lagi; kata kelas berdiri sendiri di samping badge.
    // B-1773 (6 Des 2026): kata kelas 4xx kini "PERINGATAN"
    // (sebelumnya "WARN") mengikuti temuan Verifikasi Live PR #54.
    expect(container.textContent).not.toContain('404 WARN');
    expect(screen.queryAllByText('PERINGATAN').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByText('WARN').length).toBe(0);
    expect(screen.queryAllByText('404').length).toBeGreaterThanOrEqual(1);
  });
});

describe('P-01: waktu baris Permintaan desktop memakai format id-ID 24 jam', () => {
  it('sel waktu tanpa penanda AM/PM; baris bukan-hari-ini bertanggal penuh (S-01)', () => {
    const { container } = render(
      <table>
        <tbody>
          <RequestTableRow request={PERMINTAAN_404} onInspect={() => {}} />
        </tbody>
      </table>,
    );
    expect(container.textContent).not.toMatch(/\b(AM|PM)\b/);
    // S-01: fixture 25 Sep 2026 BUKAN hari ini — sel waktu kini
    // formatTanggalWaktu ("25 Sep 2026, 10.00"), formatter yang sama
    // dengan Log Audit; unsur jamnya tetap pola bertitik 24 jam.
    expect(container.textContent).toContain('25 Sep 2026, 10.00');
  });
});

describe('P-02: kendali tersegmentasi Dasbor dua baris di bawah lebar kartu 510px', () => {
  const seri: TimeSeriesPoint[] = [
    {
      timestamp: '2026-11-20T10:00:00Z',
      requests: 3,
      errors: 0,
      tokens: 120,
      cost_usd: '0.001',
      p50_latency_ms: 40,
      p95_latency_ms: 90,
    },
  ];

  it('segmen metrik dan segmen rentang berada di baris terpisah; "7d" utuh nowrap', () => {
    render(
      <TrafficChart
        series={seri}
        metricType="requests"
        setMetricType={() => {}}
        timeWindow="24h"
        setTimeWindow={() => {}}
      />,
    );
    // Audit tahap 2 butir 13: dua grup berlabel masing-masing.
    const grupMetrik = screen.getByRole('group', { name: 'Pilih jenis metrik grafik' });
    expect(screen.getByRole('group', { name: 'Pilih rentang waktu grafik' })).toBeInTheDocument();
    const grup = grupMetrik.parentElement!;
    // Wadah menumpuk vertikal di bawah lebar kartu 510px, sebaris lagi di atasnya.
    expect(grup.className).toContain('flex-col');
    expect(grup.className).toContain('@[510px]:flex-row');

    const btnMetrik = screen.getByRole('button', { name: 'Permintaan' });
    const btn7d = screen.getByRole('button', { name: 'Rentang waktu 7 Hari' });
    // Dua baris berbeda: induk langsung kedua tombol tidak sama.
    expect(btnMetrik.parentElement).not.toBe(btn7d.parentElement);
    expect(btn7d.className).toContain('whitespace-nowrap');
  });
});

describe('P-04 & P-05: kartu Konektivitas CLI dan cuplikan kode', () => {
  const renderBanner = () =>
    render(
      <CLIEnvBanner
        installedCount={3}
        totalCount={11}
        publicBaseURL="https://contoh.invalid"
        copiedKey={null}
        onCopy={() => {}}
        onOpenExportModal={() => {}}
      />,
    );

  it('P-04: kepala kartu vertikal — label satu baris nowrap', () => {
    renderBanner();
    const label = screen.getByText('Konektivitas CLI');
    expect(label.className).toContain('whitespace-nowrap');
    // Wadah kepala menumpuk vertikal (bukan sebaris berebut ruang).
    expect(label.parentElement?.className).toContain('flex-col');
    // B-1639: sakelar konteks Server/Laptop TIDAK ada lagi di banner.
    expect(screen.queryByRole('button', { name: /Server Host|Laptop\/PC/ })).not.toBeInTheDocument();
  });

  it('P-05: cuplikan `source ~/.routex/cli-env.sh` satu baris, dapat digeser', () => {
    renderBanner();
    const kode = screen.getByText('source ~/.routex/cli-env.sh');
    expect(kode.className).toContain('whitespace-nowrap');
    expect(kode.className).toContain('overflow-x-auto');
  });
});
