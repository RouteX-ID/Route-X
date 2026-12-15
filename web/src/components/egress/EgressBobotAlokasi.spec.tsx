import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CreateEgressDrawer } from './CreateEgressDrawer';
import { EditEgressDrawer } from './EditEgressDrawer';
import { EgressPoolCard } from './EgressPoolCard';
import type { EgressPool } from '../../types';

// Putaran #53 (K-1): field "Bobot Alokasi" pada egress pool adalah
// kontrol yang MENYESATKAN — nilainya tersimpan di DB dan tampil di
// kartu, tetapi tidak dibaca logika pemilihan mana pun (satu ikatan
// menunjuk tepat satu pool; tidak ada alokasi berbobot untuk diatur),
// dan bawaan formulirnya (100) bahkan berbeda dari bawaan API (1).
// UI tidak boleh lagi menawarkan atau menampilkan kontrol tanpa
// pengaruh itu. Spec ini mengunci ketiadaannya di ketiga permukaan:
// di pohon lama ketiganya merah karena label/angka bobot masih tampil.

vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ confirmModal: vi.fn() })) };
});

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { FocusTrap: Passthrough, default: Passthrough };
});

vi.mock('../../api/client', () => ({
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
      create: vi.fn(),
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
  weight: 777,
  region: 'global',
  last_health_status: 'healthy',
  created_at: '',
  updated_at: '',
};

describe('Pool egress — tanpa kontrol bobot alokasi (Putaran #53)', () => {
  it('kartu pool tidak menampilkan bobot', () => {
    render(
      <EgressPoolCard
        pool={POOL}
        isTesting={false}
        onTestProbe={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.queryByText(/Bobot/)).not.toBeInTheDocument();
    expect(screen.queryByText(/777/)).not.toBeInTheDocument();
  });

  it('drawer buat tidak menawarkan field Bobot Alokasi', () => {
    render(<CreateEgressDrawer isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    expect(screen.queryByText('Bobot Alokasi')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Bobot Alokasi')).not.toBeInTheDocument();
  });

  it('drawer edit tidak menawarkan field Bobot Alokasi', () => {
    render(<EditEgressDrawer pool={POOL} isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    expect(screen.queryByText('Bobot Alokasi')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Bobot Alokasi')).not.toBeInTheDocument();
  });
});
