import { describe, it, expect } from 'vitest';
import type { BackgroundJob } from '../types';
import { bacaSumber as bacaSrc } from '../test/mock-bersama';

// B-1013/B-1015/B-1029/B-1030 (Putaran Bersih UI/UX #18, Lane 4):
// spec pengunci sensus sumber + kontrak tipe. Ditulis MERAH-DULU
// atas basis c98e62e6, lalu perbaikan membuatnya hijau.
//
// - B-1013: string "(Default)" Inggris tidak boleh tersisa di
//   sumber; opsi egress value:'' memakai padanan kanonis 'Bawaan'
//   (B-995) di placeholder DAN label, dan deskripsi opsi tidak lagi
//   memuat kata 'default' huruf kecil.
// - B-1015: wire backend mengirim last_status 'idle'
//   (internal/worker/worker.go:179,239) — tipe BackgroundJob wajib
//   menerimanya. Fixture bertipe di bawah ini adalah buktinya:
//   `npx tsc --noEmit` MERAH di basis (TS2322) dan hijau sesudah
//   'idle' ditambahkan ke gabungan tipe. Berbeda dari B-599
//   (nilai ''), yang tidak disentuh di sini.
// - B-1029: fallback getProtocolBadge memakai kata umum Indonesia
//   'Protokol', bukan 'Protocol' Inggris.
// - B-1030: varian Badge pengiriman dibandingkan dengan nilai yang
//   benar-benar dikirim API ('delivered'), bukan 'success' yang
//   tidak pernah dikirim (labelStatus.ts: API tidak pernah
//   mengirim 'success' untuk pengiriman).

// B-1015: fixture bertipe — hanya sah bila 'idle' ada di tipe.
export const PEKERJAAN_SIAGA: BackgroundJob = {
  name: 'pekerjaan-uji',
  interval: '5m',
  last_status: 'idle',
};

describe('B-1013: tidak ada lagi "(Default)" Inggris di opsi egress', () => {
  it('CreateProviderModal dan CredentialsTab bersih dari "(Default)"', () => {
    // B-1904 R7 tahap 3: Select egress kredensial standar pindah ke
    // PoolKredensialStandar — positif ikutiPenyediaLangsung mengunci
    // keempat berkas ber-Select egress; negatif (Default) tetap
    // menjangkau induk juga.
    for (const rel of [
      'components/providers/CreateProviderModal.tsx',
      'components/providers/CredentialsTab.tsx',
      'components/providers/FormTambahKredensial.tsx',
      'components/providers/KartuSesiOAuth.tsx',
      'components/providers/PoolKredensialStandar.tsx',
    ]) {
      // B-1904 R7 tahap 3: blok egress modal pindah ke
      // FieldRegistrasiProvider.tsx — situs modal membaca
      // induk + anak, assertion sama.
      const src = bacaSrc(rel) + (rel === 'components/providers/CreateProviderModal.tsx' ? bacaSrc('components/providers/FieldRegistrasiProvider.tsx') : '');
      expect(src, rel).not.toContain('(Default)');
      if (rel !== 'components/providers/CredentialsTab.tsx') {
        expect(src, rel).toContain("t('penyedia.ikutiPenyediaLangsung')");
      }
    }
  });

  it('deskripsi opsi egress value kosong tidak lagi memuat kata default', () => {
    // B-1904 R7 tahap 3: field registrasi + egress + pengaturan
    // lanjutan pindah ke FieldRegistrasiProvider.tsx — penjaga
    // membaca induk + anak, assertion sama (negatif + hitungan
    // gabungan tetap menjangkau keduanya).
    const modal = bacaSrc('components/providers/CreateProviderModal.tsx') + bacaSrc('components/providers/FieldRegistrasiProvider.tsx');
    expect(modal).not.toContain('default pool provider');
    const kred = bacaSrc('components/providers/CredentialsTab.tsx') + bacaSrc('components/providers/FormTambahKredensial.tsx') + bacaSrc('components/providers/KartuSesiOAuth.tsx') + bacaSrc('components/providers/PoolKredensialStandar.tsx');
    expect(kred).not.toContain('konfigurasi default provider');
  });

  it('placeholder modal sama dengan label opsinya (konsisten, tanpa selisih Outbound)', () => {
    // B-1904 R7 tahap 3: field registrasi + egress + pengaturan
    // lanjutan pindah ke FieldRegistrasiProvider.tsx — penjaga
    // membaca induk + anak, assertion sama (negatif + hitungan
    // gabungan tetap menjangkau keduanya).
    const modal = bacaSrc('components/providers/CreateProviderModal.tsx') + bacaSrc('components/providers/FieldRegistrasiProvider.tsx');
    expect(modal).toContain("placeholder={t('penyedia.ikutiPenyediaLangsung')}");
    expect(modal).toContain("label: t('penyedia.ikutiPenyediaLangsung')");
  });
});

describe('B-1015: tipe BackgroundJob menerima nilai wire idle', () => {
  it("fixture bertipe dengan last_status 'idle' sah", () => {
    expect(PEKERJAAN_SIAGA.last_status).toBe('idle');
  });

  it("gabungan tipe di types/index.ts memuat 'idle'", () => {
    const src = bacaSrc('types/index.ts');
    expect(src).toContain("'ok' | 'failed' | 'running' | 'idle'");
  });
});

describe('B-1029: fallback protokol memakai kata Protokol', () => {
  it('ProviderHealthMatrix tidak lagi memuat fallback "Protocol" Inggris', () => {
    const src = bacaSrc('components/dashboard/ProviderHealthMatrix.tsx');
    expect(src).not.toContain('} Protocol`');
    expect(src).toContain("terjemah('dasbor.protokolLain'");
  });
});

describe('B-1030: varian Badge pengiriman dibandingkan dengan delivered', () => {
  it("Webhooks tidak lagi membandingkan status pengiriman dengan 'success'", () => {
    // B-1904 R7 tahap 3: badge pengiriman pindah ke DrawerPengiriman.
    const anak = bacaSrc('components/webhooks/DrawerPengiriman.tsx');
    expect(bacaSrc('pages/Webhooks.tsx') + anak).not.toContain("status === 'success'");
    expect(anak).toContain("d.status === 'delivered'");
    expect(anak).toContain("deliveryDetails.status === 'delivered'");
  });
});
