import { describe, it, expect } from 'vitest';
import {
  formatTanggal,
  formatTanggalSingkat,
  formatTanggalWaktu,
  formatWaktu,
  formatWaktuSingkat,
} from './formatWaktu';
import { bacaSumber as bacaSrc } from '../test/mock-bersama';

// Polesan P-01 (Putaran Polesan UI/UX #1): format tanggal/waktu WAJIB
// satu pola id-ID 24 jam di seluruh permukaan web — tanggal
// "20 Nov 2026", waktu "16.07.24", gabungan "20 Nov 2026, 16.07".
// Sebelumnya beberapa permukaan memakai locale bawaan peramban
// (en-US: "4:07:24 PM", "Nov 20, 2026", "11/20/2026") sementara
// permukaan lain sudah id-ID — fakta yang sama tampil tiga rupa.
// Uji di bawah memakai komponen tanggal LOKAL (new Date(y, m, d, ...))
// agar bebas zona waktu mesin penguji.

describe('formatter waktu terpusat id-ID (P-01)', () => {
  it('formatWaktu: 24 jam dengan detik, pemisah titik', () => {
    expect(formatWaktu(new Date(2026, 10, 20, 16, 7, 24))).toBe('16.07.24');
    expect(formatWaktu(new Date(2026, 10, 20, 4, 7, 24))).toBe('04.07.24');
  });

  it('formatWaktu menerima string ISO lokal', () => {
    expect(formatWaktu('2026-11-20T16:07:24')).toBe('16.07.24');
  });

  it('formatWaktuSingkat: 24 jam tanpa detik', () => {
    expect(formatWaktuSingkat(new Date(2026, 10, 20, 16, 7, 24))).toBe('16.07');
  });

  it('formatTanggal: nama bulan Indonesia (Agu, bukan Aug)', () => {
    expect(formatTanggal(new Date(2026, 7, 5))).toBe('5 Agu 2026');
    expect(formatTanggal(new Date(2026, 10, 20))).toBe('20 Nov 2026');
  });

  it('formatTanggalSingkat: tanpa tahun untuk sumbu grafik', () => {
    expect(formatTanggalSingkat(new Date(2026, 10, 20))).toBe('20 Nov');
  });

  it('formatTanggalWaktu: gabungan tanggal + waktu 24 jam', () => {
    expect(formatTanggalWaktu(new Date(2026, 10, 20, 16, 7))).toBe(
      '20 Nov 2026, 16.07',
    );
  });

  it('input cacat dikembalikan apa adanya (pola permukaan lama)', () => {
    expect(formatTanggalWaktu('bukan-waktu')).toBe('bukan-waktu');
    expect(formatWaktu('')).toBe('');
    expect(formatTanggal('')).toBe('');
  });
});

describe('penjaga P-01: permukaan bermigrasi tidak lagi memakai locale bawaan', () => {
  // Pemformatan ANGKA (toLocaleString() pada bilangan) BUKAN sasaran
  // P-01 — pola yang dilarang di sini hanya panggilan TANGGAL/WAKTU
  // berlocale bawaan (argumen [] / tanpa locale) pada berkas sasaran.
  const sasaran: Array<[string, string[]]> = [
    ['pages/AuditLogs.tsx', ['toLocaleString([]']],
    ['components/requests/RequestTableRow.tsx', ['toLocaleTimeString()']],
    ['components/apikeys/APIKeyCard.tsx', ['toLocaleDateString()']],
    [
      'components/dashboard/TrafficChart.tsx',
      ['toLocaleString([]', 'toLocaleDateString([]', 'toLocaleTimeString([]'],
    ],
    [
      'pages/Observability.tsx',
      ['toLocaleString([]', 'toLocaleDateString([]', 'toLocaleTimeString([]'],
    ],
    // Refaktor UI/UX Des 2026: SystemHealthSection dipecah ke panel
    // Kesehatan Sistem — kedua panel bercap waktu dijaga.
    ['components/health/PanelPemeriksaan.tsx', ['toLocaleTimeString()']],
    ['components/health/PanelPekerjaLatar.tsx', ['toLocaleTimeString()']],
    ['pages/Providers.tsx', ['toLocaleTimeString()']],
    ['pages/Webhooks.tsx', ['toLocaleString()']],
    // B-1904 R7 tahap 3: meta pengiriman pindah ke DrawerPengiriman.
    ['components/webhooks/DrawerPengiriman.tsx', ['toLocaleString()']],
  ];

  for (const [rel, polaTerlarang] of sasaran) {
    it(`${rel} memakai formatter terpusat, bukan locale bawaan`, () => {
      const src = bacaSrc(rel);
      for (const pola of polaTerlarang) {
        expect(src).not.toContain(pola);
      }
      expect(src).toContain('lib/formatWaktu');
    });
  }
});
