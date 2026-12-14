import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { createRef, type FormEvent } from 'react';
import { ChangePassword } from './ChangePassword';
import { aturBahasaAktif } from '../lib/bahasa/inti';
import {
  labelAksiAnggaran,
  labelAksiAudit,
  labelStatusPengguna,
  labelStatusPengiriman,
  labelSumberDayaAudit,
} from '../lib/labelStatus';
import { labelKategoriCli } from '../components/cli/types';
import { kodeGalatPassword, validasiPassword } from '../utils/password';
import { validasiDomain } from '../utils/domain';
import { api, ApiError } from '../api/client';
import { nilaiPesanGalat, teksUmpanBalik } from '../components/settings/utils';
import { DomainTab } from '../components/settings/DomainTab';
import { BackupTab } from '../components/settings/BackupTab';
import { CLIToolCard } from '../components/cli/CLIToolCard';
import { PageErrorBoundary } from '../components/common/PageErrorBoundary';
import type { CLITool } from '../types';

// PR-I5: satu uji render en untuk permukaan halaman I5 (pola
// PR-I2/I3/I4) — bukan duplikasi suite id. Nilai id identik
// kata-per-kata dijaga suite lama + paritas.spec.

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    refresh: vi.fn(),
    logout: vi.fn(),
    principal: null,
    user: null,
    isLoading: false,
    login: vi.fn(),
  }),
}));

vi.mock('../api/client', () => {
  class MockApiError extends Error {
    constructor(
      public status: number,
      public code: string,
      message: string,
      public param?: string,
      public kunciPesan?: string,
      public nilaiPesan?: Record<string, string | number>,
    ) {
      super(message);
      this.name = 'ApiError';
    }
  }
  return {
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: { auth: { changePassword: vi.fn() } },
    ApiError: MockApiError,
  };
});

afterEach(() => aturBahasaAktif('id'));

describe('i18n PR-I5: ChangePassword berbahasa Inggris', () => {
  it('judul, label, daftar periksa, dan tombol Inggris', () => {
    aturBahasaAktif('en');
    render(<ChangePassword />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Update Password' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Personal AI gateway')).toBeInTheDocument();
    expect(
      screen.getByText(
        'The initial password must be changed before the console can be used.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('At least 12 characters')).toBeInTheDocument();
    expect(
      screen.getByText('Not a common, easily guessed password'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Save New Password' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Perbarui Kata Sandi|Simpan Kata Sandi/)).not.toBeInTheDocument();
  });

  it('daftar periksa "bukan sandi umum" tetap benar dalam en (kode galat, bukan substring)', () => {
    aturBahasaAktif('en');
    render(<ChangePassword />);
    // Label ulangi 'Repeat New Password *' ikut cocok regex longgar;
    // jangkar penuh membedakan keduanya.
    const inputBaru = screen.getByLabelText(/^New Password \*$/);
    // Sandi umum yang memenuhi panjang: butir bukan-umum belum terpenuhi.
    fireEvent.change(inputBaru, { target: { value: 'Password1234' } });
    const butirUmum = screen
      .getByText('Not a common, easily guessed password')
      .closest('li');
    expect(butirUmum?.textContent).toContain('(not yet met)');
    // Sandi sah: butir yang sama terpenuhi.
    fireEvent.change(inputBaru, { target: { value: 'KucingTerbang42!' } });
    expect(butirUmum?.textContent).toContain('(met)');
    expect(butirUmum?.textContent).not.toContain('(not yet met)');
  });
});

describe('i18n PR-I5: residu label & validasi berbahasa Inggris', () => {
  it('label status/anggaran/audit + kategori CLI Inggris, nilai tak dikenal mentah', () => {
    aturBahasaAktif('en');
    expect(labelStatusPengguna('active')).toBe('Active');
    expect(labelStatusPengguna('locked')).toBe('Locked');
    expect(labelStatusPengiriman('delivering')).toBe('Sending');
    expect(labelStatusPengiriman('abandoned')).toBe('Abandoned');
    expect(labelAksiAnggaran('block')).toBe('Block Requests');
    expect(labelAksiAudit('auth.login_failed')).toBe('Sign-In Failed');
    expect(labelSumberDayaAudit('database_backup')).toBe('Database Backup');
    expect(labelKategoriCli('Coding Agent')).toBe('Coding Agent');
    expect(labelKategoriCli('Local LLM')).toBe('Local LLM');
    expect(labelStatusPengguna('suspended')).toBe('suspended');
    expect(labelKategoriCli('Kategori Lain')).toBe('Kategori Lain');
  });

  it('pesan validasi kata sandi & domain Inggris; kode galat stabil dua bahasa', () => {
    aturBahasaAktif('en');
    expect(validasiPassword('Abc123!xyz')).toBe(
      'Password must be at least 12 characters.',
    );
    expect(validasiPassword('Password1234')).toContain('common, easily guessed');
    expect(kodeGalatPassword('Password1234')).toBe('umum');
    expect(validasiDomain('')).toBe('Domain is required.');
    expect(validasiDomain('api_contoh.com')).toContain('invalid characters');
    aturBahasaAktif('id');
    expect(kodeGalatPassword('Password1234')).toBe('umum');
    expect(validasiPassword('Abc123!xyz')).toBe('Kata sandi minimal 12 karakter.');
  });
});

// Blacksmith ronde 1 PR #170: uji mounted-switch — umpan balik yang
// SUDAH tampil saat saklar bahasa diganti (tab lain) wajib ikut
// berganti, nilai formulir bertahan, dan pesan mentah backend tetap
// apa adanya. Uji render-awal-Inggris di atas tidak menangkap kelas
// cacat ini.
describe('i18n PR-I5: saklar bahasa saat terpasang (Blacksmith ronde 1)', () => {
  it('galat kebijakan kata sandi ikut berganti bahasa, nilai formulir bertahan', () => {
    aturBahasaAktif('id');
    render(<ChangePassword />);
    fireEvent.change(screen.getByLabelText(/^Kata Sandi Saat Ini \*$/), {
      target: { value: 'SandiLama123!' },
    });
    fireEvent.change(screen.getByLabelText(/^Kata Sandi Baru \*$/), {
      target: { value: 'Abc123!xyz' },
    });
    fireEvent.change(screen.getByLabelText(/^Ulangi Kata Sandi Baru \*$/), {
      target: { value: 'Abc123!xyz' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Kata Sandi Baru' }));
    expect(screen.getByText('Kata sandi minimal 12 karakter.')).toBeInTheDocument();

    act(() => aturBahasaAktif('en'));
    expect(screen.getByText('Password must be at least 12 characters.')).toBeInTheDocument();
    expect(screen.queryByText('Kata sandi minimal 12 karakter.')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^New Password \*$/)).toHaveValue('Abc123!xyz');
    expect(screen.getByLabelText(/^Current Password \*$/)).toHaveValue('SandiLama123!');
  });

  it('pesan mentah backend tetap apa adanya sesudah saklar bahasa', async () => {
    aturBahasaAktif('id');
    vi.mocked(api.auth.changePassword).mockRejectedValueOnce(
      new Error('Pesan mentah backend XYZ'),
    );
    render(<ChangePassword />);
    fireEvent.change(screen.getByLabelText(/^Kata Sandi Saat Ini \*$/), {
      target: { value: 'SandiLama123!' },
    });
    fireEvent.change(screen.getByLabelText(/^Kata Sandi Baru \*$/), {
      target: { value: 'KucingTerbang42!' },
    });
    fireEvent.change(screen.getByLabelText(/^Ulangi Kata Sandi Baru \*$/), {
      target: { value: 'KucingTerbang42!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Kata Sandi Baru' }));
    expect(await screen.findByText('Pesan mentah backend XYZ')).toBeInTheDocument();

    act(() => aturBahasaAktif('en'));
    expect(screen.getByText('Pesan mentah backend XYZ')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Update Password' })).toBeInTheDocument();
  });

  it('umpan balik menetap Domain & Cadangan ikut berganti bahasa', () => {
    aturBahasaAktif('id');
    render(
      <>
        <DomainTab
          domainConfig={null}
          inputDomain="ai.contoh.id"
          inputMode="letsencrypt"
          isDomainLoading={false}
          isDomainSaving={false}
          isDomainDeleting={false}
          domainFeedback={{
            type: 'success',
            kunci: 'pengaturan.domainAktifPesan',
            mentahBahasaId:
              'Domain dan HTTPS otomatis berhasil diaktifkan. Anda kini dapat mengakses dashboard dan API via HTTPS.',
          }}
          domainError={null}
          serverIP="203.0.113.10"
          setInputDomain={vi.fn()}
          setInputMode={vi.fn()}
          onRefresh={vi.fn()}
          onSaveDomain={vi.fn((e: FormEvent) => e.preventDefault())}
          onDeleteDomain={vi.fn()}
        />
        <BackupTab
          backupStatus={null}
          isBackupLoading={false}
          backupError={null}
          exportFormat="sql.gz"
          selectedBackupFile={null}
          isRestoring={false}
          backupFeedback={{ type: 'error', kunci: 'pengaturan.berkasCadanganFormat' }}
          fileInputRef={createRef<HTMLInputElement>()}
          setExportFormat={vi.fn()}
          onRefresh={vi.fn()}
          onFileChange={vi.fn()}
          onOpenRestoreModal={vi.fn()}
          onExport={vi.fn()}
          isExporting={false}
          onOpenResetModal={vi.fn()}
        />
      </>,
    );
    // Indonesia: pesan sukses backend apa adanya.
    expect(screen.getByText(/Domain dan HTTPS otomatis berhasil diaktifkan/)).toBeInTheDocument();
    expect(
      screen.getByText('Berkas cadangan harus berupa format .sql atau .sql.gz'),
    ).toBeInTheDocument();

    act(() => aturBahasaAktif('en'));
    expect(
      screen.getByText('Domain verified and automatic HTTPS has been enabled!'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Domain dan HTTPS otomatis berhasil diaktifkan/),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('The backup file must be in .sql or .sql.gz format'),
    ).toBeInTheDocument();
  });

  it('peringatan verifikasi CLI + diagnostik ikut berganti bahasa', () => {
    aturBahasaAktif('id');
    const tool = {
      id: 'claude-code',
      name: 'Claude Code',
      description: 'CLI uji',
      category: 'cli',
      installed: true,
      supported_modes: ['model_only', 'routing', 'combo'],
      active_mode: 'model_only',
      active_target: '',
      env_vars: {},
      export_snippet: '',
      gateway_supported: true,
    } as CLITool;
    render(
      <CLIToolCard
        tool={tool}
        config={{ mode: 'model_only', target: '', apiKey: '' }}
        models={[]}
        rules={[]}
        dynamicComboOptions={[]}
        userApiKey=""
        publicBaseURL=""
        isApplying={false}
        successMsg={undefined}
        warningMsg={{
          kunci: 'cli.verifikasiBerbeda',
          nilai: { mode: 'routing', target: 'model-lain' },
        }}
        diag={{ testing: false, ok: true, latency: 42 }}
        copiedKey={null}
        onModeChange={vi.fn()}
        onTargetChange={vi.fn()}
        onApiKeyChange={vi.fn()}
        onApply={vi.fn()}
        onTestConnection={vi.fn()}
        onCopy={vi.fn()}
      />,
    );
    expect(screen.getByText(/belum terverifikasi: hasil pindai ulang berbeda/)).toBeInTheDocument();
    expect(screen.getByText('200 OK • Terhubung (42ms)')).toBeInTheDocument();

    act(() => aturBahasaAktif('en'));
    expect(
      screen.getByText(/not yet verified: rescan result differs/),
    ).toBeInTheDocument();
    expect(screen.getByText('200 OK • Connected (42ms)')).toBeInTheDocument();
  });

  it('judul galat halaman pra-auth diterjemahkan utuh', () => {
    aturBahasaAktif('en');
    const Meledak = () => {
      throw new Error('ledakan uji');
    };
    const diam = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      render(
        <PageErrorBoundary pageName="Masuk">
          <Meledak />
        </PageErrorBoundary>,
      );
    } finally {
      diam.mockRestore();
    }
    expect(
      screen.getByRole('heading', { level: 1, name: 'Failed to Load Sign In Page' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Failed to Load Masuk/)).not.toBeInTheDocument();
  });

  // Blacksmith ronde 2 PR #170 temuan 1: galat frontend BERKUNCI
  // (timeout) yang sudah tampil wajib ikut saklar bahasa dengan
  // nilai interpolasinya (durasi) utuh — uji mentah di atas hanya
  // mencakup Error tanpa kunci.
  it('galat timeout berkunci ikut berganti bahasa, durasi utuh', async () => {
    aturBahasaAktif('id');
    vi.mocked(api.auth.changePassword).mockRejectedValueOnce(
      new ApiError(
        0,
        'request_timeout',
        'Permintaan ke server melewati batas waktu 30 detik. Server mungkin sibuk — coba lagi.',
        undefined,
        // Mock ApiError melonggarkan tipe kunci ke string.
        'umum.permintaanMelewatiBatasWaktu' as never,
        { detik: 30 },
      ),
    );
    render(<ChangePassword />);
    fireEvent.change(screen.getByLabelText(/^Kata Sandi Saat Ini \*$/), {
      target: { value: 'SandiLama123!' },
    });
    fireEvent.change(screen.getByLabelText(/^Kata Sandi Baru \*$/), {
      target: { value: 'KucingTerbang42!' },
    });
    fireEvent.change(screen.getByLabelText(/^Ulangi Kata Sandi Baru \*$/), {
      target: { value: 'KucingTerbang42!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Kata Sandi Baru' }));
    expect(
      await screen.findByText(
        'Permintaan ke server melewati batas waktu 30 detik. Server mungkin sibuk — coba lagi.',
      ),
    ).toBeInTheDocument();

    act(() => aturBahasaAktif('en'));
    expect(
      screen.getByText(
        'The request to the server exceeded the 30-second time limit. The server may be busy — try again.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/melewati batas waktu/)).not.toBeInTheDocument();
  });

  it('nilaiPesanGalat mempertahankan kunci+nilai galat frontend untuk umpan balik menetap', () => {
    aturBahasaAktif('id');
    const galat = new ApiError(
      0,
      'network_error',
      'Tidak dapat menghubungi server Route-X. Periksa koneksi jaringan.',
      undefined,
      'umum.tidakDapatMenghubungiServer' as never,
    );
    const nilai = nilaiPesanGalat(galat);
    expect(nilai).toEqual({
      kunci: 'umum.tidakDapatMenghubungiServer',
      nilai: undefined,
    });
    if (typeof nilai === 'string') throw new Error('seharusnya berkunci');
    expect(teksUmpanBalik(nilai)).toBe(
      'Tidak dapat menghubungi server Route-X. Periksa koneksi jaringan.',
    );
    aturBahasaAktif('en');
    expect(teksUmpanBalik(nilai)).toBe(
      'Cannot reach the Route-X server. Check your network connection.',
    );
    // Pesan backend mentah tetap string apa adanya.
    expect(nilaiPesanGalat(new Error('Pesan mentah backend XYZ'))).toBe(
      'Pesan mentah backend XYZ',
    );
  });
});
