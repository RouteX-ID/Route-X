import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EditEgressDrawer } from './EditEgressDrawer';
import type { EgressPool } from '../../types';

// B-861 (Putaran Bersih UI/UX #5): tombol alih URL proxy drawer edit
// adalah satu dari tiga sakelar rahasia teks yang membuang garis
// fokus tanpa pengganti (focus:outline-none telanjang). Pola saudara
// sefungsi (Login/ChangePassword): focus-visible:ring-2
// focus-visible:ring-accent (aksen penuh sejak B-896; resep beralfa
// /40 lama hanya 1,56:1, di bawah ambang 3:1). Pola mock mengikuti
// CreateEgressDrawer.spec.

vi.mock('../../context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  }),
}));

vi.mock('focus-trap-react', () => {
  const Passthrough = ({ children }: { children: React.ReactNode }) => <>{children}</>;
  return { FocusTrap: Passthrough, default: Passthrough };
});

vi.mock('../../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  api: {
    egress: {
      update: vi.fn(),
    },
  },
}));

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
