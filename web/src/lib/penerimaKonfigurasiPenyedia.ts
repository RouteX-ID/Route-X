import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  dengarkanPerubahanIdentitasSesi,
  identitasSesiKini,
} from './identitasSesi';
import { versiPermintaanDaftarProviderKini } from './daftarProvider';
import {
  catatPerubahanKonfigurasiKesehatan,
  tandaiBatasMutasiPoolUtamaAmbigu,
  umumkanFieldPengukuranKesehatan,
  type FieldPengukuranKesehatan,
} from './kesehatanPenyedia';
import { presetGoogleEfektif } from '../components/providers/providerMatching';
import type { Provider } from '../types';
import type {
  FieldProviderTermutasi,
  ModelTestResult,
} from '../components/providers/types';

// Penerima perubahan konfigurasi penyedia tingkat HALAMAN
// yang aktif tampil (review Blacksmith PR h-black01#1
// ronde 8 temuan 1): simpan Pengaturan yang selesai
// sesudah halaman Penyedia remount penuh dulu hanya
// memanggil callback instance halaman lama — overlay
// field + objek terpilih halaman baru tidak menerima
// URL terkonfirmasi, sehingga formulir baru yang dibuka
// dari cache lama mengirim kembali URL lama saat operator
// hanya mengubah nama. Halaman Penyedia mendaftarkan
// dirinya di sini selama lifecycle-nya, beridentitas
// sesi; penyelesaian mutasi konfigurasi (simpan form,
// sakelar system_as_user, strategi kredensial, preset
// egress) menerbitkan field terkonfirmasinya lewat
// umumkanKonfigurasiAktif SEBELUM kunci dedupnya dilepas
// (termasuk jalur no_changes), dan penerima aktif sesi
// asalnya yang mencatatnya (catatPerubahanKonfigurasi
// instance itu). Sesi login pengganti tidak pernah
// menerima penyelesaian sesi lama. Tumpukan per sesi agar
// instance hasil remount yang terdaftar belakangan yang
// menang.
//
// Overlay field berversi di bawah hidup di tingkat modul
// (bukan ref instance halaman): bila halaman penerima
// belum terpasang saat mutasi terkonfirmasi, field-nya
// tetap tercatat di sini beserta versi permintaan daftar
// terakhir yang sudah dimulai saat pencatatan — halaman
// yang terpasang sesudahnya menerapkan overlay itu saat
// membuka drawer (snapshot kartu pra-mutasi tidak menjadi
// sumber inisialisasi form) dan efek sidiknya hanya
// menggugurkan overlay oleh bacaan pasca-mutasi (versi
// lebih besar dari catatan field), persis kontrak overlay
// per-instance sebelumnya. Terikat sesi asal: overlay
// sesi lama tidak diterapkan halaman sesi pengganti.
export interface PenerimaKonfigurasiPenyedia {
  // Catat field terkonfirmasi pada halaman penerima
  // (overlay + sidik + objek terpilih instance itu).
  // versiMutasi adalah versi permintaan daftar saat
  // field diterbitkan; penerima tidak menghitung ulang
  // agar catatan overlay-nya identik dengan yang sudah
  // disimpan bersama di bawah.
  catatKonfigurasi: (
    providerId: string,
    field: FieldProviderTermutasi,
    versiMutasi: number,
  ) => void;
  // Galat ambigu mutasi konfigurasi (mungkin terapan di
  // server): halaman penerima menginvalidasi hasil uji
  // penyedia itu; muat ulang konfigurasi sebenarnya
  // tetap milik pemanggil (cakupannya per jalur: daftar
  // penyedia saja untuk preset egress, loadData penuh
  // untuk form Pengaturan).
  galatKonfigurasi: (providerId: string) => void;
  // Ronde 10 temuan 3: invalidasi hasil uji tingkat
  // HALAMAN (bukan drawer) — probe kartu tanpa drawer
  // dan inferensi penyedia lain di halaman aktif ikut
  // terjangkau mutasi akun yang selesai sesudah remount.
  invalidasiHasilUji: (providerId: string) => void;
  invalidasiHasilUjiModel: (providerId: string, modelId: string) => void;
  // Ronde 13 temuan 7: hasil inferensi berbayar milik
  // pemrakarsa (providerId eksplisit) mendarat di
  // halaman aktif sesi asal TANPA syarat drawer
  // penyedia itu terpilih — penerima per-penyedia
  // terpilih kehilangan hasil bila drawer B/tanpa
  // drawer yang tampil saat respons tiba.
  terimaHasilUji: (
    providerId: string,
    modelId: string,
    hasil: ModelTestResult,
  ) => void;
}

const penerimaPerSesi = new Map<
  string,
  Set<PenerimaKonfigurasiPenyedia>
>();

const kunciSesi = (sesi: string | null) => JSON.stringify([sesi]);

function daftarkanPenerimaKonfigurasi(
  sesi: string | null,
  penerima: PenerimaKonfigurasiPenyedia,
): () => void {
  const kunci = kunciSesi(sesi);
  let tumpukan = penerimaPerSesi.get(kunci);
  if (!tumpukan) {
    tumpukan = new Set();
    penerimaPerSesi.set(kunci, tumpukan);
  }
  tumpukan.add(penerima);
  return () => {
    tumpukan.delete(penerima);
    if (tumpukan.size === 0) penerimaPerSesi.delete(kunci);
  };
}

function penerimaKonfigurasiAktif(
  sesi: string | null,
): PenerimaKonfigurasiPenyedia | null {
  const tumpukan = penerimaPerSesi.get(kunciSesi(sesi));
  if (!tumpukan || tumpukan.size === 0) return null;
  return [...tumpukan][tumpukan.size - 1];
}

export function usePenerimaKonfigurasiPenyedia(
  callback: PenerimaKonfigurasiPenyedia,
): void {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;
  const penerimaRef = useRef<PenerimaKonfigurasiPenyedia | null>(null);
  if (penerimaRef.current === null) {
    penerimaRef.current = {
      catatKonfigurasi: (providerId, field, versiMutasi) =>
        callbackRef.current.catatKonfigurasi(providerId, field, versiMutasi),
      galatKonfigurasi: (providerId) =>
        callbackRef.current.galatKonfigurasi(providerId),
      invalidasiHasilUji: (providerId) =>
        callbackRef.current.invalidasiHasilUji(providerId),
      invalidasiHasilUjiModel: (providerId, modelId) =>
        callbackRef.current.invalidasiHasilUjiModel(providerId, modelId),
      terimaHasilUji: (providerId, modelId, hasil) =>
        callbackRef.current.terimaHasilUji(providerId, modelId, hasil),
    };
  }
  useEffect(() => {
    const penerima = penerimaRef.current;
    if (!penerima) return;
    let lepas = daftarkanPenerimaKonfigurasi(identitasSesiKini(), penerima);
    const lepasDengar = dengarkanPerubahanIdentitasSesi((baru) => {
      lepas();
      lepas = daftarkanPenerimaKonfigurasi(baru, penerima);
    });
    return () => {
      lepasDengar();
      lepas();
    };
  }, []);
}

// Overlay field konfigurasi terkonfirmasi yang belum
// dibaca ulang bacaan pasca-mutasi, per sesi asal +
// penyedia + field, beserta versi permintaan daftar saat
// mutasinya dicatat (kedaluwarsa konfirmasinya).
export interface EntriOverlayKonfigurasi {
  nilai: FieldProviderTermutasi[keyof FieldProviderTermutasi];
  versiMutasi: number;
}

const overlayPerKunci = new Map<
  string,
  Partial<Record<keyof FieldProviderTermutasi, EntriOverlayKonfigurasi>>
>();

// Ronde 21 temuan 4: pemicu render overlay bersama —
// Dasbor dan Penyedia sama-sama berlangganan, PUT yang
// selesai selagi Dasbor terpasang langsung terproyeksi.
let versiOverlayRegistry = 0;
const pendengarOverlay = new Set<() => void>();
const naikkanVersiOverlay = (): void => {
  versiOverlayRegistry += 1;
  for (const fn of [...pendengarOverlay]) fn();
};
export function useVersiOverlayKonfigurasi(): number {
  return useSyncExternalStore(
    (fn) => {
      pendengarOverlay.add(fn);
      return () => {
        pendengarOverlay.delete(fn);
      };
    },
    () => versiOverlayRegistry,
    () => versiOverlayRegistry,
  );
}

const kunciOverlay = (sesi: string | null, providerId: string) =>
  JSON.stringify([sesi, providerId]);

export function catatOverlayKonfigurasi(
  sesi: string | null,
  providerId: string,
  field: FieldProviderTermutasi,
  versiMutasi: number,
): void {
  const kunci = kunciOverlay(sesi, providerId);
  const lokal = { ...overlayPerKunci.get(kunci) };
  for (const k of Object.keys(field) as Array<
    keyof FieldProviderTermutasi
  >) {
    lokal[k] = { nilai: field[k], versiMutasi };
  }
  overlayPerKunci.set(kunci, lokal);
  naikkanVersiOverlay();
}

export function entriOverlayKonfigurasi(
  sesi: string | null,
  providerId: string,
): Partial<Record<keyof FieldProviderTermutasi, EntriOverlayKonfigurasi>> | undefined {
  return overlayPerKunci.get(kunciOverlay(sesi, providerId));
}

// Gabungan field overlay siap tempel ke objek penyedia
// (pembukaan drawer + perbaikan objek terpilih).
export function overlayKonfigurasi(
  sesi: string | null,
  providerId: string,
): FieldProviderTermutasi {
  const gabungan: FieldProviderTermutasi = {};
  const lokal = entriOverlayKonfigurasi(sesi, providerId);
  if (lokal) {
    for (const k of Object.keys(lokal) as Array<
      keyof FieldProviderTermutasi
    >) {
      const entri = lokal[k];
      if (entri) {
        (gabungan as Record<string, unknown>)[k] = entri.nilai;
      }
    }
  }
  return gabungan;
}

// Bacaan pasca-mutasi menggugurkan overlay field itu:
// nilai server adalah kenyataan kini.
export function hapusFieldOverlayKonfigurasi(
  sesi: string | null,
  providerId: string,
  field: keyof FieldProviderTermutasi,
): void {
  const kunci = kunciOverlay(sesi, providerId);
  const lokal = overlayPerKunci.get(kunci);
  if (!lokal || !(field in lokal)) return;
  delete lokal[field];
  if (Object.keys(lokal).length === 0) overlayPerKunci.delete(kunci);
  naikkanVersiOverlay();
}

// Ronde 21 temuan 5: pool terbukti hilang dari daftar
// lengkap — overlay egress_pool_id bernilai pool itu
// dilepas agar proyeksi tidak memasangnya kembali.
export function lepaskanOverlayPoolHilang(
  sesi: string | null,
  poolId: string,
): boolean {
  let berubah = false;
  for (const [kunci, lokal] of [...overlayPerKunci]) {
    const [sesiKunci] = JSON.parse(kunci) as [string | null, string];
    if (sesiKunci !== sesi) continue;
    if (lokal.egress_pool_id?.nilai === poolId) {
      // Ronde 22 temuan 5: assignment terkonfirmasi ke
      // pool yang hilang menjadi Direct berversi —
      // menghapus overlay menghidupkan assignment mentah
      // lama, bukan ON DELETE SET NULL.
      lokal.egress_pool_id = {
        nilai: '',
        versiMutasi: versiPermintaanDaftarProviderKini(),
      };
      berubah = true;
    }
  }
  if (berubah) naikkanVersiOverlay();
  return berubah;
}

export function overlayPoolHilangAda(
  sesi: string | null,
  poolId: string,
): boolean {
  for (const [kunci, lokal] of overlayPerKunci) {
    const [sesiKunci] = JSON.parse(kunci) as [string | null, string];
    if (sesiKunci === sesi && lokal.egress_pool_id?.nilai === poolId) {
      return true;
    }
  }
  return false;
}

// Ronde 21 temuan 4: proyeksi konfigurasi efektif
// bersama Dasbor + Penyedia, sadar versi baris, tanpa
// efek samping (kedaluwarsa overlay tetap pemilik efek
// Penyedia). Field ditempel hanya bila baris belum
// dibaca pascamutasi.
export function proyeksikanPenyediaEfektif(
  sesi: string | null,
  items: Provider[],
  versiBaris: Record<string, number>,
  versiPermintaan: number,
): Provider[] {
  return items.map((p) => {
    const lokal = entriOverlayKonfigurasi(sesi, p.id);
    if (!lokal) return p;
    const versi = versiBaris[p.id] ?? versiPermintaan;
    const gabungan: Record<string, unknown> = { ...p };
    let ada = false;
    for (const k of Object.keys(lokal) as Array<
      keyof FieldProviderTermutasi
    >) {
      const entri = lokal[k];
      if (entri && versi <= entri.versiMutasi) {
        gabungan[k] = entri.nilai;
        ada = true;
      }
    }
    return ada ? (gabungan as unknown as Provider) : p;
  });
}

export function fieldPengukuranEfektif(
  p: Provider,
): FieldPengukuranKesehatan {
  return {
    base_url: p.base_url,
    kind: p.kind,
    egress_pool_id: p.egress_pool_id ?? '',
    credential_strategy: p.credential_strategy ?? '',
    system_as_user: p.system_as_user ?? false,
    dialek: presetGoogleEfektif(p)?.id ?? '',
  };
}

// Terbitkan field konfigurasi yang terkonfirmasi server
// (sukses PUT maupun no_changes): overlay bersama dicatat
// lebih dulu (halaman yang belum terpasang tetap
// menerimanya saat membuka drawer), lalu penerima
// halaman aktif sesi asal mencatatnya pada instance-nya.
// Pemanggil wajib menerbitkan SEBELUM melepas kunci
// dedup mutasinya, agar simpan berikutnya yang dimulai
// sesudah kunci lepas tidak membaca snapshot lama.
export function umumkanKonfigurasiAktif(
  sesiAsal: string | null,
  providerId: string,
  field: FieldProviderTermutasi,
): void {
  const versiMutasi = versiPermintaanDaftarProviderKini();
  // Ronde 14 temuan 4: field pembentuk pengukuran yang
  // terkonfirmasi menandai kesehatan belum terverifikasi
  // di registri modul walau tanpa penerima aktif.
  // Nama tampilan/prioritas/bobot tidak memengaruhi.
  umumkanFieldPengukuranKesehatan(sesiAsal, providerId, field, {
    batasMutasi: versiMutasi,
  });
  catatOverlayKonfigurasi(sesiAsal, providerId, field, versiMutasi);
  penerimaKonfigurasiAktif(sesiAsal)?.catatKonfigurasi(
    providerId,
    field,
    versiMutasi,
  );
}

// Galat ambigu mutasi konfigurasi diteruskan ke halaman
// aktif sesi asal (invalidasi hasil uji di sana);
// tanpa penerima tidak ada state halaman yang perlu
// direkonsiliasi — halaman berikutnya membaca server
// saat terpasang.
export function umumkanGalatKonfigurasi(
  sesiAsal: string | null,
  providerId: string,
  field?: FieldProviderTermutasi,
): void {
  // Ronde 21 temuan 7: galat ambigu egress menaikkan
  // batas mutasi observasi pool utama.
  if (field && 'egress_pool_id' in field) {
    tandaiBatasMutasiPoolUtamaAmbigu(
      sesiAsal,
      providerId,
      versiPermintaanDaftarProviderKini(),
    );
  }
  catatPerubahanKonfigurasiKesehatan(sesiAsal, providerId);
  penerimaKonfigurasiAktif(sesiAsal)?.galatKonfigurasi(providerId);
}

// Ronde 10 temuan 3: invalidasi hasil uji ke halaman
// aktif sesi asal tanpa syarat drawer penyedia itu
// terbuka — generasi probe/inferensi halaman naik,
// hasil melintasi mutasi berlabel lama; penyedia lain
// tidak terpengaruh (kunci per providerId).
export function umumkanInvalidasiHasilUji(
  sesiAsal: string | null,
  providerId: string,
): void {
  catatPerubahanKonfigurasiKesehatan(sesiAsal, providerId);
  penerimaKonfigurasiAktif(sesiAsal)?.invalidasiHasilUji(providerId);
}

export function umumkanInvalidasiHasilUjiModel(
  sesiAsal: string | null,
  providerId: string,
  modelId: string,
): void {
  penerimaKonfigurasiAktif(sesiAsal)?.invalidasiHasilUjiModel(
    providerId,
    modelId,
  );
}

// Ronde 13 temuan 7: terbitkan hasil uji ke penerima
// tingkat halaman sesi asal (lihat terimaHasilUji di
// atas). Tanpa halaman Penyedia terpasang, laporan
// toast pemanggil adalah satu-satunya laporan.
export function umumkanHasilUji(
  sesiAsal: string | null,
  providerId: string,
  modelId: string,
  hasil: ModelTestResult,
): void {
  penerimaKonfigurasiAktif(sesiAsal)?.terimaHasilUji(
    providerId,
    modelId,
    hasil,
  );
}
