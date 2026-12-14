// Validasi nama domain untuk form Domain Publik (audit3 V-FF-19).
//
// Regex lama menolak SEMUA label yang mengandung "--" di mana pun
// (/^(?!-)(?!.*--)([a-z0-9-]{1,63}\.)+[a-z]{2,}$/), sehingga domain
// internationalized yang sah dalam bentuk punycode — mis.
// xn--mnchen-3ya.de — selalu ditolak klien. Aturan yang benar bekerja per
// label: label boleh memuat tanda hubung di tengah (termasuk awalan
// punycode "xn--"), tetapi tidak boleh diawali/diakhiri tanda hubung,
// panjangnya 1–63, dan hanya huruf kecil/angka/tanda hubung.
import { t } from '../lib/bahasa/inti';

/**
 * Mengembalikan pesan galat dalam bahasa aktif bila domain tidak sah, atau
 * null bila sah. Nilai dinilai sesudah trim + huruf kecil, sama seperti
 * yang dikirim ke server.
 */
export function validasiDomain(domainMentah: string): string | null {
  const domain = domainMentah.trim().toLowerCase();
  if (!domain) {
    return t('pengaturan.domainGalatWajib');
  }
  if (domain.length > 253) {
    return t('pengaturan.domainGalatTerlaluPanjang');
  }
  const labels = domain.split('.');
  if (labels.length < 2) {
    return t('pengaturan.domainGalatTanpaTitik');
  }
  for (const label of labels) {
    if (label.length === 0) {
      return t('pengaturan.domainGalatLabelKosong');
    }
    if (label.length > 63) {
      return t('pengaturan.domainGalatLabelTerlaluPanjang', { label: label.slice(0, 24) });
    }
    if (!/^[a-z0-9-]+$/.test(label)) {
      return t('pengaturan.domainGalatLabelKarakter', { label });
    }
    if (label.startsWith('-') || label.endsWith('-')) {
      return t('pengaturan.domainGalatLabelTandaHubung', { label });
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
    return t('pengaturan.domainGalatTldTanpaHuruf');
  }
  if (tld.length < 2) {
    return t('pengaturan.domainGalatTldTerlaluPendek');
  }
  return null;
}
