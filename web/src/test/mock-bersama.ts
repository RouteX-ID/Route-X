// B-1904 R1a: helper uji bersama — satu definisi untuk pola mock/baca
// yang sebelumnya digandakan di puluhan berkas spec. Modul ini tidak
// mengimpor api/client atau ToastContext (keduanya justru di-mock oleh
// pemakainya). React diimpor hanya untuk createElement/Fragment
// (Passthrough tanpa JSX agar modul tetap .ts) dan tipe ReactNode.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, Fragment, type ReactNode } from 'react';
import { vi, type Mock } from 'vitest';

export interface SpyToast {
  success?: Mock;
  error?: Mock;
  warn?: Mock;
  info?: Mock;
  showToast?: Mock;
  confirmModal?: Mock;
  // Objek toast utuh dari spec (mis. mockToast) — menang atas spy
  // per-metode bila diberikan.
  toast?: {
    success: Mock;
    error: Mock;
    warn: Mock;
    info: Mock;
  };
}

// Pembuat useToast mock. Bawaan: empat metode toast + showToast
// vi.fn() baru, confirmModal vi.fn(async () => true) HANYA bila
// tidak diberikan — spec yang perilakunya confirmModal mengembalikan
// undefined wajib meneruskan confirmModal: vi.fn() eksplisit.
// Spy eksternal diteruskan sebagai thunk agar asersi spec tetap
// menunjuk mock yang sama TANPA dievaluasi saat factory vi.mock
// berjalan (factory ter-hoist sebelum const spy terinisialisasi;
// pola lama menunda rujukan di dalam closure useToast).
export function buatUseToastMock(spy: SpyToast | (() => SpyToast) = {}) {
  let hasil: ReturnType<typeof bangun> | undefined;
  function bangun() {
    const s = typeof spy === 'function' ? spy() : spy;
    const toast = s.toast ?? {
      success: s.success ?? vi.fn(),
      error: s.error ?? vi.fn(),
      warn: s.warn ?? vi.fn(),
      info: s.info ?? vi.fn(),
    };
    const showToast = s.showToast ?? vi.fn();
    const confirmModal = s.confirmModal ?? vi.fn(async () => true);
    return { toast, showToast, confirmModal };
  }
  return () => (hasil ??= bangun());
}

// Provider tembus pandang untuk mock konteks di spec.
export function Passthrough({ children }: { children: ReactNode }) {
  return createElement(Fragment, null, children);
}

// Baca berkas sumber relatif terhadap web/src (basis process.cwd()).
// Semantik sama dengan definisi lokal `baca` yang digantikannya:
// suite dijalankan dari direktori web/.
export function bacaSumber(rel: string): string {
  return readFileSync(join(process.cwd(), 'src', rel), 'utf8');
}

// Kelas ApiError mock bersama (B-1904 R1b): superset setia tanda
// tangan kelas asli api/client — status, code, message, param?,
// kunciPesan?, nilaiPesan?, name='ApiError'. Menggantikan definisi
// kelas lokal di 151 berkas spec; varian dominan lama tidak punya
// name/param, jadi ini penyelarasan ke kelas asli, bukan sekadar
// pemindahan. Modul ini tetap tidak mengimpor api/client.
export class ApiErrorMock extends Error {
  status: number;
  code: string;
  param?: string;
  kunciPesan?: string;
  nilaiPesan?: Record<string, string | number>;

  constructor(
    status: number,
    code: string,
    message: string,
    param?: string,
    kunciPesan?: string,
    nilaiPesan?: Record<string, string | number>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.param = param;
    this.kunciPesan = kunciPesan;
    this.nilaiPesan = nilaiPesan;
  }
}
