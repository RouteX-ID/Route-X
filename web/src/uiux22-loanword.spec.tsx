import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { BudgetCard } from './components/budgets/BudgetCard';
import { CreateBudgetDrawer } from './components/budgets/CreateBudgetDrawer';
import { RequestFilterBar } from './components/requests/RequestFilterBar';
import { QuickStartGuide } from './components/dashboard/QuickStartGuide';
import { CLIEnvBanner, type CLIEnvBannerProps } from './components/cli/CLIEnvBanner';
import { ToastProvider } from './context/ToastContext';
import type { Budget } from './types';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber as baca } from './test/mock-bersama';

// Putaran Bersih UI/UX #22 — Keluarga loanword (B-1117, B-1118, B-1119,
// B-1120, B-1123, B-1124, B-1130, B-1131, B-1137): spec pengunci
// ditulis MERAH-DULU di atas basis 2ad13750. Pola sensus sumber
// mengikuti uiux21-kosakata.spec.tsx (per berkas: frasa Inggris lama
// hilang, padanan Indonesia tampil), ditambah render komponen yang
// tampil tanpa mock API — pustaka asli (ToastProvider & FocusTrap
// nyata, tanpa mock).
// Keputusan yang dikunci di sini:
// - B-1124: kelima nama pemeriksa DITERJEMAHKAN (bukan dipertahankan
//   sebagai nama komponen teknis) — kategori + detail sudah Indonesia.
// - B-1130: nama fitur "Auto-Loader Shell Host" DITERJEMAHKAN (bukan
//   dipertahankan) — cabang tetangga "Ekspor Cepat Terminal Laptop"
//   sudah Indonesia penuh.
// - "Worker", "Circuit Breaker", "Pool", "Shell Host" dipertahankan
//   sebagai glos teknis di dalam frasa Indonesia.
// Yang TIDAK disentuh ikut dikunci sebagai penjaga: tag ProviderIcons
// :388/:568 (jatah B-1112 pekerja MR-4), deskripsi preset ProviderIcons
// (data mati), pengenal kode (onReset/handleResetBudget/authLoginType,
// avgThroughputRps, kunci 'throughput', 'laptop-snippet',
// getToolCompleteSnippet), kutipan "Create API key" + "Client ID /
// Secret", dan "Failover Otomatis" (glos yang dipertahankan).

describe('B-1117: keluarga "Auto-Refresh" menjadi "segarkan-otomatis"', () => {
  it('CredentialsTab: toast + lencana + label worker memakai padanan Indonesia', () => {
    const src = baca('components/providers/CredentialsTab.tsx');
    const gabungan = src + baca('components/providers/FormTambahKredensial.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx');
    expect(gabungan).not.toContain('Auto-refresh aktif');
    expect(gabungan).not.toContain('Menunggu Auto-Refresh');
    expect(gabungan).not.toContain('Segera direfresh');
    expect(gabungan).not.toContain('Worker Auto-Refresh');
    expect(gabungan).toContain("t('penyedia.segarkanOtomatisAktif')");
    expect(src).toContain("t('penyedia.kedaluwarsaMenunggu')");
    expect(src).toContain("t('penyedia.kedaluwarsaDalamMenit'");
    // "Worker" dipertahankan sebagai istilah teknis.
    expect(gabungan).toContain("t('penyedia.workerSegarkanOtomatis')");
  });

  it('CreateProviderModal: toast + langkah progres memakai padanan Indonesia', () => {
    const src = baca('components/providers/CreateProviderModal.tsx') + baca('lib/useSubmitProviderBaru.ts');
    expect(src).not.toContain('Auto-refresh aktif');
    expect(src).not.toContain('mengaktifkan auto-refresh worker');
    expect(src).toContain("t('penyedia.akunGoogleDitambahkan'");
    expect(src).toContain("t('penyedia.menukarTokenOauthWorker')");
  });

  it('situs tambahan (terlewat sensus): label LiveRequestsFeed memakai "Segarkan-otomatis"', () => {
    const src = baca('components/dashboard/LiveRequestsFeed.tsx');
    expect(src).not.toContain('Auto-refresh (5s)');
    expect(src).toContain("t('dasbor.segarkanOtomatis')");
  });
});

describe('B-1118: keluarga "Reset" menjadi "Setel Ulang"', () => {
  it('BudgetCard: lencana periode + tombol + tooltip memakai "Setel Ulang"', () => {
    const src = baca('components/budgets/BudgetCard.tsx');
    expect(src).not.toContain('Reset Harian');
    expect(src).not.toContain('Reset Mingguan');
    expect(src).not.toContain('Reset Bulanan');
    expect(src).not.toContain('Reset Periode');
    expect(src).not.toContain('Frekuensi siklus reset:');
    expect(src).toContain("t('anggaran.setelUlangHarian')"); expect(kamusId['anggaran.setelUlangHarian']).toBe('Setel Ulang Harian');
    expect(src).toContain("t('anggaran.setelUlangMingguan')"); expect(kamusId['anggaran.setelUlangMingguan']).toBe('Setel Ulang Mingguan');
    expect(src).toContain("t('anggaran.setelUlangBulanan')"); expect(kamusId['anggaran.setelUlangBulanan']).toBe('Setel Ulang Bulanan');
    expect(src).toContain("{t('anggaran.setelUlangPeriode')}"); expect(kamusId['anggaran.setelUlangPeriode']).toBe('Setel Ulang Periode');
    expect(src).toContain("t('anggaran.frekuensiSiklus'"); expect(kamusId['anggaran.frekuensiSiklus']).toBe('Frekuensi siklus setel ulang: {periode}');
  });

  it('CreateBudgetDrawer: label + deskripsi opsi memakai "Setel Ulang"', () => {
    const src = baca('components/budgets/CreateBudgetDrawer.tsx');
    expect(src).not.toContain('Periode Reset');
    expect(src).not.toContain('Reset pagu setiap');
    expect(src).toContain("label={t('anggaran.periodeSetelUlangLabel')}"); expect(kamusId['anggaran.periodeSetelUlangLabel']).toBe('Periode Setel Ulang');
    expect(src).toContain("description: t('anggaran.periodeHarianDeskripsi')"); expect(kamusId['anggaran.periodeHarianDeskripsi']).toBe('Setel ulang pagu setiap 24 jam');
    expect(src).toContain("description: t('anggaran.periodeMingguanDeskripsi')"); expect(kamusId['anggaran.periodeMingguanDeskripsi']).toBe('Setel ulang pagu setiap awal pekan');
    expect(src).toContain("description: t('anggaran.periodeBulananDeskripsi')"); expect(kamusId['anggaran.periodeBulananDeskripsi']).toBe('Setel ulang pagu setiap tanggal 1 bulan');
  });

  it('Budgets: dialog konfirmasi + toast memakai "Setel Ulang"', () => {
    const src = baca('pages/Budgets.tsx');
    expect(src).not.toContain("title: 'Reset Pemakaian Anggaran?'");
    expect(src).not.toContain('Reset pemakaian anggaran periode ini');
    expect(src).not.toContain("confirmText: 'Ya, Reset'");
    expect(src).not.toContain('berhasil direset ke nol');
    expect(src).not.toContain("'Anggaran Direset'");
    expect(src).not.toContain('Gagal reset anggaran');
    expect(src).toContain("title: t('anggaran.setelUlangJudul')"); expect(kamusId['anggaran.setelUlangJudul']).toBe('Setel Ulang Pemakaian Anggaran?');
    expect(src).toContain("message: t('anggaran.setelUlangPesan')"); expect(kamusId['anggaran.setelUlangPesan']).toContain('Setel ulang pemakaian anggaran periode ini');
    expect(src).toContain("confirmText: t('anggaran.yaSetelUlang')"); expect(kamusId['anggaran.yaSetelUlang']).toBe('Ya, Setel Ulang');
    expect(src).toContain("t('anggaran.disetelUlangPesan')"); expect(kamusId['anggaran.disetelUlangPesan']).toContain('berhasil disetel ulang ke nol');
    expect(src).toContain("t('anggaran.disetelUlang')"); expect(kamusId['anggaran.disetelUlang']).toBe('Anggaran Disetel Ulang');
    expect(src).toContain("t('anggaran.gagalSetelUlang'"); expect(kamusId['anggaran.gagalSetelUlang']).toContain('Gagal menyetel ulang anggaran');
  });

  it('RoutingRules: dialog breaker memakai "Setel Ulang Pemutus Sirkuit"', () => {
    // Refaktor UI/UX Des 2026: dialog reset breaker kini juga di
    // Kesehatan Sistem — kosakata dikunci di lokasi barunya.
    // Tahap 2 Pantau: salinan di Perutean (Gateway, belum migrasi)
    // masih ada; penghapusannya menyusul tahap Gateway.
    expect(baca('pages/RoutingRules.tsx')).toContain('perutean.setelUlangSirkuitJudul');
    const src = baca('pages/SystemHealth.tsx');
    expect(src).not.toContain("title: 'Reset Circuit Breaker'");
    expect(src).not.toContain('Reset circuit breaker');
    expect(src).not.toContain("confirmText: 'Ya, Reset Breaker'");
    expect(src).not.toContain('berhasil direset');
    expect(src).not.toContain('Gagal mereset circuit breaker');
    // Ronde 1 PR #40: isi dialog + toast diselaraskan ke keluarga
    // "Pemutus Sirkuit" (putusan Arpay sapuan B-1670).
    expect(src).not.toContain('Setel ulang circuit breaker');
    expect(src).not.toContain("confirmText: 'Ya, Setel Ulang Breaker'");
    expect(src).not.toContain('Circuit breaker berhasil disetel ulang');
    expect(src).not.toContain('Breaker Disetel Ulang');
    expect(src).not.toContain('Gagal menyetel ulang circuit breaker');
    expect(src).toContain('perutean.setelUlangSirkuitJudul'); expect(kamusId['perutean.setelUlangSirkuitJudul']).toContain('Setel Ulang Pemutus Sirkuit');
    expect(src).toContain('perutean.setelUlangSirkuitPesan'); expect(kamusId['perutean.setelUlangSirkuitPesan']).toContain('Setel ulang pemutus sirkuit');
    expect(src).toContain('perutean.yaSetelUlangSirkuit'); expect(kamusId['perutean.yaSetelUlangSirkuit']).toContain('Ya, Setel Ulang Pemutus Sirkuit');
    expect(src).toContain('perutean.sirkuitDisetelUlang'); expect(kamusId['perutean.sirkuitDisetelUlang']).toContain('Pemutus sirkuit berhasil disetel ulang');
    expect(src).toContain('perutean.sirkuitDisetelUlangJudul'); expect(kamusId['perutean.sirkuitDisetelUlangJudul']).toContain('Pemutus Sirkuit Disetel Ulang');
    expect(src).toContain('perutean.gagalSetelUlangSirkuit'); expect(kamusId['perutean.gagalSetelUlangSirkuit']).toContain('Gagal menyetel ulang pemutus sirkuit');
  });

  it('Users: dialog + label + tombol + toast reset kata sandi memakai "Setel Ulang"', () => {
    // B-1904 R7 Users tahap 3: label + tombol Setel Ulang pindah
    // ke drawer detail anak; dialog/toast tetap di halaman.
    const src = baca('pages/Users.tsx') + baca('components/users/DrawerDetailPengguna.tsx');
    expect(src).not.toContain("title: 'Reset Kata Sandi Paksa?'");
    expect(src).not.toContain("confirmText: 'Ya, Reset'");
    expect(src).not.toContain('Kata sandi direset');
    expect(src).not.toContain("toast.error('Gagal reset: '");
    expect(src).not.toContain('Reset Kata Sandi Paksa *');
    expect(src).toContain("title: t('pengguna.setelUlangPaksaJudul')"); expect(kamusId['pengguna.setelUlangPaksaJudul']).toBe('Setel Ulang Kata Sandi Paksa?');
    expect(src).toContain("confirmText: t('pengguna.yaSetelUlang')"); expect(kamusId['pengguna.yaSetelUlang']).toBe('Ya, Setel Ulang');
    expect(src).toContain("t('pengguna.sandiDisetelUlang')"); expect(kamusId['pengguna.sandiDisetelUlang']).toContain('Kata sandi disetel ulang');
    expect(src).toContain("toast.error(t('pengguna.gagalMenyetelUlang'"); expect(kamusId['pengguna.gagalMenyetelUlang']).toContain('Gagal menyetel ulang: ');
    expect(src).toContain("{t('pengguna.setelUlangPaksaLabel')}"); expect(kamusId['pengguna.setelUlangPaksaLabel']).toBe('Setel Ulang Kata Sandi Paksa *');
    // Keempat situs "Setel Ulang" di berkas ini (judul + konfirmasi +
    // label + tombol kirim) — kini empat kunci kamus, masing-masing
    // tepat satu situs t('...') dan nilai id-nya memuat "Setel Ulang".
    const kunciSetelUlang = ['pengguna.setelUlangPaksaJudul', 'pengguna.yaSetelUlang', 'pengguna.setelUlangPaksaLabel', 'pengguna.setelUlang'] as const;
    for (const kunci of kunciSetelUlang) {
      expect(kamusId[kunci]).toContain('Setel Ulang');
    }
    expect(kunciSetelUlang.reduce((n, kunci) => n + src.split(`t('${kunci}')`).length - 1, 0)).toBe(4);
  });

  it('RequestFilterBar: aria-label + tombol memakai "Setel Ulang"', () => {
    const src = baca('components/requests/RequestFilterBar.tsx');
    expect(src).not.toContain('aria-label="Reset semua filter permintaan"');
    expect(src).not.toContain('Reset Filter');
    expect(src).toContain('permintaan.setelUlangAria'); expect(kamusId['permintaan.setelUlangAria']).toContain('Setel ulang semua filter permintaan');
    // Refaktor UI/UX Des 2026: dulu dicocokkan lewat komentar sumber
    // ("Tombol Setel Ulang Filter …"); kini lewat kunci teks tombolnya.
    expect(src).toContain("t('permintaan.setelUlangFilter')"); expect(kamusId['permintaan.setelUlangFilter']).toBe('Setel Ulang Filter');
  });

  it('penjaga: pengenal kode reset dipertahankan (bukan teks tampil)', () => {
    expect(baca('pages/Budgets.tsx')).toContain('handleResetBudget');
    expect(baca('pages/Budgets.tsx')).toContain('api.budgets.reset(id)');
    // Refaktor UI/UX Des 2026: handleResetBreaker kini juga di
    // Kesehatan Sistem; salinan Perutean menyusul dihapus tahap Gateway.
    expect(baca('pages/SystemHealth.tsx')).toContain('handleResetBreaker');
    expect(baca('pages/RoutingRules.tsx')).toContain('handleResetBreaker');
    expect(baca('components/budgets/BudgetCard.tsx')).toContain('onReset');
  });
});

describe('B-1119: keluarga "Login" di instruksi auth menjadi "Masuk"', () => {
  it('ProviderIcons: ke-16 instruksi "Login ke/dengan" menjadi "Masuk ke/dengan"', () => {
    const src = baca('components/providers/ProviderIcons.tsx');
    expect(src).not.toContain('Login ke ');
    expect(src).not.toContain('Login dengan ');
    // PR-I3: instruksi/label preset kini kunci kamus — hitungan dan
    // nilai id dikunci pada nilai kamus preset.
    const nilaiPreset = Object.entries(kamusId)
      .filter(([kunci]) => kunci.startsWith('penyedia.preset'))
      .map(([, nilai]) => nilai)
      .join('\n');
    expect(nilaiPreset.split('Masuk ke ').length - 1).toBe(15);
    expect(nilaiPreset.split('Masuk dengan ').length - 1).toBe(2);
    expect(kamusId['penyedia.presetOpenAIPetunjuk']).toContain('Masuk ke platform OpenAI');
    expect(kamusId['penyedia.presetGooglePetunjuk']).toContain('Masuk dengan Akun Google Anda');
    expect(kamusId['penyedia.presetAntigravityLabelMasuk']).toBe('Masuk dengan Akun Google Antigravity');
    expect(kamusId['penyedia.presetAzurePetunjuk']).toContain('Masuk ke Azure Portal');
  });

  it('CredentialsTab: tab + label bawaan + teks bantuan memakai "Masuk"', () => {
    // B-1904 R7 tahap 1: tab/bantuan di anak, label cadangan di induk — gabungan.
    const src = baca('components/providers/CredentialsTab.tsx') + baca('components/providers/FormTambahKredensial.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx');
    expect(src).not.toContain('Auth Login / Salin Redirect URL');
    expect(src).not.toContain('Kredensial Login Auth');
    expect(src).not.toContain('Buka login Google di bawah');
    expect(src).not.toContain('Buka Halaman Login');
    expect(src).not.toContain('portal login dan tempelkan');
    expect(src).toContain("t('penyedia.masukOauthRedirect')");
    expect(src).toContain("t('penyedia.kredensialMasukAuth')");
    expect(src).toContain("t('penyedia.mesinPertukaranDeskripsi')");
    expect(src).toContain("t('penyedia.bukaHalamanMasuk')");
    expect(src).toContain("t('penyedia.petunjukRedirectBawaan')");
  });

  it('CreateProviderModal: aria-label + label cadangan tombol OAuth memakai "Masuk"', () => {
    // B-1904 R7 tahap 1: tab autentikasi pindah ke
    // TabAutentikasiProvider.tsx — penjaga membaca induk + anak,
    // assertion sama (negatif tetap menjangkau keduanya).
    const src = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/TabAutentikasiProvider.tsx');
    expect(src).not.toContain('aria-label="Login dengan Akun Google Otorisasi"');
    expect(src).not.toContain("'Login dengan Akun Google'");
    expect(src).toContain("aria-label={t('penyedia.masukGoogleAria')}");
    expect(src).toContain("t('penyedia.masukGoogle')");
  });

  it('penjaga: pengenal kode authLogin + kutipan pihak ketiga dipertahankan', () => {
    const src = baca('components/providers/ProviderIcons.tsx');
    expect(src).toContain('authLoginType');
    expect(src).toContain('authLoginUrl');
    expect(src).toContain('authLoginLabelKey');
    expect(kamusId['penyedia.presetGooglePetunjuk']).toContain('Create API key');
    expect(kamusId['penyedia.presetAntigravityPetunjuk']).toContain('Client ID / Secret');
  });
});

describe('B-1120: "fallback" di prosa panduan menjadi "cadangan"', () => {
  it('QuickStartGuide: "fallback cerdas" menjadi "cadangan cerdas"', () => {
    const src = baca('components/dashboard/QuickStartGuide.tsx');
    expect(src).not.toContain('fallback cerdas');
    expect(baca('lib/bahasa/kamus-id.ts')).toContain('cadangan cerdas ke model unggulan');
  });

  it('situs tambahan se-kata di berkas yang sudah disentuh MR ini', () => {
    expect(baca('components/providers/ProviderIcons.tsx')).not.toContain('URL redirect fallback');
    expect(kamusId['penyedia.presetHuggingFacePetunjuk']).toContain('URL redirect cadangan');
    expect(baca('pages/Budgets.tsx')).not.toContain('Kebijakan fallback default');
    expect(baca('pages/Budgets.tsx')).toContain("t('anggaran.hapusBatasPesanLabel'"); expect(kamusId['anggaran.hapusBatasPesanLabel']).toContain('Kebijakan cadangan bawaan');
    expect(baca('pages/Budgets.tsx')).toContain("t('anggaran.hapusBatasPesan')"); expect(kamusId['anggaran.hapusBatasPesan']).toContain('Kebijakan cadangan bawaan');
    expect(baca('pages/RoutingRules.tsx')).not.toContain('Jalur fallback akan');
    expect(baca('pages/RoutingRules.tsx')).toContain('perutean.hapusAturanPesanNama'); expect(kamusId['perutean.hapusAturanPesanNama']).toContain('Jalur cadangan akan');
  });
});

describe('B-1123: keluarga "Throughput" menjadi "Laju Permintaan" / "Laju I/O"', () => {
  it('Observability: label metrik + tooltip + tab memakai "Laju Permintaan"', () => {
    const src = baca('pages/Observability.tsx');
    // Asersi per bentuk tampil (bukan file-wide): pengenal kode
    // avgThroughputRps dipertahankan, sejajar liveTestLatency di #21.
    expect(src).not.toContain("'Throughput'");
    expect(src).not.toContain('Throughput &amp; Permintaan');
    expect(src).not.toContain('Perhitungan Throughput rata-rata');
    expect(src).not.toContain('Throughput per titik memakai');
    expect(src).not.toContain('mendukung throughput & error rate');
    expect(src).toContain('avgThroughputRps');
    expect(src.split("'observabilitas.lajuPermintaan'").length - 1).toBe(3);
    expect(src).toContain("t('observabilitas.kpiLajuJumlah'");
    expect(src).toContain('Perhitungan Laju Permintaan rata-rata');
  });

  it('SystemTelemetrySection: "Throughput I/O" menjadi "Laju I/O"', () => {
    // Refaktor UI/UX Des 2026: SystemTelemetrySection dilebur ke panel
    // Runtime Kesehatan Sistem.
    const src = baca('components/health/PanelRuntime.tsx');
    expect(src).not.toContain('Throughput I/O');
    expect(src).toContain("t('dasbor.lajuIo')");
  });

  it('situs tambahan: teks bantu Round Robin CredentialsTab memakai "laju permintaan"', () => {
    const src = baca('components/providers/CredentialsTab.tsx');
    expect(src + baca('components/providers/FormTambahKredensial.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx')).not.toContain('throughput bersamaan');
    expect(src).toContain("t('penyedia.strategiRoundRobinDeskripsi')");
  });

  it('penjaga: tag ProviderIcons :388/:568 jatah B-1112 kini diselesaikan !165 (MR-2) — padanan "GPU Laju Tinggi" 2×', () => {
    const src = baca('components/providers/ProviderIcons.tsx');
    expect(src).not.toContain("tag: 'GPU Throughput Tinggi'");
    expect(src).not.toContain("tag: 'High-Throughput GPU'");
    const nilaiTag = Object.entries(kamusId)
      .filter(([kunci]) => kunci.startsWith('penyedia.preset') && kunci.endsWith('Tag'))
      .map(([, nilai]) => nilai);
    expect(nilaiTag.filter((nilai) => nilai === 'GPU Laju Tinggi')).toHaveLength(2);
  });
});

describe('B-1124: nama pemeriksa kesehatan memakai padanan Indonesia', () => {
  it('kelima nama diterjemahkan di kedua situs definisi SystemHealthSection', () => {
    // Refaktor UI/UX Des 2026: kedua situs definisi (awal + hasil uji)
    // kini di components/health/pemeriksaan.ts.
    const src = baca('components/health/pemeriksaan.ts');
    expect(src).not.toContain('Gateway Core & HTTP Proxy');
    expect(src).not.toContain('Redis Response Caching Engine');
    expect(src).not.toContain('PostgreSQL Database & Pool');
    expect(src).not.toContain('Upstream Circuit Breakers');
    expect(src).not.toContain('Background Task Supervisor');
    for (const nama of [
      'cekIntiNama',
      'cekCacheNama',
      'cekDbNama',
      'cekBreakerNama',
      'cekSupervisorNama',
    ]) {
      expect(src.split(`nameKunci: 'observabilitas.${nama}'`).length - 1).toBe(2);
    }
  });
});

describe('B-1130: "Mode Server Host" / "Mode Remote Client" / "Auto-Loader Shell Host"', () => {
  it('CLIEnvBanner: nama mode server memakai padanan Indonesia', () => {
    const src = baca('components/cli/CLIEnvBanner.tsx');
    expect(src).not.toContain('Mode Server Host:');
    expect(src).not.toContain('Mode Remote Client:');
    expect(src).not.toContain('Auto-Loader');
    expect(src).toContain("<strong>{t('cli.modeHostServerLabel')}</strong>"); expect(kamusId['cli.modeHostServerLabel']).toBe('Mode Host Server:');
    expect(src).toContain("{t('cli.pemuatanOtomatisShellHost')}"); expect(kamusId['cli.pemuatanOtomatisShellHost']).toBe('Pemuatan-Otomatis Shell Host');
    // CL05 (B-1952): klaim "sudah dilengkapi" diganti bahasa bersyarat.
    expect(src).toContain("{t('cli.pemuatanBersyarat')}"); expect(kamusId['cli.pemuatanBersyarat']).toContain('belum diperiksa');
    expect(src).toContain("<strong>{t('cli.pemuatanOtomatis')}</strong>"); expect(kamusId['cli.pemuatanOtomatis']).toBe('Pemuatan-Otomatis');
    // B-1639: "Mode Klien Remote:" PINDAH dari banner ke halaman
    // Client — banner tidak lagi memuat konteks remote sama sekali.
    // B-1640: frasa itu MATI bersama panel penjelasan yang dibuang
    // Arpay — kini tidak ada di Client.tsx juga.
    expect(src).not.toContain('Mode Klien Remote:');
    expect(baca('pages/Client.tsx')).not.toContain('Mode Klien Remote:');
  });
});

describe('B-1131: "Salin Snippet" menjadi "Salin Cuplikan"', () => {
  it('CLIEnvBanner + Client: rujukan prosa memakai "Salin Cuplikan"', () => {
    const src = baca('components/cli/CLIEnvBanner.tsx');
    expect(src).not.toContain('Salin Snippet');
    // B-1639: rujukan "Salin Cuplikan" konteks remote kini hidup di
    // halaman Client (di banner lama ia berada di cabang remote).
    const klien = baca('pages/Client.tsx');
    // B-1904 R7 Client tahap 3: wizard pindah ke SeksiHubungkanPerangkat.
    const anak = baca('components/client/SeksiHubungkanPerangkat.tsx');
    expect(klien + anak).not.toContain('Salin Snippet');
    expect(anak).toContain("t('client.salinCuplikan')"); expect(kamusId['client.salinCuplikan']).toBe('Salin Cuplikan');
  });

  it('QuickStartGuide: tombol + toast memakai "Cuplikan"', () => {
    const src = baca('components/dashboard/QuickStartGuide.tsx');
    expect(src).not.toContain('Salin Snippet');
    expect(src).not.toContain('Snippet resep disalin');
    expect(src).toContain("t('dasbor.panduanSalinCuplikan')");
    expect(src).toContain("t('dasbor.panduanCuplikanResepDisalin')");
  });

  it('penjaga: pengenal kode snippet dipertahankan (bukan teks tampil)', () => {
    // B-1639: pengenal 'laptop-snippet' pindah bersama perintah
    // satu-barisnya ke halaman Client.
    expect(baca('components/client/SeksiHubungkanPerangkat.tsx')).toContain("'laptop-snippet'");
    expect(baca('components/dashboard/QuickStartGuide.tsx')).toContain('handleCopyCodeSnippet');
  });
});

describe('B-1137: "provisioning relay" menjadi "penyediaan relay"', () => {
  it('Egress: deskripsi halaman memakai "penyediaan relay"', () => {
    const src = baca('pages/Egress.tsx');
    expect(src).not.toContain('provisioning relay');
    expect(src).toContain('egress.deskripsi'); expect(kamusId['egress.deskripsi']).toContain('penyediaan relay dan uji koneksi');
  });
});

// ---- Render (pustaka asli, tanpa mock API) ----

const buatBudget = (overrides: Partial<Budget>): Budget => ({
  id: 'b-1',
  name: 'Anggaran Uji',
  scope: 'global',
  period: 'monthly',
  max_spend_usd: '100.00',
  spent_usd: '25.00',
  alert_threshold: 80,
  action: 'block',
  period_start: '2026-09-01T00:00:00Z',
  period_end: '2026-10-01T00:00:00Z',
  enabled: true,
  created_at: '2026-09-01T00:00:00Z',
  updated_at: '2026-09-01T00:00:00Z',
  ...overrides,
});

describe('B-1118 (render): BudgetCard menampilkan "Setel Ulang Bulanan" + "Setel Ulang Periode"', () => {
  it('lencana + tombol + tooltip memakai padanan Indonesia', () => {
    const noop = () => {};
    render(
      <BudgetCard
        budget={buatBudget({})}
        scopeDisplay={{ label: 'Global', isRaw: false }}
        onToggle={noop}
        onReset={noop}
        onDelete={noop}
      />,
    );
    expect(screen.getByText('Setel Ulang Bulanan')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Setel Ulang Periode' })).toBeInTheDocument();
    expect(screen.getByTitle('Frekuensi siklus setel ulang: Bulanan')).toBeInTheDocument();
    expect(screen.queryByText(/Reset Harian|Reset Bulanan|Reset Periode/)).not.toBeInTheDocument();
  });
});

const propsFilterDasar = {
  activeTab: 'all' as const,
  onTabChange: vi.fn(),
  search: 'gpt',
  onSearchChange: vi.fn(),
  onProviderFilterChange: vi.fn(),
  providers: [],
  onResetFilters: vi.fn(),
};

describe('B-1118 (render): RequestFilterBar menampilkan "Setel Ulang Filter"', () => {
  it('tombol reset filter memakai aria-label + teks Indonesia', () => {
    render(<RequestFilterBar {...propsFilterDasar} />);
    expect(
      screen.getByRole('button', { name: 'Setel ulang semua filter permintaan' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Setel Ulang Filter')).toBeInTheDocument();
    expect(screen.queryByText('Reset Filter')).not.toBeInTheDocument();
  });
});

describe('B-1118 (render): CreateBudgetDrawer menampilkan "Periode Setel Ulang"', () => {
  it('label Select periode memakai padanan Indonesia', () => {
    render(
      <ToastProvider>
        <CreateBudgetDrawer
          isOpen={true}
          onClose={vi.fn()}
          onSubmit={vi.fn()}
          apiKeys={[]}
          models={[]}
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Periode Setel Ulang')).toBeInTheDocument();
    expect(screen.queryByText('Periode Reset')).not.toBeInTheDocument();
  });
});

// Pola uiux19-baca-live.spec.tsx: kendalikan clipboard peramban agar
// klaim "Tersalin!" hanya muncul bila salin sungguhan berhasil.
let writeTextMock: ReturnType<typeof vi.fn>;
const pasangClipboard = (impl: (teks: string) => Promise<void>) => {
  writeTextMock = vi.fn(impl);
  Object.defineProperty(window.navigator, 'clipboard', {
    value: { writeText: writeTextMock },
    configurable: true,
  });
  document.execCommand = vi.fn(() => false);
};

describe('B-1120 + B-1131 (render): QuickStartGuide memakai "cadangan cerdas" + "Salin Cuplikan"', () => {
  it('kartu resep menampilkan "cadangan cerdas", bukan "fallback cerdas"', () => {
    render(
      <ToastProvider>
        <QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} />
      </ToastProvider>,
    );
    expect(screen.getByText(/cadangan cerdas ke model unggulan/)).toBeInTheDocument();
    expect(screen.queryByText(/fallback cerdas/)).not.toBeInTheDocument();
  });

  it('tombol salin resep: "Salin Cuplikan" → "Tersalin!" + toast "Cuplikan resep disalin"', async () => {
    pasangClipboard(() => Promise.resolve());
    render(
      <ToastProvider>
        <QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Asisten Kode/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Salin Cuplikan/ }));
    expect(await screen.findByText('Tersalin!')).toBeInTheDocument();
    expect(await screen.findByText(/Cuplikan resep disalin\./)).toBeInTheDocument();
    expect(screen.queryByText(/Salin Snippet/)).not.toBeInTheDocument();
  });
});

// Anotasi tipe eksplisit (arahan review otomatis PR #14): kontrak
// prop yang berubah tertangkap tsc, bukan lolos lewat spread.
const propsBannerDasar: CLIEnvBannerProps = {
  installedCount: 1,
  totalCount: 3,
  publicBaseURL: 'https://contoh.internal',
  copiedKey: null,
  onCopy: vi.fn(),
  onOpenExportModal: vi.fn(),
};

describe('B-1130 + B-1131 (render): CLIEnvBanner memakai nama mode Indonesia', () => {
  it('banner server: "Mode Host Server:" + "Pemuatan-Otomatis Shell Host"', () => {
    render(<CLIEnvBanner {...propsBannerDasar} />);
    expect(screen.getByText('Mode Host Server:')).toBeInTheDocument();
    expect(screen.getByText('Pemuatan-Otomatis Shell Host')).toBeInTheDocument();
    // "dilengkapi" + <strong>Pemuatan-Otomatis</strong> adalah dua simpul
    // teks — cocokkan elemen strong-nya, bukan frasa lintas simpul.
    expect(screen.getByText('Pemuatan-Otomatis')).toBeInTheDocument();
    expect(screen.queryByText(/Mode Server Host|Auto-Loader/)).not.toBeInTheDocument();
    // B-1639: tidak ada lagi konteks remote di banner ini.
    expect(screen.queryByText(/Mode Klien Remote|Mode Remote Client|Salin Snippet/)).not.toBeInTheDocument();
  });
});
