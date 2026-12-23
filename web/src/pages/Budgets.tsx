import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import type { Budget, APIKey, Model, RateLimit } from '../types';
import { KpiStrip } from '../components/common/KpiStrip';
import { SelKpi } from '../components/common/SelKpi';
import { kelasSegmen, kelasTrekSegmen } from '../components/common/kelasSegmen';
import { usePendingPerId } from '../lib/usePendingPerId';
import { EmptyState } from '../components/common/EmptyState';
import { Button } from '../components/common/Button';
import { PageHeader } from '../components/common/PageHeader';
import { Coins, Plus, Gauge, AlertCircle, RefreshCw } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { parseJumlahUsd, persenMentahMencapai } from '../utils/money';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';
import { QueryError } from '../components/common/QueryError';
// Blacksmith ronde 4 PR #170: pesan galat muat yang TAMPIL
// diterjemahkan saat render lewat helper utils/error (sadar
// kunci kamus); helper budgets di bawah hanya membaca .message
// dan tetap dipakai toast mutasi.
import { getErrorMessage as pesanGalatTampil } from '../utils/error';
import { PenandaDataTerakhir } from '../components/common/PenandaDataTerakhir';
import { PeringatanDaftarTerpotong } from '../components/common/PeringatanDaftarTerpotong';
import {
  type BudgetTab,
  type BudgetFormData,
  type RateLimitFormData,
  getScopeDisplay,
  getErrorMessage,
  BudgetCard,
  RateLimitCard,
  CreateBudgetDrawer,
  CreateRateLimitDrawer,
} from '../components/budgets';

export interface BudgetsProps {
  initialTab?: BudgetTab;
  // Tahap 4 refaktor UI/UX: tab ikut alamat (?tab=limits) agar muat
  // ulang, Kembali, dan tautan bersama membuka tab yang sama.
  onTabChange?: (tab: BudgetTab) => void;
}

const KELAS_PANEL_DAFTAR =
  'bg-bg-surface-1/40 border border-border/60 rounded-xl divide-y divide-border/60';

const DAFTAR_TAB: { id: BudgetTab; label: KunciBahasa }[] = [
  { id: 'budgets', label: 'anggaran.tabAnggaran' },
  { id: 'limits', label: 'anggaran.tabBatas' },
];

export const Budgets: React.FC<BudgetsProps> = ({ initialTab = 'budgets', onTabChange }) => {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();
  const queryClient = useQueryClient();

  // Halaman Kunci API membaca anggaran lewat React Query ['budgets']
  // (staleTime 5 menit): mutasi di halaman ini WAJIB menginvalidasinya,
  // kalau tidak lencana anggaran per kunci menampilkan data basi sampai
  // lima menit (audit3 V-FJ-09). Daftar lokal halaman ini sendiri tetap
  // dimuat ulang lewat loadData seperti biasa.
  const segarkanCacheAnggaran = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['budgets'] });
  }, [queryClient]);
  const [activeTab, setActiveTab] = useState<BudgetTab>(initialTab);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [limits, setLimits] = useState<RateLimit[]>([]);
  const [apiKeys, setApiKeys] = useState<APIKey[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // FE-23: galat muat DIPISAH per sumber (budgetsError/limitsError) —
  // sebelumnya satu loadError bersama membuat tab yang sehat ikut
  // menampilkan layar galat dan CTA-nya lumpuh saat sumber lain gagal.
  const [budgetsError, setBudgetsError] = useState<{ galat: unknown } | null>(null);
  const [limitsError, setLimitsError] = useState<{ galat: unknown } | null>(null);
  // B-691 (Fase 35): keadaan basi PER SUMBER untuk daftar
  // anggaran — galat halaman dulu berbagi dengan daftar limits,
  // jadi gerbang toggle anggaran tidak boleh membaca galat bersama
  // mentah (kegagalan limits akan membekukan anggaran yang
  // segar). budgetsAdaRef mengingat apakah daftar lama tampil
  // saat muatan terakhir gagal (loadData ber-deps [] tidak bisa
  // membaca state budgets terkini dari closure-nya).
  const budgetsAdaRef = useRef(false);
  useEffect(() => {
    budgetsAdaRef.current = budgets.length > 0;
  }, [budgets]);
  const [budgetsBasi, setBudgetsBasi] = useState(false);
  // B-984/B-1072/B-1090: aksi yang sedang berjalan dicatat PER ID —
  // penanda tunggal lama membuat selesainya aksi A membebaskan tombol
  // B yang masih berjalan, dan aksi atas baris lain ditolak diam-diam.
  // mulai() sinkron, jadi klik kedua tertahan sebelum render ulang.
  const pendingToggle = usePendingPerId();
  const pendingHapus = usePendingPerId();
  const pendingReset = usePendingPerId();
  const pendingHapusBatas = usePendingPerId();
  // B-713 (Fase 36): keadaan basi PER SUMBER untuk daftar
  // limits — sejajar budgetsBasi; sebelumnya halaman ini tidak
  // mencatat basi limits sama sekali sehingga Hapus limit
  // tidak punya gerbang apa pun.
  const limitsAdaRef = useRef(false);
  useEffect(() => {
    limitsAdaRef.current = limits.length > 0;
  }, [limits]);
  const [limitsBasi, setLimitsBasi] = useState(false);
  // PR-8 ronde 2 (Blacksmith P2): selama refresh sesudah mutasi
  // berjalan (isLoading, daftar lama masih tampil), kartu adalah
  // keadaan basi — Setel Ulang Periode kedua sebelum refresh
  // selesai akan menghapus belanja baru yang masuk sesudah reset
  // pertama. Kunci aksi kartu selama basi ATAU refresh, pola
  // aksiTerkunci Egress.
  const budgetsTerkunci = budgetsBasi || isLoading;
  const limitsTerkunci = limitsBasi || isLoading;
  // Sumber referensi formulir (kunci/model) yang terpotong saat dimuat
  // (sisa V-FF-28): pilihan cakupan anggaran/batas yang tidak terbaca
  // utuh wajib menampilkan peringatan.
  const [sumberTerpotong, setSumberTerpotong] = useState<string[]>([]);
  // Sumber referensi (kunci/model) yang GAGAL dimuat (B-554) —
  // terpisah dari penanda terpotong: label cakupan pada kartu dan
  // pilihan target pada formulir diturunkan dari dua daftar ini,
  // jadi kegagalan muatnya wajib berpenanda, bukan diam-diam
  // memakai data terakhir (atau kosong) seolah terukur.
  const [sumberGagal, setSumberGagal] = useState<string[]>([]);

  // Drawer States
  const [isCreateBudgetOpen, setIsCreateBudgetOpen] = useState(false);
  const [budgetInitialValues, setBudgetInitialValues] = useState<Partial<BudgetFormData> | undefined>(undefined);

  const [isCreateLimitOpen, setIsCreateLimitOpen] = useState(false);
  const [limitInitialValues, setLimitInitialValues] = useState<Partial<RateLimitFormData> | undefined>(undefined);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Token urutan: hanya muatan TERAKHIR yang boleh menulis state —
  // jawaban lama yang tiba belakangan tidak boleh menimpa yang baru.
  const urutanMuatRef = useRef(0);
  const loadData = useCallback(async () => {
    const urutan = ++urutanMuatRef.current;
    setIsLoading(true);
    try {
      const [bRes, lRes, kRes, mRes] = await Promise.allSettled([
        api.budgets.listAll(),
        api.rateLimits.list(),
        api.apiKeys.listAll(),
        api.models.listAll(),
      ]);
      if (urutan !== urutanMuatRef.current) return;

      if (bRes.status === 'fulfilled' && bRes.value) {
        setBudgets(bRes.value.items || []);
      }
      if (lRes.status === 'fulfilled' && lRes.value) {
        setLimits(lRes.value.items || []);
      }
      if (kRes.status === 'fulfilled' && kRes.value) {
        setApiKeys(kRes.value.items || []);
      }
      if (mRes.status === 'fulfilled' && mRes.value) {
        setModels(mRes.value.items || []);
      }

      const terpotong: string[] = [];
      if (kRes.status === 'fulfilled' && kRes.value?.terpotong) terpotong.push('kunciApi');
      if (mRes.status === 'fulfilled' && mRes.value?.terpotong) terpotong.push('model');
      // B-1441: anggaran kini dimuat seluruh halamannya (listAll), jadi
      // penandanya hanya tampil bila pemuatan menyerah di batas halaman.
      // Batas laju masih satu halaman: next_cursor berarti ada aturan
      // yang tidak tampil.
      if (bRes.status === 'fulfilled' && bRes.value?.terpotong) terpotong.push('anggaran');
      if (lRes.status === 'fulfilled' && lRes.value?.next_cursor) terpotong.push('batasLaju');
      setSumberTerpotong(terpotong);

      // B-554: kegagalan sumber sekunder dicatat per sumber pada
      // muatan ini juga (sebelumnya ditelan: daftar lama bertahan
      // tanpa penanda dan label cakupan dibaca sebagai terukur).
      const gagal: string[] = [];
      if (kRes.status === 'rejected') gagal.push('kunciApi');
      if (mRes.status === 'rejected') gagal.push('model');
      setSumberGagal(gagal);

      // FE-23: galat dicatat per sumber — tab yang sehat tidak lagi
      // ikut lumpuh oleh kegagalan sumber lain.
      setBudgetsError(bRes.status === 'rejected' ? { galat: bRes.reason } : null);
      setLimitsError(lRes.status === 'rejected' ? { galat: lRes.reason } : null);
      // B-691: daftar anggaran basi hanya bila SUMBER ANGGARAN
      // yang gagal sementara daftar lamanya tampil.
      setBudgetsBasi(bRes.status === 'rejected' && budgetsAdaRef.current);
      // B-713: hal yang sama untuk daftar limits.
      setLimitsBasi(lRes.status === 'rejected' && limitsAdaRef.current);
    } catch (err: unknown) {
      if (urutan !== urutanMuatRef.current) return;
      setBudgetsError({ galat: err });
      setLimitsError({ galat: err });
    } finally {
      if (urutan === urutanMuatRef.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Handler Anggaran
  const handleResetBudget = async (id: string) => {
    // B-713: reset adalah tulis destruktif atas kartu basi —
    // gerbang lapis kedua di belakang tombol yang nonaktif.
    if (budgetsTerkunci) return;
    // B-1090 (Putaran #21 K-01): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — reset kedua selagi konfirmasi/
    // reset pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan reset kedua.
    if (!pendingReset.mulai(id)) return;
    try {
      const ok = await confirmModal({
        title: t('anggaran.setelUlangJudul'),
        message: t('anggaran.setelUlangPesan'),
        confirmText: t('anggaran.yaSetelUlang'),
        cancelText: t('umum.batal'),
        danger: true,
      });
      if (!ok) return;

      await api.budgets.reset(id);
      toast.success(t('anggaran.disetelUlangPesan'), t('anggaran.disetelUlang'));
      segarkanCacheAnggaran();
      void loadData();
    } catch (err: unknown) {
      toast.error(t('anggaran.gagalSetelUlang', { pesan: getErrorMessage(err) }));
    } finally {
      pendingReset.selesai(id);
    }
  };

  const handleToggleBudget = async (b: Budget) => {
    // B-691: pertahanan lapis kedua di belakang tombol kartu
    // yang nonaktif — tidak ada toggle atas kartu anggaran basi.
    if (budgetsTerkunci) return;
    // B-984: pertahanan lapis kedua di belakang tombol kartu yang
    // nonaktif — tidak ada PUT toggle kedua atas anggaran yang sama
    // selama PUT pertamanya berjalan.
    if (!pendingToggle.mulai(b.id)) return;
    try {
      await api.budgets.toggle(b.id, !b.enabled);
      toast.success(t(!b.enabled ? 'anggaran.diaktifkanPesan' : 'anggaran.dinonaktifkanPesan', { nama: b.name }), t('anggaran.statusDiubah'));
      segarkanCacheAnggaran();
      void loadData();
    } catch (err: unknown) {
      toast.error(t('anggaran.gagalUbahStatus', { pesan: getErrorMessage(err) }));
    } finally {
      pendingToggle.selesai(b.id);
    }
  };

  const handleDeleteBudget = async (id: string) => {
    // B-713: hapus atas kartu basi ditolak di lapis handler.
    if (budgetsTerkunci) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — hapus kedua selagi konfirmasi/
    // DELETE pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan DELETE kedua.
    if (!pendingHapus.mulai(id)) return;
    try {
      const target = budgets.find((b) => b.id === id);
      const confirmed = await confirmModal({
        title: t('anggaran.hapusJudul'),
        message: target
          ? t('anggaran.hapusPesanNama', { nama: target.name })
          : t('anggaran.hapusPesan'),
        confirmText: t('anggaran.yaHapusAnggaran'),
        cancelText: t('umum.batal'),
        danger: true,
      });
      if (!confirmed) return;

      await api.budgets.delete(id);
      toast.success(t('anggaran.dihapusPesan'), t('anggaran.dihapus'));
      segarkanCacheAnggaran();
      void loadData();
    } catch (err: unknown) {
      toast.error(t('anggaran.gagalHapus', { pesan: getErrorMessage(err) }));
    } finally {
      pendingHapus.selesai(id);
    }
  };

  const handleCreateBudget = async (formData: BudgetFormData) => {
    // B-1042 (Putaran #19): nama anggaran diperiksa di sini sebagai
    // lapis kedua di belakang validasi drawer — dulu tidak diperiksa
    // di lapis mana pun, jadi anggaran bernama kosong lolos ke API.
    if (!formData.name.trim()) {
      toast.error(t('anggaran.namaWajib'), t('anggaran.dataTidakLengkap'));
      return { field: 'nama' as const, kunci: 'anggaran.namaWajib' as const };
    }
    // B-948: pesan validasi yang sama kini juga dikembalikan sebagai
    // deskriptor agar drawer menampilkannya inline terasosiasi ke
    // field-nya; toast tetap terpicu persis seperti sebelumnya.
    // Disposisi Neon ronde 1 PR #81 (temuan 3): #budget-batas-usd kini
    // type="text" sehingga "1e3"/"0x10" sampai ke sini apa adanya —
    // Number("1e3") === 1000 lolos, lalu backend ParseUSD (ParseInt)
    // menolaknya 400 dan galat inline tidak pernah tampil. Helper
    // bersama parseJumlahUsd menolak notasi ilmiah/heksadesimal di
    // klien dan menerima koma desimal ("10,5"). Pesan lama untuk
    // kosong/nol dipertahankan apa adanya (dikunci spec
    // polesan-batch-b1613); pesan format helper dipakai hanya untuk
    // format tak valid. Nilai sah dikirim apa adanya (dikunci spec
    // Budgets '100.00'), kecuali koma dinormalisasi ke titik.
    const hasilBatas = parseJumlahUsd(formData.max_spend_usd);
    if (!hasilBatas.ok) {
      const kunci: KunciBahasa = hasilBatas.kunci === 'umum.formatJumlahTidakValid'
        ? hasilBatas.kunci
        : 'anggaran.batasWajibPositif';
      toast.error(t(kunci), t('anggaran.dataTidakLengkap'));
      return { field: 'batas' as const, kunci };
    }
    if (!Number.isInteger(formData.alert_threshold) || formData.alert_threshold < 1 || formData.alert_threshold > 100) {
      toast.error(t('anggaran.ambangWajib'), t('anggaran.dataTidakLengkap'));
      return { field: 'ambang' as const, kunci: 'anggaran.ambangWajib' as const };
    }
    if (formData.scope !== 'global' && !formData.scope_id.trim()) {
      const kunci: KunciBahasa =
        formData.scope === 'api_key' ? 'anggaran.pilihTargetKunci' : 'anggaran.pilihTargetModel';
      toast.error(t(kunci), t('anggaran.dataTidakLengkap'));
      return { field: 'target' as const, kunci };
    }
    try {
      await api.budgets.create({
        name: formData.name.trim(),
        scope: formData.scope,
        scope_id: formData.scope === 'global' ? undefined : (formData.scope_id.trim() || undefined),
        period: formData.period,
        limit_usd: formData.max_spend_usd.trim().replace(',', '.'),
        alert_threshold_pct: formData.alert_threshold,
        action_on_exceed: formData.action,
      });
      setIsCreateBudgetOpen(false);
      setBudgetInitialValues(undefined);
      toast.success(t('anggaran.dibuatPesan'), t('anggaran.dibuat'));
      segarkanCacheAnggaran();
      void loadData();
    } catch (err: unknown) {
      toast.error(t('anggaran.gagalBuat', { pesan: getErrorMessage(err) }));
    }
  };

  // Handler Rate Limits
  const handleCreateLimit = async (formData: RateLimitFormData) => {
    const num = (v: number) => (Number.isFinite(v) ? v : 0);
    const rpm = num(formData.requests_per_minute);
    const tpm = num(formData.tokens_per_minute);
    const rps = num(formData.requests_per_second);
    if (rpm < 0 || tpm < 0 || rps < 0) {
      toast.error(t('anggaran.batasNegatif'), t('anggaran.dataBatasTidakLengkap'));
      return { field: 'batas' as const, kunci: 'anggaran.batasNegatif' as const };
    }
    if (rpm === 0 && tpm === 0 && rps === 0) {
      toast.error(t('anggaran.isiMinimalSatuBatas'), t('anggaran.dataBatasTidakLengkap'));
      return { field: 'batas' as const, kunci: 'anggaran.isiMinimalSatuBatas' as const };
    }
    const finalScopeId = formData.scope === 'global' ? 'global' : formData.scope_id.trim();
    if (!finalScopeId) {
      toast.error(t('anggaran.pilihTargetCakupan'), t('anggaran.dataBatasTidakLengkap'));
      return { field: 'target' as const, kunci: 'anggaran.pilihTargetCakupan' as const };
    }
    try {
      await api.rateLimits.create({
        ...formData,
        scope_id: finalScopeId,
        // FE-02 (issue #49): dimensi yang tidak diisi dikirim sebagai
        // undefined (tidak hadir) — backend menolak nilai batas yang
        // HADIR dan <= 0, jadi 0 eksplisit membuat pembuatan selalu
        // gagal 400 kecuali ketiga dimensi diisi.
        requests_per_minute: rpm > 0 ? rpm : undefined,
        tokens_per_minute: tpm > 0 ? tpm : undefined,
        requests_per_second: rps > 0 ? rps : undefined,
      });
      setIsCreateLimitOpen(false);
      setLimitInitialValues(undefined);
      toast.success(t('anggaran.batasDibuatPesan'), t('anggaran.batasDibuat'));
      void loadData();
    } catch (err: unknown) {
      toast.error(t('anggaran.gagalBuatBatas', { pesan: getErrorMessage(err) }));
    }
  };

  const handleDeleteLimit = async (id: string) => {
    // B-713: hapus limit atas daftar limits basi ditolak di
    // lapis handler (keadaan basi per sumber limits).
    if (limitsTerkunci) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — lihat handleDeleteBudget.
    if (!pendingHapusBatas.mulai(id)) return;
    try {
      const target = limits.find((l) => l.id === id);
      const labelTarget = target
        ? getScopeDisplay(target.scope, target.scope_id, apiKeys, models).label
        : null;
      const confirmed = await confirmModal({
        title: t('anggaran.hapusBatasJudul'),
        message: labelTarget
          ? t('anggaran.hapusBatasPesanLabel', { label: labelTarget })
          : t('anggaran.hapusBatasPesan'),
        danger: true,
        confirmText: t('anggaran.yaHapusAturan'),
        cancelText: t('umum.batal'),
      });
      if (!confirmed) return;

      await api.rateLimits.delete(id);
      toast.success(t('anggaran.batasDihapusPesan'), t('anggaran.batasDihapus'));
      void loadData();
    } catch (err: unknown) {
      toast.error(t('anggaran.gagalHapusBatas', { pesan: getErrorMessage(err) }));
    } finally {
      pendingHapusBatas.selesai(id);
    }
  };

  const labelSumber = (kode: string): string =>
    t(
      (
        {
          kunciApi: 'anggaran.sumberKunciApi',
          model: 'anggaran.sumberModel',
          anggaran: 'anggaran.sumberAnggaran',
          batasLaju: 'anggaran.sumberBatasLaju',
        } as Record<string, KunciBahasa>
      )[kode] ?? 'anggaran.sumberModel',
    );

  const pilihTab = (tab: BudgetTab) => {
    setActiveTab(tab);
    onTabChange?.(tab);
  };
  // Pola tab WAI-ARIA: satu tab dalam urutan Tab, panah/Home/End
  // memindahkan fokus sekaligus pilihan.
  const tanganiTombolTab = (e: React.KeyboardEvent<HTMLButtonElement>, indeks: number) => {
    const n = DAFTAR_TAB.length;
    const tujuan =
      e.key === 'ArrowRight' ? (indeks + 1) % n
      : e.key === 'ArrowLeft' ? (indeks - 1 + n) % n
      : e.key === 'Home' ? 0
      : e.key === 'End' ? n - 1
      : null;
    if (tujuan === null) return;
    e.preventDefault();
    pilihTab(DAFTAR_TAB[tujuan].id);
    document.getElementById(`tab-${DAFTAR_TAB[tujuan].id}`)?.focus();
  };

  // Strip KPI hanya memakai sumber yang sudah tiba dan tidak galat;
  // selain itu "—". Ambang/terlampaui hanya menghitung anggaran AKTIF
  // karena yang nonaktif tidak menegakkan apa pun.
  const anggaranTerukur = budgets.length > 0 && !budgetsError;
  const batasTerukur = limits.length > 0 && !limitsError;
  const anggaranAktif = budgets.filter((b) => b.enabled);
  const capai = (b: Budget, ambang: number) =>
    persenMentahMencapai(b.spent_usd || '0', b.max_spend_usd || '0', ambang);
  const jumlahTerlampaui = anggaranAktif.filter((b) => capai(b, 100)).length;
  const jumlahAmbang = anggaranAktif.filter(
    (b) => !capai(b, 100) && capai(b, b.alert_threshold ?? b.alert_threshold_pct ?? 80),
  ).length;
  // Daftar yang tidak terbaca utuh: hitungan adalah batas bawah.
  const hitung = (terukur: boolean, terpotong: boolean, n: number) =>
    terukur ? (terpotong ? `≥${n}` : n) : null;
  const anggaranTerpotong = sumberTerpotong.includes('anggaran');
  const batasTerpotong = sumberTerpotong.includes('batasLaju');
  const galatTabAktif = activeTab === 'budgets' ? budgetsError : limitsError;
  const kerangkaMuat = (testId: string) => (
    <div className={`${KELAS_PANEL_DAFTAR} animate-pulse`} data-testid={testId} aria-hidden="true">
      {[1, 2, 3].map((i) => (
        <div key={i} className="p-3 sm:px-5 sm:py-4 grid gap-x-6 gap-y-3 lg:grid-cols-2 lg:items-center">
          <div className="space-y-2">
            <div className="h-4 bg-bg-surface-2 rounded w-1/2" />
            <div className="h-3 bg-bg-surface-2 rounded w-1/3" />
          </div>
          <div className="h-3 bg-bg-surface-2 rounded w-3/4" />
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        description={
          activeTab === 'budgets'
            ? t('anggaran.deskripsiAnggaran')
            : t('anggaran.deskripsiBatas')
        }
        actions={
          // B-1665 (temuan UI agy pada PR #14): saat keadaan kosong
          // tampil, CTA di kepala halaman disembunyikan — keadaan
          // kosong membawa CTA-nya sendiri; dua tombol identik
          // berdampingan membingungkan. CTA kepala tampil saat
          // daftar terisi ATAU gagal muat; selama muat awal ia
          // sengaja disembunyikan agar tidak muncul-lalu-terlepas
          // (kedip) begitu daftar kosong selesai dimuat.
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadData()}
              isLoading={isLoading}
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              className="max-sm:flex-1 justify-center"
            >
              {t('umum.segarkan')}
            </Button>
            {activeTab === 'budgets' ? (
              budgets.length > 0 || (!isLoading && Boolean(budgetsError)) ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setBudgetInitialValues(undefined);
                    setIsCreateBudgetOpen(true);
                  }}
                  icon={<Plus className="w-4 h-4" />}
                  className="max-sm:flex-1 justify-center"
                >
                  {t('anggaran.alokasikan')}
                </Button>
              ) : null
            ) : limits.length > 0 || (!isLoading && Boolean(limitsError)) ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setLimitInitialValues(undefined);
                  setIsCreateLimitOpen(true);
                }}
                icon={<Plus className="w-4 h-4" />}
                className="max-sm:flex-1 justify-center"
              >
                {t('anggaran.tambahBatas')}
              </Button>
            ) : null}
          </>
        }
      />

      {/* Segmen tab. flex-wrap: di 320px kedua tab tidak muat sebaris,
          jadi membungkus — bukan gulir mendatar. */}
      <div className={`${kelasTrekSegmen} flex-wrap w-fit`} role="tablist" aria-label={t('anggaran.tabAria')}>
        {DAFTAR_TAB.map((tab, indeks) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-controls={`panel-${tab.id}`}
            aria-selected={activeTab === tab.id}
            tabIndex={activeTab === tab.id ? 0 : -1}
            onClick={() => pilihTab(tab.id)}
            onKeyDown={(e) => tanganiTombolTab(e, indeks)}
            className={kelasSegmen(activeTab === tab.id, 'min-h-[44px] sm:pointer-fine:min-h-[30px]')}
          >
            {t(tab.label)}
          </button>
        ))}
      </div>

      {/* FE-23: galat tampil di tab pemilik sumbernya saja — tab yang
          sehat tidak lagi memuat pesan gagal milik tab lain. */}
      {galatTabAktif && (
        <QueryError message={pesanGalatTampil(galatTabAktif.galat)} onRetry={() => void loadData()} />
      )}

      {activeTab === 'budgets' && (budgets.length > 0 || isLoading || budgetsError) && (
        <KpiStrip data-testid="ringkasan-anggaran" aria-busy={isLoading || undefined}>
          <SelKpi label={t('anggaran.kpiTotalAnggaran')} nilai={hitung(anggaranTerukur, anggaranTerpotong, budgets.length)} />
          <SelKpi label={t('anggaran.kpiAnggaranAktif')} nilai={hitung(anggaranTerukur, anggaranTerpotong, anggaranAktif.length)} />
          <SelKpi
            label={t('anggaran.kpiMencapaiAmbang')}
            nilai={hitung(anggaranTerukur, anggaranTerpotong, jumlahAmbang)}
            nada={jumlahAmbang > 0 ? 'peringatan' : 'netral'}
          />
          <SelKpi
            label={t('anggaran.kpiTerlampaui')}
            nilai={hitung(anggaranTerukur, anggaranTerpotong, jumlahTerlampaui)}
            nada={jumlahTerlampaui > 0 ? 'galat' : 'netral'}
          />
        </KpiStrip>
      )}
      {activeTab === 'limits' && (limits.length > 0 || isLoading || limitsError) && (
        <KpiStrip data-testid="ringkasan-batas" aria-busy={isLoading || undefined}>
          <SelKpi label={t('anggaran.kpiTotalAturan')} nilai={hitung(batasTerukur, batasTerpotong, limits.length)} />
          <SelKpi label={t('anggaran.kpiAturanAktif')} nilai={hitung(batasTerukur, batasTerpotong, limits.filter((l) => l.enabled).length)} />
          <SelKpi label={t('anggaran.kpiPerKunci')} nilai={hitung(batasTerukur, batasTerpotong, limits.filter((l) => l.scope === 'api_key').length)} />
          <SelKpi label={t('anggaran.kpiGlobalIp')} nilai={hitung(batasTerukur, batasTerpotong, limits.filter((l) => l.scope !== 'api_key').length)} />
        </KpiStrip>
      )}

      {/* B-668: penanda "data terakhir" persisten standar B-650 —
          QueryError di atas tidak menyatakan daftar anggaran/batas
          di bawahnya adalah data terakhir saat muat ulang gagal.
          FE-23: penanda hanya tampil bila daftar yang BENAR-BENAR
          tampil adalah data terakhir dari sumber yang gagal.
          Ronde 1 Neon PR #71 (3): ikat ke tab aktif — tanpa ini
          penanda tampil di atas kartu tab yang datanya segar. */}
      {((activeTab === 'budgets' && budgetsError != null && budgets.length > 0) ||
        (activeTab === 'limits' && limitsError != null && limits.length > 0)) && <PenandaDataTerakhir />}

      {sumberTerpotong.length > 0 && (
        <PeringatanDaftarTerpotong sumber={sumberTerpotong.map(labelSumber).join(', ')} />
      )}

      {/* B-554: penanda kegagalan sumber referensi sekunder. */}
      {sumberGagal.length > 0 && (
        <div
          role="alert"
          className="p-3 rounded-lg text-xs flex items-start gap-2.5 border bg-amber-500/10 text-amber-300 border-amber-500/30"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
          <div className="flex-1">
            {t('anggaran.referensiGagal', { sumber: sumberGagal.map(labelSumber).join(', ') })}
          </div>
        </div>
      )}

      {/* ===================== TAB 1: BATAS ANGGARAN (USD) ===================== */}
      {activeTab === 'budgets' && (
        <div role="tabpanel" id="panel-budgets" aria-labelledby="tab-budgets" className="space-y-6">
          {isLoading && budgets.length === 0 ? (
            kerangkaMuat('budgets-loading-skeleton')
          ) : budgetsError && budgets.length === 0 ? (
            // W2-10: muat GAGAL + daftar kosong — bukan "belum ada
            // anggaran", melainkan belum terukur. Teks netral sejajar
            // pola B-410 Requests; QueryError di atas membawa rincian
            // + tombol coba lagi. Cabang ini mencegah jatuh ke grid
            // kosong tanpa penanda.
            <div className="py-12 px-4 text-center space-y-3" data-testid="budgets-error-state">
              <Coins className="w-8 h-8 mx-auto text-text-muted/40" aria-hidden="true" />
              {/* B-865: judul blok keadaan = h3, sejajar judul keadaan Egress. */}
              <h3 className="text-sm font-semibold text-text-primary">
                {t('anggaran.daftarBelumDimuat')}
              </h3>
              <p className="text-xs text-text-muted max-w-sm mx-auto">
                {t('anggaran.daftarBelumTerukur')}
              </p>
            </div>
          ) : budgets.length === 0 && !budgetsError ? (
            <EmptyState
              data-testid="budgets-empty-state"
              icon={<Coins className="w-5 h-5" />}
              title={t('anggaran.kosongJudul')}
              description={t('anggaran.kosongDeskripsi')}
              action={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setBudgetInitialValues(undefined);
                    setIsCreateBudgetOpen(true);
                  }}
                  icon={<Plus className="w-4 h-4" />}
                >
                  {t('anggaran.alokasikan')}
                </Button>
              }
            />
          ) : (
            <ul className={KELAS_PANEL_DAFTAR} data-testid="budgets-grid">
              {budgets.map((b) => (
                <BudgetCard
                  key={b.id}
                  budget={b}
                  scopeDisplay={getScopeDisplay(b.scope, b.scope_id, apiKeys, models)}
                  onToggle={handleToggleBudget}
                  onReset={handleResetBudget}
                  onDelete={handleDeleteBudget}
                  toggleTerkunci={budgetsTerkunci}
                  aksiTerkunci={budgetsTerkunci}
                  isToggling={pendingToggle.ids.has(b.id)}
                  isDeleting={pendingHapus.ids.has(b.id)}
                  isResetting={pendingReset.ids.has(b.id)}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {/* ===================== TAB 2: BATAS LAJU TRAFIK (RATE LIMITS) ===================== */}
      {activeTab === 'limits' && (
        <div role="tabpanel" id="panel-limits" aria-labelledby="tab-limits" className="space-y-6">
          {isLoading && limits.length === 0 ? (
            kerangkaMuat('limits-loading-skeleton')
          ) : limitsError && limits.length === 0 ? (
            // W2-10: cabang gagal+kosong yang sama untuk tab limits.
            <div className="py-12 px-4 text-center space-y-3" data-testid="limits-error-state">
              <Gauge className="w-8 h-8 mx-auto text-text-muted/40" aria-hidden="true" />
              {/* B-865: judul blok keadaan = h3. */}
              <h3 className="text-sm font-semibold text-text-primary">
                {t('anggaran.daftarBatasBelumDimuat')}
              </h3>
              <p className="text-xs text-text-muted max-w-sm mx-auto">
                {t('anggaran.daftarBatasBelumTerukur')}
              </p>
            </div>
          ) : limits.length === 0 && !limitsError ? (
            <EmptyState
              data-testid="limits-empty-state"
              icon={<Gauge className="w-5 h-5" />}
              title={t('anggaran.batasKosongJudul')}
              description={t('anggaran.batasKosongDeskripsi')}
              action={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setLimitInitialValues(undefined);
                    setIsCreateLimitOpen(true);
                  }}
                  icon={<Plus className="w-4 h-4" />}
                >
                  {t('anggaran.tambahBatas')}
                </Button>
              }
            />
          ) : (
            <ul className={KELAS_PANEL_DAFTAR} data-testid="limits-grid">
              {limits.map((l) => (
                <RateLimitCard
                  key={l.id}
                  limit={l}
                  scopeDisplay={getScopeDisplay(l.scope, l.scope_id, apiKeys, models)}
                  onDelete={handleDeleteLimit}
                  hapusTerkunci={limitsTerkunci}
                  isDeleting={pendingHapusBatas.ids.has(l.id)}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Drawers */}
      <CreateBudgetDrawer
        isOpen={isCreateBudgetOpen}
        onClose={() => {
          setIsCreateBudgetOpen(false);
          setBudgetInitialValues(undefined);
        }}
        onSubmit={handleCreateBudget}
        apiKeys={apiKeys}
        models={models}
        initialValues={budgetInitialValues}
        apiKeysGagal={sumberGagal.includes('kunciApi')}
        modelsGagal={sumberGagal.includes('model')}
      />

      <CreateRateLimitDrawer
        isOpen={isCreateLimitOpen}
        onClose={() => {
          setIsCreateLimitOpen(false);
          setLimitInitialValues(undefined);
        }}
        onSubmit={handleCreateLimit}
        apiKeys={apiKeys}
        initialValues={limitInitialValues}
        apiKeysGagal={sumberGagal.includes('kunciApi')}
      />
    </div>
  );
};
