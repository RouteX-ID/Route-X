import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PanelPekerjaLatar } from './PanelPekerjaLatar';
import type { BackgroundJob } from '../../types';

// Spec pengunci B-594: worker yang BELUM PERNAH berjalan (last_status
// kosong, last_duration_ms 0, last_run_at null) TIDAK BOLEH berlencana
// SIAGA merah (varian error) dan TIDAK BOLEH menampilkan durasi "0 ms"
// — keadaannya netral dan durasinya belum terukur.
// B-988 (Putaran #17): lencana pekerjaan memakai label Indonesia
// (labelStatusPekerjaan, huruf besar): SIAGA / BERHASIL / GAGAL.
// Refaktor UI/UX Des 2026: sebelas kartu pekerja SystemHealthSection
// menjadi baris padat PanelPekerjaLatar (halaman Kesehatan Sistem) —
// panel presentasional dirender langsung dengan daftar pekerja; asersi
// lencana/durasi B-594 tidak berubah.

function renderPanel(jobs: Array<Omit<Partial<BackgroundJob>, 'last_run_at'> & { last_run_at?: string | null }>) {
  return render(
    <PanelPekerjaLatar
      jobs={jobs as unknown as BackgroundJob[]}
      memuat={false}
      gagal={false}
      sedangDipicu={new Set()}
      onJalankan={() => {}}
    />,
  );
}

describe('PanelPekerjaLatar — worker belum pernah berjalan (B-594)', () => {
  it("job last_status:'' + last_duration_ms:0 + last_run_at null → SIAGA netral (bukan rose) + '—' + 'Belum pernah'", async () => {
    renderPanel([
    {
      name: 'budget-resetter',
      interval: '1m',
      last_status: '',
      last_duration_ms: 0,
      last_run_at: null,
    },
    ]);

    const lencana = await screen.findByText('SIAGA');
    expect(lencana.className).not.toMatch(/rose/);
    expect(screen.getByText('Belum pernah')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.queryByText('0 ms')).not.toBeInTheDocument();
  });

  it('kontrol: job ok → lencana BERHASIL emerald + durasi terukur', async () => {
    renderPanel([
    {
      name: 'budget-resetter',
      interval: '1m',
      last_status: 'ok',
      last_duration_ms: 250,
      last_run_at: '2026-11-07T15:00:00Z',
    },
    ]);

    const lencana = await screen.findByText('BERHASIL');
    expect(lencana.className).toMatch(/emerald/);
    expect(screen.getByText('250 ms')).toBeInTheDocument();
  });

  it('job GAGAL tetap berlencana error (rose) — netral hanya untuk status kosong/SIAGA', async () => {
    renderPanel([
    {
      name: 'budget-resetter',
      interval: '1m',
      last_status: 'failed',
      last_duration_ms: 120,
      last_run_at: '2026-11-07T15:00:00Z',
    },
    ]);

    const lencana = await screen.findByText('GAGAL');
    expect(lencana.className).toMatch(/rose/);
    expect(screen.getByText('120 ms')).toBeInTheDocument();
  });
});
