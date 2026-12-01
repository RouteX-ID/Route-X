import { describe, it, expect } from 'vitest';
import { bucketSecondsFromSeries } from './series';

describe('bucketSecondsFromSeries (audit3 V-FJ-12, direvisi FE-10)', () => {
  it('menurunkan lebar bucket dari granularitas rentang, bukan jarak titik', () => {
    // FE-10 (issue #49): seri backend sparse — bucket kosong tidak
    // muncul — jadi jarak dua titik pertama tidak bisa dipercaya
    // (jeda 12 jam pada seri per-jam dulu mengecilkan throughput
    // 12x). Kontrak kini: rentang <= 48 jam -> bucket per jam,
    // 7d/30d -> bucket per hari (autoGranularityLimit backend).
    const sparse12Jam = [
      { timestamp: '2026-11-02T02:00:00Z' },
      { timestamp: '2026-11-02T14:00:00Z' },
    ];
    expect(bucketSecondsFromSeries(sparse12Jam, '24h')).toBe(3600);
    expect(bucketSecondsFromSeries(sparse12Jam, '1h')).toBe(3600);
    expect(
      bucketSecondsFromSeries(
        [
          { timestamp: '2026-11-02T00:00:00Z' },
          { timestamp: '2026-11-05T00:00:00Z' },
        ],
        '7d',
      ),
    ).toBe(86400);
    expect(bucketSecondsFromSeries([], '30d')).toBe(86400);
  });

  it('jatuh ke 3600 bila rentang tidak dikenal', () => {
    expect(bucketSecondsFromSeries([])).toBe(3600);
    expect(bucketSecondsFromSeries([{ timestamp: '2026-11-02T00:00:00Z' }])).toBe(3600);
  });
});
