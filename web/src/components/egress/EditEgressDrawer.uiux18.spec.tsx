import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { EditEgressDrawer } from './EditEgressDrawer';
import { api } from '../../api/client';
import type { EgressPool } from '../../types';

// B-1019 (Putaran Bersih UI/UX #18, Lane 3 K-01): kembar edit dari
// drawer egress — Nama Pool wajib tanpa validasi klien/galat inline
// (URL proxy di edit memang opsional-oleh-rancangan: kosong berarti
// tidak mengubah URL saat ini, jadi TIDAK divalidasi). Spec ini MERAH
// di basis dan HIJAU sesudah perbaikan.
// B-1025: input URL proxy edit wajib autoComplete="off".

vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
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
      update: vi.fn(async () => ({})),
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

describe('EditEgressDrawer — validasi Nama Pool wajib (B-1019)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('nama dikosongkan lalu submit: API tidak terpanggil, galat inline terasosiasi ke field nama', () => {
    render(<EditEgressDrawer pool={POOL} isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    const nama = document.getElementById('edit-egress-name') as HTMLInputElement;
    fireEvent.change(nama, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Perubahan/ }));

    expect(api.egress.update).not.toHaveBeenCalled();
    expect(nama.getAttribute('aria-invalid')).toBe('true');
    expect(nama.getAttribute('aria-describedby')).toBe('edit-egress-name-galat');
    const galat = document.getElementById('edit-egress-name-galat');
    expect(galat).not.toBeNull();
    expect(galat?.getAttribute('role')).toBe('alert');
    expect(galat?.textContent).toContain('wajib diisi');
  });

  it('nama terisi (URL proxy kosong = tidak diubah): API terpanggil tepat sekali', () => {
    render(<EditEgressDrawer pool={POOL} isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Simpan Perubahan/ }));
    expect(api.egress.update).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('B-1025: input Proxy URL edit membawa autoComplete="off"', () => {
    render(<EditEgressDrawer pool={POOL} isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    const proxy = document.getElementById('edit-egress-proxy-url') as HTMLInputElement;
    expect(proxy.getAttribute('autocomplete')).toBe('off');
  });
});
