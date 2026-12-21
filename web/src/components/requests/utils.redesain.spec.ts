import { describe, it, expect } from 'vitest';
import * as utils from './utils';
import { getHttpStatusTextClass, getRequestDotVariant, getRequestStatusLabel, ringkasIdPermintaan } from './utils';

// Spec pengunci W2-16 (Tahap Redesain): pil latensi hanya memakai
// shade yang TERPETA ke palet pastel Calm Console — blue/yellow
// bawaan Tailwind (tidak dipetakan, lebih jenuh) tidak boleh kembali.
// Refaktor UI/UX Des 2026: pil latensi berwarna DIHAPUS seluruhnya
// (ambang ">500ms" merah menempel di hampir setiap baris LLM) — spec
// kini mengunci ketiadaannya dan warna yang tersisa hanya milik status
// nyata (kode galat, error_type), tetap dari shade terpeta.
describe('warna baris Permintaan — hanya status nyata (W2-16 → Refaktor Des 2026)', () => {
  it('pil latensi berwarna tidak lagi diekspor (latensi = teks polos)', () => {
    expect('getLatencyPillStyle' in utils).toBe(false);
  });

  it('kode 2xx/3xx netral; 4xx amber terpeta; 5xx rose terpeta, tanpa blue/yellow bawaan', () => {
    expect(getHttpStatusTextClass(200)).toBe('text-text-secondary');
    expect(getHttpStatusTextClass(304)).toBe('text-text-secondary');
    expect(getHttpStatusTextClass(429)).toBe('text-amber-400');
    expect(getHttpStatusTextClass(502)).toBe('text-rose-400');
    const semua = [200, 304, 429, 502].map(getHttpStatusTextClass).join(' ');
    expect(semua).not.toContain('blue');
    expect(semua).not.toContain('yellow');
  });

  it('stream 200 ber-error_type tampil galat (selaras tab Galat BE-17), bukan sehat', () => {
    expect(getRequestDotVariant({ status_code: 200, error_type: 'stream_interrupted' })).toBe('unhealthy');
    expect(getRequestDotVariant({ status_code: 200 })).toBe('healthy');
    expect(getRequestDotVariant({ status_code: 404 })).toBe('degraded');
    expect(getRequestDotVariant({ status_code: 503, error_type: 'upstream' })).toBe('unhealthy');
  });

  it('kata kelas inspektur sejalan titiknya: stream 200 ber-error_type = GALAT, bukan OK (tinjauan CodeRabbit PR #281)', () => {
    // Dulu label diturunkan dari kode HTTP saja: titik unhealthy
    // berlabel "OK" di samping badge 200. Kini satu logika status
    // permintaan untuk titik DAN kata kelas; badge angka tetap 200.
    expect(getRequestStatusLabel({ status_code: 200, error_type: 'stream_interrupted' })).toBe('GALAT');
    expect(getRequestStatusLabel({ status_code: 200 })).toBe('OK');
    expect(getRequestStatusLabel({ status_code: 404 })).toBe('PERINGATAN');
    expect(getRequestStatusLabel({ status_code: 503, error_type: 'upstream' })).toBe('GALAT');
    expect(getRequestStatusLabel({ status_code: 304 })).toBe('');
  });

  it('ID panjang diringkas di tengah (awal + akhir terlihat); ID pendek utuh', () => {
    expect(ringkasIdPermintaan('req-uuid-1')).toBe('req-uuid-1');
    expect(ringkasIdPermintaan('3f8a1c2e-9b4d-4e7a-a5c1-0123456789ab')).toBe('3f8a1c2e…89ab');
    // ID klien berawalan sama tetap dapat dibedakan dari akhirannya.
    expect(ringkasIdPermintaan('app-sesi-produksi-0001')).not.toBe(
      ringkasIdPermintaan('app-sesi-produksi-0002'),
    );
  });
});
