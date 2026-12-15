import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Drawer } from './components/common/Drawer';
import { Modal } from './components/common/Modal';
import { PricingDrawer } from './components/providers/PricingDrawer';
import type { Provider, ProviderModel } from './types';

// Batch W-01 (Polesan UI/UX #9, = B-1618 H-01): overlay bersarang
// terpotong leluhur. PricingDrawer dirender DI DALAM panel drawer
// provider tingkat-1; panel itu membawa overflow-hidden + transform
// tertahan animasi masuk (fill forwards) sehingga menjadi containing
// block bagi keturunan `fixed` — root `fixed inset-0` PricingDrawer
// merujuk kotak panel, bukan viewport, dan pada panel pendek header
// kartu harga (judul + subjudul + tombol X) terpotong penuh
// (terverifikasi peramban pada sensus #9, lebar 390).
// Perbaikan: primitif Drawer dan Modal dirender lewat createPortal
// ke document.body (preseden Select.tsx) sehingga TIDAK ADA leluhur
// DOM antara overlay dan body — rantai pemotong hilang untuk seluruh
// kelas overlay bersarang, bukan hanya PricingDrawer.
// O-01: judul PricingDrawer membawa atribut title agar nama model
// penuh terbaca saat judul ter-elipsis.

// Drawer/Modal memakai focus-trap-react; di jsdom trap dimatikan
// seperti spec PricingDrawer yang sudah ada.
vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('./test/mock-bersama');
  return { default: Passthrough };
});

const mockHistory = vi.fn();
const mockReference = vi.fn();
vi.mock('./api/client', () => ({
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
    models: {
      pricingHistory: (...args: unknown[]) => mockHistory(...args),
      pricingReference: (...args: unknown[]) => mockReference(...args),
      setPrice: vi.fn(),
    },
  },
}));

vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ confirmModal: vi.fn() })) };
});

const MAPPING: ProviderModel = {
  id: 'pm-w1',
  model_id: 'model-uuid-w1',
  provider_id: 'prov-w1',
  upstream_model_name: 'model-dengan-nama-sangat-panjang-sekali-untuk-uji-elipsis',
  enabled: true,
  created_at: '2026-09-01T00:00:00Z',
};

const PROVIDER: Provider = {
  id: 'prov-w1',
  name: 'penyedia-uji',
  display_name: 'Penyedia Uji',
  kind: 'anthropic',
  base_url: 'https://api.contoh.invalid',
  enabled: true,
  created_at: '2026-09-01T00:00:00Z',
} as Provider;

beforeEach(() => {
  mockHistory.mockResolvedValue([]);
  mockReference.mockResolvedValue(null);
  document.body.style.overflow = '';
});

describe('W-01 — Drawer dan Modal dirender lewat portal ke document.body', () => {
  it('portal: root dialog Drawer adalah anak langsung body, bukan di dalam wadah render', () => {
    const { container } = render(
      <Drawer isOpen onClose={vi.fn()} title="Drawer Uji">
        <p>isi drawer</p>
      </Drawer>,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.parentElement).toBe(document.body);
    expect(container.contains(dialog)).toBe(false);
  });

  it('portal: root dialog Modal adalah anak langsung body', () => {
    const { container } = render(
      <Modal isOpen onClose={vi.fn()} title="Modal Uji">
        <p>isi modal</p>
      </Modal>,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.parentElement).toBe(document.body);
    expect(container.contains(dialog)).toBe(false);
  });

  it('bersarang: drawer tingkat-2 TIDAK berada di dalam panel tingkat-1 dan terbit sesudahnya di DOM body', () => {
    render(
      <Drawer isOpen onClose={vi.fn()} title="Provider Tingkat Satu">
        <Drawer isOpen onClose={vi.fn()} title="Harga — model-uji">
          <p>isi harga</p>
        </Drawer>
      </Drawer>,
    );
    const dialogs = screen.getAllByRole('dialog');
    expect(dialogs).toHaveLength(2);
    const [root1, root2] = dialogs;
    // Panel tingkat-1 = elemen panel geser yang memuat judul tingkat-1.
    const panel1 = screen.getByText('Provider Tingkat Satu').closest('div[class*="animate-slide-in-right"]');
    expect(panel1).not.toBeNull();
    // Inti cacat: di kode lama root2 hidup DI DALAM panel1 sehingga
    // overflow-hidden + transform panel1 memotongnya.
    expect(panel1!.contains(root2)).toBe(false);
    expect(root2.parentElement).toBe(document.body);
    // Urutan DOM body menentukan lapisan visual pada z-50 yang sama:
    // tingkat-2 harus terbit SESUDAH tingkat-1 agar menutupinya.
    expect(root1.compareDocumentPosition(root2) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Root tingkat-2 tetap fixed inset-0 (merujuk viewport).
    expect(root2.className).toContain('fixed');
    expect(root2.className).toContain('inset-0');
  });

  it('penjaga perilaku: kunci gulir body aktif selama drawer terbuka dan lepas saat ditutup', () => {
    const { unmount } = render(
      <Drawer isOpen onClose={vi.fn()} title="Drawer Kunci">
        <p>isi</p>
      </Drawer>,
    );
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('');
  });
});

describe('O-01 — judul PricingDrawer membawa atribut title (nama model penuh)', () => {
  it('render: elemen judul memuat title "Harga — <nama model penuh>"', async () => {
    render(<PricingDrawer mapping={MAPPING} provider={PROVIDER} onClose={vi.fn()} />);
    const berjudul = await screen.findByTitle(`Harga — ${MAPPING.upstream_model_name}`);
    expect(berjudul).toBeTruthy();
    expect(berjudul.textContent).toContain(MAPPING.upstream_model_name);
  });
});
