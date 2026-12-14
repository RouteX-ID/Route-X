import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ToastProvider } from './context/ToastContext';
import { CreateRateLimitDrawer } from './components/budgets/CreateRateLimitDrawer';
import { CreateBudgetDrawer } from './components/budgets/CreateBudgetDrawer';
import { RateLimitCard } from './components/budgets/RateLimitCard';
import { APIKeyRevealModal } from './components/apikeys/APIKeyRevealModal';
import type { APIKey, Model, RateLimit } from './types';
import { kamusId } from './lib/bahasa/kamus-id';

// Putaran Bersih UI/UX #24 — MR-2 (B-1190, B-1192..B-1194):
// Keluarga bahasa besar (Sensus #24 Lane 4, K-01..K-04).
// - B-1190 (K-01, Sedang): tombol utama drawer batas laju masih
//   "Simpan Limit" + toast "Gagal membuat limit", sementara 11 situs
//   keluarga yang sama sudah diseragamkan ke "Batas Laju" di #23
//   dan tombol saudara di drawer anggaran memakai "Simpan Anggaran".
//   → "Simpan Batas Laju" / "Gagal membuat batas laju: …".
// - B-1192 (K-02, Rendah): judul kartu batas laju menampilkan nilai
//   mentah {limit.scope} ("API_KEY"/"IP"/"GLOBAL") — diganti label
//   terjemahan cakupan sejajar opsi drawer (Per Kunci API /
//   Per Alamat IP Klien / Gateway Global). Nilai limit.scope sebagai
//   kunci data TIDAK diubah.
// - B-1193 (K-03, Rendah): kata "clipboard" di 18 situs / 9 berkas
//   (toast/tooltip/aria-label salin) dibuang tanpa mengubah makna.
// - B-1194 (K-04, Rendah): parenthetical "(Scope)" dihapus dari
//   label Select cakupan kedua drawer anggaran/batas laju.
// Spec pengunci ditulis MERAH-DULU di atas basis d5cd4997: sensus
// sumber (frasa lama hilang, padanan Indonesia tampil) + render
// komponen dengan pustaka ASLI — TANPA vi.mock apa pun di berkas ini.
//
// Batas yang TIDAK disentuh ikut dikunci sebagai penjaga:
// - Toast "nilai bertopeng (masked)" (APIKeyCard.tsx:75) adalah B-1203,
//   jatah MR-1 ronde #25 — parenthetical "(masked)" DIHAPUS di sana;
//   asersi di bawah mengunci ketiadaan frasa lama itu (perbaikan C-03).
// - Kunci fallback B-1088 (components/cli/types.ts:39) dipertahankan.
// - Pengenal kode clipboard (copyTextToClipboard, utils/clipboard)
//   dipertahankan — yang dibuang hanya kata tampil-penggunanya.
// - "Simpan Anggaran" (CreateBudgetDrawer) dipertahankan.
// - Opsi drawer "Per Kunci API (Disarankan)" dipertahankan.

const baca = (rel: string) => readFileSync(join(process.cwd(), 'src', rel), 'utf8');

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

const buatLimit = (scope: string, scopeId: string): RateLimit => ({
  id: `limit-${scope}`,
  scope,
  scope_id: scopeId,
  requests_per_second: 10,
  requests_per_minute: 60,
  tokens_per_minute: 100000,
  enabled: true,
  created_at: '',
  updated_at: '',
});

describe('B-1190: "Simpan Limit" + "Gagal membuat limit" menjadi "Batas Laju" (K-01)', () => {
  it('CreateRateLimitDrawer: tombol "Simpan Limit" hilang, "Simpan Batas Laju" tampil', () => {
    const src = baca('components/budgets/CreateRateLimitDrawer.tsx');
    expect(src).not.toContain('Simpan Limit');
    expect(src).toContain("{t('anggaran.simpanBatas')}"); expect(kamusId['anggaran.simpanBatas']).toBe('Simpan Batas Laju');
  });

  it('render: CreateRateLimitDrawer menampilkan tombol "Simpan Batas Laju"', () => {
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
    expect(
      screen.getByRole('button', { name: 'Simpan Batas Laju' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Simpan Limit' }),
    ).not.toBeInTheDocument();
  });

  it('Budgets: toast "Gagal membuat limit" hilang, "Gagal membuat batas laju" tampil', () => {
    const src = baca('pages/Budgets.tsx');
    expect(src).not.toContain('Gagal membuat limit: ');
    expect(src).toContain("toast.error(t('anggaran.gagalBuatBatas', { pesan: getErrorMessage(err) }))"); expect(kamusId['anggaran.gagalBuatBatas']).toContain('Gagal membuat batas laju: ');
  });
});

describe('B-1192: judul kartu batas laju memakai label terjemahan cakupan (K-02)', () => {
  it('utils: getScopeTypeLabel memetakan ketiga scope ke label drawer', () => {
    const src = baca('components/budgets/utils.ts');
    expect(src).toContain('getScopeTypeLabel');
    expect(src).toContain("return t('anggaran.perKunciApi');"); expect(kamusId['anggaran.perKunciApi']).toBe('Per Kunci API');
    expect(src).toContain("return t('anggaran.perAlamatIp');"); expect(kamusId['anggaran.perAlamatIp']).toBe('Per Alamat IP Klien');
    expect(src).toContain("return t('anggaran.gatewayGlobal');"); expect(kamusId['anggaran.gatewayGlobal']).toBe('Gateway Global');
  });

  it('RateLimitCard: judul memakai getScopeTypeLabel(limit.scope), bukan nilai mentah', () => {
    const src = baca('components/budgets/RateLimitCard.tsx');
    expect(src).not.toContain('{limit.scope}');
    expect(src).toContain('getScopeTypeLabel(limit.scope)');
  });

  it('render: scope api_key → judul "Per Kunci API", target kunci tetap tampil', () => {
    render(
      <RateLimitCard
        limit={buatLimit('api_key', 'key-1')}
        scopeDisplay={{ label: 'Kunci Demo', isRaw: false }}
        onDelete={() => {}}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Per Kunci API' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Kunci Demo')).toBeInTheDocument();
    expect(screen.queryByText('API_KEY')).not.toBeInTheDocument();
  });

  it('render: scope ip → judul "Per Alamat IP Klien", target IP tetap tampil', () => {
    render(
      <RateLimitCard
        limit={buatLimit('ip', '192.0.2.34')}
        scopeDisplay={{ label: 'IP: 192.0.2.34', isRaw: false }}
        onDelete={() => {}}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Per Alamat IP Klien' }),
    ).toBeInTheDocument();
    expect(screen.getByText('IP: 192.0.2.34')).toBeInTheDocument();
    expect(screen.queryByText('IP')).not.toBeInTheDocument();
  });

  it('render: scope global → judul "Gateway Global"', () => {
    render(
      <RateLimitCard
        limit={buatLimit('global', 'global')}
        scopeDisplay={{ label: 'Gateway Global', isRaw: false }}
        onDelete={() => {}}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Gateway Global' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('GLOBAL')).not.toBeInTheDocument();
  });
});

describe('B-1193: kata "clipboard" dibuang dari 18 situs salin (K-03)', () => {
  it('APIKeyCard: toast + tooltip tanpa "clipboard"', () => {
    const src = baca('components/apikeys/APIKeyCard.tsx');
    expect(src).not.toContain('Kunci API berhasil disalin ke clipboard.');
    expect(src).not.toContain('Tersalin ke clipboard!');
    expect(src).toContain("t('kunciApi.kunciDisalinPesan')");
    expect(src).toContain("copied ? t('kunciApi.tersalin')");
  });

  it('APIKeyRevealModal: toast + tooltip + aria-label tanpa "clipboard"', () => {
    const src = baca('components/apikeys/APIKeyRevealModal.tsx');
    expect(src).not.toContain('Kunci API disalin ke clipboard.');
    expect(src).not.toContain('Tersalin ke clipboard!');
    expect(src).not.toContain('aria-label="Salin kunci API ke clipboard"');
    expect(src).toContain("t('kunciApi.kunciDisalinSingkat')");
    expect(src).toContain("copied ? t('kunciApi.tersalin')");
    expect(src).toContain("aria-label={t('kunciApi.salinKunciApiAria')}");
  });

  it('render: APIKeyRevealModal tombol ber-aria-label "Salin kunci API"', () => {
    render(
      <ToastProvider>
        <APIKeyRevealModal rawKey="sk-live-uji-123" onClose={() => {}} />
      </ToastProvider>,
    );
    expect(
      screen.getByRole('button', { name: 'Salin kunci API' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Salin kunci API ke clipboard' }),
    ).not.toBeInTheDocument();
  });

  it('QuickStartGuide: 2 toast sukses + 2 toast galat tanpa "clipboard"', () => {
    const src = baca('components/dashboard/QuickStartGuide.tsx');
    expect(src).not.toContain('Cuplikan kode disalin ke clipboard.');
    expect(src).not.toContain('Cuplikan resep disalin ke clipboard.');
    expect(src).not.toContain('Gagal menyalin ke clipboard: ');
    expect(src).toContain("t('dasbor.panduanCuplikanKodeDisalin')");
    expect(src).toContain("t('dasbor.panduanCuplikanResepDisalin')");
    expect(src).toContain("t('umum.gagalMenyalin'");
  });

  it('CloudProvisionDrawer: toast sukses + galat tanpa "clipboard"', () => {
    const src = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(src).not.toContain('URL proksi berhasil disalin ke clipboard.');
    expect(src).not.toContain('Gagal menyalin ke clipboard: ');
    expect(src).toContain('egress.urlProksiDisalin'); expect(kamusId['egress.urlProksiDisalin']).toContain('URL proksi berhasil disalin.');
    expect(src).toContain('egress.gagalMenyalin'); expect(kamusId['egress.gagalMenyalin']).toContain('Gagal menyalin:');
  });

  it('CommandPalette: toast base URL tanpa "clipboard"', () => {
    const src = baca('components/layout/CommandPalette.tsx');
    expect(src).not.toContain('Base URL API berhasil disalin ke clipboard: ');
    expect(src).toContain("t('palet.baseUrlDisalin'");
  });

  it('RequestInspectorModal: toast cURL tanpa "clipboard"', () => {
    const src = baca('components/requests/RequestInspectorModal.tsx');
    expect(src).not.toContain('Perintah cURL disalin ke clipboard.');
    expect(src).toContain('permintaan.curlDisalinToast'); expect(kamusId['permintaan.curlDisalinToast']).toContain('Perintah cURL disalin.');
  });

  it('CLIIntegrations: toast "Disalin" tanpa "clipboard"', () => {
    const src = baca('pages/CLIIntegrations.tsx');
    expect(src).not.toContain('Disalin ke clipboard.');
    expect(src).toContain("toast.success(t('cli.teksBerhasilDisalin'), t('cli.disalinJudul'))"); expect(kamusId['cli.teksBerhasilDisalin']).toBe('Teks berhasil disalin.'); expect(kamusId['cli.disalinJudul']).toBe('Disalin');
  });

  it('Login: toast sukses + galat tanpa "clipboard"', () => {
    const src = baca('pages/Login.tsx');
    expect(src).not.toContain('Email admin disalin ke clipboard.');
    expect(src).not.toContain('Gagal menyalin ke clipboard: ');
    expect(src).toContain("t('login.emailDisalin')");
    expect(src).toContain("t('login.gagalMenyalin'");
  });

  it('Providers: toast galat + pesan salin base URL tanpa "clipboard"', () => {
    const src = baca('pages/Providers.tsx');
    expect(src).not.toContain('Gagal menyalin ke clipboard: ');
    expect(src).not.toContain('Base URL disalin ke clipboard');
    expect(src).toContain("t('umum.gagalMenyalin'");
    expect(src).toContain("t('penyedia.urlDasarDisalin')");
    expect(src).not.toContain('Base URL disalin');
  });
});

describe('B-1194: parenthetical "(Scope)" dihapus dari label cakupan (K-04)', () => {
  it('CreateBudgetDrawer: label "Cakupan (Scope)" hilang, "Cakupan" tampil', () => {
    const src = baca('components/budgets/CreateBudgetDrawer.tsx');
    expect(src).not.toContain('Cakupan (Scope)');
    expect(src).toContain("label={t('anggaran.cakupanLabel')}"); expect(kamusId['anggaran.cakupanLabel']).toBe('Cakupan');
  });

  it('CreateRateLimitDrawer: label "Cakupan Pembatasan (Scope)" hilang, "Cakupan Pembatasan" tampil', () => {
    const src = baca('components/budgets/CreateRateLimitDrawer.tsx');
    expect(src).not.toContain('Cakupan Pembatasan (Scope)');
    expect(src).toContain("label={t('anggaran.cakupanPembatasanLabel')}"); expect(kamusId['anggaran.cakupanPembatasanLabel']).toBe('Cakupan Pembatasan');
  });

  it('render: CreateRateLimitDrawer menampilkan label "Cakupan Pembatasan"', () => {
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
    expect(screen.getByText('Cakupan Pembatasan')).toBeInTheDocument();
    expect(
      screen.queryByText('Cakupan Pembatasan (Scope)'),
    ).not.toBeInTheDocument();
  });

  it('render: CreateBudgetDrawer menampilkan label "Cakupan"', () => {
    render(
      <ToastProvider>
        <CreateBudgetDrawer
          isOpen={true}
          onClose={() => {}}
          onSubmit={() => {}}
          apiKeys={[] as APIKey[]}
          models={[modelUji]}
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Cakupan')).toBeInTheDocument();
    expect(screen.queryByText('Cakupan (Scope)')).not.toBeInTheDocument();
  });
});

describe('Batas MR-2 (penjaga): yang dinyatakan TIDAK disentuh tetap ada', () => {
  it('nilai limit.scope sebagai kunci data tetap dipakai (bukan dihapus)', () => {
    const src = baca('components/budgets/RateLimitCard.tsx');
    expect(src).toContain('getScopeTypeLabel(limit.scope)');
    const srcBudgets = baca('pages/Budgets.tsx');
    expect(srcBudgets).toContain("formData.scope === 'api_key'");
    expect(srcBudgets).toContain('getScopeDisplay(l.scope, l.scope_id');
  });

  it('toast nilai bertopeng tanpa "(masked)" di APIKeyCard — B-1203, jatah MR-1 ronde #25 (perbaikan C-03: frasa lama TIDAK boleh dikunci sebagai nilai yang diharapkan)', () => {
    const src = baca('components/apikeys/APIKeyCard.tsx');
    expect(src).not.toContain('nilai bertopeng (masked)');
    expect(src).toContain("t('kunciApi.salinBertopengPeringatan')");
  });

  it('kunci fallback B-1088 dipertahankan (PR-I5: lewat kunci kamus)', () => {
    const src = baca('components/cli/types.ts');
    expect(src).toContain("t('cli.deskripsiComboKaskade')");
  });

  it('pengenal kode clipboard dipertahankan (hanya teks tampil yang dibuang)', () => {
    const src = baca('components/apikeys/APIKeyCard.tsx');
    expect(src).toContain("from '../../utils/clipboard'");
    expect(src).toContain('copyTextToClipboard');
  });

  it('"Simpan Anggaran" di drawer anggaran dipertahankan', () => {
    const src = baca('components/budgets/CreateBudgetDrawer.tsx');
    expect(src).toContain("{t('anggaran.simpanAnggaran')}"); expect(kamusId['anggaran.simpanAnggaran']).toBe('Simpan Anggaran');
  });

  it('opsi drawer "Per Kunci API (Disarankan)" dipertahankan', () => {
    const src = baca('components/budgets/CreateRateLimitDrawer.tsx');
    expect(src).toContain("label: t('anggaran.perKunciApiDisarankan')"); expect(kamusId['anggaran.perKunciApiDisarankan']).toBe('Per Kunci API (Disarankan)');
  });
});
