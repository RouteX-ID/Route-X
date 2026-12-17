import { describe, it, expect } from 'vitest';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber as baca } from './test/mock-bersama';

// B-1025 (Putaran Bersih UI/UX #18, Lane 3 K-07): `autocomplete` hilang
// di 9 input rahasia non-login — tanpa autoComplete="off", peramban /
// manajer sandi bebas menawarkan menyimpan kunci API/token sebagai
// "kata sandi" situs dan mengisi-silang antar-field rahasia. Keluarga
// sandi akun sudah lengkap (Login/ChangePassword/Users); sembilan
// field ini menyusul. Sensus sumber per situs persis daftar Lane 3:
// untuk tiap berkas, blok <input> yang memuat id situs wajib memuat
// autoComplete="off". (Dua situs egress juga dibuktikan perilaku di
// spec drawer uiux18.)

const blokInputDenganId = (sumber: string, id: string): string => {
  const idx = sumber.indexOf(`id="${id}"`);
  if (idx < 0) throw new Error(`id ${id} tidak ditemukan`);
  const awal = sumber.lastIndexOf('<input', idx);
  const akhir = sumber.indexOf('/>', idx);
  if (awal < 0 || akhir < 0) throw new Error(`blok input untuk ${id} tidak lengkap`);
  return sumber.slice(awal, akhir);
};

const SITUS: { berkas: string; id: string; keterangan: string }[] = [
  { berkas: 'components/egress/CloudProvisionDrawer.tsx', id: 'cf-api-token', keterangan: 'token Cloudflare' },
  { berkas: 'components/egress/CloudProvisionDrawer.tsx', id: 'deno-token', keterangan: 'token Deno' },
  { berkas: 'components/egress/CreateEgressDrawer.tsx', id: 'create-egress-proxy-url', keterangan: 'URL proxy buat' },
  { berkas: 'components/egress/EditEgressDrawer.tsx', id: 'edit-egress-proxy-url', keterangan: 'URL proxy edit' },
  { berkas: 'components/providers/FormTambahKredensial.tsx', id: 'cred-secret', keterangan: 'secret kredensial' },
  // B-1904 R7 tahap 1: input kunci cepat pindah ke TabAutentikasiProvider.tsx.
  { berkas: 'components/providers/TabAutentikasiProvider.tsx', id: 'quick-api-key', keterangan: 'kunci API cepat provider' },
  // B-1904 R7 tahap 2: input rahasia drawer form pindah berkas.
  { berkas: 'components/webhooks/DrawerFormWebhook.tsx', id: 'wh-secret', keterangan: 'secret webhook' },
];

describe('B-1025 — autocomplete="off" pada input rahasia non-login', () => {
  for (const situs of SITUS) {
    it(`${situs.keterangan} (${situs.id}) membawa autoComplete="off"`, () => {
      const blok = blokInputDenganId(baca(situs.berkas), situs.id);
      expect(blok).toContain('autoComplete="off"');
    });
  }

  it('kunci API CLI global (CLIApiKeyToolbar, tanpa id) membawa autoComplete="off"', () => {
    const sumber = baca('components/cli/CLIApiKeyToolbar.tsx');
    // PR-I5: aria-label kini kunci kamus; nilai id identik literal lama.
    expect(kamusId['cli.kunciApiUntukCli']).toBe('Kunci API Route-X untuk CLI');
    const idx = sumber.indexOf("aria-label={t('cli.kunciApiUntukCli')}");
    expect(idx).toBeGreaterThan(-1);
    const blok = sumber.slice(sumber.lastIndexOf('<input', idx), sumber.indexOf('/>', idx));
    expect(blok).toContain('autoComplete="off"');
  });

  it('kunci API per tool CLI (CLIToolCard, id dinamis cli-apikey-) membawa autoComplete="off"', () => {
    const sumber = baca('components/cli/CLIToolCard.tsx');
    const idx = sumber.indexOf('id={`cli-apikey-${tool.id}`}');
    expect(idx).toBeGreaterThan(-1);
    const blok = sumber.slice(sumber.lastIndexOf('<input', idx), sumber.indexOf('/>', idx));
    expect(blok).toContain('autoComplete="off"');
  });
});
