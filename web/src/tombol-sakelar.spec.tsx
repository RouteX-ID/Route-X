import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CLIFilterToolbar } from './components/cli/CLIFilterToolbar';
import { bacaSumber as baca } from './test/mock-bersama';

// B-930: konstruksi B-917 (keadaan pilihan tunggal hanya dari warna)
// yang sama di 9 kelompok lain — 43 tombol runtime tanpa semantik
// keadaan. Setiap tombol pilihan di kelompok ini wajib membawa
// aria-pressed yang mengikuti keadaannya (pola B-876/B-917). Sensus
// sumber di bawah memeriksa PER BLOK TOMBOL (dari <button terdekat
// sebelum handler sampai akhir tag pembukanya), bukan sekadar per
// berkas, agar satu tombol terlewat tetap tertangkap.

// Blok tag pembuka <button ...> yang memuat potongan handler khas.
const blokTombol = (src: string, penanda: string): string[] => {
  const blok: string[] = [];
  let dari = 0;
  for (;;) {
    const i = src.indexOf(penanda, dari);
    if (i < 0) break;
    const awal = src.lastIndexOf('<button', i);
    const akhir = src.indexOf('>', i);
    if (awal >= 0 && akhir > i) blok.push(src.slice(awal, akhir + 1));
    dari = i + penanda.length;
  }
  return blok;
};

const kelompok: Array<{ berkas: string; penanda: string[]; atribut?: string }> = [
  // B-1639: entri CLIEnvBanner DIBUANG dari daftar ini — sakelar
  // konteks Server/Laptop di banner itu dihapus (Integrasi CLI murni
  // Server Host; konteks klien pindah ke halaman Client).
  { berkas: 'components/cli/CLIFilterToolbar.tsx', penanda: ["setMainTab('installed')", "setMainTab('all')"] },
  // B-1878: tab kode QuickStartGuide kini tab sejati (tabpanel berganti).
  { berkas: 'components/dashboard/QuickStartGuide.tsx', penanda: ['setActiveCodeTab(tab)'], atribut: 'aria-selected={' },
  // B-1876: tab drawer Cloud kini tab sejati (tabpanel berganti).
  { berkas: 'components/egress/CloudProvisionDrawer.tsx', penanda: ["setActiveTab('cloudflare')", "setActiveTab('deno')"], atribut: 'aria-selected={' },
  { berkas: 'components/providers/CredentialsTab.tsx', penanda: ["handleStrategyChange('round_robin')", "handleStrategyChange('priority')"] },
  { berkas: 'components/routing/CreateRuleDrawer.tsx', penanda: ["setMode('model_only')", "setMode('combo_routing')"] },
  { berkas: 'components/routing/EditRuleDrawer.tsx', penanda: ["setEditMode('model_only')", "setEditMode('combo_routing')"] },
  { berkas: 'components/settings/BackupTab.tsx', penanda: ["setExportFormat('sql.gz')", "setExportFormat('sql')"] },
  // B-1904 R7 tahap 2: tombol preset pindah ke PemilihPresetProvider.tsx.
  { berkas: 'components/providers/PemilihPresetProvider.tsx', penanda: ['pilihPreset(preset)', 'pilihPreset(null)'] },
  // B-952 → B-1878 (supersesi sadar): sub-tab autentikasi inline
  // CredentialsTab kini tab sejati; penanda memakai handler onClick
  // penuh agar tidak mengenai pemanggilan setter yang sama.
  { berkas: 'components/providers/FormTambahKredensial.tsx', penanda: ["onClick={() => setInlineAuthTab('apikey')}", "onClick={() => setInlineAuthTab('authlogin')}"], atribut: 'aria-selected={' },
  // B-965 (Putaran #16): kelompok breakdown Observability.
  { berkas: 'pages/Observability.tsx', penanda: ['onClick={() => setBreakdownBy(b)}'] },
  // B-966 (Putaran #16): tombol sakelar Live Polling Requests.
  // Refaktor UI/UX Des 2026: sakelar itu kini Toggle baku (role=
  // "switch" + aria-checked, dikunci uji di bawah); kelompok tombol
  // pilihan Permintaan yang tersisa adalah segmen filter status.
  { berkas: 'components/requests/RequestFilterBar.tsx', penanda: ['onClick={() => onTabChange(tab.id)}'] },
];

it('B-966 → Refaktor UI/UX Des 2026: segarkan otomatis Permintaan adalah Toggle (aria-checked)', () => {
  const src = baca('pages/Requests.tsx');
  expect(src).toContain('<Toggle');
  expect(src).toContain('checked={isLiveFeed}');
  expect(src).not.toContain('onClick={() => setIsLiveFeed(!isLiveFeed)}');
});

describe('tombol sakelar 9 kelompok — aria-pressed per tombol (B-930; diperluas B-952/B-965/B-966)', () => {
  for (const { berkas, penanda, atribut } of kelompok) {
    it(`${berkas}: setiap tombol pilihan membawa ${atribut ?? 'aria-pressed={'}`, () => {
      const src = baca(berkas);
      for (const p of penanda) {
        const blok = blokTombol(src, p);
        expect(blok.length, `${berkas} :: ${p}`).toBeGreaterThan(0);
        for (const b of blok) {
          expect(b, `${berkas} :: ${p}`).toContain(atribut ?? 'aria-pressed={');
        }
      }
    });
  }

  it('perilaku: Tab Utama CLI melaporkan keadaan tertekan yang benar', () => {
    render(
      <CLIFilterToolbar
        mainTab="installed"
        setMainTab={vi.fn()}
        installedCount={5}
        totalCount={11}
        searchQuery=""
        setSearchQuery={vi.fn()}
        selectedCategory="all"
        setSelectedCategory={vi.fn()}
        categories={['all']}
      />,
    );

    expect(screen.getByRole('button', { name: /CLI Terpasang/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Katalog Lengkap/ })).toHaveAttribute('aria-pressed', 'false');
  });
});
