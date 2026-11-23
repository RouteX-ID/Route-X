import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { Select } from './components/common/Select';

// B-1225 (Putaran Bersih UI/UX #26, Lane 2 K-01): Select yang terbuka
// sebagai sheet ponsel lalu lebar melintasi gerbang 640px ke rezim
// desktop kehilangan fokus ke document.body — subpohon sheet yang
// memegang fokus ter-unmount, sedangkan efek fokus masuk hanya
// bergantung [isOpen, isSearchable] dan efek pengembalian fokus
// B-864 hanya berjalan pada transisi tutup (isOpen true->false),
// sehingga tidak ada mekanisme yang memindahkan fokus ke permukaan
// pengganti (dropdown desktop). Spec ini berpola probe Lane 2 P1/P2
// (pustaka asli focus-trap/focus-trap-react, tanpa mock) dan ditulis
// MERAH-DULU: P1 gagal pada kode lama (activeElement === body).
//
// Arah sebaliknya (desktop->ponsel) sudah sehat — FocusTrap sheet
// menarik fokus masuk — dan jalur tutup B-864 tidak boleh berubah;
// keduanya dikunci di sini sebagai P2 dan P3 (kontrol).

const OPSI = [
  { value: 'a', label: 'Opsi A' },
  { value: 'b', label: 'Opsi B' },
  { value: 'c', label: 'Opsi C' },
];

function aturLebarJendela(lebar: number) {
  Object.defineProperty(window, 'innerWidth', {
    value: lebar,
    configurable: true,
    writable: true,
  });
}

function ubahLebarJendela(lebar: number) {
  aturLebarJendela(lebar);
  fireEvent(window, new Event('resize'));
}

function tombolTrigger(): HTMLElement {
  const tombol = screen.getByText('Pilih Jalur').closest('button');
  expect(tombol).not.toBeNull();
  return tombol!;
}

// Efek fokus masuk Select memakai timer 50 ms dan FocusTrap sheet
// mengaktifkan jebakannya secara asinkron — beri waktu menetap nyata
// (timer asli, bukan tiruan) sebelum membaca document.activeElement.
async function menetap(ms = 120) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

beforeEach(() => {
  document.body.style.overflow = '';
  window.__routexBodyLockCount = 0;
  window.__routexBodyLockPrevOverflow = undefined;
});

afterEach(() => {
  document.body.style.overflow = '';
  window.__routexBodyLockCount = 0;
  window.__routexBodyLockPrevOverflow = undefined;
  aturLebarJendela(1024);
});

describe('Select — transisi rezim selagi terbuka (B-1225)', () => {
  it('P1: ponsel->desktop selagi terbuka (searchable) — fokus pindah ke input pencarian dropdown, kunci body lepas', async () => {
    aturLebarJendela(375);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" id="select-rezim" searchable />,
    );
    fireEvent.click(tombolTrigger());
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(window.__routexBodyLockCount).toBe(1);
    expect(document.body.style.overflow).toBe('hidden');

    await menetap();
    // Fokus memang berada di dalam sheet sebelum transisi.
    expect(document.activeElement).not.toBe(document.body);
    expect(dialog.contains(document.activeElement)).toBe(true);

    ubahLebarJendela(1024);

    // Permukaan pengganti tampil dan kunci body lepas bersih.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(window.__routexBodyLockCount).toBe(0);
    expect(document.body.style.overflow).toBe('');

    await menetap();
    // Inti B-1225: fokus TIDAK jatuh ke body — ia berada di dalam
    // kontainer Select, tepatnya pada input pencarian dropdown
    // (permukaan pengganti untuk varian searchable).
    expect(document.activeElement).not.toBe(document.body);
    const kontainer = tombolTrigger().parentElement;
    expect(kontainer).not.toBeNull();
    expect(kontainer!.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(screen.getByLabelText('Cari opsi'));
  });

  it('P1b: ponsel->desktop selagi terbuka (non-searchable) — fokus pindah ke pemicu, kunci body lepas', async () => {
    aturLebarJendela(375);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" id="select-rezim" />,
    );
    fireEvent.click(tombolTrigger());
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(window.__routexBodyLockCount).toBe(1);
    expect(document.body.style.overflow).toBe('hidden');

    await menetap();
    expect(document.activeElement).not.toBe(document.body);
    expect(dialog.contains(document.activeElement)).toBe(true);

    ubahLebarJendela(1024);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(window.__routexBodyLockCount).toBe(0);
    expect(document.body.style.overflow).toBe('');

    await menetap();
    // Tanpa input pencarian, permukaan penggantinya adalah pemicu.
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(tombolTrigger());
  });

  it('P2: desktop->ponsel selagi terbuka — sheet tampil, kunci body terpasang, fokus di dalam dialog (perilaku sehat dikunci, tidak diubah)', async () => {
    aturLebarJendela(1024);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" id="select-rezim" searchable />,
    );
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(window.__routexBodyLockCount).toBe(0);
    expect(document.body.style.overflow).toBe('');

    await menetap();
    expect(document.activeElement).toBe(screen.getByLabelText('Cari opsi'));

    ubahLebarJendela(375);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    // Listbox DESKTOP hilang, listbox mobile di dalam sheet yang tampil
    // (keduanya ber-role="listbox", jadi dibedakan lewat id eksplisit).
    expect(document.getElementById('select-rezim-listbox')).toBeNull();
    expect(document.getElementById('select-rezim-mobile-listbox')).not.toBeNull();
    expect(window.__routexBodyLockCount).toBe(1);
    expect(document.body.style.overflow).toBe('hidden');

    await menetap();
    // FocusTrap sheet menarik fokus masuk ke dalam dialog.
    expect(document.activeElement).not.toBe(document.body);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('P3 kontrol: tutup normal sesudah transisi ponsel->desktop tetap mengembalikan fokus ke pemicu (B-864 utuh)', async () => {
    aturLebarJendela(375);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" id="select-rezim" searchable />,
    );
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await menetap();

    ubahLebarJendela(1024);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await menetap();

    // Kontrol murni B-864: Enter memilih opsi tersorot sehingga
    // dropdown menutup dan fokus kembali ke pemicu (jalur tutup
    // Escape yang dulu dipakai di sini dibuang oleh B-1522).
    fireEvent.keyDown(screen.getByLabelText('Cari opsi'), { key: 'Enter' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(tombolTrigger());
  });
});
