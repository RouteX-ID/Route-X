import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EgressPoolCard } from './components/egress/EgressPoolCard';
import type { EgressPool } from './types';

// Batch U (Polesan UI/UX #6, kandidat U-01): teks status koneksi
// kartu Pool Egress ("Tidak Terhubung") terpotong di semua lebar
// ponsel (tepi kanan elemen 432 pada viewport 390) karena grup
// status+URL adalah flex-1 ber-basis 0 — ia tidak pernah memicu
// bungkus baris, hanya terjepit di samping blok nama basis-56,
// dan span status shrink-0 di dalamnya meluber keluar kanvas
// (leluhur mengklip sehingga luapan dokumen tetap 0).
// Perbaikan sekelas R-02: di bawah sm grup melepas flex-1
// (max-sm:flex-none) dan selebar baris penuh (max-sm:w-full)
// sehingga membungkus ke barisnya sendiri di dalam baris kartu
// yang flex-wrap; di sm ke atas flex-1 utuh (geometri Q-06:
// URL memakai ruang sisa sebelum terpotong — tidak berubah).

const diSini = path.dirname(fileURLToPath(import.meta.url));
const sumber = readFileSync(
  path.join(diSini, 'components/egress/EgressPoolCard.tsx'),
  'utf8',
);

const kelas = (el: Element) => el.className.split(/\s+/);

const POOL_MATI: EgressPool = {
  id: 'pool-u1',
  name: 'Pool Egress Cabang Dengan Nama Yang Sangat Panjang Sekali',
  description: '',
  kind: 'PROXY',
  enabled: true,
  weight: 1,
  region: 'global',
  last_health_status: 'unhealthy',
  masked_hint: 'http://pengguna:****@pool-egress-contoh-yang-sangat-panjang.example.com:8080',
  created_at: '',
};

const renderKartu = (pool: EgressPool) =>
  render(
    <EgressPoolCard
      pool={pool}
      isTesting={false}
      onTestProbe={vi.fn()}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
    />,
  );

describe('U-01 — status koneksi Pool Egress tidak terpotong di ponsel', () => {
  it('sumber: grup status+URL membawa max-sm:flex-none + max-sm:w-full', () => {
    const barisGrup = sumber
      .split('\n')
      .find((b) => b.includes('font-mono') && b.includes('gap-4') && b.includes('className'));
    expect(barisGrup).toBeDefined();
    expect(barisGrup!).toContain('max-sm:flex-none');
    expect(barisGrup!).toContain('max-sm:w-full');
    // flex-1 desktop (Q-06) dipertahankan sebagai token utuh.
    expect(barisGrup!).toContain('flex-1');
  });

  it('render: grup status "Tidak Terhubung" membungkus penuh di bawah sm', () => {
    renderKartu(POOL_MATI);
    const teksStatus = screen.getByText('Tidak Terhubung');
    const grup = teksStatus.closest('div');
    expect(grup).not.toBeNull();
    expect(kelas(grup!)).toContain('max-sm:flex-none');
    expect(kelas(grup!)).toContain('max-sm:w-full');
    expect(kelas(grup!)).toContain('flex-1');
    // Span status sendiri tetap shrink-0: teksnya tidak boleh
    // terjepit — yang membungkus adalah grupnya, bukan statusnya.
    const spanStatus = teksStatus.parentElement;
    expect(spanStatus).not.toBeNull();
    expect(kelas(spanStatus!)).toContain('shrink-0');
  });

  it('render: grup status "Terhubung" memakai kelas bungkus yang sama', () => {
    renderKartu({ ...POOL_MATI, last_health_status: 'healthy', last_latency_ms: 42 });
    const teksStatus = screen.getByText(/Terhubung/);
    const grup = teksStatus.closest('div');
    expect(grup).not.toBeNull();
    expect(kelas(grup!)).toContain('max-sm:flex-none');
    expect(kelas(grup!)).toContain('max-sm:w-full');
  });

  it('penjaga: nama pool panjang tetap truncate dengan title penuh (Q-06)', () => {
    renderKartu(POOL_MATI);
    const judul = screen.getByRole('heading', { name: POOL_MATI.name });
    expect(kelas(judul)).toContain('truncate');
    expect(judul.getAttribute('title')).toBe(POOL_MATI.name);
    const blokNama = judul.parentElement?.parentElement;
    expect(blokNama).not.toBeNull();
    expect(kelas(blokNama!)).toContain('basis-56');
    expect(kelas(blokNama!)).toContain('min-w-0');
  });
});
