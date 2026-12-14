import type { CLITool } from '../../types';
import type { NilaiInterpolasi } from '../../lib/bahasa/inti';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

// Status konfigurasi tool CLI (Fase 2 R4), diturunkan dari data pindaian
// backend apa adanya. Backend menandai konfigurasi yang dikelola Route-X
// lewat `updated_at` pada setelan cli:config:<id> — hanya terisi bila
// konfigurasi tool itu pernah disimpan lewat Route-X.
//
// Backend TIDAK membaca target aktual dari berkas konfigurasi asli tool,
// jadi dasbor tidak mengklaim keadaan "terarah ke endpoint lain" dari
// pindaian biasa: keadaan itu hanya terdeteksi lewat verifikasi sesudah
// apply (verifikasiHasilApply), saat hasil pindai ulang tidak cocok
// dengan konfigurasi yang baru saja diterapkan.
export type StatusKonfigurasiTool =
  | 'tidak-terpasang'
  | 'belum-dikonfigurasi'
  | 'terkonfigurasi-routex';

export function statusKonfigurasiTool(tool: CLITool): StatusKonfigurasiTool {
  if (!tool.installed) return 'tidak-terpasang';
  if (!tool.updated_at) return 'belum-dikonfigurasi';
  return 'terkonfigurasi-routex';
}

export interface HasilVerifikasiApply {
  ok: boolean;
  // Alasan kegagalan sebagai kunci+nilai (Blacksmith ronde 1 PR #170
  // temuan 5): peringatan menetap di kartu tool menerjemahkannya
  // saat render agar ikut saklar bahasa, bukan membekukan teks.
  alasan?: { kunci: KunciBahasa; nilai?: NilaiInterpolasi };
}

// Verifikasi sesudah apply: tool hasil pindai ulang harus tercatat
// terkonfigurasi dan mode/target aktifnya persis yang diterapkan.
// Bila tidak, keberhasilan tidak boleh dilaporkan sebagai sukses penuh
// (pelajaran audit F5: jangan sukses palsu).
export function verifikasiHasilApply(
  hasilScan: CLITool | undefined,
  modeDiminta: string,
  targetDiminta: string,
): HasilVerifikasiApply {
  if (!hasilScan) {
    return { ok: false, alasan: { kunci: 'cli.verifikasiToolTidakDitemukan' } };
  }
  if (!hasilScan.updated_at) {
    return {
      ok: false,
      alasan: { kunci: 'cli.verifikasiTidakTercatat' },
    };
  }
  if (hasilScan.active_mode !== modeDiminta || hasilScan.active_target !== targetDiminta) {
    return {
      ok: false,
      alasan: {
        kunci: 'cli.verifikasiBerbeda',
        nilai: { mode: hasilScan.active_mode, target: hasilScan.active_target },
      },
    };
  }
  return { ok: true };
}
