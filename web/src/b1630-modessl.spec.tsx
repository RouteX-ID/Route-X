import { describe, it, expect } from 'vitest';
import { modeSSLFormDariDTO } from './components/settings/types';

// Spec pengunci B-1630 butir 2 (unit): pemetaan mode DTO domain ke
// nilai veld "Metode Penyedia SSL". DTO dapat membawa "installer"
// (penanda SUMBER status dari backend, B-116) yang bukan metode SSL
// tersimpan — nilai sumber apa pun selain 'cloudflare' dipetakan ke
// bawaan veld 'letsencrypt'; kontrak API tidak berubah.
describe('B-1630 butir 2 (unit) — modeSSLFormDariDTO', () => {
  it('cloudflare tetap cloudflare; letsencrypt tetap letsencrypt', () => {
    expect(modeSSLFormDariDTO('cloudflare')).toBe('cloudflare');
    expect(modeSSLFormDariDTO('letsencrypt')).toBe('letsencrypt');
  });

  it('installer dan nilai kosong dipetakan ke letsencrypt', () => {
    expect(modeSSLFormDariDTO('installer')).toBe('letsencrypt');
    expect(modeSSLFormDariDTO(undefined)).toBe('letsencrypt');
    expect(modeSSLFormDariDTO(null)).toBe('letsencrypt');
    expect(modeSSLFormDariDTO('')).toBe('letsencrypt');
  });
});
