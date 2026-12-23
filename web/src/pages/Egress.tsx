import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { EgressPool } from '../types';
import { Card } from '../components/common/Card';
import { EmptyState } from '../components/common/EmptyState';
import { PenandaDataTerakhir } from '../components/common/PenandaDataTerakhir';
import { Button } from '../components/common/Button';
import { PageHeader } from '../components/common/PageHeader';
import { Network, Plus, RefreshCw, Zap } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { useQueryClient } from '@tanstack/react-query';
import { QueryError } from '../components/common/QueryError';
import { keadaanMuat } from '../lib/keadaanMuat';
import {
  catatPerubahanDefinisiPool,
  type JenisPenandaMutasiPool,
} from '../lib/kesehatanPenyedia';
import {
  EgressProbeFeedback,
  EgressPoolCard,
  CreateEgressDrawer,
  EditEgressDrawer,
  CloudProvisionDrawer,
  type EgressProbeFeedbackData,
} from '../components/egress';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import { getErrorMessage } from '../utils/error';
import { segarkanDaftarProvider } from '../lib/daftarProvider';
import { segarkanRingkasanPool } from '../lib/useDataProviders';
import { identitasSesiKini, useIdentitasSesi } from '../lib/identitasSesi';
import {
  catatSidikDefinisiPool,
  type HasilMutasiPool,
} from '../lib/kesehatanPenyedia';
import {
  buangPoolDariDaftarTerakhir,
  daftarPoolTerakhirDiterima,
  tangkapPermintaanPool,
  terimaDaftarPool,
} from '../lib/daftarPool';
import { rekonsiliasiPoolHilang } from '../lib/rekonsiliasiPool';
import { generasiSesiKini } from '../lib/identitasSesi';
import {
  umumkanEntitasTerhapus,
  useEntitasTerhapus,
} from '../lib/entitasTerhapus';
import {
  kunciPendingOperasi,
  pendingOperasiBerjalan,
  turunkanIdsPendingOperasi,
  usePendingOperasiModul,
} from '../lib/pendingOperasiModul';
import {
  penerimaHasilProbeEgressAktif,
  urutanProbeBerikutnya,
  urutanProbeKini,
  urutanProbeTerakhirPool,
  usePenerimaHasilProbeEgress,
} from '../lib/penerimaHasilProbeEgress';
import {
  penerimaMutasiHalamanAktif,
  usePenerimaMutasiHalaman,
} from '../lib/penerimaMutasiHalaman';

// Sapuan ronde 11 temuan 2: batas umur state halaman
// per identitas sesi — drawer sebar/edit + draf token
// sesi lama tidak tampil di sesi pengganti.
export const Egress: React.FC = () => {
  const sesiHalaman = useIdentitasSesi();
  return <IsiEgress key={sesiHalaman ?? 'tanpa-sesi'} />;
};

const IsiEgress: React.FC = () => {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();
  const [pools, setPools] = useState<EgressPool[]>([]);
  // Review 6454452066: cermin daftar pool terbaru yang
  // diterapkan — penyelesaian probe memeriksa keberadaan
  // pool-nya di sini sebelum memasang panel kini (pool yang
  // sudah diketahui terhapus dari reload tidak dipasangi
  // panel; hasilnya toast berlabel historis).
  const poolsRef = useRef<EgressPool[]>([]);
  // Review 6456531246: penanda pool yang DELETE lokalnya sudah
  // berhasil, dicatat segera sesudah DELETE itu — poolsRef
  // baru berubah saat reload sesudahnya diterapkan, jadi probe
  // yang berjalan bersamaan dengan DELETE tidak boleh memasang
  // panel (termasuk entri historis konfigurasi lama) untuk
  // pool terhapus itu hanya karena daftar tampil belum
  // berubah. Nilai penanda = seq probe terakhir yang sudah
  // dimulai saat DELETE berhasil: probe lama (seq tidak lebih
  // besar) terblokir memasang panel, probe baru sesudah pool
  // dibuat ulang dengan ID sama (seq lebih besar) tidak.
  // Penanda tidak dibersihkan hanya karena daftar tidak
  // memuat ID-nya — ia awet sampai probe lama mana pun tidak
  // bisa memasang lagi (seq-nya yang membedakan), bukan
  // sampai reload pertama tiba.
  const poolTerhapusRef = useRef<Map<string, number>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ galat: unknown } | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isProvisionOpen, setIsProvisionOpen] = useState(false);
  const [editingPool, setEditingPool] = useState<EgressPool | null>(null);

  // State hasil uji koneksi live probe. CodeRabbit PR #282:
  // pool yang sedang diuji dilacak PER ID — satu ID bersama
  // membuat tombol pool A aktif lagi sesudah probe B
  // dimulai, dan klik A mengirim probe kedua. Sapuan
  // ronde 4 temuan 4: pending itu registry MODUL terikat
  // sesi asal — remount halaman tidak mengosongkannya dan
  // probe kedua atas pool yang sama tidak lolos selagi
  // probe pertama berjalan.
  const pendingProbe = usePendingOperasiModul();
  const testingIds = turunkanIdsPendingOperasi(
    pendingProbe.kunci,
    'probePoolEgress',
    identitasSesiKini(),
  );
  // Token run per pool: finally hanya membersihkan indikator
  // milik run-nya sendiri (urutan A1→B→A2: finally A1 tidak
  // boleh menghapus indikator A2).
  const probeTokenRef = useRef<Map<string, number>>(new Map());
  const probeTokenSeqRef = useRef(0);
  // Seq supersesi probe: dinaikkan tiap probe baru — panel
  // bersama teratas milik probe terakhir yang dimulai.
  // Review 6453683757: kepemilikan panel bersama itu tidak
  // lagi membuang bukti pool lain — sukses probe awal yang
  // tergantikan probe pool lain disimpan awet sebagai panel
  // per pool-nya sendiri (IP keluar/negara/PoP tidak hilang),
  // tersusun di bawah panel terakhir.
  // Review 6453040817: panel bersama bukan alasan menekan
  // notifikasi kegagalan pool independen — probe A yang gagal
  // sesudah probe B dimulai tetap wajib toast galat bernama
  // pool A (sukses tergantikan tetap senyap toast-nya: panel
  // per pool-nya adalah buktinya, panel teratas milik B).
  // Review 6451222859: mutasi pool TIDAK lagi menaikkan seq
  // global ini (probe pool A ikut dibuang saat pool baru
  // dibuat / pool B diubah); pembatalan mutasi per pool lewat
  // generasi di bawah.
  // Ronde 6 temuan 10: seq probe monotonik tingkat
  // modul (urutanProbeBerikutnya/Kini), bukan ref
  // instance yang mengulang sesudah remount.
  // Generasi mutasi per pool: naik hanya saat pool itu sendiri
  // diubah/dihapus (lihat segarkanKueriEgress). Probe menangkap
  // generasi pool-nya saat dimulai; penyelesaian sesudah
  // generasi itu naik milik konfigurasi lama — hasil sehatnya
  // disimpan entri historis berlabel konfigurasi lama dengan
  // telemetri penuh (review 6455343332), bukan panel kini dan
  // bukan hanya toast nama+latensi.
  const generasiProbePoolRef = useRef<Map<string, number>>(new Map());
  // B-1072 (Putaran #20 K-02): pool yang sedang dihapus — pola
  // B-1050: ref sinkron menahan klik kedua bahkan sebelum render
  // ulang; state-nya menonaktifkan tombol Hapus kartu.
  const deletingPoolIdRef = useRef<string | null>(null);
  // Review Blacksmith PR h-black01#1 ronde 5 temuan 6:
  // pool yang DELETE-nya berjalan diturunkan dari
  // registry pending modul — remount halaman tidak
  // menghidupkan kembali probe/edit/hapus pool itu.
  const deletingPoolIds = turunkanIdsPendingOperasi(
    pendingProbe.kunci,
    'hapusPool',
    identitasSesiKini(),
  );
  // Ronde 7 temuan 3: pool yang simpan editnya berjalan
  // tidak dibuka dari snapshot pra-mutasi.
  const savingPoolIds = turunkanIdsPendingOperasi(
    pendingProbe.kunci,
    'simpanPoolEgress',
    identitasSesiKini(),
  );
  // Ronde 5 temuan 8: pool yang DELETE-nya sukses tetapi
  // GET konfirmasi sesudahnya belum berhasil diterapkan
  // tetap tampil dari daftar lama — Uji Ping-nya tidak
  // boleh aktif kembali. Penanda id -> batas seq bacaan
  // saat DELETE sukses; loadPools sukses dengan seq
  // lebih besar menghapus penanda (pool yang dibuat
  // ulang ber-ID sama sesudahnya boleh diprobe lagi),
  // reload gagal mempertahankannya.
  const menungguKonfirmasiRef = useRef<Map<string, number>>(new Map());
  const [menungguKonfirmasiIds, setMenungguKonfirmasiIds] = useState<
    ReadonlySet<string>
  >(new Set());
  // Ronde 5 temuan 5: kepemilikan hasil probe sesudah
  // remount — pemilik lepas meneruskan panel + rekonsiliasi
  // daftar ke penerima halaman aktif sesi asalnya.
  const terpasangRef = useRef(false);
  useEffect(() => {
    terpasangRef.current = true;
    return () => {
      terpasangRef.current = false;
    };
  }, []);
  // Review 6453683757: hasil probe sukses disimpan PER POOL,
  // bukan satu panel bersama yang saling menimpa — probe pool
  // lain yang mulai belakangan mengambil panel teratas, tetapi
  // bukti pool awal (IP keluar/negara/PoP) tetap tampil sebagai
  // panel pool-nya sendiri di bawahnya. Tiap entri mengikat
  // versi data tampil + seq probe pemiliknya (di bawah).
  interface EntriProbePool {
    feedback: EgressProbeFeedbackData;
    versiData: number;
    seq: number;
    // Review 6454452066: snapshot sidik konfigurasi pool
    // pemilik feedback saat probe dimulai. Setiap reload
    // (biasa maupun rekonsiliasi probe) membandingkan
    // konfigurasi terbaca terhadap snapshot ini: berubah →
    // bukti dilabeli historis; tidak berubah pada
    // rekonsiliasi → tetap bukti kini. Kesehatan/latensi/
    // updated_at dikecualikan — probe sendiri menulisnya.
    sidikKonfigurasi: string | null;
    // Review 6455343332: versi permintaan daftar terakhir yang
    // sudah diterbitkan saat entri ini disimpan. Hanya bacaan
    // daftar yang diterbitkan SESUDAH entri tersimpan (versi
    // lebih besar) yang segar untuk entri ini — bacaan itu
    // memastikan pool absen/berubah tanpa peduli seq probe
    // pemilik entri. Permintaan yang sudah berjalan sebelum
    // entri tersimpan bisa mendahului pembuatan pool-nya dan
    // tidak memangkas panelnya; rekonsiliasi probe pemiliknya
    // sendiri yang menilai.
    versiPermintaanDaftarSaatSimpan: number;
    // Review 6456531246: versi permintaan daftar terakhir yang
    // sudah diterbitkan saat probe pemilik entri ini DIMULAI
    // (pool-nya diketahui ada dari kartu yang diuji). Reload
    // biasa/manual yang diterbitkan sesudah probe dimulai
    // segar untuk entri ini walau diterbitkan sebelum entri
    // tersimpan — snapshot-nya diambil sesudah pool diketahui
    // ada, jadi pool absen di responsnya berarti pool sudah
    // tidak ada, bukan snapshot mendahului pembuatan pool.
    // Batas simpan di atas saja menyamakan seq reload manual
    // selama probe dengan versi catat simpan dan panel yatim
    // dipertahankan tanpa label. Permintaan lama yang
    // diterbitkan sebelum probe dimulai (pool baru dibuat
    // sesudah permintaan itu) tetap tidak segar dan feedback
    // pool baru itu terlindungi; rekonsiliasi probe tetap
    // dinilai dari batas simpan (rekonsiliasi probe lain yang
    // terbit sebelum entri ini tersimpan bukan penilai entri
    // ini — rekonsiliasi pemiliknya sendiri yang menilai).
    versiPermintaanDaftarSaatProbeMulai: number;
    // Review 6462316853: label historis SEMENTARA dari bacaan
    // daftar yang dimulai sebelum hasil probe ini tersimpan.
    // checked_at panel diambil backend sebelum pembacaan body
    // dan penulisan RecordHealth, jadi observasi bertentangan
    // berstempel sesudah checked_at pada snapshot pra-simpan
    // belum membuktikan snapshot itu menggantikan hasil probe
    // ini — penulisan sukses probe bisa sesudah observasi itu
    // dan menggantikannya. Label sementara ini hanya
    // ditetapkan permanen atau dicabut oleh rekonsiliasi
    // pemilik probe (bacaan sesudah entri tersimpan): terbukti
    // observasi bertentangan lebih baru → permanen; terbukti
    // status sama/observasi lebih lama → panel pulih sebagai
    // bukti kini. Historis permanen (konfigurasi berubah,
    // reload biasa, pertentangan terbukti) tidak berpenanda
    // ini dan tidak pernah dipulihkan.
    historisSementara?: boolean;
    // Review 6463615657: kedaluwarsa reload biasa yang
    // menempel pada label sementara di atas. Reload biasa
    // pra-simpan yang snapshot-nya bertentangan menetapkan
    // historisSementara lalu berhenti sebelum pemeriksaan
    // kedaluwarsaReloadBiasa — padahal reload biasa itu
    // (seq sesudah versi data panel) mengakhiri klaim kini
    // karena rotasi kredensial tertopeng tidak terbedakan
    // sidik masked_hint. Penanda terpisah ini membuat
    // rekonsiliasi pemilik probe menetapkan historis
    // PERMANEN, bukan memulihkan panel bukti kini, walau
    // probe menyimpan healthy ber-sidik sama. Snapshot
    // pra-simpan rekonsiliasi probe yang hanya bertentangan
    // tidak berpenanda ini dan pemulihannya tetap berlaku.
    kedaluwarsaSementara?: boolean;
  }
  const sidikKonfigurasiPool = (pool: EgressPool): string =>
    JSON.stringify([
      pool.name,
      pool.description,
      pool.kind,
      pool.masked_hint ?? null,
      pool.enabled,
      pool.weight,
      pool.region ?? null,
    ]);
  const [probeFeedbackPerPool, setProbeFeedbackPerPool] = useState<
    ReadonlyMap<string, EntriProbePool>
  >(new Map());
  // Sapuan review 6450553323: banner probe adalah bukti jalur
  // saat probe berjalan. Reload daftar pool sesudahnya tidak
  // dapat membedakan rotasi userinfo URL proxy (masked_hint
  // menutupnya, sidik sama), jadi banner tidak boleh awet
  // melewati reload biasa itu sebagai bukti jalur kini.
  // Review 6454452066 (arsitektur): mengakhiri klaim kini
  // tidak lagi berarti menghapus buktinya — reload biasa dari
  // edit pool tak terkait dulu membuang IP/negara/PoP pool
  // yang tidak berubah. Kini bukti itu dipertahankan
  // berlabel historis/belum terverifikasi (feedback.historis)
  // per entri; hanya tutup panel, uji ulang pool itu,
  // kegagalannya, dan hapus pool itu sendiri yang
  // menghapus entri.
  const probeFeedbackPerPoolRef = useRef<ReadonlyMap<string, EntriProbePool>>(
    new Map(),
  );
  const tetapkanProbeFeedbackPerPool = (
    berikut:
      | ReadonlyMap<string, EntriProbePool>
      | ((
          prev: ReadonlyMap<string, EntriProbePool>,
        ) => ReadonlyMap<string, EntriProbePool>),
  ) => {
    const nilai =
      typeof berikut === 'function'
        ? berikut(probeFeedbackPerPoolRef.current)
        : berikut;
    if (nilai === probeFeedbackPerPoolRef.current) return;
    probeFeedbackPerPoolRef.current = nilai;
    setProbeFeedbackPerPool(nilai);
  };
  // Hanya entri pool itu sendiri yang dibersihkan (probe baru
  // pool yang sama, kegagalannya, hapus pool itu, tutup
  // panelnya) — entri pool lain tidak ikut hilang. Edit pool
  // itu sendiri tidak lagi menghapus: buktinya dilabeli
  // historis (review 6454452066).
  const hapusProbeFeedbackPool = (poolId: string) => {
    tetapkanProbeFeedbackPerPool((prev) => {
      if (!prev.has(poolId)) return prev;
      const berikut = new Map(prev);
      berikut.delete(poolId);
      return berikut;
    });
  };
  // Sapuan ronde 3 temuan 4: DELETE pool yang
  // terkonfirmasi sukses dari instance halaman lama
  // (sesudah remount, drawer edit pool itu dibuka
  // kembali) menutup drawer edit + membuang kartu +
  // panel probe pool itu di halaman yang kini tampil —
  // daftar lokal halaman ini tidak disegarkan reload
  // instance lama. Penanda terhapus ikut dicatat agar
  // probe yang sedang berjalan di halaman ini tidak
  // memasang panel pool yang sudah hilang. Instance
  // pemrakarsa DELETE melewati pengumumannya sendiri:
  // kartu + panelnya dibersihkan jalur hapusnya sendiri
  // sesudah reload diterapkan (perilaku lama yang
  // dikunci tes probe pool terhapus), bukan seketika
  // oleh registry.
  const pengumumanSendiriRef = useRef<Set<string>>(new Set());
  useEntitasTerhapus('poolEgress', (poolId) => {
    // Review Blacksmith PR h-black01#1 ronde 4 temuan 3:
    // drawer edit pool terhapus ditutup SEBELUM
    // pengecualian pengumuman sendiri — instance yang
    // sama dulu bisa membuka Ubah selagi DELETE tertahan
    // lalu drawer-nya bertahan sesudah DELETE sukses
    // karena listener mengabaikan pengumumannya sendiri.
    // Waktu pembersihan kartu + feedback instance
    // pemrakarsa tetap jalur hapusnya sendiri (kontrak
    // probe pool terhapus tidak berubah).
    setEditingPool((prev) => (prev?.id === poolId ? null : prev));
    if (pengumumanSendiriRef.current.delete(poolId)) return;
    poolTerhapusRef.current.set(poolId, urutanProbeKini());
    hasilProbeTertundaRef.current.delete(poolId);
    hapusProbeFeedbackPool(poolId);
    poolsRef.current = poolsRef.current.filter((p) => p.id !== poolId);
    setPools((prev) => prev.filter((p) => p.id !== poolId));
  });
  const tandaiProbeFeedbackHistoris = (poolId: string) => {
    tetapkanProbeFeedbackPerPool((prev) => {
      const entri = prev.get(poolId);
      // Review 6463615657: edit pool adalah invalidasi
      // PERMANEN walau label historisnya sudah benar sebagai
      // label SEMENTARA — penanda sementara wajib dicabut di
      // sini juga, bukan hanya saat historis baru ditetapkan.
      // Tanpa itu rekonsiliasi berjalan yang membaca snapshot
      // sebelum PATCH edit commit masih cocok konfigurasi
      // lama dan memulihkan panel konfigurasi lama sebagai
      // bukti kini; label historis edit bertahan sampai
      // probe baru memverifikasi konfigurasi baru.
      if (
        !entri ||
        (entri.feedback.historis &&
          !entri.historisSementara &&
          !entri.kedaluwarsaSementara)
      ) {
        return prev;
      }
      const berikut = new Map(prev);
      berikut.set(poolId, {
        ...entri,
        historisSementara: false,
        kedaluwarsaSementara: false,
        feedback: { ...entri.feedback, historis: true },
      });
      return berikut;
    });
  };

  // Audit tahap 3: penjaga balapan muat — panggilan lama yang
  // selesai belakangan tidak menimpa data yang lebih baru, dan
  // hanya panggilan terakhir yang mematikan loading, jadi
  // aksiTerkunci tidak terbuka di tengah refresh yang lebih baru.
  // Review 6449798751: eksklusivitas "hanya permintaan
  // terakhir" membuang bacaan pasca-probe yang sukses bila
  // refresh kedua mulai lalu gagal — kartu yang tampil lebih
  // lama dari bacaan sukses yang sudah di tangan. Kini data
  // tampil berversi: bacaan sukses yang lebih baru dari data
  // tampil diterapkan walau bukan permintaan terakhir, dan
  // kegagalan refresh terakhir tetap berpenanda data terakhir
  // (galat hanya dibersihkan keberhasilan permintaan terakhir).
  const loadSeqRef = useRef(0);
  const versiDataTampilRef = useRef(0);
  // Simpan bukti sukses probe sebagai entri pool-nya sendiri,
  // terikat versi data tampil + seq probe pemiliknya.
  const simpanProbeFeedbackPool = (
    feedback: EgressProbeFeedbackData,
    seq: number,
    sidikKonfigurasi: string | null,
    versiPermintaanDaftarSaatProbeMulai: number,
  ) => {
    tetapkanProbeFeedbackPerPool((prev) => {
      const berikut = new Map(prev);
      berikut.set(feedback.poolId, {
        feedback,
        versiData: versiDataTampilRef.current,
        seq,
        sidikKonfigurasi,
        versiPermintaanDaftarSaatSimpan: loadSeqRef.current,
        versiPermintaanDaftarSaatProbeMulai,
      });
      return berikut;
    });
  };
  // Ronde 5 temuan 5: halaman ini penerima hasil probe
  // instance lama sesi yang sama. Panel mendarat berlabel
  // historis (remount = reload biasa yang mengakhiri klaim
  // kini), konfigurasi lama bila sidik pemilik probe beda
  // dari pool terbaca kini; pool yang sudah absen tidak
  // dipasangi panel yatim.
  // Ronde 7 temuan 10: hasil probe yang tiba sebelum
  // daftar penerima pertama kali berhasil dimuat
  // ditahan di sini, bukan dibuang — diproses saat
  // daftar pertama diterapkan di loadPools.
  const hasilProbeTertundaRef = useRef<
    Map<
      string,
      {
        feedback: EgressProbeFeedbackData;
        sidikKonfigurasi: string | null;
        seq: number;
      }
    >
  >(new Map());
  usePenerimaHasilProbeEgress({
    terimaHasilProbe: (feedback, sidikKonfigurasi, seq) => {
      const poolKini = poolsRef.current.find(
        (pool) => pool.id === feedback.poolId,
      );
      if (!poolKini && versiDataTampilRef.current === 0) {
        // Daftar belum pernah berhasil dimuat: belum
        // terbukti pool tidak ada. Penanda DELETE/
        // menunggu konfirmasi/probe lebih baru tetap
        // membuangnya.
        if (
          menungguKonfirmasiRef.current.has(feedback.poolId) ||
          (poolTerhapusRef.current.get(feedback.poolId) ?? -1) >= seq ||
          urutanProbeTerakhirPool(feedback.poolId) > seq
        ) {
          return;
        }
        hasilProbeTertundaRef.current.set(feedback.poolId, {
          feedback,
          sidikKonfigurasi,
          seq,
        });
        return;
      }
      // Ronde 6 temuan 10: panel pool yang DELETE-nya
      // terkonfirmasi (GET konfirmasi tertahan/gagal)
      // tidak dipasang ulang penerima; ID buat-ulang
      // dengan probe seq lebih baru tetap diizinkan.
      if (
        !poolKini ||
        menungguKonfirmasiRef.current.has(feedback.poolId) ||
        (poolTerhapusRef.current.get(feedback.poolId) ?? -1) >= seq
      ) {
        return;
      }
      simpanProbeFeedbackPool(
        {
          ...feedback,
          historis: true,
          ...(sidikKonfigurasi !== null &&
            sidikKonfigurasi !== sidikKonfigurasiPool(poolKini) && {
              konfigurasiLama: true,
            }),
        },
        seq,
        sidikKonfigurasi,
        loadSeqRef.current,
      );
    },
    rekonsiliasiDaftar: () => {
      void loadPools(true);
    },
  });
  // Review 6451222859: bedakan rekonsiliasi probe (refresh
  // membaca balik kesehatan yang disimpan endpoint probe,
  // termasuk probe tergantikan yang respons usangnya tetap
  // wajib menyegarkan daftar) dari refresh biasa (manual /
  // mutasi) yang menginvalidasi panel kini.
  // Review 6453683757: rekonsiliasi probe mana pun tidak
  // membersihkan entri pool terdaftar mana pun — ia bagian otomatis
  // sesi probe itu sendiri, dan membersihkan entri pool lain
  // di sana membuang bukti yang baru saja disimpan per pool
  // (probe B selesai sesudah A: rekonsiliasi B menghapus panel
  // A). Entri pool yang probe-nya gagal sudah dibersihkan
  // saat probe itu dimulai; hasil sehat berkonfigurasi lama
  // disimpan historis berlabel (review 6455343332).
  // Review 6454452066: kedua jenis reload kini membandingkan
  // konfigurasi terbaca terhadap snapshot pemilik feedback —
  // pool berubah dilabeli historis (termasuk pada
  // rekonsiliasi probe pool lain), pool tidak berubah pada
  // rekonsiliasi dipertahankan sebagai bukti kini, dan
  // reload biasa tetap mengakhiri klaim kini semua entri
  // lama (rotasi kredensial tertopeng tidak terbedakan)
  // tetapi buktinya awet berlabel historis, tidak dihapus.
  // Review 6455343332: kesegaran bacaan untuk satu entri
  // dinilai dari versi permintaan daftar, bukan seq probe
  // pemilik entri/rekonsiliasi — panel yatim dulu dipertahankan
  // hanya karena seq probe pemiliknya lebih besar dari seq
  // rekonsiliasi yang daftar segarnya memastikan pool absen.
  const queryClient = useQueryClient();
  const loadPools = async (rekonsiliasiProbe = false) => {
    const seq = ++loadSeqRef.current;
    const sesiAwalLoad = identitasSesiKini();
    // Ronde 21 temuan 1: token terikat generasi sesi.
    const tokenLoad = tangkapPermintaanPool();
    const urutanLoad = tokenLoad.urutan;
    setIsLoading(true);
    try {
      const res = await api.egress.list();
      if (seq <= versiDataTampilRef.current) return;
      // Ronde 20 temuan 8: bacaan yang dimulai lebih lama
      // dari bacaan terakhir yang diterima jalur mana pun
      // adalah basi — tidak menilai panel, tidak menimpa
      // cache/registri; daftar tampil diselaraskan ke
      // hasil diterima terakhir.
      const penerimaanPool = terimaDaftarPool(tokenLoad, res.items || []);
      if (penerimaanPool.sesiBerubah) return;
      if (!penerimaanPool.diterima) {
        const terakhir = daftarPoolTerakhirDiterima();
        if (terakhir) {
          poolsRef.current = terakhir.items;
          setPools(terakhir.items);
        }
        return;
      }
      versiDataTampilRef.current = seq;
      // Sapuan review 6450553323 + 6454452066: data reload
      // biasa yang diterapkan sesudah banner probe terpasang
      // mengakhiri klaim jalur kini banner itu (rotasi
      // userinfo tertopeng tidak terbedakan) per entri pool,
      // tetapi buktinya dipertahankan berlabel historis.
      // Rekonsiliasi probe dikecualikan dari pengakhiran itu
      // HANYA untuk pool yang konfigurasinya terbukti sama
      // dengan snapshot pemilik feedback; konfigurasi yang
      // berubah pada reload mana pun (termasuk rekonsiliasi
      // probe pool lain) dilabeli historis. Sapuan
      // 6453683757 + review 6455343332: entri pool yang sudah
      // tidak ada di daftar segar yang diterapkan adalah panel
      // yatim (pool dihapus konsol lain) dan dipangkas tanpa
      // peduli seq probe pemiliknya. Review 6456531246: batas
      // segar reload biasa/manual adalah saat probe pemilik
      // entri dimulai (pool diketahui ada) — reload manual
      // yang dimulai selama probe berjalan lalu tiba tanpa
      // pool sesudah hasil probe tersimpan memangkas panel
      // yatim itu, bukan mempertahankannya tanpa label hanya
      // karena seq-nya sama dengan versi catat simpan.
      // Rekonsiliasi probe tetap berbatas saat simpan:
      // rekonsiliasi probe lain yang sudah berjalan sebelum
      // entri tersimpan bisa mendahului pembuatan pool entri
      // itu dan tidak memangkas/menilai entri itu;
      // rekonsiliasi probe pemiliknya sendiri (diterbitkan
      // sesudah entri tersimpan) yang menilai. Permintaan
      // biasa yang diterbitkan sebelum probe dimulai juga
      // tidak segar — feedback pool baru yang dibuat sesudah
      // permintaan lama itu tetap terlindungi. Bacaan lama
      // juga tidak menimpa state baru: penjaga versiDataTampil
      // di atas membuang bacaan yang lebih lama dari data
      // tampil.
      const poolTerdaftar = new Map(
        (res.items || []).map((p) => [p.id, p] as const),
      );
      tetapkanProbeFeedbackPerPool((prev) => {
        let berikut: Map<string, EntriProbePool> | null = null;
        for (const [poolId, entri] of prev) {
          const poolKini = poolTerdaftar.get(poolId);
          const daftarSegarUntukEntri = rekonsiliasiProbe
            ? seq > entri.versiPermintaanDaftarSaatSimpan
            : seq > entri.versiPermintaanDaftarSaatProbeMulai;
          if (poolKini === undefined) {
            if (daftarSegarUntukEntri) {
              berikut ??= new Map(prev);
              berikut.delete(poolId);
            }
            continue;
          }
          if (entri.feedback.historis && !entri.historisSementara) {
            continue;
          }
          // Review 6460980223: observasi kesehatan yang lebih
          // baru untuk pool ini yang BERTENTANGAN dengan panel
          // (konsol lain mencatat probe unhealthy sesudah panel
          // sukses ini, lalu probe pool berbeda me-refresh
          // kartu jadi unhealthy) wajib melabeli panel lama
          // historis — membandingkan konfigurasi saja tidak
          // menangkapnya karena konfigurasi tidak berubah.
          // Pembandingnya stempel observasi: last_health_at
          // kartu vs checked_at panel. Rekonsiliasi probe
          // sendiri menulis last_health_at sesaat sesudah
          // checked_at tetapi statusnya sama dengan panel,
          // jadi tidak ikut terlabeli; observasi bertentangan
          // yang stempelnya lebih lama dari panel juga tidak
          // (panel adalah bukti yang lebih baru).
          // Review 6462316853: checked_at BUKAN batas akhir
          // penulisan hasil probe — stempel itu diambil sebelum
          // pembacaan body dan penulisan RecordHealth, jadi
          // snapshot daftar yang dimulai sebelum hasil probe
          // tersimpan bisa memuat observasi bertentangan
          // berstempel sesudah checked_at yang sebenarnya
          // sudah digantikan penulisan sukses probe ini.
          // Snapshot pra-simpan seperti itu hanya melabeli
          // historis SEMENTARA; rekonsiliasi pemilik probe
          // (bacaan yang dimulai sesudah entri tersimpan) yang
          // mengonfirmasi: pertentangan terbukti → permanen,
          // status sama/observasi lebih lama → label dicabut
          // dan panel pulih sebagai bukti kini. Bacaan yang
          // dimulai sesudah entri tersimpan membaca keadaan
          // sesudah penulisan probe, jadi pertentangannya
          // langsung permanen seperti semula.
          const stempelPanel = Date.parse(
            entri.feedback.result.checked_at,
          );
          const stempelKesehatanKini = poolKini.last_health_at
            ? Date.parse(poolKini.last_health_at)
            : Number.NaN;
          const observasiKesehatanLebihBaruBertentangan =
            poolKini.last_health_status !== undefined &&
            poolKini.last_health_status !==
              entri.feedback.result.status &&
            Number.isFinite(stempelPanel) &&
            Number.isFinite(stempelKesehatanKini) &&
            stempelKesehatanKini > stempelPanel;
          const bacaanSesudahEntriTersimpan =
            seq > entri.versiPermintaanDaftarSaatSimpan;
          if (entri.historisSementara) {
            // Hanya rekonsiliasi sesudah entri tersimpan yang
            // menyelesaikan label sementara; bacaan pra-simpan
            // lain tidak menilai ulang, dan reload biasa
            // sesudahnya menetapkan historis permanen lewat
            // jalur konfigurasi/kedaluwarsa di bawah.
            if (!bacaanSesudahEntriTersimpan) {
              // Bacaan pra-simpan lain tidak menilai ulang dan
              // tidak menetapkan permanen lewat jalur
              // kedaluwarsa di bawah. Sapuan review
              // 6463615657: reload biasa pra-simpan kedua
              // tetap mencatat kedaluwarsanya pada label
              // sementara yang sudah ada, sama seperti cabang
              // pertentangan pertama di bawah.
              if (
                !rekonsiliasiProbe &&
                seq > entri.versiData &&
                !entri.kedaluwarsaSementara
              ) {
                berikut ??= new Map(prev);
                berikut.set(poolId, {
                  ...entri,
                  kedaluwarsaSementara: true,
                });
              }
              continue;
            } else if (!rekonsiliasiProbe) {
              // Reload biasa sesudah entri tersimpan menetapkan
              // historis permanen lewat jalur
              // konfigurasi/kedaluwarsa di bawah.
            } else {
              const konfigurasiBerubahSementara =
                entri.sidikKonfigurasi === null ||
                entri.sidikKonfigurasi !== sidikKonfigurasiPool(poolKini);
              if (
                observasiKesehatanLebihBaruBertentangan ||
                konfigurasiBerubahSementara ||
                // Review 6463615657: kedaluwarsa reload biasa
                // yang menempel pada label sementara ini
                // menetapkan historis permanen di sini —
                // healthy ber-sidik sama tidak memulihkan
                // panel yang klaim kinanya sudah berakhir
                // oleh reload biasa itu.
                entri.kedaluwarsaSementara
              ) {
                berikut ??= new Map(prev);
                berikut.set(poolId, {
                  ...entri,
                  historisSementara: false,
                  kedaluwarsaSementara: false,
                });
              } else if (poolKini.last_health_status !== undefined) {
                // Rekonsiliasi membuktikan keadaan kini tidak
                // bertentangan lebih baru dari panel — snapshot
                // pra-simpan tadi sudah digantikan penulisan
                // sukses probe ini; panel pulih bukti kini.
                berikut ??= new Map(prev);
                berikut.set(poolId, {
                  ...entri,
                  historisSementara: false,
                  kedaluwarsaSementara: false,
                  feedback: { ...entri.feedback, historis: false },
                });
              }
              // Status kesehatan tak terbaca: label sementara
              // dipertahankan — belum terverifikasi adalah
              // label yang jujur sampai bacaan berikutnya.
              continue;
            }
          } else if (observasiKesehatanLebihBaruBertentangan) {
            berikut ??= new Map(prev);
            berikut.set(poolId, {
              ...entri,
              historisSementara: !bacaanSesudahEntriTersimpan,
              // Review 6463615657: cabang pra-simpan ini
              // berhenti sebelum pemeriksaan
              // kedaluwarsaReloadBiasa di bawah — reload
              // biasa pra-simpan yang seq-nya sesudah versi
              // data panel dicatat sebagai kedaluwarsa
              // sementara agar pemulihan rekonsiliasi tidak
              // menghapusnya. Bacaan rekonsiliasi probe
              // pra-simpan yang hanya bertentangan tidak
              // berpenanda ini.
              kedaluwarsaSementara:
                entri.kedaluwarsaSementara ||
                (!rekonsiliasiProbe &&
                  !bacaanSesudahEntriTersimpan &&
                  seq > entri.versiData),
              feedback: { ...entri.feedback, historis: true },
            });
            continue;
          }
          // Rekonsiliasi dari permintaan yang mendahului entri
          // tidak menilai entri itu; rekonsiliasi segar menilai
          // tanpa peduli seq probe pemilik entri.
          if (rekonsiliasiProbe && !daftarSegarUntukEntri) continue;
          const konfigurasiBerubah =
            entri.sidikKonfigurasi === null ||
            entri.sidikKonfigurasi !== sidikKonfigurasiPool(poolKini);
          const kedaluwarsaReloadBiasa =
            !rekonsiliasiProbe && seq > entri.versiData;
          if (konfigurasiBerubah || kedaluwarsaReloadBiasa) {
            berikut ??= new Map(prev);
            berikut.set(poolId, {
              ...entri,
              historisSementara: false,
              kedaluwarsaSementara: false,
              feedback: { ...entri.feedback, historis: true },
            });
          }
        }
        return berikut ?? prev;
      });
      poolsRef.current = res.items || [];
      setPools(res.items || []);
      // Ronde 20 temuan 8: hasil diterima (penjaga di
      // kepala loadPools) diterapkan ke cache
      // ['egressPools'] bersama + registri sidik —
      // refresh Egress yang membuktikan pool terhapus
      // langsung menghilangkan pool itu dari pilihan
      // Penyedia/wisaya, tidak menunggu staleTime.
      queryClient.setQueryData<EgressPool[]>(
        ['egressPools'],
        res.items || [],
      );
      if (identitasSesiKini() === sesiAwalLoad) {
        catatSidikDefinisiPool(sesiAwalLoad, res.items || [], true, urutanLoad);
        // Ronde 21 temuan 5: pool hilang terbukti
        // merekonsiliasi assignment penyedia/akun.
        void rekonsiliasiPoolHilang(
          queryClient,
          sesiAwalLoad,
          tokenLoad.generasi,
          penerimaanPool.hilangIds,
          new Set((res.items || []).map((x) => x.id)),
          urutanLoad,
        );
      }
      // Ronde 7 temuan 10: proses hasil probe tertunda
      // terhadap daftar yang baru diterapkan ini —
      // pool terbukti ada: panel historis terpasang;
      // pool absen/terhapus/probe lebih baru: dibuang
      // tanpa panel yatim.
      if (hasilProbeTertundaRef.current.size > 0) {
        const tertunda = [...hasilProbeTertundaRef.current.values()];
        hasilProbeTertundaRef.current.clear();
        for (const { feedback, sidikKonfigurasi, seq } of tertunda) {
          const poolKini = (res.items || []).find(
            (pool) => pool.id === feedback.poolId,
          );
          if (
            !poolKini ||
            menungguKonfirmasiRef.current.has(feedback.poolId) ||
            (poolTerhapusRef.current.get(feedback.poolId) ?? -1) >= seq ||
            urutanProbeTerakhirPool(feedback.poolId) > seq
          ) {
            continue;
          }
          simpanProbeFeedbackPool(
            {
              ...feedback,
              historis: true,
              ...(sidikKonfigurasi !== null &&
                sidikKonfigurasi !== sidikKonfigurasiPool(poolKini) && {
                  konfigurasiLama: true,
                }),
            },
            seq,
            sidikKonfigurasi,
            loadSeqRef.current,
          );
        }
      }
      // Ronde 5 temuan 8: bacaan sukses yang dimulai
      // sesudah DELETE terkonfirmasi menghapus penanda
      // menunggu konfirmasi pool itu.
      let penandaBerubah = false;
      for (const [id, batas] of menungguKonfirmasiRef.current) {
        if (seq > batas) {
          menungguKonfirmasiRef.current.delete(id);
          penandaBerubah = true;
        }
      }
      if (penandaBerubah) {
        setMenungguKonfirmasiIds(
          new Set(menungguKonfirmasiRef.current.keys()),
        );
      }
      if (loadSeqRef.current === seq) setLoadError(null);
    } catch (err: unknown) {
      if (loadSeqRef.current !== seq) return;
      if (generasiSesiKini() !== tokenLoad.generasi) return;
      setLoadError({ galat: err });
    } finally {
      if (
        loadSeqRef.current === seq &&
        generasiSesiKini() === tokenLoad.generasi
      ) {
        setIsLoading(false);
      }
    }
  };

  useEffect(() => {
    void loadPools();
  }, []);

  // B-691 (Fase 35): sumber utama basi = muat ulang gagal
  // sesudah sukses pertama dan daftar lama masih tampil
  // (penanda B-668 di bawah). Dalam keadaan ini aksi tulis
  // kartu dibekukan — daftarnya sendiri dinyatakan basi,
  // jadi Edit/Hapus atas barisnya tidak boleh dieksekusi.
  const sumberBasi = loadError != null && pools.length > 0;
  // PR-8 (Blacksmith P1): selama muat ulang berjalan baris lama
  // tetap tampil (skeleton hanya untuk daftar kosong) — membuka
  // Ubah dari baris lama membangun payload pra-simpan pertama,
  // sehingga simpan kedua membatalkan simpan pertama yang baru
  // saja selesai. Aksi tulis kartu dikunci sampai refresh selesai,
  // sama seperti keadaan basi di atas.
  const aksiTerkunci = sumberBasi || isLoading;

  // FE-12 (issue #49): mutasi pool egress wajib menginvalidasi
  // cache query yang dibaca halaman lain (Penyedia membaca
  // ['egressPools'] dengan staleTime 5 menit) — tanpa ini pool
  // baru tidak bisa dipilih dan pool terhapus tetap tampil di sana.
  const segarkanKueriEgress = (
    termasukPenyedia = false,
    poolBerubahId?: string,
    // Ronde 6 temuan 7: ID pool yang DELETE-nya
    // terkonfirmasi sukses dibuang dari cache
    // ['egressPools'] sebelum GET konfirmasi —
    // selector Penyedia/wisaya tidak memilih ulang
    // pool terhapus dari cache. Galat ambigu/edit
    // tidak meneruskan ID ini (tidak optimistis).
    idTerhapus?: string,
  ) => {
    // Review 6451222859: probe hanya dibatalkan bila pool yang
    // sama berubah (ubah/hapus pool itu) — buat pool baru,
    // sebar relay, dan ubah/hapus pool lain tidak membuang
    // probe pool A yang sedang berjalan. Invalidasi cache di
    // bawah tetap berlaku untuk semua mutasi; reload daftar
    // pemanggilnya juga tetap. Indikator uji tetap dibersihkan
    // finally run itu sendiri via token.
    if (poolBerubahId !== undefined) {
      generasiProbePoolRef.current.set(
        poolBerubahId,
        (generasiProbePoolRef.current.get(poolBerubahId) ?? 0) + 1,
      );
    }
    // Sapuan review Blacksmith ronde 2 temuan 5: mutasi
    // pool tidak boleh memakai ulang bacaan pra-mutasi yang
    // terbang di halaman Penyedia — daftar pool, daftar
    // penyedia berhalaman, dan ringkasan agregat semuanya
    // cancel+invalidate.
    const generasiSegarkan = generasiSesiKini();
    void (async () => {
      const saringan = { queryKey: ['egressPools'] };
      await queryClient.cancelQueries(saringan);
      if (generasiSesiKini() !== generasiSegarkan) return;
      if (idTerhapus) {
        queryClient.setQueryData<EgressPool[]>(
          saringan.queryKey,
          (lama) => lama?.filter((p) => p.id !== idTerhapus),
        );
      }
      await queryClient.invalidateQueries(saringan);
    })();
    if (termasukPenyedia) {
      void segarkanDaftarProvider(queryClient);
      void segarkanRingkasanPool(queryClient);
    }
  };

  // Ronde 7 temuan 4: halaman ini penerima
  // penyelesaian mutasi pool sesi yang sama — simpan/
  // buat/sebar/hapus yang selesai sesudah remount
  // menyegarkan daftar + cache halaman yang kini
  // tampil (rekonsiliasi mutasi biasa loadPools(),
  // bukan loadPools(true) khusus probe), bukan
  // instance lama. Invalidasi cache lintas halaman
  // tetap di segarkanKueriEgress.
  usePenerimaMutasiHalaman(
    'egress',
    (
      poolBerubahId,
      termasukPenyedia,
      idTerhapus,
      jalurBerubah,
      jenisMutasi,
      hasilMutasi,
    ) => {
      if (poolBerubahId) {
        tandaiProbeFeedbackHistoris(poolBerubahId);
        if (jalurBerubah !== false) {
          catatPerubahanDefinisiPool(
            identitasSesiKini(),
            poolBerubahId,
            idTerhapus ? 'delete-confirmed' : jenisMutasi,
            hasilMutasi,
          );
        }
      }
      segarkanKueriEgress(termasukPenyedia, poolBerubahId, idTerhapus);
      void loadPools();
    },
  );
  const tanganiMutasiPool = (
    sesiAsal?: string | null,
    poolBerubahId?: string,
    termasukPenyedia = false,
    idTerhapus?: string,
    jalurBerubah = true,
    jenisMutasi: JenisPenandaMutasiPool = 'ambiguous',
    hasilMutasi?: HasilMutasiPool,
  ) => {
    // Ronde 10 temuan 5: penyelesaian sesi lama tidak
    // menginvalidasi query bersama sesi pengganti.
    if (sesiAsal !== undefined && identitasSesiKini() !== sesiAsal) return;
    const penerima =
      sesiAsal !== undefined
        ? penerimaMutasiHalamanAktif('egress', sesiAsal)
        : null;
    if (penerima) {
      penerima(
        poolBerubahId,
        termasukPenyedia,
        idTerhapus,
        jalurBerubah,
        jenisMutasi,
        hasilMutasi,
      );
      return;
    }
    if (poolBerubahId) {
      tandaiProbeFeedbackHistoris(poolBerubahId);
      if (jalurBerubah) {
        catatPerubahanDefinisiPool(
          identitasSesiKini(),
          poolBerubahId,
          idTerhapus ? 'delete-confirmed' : jenisMutasi,
          hasilMutasi,
        );
      }
    }
    segarkanKueriEgress(termasukPenyedia, poolBerubahId, idTerhapus);
    void loadPools();
  };

  const handleDelete = async (id: string, name: string) => {
    // Pertahanan lapis kedua di belakang tombol yang nonaktif.
    if (aksiTerkunci) return;
    if (savingPoolIds.has(id)) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — hapus kedua selagi konfirmasi/
    // DELETE pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan DELETE kedua.
    if (deletingPoolIdRef.current !== null) return;
    const sesiAsal = identitasSesiKini();
    // Ronde 5 temuan 6: kunci registry sebelum konfirmasi
    // — probe/edit/hapus pool ini terkunci di instance
    // hasil remount; batal/gagal melepasnya.
    const kunciHapus = kunciPendingOperasi('hapusPool', sesiAsal, id);
    if (!pendingProbe.mulai(kunciHapus)) return;
    deletingPoolIdRef.current = id;
    try {
      const ok = await confirmModal({
        title: t('egress.hapusPoolJudul'),
        message: t('egress.hapusPoolPesan', { nama: name }),
        confirmText: t('egress.yaHapus'),
        cancelText: t('umum.batal'),
        danger: true,
      });
      // Ronde 10 temuan 4: konfirmasi terikat sesi pembuka.
      if (!ok || identitasSesiKini() !== sesiAsal) return;

      await api.egress.delete(id);
      // Review 6456531246: catat penanda terhapus SEGERA
      // sesudah DELETE berhasil, sebelum reload apa pun —
      // probe pool ini yang sedang berjalan memeriksa penanda
      // ini sebelum memasang panel, karena poolsRef belum
      // berubah sampai reload sesudah hapus diterapkan.
      poolTerhapusRef.current.set(id, urutanProbeKini());
      // Ronde 5 temuan 8: Uji Ping pool ini terkunci
      // sampai GET konfirmasi sesudah DELETE ini berhasil
      // diterapkan.
      menungguKonfirmasiRef.current.set(id, loadSeqRef.current);
      setMenungguKonfirmasiIds(
        new Set(menungguKonfirmasiRef.current.keys()),
      );
      // Sapuan ronde 3 temuan 4: umumkan penghapusan
      // terkonfirmasi ini ke halaman Egress yang kini
      // tampil (hasil remount) — drawer edit + kartu
      // pool ini di sana ikut dibersihkan.
      pengumumanSendiriRef.current.add(id);
      buangPoolDariDaftarTerakhir(id);
      umumkanEntitasTerhapus('poolEgress', id, sesiAsal);
      // Ronde 22 temuan 5: DELETE lokal memakai
      // rekonsiliasi efektif yang sama (overlay ->
      // Direct, assignment cache dilepas).
      if (queryClient) {
        void rekonsiliasiPoolHilang(
          queryClient,
          sesiAsal,
          generasiSesiKini(),
          [id],
          new Set(
            (daftarPoolTerakhirDiterima()?.items ?? []).map(
              (x) => x.id,
            ),
          ),
          Date.now(),
          { umumkan: false },
        );
      }
      if (identitasSesiKini() !== sesiAsal) return;
      toast.success(t('egress.poolDihapusPesan', { nama: name }), t('egress.egressDihapusJudul'));
      // FE-12: hasil ping milik pool yang baru dihapus tidak boleh
      // tertinggal tampil.
      // Audit tahap 3: baca state terbaru, bukan closure basi.
      hapusProbeFeedbackPool(id);
      tanganiMutasiPool(sesiAsal, id, true, id, true, 'delete-confirmed');
    } catch (err: unknown) {
      if (identitasSesiKini() !== sesiAsal) return;
      const message = getErrorMessage(err);
      toast.error(t('egress.gagalHapusPool', { pesan: message }));
      // Sapuan review 6463615657: DELETE gagal bisa terapan
      // di server (respons hilang) — daftar + cache halaman
      // lain disegarkan membaca keadaan sebenarnya, bukan
      // menampilkan pool yang mungkin sudah terhapus.
      tanganiMutasiPool(sesiAsal, id, true, undefined, true, 'ambiguous');
    } finally {
      deletingPoolIdRef.current = null;
      pendingProbe.selesai(kunciHapus);
    }
  };

  // Audit tahap 3: seq per lari probe — hasil/toast lari lama
  // tidak menimpa atau menghapus feedback lari yang lebih baru.
  const handleTestProbe = async (id: string) => {
    // Sapuan ronde 4 temuan 3 + ronde 5 temuan 6/8: probe
    // atas pool yang DELETE-nya sedang berjalan (instance
    // mana pun) atau yang GET konfirmasi sesudah DELETE
    // suksesnya belum berhasil tidak diterbitkan.
    const sesiAsalProbe = identitasSesiKini();
    if (
      deletingPoolIdRef.current === id ||
      menungguKonfirmasiRef.current.has(id) ||
      pendingOperasiBerjalan(
        kunciPendingOperasi('hapusPool', sesiAsalProbe, id),
      )
    ) {
      return;
    }
    const kunciProbe = kunciPendingOperasi(
      'probePoolEgress',
      sesiAsalProbe,
      id,
    );
    // B-1027 (preseden B-985): pertahanan lapis kedua di belakang
    // tombol Uji Ping yang nonaktif — tidak ada uji kedua atas
    // pool yang sama selama uji pertamanya berjalan,
    // termasuk dari instance hasil remount (registry modul).
    if (!pendingProbe.mulai(kunciProbe)) return;
    const token = ++probeTokenSeqRef.current;
    probeTokenRef.current.set(id, token);
    const seq = urutanProbeBerikutnya(id);
    // Review 6456531246: batas kesegaran reload biasa untuk
    // entri probe ini dicatat saat probe dimulai (pool
    // diketahui ada dari kartunya), bukan saat hasil probe
    // disimpan — lihat EntriProbePool.
    const versiPermintaanDaftarSaatProbeMulai = loadSeqRef.current;
    // Review 6451222859: generasi mutasi pool ini saat probe
    // dimulai — penyelesaian usang hanya bila probe tergantikan
    // probe yang lebih baru ATAU pool yang sama diubah/dihapus
    // selagi probe berjalan.
    const generasiPool = generasiProbePoolRef.current.get(id) ?? 0;
    // Review 6452445830 (sapuan pola uji model): probe yang
    // pool-nya diubah selagi berjalan adalah permintaan asal
    // yang hasilnya wajib dilaporkan berlabel konfigurasi pool
    // lama — bukan dibuang senyap, bukan banner kini; hasil
    // sehatnya entri historis bertelemetri penuh (6455343332).
    // Review 6453040817: label itu dinilai tanpa syarat seq —
    // pool yang diubah DAN tergantikan probe pool lain tetap
    // hasil konfigurasi lama. Kegagalan probe tergantikan
    // (pool independen) juga wajib toast bernama pool di
    // bawah; sukses tergantikan berkonfigurasi sama senyap
    // toast-nya tetapi buktinya disimpan per pool (review
    // 6453683757), panel teratas milik probe terakhir.
    const konfigurasiPoolBerubah = () =>
      (generasiProbePoolRef.current.get(id) ?? 0) !== generasiPool;
    // Review 6454452066: snapshot konfigurasi pemilik probe
    // dari daftar terbaru saat probe dimulai, dan pemeriksaan
    // keberadaan pool di daftar terbaru (ref) sebelum hasil
    // dipasang — pool yang sudah diketahui terhapus (reload
    // selagi probe berjalan tidak lagi memuatnya) tidak
    // dipasangi panel kini; hasilnya toast berlabel historis
    // dan entri pool lain tetap disimpan.
    const poolAwal =
      poolsRef.current.find((pool) => pool.id === id) ??
      pools.find((pool) => pool.id === id);
    const sidikKonfigurasiAwal = poolAwal
      ? sidikKonfigurasiPool(poolAwal)
      : null;
    // Review 6456531246: penanda DELETE lokal yang berhasil
    // juga bukti pool terhapus, diperiksa sebelum panel apa
    // pun dipasang — poolsRef belum berubah sampai reload
    // sesudah hapus diterapkan, dan tanpa penanda ini cabang
    // konfigurasi-berubah di bawah memasang entri historis
    // untuk pool yang sudah terhapus. Hanya probe yang sudah
    // dimulai saat DELETE berhasil (seq tidak lebih besar
    // dari penanda) yang terblokir; probe baru pool buat-ulang
    // ber-ID sama tidak.
    const poolSudahTerhapusDiketahui = () =>
      (poolTerhapusRef.current.get(id) ?? -1) >= seq ||
      (!poolsRef.current.some((pool) => pool.id === id) &&
        (poolAwal !== undefined || poolsRef.current.length > 0));
    const namaPool = poolAwal?.name;
    // Review 6453040817: kunci dedup toast menyertakan token
    // run ini di SEMUA jalur sukses/galat — kunci per pool
    // saja membuat toast run berikutnya atas pool yang sama
    // tertelan dedup toast run sebelumnya yang masih tampil,
    // padahal itu kegagalan baru. Dalam satu run kuncinya
    // tetap sama persis.
    // Ronde 7 temuan 11: kunci dedup toast memakai seq
    // monotonik tingkat modul, bukan token per instance
    // yang mengulang sesudah remount.
    const kunciDedupProbe = `probe-${id}-${seq}`;
    // Sapuan review 6456531246: pool terhapus dilabeli
    // historis, bukan konfigurasi lama — DELETE lokal juga
    // menaikkan generasi pool, tetapi "konfigurasi kini belum
    // terverifikasi" menyesatkan untuk pool yang sudah tidak
    // ada.
    const labelKonfigurasiLama = () =>
      poolSudahTerhapusDiketahui() || !terpasangRef.current
        ? ` · ${t('egress.hasilProbeHistoris')}`
        : konfigurasiPoolBerubah()
          ? ` · ${t('egress.hasilProbeKonfigurasiLama')}`
          : '';
    const umumkanGalatProbe = (detail: string) =>
      toast.error(
        `${namaPool ?? id} · ${detail}${labelKonfigurasiLama()}`,
        t('egress.ujiEgressGagal'),
        { dedupeKey: kunciDedupProbe },
      );
    // Ronde 5 temuan 5: pemilik terpasang menyimpan panel
    // sendiri; pemilik lepas meneruskan ke penerima
    // halaman aktif sesi asal (panel historis di sana)
    // dan rekonsiliasi daftar dilakukan halaman itu.
    const simpanAtauTeruskan = (feedback: EgressProbeFeedbackData) => {
      if (terpasangRef.current) {
        simpanProbeFeedbackPool(
          feedback,
          seq,
          sidikKonfigurasiAwal,
          versiPermintaanDaftarSaatProbeMulai,
        );
      } else if (identitasSesiKini() === sesiAsalProbe) {
        penerimaHasilProbeEgressAktif(sesiAsalProbe)?.terimaHasilProbe(
          feedback,
          sidikKonfigurasiAwal,
          seq,
        );
      }
    };
    const rekonsiliasiProbeSelesai = () => {
      if (terpasangRef.current) {
        void loadPools(true);
      } else if (identitasSesiKini() === sesiAsalProbe) {
        penerimaHasilProbeEgressAktif(
          sesiAsalProbe,
        )?.rekonsiliasiDaftar();
      }
    };
    // Review 6453683757: probe baru hanya membersihkan entri
    // pool-nya sendiri (bukti run sebelumnya pool ini diganti
    // run ini) — entri pool lain tetap tampil selagi probe
    // ini berjalan dan sesudahnya.
    hapusProbeFeedbackPool(id);
    hasilProbeTertundaRef.current.delete(id);
    try {
      const res = await api.egress.test(id);
      // Ronde 6 temuan 5: hasil probe sesi lama tidak
      // diumumkan/dipasang/direkonsiliasi ke sesi login
      // pengganti; finally melepas kunci asal.
      if (identitasSesiKini() !== sesiAsalProbe) return;
      // CodeRabbit PR #282: endpoint probe menyimpan kesehatan
      // pool sebelum merespons — respons usang pun wajib
      // menyegarkan daftar; seq hanya menjaga urutan panel.
      // Review 6451222859: penyegaran itu rekonsiliasi probe
      // ini, bukan refresh biasa — panel per pool yang sudah
      // terpasang tidak ikut terhapus olehnya.
      const isHealthy =
        (res.status === 'healthy' || res.success === true) &&
        typeof res.latency_ms === 'number';
      if (poolSudahTerhapusDiketahui()) {
        // Pool sudah diketahui terhapus dari daftar terbaru:
        // dilaporkan toast berlabel, tanpa panel yatim (review
        // 6454452066) — berlaku juga bila probe ini tergantikan
        // probe pool lain (review 6453040817). Entri pool ini
        // sudah dibersihkan saat probe dimulai; entri pool lain
        // tidak disentuh.
        if (isHealthy) {
          toast.success(
            `${namaPool ?? id} · ${res.latency_ms} ms${labelKonfigurasiLama()}`,
            undefined,
            { dedupeKey: kunciDedupProbe },
          );
        } else {
          umumkanGalatProbe(
            res.message || res.error || t('egress.proksiTidakMerespons'),
          );
        }
      } else if (konfigurasiPoolBerubah()) {
        // Review 6455343332: edit lokal pool menaikkan generasi
        // sebelum probe kembali — hasil sehatnya milik
        // konfigurasi lama dan telemetri penuhnya (IP keluar/
        // negara/PoP) tidak boleh hilang menyisakan toast
        // nama+latensi. Simpan sebagai entri historis berlabel
        // konfigurasi lama (bukan panel kini) di samping toast
        // berlabel yang sama; kegagalan tetap toast galat
        // bernama pool berlabel lama.
        if (isHealthy) {
          simpanAtauTeruskan({
            poolId: id,
            poolName: namaPool,
            historis: true,
            konfigurasiLama: true,
            result: res,
          });
          toast.success(
            `${namaPool ?? id} · ${res.latency_ms} ms${labelKonfigurasiLama()}`,
            undefined,
            { dedupeKey: kunciDedupProbe },
          );
        } else {
          umumkanGalatProbe(
            res.message || res.error || t('egress.proksiTidakMerespons'),
          );
        }
      } else if (isHealthy) {
        // Panel telemetri kaya per pool (Exit IP, Edge PoP,
        // Region, Latensi), terikat versi data tampil + seq
        // probe ini. Review 6453683757: sukses yang
        // tergantikan probe pool lain yang mulai belakangan
        // tetap disimpan di sini — panel teratas milik probe
        // terakhir yang dimulai, bukti pool ini tampil di
        // bawahnya, bukan dibuang.
        simpanAtauTeruskan({
          poolId: id,
          poolName: namaPool,
          result: res,
        });
        if (!terpasangRef.current) {
          toast.success(
            `${namaPool ?? id} · ${res.latency_ms} ms${labelKonfigurasiLama()}`,
            undefined,
            { dedupeKey: kunciDedupProbe },
          );
        }
      } else {
        // Redam banner error in-page; pusatkan notifikasi
        // kegagalan secara tunggal ke Toast bernama pool
        // (sapuan review 6453040817: semua jalur galat probe
        // menyebut pool-nya, termasuk yang tergantikan probe
        // pool lain — kegagalan pool independen tidak ditekan
        // supersesi panel). Entri pool lain tetap tampil.
        umumkanGalatProbe(
          res.message || res.error || t('egress.proksiTidakMerespons'),
        );
      }
      rekonsiliasiProbeSelesai();
    } catch (err: unknown) {
      if (identitasSesiKini() !== sesiAsalProbe) return;
      // Review 6453040817: galat jaringan probe tergantikan
      // pool lain juga tidak ditekan — sama seperti respons
      // tidak sehat di atas. Entri pool ini sudah dibersihkan
      // saat probe dimulai; entri pool lain tidak disentuh.
      umumkanGalatProbe(
        t('egress.ujiKoneksiGagal', { pesan: getErrorMessage(err) }),
      );
      // Review 6463615657: backend mencatat kesehatan pool
      // sebelum merespons, jadi galat transport run terbaru
      // pun wajib memuat ulang daftar — kartu tidak boleh
      // menampilkan last_health_status lama sampai muat
      // ulang manual, sejajar jalur sukses yang selalu
      // loadPools(true). Perilaku panel probe usang
      // (generasi/seq) tidak berubah.
      rekonsiliasiProbeSelesai();
    } finally {
      // CodeRabbit PR #282: hanya run terbaru pool ini yang
      // membersihkan indikatornya.
      if (probeTokenRef.current.get(id) === token) {
        probeTokenRef.current.delete(id);
        pendingProbe.selesai(kunciProbe);
      }
    }
  };
  return (
    <div className="space-y-6">
      {/* Header Halaman */}
      <PageHeader
        description={t('egress.deskripsi')}
        actions={
          // Audit UI/UX Des 2026: flex-wrap + label nowrap — di 320px
          // label tombol dulu membungkus jadi 3 baris di dalam tombol.
          <div className="flex flex-wrap items-center gap-2">
            {/* B-852: tombol ikon-saja wajib bernama aksesibel (aria-label
                + title), ikonnya dekoratif bagi teknologi bantu. */}
            <Button
              variant="secondary"
              size="md"
              onClick={() => void loadPools()}
              isLoading={isLoading}
              aria-label={t('egress.muatUlangAria')} className="min-w-[44px] sm:pointer-fine:min-w-0"
              title={t('egress.muatUlangAria')}
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
            {/* Refaktor UI/UX Des 2026: aksi sekunder polos — bingkai
                dan ikon beraksen dulu membuatnya bersaing dengan satu-
                satunya aksi primer ("Tambah Pool"). */}
            <Button
              variant="secondary"
              size="md"
              onClick={() => setIsProvisionOpen(true)}
              icon={<Zap className="w-3.5 h-3.5" />}
              className="whitespace-nowrap"
            >
              {t('egress.sebarkanOtomatis')}
            </Button>
            {/* B-1673 (pola B-1665): CTA primer header disembunyikan
                pada keadaan kosong yang sudah termuat — EmptyState
                di bawah membawa CTA-nya sendiri, sehingga tidak ada
                dua tombol primer untuk aksi yang sama. Tetap tampil
                saat ada data atau muat gagal (anti-kedip). */}
            {(pools.length > 0 || (!isLoading && loadError != null)) && (
              <Button
                variant="primary"
                size="md"
                onClick={() => setIsCreateOpen(true)}
                icon={<Plus className="w-4 h-4" />}
                className="whitespace-nowrap"
              >
                {t('egress.tambahPool')}
              </Button>
            )}
          </div>
        }
      />

      {loadError && <QueryError message={getErrorMessage(loadError.galat)} onRetry={() => void loadPools()} />}

      {/* B-668: penanda "data terakhir" persisten standar B-650 —
          QueryError di atas persisten tetapi tidak menyatakan
          kartu pool di bawahnya adalah data terakhir saat muat
          ulang gagal sesudah sukses pertama. */}
      {loadError != null && pools.length > 0 && <PenandaDataTerakhir />}

      {/* Hasil Test Probe per pool (review 6453683757): panel
          probe terakhir yang dimulai paling atas, bukti pool
          lain tetap tampil di bawahnya; tutup hanya panel
          pool itu. */}
      {[...probeFeedbackPerPool.values()]
        .sort((a, b) => b.seq - a.seq)
        .map((entri) => (
          <EgressProbeFeedback
            key={entri.feedback.poolId}
            feedback={entri.feedback}
            onDismiss={() => hapusProbeFeedbackPool(entri.feedback.poolId)}
          />
        ))}

      {/* Daftar Baris Egress Pool (W3-04) */}
      {isLoading && pools.length === 0 ? (
        <div role="status" aria-busy="true" aria-label={t('egress.memuatDaftar')}>
        <div className="space-y-3 animate-pulse" aria-hidden="true">
          {[1, 2, 3].map((i) => (
            <div key={i} className="bg-bg-surface-1/40 border border-border/60 rounded-xl flex items-center gap-3 p-3 sm:p-5">
              <div className="w-9 h-9 rounded-md bg-bg-surface-2 shrink-0" />
              <div className="space-y-1.5 flex-1">
                <div className="h-4 bg-bg-surface-2 rounded w-1/3" />
                <div className="h-3 bg-bg-surface-2 rounded w-1/4" />
              </div>
              <div className="h-3 bg-bg-surface-2 rounded w-24" />
              <div className="h-8 bg-bg-surface-2 rounded w-40" />
            </div>
          ))}
        </div>
        </div>
      ) : keadaanMuat({ memuat: isLoading, gagal: loadError != null, jumlah: pools.length }) === 'gagal' ? (
        // B-407: muatan gagal — daftar kosong berarti belum
        // terukur, bukan "belum ada pool". QueryError di atas sudah
        // membawa rincian + coba lagi; di sini cukup teks netral
        // tanpa CTA buat-baru yang menyiratkan kekosongan.
        <Card bodyClassName="p-3 sm:p-5 text-center">
          <h3 className="text-base font-bold text-text-primary">{t('egress.belumDapatDimuat')}</h3>
          <p className="text-xs text-text-secondary mt-1 max-w-md mx-auto">
            {t('egress.belumTerukur')}
          </p>
        </Card>
      ) : pools.length === 0 ? (
        <EmptyState
          icon={<Network className="w-5 h-5" />}
          title={t('egress.belumAdaPool')}
          description={t('egress.tambahProksiDeskripsi')}
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsCreateOpen(true)}
              icon={<Plus className="w-4 h-4" />}
            >
              {t('egress.tambahPoolSekarang')}
            </Button>
          }
        />
      ) : (
        <div className="space-y-3" aria-busy={isLoading}>
          {pools.map((p) => (
            <EgressPoolCard
              key={p.id}
              pool={p}
              isTesting={testingIds.has(p.id)}
              onTestProbe={handleTestProbe}
              onEdit={(pool) => {
                // B-691: jangan buka drawer edit dengan payload
                // pool basi (lapis kedua di belakang tombol).
                // Ronde 4 temuan 3: pool yang DELETE-nya
                // sedang berjalan juga tidak dibuka untuk
                // diedit instance ini.
                if (
                  !aksiTerkunci &&
                  deletingPoolIdRef.current !== pool.id &&
                  !deletingPoolIds.has(pool.id) &&
                  !savingPoolIds.has(pool.id)
                ) {
                  setEditingPool(pool);
                }
              }}
              onDelete={handleDelete}
              aksiTerkunci={aksiTerkunci}
              isDeleting={deletingPoolIds.has(p.id)}
              probeTerkunci={menungguKonfirmasiIds.has(p.id)}
              isSaving={savingPoolIds.has(p.id)}
            />
          ))}
        </div>
      )}

      {/* Modal Tambah Egress Pool */}
      <CreateEgressDrawer
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSuccess={(sesiAsal) => tanganiMutasiPool(sesiAsal)}
      />

      {/* Modal Edit Egress Pool */}
      <EditEgressDrawer
        pool={editingPool}
        onClose={() => setEditingPool(null)}
        onSuccess={(
          sesiAsal,
          poolId,
          jalurBerubah,
          jenisMutasi,
          hasilMutasi,
        ) =>
          tanganiMutasiPool(
            sesiAsal,
            poolId,
            false,
            undefined,
            jalurBerubah,
            jenisMutasi ?? 'edit',
            hasilMutasi,
          )
        }
      />

      {/* Drawer Sebarkan Otomatis Relay Proksi Cloud (Cloudflare & Deno) */}
      <CloudProvisionDrawer
        isOpen={isProvisionOpen}
        onClose={() => setIsProvisionOpen(false)}
        onSuccess={(sesiAsal) =>
          // FE-12 (ronde 1 Neon PR #53): penyebaran
          // otomatis juga membuat pool baru di server —
          // wajib ikut menginvalidasi kueri egress, sama
          // seperti drawer buat/ubah/hapus.
          tanganiMutasiPool(sesiAsal)
        }
      />
    </div>
  );
};
