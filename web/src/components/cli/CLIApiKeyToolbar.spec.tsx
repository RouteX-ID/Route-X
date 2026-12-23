import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CLIApiKeyToolbar } from './CLIApiKeyToolbar';
import { ToastProvider } from '../../context/ToastContext';
import type { APIKey } from '../../types';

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

// B-1673 (putaran review PR #21 butir 4): perilaku chip kunci
// terdaftar per status — chip non-Aktif TIDAK menerapkan kunci
// (walau raw_key ada) dan berlabel status jujur; chip Aktif
// menerapkan raw_key.
describe('CLIApiKeyToolbar — chip per status kunci (B-1673)', () => {
  const kunci = (sebagian: Partial<APIKey>): APIKey =>
    ({
      id: 'k-uji',
      name: 'Kunci Uji',
      masked_key: 'sk_test_••••0000',
      prefix: 'sk_test_',
      scopes: ['inference'],
      allowed_models: [],
      allowed_providers: [],
      enabled: true,
      status: 'active',
      raw_key: 'sk_test_RAWUJI',
      created_at: '2026-11-01T00:00:00Z',
      updated_at: '2026-11-01T00:00:00Z',
      ...sebagian,
    }) as APIKey;

  const renderChip = (k: APIKey) => {
    const setUserApiKey = vi.fn();
    render(
      <ToastProvider>
        <CLIApiKeyToolbar
          userApiKey=""
          setUserApiKey={setUserApiKey}
          showGlobalKey={false}
          setShowGlobalKey={vi.fn()}
          registeredKeys={[k]}
        />
      </ToastProvider>,
    );
    return setUserApiKey;
  };

  it('kunci Dicabut: berlabel status, klik TIDAK menerapkan kunci', async () => {
    const setUserApiKey = renderChip(
      kunci({ status: 'revoked', revoked_at: '2026-11-20T00:00:00Z' }),
    );
    const chip = screen.getByRole('button', { name: /Kunci Uji/ });
    expect(chip.textContent).toContain('· Dicabut');
    fireEvent.click(chip);
    expect(setUserApiKey).not.toHaveBeenCalled();
  });

  it('kunci Kedaluwarsa (expires_at lampau, enabled): berlabel, klik TIDAK menerapkan', async () => {
    const setUserApiKey = renderChip(
      kunci({ expires_at: '2020-01-01T00:00:00Z' }),
    );
    const chip = screen.getByRole('button', { name: /Kunci Uji/ });
    expect(chip.textContent).toContain('· Kedaluwarsa');
    fireEvent.click(chip);
    expect(setUserApiKey).not.toHaveBeenCalled();
  });

  it('kunci Nonaktif (enabled=false): berlabel, klik TIDAK menerapkan', async () => {
    const setUserApiKey = renderChip(kunci({ enabled: false }));
    const chip = screen.getByRole('button', { name: /Kunci Uji/ });
    expect(chip.textContent).toContain('· Nonaktif');
    fireEvent.click(chip);
    expect(setUserApiKey).not.toHaveBeenCalled();
  });

  it('kunci Aktif: tanpa label status, klik menerapkan raw_key', async () => {
    const setUserApiKey = renderChip(kunci({}));
    const chip = screen.getByRole('button', { name: /Kunci Uji/ });
    expect(chip.textContent).not.toContain('· Dicabut');
    expect(chip.textContent).not.toContain('· Kedaluwarsa');
    expect(chip.textContent).not.toContain('· Nonaktif');
    fireEvent.click(chip);
    expect(setUserApiKey).toHaveBeenCalledWith('sk_test_RAWUJI');
  });
});

// B-1833: tombol mata "Tampilkan kunci API" di toolbar kunci global
// halaman /#/cli-integrations dulu h-7 w-7 (28x28px di ponsel, di bawah
// lantai sentuh 44px DS-10). Kini min-h-[44px] min-w-[44px] di ponsel,
// kembali h-7 w-7 di desktop (sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7).
// jsdom tidak menghitung gaya Tailwind, jadi bukti berupa kelas yang
// dirender (preseden B-1704, B-819).
describe('CLIApiKeyToolbar — tombol mata kunci 44px di ponsel (B-1833)', () => {
  it('tombol "Tampilkan kunci API" punya lantai 44px di ponsel, 28px di desktop', () => {
    renderToolbar();
    const tombol = screen.getByRole('button', { name: 'Tampilkan kunci API' });
    const kelas = tombol.className.split(/\s+/);
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('min-w-[44px]');
    expect(kelas).toContain('sm:pointer-fine:min-h-0');
    expect(kelas).toContain('sm:pointer-fine:min-w-0');
    expect(kelas).toContain('sm:pointer-fine:h-7');
    expect(kelas).toContain('sm:pointer-fine:w-7');
    // Tidak ada lagi ukuran 28px tanpa prefiks (keadaan lama).
    expect(kelas).not.toContain('h-7');
    expect(kelas).not.toContain('w-7');
  });

  it('input kunci global ber-padding kanan pr-12 ponsel agar teks tak masuk bawah tombol mata (Neon ronde 1, butir 2)', () => {
    renderToolbar();
    const input = screen.getByLabelText('Kunci API Route-X untuk CLI');
    const kelas = input.className.split(/\s+/);
    // Input sudah 44px/38px (B-1743); pr-12 (48px) ponsel menampung
    // tombol 44px + right 1px = 45px; desktop kembali pr-8 (32px).
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('sm:pointer-fine:min-h-[38px]');
    expect(kelas).toContain('pr-12');
    expect(kelas).toContain('sm:pointer-fine:pr-8');
    expect(kelas).not.toContain('pr-8');
  });
});
