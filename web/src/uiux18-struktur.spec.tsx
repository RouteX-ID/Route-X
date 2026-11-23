import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { App } from './App';
import { GlobalErrorBoundary } from './components/common/GlobalErrorBoundary';
import { BudgetCard } from './components/budgets/BudgetCard';
import { RateLimitCard } from './components/budgets/RateLimitCard';
import type { Budget, RateLimit } from './types';

// Putaran Bersih UI/UX #18 — MR-1 (struktur dokumen).
// Spec pengunci merah-dulu: ditulis SEBELUM perbaikan, dibuktikan
// MERAH atas basis main c98e62e6, lalu hijau sesudah perbaikan.
//  A. B-1011: landmark <main> hilang di dua keadaan pra-shell —
//     layar "Memeriksa sesi…" berakar <div role="status"> dan
//     fallback GlobalErrorBoundary berakar <div role="alert">;
//     dokumen berakhir nol landmark pada kedua keadaan.
//  B. B-1012: min-h-screen (=100vh) di tepat 5 situs akar aplikasi
//     di src harus menjadi min-h-dvh; index.html di luar cakupan.
//  C. B-1018 (= L2-K03): nama kartu Budgets BudgetCard/RateLimitCard
//     masih <h4> langsung di bawah <h1> — harus <h3> mengikuti
//     preseden B-977..B-979.

const mockUseAuth = vi.fn();

vi.mock('./context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => mockUseAuth(),
}));

vi.mock('./lib/cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

vi.mock('./lib/useGatewayStatus', () => ({
  useGatewayStatus: () => 'online',
}));

const AUTH = {
  principal: {
    user: { id: 'usr-1', email: 'admin@routex.local', display_name: 'Admin Uji' },
    roles: ['Administrator'],
  },
  user: {
    id: 'usr-1',
    email: 'admin@routex.local',
    display_name: 'Admin Uji',
    must_change_password: false,
  },
  isLoading: false,
  logout: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  document.title = '';
});

describe('UIUX18 — landmark <main> pada keadaan pra-shell (B-1011)', () => {
  // B-1037 (Putaran #19) mengoreksi klaim penutup B-1011 di tingkat
  // PERAN: role="status"/"alert" pada <main> menimpa peran landmark,
  // jadi asersi lama (status/alert ADALAH main) diganti — landmark
  // dan live region kini elemen terpisah, live region di dalam main.
  // Penguncian penuhnya hidup di uiux19-struktur.spec.tsx.
  it('B-1011/B-1037: layar "Memeriksa sesi…" berakar <main> dengan wilayah status terpisah di dalamnya', () => {
    mockUseAuth.mockReturnValue({ ...AUTH, principal: null, user: null, isLoading: true });
    const { container } = render(<App />);
    expect(screen.getByText('Memeriksa sesi…')).toBeInTheDocument();
    const utama = screen.getByRole('main');
    expect(utama.tagName).toBe('MAIN');
    const status = screen.getByRole('status');
    expect(status.tagName).not.toBe('MAIN');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(utama.contains(status)).toBe(true);
    expect(container.querySelector('main')).toBe(utama);
  });

  it('B-1011/B-1037: fallback GlobalErrorBoundary berakar <main> dengan wilayah alert terpisah di dalamnya', () => {
    const originalError = console.error;
    console.error = vi.fn();
    try {
      const Bomb: React.FC = () => {
        throw new Error('Sengaja crash untuk pengujian B-1011');
      };
      const { container } = render(
        <GlobalErrorBoundary>
          <Bomb />
        </GlobalErrorBoundary>,
      );
      expect(screen.getByText('Gagal Memuat Antarmuka Route-X')).toBeInTheDocument();
      const utama = screen.getByRole('main');
      expect(utama.tagName).toBe('MAIN');
      const alert = screen.getByRole('alert');
      expect(alert.tagName).not.toBe('MAIN');
      expect(alert.getAttribute('aria-live')).toBe('assertive');
      expect(utama.contains(alert)).toBe(true);
      expect(container.querySelector('main')).toBe(utama);
    } finally {
      console.error = originalError;
    }
  });
});

const AKAR_SRC = join(process.cwd(), 'src');

function berkasProduksi(dir: string): string[] {
  const hasil: string[] = [];
  for (const nama of readdirSync(dir)) {
    const p = join(dir, nama);
    if (statSync(p).isDirectory()) {
      hasil.push(...berkasProduksi(p));
    } else if (/\.(ts|tsx|js|jsx)$/.test(nama) && !/\.(spec|test)\./.test(nama)) {
      hasil.push(p);
    }
  }
  return hasil;
}

describe('UIUX18 — tidak ada min-h-screen di src, akar memakai min-h-dvh (B-1012)', () => {
  it('B-1012: grep-assert — tidak ada min-h-screen di berkas produksi src', () => {
    const pelanggar: string[] = [];
    for (const f of berkasProduksi(AKAR_SRC)) {
      const isi = readFileSync(f, 'utf-8');
      if (isi.includes('min-h-screen')) {
        pelanggar.push(relative(process.cwd(), f));
      }
    }
    expect(pelanggar).toEqual([]);
  });

  it('B-1012: kelima situs akar memakai min-h-dvh', () => {
    const baca = (rel: string) => readFileSync(join(AKAR_SRC, rel), 'utf-8');
    // App.tsx memuat dua situs: layar sesi + akar shell.
    expect(baca('App.tsx').match(/min-h-dvh/g)?.length).toBeGreaterThanOrEqual(2);
    expect(baca('pages/Login.tsx')).toContain('min-h-dvh');
    expect(baca('pages/ChangePassword.tsx')).toContain('min-h-dvh');
    expect(baca('components/common/GlobalErrorBoundary.tsx')).toContain('min-h-dvh');
  });
});

const BUDGET: Budget = {
  id: 'b-1',
  name: 'Anggaran Uji',
  scope: 'global',
  period: 'monthly',
  max_spend_usd: '100',
  spent_usd: '10',
  alert_threshold: 80,
  action: 'block',
  period_start: '',
  period_end: '',
  enabled: true,
  created_at: '',
  updated_at: '',
};

const LIMIT: RateLimit = {
  id: 'rl-1',
  scope: 'global',
  scope_id: '',
  requests_per_minute: 60,
  tokens_per_minute: 1000,
  requests_per_second: 5,
  enabled: true,
  created_at: '',
  updated_at: '',
};

describe('UIUX18 — nama kartu Budgets adalah <h3> (B-1018)', () => {
  it('B-1018: BudgetCard — nama anggaran memakai <h3>, bukan <h4>', () => {
    render(
      <BudgetCard
        budget={BUDGET}
        scopeDisplay={{ label: 'Global', isRaw: false }}
        onToggle={vi.fn()}
        onReset={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Anggaran Uji', level: 3 })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Anggaran Uji', level: 4 })).toBeNull();
  });

  it('B-1018: RateLimitCard — scope memakai <h3>, bukan <h4>', () => {
    render(
      <RateLimitCard
        limit={LIMIT}
        scopeDisplay={{ label: 'Global', isRaw: false }}
        onDelete={vi.fn()}
      />,
    );
    // Teks scope dirender uppercase via CSS; nama aksesibelnya "global".
    const heading = screen.getByRole('heading', { level: 3 });
    expect(heading).toBeInTheDocument();
    expect(heading.textContent?.toLowerCase()).toContain('global');
    expect(screen.queryByRole('heading', { level: 4 })).toBeNull();
  });
});
