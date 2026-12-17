import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { CreateProviderModal } from './components/providers/CreateProviderModal';
import { KNOWN_PROVIDERS } from './components/providers/ProviderIcons';
import { ToastProvider } from './context/ToastContext';
import type { api as ApiClient } from './api/client';
import { bacaSumber as baca } from './test/mock-bersama';

// Putaran Bersih UI/UX #22 — MR-1 Kontras & merek (B-1107, Lane 1 K-01):
// spec pengunci ditulis MERAH-DULU di atas basis 2ad13750.
// Ikon merek di banner preset CreateProviderModal memakai kelas
// `text-white` di atas ubin `backgroundColor: currentPreset.color`
// penuh — glif putih gagal ambang non-teks 3:1 pada 12 dari 24
// preset (terburuk xAI 1,23:1, Hugging Face 1,45:1). Ubin itu sudah
// membawa inline `color: '#000'` — niat awalnya glif HITAM — tetapi
// kelas `text-white` menimpanya. Perbaikan: lepas `text-white` saja;
// glif hitam lulus 3:1 pada ke-24 merek (terendah OpenRouter 4,39:1).
//
// Pola: data preset ASLI (impor KNOWN_PROVIDERS, bukan daftar tempel
// warna), rumus luminansi relatif WCAG 2.x yang sama seperti
// kontras-token.spec.ts, sapuan sumber seperti uiux21-label-mode,
// dan render nyata tanpa mock (ToastProvider asli, seperti B-1089/B-1101).

const rgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};

const luminansi = (hex: string): number => {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const rasioKontras = (depan: string, belakang: string): number => {
  const l1 = luminansi(depan);
  const l2 = luminansi(belakang);
  const [terang, gelap] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (terang + 0.05) / (gelap + 0.05);
};

// Warna glif banner sebagaimana DITULIS di sumber — bukan asumsi:
// bila baris ikon banner masih membawa `text-white`, glifnya putih;
// bila tidak, glif mewarisi inline `color: '#000'` pada ubinnya.
const warnaGlifBanner = (): string => {
  // B-1904 R7 tahap 2: banner preset pindah ke PemilihPresetProvider.tsx
  // — penjaga membaca induk + anak, assertion sama.
  const src = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/PemilihPresetProvider.tsx');
  const barisIkon = src.split('\n').filter((b) => b.includes('ProviderBrandIcon') && b.includes('currentPreset.id'));
  expect(barisIkon).toHaveLength(1);
  return barisIkon[0].includes('text-white') ? '#FFFFFF' : '#000000';
};

const renderModalPreset = (id: string) => {
  const preset = KNOWN_PROVIDERS.find((p) => p.id === id);
  expect(preset).toBeDefined();
  const { container } = render(
    <ToastProvider>
      <CreateProviderModal
        isOpen={true}
        onClose={vi.fn()}
        selectedPreset={preset!}
        providers={[]}
        egressPools={[]}
        loadData={vi.fn(async () => undefined)}
        handleOpenDrawer={vi.fn()}
        toast={{ success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() }}
        api={{} as unknown as typeof ApiClient}
      />
    </ToastProvider>,
  );
  // Banner preset: ubin ikon satu-satunya div dengan backgroundColor
  // inline = warna brand preset; h3 di sebelahnya memuat displayName.
  // (jsdom mengembalikan nilai style apa adanya — heksa, bukan rgb —
  // jadi bandingkan literal heksanya.)
  const ubin = ubinBanner(container, preset!.color);
  expect(ubin.parentElement?.querySelector('h3')?.textContent).toBe(preset!.displayName);
  return { container, preset: preset!, ubin };
};

// Ubin banner preset: satu-satunya div dengan backgroundColor inline
// = warna brand preset (chip pemilih tidak memakai background inline).
// W-01 (Polesan #9): Modal dirender lewat portal ke document.body, jadi
// pencarian ubin berjalan di seluruh dokumen pemilik wadah render,
// bukan hanya di dalam wadahnya.
const ubinBanner = (container: HTMLElement, warna: string): HTMLElement => {
  const ubin = Array.from(container.ownerDocument.querySelectorAll('div')).filter(
    (d) => (d as HTMLElement).style.backgroundColor.toLowerCase() === warna.toLowerCase(),
  );
  expect(ubin).toHaveLength(1);
  return ubin[0] as HTMLElement;
};

describe('B-1107 — enumerasi preset merek (Lane 1 K-01)', () => {
  it('tepat 24 preset, id unik, warna brand hex 6-digit', () => {
    expect(KNOWN_PROVIDERS).toHaveLength(24);
    const id = KNOWN_PROVIDERS.map((p) => p.id);
    expect(new Set(id).size).toBe(24);
    for (const p of KNOWN_PROVIDERS) {
      expect(p.color).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it('warna ke-12 preset gagal-putih sama dengan sensus Lane 1', () => {
    const warna: Record<string, string> = Object.fromEntries(
      KNOWN_PROVIDERS.map((p) => [p.id, p.color]),
    );
    expect(warna).toMatchObject({
      xai: '#E2E8F0',
      huggingface: '#FFD21E',
      deepseek: '#06B6D4',
      together: '#14B8A6',
      cohere: '#10B981',
      vllm: '#10B981',
      cloudflare: '#F48120',
      siliconflow: '#0EA5E9',
      groq: '#F97316',
      cerebras: '#FF6B00',
      qwen: '#FF6A00',
      lmstudio: '#38BDF8',
    });
  });
});

describe('B-1107 — bukti kebutuhan: glif PUTIH gagal 3:1 pada 12 preset', () => {
  it('tepat 12 preset di bawah 3:1 dengan glif putih; himpunannya yang disensus', () => {
    const gagal = KNOWN_PROVIDERS.filter((p) => rasioKontras('#FFFFFF', p.color) < 3).map(
      (p) => p.id,
    );
    expect(gagal.sort()).toEqual(
      [
        'cerebras',
        'cloudflare',
        'cohere',
        'deepseek',
        'groq',
        'huggingface',
        'lmstudio',
        'qwen',
        'siliconflow',
        'together',
        'vllm',
        'xai',
      ].sort(),
    );
  });

  it('terburuk xAI 1,23:1 dan Hugging Face 1,45:1 (rentang sempit, bukan angka tempel)', () => {
    const warna = (id: string) => KNOWN_PROVIDERS.find((p) => p.id === id)!.color;
    const rXai = rasioKontras('#FFFFFF', warna('xai'));
    expect(rXai).toBeGreaterThanOrEqual(1.2);
    expect(rXai).toBeLessThan(1.3);
    const rHf = rasioKontras('#FFFFFF', warna('huggingface'));
    expect(rHf).toBeGreaterThanOrEqual(1.4);
    expect(rHf).toBeLessThan(1.5);
  });
});

describe('B-1107 — glif vs ubin: warna glif dibaca dari sumber', () => {
  it('glif efektif memenuhi 3:1 non-teks pada ke-24 preset', () => {
    // MERAH di basis: sumber masih menulis text-white → glif putih →
    // 12 preset gagal. HIJAU sesudah perbaikan: glif hitam.
    const glif = warnaGlifBanner();
    for (const p of KNOWN_PROVIDERS) {
      expect(rasioKontras(glif, p.color), `glif vs ${p.id} (${p.color})`).toBeGreaterThanOrEqual(3);
    }
  });

  it('glif HITAM (inline color ubin) lulus 3:1 pada ke-24 preset; terendah OpenRouter ≥ 4,3', () => {
    // Bukti numerik bahwa melepas text-white SAJA sudah cukup — tanpa
    // mengubah satu warna merek pun. Terendah: OpenRouter 4,39:1
    // (koreksi atas Lane 1 yang menyebut SambaNova 4,47 sebagai
    // terendah; SambaNova sendiri 4,47 — keduanya di atas ambang).
    let terendah = Number.POSITIVE_INFINITY;
    let idTerendah = '';
    for (const p of KNOWN_PROVIDERS) {
      const r = rasioKontras('#000000', p.color);
      expect(r, `hitam vs ${p.id} (${p.color})`).toBeGreaterThanOrEqual(3);
      if (r < terendah) {
        terendah = r;
        idTerendah = p.id;
      }
    }
    expect(idTerendah).toBe('openrouter');
    expect(terendah).toBeGreaterThanOrEqual(4.3);
    expect(terendah).toBeLessThan(4.5);
    const rSamba = rasioKontras(
      '#000000',
      KNOWN_PROVIDERS.find((p) => p.id === 'sambanova')!.color,
    );
    expect(rSamba).toBeGreaterThanOrEqual(4.4);
    expect(rSamba).toBeLessThan(4.5);
  });
});

describe('B-1107 — sumber: text-white lepas, color #000 tetap', () => {
  it('tidak ada ProviderBrandIcon ber-text-white tersisa di CreateProviderModal', () => {
    // MERAH di basis: ubin banner preset masih `className="w-5 h-5 text-white"`
    // (kini di PemilihPresetProvider.tsx, baris `providerIdOrKind={currentPreset.id}`).
    // Lima situs ProviderBrandIcon lain (dua chip preset di PemilihPresetProvider.tsx,
    // Providers, ProviderCard, ProviderHealthMatrix) memang mewarisi warna teks
    // dan tidak pernah memakai text-white — sapuan ini menguncinya.
    // B-1904 R7 tahap 2: pemilih preset + banner pindah ke
    // PemilihPresetProvider.tsx — penjaga membaca induk + anak,
    // assertion sama (negatif tetap menjangkau keduanya).
    const src = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/PemilihPresetProvider.tsx');
    const pelanggar = src
      .split('\n')
      .filter((b) => b.includes('ProviderBrandIcon') && b.includes('text-white'));
    expect(pelanggar).toEqual([]);
  });

  it("inline color: '#000' pada ubin banner tetap ada (itu niat awal yang jadi perbaikan)", () => {
    // B-1904 R7 tahap 2: pemilih preset + banner pindah ke
    // PemilihPresetProvider.tsx — penjaga membaca induk + anak,
    // assertion sama (negatif tetap menjangkau keduanya).
    const src = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/PemilihPresetProvider.tsx');
    expect(src).toContain("color: '#000'");
    expect(src).toContain('backgroundColor: currentPreset.color');
  });
});

describe('B-1107 — render: banner preset menampilkan glif tanpa text-white', () => {
  it('xAI (terburuk 1,23 putih): ubin abu-terang berisi glif hitam, bukan putih', () => {
    const { ubin } = renderModalPreset('xai');
    expect(ubin.style.color.toLowerCase()).toBe('#000');
    const ikon = ubin.querySelector('svg');
    expect(ikon).not.toBeNull();
    expect(ikon!.classList.contains('text-white')).toBe(false);
  });

  it('Hugging Face (1,45 putih): ubin kuning berisi glif hitam, bukan putih', () => {
    const { ubin } = renderModalPreset('huggingface');
    expect(ubin.style.color.toLowerCase()).toBe('#000');
    const ikon = ubin.querySelector('svg');
    expect(ikon).not.toBeNull();
    expect(ikon!.classList.contains('text-white')).toBe(false);
  });

  it('OpenAI (kontrol lulus-putih 3,20): ikon banner juga tanpa text-white', () => {
    const { ubin } = renderModalPreset('openai');
    const ikon = ubin.querySelector('svg');
    expect(ikon).not.toBeNull();
    expect(ikon!.classList.contains('text-white')).toBe(false);
  });
});
