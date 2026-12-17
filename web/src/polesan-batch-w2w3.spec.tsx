import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kamusId } from './lib/bahasa/kamus-id';

// Batch W-02 + W-03 (Polesan UI/UX #9; W-02 = B-1618 H-02..H-05 +
// 5 situs baru sensus #9; W-03 = B-1619).
//
// W-02: keluarga placeholder panjang terpotong. Aturan anti-zoom
// index.css memaksa font-size 16px untuk input pada ≤768px, sehingga
// placeholder yang dianggarkan pada 12px meluber melewati clientWidth
// kolomnya (pengukuran canvas sensus #9: mis. INPUT CACHE 310 vs
// 266px @390; ID Model AddModelModal ±528 vs 292px — terpotong di
// SEMUA lebar). Pola perbaikan tunggal: persingkat menjadi contoh
// pendek; label di atas kolom sudah memuat penjelasannya. Spec ini
// mengunci string placeholder BARU per berkas dan ketiadaan string
// LAMA di seluruh sumber produksi web/src.
//
// W-03: span petunjuk kunci tersamar `(sk_live_****…)` di
// CLIApiKeyToolbar memakai text-text-muted #969696 11px di atas chip
// rgb(50,50,50) → kontras terhitung 4,33:1 < 4,5. Diganti ke
// text-text-secondary #B9B9B9 → ±6,4:1 di atas chip yang sama
// (dihitung ulang oleh uji di bawah dari rumus luminansi WCAG).


// DEVIASI TERCATAT (situs Webhook): tabel sensus #9 menulis target
// 'Untuk validasi signature', tetapi string itu menghapus nama header
// dari placeholder — bertabrakan dengan spec pengunci P46
// (pages/Webhooks.spec.tsx) yang mewajibkan placeholder secret memuat
// nama header yang benar 'X-RouteX-Signature' (skema terkunci Grup
// 7–9; operator penerima webhook harus tahu header itu). Target yang
// diterapkan: 'X-RouteX-Signature' saja (19 huruf ≈ 182px pada mono
// 16px — muat di semua lebar, tujuan anti-terpotong W-02 tercapai)
// dan P46 tetap utuh tanpa dilonggarkan.
//
// B-1697 (sapuan polesan, 28 Nov 2026) MENGGANTIKAN keputusan di atas:
// nama header sebagai placeholder ternyata menyesatkan — operator bisa
// mengetik nama header itu sebagai nilai secret. Baris SITUS di bawah
// kini mengunci placeholder BARU berupa contoh nilai secret
// ('whsec_GANTI_RAHASIA_ANDA', awalan whsec_ pola server dengan penanda
// GANTI_... sesuai konvensi placeholder rahasia repo — disposisi Neon
// ronde 2 PR #29) dan ketiadaan
// nama header di sumber produksi; uji P46 di Webhooks.spec.tsx
// diperbarui resmi bersamaan. Nama header tetap terkunci di backend
// (Grup 7–9).

const diSini = path.dirname(fileURLToPath(import.meta.url));

const baca = (rel: string) => readFileSync(path.join(diSini, rel), 'utf8');

function* jalan(dir: string): Generator<string> {
  for (const nama of readdirSync(dir)) {
    const p = path.join(dir, nama);
    if (statSync(p).isDirectory()) yield* jalan(p);
    else if (/\.tsx?$/.test(nama) && !/\.spec\.tsx?$/.test(nama)) yield p;
  }
}

const semuaSumber = () =>
  Array.from(jalan(diSini))
    .map((p) => readFileSync(p, 'utf8'))
    .join('\n');

// [berkas, placeholder lama, placeholder baru, (PR-I5) kunci kamus + literal id lama]
const SITUS: Array<[string, string, string, [keyof typeof kamusId, string]?]> = [
  ['components/providers/PricingDrawer.tsx', 'kosongkan untuk mengikuti input', "t('penyedia.contohHargaCache')"],
  ['components/providers/AddModelModal.tsx', 'claude-3-7-sonnet, gpt-4o, atau deepseek/deepseek-chat', "t('penyedia.contohModelPlaceholder')"],
  ['components/providers/FormTambahKredensial.tsx', 'mis. Kunci API Utama atau Token Cadangan', "t('penyedia.placeholderKunciUtama')"],
  // B-1904 R7 tahap 1: placeholder pindah ke TabAutentikasiProvider.tsx;
  // negatif induk dikunci uji tambahan di bawah tabel ini.
  ['components/providers/TabAutentikasiProvider.tsx', 'mis. Akun Tim Kantor, Key Cadangan, Akun Tier-2', "t('penyedia.placeholderAkunKantor')"],
  ['components/requests/RequestFilterBar.tsx', 'Cari ID permintaan, model, atau provider…', "t('permintaan.cariPlaceholder')"],
  ['components/client/DaftarKunciKlien.tsx', 'Cari berdasarkan nama atau prefix kunci…', "t('client.cariKunciApiPlaceholder')", ['client.cariKunciApiPlaceholder', 'Cari kunci API…']],
  ['components/cli/CLIFilterToolbar.tsx', 'Cari (misal: claude, opencode)…', "t('cli.cariCliPlaceholder')", ['cli.cariCliPlaceholder', 'Cari CLI…']],
  ['pages/AuditLogs.tsx', 'Aksi persis, mis. provider.create', "t('audit.contohAksi')", ['audit.contohAksi', 'provider.create']],
  ['pages/AuditLogs.tsx', 'Jenis sumber daya, mis. provider', "t('audit.contohSumberDaya')", ['audit.contohSumberDaya', 'provider']],
  ['pages/AuditLogs.tsx', 'ID pengguna aktor (UUID)', "t('audit.placeholderUuid')", ['audit.placeholderUuid', 'UUID pengguna']],
  // B-1904 R7 tahap 2: field rahasia drawer form pindah berkas.
  ['components/webhooks/DrawerFormWebhook.tsx', 'X-RouteX-Signature', "t('webhook.placeholderRahasia')", ['webhook.placeholderRahasia', 'whsec_GANTI_RAHASIA_ANDA']],
];

describe('W-02 — placeholder dipersingkat di 10 situs (11 string)', () => {
  for (const [berkas, lama, baru, kamus] of SITUS) {
    it(`${berkas}: "${baru}"`, () => {
      const src = baca(berkas);
      expect(src).toContain(baru);
      expect(src).not.toContain(lama);
      if (kamus) expect(kamusId[kamus[0]]).toContain(kamus[1]);
    });
  }

  it('B-1904: placeholder lama juga tidak kembali ke induk CreateProviderModal', () => {
    expect(baca('components/providers/CreateProviderModal.tsx')).not.toContain('mis. Akun Tim Kantor, Key Cadangan, Akun Tier-2');
  });

  it('sapuan: tidak ada placeholder lama yang tersisa di sumber produksi mana pun', () => {
    const gabungan = semuaSumber();
    for (const [, lama] of SITUS) {
      expect(gabungan).not.toContain(lama);
    }
  });
});

// Luminansi relatif WCAG 2.x + rasio kontras, untuk mendokumentasikan
// W-03 dengan angka, bukan kesan.
function luminansi(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function rasio(fg: string, bg: string): number {
  const [l1, l2] = [luminansi(fg), luminansi(bg)].sort((a, b) => b - a);
  return (l1 + 0.05) / (l2 + 0.05);
}

describe('W-03 — kontras petunjuk kunci tersamar di toolbar CLI', () => {
  it('span masked_key memakai text-text-secondary pada chip aktif (muted hanya cabang non-Aktif)', () => {
    const src = baca('components/cli/CLIApiKeyToolbar.tsx');
    const baris = src.split('\n').find((b) => b.includes('masked_key') && b.includes('span'));
    expect(baris).toBeDefined();
    // B-1673 putaran 2: kelas kini kondisional per status chip —
    // cabang Aktif WAJIB tetap text-text-secondary (niat W-03:
    // kontras petunjuk kunci >= 4,5:1); text-text-muted hanya
    // untuk chip Dicabut/Kedaluwarsa/Nonaktif yang memang redup.
    expect(baris!).toContain("labelStatus ? 'text-text-muted group-hover:text-text-secondary' : 'text-text-secondary group-hover:text-white'");
  });

  it('angka terdokumentasi: #B9B9B9 di atas chip rgb(50,50,50) ≥ 4,5:1; #969696 < 4,5:1', () => {
    // chip rgb(50,50,50) = #323232 (bg-bg-surface-2 di atas permukaan).
    expect(rasio('#B9B9B9', '#323232')).toBeGreaterThanOrEqual(4.5);
    expect(rasio('#969696', '#323232')).toBeLessThan(4.5);
  });
});
