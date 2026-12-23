// B-1677 — spec pengunci Paket Gabungan Sisa UI/UX (B-1675 sapuan
// p-3.5 + input utama Palet Perintah, B-1682 lantai tombol Simpan
// TTL, B-1645 pencatatan konvensi desktop di standar, B-1670 sapuan
// kosakata yang jawabannya jelas dari kunci yang sudah ada).
// Setiap asersi menyatakan perilaku LAMA sudah tiada dan perilaku
// BARU terkunci pada berkas produksi.
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { kamusId } from './lib/bahasa/kamus-id';

const AKAR = resolve(__dirname);
const baca = (rel: string) => readFileSync(resolve(AKAR, rel), 'utf8');

function kumpulkanTsx(dir: string, hasil: string[] = []): string[] {
  for (const entri of readdirSync(dir, { withFileTypes: true })) {
    const penuh = join(dir, entri.name);
    if (entri.isDirectory()) {
      if (entri.name === 'node_modules') continue;
      kumpulkanTsx(penuh, hasil);
    } else if (entri.name.endsWith('.tsx') && !entri.name.includes('.spec.')) {
      hasil.push(penuh);
    }
  }
  return hasil;
}

describe('B-1677/B-1675: token spasi 3.5 punah dari seluruh pohon produksi', () => {
  it('tidak ada berkas .tsx produksi yang memakai token spasi tata letak 3.5 (batas token, bukan substring)', () => {
    // Putaran 2 (tinjauan Neon PR #25): pencocokan substring polos
    // rawan positif-palsu (mis. kelas posisi sah top-3.5 mengandung
    // "p-3.5"); pola ini berbatas token dan mencakup seluruh
    // keluarga spasi tata letak. Padding internal komponen
    // (px-3.5/py-2.5 pada input & tombol berlantai min-h) BUKAN
    // spasi tata letak dan sengaja tidak dilarang di sini.
    const pola =
      /(?:^|[\s"'`:;])((?:p|pt|pb|pl|pr|py|m|mt|mb|ml|mr|mx|my|gap|gap-x|gap-y|space-x|space-y)-3\.5)(?=$|[\s"'`])/;
    const langgar: string[] = [];
    for (const berkas of kumpulkanTsx(AKAR)) {
      if (pola.test(readFileSync(berkas, 'utf8'))) langgar.push(berkas);
    }
    expect(langgar).toEqual([]);
  });

  // B-1706: panel preset CreateBudgetDrawer KECUALI dari aturan p-4
  // kotak berbingkai di atas — panel itu mengikuti skala panel yang
  // berlaku (p-3 sm:p-5: 12px ponsel / 20px desktop, pola
  // Card / ProviderCard.tsx:89), atas penugasan Agen A di issue #28.
  // B-1716: panel preset CreateRateLimitDrawer KECUALI dengan alasan
  // yang sama — drawer saudara, temuan Neon ronde 2 PR #36.
  // B-1729: panel CreateAPIKeyDrawer KECUALI dari aturan p-4 di atas —
  // panel "Batas Laju Kunci" + kotak "Standar Keamanan Route-X" kini
  // mengikuti pola panel preset (p-3 sm:p-5 + permukaan samar /40).
  it('kotak berbingkai di drawer/modal bernama kini p-4; baris/kartu padat p-3 (panel preset anggaran B-1706 dan batas laju B-1716: p-3 sm:p-5)', () => {
    expect(baca('components/apikeys/CreateAPIKeyDrawer.tsx')).toContain('p-3 sm:p-5 rounded-xl bg-bg-surface-2/40');
    expect(baca('components/apikeys/CreateAPIKeyDrawer.tsx')).not.toContain('bg-accent/5');
    // Tahap 4 Akses: panel preset CreateBudgetDrawer tanpa kotak beraksen — warna hanya untuk status dan aksi.
    expect(baca('components/budgets/CreateBudgetDrawer.tsx')).not.toContain('bg-accent/5');
    expect(baca('components/budgets/CreateBudgetDrawer.tsx')).not.toContain('p-4 rounded-xl bg-accent/5');
    // Tahap 4 Akses: panel preset CreateRateLimitDrawer tanpa kotak beraksen — warna hanya untuk status dan aksi.
    expect(baca('components/budgets/CreateRateLimitDrawer.tsx')).not.toContain('bg-accent/5');
    expect(baca('components/budgets/CreateRateLimitDrawer.tsx')).not.toContain('p-4 rounded-xl bg-accent/5');
    expect(baca('components/apikeys/APIKeyRevealModal.tsx')).toContain('p-4 bg-bg-surface-2 rounded-inner');
    expect(baca('components/apikeys/APIKeyScopeDrawer.tsx')).toContain('justify-between p-3 hover:bg');
    expect(baca('components/requests/RequestCardMobile.tsx')).toContain('p-3 hover:bg-bg-surface-2/60');
    // Refaktor UI/UX Des 2026: kerangka ponsel = baris berpemisah p-3
    // tanpa kotak berbingkai (panel di dalam panel hasil).
    expect(baca('components/requests/RequestTableSkeleton.tsx')).toContain('p-3 animate-pulse');
    expect(baca('components/requests/RequestTableSkeleton.tsx')).not.toContain('p-3 bg-bg-surface-2/40');
    expect(baca('components/settings/BackupTab.tsx')).toContain('p-4 rounded-lg text-xs');
    expect(baca('components/settings/RestoreConfirmModal.tsx')).toContain('p-4 rounded-lg bg-red-500/10');
  });

  it('input pencarian utama Palet Perintah berlantai 44px di ponsel, 32px di desktop', () => {
    const s = baca('components/layout/CommandPalette.tsx');
    expect(s).toContain('input-ringkas flex-1 min-w-0 min-h-[44px] sm:min-h-[32px] py-1');
    expect(s).not.toContain('min-h-[28px] py-1');
  });
});

describe('B-1677/B-1682: tombol Simpan TTL berlantai 44px di ponsel', () => {
  // Tahap 5 Sistem: tombol ikon jadi primitif Button berlabel; lantai
  // 44px ponsel datang dari primitifnya, desktop sejajar tinggi input.
  it('CacheTab: Simpan TTL memakai Button berlabel, lantai 44px ponsel dari primitif', () => {
    const s = baca('components/settings/CacheTab.tsx');
    expect(s).toContain("{t('pengaturan.simpanTtl')}\n              </Button>");
    expect(s).toContain('sm:pointer-fine:min-h-[38px] whitespace-nowrap');
    expect(baca('components/common/Button.tsx')).toMatch(/sm: '[^']*min-h-\[44px\]/);
  });
});

describe('B-1677/B-1670: sapuan kosakata terkunci', () => {
  it('Header memakai "Palet", bukan "Palette", pada label aria', () => {
    const s = baca('components/layout/Header.tsx');
    expect(s).toContain("t('umum.bukaPalet')");
    expect(s).not.toContain('Buka Palette');
  });

  it('keluarga "Pemulihan Basis Data" menggantikan "Pemulihan Database" di permukaan produksi', () => {
    // PR-I5: frasa kini kunci kamus per berkas; nilai id memuat
    // 'Pemulihan Basis Data' persis seperti literal lama.
    const kunciPerBerkas: Array<[string, keyof typeof kamusId]> = [
      ['components/settings/BackupTab.tsx', 'pengaturan.pemulihanJudul'],
      ['components/settings/RestoreConfirmModal.tsx', 'pengaturan.konfirmasiPemulihanJudul'],
      ['components/settings/ResetDataModal.tsx', 'pengaturan.cadanganPraResetRingkas'],
    ];
    for (const [rel, kunci] of kunciPerBerkas) {
      const s = baca(rel);
      expect(s).toContain(`t('${kunci}')`);
      expect(kamusId[kunci]).toContain('Pemulihan Basis Data');
      expect(s).not.toContain('Pemulihan Database');
    }
  });

  it('label Provider yang bernama menjadi Penyedia', () => {
    // Refaktor UI/UX Des 2026: ShowcasePreset dihapus — label strip
    // pindah ke RingkasanPenyedia; label tombol kepala "Tambah Penyedia"
    // menggantikan judul band katalog preset yang ikut dihapus.
    expect(baca('components/providers/RingkasanPenyedia.tsx')).toContain("t('penyedia.totalPenyedia')");
    expect(baca('pages/Providers.tsx')).toContain("t('penyedia.tambahPenyedia')");
    // PR-I3 (temuan Blacksmith #8): asersi nilai id dipulihkan —
    // titik pakai kunci saja tidak menjamin bunyi Indonesia lama.
    expect(kamusId['penyedia.totalPenyedia']).toBe('Total Penyedia');
    expect(kamusId['penyedia.tambahPenyedia']).toBe('Tambah Penyedia');
    expect(baca('components/requests/RequestFilterBar.tsx')).toContain('permintaan.semuaPenyedia'); expect(kamusId['permintaan.semuaPenyedia']).toContain('Semua Penyedia');
    expect(baca('components/routing/RuleCard.tsx')).toContain('perutean.semuaPenyediaBawaan'); expect(kamusId['perutean.semuaPenyediaBawaan']).toContain('Semua Penyedia (Bawaan)');
    expect(baca('pages/Observability.tsx')).toContain("'observabilitas.tanpaPenyedia'");
    expect(baca('components/health/CircuitBreakersPanel.tsx')).toContain('perutean.seluruhSirkuitNormal'); expect(kamusId['perutean.seluruhSirkuitNormal']).toContain('Seluruh Sirkuit Penyedia Normal');
    expect(baca('components/health/CircuitBreakersPanel.tsx')).toContain('perutean.penyediaDipantau'); expect(kamusId['perutean.penyediaDipantau']).toContain('Penyedia Dipantau');
    const label = baca('lib/labelStatus.ts');
    // PR-I5: label audit kini kunci kamus; nilai id identik.
    expect(label).toContain("'umum.aksiAuditBuatPenyedia'");
    expect(kamusId['umum.aksiAuditBuatPenyedia']).toBe('Buat Penyedia');
    expect(label).toContain("'umum.aksiAuditTambahModelPenyedia'");
    expect(kamusId['umum.aksiAuditTambahModelPenyedia']).toBe('Tambah Model Penyedia');
    expect(label).toContain("provider: 'umum.sumberDayaAuditPenyedia'");
    expect(kamusId['umum.sumberDayaAuditPenyedia']).toBe('Penyedia');
  });

  it('istilah Inggris lain yang jelas padanannya sudah terganti', () => {
    expect(baca('pages/Egress.tsx')).toContain('egress.tambahPoolSekarang'); expect(kamusId['egress.tambahPoolSekarang']).toContain('Tambah Pool Egress Sekarang');
    expect(baca('pages/Egress.tsx')).toContain('egress.belumAdaPool'); expect(kamusId['egress.belumAdaPool']).toContain('Belum Ada Pool Proksi Egress');
    // Refaktor UI/UX Des 2026: pil "Pemantauan Berkala Aktif/Nonaktif" menjadi Toggle berlabel tetap.
    expect(baca('pages/Requests.tsx')).toContain("t('permintaan.segarkanOtomatis')"); expect(kamusId['permintaan.segarkanOtomatis']).toBe('Segarkan otomatis');
    expect(baca('components/cli/PanduanShellCli.tsx')).toContain("t('cli.stabilitasTeks')"); expect(kamusId['cli.stabilitasTeks']).toContain('berkas konfigurasi');
    expect(baca('components/cli/PanduanShellCli.tsx')).toContain("t('cli.urlGateway')"); expect(kamusId['cli.urlGateway']).toBe('URL Gateway:');
    expect(baca('components/dashboard/QuickStartGuide.tsx')).toContain("t('dasbor.panduanEndpointOpenAi')");
    expect(baca('components/dashboard/QuickStartGuide.tsx')).toContain("t('dasbor.panduanEndpointAnthropic')");
    expect(baca('components/settings/AdvancedSettingsTab.tsx')).toContain("t('pengaturan.parameterKosongDeskripsi')"); expect(kamusId['pengaturan.parameterKosongDeskripsi']).toContain('penanda fitur dan batas waktu');
  });
});

describe('B-1677 putaran 2: sisa kosakata satu keluarga diselaraskan (tinjauan Neon PR #25)', () => {
  it('Palet konsisten: dialog palet + batas galat App memakai "Palet Perintah Cepat"', () => {
    const palet = baca('components/layout/CommandPalette.tsx');
    expect(palet.split("aria-label={t('palet.judul')}").length - 1).toBe(2);
    expect(palet).not.toContain('Palette Perintah');
    expect(baca('App.tsx')).toContain("title={t('palet.judul')}");
  });

  it('keluarga berkas yang sama tidak menyisakan istilah lama', () => {
    expect(baca('components/cli/PanduanShellCli.tsx')).toContain("t('cli.stabilitasTeks')"); expect(kamusId['cli.stabilitasTeks']).toContain('menjaga berkas');
    expect(baca('components/settings/RestoreConfirmModal.tsx')).toContain("t('pengaturan.targetBasisDataLabel')"); expect(kamusId['pengaturan.targetBasisDataLabel']).toBe('Target Basis Data:');
    expect(baca('pages/Egress.tsx')).toContain('egress.hapusPoolJudul'); expect(kamusId['egress.hapusPoolJudul']).toContain('Hapus Pool Egress?');
    expect(baca('components/egress/CreateEgressDrawer.tsx')).toContain('egress.tambahPoolJudul'); expect(kamusId['egress.tambahPoolJudul']).toContain('Tambah Pool Proksi Egress');
    expect(baca('components/egress/CreateEgressDrawer.tsx')).toContain('egress.simpanPool'); expect(kamusId['egress.simpanPool']).toContain('Simpan Pool Egress');
    expect(baca('components/egress/EditEgressDrawer.tsx')).toContain('egress.ubahPoolJudul'); expect(kamusId['egress.ubahPoolJudul']).toContain('Ubah Pool Proksi Egress');
    expect(baca('components/apikeys/APIKeyScopeDrawer.tsx')).toContain("t('kunciApi.cakupanJudul')");
    expect(kamusId['kunciApi.cakupanJudul']).toBe('Cakupan Model & Penyedia yang Diizinkan');
    expect(baca('components/routing/RuleCard.tsx')).toContain('perutean.penyediaTerpilih'); expect(kamusId['perutean.penyediaTerpilih']).toContain('Penyedia Terpilih');
    expect(baca('components/routing/CreateRuleDrawer.tsx')).toContain('perutean.targetPenyediaOpsional'); expect(kamusId['perutean.targetPenyediaOpsional']).toContain('Target Penyedia (Opsional)');
    expect(baca('components/routing/EditRuleDrawer.tsx')).toContain('perutean.targetPenyediaOpsional'); expect(kamusId['perutean.targetPenyediaOpsional']).toContain('Target Penyedia (Opsional)');
    expect(baca('pages/Webhooks.tsx')).toContain("t('webhook.belumAdaDeskripsi')"); expect(kamusId['webhook.belumAdaDeskripsi']).toContain('(failover penyedia,');
    expect(baca('pages/Providers.tsx')).toContain("t('penyedia.kosongJudul')");
    expect(kamusId['penyedia.kosongJudul']).toBe('Belum Ada Penyedia Upstream');
    expect(baca('pages/RoutingRules.tsx')).toContain('perutean.konfigurasiPertama'); expect(kamusId['perutean.konfigurasiPertama']).toContain('Failover multi-penyedia otomatis');
  });

  it('aria-label memakai "penyedia" pada kartu penyedia dan filter permintaan', () => {
    const kartu = baca('components/providers/ProviderCard.tsx');
    expect(kartu).toContain("t('penyedia.bukaPengaturanAria'");
    expect(kartu).toContain("t('penyedia.salinUrlDasarAria'");
    expect(kartu).toContain("t('penyedia.kelolaAkunAria'");
    expect(kamusId['penyedia.bukaPengaturanAria']).toBe('Buka pengaturan penyedia {nama}');
    expect(kamusId['penyedia.salinUrlDasarAria']).toBe('Salin URL Dasar penyedia {nama}');
    expect(kamusId['penyedia.kelolaAkunAria']).toBe('Kelola model dan akun penyedia {nama}');
    const filter = baca('components/requests/RequestFilterBar.tsx');
    expect(filter).toContain('permintaan.filterPenyediaAria'); expect(kamusId['permintaan.filterPenyediaAria']).toContain('Filter berdasarkan penyedia upstream');
  });

  it('tombol ikon-saja dan tab pendek berlebar sentuh 44px di ponsel', () => {
    expect(baca('pages/Egress.tsx')).toContain("aria-label={t('egress.muatUlangAria')} className=\"min-w-[44px] sm:pointer-fine:min-w-0\""); expect(kamusId['egress.muatUlangAria']).toContain('Muat ulang daftar pool egress');
    // Neon R1 PR #63 (temuan 4): min-w desktop tombol Segarkan
    // diselaraskan 30px → 38px mengikuti min-h desktop 38px (B-1800);
    // lantai sentuh ponsel 44px tidak berubah.
    expect(baca('pages/Client.tsx')).toContain('min-w-[44px] sm:pointer-fine:min-w-[38px]');
    // Refaktor UI/UX Des 2026: tombol muat ulang ikon-saja Kesehatan
    // Sistem kini tombol "Segarkan" berlabel di kepala halaman; tombol
    // ikon-saja yang tersisa di sana adalah "Jalankan" per baris pekerja
    // (ikon saja di ponsel) — lantai lebar 44px ponsel dikunci di situ.
    expect(baca('components/health/PanelPekerjaLatar.tsx')).toContain("'shrink-0 min-w-[44px] px-2.5 sm:w-[6.5rem]'");
    expect(baca('pages/Observability.tsx')).toContain('min-h-[44px] sm:pointer-fine:min-h-[30px] min-w-[44px] sm:min-w-0');
    // B-1757 (6 Des 2026): tab rincian diselaraskan ke lantai tab
    // permukaan padat desktop 30px, sama dengan tab metrik — string
    // lama sm:pointer-fine:min-h-[28px] untuk grup tab ini tidak boleh kembali.
    expect(baca('pages/Observability.tsx')).not.toContain('min-h-[44px] sm:pointer-fine:min-h-[28px] min-w-[44px] sm:min-w-0');
  });
});

describe('B-1677 putaran 3: sisa tepat di sebelah baris yang diubah (tinjauan Neon PR #25 putaran 2)', () => {
  it('keluarga dialog/toast Pool Egress dan tombol Kelola aturan selaras', () => {
    const egress = baca('pages/Egress.tsx');
    expect(egress).toContain('egress.hapusPoolPesan'); expect(kamusId['egress.hapusPoolPesan']).toContain('Hapus pool egress "{nama}"? Penyedia upstream terkait');
    expect(egress).toContain('egress.poolDihapusPesan'); expect(kamusId['egress.poolDihapusPesan']).toContain('Pool egress "{nama}" berhasil dihapus.');
    expect(egress).toContain('egress.gagalHapusPool'); expect(kamusId['egress.gagalHapusPool']).toContain('Gagal menghapus pool egress:');
    const kartu = baca('components/routing/RuleCard.tsx');
    expect(kartu).toContain('perutean.kelolaPenyediaAria'); expect(kamusId['perutean.kelolaPenyediaAria']).toContain('Kelola penyedia untuk aturan {nama}');
  });

  it('drawer cakupan, filter permintaan, dan drawer penyedia memakai "penyedia"', () => {
    const cakupan = baca('components/apikeys/APIKeyScopeDrawer.tsx');
    expect(cakupan).toContain("t('kunciApi.penyediaBaris', { penyedia: opt.providerDisplayName");
    expect(cakupan).toContain("t('kunciApi.pilihModelAria'");
    expect(kamusId['kunciApi.penyediaBaris']).toBe('Penyedia: {penyedia} ({slug})');
    expect(kamusId['kunciApi.pilihModelAria']).toBe('Pilih model {model} dari penyedia {penyedia}');
    const filter = baca('components/requests/RequestFilterBar.tsx');
    expect(filter).toContain('permintaan.pilihPenyedia'); expect(kamusId['permintaan.pilihPenyedia']).toContain('Pilih penyedia');
    expect(filter).toContain('permintaan.daftarPenyediaGagal'); expect(kamusId['permintaan.daftarPenyediaGagal']).toContain('Daftar penyedia gagal dimuat');
    // Refaktor UI/UX Des 2026: kolom gabungan dipecah — kolom Penyedia sendiri (KepalaTabelPermintaan).
    expect(baca('components/requests/KepalaTabelPermintaan.tsx')).toContain("t('permintaan.penyedia')"); expect(kamusId['permintaan.penyedia']).toBe('Penyedia');
    const perutean = baca('pages/RoutingRules.tsx');
    expect(perutean).toContain("t('perutean.sumberPenyediaGalat'"); expect(kamusId['perutean.sumberPenyediaGalat']).toContain('penyedia ({pesan})');
    expect(perutean).not.toContain('push(`provider (${providersError})`)');
    const penyedia = baca('pages/Providers.tsx');
    const drawer = baca('components/providers/DrawerProvider.tsx');
    expect(penyedia).toContain("t('penyedia.kosongDeskripsi')");
    expect(drawer).toContain("aria-label={t('penyedia.tabKonfigurasiAria')}");
    expect(drawer).toContain("aria-label={t('penyedia.periksaKesehatanAria')}");
    expect(kamusId['penyedia.kosongDeskripsi']).toContain('Hubungkan penyedia AI pertama Anda');
    expect(kamusId['penyedia.tabKonfigurasiAria']).toBe('Tab Konfigurasi Penyedia');
    expect(kamusId['penyedia.periksaKesehatanAria']).toBe('Periksa status kesehatan penyedia');
    expect(drawer).toContain('w-11 h-11 sm:w-9 sm:h-9');
  });
});

describe('B-1677 putaran 5: kerangka tabel, galat pemulihan, dan modal tambah penyedia (tinjauan Neon PR #25 putaran 4)', () => {
  it('tajuk skeleton tabel Permintaan selaras dengan tabel aslinya', () => {
    // Refaktor UI/UX Des 2026: selaras kini DIJAMIN struktural — kerangka
    // dan tabel asli merender kepala yang SAMA (KepalaTabelPermintaan).
    expect(baca('components/requests/RequestTableSkeleton.tsx')).toContain('<KepalaTabelPermintaan />');
    expect(baca('pages/Requests.tsx')).toContain('<KepalaTabelPermintaan />'); expect(kamusId['permintaan.penyedia']).toBe('Penyedia');
  });

  it('pesan galat pemulihan memakai "basis data" seperti pesan suksesnya', () => {
    const pengaturan = baca('pages/Settings.tsx');
    // PR-I5: pesan kini kunci kamus; nilai id identik literal lama.
    expect(pengaturan).toContain("t('pengaturan.basisDataDipulihkanPesan')"); expect(kamusId['pengaturan.basisDataDipulihkanPesan']).toBe('Basis data berhasil dipulihkan!');
    expect(pengaturan).not.toContain('Gagal memulihkan database');
    expect(pengaturan).toContain("t('pengaturan.gagalPulihkan'"); expect(kamusId['pengaturan.gagalPulihkan']).toContain('Gagal memulihkan basis data: ');
  });

  it('modal tambah penyedia tidak menyisakan "Provider"/"database" di permukaan terlihat', () => {
    // B-1904 R7 tahap 3: field registrasi + egress + pengaturan
    // lanjutan pindah ke FieldRegistrasiProvider.tsx — penjaga
    // membaca induk + anak, assertion sama (negatif + hitungan
    // gabungan tetap menjangkau keduanya).
    const modal = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/FieldRegistrasiProvider.tsx');
    expect(modal).toContain("t('penyedia.daftarkanPenyediaTombol')");
    expect(modal).toContain("t('penyedia.simpanPenyediaTitle')");
    expect(modal).toContain("t('penyedia.ikutiPenyediaLangsung')");
    expect(modal).toContain("placeholder={t('penyedia.placeholderNamaPenyedia')}");
    expect(kamusId['penyedia.daftarkanPenyediaTombol']).toBe('Daftarkan Penyedia');
    expect(kamusId['penyedia.simpanPenyediaTitle']).toBe('Simpan penyedia baru ke basis data');
    expect(kamusId['penyedia.ikutiPenyediaLangsung']).toBe('Ikuti Penyedia / Langsung (Bawaan)');
    expect(kamusId['penyedia.placeholderNamaPenyedia']).toBe('Nama Penyedia');
  });
});

describe('B-1677 putaran 6: label inspektur, keadaan kosong kredensial, mode perutean (tinjauan Neon PR #25 putaran 5)', () => {
  it('label baris detail Inspektur Permintaan memakai "Penyedia"', () => {
    expect(baca('components/requests/RequestInspectorModal.tsx')).toContain("t('permintaan.penyedia')"); expect(kamusId['permintaan.penyedia']).toContain('Penyedia');
  });

  it('keadaan kosong kredensial menyebut "penyedia ini"', () => {
    expect(baca('components/providers/CredentialsTab.tsx')).toContain("t('penyedia.belumAdaKredensialPenyedia')");
    expect(kamusId['penyedia.belumAdaKredensialPenyedia']).toBe('Belum ada kredensial kunci API untuk penyedia ini.');
  });

  it('pemilih mode di kedua drawer aturan memakai "Perutean"', () => {
    expect(baca('components/routing/CreateRuleDrawer.tsx')).toContain('perutean.pilihMode'); expect(kamusId['perutean.pilihMode']).toContain('Pilih Mode Perutean');
    expect(baca('components/routing/EditRuleDrawer.tsx')).toContain('perutean.pilihMode'); expect(kamusId['perutean.pilihMode']).toContain('Pilih Mode Perutean');
  });
});

describe('B-1677 putaran 7: petunjuk ikatan aturan, cabang kartu pemutus, deskripsi egress kredensial (tinjauan Neon PR #25 putaran 6)', () => {
  it('petunjuk ikatan EditRuleDrawer merujuk panel Penyedia', () => {
    const drawer = baca('components/routing/EditRuleDrawer.tsx');
    expect(drawer).toContain('perutean.terikatBanyakPenyedia'); expect(kamusId['perutean.terikatBanyakPenyedia']).toContain('diatur lewat panel Penyedia pada daftar aturan');
    expect(drawer).not.toContain('panel Provider pada daftar aturan');
  });

  it('cabang kartu aktif CircuitBreakersPanel memakai "Penyedia"', () => {
    const panel = baca('components/health/CircuitBreakersPanel.tsx');
    expect(panel).toContain('perutean.penyediaUpstream'); expect(kamusId['perutean.penyediaUpstream']).toContain('Penyedia Upstream');
    expect(panel).toContain('perutean.namaPenyediaBasi'); expect(kamusId['perutean.namaPenyediaBasi']).toContain('Nama penyedia pada kartu ini berasal dari data terakhir');
    expect(panel).toContain('perutean.semuaModelPenyedia'); expect(kamusId['perutean.semuaModelPenyedia']).toContain('Semua Model Penyedia');
  });

  it('deskripsi opsi bawaan #cred-egress konsisten "penyedia"', () => {
    expect(baca('components/providers/FormTambahKredensial.tsx')).toContain("t('penyedia.ikutiPenyediaDeskripsiKred')");
    expect(kamusId['penyedia.ikutiPenyediaDeskripsiKred']).toBe('Mengikuti konfigurasi bawaan penyedia atau koneksi langsung');
  });
});

describe('B-1677/B-1645: konvensi desktop tercatat di standar tata letak', () => {
  it('docs/standar-tata-letak.md memuat penyimpangan sadar butir 3, 4, dan 5', () => {
    const s = readFileSync(resolve(AKAR, '../../docs/standar-tata-letak.md'), 'utf8');
    expect(s).toContain('Tinggi tombol bersama (komponen `Button`) pada desktop');
    expect(s).toContain('`sm` 30px serta `md` dan `lg` 38px');
    expect(s).toContain('Padding keadaan kosong (komponen `EmptyState`)');
    expect(s).toContain('Lantai tinggi kontrol desktop di luar komponen `Button`');
    expect(s).toContain('lantai 38px pada lebar ≥640px');
    expect(s).toContain('lantai 30px pada lebar ≥640px');
    expect(s).toContain('Di luar butir-butir ini, tidak ada penyimpangan yang disetujui.');
  });
});
