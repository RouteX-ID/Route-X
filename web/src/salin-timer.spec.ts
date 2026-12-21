import { describe, expect, it } from 'vitest';
import { bacaSumber as baca } from './test/mock-bersama';

// Sapuan konstruksi timer salin (B-921) + gerbang visibilitas polling
// (B-922): konstruksi yang benar dibuktikan dari sumber — timer
// umpan-balik salin selalu clear-before-set (pola QuickStartGuide),
// dan polling halaman digerbang document.visibilityState (pola
// CircuitBreakersPanel). Perilaku ujung-ke-ujung dikunci spec
// perilaku di Login/APIKeyRevealModal/CredentialsTab/useGatewayStatus.

describe('salin-timer — clear-before-set di semua situs salin (B-921)', () => {
  it('situs status-tunggal memakai hook useStatusSalin bersama (B-1904 R2)', () => {
    // Definisi clear-before-set tinggal di lib/useStatusSalin;
    // perilaku timernya dikunci lib/useStatusSalin.spec.ts.
    const hook = baca('lib/useStatusSalin.ts');
    expect(hook).toContain('clearTimeout');
    expect(hook).toMatch(/copyTimerRef/);
    for (const rel of [
      'components/apikeys/APIKeyCard.tsx',
      'components/apikeys/APIKeyRevealModal.tsx',
      'components/egress/CloudProvisionDrawer.tsx',
      'pages/Login.tsx',
    ]) {
      const src = baca(rel);
      expect(src, rel).toMatch(/\buseStatusSalin(?:<[^>]+>)?\s*\(/);
      expect(src, rel).not.toContain('copyTimerRef');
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
      // B-1904 R2: timer tunggalnya kini di hook bersama.
      expect(src, rel).toMatch(/\buseStatusSalin(?:<[^>]+>)?\s*\(/);
      expect(src, rel).not.toContain('copyTimerRef');
    }
    // B-1904 R7 tahap 1: form inline di anak — negatif timer tetap
    // menjangkau anak (positif useStatusSalin tetap milik induk).
    const anak = baca('components/providers/FormTambahKredensial.tsx');
    expect(anak).not.toContain('TimersRef.current.push');
    expect(anak).not.toContain('copyTimerRef');
    // B-1904 R7 tahap 2: pool OAuth di anak KartuSesiOAuth — negatif
    // timer yang sama menjangkau anak itu.
    const anakOAuth = baca('components/providers/KartuSesiOAuth.tsx');
    expect(anakOAuth).not.toContain('TimersRef.current.push');
    expect(anakOAuth).not.toContain('copyTimerRef');
    // B-1904 R7 tahap 3: pool kredensial standar di anak
    // PoolKredensialStandar (situs salin kunci bertopeng) — negatif
    // timer yang sama menjangkau anak itu.
    const anakPool = baca('components/providers/PoolKredensialStandar.tsx');
    expect(anakPool).not.toContain('TimersRef.current.push');
    expect(anakPool).not.toContain('copyTimerRef');
    // CLIIntegrations: push tersisa hanya untuk umpan-balik apply
    // per-toolId (hapus per kunci, aman); situs salin kunci wajib
    // memakai timer tunggal clear-before-set.
    const cli = baca('pages/CLIIntegrations.tsx');
    expect(cli).not.toContain('push(setTimeout(() => setCopiedKey(null)');
    expect(cli).toMatch(/\buseStatusSalin(?:<[^>]+>)?\s*\(/);
    expect(cli).not.toContain('copyTimerRef');
  });
});

describe('cleanup unmount timer salin (B-927)', () => {
  it('situs salin memakai hook bersama tanpa timer lokal (B-1904 R2)', () => {
    for (const rel of [
      'components/apikeys/APIKeyCard.tsx',
      'components/apikeys/APIKeyRevealModal.tsx',
      'components/egress/CloudProvisionDrawer.tsx',
      'pages/Login.tsx',
      'pages/CLIIntegrations.tsx',
      // B-1904 R7 Client tahap 4: situs salin Client pindah ke hook kelola.
      'lib/useKelolaKunciKlien.ts',
    ]) {
      const src = baca(rel);
      expect(src, rel).toMatch(/\buseStatusSalin(?:<[^>]+>)?\s*\(/);
      expect(src, rel).not.toContain('copyTimerRef');
    }
  });

  it('QuickStartGuide memakai DUA instans hook (kode + resep), tanpa timer lokal', () => {
    const src = baca('components/dashboard/QuickStartGuide.tsx');
    expect(src.match(/useStatusSalin</g)).toHaveLength(2); // butir 12: terikat tab/resep
    expect(src).not.toContain('CopyTimerRef');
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
