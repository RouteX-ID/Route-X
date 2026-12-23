import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ToastProvider } from './context/ToastContext';
import { APIKeyScopeDrawer } from './components/apikeys/APIKeyScopeDrawer';
import { APIKeyCard } from './components/apikeys/APIKeyCard';
import { BudgetCard } from './components/budgets/BudgetCard';
import { RequestCardMobile } from './components/requests/RequestCardMobile';
import type { ScopeOption } from './components/apikeys/types';
import type { APIKey, Budget, RequestLog } from './types';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber as baca } from './test/mock-bersama';

// Putaran Bersih UI/UX #23 — MR-3 (B-1139..B-1149, B-1158, B-1161..B-1163,
// B-1165..B-1172, B-1189): Bahasa residu — sisa kata/frasa Inggris di
// permukaan tampil yang lolos dari sensus #22.
// Spec pengunci ditulis MERAH-DULU di atas basis ca0c90f4: sensus sumber
// (frasa Inggris lama hilang, padanan Indonesia tampil) + render
// komponen dengan pustaka ASLI — Drawer/ToastProvider asli — TANPA
// vi.mock apa pun di berkas ini (vi hanya dipakai untuk stub callback
// onClick/onClose, bukan untuk memalsukan hal yang diuji).
//
// Keputusan yang dikunci di sini:
// - B-1140: bentuk nomina "login" di konteks sesi menjadi "masuk":
//   "saat masuk pertama", "Kunci masuk … dibuka: penghitung gagal
//   masuk dinolkan", "Seluruh sesi masuk … dicabut",
//   "Terkunci sementara (gagal masuk)", "sesi masuk pengguna".
// - B-1169: judul kartu cache Observabilitas disamakan dengan tab Cache
//   (B-1128): "Rasio Kena Cache"; subteks "kena / entri".
// - B-1189: SATU bentuk label cakupan = "Per Kunci API" (bentuk
//   Indonesia yang sudah dipakai "Kunci API" di halaman; drawer batas
//   laju sudah memakainya). "API Key" sebagai istilah teknis tetap
//   dipertahankan di tempat lain; yang disamakan hanya label cakupan
//   + kalimat instruksi yang mencampur keduanya.
// - B-1147: nilai periode mentah dipetakan seperti yang sudah dipakai
//   halaman APIKeys (daily→Harian, weekly→Mingguan, monthly→Bulanan).
//
// Batas yang TIDAK disentuh ikut dikunci sebagai penjaga:
// - Generator nama combo `combo-${models[0]}` (B-1148); hanya
//   placeholder contoh yang disamakan ke "combo-gpt4o".
// - Field kode `k.raw_key` di CLIApiKeyToolbar (B-1171); hanya teks
//   tampil "salinan raw key" yang diterjemahkan.
// - Label harga token "Input"/"Output" di PricingDrawer (B-1165).
// - `components/cli/types.ts:39` hasil terkunci B-1088.

describe('B-1139: "request belum berharga" di kartu Observabilitas', () => {
  it('frasa Inggris hilang, "permintaan belum bertarif" tampil', () => {
    const src = baca('pages/Observability.tsx');
    expect(src).not.toContain('request belum berharga');
    expect(src).toContain("'observabilitas.belumBertarifRinciLain'");
  });
});

describe('B-1140: bentuk nomina "login" di konteks sesi Users.tsx', () => {
  it('kedelapan situs memakai "masuk", bukan "login"', () => {
    // B-1904 R7 tahap 1-3: situs terkunciSementara pindah ke
    // TabelPengguna, drawer Buat+Kelola ke anak masing-masing;
    // gabungan halaman+ketiga anak, assertion sama.
    const src = baca('pages/Users.tsx') + baca('components/users/TabelPengguna.tsx') + baca('components/users/DrawerBuatPengguna.tsx') + baca('components/users/DrawerDetailPengguna.tsx');
    expect(src).not.toContain('saat login pertama');
    expect(src).toContain("t('pengguna.adminBaruDibuat')"); expect(kamusId['pengguna.adminBaruDibuat']).toContain('saat masuk pertama');
    expect(src).toContain("t('pengguna.biasaBaruDibuat')"); expect(kamusId['pengguna.biasaBaruDibuat']).toContain('saat masuk pertama');
    expect(src).not.toContain('Kunci login');
    expect(src).toContain("t('pengguna.bukaKunciPesan'"); expect(kamusId['pengguna.bukaKunciPesan']).toContain('Kunci masuk');
    expect(src).not.toContain('penghitung gagal login');
    expect(kamusId['pengguna.bukaKunciPesan']).toContain('penghitung gagal masuk');
    expect(src).not.toContain('Seluruh sesi login');
    expect(src).toContain("t('pengguna.cabutSesiPesan'"); expect(kamusId['pengguna.cabutSesiPesan']).toContain('Seluruh sesi masuk');
    expect(src).not.toContain('gagal login');
    expect(src).toContain("{t('pengguna.terkunciSementara')}"); expect(kamusId['pengguna.terkunciSementara']).toContain('gagal masuk');
    expect(src).not.toContain('sesi login');
    expect(src).toContain("{t('pengguna.petunjukSetelUlang')}"); expect(kamusId['pengguna.petunjukSetelUlang']).toContain('sesi masuk');
    expect(src).toContain("{t('pengguna.cabutSeluruhSesi')}"); expect(kamusId['pengguna.cabutSeluruhSesi']).toContain('sesi masuk');
  });
});

describe('B-1141: tombol "Reset" drawer cakupan kunci API', () => {
  it('label "Reset" hilang dari sumber; "Bersihkan Pilihan" tampil', () => {
    const src = baca('components/apikeys/APIKeyScopeDrawer.tsx');
    expect(src).not.toMatch(/>\s*Reset\s*</);
    expect(src).toContain("t('kunciApi.bersihkanPilihan')");
  });

  it('render: tombol bernama "Bersihkan Pilihan", tanpa tombol "Reset"', () => {
    const opsi: ScopeOption = {
      id: 'prov-1::model-1',
      modelId: 'model-1',
      modelSlug: 'intern-s2',
      modelDisplayName: 'Intern S2',
      providerId: 'prov-1',
      providerName: 'intern-ai',
      providerDisplayName: 'Intern-AI',
      family: 'InternLM',
    };
    render(
      <APIKeyScopeDrawer
        isOpen={true}
        onClose={vi.fn()}
        selectedKey={null}
        scopeOptions={[opsi]}
        filteredScopeOptions={[opsi]}
        selectedScopeIds={[]}
        scopeSearch=""
        setScopeSearch={vi.fn()}
        onToggleScopeItem={vi.fn()}
        onSelectAll={vi.fn()}
        onDeselectAll={vi.fn()}
        onSave={vi.fn()}
        keadaanScope="ada"
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Bersihkan Pilihan' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
  });
});

describe('B-1142: "throughput" di subtitle CommandPalette', () => {
  it('"throughput" hilang; subjudul Analitik berbahasa Indonesia', () => {
    const src = baca('components/layout/CommandPalette.tsx');
    expect(src).not.toContain('throughput, dan telemetri');
    // Refaktor UI/UX Des 2026: subjudul entri palet kini datang dari peta
    // navigasi (lib/navigasi); Observabilitas bernama Analitik.
    expect(src).toContain('subtitle: t(nav.sub)');
    expect(baca('lib/navigasi.ts')).toContain("sub: 'palet.subAnalitik'");
    expect(kamusId['palet.subAnalitik']).not.toMatch(/throughput/i);
    expect(kamusId['palet.subAnalitik']).toContain('Tren permintaan');
  });
});

describe('B-1143: "fallback" di ComboBuilder', () => {
  it('"preferensi fallback" hilang; "preferensi cadangan" tampil', () => {
    const src = baca('components/routing/ComboBuilder.tsx');
    expect(src).not.toContain('preferensi fallback');
    expect(src).toContain('perutean.catatanUrutan'); expect(kamusId['perutean.catatanUrutan']).toContain('preferensi cadangan');
  });
});

describe('B-1144: "Rantai Fallback Model" di RuleCard', () => {
  it('label Inggris hilang; "Rantai Cadangan Model" tampil', () => {
    const src = baca('components/routing/RuleCard.tsx');
    expect(src).not.toContain('Rantai Fallback Model');
    expect(src).toContain('perutean.rantaiCadangan'); expect(kamusId['perutean.rantaiCadangan']).toContain('Rantai Cadangan Model');
  });
});

describe('B-1145: "snippet" + "error 401" di CLIApiKeyToolbar', () => {
  it('"snippet shell" + "error 401" hilang; "cuplikan shell" + "galat 401" tampil', () => {
    const src = baca('components/cli/CLIApiKeyToolbar.tsx');
    expect(src).not.toContain('snippet shell');
    expect(src).toContain("{t('cli.kunciDipakaiUji')}"); expect(kamusId['cli.kunciDipakaiUji']).toContain('cuplikan shell');
    expect(src).not.toContain('error 401');
    expect(kamusId['cli.kunciDipakaiUji']).toContain('galat 401');
  });
});

describe('B-1146: tab "cURL Snippet" di inspector permintaan', () => {
  it('label Inggris hilang; "Cuplikan cURL" tampil', () => {
    const src = baca('components/requests/RequestInspectorModal.tsx');
    expect(src).not.toContain('cURL Snippet');
    expect(src).toContain('permintaan.cuplikanCurl'); expect(kamusId['permintaan.cuplikanCurl']).toContain('Cuplikan cURL');
  });
});

const buatBudget = (period: string): Budget => ({
  id: 'b-1',
  name: 'Anggaran Uji',
  scope: 'global',
  period,
  max_spend_usd: '100.00',
  spent_usd: '25.00',
  alert_threshold: 80,
  action: 'warn',
  period_start: '2026-11-01T00:00:00Z',
  period_end: '2026-12-01T00:00:00Z',
  enabled: true,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
});

const scopeDisplay = { label: 'Gateway Global', isRaw: false };

describe('B-1147: nilai periode mentah di BudgetCard', () => {
  it('sumber tidak lagi merender {budget.period} mentah', () => {
    const src = baca('components/budgets/BudgetCard.tsx');
    expect(src).not.toContain('<span>{budget.period}</span>');
    expect(src).toContain('Harian');
    expect(src).toContain('Mingguan');
    expect(src).toContain('Bulanan');
  });

  it.each([
    ['daily', 'Harian'],
    ['weekly', 'Mingguan'],
    ['monthly', 'Bulanan'],
  ])('render: periode "%s" tampil sebagai "%s", bukan nilai mentah', (mentah, label) => {
    render(
      <BudgetCard
        budget={buatBudget(mentah)}
        scopeDisplay={scopeDisplay}
        onToggle={vi.fn()}
        onReset={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.queryByText(mentah)).not.toBeInTheDocument();
  });
});

describe('B-1148: placeholder combo disamakan ke pola generator', () => {
  it('kedua drawer: "failover-smart-combo" hilang; "combo-gpt4o" tampil', () => {
    for (const berkas of [
      'components/routing/CreateRuleDrawer.tsx',
      'components/routing/EditRuleDrawer.tsx',
    ]) {
      const src = baca(berkas);
      expect(src).not.toContain('failover-smart-combo');
      expect(src).toContain('combo-gpt4o');
      // Penjaga: generator TIDAK disentuh.
      expect(src).toContain('combo-${bersih.models[0]');
    }
  });

  it('placeholder "direct-gpt4o" mode model_only dipertahankan', () => {
    for (const berkas of [
      'components/routing/CreateRuleDrawer.tsx',
      'components/routing/EditRuleDrawer.tsx',
    ]) {
      expect(baca(berkas)).toContain('direct-gpt4o');
    }
  });
});

describe('B-1149: aria-label "Buka Command Palette" di Header', () => {
  it('nama Inggris hilang; "Buka Palet Perintah Cepat" tampil di kedua tombol', () => {
    const src = baca('components/layout/Header.tsx');
    expect(src).not.toContain('Buka Command Palette');
    expect(src).toContain("t('umum.bukaPalet')");
    expect(src).toContain("t('umum.bukaPaletPintasan')");
  });

  it('spec pengunci yang mengunci nama lama ikut diperbarui', () => {
    expect(baca('App.spec.tsx')).toContain(
      'Buka Palet Perintah Cepat (Ctrl+K atau ⌘K)',
    );
    expect(baca('components/layout/Header.spec.tsx')).toContain(
      'Buka Palet Perintah Cepat',
    );
    expect(baca('App.spec.tsx')).not.toContain('Buka Command Palette');
    expect(baca('components/layout/Header.spec.tsx')).not.toContain(
      'Buka Command Palette',
    );
  });
});

describe('B-1158: "icon" di cabang non-kustom tooltip kartu provider', () => {
  it('"Klik icon provider" hilang; "Klik ikon penyedia" tampil', () => {
    const src = baca('components/providers/ProviderCard.tsx');
    expect(src).not.toContain('Klik icon provider');
    expect(src).toContain("t('penyedia.ikonTitle')");
  });
});

describe('B-1161: parenthetical "(unlimited)" di keunggulan Cloudflare', () => {
  it('"(unlimited)" hilang; kalimat tanpa parenthetical tampil', () => {
    const src = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(src).not.toContain('tanpa batas (unlimited)');
    expect(src).toContain('egress.keunggulanCfIsi'); expect(kamusId['egress.keunggulanCfIsi']).toContain('Kuota gratis tanpa batas, fitur auto-caching prompt');
  });
});

const MOCK_REQUEST: RequestLog = {
  id: 'req-1',
  request_id: 'req-uji-1',
  provider_id: 'openai-main',
  provider_name: 'OpenAI Production',
  model_id: 'gpt-4o',
  requested_model: 'gpt-4o',
  status_code: 200,
  duration_ms: 180,
  prompt_tokens: 150,
  completion_tokens: 200,
  total_tokens: 350,
  cost_usd: '0.000700',
  client_ip: '127.0.0.1',
  is_stream: false,
  created_at: '2026-11-14T10:00:00Z',
};

describe('B-1162: "request" di aria-label kartu permintaan ponsel', () => {
  it('"Buka detail request" hilang; "Buka detail permintaan" tampil', () => {
    const src = baca('components/requests/RequestCardMobile.tsx');
    expect(src).not.toContain('Buka detail request');
    expect(src).toContain('permintaan.bukaDetailRingkasanAria'); expect(kamusId['permintaan.bukaDetailRingkasanAria']).toContain('Buka detail permintaan');
  });

  it('render: kartu bernama ringkasan "Buka detail permintaan req-uji-1, …" (butir 13)', () => {
    render(<RequestCardMobile request={MOCK_REQUEST} onInspect={vi.fn()} />);
    expect(
      screen.getByRole('button', { name: /Buka detail permintaan req-uji-1, model/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Buka detail request/ }),
    ).not.toBeInTheDocument();
  });
});

describe('B-1163: nama sumber Inggris di banner gagal Dasbor', () => {
  it('"Gateway overview" + "recent requests" hilang; padanan tampil', () => {
    const src = baca('pages/Dashboard.tsx');
    expect(src).not.toContain('Gateway overview');
    expect(src).toContain("'dasbor.sumberRingkasanGateway'");
    expect(src).not.toContain('recent requests');
    expect(src).toContain("'dasbor.sumberPermintaanTerbaru'");
  });
});

describe('B-1165: kosakata formulir (6 situs)', () => {
  it('CommandPalette: "form pengaturan" → "formulir pengaturan"', () => {
    const src = baca('components/layout/CommandPalette.tsx');
    expect(src).not.toContain('Buka form pengaturan');
    expect(src).toContain("t('palet.subAturDomain')");
  });

  it('CreateProviderModal: "isian form" → "isian formulir"', () => {
    const src = baca('components/providers/CreateProviderModal.tsx') + baca('lib/useSubmitProviderBaru.ts');
    expect(src).not.toContain('isian form saat ini');
    expect(src).toContain("t('penyedia.gantiPresetPesan')");
  });

  it('CreateEgressDrawer: "field wajib" → "kolom wajib"', () => {
    const src = baca('components/egress/CreateEgressDrawer.tsx');
    // Hanya toast tampil yang diuji: dua kemunculan "field wajib" lain
    // adalah komentar kode (bukan teks tampil) dan dipertahankan.
    expect(src).not.toContain('Periksa kembali field wajib');
    expect(src).toContain('egress.periksaKolomWajib'); expect(kamusId['egress.periksaKolomWajib']).toContain('Periksa kembali kolom wajib yang belum terisi.');
  });

  it('ProviderIcons: "ke input di bawah ini" → "ke kolom di bawah ini"', () => {
    const src = baca('components/providers/ProviderIcons.tsx');
    expect(src).not.toContain('ke input di bawah ini');
    expect(kamusId['penyedia.presetHuggingFacePetunjuk']).toContain('ke kolom di bawah ini');
  });

  it('CLIApiKeyToolbar: "kotak input" → "kotak isian"', () => {
    const src = baca('components/cli/CLIApiKeyToolbar.tsx');
    expect(src).not.toContain('kotak input');
    expect(src).toContain("t('cli.kunciAktifTempelPesan'"); expect(kamusId['cli.kunciAktifTempelPesan']).toContain('kotak isian');
  });

  it('CredentialsTab: "Input API Key Manual" → "Masukkan Kunci API Manual"', () => {
    const src = baca('components/providers/FormTambahKredensial.tsx');
    expect(src + baca('components/providers/CredentialsTab.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx')).not.toContain('Input API Key Manual');
    expect(src).toContain("t('penyedia.masukkanKunciManual')");
  });

  it('penjaga: label harga token "Input"/"Output" di PricingDrawer dipertahankan', () => {
    const src = baca('components/providers/PricingDrawer.tsx');
    expect(src).toContain("label={t('penyedia.labelInput')}");
    expect(src).toContain("label={t('penyedia.labelOutput')}");
  });
});

describe('B-1166: "scope" di aria-label kartu kunci API', () => {
  it('"Konfigurasi scope model" hilang; "Konfigurasi cakupan model" tampil', () => {
    const src = baca('components/apikeys/APIKeyCard.tsx');
    expect(src).not.toContain('Konfigurasi scope model');
    expect(src).toContain("t('kunciApi.konfigurasiCakupanAria'");
  });

  it('render: tombol bernama "Konfigurasi cakupan model untuk Kunci Uji"', () => {
    const kunci: APIKey = {
      id: 'key-1',
      name: 'Kunci Uji',
      masked_key: 'sk-••••1234',
      scopes: [],
      allowed_models: [],
      allowed_providers: [],
      enabled: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    render(
      <ToastProvider>
        <APIKeyCard
          apiKey={kunci}
          onOpenAllowed={() => {}}
          onRotate={() => {}}
          onToggleEnabled={() => {}}
          onDelete={() => {}}
        />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));
    expect(
      screen.getByRole('button', {
        name: 'Konfigurasi cakupan model untuk Kunci Uji',
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Konfigurasi scope model/ }),
    ).not.toBeInTheDocument();
  });
});

describe('B-1167: "toggle" di toast galat perubahan status aturan', () => {
  it('"Gagal toggle aturan" hilang; "Gagal mengubah status aturan" tampil', () => {
    const src = baca('pages/RoutingRules.tsx');
    expect(src).not.toContain('Gagal toggle aturan');
    expect(src).toContain('perutean.gagalUbahStatusAturan'); expect(kamusId['perutean.gagalUbahStatusAturan']).toContain('Gagal mengubah status aturan');
  });
});

describe('B-1168: "mereset" di tooltip status sirkuit basi', () => {
  it('"sebelum mereset" hilang; "sebelum menyetel ulang" tampil', () => {
    const src = baca('components/health/CircuitBreakersPanel.tsx');
    expect(src).not.toContain('sebelum mereset');
    expect(src).toContain('perutean.sirkuitBasiJudul'); expect(kamusId['perutean.sirkuitBasiJudul']).toContain('sebelum menyetel ulang');
  });
});

describe('B-1169: "Hit"/"hits" di kartu cache Observabilitas', () => {
  it('judul + subteks Inggris hilang; "Rasio Kena Cache" + "kena / entri" tampil', () => {
    const src = baca('pages/Observability.tsx');
    expect(src).not.toContain('Status Cache Respons Hit');
    expect(src).toContain("t('observabilitas.rasioKenaCache')");
    expect(src).not.toContain('} hits / ${');
    expect(src).toContain("t('observabilitas.kenaEntri'");
  });
});

describe('B-1170: "Rules · Keys" di ringkasan cadangan', () => {
  it('"Rules · Keys" hilang; "Aturan · Kunci" tampil', () => {
    const src = baca('components/settings/BackupTab.tsx');
    expect(src).not.toContain('} Rules ·');
    expect(src).toContain("t('pengaturan.entitasJumlah', { model: tJamak('pengaturan.aturanJumlahSatu', 'pengaturan.aturanJumlahLain', backupStatus.routing_rules_count), penyedia: tJamak('pengaturan.kunciJumlahSatu', 'pengaturan.kunciJumlahLain', backupStatus.api_keys_count) })");
    expect(kamusId['pengaturan.entitasJumlah']).toBe('{model} · {penyedia}');
    expect(kamusId['pengaturan.aturanJumlahSatu']).toBe('{jumlah} Aturan'); expect(kamusId['pengaturan.aturanJumlahLain']).toBe('{jumlah} Aturan');
    expect(src).not.toContain(' Keys`');
    expect(kamusId['pengaturan.kunciJumlahSatu']).toBe('{jumlah} Kunci'); expect(kamusId['pengaturan.kunciJumlahLain']).toBe('{jumlah} Kunci');
  });
});

describe('B-1171: "raw key" di toast toolbar kunci CLI', () => {
  it('"salinan raw key" hilang; "salinan kunci mentah" tampil; field kode dipertahankan', () => {
    const src = baca('components/cli/CLIApiKeyToolbar.tsx');
    expect(src).not.toContain('salinan raw key');
    expect(src).toContain("t('cli.kunciAktifTempelPesan'"); expect(kamusId['cli.kunciAktifTempelPesan']).toContain('salinan kunci mentah');
    // Penjaga: `raw_key` sebagai nama field kode bukan teks tampil.
    expect(src).toContain('k.raw_key');
  });
});

describe('B-1172: "audit log" di deskripsi opsi anggaran', () => {
  it('"di audit log" hilang; "di log audit" tampil', () => {
    const src = baca('components/budgets/CreateBudgetDrawer.tsx');
    expect(src).not.toContain('di audit log');
    expect(src).toContain("description: t('anggaran.peringatanDeskripsi')"); expect(kamusId['anggaran.peringatanDeskripsi']).toContain('di log audit');
  });
});

describe('B-1189: satu bentuk label cakupan "Per Kunci API"', () => {
  it('kedua drawer memakai "Per Kunci API"', () => {
    const anggaran = baca('components/budgets/CreateBudgetDrawer.tsx');
    expect(anggaran).not.toContain("label: 'Per API Key'");
    expect(anggaran).toContain("label: t('anggaran.perKunciApi')"); expect(kamusId['anggaran.perKunciApi']).toBe('Per Kunci API');
    const batasLaju = baca('components/budgets/CreateRateLimitDrawer.tsx');
    expect(batasLaju).toContain("label: t('anggaran.perKunciApiDisarankan')"); expect(kamusId['anggaran.perKunciApiDisarankan']).toBe('Per Kunci API (Disarankan)');
    expect(batasLaju).not.toContain("label: 'Per API Key'");
  });

  it('instruksi auth yang mencampur keduanya disamakan ke "Kunci API"', () => {
    const src = baca('components/providers/ProviderIcons.tsx');
    expect(src).not.toContain('buat API Key baru di menu Settings > Kunci API');
    expect(kamusId['penyedia.presetAnthropicPetunjuk']).toContain('buat Kunci API baru di menu Settings > Kunci API');
    expect(src).not.toContain('buat API Key baru di menu Codestral/Kunci API');
    expect(kamusId['penyedia.presetMistralPetunjuk']).toContain('buat Kunci API baru di menu Codestral/Kunci API');
  });
});

describe('Batas MR-3 (penjaga): yang dinyatakan TIDAK disentuh tetap ada', () => {
  it('hasil terkunci B-1088 di components/cli/types.ts tetap ada', () => {
    const src = baca('components/cli/types.ts');
    // PR-I5: fallback B-1088 kini kunci kamus (nilai id identik).
    expect(src).toContain("let description = t('cli.deskripsiComboKaskade');");
  });
});
