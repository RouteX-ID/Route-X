import type { Provider } from '../../types';
import { t, tJamak, type Bahasa } from '../../lib/bahasa/inti';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import {
  KNOWN_PROVIDERS,
  type KnownProviderPreset,
} from './ProviderIcons';

/**
 * Mencocokkan entitas Provider ke KnownProviderPreset dengan klasifikasi multi-pass
 * dan pemisahan tegas antara Google Gemini vs Google Antigravity.
 */
const presetGoogleDariEndpoint = (
  provider: Provider | null | undefined,
): KnownProviderPreset | null => {
  if (!provider || provider.kind !== 'google') return null;
  try {
    const host = new URL(provider.base_url || '').hostname.toLowerCase();
    if (host === 'daily-cloudcode-pa.googleapis.com') {
      return KNOWN_PROVIDERS.find((p) => p.id === 'antigravity') ?? null;
    }
    if (host === 'generativelanguage.googleapis.com') {
      return KNOWN_PROVIDERS.find((p) => p.id === 'google') ?? null;
    }
  } catch {
    return null;
  }
  return null;
};

const endpointTerurai = (provider: Provider): boolean => {
  const mentah = (provider.base_url || '').trim();
  if (!mentah) return false;
  try {
    return new URL(mentah).hostname !== '';
  } catch {
    return false;
  }
};

export const matchPresetForProvider = (
  provider: Provider | null | undefined
): KnownProviderPreset | null => {
  if (!provider || typeof provider !== 'object') return null;

  const provName = (provider.name || '').trim().toLowerCase();
  const provDisplay = (provider.display_name || '').trim().toLowerCase();
  const provBaseUrl = (provider.base_url || '').trim().replace(/\/+$/, '');
  const provKind = provider.kind;

  // Ronde 16 temuan 7: Google diklasifikasi endpoint
  // aktual, bukan nama tampilan.
  const presetGoogle = presetGoogleDariEndpoint(provider);
  if (presetGoogle) return presetGoogle;
  if (provName.includes('antigravity')) {
    const agPreset = KNOWN_PROVIDERS.find((p) => p.id === 'antigravity');
    if (agPreset) return agPreset;
  }
  // Nama tampilan hanya sinyal terakhir untuk data lama
  // tanpa endpoint terurai; endpoint aktual yang ada
  // selalu menang atas label merek.
  if (!endpointTerurai(provider) && provDisplay.includes('antigravity')) {
    const agPreset = KNOWN_PROVIDERS.find((p) => p.id === 'antigravity');
    if (agPreset) return agPreset;
  }

  // Pass 2: Kecocokan Persis (Exact Match)
  const byExact = KNOWN_PROVIDERS.find((p) => {
    const pName = p.name.toLowerCase();
    const pId = p.id.toLowerCase();
    const pDisplay = p.displayName.toLowerCase();

    if (provName && (pName === provName || pId === provName || pDisplay === provName)) {
      return true;
    }
    if (provDisplay && (pDisplay === provDisplay || pName === provDisplay || pId === provDisplay)) {
      return true;
    }
    return false;
  });
  if (byExact) return byExact;

  // Pass 3: Kecocokan Prefix Nama Provider
  const byPrefix = KNOWN_PROVIDERS.find((p) => {
    if (!provName) return false;
    // Proteksi: Google Gemini tidak boleh mengklaim Antigravity
    if (p.id === 'google' && (provName.includes('antigravity') || provDisplay.includes('antigravity'))) {
      return false;
    }
    const pName = p.name.toLowerCase();
    const pId = p.id.toLowerCase();
    return (
      provName.startsWith(pName) ||
      provName.startsWith(pId) ||
      pId === provName.split('-')[0]
    );
  });
  if (byPrefix) return byPrefix;

  // Pass 4: Kecocokan BaseURL (dinormalisasi)
  if (provBaseUrl) {
    const byBaseUrl = KNOWN_PROVIDERS.find((p) => {
      const pBase = (p.baseUrl || '').trim().replace(/\/+$/, '');
      if (!pBase || pBase !== provBaseUrl) return false;
      // Proteksi segregasi BaseURL
      if (p.id === 'google' && (provName.includes('antigravity') || provDisplay.includes('antigravity'))) {
        return false;
      }
      return true;
    });
    if (byBaseUrl) return byBaseUrl;
  }

  // Pass 5: Kind Fallback Spesifik
  if (provKind && !['openai_compatible', 'custom'].includes(provKind)) {
    if (provKind === 'google') {
      // Kasus Antigravity sudah tersaring di Pass 1 dan Pass 4, sisanya adalah Gemini
      const geminiPreset = KNOWN_PROVIDERS.find((p) => p.id === 'google');
      if (geminiPreset) return geminiPreset;
    } else {
      const byKind = KNOWN_PROVIDERS.find((p) => p.kind === provKind);
      if (byKind) return byKind;
    }
  }

  return null;
};


/**
 * Ronde 13 temuan 2: penyedia MANUAL (form Pengaturan
 * tampil) dinilai dari nama teknis + kind + endpoint
 * preset sekaligus. Slug mirip preset (openai-main-2)
 * dengan kind/URL relay sendiri adalah penyedia manual
 * sah — nama saja tidak menghilangkan formulirnya.
 * Placeholder template preset ({account_id} Cloudflare)
 * dicocokkan sebagai satu segmen path.
 */
const normalisasiEndpoint = (url: string): string => {
  const mentah = (url || '').trim().replace(/\/+$/, '');
  try {
    const u = new URL(mentah);
    const path = u.pathname.replace(/\/+$/, '');
    return `${u.protocol.toLowerCase()}//${u.host.toLowerCase()}${path}${u.search}`;
  } catch {
    return mentah.toLowerCase();
  }
};

const segmenCloudflareKonkret = (segmen: string): boolean => {
  let terurai: string;
  try {
    terurai = decodeURIComponent(segmen);
  } catch {
    return false;
  }
  return (
    terurai.trim() !== '' &&
    !/\s/.test(terurai) &&
    !terurai.includes('/') &&
    !/[{}]/.test(terurai)
  );
};

const endpointCocokPreset = (baseUrl: string, presetUrl: string): boolean => {
  const aktual = normalisasiEndpoint(baseUrl);
  // Ronde 14 temuan 6: URL parser meng-encode {account_id}
  // menjadi %7Baccount_id%7D — kembalikan token template
  // sebelum pencocokan per segmen.
  const preset = normalisasiEndpoint(presetUrl).replace(
    /%7B([^%]+)%7D/gi,
    '{$1}',
  );
  if (!aktual || !preset) return false;
  if (!preset.includes('{')) return aktual === preset;
  const pola = preset
    .split(/\{[^}]+\}/)
    .map((bagian) => bagian.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    // Segmen pengganti wajib ID konkret: tidak kosong,
    // bukan placeholder mentah/encoded yang belum diisi.
    .join('(?![^/]*(?:\\{|%7B|%20|%2F))[^/]+');
  if (!new RegExp(`^${pola}$`, 'i').test(aktual)) return false;
  try {
    const u = new URL(aktual);
    if (u.hostname === 'api.cloudflare.com') {
      const segmen = u.pathname.split('/');
      const idx = segmen.indexOf('accounts');
      if (idx >= 0 && !segmenCloudflareKonkret(segmen[idx + 1] ?? '')) {
        return false;
      }
    }
  } catch {
    return false;
  }
  return true;
};

export const apakahPenyediaManual = (
  p: Provider | null | undefined,
): boolean => {
  if (!p) return false;
  const nameLower = (p.name || '').trim().toLowerCase();
  const presetAsli = KNOWN_PROVIDERS.some(
    (kp) =>
      p.kind === kp.kind &&
      endpointCocokPreset(p.base_url || '', kp.baseUrl) &&
      [kp.id, kp.name].some((nama) => {
        const dasar = nama.toLowerCase();
        return (
          nameLower === dasar ||
          (nameLower.startsWith(`${dasar}-`) &&
            /^\d+$/.test(nameLower.slice(dasar.length + 1)))
        );
      }),
  );
  return !presetAsli;
};

/**
 * Mencocokkan apakah preset yang dipilih sudah memiliki entitas provider aktif di sistem.
 */
export const matchExistingProvider = (
  preset: KnownProviderPreset | null,
  providersList: (Provider | null | undefined)[]
): Provider | null => {
  if (!preset || !providersList || !Array.isArray(providersList) || providersList.length === 0) return null;

  const isPresetAntigravity = preset.id === 'antigravity';
  const isPresetGemini = preset.id === 'google';

  const isProvAntigravity = (p: Provider): boolean => {
    if (!p) return false;
    const dariEndpoint = presetGoogleDariEndpoint(p);
    if (dariEndpoint) return dariEndpoint.id === 'antigravity';
    if ((p.name || '').toLowerCase().includes('antigravity')) return true;
    return (
      !endpointTerurai(p) &&
      (p.display_name || '').toLowerCase().includes('antigravity')
    );
  };

  const passesGoogleSegregation = (p: Provider): boolean => {
    if (!p) return false;
    if (isPresetAntigravity && !isProvAntigravity(p)) return false;
    if (isPresetGemini && isProvAntigravity(p)) return false;
    return true;
  };

  // 1. Kecocokan persis pada name atau preset ID
  const byExactName = providersList.find(
    (p) =>
      p &&
      passesGoogleSegregation(p) &&
      (p.name === preset.name || (preset.id && p.name === preset.id))
  );
  if (byExactName) return byExactName;

  // 2. Kecocokan pada BaseURL (dinormalisasi tanpa trailing slash)
  const normPresetBase = (preset.baseUrl || '').trim().replace(/\/+$/, '');
  if (normPresetBase) {
    const byBaseUrl = providersList.find(
      (p) =>
        p &&
        passesGoogleSegregation(p) &&
        (p.base_url || '').trim().replace(/\/+$/, '') === normPresetBase
    );
    if (byBaseUrl) return byBaseUrl;
  }

  // 3. Kecocokan prefix nama provider
  const byPrefix = providersList.find(
    (p) =>
      p &&
      passesGoogleSegregation(p) &&
      typeof p.name === 'string' &&
      ((preset.name && p.name.startsWith(preset.name)) ||
        (preset.id && p.name.startsWith(preset.id)))
  );
  if (byPrefix) return byPrefix;

  // 4. Kecocokan dialect/kind untuk first-party LLM (bukan generic compatible/custom)
  if (preset.kind && !['openai_compatible', 'custom'].includes(preset.kind)) {
    const byKind = providersList.find((p) => {
      if (!p || p.kind !== preset.kind) return false;
      if (preset.kind === 'google') {
        if (isPresetAntigravity) return isProvAntigravity(p);
        if (isPresetGemini) return !isProvAntigravity(p);
      }
      return true;
    });
    if (byKind) return byKind;
  }

  return null;
};

/**
 * Slug nama teknis provider (audit3 V-FF-09): normalisasi yang dulu hanya
 * terjadi senyap di dalam handleSubmit modal buat provider — operator
 * mengetik "OpenAI Saya!" dan provider tersimpan sebagai "openai-saya-"
 * tanpa pernah melihat hasil akhirnya. Kini slug dihitung oleh satu fungsi
 * bersama yang dipakai pratinjau form DAN pengiriman, jadi yang dilihat
 * operator persis yang tersimpan.
 */
export function slugNamaProvider(nama: string): string {
  return nama.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
}

/** Field pemilik galat validasi form provider baru (B-945). */
type FieldProviderBaru = 'name' | 'display_name' | 'base_url';

export interface GalatProviderBaru {
  field: FieldProviderBaru;
  // PR-I3 (temuan Blacksmith #5): kunci+nilai agar galat inline
  // yang sudah tampil mengikuti ganti bahasa; pesan dipertahankan
  // untuk toast/validasiProviderBaru pada bahasa saat submit.
  kunci: KunciBahasa;
  nilai?: Record<string, string>;
  pesan: string;
}

const buatGalat = (
  field: FieldProviderBaru,
  kunci: KunciBahasa,
  nilai?: Record<string, string>,
): GalatProviderBaru => ({ field, kunci, nilai, pesan: t(kunci, nilai) });

/**
 * Bentuk terstruktur dari validasi yang sama (B-945): pesan DAN field
 * pemiliknya, agar modal dapat menempelkan pesan ke field itu sebagai
 * galat inline. Urutan pemeriksaan dan bunyi pesan identik dengan
 * validasiProviderBaru — fungsi itu kini membungkus fungsi ini.
 */
/**
 * Ronde 10 temuan 9: pemeriksaan URL dasar HTTP(S)
 * bersama validasi simpan + uji socket — URL kosong/
 * relatif/skema lain tidak pernah diuji sebagai
 * endpoint dashboard sendiri.
 */
export function galatUrlDasar(baseUrlMentah: string): GalatProviderBaru | null {
  const baseUrl = baseUrlMentah.trim();
  if (!baseUrl) {
    return buatGalat('base_url', 'penyedia.urlDasarWajib');
  }
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return buatGalat('base_url', 'penyedia.urlDasarTidakValid', { url: baseUrl });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return buatGalat('base_url', 'penyedia.urlDasarSkema');
  }
  // Ronde 11 temuan 1: bentuk skema tanpa // (mis.
  // "https:provider.example/v1" atau
  // "https:/provider.example/v1") lolos parser URL
  // dengan host provider, tetapi fetch string mentah
  // meresolusikannya terhadap origin dashboard —
  // permintaan pertama justru ke dashboard sendiri.
  // Hanya bentuk absolut //host yang sah.
  if (!/^https?:\/\/[^/\\\s]/i.test(baseUrl)) {
    return buatGalat('base_url', 'penyedia.urlDasarTidakValid', { url: baseUrl });
  }
  // Ronde 14 temuan 6: placeholder template yang belum
  // diisi (mentah {account_id} / encoded %7B..%7D) bukan
  // endpoint sah.
  if (/\{[^}]+\}|%7B[^%]+%7D/i.test(baseUrl)) {
    return buatGalat('base_url', 'penyedia.urlDasarTidakValid', { url: baseUrl });
  }
  // Ronde 15 temuan 8: jalur template Cloudflare wajib
  // account ID segmen konkret (tidak kosong/spasi/
  // pemisah terenkode).
  if (
    parsed.hostname.toLowerCase() === 'api.cloudflare.com' &&
    parsed.pathname.includes('/accounts/')
  ) {
    const segmen = parsed.pathname.split('/');
    const idx = segmen.indexOf('accounts');
    if (!segmenCloudflareKonkret(segmen[idx + 1] ?? '')) {
      return buatGalat('base_url', 'penyedia.urlDasarTidakValid', {
        url: baseUrl,
      });
    }
  }
  return null;
}

export function galatProviderBaru(
  form: { name: string; display_name: string; base_url: string },
  providers: Provider[],
): GalatProviderBaru | null {
  if (!form.name.trim()) {
    return buatGalat('name', 'penyedia.namaTeknisWajib');
  }
  if (!form.display_name.trim()) {
    return buatGalat('display_name', 'penyedia.namaTampilanProviderWajib');
  }
  const galatUrl = galatUrlDasar(form.base_url);
  if (galatUrl) return galatUrl;
  const slug = slugNamaProvider(form.name);
  if (!slug || /^-+$/.test(slug)) {
    return buatGalat('name', 'penyedia.namaTeknisTidakSah');
  }
  const tabrakan = providers.find((p) => p.name === slug);
  if (tabrakan) {
    return buatGalat('name', 'penyedia.namaTabrakan', { nama: form.name.trim(), slug, penyedia: tabrakan.display_name || tabrakan.name });
  }
  return null;
}

/**
 * Validasi form provider baru (V-FF-09): mengembalikan pesan galat pertama
 * atau null. Nama/nama tampilan wajib terisi, base_url wajib URL http(s)
 * yang sah, dan slug hasil normalisasi tidak boleh menabrak provider yang
 * sudah ada (tabrakan itu dulu baru muncul sebagai error server yang buram).
 */
export function validasiProviderBaru(
  form: { name: string; display_name: string; base_url: string },
  providers: Provider[],
): string | null {
  return galatProviderBaru(form, providers)?.pesan ?? null;
}

/**
 * Pesan hasil sinkron model (PR-I3, temuan Blacksmith #7):
 * message backend selalu Indonesia, jadi pada bahasa Inggris
 * pesan dirakit dari field terstruktur (count, failed_count,
 * stale_models) — peringatan simpan parsial dan model basi
 * tidak boleh hilang. Bahasa Indonesia memakai message backend
 * apa adanya; tanpa message, rakitan kamus yang sama dipakai.
 */
export function pesanHasilSinkron(
  res: { count: number; failed_count?: number; stale_models?: string[]; message?: string },
  namaPenyedia: string,
  bahasa: Bahasa,
): string {
  if (bahasa === 'id' && res.message) return res.message;
  return (
    tJamak('penyedia.sinkronDariSatu', 'penyedia.sinkronDariLain', res.count, {
      nama: namaPenyedia,
    }) +
    (res.failed_count
      ? tJamak('penyedia.sinkronGagalSimpanSatu', 'penyedia.sinkronGagalSimpanLain', res.failed_count)
      : '') +
    (res.stale_models && res.stale_models.length > 0
      ? tJamak('penyedia.sinkronBasiSatu', 'penyedia.sinkronBasiLain', res.stale_models.length, {
          daftar: res.stale_models.join(', '),
        })
      : '')
  );
}
