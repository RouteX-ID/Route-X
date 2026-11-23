import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Sapuan konstruksi timer salin (B-921) + gerbang visibilitas polling
// (B-922): konstruksi yang benar dibuktikan dari sumber — timer
// umpan-balik salin selalu clear-before-set (pola QuickStartGuide),
// dan polling halaman digerbang document.visibilityState (pola
// CircuitBreakersPanel). Perilaku ujung-ke-ujung dikunci spec
// perilaku di Login/APIKeyRevealModal/CredentialsTab/useGatewayStatus.
const baca = (rel: string) => readFileSync(join(process.cwd(), 'src', rel), 'utf8');

describe('salin-timer — clear-before-set di semua situs salin (B-921)', () => {
  it('situs status-tunggal memakai ref timer dengan clearTimeout sebelum setTimeout', () => {
    for (const rel of [
      'components/apikeys/APIKeyCard.tsx',
      'components/apikeys/APIKeyRevealModal.tsx',
      'components/egress/CloudProvisionDrawer.tsx',
      'pages/Login.tsx',
    ]) {
      const src = baca(rel);
      expect(src, rel).toContain('clearTimeout');
      expect(src, rel).toMatch(/TimerRef|timerRef|copyTimer/);
    }
  });

  it('GlobalErrorBoundary (kelas) membersihkan timer salin sebelum memasang yang baru', () => {
    const src = baca('components/common/GlobalErrorBoundary.tsx');
    expect(src).toContain('clearTimeout');
  });

  it('situs per-item tidak lagi menumpuk timer dalam larik tanpa pembersihan per-item', () => {
    for (const rel of [
      'components/providers/CredentialsTab.tsx',
      'components/providers/ModelsTab.tsx',
    ]) {
      const src = baca(rel);
      expect(src, rel).not.toContain('TimersRef.current.push');
      expect(src, rel).toContain('clearTimeout');
    }
    // CLIIntegrations: push tersisa hanya untuk umpan-balik apply
    // per-toolId (hapus per kunci, aman); situs salin kunci wajib
    // memakai timer tunggal clear-before-set.
    const cli = baca('pages/CLIIntegrations.tsx');
    expect(cli).not.toContain('push(setTimeout(() => setCopiedKey(null)');
    expect(cli).toContain('clearTimeout');
  });
});

describe('cleanup unmount timer salin (B-927)', () => {
  it('setiap situs status-tunggal membersihkan copyTimerRef pada cleanup unmount', () => {
    for (const rel of [
      'components/apikeys/APIKeyCard.tsx',
      'components/apikeys/APIKeyRevealModal.tsx',
      'components/egress/CloudProvisionDrawer.tsx',
      'pages/Login.tsx',
      'pages/CLIIntegrations.tsx',
    ]) {
      const src = baca(rel);
      expect(
        /return \(\) => \{[^}]*clearTimeout\(copyTimerRef\.current\)/s.test(src),
        rel,
      ).toBe(true);
    }
  });

  it('QuickStartGuide membersihkan KEDUA timer salinnya pada cleanup unmount', () => {
    const src = baca('components/dashboard/QuickStartGuide.tsx');
    expect(
      /return \(\) => \{[^}]*clearTimeout\(codeCopyTimerRef\.current\)[^}]*clearTimeout\(recipeCopyTimerRef\.current\)/s.test(
        src,
      ),
    ).toBe(true);
  });

  it('GlobalErrorBoundary (kelas) membersihkan timer salin di componentWillUnmount', () => {
    const src = baca('components/common/GlobalErrorBoundary.tsx');
    expect(src).toContain('componentWillUnmount');
    expect(
      /componentWillUnmount\(\)[^{]*\{[^}]*clearTimeout\(this\.copyTimer\)/s.test(src),
    ).toBe(true);
  });
});

describe('timer sukses apply CLI per kunci (B-928)', () => {
  it('CLIIntegrations memakai peta timer per toolId dengan clear per kunci', () => {
    const src = baca('pages/CLIIntegrations.tsx');
    // Konstruksi lama (larik push tanpa clear per kunci) sudah tidak ada.
    expect(src).not.toContain('feedbackTimersRef');
    expect(src).toContain('new Map<string, ReturnType<typeof setTimeout>>');
    expect(/applyTimersRef\.current\.get\(toolId\)/.test(src)).toBe(true);
    // Cleanup unmount membersihkan seluruh peta.
    expect(/applyTimersRef\.current\.forEach\(\(t\) => clearTimeout\(t\)\)/.test(src)).toBe(true);
  });
});

describe('gerbang visibilitas polling halaman (B-922)', () => {
  it('Dashboard dan Requests menggerbang interval pada visibilityState visible', () => {
    for (const rel of ['pages/Dashboard.tsx', 'pages/Requests.tsx']) {
      const src = baca(rel);
      expect(src, rel).toMatch(/visibilityState\s*===\s*'visible'/);
    }
  });
});
