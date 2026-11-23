import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { ProviderBrandIcon } from './ProviderIcons';

// B-1517 O-4: pencocokan substring longgar 'hf' dan 'agy' menelan
// nama yang kebetulan mengandungnya (mis. "chfinance" mengandung
// "hf", "agya" mengandung "agy"), sehingga provider kustom tampil
// dengan ikon merek yang salah. Ikon dibandingkan lewat HTML hasil
// render: jebakan harus menghasilkan ikon cadangan (kustom) yang
// sama persis dengan nama yang sama sekali tidak dikenal.
describe('ProviderBrandIcon (B-1517 O-4)', () => {
  const renderIkon = (name: string): string =>
    render(<ProviderBrandIcon providerIdOrKind="openai_compatible" name={name} />).container
      .innerHTML;

  const ikonKustom = renderIkon('penyedia-acak-xyz');
  const ikonHuggingFace = renderIkon('huggingface-hub');
  const ikonAntigravity = renderIkon('antigravity-deepmind');

  it('referensi ikon berbeda satu sama lain', () => {
    expect(ikonHuggingFace).not.toBe(ikonKustom);
    expect(ikonAntigravity).not.toBe(ikonKustom);
    expect(ikonHuggingFace).not.toBe(ikonAntigravity);
  });

  it('nama jebakan mengandung substring "hf"/"agy" TIDAK mendapat ikon merek lain', () => {
    // "chfinance" mengandung "hf" di tengah kata.
    expect(renderIkon('chfinance')).toBe(ikonKustom);
    expect(renderIkon('chfinance')).not.toBe(ikonHuggingFace);
    // "agya" mengandung "agy" sebagai awalan kata utuh lain.
    expect(renderIkon('agya')).toBe(ikonKustom);
    expect(renderIkon('agya')).not.toBe(ikonAntigravity);
  });

  it('alias pendek sebagai token utuh tetap dikenali', () => {
    expect(renderIkon('hf')).toBe(ikonHuggingFace);
    expect(renderIkon('my-hf-server')).toBe(ikonHuggingFace);
    expect(renderIkon('agy')).toBe(ikonAntigravity);
    expect(renderIkon('agy-cadangan')).toBe(ikonAntigravity);
  });

  it('nama preset penuh tetap dikenali', () => {
    expect(renderIkon('huggingface-hub')).toBe(ikonHuggingFace);
    expect(renderIkon('antigravity-deepmind')).toBe(ikonAntigravity);
  });
});
