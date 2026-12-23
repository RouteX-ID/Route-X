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
// Ronde 17 temuan 1+9: klasifikasi Google mengikuti
// endpoint EFEKTIF adapter backend. Nama teknis yang
// memuat antigravity membuat adapter memakai jalur
// Antigravity (termasuk saat URL tersimpan adalah URL
// Gemini bawaan); kedua hostname Cloud Code juga
// Antigravity. Nama tampilan tidak pernah menentukan.
export const presetGoogleEfektif = (
  provider: Provider | null | undefined,
): KnownProviderPreset | null => {
  if (!provider || provider.kind !== 'google') return null;
  const antigravity =
    KNOWN_PROVIDERS.find((p) => p.id === 'antigravity') ?? null;
  const gemini = KNOWN_PROVIDERS.find((p) => p.id === 'google') ?? null;
  if ((provider.name || '').toLowerCase().includes('antigravity')) {
    return antigravity;
  }
  const mentah = (provider.base_url || '').trim();
  if (!mentah) return gemini;
  // Ronde 18 temuan 3: dialek adapter memeriksa
  // kemunculan hostname Cloud Code pada seluruh BaseURL
  // (reverse proxy berbasis path ikut Antigravity).
  // Kelayakan OAuth tetap hostname persis terpisah.
  if (mentah.includes('cloudcode-pa.googleapis.com')) {
    return antigravity;
  }
  try {
    new URL(mentah);
    return gemini;
  } catch {
    return null;
  }
};

const kompatibelProtokol = (
  preset: KnownProviderPreset,
  provider: Provider,
): boolean => {
  if (preset.id === 'google' || preset.id === 'antigravity') {
    return provider.kind === 'google';
  }
  if (['openai_compatible', 'custom'].includes(preset.kind)) {
    return (
      ['openai_compatible', 'custom'].includes(provider.kind) ||
      (preset.id === 'ollama' && provider.kind === 'ollama')
    );
  }
  return provider.kind === preset.kind;
};


// Ronde 20 temuan 1+9: satu klasifikasi vendor
// Azure/OpenAI dua arah. Endpoint resmi konkret
// mengalahkan nama teknis; nama hanya sinyal bila
// endpoint ambigu (relay); display_name dan kind
// saja tidak pernah memilih vendor. Resource harfiah
// bernama "resource" / deployment "deployment" ikut
// tertolak validator — pengorbanan sadar demi
// placeholder template dikenali.
type VendorOpenAI = 'azure' | 'openai';

const segmenKonkretAzure = (
  segmen: string | undefined,
  placeholder: string,
): boolean => {
  if (!segmen) return false;
  let terurai: string;
  try {
    terurai = decodeURIComponent(segmen);
  } catch {
    return false;
  }
  return (
    terurai.trim() !== '' &&
    terurai.toLowerCase() !== placeholder &&
    !/[\s/{}]/.test(terurai)
  );
};

interface InfoAzure {
  resource: string;
  deployment: string | undefined;
  adaDeployments: boolean;
}

const infoAzure = (u: URL): InfoAzure | null => {
  const host = u.hostname.toLowerCase();
  if (!host.endsWith('.openai.azure.com')) return null;
  const segmen = u.pathname.split('/');
  const idx = segmen.findIndex((x) => x.toLowerCase() === 'deployments');
  return {
    resource: host.slice(0, -'.openai.azure.com'.length),
    deployment: idx >= 0 ? segmen[idx + 1] : undefined,
    adaDeployments: idx >= 0,
  };
};

// Template preset Azure yang belum diisi: resource
// RESOURCE dan/atau segmen deployment DEPLOYMENT/
// kosong/belum konkret pada host Azure.
const templateAzureBelumDiisi = (u: URL): boolean => {
  const info = infoAzure(u);
  if (!info) return false;
  return (
    !segmenKonkretAzure(info.resource, 'resource') ||
    (info.adaDeployments &&
      !segmenKonkretAzure(info.deployment, 'deployment'))
  );
};

const endpointVendorResmi = (baseUrl: string): VendorOpenAI | null => {
  let u: URL;
  try {
    u = new URL((baseUrl || '').trim());
  } catch {
    return null;
  }
  if (u.hostname.toLowerCase() === 'api.openai.com') return 'openai';
  // Host Azure template (RESOURCE/DEPLOYMENT) bukan
  // endpoint konkret: jatuh ke sinyal nama.
  if (infoAzure(u) && !templateAzureBelumDiisi(u)) return 'azure';
  return null;
};

const endpointAzureDeploymentKonkret = (baseUrl: string): boolean => {
  let u: URL;
  try {
    u = new URL((baseUrl || '').trim());
  } catch {
    return false;
  }
  if (!infoAzure(u) || templateAzureBelumDiisi(u)) return false;
  const segmen = u.pathname.split('/');
  // Ronde 21 temuan 3: pola baku tepat sampai nama
  // deployment (slash ekor sah); segmen ekstra sesudahnya
  // bukan preset baku dan tetap bisa dikoreksi manual.
  return (
    segmen[1] === 'openai' &&
    segmen[2] === 'deployments' &&
    segmenKonkretAzure(segmen[3], 'deployment') &&
    (segmen.length === 4 || (segmen.length === 5 && segmen[4] === ''))
  );
};

const vendorDariNama = (name: string): VendorOpenAI | null => {
  const n = (name || '').trim().toLowerCase();
  if (/^azure(-openai)?(-\d+)?$/.test(n)) return 'azure';
  if (/^openai(-main)?(-\d+)?$/.test(n)) return 'openai';
  return null;
};

const apakahTemplateAzure = (baseUrl: string): boolean => {
  try {
    return templateAzureBelumDiisi(new URL((baseUrl || '').trim()));
  } catch {
    return false;
  }
};

const klasifikasiVendorOpenAI = (p: Provider): VendorOpenAI | null => {
  if (p.kind !== 'openai') return null;
  // Ronde 21 temuan 2: template Azure belum diisi bukan
  // relay ambigu — nama tidak boleh mengklasifikasikannya
  // sebagai vendor mana pun.
  if (apakahTemplateAzure(p.base_url || '')) return null;
  return endpointVendorResmi(p.base_url || '') ?? vendorDariNama(p.name || '');
};

// Ronde 21 temuan 3: izin menyunting endpoint Azure
// berparameter, terpisah dari klasifikasi merek —
// deployment konkret/template/bersegmen-ekstra semua
// tetap punya editor URL di Pengaturan.
export const endpointAzureBerparameter = (
  p: Provider | null | undefined,
): boolean => {
  if (!p || p.kind !== 'openai') return false;
  let u: URL;
  try {
    u = new URL((p.base_url || '').trim());
  } catch {
    return false;
  }
  if (!infoAzure(u)) return false;
  const segmen = u.pathname.split('/');
  return (
    segmen[1] === 'openai' &&
    segmen[2] === 'deployments' &&
    segmen.length >= 4
  );
};

export const matchPresetForProvider = (
  provider: Provider | null | undefined
): KnownProviderPreset | null => {
  if (!provider || typeof provider !== 'object') return null;

  const provName = (provider.name || '').trim().toLowerCase();
  const provDisplay = (provider.display_name || '').trim().toLowerCase();
  const provBaseUrl = (provider.base_url || '').trim().replace(/\/+$/, '');
  const provKind = provider.kind;

  const presetGoogle = presetGoogleEfektif(provider);
  if (presetGoogle) return presetGoogle;

  // Ronde 20 temuan 1: kind openai dibagi Azure +
  // OpenAI — vendor ditentukan klasifikasi bersama,
  // bukan Pass nama/display/prefix/kind di bawah.
  if (provider.kind === 'openai') {
    const vendor = klasifikasiVendorOpenAI(provider);
    return vendor
      ? KNOWN_PROVIDERS.find((x) => x.id === vendor) ?? null
      : null;
  }

  // Pass 2: Kecocokan Persis (Exact Match)
  const byExact = KNOWN_PROVIDERS.find((p) => {
    if (p.id === 'google' || p.id === 'antigravity') return false;
    if (!kompatibelProtokol(p, provider)) return false;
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
    if (p.id === 'google' || p.id === 'antigravity') return false;
    if (!kompatibelProtokol(p, provider)) return false;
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
      return kompatibelProtokol(p, provider);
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

// Ronde 17 temuan 11: satu pengenal rute Cloudflare.
// Hostname dinormalisasi parser, pathname tidak:
// segmen accounts nonkanonis bukan preset resmi, tetapi
// segmen akunnya tetap diperiksa validator.
const ruteAkunCloudflare = (
  u: URL,
): { kanonis: boolean; akun: string } | null => {
  if (u.hostname.toLowerCase() !== 'api.cloudflare.com') return null;
  const segmen = u.pathname.split('/');
  const idx = segmen.findIndex((x) => x.toLowerCase() === 'accounts');
  if (idx < 0) return null;
  return { kanonis: segmen[idx] === 'accounts', akun: segmen[idx + 1] ?? '' };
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
  if (!new RegExp(`^${pola}$`).test(aktual)) return false;
  try {
    const u = new URL(aktual);
    const rute = ruteAkunCloudflare(u);
    if (rute && (!rute.kanonis || !segmenCloudflareKonkret(rute.akun))) {
      return false;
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
      (kp.id === 'azure'
        ? endpointAzureDeploymentKonkret(p.base_url || '')
        : endpointCocokPreset(p.base_url || '', kp.baseUrl)) &&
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

  const daftar = providersList.filter((p): p is Provider => Boolean(p));
  const normPresetBase = normalisasiEndpoint(preset.baseUrl || '');
  const cocokEndpoint = (p: Provider): boolean =>
    normPresetBase !== '' &&
    normalisasiEndpoint(p.base_url || '') === normPresetBase;
  const cocokNamaPersis = (p: Provider): boolean =>
    p.name === preset.name || (Boolean(preset.id) && p.name === preset.id);
  const cocokPrefix = (p: Provider): boolean =>
    typeof p.name === 'string' &&
    Boolean(
      (preset.name && p.name.startsWith(preset.name)) ||
        (preset.id && p.name.startsWith(preset.id)),
    );

  // Ronde 17 temuan 1: preset Google hanya boleh memakai
  // penyedia kind google dengan klasifikasi efektif yang
  // sama. Nama persis penyedia protokol lain tidak boleh
  // mengalahkan endpoint resmi yang benar; endpoint
  // didahulukan daripada kemiripan nama.
  if (preset.id === 'google' || preset.id === 'antigravity') {
    const kandidat = daftar.filter(
      (p) => presetGoogleEfektif(p)?.id === preset.id,
    );
    return (
      kandidat.find(cocokEndpoint) ??
      kandidat.find(cocokNamaPersis) ??
      kandidat.find(cocokPrefix) ??
      kandidat[0] ??
      null
    );
  }

  // Ronde 20 temuan 1: target Azure/OpenAI hanya
  // penyedia vendor sama menurut klasifikasi bersama.
  // Urutan: endpoint resmi konkret (termasuk pola
  // deployment Azure) > nama persis > nama bersuffix.
  if (preset.id === 'azure' || preset.id === 'openai') {
    const kandidatVendor = daftar.filter(
      (p) =>
        klasifikasiVendorOpenAI(p) === preset.id &&
        !galatUrlDasar(p.base_url || ''),
    );
    return (
      kandidatVendor.find(
        (p) => endpointVendorResmi(p.base_url || '') === preset.id,
      ) ??
      kandidatVendor.find(cocokNamaPersis) ??
      kandidatVendor.find(
        (p) => vendorDariNama(p.name || '') === preset.id,
      ) ??
      null
    );
  }

  // Ronde 18 temuan 2: kompatibilitas protokol disaring
  // sebelum nama/URL/prefix pada semua preset; endpoint
  // resmi kompatibel didahulukan dari nama persis.
  const kandidat = daftar.filter((p) => kompatibelProtokol(preset, p));
  const byBaseUrl = kandidat.find(cocokEndpoint);
  if (byBaseUrl) return byBaseUrl;
  const byExactName = kandidat.find(cocokNamaPersis);
  if (byExactName) return byExactName;
  const byPrefix = kandidat.find(cocokPrefix);
  if (byPrefix) return byPrefix;
  if (preset.kind && !['openai_compatible', 'custom'].includes(preset.kind)) {
    // Kind yang mewakili beberapa vendor (openai:
    // OpenAI + Azure) tidak boleh fallback kandidat[0].
    const berbagiKind = KNOWN_PROVIDERS.filter(
      (p) => p.kind === preset.kind,
    ).length > 1;
    return berbagiKind ? null : kandidat[0] ?? null;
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

// Ronde 21 temuan 9: satu pencarian nama bebas untuk
// setupPreset, perpindahan mode, dan daftar terlambat —
// suffix berlubang terisi, dasar bebas tanpa suffix paksa.
export function namaProviderBebas(
  namaDasar: string,
  providers: Provider[],
): string {
  const terpakai = new Set(providers.map((p) => p.name));
  const dasar = slugNamaProvider(namaDasar);
  let nama = dasar;
  let nomor = 2;
  while (terpakai.has(nama)) {
    nama = `${dasar}-${nomor}`;
    nomor += 1;
  }
  return nama;
}

// Ronde 21 temuan 2: predikat target add_to_pool —
// template Azure tidak sah untuk preset apa pun; target
// Azure/OpenAI wajib URL sah + vendor sama dengan preset
// (refetch bisa mengganti vendor pada ID yang sama).
export type AlasanTargetPoolTidakSah = 'url' | 'vendor';
export const alasanTargetPoolTidakSah = (
  preset: KnownProviderPreset | null,
  target: Provider,
): AlasanTargetPoolTidakSah | null => {
  if (apakahTemplateAzure(target.base_url || '')) return 'url';
  if (preset?.id === 'azure' || preset?.id === 'openai') {
    if (galatUrlDasar(target.base_url || '')) return 'url';
    if (klasifikasiVendorOpenAI(target) !== preset.id) return 'vendor';
  }
  return null;
};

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
  // Ronde 20 temuan 9: template Azure belum diisi
  // (RESOURCE/DEPLOYMENT, termasuk huruf kecil dan
  // segmen deployment kosong) bukan endpoint sah —
  // ditolak sebelum POST, sama seperti {account_id}.
  if (templateAzureBelumDiisi(parsed)) {
    return buatGalat('base_url', 'penyedia.urlDasarTidakValid', {
      url: baseUrl,
    });
  }
  // Ronde 15 temuan 8: jalur template Cloudflare wajib
  // account ID segmen konkret (tidak kosong/spasi/
  // pemisah terenkode).
  const ruteCloudflare = ruteAkunCloudflare(parsed);
  if (ruteCloudflare) {
    if (!segmenCloudflareKonkret(ruteCloudflare.akun)) {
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
