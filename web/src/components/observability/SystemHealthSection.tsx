import React, { useEffect, useRef, useState } from 'react';
import { api } from '../../api/client';
import type { BackgroundJob } from '../../types';
import { Card } from '../common/Card';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import {
  RefreshCw,
  Clock,
  Play,
  Zap,
  CheckCircle2,
  Activity,
  Check,
  ArrowUpRight,
  AlertTriangle,
  XCircle,
  HelpCircle,
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { QueryError } from '../common/QueryError';
import { PenandaDataTerakhir } from '../common/PenandaDataTerakhir';
import { formatWaktu, formatIntervalPekerjaan } from '../../lib/formatWaktu';
import { getErrorMessage } from '../../utils/error';
import { APP_VERSION } from '../../lib/version';
import { keadaanMuat } from '../../lib/keadaanMuat';
import { labelKesehatan, labelStatusPekerjaan, labelNamaPekerjaan } from '../../lib/labelStatus';

// Section "Kesehatan Sistem" di halaman Observability (Fase 2 R6) —
// rumah baru isi halaman Diagnostics yang dipensiunkan: checklist Uji
// Live dan daftar background workers. Kartu info Runtime/Memori/Pool
// Diagnostics TIDAK ikut pindah karena halaman ini sudah menampilkannya
// di kartu "Server Aktif & Pool Koneksi"; status breaker lengkap
// tinggal di Routing dan kontrol cache di Settings (tautan di bawah).

interface GatewayCheckItem {
  id: string;
  name: string;
  category: string;
  status: 'healthy' | 'degraded' | 'offline' | 'unknown';
  latencyMs?: number;
  details: string;
}

interface SystemHealthSectionProps {
  // B-1208/L-06 (Putaran #25): navigasi keluar halaman lewat
  // App.navigate (penjaga navigasi global) — pola prop onNavigate
  // yang sama dengan Sidebar/MobileNav/Dashboard. Tanpa prop,
  // fallback hash langsung agar render mandiri di spec komponen
  // tetap berfungsi.
  onNavigate?: (path: string) => void;
}

export const SystemHealthSection: React.FC<SystemHealthSectionProps> = ({ onNavigate }) => {
  const { toast } = useToast();
  // B-1208/L-06: kedua tautan di bawah keluar halaman lewat
  // App.navigate (berpenjaga) bila prop tersedia; fallback hash
  // langsung hanya untuk render mandiri tanpa prop.
  const navigasi = (path: string) => {
    if (onNavigate) {
      onNavigate(path);
    } else {
      window.location.hash = path;
    }
  };
  const [jobs, setJobs] = useState<BackgroundJob[]>([]);
  const [triggeringJob, setTriggeringJob] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // B-413: kegagalan sumber JOBS secara khusus — klaim "tidak ada
  // worker" digerbang keadaan ini, bukan oleh loadError gabungan.
  const [jobsGagal, setJobsGagal] = useState(false);

  // Live Gateway Diagnostic Test State
  const [isTestingLive, setIsTestingLive] = useState(false);
  const [lastLiveTestAt, setLastLiveTestAt] = useState<string | null>(null);
  const [liveTestDurationMs, setLiveTestDurationMs] = useState<number | null>(null);
  // B-637: pesan galat uji langsung TERAKHIR yang gagal — penanda basi
  // persisten. Tanpa ini kegagalan diagnostics pada uji ulang hanya
  // tampil sebagai toast sesaat sementara checklist + lencana hijau
  // + stempel "Uji terakhir" lama tetap berdiri sebagai keadaan kini.
  const [liveTestGagal, setLiveTestGagal] = useState<string | null>(null);
  // kelima pemeriksaan sebagai 'healthy' dengan latensi karangan, dan
  // header selalu mengklaim SEMUA SISTEM OK — halaman diagnostik yang
  // menampilkan kesehatan karangan lebih buruk daripada halaman kosong.
  const [gatewayChecks, setGatewayChecks] = useState<GatewayCheckItem[]>([
    { id: 'core-engine', name: 'Inti Gateway & Proksi HTTP', category: 'Sistem Inti', status: 'unknown', details: 'Belum diuji — jalankan Uji Langsung' },
    { id: 'response-cache', name: 'Mesin Cache Respons Redis', category: 'Cache & Memori', status: 'unknown', details: 'Belum diuji — jalankan Uji Langsung' },
    { id: 'db-pool', name: 'Basis Data & Pool PostgreSQL', category: 'Persistensi', status: 'unknown', details: 'Belum diuji — jalankan Uji Langsung' },
    { id: 'circuit-breakers', name: 'Pemutus Sirkuit Upstream', category: 'Keandalan', status: 'unknown', details: 'Belum diuji — jalankan Uji Langsung' },
    { id: 'supervisor-workers', name: 'Supervisor Pekerja Latar', category: 'Pekerja', status: 'unknown', details: 'Belum diuji — jalankan Uji Langsung' },
  ]);

  const loadData = async () => {
    setIsLoading(true);
    try {
      const [resDiag, resJobs] = await Promise.allSettled([
        api.system.diagnostics(),
        api.system.jobs(),
      ]);

      if (resJobs.status === 'fulfilled' && resJobs.value) {
        setJobs(resJobs.value.items || []);
      }
      setJobsGagal(resJobs.status === 'rejected');

      // B-413: kegagalan SALAH SATU sumber pun adalah galat muat
      // yang harus terlihat — versi lama hanya menyetel loadError
      // bila KEDUA sumber ditolak, jadi kegagalan jobs saja
      // mengosongkan daftar tanpa satu pun penanda dan klaim
      // "tidak ada worker" tampil definitif. Sumber yang gagal
      // DINAMAI di pesan QueryError.
      const gagal: string[] = [];
      if (resDiag.status === 'rejected') gagal.push('diagnostik');
      if (resJobs.status === 'rejected') gagal.push('daftar worker');
      if (gagal.length > 0) {
        const alasan = resDiag.status === 'rejected' ? resDiag.reason : (resJobs as PromiseRejectedResult).reason;
        setLoadError(`${gagal.join(' dan ')} gagal dimuat: ${getErrorMessage(alasan)}`);
      } else {
        setLoadError(null);
      }

      // Statistik cache TIDAK lagi dimuat di sini: satu-satunya
      // konsumennya dulu adalah Uji Langsung, dan sejak B-226 uji itu
      // mengambil datanya sendiri secara segar.
    } catch (err: unknown) {
      setLoadError(getErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  // B-1051 (Putaran #19 K-10): ref sinkron penjaga lapis 1 untuk
  // uji langsung & picu worker — keduanya sebelumnya hanya berpenjaga
  // lapis 2 (isLoading tombol); state saja tidak menahan klik
  // kedua yang tiba sebelum render ulang.
  const testingLiveRef = useRef(false);
  const triggeringJobRef = useRef<string | null>(null);

  const handleRunLiveTest = async () => {
    if (testingLiveRef.current) return;
    testingLiveRef.current = true;
    setIsTestingLive(true);
    const start = performance.now();
    try {
      // Semua masukan checklist diambil SEGAR di dalam uji ini (B-226):
      // versi lama hanya mengambil diagnostics+health lalu menilai
      // cache/jobs dari state hasil muatan terakhir — checklist bisa
      // menunjukkan workers/cache basi dan toast menyimpulkan sehat
      // dari data yang tidak pernah diperiksa ulang.
      const [diagRes, healthRes, cacheSegar, jobsSegar, breakersSegar] = await Promise.all([
        api.system.diagnostics(),
        api.observability.health().catch(() => null),
        api.system.cacheStats().catch(() => null),
        api.system.jobs().catch(() => null),
        // FE-15 (issue #49): keadaan pemutus sirkuit diambil dari
        // API-nya sendiri — versi lama tidak pernah memanggilnya
        // dan menilai baris ini hanya dari status provider.
        api.breakers.list().catch(() => null),
      ]);
      const end = performance.now();
      const duration = Math.round(end - start);
      setLiveTestDurationMs(duration);
      setLastLiveTestAt(formatWaktu(new Date()));
      // B-637: uji yang selesai (walau sebagian sumber unknown)
      // menghapus penanda gagal uji sebelumnya.
      setLiveTestGagal(null);
      // Segarkan state tampilan worker dengan data yang sama agar
      // kartu worker konsisten dengan hasil uji.
      if (jobsSegar) {
        setJobs(jobsSegar.items || []);
      }
      const daftarJobs = jobsSegar ? jobsSegar.items || [] : null;

      // Perbarui checklist berdasarkan hasil riil (audit F7):
      // - DB dianggap sehat hanya bila blok db_pool benar-benar ada dan
      //   pool terkonfigurasi; versi lama memakai `total_conns >= 0`
      //   yang selalu benar untuk angka apa pun.
      // - Statistik cache yang gagal dimuat = tidak diketahui, bukan sehat.
      // - Status supervisor diturunkan dari status job nyata.
      // - Latensi per-komponen TIDAK lagi dikarang dari pecahan durasi;
      //   satu-satunya angka nyata adalah round-trip uji pada core.
      const isDbOk = !!diagRes.db_pool && (diagRes.db_pool.max_conns ?? 0) > 0;
      const cacheTersedia = cacheSegar !== null;
      const isCacheOk = cacheSegar?.enabled ?? false;
      const healthTersedia = healthRes !== null && Array.isArray(healthRes?.providers);
      // FE-15 (issue #49): provider degraded/unknown ikut dihitung
      // tidak siap (daftar health hanya memuat provider aktif);
      // versi lama hanya menangkap 'unhealthy' sehingga baris
      // pemutus sirkuit melapor SEHAT di tengah degradasi.
      const hasUnhealthyProviders = healthTersedia
        ? healthRes.providers.some((p) => p.status !== 'healthy')
        : false;
      // FE-15 (temuan Neon ronde 2 PR #53): normalkan daftar breaker
      // lebih dulu — respons berbentuk tak terduga (items null / bukan
      // array) harus menurunkan baris ke unknown, bukan melempar
      // TypeError yang menjatuhkan seluruh checklist.
      const daftarBreaker =
        breakersSegar && Array.isArray(breakersSegar.items) ? breakersSegar.items : null;
      const breakerTerbuka = daftarBreaker
        ? daftarBreaker.filter((b) => b.state === 'open').length
        : 0;
      // Temuan Codex pada PR ini: backend mengirim state 'unknown'
      // bila keadaan breaker tidak bisa ditentukan (Redis gagal
      // dibaca) — itu bukan bukti sehat.
      const breakerTakDiketahui = daftarBreaker
        ? daftarBreaker.filter((b) => b.state === 'unknown').length
        : 0;
      // Ronde 1 Neon PR #53: half_open adalah keadaan abnormal
      // (sejajar CircuitBreakersPanel yang menghitung setiap
      // state !== 'closed' sebagai abnormal) — bukan bukti sehat.
      const breakerSetengahTerbuka = daftarBreaker
        ? daftarBreaker.filter((b) => b.state === 'half_open').length
        : 0;
      const breakerTersedia = daftarBreaker !== null;
      const jobGagal = daftarJobs ? daftarJobs.filter((j) => j.last_status === 'failed').length : 0;
      // B-613: sehat hanya bila ≥1 job PERNAH berjalan dan tidak ada
      // yang gagal — job yang belum pernah berjalan (last_run_at
      // kosong) bukan bukti sehat. B-614: daftar kosong yang sukses
      // (`[]`) berarti "tidak ada worker terdaftar", bukan "data
      // tidak tersedia" — yang terakhir hanya sah bila fetch jobs
      // gagal (daftarJobs null).
      const adaJobPernahJalan = daftarJobs ? daftarJobs.some((j) => !!j.last_run_at) : false;

      const checksBaru: GatewayCheckItem[] = [
        {
          id: 'core-engine',
          name: 'Inti Gateway & Proksi HTTP',
          category: 'Sistem Inti',
          // Sehat karena endpoint diagnostik benar-benar menjawab;
          // latencyMs di sini adalah round-trip uji yang terukur.
          status: 'healthy',
          latencyMs: duration,
          details: `Gateway ${diagRes.version || APP_VERSION} aktif, ${diagRes.num_goroutine} goroutines`,
        },
        {
          id: 'response-cache',
          name: 'Mesin Cache Respons Redis',
          category: 'Cache & Memori',
          status: !cacheTersedia ? 'unknown' : isCacheOk ? 'healthy' : 'degraded',
          details: !cacheTersedia
            ? 'Statistik cache tidak tersedia'
            : isCacheOk
            ? `${cacheSegar?.total_entries ?? 0} entri aktif`
            : 'Cache dinonaktifkan',
        },
        {
          id: 'db-pool',
          name: 'Basis Data & Pool PostgreSQL',
          category: 'Persistensi',
          status: isDbOk ? 'healthy' : 'offline',
          details: isDbOk
            ? `${diagRes.db_pool?.acquired_conns ?? 0}/${diagRes.db_pool?.max_conns ?? 0} koneksi aktif`
            : 'Blok db_pool tidak tersedia dari endpoint diagnostik',
        },
        {
          id: 'circuit-breakers',
          name: 'Pemutus Sirkuit Upstream',
          category: 'Keandalan',
          // FE-15 (issue #49) + ronde 1 Neon PR #53: urutan
          // penilaian — (1) bukti masalah terukur selalu menang
          // (breaker terbuka/setengah-terbuka, provider tidak
          // sehat) menjadi degraded; (2) data yang hilang dari
          // SALAH SATU sumber saja sudah cukup untuk unknown,
          // karena SEHAT hanya boleh diklaim bila data breaker
          // tersedia dan tidak ada yang terbuka, DAN seluruh
          // provider aktif berstatus healthy; (3) baru healthy.
          status:
            breakerTerbuka > 0 || breakerSetengahTerbuka > 0 || hasUnhealthyProviders
              ? 'degraded'
              : !healthTersedia || !breakerTersedia || breakerTakDiketahui > 0
              ? 'unknown'
              : 'healthy',
          details:
            breakerTerbuka > 0
              ? `${breakerTerbuka} pemutus sirkuit upstream sedang terbuka`
              : breakerSetengahTerbuka > 0
              ? `${breakerSetengahTerbuka} pemutus sirkuit sedang uji coba (setengah terbuka)`
              : hasUnhealthyProviders
              ? 'Terdapat penyedia tidak sehat/degradasi'
              : !breakerTersedia
              ? 'Data pemutus sirkuit tidak tersedia'
              : !healthTersedia
              ? 'Data kesehatan penyedia tidak tersedia'
              : breakerTakDiketahui > 0
              ? `Status ${breakerTakDiketahui} pemutus sirkuit tidak dapat ditentukan`
              : 'Semua penyedia upstream siaga',
        },
        {
          id: 'supervisor-workers',
          name: 'Supervisor Pekerja Latar',
          category: 'Pekerja',
          status:
            !daftarJobs || daftarJobs.length === 0
              ? 'unknown'
              : jobGagal > 0
              ? 'degraded'
              : !adaJobPernahJalan
              ? 'unknown'
              : 'healthy',
          details:
            !daftarJobs
              ? 'Data worker tidak tersedia'
              : daftarJobs.length === 0
              ? 'tidak ada worker terdaftar'
              : jobGagal > 0
              ? `${jobGagal} dari ${daftarJobs.length} worker terakhir gagal`
              : !adaJobPernahJalan
              ? `${daftarJobs.length} worker belum pernah berjalan`
              : `${daftarJobs.length} worker pengawas aktif`,
        },
      ];
      setGatewayChecks(checksBaru);

      // Toast diturunkan dari checklist FINAL yang sama dengan yang
      // dirender (B-226): versi lama hanya mensyaratkan DB ok + tidak
      // ada provider unhealthy, sehingga cache/breaker "unknown" dan
      // worker gagal tetap berujung toast "Semua sistem nominal" yang
      // bertabrakan dengan checklist di layar yang sama.
      const yangOffline = checksBaru.filter((c) => c.status === 'offline');
      const yangBermasalah = checksBaru.filter((c) => c.status === 'degraded' || c.status === 'unknown');
      if (yangOffline.length > 0) {
        toast.error(
          `Uji diagnostik: ${yangOffline.map((c) => c.name).join(', ')} luring!`,
          'Diagnosa Kritis',
        );
      } else if (yangBermasalah.length > 0) {
        toast.warn(
          `Uji diagnostik selesai (${duration} ms): ${yangBermasalah.map((c) => c.name).join(', ')} terdegradasi atau tidak diketahui statusnya.`,
          'Sistem Terdegradasi',
        );
      } else {
        toast.success(`Uji kesehatan langsung berhasil (${duration} ms). Semua sistem nominal.`, 'Diagnosa Langsung OK');
      }
    } catch (err: unknown) {
      // B-637: diagnostics adalah satu-satunya sumber di Promise.all
      // uji ini yang TIDAK ditangkap ke null — reject-nya mendarat di
      // sini. Versi lama hanya menampilkan toast sesaat; checklist,
      // lencana header, dan stempel "Uji terakhir" lama tidak
      // disentuh sehingga UI tetap mengklaim hijau dalam present
      // tense. Kini: checklist diturunkan ke unknown (hasil uji
      // sebelumnya tidak lagi disajikan sebagai keadaan kini),
      // stempel jam lama disembunyikan (lihat header Card), dan
      // penanda gagal persisten tampil sampai uji berikutnya berhasil.
      // Kegagalan sebagian sumber segar (health/cache/jobs) TIDAK
      // mendarat di sini — ketiganya sudah ditangkap ke null dan
      // menurunkan barisnya masing-masing ke unknown (B-226/B-613).
      const pesan = getErrorMessage(err);
      setLiveTestGagal(pesan);
      setGatewayChecks((sebelumnya) =>
        sebelumnya.map((c) => ({
          ...c,
          status: 'unknown' as const,
          latencyMs: undefined,
          details: 'Uji langsung gagal — hasil uji terakhir tidak dapat dipastikan',
        })),
      );
      toast.error('Uji langsung diagnostik mengalami kegagalan: ' + pesan);
    } finally {
      testingLiveRef.current = false;
      setIsTestingLive(false);
    }
  };

  const handleTriggerJob = async (name: string) => {
    // B-719 (Fase 36): picu job atas kartu job basi ditolak —
    // status/interval yang dilihat operator bukan keadaan
    // terukur (sejajar gerbang Reset breaker di panel tetangga).
    if (jobsGagal && jobs.length > 0) return;
    // B-1051: lapis 1 per worker (lihat testingLiveRef di atas).
    if (triggeringJobRef.current === name) return;
    triggeringJobRef.current = name;
    setTriggeringJob(name);
    try {
      const res = await api.system.triggerJob(name);
      toast.success(res.message || 'Pekerjaan berhasil dipicu di latar belakang.', 'Worker Dijalankan');
      void loadData();
    } catch (err: unknown) {
      toast.error('Gagal memicu worker: ' + getErrorMessage(err));
    } finally {
      if (triggeringJobRef.current === name) triggeringJobRef.current = null;
      setTriggeringJob(null);
    }
  };

  return (
    <section className="pt-6 border-t border-border/40 space-y-6" aria-label="Kesehatan Sistem">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-text-primary tracking-tight">Kesehatan Sistem</h2>
          <p className="text-xs text-text-muted mt-0.5">
            Daftar periksa uji langsung gateway dan supervisor pekerja latar.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => void handleRunLiveTest()}
            isLoading={isTestingLive}
            icon={<Zap className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />}
          >
            {isTestingLive ? 'Menguji Gateway…' : 'Uji Langsung Gateway'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadData()}
            isLoading={isLoading}
            title="Muat ulang data kesehatan sistem"
            aria-label="Muat ulang data kesehatan sistem" className="min-w-[44px] sm:min-w-0"
            icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
          />
        </div>
      </div>

      {loadError && <QueryError message={loadError} onRetry={() => void loadData()} />}

      {/* Kartu Diagnosa Sistem dengan Visualisasi Daftar Periksa Kesehatan Gateway */}
      <Card
        className="bg-bg-surface-1/40 border-border/60"
        title="Daftar Periksa Kesehatan Gateway & Komponen Inti"
        action={
          <div className="flex items-center gap-2 text-xs">
            {liveTestGagal ? (
              // B-637: stempel jam lama TIDAK disajikan sebagai keadaan
              // kini sesudah uji ulang gagal — diganti penanda gagal.
              <span className="text-[11px] text-amber-300 font-mono hidden sm:inline">
                Uji terakhir gagal
              </span>
            ) : (
              lastLiveTestAt && (
                <span className="text-[11px] text-text-muted font-mono hidden sm:inline">
                  Uji terakhir: {lastLiveTestAt} ({liveTestDurationMs} ms)
                </span>
              )
            )}
            {(() => {
              // B-637: uji terakhir gagal mengalahkan lencana lain —
              // "BELUM DIUJI" pun menyesatkan sesudah satu uji lulus
              // lalu uji ulang gagal.
              // B-1630: ikon ringkasan mengikuti status labelnya —
              // versi lama terpaku <Check> untuk semua label, jadi
              // "BELUM DIUJI" / "UJI TERAKHIR GAGAL" / "ADA SISTEM
              // LURING" tampil bercentang yang menyesatkan. Check
              // hanya untuk keadaan sehat/lulus.
              const ringkasan = liveTestGagal
                ? { variant: 'warn' as const, label: 'UJI TERAKHIR GAGAL', ikon: XCircle }
                : gatewayChecks.some((c) => c.status === 'offline')
                ? { variant: 'error' as const, label: 'ADA SISTEM LURING', ikon: XCircle }
                : gatewayChecks.some((c) => c.status === 'degraded')
                ? { variant: 'warn' as const, label: 'ADA DEGRADASI', ikon: AlertTriangle }
                : gatewayChecks.every((c) => c.status === 'healthy')
                ? { variant: 'success' as const, label: 'SEMUA SISTEM OK', ikon: Check }
                : { variant: 'neutral' as const, label: 'BELUM DIUJI', ikon: HelpCircle };
              const IkonRingkasan = ringkasan.ikon;
              return (
                <Badge variant={ringkasan.variant}>
                  <span className="flex items-center gap-1">
                    <IkonRingkasan className="w-3 h-3" aria-hidden="true" />
                    <span>{ringkasan.label}</span>
                  </span>
                </Badge>
              );
            })()}
          </div>
        }
      >
        {/* B-637: penanda basi PERSISTEN — mengikuti pola DomainTab
            B-546 / CLIIntegrations B-534: kegagalan uji ulang tidak
            boleh hanya tampil sebagai toast sesaat. Menetap sampai
            uji langsung berikutnya berhasil (yang menghapusnya). */}
        {liveTestGagal && (
          <p
            role="status"
            className="mb-3 text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3"
          >
            Uji langsung terakhir gagal: {liveTestGagal}. Daftar periksa di bawah tidak lagi menunjukkan hasil uji
            sebelumnya sebagai keadaan kini.
          </p>
        )}
        <div className="divide-y divide-border/60">
          {gatewayChecks.map((check) => {
            const isHealthy = check.status === 'healthy';
            const isDegraded = check.status === 'degraded';
            const isUnknown = check.status === 'unknown';
            return (
              <div
                key={check.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 first:pt-1 last:pb-1"
              >
                <div className="flex items-start sm:items-center gap-3">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                      isHealthy
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                        : isDegraded
                        ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                        : isUnknown
                        ? 'bg-bg-surface-2 text-text-muted border-border/60'
                        : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                    }`}
                  >
                    {isHealthy ? (
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Activity className="w-4 h-4" aria-hidden="true" />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-text-primary">{check.name}</span>
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-bg-surface-2 text-text-muted border border-border/50 font-mono">
                        {check.category}
                      </span>
                    </div>
                    <p className="text-[11px] text-text-secondary mt-0.5">{check.details}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 sm:self-center ml-11 sm:ml-0">
                  {check.latencyMs !== undefined && (
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded-chip bg-bg-surface-2 text-text-muted border border-border/60">
                      ~{check.latencyMs} ms
                    </span>
                  )}
                  <Badge
                    variant={
                      isHealthy
                        ? 'success'
                        : isDegraded
                        ? 'warn'
                        : check.status === 'unknown'
                        ? 'neutral'
                        : 'error'
                    }
                  >
                    {labelKesehatan(check.status).toUpperCase()}
                  </Badge>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Tautan ke rumah masing-masing kontrol yang dulu menumpang di Diagnostics */}
      <div className="flex flex-col sm:flex-row gap-2">
        <button
          type="button"
          onClick={() => {
            navigasi('/system/settings');
          }}
          className="flex items-center text-left gap-1.5 text-[11px] text-text-secondary hover:text-white bg-bg-surface-2/60 hover:bg-bg-surface-2 border border-border/60 rounded-lg px-3 py-2 min-h-[44px] sm:min-h-[36px] transition-colors cursor-pointer"
        >
          Kontrol cache respons ada di Pengaturan → Performa &amp; Cache
          <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => {
            navigasi('/gateway/routing');
          }}
          className="flex items-center text-left gap-1.5 text-[11px] text-text-secondary hover:text-white bg-bg-surface-2/60 hover:bg-bg-surface-2 border border-border/60 rounded-lg px-3 py-2 min-h-[44px] sm:min-h-[36px] transition-colors cursor-pointer"
        >
          Status &amp; konfigurasi pemutus sirkuit lengkap ada di Perutean &amp; Failover
          <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
        </button>
      </div>

      {/* Seksi Pekerja Latar */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-semibold text-text-primary tracking-tight flex items-center gap-2">
              <Clock className="w-4 h-4 text-accent-text" aria-hidden="true" />
              Supervisor Pekerja Latar &amp; Tugas
            </h3>
          </div>
        </div>

        {/* B-668: penanda "data terakhir" persisten standar B-650 —
            saat muat ulang jobs gagal, kartu job lama tampil di
            bawah QueryError gabungan tanpa kalimat yang
            mengaitkannya sebagai data terakhir. */}
        {jobsGagal && jobs.length > 0 && <PenandaDataTerakhir />}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {isLoading && jobs.length === 0 ? (
            [1, 2, 3].map((i) => (
              <Card key={i} bodyClassName="p-3 sm:p-5 space-y-3" className="animate-pulse bg-bg-surface-1/40 border-border/60">
                <div className="flex justify-between">
                  <div className="h-4 bg-bg-surface-2 rounded w-1/2" />
                  <div className="h-5 bg-bg-surface-2 rounded w-12" />
                </div>
                <div className="space-y-1.5 pt-1">
                  <div className="h-3 bg-bg-surface-2 rounded w-3/4" />
                  <div className="h-3 bg-bg-surface-2 rounded w-1/2" />
                </div>
              </Card>
            ))
          ) : keadaanMuat({ memuat: isLoading, gagal: jobsGagal, jumlah: jobs.length }) === 'gagal' ? (
            // B-413: sumber jobs gagal — daftar kosong berarti
            // belum terukur, bukan "tidak ada worker".
            <div className="col-span-full p-3 sm:p-5 text-center rounded-card bg-bg-surface-2 border border-border/40 text-xs text-text-muted">
              Daftar worker latar belakang belum dapat dimuat.
            </div>
          ) : jobs.length === 0 ? (
            <div className="col-span-full p-3 sm:p-5 text-center rounded-card bg-bg-surface-2 border border-border/40 text-xs text-text-muted">
              Tidak ada worker latar belakang yang terdaftar atau sedang berjalan.
            </div>
          ) : (
            jobs.map((j) => (
              <Card key={j.name} bodyClassName="p-3 sm:p-5 h-full flex flex-col justify-between" className="bg-bg-surface-1/40 border-border/60">
                <div>
                  {/* R-02 (Polesan #3): nama internal panjang pernah
                      mendorong lencana BERHASIL keluar kartu di tablet.
                      B-1662: baris judul TIDAK lagi membungkus (bungkus
                      membuat posisi lencana antar-kartu tidak sejajar);
                      blok judul flex-1 min-w-0 + nama mono truncate
                      menyerap tekanan ruang, lencana shrink-0 selalu
                      di baris pertama sehingga sejajar antar-kartu. */}
                  <div className="flex items-start justify-between gap-x-3">
                    <div className="flex-1 min-w-0">
                      {/* Q-07: judul kartu adalah label Indonesia;
                          nama internal tampil sebagai subteks mono
                          (nama API tidak berubah) dan interval
                          diterjemahkan ("setiap 12 jam"). */}
                      <h4 className="text-sm font-bold text-text-primary">{labelNamaPekerjaan(j.name)}</h4>
                      {labelNamaPekerjaan(j.name) !== j.name && (
                        <span className="block text-[11px] text-text-muted font-mono truncate" title={j.name}>{j.name}</span>
                      )}
                      <span className="text-[11px] text-text-muted">Interval: {formatIntervalPekerjaan(j.interval)}</span>
                    </div>
                    {/* B-594: status kosong (belum pernah berjalan) adalah
                        keadaan NETRAL, bukan gagal — varian `neutral`, bukan
                        `error` (rose) yang sama dengan FAILED. Status tak
                        dikenal lainnya ikut netral; hanya 'failed' yang merah. */}
                    <Badge
                      className="shrink-0"
                      variant={
                        j.last_status === 'ok'
                          ? 'success'
                          : j.last_status === 'running'
                            ? 'warn'
                            : j.last_status === 'failed'
                              ? 'error'
                              : 'neutral'
                      }
                    >
                      {(labelStatusPekerjaan(j.last_status) || 'Siaga').toUpperCase()}
                    </Badge>
                  </div>

                  <div className="mt-3 text-xs space-y-1">
                    <div className="flex justify-between text-text-muted">
                      <span>Eksekusi Terakhir:</span>
                      <span className="font-mono text-text-primary">
                        {j.last_run_at ? formatWaktu(j.last_run_at) : 'Belum pernah'}
                      </span>
                    </div>
                    <div className="flex justify-between text-text-muted">
                      <span>Durasi Terakhir:</span>
                      <span className="font-mono text-text-primary">
                        {/* B-594: belum pernah berjalan → durasi belum
                            terukur, tampilkan '—' bukan "0 ms" karangan
                            dari zero value backend. */}
                        {j.last_run_at ? `${j.last_duration_ms ?? 0} ms` : '—'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-border">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    disabled={jobsGagal && jobs.length > 0}
                    onClick={() => void handleTriggerJob(j.name)}
                    isLoading={triggeringJob === j.name}
                    icon={<Play className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />}
                  >
                    Jalankan Sekarang
                  </Button>
                </div>
              </Card>
            ))
          )}
        </div>
      </div>
    </section>
  );
};
