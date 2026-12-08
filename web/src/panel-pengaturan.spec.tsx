import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRef } from 'react';
import { DomainTab } from './components/settings/DomainTab';
import { CacheTab } from './components/settings/CacheTab';
import { BackupTab } from './components/settings/BackupTab';
import { AdvancedSettingsTab } from './components/settings/AdvancedSettingsTab';
import type { DomainTabProps } from './components/settings/types';
import type { DomainConfig } from './types';

// Spec pengunci Batch Panel Pengaturan (B-1626, keputusan Arpay
// 22 Nov 2026: "Ya, Pengaturan sekalian dibungkus"): seksi formulir
// di SEMUA tab Pengaturan dibungkus panel tembus pandang baku yang
// sama dengan B-1623 — pasangan kelas `bg-bg-surface-1/40` +
// `border-border/60` + `rounded-xl p-3 sm:p-5` (perlakuan B-1614) —
// pada akar tab yang tetap dibatasi `max-w-[660px]` (lebar baca
// formulir tidak berubah). Padding mobile diperkecil p-4→p-3 oleh
// B-1633 (arahan Arpay: box samar terlalu besar di ponsel; desktop
// sm:p-5 tetap). Garis bawah judul seksi (border-b pada
// kepala) disingkirkan karena menjadi dobel terhadap border panel;
// divide-y antarbaris dan pemisah antar-blok di tengah panel
// dipertahankan. Kerangka halaman + tab bar (Settings.tsx) TIDAK
// ikut berpanel. Di main murni spec ini MERAH oleh asersi.

const baca = (rel: string) => readFileSync(join(process.cwd(), 'src', rel), 'utf-8');

function expectPanel(el: HTMLElement) {
  expect(el.classList.contains('bg-bg-surface-1/40')).toBe(true);
  expect(el.classList.contains('border-border/60')).toBe(true);
  expect(el.classList.contains('rounded-xl')).toBe(true);
}

const PANEL =
  'bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5';

// --- Mock untuk CacheTab (pola CacheTab.spec.tsx) ---
const mockStatsFn = vi.fn();
vi.mock('./api/client', async () => {
  const actual = await vi.importActual<typeof import('./api/client')>('./api/client');
  return {
    ...actual,
    api: {
      system: {
        cacheStats: () => mockStatsFn(),
        updateCacheSettings: vi.fn(async () => undefined),
        flushCache: vi.fn(async () => ({ deleted: 0, message: '' })),
      },
    },
  };
});
vi.mock('./context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    confirmModal: vi.fn(async () => true),
  }),
}));

// --- Fixture DomainTab (pola DomainTab.spec.tsx) ---
const propsDomain = (sebagian: Partial<DomainTabProps>): DomainTabProps => ({
  domainConfig: null,
  inputDomain: '',
  inputMode: 'letsencrypt',
  isDomainLoading: false,
  isDomainSaving: false,
  isDomainDeleting: false,
  domainFeedback: null,
  domainError: null,
  serverIP: '203.0.113.10',
  setInputDomain: vi.fn(),
  setInputMode: vi.fn(),
  onRefresh: vi.fn(),
  onSaveDomain: vi.fn((e: React.FormEvent) => e.preventDefault()),
  onDeleteDomain: vi.fn(),
  ...sebagian,
});

const CONFIG_AKTIF: DomainConfig = {
  domain: 'ai.contoh.id',
  mode: 'letsencrypt',
  status: 'active',
  public_url: 'https://ai.contoh.id',
  base_url: 'https://ai.contoh.id/v1',
  server_ip: '203.0.113.10',
  dns_matched: true,
};

// --- Fixture BackupTab (pola BackupTab.spec.tsx) ---
const propsBackup = {
  backupStatus: null,
  isBackupLoading: false,
  backupError: null,
  exportFormat: 'sql.gz' as const,
  selectedBackupFile: null,
  isRestoring: false,
  backupFeedback: null,
  fileInputRef: createRef<HTMLInputElement>(),
  setExportFormat: vi.fn(),
  onRefresh: vi.fn(),
  onFileChange: vi.fn(),
  onOpenRestoreModal: vi.fn(),
  onExport: vi.fn(),
  isExporting: false,
  onOpenResetModal: vi.fn(),
};

// --- Fixture AdvancedSettingsTab (pola fase31) ---
const propsLanjutan = {
  settings: [{ key: 'uji.b1626', value: 'nilai-uji', description: 'Baris uji B-1626' }],
  editValues: { 'uji.b1626': 'nilai-uji' },
  isLoading: false,
  savingKey: null,
  onRefresh: vi.fn(),
  onOpenCreateModal: vi.fn(),
  onEditChange: vi.fn(),
  onSaveSetting: vi.fn(),
  onDeleteSetting: vi.fn(),
};

describe('Panel Pengaturan B-1626 — render akar tab', () => {
  it('S-01 Domain: akar section berpanel + tetap max-w-[660px]; kepala melepas border-b', () => {
    const { container } = render(
      <DomainTab {...propsDomain({ domainConfig: CONFIG_AKTIF, inputDomain: 'ai.contoh.id' })} />,
    );
    const akar = container.firstElementChild as HTMLElement;
    expectPanel(akar);
    expect(akar.classList.contains('max-w-[660px]')).toBe(true);
    const kepala = akar.firstElementChild as HTMLElement;
    expect(kepala.classList.contains('border-b')).toBe(false);
    expect(kepala.classList.contains('pb-5')).toBe(false);
  });

  it('S-02 Cache: akar berpanel + tetap max-w-[660px]; kepala melepas border-b', async () => {
    mockStatsFn.mockResolvedValue({
      enabled: false,
      ttl_seconds: 3600,
      hits: 0,
      misses: 0,
      total_entries: 0,
    });
    const { container } = render(<CacheTab />);
    await waitFor(() => {
      expect(screen.getByText('Cache Respons Redis')).toBeInTheDocument();
    });
    const akar = container.firstElementChild as HTMLElement;
    expectPanel(akar);
    expect(akar.classList.contains('max-w-[660px]')).toBe(true);
    const kepala = akar.firstElementChild as HTMLElement;
    expect(kepala.classList.contains('border-b')).toBe(false);
    expect(kepala.classList.contains('pb-4')).toBe(false);
  });

  it('S-03 Backup: akar section berpanel + tetap max-w-[660px]; kepala melepas border-b', () => {
    const { container } = render(<BackupTab {...propsBackup} />);
    const akar = container.firstElementChild as HTMLElement;
    expectPanel(akar);
    expect(akar.classList.contains('max-w-[660px]')).toBe(true);
    const kepala = akar.firstElementChild as HTMLElement;
    expect(kepala.classList.contains('border-b')).toBe(false);
    expect(kepala.classList.contains('pb-5')).toBe(false);
  });

  it('S-04 Lanjutan: akar berpanel + max-w-[660px] + space-y-5 dipertahankan', () => {
    const { container } = render(<AdvancedSettingsTab {...propsLanjutan} />);
    const akar = container.firstElementChild as HTMLElement;
    expectPanel(akar);
    expect(akar.classList.contains('max-w-[660px]')).toBe(true);
    expect(akar.classList.contains('space-y-5')).toBe(true);
  });
});

describe('Panel Pengaturan B-1626 — pindai sumber', () => {
  const domain = baca('components/settings/DomainTab.tsx');
  const cache = baca('components/settings/CacheTab.tsx');
  const backup = baca('components/settings/BackupTab.tsx');
  const lanjutan = baca('components/settings/AdvancedSettingsTab.tsx');
  const halaman = baca('pages/Settings.tsx');

  it('keempat akar tab membawa rangkaian kelas panel baku persis', () => {
    expect(domain).toContain(`max-w-[660px] ${PANEL}`);
    expect(cache).toContain(`max-w-[660px] ${PANEL}`);
    expect(backup).toContain(`max-w-[660px] ${PANEL}`);
    expect(lanjutan).toContain(`space-y-5 max-w-[660px] ${PANEL}`);
  });

  it('garis bawah judul pada kepala Domain/Cache/Backup hilang', () => {
    expect(domain).not.toContain('pb-5 border-b border-border');
    expect(cache).not.toContain('pb-4 border-b border-border/60');
    expect(backup).not.toContain('pb-5 border-b border-border');
  });

  it('divide-y antarbaris di dalam seksi dipertahankan', () => {
    expect(domain).toContain('divide-y divide-border/60');
    expect(cache).toContain('divide-y divide-border/60');
    expect(lanjutan).toContain('divide-y divide-border/60');
  });

  it('kerangka halaman + tab bar Settings TIDAK ikut berpanel', () => {
    expect(halaman).not.toContain('bg-bg-surface-1/40');
  });
});

// PR-F6 — FE-28 (issue #49): tautan "Buka Integrasi CLI" memakai
// href="#/cli" yang jatuh ke Dasbor (tidak ada rute /cli di App.tsx).
// Tujuan yang benar adalah #/cli-integrations.
describe('Panel Pengaturan — tautan Integrasi CLI (FE-28, PR-F6)', () => {
  it('tautan "Buka Integrasi CLI" mengarah ke #/cli-integrations', () => {
    render(
      <AdvancedSettingsTab
        {...propsLanjutan}
        settings={[
          { key: 'cli:config:version', value: '1.2.0', description: 'CLI Subsystem Config' },
        ]}
        editValues={{ 'cli:config:version': '1.2.0' }}
      />,
    );
    const tautan = screen.getByRole('link', { name: /Buka Integrasi CLI/ });
    expect(tautan).toHaveAttribute('href', '#/cli-integrations');
  });
});
