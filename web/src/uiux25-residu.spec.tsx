import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { kamusId } from './lib/bahasa/kamus-id';

// Putaran Bersih UI/UX #25 — MR-1 (Residu #24: B-1195, B-1196, B-1203, B-1209):
// String bahasa permukaan yang lolos dari Perbaikan #24 karena spec
// pengunci #24 tidak mengunci string lamanya (pelajaran C-01..C-03).
// Spec pengunci ditulis MERAH-DULU di atas basis bf5f7892: sensus sumber
// (frasa lama hilang, padanan Indonesia tampil) TANPA vi.mock apa pun
// di berkas ini. Setiap butir punya ASERSI NEGATIF EKSPLISIT atas
// ketiadaan string lama — spec yang hanya merender tampilan baru
// TIDAK CUKUP (C-01).
//
// - B-1195 + B-1196 — SATU string, SATU pemilik (MR-1 ronde #25):
//   CloudProvisionDrawer.tsx:197 — "Gagal mendeploy ke Deno Deploy.
//   Pastikan access token valid." → "Gagal menyebarkan ke Deno Deploy.
//   Pastikan token akses valid." (B-1195: "access token" generik;
//   B-1196: "mendeploy").
// - B-1203 — APIKeyCard.tsx:75 — parenthetical "(masked)" dihapus dari
//   toast salin nilai bertopeng.
// - B-1209 — clipboard.ts:25 — "Clipboard tidak dapat diakses di
//   peramban ini." → "Papan klip tidak dapat diakses di peramban ini."
//
// Yang DIPERTAHANKAN (penjaga di bawah):
// - "Deno Deploy Access Token" sebagai nama field produk
//   (CloudProvisionDrawer.tsx:171,494).
// - "masked_key" / "masked_hint" sebagai nama field kode.
// - "navigator.clipboard" di kode.

const baca = (rel: string) => readFileSync(join(process.cwd(), 'src', rel), 'utf8');

// Sapuan seluruh web/src (berkas sumber non-spec): frasa lama tidak boleh
// tersisa di berkas sumber mana pun. Berkas *.spec.* dikecualikan karena
// spec pengunci sendiri menyebut frasa lama di asersi negatifnya.
function berkasSumber(dir: string, acc: string[] = []): string[] {
  for (const ent of readdirSync(dir)) {
    const p = join(dir, ent);
    if (statSync(p).isDirectory()) berkasSumber(p, acc);
    else if ((p.endsWith('.ts') || p.endsWith('.tsx')) && !p.endsWith('.spec.tsx') && !p.endsWith('.spec.ts')) acc.push(p);
  }
  return acc;
}

const FRASA_LAMA = [
  'Gagal mendeploy ke Deno Deploy. Pastikan access token valid.',
  'mendeploy',
  'Pastikan access token valid.',
  'nilai bertopeng (masked)',
  'Clipboard tidak dapat diakses',
];

describe('sapuan web/src: frasa lama residu #24 tidak tersisa di sumber', () => {
  it('tidak ada berkas sumber non-spec yang masih mengandung frasa lama', () => {
    const pelanggar: string[] = [];
    for (const f of berkasSumber(join(process.cwd(), 'src'))) {
      const isi = readFileSync(f, 'utf8');
      for (const frasa of FRASA_LAMA) {
        if (isi.includes(frasa)) pelanggar.push(`${f.replace(process.cwd() + '/', '')}: ${frasa}`);
      }
    }
    expect(pelanggar).toEqual([]);
  });
});

describe('B-1195 + B-1196: galat deploy Deno di CloudProvisionDrawer', () => {
  it('string lama hilang, padanan Indonesia tampil', () => {
    const src = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(src).not.toContain('Gagal mendeploy ke Deno Deploy. Pastikan access token valid.');
    expect(src).not.toContain('mendeploy');
    expect(src).not.toContain('Pastikan access token valid.');
    expect(src).toContain("'egress.gagalDeno'"); expect(kamusId['egress.gagalDeno']).toContain('Gagal menyebarkan ke Deno Deploy. Pastikan token akses valid.');
  });
});

describe('B-1203: toast salin nilai bertopeng di APIKeyCard', () => {
  it('parenthetical "(masked)" hilang, kalimat baru tampil', () => {
    const src = baca('components/apikeys/APIKeyCard.tsx');
    expect(src).not.toContain('nilai bertopeng (masked)');
    expect(src).toContain(
      "t('kunciApi.salinBertopengPeringatan')",
    );
  });
});

describe('B-1209: galat fallback salin di clipboard.ts', () => {
  it('"Clipboard" tampil hilang, "Papan klip" tampil', () => {
    const src = baca('utils/clipboard.ts');
    expect(src).not.toContain('Clipboard tidak dapat diakses');
    expect(src).toContain("throw new Error(t('umum.papanKlipTidakTersedia'));"); expect(kamusId['umum.papanKlipTidakTersedia']).toBe('Papan klip tidak dapat diakses di peramban ini.');
  });
});

describe('Penjaga: yang dinyatakan TIDAK disentuh tetap ada', () => {
  it('"Deno Deploy Access Token" sebagai nama field produk dipertahankan', () => {
    const src = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(src).toContain("setGalat({ kunci: 'egress.denoTokenWajib' }, 'deno-token')"); expect(kamusId['egress.denoTokenWajib']).toContain('Deno Deploy Access Token wajib diisi.');
    expect(src).toContain('Deno Deploy Access Token *');
  });

  it('nama field kode masked_key / masked_hint dipertahankan', () => {
    const srcKartu = baca('components/apikeys/APIKeyCard.tsx');
    expect(srcKartu).toContain('apiKey.masked_key');
    const srcPool = baca('components/egress/EgressPoolCard.tsx');
    expect(srcPool).toContain('pool.masked_hint');
  });

  it('navigator.clipboard di kode dipertahankan (hanya teks tampil yang diubah)', () => {
    const src = baca('utils/clipboard.ts');
    expect(src).toContain('navigator.clipboard');
    expect(src).toContain('navigator.clipboard.writeText(text)');
  });
});
