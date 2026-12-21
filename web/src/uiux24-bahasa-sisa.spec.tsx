import { describe, it, expect } from 'vitest';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber as baca } from './test/mock-bersama';

// Putaran Bersih UI/UX #24 — MR-3 (B-1195, B-1197..B-1205): Bahasa
// permukaan sisa — kata/istilah Inggris yang lolos dari sensus #23 di
// tooltip/aria-label segarkan OAuth, toast simpan cakupan, prosa panduan
// cepat, prosa cadangan, label Select jenis provider, lencana format
// ekspor, sub-label telemetri, toast salin kunci bertopeng, parenthetical
// strategi antar-akun, dan toast segarkan token.
// Spec pengunci ditulis MERAH-DULU di atas basis d5cd4997: sensus sumber
// (frasa lama hilang, padanan Indonesia tampil) TANPA vi.mock apa pun
// di berkas ini.
//
// Keputusan yang dikunci di sini (keputusan koordinator):
// - B-1201 lencana format "Plain" -> "Polos" (BUKAN "Mentah").
// - B-1202 sub-label "Proxies" -> "Proxy" (loanword tunggal, preseden
//   B-1126 Webhooks->Webhook; BUKAN "Proksi").
// - B-1204 parenthetical dipertahankan dalam terjemahan:
//   "Round Robin (Beban Seimbang)" / "Round Robin (Beban Seimbang 50:50)".
// - B-1196 ("Gagal mendeploy ke Deno Deploy", CloudProvisionDrawer.tsx:197)
//   BUKAN jatah MR-3 — satu string dengan situs B-1195 di berkas itu,
//   dikerjakan MR-2; berkas itu TIDAK disentuh dan TIDAK dikunci di sini.
// - B-1203 situs APIKeyCard.tsx:75 juga jatah MR-2 — hanya situs
//   CredentialsTab.tsx:1015 yang dikunci di sini.
// - "Priority Failover (Utama -> Cadangan)" / "(Utama → Cadangan)" adalah
//   string terglos batas terdeklarasi #7 — dipertahankan utuh (penjaga).
// - "Deno Deploy Access Token" (nama field produk) dan "User Access Token"
//   (nama jenis token Hugging Face) dipertahankan — yang diterjemahkan
//   hanya "access token" di prosa generik.
// - Nama perintah/opsi "pg_dump", "--clean", "--if-exists" dipertahankan.

describe('B-1195: "access token" generik menjadi "token akses"', () => {
  it('title + aria-label tombol segarkan sesi OAuth memakai "token akses"', () => {
    const src = baca('components/providers/KartuSesiOAuth.tsx');
    expect(src + baca('components/providers/CredentialsTab.tsx') + baca('components/providers/FormTambahKredensial.tsx') + baca('components/providers/PoolKredensialStandar.tsx')).not.toContain('Segarkan access token OAuth sekarang');
    expect(src).toContain("title={t('penyedia.segarkanTokenTitle')}");
    expect(src).toContain("aria-label={t('penyedia.segarkanTokenTitle')}");
  });
});

describe('B-1197: "Gagal menyimpan allowed scope"', () => {
  it('toast galat simpan cakupan memakai "cakupan yang diizinkan"', () => {
    // B-1904 R7 Client tahap 4: simpan cakupan pindah ke hook kelola.
    const src = baca('pages/Client.tsx') + baca('lib/useKelolaKunciKlien.ts');
    expect(src).not.toContain('Gagal menyimpan allowed scope: ');
    expect(src).toContain("toast.error(t('client.gagalMenyimpanCakupanPesan', { pesan: getErrorMessage(err) }));"); expect(kamusId['client.gagalMenyimpanCakupanPesan']).toBe('Gagal menyimpan cakupan yang diizinkan: {pesan}');
  });
});

describe('B-1198: "Dual-Protocol native" di prosa panduan cepat', () => {
  it('prosa panduan memakai "Dua-Protokol bawaan"', () => {
    const src = baca('components/dashboard/QuickStartGuide.tsx');
    expect(src).not.toContain('<strong>Dual-Protocol</strong> native:');
    expect(src).toContain("<strong>{t('dasbor.panduanDuaProtokol')}</strong>");
  });
});

describe('B-1199: "utilitas native pg_dump" di prosa cadangan', () => {
  it('prosa cadangan memakai "utilitas bawaan pg_dump"', () => {
    const src = baca('components/settings/BackupTab.tsx');
    expect(src).not.toContain('utilitas native <code');
    expect(src).toContain("{t('pengaturan.eksporDeskripsiAwal')}<code"); expect(kamusId['pengaturan.eksporDeskripsiAwal']).toContain('menggunakan utilitas bawaan ');
    // Nama perintah/opsi dipertahankan.
    expect(src).toContain('pg_dump');
    expect(src).toContain('--clean --if-exists');
  });
});

describe('B-1200: label Select "Kind"', () => {
  it('label pemilih jenis provider memakai "Jenis"', () => {
    // B-1904 R7 tahap 3: field registrasi + egress + pengaturan
    // lanjutan pindah ke FieldRegistrasiProvider.tsx — penjaga
    // membaca induk + anak, assertion sama (negatif + hitungan
    // gabungan tetap menjangkau keduanya).
    const src = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/FieldRegistrasiProvider.tsx');
    expect(src).not.toContain('label="Kind"');
    expect(src).toContain("label={t('penyedia.jenisLabel')}");
  });
});

describe('B-1201: lencana format "Plain"', () => {
  it('lencana opsi .sql memakai "Polos" (bukan "Mentah")', () => {
    const src = baca('components/settings/BackupTab.tsx');
    expect(src).not.toContain('>Plain<');
    expect(src).toContain(">{t('pengaturan.polos')}</span>"); expect(kamusId['pengaturan.polos']).toBe('Polos');
    expect(src).not.toContain('>Mentah<');
  });
});

describe('B-1202: sub-label "Proxies"', () => {
  it('sub-label telemetri memakai loanword tunggal "Proxy" (bukan "Proksi")', () => {
    // Refaktor UI/UX Des 2026: SystemTelemetrySection dilebur ke panel
    // Runtime Kesehatan Sistem; sub-label "Proxy" blok egress tidak
    // dipakai lagi — loanword tunggal itu kini dikunci pada butir
    // "Proxy CPU" yang tersisa.
    const src = baca('components/health/PanelRuntime.tsx');
    expect(src).not.toContain('Proxies');
    expect(src).toContain("label: t('dasbor.proxyCpu')");
    expect(kamusId['dasbor.proxyCpu']).toBe('Proxy CPU');
    expect(src).not.toContain('Proksi');
  });
});

describe('B-1203: toast "Masked key disalin"', () => {
  it('umpan-balik salin kunci memakai "Kunci bertopeng disalin"', () => {
    // B-1904 R7 tahap 3: situs salin kunci bertopeng di anak
    // PoolKredensialStandar — penjaga membaca induk + anak.
    const src = baca('components/providers/CredentialsTab.tsx') + baca('components/providers/PoolKredensialStandar.tsx');
    expect(src + baca('components/providers/FormTambahKredensial.tsx') + baca('components/providers/KartuSesiOAuth.tsx')).not.toContain("'Masked key disalin'");
    expect(src).toContain("t('penyedia.kunciBertopengDisalin')");
  });
});

describe('B-1204: parenthetical "(Load Balanced)"', () => {
  it('toast strategi memakai "Round Robin (Beban Seimbang)"', () => {
    const src = baca('components/providers/CredentialsTab.tsx');
    expect(src + baca('components/providers/FormTambahKredensial.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx')).not.toContain('Round Robin (Load Balanced)');
    expect(src).toContain("t('penyedia.roundRobinBebanSeimbang')");
    // String terglos batas #7 dipertahankan utuh.
    expect(src).toContain("t('penyedia.priorityFailoverUtamaCadangan')");
  });

  it('prosa modal memakai "Round Robin (Beban Seimbang 50:50)"', () => {
    // B-1904 R7 tahap 2: pemilih preset + banner pindah ke
    // PemilihPresetProvider.tsx — penjaga membaca induk + anak,
    // assertion sama (negatif tetap menjangkau keduanya).
    const src = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/PemilihPresetProvider.tsx');
    expect(src).not.toContain('Round Robin (Load Balanced 50:50)');
    expect(src).toContain("t('penyedia.roundRobinSeimbang')");
    // String terglos batas #7 dipertahankan utuh.
    expect(src).toContain("t('penyedia.priorityFailoverUtama')");
  });
});

describe('B-1205: "Gagal merefresh token"', () => {
  it('toast galat segarkan token memakai "Gagal menyegarkan token"', () => {
    const src = baca('components/providers/CredentialsTab.tsx');
    expect(src + baca('components/providers/FormTambahKredensial.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx')).not.toContain('Gagal merefresh token: ');
    expect(src).toContain("toast.error(t('penyedia.gagalSegarkanToken', { pesan: errMsg }));");
  });
});
