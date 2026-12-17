import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  EVENT_TAB_PENGATURAN,
  mintaTabPengaturan,
  ambilTabPengaturanTertunda,
} from './tujuanTabPengaturan';

// UI05 (audit e175746): identitas subtab tujuan (Domain) dibawa
// sebagai nilai tertunda di memori + event — dikonsumsi tepat
// sekali oleh Settings, baik saat sudah terpasang (event) maupun
// saat baru terpasang sesudah navigasi (nilai tertunda).
describe('tujuanTabPengaturan (UI05)', () => {
  afterEach(() => {
    // Bersihkan sisa tertunda antar-test.
    ambilTabPengaturanTertunda();
  });

  it('tanpa permintaan → tidak ada tujuan tertunda', () => {
    expect(ambilTabPengaturanTertunda()).toBeNull();
  });

  it('minta domain → event terpicu dan tujuan tertunda terbaca tepat sekali', () => {
    const pendengar = vi.fn();
    window.addEventListener(EVENT_TAB_PENGATURAN, pendengar);
    try {
      mintaTabPengaturan('domain');
      expect(pendengar).toHaveBeenCalledTimes(1);
      expect(ambilTabPengaturanTertunda()).toBe('domain');
      expect(ambilTabPengaturanTertunda()).toBeNull();
    } finally {
      window.removeEventListener(EVENT_TAB_PENGATURAN, pendengar);
    }
  });
});
