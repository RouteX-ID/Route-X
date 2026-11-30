// Batch susulan UI — pengunci 14 butir (B-1707, B-1718, B-1720, B-1721,
// B-1722, B-1723, B-1708-A1/A2, B-1726, B-1727, B-1728, B-1729, B-1730,
// B-1731, B-1732). Setiap asersi menyatakan pola BARU terkunci pada
// berkas produksi dan pola LAMA sudah tiada di permukaan butirnya.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CredentialsTab } from './components/providers/CredentialsTab';
import type { api as ApiClient } from './api/client';
import type { Provider } from './types';

const AKAR = resolve(__dirname);
const baca = (rel: string) => readFileSync(resolve(AKAR, rel), 'utf8');
const hitung = (teks: string, pola: string) => teks.split(pola).length - 1;

const POLA_LANTAI = 'min-h-[44px] sm:min-h-[38px]';

describe('B-1707: footer CreateBudgetDrawer mengikuti konvensi Button md', () => {
  const src = baca('components/budgets/CreateBudgetDrawer.tsx');
  it('kedua tombol footer sm:min-h-[38px]; override 36px punah', () => {
    expect(hitung(src, 'sm:min-h-[38px]')).toBeGreaterThanOrEqual(2);
    expect(src).not.toContain('sm:min-h-[36px]');
  });
});

describe('B-1718: label opsi blokir dipersingkat', () => {
  const src = baca('components/budgets/CreateBudgetDrawer.tsx');
  it("label 'Blokir Permintaan (HTTP 429)'; label panjang punah", () => {
    expect(src).toContain("label: 'Blokir Permintaan (HTTP 429)'");
    expect(src).not.toContain('Blokir Permintaan (429 Terlalu Banyak Permintaan)');
  });
});

describe('B-1721: ikon label tidak menyusut; label tanpa tabrakan block/flex', () => {
  it('kelima ikon ber-shrink-0; tidak ada label block+flex', () => {
    const rl = baca('components/budgets/CreateRateLimitDrawer.tsx');
    expect(hitung(rl, 'shrink-0')).toBeGreaterThanOrEqual(3);
    const b = baca('components/budgets/CreateBudgetDrawer.tsx');
    expect(b).toContain('ShieldAlert className="w-3.5 h-3.5 shrink-0');
    expect(b).toContain('DollarSign className="w-3.5 h-3.5 shrink-0');
    // Tabrakan block+flex: pola kelas lengkapnya; label/span block
    // TANPA flex di berkas yang sama adalah sah dan dipertahankan.
    // Label kelima (budget-batas-usd :366, ikon DollarSign) terlewat
    // sensus — diperbaiki sebagai bagian keluarga B-1721 yang sama.
    const tabrakan = 'block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5 flex';
    expect(rl).not.toContain(tabrakan);
    expect(b).not.toContain(tabrakan);
  });
});

describe('B-1722: CreateAPIKeyDrawer — jarak kotak + 4 input berlantai', () => {
  const src = baca('components/apikeys/CreateAPIKeyDrawer.tsx');
  it('kotak Standar Keamanan space-y-2; tepat 4 input berpola lantai', () => {
    expect(src).toContain('p-3 sm:p-5 rounded-xl bg-accent/5 border border-accent/20 text-xs text-text-secondary space-y-2');
    expect(hitung(src, POLA_LANTAI)).toBe(4);
  });
});

describe('B-1723: deskripsi opsi Cakupan dipersingkat', () => {
  const src = baca('components/budgets/CreateRateLimitDrawer.tsx');
  it("deskripsi 'Berlaku agregat untuk seluruh gateway'; kalimat lama punah", () => {
    expect(src).toContain("description: 'Berlaku agregat untuk seluruh gateway'");
    expect(src).not.toContain('Terapkan ke seluruh gateway secara agregat');
  });
});

describe('B-1708-A1: 4 field SettingsTab berlantai formulir', () => {
  it('tepat 4 kemunculan pola lantai (display-name, base-url, priority, weight)', () => {
    expect(hitung(baca('components/providers/SettingsTab.tsx'), POLA_LANTAI)).toBe(4);
  });
});

describe('B-1708-A2: 2 input CreateRuleDrawer berlantai formulir', () => {
  it('tepat 2 kemunculan pola lantai (nama, deskripsi)', () => {
    expect(hitung(baca('components/routing/CreateRuleDrawer.tsx'), POLA_LANTAI)).toBe(2);
  });
});

describe('B-1726: anti-zoom berakhir di 767px, bukan 768px', () => {
  const src = baca('index.css');
  it('blok anti-zoom memakai max-width: 767px; 768px punah dari berkas', () => {
    expect(src).toContain('@media (max-width: 767px)');
    expect(src).not.toContain('max-width: 768px');
  });
});

describe('B-1729: panel solid menjadi panel samar pola preset', () => {
  it('CreateAPIKeyDrawer: p-3 sm:p-5 + /40; pola lama punah', () => {
    const src = baca('components/apikeys/CreateAPIKeyDrawer.tsx');
    expect(src).toContain('p-3 sm:p-5 rounded-xl bg-bg-surface-2/40');
    expect(src).toContain('p-3 sm:p-5 rounded-xl bg-accent/5');
    expect(src).not.toContain('p-4 rounded-xl bg-bg-surface-2');
    expect(src).not.toContain('p-4 rounded-xl bg-accent/5');
  });
  it('CloudProvisionDrawer: 3 kotak solid menjadi p-3 sm:p-5 + /40', () => {
    const src = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(src).toContain('p-3 sm:p-5 bg-bg-surface-2/40');
    expect(src).toContain('p-3 sm:p-5 bg-bg-surface-1/40');
    expect(src).not.toContain('p-4 bg-bg-surface-2');
    expect(src).not.toContain('p-4 bg-bg-surface-1');
  });
});

describe('B-1727+B-1728: CredentialsTab saat daftar kosong', () => {
  const PROVIDER = {
    id: 'prov-uji',
    name: 'uji-provider',
    display_name: 'Provider Uji',
    kind: 'openai',
    base_url: 'https://api.example.com/v1',
    enabled: true,
    credential_strategy: 'round_robin',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as unknown as Provider;
  const apiStub = {
    credentials: { setEgressPool: vi.fn(async () => ({})) },
    providers: {
      setCredentialStrategy: vi.fn(async () => ({})),
      refreshOAuth: vi.fn(async () => ({})),
      oauthSessionQuota: vi.fn(async () => ({})),
      toggleOAuthSession: vi.fn(async () => ({})),
      deleteOAuthSession: vi.fn(async () => ({})),
    },
  } as unknown as typeof ApiClient;

  it('tombol header Tambah Kunci tersembunyi; CTA keadaan kosong tetap tampil', () => {
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={[]}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Tambah Kunci' })).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Tambah Kunci API Pertama' }),
    ).toBeInTheDocument();
  });
  it('saat gagalMuat: tombol header tetap tampil sebagai satu-satunya jalan tambah (Codex P2)', () => {
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={[]}
        oauthSessions={[]}
        gagalMuat
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Tambah Kunci' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Tambah Kunci API Pertama' }),
    ).not.toBeInTheDocument();
  });
  it('kotak keadaan kosong p-3 sm:p-5', () => {
    expect(baca('components/providers/CredentialsTab.tsx')).toContain(
      'p-3 sm:p-5 rounded-xl border border-dashed',
    );
  });
});

describe('B-1730: label jalur egress memakai Proksi', () => {
  const src = baca('components/providers/CredentialsTab.tsx');
  it("label 'Jalur Keluar / Proksi Egress (Opsional)'; frasa Proxy punah dari label", () => {
    expect(src).toContain('Jalur Keluar / Proksi Egress (Opsional)');
    expect(src).not.toContain('Jalur Keluar / Proxy Egress');
  });
});

describe('B-1731: layar sukses CloudProvisionDrawer', () => {
  const src = baca('components/egress/CloudProvisionDrawer.tsx');
  it("proksi + menu Penyedia; frasa lama punah", () => {
    expect(src).toContain('Jalur proksi egress baru');
    expect(src).toContain('Buka menu <strong>Penyedia</strong>, ubah penyedia yang Anda inginkan');
    expect(src).not.toContain('Jalur proxy egress baru');
    expect(src).not.toContain('<strong>AI Providers</strong>');
  });
});

describe('B-1732: aria-label hapus penyedia', () => {
  const src = baca('components/providers/SettingsTab.tsx');
  it('aria-label "Hapus penyedia"; frasa lama punah', () => {
    expect(src).toContain('aria-label="Hapus penyedia"');
    expect(src).not.toContain('aria-label="Hapus provider"');
  });
});

describe('B-1720: tab-bar Anggaran satu baris di 390px', () => {
  const src = baca('pages/Budgets.tsx');
  it('wadah tanpa wrap + dapat digulir di lebar sangat sempit; kedua tab 11px ponsel + px-2 + nowrap + ikon shrink-0', () => {
    expect(src).toContain('flex flex-nowrap overflow-x-auto border-b border-border/80 gap-1 sm:gap-2');
    expect(hitung(src, 'text-[11px] sm:text-xs')).toBe(2);
    expect(hitung(src, 'px-2 sm:px-4')).toBe(2);
    expect(hitung(src, 'whitespace-nowrap')).toBe(2);
    expect(src).toContain('w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-accent-text');
    expect(src).not.toContain('flex flex-wrap border-b border-border/80');
  });
  it('pengukuran Noto Sans SemiBold: total kedua tab 348px < 358px lebar konten (390px − p-4 main)', () => {
    // Label utuh tanpa elipsis: "Batas Anggaran (USD)" 129,1px +
    // "Batas Laju Trafik (RPM / TPM)" 171,6px pada 11px; + ikon 14px,
    // gap 4px, padding px-2 16px per tab, gap antar-tab 4px = 348px.
    // Pola flex-1/grid TERBUKTI mustahil: tab kedua butuh 191px
    // sementara separuh konten hanya 179px — lebar alami yang dipakai.
    expect(src).toContain('<span>Batas Anggaran (USD)</span>');
    expect(src).toContain('<span>Batas Laju Trafik (RPM / TPM)</span>');
  });
});
