import { useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';

// Status keterhubungan gateway untuk chrome aplikasi (Header &
// Sidebar). Status ini DITURUNKAN dari panggilan nyata ke endpoint
// overview sistem — bukan konstanta: versi lama memasang titik hijau
// "Gateway Aktif"/"Aktif" secara hardcoded sehingga chrome aplikasi
// mengklaim sehat bahkan saat API observability/overview sedang
// gagal (B-224).
//
// Keadaan 'terbatas' (B-1540): overview menolak 403 untuk akun
// non-admin (B-102) — server MENJAWAB, jadi gateway hidup dan
// terjangkau; yang ditolak hanya bacaan data status untuk akun ini.
// Memetakannya ke 'offline' membuat chrome mengklaim "Gateway Tidak
// Tersedia" secara permanen untuk non-admin, jadi penolakan izin
// dibedakan dari kegagalan jaringan/5xx yang memang 'offline'.
//
// Satu polling bersama dipakai semua pemakai hook (store tingkat
// modul): Header dan Sidebar me-mount bersamaan di setiap halaman,
// dan menembak endpoint yang sama dua kali adalah pemborosan yang
// tidak memberi informasi tambahan.

export type StatusGateway = 'memeriksa' | 'online' | 'terbatas' | 'offline';

const INTERVAL_PERIKSA_MS = 30_000;

let statusTerakhir: StatusGateway = 'memeriksa';
const pendengar = new Set<(s: StatusGateway) => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let sedangMemuat = false;

function siarkan(s: StatusGateway) {
  statusTerakhir = s;
  pendengar.forEach((fn) => fn(s));
}

async function periksa() {
  if (sedangMemuat) return;
  sedangMemuat = true;
  try {
    await api.system.overview();
    siarkan('online');
  } catch (err) {
    // B-1540: 403 = gateway hidup, akun tanpa izin membaca status
    // (pola instanceof ApiError B-1532). Galat lain — jaringan
    // putus, 5xx — tetap 'offline'.
    siarkan(err instanceof ApiError && err.status === 403 ? 'terbatas' : 'offline');
  } finally {
    sedangMemuat = false;
  }
}

function mulai() {
  if (timer !== null) return;
  void periksa();
  timer = setInterval(() => {
    // B-922: gerbang visibilitas (pola CircuitBreakersPanel) —
    // chrome tidak mem-polling overview saat tab tersembunyi.
    if (document.visibilityState === 'visible') void periksa();
  }, INTERVAL_PERIKSA_MS);
}

function berhentiBilaSepi() {
  if (pendengar.size === 0 && timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

export function useGatewayStatus(): StatusGateway {
  const [status, setStatus] = useState<StatusGateway>(statusTerakhir);
  useEffect(() => {
    pendengar.add(setStatus);
    mulai();
    setStatus(statusTerakhir);
    return () => {
      pendengar.delete(setStatus);
      berhentiBilaSepi();
    };
  }, []);
  return status;
}
