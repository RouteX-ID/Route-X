import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { APIKeyScopeDrawer } from './APIKeyScopeDrawer';
import type { ScopeOption } from './types';

// B-855 (Putaran Bersih UI/UX #5): lencana nama keluarga model memakai
// text-muted di atas bg-surface-3 = 4,33:1 untuk teks 10px — di bawah
// WCAG AA. Lencana naik ke text-secondary (6,53:1 di surface-3,
// dihitung dari token di kontras-token.spec.ts).

const opsi: ScopeOption = {
  id: 'prov-1::model-1',
  modelId: 'model-1',
  modelSlug: 'intern-s2',
  modelDisplayName: 'Intern S2',
  providerId: 'prov-1',
  providerName: 'intern-ai',
  providerDisplayName: 'Intern-AI',
  family: 'InternLM',
};

const propsDasar = {
  isOpen: true,
  onClose: vi.fn(),
  selectedKey: null,
  scopeOptions: [opsi],
  filteredScopeOptions: [opsi],
  selectedScopeIds: [],
  scopeSearch: '',
  setScopeSearch: vi.fn(),
  onToggleScopeItem: vi.fn(),
  onSelectAll: vi.fn(),
  onDeselectAll: vi.fn(),
  onSave: vi.fn(),
  keadaanScope: 'ada' as const,
};

describe('APIKeyScopeDrawer — lencana keluarga model (B-855)', () => {
  it('lencana keluarga memakai text-secondary di atas bg-surface-3, bukan text-muted', () => {
    render(<APIKeyScopeDrawer {...propsDasar} />);
    const lencana = screen.getByText('InternLM');
    expect(lencana).toHaveClass('bg-bg-surface-3');
    expect(lencana).toHaveClass('text-text-secondary');
    expect(lencana).not.toHaveClass('text-text-muted');
  });

  // B-881: judul drawer Indonesia-primer, bukan Inggris polos.
  it('judul drawer berbunyi "Cakupan Model & Provider yang Diizinkan" (B-881)', () => {
    render(<APIKeyScopeDrawer {...propsDasar} />);
    expect(screen.getByText('Cakupan Model & Provider yang Diizinkan')).toBeInTheDocument();
    expect(screen.queryByText('Allowed Scope Model & Provider')).not.toBeInTheDocument();
  });
});

// B-906 (Putaran Bersih UI/UX #11): kolom cari drawer ini
// sebelumnya berlabel HANYA placeholder — tanpa nama aksesibel,
// dan petunjuknya hilang begitu kolom terisi. Pola kolom cari
// yang sudah hidup (RequestFilterBar, ModelsTab): aria-label
// deskriptif pada kontrolnya.
describe('APIKeyScopeDrawer — nama aksesibel kolom cari (B-906)', () => {
  it('kolom cari bernama "Cari model atau penyedia AI"', () => {
    render(<APIKeyScopeDrawer {...propsDasar} />);
    expect(
      screen.getByRole('textbox', { name: 'Cari model atau penyedia AI' }),
    ).toBeInTheDocument();
  });
});

// B-1005 (Putaran Bersih UI/UX #17, Lane 5 K-05): keadaan kosong
// hasil pencarian scope wajib live region sopan (role="status" +
// aria-live="polite") — asimetri lama: cabang gagal muat di berkas
// yang sama sudah role="alert", cabang kosong tidak memakai apa pun.
describe('APIKeyScopeDrawer — live region keadaan kosong pencarian scope (B-1005)', () => {
  it('keadaan kosong pencarian membawa role=status aria-live=polite', () => {
    render(
      <APIKeyScopeDrawer
        {...propsDasar}
        filteredScopeOptions={[]}
        scopeSearch="tidak-ada"
      />,
    );
    const kosong = screen.getByText(
      'Tidak ada model atau provider yang cocok dengan kriteria pencarian.',
    );
    expect(kosong).toHaveAttribute('role', 'status');
    expect(kosong).toHaveAttribute('aria-live', 'polite');
  });
});
