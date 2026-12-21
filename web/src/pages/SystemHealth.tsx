import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Zap } from 'lucide-react';
import { api } from '../api/client';
import type {
  BackgroundJob,
  CircuitBreakerStatus,
  Diagnostics,
  Model,
  Provider,
  RoutingRule,
  SystemOverview,
} from '../types';
import { useToast } from '../context/ToastContext';
import { Button } from '../components/common/Button';
import { PageHeader } from '../components/common/PageHeader';
import { QueryError } from '../components/common/QueryError';
import { PeringatanDaftarTerpotong } from '../components/common/PeringatanDaftarTerpotong';
import { RingkasanKesehatan } from '../components/health/RingkasanKesehatan';
import { PanelPemeriksaan } from '../components/health/PanelPemeriksaan';
import { CircuitBreakersPanel } from '../components/health/CircuitBreakersPanel';
import { PanelPekerjaLatar } from '../components/health/PanelPekerjaLatar';
import { PanelRuntime } from '../components/health/PanelRuntime';
import { useUjiLangsung } from '../components/health/useUjiLangsung';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';
import { getErrorMessage, pesanGalatMentah } from '../utils/error';

// Halaman Kesehatan Sistem (Refaktor UI/UX Des 2026). Sebelum refaktor
// isi halaman ini tercecer di tiga tempat: daftar periksa + pekerja
// latar menumpang di dasar Observabilitas (SystemHealthSection), kartu
// "Server Aktif & Pool Koneksi" + tombol Uji Latensi di Observabilitas,
// runtime telemetri terlipat di dasar Dasbor, dan panel pemutus sirkuit
// di Perutean. Kini satu halaman Sistem dengan satu tugas — apakah
// gateway sehat dan apa yang perlu ditindak — urut dari ringkasan ke
// rincian: strip KPI → Pemeriksaan → Pemutus Sirkuit → Pekerja Latar →
// Runtime. Halaman ini pemilik tunggal data keempat panel; panel hanya
// merender, sehingga strip KPI dan panel tidak pernah berselisih angka.

export interface SystemHealthProps {
  onNavigate: (path: string) => void;
}

type GalatInti = string | { sumber: KunciBahasa[]; pesanPerSumber: Partial<Record<KunciBahasa, string>> };

export const SystemHealth: React.FC<SystemHealthProps> = ({ onNavigate }) => {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();

  // ---- Inti: diagnostik + daftar pekerja + ringkasan runtime ----
  const [diag, setDiag] = useState<Diagnostics | null>(null);
  const [overview, setOverview] = useState<SystemOverview | null>(null);
  const [jobs, setJobs] = useState<BackgroundJob[]>([]);
  // B-413: kegagalan sumber JOBS secara khusus — klaim "tidak ada
  // worker" digerbang keadaan ini, bukan galat gabungan.
  const [jobsGagal, setJobsGagal] = useState(false);
  const [jobsTerukur, setJobsTerukur] = useState(false);
  const [memuatInti, setMemuatInti] = useState(true);
  const [memuatJobs, setMemuatJobs] = useState(true);
  const [galatInti, setGalatInti] = useState<GalatInti | null>(null);
  const seqInti = useRef(0);
  // Waktu kegagalan jobs terakhir dari muatInti: hasil uji yang
  // DIMULAI sebelum kegagalan itu tidak boleh menghapus penandanya.
  const gagalJobsPadaRef = useRef(0);
  // Waktu settle jobs terakhir dari muatInti (sukses ATAU gagal):
  // hasil uji yang dimulai sebelum/dengan waktu sama tidak boleh
  // menimpa daftar yang lebih baru.
  const jobsSettlePadaRef = useRef(0);
  const jobsGagalRef = useRef(false);
  const diagGagalRef = useRef(false);
  const tandaiJobsGagal = (gagal: boolean) => {
    jobsGagalRef.current = gagal;
    setJobsGagal(gagal);
  };

  // ---- Pemutus sirkuit + konteks gema konfigurasinya ----
  const [breakers, setBreakers] = useState<CircuitBreakerStatus[]>([]);
  // Mulai true: panel tidak boleh sekejap mengklaim "Semua Beroperasi
  // Normal" dari daftar kosong sebelum muatan pertama dimulai (B-312).
  const [memuatBreakers, setMemuatBreakers] = useState(true);
  const [galatBreakers, setGalatBreakers] = useState<{ galat: unknown } | null>(null);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [rules, setRules] = useState<RoutingRule[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [providersGagal, setProvidersGagal] = useState(false);
  const [rulesGagal, setRulesGagal] = useState(false);
  const [modelsGagal, setModelsGagal] = useState(false);
  const [sumberTerpotong, setSumberTerpotong] = useState<KunciBahasa[]>([]);
  // B-1090: ref sinkron = lapis 1; state menonaktifkan tombol baris.
  const [resettingBreakerKey, setResettingBreakerKey] = useState<string | null>(null);
  const resettingBreakerKeyRef = useRef<string | null>(null);

  // ---- Picu pekerja latar ----
  const [sedangDipicu, setSedangDipicu] = useState<ReadonlySet<string>>(new Set());
  const sedangDipicuRef = useRef<Set<string>>(new Set());

  // ---- Uji Latensi (dipindah dari kepala Observabilitas) ----
  const [mengujiLatensi, setMengujiLatensi] = useState(false);
  const mengujiLatensiRef = useRef(false);
  const [latensiMs, setLatensiMs] = useState<number | null>(null);
  const [latensiGalat, setLatensiGalat] = useState<string | null>(null);

  const uji = useUjiLangsung({
    onJobsSegar: (segar, mulaiPada) => {
      if (mulaiPada <= jobsSettlePadaRef.current) return;
      setJobs(segar);
      setJobsTerukur(true);
      tandaiJobsGagal(false);
      setGalatInti((g) => {
        if (!g || typeof g === 'string') return g;
        const sumber = g.sumber.filter((k) => k !== 'observabilitas.sumberDaftarWorker');
        return sumber.length > 0 ? { ...g, sumber } : null;
      });
    },
  });

  const muatInti = useCallback(async () => {
    const seq = ++seqInti.current;
    setMemuatInti(true);
    setMemuatJobs(true);
    try {
      const pJobs = api.system.jobs();
      // Gerbang aksi pekerja tidak menunggu overview: keadaan jobs
      // diterbitkan begitu permintaannya settle.
      pJobs.then(
        (v) => {
          if (seq !== seqInti.current) return;
          setMemuatJobs(false);
          jobsSettlePadaRef.current = performance.now();
          if (v) {
            setJobs(v.items || []);
            setJobsTerukur(true);
          }
          tandaiJobsGagal(false);
          setGalatInti((g) => {
            if (!g || typeof g === 'string') return g;
            const sumber = g.sumber.filter((k) => k !== 'observabilitas.sumberDaftarWorker');
            return sumber.length > 0 ? { ...g, sumber } : null;
          });
        },
        (err: unknown) => {
          if (seq !== seqInti.current) return;
          setMemuatJobs(false);
          jobsSettlePadaRef.current = performance.now();
          gagalJobsPadaRef.current = performance.now();
          tandaiJobsGagal(true);
          setGalatInti((g) => {
            const pesan = getErrorMessage(err);
            if (!g || typeof g === 'string') {
              return {
                sumber: ['observabilitas.sumberDaftarWorker'],
                pesanPerSumber: { 'observabilitas.sumberDaftarWorker': pesan },
              };
            }
            return {
              sumber: g.sumber.includes('observabilitas.sumberDaftarWorker')
                ? g.sumber
                : [...g.sumber, 'observabilitas.sumberDaftarWorker'],
              pesanPerSumber: { ...g.pesanPerSumber, 'observabilitas.sumberDaftarWorker': pesan },
            };
          });
        },
      );
      const pDiag = api.system.diagnostics();
      // Diagnostik diterbitkan begitu settle, tidak menunggu overview.
      pDiag.then(
        (v) => {
          if (seq !== seqInti.current) return;
          diagGagalRef.current = false;
          setDiag(v);
          setGalatInti((g) => {
            if (!g || typeof g === 'string') return g;
            const sumber = g.sumber.filter((k) => k !== 'observabilitas.sumberDiagnostik');
            return sumber.length > 0 ? { ...g, sumber } : null;
          });
        },
        (err: unknown) => {
          if (seq !== seqInti.current) return;
          diagGagalRef.current = true;
          setDiag(null);
          setGalatInti((g) => {
            const pesan = getErrorMessage(err);
            if (!g || typeof g === 'string') {
              return {
                sumber: ['observabilitas.sumberDiagnostik'],
                pesanPerSumber: { 'observabilitas.sumberDiagnostik': pesan },
              };
            }
            return {
              sumber: g.sumber.includes('observabilitas.sumberDiagnostik')
                ? g.sumber
                : [...g.sumber, 'observabilitas.sumberDiagnostik'],
              pesanPerSumber: { ...g.pesanPerSumber, 'observabilitas.sumberDiagnostik': pesan },
            };
          });
        },
      );
      const [rDiag, rJobs, rOverview] = await Promise.allSettled([
        pDiag,
        pJobs,
        api.system.overview(),
      ]);
      if (seq !== seqInti.current) return;
      // Diagnostik/ringkasan yang gagal dikosongkan ("—" di panel
      // Runtime, B-615) — bukan angka lama yang tampak terukur.
      setOverview(rOverview.status === 'fulfilled' ? rOverview.value : null);
      // Keadaan jobs sudah diterbitkan callback pJobs saat settle;
      // menerbitkannya lagi di sini akan menimpa hasil uji yang
      // lebih baru yang tiba selagi overview berjalan.

      // B-413: kegagalan SALAH SATU sumber pun terlihat dan sumbernya
      // DINAMAI — kegagalan jobs saja tidak boleh mengosongkan daftar
      // tanpa penanda.
      const pesanPerSumber: Partial<Record<KunciBahasa, string>> = {};
      if (rDiag.status === 'rejected' && diagGagalRef.current)
        pesanPerSumber['observabilitas.sumberDiagnostik'] = getErrorMessage(rDiag.reason);
      if (rJobs.status === 'rejected' && jobsGagalRef.current)
        pesanPerSumber['observabilitas.sumberDaftarWorker'] = getErrorMessage(rJobs.reason);
      if (rOverview.status === 'rejected')
        pesanPerSumber['observabilitas.sumberRingkasanRuntime'] = getErrorMessage(rOverview.reason);
      const gagal = Object.keys(pesanPerSumber) as KunciBahasa[];
      if (gagal.length > 0) {
        setGalatInti({ sumber: gagal, pesanPerSumber });
      } else {
        setGalatInti(null);
      }
    } catch (err: unknown) {
      if (seq === seqInti.current) setGalatInti(getErrorMessage(err));
    } finally {
      if (seq === seqInti.current) setMemuatInti(false);
    }
  }, []);

  const seqSirkuit = useRef(0);
  const muatSirkuit = useCallback(async () => {
    const seq = ++seqSirkuit.current;
    setMemuatBreakers(true);
    try {
      const res = await api.breakers.list();
      if (seq !== seqSirkuit.current) return;
      setBreakers(res.items || []);
      setGalatBreakers(null);
    } catch (err: unknown) {
      if (seq !== seqSirkuit.current) return;
      setGalatBreakers({ galat: err });
    } finally {
      if (seq === seqSirkuit.current) setMemuatBreakers(false);
    }
  }, []);

  // Konteks panel pemutus: nama penyedia + aturan/model untuk gema
  // konfigurasi efektif. Kegagalan per sumber diteruskan ke panel
  // (B-449/B-491/B-511) agar labelnya "belum terukur", bukan definitif.
  const muatKonteksSirkuit = useCallback(async () => {
    const [rProv, rRules, rModels] = await Promise.allSettled([
      api.providers.listAll(),
      api.routing.listAll(),
      api.models.listAll(),
    ]);
    if (rProv.status === 'fulfilled') {
      const items = Array.isArray(rProv.value) ? rProv.value : rProv.value?.items;
      setProviders(items || []);
    }
    setProvidersGagal(rProv.status === 'rejected');
    if (rRules.status === 'fulfilled') setRules(rRules.value?.items || []);
    setRulesGagal(rRules.status === 'rejected');
    if (rModels.status === 'fulfilled') setModels(rModels.value?.items || []);
    setModelsGagal(rModels.status === 'rejected');
    const terpotong: KunciBahasa[] = [];
    if (rProv.status === 'fulfilled' && !Array.isArray(rProv.value) && rProv.value?.terpotong)
      terpotong.push('perutean.sumberProvider');
    if (rRules.status === 'fulfilled' && rRules.value?.terpotong) terpotong.push('perutean.sumberAturanRouting');
    if (rModels.status === 'fulfilled' && rModels.value?.terpotong) terpotong.push('perutean.sumberModel');
    setSumberTerpotong(terpotong);
  }, []);

  const muatSemua = useCallback(() => {
    void muatInti();
    void muatSirkuit();
    void muatKonteksSirkuit();
  }, [muatInti, muatSirkuit, muatKonteksSirkuit]);

  useEffect(() => {
    muatSemua();
  }, [muatSemua]);

  const handleUjiLatensi = async () => {
    // B-1051: lapis 1 di belakang tombol ber-isLoading.
    if (mengujiLatensiRef.current) return;
    mengujiLatensiRef.current = true;
    setMengujiLatensi(true);
    setLatensiGalat(null);
    const mulai = performance.now();
    try {
      await api.system.diagnostics();
      setLatensiMs(Math.round(performance.now() - mulai));
    } catch (err: unknown) {
      // B-225: kegagalan uji harus TERLIHAT — "belum diuji" dan "uji
      // gagal" tidak boleh tampak sama.
      setLatensiMs(null);
      setLatensiGalat(pesanGalatMentah(err));
    } finally {
      mengujiLatensiRef.current = false;
      setMengujiLatensi(false);
    }
  };

  const handlePicuPekerja = async (nama: string) => {
    // B-719 (Fase 36): picu atas daftar basi ditolak di lapis kedua.
    if (jobsGagal && jobs.length > 0) return;
    // B-1051: lapis 1 per pekerja.
    if (sedangDipicuRef.current.has(nama)) return;
    sedangDipicuRef.current.add(nama);
    setSedangDipicu(new Set(sedangDipicuRef.current));
    try {
      const res = await api.system.triggerJob(nama);
      toast.success(res.message || t('observabilitas.pekerjaanDipicu'), t('observabilitas.workerDijalankan'));
      void muatInti();
    } catch (err: unknown) {
      toast.error(t('observabilitas.gagalPicuWorker', { pesan: getErrorMessage(err) }));
    } finally {
      sedangDipicuRef.current.delete(nama);
      setSedangDipicu(new Set(sedangDipicuRef.current));
    }
  };

  const handleResetBreaker = async (providerId: string, model: string) => {
    // B-229: reset breaker berdampak operasional nyata (trafik langsung
    // mengalir lagi ke penyedia yang baru berulang kali gagal) — wajib
    // konfirmasi danger. B-1090: lapis 1 dipasang SEBELUM konfirmasi.
    if (resettingBreakerKeyRef.current !== null) return;
    const kunci = `${providerId}:${model}`;
    resettingBreakerKeyRef.current = kunci;
    setResettingBreakerKey(kunci);
    try {
      const confirmed = await confirmModal({
        title: t('perutean.setelUlangSirkuitJudul'),
        message: model
          ? t('perutean.setelUlangSirkuitPesanModel', { model })
          : t('perutean.setelUlangSirkuitPesan'),
        danger: true,
        confirmText: t('perutean.yaSetelUlangSirkuit'),
      });
      if (!confirmed) return;
      await api.breakers.reset(providerId, model);
      toast.success(t('perutean.sirkuitDisetelUlang'), t('perutean.sirkuitDisetelUlangJudul'));
      void muatSirkuit();
    } catch (err: unknown) {
      toast.error(t('perutean.gagalSetelUlangSirkuit', { pesan: getErrorMessage(err) }));
    } finally {
      resettingBreakerKeyRef.current = null;
      setResettingBreakerKey(null);
    }
  };

  const memuatApaPun = memuatInti || memuatBreakers;

  return (
    <div className="space-y-6">
      <PageHeader
        description={t('kesehatan.deskripsi')}
        actions={
          <>
            {/* B-1662/B-1817: uji latensi ringkas (satu round-trip
                diagnostik), BUKAN uji penuh — varian sekunder; tombol
                primer halaman adalah "Uji Langsung Gateway" di panel
                Pemeriksaan. */}
            <Button
              variant="secondary"
              size="md"
              onClick={() => void handleUjiLatensi()}
              isLoading={mengujiLatensi}
              aria-label={t('observabilitas.ujiLatensiAria')}
              icon={<Zap className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              {latensiMs !== null ? t('observabilitas.latensiTombol', { ms: latensiMs }) : t('observabilitas.ujiLatensi')}
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={muatSemua}
              isLoading={memuatApaPun}
              title={t('observabilitas.muatUlangKesehatan')}
              icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              {t('umum.segarkan')}
            </Button>
          </>
        }
      />

      {/* B-1066: hasil uji latensi terumumkan lewat live region sopan;
          gagalnya ber-role="alert". */}
      {(latensiMs !== null || latensiGalat) && (
        <div>
          {latensiMs !== null && (
            <p role="status" aria-live="polite" className="text-xs text-emerald-400">
              {t('observabilitas.ujiLatensiBerhasil', { ms: latensiMs })}
            </p>
          )}
          {latensiGalat && (
            <p role="alert" className="text-xs text-rose-400">
              {t('observabilitas.ujiLatensiGagal', { pesan: latensiGalat })}
            </p>
          )}
        </div>
      )}

      {galatInti && (
        <QueryError
          message={
            typeof galatInti === 'string'
              ? galatInti
              : t('observabilitas.gagalDimuatSumber', {
                  sumber: galatInti.sumber.map((k) => t(k)).join(t('umum.penghubungDan')),
                  pesan: galatInti.pesanPerSumber[galatInti.sumber[0]] ?? '',
                })
          }
          onRetry={() => void muatInti()}
        />
      )}

      <RingkasanKesehatan
        ringkasan={uji.ringkasan}
        checks={uji.checks}
        ujiTerakhirPada={uji.terakhirPada}
        breakers={breakers}
        breakersTerukur={!memuatBreakers && galatBreakers === null}
        breakersMemuat={memuatBreakers}
        jobs={jobs}
        jobsTerukur={jobsTerukur && !jobsGagal}
        jobsMemuat={memuatJobs}
      />

      <PanelPemeriksaan
        checks={uji.checks}
        ringkasan={uji.ringkasan}
        sedangMenguji={uji.sedangMenguji}
        terakhirPada={uji.terakhirPada}
        durasiMs={uji.durasiMs}
        gagal={uji.gagal}
        onJalankan={() => void uji.jalankan()}
        onNavigate={onNavigate}
      />

      {sumberTerpotong.length > 0 && (
        <PeringatanDaftarTerpotong sumber={sumberTerpotong.map((k) => t(k)).join(', ')} />
      )}

      <CircuitBreakersPanel
        breakers={breakers}
        providers={providers}
        rules={rules}
        models={models}
        isBreakersLoading={memuatBreakers}
        breakersError={galatBreakers ? getErrorMessage(galatBreakers.galat) : null}
        loadBreakers={muatSirkuit}
        handleResetBreaker={handleResetBreaker}
        resettingBreakerKey={resettingBreakerKey}
        providersGagal={providersGagal}
        rulesGagal={rulesGagal}
        modelsGagal={modelsGagal}
      />

      <PanelPekerjaLatar
        jobs={jobs}
        memuat={memuatJobs}
        gagal={jobsGagal}
        sedangDipicu={sedangDipicu}
        onJalankan={(nama) => void handlePicuPekerja(nama)}
      />

      <PanelRuntime overview={overview} diag={diag} memuat={memuatInti} />
    </div>
  );
};
