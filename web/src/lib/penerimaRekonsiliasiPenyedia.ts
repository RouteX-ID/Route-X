import { useEffect, useRef } from 'react';
import {
  dengarkanPerubahanIdentitasSesi,
  identitasSesiKini,
} from './identitasSesi';
import type { ModelTestResult } from '../components/providers/types';

// Penerima rekonsiliasi penyedia yang AKTIF tampil
// (review Blacksmith PR h-black01#1 ronde 1 temuan 2):
// penyelesaian mutasi yang hidup lintas remount halaman
// (rantai PUT egress registry modul di CredentialsTab, dan
// penyelesaian mutasi tab/hook lain yang tiba sesudah
// operator pindah halaman lalu kembali) tidak boleh hanya
// memanggil callback instance halaman lama — state rincian
// + kuota halaman yang kini tampil tidak ikut disegarkan,
// selector bisa tetap menampilkan assignment lama sesudah
// toast sukses. Halaman Penyedia (pemilik state rincian +
// kuota) mendaftarkan dirinya di sini selama lifecycle-nya,
// beridentitas sesi + penyedia terpilih; penyelesaian
// mutasi mengambil penerima aktif itu dan hanya jatuh ke
// callback pemrakarsanya bila tidak ada penerima aktif
// (penyedia lain yang terpilih — rincian dimuat ulang saat
// dibuka lagi). Review Blacksmith PR h-black01#1 ronde 2
// temuan 2: registrasi TIDAK lagi ikut lifecycle tab
// Kredensial — pindah tab Model/Pengaturan tidak melepas
// penerima, dan halaman baru yang langsung membuka tab
// Model tetap menerima rekonsiliasi penyelesaian lama.
// Registrasi dilepas cleanup unmount halaman; tumpukan per
// kunci agar instance hasil remount yang terdaftar
// belakangan yang menang.
export interface PenerimaRekonsiliasiPenyedia {
  // Invalidasi ringkasan + muat ulang rincian penyedia ini
  // pada halaman penerima (callback onMutasiKredensial +
  // loadProviderDetails instance itu).
  // Sapuan ronde 4 temuan 1: idTerhapus (kredensial/sesi
  // OAuth yang DELETE-nya terkonfirmasi sukses) diteruskan
  // agar ringkasan pool penerima membuangnya dari cache
  // sebelum GET konfirmasi.
  rekonsiliasi: (
    providerId: string,
    idTerhapus?: string,
  ) => Promise<void>;
  // Invalidasi snapshot kuota sesi pada state halaman
  // penerima.
  invalidasiKuota: (sessionId: string) => void;
  // Muat ulang rincian saja, tanpa invalidasi ringkasan/
  // hasil uji — untuk penyelesaian hook data yang
  // invalidasi query-nya sendiri sudah global.
  muatUlangRincian: (providerId: string) => Promise<void>;
  // Ronde 8 temuan 6 (sapuan): invalidasi hasil uji
  // penyedia ini pada halaman penerima saja — penyelesaian
  // mutasi instance lama yang rekonsiliasi daftar/rinciannya
  // sudah berjalan lewat jalur lain (loadData wisaya,
  // invalidasiDanMuatUlang hook data) tidak meninggalkan
  // bukti konfigurasi lama di halaman yang kini tampil.
  invalidasiHasilUji: (providerId: string) => void;
  // Pasangan per-pemetaan invalidasiHasilUji di atas
  // (hapus pemetaan instance lama sesudah remount).
  invalidasiHasilUjiModel: (providerId: string, modelId: string) => void;
  // Review Blacksmith PR h-black01#1 ronde 3 temuan 4:
  // DELETE penyedia yang terkonfirmasi sukses adalah
  // bukti definitif penyedia itu hilang — halaman
  // penerima menutup drawer-nya bila penyedia itu yang
  // sedang terbuka di sana (drawer hasil remount tidak
  // lagi bertahan di atas kartu yang sudah hilang).
  // Sengaja BUKAN diturunkan dari ID yang tidak
  // ditemukan di daftar: daftar bisa terpotong.
  penyediaDihapus: (providerId: string) => void;
  // Review Blacksmith PR h-black01#1 ronde 5 temuan 5:
  // hasil uji inferensi/probe yang pemilik instancenya
  // sudah lepas (remount) diteruskan ke halaman aktif
  // ber kunci sesi asal + penyedia ini — hasil berbayar
  // itu awet di baris model halaman baru berlabel
  // konfigurasi kini belum terverifikasi (pemanggil yang
  // memasang labelnya), bukan hilang ke state instance
  // lama dan bukan bukti konfigurasi pengganti. Sesi
  // login pengganti tidak pernah menjadi penerima:
  // kuncinya sesi asal operasi.
  terimaHasilUji: (modelId: string, hasil: ModelTestResult) => void;
  // Probe penyedia tidak punya baris hasil — rekonsiliasi
  // daftar halaman aktif (kesehatan kartu) yang
  // diteruskan, toast berlabel milik pemanggil.
  terimaHasilProbe: () => Promise<unknown>;
}

const penerimaPerKunci = new Map<
  string,
  Set<PenerimaRekonsiliasiPenyedia>
>();

const kunciPenerima = (sesi: string | null, providerId: string) =>
  JSON.stringify([sesi, providerId]);

function daftarkanPenerimaRekonsiliasi(
  sesi: string | null,
  providerId: string,
  penerima: PenerimaRekonsiliasiPenyedia,
): () => void {
  const kunci = kunciPenerima(sesi, providerId);
  let tumpukan = penerimaPerKunci.get(kunci);
  if (!tumpukan) {
    tumpukan = new Set();
    penerimaPerKunci.set(kunci, tumpukan);
  }
  tumpukan.add(penerima);
  return () => {
    tumpukan.delete(penerima);
    if (tumpukan.size === 0) penerimaPerKunci.delete(kunci);
  };
}

export function penerimaRekonsiliasiAktif(
  sesi: string | null,
  providerId: string,
): PenerimaRekonsiliasiPenyedia | null {
  const tumpukan = penerimaPerKunci.get(kunciPenerima(sesi, providerId));
  if (!tumpukan || tumpukan.size === 0) return null;
  // Set menjaga urutan sisip: penerima terdaftar terakhir
  // (instance hasil remount) adalah yang kini tampil.
  return [...tumpukan][tumpukan.size - 1];
}

// Review Blacksmith PR h-black01#1 ronde 2 temuan 2:
// registrasi penerima milik halaman pemilik state
// (Providers), bukan tab Kredensial yang lifecycle-nya
// sempit. Callback dibaca lewat ref agar identitas
// penerima stabil per instance halaman; registrasi hanya
// mengikuti penyedia terpilih + pergantian identitas sesi
// — tab drawer yang sedang tampil BUKAN dependensi.
export function usePenerimaRekonsiliasiPenyedia(
  providerId: string | null | undefined,
  callback: PenerimaRekonsiliasiPenyedia,
): void {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;
  const penerimaRef = useRef<PenerimaRekonsiliasiPenyedia | null>(null);
  if (penerimaRef.current === null) {
    penerimaRef.current = {
      rekonsiliasi: (id, idTerhapus) =>
        callbackRef.current.rekonsiliasi(id, idTerhapus),
      invalidasiKuota: (sessionId) =>
        callbackRef.current.invalidasiKuota(sessionId),
      muatUlangRincian: (id) => callbackRef.current.muatUlangRincian(id),
      invalidasiHasilUji: (id) => callbackRef.current.invalidasiHasilUji(id),
      invalidasiHasilUjiModel: (id, modelId) =>
        callbackRef.current.invalidasiHasilUjiModel(id, modelId),
      penyediaDihapus: (id) => callbackRef.current.penyediaDihapus(id),
      terimaHasilUji: (modelId, hasil) =>
        callbackRef.current.terimaHasilUji(modelId, hasil),
      terimaHasilProbe: () => callbackRef.current.terimaHasilProbe(),
    };
  }
  useEffect(() => {
    if (!providerId) return;
    const penerima = penerimaRef.current;
    if (!penerima) return;
    let lepas = daftarkanPenerimaRekonsiliasi(
      identitasSesiKini(),
      providerId,
      penerima,
    );
    const lepasDengar = dengarkanPerubahanIdentitasSesi((baru) => {
      lepas();
      lepas = daftarkanPenerimaRekonsiliasi(baru, providerId, penerima);
    });
    return () => {
      lepasDengar();
      lepas();
    };
  }, [providerId]);
}
