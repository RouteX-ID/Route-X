import { describe, it, expect } from 'vitest';
import { slugNamaProvider, validasiProviderBaru, galatProviderBaru, apakahPenyediaManual, galatUrlDasar, matchPresetForProvider, matchExistingProvider, alasanTargetPoolTidakSah, endpointAzureBerparameter, namaProviderBebas } from './providerMatching';
import { mendukungGoogleOAuth, normalisasiHostUrl, KNOWN_PROVIDERS } from './ProviderIcons';
import type { Provider } from '../../types';

// Audit3 V-FF-09: slug dulu diterapkan senyap saat submit; validasi nama &
// base_url tidak ada sama sekali di modal buat provider.
describe('slugNamaProvider', () => {
  it('menormalisasi sama seperti jalur simpan', () => {
    expect(slugNamaProvider('OpenAI Saya!')).toBe('openai-saya-');
    expect(slugNamaProvider('  DeepSeek  ')).toBe('deepseek');
    expect(slugNamaProvider('my_provider-2')).toBe('my_provider-2');
  });
});

describe('validasiProviderBaru', () => {
  const ada = [{ name: 'openai', display_name: 'OpenAI' } as Provider];

  it('menerima form yang sah', () => {
    expect(
      validasiProviderBaru(
        { name: 'deepseek', display_name: 'DeepSeek', base_url: 'https://api.deepseek.com/v1' },
        ada
      )
    ).toBeNull();
  });

  it('menolak nama dan nama tampilan kosong', () => {
    expect(
      validasiProviderBaru({ name: '  ', display_name: 'X', base_url: 'https://a.b/v1' }, ada)
    ).toContain('Nama teknis');
    expect(
      validasiProviderBaru({ name: 'x', display_name: '', base_url: 'https://a.b/v1' }, ada)
    ).toContain('Nama tampilan');
  });

  it('menolak base_url kosong, bukan URL, dan non-http(s)', () => {
    expect(
      validasiProviderBaru({ name: 'x', display_name: 'X', base_url: '' }, ada)
    ).toContain('wajib diisi');
    expect(
      validasiProviderBaru({ name: 'x', display_name: 'X', base_url: 'bukan url' }, ada)
    ).toContain('bukan URL yang valid');
    expect(
      validasiProviderBaru({ name: 'x', display_name: 'X', base_url: 'ftp://a.b/v1' }, ada)
    ).toContain('http://');
  });

  it('menolak slug yang menabrak provider yang sudah ada', () => {
    expect(
      validasiProviderBaru({ name: 'OpenAI', display_name: 'Lain', base_url: 'https://a.b/v1' }, ada)
    ).toContain('sudah dipakai');
  });

  it('menolak nama yang slug-nya kosong/tanda hubung saja', () => {
    expect(
      validasiProviderBaru({ name: '!!!', display_name: 'X', base_url: 'https://a.b/v1' }, ada)
    ).toContain('tidak menghasilkan nama yang sah');
  });
});

// B-945: varian terstruktur memetakan pesan yang sama persis ke field
// pemiliknya untuk galat inline modal; validasiProviderBaru tidak berubah.
describe('galatProviderBaru (B-945)', () => {
  const ada = [{ name: 'openai', display_name: 'OpenAI' } as Provider];

  it('memetakan setiap pesan ke field pemiliknya', () => {
    expect(
      galatProviderBaru({ name: ' ', display_name: 'X', base_url: 'https://a.b/v1' }, ada)?.field
    ).toBe('name');
    expect(
      galatProviderBaru({ name: 'x', display_name: '', base_url: 'https://a.b/v1' }, ada)?.field
    ).toBe('display_name');
    expect(
      galatProviderBaru({ name: 'x', display_name: 'X', base_url: 'bukan url' }, ada)?.field
    ).toBe('base_url');
    expect(
      galatProviderBaru({ name: 'OpenAI', display_name: 'Lain', base_url: 'https://a.b/v1' }, ada)
        ?.field
    ).toBe('name');
  });

  it('pesannya identik dengan validasiProviderBaru', () => {
    const form = { name: 'x', display_name: 'X', base_url: '' };
    expect(galatProviderBaru(form, ada)?.pesan).toBe(validasiProviderBaru(form, ada));
    expect(
      galatProviderBaru(
        { name: 'deepseek', display_name: 'DeepSeek', base_url: 'https://api.deepseek.com/v1' },
        ada
      )
    ).toBeNull();
  });
});


// Blacksmith ronde 14 temuan 2 + 6.
describe('ronde 14 — hostname Google + template Cloudflare', () => {
  it('hostname uppercase tidak memenuhi kontrak backend', () => {
    expect(mendukungGoogleOAuth('google', 'https://daily-cloudcode-pa.googleapis.com')).toBe(true);
    expect(mendukungGoogleOAuth('google', 'https://DAILY-CLOUDCODE-PA.GOOGLEAPIS.COM')).toBe(false);
    expect(mendukungGoogleOAuth('google', 'https://Daily-Cloudcode-Pa.googleapis.com')).toBe(true);
    expect(normalisasiHostUrl('https://DAILY-CLOUDCODE-PA.GOOGLEAPIS.COM')).toBe('https://daily-cloudcode-pa.googleapis.com');
  });
  const cf = (base_url: string) => ({
    id: 'prov-cf', name: 'cloudflare-ai', display_name: 'Cloudflare AI',
    kind: 'openai_compatible', base_url,
  }) as unknown as Provider;
  it('account ID nyata = preset asli; placeholder/relay = manual', () => {
    expect(apakahPenyediaManual(cf('https://api.cloudflare.com/client/v4/accounts/abc123/ai/v1'))).toBe(false);
    expect(apakahPenyediaManual(cf('https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1'))).toBe(true);
    expect(apakahPenyediaManual(cf('https://api.cloudflare.com/client/v4/accounts/%7Baccount_id%7D/ai/v1'))).toBe(true);
    expect(apakahPenyediaManual(cf('https://api.cloudflare.com/client/v4/accounts//ai/v1'))).toBe(true);
    expect(apakahPenyediaManual(cf('https://relay.example.com/client/v4/accounts/abc123/ai/v1'))).toBe(true);
  });
  it('placeholder ditolak validasi URL', () => {
    expect(galatUrlDasar('https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1')).not.toBeNull();
    expect(galatUrlDasar('https://api.cloudflare.com/client/v4/accounts/%7Baccount_id%7D/ai/v1')).not.toBeNull();
    expect(galatUrlDasar('https://api.cloudflare.com/client/v4/accounts/abc123/ai/v1')).toBeNull();
  });
});

// Blacksmith ronde 15 temuan 8.
describe('ronde 15 — segmen Cloudflare konkret', () => {
  it('kosong/%20/%2F ditolak validasi + manual', () => {
    for (const id of ['', '%20', '%2F']) {
      const url = `https://api.cloudflare.com/client/v4/accounts/${id}/ai/v1`;
      expect(galatUrlDasar(url)).not.toBeNull();
    }
    expect(galatUrlDasar('https://relay.example.com/client/v4/accounts//ai/v1')).toBeNull();
  });
});

// Blacksmith ronde 16 temuan 7 + 11.
describe('ronde 16 — klasifikasi Google endpoint + segmen Cloudflare', () => {
  it('display_name Antigravity + endpoint Gemini = preset Google', () => {
    const p = {
      id: 'prov-g', name: 'google-gemini',
      display_name: 'Gemini migrasi Antigravity', kind: 'google',
      base_url: 'https://generativelanguage.googleapis.com',
    } as unknown as Provider;
    expect(matchPresetForProvider(p)?.id).toBe('google');
    const agy = KNOWN_PROVIDERS.find((x) => x.id === 'antigravity')!;
    const gem = KNOWN_PROVIDERS.find((x) => x.id === 'google')!;
    expect(matchExistingProvider(agy, [p])).toBeNull();
    expect(matchExistingProvider(gem, [p])?.id).toBe('prov-g');
  });
  it('tabel segmen Cloudflare konsisten matcher + validator', () => {
    for (const id of ['%09', '%20abc', '%7Baccount%5Fid%7D']) {
      const url = `https://api.cloudflare.com/client/v4/accounts/${id}/ai/v1`;
      expect(galatUrlDasar(url)).not.toBeNull();
      const p = {
        id: 'prov-cf', name: 'cloudflare-ai', display_name: 'Cloudflare AI',
        kind: 'openai_compatible', base_url: url,
      } as unknown as Provider;
      expect(apakahPenyediaManual(p)).toBe(true);
    }
  });
});

// Blacksmith ronde 17 temuan 1, 9, 11.
describe('ronde 17 — klasifikasi efektif Google + Cloudflare kapital', () => {
  const gem = KNOWN_PROVIDERS.find((x) => x.id === 'google')!;
  const agy = KNOWN_PROVIDERS.find((x) => x.id === 'antigravity')!;
  const buat = (o: Record<string, unknown>) => o as unknown as Provider;
  it('nama persis protokol lain tidak mengalahkan endpoint Gemini resmi', () => {
    const a = buat({ id: 'a', name: 'google-gemini', display_name: 'Relay', kind: 'openai_compatible', base_url: 'https://relay.example.com/v1' });
    const b = buat({ id: 'b', name: 'google-gemini-2', display_name: 'Gemini', kind: 'google', base_url: 'https://generativelanguage.googleapis.com' });
    expect(matchExistingProvider(gem, [a, b])?.id).toBe('b');
    expect(matchExistingProvider(gem, [b, a])?.id).toBe('b');
  });
  it('nama teknis antigravity + URL Gemini = Antigravity; display saja bukan', () => {
    const teknis = buat({ id: 't', name: 'antigravity-deepmind', display_name: 'Gemini', kind: 'google', base_url: 'https://generativelanguage.googleapis.com' });
    const display = buat({ id: 'd', name: 'google-gemini', display_name: 'Antigravity', kind: 'google', base_url: 'https://generativelanguage.googleapis.com' });
    expect(matchPresetForProvider(teknis)?.id).toBe('antigravity');
    expect(matchPresetForProvider(display)?.id).toBe('google');
    expect(matchExistingProvider(agy, [display])).toBeNull();
    expect(matchExistingProvider(gem, [teknis])).toBeNull();
  });
  it('hostname Cloud Code non-daily = Antigravity', () => {
    const p = buat({ id: 'c', name: 'google-cloud', display_name: 'Cloud', kind: 'google', base_url: 'https://cloudcode-pa.googleapis.com' });
    expect(matchPresetForProvider(p)?.id).toBe('antigravity');
    expect(matchExistingProvider(agy, [p])?.id).toBe('c');
  });
  it('ACCOUNTS kapital: segmen buruk ditolak, ID valid bukan preset', () => {
    for (const id of ['%09', '%20abc']) {
      expect(galatUrlDasar(`https://api.cloudflare.com/client/v4/ACCOUNTS/${id}/ai/v1`)).not.toBeNull();
    }
    const valid = 'https://api.cloudflare.com/client/v4/ACCOUNTS/abc123/ai/v1';
    expect(galatUrlDasar(valid)).toBeNull();
    const p = buat({ id: 'cf', name: 'cloudflare-ai', display_name: 'Cloudflare AI', kind: 'openai_compatible', base_url: valid });
    expect(apakahPenyediaManual(p)).toBe(true);
  });
});

// Blacksmith ronde 18 temuan 2+3.
describe('ronde 18 — protokol non-Google + reverse proxy path', () => {
  const buat = (o: Record<string, unknown>) => o as unknown as Provider;
  it('preset OpenAI tidak memilih anthropic bernama openai-main', () => {
    const openai = KNOWN_PROVIDERS.find((x) => x.id === 'openai')!;
    const a = buat({ id: 'a', name: 'openai-main', display_name: 'Relay', kind: 'anthropic', base_url: 'https://relay.example.com/v1' });
    const b = buat({ id: 'b', name: 'openai-cadangan', display_name: 'OpenAI', kind: 'openai', base_url: openai.baseUrl });
    expect(matchExistingProvider(openai, [a, b])?.id).toBe('b');
    expect(matchExistingProvider(openai, [b, a])?.id).toBe('b');
  });
  it('reverse proxy path cloudcode = Antigravity efektif', () => {
    const p = buat({ id: 'rp', name: 'corp', display_name: 'Corp', kind: 'google', base_url: 'https://proxy.example/v1/cloudcode-pa.googleapis.com' });
    expect(matchPresetForProvider(p)?.id).toBe('antigravity');
    const gem = KNOWN_PROVIDERS.find((x) => x.id === 'google')!;
    expect(matchExistingProvider(gem, [p])).toBeNull();
  });
});

// Blacksmith ronde 19 temuan 3-5.
describe('ronde 19 — Azure/OpenAI + arah kebalikan + kapital dialek', () => {
  const buat = (o: Record<string, unknown>) => o as unknown as Provider;
  it('OpenAI saja tidak dipilih untuk Azure dan sebaliknya', () => {
    const openai = KNOWN_PROVIDERS.find((x) => x.id === 'openai')!;
    const azure = KNOWN_PROVIDERS.find((x) => x.id === 'azure')!;
    const o = buat({ id: 'o', name: 'openai-main', display_name: 'OpenAI', kind: 'openai', base_url: 'https://api.openai.com/v1' });
    const a = buat({ id: 'a', name: 'azure-openai', display_name: 'Azure', kind: 'openai', base_url: 'https://res.openai.azure.com/openai/deployments/d' });
    expect(matchExistingProvider(azure, [o])).toBeNull();
    expect(matchExistingProvider(openai, [a])).toBeNull();
    expect(matchExistingProvider(azure, [o, a])?.id).toBe('a');
    expect(matchExistingProvider(openai, [a, o])?.id).toBe('o');
  });
  it('anthropic bernama openai-main memperoleh preset anthropic', () => {
    const p = buat({ id: 'x', name: 'openai-main', display_name: 'OpenAI', kind: 'anthropic', base_url: 'https://api.anthropic.com/v1' });
    expect(matchPresetForProvider(p)?.id).toBe('anthropic');
  });
  it('path CLOUDCODE kapital bukan Antigravity efektif', () => {
    const p = buat({ id: 'y', name: 'corp', display_name: 'Corp', kind: 'google', base_url: 'https://proxy.example/v1/CLOUDCODE-PA.GOOGLEAPIS.COM' });
    expect(matchPresetForProvider(p)?.id).toBe('google');
  });
});

// Blacksmith ronde 20 temuan 1+9.
describe('ronde 20 — klasifikasi vendor Azure/OpenAI + template Azure', () => {
  const buat = (o: Record<string, unknown>) => o as unknown as Provider;
  const openai = KNOWN_PROVIDERS.find((x) => x.id === 'openai')!;
  const azure = KNOWN_PROVIDERS.find((x) => x.id === 'azure')!;
  const DEPLOY = 'https://res.openai.azure.com/openai/deployments/d';

  it('nama azure-openai + endpoint api.openai.com = OpenAI, bukan Azure', () => {
    const p = buat({ id: 'p', name: 'azure-openai', display_name: 'X', kind: 'openai', base_url: 'https://api.openai.com/v1' });
    const a = buat({ id: 'a', name: 'corp-prod', display_name: 'A', kind: 'openai', base_url: DEPLOY });
    expect(matchPresetForProvider(p)?.id).toBe('openai');
    expect(matchExistingProvider(azure, [p])).toBeNull();
    expect(matchExistingProvider(openai, [p])?.id).toBe('p');
    expect(matchExistingProvider(azure, [p, a])?.id).toBe('a');
    expect(matchExistingProvider(azure, [a, p])?.id).toBe('a');
    expect(matchExistingProvider(openai, [a, p])?.id).toBe('p');
  });

  it('cermin: nama openai-main + deployment Azure konkret = Azure', () => {
    const p = buat({ id: 'p', name: 'openai-main', display_name: 'X', kind: 'openai', base_url: DEPLOY });
    expect(matchPresetForProvider(p)?.id).toBe('azure');
    expect(matchExistingProvider(openai, [p])).toBeNull();
    expect(matchExistingProvider(azure, [p])?.id).toBe('p');
  });

  it('corp-prod + deployment Azure konkret dipilih preset Azure', () => {
    const p = buat({ id: 'p', name: 'corp-prod', display_name: 'X', kind: 'openai', base_url: DEPLOY });
    const o = buat({ id: 'o', name: 'corp', display_name: 'O', kind: 'openai', base_url: 'https://api.openai.com/v1' });
    expect(matchPresetForProvider(p)?.id).toBe('azure');
    expect(matchExistingProvider(azure, [p])?.id).toBe('p');
    expect(matchExistingProvider(openai, [p])).toBeNull();
    expect(matchExistingProvider(azure, [o, p])?.id).toBe('p');
    expect(matchExistingProvider(openai, [p, o])?.id).toBe('o');
  });

  it('corp + api.openai.com tanpa /v1 dipilih preset OpenAI', () => {
    const p = buat({ id: 'p', name: 'corp', display_name: 'X', kind: 'openai', base_url: 'https://api.openai.com' });
    expect(matchPresetForProvider(p)?.id).toBe('openai');
    expect(matchExistingProvider(openai, [p])?.id).toBe('p');
    expect(matchExistingProvider(azure, [p])).toBeNull();
  });

  it('relay ambigu kind openai tidak dipilih dari kind saja', () => {
    const p = buat({ id: 'p', name: 'corp', display_name: 'X', kind: 'openai', base_url: 'https://relay.example.com/v1' });
    expect(matchPresetForProvider(p)).toBeNull();
    expect(matchExistingProvider(azure, [p])).toBeNull();
    expect(matchExistingProvider(openai, [p])).toBeNull();
  });

  it('suffix azure-openai-2 + relay = Azure; nama persis dan endpoint resmi mengalahkan suffix', () => {
    const suffix = buat({ id: 's', name: 'azure-openai-2', display_name: 'S', kind: 'openai', base_url: 'https://relay.example.com/v1' });
    const persis = buat({ id: 'e', name: 'azure-openai', display_name: 'E', kind: 'openai', base_url: 'https://relay.example.com/v1' });
    const resmi = buat({ id: 'r', name: 'corp-prod', display_name: 'R', kind: 'openai', base_url: DEPLOY });
    expect(matchPresetForProvider(suffix)?.id).toBe('azure');
    expect(matchExistingProvider(azure, [suffix])?.id).toBe('s');
    expect(matchExistingProvider(openai, [suffix])).toBeNull();
    expect(matchExistingProvider(azure, [suffix, persis])?.id).toBe('e');
    expect(matchExistingProvider(azure, [persis, suffix])?.id).toBe('e');
    expect(matchExistingProvider(azure, [suffix, resmi])?.id).toBe('r');
    expect(matchExistingProvider(azure, [resmi, suffix])?.id).toBe('r');
    const suffixO = buat({ id: 'so', name: 'openai-main-2', display_name: 'SO', kind: 'openai', base_url: 'https://relay.example.com/v1' });
    expect(matchPresetForProvider(suffixO)?.id).toBe('openai');
    expect(matchExistingProvider(openai, [suffixO])?.id).toBe('so');
  });

  it('display_name saja bukan sinyal vendor', () => {
    for (const display_name of ['Azure OpenAI', 'OpenAI']) {
      const p = buat({ id: 'p', name: 'corp', display_name, kind: 'openai', base_url: 'https://relay.example.com/v1' });
      expect(matchPresetForProvider(p)).toBeNull();
      expect(matchExistingProvider(azure, [p])).toBeNull();
      expect(matchExistingProvider(openai, [p])).toBeNull();
    }
  });

  it('kind anthropic bernama azure-openai berhost Azure bukan kandidat', () => {
    const p = buat({ id: 'p', name: 'azure-openai', display_name: 'X', kind: 'anthropic', base_url: DEPLOY });
    expect(matchExistingProvider(azure, [p])).toBeNull();
    expect(matchExistingProvider(openai, [p])).toBeNull();
    expect(matchPresetForProvider(p)?.id).toBe('anthropic');
  });

  it('apakahPenyediaManual pola deployment Azure', () => {
    const mk = (name: string, base_url: string) =>
      buat({ id: 'p', name, display_name: 'X', kind: 'openai', base_url });
    expect(apakahPenyediaManual(mk('azure-openai', DEPLOY))).toBe(false);
    expect(apakahPenyediaManual(mk('azure-openai-2', DEPLOY))).toBe(false);
    expect(apakahPenyediaManual(mk('corp-prod', DEPLOY))).toBe(true);
    expect(apakahPenyediaManual(mk('azure-openai', 'https://api.openai.com/v1'))).toBe(true);
    expect(apakahPenyediaManual(mk('azure-openai', azure.baseUrl))).toBe(true);
  });

  it('template Azure belum diisi ditolak galatUrlDasar', () => {
    for (const url of [
      'https://RESOURCE.openai.azure.com/openai/deployments/DEPLOYMENT',
      'https://res.openai.azure.com/openai/deployments/DEPLOYMENT',
      'https://RESOURCE.openai.azure.com/openai/deployments/mydep',
      'https://resource.openai.azure.com/openai/deployments/deployment',
      'https://res.openai.azure.com/openai/deployments/',
      'https://res.openai.azure.com/openai/deployments',
    ]) {
      expect(galatUrlDasar(url), url).not.toBeNull();
    }
    expect(
      galatProviderBaru(
        { name: 'azure-openai', display_name: 'Azure', base_url: azure.baseUrl },
        [],
      )?.field,
    ).toBe('base_url');
    for (const url of [
      'https://res.openai.azure.com/openai/deployments/mydep',
      'https://res.openai.azure.com',
      'https://relay.example.com/DEPLOYMENT',
      'https://resource.example.com/v1',
    ]) {
      expect(galatUrlDasar(url), url).toBeNull();
    }
  });
});

describe('ronde 21 — template Azure, editor deployment, nama bebas', () => {
  const buat = (o: Record<string, unknown>) => o as unknown as Provider;
  const openai = KNOWN_PROVIDERS.find((x) => x.id === 'openai')!;
  const azure = KNOWN_PROVIDERS.find((x) => x.id === 'azure')!;
  const google = KNOWN_PROVIDERS.find((x) => x.id === 'google')!;
  const TEMPLATE = [
    'https://RESOURCE.openai.azure.com/openai/deployments/DEPLOYMENT',
    'https://res.openai.azure.com/openai/deployments/DEPLOYMENT',
    'https://RESOURCE.openai.azure.com/openai/deployments/mydep',
    'https://resource.openai.azure.com/openai/deployments/deployment',
    'https://res.openai.azure.com/openai/deployments/',
    'https://res.openai.azure.com/openai/deployments',
  ];

  it('#2 template penuh/parsial tidak terklasifikasi dari nama', () => {
    for (const base_url of TEMPLATE) {
      for (const name of ['azure-openai', 'azure-openai-2', 'openai-main', 'corp']) {
        const p = buat({ id: 'p', name, display_name: 'X', kind: 'openai', base_url });
        expect(matchPresetForProvider(p), `${name} ${base_url}`).toBeNull();
        expect(matchExistingProvider(azure, [p])).toBeNull();
        expect(matchExistingProvider(openai, [p])).toBeNull();
        expect(alasanTargetPoolTidakSah(azure, p)).toBe('url');
        expect(alasanTargetPoolTidakSah(null, p)).toBe('url');
      }
    }
    const relayAzure = buat({ id: 'a', name: 'azure-openai', display_name: 'X', kind: 'openai', base_url: 'https://relay.example.com/v1' });
    const relayOpenai = buat({ id: 'o', name: 'openai-main', display_name: 'X', kind: 'openai', base_url: 'https://relay.example.com/v1' });
    expect(matchExistingProvider(azure, [relayAzure])?.id).toBe('a');
    expect(matchExistingProvider(openai, [relayOpenai])?.id).toBe('o');
  });

  it('#2 alasan target pool: vendor berubah vs sah', () => {
    const mk = (name: string, base_url: string, kind = 'openai') =>
      buat({ id: 'p', name, display_name: 'X', kind, base_url });
    expect(alasanTargetPoolTidakSah(azure, mk('azure-openai', 'https://api.openai.com/v1'))).toBe('vendor');
    expect(alasanTargetPoolTidakSah(azure, mk('corp', 'https://relay.example.com/v1'))).toBe('vendor');
    expect(alasanTargetPoolTidakSah(azure, mk('azure-openai', 'https://relay.example.com/v1'))).toBeNull();
    expect(alasanTargetPoolTidakSah(azure, mk('corp-prod', 'https://res.openai.azure.com/openai/deployments/dep-a'))).toBeNull();
    expect(alasanTargetPoolTidakSah(null, mk('corp', 'https://relay.example.com/v1'))).toBeNull();
    expect(alasanTargetPoolTidakSah(google, mk('google', '', 'google'))).toBeNull();
  });

  it('#3 pola deployment tepat + predikat editor berparameter', () => {
    const mk = (name: string, base_url: string, kind = 'openai') =>
      buat({ id: 'p', name, display_name: 'X', kind, base_url });
    const tepat = 'https://res.openai.azure.com/openai/deployments/dep-a';
    expect(apakahPenyediaManual(mk('azure-openai', tepat))).toBe(false);
    expect(apakahPenyediaManual(mk('azure-openai-2', `${tepat}/`))).toBe(false);
    expect(apakahPenyediaManual(mk('azure-openai', `${tepat}/chat/completions`))).toBe(true);
    expect(endpointAzureBerparameter(mk('azure-openai', tepat))).toBe(true);
    expect(endpointAzureBerparameter(mk('azure-openai', `${tepat}/chat/completions`))).toBe(true);
    expect(endpointAzureBerparameter(mk('azure-openai', TEMPLATE[0]))).toBe(true);
    expect(endpointAzureBerparameter(mk('openai-main', 'https://api.openai.com/v1'))).toBe(false);
    expect(endpointAzureBerparameter(mk('azure-openai', 'https://relay.example.com/v1'))).toBe(false);
    expect(endpointAzureBerparameter(mk('azure-openai', tepat, 'anthropic'))).toBe(false);
  });

  it('#9 nama bebas: dasar, suffix, lubang', () => {
    const daftar = (...names: string[]) =>
      names.map((name) => buat({ id: name, name, display_name: name, kind: 'openai', base_url: 'https://api.openai.com/v1' }));
    expect(namaProviderBebas('azure-openai', daftar())).toBe('azure-openai');
    expect(namaProviderBebas('azure-openai', daftar('azure-openai'))).toBe('azure-openai-2');
    expect(namaProviderBebas('azure-openai', daftar('azure-openai', 'azure-openai-3'))).toBe('azure-openai-2');
    expect(namaProviderBebas('azure-openai', daftar('azure-openai', 'azure-openai-2', 'azure-openai-3'))).toBe('azure-openai-4');
    expect(namaProviderBebas('azure-openai', daftar('azure-openai-2'))).toBe('azure-openai');
  });
});
