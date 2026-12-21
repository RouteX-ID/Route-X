import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { useState } from 'react';
import {
  PanelSimulasiRouting,
  keadaanAwalSimulasiRouting,
  type KeadaanSimulasiRouting,
} from './PanelSimulasiRouting';
import type { Model, SimulasiRoutingHasil } from '../../types';

// D13: panel hanya menampilkan penjelasan server berlabel hipotesis;
// tidak ada logika pemilihan di UI. Spec mengunci label hipotesis,
// payload masukan terbatas, tampilan urutan+gugur+catatan, dan
// pembersihan hasil saat masukan berubah.

const MODEL: Model = {
  id: 'm-1',
  model_id: 'gpt-5',
  display_name: 'GPT-5',
  capabilities: [],
  enabled: true,
  routing_priority: 0,
  created_at: '',
  updated_at: '',
};

const HASIL: SimulasiRoutingHasil = {
  hipotesis: true,
  dihitung_at: '2026-12-18T00:00:00Z',
  model: { id: 'm-1', model_id: 'gpt-5', aktif: true },
  aturan: { id: 'r-1', name: 'Utama', strategy: 'priority', combo: false },
  strategi: 'priority',
  masukan: {
    model_id: 'gpt-5',
    capabilities: ['text', 'vision'],
    streaming: false,
    input_tokens: 0,
    output_tokens: 0,
  },
  kandidat: [
    {
      urutan: 1,
      provider_id: 'p-a',
      provider_name: 'Provider A',
      upstream_model_name: 'gpt-5-a',
      prioritas: 1,
      bobot_efektif: 1,
      maks_konteks: null,
      supports_vision: null,
      supports_reasoning: null,
      latensi_ms: null,
      biaya_usd: null,
    },
  ],
  gugur: [
    {
      provider_id: 'p-b',
      provider_name: 'Provider B',
      upstream_model_name: 'gpt-5-b',
      alasan: 'vision_tidak_didukung',
    },
  ],
  catatan: ['tanpa_kunci_dan_kebijakan', 'tanpa_breaker_dan_failover'],
};

const simulateMock = vi.fn(async () => HASIL);

vi.mock('../../api/client', async () => {
  const { ApiErrorMock } = await import('../../test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    api: { routing: { simulate: (...args: unknown[]) => simulateMock(...(args as [])) } },
  };
});


// Review 6444390123: keadaan simulasi milik halaman (props) —
// harness ini memegang state seperti RoutingRules.
function PanelDenganState({ models }: { models: Model[] }) {
  const [keadaan, setKeadaan] = useState<KeadaanSimulasiRouting>(
    keadaanAwalSimulasiRouting,
  );
  return (
    <PanelSimulasiRouting
      models={models}
      keadaan={keadaan}
      onKeadaanChange={setKeadaan}
    />
  );
}

function aturLebar(lebar: number) {
  Object.defineProperty(window, 'innerWidth', {
    value: lebar,
    configurable: true,
    writable: true,
  });
}

async function pilihModelDanJalankan() {
  const trigger = screen.getByText('-- Pilih Model --').closest('button');
  expect(trigger).not.toBeNull();
  fireEvent.click(trigger!);
  fireEvent.click(await screen.findByRole('option', { name: /gpt-5/ }));
  // Klik jalankan + resolusi promise simulasi di dalam act supaya
  // setHasil/setBerjalan async tidak memicu peringatan act.
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Jalankan Simulasi' }));
  });
}

describe('PanelSimulasiRouting (D13)', () => {
  beforeEach(() => {
    aturLebar(1280);
    simulateMock.mockClear();
    simulateMock.mockResolvedValue(HASIL);
  });

  it('berlabel hipotesis sejak awal dan tombol mati sebelum model dipilih', () => {
    render(<PanelDenganState models={[MODEL]} />);
    expect(screen.getByText('Hipotesis keputusan awal — bukan jalur aktual')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Jalankan Simulasi' })).toBeDisabled();
  });

  it('mengirim masukan terbatas dan menampilkan urutan, gugur, catatan', async () => {
    render(<PanelDenganState models={[MODEL]} />);
    fireEvent.click(screen.getByLabelText(/Vision/));
    await pilihModelDanJalankan();

    await waitFor(() => expect(screen.getByText('Provider A')).toBeInTheDocument());
    expect(simulateMock).toHaveBeenCalledWith({
      model_id: 'gpt-5',
      capabilities: ['vision'],
      streaming: false,
      input_tokens: 0,
      output_tokens: 0,
    });
    expect(screen.getByText(/Aturan yang cocok: Utama/)).toBeInTheDocument();
    // Vision tidak diketahui ditampilkan jujur, bukan diklaim didukung.
    expect(screen.getByText(/Vision tidak diketahui/)).toBeInTheDocument();
    expect(screen.getByText('Provider B')).toBeInTheDocument();
    expect(screen.getByText('Menyatakan tidak mendukung vision')).toBeInTheDocument();
    expect(screen.getByText(/Tidak termasuk pembatasan kunci API/)).toBeInTheDocument();
    expect(screen.getByText(/failover bergantung/)).toBeInTheDocument();
    // Label hipotesis tampil lagi bersama hasil.
    expect(screen.getAllByText('Hipotesis keputusan awal — bukan jalur aktual')).toHaveLength(2);
  });

  it('hasil dibersihkan saat masukan berubah', async () => {
    render(<PanelDenganState models={[MODEL]} />);
    await pilihModelDanJalankan();
    await waitFor(() => expect(screen.getByText('Provider A')).toBeInTheDocument());
    fireEvent.click(screen.getByLabelText(/Streaming/));
    expect(screen.queryByText('Provider A')).toBeNull();
  });

  it('audit tahap 3: ubah masukan saat lari berjalan melepas tombol (tidak macet)', async () => {
    let selesaikan!: (v: SimulasiRoutingHasil) => void;
    simulateMock.mockImplementationOnce(
      () => new Promise<SimulasiRoutingHasil>((res) => { selesaikan = res; }),
    );
    render(<PanelDenganState models={[MODEL]} />);
    const trigger = screen.getByText('-- Pilih Model --').closest('button');
    fireEvent.click(trigger!);
    fireEvent.click(await screen.findByRole('option', { name: /gpt-5/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Jalankan Simulasi' }));
    // Lari berjalan: tombol terkunci indikator.
    expect(screen.getByRole('button', { name: 'Jalankan Simulasi' })).toBeDisabled();
    // Masukan berubah membatalkan lari — tombol wajib bebas lagi
    // walau janji lari lama belum selesai.
    fireEvent.click(screen.getByLabelText(/Streaming/));
    expect(screen.getByRole('button', { name: 'Jalankan Simulasi' })).not.toBeDisabled();
    // Jawaban lari lama yang tiba belakangan tidak tampil dan
    // tidak mengunci ulang tombol.
    await act(async () => { selesaikan(HASIL); });
    expect(screen.queryByText('Provider A')).toBeNull();
    expect(screen.getByRole('button', { name: 'Jalankan Simulasi' })).not.toBeDisabled();
  });

  it('galat server ditampilkan, bukan hasil karangan', async () => {
    simulateMock.mockRejectedValueOnce(new Error('mesin tidak terpasang'));
    render(<PanelDenganState models={[MODEL]} />);
    await pilihModelDanJalankan();
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/Simulasi gagal/),
    );
    expect(screen.queryByText('Provider A')).toBeNull();
  });
});
