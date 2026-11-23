import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { Sidebar } from './Sidebar';

// Spec pengunci Perbaikan UI/UX #24 MR-1 — Struktur & overlay.
// B-1191 (Sensus #24 Lane 2 K-01): drawer navigasi yang dibuka di ponsel
// lalu lebar viewport membesar melewati 768px harus MENUTUP — kalau
// tidak, kunci gulir body + FocusTrap tetap aktif di atas sidebar yang
// sudah menjadi statis, tanpa satu pun affordance tutup (backdrop dan
// tombol X sama-sama `md:hidden`).
//
// Perbaikan yang dikunci: efek di Sidebar menutup drawer HANYA pada
// PERALIHAN rezim ponsel→desktop (layarKecil true→false selagi
// isMobileOpen). Bentuk literal "tutup kapan pun !layarKecil &&
// isMobileOpen" sengaja TIDAK dipakai: ia akan menutup drawer yang
// di-render terbuka di desktop sejak mount dan mematahkan pengunci
// di Sidebar.spec.tsx (kasus B-1522 — dulu keluarga B-817 —
// di-render terbuka dan menegaskan setIsMobileOpen tidak dipanggil
// false tanpa peralihan rezim). Di produksi kedua bentuk
// setara, karena keadaan desktop+terbuka hanya bisa muncul lewat
// peralihan lebar itu sendiri.

const mockLogout = vi.fn();
const mockUseAuth = vi.fn();

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../../lib/cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

// Stub matchMedia DINAMIS: gerbang rezim sidebar adalah md (768px) —
// '(max-width: 767px)' = ponsel, selain itu = desktop. Tidak seperti
// stub statis uiux23, stub ini menyimpan pendengar 'change' per query
// dan dapat membalik rezim lewat ubahLebar(), meniru peramban saat
// viewport melewati gerbang (rotasi ponsel / pelebaran jendela).
const matchMediaAsli = window.matchMedia.bind(window);
let layarKecil = true;
// Pendengar 'change' per query — dipetakan dari listener asli ke
// pembungkusnya agar removeEventListener dapat melepas pasangan yang
// sama (useLayarKecil berlangganan lewat addEventListener).
const pendengarPerQuery = new Map<
  string,
  Map<EventListenerOrEventListenerObject, () => void>
>();

function pasangMatchMediaDinamis() {
  window.matchMedia = (query: string) => {
    if (!pendengarPerQuery.has(query)) pendengarPerQuery.set(query, new Map());
    const pendengar = pendengarPerQuery.get(query)!;
    const bungkus = (listener: EventListenerOrEventListenerObject) => () => {
      if (typeof listener === 'function') listener(new Event('change'));
      else listener.handleEvent(new Event('change'));
    };
    return {
      get matches() {
        return layarKecil && query === '(max-width: 767px)';
      },
      media: query,
      onchange: null,
      addListener: (fn: () => void) => {
        pendengar.set(fn as EventListenerOrEventListenerObject, fn);
      },
      removeListener: (fn: () => void) => {
        pendengar.delete(fn as EventListenerOrEventListenerObject);
      },
      addEventListener: (
        _type: string,
        listener: EventListenerOrEventListenerObject,
      ) => {
        pendengar.set(listener, bungkus(listener));
      },
      removeEventListener: (
        _type: string,
        listener: EventListenerOrEventListenerObject,
      ) => {
        pendengar.delete(listener);
      },
      dispatchEvent: () => false,
    } as MediaQueryList;
  };
}

// Balik rezim lebar dan picu semua pendengar 'change' yang terdaftar.
function ubahLebar(kecil: boolean) {
  layarKecil = kecil;
  for (const pendengar of pendengarPerQuery.values()) {
    for (const fn of [...pendengar.values()]) fn();
  }
}

// Pembungkus ber-state nyata: setIsMobileOpen benar-benar menutup
// drawer (bukan mock yang membiarkan prop tetap true), sehingga kunci
// body + FocusTrap ikut berubah seperti di App. Spy mencatat panggilan
// penutup untuk diasertikan.
function renderDrawerTerbuka(setSpy: Mock<(v: boolean) => void>) {
  function Pembungkus() {
    const [terbuka, setTerbuka] = useState(true);
    return (
      <>
        <button type="button">Di Luar Sidebar</button>
        <Sidebar
          currentPath="/"
          onNavigate={vi.fn()}
          isMobileOpen={terbuka}
          setIsMobileOpen={(v: boolean) => {
            setSpy(v);
            setTerbuka(v);
          }}
        />
      </>
    );
  }
  return render(<Pembungkus />);
}

describe('B-1191 — drawer ponsel menutup saat viewport membesar ke desktop', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAuth.mockReturnValue({
      user: { id: 'usr-admin', display_name: 'Architect Bob', email: 'bob@routex.io' },
      principal: { roles: ['SuperAdmin'] },
      logout: mockLogout,
    });
    layarKecil = true;
    pendengarPerQuery.clear();
    pasangMatchMediaDinamis();
    document.body.style.overflow = '';
    window.__routexBodyLockCount = 0;
    window.__routexBodyLockPrevOverflow = undefined;
  });

  afterEach(() => {
    window.matchMedia = matchMediaAsli;
    document.body.style.overflow = '';
    window.__routexBodyLockCount = 0;
    window.__routexBodyLockPrevOverflow = undefined;
  });

  it('ponsel + terbuka: kunci body aktif dan fokus terkurung (kontrol pra-peralihan)', async () => {
    const setSpy = vi.fn<(v: boolean) => void>();
    renderDrawerTerbuka(setSpy);
    await act(async () => {});

    const aside = screen.getByLabelText('Bilah Sisi Navigasi');
    expect(document.body.style.overflow).toBe('hidden');
    expect(window.__routexBodyLockCount).toBe(1);
    expect(aside.getAttribute('role')).toBe('dialog');
    // FocusTrap asli mengurung fokus di dalam drawer yang terbuka.
    await waitFor(() => expect(aside.contains(document.activeElement)).toBe(true));
    expect(setSpy).not.toHaveBeenCalled();
  });

  it('peralihan ponsel→desktop: drawer menutup, kunci body lepas, fokus bebas', async () => {
    const setSpy = vi.fn<(v: boolean) => void>();
    renderDrawerTerbuka(setSpy);
    await act(async () => {});

    const aside = screen.getByLabelText('Bilah Sisi Navigasi');
    // Pastikan trap benar-benar aktif sebelum peralihan.
    await waitFor(() => expect(aside.contains(document.activeElement)).toBe(true));
    expect(document.body.style.overflow).toBe('hidden');

    // Rotasi/pelebaran: viewport melewati gerbang md (768px).
    await act(async () => {
      ubahLebar(false);
    });

    // Drawer ditutup lewat setIsMobileOpen(false) ...
    await waitFor(() => expect(setSpy).toHaveBeenCalledWith(false));
    // ... sehingga kunci body dilepas dan aside kembali sidebar statis.
    await waitFor(() => expect(document.body.style.overflow).toBe(''));
    expect(window.__routexBodyLockCount).toBe(0);
    expect(aside.getAttribute('role')).toBeNull();
    expect(aside.hasAttribute('inert')).toBe(false);
    // ... dan fokus luar tidak lagi ditarik ke dalam aside.
    const tombolLuar = screen.getByRole('button', { name: 'Di Luar Sidebar' });
    (tombolLuar as HTMLButtonElement).focus();
    await waitFor(() => expect(document.activeElement).toBe(tombolLuar));
    expect(aside.contains(document.activeElement)).toBe(false);
  });

  it('kontrol: tetap di ponsel, drawer tidak menutup sendiri', async () => {
    const setSpy = vi.fn<(v: boolean) => void>();
    renderDrawerTerbuka(setSpy);
    await act(async () => {});

    const aside = screen.getByLabelText('Bilah Sisi Navigasi');
    await waitFor(() => expect(aside.contains(document.activeElement)).toBe(true));

    // Tidak ada peralihan lebar — hanya waktu berlalu.
    await act(async () => {});
    expect(setSpy).not.toHaveBeenCalled();
    expect(document.body.style.overflow).toBe('hidden');
    expect(window.__routexBodyLockCount).toBe(1);
    expect(aside.getAttribute('role')).toBe('dialog');
  });

  it('kontrol: desktop sejak awal + tertutup: tidak ada panggilan tutup, body tidak terkunci', async () => {
    layarKecil = false;
    const setSpy = vi.fn<(v: boolean) => void>();
    function PembungkusTertutup() {
      const [terbuka, setTerbuka] = useState(false);
      return (
        <Sidebar
          currentPath="/"
          onNavigate={vi.fn()}
          isMobileOpen={terbuka}
          setIsMobileOpen={(v: boolean) => {
            setSpy(v);
            setTerbuka(v);
          }}
        />
      );
    }
    render(<PembungkusTertutup />);
    await act(async () => {});

    expect(setSpy).not.toHaveBeenCalled();
    expect(document.body.style.overflow).toBe('');
    expect(window.__routexBodyLockCount).toBe(0);
  });
});
