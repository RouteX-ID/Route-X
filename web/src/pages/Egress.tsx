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
  EgressProbeFeedback,
  EgressPoolCard,
  CreateEgressDrawer,
  EditEgressDrawer,
  CloudProvisionDrawer,
  type EgressProbeFeedbackData,
} from '../components/egress';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import { getErrorMessage } from '../utils/error';

export const Egress: React.FC = () => {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();
  const [pools, setPools] = useState<EgressPool[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ galat: unknown } | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isProvisionOpen, setIsProvisionOpen] = useState(false);
  const [editingPool, setEditingPool] = useState<EgressPool | null>(null);

  // State hasil uji koneksi live probe. CodeRabbit PR #282:
  // pool yang sedang diuji dilacak PER ID (Set ref + state) —
  // satu ID bersama membuat tombol pool A aktif lagi sesudah
  // probe B dimulai, dan klik A mengirim probe kedua.
  const [testingIds, setTestingIds] = useState<ReadonlySet<string>>(new Set());
  const testingIdsRef = useRef<Set<string>>(new Set());
  // Token run per pool: finally hanya membersihkan indikator
  // milik run-nya sendiri (urutan A1→B→A2: finally A1 tidak
  // boleh menghapus indikator A2).
  const probeTokenRef = useRef<Map<string, number>>(new Map());
  const probeTokenSeqRef = useRef(0);
  // Seq supersesi probe: dinaikkan tiap probe baru — panel
  // bersama tunggal milik probe terakhir yang dimulai, hasil
  // probe yang tergantikan tidak menimpa panel itu.
  // Review 6453040817: panel bersama bukan alasan menekan
  // notifikasi kegagalan pool independen — probe A yang gagal
  // sesudah probe B dimulai tetap wajib toast galat bernama
  // pool A (sukses tergantikan tetap senyap: kesehatan pool
  // terbaca dari daftar hasil rekonsiliasi, panel milik B).
  // Review 6451222859: mutasi pool TIDAK lagi menaikkan seq
  // global ini (probe pool A ikut dibuang saat pool baru
  // dibuat / pool B diubah); pembatalan mutasi per pool lewat
  // generasi di bawah.
  const probeSeqRef = useRef(0);
  // Generasi mutasi per pool: naik hanya saat pool itu sendiri
  // diubah/dihapus (lihat segarkanKueriEgress). Probe menangkap
  // generasi pool-nya saat dimulai; penyelesaian sesudah
  // generasi itu naik milik konfigurasi lama dan dibuang.
  const generasiProbePoolRef = useRef<Map<string, number>>(new Map());
  // B-1072 (Putaran #20 K-02): pool yang sedang dihapus — pola
  // B-1050: ref sinkron menahan klik kedua bahkan sebelum render
  // ulang; state-nya menonaktifkan tombol Hapus kartu.
  const [deletingPoolId, setDeletingPoolId] = useState<string | null>(null);
  const deletingPoolIdRef = useRef<string | null>(null);
  const [probeFeedback, setProbeFeedback] = useState<EgressProbeFeedbackData | null>(null);
  // Sapuan review 6450553323: banner probe adalah bukti jalur
  // saat probe berjalan. Reload daftar pool sesudahnya tidak
  // dapat membedakan rotasi userinfo URL proxy (masked_hint
  // menutupnya, sidik sama), jadi banner tidak boleh awet
  // melewati reload itu sebagai bukti jalur kini. Cermin ref +
  // versi data tampil saat probe selesai mengikat banner ke
  // sesi probe-nya: reload pasca-probe sendiri tidak
  // membersihkannya, reload berikutnya yang datanya diterapkan
  // membersihkannya (pola edit/hapus pool yang sudah ada).
  const probeFeedbackRef = useRef<EgressProbeFeedbackData | null>(null);
  const versiFeedbackRef = useRef(0);
  // Review 6451222859: seq probe pemilik panel kini. Refresh
  // rekonsiliasi probe lama (tergantikan) yang baru mendarat
  // sesudah panel probe terbaru terpasang tidak boleh
  // menghapus panel itu — rekonsiliasi hanya membersihkan
  // panel yang lebih lama dari probe pemiliknya.
  const seqFeedbackRef = useRef(0);
  const tetapkanProbeFeedback = (
    berikut:
      | EgressProbeFeedbackData
      | null
      | ((prev: EgressProbeFeedbackData | null) => EgressProbeFeedbackData | null),
  ) => {
    const nilai =
      typeof berikut === 'function'
        ? berikut(probeFeedbackRef.current)
        : berikut;
    probeFeedbackRef.current = nilai;
    setProbeFeedback(nilai);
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
  // Review 6451222859: bedakan rekonsiliasi probe (refresh
  // membaca balik kesehatan yang disimpan endpoint probe,
  // termasuk probe tergantikan yang respons usangnya tetap
  // wajib menyegarkan daftar) dari refresh biasa (manual /
  // mutasi) yang menginvalidasi panel kini. Rekonsiliasi
  // membawa seq probe pemiliknya dan hanya membersihkan
  // panel yang lebih lama dari probe itu — panel probe
  // terbaru tidak terhapus refresh probe lama
  // yang mendarat belakangan.
  const loadPools = async (rekonsiliasiProbeSeq?: number) => {
    const seq = ++loadSeqRef.current;
    setIsLoading(true);
    try {
      const res = await api.egress.list();
      if (seq <= versiDataTampilRef.current) return;
      versiDataTampilRef.current = seq;
      // Sapuan review 6450553323: data reload biasa yang
      // diterapkan sesudah banner probe terpasang membersihkan
      // banner itu (rotasi userinfo tertopeng tidak
      // terbedakan) — kecuali rekonsiliasi sesi probe pemilik
      // banner tersebut (review 6451222859 di atas).
      if (
        probeFeedbackRef.current &&
        seq > versiFeedbackRef.current &&
        (rekonsiliasiProbeSeq === undefined ||
          rekonsiliasiProbeSeq > seqFeedbackRef.current)
      ) {
        tetapkanProbeFeedback(null);
      }
      setPools(res.items || []);
      if (loadSeqRef.current === seq) setLoadError(null);
    } catch (err: unknown) {
      if (loadSeqRef.current !== seq) return;
      setLoadError({ galat: err });
    } finally {
      if (loadSeqRef.current === seq) setIsLoading(false);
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

  const queryClient = useQueryClient();
  // FE-12 (issue #49): mutasi pool egress wajib menginvalidasi
  // cache query yang dibaca halaman lain (Penyedia membaca
  // ['egressPools'] dengan staleTime 5 menit) — tanpa ini pool
  // baru tidak bisa dipilih dan pool terhapus tetap tampil di sana.
  const segarkanKueriEgress = (
    termasukPenyedia = false,
    poolBerubahId?: string,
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
    void queryClient.invalidateQueries({ queryKey: ['egressPools'] });
    if (termasukPenyedia) {
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
      void queryClient.invalidateQueries({ queryKey: ['providersPoolSummary'] });
    }
  };

  const handleDelete = async (id: string, name: string) => {
    // Pertahanan lapis kedua di belakang tombol yang nonaktif.
    if (aksiTerkunci) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — hapus kedua selagi konfirmasi/
    // DELETE pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan DELETE kedua.
    if (deletingPoolIdRef.current !== null) return;
    deletingPoolIdRef.current = id;
    setDeletingPoolId(id);
    try {
      const ok = await confirmModal({
        title: t('egress.hapusPoolJudul'),
        message: t('egress.hapusPoolPesan', { nama: name }),
        confirmText: t('egress.yaHapus'),
        cancelText: t('umum.batal'),
        danger: true,
      });
      if (!ok) return;

      await api.egress.delete(id);
      toast.success(t('egress.poolDihapusPesan', { nama: name }), t('egress.egressDihapusJudul'));
      // FE-12: hasil ping milik pool yang baru dihapus tidak boleh
      // tertinggal tampil.
      // Audit tahap 3: baca state terbaru, bukan closure basi.
      tetapkanProbeFeedback((prev) => (prev?.poolId === id ? null : prev));
      segarkanKueriEgress(true, id);
      void loadPools();
    } catch (err: unknown) {
      const message = getErrorMessage(err);
      toast.error(t('egress.gagalHapusPool', { pesan: message }));
    } finally {
      deletingPoolIdRef.current = null;
      setDeletingPoolId(null);
    }
  };

  // Audit tahap 3: seq per lari probe — hasil/toast lari lama
  // tidak menimpa atau menghapus feedback lari yang lebih baru.
  const handleTestProbe = async (id: string) => {
    // B-1027 (preseden B-985): pertahanan lapis kedua di belakang
    // tombol Uji Ping yang nonaktif — tidak ada uji kedua atas
    // pool yang sama selama uji pertamanya berjalan (ref per ID,
    // CodeRabbit PR #282).
    if (testingIdsRef.current.has(id)) return;
    testingIdsRef.current.add(id);
    setTestingIds(new Set(testingIdsRef.current));
    const token = ++probeTokenSeqRef.current;
    probeTokenRef.current.set(id, token);
    const seq = ++probeSeqRef.current;
    // Review 6451222859: generasi mutasi pool ini saat probe
    // dimulai — penyelesaian usang hanya bila probe tergantikan
    // probe yang lebih baru ATAU pool yang sama diubah/dihapus
    // selagi probe berjalan.
    const generasiPool = generasiProbePoolRef.current.get(id) ?? 0;
    const probeUsang = () =>
      probeSeqRef.current !== seq ||
      (generasiProbePoolRef.current.get(id) ?? 0) !== generasiPool;
    // Review 6452445830 (sapuan pola uji model): probe yang
    // pool-nya diubah selagi berjalan adalah permintaan asal
    // yang hasilnya wajib dilaporkan berlabel konfigurasi pool
    // lama — bukan dibuang senyap, bukan banner kini.
    // Review 6453040817: label itu dinilai tanpa syarat seq —
    // pool yang diubah DAN tergantikan probe pool lain tetap
    // hasil konfigurasi lama. Kegagalan probe tergantikan
    // (pool independen) juga wajib toast bernama pool di
    // bawah; hanya sukses tergantikan berkonfigurasi sama
    // yang senyap (panel milik probe terakhir).
    const konfigurasiPoolBerubah = () =>
      (generasiProbePoolRef.current.get(id) ?? 0) !== generasiPool;
    const namaPool = pools.find((pool) => pool.id === id)?.name;
    // Review 6453040817: kunci dedup toast menyertakan token
    // run ini di SEMUA jalur sukses/galat — kunci per pool
    // saja membuat toast run berikutnya atas pool yang sama
    // tertelan dedup toast run sebelumnya yang masih tampil,
    // padahal itu kegagalan baru. Dalam satu run kuncinya
    // tetap sama persis.
    const kunciDedupProbe = `probe-${id}-${token}`;
    const labelKonfigurasiLama = () =>
      konfigurasiPoolBerubah()
        ? ` · ${t('egress.hasilProbeKonfigurasiLama')}`
        : '';
    const umumkanGalatProbe = (detail: string) =>
      toast.error(
        `${namaPool ?? id} · ${detail}${labelKonfigurasiLama()}`,
        t('egress.ujiEgressGagal'),
        { dedupeKey: kunciDedupProbe },
      );
    tetapkanProbeFeedback(null);
    try {
      const res = await api.egress.test(id);
      // CodeRabbit PR #282: endpoint probe menyimpan kesehatan
      // pool sebelum merespons — respons usang pun wajib
      // menyegarkan daftar; seq hanya menjaga banner/toast.
      // Review 6451222859: penyegaran itu rekonsiliasi probe
      // ini, bukan refresh biasa — panel probe terbaru yang
      // sudah terpasang tidak ikut terhapus olehnya.
      const isHealthy =
        (res.status === 'healthy' || res.success === true) &&
        typeof res.latency_ms === 'number';
      if (probeUsang()) {
        if (!isHealthy) {
          // Review 6453040817: kegagalan pool independen tidak
          // ditekan supersesi panel — toast galat bernama pool
          // ini (berlabel konfigurasi lama bila pool-nya juga
          // diubah selagi probe berjalan).
          umumkanGalatProbe(
            res.message || res.error || t('egress.proksiTidakMerespons'),
          );
        } else if (konfigurasiPoolBerubah()) {
          toast.success(
            `${namaPool ?? id} · ${res.latency_ms} ms${labelKonfigurasiLama()}`,
            undefined,
            { dedupeKey: kunciDedupProbe },
          );
        }
        // Sukses tergantikan berkonfigurasi sama: senyap,
        // panel milik probe terakhir yang dimulai.
        void loadPools(seq);
        return;
      }

      if (isHealthy) {
        // Tampilkan panel telemetri kaya di halaman (Exit IP, Edge PoP, Region, Latensi)
        tetapkanProbeFeedback({ poolId: id, poolName: namaPool, result: res });
        // Sapuan review 6450553323: ikat banner ke versi data
        // tampil sesi probe ini (lihat probeFeedbackRef).
        // Review 6451222859: dan ke seq probe pemiliknya, agar
        // rekonsiliasi probe lama tidak menghapusnya.
        versiFeedbackRef.current = versiDataTampilRef.current;
        seqFeedbackRef.current = seq;
      } else {
        // Redam banner error in-page; pusatkan notifikasi
        // kegagalan secara tunggal ke Toast bernama pool
        // (sapuan review 6453040817: semua jalur galat probe
        // menyebut pool-nya, bukan hanya yang tergantikan).
        tetapkanProbeFeedback(null);
        umumkanGalatProbe(
          res.message || res.error || t('egress.proksiTidakMerespons'),
        );
      }
      void loadPools(seq);
    } catch (err: unknown) {
      // Review 6453040817: galat jaringan probe tergantikan
      // pool lain juga tidak ditekan — sama seperti respons
      // tidak sehat di atas. Panel hanya dibersihkan bila
      // probe ini masih pemiliknya (bukan usang).
      if (!probeUsang()) tetapkanProbeFeedback(null);
      umumkanGalatProbe(
        t('egress.ujiKoneksiGagal', { pesan: getErrorMessage(err) }),
      );
      if (probeUsang()) void loadPools(seq);
    } finally {
      // CodeRabbit PR #282: hanya run terbaru pool ini yang
      // membersihkan indikatornya.
      if (probeTokenRef.current.get(id) === token) {
        probeTokenRef.current.delete(id);
        testingIdsRef.current.delete(id);
        setTestingIds(new Set(testingIdsRef.current));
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

      {/* Notifikasi Hasil Test Probe */}
      <EgressProbeFeedback feedback={probeFeedback} onDismiss={() => tetapkanProbeFeedback(null)} />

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
                if (!aksiTerkunci) setEditingPool(pool);
              }}
              onDelete={handleDelete}
              aksiTerkunci={aksiTerkunci}
              isDeleting={deletingPoolId === p.id}
            />
          ))}
        </div>
      )}

      {/* Modal Tambah Egress Pool */}
      <CreateEgressDrawer
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSuccess={() => {
          segarkanKueriEgress();
          void loadPools();
        }}
      />

      {/* Modal Edit Egress Pool */}
      <EditEgressDrawer
        pool={editingPool}
        onClose={() => setEditingPool(null)}
        onSuccess={() => {
          // FE-12: URL pool bisa berubah saat edit — hasil ping
          // lama untuk pool ini tidak lagi menggambarkan dirinya.
          if (editingPool) {
            const idDiubah = editingPool.id;
            tetapkanProbeFeedback((prev) => (prev?.poolId === idDiubah ? null : prev));
          }
          segarkanKueriEgress(false, editingPool?.id);
          void loadPools();
        }}
      />

      {/* Drawer Sebarkan Otomatis Relay Proksi Cloud (Cloudflare & Deno) */}
      <CloudProvisionDrawer
        isOpen={isProvisionOpen}
        onClose={() => setIsProvisionOpen(false)}
        onSuccess={() => {
          // FE-12 (ronde 1 Neon PR #53): penyebaran otomatis juga
          // membuat pool baru di server — wajib ikut menginvalidasi
          // kueri egress, sama seperti drawer buat/ubah/hapus.
          segarkanKueriEgress();
          void loadPools();
        }}
      />
    </div>
  );
};
