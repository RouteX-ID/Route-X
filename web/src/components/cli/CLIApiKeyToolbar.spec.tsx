import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CLIApiKeyToolbar } from './CLIApiKeyToolbar';
import { ToastProvider } from '../../context/ToastContext';

// B-880 (konvensi heading B-865): judul panel/kartu = h3. Judul
// toolbar ini sebelumnya h4, melompat dari h1 halaman induk tanpa
// h2 perantara di permukaan ini. Spec merender komponen NYATA
// (dibungkus ToastProvider karena komponen memakai useToast).
function renderToolbar() {
  return render(
    <ToastProvider>
      <CLIApiKeyToolbar
        userApiKey=""
        setUserApiKey={vi.fn()}
        showGlobalKey={false}
        setShowGlobalKey={vi.fn()}
        registeredKeys={[]}
      />
    </ToastProvider>,
  );
}

describe('CLIApiKeyToolbar — tangga heading (B-880)', () => {
  it('judul toolbar adalah heading tingkat 3', () => {
    renderToolbar();
    expect(
      screen.getByRole('heading', { level: 3, name: /Kunci API Route-X untuk CLI/ }),
    ).toBeInTheDocument();
  });

  it('tidak ada heading tingkat 4 di toolbar', () => {
    const { container } = renderToolbar();
    expect(container.querySelector('h4')).toBeNull();
    expect(screen.queryByRole('heading', { level: 4 })).toBeNull();
  });
});

// B-906 (Putaran Bersih UI/UX #11): kolom kunci API global ini
// sebelumnya berlabel HANYA placeholder (contoh format kunci
// "sk_live_...") — tanpa nama aksesibel sama sekali. Kontrol
// diberi aria-label sesuai judul panelnya.
describe('CLIApiKeyToolbar — nama aksesibel kolom kunci global (B-906)', () => {
  it('kolom kunci bernama "Kunci API Route-X untuk CLI"', () => {
    renderToolbar();
    expect(
      screen.getByLabelText('Kunci API Route-X untuk CLI'),
    ).toBeInTheDocument();
  });
});
