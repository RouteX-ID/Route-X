import React, { useEffect, useState, useRef, useCallback, useContext, useMemo } from 'react';
import { api, ApiError } from '../api/client';
import type {
  ObservabilitySummary,
  TimeSeriesPoint,
  Provider,
  SystemOverview,
  RequestLog,
  Model,
} from '../types';
import { useToast } from '../context/ToastContext';
import {
  DashboardHero,
  QuickStartGuide,
  PerformanceMetricsRibbon,
  LiveRequestsFeed,
  ProviderHealthMatrix,
} from '../components/dashboard';
import { WidgetErrorBoundary } from '../components/common/WidgetErrorBoundary';
import { PeringatanDaftarTerpotong } from '../components/common/PeringatanDaftarTerpotong';
import { PenandaDataTerakhir } from '../components/common/PenandaDataTerakhir';
import {
  bacaPrefQuickStart,
  simpanPrefQuickStart,
  type PrefQuickStart,
} from '../components/dashboard/quickstartPrefs';
import {
  barisBuktiRespons,
  setupSelesaiPanduan,
  type StatusPanduan,
} from '../components/dashboard/quickstartStatus';
import { localeAktif } from '../lib/bahasa/inti';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';
import { pesanGalatMentah } from '../utils/error';
import {
  statusKesehatanEfektif,
  usePenandaKesehatanBelumTerverifikasi,
  usePengukuranKesehatan,
  catatSidikKesehatanAwal,
  catatSnapshotKesehatanServerBatch,
  denganBatchKesehatan,
} from '../lib/kesehatanPenyedia';
import { identitasSesiKini, useIdentitasSesi } from '../lib/identitasSesi';
import { QueryClientContext } from '@tanstack/react-query';
import { muatDaftarProvider } from '../lib/daftarProvider';
import {
  urutanHapusKini,
  urutanHapusPenyediaTerakhir,
} from '../lib/entitasTerhapus';
import {
  fieldPengukuranEfektif,
  proyeksikanPenyediaEfektif,
  useVersiOverlayKonfigurasi,
} from '../lib/penerimaKonfigurasiPenyedia';

interface DataDaftarProvider {
  items: Provider[];
  terpotong: boolean;
  versiPermintaan: number;
  versiBaris: Record<string, number>;
}

// PR-I2: pesan banner disimpan sebagai kunci+nilai agar saklar
// bahasa mengubah banner yang sudah tampil; pesan backend mentah
// tetap string apa adanya (di luar kamus web, keputusan Arpay).
// PR-I2 (tinjauan Blacksmith ronde 1): sumber disimpan sebagai kunci
// agar nama sumber ikut berganti saat saklar bahasa, bukan hanya
// kalimat bingkainya.
type PesanTerjemah = { kunci: KunciBahasa; sumber: KunciBahasa[]; pemisah: KunciBahasa | null };

const TrafficChart = React.lazy(() =>
  import('../components/dashboard/TrafficChart').then((m) => ({ default: m.TrafficChart }))
);

const TrafficChartSkeleton: React.FC = () => {
  const { t } = useBahasa();
  return (
  <div
    role="status"
    aria-label={t('dasbor.memuatGrafik')}
    className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5 flex flex-col justify-between animate-pulse min-h-[340px]"
  >
    {/* Minimalist zinc header skeleton */}
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3 sm:mb-4">
      <div className="flex items-center gap-2">
        <div className="w-4 h-4 rounded bg-bg-surface-2" />
        <div>
          <div className="h-4 w-40 bg-bg-surface-2 rounded mb-1" />
          <div className="h-2.5 w-20 bg-bg-surface-2/60 rounded" />
        </div>
      </div>
      <div className="flex items-center overflow-x-auto max-w-full bg-bg-surface-2/50 p-0.5 rounded-md border border-border/60 gap-1">
        <div className="h-6 w-10 bg-bg-surface-2 rounded" />
        <div className="h-6 w-10 bg-bg-surface-2 rounded" />
        <div className="h-6 w-12 bg-bg-surface-2 rounded" />
        <span className="w-px h-4 bg-bg-surface-2 mx-0.5" />
        <div className="h-6 w-7 bg-bg-surface-2 rounded" />
        <div className="h-6 w-7 bg-bg-surface-2 rounded" />
        <div className="h-6 w-8 bg-bg-surface-2 rounded" />
      </div>
    </div>

    {/* Minimalist zinc area chart silhouette */}
    <div className="h-52 sm:h-64 w-full pt-1 sm:pt-2 flex flex-col justify-end relative overflow-hidden rounded-md bg-bg-base border border-border/80 p-4">
      <div className="absolute inset-0 flex flex-col justify-between p-4 pointer-events-none opacity-20">
        <div className="border-b border-dashed border-border-hover w-full" />
        <div className="border-b border-dashed border-border-hover w-full" />
        <div className="border-b border-dashed border-border-hover w-full" />
      </div>
      <div className="w-full h-28 bg-bg-surface-1/40 rounded-t relative overflow-hidden flex items-end justify-between px-2 gap-1.5 sm:gap-3">
        <div className="w-full h-[25%] bg-bg-surface-2 rounded-t" />
        <div className="w-full h-[40%] bg-bg-surface-2 rounded-t" />
        <div className="w-full h-[30%] bg-bg-surface-2 rounded-t" />
        <div className="w-full h-[55%] bg-bg-surface-2 rounded-t" />
        <div className="w-full h-[45%] bg-bg-surface-2 rounded-t" />
        <div className="w-full h-[70%] bg-bg-surface-2 rounded-t" />
        <div className="w-full h-[60%] bg-bg-surface-2 rounded-t" />
        <div className="w-full h-[85%] bg-bg-surface-2 rounded-t" />
        <div className="w-full h-[65%] bg-bg-surface-2 rounded-t" />
        <div className="w-full h-[95%] bg-bg-surface-2 rounded-t" />
      </div>
    </div>
  </div>
  );
};

export interface DashboardProps {
  onNavigate: (path: string) => void;
}

export const Dashboard: React.FC<DashboardProps> = (props) => {
  const sesiHalaman = useIdentitasSesi();
  return <IsiDashboard key={sesiHalaman ?? 'tanpa-sesi'} {...props} />;
};

const IsiDashboard: React.FC<DashboardProps> = ({ onNavigate }) => {
  const { toast } = useToast();
  const { t } = useBahasa();
  const queryClientDasbor = useContext(QueryClientContext);
  const [summary, setSummary] = useState<ObservabilitySummary | null>(null);
  // Audit mandiri tahap 2 butir 2: summary/series terikat jendela
  // (dan series juga metrik) tempat mereka dimuat — pola
  // summaryWindow FE-36 Observabilitas. Sesudah ganti rentang,
  // angka/grafik lama tidak tampil berlabel rentang baru; pembaca
  // di bawah memakai summaryAktif/seriesAktif.
  const [summaryWindow, setSummaryWindow] = useState<string | null>(null);
  const [series, setSeries] = useState<TimeSeriesPoint[]>([]);
  const [seriesWindow, setSeriesWindow] = useState<string | null>(null);
  const [seriesMetric, setSeriesMetric] = useState<string | null>(null);
  // Ronde 21 temuan 4+10: SATU objek hasil penerimaan
  // (items mentah + terpotong + versi) menggerakkan state
  // lokal, cache bersama, dan metadata — tidak ada lagi
  // metadata dari respons yang ditolak.
  const [hasilPenyedia, setHasilPenyedia] =
    useState<DataDaftarProvider | null>(null);
  const sesiDasbor = useIdentitasSesi();
  const versiOverlayDasbor = useVersiOverlayKonfigurasi();
  const providers = useMemo(
    () =>
      hasilPenyedia
        ? proyeksikanPenyediaEfektif(
            sesiDasbor,
            hasilPenyedia.items,
            hasilPenyedia.versiBaris,
            hasilPenyedia.versiPermintaan,
          )
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasilPenyedia, sesiDasbor, versiOverlayDasbor],
  );
  const providersPernahDimuat = hasilPenyedia !== null;
  const providersTerpotong = hasilPenyedia?.terpotong ?? false;
  const [overview, setOverview] = useState<SystemOverview | null>(null);
  const [recentRequests, setRecentRequests] = useState<RequestLog[]>([]);
  const [timeWindow, setTimeWindow] = useState<'1h' | '6h' | '24h' | '7d'>('24h');
  const [metricType, setMetricType] = useState<'requests' | 'latency' | 'tokens'>('requests');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  // B-1532: penanda sebab loadError adalah penolakan izin 403 —
  // non-admin (B-102) memang menerima 403 dari endpoint data
  // dashboard, dan menyebutnya kegagalan koneksi menyesatkan
  // diagnosis. Strip KPI membaca penanda ini untuk memilih
  // keterangan yang jujur tentang sebabnya.
  const [loadErrorIzin, setLoadErrorIzin] = useState<boolean>(false);
  // Dua state banner TERPISAH (audit3 V-FJ-13): pollError hanya ditulis
  // loadData (poll 30 dtk) dan liveError hanya ditulis refreshOverview
  // (poll 5 dtk). Versi lama berbagi satu state sehingga kedua poller
  // saling menimpa & menghapus pesan satu sama lain — banner berkedip dan
  // kegagalan yang masih berlangsung tampak sembuh setiap 5 detik.
  const [pollError, setPollError] = useState<string | PesanTerjemah | null>(null);
  const [liveError, setLiveError] = useState<string | PesanTerjemah | null>(null);
  // Bendera gagal PER SUMBER untuk gerbang klaim kosong komponen
  // (B-395): grafik dan feed permintaan menerima prop gagal dari
  // sumbernya masing-masing, supaya muatan pertama yang gagal
  // tidak lagi tampil sebagai "belum ada sampel/permintaan" yang
  // definitif. Ditulis loadData dan (untuk log) refreshOverview.
  const [grafikGagal, setGrafikGagal] = useState(false);
  const [logGagal, setLogGagal] = useState(false);
  // Butir 11: kegagalan overview SENDIRI (bukan loadError summary)
  // yang menentukan label status gateway di hero.
  const [overviewGagal, setOverviewGagal] = useState(false);
  const [overviewGagalIzin, setOverviewGagalIzin] = useState(false);
  // W2-11: cap waktu keberhasilan terakhir agar penanda data
  // terakhir standar bisa menyebut SEBERAPA basi angka yang tampil
  // saat poll gagal — banner kustom lama tidak membawa jam
  // penerimaan terakhir sama sekali.
  // Tinjauan CodeRabbit PR #281: cap dipisah PER SUMBER. Cap tunggal
  // lama digerbangi seq bersama overview/log, sehingga refreshOverview
  // yang mulai selagi loadData berjalan membatalkan cap KPI/grafik
  // walau summary/series hasil loadData itu tersimpan — penanda basi
  // lalu menunjukkan waktu muat awal. Kini cap summary/series/
  // providers mengikuti loadSeqRef (pemilik penulisannya), cap
  // overview/log mengikuti seq bersama, dan penanda basi memakai cap
  // TERTUA di antara sumber yang sedang tampil (dataTerakhirPada
  // turunan di bawah) agar sumber gagal tidak tampak segar.
  const [capSumber, setCapSumber] = useState<{
    summary: number | null;
    series: number | null;
    providers: number | null;
    overview: number | null;
    log: number | null;
  }>({ summary: null, series: null, providers: null, overview: null, log: null });
  // Panduan Cepat: Dashboard pemilik tunggal keadaannya (R1 Fase 2).
  // Preferensi operator (dismiss/ciut manual) disimpan lewat quickstartPrefs;
  // selama operator belum mengatur manual, keadaan ciut mengikuti status
  // setup — panduan terentang hanya selama setup belum selesai.
  const [qsPref, setQsPref] = useState<PrefQuickStart>(() => bacaPrefQuickStart());
  // Jumlah kunci Client AKTIF untuk menilai akses Client panduan;
  // null = belum diketahui/sumber gagal (belum terukur, bukan nol).
  const [jumlahKunciAktif, setJumlahKunciAktif] = useState<number | null>(null);
  // D05: katalog model untuk langkah model panduan; null = belum
  // termuat, modelGagal membedakan gagal dari katalog kosong.
  const [daftarModel, setDaftarModel] = useState<Model[] | null>(null);
  const [modelGagal, setModelGagal] = useState(false);
  // Butir 8: daftar kunci/model listAll yang terpotong tidak boleh
  // membuktikan langkah panduan "belum" — langkah yang belum
  // terbukti menjadi null (belum terukur) bila sumbernya terpotong.
  const [kunciTerpotong, setKunciTerpotong] = useState(false);
  const [modelTerpotong, setModelTerpotong] = useState(false);
  // D05: bukti respons pertama berhasil (definisi di
  // quickstartStatus) — terpisah dari setup selesai. null = sumber
  // bukti gagal/belum termuat; sekali terbukti tidak dicabut oleh
  // kegagalan poll berikutnya dalam sesi ini.
  const [buktiResponsPertama, setBuktiResponsPertama] = useState<boolean | null>(null);
  // Penanda muat awal selesai agar status setup tidak dinilai dari data kosong.
  const [muatAwalSelesai, setMuatAwalSelesai] = useState<boolean>(false);
  // Refaktor UI/UX Des 2026: jumlah sumber khusus panduan (kunci,
  // katalog model, bukti respons) yang sudah selesai — berhasil MAUPUN
  // gagal. Penempatan panduan baru diputuskan sesudah ketiganya tiba,
  // agar panduan tidak melompat dari atas ke bawah sekejap sesudah
  // tampil pada instalasi yang setup-nya sudah tuntas.
  const [sumberPanduanSelesai, setSumberPanduanSelesai] = useState<number>(0);
  // Posisi Panduan Cepat: 'atas' selama onboarding belum tuntas (tugas
  // terpenting pengguna baru), 'bawah' sesudah setup selesai DAN bukti
  // respons pertama tercatat (tinggal bahan rujukan). Dibekukan sekali
  // per kunjungan; null = belum diputuskan (panduan belum dirender).
  const [posisiPanduan, setPosisiPanduan] = useState<'atas' | 'bawah' | null>(null);
  // Runtime telemetri (SystemTelemetrySection terlipat) pindah ke
  // halaman Kesehatan Sistem — Dasbor tidak lagi memuat seksi itu.

  // Penanda unmount & sequence ID untuk mencegah memory leak dan stale state race conditions (P2-6)
  const mountedRef = useRef<boolean>(true);
  const loadSeqRef = useRef<number>(0);
  const refreshSeqRef = useRef<number>(0);
  // Butir 3: SATU seq bersama untuk field yang ditulis loadData
  // DAN refreshOverview (overview/recentRequests/logGagal/
  // overviewGagal + cap overview/log) — hasil tua dari poller mana
  // pun tidak menimpa hasil segar poller lain. Field khusus
  // loadData (termasuk cap summary/series/providers) tetap
  // digerbangi loadSeqRef sendiri.
  const seqBersamaRef = useRef<number>(0);
  const toastRef = useRef(toast);
  toastRef.current = toast;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadData = useCallback(
    async (showToast = false, latar = false) => {
      const seq = ++loadSeqRef.current;
      const seqBersama = ++seqBersamaRef.current;
      const sesiAwalMuat = identitasSesiKini();
      // Ronde 20 temuan 3: batas penghapusan ditangkap
      // SEBELUM GET daftar dimulai — DELETE yang
      // terkonfirmasi selagi sumber lain tertahan tidak
      // boleh dihidupkan kembali hasil pra-DELETE ini.
      const batasHapusAwal = urutanHapusKini();
      const jendelaDiminta = timeWindow;
      const metrikDiminta = metricType;
      // B-322: polling berkala adalah penyegaran LATAR — memakai
      // isRefreshing, bukan isLoading. Versi lama menyetel isLoading
      // lagi tiap 30 detik sehingga hero berkedip ke "Memuat Status…"
      // dan telemetri tampak belum terukur walau data lama tampil.
      if (showToast || latar) setIsRefreshing(true);
      else setIsLoading(true);

      try {
        const [sumRes, serRes, provRes, overRes, reqRes] = await Promise.allSettled([
          api.observability.summary(timeWindow),
          api.observability.series(metricType, timeWindow),
          muatDaftarProvider(),
          api.system.overview(),
          api.requests.list({ limit: 6 }),
        ]);

        // Abaikan hasil jika komponen sudah unmount atau ada permintaan data yang lebih baru
        if (
          !mountedRef.current ||
          seq !== loadSeqRef.current ||
          identitasSesiKini() !== sesiAwalMuat
        ) {
          return;
        }
        // Butir 3: field bersama hanya ditulis pemilik seq bersama
        // terkini — refreshOverview yang lebih baru sudah (atau akan)
        // menulis overview/log yang lebih segar dari hasil ini.
        const bersamaTerkini = seqBersama === seqBersamaRef.current;

        // Butir 17: respons fulfilled bernilai null BUKAN keberhasilan
        // — kontrak API mengembalikan objek; null diperlakukan gagal
        // (sama seperti Observabilitas), bukan mempertahankan data
        // lama seolah segar.
        const sumOk = sumRes.status === 'fulfilled' && sumRes.value != null;
        const serOk = serRes.status === 'fulfilled' && serRes.value != null;
        const provOk = provRes.status === 'fulfilled' && provRes.value != null;
        const overOk = overRes.status === 'fulfilled' && overRes.value != null;
        const reqOk = reqRes.status === 'fulfilled' && reqRes.value != null;

        // Butir 4 + tinjauan CodeRabbit PR #281: cap PER SUMBER —
        // cap satu sumber hanya maju bila sumber ITU berhasil dan
        // hasilnya benar-benar ditulis di bawah. Cap summary/series/
        // providers tidak lagi dibatalkan refreshOverview yang mulai
        // di tengah loadData ini (bersamaTerkini false): penulisannya
        // digerbangi loadSeqRef yang sudah lolos di atas. Cap
        // overview/log hanya maju bila bersamaTerkini, sejajar
        // penulisan fieldnya. Keberhasilan sumber lain tidak membuat
        // angka basi tampak segar karena penanda basi memakai cap
        // tertua sumber yang tampil.
        // Ronde 21 temuan 10: penerimaan dihitung sekali;
        // cap kesegaran hanya maju untuk respons yang
        // benar-benar diterima, bukan cache yang diadopsi.
        const penerimaanPenyedia =
          provOk && provRes.status === 'fulfilled'
            ? (() => {
                const tidakTerhapus = (x: Provider) =>
                  urutanHapusPenyediaTerakhir(x.id, sesiAwalMuat) <=
                  batasHapusAwal;
                const pItems = (provRes.value.items || []).filter(
                  tidakTerhapus,
                );
                const lama =
                  queryClientDasbor?.getQueryData<Partial<DataDaftarProvider>>(
                    ['providers'],
                  );
                const versiBarisLama: Record<string, number> =
                  lama?.versiBaris ??
                  Object.fromEntries(
                    (lama?.items ?? []).map((x) => [
                      x.id,
                      lama?.versiPermintaan ?? 0,
                    ]),
                  );
                if (
                  lama?.items &&
                  (lama.versiPermintaan ?? 0) >
                    provRes.value.versiPermintaan
                ) {
                  return {
                    dariCache: true,
                    hasil: {
                      items: lama.items.filter(tidakTerhapus),
                      terpotong: !!lama.terpotong,
                      versiPermintaan: lama.versiPermintaan ?? 0,
                      versiBaris: versiBarisLama,
                    } as DataDaftarProvider,
                  };
                }
                const petaLama = new Map(
                  (lama?.items ?? []).map((x) => [x.id, x]),
                );
                const pilihBaris = (baru: Provider): Provider => {
                  const ada = petaLama.get(baru.id);
                  return ada &&
                    Date.parse(ada.updated_at || '') >
                      Date.parse(baru.updated_at || '')
                    ? ada
                    : baru;
                };
                // Baris lama yang dipertahankan pilihBaris
                // mempertahankan versi observasi lamanya.
                const versiBarisPilih = (baru: Provider): number =>
                  pilihBaris(baru) === baru
                    ? provRes.value.versiPermintaan
                    : (versiBarisLama[baru.id] ??
                      lama?.versiPermintaan ??
                      0);
                if (!provRes.value.terpotong) {
                  return {
                    dariCache: false,
                    hasil: {
                      items: pItems.map(pilihBaris),
                      terpotong: false,
                      versiPermintaan: provRes.value.versiPermintaan,
                      versiBaris: Object.fromEntries(
                        pItems.map((x) => [x.id, versiBarisPilih(x)]),
                      ),
                    } as DataDaftarProvider,
                  };
                }
                const peta = new Map(
                  (lama?.items ?? [])
                    .filter(tidakTerhapus)
                    .map((x) => [x.id, x]),
                );
                const versiBaris: Record<string, number> = {
                  ...versiBarisLama,
                };
                for (const baru of pItems) {
                  peta.set(baru.id, pilihBaris(baru));
                  versiBaris[baru.id] = versiBarisPilih(baru);
                }
                return {
                  dariCache: false,
                  hasil: {
                    items: [...peta.values()],
                    terpotong: true,
                    versiPermintaan: provRes.value.versiPermintaan,
                    versiBaris,
                  } as DataDaftarProvider,
                };
              })()
            : null;
        const sekarang = Date.now();
        setCapSumber((prev) => ({
          summary: sumOk ? sekarang : prev.summary,
          series: serOk ? sekarang : prev.series,
          providers:
            penerimaanPenyedia && !penerimaanPenyedia.dariCache
              ? sekarang
              : prev.providers,
          overview: bersamaTerkini && overOk ? sekarang : prev.overview,
          log: bersamaTerkini && reqOk ? sekarang : prev.log,
        }));

        const failedEndpoints: KunciBahasa[] = [];

        if (sumOk && sumRes.status === 'fulfilled') {
          setSummary(sumRes.value);
          setSummaryWindow(jendelaDiminta);
        } else {
          failedEndpoints.push('dasbor.sumberRingkasan');
        }

        if (serOk && serRes.status === 'fulfilled') {
          setSeries(serRes.value.points || []);
          setSeriesWindow(jendelaDiminta);
          setSeriesMetric(metrikDiminta);
          setGrafikGagal(false);
        } else {
          failedEndpoints.push('dasbor.sumberGrafik');
          setGrafikGagal(true);
        }

        if (penerimaanPenyedia) {
          setHasilPenyedia(penerimaanPenyedia.hasil);
          // Ronde 22 temuan 9: adopsi cache lebih baru
          // tidak menulis ulang cache (dataUpdatedAt +
          // isInvalidated tetap); state lokal sudah
          // tersaring entitas terhapus.
          if (!penerimaanPenyedia.dariCache) {
            queryClientDasbor?.setQueryData(
              ['providers'],
              penerimaanPenyedia.hasil,
            );
          }
        } else {
          failedEndpoints.push('dasbor.sumberPenyedia');
        }

        if (bersamaTerkini) {
          if (overOk && overRes.status === 'fulfilled') {
            setOverview(overRes.value);
            setOverviewGagal(false);
            setOverviewGagalIzin(false);
          } else {
            setOverviewGagal(true);
            setOverviewGagalIzin(
              overRes.status === 'rejected' &&
                overRes.reason instanceof ApiError &&
                overRes.reason.status === 403,
            );
          }
          if (reqOk && reqRes.status === 'fulfilled') {
            setRecentRequests(reqRes.value.items || []);
            setLogGagal(false);
          } else {
            setLogGagal(true);
          }
        }
        if (!overOk) failedEndpoints.push('dasbor.sumberStatusGateway');
        if (!reqOk) failedEndpoints.push('dasbor.sumberLog');

        if (!sumOk) {
          if (sumRes.status === 'rejected') {
            const err = sumRes.reason;
            setLoadError(pesanGalatMentah(err));
            setLoadErrorIzin(err instanceof ApiError && err.status === 403);
          } else {
            // Summary fulfilled-null (butir 17): tidak ada pesan
            // backend; strip KPI tetap wajib berlabel gagal.
            setLoadError(t('dasbor.semuaUpstreamMati'));
            setLoadErrorIzin(false);
          }
        } else {
          setLoadError(null);
          setLoadErrorIzin(false);
        }

        if (failedEndpoints.length > 0) {
          // B-1537: banner polling mewarisi kejujuran B-1532 —
          // bila SETIAP penolakan adalah 403 izin (keadaan
          // non-admin B-102 atas seluruh endpoint data), banner
          // menyebut izin; "tidak merespons" hanya untuk
          // kegagalan jaringan/5xx sungguhan. Respons null
          // (butir 17) bukan penolakan izin.
          const penolakan = [sumRes, serRes, provRes, overRes, reqRes].filter(
            (r): r is PromiseRejectedResult => r.status === 'rejected',
          );
          const semuaIzin =
            penolakan.length === failedEndpoints.length &&
            penolakan.every((r) => r.reason instanceof ApiError && r.reason.status === 403);
          setPollError({
            kunci: semuaIzin ? 'dasbor.gagalIzinSebagian' : 'dasbor.upstreamTidakMerespons',
            sumber: failedEndpoints,
            pemisah: null,
          });
        } else {
          setPollError(null);
        }

        if (showToast) {
          if (failedEndpoints.length === 0) {
            toastRef.current.success(t('dasbor.metrikDisegarkan'));
          } else {
            toastRef.current.info(t('dasbor.dataSebagian', { berhasil: 5 - failedEndpoints.length }));
          }
        }
      } catch (err: unknown) {
        if (!mountedRef.current || seq !== loadSeqRef.current) return;
        console.error('Failed to load dashboard data:', err);
        const errMsg = pesanGalatMentah(err);
        setLoadError(errMsg);
        setLoadErrorIzin(false);
        if (showToast) {
          toastRef.current.error(t('dasbor.gagalSegarkan', { pesan: errMsg }));
        }
      } finally {
        if (mountedRef.current && seq === loadSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
          setMuatAwalSelesai(true);
        }
      }
    },
    [timeWindow, metricType, t]
  );

  // Polling data overview cepat setiap 5 detik dengan isolasi kegagalan
  const refreshOverview = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    const seqBersama = ++seqBersamaRef.current;
    try {
      const [overRes, reqRes] = await Promise.allSettled([
        api.system.overview(),
        api.requests.list({ limit: 6 }),
      ]);

      if (!mountedRef.current || seq !== refreshSeqRef.current) return;
      // Butir 3: loadData yang dimulai sesudah poll ini memiliki
      // field bersama — hasil poll ini tidak menimpanya.
      if (seqBersama !== seqBersamaRef.current) return;

      // Butir 4 + tinjauan CodeRabbit PR #281: poll cepat hanya
      // memperbarui cap overview/log MILIKNYA — cap summary/series/
      // providers tidak disentuh, jadi keberhasilan overview/log
      // tidak menyegarkan angka KPI/grafik yang basi (penanda basi
      // memakai cap tertua sumber yang tampil).
      // Butir 17: fulfilled null = gagal, bukan data segar.
      const overOk = overRes.status === 'fulfilled' && overRes.value != null;
      const reqOk = reqRes.status === 'fulfilled' && reqRes.value != null;
      const sekarang = Date.now();
      setCapSumber((prev) => ({
        ...prev,
        overview: overOk ? sekarang : prev.overview,
        log: reqOk ? sekarang : prev.log,
      }));
      if (overOk && overRes.status === 'fulfilled') {
        setOverview(overRes.value);
        setOverviewGagal(false);
        setOverviewGagalIzin(false);
      } else {
        setOverviewGagal(true);
        setOverviewGagalIzin(
          overRes.status === 'rejected' &&
            overRes.reason instanceof ApiError &&
            overRes.reason.status === 403,
        );
      }
      if (reqOk && reqRes.status === 'fulfilled') {
        setRecentRequests(reqRes.value.items || []);
        setLogGagal(false);
      } else {
        setLogGagal(true);
      }

      // B-396: kegagalan SATU sumber pun adalah kegagalan poll —
      // versi lama hanya menyetel liveError bila KEDUA sumber
      // ditolak, jadi kegagalan tunggal terhapus (null) dan tak
      // pernah tampil di banner, seolah poll sehat. Kini sumber
      // yang ditolak DINAMAI, dan error hanya bersih bila kedua
      // sumber berhasil.
      const gagalLive: KunciBahasa[] = [];
      if (!overOk) gagalLive.push('dasbor.sumberRingkasanGateway');
      if (!reqOk) gagalLive.push('dasbor.sumberPermintaanTerbaru');
      if (gagalLive.length > 0) {
        // B-1537: banner live pun membedakan sebab — penolakan
        // 403 izin (non-admin B-102) bukan kegagalan respons.
        const penolakan = [overRes, reqRes].filter(
          (r): r is PromiseRejectedResult => r.status === 'rejected',
        );
        const semuaIzin =
          penolakan.length === gagalLive.length &&
          penolakan.every((r) => r.reason instanceof ApiError && r.reason.status === 403);
        setLiveError({
          kunci: semuaIzin ? 'dasbor.gagalIzinLive' : 'dasbor.tidakMerespons',
          sumber: gagalLive,
          pemisah: 'umum.penghubungDan',
        });
      } else {
        setLiveError(null);
      }
    } catch (err: unknown) {
      if (!mountedRef.current || seq !== refreshSeqRef.current) return;
      setLiveError(pesanGalatMentah(err));
    }
  }, [t]);

  // D05: keadaan panduan dinilai dari data nyata per langkah.
  // Kegagalan membaca satu sumber menghasilkan "belum terukur"
  // (null) untuk langkah itu — bukan "belum" definitif dan bukan
  // selesai (larangan studi: jangan menandai langkah selesai
  // ketika sumber gagal).
  useEffect(() => {
    let aktif = true;
    const tandaiSelesai = () => {
      if (aktif) setSumberPanduanSelesai((n) => n + 1);
    };
    api.apiKeys
      .listAll()
      .then((res) => {
        if (!aktif) return;
        if (res == null) throw new Error('respons kunci kosong');
        const items = Array.isArray(res) ? res : res.items;
        setKunciTerpotong(!Array.isArray(res) && !!res.terpotong);
        // Akses Client hanya terbukti oleh kunci yang benar-benar
        // dapat dipakai: aktif, tidak dicabut, belum kedaluwarsa.
        const sekarang = Date.now();
        setJumlahKunciAktif(
          (items ?? []).filter(
            (k) =>
              k.enabled &&
              !k.revoked_at &&
              (!k.expires_at || Date.parse(k.expires_at) > sekarang),
          ).length,
        );
      })
      .catch(() => {
        if (aktif) setJumlahKunciAktif(null);
      })
      .finally(tandaiSelesai);
    api.models
      .listAll()
      .then((res) => {
        if (!aktif) return;
        if (res == null) throw new Error('respons model kosong');
        const items = Array.isArray(res) ? res : res.items;
        setModelTerpotong(!Array.isArray(res) && !!res.terpotong);
        setDaftarModel(items ?? []);
        setModelGagal(false);
      })
      .catch(() => {
        if (aktif) setModelGagal(true);
      })
      .finally(tandaiSelesai);
    // Bukti respons pertama: baris sukses inferensi klien tercatat
    // dalam retensi log (from=epoch meniadakan jendela bawaan 24
    // jam endpoint; batas 200 baris sukses terbaru menyaring baris
    // diagnostik uji-model admin lewat barisBuktiRespons).
    api.requests
      .list({ status_class: 'success', limit: 200, from: '1970-01-01T00:00:00Z' })
      .then((res) => {
        if (!aktif) return;
        if (res == null) throw new Error('respons bukti kosong');
        const items = Array.isArray(res) ? res : res.items;
        // Butir 16: bukti yang sudah dibuktikan umpan langsung
        // tidak dicabut cabang sukses fetch bukti awal yang
        // kebetulan belum memuat barisnya.
        setBuktiResponsPertama((sebelum) =>
          sebelum === true ? true : (items ?? []).some(barisBuktiRespons),
        );
      })
      .catch(() => {
        if (aktif) setBuktiResponsPertama((sebelum) => sebelum ?? null);
      })
      .finally(tandaiSelesai);
    return () => {
      aktif = false;
    };
  }, []);

  // Bukti oportunistik: respons klien berhasil yang muncul di umpan
  // terbaru (poll 5 detik) membuktikan langkah uji tanpa menunggu
  // muat ulang halaman — mis. sesudah pengguna menjalankan uji
  // eksplisitnya dari alat tersambung. Hanya positif yang diambil;
  // ketiadaan di umpan bukan bukti negatif.
  useEffect(() => {
    if (recentRequests.some(barisBuktiRespons)) {
      setBuktiResponsPertama(true);
    }
  }, [recentRequests]);

  // Butir 8: daftar provider terpotong yang belum memuat penyedia
  // aktif belum membuktikan langkah penyedia "belum" → null.
  const penyediaAktif: boolean | null = !providersPernahDimuat
    ? null
    : providers.some((p) => p.enabled)
      ? true
      : providersTerpotong
        ? null
        : false;
  // Model siap: model aktif terpetakan (pemetaan aktif menurut DTO)
  // ke penyedia yang aktif. Katalog gagal = belum terukur; model
  // terpetakan tetapi daftar penyedia belum termuat juga belum
  // terukur, bukan belum siap.
  const idPenyediaAktif = new Set(providers.filter((p) => p.enabled).map((p) => p.id));
  const modelSiapObjek =
    daftarModel?.find(
      (m) => m.enabled && (m.providers ?? []).some((pm) => idPenyediaAktif.has(pm.provider_id)),
    ) ?? null;
  const modelSiap: boolean | null = modelGagal
    ? null
    : daftarModel === null
      ? null
      : modelSiapObjek !== null
        ? true
        : // Butir 8: katalog/daftar provider terpotong — model siap
          // bisa bersembunyi di bagian yang terpotong, jadi "belum
          // siap" belum terbukti → null.
          modelTerpotong ||
            (daftarModel.some((m) => m.enabled && (m.providers ?? []).length > 0) &&
              (!providersPernahDimuat || providersTerpotong))
          ? null
          : false;
  const statusPanduan: StatusPanduan = {
    penyediaAktif,
    modelSiap,
    // Butir 8: nol kunci aktif dari daftar terpotong belum
    // membuktikan akses Client belum ada → null.
    aksesClient:
      jumlahKunciAktif === null
        ? null
        : jumlahKunciAktif > 0
          ? true
          : kunciTerpotong
            ? null
            : false,
    buktiResponsPertama,
  };
  const setupSelesai = setupSelesaiPanduan(statusPanduan);
  // Ciut efektif: pilihan manual operator selalu menang; tanpa
  // pilihan manual, panduan menciut hanya bila setup selesai DAN
  // bukti respons pertama tercatat (D05) — setup selesai saja
  // tidak lagi menciutkan panduan sebelum inferensi pertama
  // terbukti. Di viewport kecil panduan mulai terciut (Fase 3 P5)
  // selama operator belum mengatur manual; lebar dinilai sekali
  // saat halaman dimuat agar mengubah ukuran jendela tidak
  // melipat tiba-tiba.
  const [layarKecilAwal] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 639px)').matches,
  );
  const qsCollapsed =
    qsPref.collapsed ??
    (layarKecilAwal || (setupSelesai === true && buktiResponsPertama === true));

  const panduanSiap = muatAwalSelesai && sumberPanduanSelesai >= 3;
  useEffect(() => {
    if (posisiPanduan !== null || !panduanSiap) return;
    setPosisiPanduan(setupSelesai === true && buktiResponsPertama === true ? 'bawah' : 'atas');
  }, [posisiPanduan, panduanSiap, setupSelesai, buktiResponsPertama]);
  // Sumber panduan yang menggantung tidak boleh menahan panduan selamanya:
  // 3 dtk sesudah muat awal, onboarding yang belum TERBUKTI tuntas
  // diperlakukan belum tuntas (panduan di atas) — bukan disembunyikan.
  useEffect(() => {
    if (posisiPanduan !== null || !muatAwalSelesai) return;
    const id = setTimeout(() => {
      setPosisiPanduan((p) => p ?? 'atas');
    }, 3000);
    return () => clearTimeout(id);
  }, [posisiPanduan, muatAwalSelesai]);

  const ubahQsPref = (pref: PrefQuickStart) => {
    setQsPref(pref);
    simpanPrefQuickStart(pref);
  };

  useEffect(() => {
    loadData();
    // B-922: polling digerbang visibilitas (pola CircuitBreakersPanel) —
    // tab tersembunyi tidak mem-polling; perilaku saat terlihat sama.
    const slowInterval = setInterval(() => {
      if (mountedRef.current && document.visibilityState === 'visible') void loadData(false, true);
    }, 30000);
    const fastInterval = setInterval(() => {
      if (mountedRef.current && document.visibilityState === 'visible') void refreshOverview();
    }, 5000);
    return () => {
      clearInterval(slowInterval);
      clearInterval(fastInterval);
    };
  }, [loadData, refreshOverview]);

  const handleDismissQuickStart = () => {
    ubahQsPref({ ...qsPref, dismissed: true });
  };

  const handleToggleQuickStart = () => {
    // Pilihan manual dicatat apa adanya (melawan keadaan efektif saat ini)
    // agar preferensi operator selalu menang atas bawaan cerdas.
    ubahQsPref({ ...qsPref, collapsed: !qsCollapsed });
  };

  const handleShowQuickStart = () => {
    ubahQsPref({ ...qsPref, dismissed: false, collapsed: false });
    // Dibuka eksplisit dari baris status di puncak halaman: panduan
    // tampil tepat di bawahnya, bukan di dasar halaman di luar layar.
    setPosisiPanduan('atas');
  };

  // FE-14 (issue #49): upstream sehat hanya dihitung dari
  // penyedia yang AKTIF — penyedia nonaktif berriwayat sehat tidak
  // menaikkan hitungan "x/y upstream sehat".
  const penandaKesehatan = usePenandaKesehatanBelumTerverifikasi();
  const pengukuranKesehatan = usePengukuranKesehatan();
  useEffect(() => {
    const sesi = identitasSesiKini();
    denganBatchKesehatan(() => {
    catatSnapshotKesehatanServerBatch(sesi, hasilPenyedia?.items ?? []);
    for (const p of providers) {
      catatSidikKesehatanAwal(
        sesi,
        p.id,
        fieldPengukuranEfektif(p),
        p.updated_at,
        {
          versiBaris:
            hasilPenyedia?.versiBaris[p.id] ??
            hasilPenyedia?.versiPermintaan ??
            0,
        },
      );
    }
    });
  }, [providers, hasilPenyedia]);
  const healthyProvidersCount = providers.filter(
    (p) => statusKesehatanEfektif(p, penandaKesehatan, pengukuranKesehatan) === 'healthy',
  ).length;

  // Butir 2: pembaca hanya memakai data jendela/metrik semasa.
  const summaryAktif = summary !== null && summaryWindow === timeWindow ? summary : null;
  const seriesAktif =
    seriesWindow === timeWindow && seriesMetric === metricType ? series : [];

  const adaDataTampil =
    summaryAktif !== null ||
    seriesAktif.length > 0 ||
    providers.length > 0 ||
    overview !== null ||
    recentRequests.length > 0;

  // Tinjauan CodeRabbit PR #281: cap penanda basi = cap TERTUA di
  // antara sumber yang sedang tampil, supaya sumber yang gagal
  // disegarkan tidak tampak segar oleh keberhasilan sumber lain.
  // Bila ada sumber tampil yang cap-nya belum tercatat, waktu tidak
  // diklaim sama sekali (penanda tanpa jam) daripada menebak.
  const capSumberTampil: Array<number | null> = [
    ...(summaryAktif !== null ? [capSumber.summary] : []),
    ...(seriesAktif.length > 0 ? [capSumber.series] : []),
    ...(providers.length > 0 ? [capSumber.providers] : []),
    ...(overview !== null ? [capSumber.overview] : []),
    ...(recentRequests.length > 0 ? [capSumber.log] : []),
  ];
  const dataTerakhirPada =
    capSumberTampil.length > 0 &&
    capSumberTampil.every((cap): cap is number => cap !== null)
      ? Math.min(...capSumberTampil)
      : null;

  // Panduan Cepat: dirender sesudah status setup diketahui agar tidak
  // berkedip terentang lalu menciut; posisinya diputuskan di atas.
  const panduan = !qsPref.dismissed ? (
    <QuickStartGuide
      onNavigate={onNavigate}
      onDismiss={handleDismissQuickStart}
      collapsed={qsCollapsed}
      onToggleCollapse={handleToggleQuickStart}
      status={statusPanduan}
      modelUji={modelSiapObjek?.model_id ?? null}
    />
  ) : null;

  return (
    // W4-B09: tanpa animate-fade-in sendiri — transisi halaman App
    // (page-transition) adalah satu-satunya bahasa animasi masuk;
    // menumpuk keduanya membuat Dashboard beranimasi dua kali.
    <div className="space-y-6 pb-12">
      {[pollError, liveError]
        .filter((pesan): pesan is string | PesanTerjemah => Boolean(pesan))
        .map((pesan) =>
          typeof pesan === 'string'
            ? pesan
            : t(pesan.kunci, {
                sumber: pesan.sumber.map((k) => t(k)).join(pesan.pemisah ? t(pesan.pemisah) : ', '),
              }),
        )
        // Putaran Bersih UI/UX (sasaran B-1540): pesan pollError/
        // liveError sudah berakhiran "." dari produsennya, dan
        // kalimat banner di bawah menambahkan ". Data terakhir…" —
        // tanpa normalisasi ini render menghasilkan titik ganda
        // ".." (terbukti di peramban nyata pada semua keadaan
        // banner). Normalisasi di hulu map agar literal banner
        // terkunci B-1104 di bawah tidak berubah.
        .map((pesan) => pesan.replace(/\.\s*$/, ''))
        .map((pesan) => (
          <div
            key={pesan}
            role="status"
            aria-live="polite"
            className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-xl p-3 flex items-center gap-2"
          >
            <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
            <span>{t('dasbor.bannerPembaruanGagal', { pesan })}</span>
          </div>
        ))}

      {/* W2-11: penanda basi STANDAR (B-650/B-668) yang sama dengan
          Requests/Budgets, kini dengan cap waktu keberhasilan
          terakhir agar operator bisa menilai seberapa basi angka
          KPI/grafik/feed yang sedang dibaca. */}
      {(pollError || liveError) && adaDataTampil && (
        <PenandaDataTerakhir
          pesan={
            dataTerakhirPada !== null
              ? t('dasbor.penandaTerakhirPada', {
                  waktu: new Date(dataTerakhirPada).toLocaleString(localeAktif(), {
                    dateStyle: 'medium',
                    timeStyle: 'medium',
                  }),
                })
              : undefined
          }
        />
      )}

      {providersTerpotong && <PeringatanDaftarTerpotong sumber={t('dasbor.sumberProvider')} />}

      {/* Refaktor UI/UX Des 2026 — urutan halaman: baris status →
          strip KPI → grafik + umpan langsung → matriks penyedia.
          Panduan Cepat menempati puncak hanya selama onboarding belum
          tuntas; sesudahnya turun ke dasar sebagai rujukan. Runtime
          telemetri pindah ke Kesehatan Sistem. */}
      <DashboardHero
        overviewGagal={overviewGagal}
        overviewGagalIzin={overviewGagalIzin}
        healthyProvidersCount={healthyProvidersCount}
        totalProvidersCount={providers.filter((p) => p.enabled).length}
        providersTerukur={providersPernahDimuat}
        providersTerpotong={providersTerpotong}
        overview={overview}
        isLoading={isLoading}
        isRefreshing={isRefreshing}
        onRefresh={() => loadData(true)}
        onNavigate={onNavigate}
        onShowGuide={qsPref.dismissed ? handleShowQuickStart : undefined}
      />

      {posisiPanduan === 'atas' && panduan}

      <WidgetErrorBoundary title={t('dasbor.widgetKinerja')} onRetry={() => void loadData(true)}>
        <PerformanceMetricsRibbon summary={summaryAktif} isLoading={isLoading} menyegarkan={isRefreshing || isLoading} loadError={loadError} loadErrorIzin={loadErrorIzin} onNavigate={onNavigate} />
      </WidgetErrorBoundary>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        <div className="lg:col-span-2">
          <WidgetErrorBoundary title={t('dasbor.widgetGrafik')} onRetry={() => void loadData(true)}>
            <React.Suspense fallback={<TrafficChartSkeleton />}>
              <TrafficChart
                series={seriesAktif}
                metricType={metricType}
                setMetricType={setMetricType}
                timeWindow={timeWindow}
                setTimeWindow={setTimeWindow}
                memuat={isLoading}
                menyegarkan={isRefreshing || isLoading}
                gagal={grafikGagal}
              />
            </React.Suspense>
          </WidgetErrorBoundary>
        </div>
        <div>
          <WidgetErrorBoundary title={t('dasbor.widgetUmpan')} onRetry={() => void refreshOverview()}>
            <LiveRequestsFeed recentRequests={recentRequests} onNavigate={onNavigate} memuat={isLoading} menyegarkan={isRefreshing || isLoading} gagal={logGagal} />
          </WidgetErrorBoundary>
        </div>
      </div>

      <WidgetErrorBoundary title={t('dasbor.widgetMatriks')} onRetry={() => void loadData(true)}>
        <ProviderHealthMatrix
          providers={providers}
          onNavigate={onNavigate}
          providersTerukur={providersPernahDimuat}
          memuat={isLoading}
          menyegarkan={isRefreshing || isLoading}
        />
      </WidgetErrorBoundary>

      {posisiPanduan === 'bawah' && panduan}
    </div>
  );
};
