import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { KuotaSesiPanel } from './KuotaSesiPanel';
import type { KuotaSesi } from '../../types';

// Fixture mengikuti kontrak DTO kuota per sesi OAuth yang terkunci.
// Waktu reset dihitung relatif terhadap sekarang agar teks hitung mundur
// ("dalam 2j 15m", "sudah lewat") deterministik.

// Penyangga +30 detik: tanpa itu, jeda kecil antara pembuatan fixture dan
// render membuat floor() menit relatif terpotong satu menit (135m → 2j 14m).
const menitLagi = (menit: number) => new Date(Date.now() + menit * 60000 + 30000).toISOString();

const buatKuota = (overrides: Partial<KuotaSesi>): KuotaSesi => ({
  session_id: 'sess-1',
  account_email: 'akun@example.com',
  status: 'ok',
  diambil_pada: new Date().toISOString(),
  dari_cache: false,
  groups: [],
  ...overrides,
});

describe('KuotaSesiPanel — status ok', () => {
  it('(a) tiga grup dengan lima bucket: persen, label grup Argon, dan jendela tampil apa adanya', () => {
    render(
      <KuotaSesiPanel
        data={buatKuota({
          dari_cache: true,
          groups: [
            {
              display_name: 'Gemini Models',
              buckets: [
                { bucket_id: 'gemini-5h', display_name: 'Gemini 5 Jam', window: '5h', remaining_fraction: 0.82, reset_time: menitLagi(135), disabled: false },
                { bucket_id: 'gemini-weekly', display_name: 'Gemini Mingguan', window: 'weekly', remaining_fraction: 0.45, reset_time: menitLagi(60 * 24 * 3), disabled: false },
              ],
            },
            {
              display_name: 'Claude and GPT models',
              buckets: [
                { bucket_id: 'claude-gpt', display_name: 'Claude & GPT', window: '5h', remaining_fraction: 0.25, reset_time: menitLagi(60), disabled: false },
              ],
            },
            {
              display_name: 'Gemini 4 Argon',
              buckets: [
                { bucket_id: 'argon-1', display_name: 'Argon Utama', window: '', remaining_fraction: 0.9, reset_time: menitLagi(300), disabled: false },
                { bucket_id: 'argon-2', display_name: 'Argon Cadangan', window: '', remaining_fraction: 0.6, reset_time: menitLagi(600), disabled: false },
              ],
            },
          ],
        })}
      />
    );

    // Label grup tampil apa adanya, termasuk grup Argon.
    expect(screen.getByText('Gemini Models')).toBeInTheDocument();
    expect(screen.getByText('Claude and GPT models')).toBeInTheDocument();
    expect(screen.getByText('Gemini 4 Argon')).toBeInTheDocument();

    // Persen sisa dari fraction, dibulatkan.
    expect(screen.getByText('Sisa 82%')).toBeInTheDocument();
    expect(screen.getByText('Sisa 45%')).toBeInTheDocument();
    expect(screen.getByText('Sisa 25%')).toBeInTheDocument();
    expect(screen.getByText('Sisa 90%')).toBeInTheDocument();
    expect(screen.getByText('Sisa 60%')).toBeInTheDocument();

    // Lima bucket dikenal → lima bar; window tampil sebagai teks apa adanya.
    expect(screen.getAllByRole('progressbar')).toHaveLength(5);
    expect(screen.getAllByText('5h')).toHaveLength(2);
    expect(screen.getByText('weekly')).toBeInTheDocument();

    // Hitung mundur relatif + kaki panel cache.
    expect(screen.getByText(/dalam 2j 15m/)).toBeInTheDocument();
    expect(screen.getByText(/dalam 3 hari/)).toBeInTheDocument();
    expect(screen.getByText(/dari cache/)).toBeInTheDocument();
  });

  it('(b) fraction null = tidak diketahui TANPA bar; fraction 0 = bar 0% aksen (nol asli ≠ null)', () => {
    render(
      <KuotaSesiPanel
        data={buatKuota({
          groups: [
            {
              display_name: 'Grup Uji',
              buckets: [
                { bucket_id: 'tanpa-angka', display_name: 'Tanpa Angka', window: '', remaining_fraction: null, reset_time: menitLagi(60), disabled: false },
                { bucket_id: 'nol-asli', display_name: 'Nol Asli', window: '', remaining_fraction: 0, reset_time: menitLagi(60), disabled: false },
              ],
            },
          ],
        })}
      />
    );

    expect(screen.getByText('Sisa tidak diketahui')).toBeInTheDocument();
    expect(screen.getByText('Sisa 0%')).toBeInTheDocument();

    // Hanya bucket nol-asli yang punya bar; bucket null tidak punya bar.
    const bars = screen.getAllByRole('progressbar');
    expect(bars).toHaveLength(1);
    expect(bars[0]).toHaveAttribute('aria-label', 'Sisa kuota Nol Asli');
    expect(bars[0]).toHaveAttribute('aria-valuenow', '0');
    const isiBar = bars[0].firstElementChild as HTMLElement;
    expect(isiBar.style.width).toBe('0%');
    // W3-02: isi batang selalu aksen bawaan sampel; warna status
    // hanya hidup pada teks persen ("Sisa 0%" merah di atas).
    expect(isiBar.className).toContain('bg-accent');
    expect(bars[0].className).toContain('bg-bg-surface-2');
  });

  it('(c) bucket disabled menampilkan badge Nonaktif', () => {
    render(
      <KuotaSesiPanel
        data={buatKuota({
          groups: [
            {
              display_name: 'Grup Uji',
              buckets: [
                { bucket_id: 'mati', display_name: 'Bucket Mati', window: '', remaining_fraction: 0.5, reset_time: menitLagi(60), disabled: true },
              ],
            },
          ],
        })}
      />
    );
    expect(screen.getByText('Nonaktif')).toBeInTheDocument();
    expect(screen.getByText('Sisa 50%')).toBeInTheDocument();
  });

  it('(f) reset lampau = "sudah lewat"; reset kosong = waktu reset tidak diketahui', () => {
    render(
      <KuotaSesiPanel
        data={buatKuota({
          groups: [
            {
              display_name: 'Grup Uji',
              buckets: [
                { bucket_id: 'lampau', display_name: 'Sudah Lampau', window: '', remaining_fraction: 0.5, reset_time: menitLagi(-60), disabled: false },
                { bucket_id: 'kosong', display_name: 'Reset Kosong', window: '', remaining_fraction: 0.5, reset_time: '', disabled: false },
              ],
            },
          ],
        })}
      />
    );
    expect(screen.getByText(/sudah lewat/)).toBeInTheDocument();
    expect(screen.getByText('Waktu setel ulang tidak diketahui')).toBeInTheDocument();
  });
});

describe('KuotaSesiPanel — status selain ok tidak pernah menjadi bar', () => {
  it('(d) akses_ditolak menampilkan pesan server dan nol bar', () => {
    render(
      <KuotaSesiPanel
        data={buatKuota({
          status: 'akses_ditolak',
          pesan: 'Token sesi ditolak upstream (403).',
          groups: [],
        })}
      />
    );
    expect(screen.getByText('Token sesi ditolak upstream (403).')).toBeInTheDocument();
    expect(screen.queryAllByRole('progressbar')).toHaveLength(0);
  });

  it('(e) tidak_ada_data menampilkan pesan info server dan nol bar', () => {
    render(
      <KuotaSesiPanel
        data={buatKuota({
          status: 'tidak_ada_data',
          pesan: 'Upstream belum menyediakan data kuota untuk akun ini.',
          groups: [],
        })}
      />
    );
    expect(screen.getByText('Upstream belum menyediakan data kuota untuk akun ini.')).toBeInTheDocument();
    expect(screen.queryAllByRole('progressbar')).toHaveLength(0);
  });

  it('token_kedaluwarsa dan gagal memakai kotak pesan bergaya error', () => {
    const { rerender } = render(
      <KuotaSesiPanel
        data={buatKuota({ status: 'token_kedaluwarsa', pesan: 'Token sesi kedaluwarsa; refresh token dulu.', groups: [] })}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Token sesi kedaluwarsa; refresh token dulu.');

    rerender(
      <KuotaSesiPanel
        data={buatKuota({ status: 'gagal', pesan: 'Pengambilan kuota gagal di upstream.', groups: [] })}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Pengambilan kuota gagal di upstream.');
    expect(screen.queryAllByRole('progressbar')).toHaveLength(0);
  });
});

// B-924: hitung mundur reset berdetak — teks relatif berubah saat
// waktu berlalu tanpa render ulang dari luar.
describe('KuotaSesiPanel — hitung mundur reset berdetak (B-924)', () => {
  it('reset dalam 1 menit berubah menjadi sudah lewat setelah waktu berlalu', () => {
    vi.useFakeTimers();
    try {
      const dasar = new Date('2026-11-12T00:00:00Z').getTime();
      vi.setSystemTime(dasar);
      render(
        <KuotaSesiPanel
          data={buatKuota({
            groups: [
              {
                display_name: 'Grup Uji',
                buckets: [
                  { bucket_id: 'b-1', display_name: 'Bucket Uji', window: '5h', remaining_fraction: 0.5, reset_time: new Date(dasar + 61_000).toISOString(), disabled: false },
                ],
              },
            ],
          })}
        />,
      );
      expect(screen.getByText(/dalam 1m/)).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(95_000); });
      expect(screen.getByText(/sudah lewat/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
