// Validasi nama domain untuk form Domain Publik (audit3 V-FF-19).
//
// Regex lama menolak SEMUA label yang mengandung "--" di mana pun
// (/^(?!-)(?!.*--)([a-z0-9-]{1,63}\.)+[a-z]{2,}$/), sehingga domain
// internationalized yang sah dalam bentuk punycode — mis.
// xn--mnchen-3ya.de — selalu ditolak klien. Aturan yang benar bekerja per
// label: label boleh memuat tanda hubung di tengah (termasuk awalan
// punycode "xn--"), tetapi tidak boleh diawali/diakhiri tanda hubung,
// panjangnya 1–63, dan hanya huruf kecil/angka/tanda hubung.
import { t, type NilaiInterpolasi } from '../lib/bahasa/inti';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';

/** Galat validasi domain sebagai kunci+nilai (Blacksmith ronde 1
 * PR #170 temuan 4): umpan balik menetap tab Domain menyimpannya
 * agar ikut saklar bahasa, bukan membekukan teks terjemahan. */
export interface GalatDomainBerkunci {
  kunci: KunciBahasa;
  nilai?: NilaiInterpolasi;
}

/**
 * Kunci galat bila domain tidak sah, atau null bila sah. Nilai
 * dinilai sesudah trim + huruf kecil, sama seperti yang dikirim
 * ke server.
 */
export function validasiDomainKunci(domainMentah: string): GalatDomainBerkunci | null {
  const domain = domainMentah.trim().toLowerCase();
  if (!domain) {
    return { kunci: 'pengaturan.domainGalatWajib' };
  }
  if (domain.length > 253) {
    return { kunci: 'pengaturan.domainGalatTerlaluPanjang' };
  }
  const labels = domain.split('.');
  if (labels.length < 2) {
    return { kunci: 'pengaturan.domainGalatTanpaTitik' };
  }
  for (const label of labels) {
    if (label.length === 0) {
      return { kunci: 'pengaturan.domainGalatLabelKosong' };
    }
    if (label.length > 63) {
      return {
        kunci: 'pengaturan.domainGalatLabelTerlaluPanjang',
        nilai: { label: label.slice(0, 24) },
      };
    }
    if (!/^[a-z0-9-]+$/.test(label)) {
      return { kunci: 'pengaturan.domainGalatLabelKarakter', nilai: { label } };
    }
    if (label.startsWith('-') || label.endsWith('-')) {
      return { kunci: 'pengaturan.domainGalatLabelTandaHubung', nilai: { label } };
    }
  }
  const tld = labels[labels.length - 1];
  // B-1517 O-3: TLD tidak pernah serba-angka menurut aturan
  // DNS/ICANN, dan backend produk (internal/admin/domain.go,
  // domainRegex) mewajibkan TLD berupa huruf. Tanpa periksa ini,
  // "example.123" dan bentuk mirip-IP "1.2.3.4" lolos di klien
  // lalu ditolak server. Periksa ini didahulukan dari periksa
  // panjang agar TLD angka tunggal pun tertangkap alasannya.
  if (!/[a-z]/.test(tld)) {
    return { kunci: 'pengaturan.domainGalatTldTanpaHuruf' };
  }
  if (tld.length < 2) {
    return { kunci: 'pengaturan.domainGalatTldTerlaluPendek' };
  }
  return null;
}

/**
 * Mengembalikan pesan galat dalam bahasa aktif bila domain tidak sah, atau
 * null bila sah.
 */
export function validasiDomain(domainMentah: string): string | null {
  const galat = validasiDomainKunci(domainMentah);
  return galat === null ? null : t(galat.kunci, galat.nilai);
}
