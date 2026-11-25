import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { Drawer } from './Drawer';

// B-805/B-806: pengunci primitif Drawer bersama.
//
// B-805 — test ini SENGAJA tidak me-mock focus-trap-react (berbeda dari
// spec drawer/modal lama): perilaku Escape hanya dapat diputuskan
// dengan FocusTrap asli terpasang, karena trap ikut bermain lewat
// penangkap document-nya. Dengan trap ter-mock, jalur itu tidak
// pernah terlatih. B-1522 (keputusan Arpay 18 Nov 2026)
// menghilangkan fitur Escape dari seluruh aplikasi — yang dikunci
// kini adalah Escape TIDAK menutup drawer, tetap dengan trap asli
// agar regresi dari jalur penangkap mana pun tertangkap.
//
// B-806 — panel drawer wajib membawa kelas latar padat token Calm
// Console `bg-bg-drawer` (kunci warna config 'bg-drawer' → utilitas
// `bg-bg-drawer`, pola yang sama dengan 'bg-surface-1' →
// `bg-bg-surface-1`). Kelas `bg-drawer` polos adalah kelas mati: tidak
// ada warna bernama 'drawer', jadi Tailwind tidak pernah
// membangkitkannya dan panel tampil tanpa background-color.

function renderDrawer(onClose: () => void) {
  return render(
    <Drawer isOpen onClose={onClose} title="Kelola Pengguna">
      <p>Isi drawer</p>
    </Drawer>,
  );
}

describe('Drawer (B-805/B-806)', () => {
  it('B-806: panel membawa kelas latar padat bg-bg-drawer, bukan kelas mati bg-drawer', () => {
    renderDrawer(vi.fn());
    const dialog = screen.getByRole('dialog');
    const panel = dialog.querySelector(':scope > div:last-child');
    expect(panel).not.toBeNull();
    expect(panel!.classList.contains('bg-bg-drawer')).toBe(true);
    expect(panel!.classList.contains('bg-drawer')).toBe(false);
  });

  it('B-1522: Escape TIDAK menutup drawer (FocusTrap asli terpasang)', () => {
    const onClose = vi.fn();
    renderDrawer(onClose);
    const tombolTutup = screen.getByRole('button', { name: 'Tutup panel' });
    fireEvent.keyDown(tombolTutup, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('tombol X tetap menutup drawer', () => {
    const onClose = vi.fn();
    renderDrawer(onClose);
    fireEvent.click(screen.getByRole('button', { name: 'Tutup panel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('klik latar tetap menutup drawer', () => {
    const onClose = vi.fn();
    renderDrawer(onClose);
    const dialog = screen.getByRole('dialog');
    const backdrop = dialog.querySelector(':scope > div:first-child');
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('B-1522: Escape tidak menutup drawer mana pun pada tumpukan', () => {
    const onCloseBawah = vi.fn();
    const onCloseAtas = vi.fn();
    render(
      <>
        <Drawer isOpen onClose={onCloseBawah} title="Drawer Bawah">
          <p>Bawah</p>
        </Drawer>
        <Drawer isOpen onClose={onCloseAtas} title="Drawer Atas">
          <p>Atas</p>
        </Drawer>
      </>,
    );
    const tombolTutup = screen.getAllByRole('button', { name: 'Tutup panel' });
    fireEvent.keyDown(tombolTutup[tombolTutup.length - 1], { key: 'Escape' });
    expect(onCloseAtas).not.toHaveBeenCalled();
    expect(onCloseBawah).not.toHaveBeenCalled();
  });
});

// B-808 — presisi drawer di lebar ponsel (laporan Arpay dari preview di
// ponsel: footer drawer "Buat Kunci API" memotong field terakhir dan tepi
// panel tidak serapih Modal provider). Diagnosis dari kode: footer BUKAN
// overlay — ia saudara flex flex-shrink-0 sesudah area gulir, jadi secara
// struktur ia tidak bisa menimpa konten. Yang salah ada dua di primitif:
// (1) tinggi panel h-full mengacu pada viewport besar, bukan viewport
// dinamis yang terlihat (Modal memakai dvh); (2) footer tanpa
// safe-area-inset padahal index.html memakai viewport-fit=cover, jadi bar
// aksi menempel ke zona gestur di tepi bawah layar. Test di bawah mengunci
// kedua perbaikan itu plus struktur yang membuat form tergulir penuh, dan
// mengunci lebar desktop tidak berubah.
describe('Drawer (B-808)', () => {
  function renderDrawerBerfooter(onClose: () => void) {
    return render(
      <Drawer
        isOpen
        onClose={onClose}
        title="Buat Kunci API Klien Baru"
        footer={<button type="button">Hasilkan Kunci API</button>}
      >
        <p>Isi formulir</p>
      </Drawer>,
    );
  }

  it('B-808: tinggi panel memakai 100dvh, bukan h-full', () => {
    renderDrawerBerfooter(vi.fn());
    const panel = screen.getByRole('dialog').querySelector(':scope > div:last-child');
    expect(panel).not.toBeNull();
    expect(panel!.classList.contains('h-[100dvh]')).toBe(true);
    expect(panel!.classList.contains('h-full')).toBe(false);
  });

  it('B-808: lebar panel standar tidak berubah (372px, maks 92vw)', () => {
    renderDrawerBerfooter(vi.fn());
    const panel = screen.getByRole('dialog').querySelector(':scope > div:last-child');
    expect(panel).not.toBeNull();
    expect(panel!.classList.contains('w-[372px]')).toBe(true);
    expect(panel!.classList.contains('max-w-[92vw]')).toBe(true);
  });

  it('B-808: area gulir adalah anak flex yang menyusut bebas, footer saudara sesudahnya (bukan overlay)', () => {
    renderDrawerBerfooter(vi.fn());
    const panel = screen.getByRole('dialog').querySelector(':scope > div:last-child');
    expect(panel).not.toBeNull();
    // Anak panel: [header, body, footer] — footer elemen terakhir.
    const footerEl = panel!.lastElementChild;
    expect(footerEl).not.toBeNull();
    expect(footerEl!.textContent).toContain('Hasilkan Kunci API');
    expect(footerEl!.classList.contains('flex-shrink-0')).toBe(true);
    const bodyEl = footerEl!.previousElementSibling;
    expect(bodyEl).not.toBeNull();
    expect(bodyEl!.classList.contains('overflow-y-auto')).toBe(true);
    expect(bodyEl!.classList.contains('flex-1')).toBe(true);
    expect(bodyEl!.classList.contains('min-h-0')).toBe(true);
    // Footer TIDAK diposisikan absolut/fixed di atas area gulir.
    expect(footerEl!.classList.contains('absolute')).toBe(false);
    expect(footerEl!.classList.contains('fixed')).toBe(false);
  });

  it('B-808: footer membawa safe-area-inset-bottom khusus layar kecil', () => {
    renderDrawerBerfooter(vi.fn());
    const panel = screen.getByRole('dialog').querySelector(':scope > div:last-child');
    const footerEl = panel!.lastElementChild;
    expect(footerEl).not.toBeNull();
    expect(footerEl!.className).toContain('safe-area-inset-bottom');
    expect(footerEl!.className).toContain('max-sm:');
  });

  // B-824: bentuk padding safe-area adalah max(), bukan penjumlahan
  // calc() — calc lama menumpuk padding baku di atas inset perangkat
  // menjadi ruang mati di bawah tombol (terukur pada tangkapan layar
  // peramban perangkat POCO M7). Basis max() mengikuti padding baku
  // footer: 0.875rem saat B-824, menjadi 1rem sejak B-1674 menyelaraskan
  // padding header/footer ke grid 4px (16px).
  it('B-824: padding safe-area footer berbentuk max(), bukan calc() penjumlahan', () => {
    renderDrawerBerfooter(vi.fn());
    const panel = screen.getByRole('dialog').querySelector(':scope > div:last-child');
    const footerEl = panel!.lastElementChild;
    expect(footerEl).not.toBeNull();
    expect(footerEl!.className).toContain(
      'max-sm:[padding-bottom:max(1rem,env(safe-area-inset-bottom,0px))]',
    );
    expect(footerEl!.className).not.toContain('calc(1rem+env(safe-area-inset-bottom');
  });
});

// B-823/B-826 — permukaan padat & backdrop drawer di lebar ponsel
// (verifikasi peramban perangkat induk atas preview: teks tergulir
// mengintip di bawah header lengket, dan strip sisa backdrop ±6% di
// sisi panel membiarkan teks halaman terbaca). Catatan B-835: putusan
// backdrop B-826 (70% + blur untuk menutup strip panel samping) gugur
// di lebar ponsel oleh keputusan Arpay — drawer kini kartu tengah
// tanpa strip sisa, backdropnya mengikuti pola Modal; asersi backdrop
// B-826 dipindah ke blok B-835 di bawah.
describe('Drawer (B-823/B-826)', () => {
  function renderDrawerPolos() {
    return render(
      <Drawer isOpen onClose={vi.fn()} title="Kelola Pengguna">
        <p>Isi drawer</p>
      </Drawer>,
    );
  }

  it('B-823: header drawer berlatar padat bg-bg-surface-1 tanpa modifier opasitas', () => {
    renderDrawerPolos();
    const panel = screen.getByRole('dialog').querySelector(':scope > div:last-child');
    const headerEl = panel!.firstElementChild;
    expect(headerEl).not.toBeNull();
    expect(headerEl!.classList.contains('bg-bg-surface-1')).toBe(true);
    expect(headerEl!.className).not.toMatch(/bg-bg-surface-1\//);
  });
});

// B-835 — presentasi drawer di lebar ponsel (KEPUTUSAN ARPAY 11 Nov
// 2026): di bawah sm drawer tampil sebagai KARTU TENGAH mengikuti
// disiplin Modal, menggantikan panel samping yang menjadi sumber cacat
// B-808/B-823/B-824/B-826 tepat di lebar itu; di sm+ panel samping
// Calm Console tidak berubah. Test di bawah mengunci geometri KEDUA
// rezim dari daftar kelas primitif: kelas max-sm:* adalah rezim kartu,
// kelas dasar (fixed/right-0/100dvh/lebar baku/slide-in) adalah rezim
// samping yang tetap utuh untuk sm+.
describe('Drawer (B-835)', () => {
  function panelDanWadah() {
    const dialog = screen.getByRole('dialog');
    return {
      wadah: dialog,
      panel: dialog.querySelector(':scope > div:last-child'),
      backdrop: dialog.querySelector(':scope > div:first-child'),
    };
  }

  it('B-835: wadah dialog menjadi flex penengah ber-padding di bawah sm', () => {
    render(
      <Drawer isOpen onClose={vi.fn()} title="Kelola Pengguna">
        <p>Isi drawer</p>
      </Drawer>,
    );
    const { wadah } = panelDanWadah();
    expect(wadah.classList.contains('max-sm:flex')).toBe(true);
    expect(wadah.classList.contains('max-sm:items-center')).toBe(true);
    expect(wadah.classList.contains('max-sm:justify-center')).toBe(true);
    expect(wadah.classList.contains('max-sm:p-4')).toBe(true);
  });

  it('B-835: panel kartu tengah di bawah sm — relatif, selebar wadah, membulat, berbingkai penuh, tinggi dibatasi dvh (85dvh sejak B-1673; 90dvh B-835 disupersesi Standar Tata Letak baris 9)', () => {
    render(
      <Drawer isOpen onClose={vi.fn()} title="Kelola Pengguna">
        <p>Isi drawer</p>
      </Drawer>,
    );
    const { panel } = panelDanWadah();
    expect(panel).not.toBeNull();
    expect(panel!.classList.contains('max-sm:relative')).toBe(true);
    expect(panel!.classList.contains('max-sm:w-full')).toBe(true);
    expect(panel!.classList.contains('max-sm:h-auto')).toBe(true);
    expect(panel!.classList.contains('max-sm:max-h-[85dvh]')).toBe(true);
    expect(panel!.classList.contains('max-sm:rounded-[20px]')).toBe(true);
    expect(panel!.classList.contains('max-sm:border')).toBe(true);
    expect(panel!.classList.contains('max-sm:animate-zoom-in')).toBe(true);
  });

  it('B-835: rezim kartu berlaku juga untuk drawer lebar (560px)', () => {
    render(
      <Drawer isOpen onClose={vi.fn()} title="Buat Kunci API Klien Baru" lebar="lebar">
        <p>Isi formulir</p>
      </Drawer>,
    );
    const { panel } = panelDanWadah();
    expect(panel).not.toBeNull();
    expect(panel!.classList.contains('w-[560px]')).toBe(true);
    expect(panel!.classList.contains('max-sm:relative')).toBe(true);
    expect(panel!.classList.contains('max-sm:w-full')).toBe(true);
    expect(panel!.classList.contains('max-sm:rounded-[20px]')).toBe(true);
    expect(panel!.classList.contains('max-sm:max-h-[85dvh]')).toBe(true);
  });

  it('B-835: geometri panel samping sm+ tidak berubah (fixed kanan, 100dvh, slide-in)', () => {
    render(
      <Drawer isOpen onClose={vi.fn()} title="Kelola Pengguna">
        <p>Isi drawer</p>
      </Drawer>,
    );
    const { panel } = panelDanWadah();
    expect(panel).not.toBeNull();
    expect(panel!.classList.contains('fixed')).toBe(true);
    expect(panel!.classList.contains('right-0')).toBe(true);
    expect(panel!.classList.contains('top-0')).toBe(true);
    expect(panel!.classList.contains('h-[100dvh]')).toBe(true);
    expect(panel!.classList.contains('animate-slide-in-right')).toBe(true);
    expect(panel!.classList.contains('border-l')).toBe(true);
  });

  it('B-835: backdrop di bawah sm mengikuti pola Modal (bg-black/60, tanpa blur); sm+ tidak berubah', () => {
    render(
      <Drawer isOpen onClose={vi.fn()} title="Kelola Pengguna">
        <p>Isi drawer</p>
      </Drawer>,
    );
    const { backdrop } = panelDanWadah();
    expect(backdrop).not.toBeNull();
    expect(backdrop!.classList.contains('bg-black/60')).toBe(true);
    expect(backdrop!.classList.contains('sm:bg-black/55')).toBe(true);
    expect(backdrop!.classList.contains('bg-black/70')).toBe(false);
    expect(backdrop!.classList.contains('backdrop-blur-sm')).toBe(false);
    expect(backdrop!.classList.contains('bg-black/55')).toBe(false);
  });
});

describe('Drawer (B-1522)', () => {
  // B-874 lama mengunci gelembung tooltip tombol tutup ("Tutup Panel
  // (Esc)") yang disembunyikan di layar kecil. B-1522 membuang
  // tooltip itu seluruhnya (keputusan Arpay: gelembungnya menimpa
  // judul drawer dan janji "(Esc)" gugur bersama fitur Escape), jadi
  // yang dikunci kini: hover tombol tutup tidak memunculkan gelembung
  // apa pun — di lebar mana pun.
  it('B-1522: tombol tutup tanpa tooltip — hover tidak memunculkan gelembung', async () => {
    renderDrawer(vi.fn());
    const tombolTutup = screen.getByRole('button', { name: 'Tutup panel' });
    fireEvent.mouseEnter(tombolTutup);
    fireEvent.mouseEnter(tombolTutup.parentElement!);
    // Beri kesempatan timer tunda tooltip lama (150ms) berjalan —
    // pada pohon lama gelembung pasti sudah muncul dalam rentang ini.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
