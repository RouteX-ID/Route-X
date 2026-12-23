import { kamusId } from './lib/bahasa/kamus-id';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ToastProvider } from './context/ToastContext';
import { EditRuleDrawer } from './components/routing/EditRuleDrawer';
import { RuleCard } from './components/routing/RuleCard';
import { RuleProvidersDrawer } from './components/routing/RuleProvidersDrawer';
import { EditEgressDrawer } from './components/egress/EditEgressDrawer';
import { EgressPoolCard } from './components/egress/EgressPoolCard';
import { CreateAPIKeyDrawer } from './components/apikeys/CreateAPIKeyDrawer';
import { CreateRateLimitDrawer } from './components/budgets/CreateRateLimitDrawer';
import { RateLimitCard } from './components/budgets/RateLimitCard';
import type {
  APIKey,
  EgressPool,
  Model,
  RateLimit,
  RoutingRule,
} from './types';
import { bacaSumber as baca } from './test/mock-bersama';

// Putaran Bersih UI/UX #23 — MR-2 (B-1159, B-1160): Keluarga bahasa besar.
// - B-1159 (K-02): kata kerja "Edit" di 6 situs (judul drawer edit
//   aturan/egress + tombol utama kartu + prosa pasca-provisioning)
//   disamakan ke "Ubah", mengikuti "Ubah" yang sudah dipakai di
//   CLIToolCard.tsx:219 dan Users.tsx:864,907.
// - B-1160 (K-03): keluarga "Rate Limit"/"limit"/"Batas Kecepatan" di
//   11 situs (drawer kunci API, drawer + kartu + halaman Batas Laju)
//   disamakan ke "Batas Laju", istilah mapan di nav/tab
//   (App.tsx:64, Sidebar.tsx:153, Budgets.tsx:375,440).
// Spec pengunci ditulis MERAH-DULU di atas basis ca0c90f4: sensus sumber
// (frasa lama hilang, padanan Indonesia tampil, dengan penanda lokasi)
// + render komponen dengan pustaka ASLI — Drawer dan ToastProvider asli
// — TANPA vi.mock apa pun di berkas ini.
//
// Batas yang TIDAK disentuh ikut dikunci sebagai penjaga:
// - "Token dengan izin 'AI Gateway: Edit'" (CloudProvisionDrawer.tsx:397)
//   adalah kutipan harfiah nama izin Cloudflare — dipertahankan.
// - Satuan RPM/TPM/RPS dipertahankan.
// - Pengenal internal (EditRuleDrawerProps, onEdit, RateLimit, id
//   "rate-limit-rpm", "Simpan Limit" di luar cakupan K-03) tidak diubah.

const modelUji: Model = {
  id: 'gpt-5',
  model_id: 'gpt-5',
  display_name: 'gpt-5',
  capabilities: [],
  enabled: true,
  routing_priority: 1,
  created_at: '',
  updated_at: '',
};

const aturanUji: RoutingRule = {
  id: 'r-1',
  name: 'aturan-uji',
  description: 'Aturan uji',
  priority: 100,
  match_model_id: 'gpt-5',
  match_capabilities: [],
  strategy: 'priority',
  max_attempts: 1,
  backoff_ms: 200,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 2,
  enabled: true,
  created_at: '',
  updated_at: '',
};

const poolUji: EgressPool = {
  id: 'pool-1',
  name: 'pool-uji',
  description: 'Pool uji',
  kind: 'socks5',
  enabled: true,
  weight: 100,
  region: 'auto',
  last_health_status: 'healthy',
  last_latency_ms: 42,
  created_at: '',
  updated_at: '',
};

const batasUji: RateLimit = {
  id: 'limit-1',
  scope: 'global',
  scope_id: '',
  requests_per_second: 10,
  requests_per_minute: 60,
  tokens_per_minute: 100000,
  enabled: true,
  created_at: '',
  updated_at: '',
};

describe('B-1159: keluarga "Edit" menjadi "Ubah" (6 situs)', () => {
  it('EditRuleDrawer: judul "Edit Aturan:" hilang, "Ubah Aturan:" tampil', () => {
    const src = baca('components/routing/EditRuleDrawer.tsx');
    expect(src).not.toContain('Edit Aturan:');
    expect(src).toContain('perutean.ubahAturanJudul'); expect(kamusId['perutean.ubahAturanJudul']).toContain('Ubah Aturan:');
  });

  it('render: EditRuleDrawer menampilkan judul "Ubah Aturan: aturan-uji"', () => {
    render(
      <ToastProvider>
        <EditRuleDrawer
          isOpen={true}
          onClose={() => {}}
          rule={aturanUji}
          models={[modelUji]}
          providers={[]}
          onReconcile={() => {}}
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Ubah Aturan: aturan-uji')).toBeInTheDocument();
    expect(screen.queryByText(/Edit Aturan:/)).not.toBeInTheDocument();
  });

  it('RuleCard: aria-label + tombol "Edit Aturan" hilang, "Ubah Aturan" tampil', () => {
    const src = baca('components/routing/RuleCard.tsx');
    expect(src).not.toContain('Edit aturan ${rule.name}');
    expect(src).not.toContain('Edit Aturan');
    expect(src).toContain('perutean.ubahAturanAria'); expect(kamusId['perutean.ubahAturanAria']).toContain('Ubah aturan {nama}');
    expect(src).toContain('perutean.ubahAturan'); expect(kamusId['perutean.ubahAturan']).toContain('Ubah Aturan');
  });

  it('render: RuleCard menampilkan tombol "Ubah Aturan"', () => {
    render(
      <ToastProvider>
        <RuleCard
          rule={aturanUji}
          models={[modelUji]}
          providers={[]}
          modelsBasi={false}
          providersBasi={false}
          onEdit={() => {}}
          onConfigureProviders={() => {}}
          onToggle={() => {}}
          onDelete={() => {}}
        />
      </ToastProvider>,
    );
    expect(
      screen.getByRole('button', { name: 'Ubah aturan aturan-uji' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Ubah Aturan')).toBeInTheDocument();
    expect(screen.queryByText('Edit Aturan')).not.toBeInTheDocument();
  });

  it('RuleProvidersDrawer: judul "Edit Penyedia & Bobot" hilang, "Ubah …" tampil', () => {
    const src = baca('components/routing/RuleProvidersDrawer.tsx');
    expect(src).not.toContain('Edit Penyedia & Bobot');
    expect(src).toContain('perutean.ubahPenyediaBobotJudul'); expect(kamusId['perutean.ubahPenyediaBobotJudul']).toContain('Ubah Penyedia & Bobot');
  });

  it('render: RuleProvidersDrawer menampilkan judul "Ubah Penyedia & Bobot"', () => {
    render(
      <ToastProvider>
        <RuleProvidersDrawer
          isOpen={true}
          onClose={() => {}}
          rule={aturanUji}
          models={[modelUji]}
          providers={[]}
          onReconcile={() => {}}
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Ubah Penyedia & Bobot')).toBeInTheDocument();
    expect(screen.queryByText('Edit Penyedia & Bobot')).not.toBeInTheDocument();
  });

  it('EditEgressDrawer: judul "Edit Egress Proxy Pool" hilang, "Ubah …" tampil', () => {
    const src = baca('components/egress/EditEgressDrawer.tsx');
    expect(src).not.toContain('Edit Egress Proxy Pool');
    expect(src).toContain('egress.ubahPoolJudul'); expect(kamusId['egress.ubahPoolJudul']).toContain('Ubah Pool Proksi Egress');
  });

  it('render: EditEgressDrawer menampilkan judul "Ubah Pool Proksi Egress"', () => {
    render(
      <ToastProvider>
        <EditEgressDrawer
          pool={poolUji}
          isOpen={true}
          onClose={() => {}}
          onSuccess={() => {}}
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Ubah Pool Proksi Egress')).toBeInTheDocument();
    expect(screen.queryByText('Edit Egress Proxy Pool')).not.toBeInTheDocument();
  });

  it('EgressPoolCard: tombol "Edit" hilang, "Ubah" tampil', () => {
    const src = baca('components/egress/EgressPoolCard.tsx');
    // Teks tombol berdiri di baris sendiri (">\n  Ubah\n</Button>").
    expect(src).not.toContain('          Edit\n');
    expect(src).toContain("{t('egress.ubah')}"); expect(kamusId['egress.ubah']).toContain('Ubah');
  });

  it('render: EgressPoolCard menampilkan tombol "Ubah"', () => {
    render(
      <EgressPoolCard
        pool={poolUji}
        isTesting={false}
        onTestProbe={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: 'Ubah' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('CloudProvisionDrawer: prosa "edit provider" hilang, "ubah penyedia" tampil (B-1731)', () => {
    const src = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(src).not.toContain('edit provider yang Anda inginkan');
    expect(src).toContain('egress.langkahTengah'); expect(kamusId['egress.langkahTengah']).toContain('ubah penyedia yang Anda inginkan');
  });
});

describe('B-1160: keluarga "Rate Limit"/"limit"/"Batas Kecepatan" menjadi "Batas Laju" (11 situs)', () => {
  // B-1846: judul toast "Batas Laju Tidak Valid" (validasi regex saat
  // submit) hilang bersama galat pasangan B-812 — pecahan kini ditolak
  // per-field saat mengetik (InputBilangan) dan submit ditahan saluran
  // FE-21 ("Data Kunci API Tidak Lengkap").
  it('CreateAPIKeyDrawer: toast + header "Batas Kecepatan" hilang, "Batas Laju" tampil', () => {
    const src = baca('components/apikeys/CreateAPIKeyDrawer.tsx');
    expect(src).not.toContain('Batas Kecepatan Tidak Valid');
    expect(src).not.toContain('Batas Kecepatan Kunci (Rate Limiting)');
    expect(src).not.toContain('Batas Laju Tidak Valid');
    expect(src).toContain("t('kunciApi.dataKunciTidakLengkap')");
    expect(src).toContain("t('kunciApi.batasLajuKunci')");
  });

  it('render: CreateAPIKeyDrawer menampilkan header "Batas Laju Kunci"', () => {
    render(
      <ToastProvider>
        <CreateAPIKeyDrawer
          isOpen={true}
          onClose={() => {}}
          onSubmit={async () => {}}
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Batas Laju Kunci')).toBeInTheDocument();
    expect(
      screen.queryByText('Batas Kecepatan Kunci (Rate Limiting)'),
    ).not.toBeInTheDocument();
  });

  it('CreateRateLimitDrawer: judul + deskripsi opsi "limit" hilang, "batas" tampil', () => {
    const src = baca('components/budgets/CreateRateLimitDrawer.tsx');
    expect(src).not.toContain('Tambah Aturan Rate Limit Baru');
    expect(src).not.toContain('Terapkan limit ke Kunci API tertentu');
    expect(src).not.toContain('Terapkan limit ke alamat IPv4/IPv6 asal');
    expect(src).toContain("title={t('anggaran.drawerBatasJudul')}"); expect(kamusId['anggaran.drawerBatasJudul']).toBe('Tambah Aturan Batas Laju Baru');
    expect(src).toContain("description: t('anggaran.cakupanKunciBatasDeskripsi')"); expect(kamusId['anggaran.cakupanKunciBatasDeskripsi']).toBe('Terapkan batas ke Kunci API tertentu');
    expect(src).toContain("description: t('anggaran.cakupanIpDeskripsi')"); expect(kamusId['anggaran.cakupanIpDeskripsi']).toBe('Terapkan batas ke alamat IPv4/IPv6 asal');
  });

  it('render: CreateRateLimitDrawer menampilkan judul + deskripsi opsi "batas"', () => {
    render(
      <ToastProvider>
        <CreateRateLimitDrawer
          isOpen={true}
          onClose={() => {}}
          onSubmit={() => {}}
          apiKeys={[] as APIKey[]}
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Tambah Aturan Batas Laju Baru')).toBeInTheDocument();
    expect(screen.queryByText('Tambah Aturan Rate Limit Baru')).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Cakupan Pembatasan/ }),
    );
    expect(
      screen.getByText('Terapkan batas ke Kunci API tertentu'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Terapkan batas ke alamat IPv4/IPv6 asal'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Terapkan limit ke/)).not.toBeInTheDocument();
  });

  it('RateLimitCard: tooltip + aria-label "Limit" hilang, "Batas Laju"/"batas" tampil', () => {
    const src = baca('components/budgets/RateLimitCard.tsx');
    expect(src).not.toContain('Hapus Aturan Limit');
    expect(src).not.toContain('Hapus limit');
    expect(src).toContain("content={t('anggaran.hapusAturanBatas')}"); expect(kamusId['anggaran.hapusAturanBatas']).toBe('Hapus Aturan Batas Laju');
    expect(src).toContain("aria-label={t('anggaran.hapusBatasAria', { target: scopeDisplay.label })}"); expect(kamusId['anggaran.hapusBatasAria']).toBe('Hapus batas {target}');
  });

  it('render: RateLimitCard menampilkan tombol hapus ber-aria-label "Hapus batas"', () => {
    render(
      <RateLimitCard
        limit={batasUji}
        scopeDisplay={{ label: 'Global', isRaw: false }}
        onDelete={() => {}}
      />,
    );
    expect(screen.getByLabelText('Hapus batas Global')).toBeInTheDocument();
    expect(screen.queryByLabelText('Hapus limit')).not.toBeInTheDocument();
  });

  it('Budgets: dialog + tombol + empty-state "Rate Limit" hilang, "Batas Laju" tampil', () => {
    const src = baca('pages/Budgets.tsx');
    expect(src).not.toContain('Hapus Aturan Rate Limit');
    expect(src).not.toContain('Tambah Rate Limit');
    expect(src).not.toContain('Belum Ada Aturan Rate Limit');
    expect(src).toContain("title: t('anggaran.hapusBatasJudul')"); expect(kamusId['anggaran.hapusBatasJudul']).toContain('Hapus Aturan Batas Laju');
    expect(src).toContain("{t('anggaran.tambahBatas')}"); expect(kamusId['anggaran.tambahBatas']).toBe('Tambah Batas Laju');
    expect(src).toContain("title={t('anggaran.batasKosongJudul')}"); expect(kamusId['anggaran.batasKosongJudul']).toBe('Belum Ada Aturan Batas Laju');
  });
});

describe('Batas MR-2 (penjaga): yang dinyatakan TIDAK disentuh tetap ada', () => {
  it('kutipan harfiah nama izin Cloudflare dipertahankan', () => {
    const src = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(src).toContain('egress.cfTokenPlaceholder'); expect(kamusId['egress.cfTokenPlaceholder']).toContain('Token dengan izin \'AI Gateway: Edit\'');
  });

  it('satuan RPM/TPM/RPS dipertahankan', () => {
    const srcDrawer = baca('components/budgets/CreateRateLimitDrawer.tsx');
    expect(srcDrawer).toContain("{t('anggaran.permintaanPerMenitLabel')}"); expect(kamusId['anggaran.permintaanPerMenitLabel']).toContain('RPM');
    expect(srcDrawer).toContain("{t('anggaran.tokenPerMenitLabel')}"); expect(kamusId['anggaran.tokenPerMenitLabel']).toContain('TPM');
    expect(srcDrawer).toContain("{t('anggaran.permintaanPerDetikLabel')}"); expect(kamusId['anggaran.permintaanPerDetikLabel']).toContain('RPS');
    const srcBudgets = baca('pages/Budgets.tsx');
    // Refaktor UI/UX Des 2026: label segmen tab dipendekkan ("Batas
    // Laju"); satuan RPM/TPM dibawa deskripsi kepala tab itu.
    expect(srcBudgets).toContain("t('anggaran.deskripsiBatas')"); expect(kamusId['anggaran.deskripsiBatas']).toContain('RPM');
    expect(kamusId['anggaran.deskripsiBatas']).toContain('TPM');
  });

  it('pengenal internal tidak diubah', () => {
    const srcEdit = baca('components/routing/EditRuleDrawer.tsx');
    expect(srcEdit).toContain('EditRuleDrawerProps');
    const srcCard = baca('components/routing/RuleCard.tsx');
    expect(srcCard).toContain('onEdit');
    const srcDrawer = baca('components/budgets/CreateRateLimitDrawer.tsx');
    expect(srcDrawer).toContain('rate-limit-rpm');
    const srcBudgets = baca('pages/Budgets.tsx');
    expect(srcBudgets).toContain('RateLimit');
  });
});
