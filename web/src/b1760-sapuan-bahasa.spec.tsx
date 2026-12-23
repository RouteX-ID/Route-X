/**
 * b1760-sapuan-bahasa.spec.tsx — pengunci sapuan bahasa (6 Des 2026,
 * mengikuti rekomendasi Neon; instruksi Arpay "ikuti rekomendasi
 * Neon"). Isi: B-1760 (butir Runtime Go), B-1761b/B-1764 (Lonjakan
 * RPS — dikunci juga di b1670:162), B-1761c (awalan/hash), B-1766
 * (URL Dasar), B-1767 (teks disclosure), B-1773 (PERINGATAN +
 * "permintaan" di drawer Detail Permintaan; kata "event"
 * DIPERTAHANKAN sesuai keputusan sapuan kosakata Arpay 29 Nov
 * 2026 sehingga tidak disentuh di sini).
 */
import { describe, it, expect } from 'vitest';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber as baca } from './test/mock-bersama';

const hitung = (s: string, pola: string) => s.split(pola).length - 1;

describe('Sapuan bahasa (sumber)', () => {
  it('B-1760: label diagnostik "Runtime Go", bukan "Go Runtime"', () => {
    // Refaktor UI/UX Des 2026: kartu diagnostik pindah dari
    // Observabilitas ke panel Runtime Kesehatan Sistem (butir data
    // `label: t(...)`, bukan JSX `{t(...)}`).
    const s = baca('components/health/PanelRuntime.tsx');
    expect(s).toContain("label: t('observabilitas.runtimeGo')");
    expect(s).not.toContain('>Go Runtime<');
    // Dua butir lain temuan yang sama GUGUR oleh kunci korpus
    // PR #40 — keduanya wajib tetap ada persis seperti ini.
    expect(s).toContain("label: t('dasbor.goroutines')");
    expect(s).toContain("t('observabilitas.postgresqlPool')");
  });

  it('B-1761c: teks bantuan kunci API memakai "awalan" dan "hash"', () => {
    const s = baca('components/apikeys/CreateAPIKeyDrawer.tsx');
    // Ronde 2 PR #57: "diawali awalan" adalah pleonasme (mengulang
    // kata dasar yang sama) — kalimatnya "akan memakai awalan".
    expect(s).toContain("t('kunciApi.keamananAwal')");
    expect(s).toContain("t('kunciApi.keamananAkhir')");
    // PR-I3 (temuan Blacksmith #8): asersi nilai id dipulihkan.
    expect(kamusId['kunciApi.keamananAwal']).toContain('akan memakai awalan');
    expect(kamusId['kunciApi.keamananAkhir']).toContain('menggunakan hash HMAC-SHA256');
    expect(s).not.toContain('diawali prefix');
    expect(s).not.toContain('diawali awalan');
    expect(s).not.toContain('menggunakan hashing');
  });

  it('B-1766 + B-1767 teks: modal Penyedia memakai "URL Dasar" dan "Proksi Egress"', () => {
    // B-1904 R7 tahap 3: field registrasi + egress + pengaturan
    // lanjutan pindah ke FieldRegistrasiProvider.tsx — penjaga
    // membaca induk + anak, assertion sama (negatif + hitungan
    // gabungan tetap menjangkau keduanya).
    const s = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/FieldRegistrasiProvider.tsx');
    expect(hitung(s, ">{t('penyedia.urlDasarLabel')}</label>")).toBe(2);
    expect(s).not.toContain('>Base URL *</label>');
    expect(s).toContain("t('penyedia.pengaturanLanjutan')");
    expect(kamusId['penyedia.urlDasarLabel']).toBe('URL Dasar *');
    expect(kamusId['penyedia.pengaturanLanjutan']).toBe('Pengaturan Lanjutan (ID Unik, URL Dasar, Proksi Egress)');
    expect(s).not.toContain('Egress Proxy)');
  });

  it('Ronde 2 PR #57: pesan galat & konfirmasi Penyedia memakai "URL Dasar"', () => {
    // Label input "URL Dasar" tanpa pesan galat yang selaras
    // ("Base URL ...") membuat pengguna melihat dua istilah untuk
    // satu field yang sama — pesan validasi, label tab pengaturan,
    // dan pesan konfirmasi pergantian preset diselaraskan.
    const s = baca('components/providers/providerMatching.ts');
    expect(s).toContain("'penyedia.urlDasarWajib'");
    expect(s).toContain("'penyedia.urlDasarSkema'");
    expect(kamusId['penyedia.urlDasarWajib']).toBe('URL Dasar endpoint wajib diisi.');
    expect(kamusId['penyedia.urlDasarSkema']).toBe(
      'URL Dasar harus diawali http:// atau https://.',
    );
    expect(s).not.toContain('Base URL endpoint wajib diisi.');
    expect(s).not.toContain('Base URL harus diawali');
    // PR-I3: SettingsTab lewat kunci kamus (nilai id dikunci di atas).
    // Ronde 11 temuan 1: SettingsTab memakai validator
    // bersama galatUrlDasar (kunci dikunci di
    // providerMatching di atas), bukan parser lokal.
    const pengaturan = baca('components/providers/SettingsTab.tsx');
    expect(pengaturan).toContain('galatUrlDasar(baseUrl)');
    expect(pengaturan).not.toContain('Base URL endpoint wajib diisi.');
    expect(pengaturan).not.toContain('Base URL harus diawali');
    expect(pengaturan).toContain("{t('penyedia.urlDasarEndpoint')}</label>");
    expect(kamusId['penyedia.urlDasarEndpoint']).toBe('URL Dasar Endpoint');
    expect(baca('components/providers/CreateProviderModal.tsx') + baca('lib/useSubmitProviderBaru.ts')).toContain(
      "t('penyedia.gantiPresetPesan')",
    );
    expect(kamusId['penyedia.gantiPresetPesan']).toContain(
      '(nama, URL Dasar, dan kredensial yang belum disimpan)',
    );
    expect(baca('components/providers/ProviderCard.tsx')).toContain("t('penyedia.salinUrlDasarAria'");
    expect(kamusId['penyedia.salinUrlDasarAria']).toBe('Salin URL Dasar penyedia {nama}');
  });

  it('Ronde 3 PR #57: toast salin + aria-label cari memakai "URL Dasar" dan "awalan"', () => {
    // Temuan baru Neon DELTA: tooltip "Salin URL Dasar" memunculkan
    // toast "Base URL disalin" — dua istilah untuk satu aksi.
    expect(baca('pages/Providers.tsx')).toContain("t('penyedia.urlDasarDisalin')");
    expect(kamusId['penyedia.urlDasarDisalin']).toBe('URL Dasar disalin');
    expect(baca('pages/Providers.tsx')).not.toContain('Base URL disalin');
    // Temuan UI #3 Neon DELTA: aria-label kolom cari Kunci API
    // masih memakai "prefix" di halaman yang sama tempat "prefix"
    // baru diseragamkan ke "awalan".
    // PR-I5: aria-label kini kunci kamus; nilai id identik literal lama.
    expect(baca('components/client/DaftarKunciKlien.tsx')).toContain(
      "aria-label={t('client.cariKunciApiAria')}",
    );
    expect(kamusId['client.cariKunciApiAria']).toBe(
      'Cari kunci API berdasarkan nama atau awalan kunci',
    );
    expect(baca('pages/Client.tsx') + baca('components/client/DaftarKunciKlien.tsx')).not.toContain('atau prefix kunci');
  });

  it('Ronde 3 PR #57: lantai tombol modal Penyedia (temuan UI #2 Neon DELTA)', () => {
    // B-1904 R7 tahap 2: pemilih preset + banner pindah ke
    // PemilihPresetProvider.tsx — penjaga membaca induk + anak,
    // assertion sama (negatif tetap menjangkau keduanya).
    // Tahap 3 menambah FieldRegistrasiProvider.tsx ke gabungan
    // (disclosure Pengaturan Lanjutan kini di anak itu).
    const s = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/PemilihPresetProvider.tsx') + baca('components/providers/FieldRegistrasiProvider.tsx');
    // Tombol disclosure Pengaturan Lanjutan 44/38px — perubahan yang
    // sama sudah ada di PR #56 (B-1767-lantai); diterapkan identik di
    // sini agar PR #57 konvergen sendiri, rebase sesudah #56 merge
    // akan menyatukannya.
    expect(s).toContain('py-1 cursor-pointer min-h-[44px] sm:min-h-[38px]');
    expect(s).toContain('ChevronUp className="w-3.5 h-3.5 shrink-0 text-accent-text"');
    // Tombol "+ Buat Penyedia Baru Terpisah" (terukur 32px) adalah
    // aksi dialog → lantai kontrol utama 44px ponsel.
    expect(s).toContain('min-h-[44px] sm:min-h-[36px] flex items-center');
  });

  it('B-1773: kata kelas 4xx "PERINGATAN" + pemberitahuan payload berbahasa "permintaan"', () => {
    const u = baca('components/requests/utils.ts');
    expect(u).toContain('permintaan.kelasPeringatan'); expect(kamusId['permintaan.kelasPeringatan']).toContain('PERINGATAN');
    expect(u).not.toContain("return 'WARN';");
    // Ronde 2 PR #57: kelas 5xx diselaraskan dari 'ERR' ke 'GALAT'
    // agar pasangan 4xx/5xx berbahasa konsisten.
    expect(u).toContain('permintaan.kelasGalat'); expect(kamusId['permintaan.kelasGalat']).toContain('GALAT');
    expect(u).not.toContain("return 'ERR';");
    const m = baca('components/requests/RequestInspectorModal.tsx');
    expect(m).toContain('permintaan.payloadTidakDisimpan'); expect(kamusId['permintaan.payloadTidakDisimpan']).toContain('Payload permintaan tidak disimpan untuk permintaan ini.');
    expect(m).not.toContain('Payload request tidak disimpan');
    // Kata "event" dipertahankan oleh keputusan Arpay 29 Nov 2026 —
    // klaim kosong linimasa di spec fase 27 TIDAK ikut diubah.
    // Ronde 2 PR #57: pengunci memeriksa berkas produksi (m) secara
    // langsung, bukan berkas spec lain — teks itu dirender di
    // RequestInspectorModal.tsx:451.
    expect(m).toContain('permintaan.tidakAdaEvent'); expect(kamusId['permintaan.tidakAdaEvent']).toContain('Tidak ada rekaman event sekunder.');
  });
});
