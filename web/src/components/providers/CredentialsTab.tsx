import React, { useEffect, useState, useMemo, useRef, useId } from 'react';
import type { Provider, Credential, EgressPool, OAuthSession } from '../../types';
import type { api as apiClient } from '../../api/client';
import { Button } from '../common/Button';
import { FormTambahKredensial } from './FormTambahKredensial';
import { KartuSesiOAuth } from './KartuSesiOAuth';
import { PoolKredensialStandar } from './PoolKredensialStandar';
import {
  Plus,
  KeyRound,
  Sliders,
  Layers,
  RotateCcw,
} from 'lucide-react';
import {
  mendukungGoogleOAuth,
  type KnownProviderPreset,
} from './ProviderIcons';
import {
  alasanTargetPoolTidakSah,
  matchPresetForProvider,
  presetGoogleEfektif,
} from './providerMatching';
import { extractAuthTokenFromInput, type PetunjukEkstraksi } from '../../utils/authExtractor';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { galatTanpaPerubahan, pesanGalatMentah } from '../../utils/error';
import { useStatusSalin } from '../../lib/useStatusSalin';
import { usePendingPerId } from '../../lib/usePendingPerId';
import { daftarkanPenjagaKeluarDokumen } from '../../lib/penjagaNavigasi';
import {
  identitasSesiKini,
  dengarkanPerubahanIdentitasSesi,
  useIdentitasSesi,
} from '../../lib/identitasSesi';
import { penerimaRekonsiliasiAktif } from '../../lib/penerimaRekonsiliasiPenyedia';
import {
  catatBaselineKredensial,
  catatBaselineSesiOAuth,
  hapusBaselineEntitasPool,
  perbaruiBaselineEgressEntitasPool,
  perbaruiBaselineEnabledEntitasPool,
} from '../../lib/kesehatanPenyedia';
import {
  umumkanEntitasTerhapus,
  useEntitasTerhapus,
  versiEntitasTerhapus,
} from '../../lib/entitasTerhapus';
import {
  kunciPendingOperasi,
  pendingOperasiBerjalan,
  tambahKredensialTerjaga,
  useIdsPoolSedangDihapus,
  turunkanIdsPendingOperasi,
  usePendingOperasiModul,
} from '../../lib/pendingOperasiModul';
import {
  umumkanGalatKonfigurasi,
  umumkanInvalidasiHasilUji,
  umumkanKonfigurasiAktif,
} from '../../lib/penerimaKonfigurasiPenyedia';
import { kuotaBerjalanModul, type FieldProviderTermutasi, type KeadaanKuotaSesi, type MuatKuotaBerjalan } from './types';

export interface CredentialsTabProps {
  selectedProvider: Provider;
  credentials: Credential[];
  oauthSessions?: OAuthSession[];
  egressPools?: EgressPool[];
  handleToggleKey: (cred: Credential) => void | Promise<void>;
  handleDeleteKey: (cred: Credential) => void | Promise<void>;
  loadProviderDetails: (providerId: string) => Promise<void>;
  // FE-22 (PR-F1, ronde 1 Neon): mutasi kredensial/sesi OAuth di tab
  // ini (buat kunci, toggle sesi, hapus sesi) mengubah hitungan
  // ['providersPoolSummary'] yang dibaca ProviderCard. Induk
  // (Providers.tsx, pemilik queryClient) meneruskan callback ini;
  // opsional agar uji unit tab ini tanpa QueryClientProvider tetap
  // sah. Review 6446646794: dipanggil SEGERA sesudah mutasi API
  // berhasil — invalidasi yang menunggu muat ulang selesai ikut
  // membuang uji konfigurasi baru yang dimulai sesudah muat
  // ulang itu tiba. Review 6447791558: generasi hasil uji
  // diinvalidasi sinkron saat callback dipanggil, lalu refetch
  // invalidasi dan loadProviderDetails berjalan PARALEL
  // (Promise.all) — reload rincian tidak menunggu refetch
  // ringkasan selesai. Galat mutasi yang mungkin mengubah
  // server-side memakai jalur invalidasi + reload yang sama.
  // Review 6445528173: ID provider pemrakarsa ikut diteruskan —
  // penyelesaian mutasi A sesudah operator membuka B wajib
  // menginvalidasi hasil uji A, bukan seleksi saat tiba.
  onMutasiKredensial?: (
    providerId: string,
    idTerhapus?: string,
  ) => void | Promise<void>;
  // Ronde 8 temuan 1/8: strategi terkonfirmasi diterbitkan
  // ke penerima halaman aktif sesi asal lewat registry
  // modul, bukan callback instance halaman pemrakarsa.
  toast: {
    success: (msg: string, title?: string) => void;
    error: (msg: string, title?: string) => void;
    info?: (msg: string, title?: string) => void;
  };
  confirmModal: (opts: {
    title: string;
    message: string;
    confirmText?: string;
    danger?: boolean;
  }) => Promise<boolean>;
  api: typeof apiClient;
  copyWithFeedback: (text: string, message: string, onCopied?: () => void) => Promise<void> | void;
  // Review 6447791558: ID + hanya field termutasi (bukan
  // snapshot objek lama) — penerima menggabung ke state
  // terbaru lalu memuat ulang daftar.
  onUpdateProvider?: (providerId: string, field: FieldProviderTermutasi) => void;
  // B-414: muatan rincian provider GAGAL — daftar kosong berarti
  // belum terukur, bukan "belum ada kredensial". Pemanggil sudah
  // menampilkan QueryError-nya di drawer; tab hanya wajib berhenti
  // mengklaim kosong.
  gagalMuat?: boolean;
  // B-682 (Fase 34): sumber egressPools sedang gagal dimuat
  // (basi atau belum terukur) — ketiga pemilih jalur egress di
  // tab ini menulis SEKETIKA (credentials.setEgressPool), jadi
  // selama sumber pools gagal ketiganya dinonaktifkan, sejajar
  // gerbang B-488 pada modal buat provider.
  poolsTerkunci?: boolean;
  // B-984: kredensial yang sedang ditoggle (PUT berjalan) —
  // diteruskan induk (Providers) yang memiliki handler-nya;
  // tombol alihkan kredensial itu nonaktif selama pending,
  // mengikuti pola isToggling ProviderCard.
  togglingKeyIds?: ReadonlySet<string>;
  // B-1072 (Putaran #20 K-02): kredensial yang sedang dihapus
  // (konfirmasi/DELETE berjalan) — diteruskan induk (Providers)
  // yang memiliki handler-nya; tombol Hapus kredensial itu
  // nonaktif selama pending, mengikuti pola togglingKeyIds.
  deletingKeyIds?: ReadonlySet<string>;
  // Sapuan ronde 4 temuan 3: penyedia induk sedang
  // dihapus — aksi tulis tab ini nonaktif selama pending.
  deletingProviderIds?: ReadonlySet<string>;
  // B-1236 (Putaran #27): laporan keadaan kotor form kunci inline
  // ke induk (Providers) — sejajar onKotorChange SettingsTab
  // (B-1053); drawer yang menaungi tab ini memakai laporan ini
  // untuk penjaga tutup + pindah tabnya, karena tab ini tidak
  // memiliki kendali tutup/pindah sendiri dan pindah tab
  // meng-unmount-nya.
  onKotorChange?: (kotor: boolean) => void;
  // Sapuan CodeRabbit PR #282 (review 6444390123): kuota per sesi
  // milik halaman Providers, diteruskan sebagai props — hasil
  // muat kuota (termasuk yang selesai sesudah tab ini unmount
  // karena pindah tab/provider atau laci ditutup) disampaikan
  // ke sesi pemrakarsa dan pulih saat operator kembali, bukan
  // hilang bersama state lokal tab. Opsional agar uji unit tab
  // ini tanpa induk halaman tetap sah (fallback state lokal).
  kuotaPerSesi?: Record<string, KeadaanKuotaSesi>;
  setKuotaPerSesi?: React.Dispatch<
    React.SetStateAction<Record<string, KeadaanKuotaSesi>>
  >;
  // Review 6446646794: generasi kuota per sesi milik pemilik
  // kuotaPerSesi (halaman), bukan ref lokal instance tab ini —
  // muat kuota yang dimulai instance lama (sebelum unmount)
  // wajib dibuang oleh invalidasi dari instance baru, dan itu
  // hanya terjadi bila keduanya membaca generasi yang sama.
  // Opsional: fallback ref lokal untuk uji unit tanpa induk.
  generasiKuotaRef?: React.RefObject<Map<string, number>>;
  // Review 6451829319: epoch reload rincian per provider milik
  // halaman — reload rincian (termasuk buka ulang laci)
  // menaikkannya, dan muat kuota yang dimulai sebelum reload
  // itu dibuang penyelesaiannya agar galat pra-reload (mis.
  // token lama sebelum refresh di konsol lain) tidak terbit
  // sesudah laci dibuka lagi. Opsional: fallback ref lokal.
  epochReloadKuotaRef?: React.RefObject<Map<string, number>>;
  // Review 6453040817: registri muat kuota berjalan milik
  // halaman (token generasi:epoch + promise selesai) —
  // muat epoch/generasi baru yang dimulai selagi muat lama
  // berjalan menahan fetch-nya sampai muat lama selesai lalu
  // fetch segar, karena dedup backend (cache.klaim) menyajikan
  // hasil fetch lama yang sama ke request baru walau signal
  // frontend-nya terpisah. Opsional: fallback ref lokal.
  kuotaBerjalanRef?: React.RefObject<Map<string, MuatKuotaBerjalan>>;
}

// Review 6458630649: pemilik tulis jalur egress per kredensial
// hidup di registry modul, bukan ref instance tab. Pilihan yang
// diantre selama reload pasca-PUT dicatat instance terpasang;
// bila operator pindah tab lalu kembali (remount) dan menyimpan
// pilihan berbeda sebelum rekonsiliasi lama selesai, antrean
// instance lama tidak boleh mengeluarkan PUT-nya dan menimpa
// pilihan yang lebih baru (server memperbarui per credential ID
// tanpa cek versi). Satu rantai per kredensial lintas remount:
// setiap pilihan dari instance mana pun menaikkan generasi dan
// menimpa pilihanTerakhir, rantai yang berjalan hanya menerbitkan
// PUT untuk generasi terbaru — antrean generasi lama gugur
// sebelum commit, pilihan terbaru yang dilanjutkan.
// Review 6462316853: satu pilihan operator beserta konteks
// penerimaannya. `terlihat` adalah assignment yang tampil di
// selector PEMRAKARSA saat operator memilih (review
// 6464864035: diteruskan pemanggil dari barisnya sendiri —
// selector OAuth mencatat assignment sesi yang ditampilkannya,
// selector standar mencatat assignment baris kredensialnya;
// daftar kredensial dan sesi dimuat terpisah, jadi mengambil
// nilai terlihat dari daftar lain bisa mencatat assignment
// lebih lama dari yang operator lihat dan menolak perubahan
// sah sebagai konflik). Undefined bila pemrakarsa tidak
// mengetahui assignment tampilnya. `antreBerisiko` menandai
// pilihan yang tidak langsung
// terkirim melainkan tertunda di belakang rekonsiliasi/
// verifikasi rantai berjalan, atau diterima instance hasil
// remount selagi rantai instance lain berjalan — pilihan
// seperti itu wajib dicek terhadap assignment server kini
// sebelum PUT-nya diterbitkan (lihat handleUpdateAccountEgress),
// karena konsol lain bisa menyimpan assignment lebih baru
// selagi pilihan ini mengantre.
interface PilihanEgress {
  target: string | null;
  terlihat: string | null | undefined;
  antreBerisiko: boolean;
  instancePenerima: string;
  sudahDicekKonflik: boolean;
  // Ronde 7 temuan 5: potret versi penghapusan
  // terkonfirmasi (kredensial/penyedia/sesi pemilik/
  // pool target) saat pilihan diterima — dispatch
  // sesudah DELETE salah satunya selesai + kuncinya
  // lepas dibatalkan perbandingan versi ini, bukan
  // hanya penjaga DELETE-sedang-berjalan.
  versiHapus: string;
}
interface RantaiEgressKredensial {
  generasi: number;
  pilihanTerakhir: string | null;
  pilihan: PilihanEgress;
  berjalan: boolean;
  // Fase rantai kini: pilihan yang diterima selagi fase
  // rekonsiliasi/verifikasi adalah pilihan tertunda berisiko
  // (di atas); pilihan sesama instance selagi PUT terbang
  // adalah serialisasi cepat biasa B-1045.
  fase: 'put' | 'rekonsiliasi' | 'verifikasi';
  // Review 6462316853: identitas sesi pemrakarsa rantai.
  // Pilihan belum terkirim hanya boleh diterbitkan di bawah
  // sesi yang sama; pergantian/berakhirnya sesi membatalkan
  // rantai ini (pendengar modul di bawah) agar PUT antrean
  // tidak terbit memakai cookie/CSRF sesi penerus.
  sesiPemrakarsa: string | null;
  dibatalkanSesi: boolean;
  instancePemilik: string;
  // Review 6462316853: callback rekonsiliasi instance
  // TERBARU yang menerima pilihan (pemilik maupun penerima
  // hasil remount) — rantai memakai callback ini, bukan
  // closure instance halaman lama pemilik rantai, agar
  // halaman yang kini tampil yang disegarkan assignment-nya.
  rekonsiliasiTerakhir: ((provId: string) => Promise<void>) | null;
  // Sapuan review 6462316853: callback instance-lama lain di
  // rantai ini ikut diperbarui instance penerima terbaru —
  // invalidasi kuota menyentuh state/ref kuota milik halaman
  // penerima, bukan halaman lama pemilik rantai. (t/toast
  // tidak perlu: t membaca singleton bahasa aktif dan toast
  // konteks global, keduanya tidak basi oleh remount.)
  invalidasiKuotaTerakhir: ((sessionId: string) => void) | null;
  sesiPemilikId: string | null;
  // Generasi rantai saat rekonsiliasi loop terakhir dimulai:
  // pilihan penerima yang tiba sesudahnya (generasi lebih
  // besar) belum tercakup rekonsiliasi itu dan wajib
  // direkonsiliasi callback penerima di finally sebelum
  // pending penerima dilepas.
  generasiRekonsiliasiTerakhir: number;
  // Rantai sedang menutup (finally menjalankan rekonsiliasi
  // penerima): pilihan baru tidak bergabung ke rantai ini,
  // melainkan membuka rantai berikutnya yang menunggu rantai
  // ini benar-benar selesai (serialisasi satu penulis tetap).
  menutup: boolean;
  selesai: Promise<void>;
  tandaiSelesai: () => void;
  tungguSebelumnya: Promise<void> | null;
  // Review 6464864035: rantai pendahulu yang ditunggu rantai
  // penerus ini (pergantian sesi maupun penutupan biasa).
  // Runner penerus membaca hasil tulis terakhir pendahulu
  // darinya SESUDAH penahanan lepas — PUT pendahulu bisa
  // masih terbang saat penerus dibuat, jadi nilainya belum
  // ada pada saat pembuatan. Referensi dilepas sesudah
  // disalin ke targetTerkirimTerakhir di bawah.
  rantaiSebelumnya: RantaiEgressKredensial | null;
  // Target PUT terakhir yang rantai ini (atau pendahulu yang
  // ditunggunya) sendiri terbitkan: assignment server yang
  // sama dengannya adalah hasil tulis rantai itu, bukan
  // perubahan konsol lain, jadi bukan konflik bagi pilihan
  // tertunda berikutnya. Hidup di objek rantai (bukan
  // variabel lokal runner) agar rantai penerus mewarisinya —
  // tanpa itu PUT pendahulu yang menyimpan pool B selagi
  // penerus menunggu terbaca penerus sebagai konflik konsol
  // lain dan pilihan penerusnya dibuang.
  targetTerkirimTerakhir: string | null | undefined;
  // Review 6464864035: PUT rantai ini sedang terbang —
  // rantai penerus yang dibuat selagi itu mencatatnya,
  // karena hasil PUT yang mendarat selagi penerus menunggu
  // adalah pembanding yang dikenal penerus (temuan 2),
  // berbeda dari assignment yang BARU berubah menjadi
  // target PUT lama yang sudah lama selesai selagi penerus
  // menunggu: itu perubahan konsol lain sungguhan (9574
  // review 6463615657) dan tetap konflik.
  putSedangTerbang: boolean;
  // Penerus ini dibuat selagi PUT pendahulu (atau PUT yang
  // ditunggu pendahulu) masih terbang.
  menungguHasilPendahuluTerbang: boolean;
  // Review 6466024730: tidak ada snapshot GET assignment
  // saat penerus dibuat. GET yang baru dimulai saat pilihan
  // diterima bisa dibaca server SESUDAH assignment berubah,
  // jadi kesamaannya dengan target PUT pendahulu yang sudah
  // selesai tidak membuktikan target itu sudah tersimpan
  // saat operator memilih — konsol lain yang menyimpan
  // nilai yang sama selagi penerus menunggu akan terbaca
  // sebagai hasil pendahulu dan tertimpa PUT penerus.
  // Hasil pendahulu yang sudah selesai hanya dikenal
  // penerus dari pengamatan yang sudah ada saat pilihan
  // diterima: nilai terlihat selector pemrakarsa
  // (pilihan.terlihat). PUT pendahulu yang benar-benar
  // masih terbang saat penerus dibuat tetap diwariskan
  // lewat menungguHasilPendahuluTerbang di atas, karena
  // hasil yang mendarat selagi penerus menunggu memang
  // hasil tulis rantai itu sendiri.
  // Review 6460980223: pendengar penyelesaian dari instance
  // yang menerima pilihan antrean selagi rantai instance lain
  // berjalan — instance penerima menandai pending-nya sendiri
  // (aria-busy selector-nya), dan finally rantai pemilik
  // memanggil pendengar ini agar tanda itu lepas tepat saat
  // rantai terakhir selesai, bukan menempel selamanya.
  pendengarSelesai: Set<() => void>;
  // Review 6463615657: pelepas pending instance pemilik
  // runner rantai ini, terikat identitas rantai ini sendiri.
  // Pending satu kredensial bisa dimiliki dua rantai sekaligus
  // di instance yang sama (rantai lama menutup, rantai penerus
  // menunggu/PUT) — cleanup rantai lama hanya melepas
  // kepemilikannya sendiri, bukan tanda pending penerusnya.
  // Pendengar sesi memanggil pelepas ini agar pending pemilik
  // ikut lepas seketika saat rantai dibatalkan pergantian
  // sesi, sama seperti pending penerima lewat pendengarSelesai.
  lepasPendingPemilik: (() => void) | null;
}

// Review 6466024730: identitas sesi kini dibaca langsung
// dari server lewat endpoint /me yang sama dengan yang
// dipakai AuthContext (api.auth.me; bentuk responsnya
// principal terbungkus atau datar, identitasnya
// session_id ?? session.id — persis ekstraksi AuthContext).
// Registri identitas dalam dokumen hanya mengetahui
// pergantian sesi yang diamati dokumen ini; login di tab
// lain mengganti cookie tanpa dokumen asal mengetahuinya,
// jadi kerja tertunda yang akan terbit wajib memeriksa
// identitas ke server, bukan hanya registri lokal.
//
// Review 6467147286: hasil preflight tiga arah, bukan
// boolean. Kegagalan baca identitas yang transien (gangguan
// jaringan, 5xx, respons tak terbaca — sesi sebenarnya
// mungkin tetap sama) tidak boleh diperlakukan seperti sesi
// pengganti terkonfirmasi: kerja tertunda tetap tidak
// diterbitkan (fail-closed), tetapi operator pemrakarsa
// diberi pemberitahuan galat yang bisa dicoba ulang, bukan
// pilihannya hilang senyap. Hanya identitas terbaca yang
// berbeda — atau 401, jawaban server yang pasti bahwa sesi
// itu sudah tidak berlaku (pola AuthContext: hanya 401
// berarti sesi benar-benar mati) — yang membatalkan senyap
// tanpa pemberitahuan di sesi pengganti. Bacaan /me-nya
// ber-signal agar melewati dedup request.ts: promise /me
// yang mulai sebelum sesi berganti di tab lain tidak boleh
// meloloskan kerja antrean sesi lama.
type ResponsMeSesi = {
  principal?: { session_id?: string; session?: { id?: string } };
  session_id?: string;
  session?: { id?: string };
};
type HasilPreflightSesi = 'sama' | 'berbeda' | 'gagal';
const periksaSesiPemrakarsaDiServer = async (
  api: typeof apiClient,
  sesiPemrakarsa: string | null,
): Promise<HasilPreflightSesi> => {
  try {
    const res = (await api.auth.me(
      new AbortController().signal,
    )) as unknown as ResponsMeSesi | null;
    const principal = res?.principal ?? res;
    const identitasServer =
      principal?.session_id ?? principal?.session?.id ?? null;
    if (identitasServer === sesiPemrakarsa) return 'sama';
    // Identitas pemrakarsa diketahui tetapi respons /me tidak
    // membawa identitas terbaca: belum terverifikasi, bukan
    // terbukti berganti — operator diberi tahu dan bisa
    // mencoba lagi sesudah revalidasi.
    if (identitasServer === null) return 'gagal';
    return 'berbeda';
  } catch (err: unknown) {
    const status =
      typeof err === 'object' && err !== null && 'status' in err
        ? (err as Record<string, unknown>).status
        : undefined;
    // 401 adalah kepastian sesi pemrakarsa sudah tidak
    // berlaku (berakhir/diganti tanpa sesi pengganti yang
    // terbaca) — batal senyap seperti sesi berbeda. Galat
    // lain (jaringan, timeout, 5xx) adalah kegagalan
    // verifikasi transien: fail-closed dengan pemberitahuan.
    return status === 401 ? 'berbeda' : 'gagal';
  }
};

const rantaiEgressPerKredensial = new Map<string, RantaiEgressKredensial>();
// Review 6463615657: semua rantai yang masih hidup, termasuk
// rantai lama yang entri registry-nya sudah digantikan rantai
// penerus selagi ia menutup. Pendengar sesi dan penjaga
// keluar-dokumen menilai himpunan ini, bukan hanya kepala
// registry per kredensial — rantai lama yang tertutup
// penerusnya tetap wajib dibatalkan pergantian sesi dan
// tidak boleh mengumumkan hasil di sesi penerus.
const rantaiEgressHidup = new Set<RantaiEgressKredensial>();

// Ronde 17 temuan 13: kepemilikan pending egress tingkat
// modul per sesi+kredensial — instance hasil remount
// membaca namespace bernama yang sama dan cleanup rantai
// lama tidak mematikan indikator rantai penerus.
const pemilikPendingEgressModul = new Map<
  string,
  Set<RantaiEgressKredensial>
>();

// Review 6460980223: pilihan yang diterima operator tidak
// boleh hanya hidup di registry modul tanpa jejak — muat
// ulang/tutup tab sebelum rekonsiliasi melepas antrean
// menghilangkan pilihan yang belum terkirim tanpa pernah
// mencapai server. Selama sekurang-kurangnya satu rantai
// hidup di registry (PUT terbang, antrean menunggu
// rekonsiliasi, atau verifikasi assignment berjalan —
// semuanya belum terkonfirmasi server), keluar dokumen
// ditahan penjaga beforeunload; navigasi internal SPA tidak
// ditahan karena rantai modul tetap berjalan sesudah tab
// unmount. Penjaga dipasang/dilepas mengikuti isi registry,
// bukan umur instance mana pun.
let lepasPenjagaEgress: (() => void) | null = null;
const segarkanPenjagaEgress = () => {
  if (rantaiEgressHidup.size > 0 && lepasPenjagaEgress === null) {
    // Review 6463615657: rantai yang dibatalkan pergantian
    // sesi tetap hidup di registry sampai kerja terbangnya
    // selesai (serialisasi pilihan sesi penerus), tetapi
    // pilihan belum terkirimnya sudah dibuang — keluar
    // dokumen tidak lagi ditahan karenanya, sama seperti
    // perilaku ronde sebelumnya. Rantai penerus yang belum
    // dibatalkan tetap menahan.
    lepasPenjagaEgress = daftarkanPenjagaKeluarDokumen(() =>
      [...rantaiEgressHidup].some((rantai) => !rantai.dibatalkanSesi),
    );
  } else if (rantaiEgressHidup.size === 0 && lepasPenjagaEgress !== null) {
    lepasPenjagaEgress();
    lepasPenjagaEgress = null;
  }
};

// Review 6462316853: sesi pemrakarsa berakhir/berganti di
// dokumen yang sama (logout lalu login lagi sebelum
// rekonsiliasi melepas antrean) — pilihan belum terkirim
// milik sesi lama dibuang di sini: rantai ditandai batal
// (loop pemilik memeriksa tanda itu sesudah setiap await dan
// berhenti tanpa menerbitkan PUT berikutnya, tanpa toast
// sukses/gagal palsu, dan tanpa rekonsiliasi di bawah sesi
// penerus) dan pending pemilik/penerima antrean dilepas
// sekarang juga. PUT yang sudah terbang sebelum sesi
// berakhir tidak bisa ditarik — ia terbit di bawah sesi
// pemrakarsanya sendiri; yang dicegah adalah penerbitan
// pilihan antrean sesudahnya di bawah sesi penerus yang
// tidak pernah memilihnya.
// Review 6463615657: entri registry TIDAK dilepas di sini.
// Menghapusnya sebelum PUT lama selesai membuat pilihan
// sesi penerus atas kredensial yang sama tidak menemukan
// rantai lama dan menerbitkan PUT-nya bersamaan — PUT lama
// yang tiba terakhir menyimpan pool lama walau toast sukses
// sesi penerus sudah tampil. Entri bertahan sampai finally
// rantai lama (penghapusan beridentitas rantai di sana);
// pilihan sesi penerus masuk cabang pergantian sesi dan
// menunggu selesai rantai lama sebelum PUT-nya. Semua
// rantai hidup dinilai, termasuk yang kepala registry-nya
// sudah digantikan penerus selagi menutup.
dengarkanPerubahanIdentitasSesi((identitasBaru) => {
  let adaDibatalkan = false;
  for (const rantai of [...rantaiEgressHidup]) {
    if (rantai.sesiPemrakarsa === identitasBaru) continue;
    rantai.dibatalkanSesi = true;
    rantai.lepasPendingPemilik?.();
    for (const pendengar of rantai.pendengarSelesai) pendengar();
    rantai.pendengarSelesai.clear();
    adaDibatalkan = true;
  }
  if (adaDibatalkan) segarkanPenjagaEgress();
});

export const CredentialsTab: React.FC<CredentialsTabProps> = ({
  selectedProvider,
  credentials,
  oauthSessions = [],
  egressPools = [],
  handleToggleKey,
  handleDeleteKey,
  loadProviderDetails,
  onMutasiKredensial,
  toast,
  confirmModal,
  api,
  copyWithFeedback,
  onUpdateProvider,
  gagalMuat = false,
  poolsTerkunci = false,
  // B-984: kredensial yang sedang ditoggle oleh induk (Providers)
  // — tombol alihkan kredensial itu nonaktif selama PUT berjalan.
  togglingKeyIds = new Set<string>(),
  // B-1072 (Putaran #20 K-02): kredensial yang sedang dihapus
  // oleh induk (Providers) — tombol Hapus kredensial itu
  // nonaktif selama DELETE berjalan.
  deletingKeyIds = new Set<string>(),
  deletingProviderIds = new Set<string>(),
  // B-1236: pelapor keadaan kotor form kunci inline ke induk.
  onKotorChange,
  kuotaPerSesi: kuotaPerSesiProp,
  setKuotaPerSesi: setKuotaPerSesiProp,
  generasiKuotaRef: generasiKuotaRefProp,
  epochReloadKuotaRef: epochReloadKuotaRefProp,
  kuotaBerjalanRef: kuotaBerjalanRefProp,
}) => {
  const { t } = useBahasa();
  const [isAddingKeyInline, setIsAddingKeyInline] = useState(false);
  // Ronde 11 temuan 3: jenis form ditangkap saat dibuka
  // — rincian OAuth yang tiba belakangan tidak mengganti
  // kontrol yang terlihat/metode dispatch di tengah
  // ketikan; perubahan jenis menahan submit sampai form
  // dibuka ulang. Pemilik penyedia ikut ditangkap
  // (sapuan: draf tidak terkirim ke penyedia lain).
  const [modeDrafOAuth, setModeDrafOAuth] = useState(false);
  const [pemilikDrafId, setPemilikDrafId] = useState<string | null>(null);
  const [inlineAuthTab, setInlineAuthTab] = useState<'apikey' | 'authlogin'>('apikey');
  const [newKeyForm, setNewKeyForm] = useState({ api_key: '' });
  // PR-I3 (temuan Blacksmith #2): label bawaan belum-tersentuh
  // adalah deskriptor kunci (null-state edit) — ganti bahasa saat
  // form terbuka mengubah label bawaan tampil & tersimpan; edit
  // manual dipertahankan apa adanya.
  const [labelEdit, setLabelEdit] = useState<string | null>(null);
  const [labelBawaan, setLabelBawaan] = useState<{ kunci: KunciBahasa; nomor?: number }>({
    kunci: 'penyedia.namaBawaanKunciUtama',
  });
  const labelBawaanTeks = t(labelBawaan.kunci, { nomor: labelBawaan.nomor ?? '' });
  const labelTampil = labelEdit ?? labelBawaanTeks;
  const [authFallbackInput, setAuthFallbackInput] = useState('');
  const [authExtractedToken, setAuthExtractedToken] = useState('');
  const [authExtractionHint, setAuthExtractionHint] = useState<PetunjukEkstraksi | null>(null);
  const [inlineEgressPoolId, setInlineEgressPoolId] = useState<string>('');
  // Ronde 12 temuan 4 (sapuan): pool pilihan yang
  // DELETE-nya terkonfirmasi tidak dikosongkan diam-diam
  // — pilihan yatim tetap terlihat + submit tertahan
  // sampai operator memilih pengganti eksplisit.
  const [poolInlineTerhapusIds, setPoolInlineTerhapusIds] =
    useState<ReadonlySet<string>>(new Set());
  useEntitasTerhapus('poolEgress', (id) => {
    setPoolInlineTerhapusIds((prev) =>
      prev.has(id) ? prev : new Set(prev).add(id),
    );
  });
  const [showNewKeySecret, setShowNewKeySecret] = useState(false);
  // B-946: galat secret/token wajib tampil inline terasosiasi ke
  // field-nya (GalatField pola B-812); toast dipertahankan (B-926).
  const [galatSecret, setGalatSecret] = useState(false);
  // Ronde 12 temuan 11: galat secret kosong milik tab
  // saat submit — berpindah tab membersihkannya agar
  // tidak menandai tab lain yang sudah valid. Sinkronisasi
  // token saat textarea diedit (B-1727) tidak diubah.
  useEffect(() => {
    setGalatSecret(false);
  }, [inlineAuthTab]);
  const [isSavingKey, setIsSavingKey] = useState(false);
  const [copiedTokenId, tandaiTersalinToken] = useStatusSalin<string | null>(null);
  const [isUpdatingStrategy, setIsUpdatingStrategy] = useState(false);
  // CodeRabbit PR #282: refresh OAuth pending per ID sesi.
  // Sapuan ronde 4 temuan 4: refresh token adalah operasi
  // berbahaya (rotasi token) — pending-nya registry MODUL
  // terikat sesi asal + penyedia + sesi OAuth, agar
  // remount tab/halaman tidak meloloskan refresh kedua
  // selagi refresh pertama berjalan.
  const refreshingOAuth = usePendingOperasiModul();
  const refreshingOAuthIds = turunkanIdsPendingOperasi(
    refreshingOAuth.kunci,
    'refreshOAuth',
    identitasSesiKini(),
    selectedProvider.id,
  );
  // Review Blacksmith PR h-black01#1 ronde 5 temuan 6:
  // sesi OAuth yang DELETE-nya berjalan diturunkan dari
  // registry pending modul — pindah tab meng-unmount tab
  // ini dan ref/state lokalnya hilang, sehingga refresh
  // token sesi yang sedang dihapus lolos dari instance
  // baru. Ref lokal di bawah tetap penjaga konfirmasi
  // tunggal instance ini.
  const deletingSessionIds = turunkanIdsPendingOperasi(
    refreshingOAuth.kunci,
    'hapusSesiOAuth',
    identitasSesiKini(),
    selectedProvider.id,
  );
  // Ronde 8 temuan 8: PUT strategi penyedia ini yang
  // masih berjalan (instance mana pun) menonaktifkan
  // kedua tombol strategi — pindah tab meng-unmount tab
  // ini dan indikator lokalnya hilang, registry tidak.
  const strategiBerjalanRegistry = refreshingOAuth.kunci.has(
    kunciPendingOperasi(
      'simpanStrategiKredensial',
      identitasSesiKini(),
      selectedProvider.id,
    ),
  );
  // Ronde 8 temuan 10: POST tambah kredensial penyedia
  // ini dari pintu mana pun yang masih berjalan menahan
  // submit form inline berikutnya — statusnya diturunkan
  // dari registry yang sama agar tombol nonaktif +
  // alasannya terlihat, draf penerus tetap bisa disunting.
  const tambahKredensialTertahan = refreshingOAuth.kunci.has(
    kunciPendingOperasi(
      'tambahKredensial',
      identitasSesiKini(),
      selectedProvider.id,
    ),
  );
  const penyediaSedangDihapus = () =>
    deletingProviderIds.has(selectedProvider.id) ||
    pendingOperasiBerjalan(
      kunciPendingOperasi(
        'hapusPenyedia',
        identitasSesiKini(),
        selectedProvider.id,
      ),
    );
  const sesiSedangDihapus = (sessionId: string) =>
    deletingSessionIdRef.current === sessionId ||
    pendingOperasiBerjalan(
      kunciPendingOperasi(
        'hapusSesiOAuth',
        identitasSesiKini(),
        selectedProvider.id,
        sessionId,
      ),
    );
  // B-1045 (Putaran #19 K-04) + CodeRabbit PR #282: pending PUT
  // jalur egress per target (kredensial/sesi), dilacak per ID —
  // aria-busy target A tidak hilang saat rantai target B mulai.
  // Penjaga balapan rantainya ref di bawah.
  const egressPending = usePendingPerId('egressKredensial');
  // Review 6463615657: kepemilikan pending egress per
  // kredensial di instance ini diikat identitas rantai,
  // bukan sekadar ID kredensial. Rantai lama yang menutup
  // dan rantai penerus yang menunggu/PUT atas kredensial
  // yang sama sama-sama menandai pending selector instance
  // ini; cleanup rantai lama (finally/pendengar sesi) hanya
  // melepas kepemilikannya sendiri — aria-busy tidak boleh
  // mati selagi PUT penerus masih berjalan, untuk selector
  // OAuth maupun kredensial standar (keduanya membaca
  // egressPendingIds yang sama).
  const mulaiPendingEgress = (
    credId: string,
    rantai: RantaiEgressKredensial,
  ) => {
    const kunci = JSON.stringify([rantai.sesiPemrakarsa, credId]);
    let pemilik = pemilikPendingEgressModul.get(kunci);
    if (!pemilik) {
      pemilik = new Set();
      pemilikPendingEgressModul.set(kunci, pemilik);
    }
    pemilik.add(rantai);
    egressPending.mulai(credId);
  };
  const selesaiPendingEgress = (
    credId: string,
    rantai: RantaiEgressKredensial,
  ) => {
    const kunci = JSON.stringify([rantai.sesiPemrakarsa, credId]);
    const pemilik = pemilikPendingEgressModul.get(kunci);
    if (pemilik) {
      pemilik.delete(rantai);
      if (pemilik.size > 0) return;
      pemilikPendingEgressModul.delete(kunci);
    }
    egressPending.selesai(credId);
  };
  // Review 6462316853: identitas instance tab ini per mount —
  // rantai egress registry modul membedakan pemilik rantai
  // dari instance penerima hasil remount lewat identitas ini
  // (pilihan penerima antre berisiko + rekonsiliasi penerima).
  const instanceTabId = useId();
  // B-1045: rantai serial per target — PUT yang sedang berjalan per
  // credId + pilihan TERAKHIR yang diminta operator untuk target
  // itu. Penggantian cepat tidak menerbitkan PUT balapan: pilihan
  // terakhir dikirim sesudah PUT berjalan selesai, sehingga yang
  // menang di server selalu pilihan terakhir operator (bukan
  // respons yang kebetulan tiba belakangan). Review 6458630649:
  // rantai itu kini registry modul rantaiEgressPerKredensial di
  // atas (satu pemilik tulis lintas remount), bukan ref instance.
  // Ronde 8 temuan 8: penjaga strategi hidup di registry
  // pending modul (simpanStrategiKredensial), bukan ref
  // instance ini — lihat strategiBerjalanRegistry.
  // (refresh OAuth kini dijaga ref Set di dalam refreshingOAuth.)
  // Review 6452445830: guard muat kuota terikat token
  // generasi:epoch muat pemiliknya, bukan sekadar ID sesi —
  // epoch reload/generasi invalidasi yang membersihkan bendera
  // memuat tampil mengaktifkan lagi tombolnya, jadi klik
  // berikutnya wajib benar-benar memuat (bukan no-op oleh guard
  // muat lama), dan finally muat lama tidak boleh menghapus
  // guard muat penggantinya. Review 6453040817: registri ini
  // milik halaman bila diteruskan (fallback lokal di bawah,
  // sesudah kuotaPerSesi/generasi/epoch) dan entri-nya membawa
  // promise selesai muat pemiliknya untuk penahanan fetch
  // epoch baru (lihat handleMuatKuota).
  // B-984 + CodeRabbit PR #282: sesi OAuth yang sedang dialihkan
  // (PUT berjalan) dilacak per ID — tombol Siaga/Aktifkan sesi itu
  // nonaktif selama pending, toggle sesi lain tidak
  // mengaktifkannya lagi.
  const togglingSession = usePendingPerId('toggleSesiOAuth');
  // B-1072 (Putaran #20 K-02): sesi OAuth yang sedang dihapus —
  // pola B-1050: ref sinkron menahan klik kedua bahkan sebelum
  // render ulang; state-nya menonaktifkan tombol Hapus sesi.
  const deletingSessionIdRef = useRef<string | null>(null);
  // B-967: detak waktu kini agar lencana kedaluwarsa sesi/token OAuth
  // dinilai ulang dalam sesi panjang (tab ini tidak memolling data).
  // Interval 60 dtk mengikuti APIKeyCard (B-925) — permukaan lencana
  // kedaluwarsa yang sama: teks kedaluwarsa beresolusi menit dengan
  // ambang "segera" 15 menit, jadi detak semenit menjamin status
  // berbalik paling lambat ±1 menit sesudah batas dilewati.
  const [sekarang, setSekarang] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setSekarang(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  // Kuota per sesi OAuth: diambil SESUAI PERMINTAAN per sesi (klik tombol
  // Kuota), tidak pernah otomatis untuk semua sesi saat tab dibuka —
  // sesuai desain backend dan agar upstream tidak dibebani.
  // Sapuan review 6444390123: state-nya milik halaman (props di
  // atas) agar awet lintas unmount tab ini; state lokal di sini
  // hanya fallback uji unit tanpa induk halaman. Setter halaman
  // tetap sah dipanggil dari closure tab yang sudah unmount —
  // penyelesaian muat kuota mendarat di sesi pemrakarsanya.
  const [kuotaPerSesiLokal, setKuotaPerSesiLokal] = useState<
    Record<string, KeadaanKuotaSesi>
  >({});
  const kuotaPerSesi = kuotaPerSesiProp ?? kuotaPerSesiLokal;
  const setKuotaPerSesi = setKuotaPerSesiProp ?? setKuotaPerSesiLokal;
  // Sapuan review 6445528173: panel kuota awet di halaman tidak
  // boleh basi melewati mutasi sesinya sendiri — refresh token
  // (panel galat token lama), hapus sesi, dan ganti jalur egress
  // kredensial sesi (panel galat jalur lama) menginvalidasi
  // entri + menaikkan generasi sesi agar muat kuota yang sedang
  // berjalan tidak menghidupkan panel lama sesudahnya. Toggle
  // sesi TIDAK menginvalidasi: kuota adalah data akun berlabel
  // waktu ambil (diambil_pada di panel), bukan klaim sesi aktif.
  const generasiKuotaRefLokal = useRef<Map<string, number>>(new Map());
  const generasiKuotaRef = generasiKuotaRefProp ?? generasiKuotaRefLokal;
  const epochReloadKuotaRefLokal = useRef<Map<string, number>>(new Map());
  const epochReloadKuotaRef =
    epochReloadKuotaRefProp ?? epochReloadKuotaRefLokal;
  const kuotaBerjalanRefLokal = useRef<Map<string, MuatKuotaBerjalan>>(
    kuotaBerjalanModul,
  );
  const kuotaBerjalanRef = kuotaBerjalanRefProp ?? kuotaBerjalanRefLokal;
  const invalidasiKuotaSesiSendiri = (sessionId: string) => {
    generasiKuotaRef.current.set(
      sessionId,
      (generasiKuotaRef.current.get(sessionId) ?? 0) + 1,
    );
    setKuotaPerSesi((prev) => {
      if (!(sessionId in prev)) return prev;
      const berikut = { ...prev };
      delete berikut[sessionId];
      return berikut;
    });
  };
  // Review 6447791558: invalidasi global dimulai segera
  // (generasi hasil uji naik sinkron di dalam callback) dan
  // reload rincian berjalan paralel dengannya — bukan sesudah
  // refetch invalidasi selesai.
  const invalidasiDanMuatUlangSendiri = async (
    provId: string,
    idTerhapus?: string,
  ) => {
    await Promise.all([
      idTerhapus
        ? onMutasiKredensial?.(provId, idTerhapus)
        : onMutasiKredensial?.(provId),
      loadProviderDetails(provId),
    ]);
  };
  // Review Blacksmith PR h-black01#1 ronde 2 temuan 2:
  // registrasi penerima rekonsiliasi milik halaman
  // Providers (pemilik state rincian + kuota), BUKAN tab
  // ini — pindah tab Model/Pengaturan tidak lagi melepas
  // penerima, dan halaman baru yang langsung membuka tab
  // Model tetap menerima penyelesaian mutasi lama.
  // Pembungkus penyelesaian di bawah mencari penerima
  // halaman yang kini tampil; tanpa penerima (uji unit
  // tab tanpa halaman, penyedia lain yang terpilih)
  // perilaku instance ini yang berjalan.
  //
  // Review ronde 2 temuan 4: pencarian penerima + invalidasi
  // kuota terikat identitas sesi saat operasi DIMULAI
  // (sesiAsal), bukan sesi yang kebetulan aktif saat
  // penyelesaian tiba. Penyelesaian operasi sesi lama
  // sesudah operator keluar-masuk kembali tidak boleh
  // menghapus snapshot/generasi kuota sesi penerus lewat
  // penerima barunya; invalidasi PUT yang sudah dicoba
  // tetapi pilihan lanjutannya batal DALAM sesi yang sama
  // tetap berjalan (identitas kini == sesiAsal).
  const invalidasiKuotaSesi = (
    sessionId: string,
    sesiAsal: string | null,
    provId: string,
  ) => {
    if (identitasSesiKini() !== sesiAsal) return;
    const penerima = penerimaRekonsiliasiAktif(sesiAsal, provId);
    if (penerima) {
      penerima.invalidasiKuota(sessionId);
      return;
    }
    invalidasiKuotaSesiSendiri(sessionId);
  };
  const invalidasiDanMuatUlang = async (
    provId: string,
    sesiAsal: string | null,
    // Sapuan ronde 4 temuan 1: sesi OAuth yang DELETE-nya
    // terkonfirmasi sukses dibuang penerima dari cache
    // ringkasan sebelum GET konfirmasi.
    idTerhapus?: string,
  ) => {
    // Ronde 10 temuan 5: penyelesaian sesi lama tidak
    // merekonsiliasi sesi pengganti lewat fallback.
    if (identitasSesiKini() !== sesiAsal) return;
    // Sapuan temuan 3: invalidasi hasil uji tingkat
    // halaman sesi asal juga bila drawer penyedia ini
    // tidak terbuka di halaman aktif.
    umumkanInvalidasiHasilUji(sesiAsal, provId);
    const penerima = penerimaRekonsiliasiAktif(sesiAsal, provId);
    if (penerima) {
      await penerima.rekonsiliasi(provId, idTerhapus);
      return;
    }
    await invalidasiDanMuatUlangSendiri(provId, idTerhapus);
  };
  // B-1236 (perbaikan presisi): potret keadaan form tepat saat
  // dibuka — {api_key, authFallbackInput, inlineEgressPoolId}
  // (B-1244: pool egress inline ikut payload simpan, jadi wajib
  // ikut dinilai). Kekotoran label dinilai dari null-state edit
  // (PR-I3 #2): label bawaan TIDAK selalu label utama (provider
  // berkredensial 'Akun Cadangan #N', Antigravity 'Token Sesi
  // Antigravity'), dan label belum-tersentuh tidak pernah kotor
  // walau bahasanya berganti di tengah form terbuka.
  const potretFormAwalRef = useRef<{
    api_key: string;
    authFallbackInput: string;
    inlineEgressPoolId: string;
  } | null>(null);
  const formInlineTerbukaRef = useRef(false);
  useEffect(() => {
    if (isAddingKeyInline && !formInlineTerbukaRef.current) {
      // Transisi buka (false → true): tombol pembuka memasang
      // label awal dan isAddingKeyInline dalam satu batch render,
      // jadi pada efek sesudah render ini label awal final sudah
      // terpasang dan aman ditangkap sebagai potret. Efek lanjutan
      // selama form terbuka TIDAK menangkap ulang (penjaga ref
      // terbuka), agar ketikan pengguna tidak menjadi potret baru.
      potretFormAwalRef.current = {
        api_key: newKeyForm.api_key,
        authFallbackInput,
        inlineEgressPoolId,
      };
    }
    formInlineTerbukaRef.current = isAddingKeyInline;
    if (!isAddingKeyInline) potretFormAwalRef.current = null;
  }, [isAddingKeyInline, newKeyForm.api_key, authFallbackInput, inlineEgressPoolId]);

  // Form kotor hanya selama terbuka dan keadaannya menyimpang
  // dari potret saat dibuka; sebelum potret tertangkap (render
  // pembuka itu sendiri) form dinilai bersih. Membatalkan/
  // menyimpan tetap lewat resetInlineForm seperti sebelumnya —
  // perilaku reset itu tidak diubah.
  const potretFormAwal = potretFormAwalRef.current;
  const formKotor =
    isAddingKeyInline &&
    potretFormAwal !== null &&
    ((labelEdit !== null && labelEdit !== labelBawaanTeks) ||
      newKeyForm.api_key !== potretFormAwal.api_key ||
      authFallbackInput !== potretFormAwal.authFallbackInput ||
      inlineEgressPoolId !== potretFormAwal.inlineEgressPoolId);
  useEffect(() => {
    onKotorChange?.(formKotor);
  }, [formKotor, onKotorChange]);


  const matchedPreset = useMemo<KnownProviderPreset | null>(() => {
    return matchPresetForProvider(selectedProvider);
  }, [selectedProvider]);
  // Ronde 22 temuan 3: preset/vendor awal form inline.
  const presetAwalFormRef = useRef<KnownProviderPreset | null>(null);

  // Ronde 13 temuan 1: jalur Google OAuth inline hanya
  // untuk target Google aktual (kind + host
  // googleapis.com). Nama/display "antigravity" atau
  // sesi OAuth lama pada penyedia non-Google tidak
  // cukup — backend mengonversi penyedia itu ke Gemini
  // saat exchange berhasil.
  const bolehOAuthGoogle = mendukungGoogleOAuth(
    selectedProvider?.kind,
    selectedProvider?.base_url,
  );
  // Ronde 14 temuan 1: kemampuan OAuth != metode bawaan.
  // Hanya Antigravity aktual yang bawaan OAuth; Gemini
  // biasa (console_token) bawaan API key, OAuth hanya
  // bila operator memilihnya.
  // Ronde 15 temuan 3: klasifikasi autentikasi dari
  // endpoint aktual, bukan nama tampilan/preset merek.
  const isAntigravity =
    bolehOAuthGoogle &&
    presetGoogleEfektif(selectedProvider)?.id === 'antigravity';
  // Ronde 17 temuan 2: preset portal oauth_fallback pada
  // target yang tidak memenuhi kontrak OAuth backend
  // (mis. hostname kapital) tidak boleh membuka tab
  // OAuth — kode redirect akan tersimpan sebagai API key.
  const portalOAuthTidakDidukung =
    matchedPreset?.authLoginType === 'oauth_fallback' && !bolehOAuthGoogle;
  const isCustomProvider = !matchedPreset;
  const metodeBerubah =
    isAddingKeyInline &&
    ((modeDrafOAuth && !bolehOAuthGoogle) ||
      (!modeDrafOAuth && isAntigravity) ||
      (pemilikDrafId !== null && pemilikDrafId !== selectedProvider.id) ||
      alasanTargetPoolTidakSah(
        presetAwalFormRef.current,
        selectedProvider,
      ) === 'vendor');
  // Ronde 11 temuan 5: pool pilihan yang hilang dari
  // daftar terbaru (refetch sukses konsol lain) yatim —
  // submit tertahan, pilihan tidak dikosongkan diam-diam,
  // pemilih tetap bisa dipakai koreksi. DELETE berjalan
  // juga menonaktifkan tombol, bukan hanya handler.
  const idsPoolSedangDihapus = useIdsPoolSedangDihapus();
  const poolInlineYatim =
    inlineEgressPoolId !== '' &&
    (poolInlineTerhapusIds.has(inlineEgressPoolId) ||
      !egressPools.some((pool) => pool.id === inlineEgressPoolId));
  const poolInlineDihapus = idsPoolSedangDihapus.has(inlineEgressPoolId);

  const directCredentials = useMemo(
    () => (credentials || []).filter(
      (c: Credential) => !c.label.startsWith('oauth:') && !(oauthSessions || []).some((s: OAuthSession) => s.credential_id === c.id)
    ),
    [credentials, oauthSessions]
  );

  // B-1293: nomor "Cadangan #N" mengikuti urutan failover Active()
  // untuk strategi 'priority' — priority asc, auth_failures asc,
  // created_at asc — BUKAN posisi pada daftar tampil. Backend
  // mengirim daftar terbaru-dulu (created_at desc), jadi penomoran
  // dari posisi daftar terbalik dari urutan failover sebenarnya:
  // cadangan yang paling dulu diambil alih justru bernomor besar.
  // Kredensial is_primary tidak dinomori (berlabel "Utama").
  const peringkatCadangan = useMemo(() => {
    const urut = [...(credentials || [])].sort((a, b) =>
      (a.priority ?? 0) - (b.priority ?? 0) ||
      (a.auth_failures ?? 0) - (b.auth_failures ?? 0) ||
      a.created_at.localeCompare(b.created_at));
    const peta = new Map<string, number>();
    let n = 0;
    for (const c of urut) {
      if (c.is_primary) continue;
      n += 1;
      peta.set(c.id, n);
    }
    return peta;
  }, [credentials]);

  const handleInlineFallbackChange = (val: string) => {
    // Sapuan feedback review 6445528173: galat secret kosong
    // tidak menempel sesudah operator mulai mengisi.
    if (galatSecret) setGalatSecret(false);
    setAuthFallbackInput(val);
    const res = extractAuthTokenFromInput(val);
    setAuthExtractedToken(res.token);
    setAuthExtractionHint(res.petunjuk ?? null);
    // Ronde 16 temuan 6: draf API key dan kode OAuth
    // terpisah. Submit tab OAuth membaca token ekstraksi/
    // textarea ini langsung, jadi mengosongkan textarea
    // tidak menyisakan secret OAuth di field API key dan
    // berpindah tab tidak menimpa draf API key operator.
  };

  // Ronde 6 temuan 11: generasi form inline — pembukaan
  // lewat resetInlineForm menaikkan generasi, sehingga
  // penyelesaian POST lama tidak menutup/mengosongkan
  // draf form berikutnya dan finally-nya tidak
  // mematikan indikator simpan draf itu. Reset juga
  // melepas indikator sesi lama agar form baru bisa
  // disimpan selagi POST lama berjalan.
  const generasiInlineRef = useRef(0);
  const resetInlineForm = () => {
    generasiInlineRef.current += 1;
    setIsSavingKey(false);
    setGalatSecret(false);
    // B-1915: visibilitas kunci ikut direset — tanpa ini, sesudah
    // Tampilkan lalu Batal, pembukaan berikutnya mengetik kunci
    // sebagai teks terbuka.
    setShowNewKeySecret(false);
    setIsAddingKeyInline(false);
    setModeDrafOAuth(Boolean(isAntigravity));
    setPemilikDrafId(selectedProvider.id);
    setInlineAuthTab(isAntigravity ? 'authlogin' : 'apikey');
    setAuthFallbackInput('');
    setAuthExtractedToken('');
    setAuthExtractionHint(null);
    setInlineEgressPoolId('');
    setLabelEdit(null);
    setLabelBawaan(
      isAntigravity
        ? { kunci: 'penyedia.tokenSesiAntigravity' }
        : directCredentials.length === 0
          ? { kunci: 'penyedia.namaBawaanKunciUtama' }
          : { kunci: 'penyedia.akunCadanganNomor', nomor: directCredentials.length + 1 },
    );
    setNewKeyForm({
      api_key: '',
    });
  };

  // B-1727 (ronde 1 Neon): pembuka form inline TUNGGAL — tombol header
  // dan CTA keadaan kosong wajib menjalankan inisialisasi yang sama
  // (tab + label awal + api_key kosong + token tempel bersih). CTA lama
  // hanya memanggil setIsAddingKeyInline(true), sehingga tab/label basi
  // dari interaksi sebelumnya ikut terbuka (untuk Antigravity: tab
  // 'apikey' padahal seharusnya 'authlogin', dan token lama bisa
  // tersubmit lewat cabang 'apikey' handleCreateKey).
  const bukaFormTambahInline = () => {
    presetAwalFormRef.current = matchedPreset;
    resetInlineForm();
    setIsAddingKeyInline(true);
  };

  // Sapuan ronde 11 temuan 2/3: identitas sesi berganti
  // (komponen mandiri di luar key halaman) menutup dan
  // membersihkan draf inline sesi lama — kunci/token
  // yang diketik sesi A tidak tampil/terkirim di sesi B.
  const sesiKiniInline = useIdentitasSesi();
  const sesiSebelumnyaInlineRef = useRef(sesiKiniInline);
  useEffect(() => {
    if (sesiSebelumnyaInlineRef.current === sesiKiniInline) return;
    sesiSebelumnyaInlineRef.current = sesiKiniInline;
    setPoolInlineTerhapusIds(new Set());
    resetInlineForm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sesiKiniInline]);

  // Review 6464864035: `terlihat` diteruskan selector
  // pemrakarsa dari baris yang ditampilkannya sendiri
  // (KartuSesiOAuth: session.egress_pool_id; standar:
  // cred.egress_pool_id) — bukan diturunkan di sini dari
  // daftar lain, karena daftar kredensial dan sesi OAuth
  // dimuat terpisah dan bisa berbeda umur assignment-nya.
  // Sapuan pola sama: identitas sesi pemilik juga diteruskan
  // pemrakarsa OAuth (session.id) — lookup daftar sesi di
  // bawah hanya cadangan bagi selector standar.
  const handleUpdateAccountEgress = async (
    credId: string,
    poolId: string | null,
    terlihat: string | null | undefined,
    sesiPemilikDariPemrakarsa?: string | null,
  ) => {
    // B-682: pertahanan lapis kedua di belakang Select yang
    // nonaktif — tidak ada tulis jalur egress di atas daftar
    // pool yang gagal dimuat.
    if (poolsTerkunci) return;
    if (!selectedProvider) return;
    // Sapuan ronde 4 temuan 3: pilihan jalur egress atas
    // kredensial/penyedia yang DELETE-nya sedang berjalan
    // tidak diterbitkan ke rantai PUT.
    if (
      deletingKeyIds.has(credId) ||
      pendingOperasiBerjalan(
        kunciPendingOperasi(
          'hapusKredensial',
          identitasSesiKini(),
          selectedProvider.id,
          credId,
        ),
      ) ||
      (sesiPemilikDariPemrakarsa != null &&
        sesiSedangDihapus(sesiPemilikDariPemrakarsa)) ||
      penyediaSedangDihapus() ||
      // Sapuan ronde 6 temuan 6/8: memilih pool yang
      // DELETE-nya berjalan tidak masuk antrean PUT.
      (poolId !== null &&
        pendingOperasiBerjalan(
          kunciPendingOperasi('hapusPool', identitasSesiKini(), poolId),
        ))
    ) {
      return;
    }
    const provId = selectedProvider.id;
    // Sesi OAuth pemilik kredensial ini (bila ada di daftar
    // tampil) hanya untuk invalidasi kuota sesinya — bukan
    // sumber nilai terlihat di atas.
    const sesiTerlihat = oauthSessions.find(
      (s) => s.credential_id === credId,
    );
    const bacaAssignmentServer = async (): Promise<
      string | null | undefined
    > => {
      try {
        // Sapuan review 6467147286: bacaan assignment ini
        // prasyarat kesegaran cek konflik/verifikasi
        // koalesensi — ber-signal agar tidak meminjam promise
        // dedup daftar yang mulai sebelum konsol lain
        // mengubah assignment (pola preflight /me di atas).
        const daftar = await api.credentials.list(
          provId,
          new AbortController().signal,
        );
        const kredensial = daftar.items?.find((k) => k.id === credId);
        return kredensial
          ? (kredensial.egress_pool_id ?? null)
          : undefined;
      } catch {
        return undefined;
      }
    };
    const sesiKini = identitasSesiKini();
    const potretVersiHapus = (
      target: string | null,
      sesiPemilikId: string | null,
    ) =>
      JSON.stringify([
        versiEntitasTerhapus('kredensial', credId, sesiKini),
        versiEntitasTerhapus('penyedia', provId, sesiKini),
        sesiPemilikId
          ? versiEntitasTerhapus('sesiOAuth', sesiPemilikId, sesiKini)
          : 0,
        target
          ? versiEntitasTerhapus('poolEgress', target, sesiKini)
          : 0,
      ]);
    // Ronde 2 temuan 4: callback rantai terikat sesi saat
    // pilihan diterima (sesiKini), bukan sesi aktif saat
    // rantai selesai.
    const rekonsiliasiSaya = (id: string) =>
      invalidasiDanMuatUlang(id, sesiKini);
    const invalidasiKuotaSaya = (id: string) =>
      invalidasiKuotaSesi(id, sesiKini, provId);
    const buatRantai = (
      rantaiSebelumnya: RantaiEgressKredensial | null,
    ): RantaiEgressKredensial => {
      let tandaiSelesai!: () => void;
      const selesai = new Promise<void>((resolve) => {
        tandaiSelesai = resolve;
      });
      const rantaiBaru: RantaiEgressKredensial = {
        generasi: 0,
        pilihanTerakhir: poolId,
        pilihan: {
          target: poolId,
          terlihat,
          antreBerisiko: false,
          instancePenerima: instanceTabId,
          sudahDicekKonflik: false,
          versiHapus: potretVersiHapus(
            poolId,
            sesiPemilikDariPemrakarsa ??
              sesiTerlihat?.id ??
              rantaiSebelumnya?.sesiPemilikId ??
              null,
          ),
        },
        berjalan: false,
        // Review 6466024730: rantai penerus yang menunggu
        // pendahulunya berada di fase verifikasi sejak
        // dibuat, bukan 'put' — jalur cepat serialisasi
        // B-1045 hanya sah saat PUT benar-benar berjalan.
        // Pilihan yang diterima selagi penantian/pemrosesan
        // pendahulu adalah pilihan tertunda berisiko (cek
        // konflik + preflight sesi wajib), bukan pilihan
        // cepat sesama instance.
        fase: rantaiSebelumnya !== null ? 'verifikasi' : 'put',
        sesiPemrakarsa: sesiKini,
        dibatalkanSesi: false,
        instancePemilik: instanceTabId,
        rekonsiliasiTerakhir: rekonsiliasiSaya,
        generasiRekonsiliasiTerakhir: 0,
        menutup: false,
        selesai,
        tandaiSelesai,
        tungguSebelumnya: rantaiSebelumnya?.selesai ?? null,
        rantaiSebelumnya,
        targetTerkirimTerakhir: undefined,
        putSedangTerbang: false,
        menungguHasilPendahuluTerbang:
          rantaiSebelumnya !== null &&
          (rantaiSebelumnya.putSedangTerbang ||
            rantaiSebelumnya.menungguHasilPendahuluTerbang),
        invalidasiKuotaTerakhir: invalidasiKuotaSaya,
        // Sapuan review 6464864035: identitas sesi pemilik
        // yang sudah diketahui rantai pendahulu tidak hilang
        // saat rantai penerus dibuat instance yang daftar
        // sesinya tidak memuat kredensial ini — invalidasi
        // kuota sesudah PUT penerus tetap menyentuh sesi itu.
        sesiPemilikId:
          sesiPemilikDariPemrakarsa ??
          sesiTerlihat?.id ??
          rantaiSebelumnya?.sesiPemilikId ??
          null,
        pendengarSelesai: new Set(),
        lepasPendingPemilik: null,
      };
      rantaiEgressHidup.add(rantaiBaru);
      return rantaiBaru;
    };
    // B-1045: catat pilihan terakhir untuk target ini. Bila rantai
    // PUT target ini sudah berjalan, pilihan ini TIDAK diterbitkan
    // sebagai PUT balapan — rantai yang berjalan mengambilnya
    // sesudah PUT-nya selesai (pilihan terakhir yang menang).
    // Review 6458630649: catatan itu di registry modul per
    // kredensial — pilihan dari instance hasil remount menaikkan
    // generasi rantai yang sama, sehingga antrean instance lama
    // gugur dan tidak menimpa pilihan yang lebih baru.
    let rantai = rantaiEgressPerKredensial.get(credId);
    if (
      rantai &&
      (rantai.menutup ||
        rantai.dibatalkanSesi ||
        rantai.sesiPemrakarsa !== sesiKini)
    ) {
      // Review 6462316853: rantai lama tidak boleh menerima
      // pilihan ini — ia sedang menutup, atau milik sesi yang
      // sudah berakhir/berganti (pilihannya yang belum
      // terkirim dibuang, bukan diterbitkan di bawah sesi
      // kini). Pilihan ini membuka rantai baru terikat sesi
      // kini yang MENUNGGU rantai lama benar-benar selesai
      // sebelum PUT pertamanya, agar serialisasi satu penulis
      // per kredensial tidak pecah oleh pergantian sesi.
      const sebelumnya = rantai;
      if (sebelumnya.sesiPemrakarsa !== sesiKini) {
        sebelumnya.dibatalkanSesi = true;
      }
      rantai = buatRantai(sebelumnya);
      rantaiEgressPerKredensial.set(credId, rantai);
      segarkanPenjagaEgress();
    } else if (!rantai) {
      rantai = buatRantai(null);
      rantaiEgressPerKredensial.set(credId, rantai);
      segarkanPenjagaEgress();
    }
    rantai.generasi += 1;
    rantai.pilihanTerakhir = poolId;
    rantai.pilihan = {
      target: poolId,
      terlihat,
      // Pilihan tertunda berisiko (cek konflik pra-PUT wajib):
      // diterima selagi rantai berjalan di fase rekonsiliasi/
      // verifikasi, atau diterima instance hasil remount
      // selagi rantai instance lain berjalan. Review
      // 6463615657: pilihan rantai penerus yang masih
      // menunggu rantai lama menutup (tungguSebelumnya belum
      // lepas) juga tertunda berisiko — rantai penerus itu
      // belum berjalan saat pilihan pertamanya dihitung, dan
      // konsol lain bisa mengubah assignment selagi penahanan
      // itu; sesudah penahanan assignment dibaca + dicek
      // konflik sebelum PUT. Tanpa assignment terlihat tidak
      // ada pembanding konflik — pilihan diterbitkan seperti
      // sebelumnya.
      antreBerisiko:
        terlihat !== undefined &&
        (rantai.tungguSebelumnya !== null ||
          (rantai.berjalan &&
            (rantai.fase !== 'put' ||
              rantai.instancePemilik !== instanceTabId))),
      instancePenerima: instanceTabId,
      sudahDicekKonflik: false,
      versiHapus: '',
    };
    // Review 6462316853: callback rekonsiliasi + invalidasi
    // kuota instance penerima terbaru menggantikan closure
    // instance halaman lama pemilik rantai.
    rantai.rekonsiliasiTerakhir = rekonsiliasiSaya;
    rantai.invalidasiKuotaTerakhir = invalidasiKuotaSaya;
    if (sesiPemilikDariPemrakarsa) {
      rantai.sesiPemilikId = sesiPemilikDariPemrakarsa;
    } else if (sesiTerlihat) {
      rantai.sesiPemilikId = sesiTerlihat.id;
    }
    rantai.pilihan.versiHapus = potretVersiHapus(
      poolId,
      rantai.sesiPemilikId,
    );
    if (rantai.berjalan) {
      // Review 6460980223: pilihan antrean ini diterima
      // instance INI (termasuk hasil remount selagi
      // rekonsiliasi ringkasan pool sebelumnya pending) —
      // pending wajib terlihat di instance penerima ini juga,
      // bukan hanya instance pemilik rantai yang mungkin
      // sudah unmount. Finally rantai pemilik melepas tanda
      // ini lewat pendengarSelesai sesudah rekonsiliasi
      // penerima; penjaga beforeunload registry
      // (segarkanPenjagaEgress) mencegah pilihan antrean ini
      // hilang senyap oleh muat ulang/tutup tab sebelum
      // PUT-nya terkirim.
      // Review 6463615657: pending penerima diikat identitas
      // rantai ini — cleanup rantai lama tidak melepas
      // pending rantai penerus atas kredensial yang sama.
      const rantaiAntrean = rantai;
      mulaiPendingEgress(credId, rantaiAntrean);
      rantai.pendengarSelesai.add(() =>
        selesaiPendingEgress(credId, rantaiAntrean),
      );
      return;
    }
    rantai.berjalan = true;
    mulaiPendingEgress(credId, rantai);
    rantai.lepasPendingPemilik = () => selesaiPendingEgress(credId, rantai);
    let galatTerakhir: unknown = null;
    // Review 6462316853: akhir rantai selain sukses/galat PUT —
    // konflik assignment konsol lain dan verifikasi assignment
    // kini yang gagal sama-sama menghentikan rantai TANPA
    // menerbitkan pilihan tertunda, menyegarkan tampilan ke
    // keadaan server (rekonsiliasi finally), dan memberi tahu
    // operator pilihannya belum diterapkan.
    let konflikKonsolLain = false;
    let verifikasiKonflikGagal = false;
    // Review 6467147286: preflight sesi yang gagal
    // terverifikasi secara transien (bukan sesi berbeda
    // terkonfirmasi) menghentikan rantai fail-closed TETAPI
    // diumumkan ke operator pemrakarsa sesudah finally —
    // pilihan tidak hilang senyap dan bisa dipilih lagi
    // sesudah sesi/koneksi pulih.
    let verifikasiSesiGagal = false;
    // Review 6470121744 temuan 1: kedua cabang lebur tanpa
    // PUT (assignment kini sudah target pada cek konflik,
    // assignment server memenuhi pilihan pada verifikasi
    // koalesensi target-sama) hanya MENGAMATI penulis lain
    // sudah memilih pool yang sama — server tidak menerima
    // tulis untuk pilihan operator ini. Akhir rantai
    // semacam itu dilaporkan terpisah dari sukses tulis:
    // toast jujur "sudah sesuai pilihan (teramati)", bukan
    // "berhasil diperbarui". Bendera ini hanya disetel
    // sesudah cek ulang sesi sesudah bacaan lolos 'sama'
    // dan generasi stabil, tepat sebelum rantai berhenti;
    // jalur PUT sungguhan tetap toast sukses tulis biasa.
    // Sapuan pengakuan sukses tahap 3 lain: strategi,
    // refresh token, toggle/hapus sesi, tambah kredensial,
    // hapus pool, harga, konfigurasi — semuanya sesudah
    // mutasi yang benar-benar diterbitkan dan di-await;
    // probe egress mengakui respons probe itu sendiri
    // berlabel keadaan konfigurasinya; muat kuota
    // cache-eligible sudah berlabel boleh-dari-cache dan
    // nilai snapshot apa adanya berstempel diambil_pada.
    let cocokTeramatiTanpaPut = false;
    // Review 6467147286: PUT yang sudah dicoba rantai ini
    // (berhasil, atau gagal yang mungkin terapan tanpa
    // respons) membuat snapshot kuota sesi pemilik basi.
    // Invalidasi normalnya berjalan sesudah loop PUT; cabang
    // pembatalan pilihan berikutnya (preflight/konflik/
    // verifikasi gagal sesudah PUT itu) melewatinya dan
    // rekonsiliasi akhir tidak menggantikannya (snapshot
    // kuota ok/tidak_ada_data dipertahankan halaman), jadi
    // bendera ini memastikan finally tetap menginvalidasi
    // kuota sesi pemilik untuk PUT yang sudah dicoba itu.
    let putBelumDiinvalidasiKuota = false;
    let perluRekonsiliasiAkhir = false;
    // Ronde 6 temuan 8: pilihan antrean yang batal
    // karena DELETE targetnya mulai sesudah pilihan
    // masuk antrean — tanpa PUT lanjutan dan tanpa
    // toast sukses palsu pilihan itu.
    let batalKarenaHapus = false;
    const targetSedangDihapus = (poolTarget: string | null) =>
      pendingOperasiBerjalan(
        kunciPendingOperasi(
          'hapusKredensial',
          rantai.sesiPemrakarsa,
          provId,
          credId,
        ),
      ) ||
      pendingOperasiBerjalan(
        kunciPendingOperasi(
          'hapusPenyedia',
          rantai.sesiPemrakarsa,
          provId,
        ),
      ) ||
      (rantai.sesiPemilikId !== null &&
        pendingOperasiBerjalan(
          kunciPendingOperasi(
            'hapusSesiOAuth',
            rantai.sesiPemrakarsa,
            provId,
            rantai.sesiPemilikId,
          ),
        )) ||
      (poolTarget !== null &&
        pendingOperasiBerjalan(
          kunciPendingOperasi(
            'hapusPool',
            rantai.sesiPemrakarsa,
            poolTarget,
          ),
        )) ||
      // Ronde 7 temuan 5: DELETE yang sudah SELESAI
      // sebelum dispatch (kuncinya sudah lepas) tetap
      // membatalkan pilihan antrean ini — versi
      // penghapusan terkonfirmasi bergerak dari potret
      // saat pilihan diterima. Hanya dinilai untuk
      // pilihan yang targetnya yang sedang diperiksa.
      (rantai.pilihan.target === poolTarget &&
        rantai.pilihan.versiHapus !== '' &&
        rantai.pilihan.versiHapus !==
          JSON.stringify([
            versiEntitasTerhapus(
              'kredensial',
              credId,
              rantai.sesiPemrakarsa,
            ),
            versiEntitasTerhapus(
              'penyedia',
              provId,
              rantai.sesiPemrakarsa,
            ),
            rantai.sesiPemilikId
              ? versiEntitasTerhapus(
                  'sesiOAuth',
                  rantai.sesiPemilikId,
                  rantai.sesiPemrakarsa,
                )
              : 0,
            poolTarget
              ? versiEntitasTerhapus(
                  'poolEgress',
                  poolTarget,
                  rantai.sesiPemrakarsa,
                )
              : 0,
          ]));
    // Review 6466024730: PUT yang sempat tertunda/mengantre
    // (rantai penerus menunggu pendahulunya, pilihan antrean
    // di belakang PUT/rekonsiliasi/verifikasi, retry dan
    // putaran berikutnya rantai ini) wajib preflight
    // identitas sesi ke server sebelum terbit — login di tab
    // lain bisa mengganti cookie tanpa dokumen ini
    // mengetahuinya, dan PUT antrean sesi lama tidak boleh
    // commit + teraudit di bawah sesi pengganti. PUT
    // seketika jalur cepat (rantai baru tanpa penantian,
    // terbit sinkron saat pilihan dibuat di bawah sesi saat
    // memilih) tidak perlu preflight: tidak ada jendela
    // tertunda tempat cookie bisa berganti di antara
    // pilihan dan penerbitan. Sisa jendela balapan yang
    // tidak bisa ditutup sisi UI tanpa ikatan sesi di
    // server: sesi berganti SESUDAH preflight lolos tetapi
    // sebelum PUT tiba di server — PUT itu masih bisa
    // terbit memakai cookie sesi pengganti. Preflight
    // mempersempit jendela itu dari seluruh masa antrean
    // menjadi selang preflight→PUT; penutupan penuh butuh
    // ikatan sesi pemrakarsa di server (di luar lingkup
    // UI/UX tahap ini, didisposisi koordinator ke backlog
    // B-1978). Review 6468155377 mempersempit selang itu
    // lagi di web: preflight terakhir wajib tepat sebelum
    // dispatch PUT, sesudah await perantara mana pun
    // (bacaan konflik) — lihat preflight kedua di bawah.
    let putTertunda = rantai.tungguSebelumnya !== null;
    let batalPreflightSesi = false;
    // Review 6469202673: disposisi tiga arah preflight yang
    // sama di semua titiknya (kepala putaran, paralel bacaan
    // konflik, cek ulang sesudah bacaan yang melebur pilihan
    // menjadi sukses, verifikasi koalesensi). Berbeda batal
    // senyap + rekonsiliasi akhir jujur tanpa toast di sesi
    // pengganti; gagal fail-closed dengan toast verifikasi
    // sesi yang bisa dicoba ulang. Keduanya TIDAK
    // mempertahankan pilihan untuk diterbitkan belakangan —
    // sesi/assignment bisa berubah selagi menunggu, jadi
    // pemulihan yang aman adalah operator memilih ulang
    // terhadap tampilan segar sesudah rekonsiliasi finally
    // dan pending lepas (keputusan fail-closed review
    // 6469202673 temuan 2, dicatat eksplisit di sini dan di
    // titik kegagalan bacaan assignment di bawah).
    const terapkanDisposisiPreflight = (
      hasil: HasilPreflightSesi,
    ): 'sama' | 'berhenti' => {
      if (hasil === 'berbeda') {
        batalPreflightSesi = true;
        rantai.dibatalkanSesi = true;
        perluRekonsiliasiAkhir = true;
        return 'berhenti';
      }
      if (hasil === 'gagal') {
        verifikasiSesiGagal = true;
        perluRekonsiliasiAkhir = true;
        return 'berhenti';
      }
      return 'sama';
    };
    try {
      // Rantai sesi/instance sebelumnya (bila ada) selesai
      // dulu — satu penulis per kredensial lintas sesi.
      if (rantai.tungguSebelumnya) await rantai.tungguSebelumnya;
      // Review 6463615657: target dibaca dari pilihanTerakhir
      // BERSAMA generasinya sesudah penahanan selesai, bukan
      // argumen pilihan pertama rantai penerus ini. Pilihan
      // kedua operator selagi menunggu mengganti nilai
      // antrean; memasangkan target lama dengan generasi
      // terbaru melewati penggantian berbasis generasi dan
      // menerbitkan pool yang sudah diganti operator lebih
      // dulu — trafik bisa memakai rute itu sebelum koreksi,
      // dan rute itu menetap bila koreksinya gagal.
      // Review 6466024730: penahanan TIDAK dilepas sebelum
      // pemrosesan hasil pendahulu di bawah selesai, dan
      // fase rantai penerus tetap 'verifikasi' selama
      // penantian + pemrosesan itu. Melepas tungguSebelumnya
      // lebih dulu selagi fase masih 'put' membuat pilihan
      // baru instance pemilik terbaca antreBerisiko=false
      // dan melewati cek konflik, sehingga bisa menimpa
      // assignment konsol lain. Status menunggu dipertahankan
      // sampai snapshot/pemrosesan pendahulu tuntas; sesudah
      // itu pilihan cepat sesama instance selagi PUT penerus
      // benar-benar terbang kembali serialisasi biasa
      // B-1045, bukan pilihan berisiko.
      // Review 6464864035: hasil tulis pendahulu yang baru
      // saja ditunggu adalah pembanding yang dikenal rantai
      // penerus ini — assignment server yang sama dengannya
      // (PUT pendahulu menyimpan pool itu selagi penerus
      // menunggu, termasuk yang galatnya mungkin terapan
      // tanpa respons) bukan perubahan konsol lain, jadi
      // bukan konflik bagi pilihan penerus. Dibaca di sini,
      // sesudah penantian selesai, karena PUT pendahulu bisa
      // masih terbang saat penerus dibuat. Pewarisan dibatasi
      // terbang/nilai-terlihat di bawah agar perubahan
      // eksternal sungguhan yang kebetulan kembali ke target
      // PUT lama (9574 review 6463615657) tetap konflik.
      // Disalin walau rantai ini sendiri sudah dibatalkan
      // sesi selagi menunggu, agar penerus berikutnya tetap
      // mewarisi pembandingnya.
      if (rantai.rantaiSebelumnya) {
        const targetPendahulu =
          rantai.rantaiSebelumnya.targetTerkirimTerakhir;
        // Review 6466024730: hasil pendahulu dikenal penerus
        // hanya bila PUT-nya benar-benar masih terbang saat
        // penerus dibuat (mendarat selagi penerus menunggu),
        // atau nilai yang TERLIHAT selector pemrakarsa saat
        // pilihan penerus diterima sudah sama dengannya —
        // pengamatan yang sudah tersedia saat pilihan
        // diterima itu. GET assignment yang baru dimulai
        // saat penerus dibuat bukan bukti nilai saat pilihan
        // dibuat: server bisa membacanya sesudah konsol lain
        // menyimpan nilai yang sama dengan target PUT lama,
        // dan kesamaan itu akan mewariskan hasil pendahulu
        // palsu yang meloloskan PUT penerus menimpa simpanan
        // eksternal tersebut. Tanpa keduanya, assignment
        // yang kini sama dengan target PUT lama yang sudah
        // selesai diperlakukan sebagai perubahan konsol lain
        // selagi penerus menunggu (9574) — pemeriksaan
        // konflik di bawah tetap menghentikannya, dan
        // operator memilih lagi sesudah tampilan segar.
        if (
          targetPendahulu !== undefined &&
          (rantai.menungguHasilPendahuluTerbang ||
            rantai.pilihan.terlihat === targetPendahulu)
        ) {
          rantai.targetTerkirimTerakhir = targetPendahulu;
        }
        rantai.menungguHasilPendahuluTerbang = false;
        rantai.rantaiSebelumnya = null;
      }
      rantai.tungguSebelumnya = null;
      let target = rantai.pilihanTerakhir;
      let generasiTarget = rantai.generasi;
      // Review 6459848875: pilihan yang lebih baru bernilai SAMA
      // dengan target yang sedang/sudah dikirim tidak boleh
      // dilebur hanya berdasar perbandingan target — PUT pertama
      // bisa tidak commit, atau tulis sah bersamaan memindahkan
      // kredensial ke pool lain sebelum reload rincian
      // membacanya, sehingga keadaan server hasil rekonsiliasi
      // tidak memenuhi pilihan terbaru itu. Koalesensi target-sama
      // wajib diverifikasi terhadap assignment server terbaca
      // sesudah reload (di bawah); bendera ini mencatat adanya
      // generasi lebih baru yang dilebur di putaran PUT agar
      // pemeriksaan sesudah reload tetap berjalan walau
      // generasiTarget sudah dimajukan menyamainya.
      let perluVerifikasiServer = false;
      for (;;) {
        if (rantai.dibatalkanSesi) break;
        perluVerifikasiServer = false;
        cocokTeramatiTanpaPut = false;
        let berhenti = false;
        for (;;) {
          // PUT antrean hanya untuk generasi terbaru kredensial
          // ini: pilihan yang lebih baru (instance mana pun)
          // menggantikan target sebelum commit, bukan sesudahnya.
          if (rantai.generasi !== generasiTarget) {
            target = rantai.pilihanTerakhir;
            generasiTarget = rantai.generasi;
          }
          // Review 6469202673 (minor 5024450328): preflight
          // kedua TIDAK lagi berurutan sesudah bacaan konflik
          // — urutan lama membuka jeda sebesar preflight penuh
          // di antara bacaan konflik terakhir dan dispatch
          // PUT, tempat konsol lain bisa menyimpan assignment
          // yang lalu tertimpa PUT ini. Preflight kedua kini
          // berjalan PARALEL dengan bacaan konflik terakhir
          // (keduanya selesai sebelum PUT), jadi jeda sesudah
          // bacaan konflik hanyalah sisa preflight yang belum
          // selesai saat bacaan itu tiba — tidak pernah lebih
          // besar dari urutan berurutan, dan nol bila
          // preflight selesai lebih dulu. Hasil bacaan hanya
          // dipakai bila preflight paralelnya 'sama': bacaan
          // yang ternyata berjalan di bawah sesi pengganti
          // tidak mengakui/menolak apa pun. Review 6470121744
          // minor 5025169603 menambahkan cek sesi sekuensial
          // sesudah bacaan itu pada cabang lolos konflik
          // (cookie bisa berganti selagi bacaan menunggu
          // sesudah pasangan paralel selesai) — cek itu
          // await terakhir sebelum dispatch PUT, lihat titik
          // dispatch di bawah. Sisa jeda itu
          // sendiri (assignment berubah sesudah bacaan
          // konflik terakhir, sebelum PUT tiba) hanya bisa
          // ditutup prasyarat atomik/versi assignment di
          // server — backlog B-1979, di luar lingkup web.
          // Review 6466024730: preflight identitas sesi untuk
          // PUT tertunda, SEBELUM cek konflik/koalesensi di
          // bawah — bacaan assignment di bawah sesi pengganti
          // tidak boleh melebur pilihan antrean menjadi
          // sukses palsu, apalagi menerbitkan PUT-nya.
          // Identitas kini dibaca langsung dari server (/me
          // ber-signal, tanpa dedup) dan dicocokkan dengan
          // sesi pemrakarsa rantai. Sesi berbeda terkonfirmasi
          // membatalkan pilihan tanpa PUT dan tanpa toast
          // palsu di sesi pengganti; verifikasi yang gagal
          // transien (review 6467147286) juga menahan PUT
          // (fail-closed) tetapi diumumkan ke operator
          // pemrakarsa agar memilih lagi sesudah revalidasi —
          // bukan hilang senyap. Keduanya melepas
          // pending/penjaga di finally dan menyegarkan
          // tampilan lewat rekonsiliasi akhir finally.
          // Pilihan yang tiba selagi preflight berjalan adalah
          // pilihan tertunda berikutnya: generasi bergerak,
          // putaran ini mengulang preflight + cek konflik
          // untuk pilihan terbaru.
          if (putTertunda) {
            rantai.fase = 'verifikasi';
            const hasilPreflight = await periksaSesiPemrakarsaDiServer(
              api,
              rantai.sesiPemrakarsa,
            );
            if (rantai.dibatalkanSesi) {
              berhenti = true;
              break;
            }
            // Review 6469202673 temuan 2: preflight yang
            // gagal transien di sini fail-closed — pilihan
            // tertunda dilepas (pending lepas di finally,
            // toast verifikasi sesi sesudahnya, tampilan
            // disegarkan rekonsiliasi akhir) dan TIDAK
            // dipertahankan untuk diterbitkan belakangan;
            // operator memilih ulang terhadap tampilan segar.
            if (terapkanDisposisiPreflight(hasilPreflight) === 'berhenti') {
              berhenti = true;
              break;
            }
            if (rantai.generasi !== generasiTarget) continue;
          }
          // Review 6462316853: sebelum menerbitkan PUT pilihan
          // yang sempat mengantre di belakang rekonsiliasi,
          // baca assignment server kini. Backend tidak membawa
          // versi assignment, jadi penimpaan senyap dicegah di
          // sisi UI: assignment kini yang berbeda dari yang
          // operator lihat saat memilih DAN berbeda dari target
          // pilihannya (dan bukan hasil PUT rantai ini sendiri)
          // adalah simpanan lebih baru konsol lain — jangan
          // timpa; hentikan rantai untuk pilihan itu, segarkan
          // tampilan, beri tahu operator. Assignment kini yang
          // sudah sama dengan target melebur seperti koalesensi
          // ronde lalu. Assignment yang tidak terbaca juga
          // menghentikan pilihan tertunda itu: menerbitkannya
          // buta adalah penimpaan senyap yang sama.
          // Review 6469202673 sapuan jeda: bacaan konflik
          // segar di putaran ini berjalan walau pilihan sudah
          // pernah dicek konflik di fase verifikasi koalesensi
          // sebelumnya (sudahDicekKonflik) — tanpa bacaan
          // segar itu, prasyarat konflik terakhirnya adalah
          // bacaan verifikasi lama dan jeda berurutan
          // preflight kepala putaran membuka celah yang sama
          // seperti minor 5024450328 sebelum dispatch PUT.
          if (
            rantai.pilihan.antreBerisiko &&
            rantai.pilihan.target === target &&
            rantai.generasi === generasiTarget
          ) {
            rantai.fase = 'verifikasi';
            // Preflight kedua + bacaan konflik terakhir
            // paralel (komentar urutan di kepala putaran).
            // Pilihan yang tiba selagi keduanya berjalan
            // mengulang putaran untuk pilihan terbaru
            // (preflight + cek konfliknya sendiri), sesudah
            // disposisi sesi putaran ini dinilai: sesi
            // berbeda/gagal membatalkan rantai pemrakarsa
            // yang sama, termasuk pilihan yang baru tiba itu.
            const [hasilPreflightKedua, assignmentKini] = putTertunda
              ? await Promise.all([
                  periksaSesiPemrakarsaDiServer(
                    api,
                    rantai.sesiPemrakarsa,
                  ),
                  bacaAssignmentServer(),
                ])
              : [
                  'sama' as HasilPreflightSesi,
                  await bacaAssignmentServer(),
                ];
            if (rantai.dibatalkanSesi) {
              berhenti = true;
              break;
            }
            if (
              terapkanDisposisiPreflight(hasilPreflightKedua) ===
              'berhenti'
            ) {
              berhenti = true;
              break;
            }
            if (rantai.generasi !== generasiTarget) continue;
            rantai.pilihan.sudahDicekKonflik = true;
            if (assignmentKini === undefined) {
              // Review 6469202673 temuan 2: bacaan assignment
              // yang gagal transien fail-closed sama seperti
              // preflight gagal — pilihan dilepas dengan
              // toast verifikasi + rekonsiliasi tampilan
              // segar + pending lepas di finally, TIDAK
              // dipertahankan untuk diterbitkan belakangan;
              // memilih ulang terhadap tampilan segar adalah
              // jalur pemulihannya.
              verifikasiKonflikGagal = true;
              perluRekonsiliasiAkhir = true;
              berhenti = true;
              break;
            }
            if (assignmentKini === target) {
              // Review 6469202673 temuan 1: rute yang cocok
              // teramati dari bacaan ini BUKAN pengakuan
              // pilihan pemrakarsa. Cookie bisa berganti di
              // antara preflight (pertama maupun paralel) dan
              // bacaan assignment ini, lalu sesi pengganti
              // berakses baca memasok nilai yang cocok —
              // server tidak pernah menerima tulis untuk
              // pilihan itu, jadi membersihkan galat +
              // toast sukses di sini mengakui pilihan atas
              // bacaan sesi pengganti. Periksa ulang sesi
              // pemrakarsa SESUDAH bacaan ini, sebelum
              // pengakuan sukses apa pun: berbeda batal
              // senyap + rekonsiliasi jujur tanpa toast
              // sukses, gagal toast verifikasi sesi yang
              // bisa dicoba ulang tanpa pengakuan sukses.
              // Pilihan yang tiba selagi cek ulang berjalan
              // mengulang putaran untuk pilihan terbaru.
              const hasilCekUlang =
                await periksaSesiPemrakarsaDiServer(
                  api,
                  rantai.sesiPemrakarsa,
                );
              if (rantai.dibatalkanSesi) {
                berhenti = true;
                break;
              }
              if (
                terapkanDisposisiPreflight(hasilCekUlang) ===
                'berhenti'
              ) {
                berhenti = true;
                break;
              }
              if (rantai.generasi !== generasiTarget) continue;
              // Review 6470121744 temuan 1: cocok teramati
              // tanpa PUT — galat sebelumnya boleh dibersihkan
              // sesudah cek ulang sesi di atas, tetapi akhir
              // rantai dilaporkan sebagai teramati, bukan
              // sukses tulis pilihan ini.
              if (targetSedangDihapus(target)) {
                batalKarenaHapus = true;
                perluRekonsiliasiAkhir = true;
                berhenti = true;
                break;
              }
              perbaruiBaselineEgressEntitasPool(
                rantai.sesiPemrakarsa,
                provId,
                `cred:${credId}`,
                target,
              );
              if (rantai.sesiPemilikId) {
                perbaruiBaselineEgressEntitasPool(
                  rantai.sesiPemrakarsa,
                  provId,
                  `oauth:${rantai.sesiPemilikId}`,
                  target,
                );
              }
              galatTerakhir = null;
              cocokTeramatiTanpaPut = true;
              perluRekonsiliasiAkhir = true;
              berhenti = true;
              break;
            }
            if (
              assignmentKini !== rantai.pilihan.terlihat &&
              assignmentKini !== rantai.targetTerkirimTerakhir
            ) {
              perbaruiBaselineEgressEntitasPool(
                rantai.sesiPemrakarsa,
                provId,
                `cred:${credId}`,
                assignmentKini,
              );
              if (rantai.sesiPemilikId) {
                perbaruiBaselineEgressEntitasPool(
                  rantai.sesiPemrakarsa,
                  provId,
                  `oauth:${rantai.sesiPemilikId}`,
                  assignmentKini,
                );
              }
              konflikKonsolLain = true;
              perluRekonsiliasiAkhir = true;
              berhenti = true;
              break;
            }
            // Lolos konflik. Invalidasi kuota PUT yang sudah
            // dicoba rantai ini tetap jalan di finally pada
            // cabang batal mana pun (putBelumDiinvalidasiKuota
            // tidak disentuh di sini).
            // Review 6470121744 minor 5025169603: pasangan
            // paralel di atas bisa selesai saat sesi masih
            // pemrakarsa, lalu cookie berganti selagi bacaan
            // assignment masih menunggu — cabang lolos
            // konflik ini sebelumnya meneruskan pilihan sesi
            // lama ke PUT tanpa pemeriksaan sesi baru (cek
            // ulang yang ada hanya cabang assignment ===
            // target). Pemeriksaan sesi SEKUENSIAL anti-dedup
            // tiga arah sesudah bacaan assignment terakhir
            // ini, sebelum dispatch PUT pilihan tertunda:
            // sesudah await periksa pembatalan dokumen,
            // terapkan disposisi sesi (berbeda batal senyap +
            // rekonsiliasi jujur, gagal fail-closed toast
            // verifikasi sesi), periksa generasi — pilihan
            // yang tiba selagi cek berjalan mengulang putaran
            // untuk pilihan terbaru. Cek ini berjalan SEBELUM
            // fase 'put'/putSedangTerbang ditandai di bawah,
            // agar pembatalan/pengulangan tidak meninggalkan
            // status terbang yang keliru. Urutan akhir tetap
            // sempit: cek sekuensial ini adalah await
            // TERAKHIR sebelum dispatch PUT; jeda
            // bacaan-konflik→PUT kini sebesar cek itu (tukar
            // tambah yang disadari terhadap minor 5024450328:
            // pasangan paralel tetap membuktikan sesi saat
            // bacaan berjalan, cek sekuensial membuktikan
            // sesi tepat sebelum tulis). Sapuan cabang
            // dispatch tertunda lain: verifikasi koalesensi
            // yang tidak cocok mengulang putaran lewat
            // preflight kepala + blok konflik ini lagi, dan
            // pilihan tertunda tanpa cek konflik dispatch
            // tepat sesudah preflight kepalanya — tidak ada
            // cabang yang lolos prasyarat bacaan sesudah
            // pemeriksaan sesi terakhirnya. Sisa balapan
            // sesudah cek terakhir lolos adalah batas
            // B-1978; sisa jeda assignment berubah sesudah
            // bacaan konflik
            // adalah B-1979.
            if (putTertunda) {
              const hasilCekTerakhir =
                await periksaSesiPemrakarsaDiServer(
                  api,
                  rantai.sesiPemrakarsa,
                );
              if (rantai.dibatalkanSesi) {
                berhenti = true;
                break;
              }
              if (
                terapkanDisposisiPreflight(hasilCekTerakhir) ===
                'berhenti'
              ) {
                berhenti = true;
                break;
              }
              if (rantai.generasi !== generasiTarget) continue;
            }
          }
          // Ronde 6 temuan 8: periksa registry DELETE
          // sekali lagi tepat sebelum dispatch, tanpa
          // await di antara pemeriksaan dan pengiriman —
          // penjaga saat pilihan masuk antrean tidak
          // mencakup DELETE yang mulai selagi PUT
          // pertama/pemeriksaan awal tertahan.
          if (targetSedangDihapus(target)) {
            batalKarenaHapus = true;
            perluRekonsiliasiAkhir = true;
            berhenti = true;
            break;
          }
          rantai.fase = 'put';
          rantai.putSedangTerbang = true;
          // Review 6466024730: PUT berikutnya rantai ini
          // (pilihan antrean di belakang PUT ini, retry,
          // putaran sesudah rekonsiliasi/verifikasi) adalah
          // PUT tertunda — preflight sesi wajib sebelum
          // terbit, walau PUT pertama jalur cepat tidak.
          putTertunda = true;
          // Review 6467147286: PUT ini dicoba — snapshot
          // kuota sesi pemilik wajib diinvalidasi walau
          // pilihan berikutnya kemudian dibatalkan cabang
          // preflight/konflik/verifikasi sebelum invalidasi
          // normal sesudah loop ini sempat berjalan.
          putBelumDiinvalidasiKuota = true;
          try {
            const hasilPut = await api.credentials.setEgressPool(
              provId,
              credId,
              target,
            );
            // Ronde 21 temuan 8: baseline DTO sebelum
            // rekonsiliasi/invalidasi.
            if (hasilPut?.id) {
              catatBaselineKredensial(
                rantai.sesiPemrakarsa,
                provId,
                hasilPut,
              );
            }
            if (rantai.sesiPemilikId) {
              perbaruiBaselineEgressEntitasPool(
                rantai.sesiPemrakarsa,
                provId,
                `oauth:${rantai.sesiPemilikId}`,
                hasilPut?.id
                  ? (hasilPut.egress_pool_id ?? null)
                  : target,
              );
            }
            galatTerakhir = null;
          } catch (err: unknown) {
            galatTerakhir = err;
            if (galatTanpaPerubahan(err)) {
              perbaruiBaselineEgressEntitasPool(
                rantai.sesiPemrakarsa,
                provId,
                `cred:${credId}`,
                target,
              );
              if (rantai.sesiPemilikId) {
                perbaruiBaselineEgressEntitasPool(
                  rantai.sesiPemrakarsa,
                  provId,
                  `oauth:${rantai.sesiPemilikId}`,
                  target,
                );
              }
            }
          }
          rantai.putSedangTerbang = false;
          rantai.targetTerkirimTerakhir = target;
          if (rantai.dibatalkanSesi) {
            berhenti = true;
            break;
          }
          if (rantai.generasi === generasiTarget) break;
          if (rantai.pilihanTerakhir === target) {
            // Pilihan terbaru sama dengan target terkirim:
            // jangan putuskan lebur di sini — assignment server
            // sesudah reload yang menentukan (review 6459848875).
            perluVerifikasiServer = true;
            generasiTarget = rantai.generasi;
            break;
          }
          target = rantai.pilihanTerakhir;
          generasiTarget = rantai.generasi;
        }
        if (berhenti || rantai.dibatalkanSesi) break;
        // Jalur kredensial berubah — atau, pada galat, mungkin
        // berubah: PUT rantai sebelumnya bisa sudah sukses dan
        // PUT gagal bisa terapan tanpa respons (sapuan review
        // 6447791558). Hasil uji jalur lama + panel kuota sesi
        // pemilik kredensial ini basi pada kedua keadaan.
        // Sapuan review 6462316853: invalidasi kuota lewat
        // callback instance penerima terbaru, bukan closure
        // halaman lama pemilik rantai.
        if (rantai.sesiPemilikId) {
          rantai.invalidasiKuotaTerakhir?.(rantai.sesiPemilikId);
        }
        putBelumDiinvalidasiKuota = false;
        rantai.fase = 'rekonsiliasi';
        rantai.generasiRekonsiliasiTerakhir = rantai.generasi;
        // Review 6462316853: rekonsiliasi callback instance
        // penerima terbaru — halaman yang kini tampil yang
        // disegarkan, bukan instance halaman lama.
        await (rantai.rekonsiliasiTerakhir ?? rekonsiliasiSaya)(provId);
        if (rantai.dibatalkanSesi) break;
        // Review 6457592944: Select pool tetap aktif selama reload
        // ini — pilihan yang dicatat operator selagi reload
        // berjalan masuk registry rantai lalu handler-nya keluar
        // karena rantai ini masih berjalan. Pilihan itu TIDAK
        // boleh dibuang finally di bawah (select kembali ke nilai
        // server tanpa PUT/toast): sesudah reload selesai periksa
        // generasi/pilihan terakhir, dan bila generasi lebih baru
        // dengan pilihan beda dari target terkirim lanjutkan
        // rantai PUT+reload sebelum registry/pending dibersihkan.
        // Hanya penyelesaian rantai terakhir yang mengumumkan
        // hasil — penyelesaian PUT usang tidak menimpa keadaan
        // pilihan terakhir. Review 6458630649: pemeriksaan yang
        // sama menutup pilihan instance hasil remount — generasi
        // barunya menggantikan antrean lama di registry yang sama.
        if (rantai.pilihanTerakhir !== target) {
          target = rantai.pilihanTerakhir;
          generasiTarget = rantai.generasi;
          continue;
        }
        if (rantai.generasi === generasiTarget && !perluVerifikasiServer) {
          break;
        }
        // Review 6459848875: pilihan terbaru bernilai sama dengan
        // target sebelumnya (mis. operator memilih pool X lagi
        // dari tab hasil remount selagi kredensial menampilkan
        // pool Y karena PUT pertama ke X tidak commit atau tulis
        // bersamaan memindahkannya ke Y, dan rekonsiliasi
        // ringkasan masih pending). Melebur hanya berdasar
        // kesamaan target membuang pilihan itu dan melaporkan
        // hasil percobaan sebelumnya — Y bisa tetap aktif walau
        // notifikasi sukses. Lebur hanya bila assignment server
        // terbaca sesudah reload benar-benar memenuhi pilihan
        // terbaru; bila tidak (atau tidak terbaca), bawa pilihan
        // terbaru lewat PUT + reload berikutnya. Assignment yang
        // terbukti memenuhi pilihan juga membersihkan galat
        // percobaan sebelumnya (PUT terapan tanpa respons) agar
        // toast jujur terhadap hasil akhir.
        // Review 6460980223: generasi diambil SEBELUM GET
        // verifikasi dan dibandingkan lagi sesudahnya.
        // Membandingkan nilai saja tidak cukup: operator yang
        // memilih X lagi selagi GET berjalan menaikkan
        // generasi tetapi nilainya tetap X, dan GET yang tiba
        // belakangan bisa membawa X dari snapshot sebelum
        // konsol lain menulis Y — melebur atas snapshot itu
        // mengakhiri rantai dengan toast sukses padahal server
        // tetap Y. Generasi berubah berarti pilihan terbaru
        // belum terverifikasi snapshot ini: lanjutkan PUT +
        // reload, jangan lebur.
        rantai.fase = 'verifikasi';
        // Review 6466024730: pilihan target-sama yang
        // mengantre di belakang rekonsiliasi adalah pilihan
        // tertunda — verifikasi koalesensinya tidak boleh
        // melebur menjadi sukses di bawah sesi pengganti
        // tab lain. Preflight sesi yang sama seperti PUT
        // tertunda sebelum bacaan verifikasi; sesi berbeda
        // terkonfirmasi membatalkan tanpa PUT dan tanpa toast
        // palsu, sedangkan verifikasi gagal transien (review
        // 6467147286) membatalkan dengan pemberitahuan galat
        // ke operator pemrakarsa. Tampilan disegarkan
        // rekonsiliasi akhir finally pada keduanya.
        if (putTertunda) {
          const hasilPreflight = await periksaSesiPemrakarsaDiServer(
            api,
            rantai.sesiPemrakarsa,
          );
          if (rantai.dibatalkanSesi) break;
          if (terapkanDisposisiPreflight(hasilPreflight) === 'berhenti') {
            break;
          }
          if (rantai.pilihanTerakhir !== target) {
            target = rantai.pilihanTerakhir;
            generasiTarget = rantai.generasi;
            continue;
          }
        }
        const generasiSebelumVerifikasi = rantai.generasi;
        const assignmentServer = await bacaAssignmentServer();
        if (rantai.dibatalkanSesi) break;
        if (
          rantai.generasi !== generasiSebelumVerifikasi ||
          rantai.pilihanTerakhir !== target
        ) {
          // Pilihan bergerak lagi selagi verifikasi berjalan
          // (termasuk memilih nilai yang sama lagi) — pilihan
          // terbaru itu yang dilanjutkan lewat PUT + reload,
          // bukan hasil verifikasi atas snapshot lama. PUT-nya
          // melewati cek konflik pra-PUT di atas bila pilihan
          // itu antre berisiko.
          target = rantai.pilihanTerakhir;
          generasiTarget = rantai.generasi;
          continue;
        }
        if (assignmentServer === rantai.pilihanTerakhir) {
          // Review 6469202673 temuan 1 (sapuan lebur
          // koalesensi lain): sama seperti lebur di cek
          // konflik pra-PUT, rute cocok yang teramati dari
          // bacaan verifikasi ini bukan pengakuan pilihan
          // pemrakarsa — cookie bisa berganti di antara
          // preflight verifikasi di atas dan bacaan ini,
          // lalu sesi pengganti memasok nilai yang cocok
          // tanpa server pernah menerima tulis pilihan itu.
          // Cek ulang sesi pemrakarsa sesudah bacaan,
          // sebelum membersihkan galat/toast sukses:
          // berbeda batal senyap + rekonsiliasi jujur,
          // gagal toast verifikasi sesi bisa coba ulang,
          // keduanya tanpa pengakuan sukses. Pilihan yang
          // tiba selagi cek ulang berjalan dilanjutkan
          // lewat putaran berikutnya, bukan dilebur.
          const hasilCekUlang = await periksaSesiPemrakarsaDiServer(
            api,
            rantai.sesiPemrakarsa,
          );
          if (rantai.dibatalkanSesi) break;
          if (terapkanDisposisiPreflight(hasilCekUlang) === 'berhenti') {
            break;
          }
          if (
            rantai.generasi !== generasiSebelumVerifikasi ||
            rantai.pilihanTerakhir !== target
          ) {
            target = rantai.pilihanTerakhir;
            generasiTarget = rantai.generasi;
            continue;
          }
          // Review 6470121744 temuan 1: lebur koalesensi ini
          // juga tanpa PUT untuk pilihan terbaru — cocok
          // teramati dilaporkan apa adanya, bukan sukses
          // tulis. Galat percobaan sebelumnya tetap
          // dibersihkan sesudah cek ulang sesi di atas.
          if (targetSedangDihapus(target)) {
            batalKarenaHapus = true;
            perluRekonsiliasiAkhir = true;
            break;
          }
          perbaruiBaselineEgressEntitasPool(
            rantai.sesiPemrakarsa,
            provId,
            `cred:${credId}`,
            assignmentServer,
          );
          if (rantai.sesiPemilikId) {
            perbaruiBaselineEgressEntitasPool(
              rantai.sesiPemrakarsa,
              provId,
              `oauth:${rantai.sesiPemilikId}`,
              assignmentServer,
            );
          }
          galatTerakhir = null;
          cocokTeramatiTanpaPut = true;
          break;
        }
        // Review 6462316853: bacaan verifikasi ini sekaligus
        // bacaan assignment kini untuk pilihan tertunda
        // target-sama — assignment yang berbeda dari yang
        // operator lihat saat memilih (dan dari targetnya)
        // adalah simpanan konsol lain yang lebih baru, bukan
        // alasan menerbitkan PUT penimpa; assignment tak
        // terbaca menghentikan pilihan tertunda itu juga.
        // Pilihan yang tidak antre berisiko mempertahankan
        // perilaku ronde lalu (PUT diterbitkan ulang).
        if (
          rantai.pilihan.antreBerisiko &&
          !rantai.pilihan.sudahDicekKonflik
        ) {
          rantai.pilihan.sudahDicekKonflik = true;
          if (assignmentServer === undefined) {
            // Review 6469202673 temuan 2: fail-closed yang
            // sama — pilihan dilepas dengan toast +
            // rekonsiliasi segar + pending lepas, tidak
            // dipertahankan untuk diterbitkan belakangan.
            verifikasiKonflikGagal = true;
            perluRekonsiliasiAkhir = true;
            break;
          }
          if (
            assignmentServer !== rantai.pilihan.terlihat &&
            assignmentServer !== rantai.targetTerkirimTerakhir
          ) {
            perbaruiBaselineEgressEntitasPool(
              rantai.sesiPemrakarsa,
              provId,
              `cred:${credId}`,
              assignmentServer,
            );
            if (rantai.sesiPemilikId) {
              perbaruiBaselineEgressEntitasPool(
                rantai.sesiPemrakarsa,
                provId,
                `oauth:${rantai.sesiPemilikId}`,
                assignmentServer,
              );
            }
            konflikKonsolLain = true;
            perluRekonsiliasiAkhir = true;
            break;
          }
        }
        target = rantai.pilihanTerakhir;
        generasiTarget = rantai.generasi;
      }
    } finally {
      rantai.menutup = true;
      rantai.berjalan = false;
      // Review 6467147286: PUT yang sudah dicoba rantai ini
      // tetapi invalidasi kuota normalnya terlewati cabang
      // pembatalan pilihan berikutnya (preflight sesi
      // berbeda/gagal, konflik, verifikasi gagal, pembatalan
      // sesi dokumen) tetap menginvalidasi snapshot kuota
      // sesi pemilik di sini, sebelum rekonsiliasi penerima
      // di bawah — assignment mungkin sudah berubah oleh PUT
      // itu dan snapshot jalur lama tidak boleh menetap.
      // PUT pilihan yang belum terverifikasi tetap batal;
      // yang diinvalidasi hanya akibat PUT yang sudah dicoba.
      if (putBelumDiinvalidasiKuota && rantai.sesiPemilikId) {
        rantai.invalidasiKuotaTerakhir?.(rantai.sesiPemilikId);
        putBelumDiinvalidasiKuota = false;
      }
      // Review 6462316853: rekonsiliasi instance penerima
      // dijalankan saat rantai selesai SEBELUM pending
      // penerima dilepas — pilihan penerima yang tiba sesudah
      // rekonsiliasi loop terakhir dimulai (mis. target-sama
      // yang melebur) belum menyegarkan halaman penerima, dan
      // akhir konflik/verifikasi-gagal/lebur pra-PUT wajib
      // menyegarkan tampilan ke keadaan server kini. Rantai
      // yang dibatalkan pergantian sesi tidak merekonsiliasi
      // di bawah sesi penerus. Kegagalan reload tampil
      // sebagai galat halaman penerima; pending tetap dilepas.
      const perluRekonsiliasiPenerima =
        // Review 6466024730: pengecualian pembatalan
        // preflight sesi — pilihan antrean dibatalkan tanpa
        // PUT, tetapi tampilan tetap disegarkan jujur ke
        // keadaan server kini (di bawah sesi yang kini
        // berlaku), bukan dibiarkan menampilkan assignment
        // pilihan yang tidak pernah diterapkan. Pembatalan
        // sesi yang diamati dalam dokumen mempertahankan
        // perilaku lama: tanpa rekonsiliasi di sesi penerus.
        (!rantai.dibatalkanSesi || batalPreflightSesi) &&
        rantai.rekonsiliasiTerakhir !== null &&
        (perluRekonsiliasiAkhir ||
          (rantai.generasi > rantai.generasiRekonsiliasiTerakhir &&
            rantai.pilihan.instancePenerima !== rantai.instancePemilik));
      if (perluRekonsiliasiPenerima) {
        try {
          await rantai.rekonsiliasiTerakhir?.(provId);
        } catch {
          // Diabaikan: pending/penjaga tetap wajib dilepas di
          // bawah; galat reload-nya milik halaman penerima.
        }
      }
      // Review 6463615657: entri registry hanya dihapus bila
      // identitas rantai ini masih kepalanya — rantai penerus
      // yang sudah menggantikannya tidak ikut terhapus, dan
      // rantai yang dibatalkan sesi bertahan di registry
      // sampai titik ini agar pilihan sesi penerus menunggu
      // kerja terbangnya selesai.
      if (rantaiEgressPerKredensial.get(credId) === rantai) {
        rantaiEgressPerKredensial.delete(credId);
      }
      rantaiEgressHidup.delete(rantai);
      // Review 6460980223: rantai terakhir selesai — penjaga
      // keluar-dokumen dilepas bila tidak ada rantai hidup,
      // dan tanda pending instance penerima antrean dilepas
      // bersama tanda pemilik rantai ini. Review 6463615657:
      // pelepasan pending beridentitas rantai — pending
      // rantai penerus atas kredensial yang sama di instance
      // yang sama tidak ikut mati oleh cleanup ini.
      segarkanPenjagaEgress();
      for (const pendengar of rantai.pendengarSelesai) pendengar();
      rantai.pendengarSelesai.clear();
      selesaiPendingEgress(credId, rantai);
      rantai.tandaiSelesai();
    }
    // Review 6462316853: rantai sesi yang berakhir dibuang
    // jujur tanpa toast apa pun di sesi penerus — pilihan
    // belum terkirimnya tidak pernah diterbitkan dan tidak
    // diklaim berhasil/gagal. Review 6466024730: pembatalan
    // preflight sesi (pergantian sesi dari tab lain yang
    // baru diketahui lewat /me) sama: tanpa toast
    // sukses/gagal palsu di sesi pengganti.
    if (rantai.dibatalkanSesi || batalKarenaHapus) return;
    if (verifikasiSesiGagal) {
      // Review 6467147286: kegagalan verifikasi sesi transien
      // diumumkan jujur ke operator pemrakarsa (pola toast
      // verifikasi assignment gagal) — pilihan belum
      // diterapkan dan bisa dipilih lagi sesudah sesi/koneksi
      // pulih, bukan hilang senyap seperti sesi pengganti.
      const pesan = t('penyedia.jalurKeluarVerifikasiSesiGagalPesan');
      const judul = t('penyedia.jalurKeluarVerifikasiSesiGagalJudul');
      if (toast.info) toast.info(pesan, judul);
      else toast.error(pesan, judul);
    } else if (konflikKonsolLain) {
      const pesan = t('penyedia.jalurKeluarKonflikPesan');
      const judul = t('penyedia.jalurKeluarKonflikJudul');
      if (toast.info) toast.info(pesan, judul);
      else toast.error(pesan, judul);
    } else if (verifikasiKonflikGagal) {
      const pesan = t('penyedia.jalurKeluarVerifikasiGagalPesan');
      const judul = t('penyedia.jalurKeluarVerifikasiGagalJudul');
      if (toast.info) toast.info(pesan, judul);
      else toast.error(pesan, judul);
    } else if (galatTerakhir) {
      const errMsg = pesanGalatMentah(galatTerakhir);
      toast.error(t('penyedia.gagalUbahJalurKeluar', { pesan: errMsg }));
    } else if (cocokTeramatiTanpaPut) {
      // Review 6470121744 temuan 1: rute sudah sesuai
      // pilihan teramati di server tanpa tulis pilihan ini
      // — label terpisah dari sukses tulis di bawah.
      toast.success(t('penyedia.jalurKeluarSudahSesuaiPesan'), t('penyedia.jalurKeluarSudahSesuaiJudul'));
    } else {
      toast.success(t('penyedia.jalurKeluarDiperbaruiPesan'), t('penyedia.jalurKeluarDiperbarui'));
    }
  };
  const handleStrategyChange = async (newStrategy: 'round_robin' | 'priority') => {
    if (!selectedProvider) return;
    if (penyediaSedangDihapus()) return;
    const provId = selectedProvider.id;
    const sesiAsalStrategi = identitasSesiKini();
    // Ronde 8 temuan 8: kunci registry per penyedia+sesi
    // (bukan strategi tujuan) — klik kedua sebelum render
    // ulang maupun sesudah pindah tab kembali tertahan
    // sampai PUT pertama selesai; penyedia lain bebas.
    const kunciStrategi = kunciPendingOperasi(
      'simpanStrategiKredensial',
      sesiAsalStrategi,
      provId,
    );
    if (!refreshingOAuth.mulai(kunciStrategi)) return;
    setIsUpdatingStrategy(true);
    try {
      try {
        await api.providers.setCredentialStrategy(provId, newStrategy);
        // Ronde 8 temuan 1 (sapuan): strategi terkonfirmasi
        // diterbitkan ke penerima halaman aktif sesi asal
        // sebelum kunci dilepas, sebelum muat ulang apa pun.
        umumkanKonfigurasiAktif(sesiAsalStrategi, provId, {
          credential_strategy: newStrategy,
        });
      } finally {
        refreshingOAuth.selesai(kunciStrategi);
      }
      if (identitasSesiKini() === sesiAsalStrategi) {
        toast.success(t('penyedia.strategiDiubahPesan', { strategi: newStrategy === 'round_robin' ? t('penyedia.roundRobinBebanSeimbang') : t('penyedia.priorityFailoverUtamaCadangan') }), t('penyedia.strategiDiubah'));
        onUpdateProvider?.(provId, { credential_strategy: newStrategy });
      }
    } catch (err: unknown) {
      if (identitasSesiKini() !== sesiAsalStrategi) return;
      const errMsg = pesanGalatMentah(err);
      toast.error(t('penyedia.gagalPerbaruiStrategi', { pesan: errMsg }));
      // Sapuan ronde 8 temuan 7: galat transport strategi
      // menginvalidasi hasil uji di halaman aktif sesi
      // asal juga, bukan hanya instance lama ini.
      umumkanGalatKonfigurasi(sesiAsalStrategi, provId);
      // Sapuan review 6447791558: PUT gagal bisa terapan di
      // server — invalidasi hasil uji strategi lama + muat
      // ulang daftar membaca strategi sebenarnya (efek sidik
      // mencatatnya bila memang berubah).
      await onMutasiKredensial?.(provId);
      onUpdateProvider?.(provId, {});
    } finally {
      setIsUpdatingStrategy(false);
    }
  };

  const handleRefreshOAuthSession = async (sessionId: string) => {
    if (!selectedProvider) return;
    // Sapuan ronde 4 temuan 3: refresh sesi yang DELETE-nya
    // (atau DELETE penyedia induknya) sedang berjalan
    // tidak diterbitkan.
    if (sesiSedangDihapus(sessionId) || penyediaSedangDihapus()) {
      return;
    }
    const provId = selectedProvider.id;
    const sesiAsal = identitasSesiKini();
    const kunciRefresh = kunciPendingOperasi(
      'refreshOAuth',
      sesiAsal,
      provId,
      sessionId,
    );
    // B-1051 (K-10) + CodeRabbit PR #282: lapis 1 per sesi di
    // belakang tombol segarkan yang nonaktif selama refresh
    // (pola B-1027); registry modul menahan refresh kedua
    // dari instance hasil remount juga.
    if (!refreshingOAuth.mulai(kunciRefresh)) return;
    try {
      await api.providers.refreshOAuth(provId, sessionId);
      // Token baru: hasil uji + panel kuota token lama basi.
      invalidasiKuotaSesi(sessionId, sesiAsal, provId);
      if (identitasSesiKini() === sesiAsal) {
        toast.success(t('penyedia.tokenDiperbaruiPesan'), t('penyedia.tokenDiperbarui'));
      }
      await invalidasiDanMuatUlang(provId, sesiAsal);
    } catch (err: unknown) {
      const errMsg = pesanGalatMentah(err);
      if (identitasSesiKini() === sesiAsal) {
        toast.error(t('penyedia.gagalSegarkanToken', { pesan: errMsg }));
      }
      // Review 6447791558: refresh yang gagal bisa menonaktifkan
      // sesi di server-side — riwayat uji sukses lama dan panel
      // kuota tidak boleh tampil sebagai keadaan kini. Galatnya
      // tidak bisa dibedakan dari yang tidak mengubah apa pun,
      // jadi invalidasi aman + reload rincian membaca status
      // sesi sebenarnya.
      invalidasiKuotaSesi(sessionId, sesiAsal, provId);
      await invalidasiDanMuatUlang(provId, sesiAsal);
    } finally {
      refreshingOAuth.selesai(kunciRefresh);
    }
  };

  const handleMuatKuota = async (sessionId: string, refresh: boolean) => {
    if (!selectedProvider) return;
    // Sapuan ronde 5 temuan 6: muat kuota (kerja upstream)
    // atas sesi/penyedia yang DELETE-nya berjalan tidak
    // diterbitkan dari instance hasil pindah tab/remount.
    if (sesiSedangDihapus(sessionId) || penyediaSedangDihapus()) return;
    // B-1051 (keluarga K-10, temuan enumerasi kode): tombol Kuota/
    // Segarkan kuota hanya berpenjaga lapis 2 (disabled saat
    // memuat) — lapis 1 per sesi ditambahkan dengan pola yang sama.
    const provId = selectedProvider.id;
    const generasiKuota = generasiKuotaRef.current.get(sessionId) ?? 0;
    // Review 6451829319: epoch reload rincian provider saat muat
    // dimulai — reload rincian berikutnya (buka ulang laci,
    // coba lagi, sesudah mutasi) menaikkannya dan penyelesaian
    // muat ini dibuang: keadaan sesi sudah diamati ulang
    // sesudah muat ini dimulai, jadi galatnya (mis. token lama
    // sebelum refresh konsol lain) bukan keadaan kini. Bendera
    // memuat entri ini dilepas halaman saat reload itu.
    const epochReloadKuota = epochReloadKuotaRef.current.get(provId) ?? 0;
    const muatKuotaUsang = () =>
      (generasiKuotaRef.current.get(sessionId) ?? 0) !== generasiKuota ||
      (epochReloadKuotaRef.current.get(provId) ?? 0) !== epochReloadKuota;
    // Review 6452445830: guard terikat token generasi:epoch
    // (lihat kuotaBerjalanRef). Muat berjalan pada token yang
    // sama menahan klik kedua; token berbeda berarti epoch/
    // generasi sudah bergerak dan bendera memuat tampil sudah
    // dibersihkan halaman/invalidasi — klik ini muat pengganti
    // yang sah, bukan no-op.
    // Review 6453040817: muat pengganti itu TIDAK langsung
    // fetch selagi muat lama berjalan. Signal identitas per
    // muat hanya memisahkan dedup klien; dedup backend
    // (cache.klaim) tetap menunggu fetch lama dan menyajikan
    // hasil pra-reload yang sama ke request epoch baru, dan
    // cek epoch muat baru meloloskannya sebagai keadaan kini.
    // Cara jujur terkecil tanpa ubah backend: tahan fetch
    // sampai muat lama benar-benar selesai, nilai ulang
    // keusangan sesudah penahanan (epoch/generasi yang bergerak
    // lagi selagi menahan membatalkan fetch ini tanpa biaya
    // upstream), lalu fetch dengan pilihan refresh pemanggil
    // apa adanya (review 6456531246). Retry cache-eligible
    // (tombol Kuota tanpa data, refresh=false) tidak dipaksa
    // refresh=true hanya karena sempat menahan fetch:
    // pemaksaan itu melewati cache backend yang masih valid
    // dan galat upstream-nya menghilangkan data yang cache
    // itu bisa sajikan. Verifikasi segar adalah pilihan
    // eksplisit operator (tombol Segarkan sesudah data tampil,
    // refresh=true) — hanya pilihan itu yang mengganti slot
    // cache; hasil lama yang dibuang cek epoch/generasi di
    // klien tidak dengan sendirinya mengganti slot itu.
    // Registri berjalan milik halaman membuat penahanan ini
    // tetap berlaku sesudah tab unmount/remount; fallback lokal
    // uji unit tanpa induk: bendera memuat halaman tanpa entri
    // registri tetap menahan muat kedua.
    // Sapuan review 6462316853: muat kuota yang menahan
    // fetch-nya di belakang muat lama adalah kerja tertunda
    // tanpa ikatan sesi — fetch tertunda itu tidak boleh
    // terbit di bawah sesi penerus, dan hasil muat sesi lama
    // tidak boleh mendarat sesudah sesi berganti.
    const sesiMuatKuota = identitasSesiKini();
    const sesiKuotaBerubah = () => identitasSesiKini() !== sesiMuatKuota;
    // Ronde 7 temuan 5 (pola sejenis): versi
    // penghapusan terkonfirmasi penyedia pemilik +
    // sesi ini ditangkap saat muat diterima — DELETE
    // yang selesai selagi muat pengganti menahan/
    // fetch berjalan membuat muat ini usang sebelum
    // dispatch maupun sebelum hasilnya mendarat,
    // walau kunci DELETE-nya sudah lepas dan epoch
    // kuota halaman belum bergerak.
    const versiHapusKuotaAwal = JSON.stringify([
      versiEntitasTerhapus('penyedia', provId, sesiMuatKuota),
      versiEntitasTerhapus('sesiOAuth', sessionId, sesiMuatKuota),
    ]);
    const targetKuotaTerhapus = () =>
      versiHapusKuotaAwal !==
      JSON.stringify([
        versiEntitasTerhapus('penyedia', provId, sesiMuatKuota),
        versiEntitasTerhapus('sesiOAuth', sessionId, sesiMuatKuota),
      ]);
    // Ronde 13 temuan 6: token memuat identitas instance
    // pemilik — epoch/generasi numerik yang kebetulan
    // sama sesudah remount penuh bukan klik duplikat
    // instance yang sama, melainkan muat pengganti yang
    // wajib menahan di belakang muat lama.
    const tokenKuota = `${instanceTabId}:${generasiKuota}:${epochReloadKuota}`;
    const berjalan = kuotaBerjalanRef.current.get(sessionId);
    if (berjalan?.token === tokenKuota) return;
    if (kuotaPerSesi[sessionId]?.memuat && berjalan === undefined) return;
    let tandaiSelesai!: () => void;
    const selesai = new Promise<void>((resolve) => {
      tandaiSelesai = resolve;
    });
    const entriBerjalan: MuatKuotaBerjalan = { token: tokenKuota, selesai };
    kuotaBerjalanRef.current.set(sessionId, entriBerjalan);
    setKuotaPerSesi((prev) => ({
      ...prev,
      // providerId pemilik dicatat agar reload rincian provider
      // ini saja yang membersihkan galat entri ini (halaman).
      [sessionId]: {
        ...prev[sessionId],
        memuat: true,
        galat: undefined,
        percobaanGagal: undefined,
        providerId: provId,
        egressPoolId:
          oauthSessions.find((sesi) => sesi.id === sessionId)
            ?.egress_pool_id ?? null,
      },
    }));
    // Review 6463615657: muat yang dibatalkan pergantian
    // sesi/generasi/epoch ditandai usang; bendera memuat yang
    // sudah diatur di atas dilepas finally di bawah hanya
    // bila entri ini masih pemilik registri berjalan. Tanpa
    // itu entri sesi menetap memuat:true sesudah registri
    // dibersihkan finally dan guard muat menolak klik Kuota
    // berikutnya sampai reload rincian/pindah halaman.
    let muatKuotaDibatalkanUsang = false;
    // Review 6469202673 sapuan temuan 1: muat tertunda yang
    // melewati preflight sesi wajib cek ulang sesi sesudah
    // fetch-nya, sebelum hasilnya diakui/ditampilkan —
    // lihat titik pendaratan hasil di bawah.
    const muatKuotaTertunda = berjalan !== undefined;
    try {
      if (berjalan) {
        await berjalan.selesai;
        // Epoch/generasi bergerak lagi selagi menahan: muat ini
        // sudah usang sebelum fetch-nya terbit — jangan fetch.
        if (muatKuotaUsang() || sesiKuotaBerubah() || targetKuotaTerhapus()) {
          muatKuotaDibatalkanUsang = true;
          return;
        }
        // Sapuan review 6466024730: fetch kuota yang tertunda
        // di belakang muat lama adalah kerja tertunda yang
        // sama seperti PUT antrean egress — ikatan sesi dalam
        // dokumen tidak mengetahui login di tab lain yang
        // mengganti cookie selagi fetch ini menahan. Sebelum
        // fetch tertunda terbit, identitas sesi kini
        // diverifikasi langsung dari server (/me ber-signal,
        // tanpa dedup — review 6467147286) dan dicocokkan
        // dengan sesi pemrakarsa muat ini. Sesi berbeda
        // terkonfirmasi membatalkan fetch senyap tanpa
        // menerbitkannya di bawah sesi pengganti; verifikasi
        // yang gagal transien juga menahan fetch
        // (fail-closed) TETAPI mengisi galat panel kuota agar
        // operator tahu muatnya belum berjalan dan bisa
        // memuat lagi — panel kosong tidak terhapus senyap.
        // Fetch seketika tanpa penahanan tidak perlu
        // preflight: terbit saat klik di bawah sesi saat itu.
        // Review 6468155377: preflight ini adalah await
        // TERAKHIR sebelum fetch kuota tertunda diterbitkan
        // di bawah — di antara preflight lolos dan dispatch
        // fetch hanya ada cek sinkron usang/sesi dan cabang
        // disposisi tiga arah, tanpa await perantara apa
        // pun. Jangan sisipkan await (bacaan/penantian lain)
        // di antara keduanya tanpa memindahkan/mengulang
        // preflight ke tepat sebelum dispatch; urutan ini
        // dikunci spec review 6468155377. Sisa jendela
        // balapan preflight→fetch sama seperti PUT antrean:
        // sesi yang berganti sesudah preflight lolos tetapi
        // sebelum fetch tiba masih bisa membuat fetch itu
        // memakai kredensial OAuth tersimpan untuk kerja
        // upstream (cache miss/refresh sah) — penutupan
        // penuh butuh ikatan sesi di server, didisposisi
        // koordinator ke backlog B-1978 (termasuk perluasan
        // cakupan muat kuota tertunda ini).
        const hasilPreflightKuota = await periksaSesiPemrakarsaDiServer(
          api,
          sesiMuatKuota,
        );
        if (muatKuotaUsang() || sesiKuotaBerubah() || targetKuotaTerhapus()) {
          muatKuotaDibatalkanUsang = true;
          return;
        }
        if (hasilPreflightKuota === 'berbeda') {
          muatKuotaDibatalkanUsang = true;
          return;
        }
        if (hasilPreflightKuota === 'gagal') {
          // Galat panel yang sama seperti kegagalan transport
          // fetch kuota di bawah: snapshot lama (bila ada)
          // dipertahankan di bawah pemberitahuan galat,
          // bendera memuat lepas, tombol aktif lagi untuk
          // muat ulang sesudah revalidasi. Bendera usang
          // TIDAK disetel agar finally tidak menghapus entri
          // galat ini.
          setKuotaPerSesi((prev) => ({
            ...prev,
            [sessionId]: {
              ...prev[sessionId],
              memuat: false,
              galat: true,
              providerId: provId,
            },
          }));
          return;
        }
        // Ronde 6 temuan 8: muat kuota pengganti yang
        // menunggu pemeriksaan awal tidak diterbitkan
        // bila sesi/penyedia mulai dihapus selagi
        // menunggu — tepat sebelum dispatch fetch.
        if (
          deletingSessionIdRef.current === sessionId ||
          pendingOperasiBerjalan(
            kunciPendingOperasi(
              'hapusSesiOAuth',
              sesiMuatKuota,
              provId,
              sessionId,
            ),
          ) ||
          pendingOperasiBerjalan(
            kunciPendingOperasi('hapusPenyedia', sesiMuatKuota, provId),
          )
        ) {
          muatKuotaDibatalkanUsang = true;
          return;
        }
      }
      // Review 6452445830: signal identitas per muat memisahkan
      // request jaringan antar-epoch/generasi — GET identik
      // tanpa signal berbagi promise dedup klien, sehingga muat
      // epoch baru bisa meminjam penyelesaian (termasuk galat)
      // muat pra-reload. Signal tidak pernah diabort: cek
      // generasi+epoch di bawah tetap menilai sukses/gagalnya.
      // Pilihan refresh pemanggil diteruskan apa adanya walau
      // muat ini sempat menahan fetch (review 6456531246 di
      // atas) — penahanan memisahkan dedup backend, bukan
      // menaikkan retry cache-eligible menjadi verifikasi
      // segar paksa.
      const data = await api.providers.oauthSessionQuota(
        provId,
        sessionId,
        refresh,
        new AbortController().signal,
      );
      // Sesi di-refresh/dihapus/diganti jalurnya selagi muat
      // berjalan, atau rincian provider dimuat ulang
      // sesudahnya: hasil ini milik keadaan lama, jangan
      // hidupkan panelnya lagi.
      if (muatKuotaUsang() || sesiKuotaBerubah() || targetKuotaTerhapus()) {
        muatKuotaDibatalkanUsang = true;
        return;
      }
      // Review 6469202673 sapuan temuan 1: hasil fetch kuota
      // tertunda yang bertumpu preflight di atas tidak boleh
      // diakui/ditampilkan hanya berdasar bacaan itu —
      // cookie bisa berganti di antara preflight dan fetch,
      // lalu sesi pengganti memasok hasil yang tampil
      // sebagai hasil muat pemrakarsa. Cek ulang sesi
      // pemrakarsa sesudah fetch, sebelum hasil mendarat:
      // berbeda hasil dibuang senyap sebagai usang (entri
      // kosong dihapus finally, snapshot lama dipertahankan
      // apa adanya), gagal galat panel yang bisa dimuat
      // ulang tanpa mengakui hasil itu. Fetch seketika
      // tanpa penahanan tidak melewati preflight dan tidak
      // dicek ulang, sama seperti sebelumnya. (Probe/uji
      // model di halaman penyedia juga dispatch seketika
      // tanpa antrean/preflight dan hasilnya adalah respons
      // probe itu sendiri, bukan bacaan sesudah preflight —
      // sapuan menemukan tidak ada pengakuan semacam itu
      // di sana.)
      if (muatKuotaTertunda) {
        const hasilCekUlangKuota =
          await periksaSesiPemrakarsaDiServer(api, sesiMuatKuota);
        if (muatKuotaUsang() || sesiKuotaBerubah() || targetKuotaTerhapus()) {
          muatKuotaDibatalkanUsang = true;
          return;
        }
        if (hasilCekUlangKuota === 'berbeda') {
          muatKuotaDibatalkanUsang = true;
          return;
        }
        if (hasilCekUlangKuota === 'gagal') {
          // Review 6470121744 temuan 2 — keputusan
          // fail-closed dipertahankan dan batasnya eksplisit:
          // fetch di atas bisa sudah sukses di server
          // (termasuk kerja upstream/cache terisi), tetapi
          // hasil yang sesinya belum terverifikasi TIDAK
          // diterbitkan/ditampilkan, dan respons asli itu
          // tidak disimpan untuk dipulihkan retry. Pemulihan
          // yang terlihat: galat panel ini tampil di atas
          // snapshot lama yang dipertahankan spread prev
          // (berstempel diambil_pada), memuat lepas sehingga
          // tombol Kuota cache-eligible (dan Segarkan bila
          // snapshot ada) aktif lagi, dan muat ulang adalah
          // fetch BARU — bukan pemulihan respons yang hilang
          // ini. Jalur itu dikunci spec review 6470121744.
          setKuotaPerSesi((prev) => ({
            ...prev,
            [sessionId]: {
              ...prev[sessionId],
              memuat: false,
              galat: true,
              providerId: provId,
            },
          }));
          return;
        }
      }
      // Review 6458630649: kegagalan upstream tiba sebagai DTO
      // HTTP 200 berstatus selain ok/tidak_ada_data (token
      // kedaluwarsa, akses ditolak, egress tidak tersedia,
      // gagal — lihat StatusKuotaSesi). DTO semacam itu tidak
      // boleh mengganti snapshot usable terakhir yang tampil:
      // snapshot dipertahankan (berstempel diambil_pada di
      // panelnya) dan kegagalan percobaan ini dicatat terpisah
      // sebagai percobaanGagal untuk pemberitahuan jujur di
      // atasnya, pola yang sama seperti galat transport di
      // bawah. Tanpa snapshot usable sebelumnya DTO gagal itu
      // sendiri yang tampil. Status ok/tidak_ada_data adalah
      // keadaan usable (konvensi dataSah halaman) dan
      // menggantikan snapshot seperti biasa.
      const dataUsable =
        data.status === 'ok' || data.status === 'tidak_ada_data';
      setKuotaPerSesi((prev) => {
        const lama = prev[sessionId];
        const snapshotUsable =
          lama?.data &&
          (lama.data.status === 'ok' ||
            lama.data.status === 'tidak_ada_data')
            ? lama.data
            : undefined;
        if (!dataUsable && snapshotUsable) {
          return {
            ...prev,
            [sessionId]: {
              ...lama,
              memuat: false,
              data: snapshotUsable,
              percobaanGagal: data,
              providerId: provId,
              egressPoolId: lama?.egressPoolId ?? null,
            },
          };
        }
        return {
          ...prev,
          [sessionId]: { memuat: false, data, providerId: provId, egressPoolId: lama?.egressPoolId ?? null },
        };
      });
    } catch {
      if (muatKuotaUsang() || sesiKuotaBerubah() || targetKuotaTerhapus()) {
        muatKuotaDibatalkanUsang = true;
        return;
      }
      // Review 6470121744 temuan 3: catch muat kuota
      // TERTUNDA sebelumnya hanya memeriksa identitas lokal
      // lalu menulis galat — fetch tertunda yang gagal saat
      // cookie sudah berganti di tab lain (event identitas
      // lokal belum datang) menampilkan galat untuk keadaan
      // sesi baru. Samakan dengan jalur sukses muat
      // tertunda: periksa sesi pemrakarsa di server sebelum
      // menulis galat. Berbeda batal tanpa galat (usang:
      // entri kosong dihapus finally, snapshot lama utuh);
      // gagal/sama tulis galat seperti sebelumnya. Gerbang
      // muatKuotaTertunda dipertahankan agar muat seketika
      // tanpa penahanan tidak menambah request /me tiap
      // kegagalan jaringan. Sapuan catch tertunda lain
      // tahap 3: rantai egress sudah tiga arah di semua
      // titiknya dan akhir galat PUT-nya digerbang
      // pembatalan sesi; probe egress dispatch seketika
      // tanpa antrean/preflight. Sesudah await cek ini
      // identitas lokal/generasi dinilai ulang seperti
      // titik cek lain.
      if (muatKuotaTertunda) {
        const hasilCekCatchKuota =
          await periksaSesiPemrakarsaDiServer(api, sesiMuatKuota);
        if (muatKuotaUsang() || sesiKuotaBerubah() || targetKuotaTerhapus()) {
          muatKuotaDibatalkanUsang = true;
          return;
        }
        if (hasilCekCatchKuota === 'berbeda') {
          muatKuotaDibatalkanUsang = true;
          return;
        }
      }
      // Kegagalan jaringan/request: DTO kuota tidak tiba sama
      // sekali. Galat lokal yang jujur tampil di atas panel lama
      // bila ada (review 6457592944); status gagal DI DALAM DTO
      // (respons 200) ditangani jalur sukses di atas.
      setKuotaPerSesi((prev) => ({
        ...prev,
        [sessionId]: { ...prev[sessionId], memuat: false, galat: true },
      }));
    } finally {
      // Review 6452445830: hanya lepas guard milik muat ini —
      // finally muat lama tidak menghapus guard penggantinya.
      // Promise selesai selalu di-resolve agar muat pengganti
      // yang menahan fetch-nya terbangun pada semua jalur.
      // Review 6463615657: muat usang yang masih pemilik
      // registri melepas bendera memuat entrinya di sini
      // (jalur sukses, galat, dan penahanan sama) — muat
      // pengganti yang sudah mendaftar sebagai pemilik baru
      // tidak terpengaruh, dan entri yang sudah dihapus
      // invalidasi/pembersih epoch tidak dihidupkan lagi.
      if (kuotaBerjalanRef.current.get(sessionId) === entriBerjalan) {
        kuotaBerjalanRef.current.delete(sessionId);
        if (muatKuotaDibatalkanUsang) {
          setKuotaPerSesi((prev) => {
            const entri = prev[sessionId];
            if (!entri?.memuat) return prev;
            // Review 6466024730: entri yang belum memiliki
            // data maupun galat (muat pertama dibatalkan
            // usang, mis. identitas sesi berubah selagi
            // berjalan) dihapus seluruhnya — menyisakannya
            // dengan memuat:false membuat panel menetap
            // menampilkan "memuat kuota" tanpa spinner
            // walau tombol Kuota sudah aktif lagi. Entri
            // yang sudah berisi hasil/galat dipertahankan
            // isinya, hanya bendera memuat yang dilepas.
            if (!entri.data && !entri.galat) {
              const berikut = { ...prev };
              delete berikut[sessionId];
              return berikut;
            }
            return {
              ...prev,
              [sessionId]: { ...entri, memuat: false },
            };
          });
        }
      }
      tandaiSelesai();
    }
  };

  const handleToggleOAuthSession = async (session: OAuthSession) => {
    if (!selectedProvider) return;
    if (sesiSedangDihapus(session.id) || penyediaSedangDihapus()) {
      return;
    }
    // B-984: pertahanan lapis kedua di belakang tombol sesi yang
    // nonaktif — tidak ada PUT toggle kedua atas sesi yang sama
    // selama PUT pertamanya berjalan.
    if (!togglingSession.mulai(session.id)) return;
    const provId = selectedProvider.id;
    const sesiAsal = identitasSesiKini();
    try {
      const hasilToggle = await api.providers.toggleOAuthSession(
        provId,
        session.id,
        !session.enabled,
      );
      // Ronde 20 temuan 7: backend mengubah sesi +
      // kredensial terkait bersamaan — baseline kedua
      // entitas diperbarui sebelum GET konfirmasi agar
      // perubahan yang sama tidak dihitung kedua kali.
      perbaruiBaselineEnabledEntitasPool(
        sesiAsal,
        provId,
        `oauth:${session.id}`,
        hasilToggle.enabled,
        `${session.egress_pool_id ?? ''}|${hasilToggle.enabled ? 1 : 0}|${session.credential_id ?? ''}`,
      );
      if (session.credential_id) {
        const terkait = credentials.find(
          (c) => c.id === session.credential_id,
        );
        perbaruiBaselineEnabledEntitasPool(
          sesiAsal,
          provId,
          `cred:${session.credential_id}`,
          hasilToggle.enabled,
          terkait
            ? `${terkait.egress_pool_id ?? ''}|${hasilToggle.enabled ? 1 : 0}`
            : `?|${hasilToggle.enabled ? 1 : 0}`,
        );
      }
      if (identitasSesiKini() !== sesiAsal) return;
      toast.success(!session.enabled ? t('penyedia.akunDiaktifkan', { email: session.account_email }) : t('penyedia.akunDialihkanSiaga', { email: session.account_email }), t('penyedia.statusAkunDiubah'));
      // FE-22: hitungan akun aktif pada ringkasan pool berubah.
      // Review 6445528173: pool aktif berubah → hasil uji lama
      // provider ini diinvalidasi lewat callback yang sama.
      await invalidasiDanMuatUlang(provId, sesiAsal);
    } catch (err: unknown) {
      if (identitasSesiKini() !== sesiAsal) return;
      const errMsg = pesanGalatMentah(err);
      toast.error(t('penyedia.gagalUbahStatusAkun', { pesan: errMsg }));
      // Sapuan review 6447791558: toggle gagal bisa terapan di
      // server — invalidasi aman + reload status sebenarnya.
      await invalidasiDanMuatUlang(provId, sesiAsal);
    } finally {
      togglingSession.selesai(session.id);
    }
  };

  const handleDeleteOAuthSession = async (session: OAuthSession) => {
    if (!selectedProvider) return;
    if (penyediaSedangDihapus()) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — hapus kedua selagi konfirmasi/
    // DELETE pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan DELETE kedua.
    if (deletingSessionIdRef.current !== null) return;
    const provId = selectedProvider.id;
    const sesiAsal = identitasSesiKini();
    // Ronde 5 temuan 6: kunci registry sebelum konfirmasi
    // — refresh/toggle/kuota sesi ini terkunci di
    // instance hasil pindah tab; batal/gagal melepasnya.
    const kunciHapus = kunciPendingOperasi(
      'hapusSesiOAuth',
      sesiAsal,
      provId,
      session.id,
    );
    if (!refreshingOAuth.mulai(kunciHapus)) return;
    deletingSessionIdRef.current = session.id;
    try {
      const confirmed = await confirmModal({
        title: t('penyedia.hapusAkunJudul', { email: session.account_email }),
        message: t('penyedia.hapusAkunPesan'),
        confirmText: t('penyedia.hapusAkun'),
        danger: true,
      });
      // Ronde 10 temuan 4: konfirmasi terikat sesi
      // pembuka dialog; kunci asal lepas di finally.
      if (!confirmed || identitasSesiKini() !== sesiAsal) return;
      await api.providers.deleteOAuthSession(provId, session.id);
      // Ronde 7 temuan 5: umumkan penghapusan
      // terkonfirmasi — versi hapusnya membatalkan
      // antrean PUT egress + muat kuota tertunda sesi
      // ini.
      umumkanEntitasTerhapus('sesiOAuth', session.id, sesiAsal);
      // Ronde 20 temuan 7: baseline sesi + kredensial
      // terkait yang ikut terhapus dibuang.
      hapusBaselineEntitasPool(sesiAsal, provId, `oauth:${session.id}`);
      if (session.credential_id) {
        hapusBaselineEntitasPool(
          sesiAsal,
          provId,
          `cred:${session.credential_id}`,
        );
      }
      invalidasiKuotaSesi(session.id, sesiAsal, provId);
      if (identitasSesiKini() !== sesiAsal) return;
      toast.success(t('penyedia.akunDihapusPesan', { email: session.account_email }), t('penyedia.akunDihapus'));
      // FE-22: hitungan akun pada ringkasan pool berubah.
      // Sapuan ronde 4 temuan 1: sesi terhapus dibuang
      // dari cache ringkasan sebelum GET konfirmasi.
      await invalidasiDanMuatUlang(provId, sesiAsal, session.id);
    } catch (err: unknown) {
      if (identitasSesiKini() !== sesiAsal) return;
      const errMsg = pesanGalatMentah(err);
      toast.error(t('penyedia.gagalHapusAkun', { pesan: errMsg }));
      // Sapuan review 6447791558: DELETE gagal bisa terapan di
      // server — panel kuota + hasil uji sesi itu basi.
      invalidasiKuotaSesi(session.id, sesiAsal, provId);
      await invalidasiDanMuatUlang(provId, sesiAsal);
    } finally {
      deletingSessionIdRef.current = null;
      refreshingOAuth.selesai(kunciHapus);
    }
  };

  const handleCreateKey = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 — submit kedua saat
    // penyimpanan kredensial pertama berjalan ditolak di handler.
    if (isSavingKey) return;
    if (!selectedProvider) return;
    if (penyediaSedangDihapus()) return;
    // B-690 (Fase 35): pertahanan lapis kedua di belakang tombol
    // submit yang nonaktif — submit formulir inline adalah tulis
    // yang membawa egress_pool_id pilihan operator; selama
    // sumber pools terkunci (B-682), pilihan itu bisa berasal
    // dari daftar basi, jadi tidak ada tulis kredensial dari
    // formulir ini sama sekali. Pilihan TIDAK dikosongkan
    // diam-diam: kredensial tersimpan tanpa pool yang operator
    // kira terpilih adalah sukses yang tidak jujur.
    if (poolsTerkunci) return;
    // Ronde 11 temuan 3+5: metode berubah sesudah form
    // dibuka / pool yatim / pool sedang dihapus menahan
    // submit di handler juga (klik + fireEvent.submit).
    if (metodeBerubah || poolInlineYatim || poolInlineDihapus) return;
    // Ronde 13 temuan 1: draf OAuth tidak pernah
    // terkirim ke target non-Google aktual.
    if (
      (modeDrafOAuth && !bolehOAuthGoogle) ||
      (inlineAuthTab === 'authlogin' && portalOAuthTidakDidukung)
    ) {
      toast.error(t('penyedia.oauthGoogleDitolak'));
      return;
    }
    // Sapuan ronde 6 temuan 6: pool pilihan form inline
    // yang DELETE-nya berjalan tidak menerima
    // kredensial baru.
    if (
      inlineEgressPoolId &&
      pendingOperasiBerjalan(
        kunciPendingOperasi(
          'hapusPool',
          identitasSesiKini(),
          inlineEgressPoolId,
        ),
      )
    ) {
      return;
    }
    const keyLabel = labelEdit === null ? labelTampil : labelEdit.trim() || (modeDrafOAuth ? t('penyedia.tokenSesiAntigravity') : inlineAuthTab === 'authlogin' ? t('penyedia.kredensialMasukAuth') : t('penyedia.namaBawaanKunciUtama'));
    const keySecret = inlineAuthTab === 'apikey'
      ? newKeyForm.api_key.trim()
      : (authExtractedToken.trim() || authFallbackInput.trim());

    // Ronde 21 temuan 2 + ronde 22 temuan 3: pintu
    // inline tidak POST ke template Azure belum diisi
    // atau target yang vendornya berubah dari awal form.
    const alasanTargetInline = alasanTargetPoolTidakSah(
      presetAwalFormRef.current,
      selectedProvider,
    );
    if (alasanTargetInline) {
      toast.error(
        t(
          alasanTargetInline === 'vendor'
            ? 'penyedia.targetVendorBerubah'
            : 'penyedia.targetEndpointBelumLengkap',
          {
            nama:
              selectedProvider.display_name || selectedProvider.name,
          },
        ),
      );
      return;
    }
    if (!keySecret) {
      setGalatSecret(true);
      toast.error(t('penyedia.secretWajib'), t('penyedia.dataKredensialTidakLengkap'));
      return;
    }
    setGalatSecret(false);

    setIsSavingKey(true);
    const generasiSimpan = generasiInlineRef.current;
    const provId = selectedProvider.id;
    const sesiAsal = identitasSesiKini();
    try {
      // Ronde 7 temuan 6 + ronde 8 temuan 5/10: dedup POST
      // tambah kredensial lewat helper bersama ketiga
      // pintu (registry modul per penyedia+sesi, tanpa
      // secret/token/URL proksi di kunci, kunci hanya
      // selama POST) — Batal + buka lagi mereset indikator
      // form baru, POST kedua ke penyedia yang sama tidak
      // diterbitkan selagi POST pertama berjalan, dan
      // penolakannya dijelaskan, bukan senyap.
      const hasilTambah = await tambahKredensialTerjaga(
        provId,
        sesiAsal,
        async () => {
          if (modeDrafOAuth) {
            const oauthRes = await api.providers.oauthExchange(provId, {
              code: keySecret,
              egress_pool_id: inlineEgressPoolId || undefined,
            });
            if (oauthRes.session?.id) {
              catatBaselineSesiOAuth(sesiAsal, provId, oauthRes.session);
            }
            // Ronde 10 temuan 5: toast di dalam callback
            // POST pun terikat sesi asal.
            if (identitasSesiKini() === sesiAsal) {
              toast.success(t('penyedia.akunGoogleDihubungkan', { email: oauthRes.account_email || 'Antigravity' }), t('penyedia.akunDihubungkan'));
            }
          } else {
            const dtoKredensial = await api.credentials.create(provId, {
              label: keyLabel,
              api_key: keySecret,
              egress_pool_id: inlineEgressPoolId || undefined,
            });
            if (dtoKredensial?.id) {
              catatBaselineKredensial(sesiAsal, provId, dtoKredensial);
            }
            if (identitasSesiKini() === sesiAsal) {
              toast.success(t('penyedia.kredensialDitambahkanEnkripsi'), t('penyedia.kredensialDitambahkan'));
            }
          }
        },
      );
      if (!hasilTambah.dijalankan) {
        if (identitasSesiKini() !== sesiAsal) return;
        // Draf penerus tetap utuh + bisa disunting; simpan
        // kembali aktif sesudah POST pertama selesai.
        if (toast.info) {
          toast.info(t('penyedia.kredensialSedangDisimpan'));
        } else {
          toast.error(t('penyedia.kredensialSedangDisimpan'));
        }
        return;
      }
      if (generasiInlineRef.current === generasiSimpan) {
        resetInlineForm();
      }
      // FE-22: kredensial/sesi baru mengubah hitungan ringkasan pool.
      await invalidasiDanMuatUlang(provId, sesiAsal);
    } catch (err: unknown) {
      if (identitasSesiKini() !== sesiAsal) return;
      const errMsg = pesanGalatMentah(err);
      toast.error(t('penyedia.gagalTambahKredensial', { pesan: errMsg }));
      // Sapuan review 6447791558: buat kredensial/sesi yang
      // gagal bisa terapan di server — pool mungkin berubah,
      // jadi hasil uji lama diinvalidasi + rincian dimuat ulang
      // (form tetap terbuka untuk percobaan operator).
      await invalidasiDanMuatUlang(provId, sesiAsal);
    } finally {
      if (generasiInlineRef.current === generasiSimpan) {
        setIsSavingKey(false);
      }
    }
  };

  const formatExpiry = (expiresAtStr?: string) => {
    if (!expiresAtStr) return null;
    const expiresAt = new Date(expiresAtStr).getTime();
    // B-967: nilai terhadap state detak `sekarang`, bukan Date.now()
    // sesaat — lencana berubah status saat detak melewati kedaluwarsa.
    const diffMs = expiresAt - sekarang;
    if (diffMs <= 0) {
      return { text: t('penyedia.kedaluwarsaMenunggu'), color: 'text-red-400 bg-red-500/10 border-red-500/30' };
    }
    const diffMins = Math.round(diffMs / 60000);
    if (diffMins <= 15) {
      return { text: t('penyedia.kedaluwarsaDalamMenit', { menit: diffMins }), color: 'text-amber-400 bg-amber-500/10 border-amber-500/30' };
    }
    const hours = Math.floor(diffMins / 60);
    const mins = diffMins % 60;
    return {
      text: hours > 0 ? t('penyedia.aktifDalamJamMenit', { jam: hours, menit: mins }) : t('penyedia.aktifDalamMenit', { menit: mins }),
      color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
    };
  };

  const currentStrategy = selectedProvider?.credential_strategy || 'round_robin';

  return (
    <div className="space-y-3">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-text-primary flex items-center gap-1.5 min-w-0">
          <KeyRound className="w-3.5 h-3.5 text-accent-text flex-shrink-0" />
          <span className="truncate">{t('penyedia.kredensialPoolAkun')}</span>
        </span>
        {!isAddingKeyInline && (gagalMuat || directCredentials.length > 0 || oauthSessions.length > 0) && (
          <button
            type="button"
            onClick={bukaFormTambahInline}
            disabled={deletingProviderIds.has(selectedProvider.id)}
            className="px-2.5 py-1.5 min-h-[44px] sm:min-h-[38px] whitespace-nowrap shrink-0 rounded-lg bg-accent text-white font-bold hover:bg-accent-hover transition-colors flex items-center gap-1 text-xs"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>{isAntigravity ? t('penyedia.hubungkanAkunGoogle') : t('penyedia.tambahKunciTombol')}</span>
          </button>
        )}
      </div>

      {/* Universal Credential Strategy Control */}
      <div className="p-3 sm:p-5 rounded-xl border border-border bg-bg-surface-2/60 space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-accent-text flex-shrink-0" />
            <div>
              <span className="text-xs font-bold text-text-primary block">{t('penyedia.strategiRotasi')}</span>
              <span className="text-label text-text-muted">
                {t('penyedia.strategiRotasiDeskripsi')}
              </span>
            </div>
          </div>
          {/* Sapuan review 6459848875: dua tombol strategi
              whitespace-nowrap bersama melampaui isi panel pada
              viewport 320px — kelompoknya boleh membungkus. */}
          <div className="flex flex-wrap items-center gap-2 bg-bg-surface p-1 rounded-lg border border-border">
            <button
              type="button"
              aria-pressed={currentStrategy === 'round_robin'}
              disabled={isUpdatingStrategy || strategiBerjalanRegistry || deletingProviderIds.has(selectedProvider.id)}
              onClick={() => handleStrategyChange('round_robin')}
              className={`px-2 py-1 min-h-[44px] sm:min-h-[28px] rounded-md whitespace-nowrap text-label font-semibold transition-colors flex items-center gap-1.5 ${
                currentStrategy === 'round_robin'
                  ? 'bg-accent text-white shadow-sm'
                  : 'text-text-muted hover:text-white'
              }`}
            >
              <RotateCcw className="w-3 h-3 shrink-0" />
              {t('penyedia.roundRobin5050')}
            </button>
            <button
              type="button"
              aria-pressed={currentStrategy === 'priority'}
              disabled={isUpdatingStrategy || strategiBerjalanRegistry || deletingProviderIds.has(selectedProvider.id)}
              onClick={() => handleStrategyChange('priority')}
              className={`px-2 py-1 min-h-[44px] sm:min-h-[28px] rounded-md whitespace-nowrap text-label font-semibold transition-colors flex items-center gap-1.5 ${
                currentStrategy === 'priority'
                  ? 'bg-accent text-white shadow-sm'
                  : 'text-text-muted hover:text-white'
              }`}
            >
              <Sliders className="w-3 h-3 shrink-0" />
              {t('penyedia.priorityFailover')}
            </button>
          </div>
        </div>
        <p className="text-label text-text-secondary leading-relaxed pl-6">
          {currentStrategy === 'round_robin'
            ? t('penyedia.strategiRoundRobinDeskripsi')
            : t('penyedia.strategiPriorityDeskripsi')}
        </p>
      </div>

      {/* Form Tambah Kredensial / Akun Baru Inline */}
      {isAddingKeyInline && (
        <FormTambahKredensial
          isAntigravity={isAntigravity}
          modeOAuth={modeDrafOAuth}
          metodeBerubah={metodeBerubah}
          portalOAuthTidakDidukung={portalOAuthTidakDidukung}
          poolInlineYatim={poolInlineYatim}
          poolInlineDihapus={poolInlineDihapus}
          isCustomProvider={isCustomProvider}
          inlineAuthTab={inlineAuthTab}
          setInlineAuthTab={(tab) => {
            setInlineAuthTab(tab);
            // Ronde 15 temuan 2: metode aktif satu sumber
            // kebenaran — tab OAuth pada target Google
            // mengirim oauthExchange, tab API key tidak.
            setModeDrafOAuth(tab === 'authlogin' && bolehOAuthGoogle);
          }}
          handleCreateKey={handleCreateKey}
          labelTampil={labelTampil}
          setLabelEdit={setLabelEdit}
          matchedPreset={matchedPreset}
          showNewKeySecret={showNewKeySecret}
          setShowNewKeySecret={setShowNewKeySecret}
          newKeyForm={newKeyForm}
          setNewKeyForm={(berikut) => {
            if (galatSecret) setGalatSecret(false);
            setNewKeyForm(berikut);
          }}
          galatSecret={galatSecret}
          authFallbackInput={authFallbackInput}
          handleInlineFallbackChange={handleInlineFallbackChange}
          authExtractedToken={authExtractedToken}
          authExtractionHint={authExtractionHint}
          poolsTerkunci={poolsTerkunci}
          inlineEgressPoolId={inlineEgressPoolId}
          setInlineEgressPoolId={setInlineEgressPoolId}
          egressPools={egressPools}
          resetInlineForm={resetInlineForm}
          isSavingKey={isSavingKey}
          submitTertahan={tambahKredensialTertahan && !isSavingKey}
        />
      )}

      <KartuSesiOAuth
        oauthSessions={oauthSessions}
        credentials={credentials}
        currentStrategy={currentStrategy}
        peringkatCadangan={peringkatCadangan}
        formatExpiry={formatExpiry}
        refreshingOAuthIds={refreshingOAuthIds}
        kuotaPerSesi={kuotaPerSesi}
        togglingSessionIds={togglingSession.ids}
        deletingSessionIds={deletingSessionIds}
        poolsTerkunci={poolsTerkunci}
        egressPendingIds={egressPending.ids}
        egressPools={egressPools}
        handleToggleOAuthSession={handleToggleOAuthSession}
        handleRefreshOAuthSession={handleRefreshOAuthSession}
        handleMuatKuota={handleMuatKuota}
        handleDeleteOAuthSession={handleDeleteOAuthSession}
        handleUpdateAccountEgress={handleUpdateAccountEgress}
      />

      <PoolKredensialStandar
        directCredentials={directCredentials}
        oauthSessions={oauthSessions}
        currentStrategy={currentStrategy}
        peringkatCadangan={peringkatCadangan}
        copiedTokenId={copiedTokenId}
        tandaiTersalinToken={tandaiTersalinToken}
        copyWithFeedback={copyWithFeedback}
        togglingKeyIds={togglingKeyIds}
        deletingKeyIds={deletingKeyIds}
        handleToggleKey={handleToggleKey}
        handleDeleteKey={handleDeleteKey}
        poolsTerkunci={poolsTerkunci}
        egressPendingIds={egressPending.ids}
        egressPools={egressPools}
        handleUpdateAccountEgress={handleUpdateAccountEgress}
      />

      {/* Empty State */}
      {directCredentials.length === 0 && oauthSessions.length === 0 && !isAddingKeyInline && (
        <div className="p-3 sm:p-5 rounded-xl border border-dashed border-border text-center space-y-2">
          <KeyRound className="w-8 h-8 text-text-muted mx-auto" aria-hidden="true" />
          <p className="text-xs text-text-secondary">
            {gagalMuat
              ? t('penyedia.kredensialBelumDimuat')
              : isAntigravity
                ? t('penyedia.belumAdaAntigravity')
                : t('penyedia.belumAdaKredensialPenyedia')}
          </p>
          {!gagalMuat && (
            <Button
              variant="primary"
              size="sm"
              onClick={bukaFormTambahInline}
              icon={<Plus className="w-3.5 h-3.5" aria-hidden="true" />}
              className="min-h-[44px] sm:min-h-[38px]"
            >
              {isAntigravity ? t('penyedia.hubungkanGooglePertama') : t('penyedia.tambahKunciApiPertama')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
