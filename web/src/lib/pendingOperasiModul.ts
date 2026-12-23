import { useSyncExternalStore } from 'react';
import { identitasSesiKini } from './identitasSesi';

// Review Blacksmith PR h-black01#1 ronde 4 temuan 4:
// penjaga operasi berbayar/berbahaya yang hidup di state
// instance halaman (usePendingPerId) hilang saat halaman
// remount — navigasi ke katalog lalu kembali membuat Set
// kosong, sehingga Uji Inferensi kedua atas pemetaan yang
// sama lolos selagi POST pertama masih berjalan (token
// upstream berbayar dua kali). Registry ini hidup di
// tingkat modul seperti entitasTerhapus/penerima
// rekonsiliasi: kunci operasi bertahan lintas remount
// dalam dokumen yang sama. Kunci WAJIB memuat identitas
// sesi asal (lihat kunciPendingOperasi) — operasi sesi
// lama tidak mengunci operasi sesi penerus, dan
// penyelesaian instance lama hanya melepas kunci
// asalnya sendiri, bukan kunci operasi penerus yang
// kebetulan ber-ID sama. Snapshot immutable diganti tiap
// perubahan agar useSyncExternalStore membaca keadaan
// yang konsisten; pemakai menurunkan himpunan ID
// tampilannya dari snapshot itu (turunkanIdsPendingOperasi)
// sehingga kontrak prop komponen (Set ID pemetaan/penyedia/
// sesi) tidak berubah. Hanya operasi berbayar/berbahaya
// yang memakai registry ini (uji inferensi, probe
// penyedia/pool, sinkron model, refresh token OAuth);
// toggle bernilai eksplisit yang idempoten tetap
// usePendingPerId per instance.
// Review Blacksmith PR h-black01#1 ronde 5 temuan 6:
// penjaga DELETE yang hidup di ref instance
// (deletingModelIdRef/deletingSessionIdRef/deletingPoolIdRef/
// deletingRuleIdRef) ikut hilang saat navigasi/pindah tab —
// uji inferensi berbayar/refresh token/probe/edit atas
// entitas yang DELETE-nya sedang berjalan instance lama
// lolos dari instance baru. Operasi hapus kini ikut
// registry ini dengan cakupan sesi+ID yang sama; penjaga
// konfirmasi tunggal lokal per instance dipertahankan di
// pemanggilnya. Sapuan pola sama: hapus kredensial ikut.
export type JenisPendingOperasi =
  | 'ujiModel'
  | 'probePenyedia'
  | 'sinkronModel'
  | 'refreshOAuth'
  | 'probePoolEgress'
  | 'hapusPenyedia'
  | 'hapusPemetaan'
  | 'hapusSesiOAuth'
  | 'hapusKredensial'
  | 'hapusAturan'
  | 'hapusPool'
  // Ronde 6 temuan 2: kunci operasi simpan per target —
  // indikator UI sesi lapisan baru direset, tetapi simpan
  // kedua atas target yang sama selagi simpan pertama
  // berjalan tetap dideduplikasi registry ini.
  | 'simpanPoolEgress'
  | 'simpanAturan'
  | 'simpanHarga'
  | 'simpanKonfigurasiPenyedia'
  | 'simpanSystemAsUser'
  // Ronde 7 temuan 6 + sapuan: POST tambah/buat yang
  // indikator formulirnya direset sesi lapisan baru
  // tetap dideduplikasi registry ini per identitas
  // target nonrahasia — membuka ulang formulir yang
  // sama tidak menerbitkan POST identik kedua selagi
  // POST pertama berjalan. Kredensial dikunci per
  // penyedia (tanpa secret/token/URL proksi di kunci).
  | 'tambahModel'
  | 'tambahKredensial'
  | 'buatPoolEgress'
  | 'buatAturan'
  | 'sebarkanPoolEgress'
  | 'buatPenyediaWisaya'
  | 'simpanPresetEgress'
  // Ronde 8 temuan 8: perubahan strategi kredensial
  // dikunci per penyedia+sesi di registry modul —
  // pindah tab meng-unmount CredentialsTab dan ref
  // lokalnya hilang, sehingga PUT strategi kedua atas
  // field yang sama lolos selagi PUT pertama berjalan
  // dan penyelesaian terbalik menimpa pilihan terakhir.
  | 'simpanStrategiKredensial';

const kunciBerjalan = new Set<string>();
let snapshotBerjalan: ReadonlySet<string> = new Set();
const pendengar = new Set<() => void>();

const terbitkanSnapshot = () => {
  snapshotBerjalan = new Set(kunciBerjalan);
  for (const p of [...pendengar]) p();
};

const berlangganan = (p: () => void) => {
  pendengar.add(p);
  return () => {
    pendengar.delete(p);
  };
};

const bacaSnapshot = () => snapshotBerjalan;

// Kunci operasi: [jenis, identitas sesi asal, ...ID
// entitas]. JSON agar ID yang memuat pemisah apa pun
// tidak bertabrakan dengan gabungan ID lain.
export function kunciPendingOperasi(
  jenis: JenisPendingOperasi,
  sesiAsal: string | null,
  ...idEntitas: string[]
): string {
  return JSON.stringify([jenis, sesiAsal, ...idEntitas]);
}

// Turunkan himpunan ID tampil dari snapshot kunci:
// tanpa idInduk, ID pertama sesudah sesi yang dikembalikan
// (probe penyedia/pool, sinkron model); dengan idInduk,
// hanya kunci milik induk itu dan ID anaknya yang
// dikembalikan (uji model per penyedia aktif, refresh
// OAuth per penyedia aktif) — kontrak ModelsTab/
// KartuSesiOAuth tetap Set ID anak.
export function turunkanIdsPendingOperasi(
  kunci: ReadonlySet<string>,
  jenis: JenisPendingOperasi,
  sesiAsal: string | null,
  idInduk?: string,
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const k of kunci) {
    let bagian: unknown;
    try {
      bagian = JSON.parse(k);
    } catch {
      continue;
    }
    if (!Array.isArray(bagian)) continue;
    if (bagian[0] !== jenis || bagian[1] !== sesiAsal) continue;
    if (idInduk !== undefined) {
      if (bagian[2] === idInduk && typeof bagian[3] === 'string') {
        ids.add(bagian[3]);
      }
    } else if (typeof bagian[2] === 'string') {
      ids.add(bagian[2]);
    }
  }
  return ids;
}

// Inti registry di tingkat modul agar helper non-hook
// (sinkronModelTerjaga di bawah) dan penjaga handler
// (berjalan) membaca himpunan yang sama persis dengan
// hook-nya — tidak ada salinan keadaan kedua.
function mulaiPendingOperasi(k: string): boolean {
  if (kunciBerjalan.has(k)) return false;
  kunciBerjalan.add(k);
  terbitkanSnapshot();
  return true;
}

function selesaiPendingOperasi(k: string): void {
  if (kunciBerjalan.delete(k)) terbitkanSnapshot();
}

// Intip sinkron: handler aksi atas entitas yang operasi
// terkaitnya (mis. DELETE) sedang berjalan instance mana
// pun ditolak bahkan sebelum render ulang menurunkan Set
// ID tampilnya.
export function pendingOperasiBerjalan(k: string): boolean {
  return kunciBerjalan.has(k);
}

// Review Blacksmith PR h-black01#1 ronde 5 temuan 7:
// sinkron model punya tiga jalur — manual (Tarik Model),
// otomatis wisaya tambah akun ke pool, otomatis wisaya
// penyedia baru. Jalur manual mengambil kunci
// sinkronModel, dua jalur otomatis dulu memanggil
// api.providers.syncModels langsung sehingga dua
// discovery penyedia yang sama bisa berjalan bersamaan.
// Helper bersama ini satu-satunya pintu: kunci yang sama
// untuk ketiganya, null bila sinkron lain penyedia itu
// (sesi asal yang sama) sedang berjalan — pemanggil
// otomatis WAJIB memperingatkan akun ditambah tetapi
// sinkron perlu diulang, bukan menganggap sinkron yang
// dimulai sebelum akun baru tersimpan sudah mencakup
// akun tersebut.
export async function sinkronModelTerjaga<T>(
  providerId: string,
  sesiAsal: string | null,
  panggil: () => Promise<T>,
): Promise<T | null> {
  const k = kunciPendingOperasi('sinkronModel', sesiAsal, providerId);
  if (!mulaiPendingOperasi(k)) return null;
  try {
    return await panggil();
  } finally {
    selesaiPendingOperasi(k);
  }
}

// Review Blacksmith PR h-black01#1 ronde 8 temuan 5:
// POST tambah kredensial punya tiga pintu — form inline
// CredentialsTab, wisaya add_to_pool, dan wisaya
// create_new (penyedia baru yang sudah muncul di daftar
// selagi POST kredensial pertamanya tertahan bisa
// ditambah akun lagi dari pintu lain). Helper bersama
// ini satu-satunya pintu: kunci tambahKredensial yang
// sama per sesi asal + penyedia (tanpa secret/token/URL
// di kunci), dilepas tepat sekali di finally POST-nya
// sendiri — kunci TIDAK ditahan selama sinkronisasi/
// loadData sesudahnya (temuan 10), dan hasil eksplisit
// membedakan operasi yang ditolak dedup dari POST
// sukses tanpa body agar pemanggil memperingatkan
// kredensialnya belum tersimpan, bukan mengaku sukses.
export async function tambahKredensialTerjaga<T>(
  providerId: string,
  sesiAsal: string | null,
  panggil: () => Promise<T>,
): Promise<{ dijalankan: true; hasil: T } | { dijalankan: false }> {
  const k = kunciPendingOperasi('tambahKredensial', sesiAsal, providerId);
  if (!mulaiPendingOperasi(k)) return { dijalankan: false };
  try {
    return { dijalankan: true, hasil: await panggil() };
  } finally {
    selesaiPendingOperasi(k);
  }
}

// Sapuan ronde 6 temuan 6/7: ID pool egress yang
// DELETE-nya sedang berjalan sesi kini — opsi select
// pool di semua pintu dinonaktifkan dengannya.
export function useIdsPoolSedangDihapus(): ReadonlySet<string> {
  const { kunci } = usePendingOperasiModul();
  return turunkanIdsPendingOperasi(
    kunci,
    'hapusPool',
    identitasSesiKini(),
  );
}

export function usePendingOperasiModul() {
  const kunci = useSyncExternalStore(
    berlangganan,
    bacaSnapshot,
    bacaSnapshot,
  );
  // Ref sinkron modul: klik kedua ditolak bahkan sebelum
  // render ulang menonaktifkan tombolnya, termasuk dari
  // instance hasil remount.
  return {
    kunci,
    mulai: mulaiPendingOperasi,
    selesai: selesaiPendingOperasi,
    berjalan: pendingOperasiBerjalan,
  };
}
