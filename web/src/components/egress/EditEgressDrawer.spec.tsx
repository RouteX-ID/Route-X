import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { EditEgressDrawer } from './EditEgressDrawer';
import { api } from '../../api/client';
import type { EgressPool } from '../../types';

// B-861 (Putaran Bersih UI/UX #5): tombol alih URL proxy drawer edit
// adalah satu dari tiga sakelar rahasia teks yang membuang garis
// fokus tanpa pengganti (focus:outline-none telanjang). Pola saudara
// sefungsi (Login/ChangePassword): focus-visible:ring-2
// focus-visible:ring-accent (aksen penuh sejak B-896; resep beralfa
// /40 lama hanya 1,56:1, di bawah ambang 3:1). Pola mock mengikuti
// CreateEgressDrawer.spec.

vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { FocusTrap: Passthrough, default: Passthrough };
});

vi.mock('../../api/client', async () => {
  const { ApiErrorMock } = await import('../../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      egress: {
        update: vi.fn(),
      },
    },
  };
});

const POOL: EgressPool = {
  id: 'pool-1',
  name: 'Pool Uji',
  description: '',
  kind: 'socks5',
  enabled: true,
  weight: 100,
  created_at: '',
  updated_at: '',
};

describe('EditEgressDrawer — fokus terlihat sakelar URL proxy (B-861)', () => {
  it('tombol Tampilkan/Sembunyikan membawa cincin focus-visible pola saudara', () => {
    render(<EditEgressDrawer pool={POOL} isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    const tombol = screen.getByRole('button', { name: 'Tampilkan' });
    expect(tombol).toHaveClass('focus-visible:ring-2', 'focus-visible:ring-accent');
  });
});

// PR-F6 — FE-33 (issue #49): `pool.region || 'auto'` menimpa region
// NULL menjadi literal "auto" yang terkirim di payload PUT —
// menyunting field lain diam-diam menulis "auto". Pool tanpa region
// wajib berawal kosong (petunjuk "auto" lewat placeholder) dan
// submit field lain tidak mengirim region sama sekali
// (payload parsial ronde 17).
describe('EditEgressDrawer — region NULL tidak tertimpa "auto" (FE-33, PR-F6)', () => {
  it('pool tanpa region → input kosong ber-placeholder auto; payload parsial nama saja', async () => {
    const perbarui = vi.mocked(api.egress.update);
    render(<EditEgressDrawer pool={POOL} isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);

    const region = screen.getByLabelText(/^Wilayah$/) as HTMLInputElement;
    expect(region.value).toBe('');
    expect(region).toHaveAttribute('placeholder', 'auto');

    fireEvent.change(screen.getByLabelText(/Nama Pool/), {
      target: { value: 'Pool Uji Baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Perubahan/ }));

    await waitFor(() => expect(perbarui).toHaveBeenCalledTimes(1));
    expect(perbarui).toHaveBeenCalledWith('pool-1', {
      name: 'Pool Uji Baru',
    });
  });

  // Temuan UI Neon ronde 1 ([PERLU VERIFIKASI] live, terkonfirmasi
  // dari kode): keempat input hanya `px-3 py-2` tanpa lantai tinggi
  // — di bawah lantai formulir 44px ponsel / 38px desktop, berbeda
  // dari CreateEgressDrawer yang patuh. Lantai kini di tiap input.
  it('keempat input memenuhi lantai formulir 44px ponsel / 38px desktop', () => {
    render(<EditEgressDrawer pool={POOL} isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    for (const label of [
      /Nama Pool/,
      /Deskripsi/,
      /Ganti URL Proksi/,
      /^Wilayah$/,
    ]) {
      const input = screen.getByLabelText(label) as HTMLInputElement;
      expect(input.classList.contains('min-h-[44px]')).toBe(true);
      expect(input.classList.contains('sm:min-h-[38px]')).toBe(true);
    }
  });
});

// Blacksmith ronde 17 temuan 3: edit metadata saja tidak
// mengirim kind/enabled potret lama.
describe('EditEgressDrawer — payload parsial (ronde 17)', () => {
  it('deskripsi saja → payload deskripsi saja, jalur tidak berubah', async () => {
    const perbarui = vi.mocked(api.egress.update);
    perbarui.mockClear();
    const onSuccess = vi.fn();
    render(<EditEgressDrawer pool={POOL} isOpen onClose={vi.fn()} onSuccess={onSuccess} />);
    fireEvent.change(screen.getByLabelText(/Deskripsi/), {
      target: { value: 'Catatan baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Perubahan/ }));
    await waitFor(() => expect(perbarui).toHaveBeenCalledTimes(1));
    expect(perbarui).toHaveBeenCalledWith('pool-1', {
      description: 'Catatan baru',
    });
    // Ronde 21 temuan 6: mock DTO kosong jatuh ke jalur
    // ambigu ber-ekspektasi, bukan baseline karangan.
    expect(onSuccess).toHaveBeenCalledWith(null, 'pool-1', false, 'ambiguous', {
      ekspektasi: { kind: 'socks5', enabled: true, masked_hint: '' },
    });
  });
});
