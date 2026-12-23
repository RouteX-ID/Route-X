import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QuickStartGuide } from './components/dashboard/QuickStartGuide';
import { CLIEnvBanner } from './components/cli/CLIEnvBanner';
import { ToastProvider } from './context/ToastContext';
import { bacaSumber as baca } from './test/mock-bersama';

// Paket A temuan audit live agy (persetujuan Arpay 24 Nov 2026):
// B-1657 (contoh kode Dasbor memakai origin aktif, bukan alamat
// mati), B-1661 (satu tombol "Pindai Ulang" di Integrasi CLI),
// B-1662 (teks Inggris + sejarah internal di Kesehatan Sistem,
// satu tombol primary Uji Langsung per halaman), B-1650
// (permukaan toolbar Kunci API samar), B-1663 (label bernama
// naik ke 11px). Spec ini mengunci perilaku lamanya hilang.

describe('B-1657 — contoh kode memakai origin aktif', () => {
  it('cuplikan cURL ter-render memakai window.location.origin, tanpa alamat mati', () => {
    render(
      <ToastProvider>
        <QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} />
      </ToastProvider>,
    );
    const pre = document.querySelector('pre');
    if (!pre) throw new Error('blok kode panduan tidak ditemukan');
    expect(pre.textContent).toContain(`${window.location.origin}/v1/chat/completions`);
    expect(pre.textContent).not.toContain('localhost:8080');
  });

  it('sumber QuickStartGuide bebas alamat mati', () => {
    expect(baca('components/dashboard/QuickStartGuide.tsx')).not.toContain('localhost:8080');
  });

  // Cakupan diperluas atas arahan review otomatis PR #14: keempat
  // tab kode + modal resep ikut diverifikasi ter-render, bukan
  // hanya tab bawaan cURL.
  it('keempat tab kode merender origin aktif', () => {
    render(
      <ToastProvider>
        <QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} />
      </ToastProvider>,
    );
    const asal = window.location.origin;
    for (const tab of ['Python SDK', 'TypeScript', 'Variabel Shell', 'cURL']) {
      fireEvent.click(screen.getByRole('tab', { name: tab }));
      const pre = document.querySelector('pre');
      if (!pre) throw new Error('blok kode tidak ditemukan');
      expect(pre.textContent).toContain(asal);
      expect(pre.textContent).not.toContain('localhost:8080');
    }
  });

  it('modal resep Asisten Kode merender endpoint origin aktif', () => {
    render(
      <ToastProvider>
        <QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Asisten Kode/ }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Endpoint OpenAI:');
    expect(dialog.textContent).toContain(`${window.location.origin}/v1`);
    expect(dialog.textContent).not.toContain('localhost:8080');
  });

  // Susulan review otomatis PR #14: string yang DISALIN tombol
  // "Salin Cuplikan" dirakit terpisah dari teks <pre> — uji
  // perilakunya lewat mock clipboard, bukan hanya tampilannya.
  it('teks yang disalin dari modal resep memakai origin aktif', async () => {
    const tulis = vi.fn(async (_teks: string) => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: tulis },
      configurable: true,
    });
    render(
      <ToastProvider>
        <QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Asisten Kode/ }));
    fireEvent.click(screen.getByRole('button', { name: /Salin Cuplikan/ }));
    await vi.waitFor(() => expect(tulis).toHaveBeenCalled());
    const teks = tulis.mock.calls[0][0];
    expect(teks).toContain(`OPENAI_BASE_URL="${window.location.origin}/v1"`);
    expect(teks).not.toContain('localhost:8080');
  });
});

describe('B-1661 — satu tombol Pindai Ulang', () => {
  it('banner CLI tidak lagi memuat tombol Pindai Ulang', () => {
    render(
      <CLIEnvBanner
        installedCount={3}
        totalCount={11}
        publicBaseURL="https://contoh.invalid"
        copiedKey={null}
        onCopy={vi.fn()}
        onOpenExportModal={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: /Pindai Ulang/ })).toBeNull();
    // Prop pemicu pindai ikut dibuang dari banner (sumber tidak lagi
    // mengenal onRefresh — satu-satunya pemicu tinggal di halaman).
    expect(baca('components/cli/CLIEnvBanner.tsx')).not.toContain('onRefresh');
  });
});

describe('B-1662 — Kesehatan Sistem bersih dari teks Inggris/sejarah internal', () => {
  // Refaktor UI/UX Des 2026: SystemHealthSection dipecah ke halaman
  // Kesehatan Sistem — penjaga membaca halaman + panel-panelnya.
  const sumber = () =>
    baca('pages/SystemHealth.tsx') +
    baca('components/health/PanelPemeriksaan.tsx') +
    baca('components/health/PanelPekerjaLatar.tsx');

  it('judul supervisor berbahasa Indonesia penuh', () => {
    expect(sumber()).not.toContain('Background Workers');
    expect(sumber()).toContain("t('kesehatan.pekerjaJudul')");
  });

  it('subjudul tanpa sejarah internal halaman lama', () => {
    expect(sumber()).not.toContain('Diagnostics tersendiri');
    expect(sumber()).not.toContain('supervisor worker');
    // Frasa subjudul lama (teks terlihat) hilang; kata "checklist"
    // di komentar kode internal bukan teks antarmuka.
    expect(sumber()).not.toContain('Checklist uji langsung');
    expect(sumber()).not.toContain('Checklist di bawah');
    expect(sumber()).toContain("t('kesehatan.pemeriksaanDeskripsi')");
  });

  it('tombol uji latensi halaman Observabilitas bukan primary', () => {
    // Refaktor UI/UX Des 2026: tombol pindah ke kepala Kesehatan Sistem.
    const obs = baca('pages/SystemHealth.tsx');
    const idx = obs.indexOf('handleUjiLatensi()');
    if (idx < 0) throw new Error('tombol uji latensi tidak ditemukan');
    const konteks = obs.slice(Math.max(0, idx - 400), idx);
    expect(konteks).toContain('variant="secondary"');
    expect(konteks).not.toContain('variant="primary"');
  });
});

describe('B-1650 + B-1663 — permukaan samar & label 11px', () => {
  it('toolbar Kunci API sebaris tanpa panel sendiri; daftarnya satu panel samar (tahap 4)', () => {
    const s = baca('components/client/DaftarKunciKlien.tsx');
    expect(s).toContain('flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2');
    expect(s).toContain('className={kelasPanelDaftar}');
    expect(baca('components/common/kelasDaftar.ts')).toContain('bg-bg-surface-1/40 border border-border/60 rounded-xl');
  });

  it('chip kategori checklist 11px', () => {
    // Refaktor UI/UX Des 2026: kategori kini teks senyap 11px
    // (text-label) tanpa chip berbingkai, di panel Pemeriksaan.
    const s = baca('components/health/PanelPemeriksaan.tsx');
    expect(s).not.toContain('text-[10px] px-1.5 py-0.5 rounded bg-bg-surface-2');
    // Kategori disembunyikan di ponsel (nama pemeriksaan butuh lebar).
    expect(s).toContain('<span className="hidden sm:inline text-label text-text-muted truncate">{t(check.categoryKunci)}</span>');
  });

  it('lencana domain 11px juga di ponsel', () => {
    const domain = baca('components/settings/DomainTab.tsx');
    expect(domain).not.toContain('text-[10px] sm:text-label');
    expect(domain).toContain('text-label font-semibold text-emerald-400');
  });

  it('seluruh sub-label & label laci Log Audit 11px', () => {
    expect(baca('pages/AuditLogs.tsx')).not.toContain('text-[10px]');
  });
});
