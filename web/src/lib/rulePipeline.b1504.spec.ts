import { describe, it, expect } from 'vitest';
import { parsePipelineDariTag, validasiPipeline } from './rulePipeline';

// Pengunci regresi (Putaran Bersih #41): kontrak kepala berkas rulePipeline — attempts adalah
// anggaran TOTAL rentang 1–20 dan models 1–8 elemen. parsePipelineDariTag
// menurunkan attempts = models.length * 2 TANPA plafon dan models
// TANPA batas, sehingga resep hasil bacanya sendiri DITOLAK oleh
// validasiPipeline pada berkas yang sama untuk aturan warisan
// bertier banyak.
const deskripsiBertier = (jumlahTier: number): string => {
  const tier = Array.from({ length: jumlahTier }, (_, i) => ({
    tier: i + 2,
    model: `model-${i + 2}`,
    providers: [],
  }));
  return `aturan lama [combo:pipeline=${JSON.stringify(tier)}] sisa teks`;
};

describe('B-1504 parsePipelineDariTag × kontrak attempts/models', () => {
  it('KONTROL: tag bertier sedikit menghasilkan resep yang lolos validasi sendiri', () => {
    const p = parsePipelineDariTag(deskripsiBertier(3), 'model-1');
    expect(p).not.toBeNull();
    expect(validasiPipeline(p)).toEqual([]);
  });

  it('tag bertier banyak tetap menghasilkan resep dalam kontrak 1–20 / 1–8', () => {
    const p = parsePipelineDariTag(deskripsiBertier(11), 'model-1');
    expect(p).not.toBeNull();
    expect(validasiPipeline(p)).toEqual([]);
  });
});
