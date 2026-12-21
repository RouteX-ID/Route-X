import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RequestFilterBar } from './components/requests/RequestFilterBar';
import { ComboBuilder } from './components/routing/ComboBuilder';
import { RuleCard } from './components/routing/RuleCard';
import { QuickStartGuide } from './components/dashboard/QuickStartGuide';
import { ToastProvider } from './context/ToastContext';
import type { ComboPipeline } from './lib/rulePipeline';
import type { Model, Provider, RoutingRule } from './types';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber as baca } from './test/mock-bersama';

// Putaran Bersih UI/UX #21 — Kosakata (B-1093, B-1095, B-1096, B-1097,
// B-1099, B-1102): spec pengunci ditulis MERAH-DULU di atas basis
// fad439b0. Pola sensus sumber mengikuti uiux20-bahasa.spec.tsx
// (per berkas: frasa Inggris lama hilang, padanan Indonesia tampil),
// ditambah render komponen yang tampil tanpa mock API — pustaka asli
// (ToastProvider & FocusTrap nyata, tanpa mock).
// Yang TIDAK disentuh ikut dikunci sebagai penjaga: mekanisme live
// region B-1066 (role="status" Observability), "flagship" QuickStartGuide
// (jatah B-1086 pekerja MR-1), lencana "Failover Otomatis", kutipan
// "Create API key" + "Client ID / Secret" ProviderIcons, chip
// "429/5xx Failover" RuleCard, dan deskripsi preset ProviderIcons :111
// (data mati, jatah B-1089 pekerja MR-1). Pengenal kode (liveTestLatency,
// handleTestLive, value.attempts, max_attempts) dipertahankan — yang
// diterjemahkan hanya kata tampil-pengguna.

describe('B-1093: kosakata "Live" pada fitur uji menjadi "Langsung"', () => {
  it('Observability: tombol + aria-label + toast memakai "Latensi", bukan "Live"', () => {
    // Refaktor UI/UX Des 2026: tombol Uji Latensi pindah dari kepala
    // Observabilitas ke kepala Kesehatan Sistem (pages/SystemHealth).
    expect(baca('pages/Observability.tsx')).not.toContain("t('observabilitas.ujiLatensi')");
    const src = baca('pages/SystemHealth.tsx');
    expect(src).not.toContain("'Test Live'");
    expect(src).not.toContain('`Live: ${liveTestLatency}ms`');
    expect(src).not.toContain('aria-label="Uji latensi live gateway"');
    expect(src).not.toContain('Uji live berhasil: latensi');
    expect(src).not.toContain('Uji live gagal:');
    // B-1817: label fitur diganti "Uji Langsung" -> "Uji Latensi" agar
    // tegas berbeda dari tombol "Uji Langsung Gateway" di Kesehatan
    // Sistem (dua label hampir identik di satu halaman membingungkan);
    // kunci B-1093 (tanpa kata "Live") tetap berlaku penuh.
    expect(src).toContain("t('observabilitas.ujiLatensi')");
    expect(src).toContain("t('observabilitas.latensiTombol', { ms: latensiMs })");
    expect(src).toContain("aria-label={t('observabilitas.ujiLatensiAria')}");
    expect(src).toContain("t('observabilitas.ujiLatensiBerhasil'");
    expect(src).toContain("t('observabilitas.ujiLatensiGagal'");
  });

  it('Observability: mekanisme live region B-1066 TIDAK disentuh', () => {
    // Refaktor UI/UX Des 2026: live region hasil Uji Latensi ikut
    // pindah ke Kesehatan Sistem; Observabilitas tetap punya live
    // region untuk peringatan muatan parsial.
    for (const rel of ['pages/Observability.tsx', 'pages/SystemHealth.tsx']) {
      const src = baca(rel);
      expect(src, rel).toContain('role="status"');
      expect(src, rel).toContain('aria-live="polite"');
    }
  });

  it('SystemHealthSection: lima detail pemeriksa + toast + judul + tombol memakai "Langsung"', () => {
    // Refaktor UI/UX Des 2026: SystemHealthSection dipecah ke
    // components/health (logika, hook uji, panel) — penjaga membaca
    // ketiganya; deskripsi "Daftar periksa" kini milik panel Pemeriksaan.
    const src =
      baca('components/health/pemeriksaan.ts') +
      baca('components/health/useUjiLangsung.ts') +
      baca('components/health/PanelPemeriksaan.tsx');
    expect(src).not.toContain('jalankan Uji Live');
    expect(src).not.toContain('Uji kesehatan live berhasil');
    expect(src).not.toContain("'Diagnosa Live OK'");
    expect(src).not.toContain('Uji live gagal');
    expect(src).not.toContain('Uji live diagnostik');
    expect(src).not.toContain('Checklist uji live');
    expect(src).not.toContain("'Uji Live Gateway'");
    expect(src).not.toContain('Uji live terakhir gagal');
    expect(src).toContain("'observabilitas.belumDiujiDetail'");
    expect(src).toContain("t('observabilitas.toastNominal'");
    expect(src).toContain("t('observabilitas.diagnosaOk')");
    expect(src).toContain("'observabilitas.ujiGagalDetail'");
    expect(src).toContain("t('observabilitas.ujiGagalToast'");
    // B-1662 (PR #14): "Checklist" diganti padanan "Daftar periksa".
    expect(src).toContain("t('kesehatan.pemeriksaanDeskripsi')");
    expect(src).toContain("t('observabilitas.ujiLangsungGateway')");
    expect(src).toContain("t('observabilitas.penandaUjiGagal'");
  });

  it('CommandPalette: subtitle navigasi diagnostik memakai "uji langsung"', () => {
    const src = baca('components/layout/CommandPalette.tsx');
    expect(src).not.toContain('Checklist uji live gateway');
    // Refaktor UI/UX Des 2026: subjudul entri navigasi palet kini dibaca
    // dari peta navigasi (t(nav.sub)); entri Kesehatan Sistem membawa
    // kunci palet.subKesehatan di lib/navigasi.ts.
    expect(src).toContain('subtitle: t(nav.sub)');
    expect(baca('lib/navigasi.ts')).toContain("sub: 'palet.subKesehatan'");
    expect(kamusId['palet.subKesehatan']).toMatch(/langsung/i);
    expect(kamusId['palet.subKesehatan']).not.toMatch(/\blive\b/i);
  });
});

describe('B-1095: "request" menjadi "Permintaan" di 7 situs', () => {
  it('RequestFilterBar: grup filter + placeholder + aria-label pencarian', () => {
    const src = baca('components/requests/RequestFilterBar.tsx');
    expect(src).not.toContain('Filter status request');
    expect(src).not.toContain('Cari ID request, model, atau provider...');
    expect(src).not.toContain('Cari request berdasarkan ID request');
    expect(src).toContain('permintaan.filterStatusAria'); expect(kamusId['permintaan.filterStatusAria']).toContain('Filter status permintaan');
    expect(src).toContain('permintaan.cariPlaceholder'); expect(kamusId['permintaan.cariPlaceholder']).toContain('Cari permintaan…');
    expect(src).toContain('permintaan.cariAria'); expect(kamusId['permintaan.cariAria']).toContain('Cari permintaan berdasarkan ID permintaan');
  });

  it('ComboBuilder: teks bantu strategi + anggaran memakai "permintaan"', () => {
    const src = baca('components/routing/ComboBuilder.tsx');
    expect(src).not.toContain('saat request tiba');
    expect(src).not.toContain('request upstream, lalu berhenti');
    expect(src).toContain('perutean.catatanLatensiTerendah'); expect(kamusId['perutean.catatanLatensiTerendah']).toContain('saat permintaan tiba');
    expect(src).toContain('perutean.catatanPermintaanLain'); expect(kamusId['perutean.catatanPermintaanLain']).toContain('permintaan upstream'); expect(kamusId['perutean.catatanAnggaranAkhir']).toContain(', lalu berhenti.');
  });

  it('Client + Users: pesan konfirmasi hapus + catatan peran memakai "permintaan"', () => {
    // B-1904 R7 Client tahap 4: pesan cabut pindah ke hook kelola.
    const klien = baca('pages/Client.tsx') + baca('lib/useKelolaKunciKlien.ts');
    expect(klien).not.toContain('Riwayat request milik kunci ini');
    // PR-I5: pesan kini kunci kamus; nilai id memuat frasa lama persis.
    expect(klien).toContain("t('client.cabutKunciPesan'");
    expect(kamusId['client.cabutKunciPesan']).toContain('Riwayat permintaan milik kunci ini');
    expect(klien).toContain("t('client.hapusCatatanKunciPesan'");
    expect(kamusId['client.hapusCatatanKunciPesan']).toContain('Riwayat permintaan milik kunci ini');
    // B-1904 R7 Users tahap 2-3: penjaga negatif atas halaman+anak;
    // petunjuk ubah peran kini di drawer detail anak.
    expect(baca('pages/Users.tsx') + baca('components/users/DrawerBuatPengguna.tsx') + baca('components/users/DrawerDetailPengguna.tsx')).not.toContain('pada request berikutnya');
    expect(baca('components/users/DrawerDetailPengguna.tsx')).toContain("t('pengguna.petunjukUbahPeran')");
    expect(kamusId['pengguna.petunjukUbahPeran']).toContain('pada permintaan berikutnya');
  });
});

describe('B-1096: "attempt(s)" menjadi "{n} percobaan"', () => {
  it('ComboBuilder: anggaran tampil "{n} percobaan" tanpa logika plural Inggris', () => {
    const src = baca('components/routing/ComboBuilder.tsx');
    expect(src).not.toContain("attempt{value.attempts > 1 ? 's' : ''}");
    expect(src).not.toContain('Anggaran Attempts');
    expect(src).toContain('perutean.anggaranSatu'); expect(kamusId['perutean.anggaranLain']).toContain('Anggaran: {jumlah} percobaan');
    expect(src).toContain('perutean.anggaranPercobaan'); expect(kamusId['perutean.anggaranPercobaan']).toContain('Anggaran Percobaan');
  });

  it('RuleCard: hitung percobaan kartu combo memakai "percobaan"', () => {
    const src = baca('components/routing/RuleCard.tsx');
    expect(src).not.toContain('{rule.max_attempts} attempts');
    expect(src).toContain('perutean.percobaanSatu'); expect(kamusId['perutean.percobaanLain']).toContain('{jumlah} percobaan');
  });

  it('situs tambahan (terlewat sensus): pesan galat validasi rulePipeline memakai "percobaan"', () => {
    // validasiPipeline dirender ke pengguna lewat blok galat ComboBuilder
    // + drawer aturan — kata yang sama di permukaan yang sama.
    const src = baca('lib/rulePipeline.ts');
    expect(src).not.toContain('Anggaran attempts harus bilangan bulat');
    expect(src).toContain('perutean.validasiAnggaran'); expect(kamusId['perutean.validasiAnggaran']).toContain('Anggaran percobaan harus bilangan bulat');
  });
});

describe('B-1097: "bypass" menjadi padanan Indonesia', () => {
  it('Egress: deskripsi empty-state memakai "melewati pemblokiran"', () => {
    const src = baca('pages/Egress.tsx');
    expect(src).not.toContain('bypass pemblokiran wilayah AI');
    expect(src).toContain('egress.tambahProksiDeskripsi'); expect(kamusId['egress.tambahProksiDeskripsi']).toContain('melewati pemblokiran wilayah AI');
  });

  it('RuleCard: chip "Context Bypass" menjadi "Lewat Konteks"', () => {
    // Keputusan: "Lewat Konteks" — kata kerja "lewat" sejajar "melewati"
    // di Egress, dan "Konteks" mempertahankan nama kemampuan (bukan
    // "Konteks Bypass" yang masih menyimpan kata Inggrisnya).
    const src = baca('components/routing/RuleCard.tsx');
    expect(src).not.toContain('Context Bypass');
    expect(src).toContain('perutean.lewatKonteks'); expect(kamusId['perutean.lewatKonteks']).toContain('Lewat Konteks');
    // Chip tetangga dipertahankan sebagai glos berkode.
    expect(src).toContain('429/5xx Failover');
  });
});

describe('B-1099: prosa resep QuickStartGuide berbahasa Indonesia', () => {
  it('kartu + judul modal + isi resep "uptime" memakai padanan Indonesia', () => {
    const src = baca('components/dashboard/QuickStartGuide.tsx');
    expect(src).not.toContain('Anti-Downtime');
    expect(src).not.toContain('sibuk/error');
    expect(src).not.toContain('Resep: Anti-Downtime dengan Auto-Failover');
    expect(src).not.toContain('lonjakan error atau limit kuota');
    expect(src).not.toContain('mengalihkan request ke Anthropic');
    expect(src).not.toContain('recovery otomatis');
    expect(src).toContain("t('dasbor.panduanAntiGangguan')");
    const kamus = baca('lib/bahasa/kamus-id.ts');
    expect(kamus).toContain('sibuk/galat');
    expect(src).toContain("t('dasbor.panduanResepUptimeJudul')");
    expect(kamus).toContain('lonjakan galat atau batas kuota');
    expect(kamus).toContain('mengalihkan permintaan ke Anthropic');
    expect(kamus).toContain('pemulihan otomatis');
  });

  it('penjaga: "flagship" sudah diganti "model unggulan" oleh B-1086 (!159, mendarat) + lencana "Failover Otomatis" tetap', () => {
    const src = baca('components/dashboard/QuickStartGuide.tsx');
    // B-1086 (MR-1 !159) mendarat sebelum rebase putaran-1: "model flagship"
    // → "model unggulan" (2 situs). Penjaga ini kini mengunci hasil !159,
    // bukan lagi frasa lama yang sudah tidak ada di main.
    expect(src).not.toContain('model flagship');
    expect(src).not.toContain('flagship');
    expect(baca('lib/bahasa/kamus-id.ts')).toContain('model unggulan');
    expect(src).toContain("t('dasbor.panduanFailoverOtomatis')");
  });
});

describe('B-1102: instruksi auth ProviderIcons memakai "buat" + "segarkan-otomatis"', () => {
  it('tiga instruksi "generate" menjadi "buat API key/Key baru"', () => {
    const src = baca('components/providers/ProviderIcons.tsx');
    expect(src).not.toContain('generate API key baru');
    expect(src).not.toContain('generate API Key baru');
    expect(src).not.toContain('generate Key baru');
    // PR-I3: instruksi preset kini kunci kamus — nilai id di kamus.
    expect(kamusId['penyedia.presetFireworksPetunjuk']).toContain('buat API key baru berawalan fw_');
    expect(kamusId['penyedia.presetDeepSeekPetunjuk']).toContain('buat API Key baru, lalu salin');
    expect(kamusId['penyedia.presetNovitaPetunjuk']).toContain('buat Key baru pada menu Key Management');
  });

  it('instruksi OAuth memakai "segarkan-otomatis", bukan "auto-refresh"', () => {
    const src = baca('components/providers/ProviderIcons.tsx');
    expect(src).not.toContain('mengaktifkan auto-refresh tanpa');
    expect(kamusId['penyedia.presetAntigravityPetunjuk']).toContain('mengaktifkan segarkan-otomatis tanpa');
  });

  it('situs tambahan (terlewat sensus): teks bantuan OAuth CredentialsTab memakai "segarkan-otomatis"', () => {
    // Bantuan "OAuth Token Exchange Engine" menulis frasa yang sama
    // dengan instruksi preset :123 — satu konsep, satu kata.
    const src = baca('components/providers/FormTambahKredensial.tsx');
    expect(src + baca('components/providers/CredentialsTab.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx')).not.toContain('mengaktifkan auto-refresh tanpa input');
    expect(src).toContain("t('penyedia.mesinPertukaranDeskripsi')");
  });

  it('penjaga: kutipan "Create API key" + "Client ID / Secret" dipertahankan', () => {
    expect(kamusId['penyedia.presetGooglePetunjuk']).toContain('Create API key');
    expect(kamusId['penyedia.presetAntigravityPetunjuk']).toContain('Client ID / Secret');
  });
});

// ---- Render (pustaka asli, tanpa mock API) ----

const propsFilterDasar = {
  activeTab: 'all' as const,
  onTabChange: vi.fn(),
  search: '',
  onSearchChange: vi.fn(),
  onProviderFilterChange: vi.fn(),
  providers: [],
};

describe('B-1095 (render): RequestFilterBar menampilkan "Permintaan"', () => {
  it('placeholder + nama grup filter memakai "permintaan"', () => {
    render(<RequestFilterBar {...propsFilterDasar} />);
    expect(
      screen.getByPlaceholderText('Cari permintaan…'),
    ).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Filter status permintaan' })).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/Cari ID request/)).not.toBeInTheDocument();
  });
});

const buatModel = (model_id: string, display_name: string): Model => ({
  id: `uuid-${model_id}`,
  model_id,
  display_name,
  capabilities: [],
  enabled: true,
  routing_priority: 0,
  created_at: '',
  updated_at: '',
});

const MODELS = [buatModel('gpt-5', 'GPT-5'), buatModel('gemini-2-5-pro', 'Gemini 2.5 Pro')];

describe('B-1095 + B-1096 (render): ComboBuilder menampilkan "permintaan" + "percobaan"', () => {
  it('anggaran tampil "3 percobaan" + label "Anggaran Percobaan" + "3 permintaan upstream"', () => {
    const value: ComboPipeline = { strategy: 'priority', attempts: 3, models: ['gpt-5'] };
    render(
      <ComboBuilder
        value={value}
        onChange={() => {}}
        alias=""
        onAliasChange={() => {}}
        models={MODELS}
      />,
    );
    expect(screen.getByText('Anggaran: 3 percobaan')).toBeInTheDocument();
    expect(screen.getByLabelText('Anggaran Percobaan')).toBeInTheDocument();
    expect(screen.getByText(/3 permintaan upstream, lalu berhenti/)).toBeInTheDocument();
    expect(screen.queryByText(/attempt/)).not.toBeInTheDocument();
  });

  it('strategi latensi terendah: teks bantu memakai "saat permintaan tiba"', () => {
    const value: ComboPipeline = { strategy: 'lowest_latency', attempts: 3, models: ['gpt-5'] };
    render(
      <ComboBuilder
        value={value}
        onChange={() => {}}
        alias=""
        onAliasChange={() => {}}
        models={MODELS}
      />,
    );
    expect(screen.getByText(/saat permintaan tiba/)).toBeInTheDocument();
    expect(screen.queryByText(/saat request tiba/)).not.toBeInTheDocument();
  });
});

const buatAturanCombo = (): RoutingRule => ({
  id: 'r-uji',
  name: 'aturan-uji',
  priority: 50,
  match_model_id: 'uuid-gpt-5',
  match_capabilities: [],
  strategy: 'priority',
  max_attempts: 3,
  backoff_ms: 200,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 2,
  enabled: true,
  created_at: '',
  updated_at: '',
  providers: [],
  description: 'Combo Prioritas: GPT-5 -> Gemini 2.5 Pro',
  pipeline: { strategy: 'priority', attempts: 3, models: ['gpt-5', 'gemini-2-5-pro'] },
  virtual_alias: 'murah-cerdas',
});

describe('B-1096 + B-1097 (render): RuleCard combo menampilkan "percobaan" + "Lewat Konteks"', () => {
  it('baris bawah kartu: "3 percobaan" + chip "Lewat Konteks"', () => {
    render(
      <RuleCard
        rule={buatAturanCombo()}
        models={MODELS}
        providers={[] as Provider[]}
        onEdit={vi.fn()}
        onConfigureProviders={vi.fn()}
        onToggle={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByText('3 percobaan')).toBeInTheDocument();
    expect(screen.getByText('Lewat Konteks')).toBeInTheDocument();
    expect(screen.queryByText(/attempts/)).not.toBeInTheDocument();
    expect(screen.queryByText('Context Bypass')).not.toBeInTheDocument();
  });
});

describe('B-1099 (render): resep "uptime" QuickStartGuide memakai padanan Indonesia', () => {
  it('kartu "Anti-Gangguan" membuka modal "Resep: Anti-Gangguan ..." + isi prosa Indonesia', () => {
    render(
      <ToastProvider>
        <QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} />
      </ToastProvider>,
    );
    // Kartu resep tampil dengan label baru (FocusTrap ASLI di Modal).
    fireEvent.click(screen.getByRole('button', { name: /Anti-Gangguan/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByText('Resep: Anti-Gangguan dengan Failover Otomatis Multi-Penyedia'),
    ).toBeInTheDocument();
    expect(screen.getByText(/lonjakan galat atau batas kuota/)).toBeInTheDocument();
    expect(screen.getByText(/mengalihkan permintaan ke Anthropic/)).toBeInTheDocument();
    expect(screen.getByText(/pemulihan otomatis/)).toBeInTheDocument();
    expect(screen.queryByText(/Anti-Downtime/)).not.toBeInTheDocument();
    expect(screen.queryByText(/lonjakan error/)).not.toBeInTheDocument();
  });

  it('kartu resep menampilkan "sibuk/galat", bukan "sibuk/error"', () => {
    render(
      <ToastProvider>
        <QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} />
      </ToastProvider>,
    );
    expect(screen.getByText(/sibuk\/galat/)).toBeInTheDocument();
    expect(screen.queryByText(/sibuk\/error/)).not.toBeInTheDocument();
  });
});
