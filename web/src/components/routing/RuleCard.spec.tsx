import { describe, it, expect, vi, afterEach } from 'vitest';
import { aturBahasaAktif } from '../../lib/bahasa/inti';
import { render, screen } from '@testing-library/react';
import { RuleCard } from './RuleCard';
import type { Provider, RoutingRule } from '../../types';

// B-1517 O-5: renderStrategyVisual di RuleCard menjatuhkan semua
// strategi di luar cabang yang dikenal ke label "Round Robin" —
// label konkret yang SALAH untuk strategi tak dikenal. Fallback
// yang jujur menampilkan nama strategi mentahnya.
const buatRule = (strategy: string): RoutingRule => ({
  id: 'r-1',
  name: 'Aturan Uji',
  priority: 1,
  match_capabilities: [],
  strategy,
  max_attempts: 3,
  backoff_ms: 100,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 1,
  enabled: true,
  created_at: '',
  updated_at: '',
  providers: [],
});

const renderKartu = (strategy: string) =>
  render(
    <RuleCard
      rule={buatRule(strategy)}
      models={[]}
      providers={[]}
      onEdit={vi.fn()}
      onConfigureProviders={vi.fn()}
      onToggle={vi.fn()}
      onDelete={vi.fn()}
    />,
  );

describe('RuleCard deskripsi auto Failover dua awalan (B-1677 putaran 3)', () => {
  const renderDeskripsi = (description: string) =>
    render(
      <RuleCard
        rule={{ ...buatRule('priority'), description }}
        models={[]}
        providers={[]}
        onEdit={vi.fn()}
        onConfigureProviders={vi.fn()}
        onToggle={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

  it('deskripsi auto BARU berawalan "Failover multi-penyedia" disembunyikan', () => {
    renderDeskripsi('Failover multi-penyedia: utamakan penyedia A, cadangan B.');
    expect(
      screen.queryByText('Failover multi-penyedia: utamakan penyedia A, cadangan B.'),
    ).not.toBeInTheDocument();
  });

  it('deskripsi auto LAMA berawalan "Failover multi-provider" tetap disembunyikan (aturan lama di basis data)', () => {
    renderDeskripsi('Failover multi-provider: utamakan penyedia A, cadangan B.');
    expect(
      screen.queryByText('Failover multi-provider: utamakan penyedia A, cadangan B.'),
    ).not.toBeInTheDocument();
  });

  it('deskripsi kustom asli tetap tampil sebagai kotak deskripsi', () => {
    renderDeskripsi('Catatan khusus operator untuk aturan ini.');
    expect(screen.getByText('Catatan khusus operator untuk aturan ini.')).toBeInTheDocument();
  });
});

// FE-26 (issue #49): cabang model_only dulu menulis literal
// "1 Percobaan Langsung" dan hanya menyebut penyedia pertama —
// kartu memalsukan konfigurasi aturan yang max_attempts-nya
// bukan 1 atau yang terikat ke banyak penyedia.
describe('RuleCard model_only menampilkan konfigurasi sebenarnya (FE-26)', () => {
  const PENYEDIA = [
    { id: 'p-a', name: 'prov-a', display_name: 'Penyedia A' },
    { id: 'p-b', name: 'prov-b', display_name: 'Penyedia B' },
  ] as unknown as Provider[];

  const ruleModelOnly = (partial: Partial<RoutingRule>): RoutingRule => ({
    ...buatRule('priority'),
    description: '[model_only] aturan uji',
    max_attempts: 3,
    ...partial,
  });

  const renderModelOnly = (rule: RoutingRule) =>
    render(
      <RuleCard
        rule={rule}
        models={[]}
        providers={PENYEDIA}
        onEdit={vi.fn()}
        onConfigureProviders={vi.fn()}
        onToggle={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

  it('menampilkan rule.max_attempts, bukan literal 1', () => {
    renderModelOnly(ruleModelOnly({ providers: [] }));
    expect(screen.getByText('3 Percobaan')).toBeInTheDocument();
    expect(screen.queryByText(/1 Percobaan/)).not.toBeInTheDocument();
  });

  it('menyebut penyedia pertama + ringkasan "+N lainnya" untuk ikatan banyak penyedia', () => {
    renderModelOnly(
      ruleModelOnly({
        providers: [
          { provider_id: 'p-a', position: 0 },
          { provider_id: 'p-b', position: 1 },
        ],
      }),
    );
    const baris = screen.getByText(/Penyedia A \+1 lainnya/);
    expect(baris).toBeInTheDocument();
    // Ronde 2 PR #62: tooltip memuat daftar lengkap nama penyedia.
    expect(baris).toHaveAttribute('title', 'Penyedia A, Penyedia B');
  });

  it('satu penyedia tampil namanya saja tanpa ringkasan', () => {
    renderModelOnly(ruleModelOnly({ providers: [{ provider_id: 'p-b', position: 0 }] }));
    expect(screen.getByText('Penyedia B')).toBeInTheDocument();
    expect(screen.queryByText(/lainnya/)).not.toBeInTheDocument();
  });

  it('tanpa ikatan tetap "Semua Penyedia (Bawaan)"', () => {
    renderModelOnly(ruleModelOnly({ providers: [] }));
    expect(screen.getByText('Semua Penyedia (Bawaan)')).toBeInTheDocument();
  });
});

// FE-37 (issue #49): backend selalu menolak ikatan penyedia pada
// aturan Combo (400) — tombol "Penyedia" di kartu Combo tanpa
// ikatan adalah aksi pasti-gagal dan disembunyikan; kartu Combo
// warisan yang masih berikatan tetap menampilkannya agar ikatan
// bisa dilepas.
describe('RuleCard tombol Penyedia pada kartu Combo (FE-37)', () => {
  const ruleCombo = (partial: Partial<RoutingRule>): RoutingRule => ({
    ...buatRule('priority'),
    pipeline: { strategy: 'priority', attempts: 3, models: ['gpt-5', 'gemini-2-5-pro'] },
    ...partial,
  });

  const renderKartuUmum = (rule: RoutingRule) =>
    render(
      <RuleCard
        rule={rule}
        models={[]}
        providers={[]}
        onEdit={vi.fn()}
        onConfigureProviders={vi.fn()}
        onToggle={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

  it('Combo tanpa ikatan penyedia → tombol Penyedia TIDAK dirender', () => {
    renderKartuUmum(ruleCombo({ providers: [] }));
    expect(
      screen.queryByRole('button', { name: /Kelola penyedia untuk aturan/ }),
    ).not.toBeInTheDocument();
  });

  it('Combo warisan yang masih berikatan → tombol Penyedia tetap dirender', () => {
    renderKartuUmum(ruleCombo({ providers: [{ provider_id: 'p-a', position: 0 }] }));
    expect(
      screen.getByRole('button', { name: /Kelola penyedia untuk aturan/ }),
    ).toBeInTheDocument();
  });

  it('Combo warisan berbasis tag tanpa pipeline JSONB dan tanpa ikatan → tombol Penyedia tetap dirender', () => {
    // Ronde 2 PR #62: server hanya menolak ikatan bila kolom
    // pipeline JSONB terisi — Combo tag-only masih bisa diikat
    // (aturan.Pipeline kosong), jadi tombolnya wajib ada.
    renderKartuUmum({
      ...buatRule('priority'),
      description: '[combo:pipeline=[{"tier":2,"model":"gemini-2-5-pro"}]] Combo warisan',
      providers: [],
    });
    expect(
      screen.getByRole('button', { name: /Kelola penyedia untuk aturan/ }),
    ).toBeInTheDocument();
  });

  it('aturan non-Combo tanpa ikatan → tombol Penyedia tetap dirender', () => {
    renderKartuUmum(buatRule('priority'));
    expect(
      screen.getByRole('button', { name: /Kelola penyedia untuk aturan/ }),
    ).toBeInTheDocument();
  });
});

describe('RuleCard renderStrategyVisual (B-1517 O-5)', () => {
  it('strategi yang dikenal memakai label resminya', () => {
    renderKartu('priority');
    expect(screen.getByText('Prioritas')).toBeInTheDocument();
  });

  it('round_robin tampil sebagai Round Robin', () => {
    renderKartu('round_robin');
    expect(screen.getByText('Round Robin')).toBeInTheDocument();
  });

  it('strategi tak dikenal TIDAK dilabeli Round Robin', () => {
    renderKartu('least_connections');
    expect(screen.queryByText('Round Robin')).not.toBeInTheDocument();
    expect(screen.getByText('least_connections')).toBeInTheDocument();
  });

  it('strategi tak dikenal lain juga tampil apa adanya', () => {
    renderKartu('sticky_sessions');
    expect(screen.queryByText('Round Robin')).not.toBeInTheDocument();
    expect(screen.getByText('sticky_sessions')).toBeInTheDocument();
  });
});

// D09 (studi zip kedua): langkah rantai cadangan berlabel peran teks
// (Utama/Cadangan #n dari kamus yang sudah ada), bukan jargon T1:/T2: —
// urutan saja tidak menyatakan peran langkah.
describe('RuleCard rantai cadangan berlabel peran (D09)', () => {
  afterEach(() => aturBahasaAktif('id'));

  const renderRantai = () =>
    render(
      <RuleCard
        rule={{
          ...buatRule('priority'),
          pipeline: {
            strategy: 'priority',
            attempts: 3,
            models: ['gpt-5', 'gemini-2-5-pro', 'claude-sonnet'],
          },
        }}
        models={[]}
        providers={[]}
        onEdit={vi.fn()}
        onConfigureProviders={vi.fn()}
        onToggle={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

  it('id: Utama/Cadangan #1/Cadangan #2, tanpa T1:', () => {
    renderRantai();
    expect(screen.getByText('Utama: gpt-5')).toBeInTheDocument();
    expect(screen.getByText('Cadangan #1: gemini-2-5-pro')).toBeInTheDocument();
    expect(screen.getByText('Cadangan #2: claude-sonnet')).toBeInTheDocument();
    expect(screen.queryByText(/^T\d+:/)).not.toBeInTheDocument();
  });

  it('en: Primary/Backup #1/Backup #2, tanpa T1:', () => {
    aturBahasaAktif('en');
    renderRantai();
    expect(screen.getByText('Primary: gpt-5')).toBeInTheDocument();
    expect(screen.getByText('Backup #1: gemini-2-5-pro')).toBeInTheDocument();
    expect(screen.getByText('Backup #2: claude-sonnet')).toBeInTheDocument();
    expect(screen.queryByText(/^T\d+:/)).not.toBeInTheDocument();
  });
});

// Blacksmith PR h-black01#1 ronde 8 temuan 11.
describe('RuleCard — Hapus nonaktif selagi simpan berjalan (ronde 8)', () => {
  it('temuan 11: isSaving → Hapus disabled sama seperti Ubah/Penyedia', () => {
    render(
      <RuleCard
        rule={buatRule('priority')}
        models={[]}
        providers={[]}
        onEdit={vi.fn()}
        onConfigureProviders={vi.fn()}
        onToggle={vi.fn()}
        onDelete={vi.fn()}
        isSaving
      />,
    );
    expect(
      screen.getByRole('button', { name: /Hapus aturan/ }),
    ).toBeDisabled();
  });
});
