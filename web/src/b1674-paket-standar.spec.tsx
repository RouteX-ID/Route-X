// B-1674 — spec pengunci Paket Sisa Standar Terukur (sisa tinjauan
// ulang agy atas PR #21 + Verifikasi Live-nya, terverifikasi induk
// ke kode main e4e4d189). Setiap asersi menyatakan perilaku LAMA
// sudah tiada dan perilaku BARU terkunci pada berkas produksi.
// Keluarga padding blok di berkas LAIN yang tidak dinamai paket ini
// tercatat terpisah di B-1675 — sensus di sini sengaja dibatasi
// pada primitif bersama + berkas yang disentuh paket ini.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Drawer } from './components/common/Drawer';
import { Modal } from './components/common/Modal';
import { ToastProvider, useToast } from './context/ToastContext';

function PemicuToast() {
  const { toast } = useToast();
  return (
    <button type="button" onClick={() => toast.success('Tersalin', 'Berhasil')}>
      Picu Toast
    </button>
  );
}

const AKAR = resolve(__dirname);
const baca = (rel: string) => readFileSync(resolve(AKAR, rel), 'utf8');

describe('B-1674: Login — tombol utama & padding kartu', () => {
  // B-1849: kartu masuk memakai padding panel 12/20 (dulu padding
  // dialog 16/24).
  it('tombol "Masuk ke Konsol" berlantai 44px di ponsel; kartu berpading panel 12/20 (B-1849)', () => {
    const s = baca('pages/Login.tsx');
    expect(s).toContain('min-h-[44px] font-medium');
    expect(s).not.toContain('min-h-[42px]');
    expect(s).toContain('shadow-lg p-3 sm:p-5 flex flex-col');
    expect(s).not.toContain('shadow-lg p-6 sm:p-8');
  });
});

describe('B-1674: primitif Drawer & Modal — header/footer pada grid 4px', () => {
  it('Drawer.tsx: tanpa py-3.5; basis safe-area mengikuti padding baku 1rem', () => {
    const s = baca('components/common/Drawer.tsx');
    expect(s).not.toContain('py-3.5');
    expect(s).toContain('px-4 py-4 sm:px-6 sm:py-4');
    expect(s).toContain('max(1rem,env(safe-area-inset-bottom,0px))');
    expect(s).not.toContain('max(0.875rem,env(safe-area-inset-bottom,0px))');
  });

  it('Modal.tsx: pola kembar Drawer ikut selaras', () => {
    const s = baca('components/common/Modal.tsx');
    expect(s).not.toContain('py-3.5');
    expect(s).toContain('px-4 py-4 sm:px-6 sm:py-4');
    expect(s).toContain('max(1rem,env(safe-area-inset-bottom,0px))');
  });

  it('render Drawer: header & footer terpasang memakai py-4', () => {
    render(
      <Drawer isOpen onClose={() => undefined} title="Uji B-1674" footer={<button type="button">Aksi</button>}>
        <p>Isi</p>
      </Drawer>,
    );
    const naik = (el: Element, frag: string): Element | null => {
      let cur: Element | null = el;
      for (let i = 0; i < 6 && cur; i += 1) {
        if (cur.className.includes(frag)) return cur;
        cur = cur.parentElement;
      }
      return null;
    };
    const barJudul = naik(screen.getByText('Uji B-1674'), 'border-b');
    expect(barJudul?.className).toContain('py-4');
    const aksi = screen.getByRole('button', { name: 'Aksi' });
    const barKaki = naik(aksi, 'border-t');
    expect(barKaki?.className).toContain('py-4');
    expect(barKaki?.className).not.toContain('py-3.5');
  });

  it('render Modal: header memakai py-4', () => {
    render(
      <Modal isOpen onClose={() => undefined} title="Modal B-1674">
        <p>Isi modal</p>
      </Modal>,
    );
    let bar: Element | null = screen.getByText('Modal B-1674');
    for (let i = 0; i < 6 && bar && !bar.className.includes('border-b'); i += 1) {
      bar = bar.parentElement;
    }
    expect(bar?.className).toContain('py-4');
  });
});

describe('B-1674: padding blok luar-grid pada permukaan bernama', () => {
  it('CommandPalette (layout): header py-4, footer py-3', () => {
    const s = baca('components/layout/CommandPalette.tsx');
    expect(s).toContain('gap-3 px-4 py-4 border-b border-border');
    expect(s).toContain('px-4 py-3 border-t border-border');
    expect(s).not.toContain('py-3.5');
    expect(s).not.toContain('px-4 py-2.5');
  });

  it('CloudProvisionDrawer: kedua kotak info p-4', () => {
    const s = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(s).not.toContain('p-3.5');
    expect(s).toContain('p-4 bg-amber-500/10');
    expect(s).toContain('p-4 bg-accent/10');
  });

  it('CreateProviderModal: blok bernama p-3 sm:p-5; tab auth berlantai 44px di ponsel', () => {
    // B-1904 R7 tahap 1: tab autentikasi pindah ke
    // TabAutentikasiProvider.tsx — penjaga membaca induk + anak,
    // assertion sama (negatif tetap menjangkau keduanya).
    // Tahap 3 menambah FieldRegistrasiProvider.tsx ke gabungan.
    const s = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/TabAutentikasiProvider.tsx') + baca('components/providers/PemilihPresetProvider.tsx') + baca('components/providers/FieldRegistrasiProvider.tsx');
    // Ronde 3 PR #57 (temuan UI #1 Neon DELTA): kotak info aksen +
    // kotak lanjutan + kartu ringkas preset mengikuti baris 3
    // standar (panel/kartu samar p-3 sm:p-5) — kunci lama B-1674
    // yang mempertahankan p-4 untuk kedua kotak itu GUGUR: p-4
    // (16px di kedua lebar) menyimpang dari putusan pemilik tanpa
    // tercatat sebagai penyimpangan sadar di standar.
    expect(s).not.toContain('p-4 rounded-xl border border-accent/40');
    expect(s).toContain('p-3 sm:p-5 rounded-xl border border-accent/40');
    expect(s).not.toContain('mt-3 p-4 rounded-xl');
    expect(s).toContain('mt-3 p-3 sm:p-5 rounded-xl');
    expect(s).toContain('p-3 sm:p-5 rounded-xl border flex items-center justify-between');
    // Ronde 4 PR #57 (temuan kode #1 + UI #1 Neon DELTA): BANNER MODE 2
    // ikut selaras — p-2.5 (10px, di luar skala token) + rounded-lg +
    // permukaan solid + tombol 32px gugur; baris header kedua banner
    // membungkus (flex-wrap) agar judul tak terpotong di ponsel
    // (temuan UI #2: clientWidth 107 vs scrollWidth 261).
    expect(s).not.toContain('p-2.5 rounded-lg bg-bg-surface-2 border border-border flex items-center justify-between');
    expect(s).toContain('p-3 sm:p-5 rounded-xl bg-bg-surface-2/40 border border-border flex flex-wrap items-center justify-between gap-2 text-xs');
    // Ronde 5 PR #57 (temuan baru Neon DELTA): pengunci flex-wrap MODE 1
    // WAJIB dibatasi atribut className="..." — string tanpa batas itu
    // adalah substring kelas MODE 2 di atas dan tetap lulus bila
    // flex-wrap dihapus dari baris header MODE 1 (CreateProviderModal:760).
    expect(s).toContain('className="flex flex-wrap items-center justify-between gap-2"');
    expect(s).not.toContain('min-h-[32px]');
    expect(s).toContain('flex items-center gap-1 shrink-0 cursor-pointer min-h-[44px] sm:min-h-[36px]');
    // Ronde 7 PR #53 (temuan UI-2 Neon ronde 3): kotak tab autentikasi
    // adalah panel konten sehingga mengikuti skala panel 12px ponsel /
    // 20px desktop (p-3 sm:p-5) — bukan p-4. Preseden: B-1706/B-1716
    // mengunci p-3 sm:p-5 untuk panel preset di drawer sekerabat.
    expect(s).toContain('bg-bg-surface-2/60 p-3 sm:p-5 space-y-3');
    // Putaran 2: CTA primer tab OAuth ikut berlantai 44px di ponsel.
    expect(s).toContain('transition-opacity min-h-[44px] sm:min-h-[38px]');
    expect(s).not.toContain('transition-opacity min-h-[38px]');
    // Putaran 3: input teks satu baris modal ini berlantai 44px
    // (textarea tempel OAuth dikecualikan — bukan input satu baris).
    expect(s).not.toContain('w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav');
    expect(s).toContain('w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav');
    expect(s).toContain('w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface border border-border rounded-nav');
    // B-1862 (9 Des 2026): input kunci cepat naik ke pr-14 ponsel /
    // pr-10 desktop — tombol mata 44px + right-3 butuh 56px agar
    // ikon 16px tidak menutupi 2px tepi kanan teks (pr-10 lama).
    expect(s).toContain('w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] pr-14 sm:pr-10 bg-bg-surface border border-border rounded-lg');
    // Putaran 4: tab auth simetris py-1; wadah Base URL hanya melebar di sm+.
    expect(s).not.toContain('pb-1 font-medium');
    expect(s).toContain('<div className="sm:col-span-2">');
    // Putaran 5: label Base URL mb-1 sejajar label internal Select sebarisnya.
    expect(s).toContain('mb-1" htmlFor="provider-base-url"');
    expect(s).not.toContain('gap-1.5 min-h-[38px] px-2');
    expect(s).toContain('min-h-[44px] sm:min-h-[38px] px-2 rounded-t');
  });

  it('SystemHealthSection: baris periksa kesehatan py-3', () => {
    // Refaktor UI/UX Des 2026: daftar periksa pindah ke panel
    // Pemeriksaan dan dipadatkan ke rentang baris Calm Console —
    // 44px ponsel / 34px desktop, bukan py-3/py-3.5 (56px) lama.
    const s = baca('components/health/PanelPemeriksaan.tsx');
    expect(s).toContain('py-2.5 sm:py-1.5 min-h-[44px] sm:min-h-[34px]');
    expect(s).not.toContain('py-3.5 flex flex-col');
  });

  it('CLIEnvBanner: kotak perintah p-3', () => {
    const s = baca('components/cli/CLIEnvBanner.tsx');
    expect(s).toContain('border-border/60 p-3 rounded-lg');
    expect(s).not.toContain('border-border/60 p-2.5 rounded-lg');
  });

  it('DomainTab: baris DNS py-3', () => {
    const s = baca('components/settings/DomainTab.tsx');
    expect(s).toContain('justify-between gap-4 py-3');
    expect(s).not.toContain('justify-between gap-4 py-2.5');
  });

  it('ModelsTab: baris model px-3 di ponsel', () => {
    const s = baca('components/providers/ModelsTab.tsx');
    expect(s).toContain('px-3 py-2 sm:p-3 rounded-xl');
    expect(s).not.toContain('px-2.5 py-2 sm:p-3');
  });

  it('EgressPoolCard: strip ringkasan py-3', () => {
    const s = baca('components/egress/EgressPoolCard.tsx');
    // Audit UI/UX Des 2026: baris menjadi panel entitas — padding
    // panel standar 12px ponsel / 20px desktop menggantikan py-3.
    expect(s).toContain('gap-y-2 p-3 sm:p-5');
    expect(s).not.toContain('gap-y-2 py-3.5');
  });
});

describe('B-1674: lantai target sentuh kontrol utama & padat', () => {
  it('tab drawer Provider berlantai 44px di ponsel (3 tab)', () => {
    const s = baca('components/providers/DrawerProvider.tsx');
    const hitung = s.split('min-h-[44px] sm:min-h-[38px] rounded-lg').length - 1;
    expect(hitung).toBe(3);
  });

  it('ubin egress SettingsTab (Direct + pool) berlantai 44px', () => {
    const s = baca('components/providers/SettingsTab.tsx');
    // B-1836 (8 Des 2026): kartu Direct naik dari px-2.5 py-2 ke p-3;
    // Neon ronde 1 PR #77: ubin pool saudara diseragamkan ke p-3 juga.
    // Lantai 44px keduanya tetap; hitungan kini 2 ubin p-3.
    const hitung = s.split('p-3 min-h-[44px] rounded-lg').length - 1;
    expect(hitung).toBe(2);
    expect(s).not.toContain('px-2.5 py-2 min-h-[44px] rounded-lg');
  });

  it('RuleCard: tiga tombol kaki kartu berlantai 44px di ponsel', () => {
    const s = baca('components/routing/RuleCard.tsx');
    // Audit tahap 3: lantai desktop hanya pointer-fine (kelas refactor).
    const hitung = s.split('min-h-[44px] sm:pointer-fine:min-h-[34px]').length - 1;
    expect(hitung).toBe(3);
    expect(s).not.toContain('min-h-[38px] sm:pointer-fine:min-h-[34px]');
  });

  it('tombol tutup Toast berlantai padat 28px', () => {
    const s = baca('context/ToastContext.tsx');
    expect(s).toContain('min-w-[28px] min-h-[28px] inline-flex items-center justify-center');
  });

  it('render Toast: tombol tutup terpasang membawa kelas lantai 28px', () => {
    render(
      <ToastProvider>
        <PemicuToast />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Picu Toast' }));
    const tutup = screen.getByRole('button', { name: 'Tutup notifikasi' });
    expect(tutup.className).toContain('min-w-[28px]');
    expect(tutup.className).toContain('min-h-[28px]');
  });

  it('Client: aksi kartu + mode wizard berlantai 44px di ponsel; input label perangkat 44px', () => {
    // B-1904 R7 Client tahap 4: penjaga membaca halaman + hook kelola
    // (negatif kelas lama menjangkau keduanya, hitungan sama).
    const s = baca('pages/Client.tsx') + baca('lib/useKelolaKunciKlien.ts');
    const wizard = baca('components/client/SeksiHubungkanPerangkat.tsx');
    // Konsolidasi Client: aksi kartu pindah ke APIKeyCard — enam
    // tombol aksinya (Cakupan, Paket Penyiapan, Ubah,
    // Aktifkan/Nonaktifkan, Rotasi, Hapus) berlantai 44px di
    // ponsel lewat kelas bersama min-h-[44px] sm:min-h-0.
    const kartuSrc = baca('components/apikeys/APIKeyCard.tsx');
    // Sapuan backlog 7 Des 2026 (B-1801): tombol Paket Penyiapan
    // menyisipkan whitespace-nowrap di antara token kelasnya — lantai
    // 44px-nya tidak berubah, hanya ejaannya. Hitung kedua varian;
    // total enam tombol aksi tetap terjaga.
    const kartu =
      kartuSrc.split('min-h-[44px] sm:min-h-0 text-xs').length - 1 +
      kartuSrc.split('min-h-[44px] sm:min-h-0 whitespace-nowrap text-xs').length - 1;
    expect(kartu).toBe(6);
    const mode = (s + wizard).split('text-xs px-3 min-h-[44px] sm:min-h-[36px] rounded-lg').length - 1;
    expect(mode).toBe(2);
    expect(s).not.toContain('gap-1.5 min-h-[36px]"');
    expect(wizard).not.toContain('gap-1.5 min-h-[36px]"');
    expect(s).not.toContain('px-3 min-h-[36px] rounded-lg');
    expect(wizard).not.toContain('px-3 min-h-[36px] rounded-lg');
    // B-1904 R7 Client tahap 1: modal Ubah pindah ke
    // ModalUbahKlien — hitungan gabungan halaman + anak tetap,
    // negatif dicek di keduanya.
    const anak = baca('components/client/ModalUbahKlien.tsx');
    const gabungan = s + anak + wizard;
    expect(gabungan).toContain('px-3 py-2 min-h-[44px] text-sm');
    // Putaran 2: SELURUH input formulir Client (wizard dua mode +
    // modal Ubah Klien) berlantai 44px — 7 titik berpola sama.
    const input = gabungan.split('rounded-md px-3 py-2 min-h-[44px] text-sm').length - 1;
    expect(input).toBe(1);
    // Putaran 5: 6 input satu baris Client memakai sm:min-h-[38px]
    // agar sejajar tombol/Select 38px di desktop; textarea tetap 44px.
    const inputSm = gabungan.split('rounded-md px-3 py-2 min-h-[44px] sm:min-h-[38px] text-sm').length - 1;
    expect(inputSm).toBe(6);
    expect(s).not.toContain('rounded-md px-3 py-2 text-sm');
    expect(anak).not.toContain('rounded-md px-3 py-2 text-sm');
    expect(wizard).not.toContain('rounded-md px-3 py-2 text-sm');
  });

  it('tautan logo Sidebar setinggi + selebar sentuh 44px; header menyusut saat ciut', () => {
    const s = baca('components/layout/Sidebar.tsx');
    expect(s).toContain('rounded-md p-1 min-w-[44px] min-h-[44px]');
    // Bilah ciut 64px: header terpusat px-2 agar tombol 44px duduk
    // tepat di sumbu ikon navigasi; -m-1 hanya saat melebar.
    expect(s).toContain("efektifCiut ? 'justify-center px-2' : 'justify-between px-4'");
    expect(s).toContain("efektifCiut ? '' : '-m-1'");
    expect(s).not.toContain('px-3.5 border-b border-border justify-between');
    // Putaran 2: tombol keluar mode ciut berlantai padat 28px.
    expect(s).toContain('min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-text-secondary hover:text-rose-400');
    expect(s).toContain('hover:bg-bg-surface-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent');
  });

  it('Login: celah brand + kartu setup awal pada grid 4px', () => {
    const s = baca('pages/Login.tsx');
    expect(s).toContain('flex items-center gap-3 mb-6');
    expect(s).not.toContain('gap-3.5');
    expect(s).toContain('mb-5 p-4 rounded-xl bg-bg-surface-1/90');
    expect(s).toContain('border-accent/30 space-y-3');
    expect(s).not.toContain('p-3.5');
  });

  it('SettingsTab: tombol hapus provider menyamai pola lantai hapus model', () => {
    const s = baca('components/providers/SettingsTab.tsx');
    expect(s).toContain('min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] inline-flex items-center justify-center rounded-md bg-red-500/15');
  });

  it('CloudProvisionDrawer: kedua tab berlantai 44px ponsel / 38px desktop', () => {
    const s = baca('components/egress/CloudProvisionDrawer.tsx');
    // B-1871 (review Neon PR #101): padding ponsel px-2 agar kedua tab muat
    // 297px < konten drawer 334px di viewport 390; desktop px-3 tetap.
    const hitung = s.split('py-2 px-2 sm:px-3 min-h-[44px] sm:min-h-[38px] text-xs font-semibold').length - 1;
    expect(hitung).toBe(2);
    // Putaran 4: 7 input formulir drawer ini berlantai 44px ponsel / 38px desktop.
    expect(s).not.toContain('className="w-full px-3 py-2 bg-bg-surface-2');
    expect(s).not.toContain('className="w-full px-3 py-2 pr-10 bg-bg-surface-2');
    expect(s).toContain('className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2');
  });
});
