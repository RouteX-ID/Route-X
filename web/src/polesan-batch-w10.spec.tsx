import { kamusId } from './lib/bahasa/kamus-id';
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Batch W10 (Polesan UI/UX #10, B-1620): tiga placeholder yang LOLOS
// dari tabel perbaikan W-02 Putaran #9 — ketiganya sudah terukur oleh
// detektor sensus #9 (modal9.json kelas C, angka identik) tetapi tidak
// masuk tabel W-02, dan terverifikasi ulang oleh sensus gerbang #10
// pada biner hasil perbaikan #9. Akar bersama dengan W-02: aturan
// anti-zoom index.css memaksa font-size 16px untuk input pada ≤768px,
// sehingga placeholder yang dianggarkan pada 12px meluber melewati
// clientWidth kolomnya di lebar ponsel 390. Pola perbaikan tunggal,
// sama dengan W-02: persingkat menjadi contoh pendek; label di atas
// kolom TIDAK berubah dan sudah memuat penjelasannya.
//
// W10-01: fallback placeholder veld Secret API Key pada
// CreateProviderModal — string lama 24 huruf (±240px canvas @16px
// mono vs 230px tersedia di 390; sensus #10 modal10.json). Contoh
// mirip token sesudah kata "Bearer" dibuang; string final
// 'sk-... atau Bearer' (18 huruf ≈ 173px pada metrik mono 16px
// ±9,6px/huruf yang sama dengan angka sensus — muat dengan margin).
// String lama TIDAK ditulis ulang di spec ini (mengandung contoh
// mirip token); ketiadaannya dikunci oleh regex bentuknya.
// W10-02: placeholder Nama Kunci Klien pada CreateAPIKeyDrawer —
// 392 vs 292px @390 (defisit 100px, terpotong paling parah).
// W10-03: placeholder Deskripsi pada drawer aturan perutean —
// 301 vs 296px @390 (defisit 5px; margin di 834 hanya 2px). Veld yang
// sama persis ada di drawer Buat DAN drawer Edit (placeholder
// identik) — keduanya dipersingkat; membiarkan yang Edit berarti
// mempertahankan cacat yang sama pada veld yang sama.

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

describe('W10-01: fallback Secret API Key CreateProviderModal dipersingkat', () => {
  it('fallback persis "sk-... atau Bearer"; bentuk lama yang lebih panjang hilang', () => {
    // B-1904 R7 tahap 1: tab autentikasi pindah ke
    // TabAutentikasiProvider.tsx — penjaga membaca induk + anak,
    // assertion sama (negatif tetap menjangkau keduanya).
    const src = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/TabAutentikasiProvider.tsx');
    // PR-I3 ronde Blacksmith #1: placeholder preset kini kunci
    // kamus; fallback tanpa preset tetap kunci yang sama.
    expect(src).toContain(
      "currentPreset?.apiKeyPlaceholderKey ? t(currentPreset.apiKeyPlaceholderKey) : t('penyedia.placeholderKunciRahasia')",
    );
    // Bentuk lama: fallback yang sama tetapi diteruskan contoh mirip
    // token sesudah "Bearer " — pola regex, stringnya tidak disalin.
    expect(src).not.toMatch(/\|\| 'sk-\.\.\. atau Bearer\s[^']+'/);
  });

  it('tidak ada fallback Bearer bercontoh token di seluruh sumber produksi', () => {
    expect(semuaSumber()).not.toMatch(/'sk-\.\.\. atau Bearer\s[^']+'/);
  });
});

describe('W10-02: placeholder Nama Kunci Klien dipersingkat', () => {
  it('CreateAPIKeyDrawer memakai "Contoh: Cursor IDE"; string lama hilang di seluruh sumber', () => {
    const src = baca('components/apikeys/CreateAPIKeyDrawer.tsx');
    expect(src).toContain("placeholder={t('kunciApi.placeholderNamaKunci')}");
    expect(semuaSumber()).not.toContain(
      'Contoh: Cursor IDE, Backend Produksi, OpenWebUI',
    );
  });
});

describe('W10-03: placeholder Deskripsi aturan perutean dipersingkat', () => {
  it('drawer Buat dan Edit memakai "Catatan tujuan aturan…"; string lama hilang di seluruh sumber', () => {
    for (const rel of [
      'components/routing/CreateRuleDrawer.tsx',
      'components/routing/EditRuleDrawer.tsx',
    ]) {
      expect(baca(rel)).toContain("placeholder={t('perutean.deskripsiPlaceholder')}"); expect(kamusId['perutean.deskripsiPlaceholder']).toContain('Catatan tujuan aturan…');
    }
    expect(semuaSumber()).not.toContain(
      'Catatan tujuan atau spesifikasi aturan…',
    );
  });
});
