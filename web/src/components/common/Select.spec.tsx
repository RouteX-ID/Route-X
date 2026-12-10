import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { Select } from './Select';
import { Drawer } from './Drawer';

// B-810/B-822: pengunci perilaku Select dengan FocusTrap ASLI — Select
// sebelumnya tidak punya berkas spec sama sekali, dan perilaku Escape
// bottom sheet mobile-nya tidak dapat diputuskan dari kode (audit A-02):
// FocusTrap sheet tidak meneruskan escapeDeactivates:false (bawaan
// pustaka true — pola persis pembunuh B-805/B-807), sheet dirender lewat
// portal ke document.body, sedangkan handler onKeyDown Select terpasang
// pada div kontainer di luar portal. Spec ini menjalankan rantai event
// yang sebenarnya: Escape ditekan pada elemen di dalam sheet.
// B-1522 (keputusan Arpay 18 Nov 2026) menghilangkan fitur Escape dari
// seluruh aplikasi. B-1775 (keputusan Arpay 10 Des 2026, rekomendasi
// Sonnet issue #87 titik 3) memberi satu pengecualian sempit: Escape
// menutup dropdown/sheet Select yang sedang terbuka saja — tanpa
// mengubah nilai, tanpa menutup panel/drawer/modal di sekelilingnya,
// dan Escape saat tertutup tidak melakukan apa pun. FocusTrap sheet
// tetap escapeDeactivates:false (penutupan dimiliki handler
// kontainer). Yang dikunci di bawah adalah perilaku pengecualian itu.
//
// Mode mobile dipilih dari window.innerWidth < 640 saat komponen
// dipasang, jadi lebar jendela diatur sebelum render.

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

// Trigger Select meraih nama aksesibelnya dari <label htmlFor> yang
// terasosiasi ("Jalur"), bukan dari teks placeholder di dalamnya — jadi
// spec meraihnya lewat elemen teks placeholder.
function tombolTrigger(): HTMLElement {
  const tombol = screen.getByText('Pilih Jalur').closest('button');
  expect(tombol).not.toBeNull();
  return tombol!;
}

describe('B-1772 (render): triggerClassName menimpa min-h varian ringkas lewat twMerge', () => {
  it('compact + triggerClassName 44/32px: pemicu berlantai 44px ponsel, tanpa min-h-[32px] telanjang', () => {
    // Ronde 2 PR #56 temuan #1: prop publik triggerClassName
    // bergantung pada urutan cn(...) (twMerge) agar min-h-[44px]
    // sm:min-h-[32px] menimpa min-h-[32px] milik variant="compact".
    // Uji sumber saja tidak membuktikannya — uji render ini membaca
    // kelas pemicu yang sebenarnya dirender.
    aturLebarJendela(1280);
    render(
      <Select
        options={OPSI}
        value=""
        onChange={vi.fn()}
        placeholder="Pilih Jalur"
        label="Jalur"
        variant="compact"
        triggerClassName="min-h-[44px] sm:min-h-[32px]"
      />,
    );
    const tombol = tombolTrigger();
    // Bandingkan per token kelas — 'sm:min-h-[32px]' mengandung
    // substring 'min-h-[32px]', jadi toContain mentah tidak bisa
    // membedakan keduanya.
    const kelas = tombol.className.split(/\s+/);
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('sm:min-h-[32px]');
    expect(kelas).not.toContain('min-h-[32px]');
  });

  it('compact tanpa triggerClassName: pemicu tetap berlantai 32px', () => {
    aturLebarJendela(1280);
    render(
      <Select
        options={OPSI}
        value=""
        onChange={vi.fn()}
        placeholder="Pilih Jalur"
        label="Jalur"
        variant="compact"
      />,
    );
    expect(tombolTrigger().className).toContain('min-h-[32px]');
  });
});

function renderSelectMobile(onChange = vi.fn()) {
  aturLebarJendela(375);
  const hasil = render(
    <Select options={OPSI} value="" onChange={onChange} placeholder="Pilih Jalur" label="Jalur" />,
  );
  fireEvent.click(tombolTrigger());
  return hasil;
}

describe('Select — bottom sheet mobile & jalur tutup (B-810/B-822/B-1522/B-1775)', () => {
  beforeEach(() => {
    aturLebarJendela(375);
  });

  afterEach(() => {
    aturLebarJendela(1024);
  });

  it('kontrol: sheet mobile terbuka lewat trigger dan tertutup lewat tombol X', () => {
    renderSelectMobile();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // B-845: env() pada padding bawah panel sheet kini bercadangan ,0px,
  // konsisten dengan permukaan safe-area lain di aplikasi.
  it('padding bawah panel sheet memakai env(safe-area-inset-bottom,0px) bercadangan (B-845)', () => {
    renderSelectMobile();
    // Sheet dirender lewat portal — panel dicari dari dialog, bukan container.
    const panel = screen.getByRole('dialog').querySelector('.animate-sheet-up');
    expect(panel).not.toBeNull();
    expect(panel!.className).toContain('pb-[max(1rem,env(safe-area-inset-bottom,0px))]');
  });

  it('kontrol: sheet mobile tertutup lewat klik backdrop', () => {
    renderSelectMobile();
    const dialog = screen.getByRole('dialog');
    const backdrop = dialog.querySelector(':scope > div:first-child');
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop!);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('B-1775: Escape menutup bottom sheet mobile (FocusTrap asli terpasang)', async () => {
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />,
    );
    // Fokus pemicu sebelum sheet terbuka: target returnFocusOnDeactivate.
    tombolTrigger().focus();
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Tutup' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    // Fokus kembali ke pemicu (returnFocusOnDeactivate FocusTrap).
    await waitFor(() => expect(document.activeElement).toBe(tombolTrigger()));
  });

  it('B-1775: Escape pada sheet di dalam Drawer menutup sheet saja, drawer tetap terbuka', async () => {
    const onCloseDrawer = vi.fn();
    const onKeyDownInduk = vi.fn();
    render(
      <div onKeyDown={onKeyDownInduk}>
        <Drawer isOpen onClose={onCloseDrawer} title="Drawer Induk">
          <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />
        </Drawer>
      </div>,
    );
    tombolTrigger().focus();
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('dialog', { name: 'Jalur' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Tutup' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Jalur' })).toBeNull();
    expect(onCloseDrawer).not.toHaveBeenCalled();
    // Penjaga stopPropagation jalur mobile/portal yang sebenarnya:
    // Drawer tidak punya penangan Escape (B-1522), jadi spy induk ini
    // yang membuktikan event tidak naik melewati kontainer Select.
    expect(onKeyDownInduk).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(tombolTrigger()));
  });

  it('B-1775: Escape menutup dropdown pada lebar >= 640px tanpa mengubah nilai', () => {
    const onChange = vi.fn();
    aturLebarJendela(1280);
    render(
      <Select options={OPSI} value="" onChange={onChange} placeholder="Pilih Jalur" label="Jalur" />,
    );
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.keyDown(tombolTrigger(), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('B-1775: Escape yang menutup dropdown tidak naik ke penangan induk (stopPropagation)', () => {
    const onKeyDownInduk = vi.fn();
    aturLebarJendela(1280);
    render(
      <div onKeyDown={onKeyDownInduk}>
        <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />
      </div>,
    );
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.keyDown(tombolTrigger(), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onKeyDownInduk).not.toHaveBeenCalled();
  });

  it('B-1775: Escape saat komposisi IME tidak menutup dropdown', () => {
    aturLebarJendela(1280);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />,
    );
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.keyDown(tombolTrigger(), { key: 'Escape', isComposing: true });
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('B-1775: Escape saat dropdown tertutup tidak melakukan apa pun (B-1522 utuh di luar pengecualian)', () => {
    aturLebarJendela(1280);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />,
    );
    fireEvent.keyDown(tombolTrigger(), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    // Dropdown tetap bisa dibuka sesudahnya seperti biasa.
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });
});

// B-864: dropdown DESKTOP tidak memakai FocusTrap, dan pada varian
// searchable fokus sengaja dipindahkan masuk ke input pencarian —
// sebelum perbaikan ini fokus tidak pernah dikembalikan, sehingga
// saat dropdown ditutup fokus jatuh ke document.body dan pengguna
// keyboard kehilangan posisinya. Spec ini mengunci pengembalian
// fokus ke tombol pemicu pada jalur tutup (Enter, klik opsi, dan —
// sejak pengecualian B-1775 — Escape) dan memastikan varian
// non-searchable tidak berubah.
describe('Select — pengembalian fokus dropdown desktop (B-864)', () => {
  beforeEach(() => {
    aturLebarJendela(1280);
  });

  afterEach(() => {
    aturLebarJendela(1024);
  });

  function renderSearchableDesktop(onChange = vi.fn()) {
    render(
      <Select options={OPSI} value="" onChange={onChange} placeholder="Pilih Jalur" label="Jalur" searchable />,
    );
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    const input = screen.getByLabelText('Cari opsi');
    input.focus();
    expect(document.activeElement).toBe(input);
    return { onChange, input };
  }

  it('B-1775: Escape dari input pencarian menutup dropdown dan mengembalikan fokus ke pemicu', () => {
    const { onChange, input } = renderSearchableDesktop();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(tombolTrigger());
  });

  it('Enter memilih opsi dan mengembalikan fokus ke pemicu', () => {
    const { onChange, input } = renderSearchableDesktop();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('a');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(tombolTrigger());
  });

  it('klik opsi menutup dropdown dan mengembalikan fokus ke pemicu', () => {
    const { onChange } = renderSearchableDesktop();
    fireEvent.click(screen.getByRole('option', { name: /Opsi B/ }));
    expect(onChange).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(tombolTrigger());
  });

  it('kontrol non-searchable: fokus tidak pernah meninggalkan pemicu', () => {
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />,
    );
    const trigger = tombolTrigger();
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    // Tutup lewat Enter (memilih opsi tersorot).
    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

// B-823 (kembar pola): bilah pencarian Select adalah permukaan di atas
// daftar yang tergulir — latarnya padat bg-bg-surface-2, bukan /40
// tembus seperti header Modal /50 yang diperbaiki pada ronde yang sama.
describe('Select — bilah pencarian padat (B-823)', () => {
  afterEach(() => {
    aturLebarJendela(1024);
  });

  it('bilah pencarian dropdown desktop berlatar padat', () => {
    aturLebarJendela(1280);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" searchable />,
    );
    fireEvent.click(tombolTrigger());
    const bilah = screen.getByLabelText('Cari opsi').parentElement;
    expect(bilah).not.toBeNull();
    expect(bilah!.classList.contains('bg-bg-surface-2')).toBe(true);
    expect(bilah!.className).not.toContain('bg-bg-surface-2/40');
  });

  it('bilah pencarian bottom sheet mobile berlatar padat', () => {
    aturLebarJendela(375);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" searchable />,
    );
    fireEvent.click(tombolTrigger());
    const bilah = screen.getByLabelText('Cari opsi').parentElement;
    expect(bilah).not.toBeNull();
    expect(bilah!.classList.contains('bg-bg-surface-2')).toBe(true);
    expect(bilah!.className).not.toContain('bg-bg-surface-2/40');
  });
});

describe('Select — deskripsi opsi pada sheet mobile (B-875)', () => {
  const OPSI_DESKRIPSI = [
    {
      value: 'installer',
      label: 'Installer',
      description: 'Sertifikat dipasang oleh installer bawaan di server ini',
    },
    {
      value: 'letsencrypt',
      label: "Let's Encrypt",
      description: 'Sertifikat gratis otomatis dengan perpanjangan berkala',
    },
  ];

  afterEach(() => {
    aturLebarJendela(1024);
  });

  it('B-875: deskripsi opsi pada sheet mobile membungkus (bukan truncate)', () => {
    aturLebarJendela(375);
    render(
      <Select options={OPSI_DESKRIPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />,
    );
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const deskripsi = screen.getByText('Sertifikat dipasang oleh installer bawaan di server ini');
    expect(deskripsi.className).not.toContain('truncate');
    expect(deskripsi.className).toContain('whitespace-normal');
    // Kolom teks induk deskripsi juga tidak boleh truncate.
    expect(deskripsi.parentElement!.className).not.toContain('truncate');
  });

  it('B-875: kontrol desktop — deskripsi opsi pada dropdown tetap truncate', () => {
    aturLebarJendela(1024);
    render(
      <Select options={OPSI_DESKRIPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />,
    );
    fireEvent.click(tombolTrigger());
    const deskripsi = screen.getByText('Sertifikat dipasang oleh installer bawaan di server ini');
    expect(deskripsi.className).toContain('truncate');
  });
});

// B-890: deskripsi opsi pada dropdown DESKTOP tetap truncate secara
// visual (tata letak tidak berubah), tetapi teks penuhnya dapat
// dibaca lewat atribut title pada div deskripsi. Rezim sheet ponsel
// tidak disentuh (deskripsinya sudah membungkus oleh B-875).
describe('Select — title deskripsi opsi pada dropdown desktop (B-890)', () => {
  const OPSI_DESKRIPSI = [
    {
      value: 'installer',
      label: 'Installer',
      description: 'Sertifikat dipasang oleh installer bawaan di server ini',
    },
    {
      value: 'letsencrypt',
      label: "Let's Encrypt",
      description: 'Sertifikat gratis otomatis dengan perpanjangan berkala',
    },
  ];

  afterEach(() => {
    aturLebarJendela(1024);
  });

  it('B-890: deskripsi opsi desktop membawa title == teks deskripsi penuh', () => {
    aturLebarJendela(1024);
    render(
      <Select options={OPSI_DESKRIPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />,
    );
    fireEvent.click(tombolTrigger());
    const deskripsi = screen.getByText('Sertifikat dipasang oleh installer bawaan di server ini');
    expect(deskripsi.getAttribute('title')).toBe(
      'Sertifikat dipasang oleh installer bawaan di server ini',
    );
    // Visual tidak berubah: deskripsi tetap truncate.
    expect(deskripsi.className).toContain('truncate');
  });

  it('B-890: kontrol sheet mobile — deskripsi tetap whitespace-normal (B-875 utuh)', () => {
    aturLebarJendela(375);
    render(
      <Select options={OPSI_DESKRIPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />,
    );
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const deskripsi = screen.getByText('Sertifikat dipasang oleh installer bawaan di server ini');
    expect(deskripsi.className).toContain('whitespace-normal');
    expect(deskripsi.className).not.toContain('truncate');
  });
});

// B-997 (Putaran #17, L4-K10): nilai yatim Select terpotong tanpa jalur
// baca penuh — nilai tersimpan yang tidak ada di options dirender mentah
// dan terpotong di pemicu + baris yatim desktop/mobile, tanpa title,
// tanpa tombol salin, tanpa permukaan detail. Nilai penuhnya hanya hidup
// di dalam Select ini, jadi ketiga tempat itu wajib membawa title.
describe('Select — title nilai yatim (B-997)', () => {
  const NILAI_YATIM = 'model-lama-yang-sudah-dihapus-dari-katalog-v2-abcdef0123456789';

  // Pemicu tidak menampilkan placeholder saat nilai yatim terisi —
  // helper berkas ini (tombolTrigger) mencari teks placeholder, jadi
  // di sini pemicu diraih lewat teks nilai yatim itu sendiri.
  function tombolPemicuYatim(): HTMLElement {
    const tombol = screen.getByText(NILAI_YATIM).closest('button');
    expect(tombol).not.toBeNull();
    return tombol!;
  }

  afterEach(() => {
    aturLebarJendela(1024);
  });

  it('B-997: pemicu membawa title == nilai yatim penuh', () => {
    aturLebarJendela(1280);
    render(
      <Select options={OPSI} value={NILAI_YATIM} onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />,
    );
    expect(screen.getByText(NILAI_YATIM).getAttribute('title')).toBe(NILAI_YATIM);
  });

  it('B-997: baris yatim dropdown desktop membawa title == nilai yatim penuh', () => {
    aturLebarJendela(1280);
    render(
      <Select options={OPSI} value={NILAI_YATIM} onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />,
    );
    fireEvent.click(tombolPemicuYatim());
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    const kemunculan = screen.getAllByText(NILAI_YATIM);
    expect(kemunculan.length).toBeGreaterThanOrEqual(2);
    for (const el of kemunculan) {
      expect(el.getAttribute('title')).toBe(NILAI_YATIM);
    }
  });

  it('B-997: baris yatim sheet mobile membawa title == nilai yatim penuh', () => {
    aturLebarJendela(375);
    render(
      <Select options={OPSI} value={NILAI_YATIM} onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />,
    );
    fireEvent.click(tombolPemicuYatim());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const kemunculan = screen.getAllByText(NILAI_YATIM);
    expect(kemunculan.length).toBeGreaterThanOrEqual(2);
    for (const el of kemunculan) {
      expect(el.getAttribute('title')).toBe(NILAI_YATIM);
    }
  });

  // B-1206 (Putaran #24) menggantikan ekspektasi null di bawah: pemicu
  // opsi terpilih yang dikenal kini membawa title == label opsi itu
  // sendiri, agar label panjang terbaca penuh. Yang tetap dijaga di sini
  // adalah title-nya BUKAN nilai yatim — label opsi normal, bukan nilai
  // mentah yang tidak ada di katalog.
  it('B-997: kontrol — nilai opsi normal membawa title labelnya, bukan title yatim', () => {
    aturLebarJendela(1280);
    render(
      <Select options={OPSI} value="a" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />,
    );
    expect(screen.getByText('Opsi A').getAttribute('title')).toBe('Opsi A');
  });
});

// B-999 (Putaran #17, L4-K12): peringatan nilai yatim Select tidak
// terasosiasi ke pemicu — span peringatan tanpa id dan tidak masuk
// aria-describedby pemicu, sehingga pengguna AT yang men-Tab ke pemicu
// tidak mendengar peringatan integritas data itu.
describe('Select — asosiasi peringatan nilai yatim ke pemicu (B-999)', () => {
  const NILAI_YATIM = 'model-lama-yang-sudah-dihapus-dari-katalog-v2-abcdef0123456789';

  // Sama seperti B-997: pemicu diraih lewat teks nilai yang tampil,
  // bukan placeholder (helper tombolTrigger berkas ini hanya bekerja
  // saat placeholder tampil).
  function tombolPemicu(teks: string): HTMLElement {
    const tombol = screen.getByText(teks).closest('button');
    expect(tombol).not.toBeNull();
    return tombol!;
  }

  afterEach(() => {
    aturLebarJendela(1024);
  });

  it('B-999: pemicu aria-describedby memuat id span peringatan nilai yatim', () => {
    aturLebarJendela(1280);
    render(
      <Select options={OPSI} value={NILAI_YATIM} onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />,
    );
    const peringatan = screen.getByText(/Nilai tersimpan tidak ada dalam daftar opsi/);
    const idPeringatan = peringatan.getAttribute('id');
    expect(idPeringatan).not.toBeNull();
    expect(idPeringatan).not.toBe('');
    const describedBy = tombolPemicu(NILAI_YATIM).getAttribute('aria-describedby') ?? '';
    expect(describedBy.split(' ')).toContain(idPeringatan);
  });

  it('B-999: kontrol galat — saat error tampil, peringatan yatim tidak dirender dan describedby hanya id galat', () => {
    aturLebarJendela(1280);
    render(
      <Select options={OPSI} value={NILAI_YATIM} onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" error="Wajib diisi" />,
    );
    expect(screen.queryByText(/Nilai tersimpan tidak ada dalam daftar opsi/)).toBeNull();
    expect(screen.getByText('Wajib diisi')).toBeInTheDocument();
    const describedBy = tombolPemicu(NILAI_YATIM).getAttribute('aria-describedby') ?? '';
    expect(describedBy).toMatch(/-error$/);
  });

  it('B-999: kontrol normal — tanpa nilai yatim, pemicu tanpa describedby peringatan', () => {
    aturLebarJendela(1280);
    render(
      <Select options={OPSI} value="a" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />,
    );
    expect(screen.queryByText(/Nilai tersimpan tidak ada dalam daftar opsi/)).toBeNull();
    expect(tombolPemicu('Opsi A').getAttribute('aria-describedby')).toBeNull();
  });
});

// B-1000 (Putaran #17, L4-K14): input pencarian Select mobile tanpa
// aria-activedescendant — satu keluarga dengan B-973; opsi mobile
// sudah ber-id dan navigasi keyboardnya identik dengan desktop,
// tetapi inputnya tidak melacak turunan aktif seperti desktop.
describe('Select — aria-activedescendant input pencarian mobile (B-1000)', () => {
  afterEach(() => {
    aturLebarJendela(1024);
  });

  it('B-1000: input pencarian sheet mobile membawa aria-activedescendant ke opsi yang disorot', () => {
    aturLebarJendela(375);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" searchable />,
    );
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const input = screen.getByLabelText('Cari opsi');
    const aktif = input.getAttribute('aria-activedescendant');
    expect(aktif).not.toBeNull();
    expect(aktif).toMatch(/-mobile-opt-0$/);
    const opsi = document.getElementById(aktif!);
    expect(opsi).not.toBeNull();
    expect(opsi!.getAttribute('role')).toBe('option');
  });

  it('B-1000: ArrowDown pada input mobile memindah activedescendant ke opsi berikutnya', () => {
    aturLebarJendela(375);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" searchable />,
    );
    fireEvent.click(tombolTrigger());
    const input = screen.getByLabelText('Cari opsi');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    const aktif = input.getAttribute('aria-activedescendant');
    expect(aktif).not.toBeNull();
    expect(aktif).toMatch(/-mobile-opt-1$/);
    expect(document.getElementById(aktif!)).not.toBeNull();
  });

  it('B-1000: kontrol desktop — input pencarian desktop sudah membawa aria-activedescendant', () => {
    aturLebarJendela(1280);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" searchable />,
    );
    fireEvent.click(tombolTrigger());
    const input = screen.getByLabelText('Cari opsi');
    const aktif = input.getAttribute('aria-activedescendant');
    expect(aktif).not.toBeNull();
    expect(aktif).toMatch(/-opt-0$/);
    expect(document.getElementById(aktif!)).not.toBeNull();
  });
});

// B-1008 (Putaran Bersih UI/UX #17, Lane 5 K-08): keadaan nol-hasil
// pencarian opsi Select wajib live region sopan (role="status" +
// aria-live="polite") di kedua varian (desktop & mobile) — semantik
// listbox-nya sendiri sudah benar, yang hilang hanya pengumuman
// keadaan kosongnya.
describe('Select — live region nol-hasil pencarian (B-1008)', () => {
  afterEach(() => {
    aturLebarJendela(1024);
  });

  it('desktop: teks nol-hasil membawa role=status aria-live=polite', () => {
    aturLebarJendela(1024);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" searchable />,
    );
    fireEvent.click(tombolTrigger());
    fireEvent.change(screen.getByLabelText('Cari opsi'), {
      target: { value: 'tidak-ada' },
    });
    const kosong = screen.getByText(/Tidak ada opsi yang cocok/);
    expect(kosong).toHaveAttribute('role', 'status');
    expect(kosong).toHaveAttribute('aria-live', 'polite');
  });

  it('mobile: teks nol-hasil membawa role=status aria-live=polite', () => {
    // searchable eksplisit: bawaan isSearchable hanya menyala bila
    // opsi > 5, sedangkan fixture OPSI hanya 3.
    aturLebarJendela(375);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" searchable />,
    );
    fireEvent.click(tombolTrigger());
    fireEvent.change(screen.getByLabelText('Cari opsi'), {
      target: { value: 'tidak-ada' },
    });
    const kosong = screen.getByText(/Tidak ada opsi yang cocok/);
    expect(kosong).toHaveAttribute('role', 'status');
    expect(kosong).toHaveAttribute('aria-live', 'polite');
  });
});

// B-1016 (Putaran Bersih UI/UX #18, L4-K04): input pencarian Select
// membawa aria-activedescendant (B-1000) TANPA peran combobox —
// atribut turunan-aktif hanya bermakna pada combobox yang sekaligus
// menyatakan aria-expanded + aria-controls + aria-autocomplete,
// mengikuti kanon CommandPalette (B-973). Spec ini mengunci peran
// combobox LENGKAP pada kedua input (desktop + mobile) dan bahwa
// hanya ada SATU combobox per Select (pemicu tetap tombol
// disclosure ber-haspopup="listbox", bukan combobox kedua).
describe('Select — peran combobox input pencarian (B-1016)', () => {
  afterEach(() => {
    aturLebarJendela(1024);
  });

  it('B-1016: input pencarian desktop memikul role=combobox + expanded + controls + autocomplete + activedescendant', () => {
    aturLebarJendela(1280);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" id="select-uji" searchable />,
    );
    fireEvent.click(tombolTrigger());
    const semuaCombobox = screen.queryAllByRole('combobox');
    expect(semuaCombobox).toHaveLength(1);
    const input = semuaCombobox[0];
    expect(input).toBe(screen.getByLabelText('Cari opsi'));
    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(input).toHaveAttribute('aria-controls', 'select-uji-listbox');
    expect(input).toHaveAttribute('aria-autocomplete', 'list');
    const aktif = input.getAttribute('aria-activedescendant');
    expect(aktif).not.toBeNull();
    expect(aktif).toMatch(/-opt-0$/);
    expect(document.getElementById('select-uji-listbox')).not.toBeNull();
    expect(document.getElementById(aktif!)).not.toBeNull();
  });

  it('B-1016: input pencarian sheet mobile memikul role=combobox lengkap ke listbox mobile', () => {
    aturLebarJendela(375);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" id="select-uji" searchable />,
    );
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const semuaCombobox = screen.queryAllByRole('combobox');
    expect(semuaCombobox).toHaveLength(1);
    const input = semuaCombobox[0];
    expect(input).toBe(screen.getByLabelText('Cari opsi'));
    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(input).toHaveAttribute('aria-controls', 'select-uji-mobile-listbox');
    expect(input).toHaveAttribute('aria-autocomplete', 'list');
    const aktif = input.getAttribute('aria-activedescendant');
    expect(aktif).not.toBeNull();
    expect(aktif).toMatch(/-mobile-opt-0$/);
    expect(document.getElementById('select-uji-mobile-listbox')).not.toBeNull();
    expect(document.getElementById(aktif!)).not.toBeNull();
  });

  it('B-1016: pemicu tetap tombol disclosure (bukan combobox) dengan haspopup/expanded utuh', () => {
    aturLebarJendela(1280);
    render(
      <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" id="select-uji" searchable />,
    );
    const pemicu = tombolTrigger();
    expect(pemicu.tagName).toBe('BUTTON');
    expect(pemicu).toHaveAttribute('aria-haspopup', 'listbox');
    expect(pemicu).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(pemicu);
    expect(pemicu).toHaveAttribute('aria-expanded', 'true');
    // Tetap hanya satu combobox (input pencarian) sesudah terbuka.
    expect(screen.queryAllByRole('combobox')).toHaveLength(1);
  });
});

// B-1517 O-1 (Putaran Bersih Logika #42, pekerja W2): dua cacat
// navigasi keyboard Select. (a) ArrowDown/ArrowUp mendaratkan
// highlight pada opsi `disabled` — Enter memang tertahan, tetapi
// pola ARIA listbox mewajibkan navigasi MELEWATI opsi disabled;
// highlight pada opsi yang tidak bisa dipilih menyesatkan pengguna
// keyboard/AT. (b) `aria-activedescendant` dapat menunjuk id opsi
// indeks-0 saat hasil filter KOSONG — menunjuk elemen yang tidak
// ada di dokumen. Sorotan diamati lewat aria-activedescendant pada
// input pencarian (kanon B-1000/B-1016) dan kelas highlight opsi.
describe('Select — navigasi melewati disabled & activedescendant valid (B-1517 O-1)', () => {
  const OPSI_DIS = [
    { value: 'a', label: 'Opsi A' },
    { value: 'b', label: 'Opsi B', disabled: true },
    { value: 'c', label: 'Opsi C' },
    { value: 'd', label: 'Opsi D', disabled: true },
    { value: 'e', label: 'Opsi E' },
  ];

  afterEach(() => {
    aturLebarJendela(1024);
  });

  function renderDesktopDis(onChange = vi.fn()) {
    aturLebarJendela(1280);
    render(
      <Select options={OPSI_DIS} value="" onChange={onChange} placeholder="Pilih Jalur" label="Jalur" id="select-dis" searchable />,
    );
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    const input = screen.getByLabelText('Cari opsi');
    return { onChange, input };
  }

  it('O-1a: ArrowDown melompati opsi disabled (A -> C -> E -> putar ke A)', () => {
    const { input } = renderDesktopDis();
    expect(input.getAttribute('aria-activedescendant')).toBe('select-dis-opt-0');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-activedescendant')).toBe('select-dis-opt-2');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-activedescendant')).toBe('select-dis-opt-4');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-activedescendant')).toBe('select-dis-opt-0');
  });

  it('O-1a: ArrowUp melompati opsi disabled (A -> putar ke E -> C)', () => {
    const { input } = renderDesktopDis();
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(input.getAttribute('aria-activedescendant')).toBe('select-dis-opt-4');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(input.getAttribute('aria-activedescendant')).toBe('select-dis-opt-2');
  });

  it('O-1a: kelas highlight visual tidak pernah menempel pada opsi disabled', () => {
    const { input } = renderDesktopDis();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    const opsiB = screen.getByRole('option', { name: /Opsi B/ });
    const opsiC = screen.getByRole('option', { name: /Opsi C/ });
    // Token kelas persis: substring polos akan ikut cocok dengan
    // varian hover:bg-bg-surface-2/60 pada opsi tak tersorot.
    expect(opsiB.classList.contains('bg-bg-surface-2')).toBe(false);
    expect(opsiC.classList.contains('bg-bg-surface-2')).toBe(true);
  });

  it('O-1a: Enter sesudah ArrowDown memilih opsi aktif berikutnya (C), bukan tertahan di disabled', () => {
    const { onChange, input } = renderDesktopDis();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('c');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('O-1a: opsi pertama disabled — sorotan awal jatuh ke opsi aktif pertama', () => {
    aturLebarJendela(1280);
    render(
      <Select
        options={[
          { value: 'x', label: 'Opsi X', disabled: true },
          { value: 'y', label: 'Opsi Y' },
        ]}
        value=""
        onChange={vi.fn()}
        placeholder="Pilih Jalur"
        label="Jalur"
        id="select-awal-dis"
        searchable
      />,
    );
    fireEvent.click(tombolTrigger());
    const input = screen.getByLabelText('Cari opsi');
    expect(input.getAttribute('aria-activedescendant')).toBe('select-awal-dis-opt-1');
  });

  it('O-1a: semua opsi disabled — tidak ada sorotan dan Enter tidak memilih apa pun', () => {
    const onChange = vi.fn();
    aturLebarJendela(1280);
    render(
      <Select
        options={[
          { value: 'x', label: 'Opsi X', disabled: true },
          { value: 'y', label: 'Opsi Y', disabled: true },
        ]}
        value=""
        onChange={onChange}
        placeholder="Pilih Jalur"
        label="Jalur"
        searchable
      />,
    );
    fireEvent.click(tombolTrigger());
    const input = screen.getByLabelText('Cari opsi');
    expect(input.getAttribute('aria-activedescendant')).toBeNull();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-activedescendant')).toBeNull();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('O-1b: hasil filter kosong — aria-activedescendant absen, tidak menunjuk opsi hantu (desktop)', () => {
    const { input } = renderDesktopDis();
    fireEvent.change(input, { target: { value: 'tidak-ada-yang-cocok' } });
    expect(screen.getByText(/Tidak ada opsi yang cocok/)).toBeInTheDocument();
    const aktif = input.getAttribute('aria-activedescendant');
    expect(aktif).toBeNull();
  });

  it('O-1b: hasil filter kosong — aria-activedescendant absen (sheet mobile)', () => {
    aturLebarJendela(375);
    render(
      <Select options={OPSI_DIS} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" searchable />,
    );
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const input = screen.getByLabelText('Cari opsi');
    fireEvent.change(input, { target: { value: 'tidak-ada-yang-cocok' } });
    expect(screen.getByText(/Tidak ada opsi yang cocok/)).toBeInTheDocument();
    expect(input.getAttribute('aria-activedescendant')).toBeNull();
  });

  it('O-1b: filter menyisakan disabled di indeks 0 — sorotan ke opsi aktif pertama hasil filter', () => {
    aturLebarJendela(1280);
    render(
      <Select
        options={[
          { value: 'alpha', label: 'Alpha', disabled: true },
          { value: 'alpine', label: 'Alpine' },
          { value: 'beta', label: 'Beta' },
        ]}
        value=""
        onChange={vi.fn()}
        placeholder="Pilih Jalur"
        label="Jalur"
        id="select-saring"
        searchable
      />,
    );
    fireEvent.click(tombolTrigger());
    const input = screen.getByLabelText('Cari opsi');
    fireEvent.change(input, { target: { value: 'alp' } });
    expect(input.getAttribute('aria-activedescendant')).toBe('select-saring-opt-1');
    expect(document.getElementById('select-saring-opt-1')).not.toBeNull();
  });
});

// B-1714 (ronde 1 Neon): rantai prioritas aria-label dialog sheet
// mobile (ariaLabel > label > placeholder > 'Pilih opsi') dan judul
// terlihat header sheet — pemanggil yang hanya memberi aria-label
// TIDAK boleh menampilkan placeholder mentah '-- Pilih Opsi --'.
describe('Select — prioritas aria-label & judul sheet mobile (B-1714, ronde 1 Neon)', () => {
  beforeEach(() => {
    aturLebarJendela(375);
  });

  afterEach(() => {
    aturLebarJendela(1024);
  });

  function bukaSheet(props: Record<string, unknown>) {
    render(<Select options={OPSI} value="" onChange={vi.fn()} {...props} />);
    const teksPemicu = (props.placeholder as string) || '-- Pilih Opsi --';
    const tombol = screen.getByText(teksPemicu).closest('button');
    expect(tombol).not.toBeNull();
    fireEvent.click(tombol!);
    return screen.getByRole('dialog');
  }

  function periksaJudul(dialog: HTMLElement, judul: string) {
    expect(within(dialog).getByText(judul)).toBeInTheDocument();
    expect(dialog.textContent).not.toContain('-- Pilih Opsi --');
  }

  it('(a) aria-label + label + placeholder: dialog memakai aria-label, judul memakai label', () => {
    const dialog = bukaSheet({
      placeholder: 'Pilih kategori',
      label: 'Kategori',
      'aria-label': 'Filter kategori alat CLI',
    });
    expect(dialog.getAttribute('aria-label')).toBe('Filter kategori alat CLI');
    periksaJudul(dialog, 'Kategori');
  });

  it('(b) label + placeholder tanpa aria-label: dialog & judul memakai label', () => {
    const dialog = bukaSheet({ placeholder: 'Pilih Jalur', label: 'Jalur' });
    expect(dialog.getAttribute('aria-label')).toBe('Jalur');
    periksaJudul(dialog, 'Jalur');
  });

  it('(c) hanya aria-label tanpa label: dialog & judul memakai aria-label, bukan placeholder bawaan', () => {
    const dialog = bukaSheet({ 'aria-label': 'Peran pengguna' });
    expect(dialog.getAttribute('aria-label')).toBe('Peran pengguna');
    periksaJudul(dialog, 'Peran pengguna');
  });

  it('(d) hanya placeholder kustom: dialog & judul memakai placeholder kustom', () => {
    const dialog = bukaSheet({ placeholder: 'Pilih penyedia' });
    expect(dialog.getAttribute('aria-label')).toBe('Pilih penyedia');
    periksaJudul(dialog, 'Pilih penyedia');
  });

  it('(e) tanpa aria-label/label/placeholder kustom: dialog memakai cadangan, bukan placeholder bawaan', () => {
    const dialog = bukaSheet({});
    expect(dialog.getAttribute('aria-label')).toBe('Pilih opsi');
    periksaJudul(dialog, 'Pilih Opsi');
  });
});
