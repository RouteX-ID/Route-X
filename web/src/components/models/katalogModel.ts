import type { Model, Price, Provider, ProviderModel } from '../../types';
import { hargaEfektifSekarang } from '../providers/PricingDrawer';

// Refaktor UI/UX Des 2026 — logika murni katalog Model & Harga.
// Backend tidak punya daftar harga massal: harga efektif per pemetaan
// hanya bisa diturunkan dari riwayat harga pemetaan itu (endpoint yang
// sama dengan PricingDrawer, predikat yang sama hargaEfektifSekarang).
// Katalog karenanya menyusun baris dari pemetaan per penyedia, lalu
// mengisi harga per baris — dan setiap keadaan harga yang BELUM
// diketahui (memuat/gagal) dibedakan tegas dari "memang tanpa harga".

// Antrean konkurensi terbatas: riwayat harga diambil per pemetaan,
// jadi penyedia dengan ratusan model hasil sinkronisasi akan menembak
// ratusan permintaan sekaligus tanpa pembatas ini. Slot yang dilepas
// diserahkan langsung ke penunggu berikutnya (jumlah berjalan tidak
// pernah melampaui batas, tidak ada celah balapan ambil-lepas).
export function buatAntrean(maks: number) {
  let berjalan = 0;
  const penunggu: Array<() => void> = [];
  const ambil = (signal?: AbortSignal): Promise<void> => {
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (berjalan < maks) {
      berjalan += 1;
      return Promise.resolve();
    }
    return new Promise<void>((lanjut, tolak) => {
      const entri = () => {
        signal?.removeEventListener('abort', batal);
        lanjut();
      };
      const batal = () => {
        const i = penunggu.indexOf(entri);
        if (i >= 0) penunggu.splice(i, 1);
        tolak(signal?.reason);
      };
      penunggu.push(entri);
      signal?.addEventListener('abort', batal, { once: true });
    });
  };
  const lepas = () => {
    const berikut = penunggu.shift();
    if (berikut) berikut();
    else berjalan -= 1;
  };
  return async function jalankan<T>(kerja: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    await ambil(signal);
    try {
      if (signal?.aborted) throw signal.reason;
      return await kerja();
    } finally {
      lepas();
    }
  };
}

export type StatusBaris = 'aktif' | 'pemetaanNonaktif' | 'modelNonaktif' | 'penyediaNonaktif' | 'tidakDiketahui';

export interface BarisKatalog {
  pemetaan: ProviderModel;
  penyedia: Provider;
  // Model kanonis pemetaan ini; undefined bila daftar kanonis belum
  // termuat/gagal (kolom Model lalu jujur memakai ID upstream).
  kanonik?: Model;
}

export type KeadaanHarga =
  | { jenis: 'memuat' }
  | { jenis: 'gagal'; pesan: string }
  | { jenis: 'kosong' }
  | { jenis: 'ada'; harga: Price };

export function namaPenyedia(p: Provider): string {
  return p.display_name || p.name;
}

export function namaModel(b: BarisKatalog): string {
  return b.kanonik?.display_name || b.kanonik?.model_id || b.pemetaan.upstream_model_name;
}

// Status operasional baris dari tiga sakelar yang benar-benar ada:
// penyedia, pemetaan, dan model kanonis. Bukan klaim kesehatan —
// katalog tidak memprobe apa pun.
export function statusBaris(b: BarisKatalog): StatusBaris {
  if (!b.penyedia.enabled) return 'penyediaNonaktif';
  if (!b.pemetaan.enabled) return 'pemetaanNonaktif';
  if (!b.kanonik) return 'tidakDiketahui';
  if (!b.kanonik.enabled) return 'modelNonaktif';
  return 'aktif';
}

export function keadaanHargaDariRiwayat(items: Price[] | undefined, sekarang?: Date): KeadaanHarga {
  const efektif = hargaEfektifSekarang(items ?? [], sekarang);
  return efektif ? { jenis: 'ada', harga: efektif } : { jenis: 'kosong' };
}

// Susun baris katalog: satu baris per pemetaan penyedia×model, urut
// nama model lalu nama penyedia agar model yang sama dari beberapa
// penyedia berdampingan (perbandingan harga sekilas).
export function susunBaris(
  penyedia: Provider[],
  pemetaanPerPenyedia: Record<string, ProviderModel[]>,
  kanonik: Model[],
): BarisKatalog[] {
  const peta = new Map(kanonik.map((m) => [m.id, m]));
  const baris: BarisKatalog[] = [];
  for (const p of penyedia) {
    for (const pm of pemetaanPerPenyedia[p.id] ?? []) {
      baris.push({ pemetaan: pm, penyedia: p, kanonik: peta.get(pm.model_id) });
    }
  }
  return baris.sort(
    (a, b) =>
      namaModel(a).localeCompare(namaModel(b)) ||
      namaPenyedia(a.penyedia).localeCompare(namaPenyedia(b.penyedia)) ||
      a.pemetaan.upstream_model_name.localeCompare(b.pemetaan.upstream_model_name),
  );
}

export interface SaringanKatalog {
  kata: string;
  penyediaId: string;
  hanyaTanpaHarga: boolean;
}

// Saringan "Tanpa harga" hanya meloloskan baris yang TERUKUR tanpa
// harga efektif. Baris yang harganya masih dimuat/gagal tidak boleh
// diklaim tanpa harga — pemanggil menampilkan jumlahnya sebagai
// catatan kelengkapan, bukan diam-diam membuangnya.
export function saringBaris(
  baris: BarisKatalog[],
  saringan: SaringanKatalog,
  hargaUntuk: (idPemetaan: string) => KeadaanHarga,
): BarisKatalog[] {
  const kata = saringan.kata.trim().toLowerCase();
  return baris.filter((b) => {
    if (saringan.penyediaId && b.penyedia.id !== saringan.penyediaId) return false;
    if (kata) {
      const teks = [
        namaModel(b),
        b.kanonik?.model_id ?? '',
        b.pemetaan.upstream_model_name,
        namaPenyedia(b.penyedia),
      ]
        .join(' ')
        .toLowerCase();
      if (!teks.includes(kata)) return false;
    }
    if (saringan.hanyaTanpaHarga && hargaUntuk(b.pemetaan.id).jenis !== 'kosong') return false;
    return true;
  });
}
