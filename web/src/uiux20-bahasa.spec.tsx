import { describe, it, expect } from 'vitest';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber as baca } from './test/mock-bersama';

// Putaran Bersih UI/UX #20 — Lane 4 (B-1075..B-1081):
// spec pengunci ditulis MERAH-DULU di atas basis 31899c16.
// Pola sensus sumber mengikuti bahasa-semantik19.spec.tsx
// (per berkas: frasa Inggris lama hilang, padanan Indonesia tampil).
// Batas yang TIDAK disentuh ikut dikunci di sini sebagai penjaga:
// penanda PRODUKSI APIKeyCard (B-1111 #22), nama pemeriksa SystemHealthSection,
// "SEMUA SISTEM OK", "Auto-Failover"/"Failover"/"Round Robin"/
// "Upstream"/"Direct (Tanpa Proxy)" (glos), generator deskripsi aturan
// Inggris-sebagai-data (MR-5/1), dan label tombol mode CLIToolCard
// ("1. Model"/"2. Perutean"/"3. Combo" — hanya tooltip-nya yang diterjemahkan; label "2. Routing" menjadi "2. Perutean" pada sapuan B-1670).

describe('B-1075: kata status gateway "Live"/"Online" menjadi "Aktif"', () => {
  it('Header: "Gateway Online"/"Online" hilang, "Gateway Aktif"/"Aktif" tampil', () => {
    const src = baca('components/layout/Header.tsx');
    expect(src).not.toContain("'Gateway Online'");
    expect(src).not.toContain("'Online'");
    expect(src).toContain("t('umum.gatewayAktif')");
    expect(src).toContain("t('umum.aktif')");
    // Keadaan lawan tetap: offline sudah Indonesia.
    expect(src).toContain("t('umum.gatewayTidakTersedia')");
    expect(src).toContain("t('umum.terputus')");
  });

  it('Sidebar: title/sr-only "Gateway Live" dan teks "Live" hilang, "Aktif" tampil', () => {
    const src = baca('components/layout/Sidebar.tsx');
    expect(src).not.toContain("'Gateway Live'");
    expect(src).not.toMatch(/>\s*'Live'\s*:/);
    // Refaktor UI/UX Des 2026: status gateway dibuang dari bilah sisi —
    // Header adalah satu-satunya tempatnya; kosakata B-1075 dikunci di sana.
    expect(src).not.toContain('useGatewayStatus');
    const header = baca('components/layout/Header.tsx');
    expect(header).not.toContain("'Gateway Live'");
    expect(header).toContain("t('umum.gatewayAktif')");
    expect(header).toContain("t('umum.aktif')");
    expect(header).toContain("t('umum.terputus')");
  });

  it('Observability: judul seksi "Server Live & Pool Koneksi" menjadi "Server Aktif & Pool Koneksi"', () => {
    // Refaktor UI/UX Des 2026: kartu itu dilebur ke panel Runtime
    // Kesehatan Sistem (berjudul h2 + aria-labelledby); kosakata
    // "Live" tetap tidak boleh kembali di kedua berkas.
    const runtime = baca('components/health/PanelRuntime.tsx');
    expect(baca('pages/Observability.tsx') + runtime).not.toContain('Server Live & Pool Koneksi');
    expect(runtime).toContain('aria-labelledby={idJudul}');
    expect(runtime).toContain("{t('kesehatan.runtimeJudul')}");
  });
});

describe('B-1076: tooltip tiga tombol mode CLIToolCard berbahasa Indonesia', () => {
  it('ketiga tooltip Inggris hilang, padanan B-1057 tampil', () => {
    const src = baca('components/cli/CLIToolCard.tsx');
    expect(src).not.toContain('title="Direct passthrough ke satu model tanpa failover"');
    expect(src).not.toContain('title="Routing failover dinamis ke aturan rute"');
    expect(src).not.toContain('title="Smart Tiered Cascade (Hemat/Cepat -> Flagship Fallback)"');
    expect(src).toContain("title={t('cli.modeModelTitle')}"); expect(kamusId['cli.modeModelTitle']).toBe('Terusan langsung ke satu model tanpa failover');
    expect(src).toContain("title={t('cli.modePeruteanTitle')}"); expect(kamusId['cli.modePeruteanTitle']).toBe('Perutean failover dinamis ke aturan rute');
    expect(src).toContain("title={t('cli.modeComboTitle')}"); expect(kamusId['cli.modeComboTitle']).toBe('Failover & Kaskade Combo Cerdas (Hemat/Cepat → Cadangan Unggulan)');
  });

  it('label tombol mode yang terlihat ("1. Model"/"2. Perutean"/"3. Combo")', () => {
    const src = baca('components/cli/CLIToolCard.tsx');
    expect(src).toContain("{t('cli.modeModelTombol')}"); expect(kamusId['cli.modeModelTombol']).toBe('1. Model');
    expect(src).toContain("{t('cli.modePeruteanTombol')}"); expect(kamusId['cli.modePeruteanTombol']).toBe('2. Perutean');
    expect(src).toContain("{t('cli.modeComboTombol')}"); expect(kamusId['cli.modeComboTombol']).toBe('3. Combo');
  });
});

describe('B-1077: kata "Custom" menjadi "Kustom" di tiga permukaan provider manual', () => {
  it('ProviderCard: chip "Custom" menjadi "Kustom"', () => {
    const src = baca('components/providers/ProviderCard.tsx');
    expect(src).not.toMatch(/>\s*Custom\s*</);
    expect(src).toContain("{t('penyedia.kustom')}");
  });

  it('Providers: chip drawer "Custom Provider" menjadi "Penyedia Kustom"', () => {
    const src = baca('pages/Providers.tsx') + baca('components/providers/DrawerProvider.tsx');
    expect(src).not.toContain('Custom Provider');
    expect(src).toContain("{t('penyedia.penyediaKustom')}");
  });

  it('CreateProviderModal: ubin "Custom Manual" + aria-label menjadi "Pilih Penyedia Kustom Manual"', () => {
    // B-1904 R7 tahap 2: pemilih preset + banner pindah ke
    // PemilihPresetProvider.tsx — penjaga membaca induk + anak,
    // assertion sama (negatif tetap menjangkau keduanya).
    const src = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/PemilihPresetProvider.tsx');
    expect(src).not.toContain('Custom Manual');
    expect(src).not.toContain('Pilih Custom Manual Provider');
    expect(src).toContain("aria-label={t('penyedia.pilihKustomManualAria')}");
    expect(src).toContain(">{t('penyedia.kustomManual')}</span>");
  });
});

describe('B-1078: judul kotak info OAuth berbahasa Indonesia', () => {
  it('"OAuth Multi-Account Auto-Refresh" menjadi "OAuth Multi-Akun & Segarkan Otomatis"', () => {
    // B-1904 R7 tahap 1: tab autentikasi pindah ke
    // TabAutentikasiProvider.tsx — penjaga membaca induk + anak,
    // assertion sama (negatif tetap menjangkau keduanya).
    const src = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/TabAutentikasiProvider.tsx');
    expect(src).not.toContain('OAuth Multi-Account Auto-Refresh');
    expect(src).toContain("t('penyedia.oauthMultiAkun')");
  });
});

describe('B-1079: kategori pemeriksa + lencana ringkasan SystemHealthSection', () => {
  // Refaktor UI/UX Des 2026: SystemHealthSection dipecah — kedua situs
  // definisi pemeriksaan (awal + hasil uji) kini di health/pemeriksaan.ts
  // dan lencana ringkasannya di health/PanelPemeriksaan.tsx.
  const sumberPemeriksaan = () =>
    baca('components/health/pemeriksaan.ts') + baca('components/health/PanelPemeriksaan.tsx');

  it('kelima kategori Inggris menjadi Indonesia di kedua situs definisi', () => {
    const src = sumberPemeriksaan();
    expect(src).not.toContain("category: 'Core System'");
    expect(src).not.toContain("category: 'Cache & Memory'");
    expect(src).not.toContain("category: 'Persistence'");
    expect(src).not.toContain("category: 'Reliability'");
    expect(src).not.toContain("category: 'Workers'");
    for (const kategori of ['cekIntiKategori', 'cekCacheKategori', 'cekDbKategori', 'cekBreakerKategori', 'cekSupervisorKategori']) {
      expect(src.split(`categoryKunci: 'observabilitas.${kategori}'`).length - 1).toBe(2);
    }
  });

  it('lencana "ADA SISTEM OFFLINE" menjadi "ADA SISTEM LURING"', () => {
    const src = sumberPemeriksaan();
    expect(src).not.toContain('ADA SISTEM OFFLINE');
    expect(src).toContain("label: t('observabilitas.lencanaLuring')");
  });

  // B-1124 (Putaran #22): keputusan berubah — kelima nama pemeriksa
  // kini DITERJEMAHKAN (bukan lagi dipertahankan seperti vonis #20);
  // "SEMUA SISTEM OK" tetap dipertahankan. Hitungan 2 situs per nama
  // sejajar asersi kategori B-1079 di atas.
  it('nama pemeriksa berbahasa Indonesia; "SEMUA SISTEM OK" dipertahankan', () => {
    const src = sumberPemeriksaan();
    for (const lama of [
      'Gateway Core & HTTP Proxy',
      'Redis Response Caching Engine',
      'PostgreSQL Database & Pool',
      'Upstream Circuit Breakers',
      'Background Task Supervisor',
    ]) {
      expect(src).not.toContain(`name: '${lama}'`);
    }
    for (const nama of [
      'cekIntiNama',
      'cekCacheNama',
      'cekDbNama',
      'cekBreakerNama',
      'cekSupervisorNama',
    ]) {
      expect(src.split(`nameKunci: 'observabilitas.${nama}'`).length - 1).toBe(2);
    }
    expect(src).toContain("label: t('observabilitas.lencanaSemuaOk')");
  });
});

describe('B-1080: toast jalur proxy memakai "Langsung (Tanpa Proksi)"', () => {
  it('SettingsTab meneruskan "Langsung (Tanpa Proksi)" di kedua jalur (klik + keyboard)', () => {
    const src = baca('components/providers/SettingsTab.tsx');
    expect(src).not.toContain('Direct Outbound (Tanpa Proxy)');
    expect(src.split("handleSelectProxyPreset(null, t('penyedia.langsungTanpaProksi'))").length - 1).toBe(2);
  });

  it('batas: label ubin "Direct (Tanpa Proxy)" (terglos) TIDAK diubah', () => {
    const src = baca('components/providers/SettingsTab.tsx');
    expect(src).toContain(">{t('penyedia.langsungDirect')}</span>");
  });
});

describe('B-1081: sisa kata Inggris satu-kata', () => {
  it('Sidebar: tooltip "Keluar (Logout)" menjadi "Keluar"', () => {
    const src = baca('components/layout/Sidebar.tsx');
    expect(src).not.toContain('Keluar (Logout)');
    expect(src).toContain("content={t('navigasi.keluar')}");
    // aria-label tombol sudah benar — jangan berubah.
    expect(src).toContain("aria-label={t('navigasi.keluarAkun')}");
  });

  it('Webhooks: judul "Respons / Error" menjadi "Respons / Galat"', () => {
    // B-1904 R7 tahap 3: modal detail pindah ke DrawerPengiriman.
    const src = baca('components/webhooks/DrawerPengiriman.tsx');
    expect(src + baca('pages/Webhooks.tsx')).not.toContain('Respons / Error');
    expect(src).toContain("{t('webhook.responsGalat')}</h3>"); expect(kamusId['webhook.responsGalat']).toBe('Respons / Galat');
  });
});

describe('Batas MR-4 (penjaga): yang dinyatakan TIDAK disentuh tetap ada', () => {
  it('penanda PRODUKSI APIKeyCard (B-1111 #22: "LIVE" menjadi "PRODUKSI")', () => {
    const src = baca('components/apikeys/APIKeyCard.tsx');
    expect(src).toContain('PRODUKSI');
    expect(src).not.toContain('LIVE');
  });

  it('generator deskripsi aturan Inggris-sebagai-data (MR-5/1) tidak disentuh', () => {
    const src = baca('components/routing/RuleCard.tsx');
    expect(src).toContain('Smart Tiered Cascade:');
  });

  it('"Auto-Failover" sebagai label alur kaskade CLIToolCard dipertahankan', () => {
    const src = baca('components/cli/CLIToolCard.tsx');
    expect(src).toContain('Auto-Failover');
  });
});
