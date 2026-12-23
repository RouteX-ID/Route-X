// B-1673 — spec pengunci Paket Perbaikan Tinjauan Demo (temuan
// tinjauan menyeluruh agy di Issue #20 atas preview berdata demo,
// terverifikasi induk ke kode main 786aa515). Setiap asersi
// menyatakan perilaku LAMA sudah tiada dan perilaku BARU terkunci
// pada berkas produksi.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { kamusId } from './lib/bahasa/kamus-id';

const AKAR = resolve(__dirname);
const baca = (rel: string) => readFileSync(resolve(AKAR, rel), 'utf8');

describe('B-1673: keterbacaan data (pemotongan & perusakan teks)', () => {
  it('ProviderHealthMatrix: tanpa capitalize perusak satuan, satuan waktu "dtk"', () => {
    const s = baca('components/dashboard/ProviderHealthMatrix.tsx');
    expect(s).not.toContain('font-mono capitalize');
    expect(s).toContain("t('dasbor.timeoutDetik'");
    expect(s).not.toContain("}s` : '30s'");
  });

  it('BudgetCard: judul memakai sisa lebar baris, fon lencana 11px (tahap 4: baris daftar)', () => {
    const s = baca('components/budgets/BudgetCard.tsx');
    expect(s).toContain('leading-tight truncate min-w-0');
    expect(s).not.toContain('rounded-full text-[10px]');
  });

  it('LiveRequestsFeed: nama model flex-1, slot SSE kondisional, meta dua baris (PR-7)', () => {
    const s = baca('components/dashboard/LiveRequestsFeed.tsx');
    expect(s).toContain('flex-1 min-w-0');
    expect(s).not.toContain('w-24 min-w-0');
    expect(s).not.toContain('inline-flex w-[34px] shrink-0');
    // PR-7 menggantikan pembatasan token >= lg B-1673: meta
    // pindah ke baris kedua sehingga token selalu tampil tanpa
    // menekan nama model. Ronde Blacksmith PR #140: kesejajaran
    // meta kini oleh grid dua kolom (col-start-2), bukan offset
    // piksel hard-coded pl-[46px].
    expect(s).toContain('grid grid-cols-[auto_minmax(0,1fr)]');
    // Neon PR-3: meta flex-wrap + min-w-0 (luber +25px di 1024px).
    expect(s).toContain('col-start-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0');
    expect(s).not.toContain('pl-[46px]');
    expect(s).not.toContain('hidden lg:inline');
  });

  it('ProviderCard: latensi tunggal (StatusDot), tanpa panah literal, kepala membungkus', () => {
    const s = baca('components/providers/ProviderCard.tsx');
    expect(s).not.toContain('Kelola &amp; Akun &rarr;');
    expect(s).not.toContain('{p.last_latency_ms}ms');
    expect(s).toContain('flex-wrap');
    expect(s).toContain('min-w-[140px]');
  });

  it('Drawer: judul membungkus (tanpa truncate), body p-4 rata, sheet ponsel 85dvh', () => {
    const s = baca('components/common/Drawer.tsx');
    expect(s).not.toContain('tracking-tight truncate');
    expect(s).toContain('tracking-tight leading-snug');
    expect(s).not.toContain('p-4 pb-5 sm:p-6');
    expect(s).toContain('p-4 sm:p-6');
    expect(s).not.toContain('max-sm:max-h-[90dvh]');
    expect(s).toContain('max-sm:max-h-[85dvh]');
  });

  it('APIKeyScopeDrawer: footer bertumpuk di ponsel, tombol simpan tidak membungkus', () => {
    const s = baca('components/apikeys/APIKeyScopeDrawer.tsx');
    expect(s).toContain('flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between');
    expect(s).toContain('font-semibold whitespace-nowrap');
  });

  it('SettingsTab egress: label ubin Direct tidak truncate', () => {
    const s = baca('components/providers/SettingsTab.tsx');
    expect(s).not.toContain('font-bold text-text-primary truncate">Direct');
    expect(s).toContain("font-bold text-text-primary leading-tight\">{t('penyedia.langsungDirect')}");
  });

  it('BackupTab: teks status cadangan tidak truncate', () => {
    const s = baca('components/settings/BackupTab.tsx');
    expect(s).not.toContain('font-mono mt-0.5 truncate block');
  });

  it('QuickStartGuide: tab kode berpetunjuk gulir di ponsel + contoh kunci placeholder', () => {
    const s = baca('components/dashboard/QuickStartGuide.tsx');
    expect(s).toContain('bg-gradient-to-l from-bg-surface-2/50 to-transparent sm:hidden');
    expect(s).not.toContain('rx_live_secret_key');
    expect(s).toContain("t('dasbor.panduanKunciPlaceholder')");
  });
});

describe('B-1673: logika tampilan jujur', () => {
  it('CLIApiKeyToolbar: chip sadar status — kunci dicabut/nonaktif tidak diklaim aktif', () => {
    const s = baca('components/cli/CLIApiKeyToolbar.tsx');
    // Putaran review PR #21: turunan kini statusChip empat keadaan
    // yang mencerminkan statusKlien halaman Client persis.
    expect(s).toContain("k.status === 'revoked' || k.revoked_at");
    expect(s).toContain("'Kedaluwarsa'");
    expect(s).toContain("k.status === 'disabled'");
    expect(s).toContain('sudah dicabut');
    expect(s).toContain('· {labelStatus}');
  });

  it('Client: kartu Dicabut tanpa aksi kunci hidup, aksi terminal bernama Hapus Permanen', () => {
    // B-1904 R7 Client tahap 4: aksi cabut pindah ke hook kelola.
    const s = baca('pages/Client.tsx') + baca('lib/useKelolaKunciKlien.ts');
    // Konsolidasi Client: persembunyian aksi hidup pada kartu
    // Dicabut kini milik APIKeyCard (gerbang `dicabut` dari
    // statusKlien); label tombol terminal di kartu berbunyi
    // "Hapus" — judul dialog + teks konfirmasi tetap membedakan
    // jalur hapus permanen dari jalur cabut di halaman.
    const kartu = baca('components/apikeys/APIKeyCard.tsx');
    expect(kartu).toContain("const dicabut = status === 'Dicabut'");
    expect(kartu).toContain("t('kunciApi.hapusKunciPermanenAria'");
    // PR-I5: teks kini kunci kamus; nilai id identik literal lama.
    expect(s).toContain("t('client.hapusPermanenKunciJudul')"); expect(kamusId['client.hapusPermanenKunciJudul']).toBe('Hapus Permanen Kunci Klien?');
    // Putaran review PR #21 ketiga: pesan galat juga dibedakan
    // per aksi (jalur Hapus Permanen tidak berkata "mencabut").
    expect(s).toContain("'client.gagalMenghapusCatatanPesan'"); expect(kamusId['client.gagalMenghapusCatatanPesan']).toContain('Gagal menghapus catatan kunci: ');
    expect(s).toContain("sudahDicabut ? t('client.gagalMenghapusJudul') : t('client.gagalMencabutJudul')");
    expect(kamusId['client.gagalMenghapusJudul']).toBe('Gagal Menghapus');
    expect(kamusId['client.gagalMencabutJudul']).toBe('Gagal Mencabut');
    // B-1904 R7 Client tahap 3: wizard pindah ke SeksiHubungkanPerangkat.
    const anak = baca('components/client/SeksiHubungkanPerangkat.tsx');
    expect(s + anak).not.toContain('Laptop Arpay');
    expect(anak).toContain("t('client.labelPerangkatPlaceholder')"); expect(kamusId['client.labelPerangkatPlaceholder']).toContain('Laptop Pribadi');
  });

  it('AdvancedSettingsTab: rujukan Setelan Terkelola kondisional pada keberadaan seksinya', () => {
    const s = baca('components/settings/AdvancedSettingsTab.tsx');
    expect(s).toContain('managedSettings.length > 0');
    expect(s).toContain("t('pengaturan.parameterKustomAkhirTerkelola')"); expect(kamusId['pengaturan.parameterKustomAkhirTerkelola']).toBe(' yang tampil terkunci di bagian Setelan Terkelola di bawah.');
  });

  it('RequestTableRow: affordance Detail selalu terlihat penuh (kontras B-1901)', () => {
    const s = baca('components/requests/RequestTableRow.tsx');
    expect(s).not.toContain('text-accent-text opacity-60');
    expect(s).not.toContain('opacity-0 group-hover:opacity-100');
  });
});

describe('B-1673: aksi ganda setara dihapus (keluarga B-1672)', () => {
  it('CLIToolCard: tepat satu kontrol salin cuplikan per kartu', () => {
    const s = baca('components/cli/CLIToolCard.tsx');
    expect(s.match(/onCopy\(completeSnippet/g)).toHaveLength(1);
  });

  it('Egress: CTA header digerbang pola B-1665', () => {
    const s = baca('pages/Egress.tsx');
    expect(s).toContain('pools.length > 0 || (!isLoading && loadError != null)');
  });

  it('Webhooks: CTA header digerbang pola B-1665 (putaran review PR #21)', () => {
    const s = baca('pages/Webhooks.tsx');
    expect(s).toContain('webhooks.length > 0 || (!loading && error != null)');
  });

  it('RoutingRules: CTA header digerbang pola B-1665', () => {
    const s = baca('pages/RoutingRules.tsx');
    expect(s).toContain('rules.length > 0 || (!isRulesLoading && rulesError != null)');
  });
});

describe('B-1673: format & bahasa (di luar keluarga keputusan B-1670)', () => {
  it('Observability: desimal koma id-ID, tanpa toFixed persen/throughput', () => {
    const s = baca('pages/Observability.tsx');
    expect(s).toContain('formatPersen(errorRate, 2)');
    expect(s).toContain('formatDesimal(avgThroughputRps, 2)');
    expect(s).not.toContain('errorRate.toFixed(2)');
    expect(s).not.toContain('avgThroughputRps.toFixed(2)');
  });

  it('CacheTab: "Kena Cache" selaras, desimal koma', () => {
    const s = baca('components/settings/CacheTab.tsx');
    expect(s).toContain("t('pengaturan.kenaCacheHemat')"); expect(kamusId['pengaturan.kenaCacheHemat']).toBe('Kena Cache (Hemat Biaya)');
    expect(s).not.toContain('Hit Cache (Hemat Biaya)');
    expect(s).not.toContain('(n / 60).toFixed(1)');
  });

  it('Webhooks: "Percobaan:" menggantikan "Att:"', () => {
    // B-1904 R7 tahap 3: drawer pengiriman pindah ke
    // components/webhooks/DrawerPengiriman.tsx — path saja.
    const s = baca('components/webhooks/DrawerPengiriman.tsx');
    expect(s).toContain("t('webhook.metaPengiriman', { waktu: formatTanggalWaktu(d.created_at), jumlah: d.attempt_count");
    expect(kamusId['webhook.metaPengiriman']).toContain('Percobaan: {jumlah}');
    expect(s + baca('pages/Webhooks.tsx')).not.toContain('Att: {d.attempt_count}');
  });

  it('RequestInspectorModal: "Pemutus sirkuit" konsisten + label jejak berbahasa Indonesia', () => {
    const s = baca('components/requests/RequestInspectorModal.tsx');
    expect(s).toContain('permintaan.eventSirkuitTerbuka'); expect(kamusId['permintaan.eventSirkuitTerbuka']).toContain('Pemutus sirkuit terbuka');
    expect(s).not.toContain('Pemutus arus');
    expect(s).toContain('permintaan.jejakLatensi'); expect(kamusId['permintaan.jejakLatensi']).toContain('Jejak Latensi Inferensi');
    expect(s).not.toContain('Waterfall Latensi Inferensi');
  });

  it('DomainTab: "Kecocokan DNS:" menggantikan "DNS Match:"', () => {
    const s = baca('components/settings/DomainTab.tsx');
    expect(s).toContain("t('pengaturan.kecocokanDns')"); expect(kamusId['pengaturan.kecocokanDns']).toBe('Kecocokan DNS:');
    expect(s).not.toContain('DNS Match:');
  });

  // CATATAN B-1673 (diperbarui PR Sapuan Kosakata): penghapusan nomor
  // tiket (B-149)/(B-154) dari deskripsi katalog SUDAH DIPUTUSKAN
  // pemilik dan dikerjakan di PR ini — TestDeskripsiPenandaJujurTahap3
  // (Go) kini MELARANG penanda itu di deskripsi terlihat, sambil tetap
  // mengunci kalimat kejujurannya.
});

describe('B-1673: standar terukur (fon >= 11px, sentuh >= 28px, palet)', () => {
  it('tidak ada ukuran font arbitrer < 11px pada berkas produksi (.ts + .tsx)', () => {
    // Diperluas pada putaran review PR #21 butir 4: pola menangkap
    // text-[0px] s.d. text-[10px] (bukan hanya literal text-[10px])
    // dan cakupan meliputi berkas .ts helper selain .tsx.
    const pola = /text-\[(?:[0-9]|10)px\]/;
    const langgar: string[] = [];
    const telusuri = (dir: string) => {
      for (const nama of readdirSync(dir)) {
        const p = join(dir, nama);
        if (statSync(p).isDirectory()) {
          telusuri(p);
        } else if (
          (nama.endsWith('.tsx') || nama.endsWith('.ts')) &&
          !nama.includes('.spec.') &&
          !nama.endsWith('.d.ts')
        ) {
          if (pola.test(readFileSync(p, 'utf8'))) langgar.push(p);
        }
      }
    };
    telusuri(AKAR);
    expect(langgar).toEqual([]);
  });

  it('CommandPalette: tombol tutup X + input berlantai 44/32px (B-1677, menggantikan lantai 28px B-1673) + footer membungkus bercelah', () => {
    const s = baca('components/layout/CommandPalette.tsx');
    expect(s).toContain("aria-label={t('palet.tutup')}");
    expect(s).toContain('min-h-[44px] sm:min-h-[32px] py-1');
    expect(s).toContain('flex flex-wrap items-center justify-between gap-x-3 gap-y-1');
  });

  it('target sentuh bernama berlantai 28px', () => {
    // B-1864 (9 Des 2026): kedua tombol mata Users naik ke pola
    // keluarga B-1833 (44px ponsel / 28px desktop); baris ini
    // mengunci pola baru, bukan 28px lama.
    // B-1904 R7 Users tahap 2-3: tombol mata Buat+Kelola pindah
    // ke kedua drawer anak; gabungan halaman+anak, assertion sama.
    expect(baca('pages/Users.tsx') + baca('components/users/DrawerBuatPengguna.tsx') + baca('components/users/DrawerDetailPengguna.tsx')).toContain('min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 inline-flex items-center justify-center');
    expect(baca('pages/Users.tsx') + baca('components/users/DrawerBuatPengguna.tsx') + baca('components/users/DrawerDetailPengguna.tsx')).not.toContain('min-w-[28px] min-h-[28px] inline-flex items-center justify-center');
    expect(baca('components/webhooks/DrawerPengiriman.tsx')).toContain('min-h-[28px] py-1');
    // B-1866 (9 Des 2026): kedua tombol mata CloudProvisionDrawer
    // naik ke pola keluarga B-1833 (44px ponsel / 28px desktop),
    // sama seperti Users.tsx (B-1864); baris ini mengunci pola
    // baru, bukan 28px lama.
    expect(baca('components/egress/CloudProvisionDrawer.tsx')).toContain(
      'min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 inline-flex items-center justify-center',
    );
    expect(baca('components/egress/CloudProvisionDrawer.tsx')).not.toContain(
      'min-w-[28px] min-h-[28px] inline-flex items-center justify-center',
    );
    // B-1904 R7 tahap 2: pemilih preset + banner pindah ke
    // PemilihPresetProvider.tsx — penjaga membaca induk + anak,
    // assertion sama (negatif tetap menjangkau keduanya).
    expect(baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/PemilihPresetProvider.tsx')).toContain('min-h-[44px] sm:min-h-[28px] px-1 -my-1');
  });
});
