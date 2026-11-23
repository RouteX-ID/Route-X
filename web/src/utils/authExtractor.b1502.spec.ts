import { describe, it, expect } from 'vitest';
import { extractAuthTokenFromInput } from './authExtractor';

// Pengunci regresi (Putaran Bersih #41): kontrak kepala berkas — ekstraksi dari "full callback
// redirect URL, hash fragment, or direct string". Dua bentuk tempelan
// parsial yang lazim (fragmen saja; pasangan key=value berparameter
// lanjutan) gagal/tercemar.
describe('B-1502 extractAuthTokenFromInput × tempelan parsial', () => {
  it('KONTROL: URL callback penuh terekstrak dari query', () => {
    const r = extractAuthTokenFromInput('https://app.example/callback?code=KODEURL1&state=x');
    expect(r.token).toBe('KODEURL1');
    expect(r.source).toBe('query_param');
  });

  it('KONTROL: token langsung lolos apa adanya', () => {
    const r = extractAuthTokenFromInput('sk-tokenlangsung123');
    expect(r.token).toBe('sk-tokenlangsung123');
    expect(r.source).toBe('direct');
  });

  it('fragmen hash saja terekstrak sebagai hash_param', () => {
    const r = extractAuthTokenFromInput('#access_token=TOKENHASH99');
    expect(r.token).toBe('TOKENHASH99');
    expect(r.source).toBe('hash_param');
  });

  it('bentuk "code=..." berparameter lanjutan tidak mencemari token', () => {
    const r = extractAuthTokenFromInput('code=KODEBERSIH1&state=xyz');
    expect(r.token).toBe('KODEBERSIH1');
  });
});
