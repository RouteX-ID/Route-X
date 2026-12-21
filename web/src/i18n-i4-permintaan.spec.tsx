import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RequestFilterBar } from './components/requests/RequestFilterBar';
import { RequestTableSkeleton } from './components/requests/RequestTableSkeleton';
import { RuleCard } from './components/routing/RuleCard';
import { CircuitBreakersPanel } from './components/health/CircuitBreakersPanel';
import { EgressPoolCard } from './components/egress/EgressPoolCard';
import { EgressProbeFeedback } from './components/egress/EgressProbeFeedback';
import { Select } from './components/common/Select';
import { aturBahasaAktif, t, tJamak } from './lib/bahasa/inti';
import {
  bangunDeskripsiAutoModelOnly,
  normalisasiDeskripsiAutoModelOnly,
} from './components/routing/types';
import { LABEL_STRATEGI, validasiPipeline } from './lib/rulePipeline';
import type { EgressPool, RoutingRule } from './types';

// PR-I4: satu uji render en untuk permukaan permintaan +
// perutean + egress (pola PR-I2/I3) — bukan duplikasi suite id.
// Nilai id identik kata-per-kata dijaga suite lama yang tak
// diubah + paritas.spec.

afterEach(() => aturBahasaAktif('id'));

const rule = {
  id: 'r-1',
  name: 'Aturan Uji',
  priority: 1,
  match_capabilities: [],
  strategy: 'priority',
  max_attempts: 3,
  backoff_ms: 100,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 1,
  enabled: true,
  created_at: '',
  updated_at: '',
  providers: [],
} as unknown as RoutingRule;

describe('i18n PR-I4: permintaan berbahasa Inggris', () => {
  it('RequestFilterBar: tab, pencarian, dan filter lanjutan Inggris', () => {
    aturBahasaAktif('en');
    render(
      <RequestFilterBar
        activeTab="all"
        onTabChange={vi.fn()}
        search=""
        onSearchChange={vi.fn()}
        onProviderFilterChange={vi.fn()}
        providers={[]}
        providersError="network down"
        onStatusFilterChange={vi.fn()}
        onTimeRangeFilterChange={vi.fn()}
      />,
    );
    expect(screen.getByText('All Requests')).toBeInTheDocument();
    expect(screen.getByText('Success')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search requests…')).toBeInTheDocument();
    expect(screen.getByText('Provider list failed to load')).toBeInTheDocument();
    expect(
      screen.getByLabelText('Filter by upstream provider'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Semua Permintaan|Cari permintaan/)).not.toBeInTheDocument();
  });

  it('RequestTableSkeleton: kepala kolom Inggris', () => {
    // Refaktor UI/UX Des 2026: satu kolom per nilai (kolom gabungan
    // "Status & Request ID"/"Model & Provider"/"Time & Client" dipecah);
    // kepala kerangka = KepalaTabelPermintaan tabel asli.
    aturBahasaAktif('en');
    render(<RequestTableSkeleton />);
    expect(screen.getByText('Status')).toBeInTheDocument();
    expect(screen.getByText('Provider')).toBeInTheDocument();
    expect(screen.getByText('Client')).toBeInTheDocument();
    expect(screen.getByText('Actions')).toBeInTheDocument();
    expect(screen.getByText('Latency')).toBeInTheDocument();
  });

  it('jamak ditampilkan: satu vs banyak', () => {
    aturBahasaAktif('en');
    expect(
      tJamak('permintaan.ditampilkanSatu', 'permintaan.ditampilkanLain', 1),
    ).toBe('1 request shown.');
    expect(
      tJamak('permintaan.ditampilkanSatu', 'permintaan.ditampilkanLain', 7),
    ).toBe('7 requests shown.');
  });
});

describe('i18n PR-I4: perutean berbahasa Inggris', () => {
  it('RuleCard: mode, strategi, dan aksi Inggris', () => {
    aturBahasaAktif('en');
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
    expect(screen.getByText('Smart Routing')).toBeInTheDocument();
    expect(screen.getByText('Priority: 1')).toBeInTheDocument();
    expect(screen.getByText('Routing Strategy')).toBeInTheDocument();
    expect(screen.getByText('Priority')).toBeInTheDocument();
    expect(screen.getByText('3 attempts')).toBeInTheDocument();
    expect(screen.getByText('Edit Rule')).toBeInTheDocument();
    expect(screen.getByLabelText('Edit rule Aturan Uji')).toBeInTheDocument();
    expect(screen.queryByText(/Perutean Cerdas|Ubah Aturan/)).not.toBeInTheDocument();
  });

  it('CircuitBreakersPanel sehat: judul + chip Inggris', () => {
    aturBahasaAktif('en');
    render(
      <CircuitBreakersPanel
        breakers={[]}
        providers={[]}
        rules={[]}
        models={[]}
        isBreakersLoading={false}
        breakersError={null}
        loadBreakers={vi.fn()}
        handleResetBreaker={vi.fn()}
      />,
    );
    expect(screen.getByText('Circuit Breakers')).toBeInTheDocument();
    expect(screen.getByText('All Operating Normally')).toBeInTheDocument();
    expect(
      screen.getByText('All Provider Circuits Normal (Closed)'),
    ).toBeInTheDocument();
    expect(screen.getByText('Providers Monitored')).toBeInTheDocument();
    expect(screen.getByText('0 Connected')).toBeInTheDocument();
    expect(screen.queryByText(/Pemutus Sirkuit|Terhubung/)).not.toBeInTheDocument();
  });

  it('LABEL_STRATEGI + validasiPipeline mengikuti bahasa', () => {
    expect(t(LABEL_STRATEGI.priority.label)).toBe('Prioritas');
    aturBahasaAktif('en');
    expect(t(LABEL_STRATEGI.priority.label)).toBe('Priority');
    expect(t(LABEL_STRATEGI.lowest_latency.label)).toBe('Lowest Latency');
    expect(validasiPipeline(null)).toEqual([
      'The pipeline recipe must not be empty.',
    ]);
  });

  it('deskripsi auto model-only mengikuti bahasa saat dibuat + normalisasi dua arah', () => {
    expect(bangunDeskripsiAutoModelOnly('gpt-5', 'OpenAI')).toBe(
      'Terusan 1:1 langsung ke model gpt-5 via OpenAI',
    );
    aturBahasaAktif('en');
    expect(bangunDeskripsiAutoModelOnly('gpt-5', 'OpenAI')).toBe(
      'Direct 1:1 passthrough to model gpt-5 via OpenAI',
    );
    // Bentuk id lama terbaca dan dinormalisasi ke bahasa aktif.
    expect(
      normalisasiDeskripsiAutoModelOnly(
        'Terusan 1:1 langsung ke model gpt-5 via OpenAI',
        'gpt-5',
        'OpenAI',
      ),
    ).toBe('Direct 1:1 passthrough to model gpt-5 via OpenAI');
    expect(
      normalisasiDeskripsiAutoModelOnly(
        'Direct 1:1 passthrough ke model gpt-5',
        'gpt-5',
      ),
    ).toBe('Direct 1:1 passthrough to model gpt-5');
    expect(normalisasiDeskripsiAutoModelOnly('Catatan operator', 'gpt-5')).toBe(
      'Catatan operator',
    );
    // Regresi Blacksmith #168 ronde 1: catatan kustom yang
    // berawalan sama dengan deskripsi auto tidak ditulis ulang.
    expect(
      normalisasiDeskripsiAutoModelOnly(
        'Terusan 1:1 langsung ke model gpt-5 hanya untuk tim QA',
        'gpt-5',
      ),
    ).toBe('Terusan 1:1 langsung ke model gpt-5 hanya untuk tim QA');
    // Target tak terpecahkan: deskripsi dipertahankan apa adanya.
    expect(
      normalisasiDeskripsiAutoModelOnly(
        'Terusan 1:1 langsung ke model gpt-5 via OpenAI',
      ),
    ).toBe('Terusan 1:1 langsung ke model gpt-5 via OpenAI');
    // Nama model berpolakan {penyedia} tetap harfiah.
    expect(bangunDeskripsiAutoModelOnly('my-{penyedia}', 'OpenAI')).toBe(
      'Direct 1:1 passthrough to model my-{penyedia} via OpenAI',
    );
  });
});

describe('i18n PR-I4: egress berbahasa Inggris', () => {
  it('EgressPoolCard: status, latensi, dan aksi Inggris', () => {
    aturBahasaAktif('en');
    const pool = {
      id: 'pool-1',
      name: 'Pool Uji',
      description: '',
      kind: 'PROXY',
      enabled: true,
      weight: 1,
      region: 'global',
      last_health_status: 'healthy',
      last_latency_ms: 42,
      created_at: '',
    } as unknown as EgressPool;
    render(
      <EgressPoolCard
        pool={pool}
        isTesting={false}
        onTestProbe={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Connected (42 ms)')).toBeInTheDocument();
    expect(screen.getByText('Ping Test')).toBeInTheDocument();
    expect(screen.getByText('Edit')).toBeInTheDocument();
    expect(screen.getByText('Delete')).toBeInTheDocument();
    expect(screen.queryByText(/Terhubung|Uji Ping/)).not.toBeInTheDocument();
  });
});

describe('i18n PR-I4: regresi Blacksmith #168 ronde 1', () => {
  it('jamak Inggris anggaran/percobaan: 1 tunggal, 2 jamak', () => {
    aturBahasaAktif('en');
    expect(tJamak('perutean.anggaranSatu', 'perutean.anggaranLain', 1)).toBe(
      'Budget: 1 attempt',
    );
    expect(tJamak('perutean.anggaranSatu', 'perutean.anggaranLain', 2)).toBe(
      'Budget: 2 attempts',
    );
    expect(
      tJamak('perutean.percobaanKapitalSatu', 'perutean.percobaanKapitalLain', 1),
    ).toBe('1 Attempt');
    expect(tJamak('perutean.catatanModelSatu', 'perutean.catatanModelLain', 1)).toBe(
      '1 model',
    );
    expect(
      tJamak('perutean.catatanPermintaanSatu', 'perutean.catatanPermintaanLain', 1),
    ).toBe('1 upstream request');
  });

  it('probe egress sukses Inggris dirender dari telemetri, bukan pesan backend', () => {
    aturBahasaAktif('en');
    render(
      <EgressProbeFeedback
        feedback={{
          poolId: 'pool-1',
          result: {
            status: 'healthy',
            latency_ms: 12,
            exit_ip: '203.0.113.7',
            country: 'ID',
            checked_at: '',
            message: 'Koneksi berhasil (Latensi: 12ms, IP Keluar: 203.0.113.7, Negara: ID)',
          },
        }}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.getByText('Connection succeeded')).toBeInTheDocument();
    expect(screen.queryByText(/Koneksi berhasil/)).not.toBeInTheDocument();
  });

  it('Select bersama: placeholder bawaan Inggris', () => {
    aturBahasaAktif('en');
    render(
      <Select
        options={[{ value: 'a', label: 'Alpha' }]}
        value=""
        onChange={vi.fn()}
        aria-label="Pick"
      />,
    );
    expect(screen.getByText('-- Select Option --')).toBeInTheDocument();
  });
});

describe('i18n PR-I4: regresi Blacksmith #168 ronde 2', () => {
  it('probe gateway Cloudflare Inggris memakai http_status terstruktur', () => {
    aturBahasaAktif('en');
    render(
      <EgressProbeFeedback
        feedback={{
          poolId: 'pool-1',
          result: {
            status: 'healthy',
            latency_ms: 9,
            http_status: 401,
            checked_at: '',
            message: 'Gateway Cloudflare milik pool merespons HTTP 401 (Latensi: 9ms)',
          },
        }}
        onDismiss={vi.fn()}
      />,
    );
    expect(
      screen.getByText('The pool Cloudflare gateway responded with HTTP 401'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/milik pool/)).not.toBeInTheDocument();
  });

  it('Select nilai yatim: label tersimpan Inggris di dropdown', async () => {
    aturBahasaAktif('en');
    const { fireEvent } = await import('@testing-library/react');
    render(
      <Select
        options={[{ value: 'a', label: 'Alpha' }]}
        value="lama"
        onChange={vi.fn()}
        aria-label="Pick"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Pick/ }));
    expect(screen.getByText('saved value (not in the list)')).toBeInTheDocument();
  });
});
