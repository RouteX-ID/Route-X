import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CreateEgressDrawer } from './CreateEgressDrawer';
import { api } from '../../api/client';

// B-1019 (Putaran Bersih UI/UX #18, Lane 3 K-01): drawer egress buat
// adalah satu-satunya keluarga drawer buat/edit yang belum berkabel
// pola kanonis B-812/B-840 — form noValidate ber-field wajib tanpa
// validasi klien dan tanpa galat inline; submit kosong terbukti
// memanggil api.egress.create dengan name/proxy_url kosong. Spec ini
// MERAH di basis (submit kosong memanggil API, tanpa role="alert")
// dan HIJAU sesudah validasi per-field + GalatField ditambahkan.
// B-1025: input URL proxy (memuat kredensial) wajib autoComplete="off".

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
      create: vi.fn(async () => ({})),
    },
  },
}));

const renderDrawer = () =>
  render(<CreateEgressDrawer isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);

describe('CreateEgressDrawer — validasi field wajib (B-1019)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('submit kosong TIDAK memanggil API dan kedua field wajib bergalat inline terasosiasi', () => {
    renderDrawer();
    fireEvent.click(screen.getByRole('button', { name: /Simpan Pool Egress/ }));

    expect(api.egress.create).not.toHaveBeenCalled();

    const nama = document.getElementById('create-egress-name') as HTMLInputElement;
    const proxy = document.getElementById('create-egress-proxy-url') as HTMLInputElement;
    expect(nama.getAttribute('aria-invalid')).toBe('true');
    expect(nama.getAttribute('aria-describedby')).toBe('create-egress-name-galat');
    expect(proxy.getAttribute('aria-invalid')).toBe('true');
    expect(proxy.getAttribute('aria-describedby')).toBe('create-egress-proxy-url-galat');

    const galatNama = document.getElementById('create-egress-name-galat');
    const galatProxy = document.getElementById('create-egress-proxy-url-galat');
    expect(galatNama).not.toBeNull();
    expect(galatNama?.getAttribute('role')).toBe('alert');
    expect(galatNama?.textContent).toContain('wajib diisi');
    expect(galatProxy).not.toBeNull();
    expect(galatProxy?.getAttribute('role')).toBe('alert');
    expect(galatProxy?.textContent).toContain('wajib diisi');
  });

  it('hanya nama terisi: galat tinggal di Proxy URL, API tetap tidak terpanggil', () => {
    renderDrawer();
    const nama = document.getElementById('create-egress-name') as HTMLInputElement;
    fireEvent.change(nama, { target: { value: 'pool-baru' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Pool Egress/ }));

    expect(api.egress.create).not.toHaveBeenCalled();
    expect(nama.getAttribute('aria-invalid')).toBeNull();
    expect(document.getElementById('create-egress-name-galat')).toBeNull();
    const proxy = document.getElementById('create-egress-proxy-url') as HTMLInputElement;
    expect(proxy.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById('create-egress-proxy-url-galat')).not.toBeNull();
  });

  it('kedua field wajib terisi: API terpanggil tepat sekali tanpa galat', async () => {
    renderDrawer();
    fireEvent.change(document.getElementById('create-egress-name') as HTMLInputElement, {
      target: { value: 'pool-baru' },
    });
    fireEvent.change(document.getElementById('create-egress-proxy-url') as HTMLInputElement, {
      target: { value: 'socks5://user:pass@host:1080' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Pool Egress/ }));

    expect(api.egress.create).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('B-1025: input Proxy URL membawa autoComplete="off"', () => {
    renderDrawer();
    const proxy = document.getElementById('create-egress-proxy-url') as HTMLInputElement;
    expect(proxy.getAttribute('autocomplete')).toBe('off');
  });
});
